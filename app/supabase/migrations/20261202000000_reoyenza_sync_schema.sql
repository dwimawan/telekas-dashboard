-- re-oyenza clone: sync store in its own schema, fully apart from telekas public tables.
-- After applying: Dashboard > Project Settings > API > Exposed schemas: add `reoyenza`.
--
-- Sharing: one household per owner. Members read and write all of the owner's data;
-- the 'settings' collection stays per user. Only the owner can erase.
-- Members are managed by hand (SQL editor / MCP); authenticated users cannot write the table.
--   add:    insert into reoyenza.members (member_id, owner_id)
--           select m.id, o.id from auth.users m, auth.users o
--           where m.email = '<member email>' and o.email = '<owner email>';
--   remove: delete from reoyenza.members
--           where member_id = (select id from auth.users where email = '<member email>');
-- Joining or leaving changes the household, so that user's devices drop their local copy
-- and pull the new household on the next sync.
create schema if not exists reoyenza;
grant usage on schema reoyenza to authenticated;

create table reoyenza.members (
  member_id uuid primary key references auth.users(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint members_not_self check (member_id <> owner_id)
);
create index members_owner on reoyenza.members (owner_id);
alter table reoyenza.members enable row level security;
create policy "members select involved" on reoyenza.members for select to authenticated
  using ((select auth.uid()) in (member_id, owner_id));
grant select on reoyenza.members to authenticated;

-- No chains: an owner cannot also be a member, and a member cannot own members.
create or replace function reoyenza.members_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from reoyenza.members m where m.member_id = new.owner_id or m.owner_id = new.member_id) then
    raise exception 'nested_household' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger members_guard before insert or update on reoyenza.members
  for each row execute function reoyenza.members_guard();

-- Whose data the caller works on: the owner's when the caller is a member, else their own.
create or replace function reoyenza.household()
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select m.owner_id from reoyenza.members m where m.member_id = auth.uid()), auth.uid());
$$;

create table reoyenza.accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  epoch text not null default gen_random_uuid()::text,
  created_at timestamptz not null default now()
);
alter table reoyenza.accounts enable row level security;
create policy "accounts select household" on reoyenza.accounts for select to authenticated
  using (user_id = (select reoyenza.household()));
create policy "accounts insert household" on reoyenza.accounts for insert to authenticated
  with check (user_id = (select reoyenza.household()));
create policy "accounts update own" on reoyenza.accounts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create sequence reoyenza.records_seq;
create table reoyenza.records (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  collection text not null check (collection in (
    'spaces','wallets','categories','tags','transactions','recurring','goals','goalEntries',
    'investments','assets','receivables','debts','reminders','imports','inbox','wealthAccounts',
    'wealthSnapshots','belongings','subscriptions','collectibles','tripPlans','vehicleLogs','projects','settings')),
  id text not null check (char_length(id) between 1 and 128),
  data jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null,
  seq bigint not null default nextval('reoyenza.records_seq'),
  primary key (user_id, collection, id),
  constraint records_data_present check (deleted or data is not null),
  constraint records_data_size check (data is null or pg_column_size(data) <= 262144)
);
create index records_user_seq on reoyenza.records (user_id, seq);
alter table reoyenza.records enable row level security;
create policy "records select household" on reoyenza.records for select to authenticated
  using (user_id = case when collection = 'settings' then (select auth.uid()) else (select reoyenza.household()) end);
create policy "records insert household" on reoyenza.records for insert to authenticated
  with check (user_id = case when collection = 'settings' then (select auth.uid()) else (select reoyenza.household()) end);
create policy "records update household" on reoyenza.records for update to authenticated
  using (user_id = case when collection = 'settings' then (select auth.uid()) else (select reoyenza.household()) end)
  with check (user_id = case when collection = 'settings' then (select auth.uid()) else (select reoyenza.household()) end);
-- Hard delete only happens in erase(): own rows only, so members cannot purge the household.
create policy "records delete own" on reoyenza.records for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, update on reoyenza.accounts to authenticated;
grant select, insert, update, delete on reoyenza.records to authenticated;
grant usage on sequence reoyenza.records_seq to authenticated;

