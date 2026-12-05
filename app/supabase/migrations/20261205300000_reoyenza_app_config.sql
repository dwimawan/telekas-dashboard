-- App-wide settings that only the app owner may change (one row). First use: which AI provider
-- parses typed and spoken notes. Photos and audio always go to Gemini, whatever is chosen here.
--
-- The owner is the earliest account (the person who set the app up). To hand it to someone else:
--   update reoyenza.app_config set owner_id = (select id from auth.users where email = '<email>');
--
-- No table grants: clients only read and write through the two functions below.
-- The AI server calls reoyenza.ai_settings() with the caller's token, so one round trip both
-- proves the caller is signed in and returns the provider.
create table reoyenza.app_config (
  id boolean primary key default true constraint app_config_single_row check (id),
  owner_id uuid references auth.users(id) on delete set null,
  ai_provider text not null default 'deepseek' constraint app_config_ai_provider check (ai_provider in ('gemini', 'deepseek')),
  updated_at timestamptz not null default now()
);
alter table reoyenza.app_config enable row level security;
revoke all on reoyenza.app_config from anon, authenticated;

insert into reoyenza.app_config (owner_id)
select id from auth.users order by created_at limit 1;

-- Any signed-in user: the current provider and whether they are the app owner.
create or replace function reoyenza.ai_settings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'provider', coalesce((select c.ai_provider from reoyenza.app_config c where c.id), 'deepseek'),
    'owner', coalesce((select c.owner_id = auth.uid() from reoyenza.app_config c where c.id), false)
  );
$$;

-- App owner only.
create or replace function reoyenza.set_ai_provider(p_provider text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (select 1 from reoyenza.app_config c where c.id and c.owner_id = auth.uid()) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if p_provider is null or p_provider not in ('gemini', 'deepseek') then
    raise exception 'bad_provider' using errcode = '22023';
  end if;
  update reoyenza.app_config set ai_provider = p_provider, updated_at = now() where id;
  return reoyenza.ai_settings();
end;
$$;

revoke all on function reoyenza.ai_settings() from public, anon;
revoke all on function reoyenza.set_ai_provider(text) from public, anon;
grant execute on function reoyenza.ai_settings() to authenticated;
grant execute on function reoyenza.set_ai_provider(text) to authenticated;
