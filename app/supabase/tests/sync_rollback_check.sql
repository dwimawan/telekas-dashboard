-- Rollback-only check of reoyenza sync/erase. Paste into the Supabase SQL Editor and Run.
-- It ALWAYS ends in an error "ROLLBACK_OK ...": that error aborts the block, so nothing persists.
-- After 20261205100000_reoyenza_space_access.sql step 02 reads "member_pull=none": a member sees no space until
-- the owner grants it (space_access); all other steps are unchanged.
do $t$
declare
  o uuid := gen_random_uuid(); m uuid := gen_random_uuid(); s uuid := gen_random_uuid();
  r jsonb; e1 text; e2 text; n int; out text := '';
  ts text := '2026-01-01T00:00:00Z';
begin
  insert into auth.users (instance_id, id, aud, role, email) values
    ('00000000-0000-0000-0000-000000000000', o, 'authenticated', 'authenticated', 'o-' || o || '@test.invalid'),
    ('00000000-0000-0000-0000-000000000000', m, 'authenticated', 'authenticated', 'm-' || m || '@test.invalid'),
    ('00000000-0000-0000-0000-000000000000', s, 'authenticated', 'authenticated', 's-' || s || '@test.invalid');
  insert into reoyenza.members (member_id, owner_id) values (m, o);
  begin insert into reoyenza.members (member_id, owner_id) values (s, m); out := out || '01 nested=ALLOWED(bad); ';
  exception when check_violation then out := out || '01 nested=blocked; '; end;

  set local role authenticated;

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  r := reoyenza.sync(0, jsonb_build_array(
    jsonb_build_object('collection','spaces','id','s1','data',jsonb_build_object('n','owner'),'updatedAt',ts),
    jsonb_build_object('collection','settings','id','user','data',jsonb_build_object('who','owner'),'updatedAt',ts)), null);
  e1 := r->>'epoch';

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  r := reoyenza.sync(0, jsonb_build_array(
    jsonb_build_object('collection','transactions','id','t1','data',jsonb_build_object('a',1),'updatedAt',ts),
    jsonb_build_object('collection','settings','id','user','data',jsonb_build_object('who','member'),'updatedAt',ts)), null);
  out := out || '02 member_pull=' || (select coalesce(string_agg(x->>'collection', ',' order by x->>'collection'), 'none') from jsonb_array_elements(r->'changes') x) || ' same_epoch=' || (r->>'epoch' = e1)::text || '; ';

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  r := reoyenza.sync(0, '[]', e1);
  out := out || '03 owner_pull=' || (select string_agg((x->>'collection') || ':' || coalesce(x->'data'->>'who', x->>'id'), ',' order by x->>'collection') from jsonb_array_elements(r->'changes') x) || '; ';
  perform reoyenza.sync(0, jsonb_build_array(jsonb_build_object('collection','spaces','id','s1','data',jsonb_build_object('n','stale'),'updatedAt','2025-01-01T00:00:00Z')), e1);
  out := out || '04 lww_keeps=' || (select data->>'n' from reoyenza.records where collection = 'spaces' and id = 's1') || '; ';

  perform set_config('request.jwt.claims', json_build_object('sub', s, 'role', 'authenticated')::text, true);
  r := reoyenza.sync(0, '[]', null);
  select count(*) into n from reoyenza.records;
  out := out || '05 stranger_pull=' || jsonb_array_length(r->'changes') || ' visible=' || n || '; ';
  begin insert into reoyenza.records (user_id, collection, id, data, updated_at) values (o, 'spaces', 'evil', '{}', now()); out := out || '06 stranger_insert=ALLOWED(bad); ';
  exception when insufficient_privilege then out := out || '06 stranger_insert=blocked; '; end;
  begin insert into reoyenza.members (member_id, owner_id) values (s, o); out := out || '07 self_join=ALLOWED(bad); ';
  exception when insufficient_privilege then out := out || '07 self_join=blocked; '; end;
  begin perform 1 from public.transactions limit 1; out := out || '08 telekas_read=ALLOWED(bad); ';
  exception when insufficient_privilege then out := out || '08 telekas_read=blocked; '; end;

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  delete from reoyenza.records where user_id = o; get diagnostics n = row_count;
  out := out || '09 member_hard_delete_rows=' || n || '; ';
  begin perform reoyenza.erase(); out := out || '10 member_erase=ALLOWED(bad); ';
  exception when insufficient_privilege then out := out || '10 member_erase=' || sqlerrm || '; '; end;

  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated')::text, true);
  perform reoyenza.erase();
  select count(*) into n from reoyenza.records;
  out := out || '11 after_erase_owner_visible=' || n || '; ';

  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  r := reoyenza.sync(99, jsonb_build_array(jsonb_build_object('collection','transactions','id','t1','data',jsonb_build_object('a',1),'updatedAt',ts)), e1);
  e2 := r->>'epoch';
  select count(*) into n from reoyenza.records where collection <> 'settings';
  out := out || '12 stale_push reset=' || (r->>'reset') || ' new_epoch=' || (e2 <> e1)::text || ' written=' || n || '; ';

  reset role;
  delete from reoyenza.members where member_id = m;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  r := reoyenza.sync(0, '[]', e2);
  out := out || '13 removed_member reset=' || (r->>'reset') || '; ';
  r := reoyenza.sync(0, '[]', r->>'epoch');
  out := out || '14 removed_member_pull=' || (select coalesce(string_agg((x->>'collection') || ':' || coalesce(x->'data'->>'who', x->>'id'), ','), 'none') from jsonb_array_elements(r->'changes') x);

  raise exception 'ROLLBACK_OK %', out;
end
$t$;
