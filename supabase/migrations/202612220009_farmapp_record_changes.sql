alter table public.farmapp_records add column changed_revision integer not null default 0;

create function farmapp_private.stamp_record_revision()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'changed_revision') = (to_jsonb(old) - 'changed_revision') then
      new.changed_revision := old.changed_revision;
      return new;
    end if;
  end if;
  select workspace.revision into new.changed_revision from public.farmapp_workspaces workspace
    where workspace.owner_id = new.owner_id;
  return new;
end;
$$;
revoke all on function farmapp_private.stamp_record_revision() from public, anon, authenticated;
create trigger farmapp_record_revision before insert or update on public.farmapp_records
  for each row execute function farmapp_private.stamp_record_revision();

create function public.farmapp_save_record(expected_revision integer, record_data jsonb, remove_id text, creating boolean)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  target_id text := coalesce(remove_id, record_data->>'id');
  current_revision integer;
  next_revision integer;
  prior public.farmapp_records%rowtype;
  exists_record boolean;
begin
  if farmapp_private.session_expiry() is null then
    raise exception 'Imla session expired or staff access is unavailable' using errcode = '42501';
  end if;
  if target_id is null or ((record_data is null) = (remove_id is null)) or
      (remove_id is not null and creating) or creating is null or
      (record_data is not null and jsonb_typeof(record_data) <> 'object') then
    raise exception 'Invalid record change' using errcode = '22023';
  end if;

  insert into public.farmapp_workspaces (owner_id, currency) values (caller, 'USD')
    on conflict (owner_id) do nothing;
  select revision into current_revision from public.farmapp_workspaces
    where owner_id = caller for update;
  select * into prior from public.farmapp_records where owner_id = caller and id = target_id;
  exists_record := found;
  if expected_revision is null or expected_revision < 0 or expected_revision > current_revision or
     (creating and exists_record) or (not creating and not exists_record) or
     (exists_record and prior.changed_revision > expected_revision) then
    raise exception 'This record has changed elsewhere' using errcode = '40001';
  end if;
  if exists_record and record_data is not null and
    (prior.product is distinct from record_data->>'product' or prior.kind is distinct from record_data->>'kind') then
    raise exception 'Product and record type cannot be changed' using errcode = '23514';
  end if;
  if farmapp_private.session_expiry() is null then
    raise exception 'Imla session expired' using errcode = '42501';
  end if;
  update public.farmapp_workspaces set revision = revision + 1, updated_at = now()
    where owner_id = caller returning revision into next_revision;

  if remove_id is not null then
    delete from public.farmapp_records where owner_id = caller and id = target_id;
  else
    insert into public.farmapp_records as record (
      owner_id, id, product, kind, record_date, label, quantity, rate, grams, batch_id, notes, unit, hens, cocks, eggs_set, payment_type, paid_on, client_type, routed_kg, dried_kg, dried_on, drying_id, expense_category
    )
    select caller, item.id, item.product, item.kind, item.date, item.label, item.quantity, item.rate,
      item.grams, nullif(item.batch, ''), item.notes, item.unit, item.hens, item.cocks, item."eggsSet",
      case when item.kind = 'sale' then coalesce(item."paymentType", 'cash') else item."paymentType" end, item."paidOn",
      item."clientType", item."routedKg", item."driedKg", item."driedOn", item."dryingId", item."expenseCategory"
    from jsonb_to_record(record_data) as item(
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
  end if;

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

revoke all on function public.farmapp_save_record(integer, jsonb, text, boolean) from public, anon, authenticated;
grant execute on function public.farmapp_save_record(integer, jsonb, text, boolean) to authenticated;

comment on table public.farmapp_workspaces is 'Fieldbook schema migration 202612220009';