-- POST /sync equivalent (CLONE_SPEC §5.5). Pull before push; server rule = last write wins by updated_at.
-- A caller whose p_epoch is stale (erase, or household changed) gets reset=true and nothing is written.
create or replace function reoyenza.sync(p_cursor bigint default 0, p_changes jsonb default '[]'::jsonb, p_epoch text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
  v_owner uuid;
  v_epoch text;
  v_pulled jsonb;
  v_count int;
  v_max bigint;
  v_cursor bigint := coalesce(p_cursor, 0);
  c jsonb;
  v_deleted boolean;
begin
  if v_uid is null then
    raise exception 'signed_out' using errcode = '28000';
  end if;
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 500 then
    raise exception 'bad_changes' using errcode = '22023';
  end if;
  v_home := reoyenza.household();

  -- One sync at a time per household, so a cursor never skips a lower seq still being committed.
  perform pg_advisory_xact_lock(hashtextextended('reoyenza:' || v_home::text, 0));

  insert into reoyenza.accounts (user_id) values (v_home) on conflict (user_id) do nothing;
  select a.epoch into v_epoch from reoyenza.accounts a where a.user_id = v_home;

  if p_epoch is not null and p_epoch <> v_epoch then
    return jsonb_build_object('epoch', v_epoch, 'changes', '[]'::jsonb, 'cursor', 0, 'more', false, 'reset', true);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'collection', r.collection, 'id', r.id, 'data', r.data,
           'deleted', r.deleted, 'updatedAt', r.updated_at) order by r.seq), '[]'::jsonb),
         count(*), max(r.seq)
    into v_pulled, v_count, v_max
    from (select * from reoyenza.records x
           where x.user_id in (v_home, v_uid)
             and x.user_id = case when x.collection = 'settings' then v_uid else v_home end
             and x.seq > v_cursor
           order by x.seq limit 500) r;

  for c in select value from jsonb_array_elements(p_changes) loop
    v_deleted := coalesce((c->>'deleted')::boolean, false);
    v_owner := case when c->>'collection' = 'settings' then v_uid else v_home end;
    insert into reoyenza.records as t (user_id, collection, id, data, deleted, updated_at)
    values (v_owner, c->>'collection', c->>'id',
            case when v_deleted then null else c->'data' end,
            v_deleted,
            coalesce((c->>'updatedAt')::timestamptz, now()))
    on conflict (user_id, collection, id) do update
      set data = excluded.data,
          deleted = excluded.deleted,
          updated_at = excluded.updated_at,
          seq = nextval('reoyenza.records_seq')
      where excluded.updated_at >= t.updated_at;
  end loop;

  return jsonb_build_object(
    'epoch', v_epoch,
    'changes', v_pulled,
    'cursor', coalesce(v_max, v_cursor),
    'more', v_count = 500,
    'reset', false);
end;
$$;

-- /auth/erase-data equivalent: the owner wipes the household and rotates the epoch,
-- which makes every other device clear its local copy.
create or replace function reoyenza.erase()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'signed_out' using errcode = '28000';
  end if;
  if reoyenza.household() <> v_uid then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('reoyenza:' || v_uid::text, 0));
  delete from reoyenza.records where user_id = v_uid;
  insert into reoyenza.accounts (user_id) values (v_uid)
    on conflict (user_id) do update set epoch = gen_random_uuid()::text;
end;
$$;

revoke execute on function reoyenza.members_guard() from public, anon;
revoke execute on function reoyenza.household() from public, anon;
revoke execute on function reoyenza.sync(bigint, jsonb, text) from public, anon;
revoke execute on function reoyenza.erase() from public, anon;
grant execute on function reoyenza.household() to authenticated;
grant execute on function reoyenza.sync(bigint, jsonb, text) to authenticated;
grant execute on function reoyenza.erase() to authenticated;

-- Live updates (replaces GET /sync/wait long-poll, spec §5.6).
alter publication supabase_realtime add table reoyenza.records;
