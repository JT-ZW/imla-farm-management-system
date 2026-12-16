alter table public.farmapp_records
  drop constraint farmapp_records_kind_check,
  add constraint farmapp_records_kind_check
    check (kind in ('sale', 'expense', 'production', 'batch', 'growth', 'spoilage', 'sample', 'home')),
  add constraint farmapp_records_stock_use_check
    check (kind not in ('sample', 'home') or
      (product = 'mushrooms' and batch_id is null and rate = 0 and
        quantity = trunc(quantity) and grams > 0 and grams = trunc(grams)));

comment on table public.farmapp_workspaces is 'Fieldbook schema migration 202612160002';
