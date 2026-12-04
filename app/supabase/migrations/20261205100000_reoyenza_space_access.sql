-- re-oyenza: per-space privacy inside a household (SPACE_PRIVACY_DESIGN.md §3).
-- The owner sees every space. A member sees only the spaces listed for them in reoyenza.space_access,
-- enforced by RLS (also what Realtime uses), by sync pull and by sync push.
-- Applying this changes nothing visible: every existing member is granted every existing space.
-- The data-move script then creates the private spaces.

-- ---------------------------------------------------------------- which space a record belongs to

alter table reoyenza.records add column space_id text;

-- Deleted rows have data = null, so the space is kept from the row's last live version.
create or replace function reoyenza.records_space_id()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.collection = 'settings' then
    new.space_id := null;
  elsif new.data is not null then
    new.space_id := case when new.collection = 'spaces' then new.id else new.data->>'spaceId' end;
  elsif tg_op = 'UPDATE' then
    new.space_id := old.space_id;
  end if;
  return new;
end;
$$;

update reoyenza.records
   set space_id = case when collection = 'spaces' then id else data->>'spaceId' end
 where collection <> 'settings' and data is not null;

create trigger records_space_id before insert or update on reoyenza.records
  for each row execute function reoyenza.records_space_id();
create index records_user_space on reoyenza.records (user_id, space_id);

-- ---------------------------------------------------------------- who may see a space

create table reoyenza.space_access (
  owner_id uuid not null references auth.users(id) on delete cascade,
  space_id text not null,
  member_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, space_id, member_id)
);
create index space_access_member on reoyenza.space_access (member_id);
alter table reoyenza.space_access enable row level security;
create policy "space_access select involved" on reoyenza.space_access for select to authenticated
  using ((select auth.uid()) in (owner_id, member_id));
revoke all on reoyenza.space_access from public, anon, authenticated;
grant select on reoyenza.space_access to authenticated;

-- Bumped on every grant or revoke for a member: that member's devices reset and pull only what they may see.
alter table reoyenza.members add column access_rev int not null default 0;

-- Today's behaviour stays: existing members see every existing space. No bump, so no device resets.
insert into reoyenza.space_access (owner_id, space_id, member_id)
select m.owner_id, r.id, m.member_id
  from reoyenza.members m
  join reoyenza.records r on r.user_id = m.owner_id and r.collection = 'spaces' and not r.deleted
on conflict do nothing;

