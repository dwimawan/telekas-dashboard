-- Rollback-only check of reoyenza household invites. Paste into the Supabase SQL Editor and Run
-- after 20261204000000_reoyenza_household_invites.sql. It ALWAYS ends in an error "ROLLBACK_OK ...":
-- that error aborts the block, so nothing persists. Every step should read as expected (no "(bad)").
do $t$
declare
  o uuid := gen_random_uuid();  -- owner
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d uuid := gen_random_uuid();
  x uuid := gen_random_uuid();  -- full-household reject, then member of s
  s uuid := gen_random_uuid();  -- second owner
  z uuid := gen_random_uuid();  -- brute-forcer
  r jsonb; code1 text; code2 text; ea text; n int; out text := '';
  u uuid;
begin
  insert into auth.users (instance_id, id, aud, role, email)
  select '00000000-0000-0000-0000-000000000000'::uuid, v.id, 'authenticated', 'authenticated', v.tag || '-' || v.id || '@test.invalid'
    from (values (o,'o'),(a,'a'),(b,'b'),(c,'c'),(d,'d'),(x,'x'),(s,'s'),(z,'z')) v(id, tag);

  set local role authenticated;

  -- owner makes a code
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  r := reoyenza.create_invite(false); code1 := r->>'code';
  out := out || '01 code_ok=' || (code1 ~ '^[A-HJ-NP-Z2-9]{6}$')::text || ' people=' || (r->>'members') || '/' || (r->>'limit') || '; ';
  r := reoyenza.create_invite(false);
  out := out || '02 same_code=' || (r->>'code' = code1)::text || '; ';
  r := reoyenza.create_invite(true); code2 := r->>'code';
  out := out || '03 renewed=' || (code2 <> code1)::text || '; ';
  select count(*) into n from reoyenza.invites;
  out := out || '04 owner_sees_rows=' || n || '; ';
  r := reoyenza.accept_invite(code2);
  out := out || '05 own_accept=' || coalesce(r->>'error', 'JOINED(bad)') || '; ';

  -- a previews with messy input, syncs its own data first, then joins
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  select count(*) into n from reoyenza.invites;
  out := out || '06 stranger_sees_rows=' || n || '; ';
  r := reoyenza.preview_invite(lower(substr(code2, 1, 3)) || ' -' || substr(code2, 4));
  out := out || '07 preview owner_ok=' || ((r->>'owner_email') like 'o-%')::text || ' people=' || (r->>'members') || ' full=' || (r->>'full') || ' already=' || (r->>'already_member') || '; ';
  r := reoyenza.sync(0, jsonb_build_array(jsonb_build_object('collection','spaces','id','a-own','data',jsonb_build_object('n','a'),'updatedAt','2026-01-01T00:00:00Z')), null);
  ea := r->>'epoch';
  r := reoyenza.accept_invite(code2);
  out := out || '08 accept joined=' || coalesce(r->>'joined', r->>'error') || ' home_is_owner=' || (reoyenza.household() = o)::text || '; ';
  r := reoyenza.sync(0, '[]', ea);
  out := out || '09 joiner_old_epoch reset=' || (r->>'reset') || '; ';
  r := reoyenza.accept_invite(code2);
  out := out || '10 accept_again joined=' || coalesce(r->>'joined', r->>'error') || '; ';
  begin perform reoyenza.create_invite(false); out := out || '11 member_invite=ALLOWED(bad); ';
  exception when others then out := out || '11 member_invite=' || sqlerrm || '; '; end;
  begin perform reoyenza.remove_member(o); out := out || '12 member_remove=ALLOWED(bad); ';
  exception when others then out := out || '12 member_remove=' || sqlerrm || '; '; end;

  -- fill the household: b, c, d join (5 people), x is refused
  foreach u in array array[b, c, d] loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    perform reoyenza.accept_invite(code2);
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  r := reoyenza.preview_invite(code2);
  out := out || '13 preview_full people=' || (r->>'members') || ' full=' || (r->>'full') || '; ';
  r := reoyenza.accept_invite(code2);
  out := out || '14 sixth=' || coalesce(r->>'error', 'JOINED(bad)') || '; ';

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  r := reoyenza.list_members();
  out := out || '15 list n=' || jsonb_array_length(r) || ' first=' || (r->0->>'role') || ' you=' || (select count(*) from jsonb_array_elements(r) e where (e->>'you')::boolean) || '; ';

  -- second owner s with member x
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  r := reoyenza.create_invite(false);
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  r := reoyenza.accept_invite(r->>'code');
  out := out || '16 x_joins_s=' || coalesce(r->>'joined', r->>'error') || '; ';

  -- o frees a slot, then s (has members) and x (in another household) try o's code
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  perform reoyenza.remove_member(d);
  r := reoyenza.list_members();
  out := out || '17 after_remove people=' || jsonb_array_length(r) || '; ';
  begin perform reoyenza.remove_member(x); out := out || '18 remove_other_households=ALLOWED(bad); ';
  exception when others then out := out || '18 remove_other_households=' || sqlerrm || '; '; end;
  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  r := reoyenza.accept_invite(code2);
  out := out || '19 owner_with_members=' || coalesce(r->>'error', 'JOINED(bad)') || '; ';
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
  r := reoyenza.accept_invite(code2);
  out := out || '20 member_elsewhere=' || coalesce(r->>'error', 'JOINED(bad)') || '; ';

  -- d was removed: back to own household
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  out := out || '21 removed_home_self=' || (reoyenza.household() = d)::text || '; ';

  -- c leaves; leaving twice fails
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform reoyenza.leave_household();
  out := out || '22 left_home_self=' || (reoyenza.household() = c)::text || '; ';
  begin perform reoyenza.leave_household(); out := out || '23 leave_twice=ALLOWED(bad); ';
  exception when others then out := out || '23 leave_twice=' || sqlerrm || '; '; end;

  -- brute force: 10 wrong codes, then the brake
  perform set_config('request.jwt.claims', json_build_object('sub', z, 'role', 'authenticated')::text, true);
  for n in 1..10 loop perform reoyenza.accept_invite('ZZZZZ' || n); end loop;
  r := reoyenza.preview_invite(code2);
  out := out || '24 after_10_bad=' || coalesce(r->>'error', 'ALLOWED(bad)') || '; ';

  -- direct table access and internal helpers are closed
  begin insert into reoyenza.invites (owner_id, code, expires_at) values (z, 'AAAAAA', now() + interval '1 day'); out := out || '25 direct_insert=ALLOWED(bad); ';
  exception when insufficient_privilege then out := out || '25 direct_insert=blocked; '; end;
  begin perform count(*) from reoyenza.invite_attempts; out := out || '26 read_attempts=ALLOWED(bad); ';
  exception when insufficient_privilege then out := out || '26 read_attempts=blocked; '; end;
  begin perform reoyenza.invite_new_code(); out := out || '27 call_helper=ALLOWED(bad); ';
  exception when insufficient_privilege then out := out || '27 call_helper=blocked; '; end;
  begin insert into reoyenza.members (member_id, owner_id) values (z, o); out := out || '28 self_join=ALLOWED(bad); ';
  exception when insufficient_privilege then out := out || '28 self_join=blocked; '; end;

  -- expiry
  reset role;
  update reoyenza.invites set expires_at = now() - interval '1 minute' where owner_id = o;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  r := reoyenza.accept_invite(code2);
  out := out || '29 expired=' || coalesce(r->>'error', 'JOINED(bad)') || '; ';
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  r := reoyenza.create_invite(false);
  out := out || '30 expired_gets_new=' || (r->>'code' <> code2)::text || '; ';
  perform reoyenza.revoke_invite();
  select count(*) into n from reoyenza.invites;
  out := out || '31 revoked_rows=' || n || '; ';

  -- no user
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true);
  begin perform reoyenza.list_members(); out := out || '32 no_user=ALLOWED(bad)';
  exception when others then out := out || '32 no_user=' || sqlerrm; end;

  raise exception 'ROLLBACK_OK %', out;
end
$t$;
