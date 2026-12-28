-- Minimal synthetic equivalent of the production account authorisation boundary.
-- CI uses a disposable PostgreSQL container with no RFE data.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create table public.rfe_accounts (
 user_id uuid primary key,
 active boolean not null default true,
 must_change_password boolean not null default false,
 is_admin boolean not null default false,
 roles text[] not null default '{}',
 is_owner boolean not null default false,
 username text not null default '',first_name text not null default 'Synthetic',last_name text not null default 'Account',
 session_cutoff timestamptz not null default now()
);
grant select,update on public.rfe_accounts to service_role;
create table public.rfe_member_profiles(user_id uuid primary key references public.rfe_accounts(user_id),phone text not null default '',email text not null default '',birth_date date,address text not null default '',joined_date date);
grant select,insert,update on public.rfe_member_profiles to service_role;
insert into public.rfe_accounts(user_id,roles,is_admin,active,must_change_password) values
 ('00000000-0000-4000-8000-000000000001',array['vorstand'],false,true,false),
 ('00000000-0000-4000-8000-000000000002',array['aktiv'],true,true,false),
 ('00000000-0000-4000-8000-000000000003',array['aktiv'],false,true,false),
 ('00000000-0000-4000-8000-000000000004',array['vorstand'],false,false,false),
 ('00000000-0000-4000-8000-000000000005',array['vorstand'],false,true,true);

-- Minimal synthetic storage catalog; deliberately permissive policy to verify the restrictive override.
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id));
alter table storage.objects enable row level security;
grant usage on schema storage to anon,authenticated,service_role;
grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;
create policy synthetic_permissive on storage.objects for all to anon,authenticated using(true) with check(true);
