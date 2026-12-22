create or replace function farmapp_private.session_expiry()
returns timestamptz language sql stable security definer set search_path = ''
as $$
  select ss.expires_at
  from farmapp_private.staff_sessions ss
  join farmapp_private.staff staff using (user_id)
  join auth.sessions provider on provider.id = ss.session_id and provider.user_id = ss.user_id
  where ss.user_id = auth.uid() and staff.enabled and ss.expires_at > statement_timestamp()
    and ss.session_id = (auth.jwt()->>'session_id')::uuid;
$$;

create or replace function public.farmapp_touch_session(start_session boolean default false)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  provider_id uuid := (auth.jwt()->>'session_id')::uuid;
  current_time_at timestamptz := clock_timestamp();
  result timestamptz;
begin
  if not public.farmapp_staff_access() then return null; end if;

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

comment on table public.farmapp_workspaces is 'Fieldbook schema migration 202612220010';
