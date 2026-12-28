-- ONLY for a disposable Supabase CLI instance. No real accounts or member records.
begin;
create table public.rfe_accounts (
 user_id uuid primary key references auth.users(id),
 username text not null unique,
 first_name text not null,
 last_name text not null,
 active boolean not null default true,
 must_change_password boolean not null default false,
 is_admin boolean not null default false,
 is_owner boolean not null default false,
 roles text[] not null default '{}',
 session_cutoff timestamptz not null default '-infinity'
);
create table public.rfe_member_profiles (
 user_id uuid primary key references public.rfe_accounts(user_id),
 phone text not null default '', email text not null default '',
 birth_date date, address text not null default '', joined_date date,
 instruments text[] not null default '{}', board_function text not null default '',fixed_instrument text
);
alter table public.rfe_accounts enable row level security;
alter table public.rfe_member_profiles enable row level security;
revoke all on public.rfe_accounts,public.rfe_member_profiles from public,anon,authenticated;
grant select,insert,update on public.rfe_accounts,public.rfe_member_profiles to service_role;
-- Recreate the verified production session-check contract with synthetic Auth users.
create schema rfe_private;
revoke all on schema rfe_private from public,anon,authenticated;
grant usage on schema rfe_private to service_role;
create function rfe_private.session_valid(p_user uuid,p_session uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.sessions s join public.rfe_accounts a on a.user_id=s.user_id
 where s.id=p_session and s.user_id=p_user and s.created_at>=a.session_cutoff
 and s.created_at>pg_catalog.now()-interval '30 days' and (s.not_after is null or s.not_after>pg_catalog.now()) and a.active)
$$;
revoke all on function rfe_private.session_valid(uuid,uuid) from public,anon,authenticated;
grant execute on function rfe_private.session_valid(uuid,uuid) to service_role;
create function public.rfe_session_valid(p_user uuid,p_session uuid) returns boolean
language sql stable security invoker set search_path='' as $$select rfe_private.session_valid(p_user,p_session)$$;
revoke all on function public.rfe_session_valid(uuid,uuid) from public,anon,authenticated;
grant execute on function public.rfe_session_valid(uuid,uuid) to service_role;
commit;
