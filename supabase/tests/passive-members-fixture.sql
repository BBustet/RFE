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
 roles text[] not null default '{}'
);
grant select on public.rfe_accounts to service_role;
insert into public.rfe_accounts(user_id,roles,is_admin,active,must_change_password) values
 ('00000000-0000-4000-8000-000000000001',array['vorstand'],false,true,false),
 ('00000000-0000-4000-8000-000000000002',array['aktiv'],true,true,false),
 ('00000000-0000-4000-8000-000000000003',array['aktiv'],false,true,false),
 ('00000000-0000-4000-8000-000000000004',array['vorstand'],false,false,false),
 ('00000000-0000-4000-8000-000000000005',array['vorstand'],false,true,true);