-- Owner, or a member granted this space. Records without a space (none expected) stay household-wide.
create or replace function reoyenza.can_see(p_owner uuid, p_space text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_space is null
      or (select auth.uid()) = p_owner
      or exists (select 1 from reoyenza.space_access a
                  where a.owner_id = p_owner and a.space_id = p_space and a.member_id = (select auth.uid()));
$$;

-- Internal: grant (true) or revoke (false) one space for one member, bumping access_rev when it changed.
create or replace function reoyenza.set_space_access(p_owner uuid, p_space text, p_member uuid, p_grant boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  if not exists (select 1 from reoyenza.members m where m.member_id = p_member and m.owner_id = p_owner) then
    raise exception 'not_member' using errcode = '22023';
  end if;
  if p_grant then
    if not exists (select 1 from reoyenza.records r
                    where r.user_id = p_owner and r.collection = 'spaces' and r.id = p_space and not r.deleted) then
      raise exception 'no_space' using errcode = '22023';
    end if;
    insert into reoyenza.space_access (owner_id, space_id, member_id) values (p_owner, p_space, p_member)
    on conflict do nothing;
  else
    delete from reoyenza.space_access where owner_id = p_owner and space_id = p_space and member_id = p_member;
  end if;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    update reoyenza.members set access_rev = access_rev + 1 where member_id = p_member;
  end if;
  return v_n > 0;
end;
$$;

-- Owner RPCs (no UI yet; usable from the SQL Editor via set_space_access too).
create or replace function reoyenza.grant_space(p_space text, p_member uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'signed_out' using errcode = '28000'; end if;
  if reoyenza.household() <> v_uid then raise exception 'not_owner' using errcode = '42501'; end if;
  perform reoyenza.household_lock(v_uid);
  return reoyenza.set_space_access(v_uid, p_space, p_member, true);
end;
$$;

create or replace function reoyenza.revoke_space(p_space text, p_member uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'signed_out' using errcode = '28000'; end if;
  if reoyenza.household() <> v_uid then raise exception 'not_owner' using errcode = '42501'; end if;
  perform reoyenza.household_lock(v_uid);
  return reoyenza.set_space_access(v_uid, p_space, p_member, false);
end;
$$;

-- A member who leaves or is removed loses their grants (their space stays with the owner, design D11).
create or replace function reoyenza.members_drop_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from reoyenza.space_access where owner_id = old.owner_id and member_id = old.member_id;
  return old;
end;
$$;
create trigger members_drop_access after delete on reoyenza.members
  for each row execute function reoyenza.members_drop_access();

-- Only the owner renames or deletes a space (design D10). A member's attempt is undone, not refused, so their
-- sync never gets stuck: the seq bump sends the owner's version back to their devices.
create or replace function reoyenza.records_member_space_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.collection <> 'spaces' or auth.uid() is null or auth.uid() = new.user_id or old.data is null then
    return new;
  end if;
  if new.deleted then
    new.deleted := false;
    new.data := old.data;
  else
    new.data := new.data || jsonb_strip_nulls(jsonb_build_object('name', old.data->'name', 'emoji', old.data->'emoji'));
  end if;
  new.seq := nextval('reoyenza.records_seq');
  return new;
end;
$$;
-- Runs before records_space_id (alphabetical), so the space id is taken from the restored data.
create trigger records_member_space_guard before update on reoyenza.records
  for each row execute function reoyenza.records_member_space_guard();

-- Push check for one change. Owners and settings always pass. A member may not touch a row in a space they
-- cannot see, nor move a row into one. A brand-new space pushed by a member is granted to them (design D3;
-- no access_rev bump: their device already has it).
create or replace function reoyenza.sync_guard(p_owner uuid, p_collection text, p_id text, p_space text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_old text;
begin
  if v_uid = p_owner or p_collection = 'settings' then
    return true;
  end if;
  select r.space_id into v_old from reoyenza.records r where r.user_id = p_owner and r.collection = p_collection and r.id = p_id;
  if found then
    if not reoyenza.can_see(p_owner, v_old) then
      return false;
    end if;
  elsif p_collection = 'spaces' then
    insert into reoyenza.space_access (owner_id, space_id, member_id) values (p_owner, p_id, v_uid) on conflict do nothing;
    return true;
  end if;
  return p_space is null or reoyenza.can_see(p_owner, p_space);
end;
$$;

-- ---------------------------------------------------------------- RLS: household rule and space visibility

drop policy "records select household" on reoyenza.records;
drop policy "records insert household" on reoyenza.records;
drop policy "records update household" on reoyenza.records;
create policy "records select household" on reoyenza.records for select to authenticated
  using (user_id = case when collection = 'settings' then (select auth.uid()) else (select reoyenza.household()) end
         and (collection = 'settings' or reoyenza.can_see(user_id, space_id)));
create policy "records insert household" on reoyenza.records for insert to authenticated
  with check (user_id = case when collection = 'settings' then (select auth.uid()) else (select reoyenza.household()) end
              and (collection = 'settings' or reoyenza.can_see(user_id, space_id)));
create policy "records update household" on reoyenza.records for update to authenticated
  using (user_id = case when collection = 'settings' then (select auth.uid()) else (select reoyenza.household()) end
         and (collection = 'settings' or reoyenza.can_see(user_id, space_id)))
  with check (user_id = case when collection = 'settings' then (select auth.uid()) else (select reoyenza.household()) end
              and (collection = 'settings' or reoyenza.can_see(user_id, space_id)));

-- ---------------------------------------------------------------- sync with space filtering

-- As in 20261202000000, plus: a member's epoch carries their access_rev (a change resets their devices),
-- pull skips spaces they cannot see (the cursor still moves past them), and push skips changes sync_guard refuses.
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
  v_rev int;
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
  if v_home <> v_uid then
    select m.access_rev into v_rev from reoyenza.members m where m.member_id = v_uid;
    if coalesce(v_rev, 0) > 0 then
      v_epoch := v_epoch || ':' || v_rev;
    end if;
  end if;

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
             and (x.collection = 'settings' or reoyenza.can_see(x.user_id, x.space_id))
             and x.seq > v_cursor
           order by x.seq limit 500) r;

  for c in select value from jsonb_array_elements(p_changes) loop
    v_deleted := coalesce((c->>'deleted')::boolean, false);
    v_owner := case when c->>'collection' = 'settings' then v_uid else v_home end;
    if not reoyenza.sync_guard(v_owner, c->>'collection', c->>'id',
             case when v_deleted then null when c->>'collection' = 'spaces' then c->>'id' else c->'data'->>'spaceId' end) then
      continue;
    end if;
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

-- ---------------------------------------------------------------- grants

revoke execute on function reoyenza.records_space_id() from public, anon, authenticated;
revoke execute on function reoyenza.records_member_space_guard() from public, anon, authenticated;
revoke execute on function reoyenza.members_drop_access() from public, anon, authenticated;
revoke execute on function reoyenza.set_space_access(uuid, text, uuid, boolean) from public, anon, authenticated;
revoke execute on function reoyenza.can_see(uuid, text) from public, anon;
revoke execute on function reoyenza.sync_guard(uuid, text, text, text) from public, anon;
revoke execute on function reoyenza.grant_space(text, uuid) from public, anon;
revoke execute on function reoyenza.revoke_space(text, uuid) from public, anon;
grant execute on function reoyenza.can_see(uuid, text) to authenticated;
grant execute on function reoyenza.sync_guard(uuid, text, text, text) to authenticated;
grant execute on function reoyenza.grant_space(text, uuid) to authenticated;
grant execute on function reoyenza.revoke_space(text, uuid) to authenticated;

notify pgrst, 'reload schema';
