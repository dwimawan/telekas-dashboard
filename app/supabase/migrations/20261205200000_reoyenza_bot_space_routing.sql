-- re-oyenza: the Telegram bot routes each entry to a space (SPACE_PRIVACY_DESIGN.md §5, decision D4).
-- Apply BEFORE scripts/space_split.sql. Works before and after the split:
--   wallet = alias (DK → Dompet Keluarga) → same name in the sender's own space → same name in another space the
--   sender can see → "Lainnya" in the sender's own space (flagged). The entry goes into that wallet's space.
-- The sender's own space is telegram_links.space_id (set by the split script), else the household's oldest space.
-- bot_add_transaction keeps its signature, so telekas-bot needs no change.

alter table reoyenza.telegram_links add column space_id text;

-- Adds o_space (the sender's own space). The other bot functions select only the columns they need.
drop function reoyenza.bot_link(text);
create function reoyenza.bot_link(p_telegram_user text, out o_user uuid, out o_owner uuid, out o_name text, out o_space text)
language sql
stable
set search_path = ''
as $$
  select l.user_id, coalesce(m.owner_id, l.user_id), l.name, l.space_id
    from reoyenza.telegram_links l
    left join reoyenza.members m on m.member_id = l.user_id
   where l.telegram_user_id = p_telegram_user;
$$;
revoke execute on function reoyenza.bot_link(text) from public, anon, authenticated;

-- Whether a household user may see a space (the owner sees all). Same rule as can_see(), without auth.uid().
create or replace function reoyenza.bot_can_see(p_owner uuid, p_user uuid, p_space text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_user = p_owner
      or exists (select 1 from reoyenza.space_access a where a.owner_id = p_owner and a.member_id = p_user and a.space_id = p_space);
$$;
revoke execute on function reoyenza.bot_can_see(uuid, uuid, text) from public, anon, authenticated;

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
  v_user uuid; v_owner uuid; v_name text; v_home text;
  v_now timestamptz := now();
  v_iso text := reoyenza.bot_iso(now());
  v_id text; v_space text; v_kind text; v_wallet text; v_cat text; v_cat_name text; v_flag text; v_at timestamptz; v_data jsonb;
  v_sof text := btrim(coalesce(p_sof, ''));
  v_kat text := btrim(coalesce(p_kategori, ''));
  v_slug text;
begin
  if p_jenis is null or p_jenis not in ('Pengeluaran', 'Pemasukan') or p_nominal is null or p_nominal < 0 or p_nominal > 9007199254740991
     or p_date is null or p_update is null or p_position is null or p_position < 0 or coalesce(p_bot, '') !~ '^[0-9]{1,20}$' then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  select l.o_user, l.o_owner, l.o_name, l.o_space into v_user, v_owner, v_name, v_home from reoyenza.bot_link(p_telegram_user) l;
  if v_user is null then
    return jsonb_build_object('error', 'not_linked');
  end if;

  -- Same key as reoyenza.sync(): a device pulling right now cannot skip this row's seq.
  perform pg_advisory_xact_lock(hashtextextended('reoyenza:' || v_owner::text, 0));

  v_id := format('tg-%s-%s-%s', p_bot, p_update, p_position);
  if exists (select 1 from reoyenza.records r where r.user_id = v_owner and r.collection = 'transactions' and r.id = v_id) then
    return jsonb_build_object('duplicate', true);
  end if;
  -- The sender's own space: the linked one while it exists and they can see it, else the oldest space.
  if v_home is null or not reoyenza.bot_can_see(v_owner, v_user, v_home) or not exists (
       select 1 from reoyenza.records r where r.user_id = v_owner and r.collection = 'spaces' and r.id = v_home and not r.deleted) then
    v_home := reoyenza.bot_space(v_owner);
  end if;
  if v_home is null then
    return jsonb_build_object('error', 'no_space');
  end if;
  v_kind := case p_jenis when 'Pemasukan' then 'income' else 'expense' end;

  -- Wallet: alias (the user's own first) → same name in the own space → same name in another visible space → Lainnya.
  select a.wallet_id, w.data->>'spaceId' into v_wallet, v_space
    from reoyenza.bot_wallet_aliases a
    join reoyenza.records w on w.user_id = v_owner and w.collection = 'wallets' and w.id = a.wallet_id and not w.deleted
   where a.owner_id = v_owner and a.alias = lower(v_sof) and (a.for_user is null or a.for_user = v_user)
     and reoyenza.bot_can_see(v_owner, v_user, w.data->>'spaceId')
   order by a.for_user is null
   limit 1;
  if v_wallet is null and v_sof <> '' then
    select w.id, w.data->>'spaceId' into v_wallet, v_space from reoyenza.records w
     where w.user_id = v_owner and w.collection = 'wallets' and not w.deleted
       and lower(w.data->>'name') = lower(v_sof)
       and reoyenza.bot_can_see(v_owner, v_user, w.data->>'spaceId')
       and exists (select 1 from reoyenza.records s where s.user_id = v_owner and s.collection = 'spaces' and s.id = w.data->>'spaceId' and not s.deleted)
     order by (w.data->>'spaceId' = v_home) desc, w.id
     limit 1;
  end if;
  if v_wallet is null then
    v_flag := format('sumber "%s" tidak dikenal', v_sof);
    v_space := v_home;
    select w.id into v_wallet from reoyenza.records w
     where w.user_id = v_owner and w.collection = 'wallets' and not w.deleted and w.data->>'spaceId' = v_space
       and lower(w.data->>'name') = 'lainnya'
     order by w.id limit 1;
    if v_wallet is null then
      v_wallet := case when exists (select 1 from reoyenza.records r where r.user_id = v_owner and r.collection = 'wallets' and r.id = 'tkw-lainnya'
                                      and (r.deleted or r.data->>'spaceId' = v_space))
                       then 'tkw-lainnya' else 'tkw-lainnya@' || v_space end;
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

  -- Category in the entry's space: the Phase 1 merges, then same name and kind, else create it.
  -- Income the app does not know → Other Income.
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
    v_slug := coalesce(nullif(trim(both '-' from regexp_replace(lower(v_cat_name), '[^a-z0-9]+', '-', 'g')), ''), 'lain');
    -- Ids are unique per household, not per space: the space is part of the id.
    v_cat := left(format('tkc-%s-%s@%s', v_kind, v_slug, v_space), 128);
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
revoke execute on function reoyenza.bot_add_transaction(text, text, bigint, int, date, text, bigint, text, text, text, text, bigint) from public, anon, authenticated;
grant execute on function reoyenza.bot_add_transaction(text, text, bigint, int, date, text, bigint, text, text, text, text, bigint) to service_role;

notify pgrst, 'reload schema';
