-- re-oyenza: the Telegram bot (telekas-bot) writes into the household (TELEKAS_MIGRATION_DESIGN.md §7).
-- The bot calls these RPCs with its secret key (role service_role) and the header Content-Profile: reoyenza.
-- Nothing here is reachable with the anon or authenticated roles.
-- After applying, run app/supabase/scripts/telegram_bot_seed.sql to link the Telegram users and wallet aliases.

-- Which re-oyenza account a Telegram user writes as. `name` is shown as "By:" in bot replies.
create table reoyenza.telegram_links (
  telegram_user_id text primary key check (telegram_user_id ~ '^[0-9]{1,20}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 64),
  created_at timestamptz not null default now()
);

-- Bot "source" words (lower case) → wallet id in the owner's household. for_user null = anyone in the household.
-- Without an alias the bot matches a wallet by name; anything else goes to wallet "Lainnya", flagged for review.
create table reoyenza.bot_wallet_aliases (
  owner_id uuid not null references auth.users(id) on delete cascade,
  alias text not null check (alias = lower(alias) and char_length(alias) between 1 and 64),
  for_user uuid references auth.users(id) on delete cascade,
  wallet_id text not null,
  constraint bot_wallet_aliases_key unique nulls not distinct (owner_id, alias, for_user)
);

-- One-time /undo confirmations (the token is the inline button's callback data).
create table reoyenza.bot_undo (
  token uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  record_id text not null,
  telegram_user_id text not null,
  telegram_chat_id text not null,
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz
);

alter table reoyenza.telegram_links enable row level security;
alter table reoyenza.bot_wallet_aliases enable row level security;
alter table reoyenza.bot_undo enable row level security;
revoke all on reoyenza.telegram_links, reoyenza.bot_wallet_aliases, reoyenza.bot_undo from public, anon, authenticated;

-- ---------------------------------------------------------------- internal helpers

create or replace function reoyenza.bot_iso(p_at timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;

-- Linked account, its household owner and display name; all null when the Telegram user is not linked.
create or replace function reoyenza.bot_link(p_telegram_user text, out o_user uuid, out o_owner uuid, out o_name text)
language sql
stable
set search_path = ''
as $$
  select l.user_id, coalesce(m.owner_id, l.user_id), l.name
    from reoyenza.telegram_links l
    left join reoyenza.members m on m.member_id = l.user_id
   where l.telegram_user_id = p_telegram_user;
$$;

-- The space bot entries go to: the household's oldest non-sample space.
create or replace function reoyenza.bot_space(p_owner uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select r.id from reoyenza.records r
   where r.user_id = p_owner and r.collection = 'spaces' and not r.deleted
     and not coalesce((r.data->>'sample')::boolean, false)
   order by coalesce(r.data->>'createdAt', ''), r.id
   limit 1;
$$;

-- A transaction record in the bot's old row shape (lib/transactions.js toBot).
create or replace function reoyenza.bot_row(p_owner uuid, p_data jsonb, p_name text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_data->>'id',
    'tanggalTransaksi', to_char((p_data->>'date')::timestamptz at time zone 'Asia/Jakarta', 'DD/MM/YYYY'),
    'jenis', case p_data->>'type' when 'income' then 'Pemasukan' else 'Pengeluaran' end,
    'nominal', (p_data->>'amount')::numeric,
    'kategori', coalesce((select c.data->>'name' from reoyenza.records c
                           where c.user_id = p_owner and c.collection = 'categories' and c.id = p_data->>'categoryId' and not c.deleted),
                         'Other Category'),
    'keterangan', coalesce(p_data->>'title', ''),
    'sof', coalesce((select w.data->>'name' from reoyenza.records w
                      where w.user_id = p_owner and w.collection = 'wallets' and w.id = p_data->>'walletId' and not w.deleted), ''),
    'sumberData', case p_data->>'source' when 'chat' then 'Telegram' when 'import' then 'Migrasi telekas' else 'Aplikasi' end,
    'createdBy', p_name,
    'timestamp', to_char(coalesce(p_data->>'createdAt', p_data->>'date')::timestamptz at time zone 'Asia/Jakarta',
                         'DD/MM/YYYY HH24:MI:SS') || ' WIB');
$$;

-- ---------------------------------------------------------------- bot RPCs

-- One parsed Telegram line → one transaction. Id tg-<bot>-<update>-<position>, so a Telegram retry of the
-- same update returns {duplicate: true} (also after /undo deleted it). Unlinked user → {error: "not_linked"}.
create or replace function reoyenza.bot_add_transaction(
  p_telegram_user text, p_bot text, p_update bigint, p_position int,
  p_date date, p_jenis text, p_nominal bigint, p_kategori text, p_keterangan text, p_sof text,
  p_chat text default null, p_message bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid; v_owner uuid; v_name text;
  v_now timestamptz := now();
  v_iso text := reoyenza.bot_iso(now());
  v_id text; v_space text; v_kind text; v_wallet text; v_cat text; v_cat_name text; v_flag text; v_at timestamptz; v_data jsonb;
  v_sof text := btrim(coalesce(p_sof, ''));
  v_kat text := btrim(coalesce(p_kategori, ''));
begin
  if p_jenis is null or p_jenis not in ('Pengeluaran', 'Pemasukan') or p_nominal is null or p_nominal < 0 or p_nominal > 9007199254740991
     or p_date is null or p_update is null or p_position is null or p_position < 0 or coalesce(p_bot, '') !~ '^[0-9]{1,20}$' then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  select l.o_user, l.o_owner, l.o_name into v_user, v_owner, v_name from reoyenza.bot_link(p_telegram_user) l;
  if v_user is null then
    return jsonb_build_object('error', 'not_linked');
  end if;

  -- Same key as reoyenza.sync(): a device pulling right now cannot skip this row's seq.
  perform pg_advisory_xact_lock(hashtextextended('reoyenza:' || v_owner::text, 0));

  v_id := format('tg-%s-%s-%s', p_bot, p_update, p_position);
  if exists (select 1 from reoyenza.records r where r.user_id = v_owner and r.collection = 'transactions' and r.id = v_id) then
    return jsonb_build_object('duplicate', true);
  end if;
  v_space := reoyenza.bot_space(v_owner);
  if v_space is null then
    return jsonb_build_object('error', 'no_space');
  end if;
  v_kind := case p_jenis when 'Pemasukan' then 'income' else 'expense' end;

  -- Wallet: alias (the user's own first), then same name, then "Lainnya" (flagged).
  select a.wallet_id into v_wallet
    from reoyenza.bot_wallet_aliases a
    join reoyenza.records w on w.user_id = v_owner and w.collection = 'wallets' and w.id = a.wallet_id
                           and not w.deleted and w.data->>'spaceId' = v_space
   where a.owner_id = v_owner and a.alias = lower(v_sof) and (a.for_user is null or a.for_user = v_user)
   order by a.for_user is null
   limit 1;
  if v_wallet is null and v_sof <> '' then
    select w.id into v_wallet from reoyenza.records w
     where w.user_id = v_owner and w.collection = 'wallets' and not w.deleted and w.data->>'spaceId' = v_space
       and lower(w.data->>'name') = lower(v_sof)
     order by w.id limit 1;
  end if;
  if v_wallet is null then
    v_flag := format('sumber "%s" tidak dikenal', v_sof);
    select w.id into v_wallet from reoyenza.records w
     where w.user_id = v_owner and w.collection = 'wallets' and not w.deleted and w.data->>'spaceId' = v_space
       and lower(w.data->>'name') = 'lainnya'
     order by w.id limit 1;
    if v_wallet is null then
      v_wallet := 'tkw-lainnya';
      insert into reoyenza.records as t (user_id, collection, id, data, deleted, updated_at)
      values (v_owner, 'wallets', v_wallet,
              jsonb_build_object('id', v_wallet, 'spaceId', v_space, 'name', 'Lainnya', 'type', 'cash', 'emoji', '💵',
                                 'color', '#22C55E', 'createdAt', v_iso, 'updatedAt', v_iso),
              false, v_now)
      on conflict (user_id, collection, id) do update
        set data = excluded.data, deleted = false, updated_at = excluded.updated_at, seq = nextval('reoyenza.records_seq')
        where t.deleted;
    end if;
  end if;

  -- Category: the Phase 1 merges, then same name and kind, else create it. Income the app does not know → Other Income.
  v_cat_name := case
    when v_kind = 'income' then coalesce(nullif(v_kat, ''), 'Other Income')
    when v_kat = 'Food & Beverage' then 'Food & Drink'
    when v_kat = 'Utilities' then 'Bills & Utilities'
    when v_kat = 'Healthcare' then 'Health'
    when v_kat = 'Rent' then 'Housing'
    else coalesce(nullif(v_kat, ''), 'Other Category') end;
  select c.id into v_cat from reoyenza.records c
   where c.user_id = v_owner and c.collection = 'categories' and not c.deleted and c.data->>'spaceId' = v_space
     and c.data->>'kind' = v_kind and lower(c.data->>'name') = lower(v_cat_name)
   order by c.id limit 1;
  if v_cat is null and v_kind = 'income' and v_cat_name <> 'Other Income' then
    v_cat_name := 'Other Income';
    select c.id into v_cat from reoyenza.records c
     where c.user_id = v_owner and c.collection = 'categories' and not c.deleted and c.data->>'spaceId' = v_space
       and c.data->>'kind' = v_kind and lower(c.data->>'name') = 'other income'
     order by c.id limit 1;
  end if;
  if v_cat is null then
    v_cat := 'tkc-' || v_kind || '-'
             || coalesce(nullif(trim(both '-' from regexp_replace(lower(v_cat_name), '[^a-z0-9]+', '-', 'g')), ''), 'lain');
    insert into reoyenza.records as t (user_id, collection, id, data, deleted, updated_at)
    values (v_owner, 'categories', v_cat,
            jsonb_build_object('id', v_cat, 'spaceId', v_space, 'kind', v_kind, 'name', v_cat_name, 'emoji', '🏷️',
                               'color', '#A1A1AA', 'createdAt', v_iso, 'updatedAt', v_iso),
            false, v_now)
    on conflict (user_id, collection, id) do update
      set data = excluded.data, deleted = false, updated_at = excluded.updated_at, seq = nextval('reoyenza.records_seq')
      where t.deleted;
  end if;

  -- Today's entries keep the time they were sent; back-dated ones (parser date) get 12:00 WIB.
  v_at := case when p_date = (v_now at time zone 'Asia/Jakarta')::date then v_now
               else (p_date + time '12:00') at time zone 'Asia/Jakarta' end;

  v_data := jsonb_strip_nulls(jsonb_build_object(
    'id', v_id, 'spaceId', v_space, 'createdAt', v_iso, 'updatedAt', v_iso,
    'type', v_kind, 'amount', p_nominal, 'title', nullif(btrim(coalesce(p_keterangan, '')), ''),
    'categoryId', v_cat, 'walletId', v_wallet,
    'note', case when v_flag is not null then '[cek bot] ' || v_flag end,
    'date', reoyenza.bot_iso(v_at), 'source', 'chat',
    'externalRef', case when p_chat is not null and p_message is not null then format('telegram:%s:%s', p_chat, p_message) end,
    'checkedAt', case when v_flag is null then v_iso end,
    'createdBy', v_user));
  insert into reoyenza.records (user_id, collection, id, data, deleted, updated_at)
  values (v_owner, 'transactions', v_id, v_data, false, v_now);

  return reoyenza.bot_row(v_owner, v_data, v_name) || jsonb_build_object('flagged', v_flag is not null);
end;
$$;

-- Reports and /riwayat: everything this person recorded (bot, app, migrated), oldest recorded first.
create or replace function reoyenza.bot_transactions(p_telegram_user text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid; v_owner uuid; v_name text;
begin
  select l.o_user, l.o_owner, l.o_name into v_user, v_owner, v_name from reoyenza.bot_link(p_telegram_user) l;
  if v_user is null then
    return jsonb_build_object('error', 'not_linked');
  end if;
  return (
    select coalesce(jsonb_agg(reoyenza.bot_row(v_owner, r.data, v_name) order by r.data->>'createdAt', r.seq), '[]'::jsonb)
      from reoyenza.records r
     where r.user_id = v_owner and r.collection = 'transactions' and not r.deleted
       and r.data->>'createdBy' = v_user::text and r.data->>'type' in ('expense', 'income'));
end;
$$;

-- /undo step 1: the person's latest Telegram entry (source "chat") plus a 10-minute token; null when there is none.
-- Entries made in the app or migrated from telekas are never offered.
create or replace function reoyenza.bot_undo_prepare(p_telegram_user text, p_chat text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid; v_owner uuid; v_name text; v_id text; v_data jsonb; v_token uuid;
begin
  if coalesce(p_chat, '') = '' then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  select l.o_user, l.o_owner, l.o_name into v_user, v_owner, v_name from reoyenza.bot_link(p_telegram_user) l;
  if v_user is null then
    return jsonb_build_object('error', 'not_linked');
  end if;
  select r.id, r.data into v_id, v_data from reoyenza.records r
   where r.user_id = v_owner and r.collection = 'transactions' and not r.deleted
     and r.data->>'createdBy' = v_user::text and r.data->>'source' = 'chat'
   order by r.data->>'createdAt' desc, r.seq desc
   limit 1;
  if v_id is null then
    return null;
  end if;
  delete from reoyenza.bot_undo where expires_at < now() - interval '1 day';
  insert into reoyenza.bot_undo (owner_id, record_id, telegram_user_id, telegram_chat_id)
  values (v_owner, v_id, p_telegram_user, p_chat)
  returning token into v_token;
  return reoyenza.bot_row(v_owner, v_data, v_name) || jsonb_build_object('token', v_token);
end;
$$;

-- /undo step 2: soft-delete (same as a delete from the app, so devices drop it on their next pull).
-- False when the token is unknown, used, expired, from another user or chat, or the entry is gone.
create or replace function reoyenza.bot_undo_confirm(p_token uuid, p_telegram_user text, p_chat text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  u reoyenza.bot_undo;
  v_user uuid; v_owner uuid; v_name text; v_n int;
begin
  select * into u from reoyenza.bot_undo where token = p_token for update;
  if not found or u.used_at is not null or u.expires_at <= now()
     or u.telegram_user_id is distinct from p_telegram_user or u.telegram_chat_id is distinct from p_chat then
    return false;
  end if;
  select l.o_user, l.o_owner, l.o_name into v_user, v_owner, v_name from reoyenza.bot_link(p_telegram_user) l;
  if v_user is null or v_owner <> u.owner_id then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('reoyenza:' || v_owner::text, 0));
  update reoyenza.records
     set deleted = true, data = null, updated_at = now(), seq = nextval('reoyenza.records_seq')
   where user_id = v_owner and collection = 'transactions' and id = u.record_id and not deleted
     and data->>'createdBy' = v_user::text;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    return false;
  end if;
  update reoyenza.bot_undo set used_at = now() where token = p_token;
  return true;
end;
$$;

-- ---------------------------------------------------------------- grants

revoke execute on function reoyenza.bot_iso(timestamptz) from public, anon, authenticated;
revoke execute on function reoyenza.bot_link(text) from public, anon, authenticated;
revoke execute on function reoyenza.bot_space(uuid) from public, anon, authenticated;
revoke execute on function reoyenza.bot_row(uuid, jsonb, text) from public, anon, authenticated;
revoke execute on function reoyenza.bot_add_transaction(text, text, bigint, int, date, text, bigint, text, text, text, text, bigint) from public, anon, authenticated;
revoke execute on function reoyenza.bot_transactions(text) from public, anon, authenticated;
revoke execute on function reoyenza.bot_undo_prepare(text, text) from public, anon, authenticated;
revoke execute on function reoyenza.bot_undo_confirm(uuid, text, text) from public, anon, authenticated;

grant usage on schema reoyenza to service_role;
grant execute on function reoyenza.bot_add_transaction(text, text, bigint, int, date, text, bigint, text, text, text, text, bigint) to service_role;
grant execute on function reoyenza.bot_transactions(text) to service_role;
grant execute on function reoyenza.bot_undo_prepare(text, text) to service_role;
grant execute on function reoyenza.bot_undo_confirm(uuid, text, text) to service_role;

notify pgrst, 'reload schema';
