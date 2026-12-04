-- Rollback-only check of per-space privacy. Paste into the Supabase SQL Editor and Run after
-- 20261205100000_reoyenza_space_access.sql. It ALWAYS ends in an error "ROLLBACK_OK ...": that error aborts
-- the block, so nothing persists. Every step should read as expected (no "(bad)"); expected values at the bottom.
do $t$
declare
  o uuid := gen_random_uuid();  -- owner
  m uuid := gen_random_uuid();  -- member with access to s1
  n uuid := gen_random_uuid();  -- member with no access
  r jsonb; em text; e2 text; n_ int; seq0 bigint; out text := '';
  ids text;
begin
  insert into auth.users (instance_id, id, aud, role, email)
  select '00000000-0000-0000-0000-000000000000'::uuid, v.id, 'authenticated', 'authenticated', v.tag || '-' || v.id || '@test.invalid'
    from (values (o,'o'),(m,'m'),(n,'n')) v(id, tag);
  insert into reoyenza.members (member_id, owner_id) values (m, o), (n, o);

  set local role authenticated;

  -- owner: two spaces, a wallet and a transaction in each
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  perform reoyenza.sync(0, jsonb_build_array(
    jsonb_build_object('collection','spaces','id','t-s1','data',jsonb_build_object('id','t-s1','name','Keluarga','emoji','👪'),'updatedAt','2026-01-01T00:00:00Z'),
    jsonb_build_object('collection','spaces','id','t-s2','data',jsonb_build_object('id','t-s2','name','Alex','emoji','👨'),'updatedAt','2026-01-01T00:00:00Z'),
    jsonb_build_object('collection','wallets','id','t-w1','data',jsonb_build_object('id','t-w1','spaceId','t-s1','name','DK'),'updatedAt','2026-01-01T00:00:00Z'),
    jsonb_build_object('collection','wallets','id','t-w2','data',jsonb_build_object('id','t-w2','spaceId','t-s2','name','BRI'),'updatedAt','2026-01-01T00:00:00Z'),
    jsonb_build_object('collection','transactions','id','t-t1','data',jsonb_build_object('id','t-t1','spaceId','t-s1','amount',1),'updatedAt','2026-01-01T00:00:00Z'),
    jsonb_build_object('collection','transactions','id','t-t2','data',jsonb_build_object('id','t-t2','spaceId','t-s2','amount',2),'updatedAt','2026-01-01T00:00:00Z')), null);
  select string_agg(collection || ':' || id || '=' || coalesce(space_id, '-'), ',' order by collection, id) into ids from reoyenza.records where user_id = o;
  out := out || '01 space_id_set=' || (ids = 'spaces:t-s1=t-s1,spaces:t-s2=t-s2,transactions:t-t1=t-s1,transactions:t-t2=t-s2,wallets:t-w1=t-s1,wallets:t-w2=t-s2')::text || '; ';
  out := out || '02 grant_s1=' || reoyenza.grant_space('t-s1', m)::text || ' again=' || reoyenza.grant_space('t-s1', m)::text || '; ';
  begin perform reoyenza.grant_space('nope', m); out := out || '03 grant_missing=ALLOWED(bad); ';
  exception when others then out := out || '03 grant_missing=' || sqlerrm || '; '; end;

  -- member m: sees only s1
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  r := reoyenza.sync(0, '[]', null); em := r->>'epoch';
  select string_agg(x->>'id', ',' order by x->>'id') into ids from jsonb_array_elements(r->'changes') x;
  out := out || '04 m_pull=' || ids || ' epoch_rev=' || (em like '%:1')::text || '; ';
  select count(*) into n_ from reoyenza.records where space_id = 't-s2';
  out := out || '05 m_select_hidden=' || n_ || '; ';
  -- writes into the hidden space are skipped, not errors
  perform reoyenza.sync(0, jsonb_build_array(
    jsonb_build_object('collection','transactions','id','t-t2','data',jsonb_build_object('id','t-t2','spaceId','t-s2','amount',999),'updatedAt','2027-01-01T00:00:00Z'),
    jsonb_build_object('collection','transactions','id','t-t3','data',jsonb_build_object('id','t-t3','spaceId','t-s2','amount',3),'updatedAt','2027-01-01T00:00:00Z'),
    jsonb_build_object('collection','transactions','id','t-t1','data',jsonb_build_object('id','t-t1','spaceId','t-s2','amount',1),'updatedAt','2027-01-01T00:00:00Z'),
    jsonb_build_object('collection','wallets','id','t-w2','deleted',true,'updatedAt','2027-01-01T00:00:00Z')), em);
  -- a space of their own, and a transaction in it
  perform reoyenza.sync(0, jsonb_build_array(
    jsonb_build_object('collection','spaces','id','t-s3','data',jsonb_build_object('id','t-s3','name','Sam','emoji','👩'),'updatedAt','2027-01-01T00:00:00Z'),
    jsonb_build_object('collection','transactions','id','t-t4','data',jsonb_build_object('id','t-t4','spaceId','t-s3','amount',4),'updatedAt','2027-01-01T00:00:00Z'),
    jsonb_build_object('collection','transactions','id','t-t5','data',jsonb_build_object('id','t-t5','spaceId','t-s1','amount',5),'updatedAt','2027-01-01T00:00:00Z')), em);
  select count(*) into n_ from reoyenza.records where id in ('t-s3', 't-t4', 't-t5');
  out := out || '06 m_own_space_and_s1_writes=' || n_ || '; ';
  -- rename and delete of a space are undone
  select seq into seq0 from reoyenza.records where id = 't-s1';
  perform reoyenza.sync(0, jsonb_build_array(
    jsonb_build_object('collection','spaces','id','t-s1','data',jsonb_build_object('id','t-s1','name','Hacked','emoji','x','features',jsonb_build_object('a',true)),'updatedAt','2027-01-02T00:00:00Z')), em);
  select (data->>'name') || '/' || (data->>'emoji') || '/' || coalesce(data->'features'->>'a', '-') || '/' || (seq > seq0)::text into ids from reoyenza.records where id = 't-s1';
  out := out || '07 m_rename=' || ids || '; ';
  perform reoyenza.sync(0, jsonb_build_array(jsonb_build_object('collection','spaces','id','t-s1','deleted',true,'updatedAt','2027-01-03T00:00:00Z')), em);
  select deleted::text || '/' || coalesce(data->>'name', 'null') into ids from reoyenza.records where id = 't-s1';
  out := out || '08 m_delete_space=' || ids || '; ';
  -- deleting a visible transaction works; the tombstone keeps its space
  perform reoyenza.sync(0, jsonb_build_array(jsonb_build_object('collection','transactions','id','t-t5','deleted',true,'updatedAt','2027-01-04T00:00:00Z')), em);
  select deleted::text || '/' || coalesce(space_id, 'null') into ids from reoyenza.records where id = 't-t5';
  out := out || '09 m_delete_tx=' || ids || '; ';
  begin perform reoyenza.grant_space('t-s2', m); out := out || '10 m_grant=ALLOWED(bad); ';
  exception when others then out := out || '10 m_grant=' || sqlerrm || '; '; end;
  begin insert into reoyenza.space_access (owner_id, space_id, member_id) values (o, 't-s2', m); out := out || '11 m_write_access=ALLOWED(bad); ';
  exception when others then out := out || '11 m_write_access=' || sqlerrm || '; '; end;
  begin update reoyenza.records set data = data || '{"spaceId":"t-s2"}' where id = 't-t1'; get diagnostics n_ = row_count;
    out := out || '12 m_direct_move=' || n_ || ' rows(bad); ';
  exception when others then out := out || '12 m_direct_move=' || sqlerrm || '; '; end;

  -- owner: everything still there and untouched
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  select (select (data->>'amount') from reoyenza.records where id = 't-t2') || '/' ||
         (select count(*) from reoyenza.records where id = 't-t3') || '/' ||
         (select data->>'spaceId' from reoyenza.records where id = 't-t1') || '/' ||
         (select (not deleted)::text from reoyenza.records where id = 't-w2') || '/' ||
         (select count(*) from reoyenza.records where id in ('t-s3', 't-t4'))
    into ids;
  out := out || '13 owner_view t2amt/t3/t1space/w2live/sees_m_space=' || ids || '; ';

  -- grant s2: m's device resets and then pulls s2
  out := out || '14 grant_s2=' || reoyenza.grant_space('t-s2', m)::text || '; ';
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  r := reoyenza.sync(500000, '[]', em);
  out := out || '15 m_old_epoch reset=' || (r->>'reset') || '; ';
  e2 := r->>'epoch';
  r := reoyenza.sync(0, '[]', e2);
  select string_agg(x->>'id', ',' order by x->>'id') into ids from jsonb_array_elements(r->'changes') x where not (x->>'deleted')::boolean;
  out := out || '16 m_pull_after_grant=' || ids || '; ';

  -- revoke s2 again: reset, and s2 is gone from the pull
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  out := out || '17 revoke_s2=' || reoyenza.revoke_space('t-s2', m)::text || '; ';
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  r := reoyenza.sync(0, '[]', e2);
  out := out || '18 m_reset_after_revoke=' || (r->>'reset') || '; ';
  r := reoyenza.sync(0, '[]', r->>'epoch');
  select string_agg(x->>'id', ',' order by x->>'id') into ids from jsonb_array_elements(r->'changes') x;
  out := out || '19 m_pull_after_revoke=' || ids || '; ';

  -- member n has no access at all
  perform set_config('request.jwt.claims', json_build_object('sub', n, 'role', 'authenticated')::text, true);
  r := reoyenza.sync(0, '[]', null);
  out := out || '20 n_pull_count=' || jsonb_array_length(r->'changes') || '; ';
  select count(*) into n_ from reoyenza.records;
  out := out || '21 n_select_count=' || n_ || '; ';

  -- removing m drops their grants; the space they made stays with the owner
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  perform reoyenza.remove_member(m);
  select count(*) into n_ from reoyenza.space_access where member_id = m;
  out := out || '22 m_removed access_rows=' || n_ || ' owner_keeps_s3=' || (select count(*) from reoyenza.records where id = 't-s3') || '; ';

  raise exception 'ROLLBACK_OK %', out;
end
$t$;

-- Expected:
-- 01 space_id_set=true; 02 grant_s1=true again=false; 03 grant_missing=no_space;
-- 04 m_pull=t-s1,t-t1,t-w1 epoch_rev=true; 05 m_select_hidden=0;
-- 06 m_own_space_and_s1_writes=3; 07 m_rename=Keluarga/👪/true/true; 08 m_delete_space=false/Keluarga;
-- 09 m_delete_tx=true/t-s1; 10 m_grant=not_owner; 11 m_write_access=permission denied for table space_access;
-- 12 m_direct_move=new row violates row-level security policy for table "records";
-- 13 owner_view t2amt/t3/t1space/w2live/sees_m_space=2/0/t-s1/true/2; 14 grant_s2=true; 15 m_old_epoch reset=true;
-- 16 m_pull_after_grant=t-s1,t-s2,t-s3,t-t1,t-t2,t-t4,t-w1,t-w2; 17 revoke_s2=true; 18 m_reset_after_revoke=true;
-- 19 m_pull_after_revoke=t-s1,t-s3,t-t1,t-t4,t-t5,t-w1; 20 n_pull_count=0; 21 n_select_count=0;
-- 22 m_removed access_rows=0 owner_keeps_s3=1
