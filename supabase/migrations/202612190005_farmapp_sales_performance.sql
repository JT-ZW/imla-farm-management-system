create index farmapp_sales_date_idx on public.farmapp_records
  (owner_id, (coalesce(paid_on, record_date)), id) where kind = 'sale';

create function public.farmapp_load_sales(options jsonb)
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
    where (f.payment = 'all' or r.payment = f.payment)
      and (f.batch is null or r.batch_id = f.batch)
      and (f.search = '' or strpos(lower(r.label), f.search) > 0 or strpos(lower(r.notes), f.search) > 0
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
      'batch', coalesce(r.batch_id, ''), 'unit', r.unit, 'paymentType', r.payment, 'paidOn', r.paid_on
    )) order by case when f.oldest then r.sale_date end asc,
      case when not f.oldest then r.sale_date end desc, r.id) from visible r), '[]'::jsonb),
    'batches', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'product', r.product, 'kind', r.kind,
      'date', r.record_date, 'label', r.label, 'quantity', r.quantity, 'rate', r.rate, 'grams', r.grams,
      'batch', '', 'notes', r.notes) order by r.record_date, r.id)
      from public.farmapp_records r where r.owner_id = f.owner and r.kind = 'batch'), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('date', sale_date, 'total', total, 'zeroCount', zero_count)
      order by sale_date) from daily), '[]'::jsonb),
    'mushroomAvailable', coalesce((select sum(case
      when r.kind = 'production' then round(r.quantity * 1000)
      when r.kind = 'spoilage' then -round(r.quantity * 1000)
      when r.kind in ('sale', 'sample', 'home') then -r.quantity * r.grams else 0 end) / 1000
      from public.farmapp_records r where r.owner_id = f.owner and r.product = 'mushrooms'), 0))
  from filters f cross join bounds n left join public.farmapp_workspaces w on w.owner_id = f.owner;
$$;

create function public.farmapp_save_sale(expected_revision integer, sale_data jsonb, remove_id text default null)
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
      batch text, notes text, unit text, "paymentType" text, "paidOn" date);
    if nullif(item.batch, '') is not null and not exists (
      select 1 from public.farmapp_records parent where parent.owner_id = caller and parent.id = item.batch
        and parent.product = item.product and parent.kind = 'batch' and parent.record_date <= item.date
    ) then raise exception 'Invalid growing batch link' using errcode = '23514'; end if;
    insert into public.farmapp_records as existing (
      owner_id, id, product, kind, record_date, label, quantity, rate, grams, batch_id, notes, unit, payment_type, paid_on
    ) values (caller, item.id, item.product, 'sale', item.date, item.label, item.quantity, item.rate,
      item.grams, nullif(item.batch, ''), item.notes, item.unit, coalesce(item."paymentType", 'cash'), item."paidOn")
    on conflict (owner_id, id) do update set
      product = excluded.product, record_date = excluded.record_date, label = excluded.label, quantity = excluded.quantity,
      rate = excluded.rate, grams = excluded.grams, batch_id = excluded.batch_id, notes = excluded.notes,
      unit = excluded.unit, payment_type = excluded.payment_type, paid_on = excluded.paid_on
      where existing.kind = 'sale';
  end if;
  if not found then raise exception 'The sale is no longer available' using errcode = '40001'; end if;
  return next_revision;
end;
$$;

revoke all on function public.farmapp_load_sales(jsonb), public.farmapp_save_sale(integer, jsonb, text) from public, anon, authenticated;
grant execute on function public.farmapp_load_sales(jsonb), public.farmapp_save_sale(integer, jsonb, text) to authenticated;
comment on table public.farmapp_workspaces is 'Fieldbook schema migration 202612190005';
