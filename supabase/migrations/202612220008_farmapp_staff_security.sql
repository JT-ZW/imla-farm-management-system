create schema farmapp_private;
revoke all on schema farmapp_private from public, anon, authenticated;

create table farmapp_private.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  enabled boolean not null default true,
  added_at timestamptz not null default now()
);

-- Preserve access for existing farm workspace owners. Add future staff explicitly.
insert into farmapp_private.staff (user_id)
select owner_id from public.farmapp_workspaces;

create table farmapp_private.staff_sessions (
  session_id uuid primary key,
  user_id uuid not null references farmapp_private.staff (user_id) on delete cascade,
  expires_at timestamptz not null
);

create function farmapp_private.session_expiry()
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select ss.expires_at
  from farmapp_private.staff_sessions ss
  join farmapp_private.staff staff using (user_id)
  join auth.sessions provider on provider.id = ss.session_id and provider.user_id = ss.user_id
  where auth.jwt()->>'aal' = 'aal2' and ss.user_id = auth.uid() and staff.enabled and ss.expires_at > statement_timestamp()
    and ss.session_id = (auth.jwt()->>'session_id')::uuid;
$$;

create function public.farmapp_staff_access()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from farmapp_private.staff staff
    join auth.sessions provider on provider.user_id = staff.user_id
    where staff.user_id = auth.uid() and staff.enabled
      and provider.id = (auth.jwt()->>'session_id')::uuid
  );
$$;

create function public.farmapp_session_expiry()
returns bigint language sql stable security definer set search_path = ''
as $$ select floor(extract(epoch from farmapp_private.session_expiry()) * 1000)::bigint; $$;

create function public.farmapp_touch_session(start_session boolean default false)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  provider_id uuid := (auth.jwt()->>'session_id')::uuid;
  current_time_at timestamptz := clock_timestamp();
  result timestamptz;
begin
  if auth.jwt()->>'aal' is distinct from 'aal2' or not public.farmapp_staff_access() then return null; end if;

  if start_session then
    insert into farmapp_private.staff_sessions (session_id, user_id, expires_at)
    select provider.id, caller, current_time_at + interval '10 minutes' from auth.sessions provider
    where provider.id = provider_id and provider.user_id = caller
      and provider.created_at > current_time_at - interval '10 minutes'
    on conflict (session_id) do nothing;
  end if;

  update farmapp_private.staff_sessions ss
    set expires_at = greatest(ss.expires_at, clock_timestamp() + interval '10 minutes')
    where ss.session_id = provider_id and ss.user_id = caller and ss.expires_at > clock_timestamp()
    returning ss.expires_at into result;
  return floor(extract(epoch from result) * 1000)::bigint;
end;
$$;

create function public.farmapp_end_session(all_sessions boolean default false)
returns void language sql security definer set search_path = ''
as $$
  update farmapp_private.staff_sessions set expires_at = least(expires_at, clock_timestamp())
    where user_id = auth.uid() and (all_sessions or session_id = (auth.jwt()->>'session_id')::uuid);
$$;

alter table farmapp_private.staff enable row level security;
alter table farmapp_private.staff_sessions enable row level security;
revoke all on all tables in schema farmapp_private from public, anon, authenticated;
revoke all on all functions in schema farmapp_private from public, anon, authenticated;
revoke all on function public.farmapp_staff_access(), public.farmapp_session_expiry(), public.farmapp_touch_session(boolean),
  public.farmapp_end_session(boolean) from public, anon, authenticated;
grant execute on function public.farmapp_staff_access(), public.farmapp_session_expiry(), public.farmapp_touch_session(boolean),
  public.farmapp_end_session(boolean) to authenticated;

alter policy farmapp_workspaces_read_own on public.farmapp_workspaces
  using (owner_id = (select auth.uid()) and (select public.farmapp_session_expiry()) is not null);
alter policy farmapp_records_read_own on public.farmapp_records
  using (owner_id = (select auth.uid()) and (select public.farmapp_session_expiry()) is not null);

create table farmapp_private.audit_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  actor_id uuid,
  database_role name not null default session_user,
  owner_id uuid not null,
  session_id uuid,
  operation text not null check (operation in ('INSERT', 'UPDATE', 'DELETE')),
  resource text not null check (resource in ('farmapp_records', 'farmapp_workspaces')),
  record_id text,
  previous jsonb,
  current jsonb
);

alter table farmapp_private.audit_events enable row level security;
revoke all on farmapp_private.audit_events from public, anon, authenticated;
create index farmapp_audit_owner_time on farmapp_private.audit_events (owner_id, occurred_at desc);

create function farmapp_private.audit_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  before_row jsonb;
  after_row jsonb;
  target_row jsonb;
begin
  if tg_op <> 'INSERT' then before_row := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then after_row := to_jsonb(new); end if;
  if tg_table_name = 'farmapp_workspaces' then
    before_row := before_row - 'revision' - 'updated_at';
    after_row := after_row - 'revision' - 'updated_at';
  end if;
  if before_row is not distinct from after_row then return null; end if;
  target_row := coalesce(after_row, before_row);
  insert into farmapp_private.audit_events (actor_id, owner_id, session_id, operation, resource, record_id, previous, current)
  values (auth.uid(), (target_row->>'owner_id')::uuid, (auth.jwt()->>'session_id')::uuid,
    tg_op, tg_table_name, target_row->>'id', before_row, after_row);
  return null;
end;
$$;
revoke all on function farmapp_private.audit_change() from public, anon, authenticated;

create trigger farmapp_record_audit after insert or update or delete on public.farmapp_records
  for each row execute function farmapp_private.audit_change();
create trigger farmapp_workspace_audit after insert or update or delete on public.farmapp_workspaces
  for each row execute function farmapp_private.audit_change();

-- Keep the existing RPC contracts while moving privileged implementations out of the exposed schema.
alter function public.farmapp_save_workspace(integer, jsonb) set schema farmapp_private;
alter function public.farmapp_save_sale(integer, jsonb, text) set schema farmapp_private;
revoke all on function farmapp_private.farmapp_save_workspace(integer, jsonb),
  farmapp_private.farmapp_save_sale(integer, jsonb, text) from public, anon, authenticated;

create function public.farmapp_save_workspace(expected_revision integer, workspace_data jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
begin
  if farmapp_private.session_expiry() is null then
    raise exception 'Imla session expired or staff access is unavailable' using errcode = '42501';
  end if;
  return farmapp_private.farmapp_save_workspace(expected_revision, workspace_data);
end;
$$;

create function public.farmapp_save_sale(expected_revision integer, sale_data jsonb, remove_id text default null)
returns integer language plpgsql security definer set search_path = ''
as $$
begin
  if farmapp_private.session_expiry() is null then
    raise exception 'Imla session expired or staff access is unavailable' using errcode = '42501';
  end if;
  return farmapp_private.farmapp_save_sale(expected_revision, sale_data, remove_id);
end;
$$;

revoke all on function public.farmapp_save_workspace(integer, jsonb), public.farmapp_save_sale(integer, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.farmapp_save_workspace(integer, jsonb), public.farmapp_save_sale(integer, jsonb, text)
  to authenticated;

comment on table public.farmapp_workspaces is 'Fieldbook schema migration 202612220008';
