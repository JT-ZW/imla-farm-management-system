alter table public.farmapp_records
  drop constraint farmapp_records_kind_check,
  drop constraint farmapp_records_stock_use_check;

update public.farmapp_records set kind = 'offcuts',
  label = case when label = 'Mushroom spoilage' then 'Mushroom offcuts' else label end
  where kind = 'spoilage';

alter table public.farmapp_records
  add column client_type text,
  add column routed_kg numeric,
  add column dried_kg numeric,
  add column dried_on date,
  add column drying_id text,
  add constraint farmapp_records_kind_check
    check (kind in ('sale', 'expense', 'production', 'batch', 'growth', 'offcuts', 'drying', 'sample', 'home')),
  add constraint farmapp_records_stock_use_check
    check (kind not in ('sample', 'home') or (product = 'mushrooms' and
      (kind = 'home' or batch_id is null) and rate = 0 and
      quantity = trunc(quantity) and grams > 0 and grams = trunc(grams))),
  add constraint farmapp_records_drying_input_check
    check ((kind not in ('drying', 'offcuts') or product = 'mushrooms') and
      (kind <> 'drying' or batch_id is not null) and
      (routed_kg is null or (kind = 'offcuts' and batch_id is not null and routed_kg between 0 and quantity))),
  add constraint farmapp_records_drying_output_check
    check ((dried_kg is null and dried_on is null) or
      (dried_kg is not null and dried_on is not null and dried_on >= record_date and
        dried_kg >= 0.001 and
        dried_kg <= case kind when 'drying' then quantity when 'offcuts' then coalesce(routed_kg, 0) else 0 end)),
  add constraint farmapp_records_dried_sale_check
    check (drying_id is null or (kind = 'sale' and product = 'mushrooms' and
      quantity = 1 and unit is not distinct from 'lot' and length(drying_id) between 1 and 100)),
  add constraint farmapp_records_client_type_check
    check (client_type is null or (kind = 'sale' and client_type in ('corporate', 'individual'))),
  add constraint farmapp_records_drying_link
    foreign key (owner_id, product, drying_id) references public.farmapp_records (owner_id, product, id)
    deferrable initially deferred;

create index farmapp_records_drying_sales_idx on public.farmapp_records (owner_id, drying_id)
  where drying_id is not null;

create function public.farmapp_check_mushroom_stock(caller uuid, check_fresh boolean)
returns void language plpgsql set search_path = ''
as $$
begin
  if exists (
    select 1 from public.farmapp_records sale
    left join public.farmapp_records lot on lot.owner_id = sale.owner_id and lot.id = sale.drying_id
    where sale.owner_id = caller and sale.drying_id is not null
    group by sale.drying_id, lot.kind, lot.dried_kg, lot.dried_on
    having lot.kind is null or lot.kind not in ('drying', 'offcuts') or lot.dried_kg is null or
      min(sale.record_date) < lot.dried_on or sum(sale.quantity * sale.grams) > round(lot.dried_kg * 1000)
  ) then
    raise exception 'Invalid dried stock allocation' using errcode = '23514';
  end if;

  if check_fresh and exists (
    select 1 from public.farmapp_records r where r.owner_id = caller and r.product = 'mushrooms'
      and r.batch_id is not null and r.kind in ('production', 'offcuts', 'drying', 'home')
    group by r.batch_id
    having sum(case when r.kind = 'production' then round(r.quantity * 1000)
      when r.kind in ('offcuts', 'drying') then -round(r.quantity * 1000)
      else -r.quantity * r.grams end) < 0
  ) then
    raise exception 'Invalid fresh stock allocation' using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.farmapp_check_mushroom_stock(uuid, boolean) from public, anon, authenticated;

