create table if not exists public.registration_rate_limits (
    rate_key text primary key,
    window_started_at timestamptz not null default now(),
    request_count integer not null default 0
);

alter table public.registration_rate_limits enable row level security;

create or replace function public.allow_registration_attempt(
    p_rate_key text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    current_count integer;
    current_window timestamptz;
begin
    insert into public.registration_rate_limits (
        rate_key,
        window_started_at,
        request_count
    )
    values (
        p_rate_key,
        now(),
        1
    )
    on conflict (rate_key)
    do update set
        request_count = case
            when public.registration_rate_limits.window_started_at
                 < now() - interval '1 hour'
            then 1
            else public.registration_rate_limits.request_count + 1
        end,
        window_started_at = case
            when public.registration_rate_limits.window_started_at
                 < now() - interval '1 hour'
            then now()
            else public.registration_rate_limits.window_started_at
        end
    returning request_count, window_started_at
    into current_count, current_window;

    return current_count <= 5;
end;
$$;

revoke all on function public.allow_registration_attempt(text)
from public, anon, authenticated;

grant execute on function public.allow_registration_attempt(text)
to service_role;
