-- re-oyenza clone: household invite codes (design: re-oyenza/HOUSEHOLD_INVITE_DESIGN.md).
-- Replaces the manual "insert into reoyenza.members" step with in-app invite / join / leave / remove.
-- Requires 20261202000000_reoyenza_sync_schema.sql. Paste into the Supabase SQL Editor and Run.
--
-- Error contract:
--   * preview_invite / accept_invite never raise for a bad code. They return {"error": "<code>"} so the
--     failed-attempt row they write is kept (a raised error would roll it back).
--   * the other functions raise; the client reads the exception message as the error code.
--   * every function raises 'signed_out' when called without a user.

-- ---------------------------------------------------------------- tables

create table reoyenza.invites (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table reoyenza.invites enable row level security;
create policy "invites select own" on reoyenza.invites for select to authenticated
  using (owner_id = (select auth.uid()));
grant select on reoyenza.invites to authenticated;

-- Failed code lookups, for the brute-force brake. No policies or grants: only the functions touch it.
create table reoyenza.invite_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index invite_attempts_user_at on reoyenza.invite_attempts (user_id, at);
alter table reoyenza.invite_attempts enable row level security;

-- ---------------------------------------------------------------- internal helpers (not callable by clients)

-- Upper-case, drop everything but A-Z0-9, keep the first 6 (CLONE_SPEC IN-2).
create or replace function reoyenza.invite_normalize(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 6);
$$;

-- 6 characters from a 32-symbol alphabet without 0 O 1 I. 256 is a multiple of 32, so byte % 32 is unbiased.
-- Bytes 0-5 of a v4 UUID are fully random (version/variant bits sit in bytes 6 and 8).
create or replace function reoyenza.invite_new_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alpha constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_raw bytea := uuid_send(gen_random_uuid());
  v_code text := '';
  i int;
begin
  for i in 0..5 loop
    v_code := v_code || substr(v_alpha, (get_byte(v_raw, i) % 32) + 1, 1);
  end loop;
  return v_code;
end;
$$;

-- True when the user has 10 or more failed lookups in the last hour.
create or replace function reoyenza.invite_braked(p_uid uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select count(*) >= 10 from reoyenza.invite_attempts a
   where a.user_id = p_uid and a.at > now() - interval '1 hour';
$$;

create or replace function reoyenza.invite_failed(p_uid uuid)
returns void
language sql
set search_path = ''
as $$
  delete from reoyenza.invite_attempts where user_id = p_uid and at < now() - interval '1 day';
  insert into reoyenza.invite_attempts (user_id) values (p_uid);
$$;

-- Same lock key as reoyenza.sync(), so membership changes and syncs of one household never interleave.
create or replace function reoyenza.household_lock(p_owner uuid)
returns void
language sql
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('reoyenza:' || p_owner::text, 0));
$$;

-- ---------------------------------------------------------------- owner: invite

-- Returns the live code, or makes one when there is none, it expired, or p_renew is true.
-- Also returns the head count (owner included) so the client can show "n of 5" and the full state.
create or replace function reoyenza.create_invite(p_renew boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_inv reoyenza.invites;
  v_people int;
  v_try int;
begin
  if v_uid is null then
    raise exception 'signed_out' using errcode = '28000';
  end if;
  if exists (select 1 from reoyenza.members m where m.member_id = v_uid) then
    raise exception 'is_member' using errcode = '42501';
  end if;

  select * into v_inv from reoyenza.invites i where i.owner_id = v_uid;
  if not found or coalesce(p_renew, false) or v_inv.expires_at <= now() then
    for v_try in 1..20 loop
      begin
        insert into reoyenza.invites as t (owner_id, code, expires_at)
        values (v_uid, reoyenza.invite_new_code(), now() + interval '7 days')
        on conflict (owner_id) do update
          set code = excluded.code, expires_at = excluded.expires_at, created_at = now()
        returning * into v_inv;
        exit;
      exception when unique_violation then
        if v_try = 20 then raise; end if;  -- code clash with another owner: draw again
      end;
    end loop;
  end if;

  select 1 + count(*) into v_people from reoyenza.members m where m.owner_id = v_uid;
  return jsonb_build_object(
    'code', v_inv.code, 'expires_at', v_inv.expires_at,
    'members', v_people, 'limit', 5, 'full', v_people >= 5);
end;
$$;

create or replace function reoyenza.revoke_invite()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'signed_out' using errcode = '28000';
  end if;
  delete from reoyenza.invites where owner_id = auth.uid();
end;
$$;

-- ---------------------------------------------------------------- joiner: preview and accept

create or replace function reoyenza.preview_invite(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := reoyenza.invite_normalize(p_code);
  v_inv reoyenza.invites;
  v_people int;
begin
  if v_uid is null then
    raise exception 'signed_out' using errcode = '28000';
  end if;
  if reoyenza.invite_braked(v_uid) then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  select * into v_inv from reoyenza.invites i where i.code = v_code;
  if not found then
    perform reoyenza.invite_failed(v_uid);
    return jsonb_build_object('error', 'invalid_code');
  end if;
  if v_inv.expires_at <= now() then
    return jsonb_build_object('error', 'expired');
  end if;
  if v_inv.owner_id = v_uid then
    return jsonb_build_object('error', 'own_invite');
  end if;

  select 1 + count(*) into v_people from reoyenza.members m where m.owner_id = v_inv.owner_id;
  return jsonb_build_object(
    'owner_email', (select u.email from auth.users u where u.id = v_inv.owner_id),
    'members', v_people,
    'limit', 5,
    'full', v_people >= 5,
    'expires_at', v_inv.expires_at,
    'already_member', exists (select 1 from reoyenza.members m
                               where m.member_id = v_uid and m.owner_id = v_inv.owner_id));
end;
$$;

-- On success: {"owner_id", "owner_email", "joined": true|false}. joined=false means "already in it".
-- The caller's next sync sends its old epoch, gets reset=true and pulls the owner's household.
create or replace function reoyenza.accept_invite(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := reoyenza.invite_normalize(p_code);
  v_inv reoyenza.invites;
  v_cur uuid;
begin
  if v_uid is null then
    raise exception 'signed_out' using errcode = '28000';
  end if;
  if reoyenza.invite_braked(v_uid) then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  select * into v_inv from reoyenza.invites i where i.code = v_code;
  if not found then
    perform reoyenza.invite_failed(v_uid);
    return jsonb_build_object('error', 'invalid_code');
  end if;
  if v_inv.expires_at <= now() then
    return jsonb_build_object('error', 'expired');
  end if;
  if v_inv.owner_id = v_uid then
    return jsonb_build_object('error', 'own_invite');
  end if;

  perform reoyenza.household_lock(v_inv.owner_id);

  select m.owner_id into v_cur from reoyenza.members m where m.member_id = v_uid;
  if v_cur = v_inv.owner_id then
    return jsonb_build_object('owner_id', v_inv.owner_id, 'joined', false,
      'owner_email', (select u.email from auth.users u where u.id = v_inv.owner_id));
  end if;
  if v_cur is not null then
    return jsonb_build_object('error', 'in_other_household');
  end if;
  if exists (select 1 from reoyenza.members m where m.owner_id = v_uid) then
    return jsonb_build_object('error', 'has_members');
  end if;
  -- The inviter joined someone else after making the code: the code is dead.
  if exists (select 1 from reoyenza.members m where m.member_id = v_inv.owner_id) then
    delete from reoyenza.invites where owner_id = v_inv.owner_id;
    return jsonb_build_object('error', 'invalid_code');
  end if;
  if (select count(*) from reoyenza.members m where m.owner_id = v_inv.owner_id) >= 4 then
    return jsonb_build_object('error', 'household_full');
  end if;

  insert into reoyenza.members (member_id, owner_id) values (v_uid, v_inv.owner_id);
  delete from reoyenza.invites where owner_id = v_uid;  -- a member cannot invite; drop any code they had
  return jsonb_build_object('owner_id', v_inv.owner_id, 'joined', true,
    'owner_email', (select u.email from auth.users u where u.id = v_inv.owner_id));
end;
$$;

-- ---------------------------------------------------------------- members

-- [{user_id, email, role: owner|member, you}], owner first, then members by join time.
create or replace function reoyenza.list_members()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_home uuid;
begin
  if v_uid is null then
    raise exception 'signed_out' using errcode = '28000';
  end if;
  v_home := coalesce((select m.owner_id from reoyenza.members m where m.member_id = v_uid), v_uid);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'user_id', p.id, 'email', u.email, 'role', p.role, 'you', p.id = v_uid) order by p.ord, p.at), '[]'::jsonb)
      from (select v_home as id, 'owner' as role, 0 as ord, null::timestamptz as at
            union all
            select m.member_id, 'member', 1, m.created_at from reoyenza.members m where m.owner_id = v_home) p
      left join auth.users u on u.id = p.id);