create or replace function public.farmapp_load_workspace()
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'revision', coalesce(workspace.revision, 0),
    'farm', jsonb_build_object(
      'currency', coalesce(workspace.currency, 'USD'),
      'defaults', coalesce(workspace.sale_defaults, '{}'::jsonb),
      'entries', coalesce((
        select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'id', record.id, 'product', record.product, 'kind', record.kind, 'date', record.record_date,
          'label', record.label, 'quantity', record.quantity, 'rate', record.rate, 'grams', record.grams,
          'batch', coalesce(record.batch_id, ''), 'notes', record.notes, 'unit', record.unit,
          'hens', record.hens, 'cocks', record.cocks, 'eggsSet', record.eggs_set,
          'paymentType', case when record.kind = 'sale' then coalesce(record.payment_type, 'cash') end, 'paidOn', record.paid_on,
          'clientType', record.client_type, 'routedKg', record.routed_kg, 'driedKg', record.dried_kg,
          'driedOn', record.dried_on, 'dryingId', record.drying_id
        )) order by record.record_date, record.id)
        from public.farmapp_records as record where record.owner_id = (select auth.uid())
      ), '[]'::jsonb)
    )
  )
  from (select auth.uid() as owner_id) as caller
  left join public.farmapp_workspaces as workspace on workspace.owner_id = caller.owner_id;
$$;

create or replace function public.farmapp_save_workspace(expected_revision integer, workspace_data jsonb)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  next_revision integer;
begin
  if caller is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if jsonb_typeof(workspace_data->'entries') is distinct from 'array' or
    jsonb_typeof(workspace_data->'defaults') is distinct from 'object' then
    raise exception 'Invalid farm workspace' using errcode = '22023';
  end if;

  insert into public.farmapp_workspaces (owner_id, currency) values (caller, 'USD')
    on conflict (owner_id) do nothing;

  update public.farmapp_workspaces
  set currency = workspace_data->>'currency',
      sale_defaults = workspace_data->'defaults',
      revision = revision + 1,
      updated_at = now()
  where owner_id = caller and revision = expected_revision
  returning revision into next_revision;

  if next_revision is null then
    raise exception 'The farm workspace was changed elsewhere' using errcode = '40001';
  end if;

  delete from public.farmapp_records as record
  where record.owner_id = caller and not exists (
    select 1 from jsonb_array_elements(workspace_data->'entries') as submitted
    where submitted->>'id' = record.id
  );

  insert into public.farmapp_records as record (
    owner_id, id, product, kind, record_date, label, quantity, rate, grams, batch_id, notes, unit, hens, cocks, eggs_set, payment_type, paid_on, client_type, routed_kg, dried_kg, dried_on, drying_id
  )
  select caller, item.id, item.product, item.kind, item.date, item.label, item.quantity, item.rate,
    item.grams, nullif(item.batch, ''), item.notes, item.unit, item.hens, item.cocks, item."eggsSet",
    case when item.kind = 'sale' then coalesce(item."paymentType", 'cash') else item."paymentType" end, item."paidOn",
    item."clientType", item."routedKg", item."driedKg", item."driedOn", item."dryingId"
  from jsonb_to_recordset(workspace_data->'entries') as item(
    id text, product text, kind text, date date, label text, quantity numeric, rate numeric,
    grams numeric, batch text, notes text, unit text, hens integer, cocks integer, "eggsSet" integer, "paymentType" text, "paidOn" date,
    "clientType" text, "routedKg" numeric, "driedKg" numeric, "driedOn" date, "dryingId" text
  )
  on conflict (owner_id, id) do update set
    product = excluded.product, kind = excluded.kind, record_date = excluded.record_date, label = excluded.label,
    quantity = excluded.quantity, rate = excluded.rate, grams = excluded.grams, batch_id = excluded.batch_id,
    notes = excluded.notes, unit = excluded.unit, hens = excluded.hens, cocks = excluded.cocks, eggs_set = excluded.eggs_set,
    payment_type = excluded.payment_type, paid_on = excluded.paid_on,
    client_type = excluded.client_type, routed_kg = excluded.routed_kg, dried_kg = excluded.dried_kg,
    dried_on = excluded.dried_on, drying_id = excluded.drying_id;

  if exists (
    select 1 from public.farmapp_records as child
    left join public.farmapp_records as parent
      on parent.owner_id = child.owner_id and parent.product = child.product and parent.id = child.batch_id
    where child.owner_id = caller and child.batch_id is not null and
      (parent.kind is distinct from 'batch' or (child.kind <> 'expense' and child.record_date < parent.record_date))
  ) then
    raise exception 'Invalid growing batch link' using errcode = '23514';
  end if;

  perform public.farmapp_check_mushroom_stock(caller, true);
  return next_revision;
