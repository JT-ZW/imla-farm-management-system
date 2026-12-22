alter table public.farmapp_records
  add column expense_category text,
  add constraint farmapp_records_expense_category_check
    check (expense_category is null or (kind = 'expense' and expense_category in ('capital', 'operational')));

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
          'expenseCategory', record.expense_category, 'clientType', record.client_type, 'routedKg', record.routed_kg, 'driedKg', record.dried_kg,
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
    owner_id, id, product, kind, record_date, label, quantity, rate, grams, batch_id, notes, unit, hens, cocks, eggs_set, payment_type, paid_on, client_type, routed_kg, dried_kg, dried_on, drying_id, expense_category
  )
  select caller, item.id, item.product, item.kind, item.date, item.label, item.quantity, item.rate,
    item.grams, nullif(item.batch, ''), item.notes, item.unit, item.hens, item.cocks, item."eggsSet",
    case when item.kind = 'sale' then coalesce(item."paymentType", 'cash') else item."paymentType" end, item."paidOn",
    item."clientType", item."routedKg", item."driedKg", item."driedOn", item."dryingId", item."expenseCategory"
  from jsonb_to_recordset(workspace_data->'entries') as item(
    id text, product text, kind text, date date, label text, quantity numeric, rate numeric,
    grams numeric, batch text, notes text, unit text, hens integer, cocks integer, "eggsSet" integer, "paymentType" text, "paidOn" date,
    "clientType" text, "routedKg" numeric, "driedKg" numeric, "driedOn" date, "dryingId" text, "expenseCategory" text
  )
  on conflict (owner_id, id) do update set
    product = excluded.product, kind = excluded.kind, record_date = excluded.record_date, label = excluded.label,
    quantity = excluded.quantity, rate = excluded.rate, grams = excluded.grams, batch_id = excluded.batch_id,
    notes = excluded.notes, unit = excluded.unit, hens = excluded.hens, cocks = excluded.cocks, eggs_set = excluded.eggs_set,
    payment_type = excluded.payment_type, paid_on = excluded.paid_on,
    client_type = excluded.client_type, routed_kg = excluded.routed_kg, dried_kg = excluded.dried_kg,
    dried_on = excluded.dried_on, drying_id = excluded.drying_id, expense_category = excluded.expense_category;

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

comment on table public.farmapp_workspaces is 'Fieldbook schema migration 202612220007';