end;
$$;

create or replace function reoyenza.remove_member(p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'signed_out' using errcode = '28000';
  end if;
  perform reoyenza.household_lock(v_uid);
  delete from reoyenza.members where member_id = p_member and owner_id = v_uid;
  if not found then
    raise exception 'not_owner' using errcode = '42501';
  end if;
end;
$$;

create or replace function reoyenza.leave_household()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
begin
  if v_uid is null then
    raise exception 'signed_out' using errcode = '28000';
  end if;
  select m.owner_id into v_owner from reoyenza.members m where m.member_id = v_uid;
  if v_owner is null then
    raise exception 'not_member' using errcode = '42501';
  end if;
  perform reoyenza.household_lock(v_owner);
  delete from reoyenza.members where member_id = v_uid;
end;
$$;

-- ---------------------------------------------------------------- grants

revoke execute on function reoyenza.invite_normalize(text) from public, anon, authenticated;
revoke execute on function reoyenza.invite_new_code() from public, anon, authenticated;
revoke execute on function reoyenza.invite_braked(uuid) from public, anon, authenticated;
revoke execute on function reoyenza.invite_failed(uuid) from public, anon, authenticated;
revoke execute on function reoyenza.household_lock(uuid) from public, anon, authenticated;

revoke execute on function reoyenza.create_invite(boolean) from public, anon;
revoke execute on function reoyenza.revoke_invite() from public, anon;
revoke execute on function reoyenza.preview_invite(text) from public, anon;
revoke execute on function reoyenza.accept_invite(text) from public, anon;
revoke execute on function reoyenza.list_members() from public, anon;
revoke execute on function reoyenza.remove_member(uuid) from public, anon;
revoke execute on function reoyenza.leave_household() from public, anon;

grant execute on function reoyenza.create_invite(boolean) to authenticated;
grant execute on function reoyenza.revoke_invite() to authenticated;
grant execute on function reoyenza.preview_invite(text) to authenticated;
grant execute on function reoyenza.accept_invite(text) to authenticated;
grant execute on function reoyenza.list_members() to authenticated;
grant execute on function reoyenza.remove_member(uuid) to authenticated;
grant execute on function reoyenza.leave_household() to authenticated;