end;
$$;

create or replace function public.farmapp_load_sales(options jsonb)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  with filters as (
    select auth.uid() as owner, nullif(options->>'product', '') as product,
      options->>'payment' as payment, coalesce(nullif(options->>'from', '')::date, '-infinity'::date) as date_from,
      (options->>'to')::date as date_to, coalesce(options->>'search', '') as search,
      nullif(options->>'batch', '') as batch, coalesce((options->>'oldest')::boolean, false) as oldest,
      greatest(0, coalesce((options->>'page')::integer, 0))::bigint as page_number
  ),
  sales as (
    select r.*, coalesce(r.paid_on, r.record_date) as sale_date, coalesce(r.payment_type, 'cash') as payment
    from public.farmapp_records r cross join filters f
    where r.owner_id = f.owner and r.kind = 'sale' and (f.product is null or r.product = f.product)
      and coalesce(r.paid_on, r.record_date) between f.date_from and f.date_to
  ),
  matching as (
    select r.* from sales r cross join filters f
    left join public.farmapp_records b on b.owner_id = r.owner_id and b.id = r.batch_id
    left join public.farmapp_records lot on lot.owner_id = r.owner_id and lot.id = r.drying_id
    where (f.payment = 'all' or r.payment = f.payment)
      and (f.batch is null or r.batch_id = f.batch or lot.batch_id = f.batch)
      and (f.search = '' or strpos(lower(r.label), f.search) > 0 or strpos(lower(r.notes), f.search) > 0
        or strpos(coalesce(r.client_type, ''), f.search) > 0
        or strpos(lower(coalesce(lot.label, '')), f.search) > 0
        or (r.drying_id is not null and strpos('dried', f.search) > 0)
        or strpos(lower(coalesce(b.label, '')), f.search) > 0 or
        strpos(case r.product when 'mushrooms' then 'mushrooms' when 'covo' then 'covo vegetables'
          when 'chicks' then 'day-old chicks' else 'broiler chickens' end, f.search) > 0)
  ),
  bounds as (
    select count(*) as total, least((select page_number from filters), greatest(0, (count(*) - 1) / 10)) * 10 as start_at
    from matching
  ),
  visible as (
    select r.* from matching r cross join filters f
    order by case when f.oldest then r.sale_date end asc, case when not f.oldest then r.sale_date end desc, r.id
    limit case when options->>'export' = 'true' then null else 10 end
    offset case when options->>'export' = 'true' then 0 else (select start_at from bounds) end
  ),
  daily as (
    select r.sale_date, sum(round(r.quantity * r.rate, 2)) as total,
      count(*) filter (where round(r.quantity * r.rate, 2) = 0) as zero_count
    from sales r cross join filters f
    where r.payment = case when f.payment = 'credit' then 'credit' else 'cash' end
    group by r.sale_date
  )
  select jsonb_build_object(
    'revision', coalesce(w.revision, 0), 'currency', coalesce(w.currency, 'USD'), 'defaults', coalesce(w.sale_defaults, '{}'::jsonb),
    'total', n.total, 'start', n.start_at,
    'rows', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', r.id, 'product', r.product, 'kind', r.kind, 'date', r.record_date, 'label', r.label,
      'quantity', r.quantity, 'rate', r.rate, 'grams', r.grams, 'notes', r.notes,
      'batch', coalesce(r.batch_id, ''), 'unit', r.unit, 'paymentType', r.payment, 'paidOn', r.paid_on,
      'clientType', r.client_type, 'dryingId', r.drying_id
    )) order by case when f.oldest then r.sale_date end asc,
      case when not f.oldest then r.sale_date end desc, r.id) from visible r), '[]'::jsonb),
    'batches', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'product', r.product, 'kind', r.kind,
      'date', r.record_date, 'label', r.label, 'quantity', r.quantity, 'rate', r.rate, 'grams', r.grams,
      'batch', '', 'notes', r.notes) order by r.record_date, r.id)
      from public.farmapp_records r where r.owner_id = f.owner and r.kind = 'batch'), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('date', sale_date, 'total', total, 'zeroCount', zero_count)
      order by sale_date) from daily), '[]'::jsonb),
    'dryingLots', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', r.id, 'product', r.product, 'kind', r.kind, 'date', r.record_date, 'label', r.label,
      'quantity', r.quantity, 'rate', r.rate, 'grams', r.grams, 'batch', r.batch_id, 'notes', r.notes,
      'driedKg', r.dried_kg, 'driedOn', r.dried_on, 'routedKg', r.routed_kg
    )) order by r.record_date desc, r.id)
      from public.farmapp_records r where r.owner_id = f.owner and r.dried_kg is not null), '[]'::jsonb),
    'driedSoldGrams', coalesce((select jsonb_object_agg(s.drying_id, s.weight) from (
      select r.drying_id, sum(r.quantity * r.grams) as weight from public.farmapp_records r
      where r.owner_id = f.owner and r.drying_id is not null group by r.drying_id
    ) s), '{}'::jsonb),
    'mushroomAvailable', coalesce((select sum(case
      when r.kind = 'production' then round(r.quantity * 1000)
      when r.kind in ('offcuts', 'drying') then -round(r.quantity * 1000)
      when r.kind in ('sale', 'sample', 'home') and r.drying_id is null then -r.quantity * r.grams else 0 end) / 1000
      from public.farmapp_records r where r.owner_id = f.owner and r.product = 'mushrooms'), 0))
  from filters f cross join bounds n left join public.farmapp_workspaces w on w.owner_id = f.owner;
