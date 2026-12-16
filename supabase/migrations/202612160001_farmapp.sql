create table public.farmapp_workspaces (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  currency text not null check (currency in ('USD', 'ZWG', 'ZAR')),
  sale_defaults jsonb not null default '{}'::jsonb check (jsonb_typeof(sale_defaults) = 'object'),
  revision integer not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);

comment on table public.farmapp_workspaces is 'Fieldbook schema migration 202612160001';

create table public.farmapp_records (
  owner_id uuid not null references public.farmapp_workspaces (owner_id) on delete cascade,
  id text not null check (length(id) between 1 and 100),
  product text not null check (product in ('mushrooms', 'covo', 'chicks', 'broilers')),
  kind text not null check (kind in ('sale', 'expense', 'production', 'batch', 'growth', 'spoilage')),
  record_date date not null,
  label text not null check (length(btrim(label)) between 1 and 100),
  quantity numeric not null check (quantity >= 0 and quantity < 'Infinity'::numeric),
  rate numeric not null check (rate >= 0 and rate < 'Infinity'::numeric),
  grams numeric not null check (grams >= 0 and grams < 'Infinity'::numeric),
  batch_id text,
  notes text not null check (length(notes) <= 1000),
  unit text check (length(unit) <= 30),
  hens integer check (hens >= 0),
  cocks integer check (cocks >= 0),
  eggs_set integer check (eggs_set >= 0),
  primary key (owner_id, id),
  unique (owner_id, product, id),
  foreign key (owner_id, product, batch_id) references public.farmapp_records (owner_id, product, id)
    deferrable initially deferred,
  check (kind = 'batch' or quantity > 0),
  check (kind not in ('production', 'growth') or batch_id is not null),
  check (kind <> 'batch' or batch_id is null),
  check (kind <> 'spoilage' or (product = 'mushrooms' and batch_id is null)),
  check (kind <> 'sale' or product <> 'mushrooms' or
    (batch_id is null and quantity = trunc(quantity) and grams > 0 and grams = trunc(grams)))
);

create index farmapp_records_owner_date_idx on public.farmapp_records (owner_id, record_date desc);
create index farmapp_records_batch_idx on public.farmapp_records (owner_id, product, batch_id);

alter table public.farmapp_workspaces enable row level security;
alter table public.farmapp_records enable row level security;

revoke all on table public.farmapp_workspaces, public.farmapp_records from public, anon, authenticated;
grant select on table public.farmapp_workspaces, public.farmapp_records to authenticated;

create policy farmapp_workspaces_read_own on public.farmapp_workspaces
  for select to authenticated using (owner_id = (select auth.uid()));
create policy farmapp_records_read_own on public.farmapp_records
  for select to authenticated using (owner_id = (select auth.uid()));

create function public.farmapp_load_workspace()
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
          'hens', record.hens, 'cocks', record.cocks, 'eggsSet', record.eggs_set
        )) order by record.record_date, record.id)
        from public.farmapp_records as record where record.owner_id = (select auth.uid())
      ), '[]'::jsonb)
    )
  )
  from (select auth.uid() as owner_id) as caller
  left join public.farmapp_workspaces as workspace on workspace.owner_id = caller.owner_id;
$$;

create function public.farmapp_save_workspace(expected_revision integer, workspace_data jsonb)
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
    owner_id, id, product, kind, record_date, label, quantity, rate, grams, batch_id, notes, unit, hens, cocks, eggs_set
  )
  select caller, item.id, item.product, item.kind, item.date, item.label, item.quantity, item.rate,
    item.grams, nullif(item.batch, ''), item.notes, item.unit, item.hens, item.cocks, item."eggsSet"
  from jsonb_to_recordset(workspace_data->'entries') as item(
    id text, product text, kind text, date date, label text, quantity numeric, rate numeric,
    grams numeric, batch text, notes text, unit text, hens integer, cocks integer, "eggsSet" integer
  )
  on conflict (owner_id, id) do update set
    product = excluded.product, kind = excluded.kind, record_date = excluded.record_date, label = excluded.label,
    quantity = excluded.quantity, rate = excluded.rate, grams = excluded.grams, batch_id = excluded.batch_id,
    notes = excluded.notes, unit = excluded.unit, hens = excluded.hens, cocks = excluded.cocks, eggs_set = excluded.eggs_set;

  if exists (
    select 1 from public.farmapp_records as child
    left join public.farmapp_records as parent
      on parent.owner_id = child.owner_id and parent.product = child.product and parent.id = child.batch_id
    where child.owner_id = caller and child.batch_id is not null and
      (parent.kind is distinct from 'batch' or (child.kind <> 'expense' and child.record_date < parent.record_date))
  ) then
    raise exception 'Invalid growing batch link' using errcode = '23514';
  end if;

  return next_revision;
end;
$$;

revoke all on function public.farmapp_load_workspace(), public.farmapp_save_workspace(integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.farmapp_load_workspace(), public.farmapp_save_workspace(integer, jsonb) to authenticated;