$$;

create or replace function public.farmapp_save_sale(expected_revision integer, sale_data jsonb, remove_id text default null)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  next_revision integer;
  item record;
begin
  if caller is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  insert into public.farmapp_workspaces (owner_id, currency) values (caller, 'USD')
    on conflict (owner_id) do nothing;
  update public.farmapp_workspaces set revision = revision + 1, updated_at = now()
    where owner_id = caller and revision = expected_revision returning revision into next_revision;
  if next_revision is null then raise exception 'The farm workspace was changed elsewhere' using errcode = '40001'; end if;

  if remove_id is not null then
    delete from public.farmapp_records where owner_id = caller and id = remove_id and kind = 'sale';
  else
    select * into item from jsonb_to_record(sale_data) as r(
      id text, product text, date date, label text, quantity numeric, rate numeric, grams numeric,
      batch text, notes text, unit text, "paymentType" text, "paidOn" date, "clientType" text, "dryingId" text);
    if nullif(item.batch, '') is not null and not exists (
      select 1 from public.farmapp_records parent where parent.owner_id = caller and parent.id = item.batch
        and parent.product = item.product and parent.kind = 'batch' and parent.record_date <= item.date
    ) then raise exception 'Invalid growing batch link' using errcode = '23514'; end if;
    insert into public.farmapp_records as existing (
      owner_id, id, product, kind, record_date, label, quantity, rate, grams, batch_id, notes, unit, payment_type, paid_on, client_type, drying_id
    ) values (caller, item.id, item.product, 'sale', item.date, item.label, item.quantity, item.rate,
      item.grams, nullif(item.batch, ''), item.notes, item.unit, coalesce(item."paymentType", 'cash'), item."paidOn", item."clientType", item."dryingId")
    on conflict (owner_id, id) do update set
      product = excluded.product, record_date = excluded.record_date, label = excluded.label, quantity = excluded.quantity,
      rate = excluded.rate, grams = excluded.grams, batch_id = excluded.batch_id, notes = excluded.notes,
      unit = excluded.unit, payment_type = excluded.payment_type, paid_on = excluded.paid_on,
      client_type = excluded.client_type, drying_id = excluded.drying_id
      where existing.kind = 'sale';
  end if;
  if not found then raise exception 'The sale is no longer available' using errcode = '40001'; end if;
  perform public.farmapp_check_mushroom_stock(caller, false);
  return next_revision;
end;
$$;

comment on table public.farmapp_workspaces is 'Fieldbook schema migration 202612220006';
