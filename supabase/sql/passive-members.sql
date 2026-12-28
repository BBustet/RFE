-- Passive Mitglieder: separate module; no direct access from the browser.
-- Apply before deploying the corresponding edge function. Existing tables are not changed.
begin;
create table public.rfe_passive_societies (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(btrim(name)) between 1 and 150),
 archived boolean not null default false
);
create unique index rfe_passive_society_unique on public.rfe_passive_societies(lower(btrim(name)));
create table public.rfe_passive_members (
 id uuid primary key default gen_random_uuid(),
 member_number bigint generated always as identity unique,
 first_name text not null check(length(btrim(first_name)) between 1 and 100),
 last_name text not null check(length(btrim(last_name)) between 1 and 100),
 address text not null default '' check(length(address)<=250),
 postal_code text not null default '' check(length(postal_code)<=20),
 city text not null default '' check(length(city)<=100),
 birthday date,
 phone text not null default '' check(length(phone)<=80),
 mobile text not null default '' check(length(mobile)<=80),
 email text not null default '' check(length(email)<=254),
 joined_date date,
 society_id uuid references public.rfe_passive_societies(id),
 society_other text not null default '' check(length(society_other)<=150),
 annual_fee_cents integer not null default 2500 check(annual_fee_cents>0 and annual_fee_cents<=100000000),
 membership_status text not null default 'passiv' check(membership_status in ('passiv','ausgetreten','verstorben','aktiv')),
 end_year integer check(end_year between 1900 and 9999),
 end_month integer check(end_month between 1 and 12),
 end_day integer check(end_day between 1 and 31),
 notes text not null default '' check(length(notes)<=4000),
 passive_start_date date, -- explicit start if transferred from an active membership
 linked_account_id uuid unique references public.rfe_accounts(user_id) on delete set null,
 created_at timestamptz not null default now(),
 check(society_id is null or society_other=''),
 check(end_month is null or end_year is not null),
 check(end_day is null or end_month is not null),
 check(case when end_day is not null then make_date(end_year,end_month,end_day) is not null else true end),
 check(membership_status<>'passiv' or end_year is null),
 check(birthday is null or joined_date is null or birthday<=joined_date),
 check(passive_start_date is null or joined_date is null or passive_start_date>=joined_date),
 check(end_year is null or joined_date is null or end_year>=extract(year from joined_date))
);
create index rfe_passive_members_sort on public.rfe_passive_members(lower(last_name),lower(first_name));
-- One record per passive phase; active phases are gaps, not fake departures.
create table public.rfe_passive_periods (
 id uuid primary key default gen_random_uuid(),
 episode_number bigint generated always as identity unique,
 member_id uuid not null references public.rfe_passive_members(id),
 started_on date,
 source text not null check(source in ('initial','transfer','reactivation')),
 closed boolean not null default false,
 end_reason text check(end_reason in ('ausgetreten','verstorben','aktiv')),
 end_year int check(end_year between 1900 and 9999),
 end_month int check(end_month between 1 and 12),
 end_day int check(end_day between 1 and 31),
 society_id uuid references public.rfe_passive_societies(id),
 society_other text not null default '',
 created_at timestamptz not null default now(),
 check(closed=(end_reason is not null)),
 check(end_day is null or end_month is not null),
 check(end_month is null or end_year is not null),
 check(closed or end_year is null),
 check(end_year is null or started_on is null or
   (case when end_day is not null then make_date(end_year,end_month,end_day)
     when end_month is not null then (make_date(end_year,end_month,1)+interval '1 month - 1 day')::date
     else make_date(end_year,12,31) end)>=started_on)
);
create unique index rfe_passive_period_open on public.rfe_passive_periods(member_id) where not closed;
create index rfe_passive_period_member on public.rfe_passive_periods(member_id,episode_number);
-- Society changes are effective when recorded; initial imported society is an unverified historical assignment.
create table public.rfe_passive_period_societies (
 period_id uuid not null references public.rfe_passive_periods(id),
 effective_on date not null,
 society_id uuid references public.rfe_passive_societies(id),
 society_other text not null default '',
 primary key(period_id,effective_on)
);
create table public.rfe_passive_dues (
 member_id uuid not null references public.rfe_passive_members(id),
 year integer not null check(year between 1900 and 9999),
 due_cents integer not null check(due_cents>0 and due_cents<=100000000),
 created_at timestamptz not null default now(),
 primary key(member_id,year)
);
create table public.rfe_passive_payments (
 id uuid primary key default gen_random_uuid(),
 member_id uuid not null,
 year integer not null,
 contribution_cents integer not null check(contribution_cents between 0 and 100000000),
 donation_cents integer not null default 0 check(donation_cents between 0 and 100000000),
 paid_on date,
 method text not null default '' check(length(method)<=80),
 notes text not null default '' check(length(notes)<=1000),
 voided boolean not null default false,
 created_at timestamptz not null default now(),
 foreign key(member_id,year) references public.rfe_passive_dues(member_id,year),
 check(contribution_cents+donation_cents>0)
);
create index rfe_passive_payments_due on public.rfe_passive_payments(member_id,year);
create table public.rfe_passive_history (
 id bigint generated always as identity primary key,
 actor_id uuid,
 entity text not null,
 entity_id text not null,
 operation text not null,
 previous jsonb,
 current_value jsonb,
 occurred_at timestamptz not null default now()
);
create index rfe_passive_history_entity on public.rfe_passive_history(entity,entity_id,occurred_at);
create table public.rfe_passive_preferences (
 user_id uuid primary key references public.rfe_accounts(user_id) on delete cascade,
 columns text[] not null default '{}'
);
-- The module uses the same service-only RPC architecture as the existing portal.
do $$ declare t text; begin
 foreach t in array array['rfe_passive_societies','rfe_passive_members','rfe_passive_periods','rfe_passive_period_societies','rfe_passive_dues','rfe_passive_payments','rfe_passive_history','rfe_passive_preferences'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select,insert,update on table public.%I to service_role',t);
 end loop;
end $$;
revoke insert,update on public.rfe_passive_history from service_role;
grant insert on public.rfe_passive_history to service_role;
revoke all on sequence public.rfe_passive_members_member_number_seq,public.rfe_passive_history_id_seq,public.rfe_passive_periods_episode_number_seq from public,anon,authenticated;
grant usage on sequence public.rfe_passive_members_member_number_seq,public.rfe_passive_history_id_seq,public.rfe_passive_periods_episode_number_seq to service_role;
-- Central server-side authorisation. Only the authenticated edge function supplies p_actor.
create function public.rfe_passive_can_manage(p_actor uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.rfe_accounts a where a.user_id=p_actor and a.active and not a.must_change_password and (a.is_admin or 'vorstand'=any(a.roles)))
$$;
revoke all on function public.rfe_passive_can_manage(uuid) from public,anon,authenticated;
grant execute on function public.rfe_passive_can_manage(uuid) to service_role;
-- All member writes, including imports and reactivation, maintain the same episode ledger.
create function public.rfe_passive_track_period() returns trigger
language plpgsql security invoker set search_path='' as $$
declare p public.rfe_passive_periods%rowtype; t date:=(now() at time zone 'Europe/Berlin')::date;
begin
 if tg_op='INSERT' then
  insert into public.rfe_passive_periods(member_id,started_on,source,closed,end_reason,end_year,end_month,end_day,society_id,society_other)
  values(new.id,coalesce(new.passive_start_date,new.joined_date),case when new.linked_account_id is null then 'initial' else 'transfer' end,
   new.membership_status<>'passiv',case when new.membership_status<>'passiv' then new.membership_status end,new.end_year,new.end_month,new.end_day,new.society_id,new.society_other)
  returning * into p;
 elsif old.membership_status<>'passiv' and new.membership_status='passiv' then
  insert into public.rfe_passive_periods(member_id,started_on,source,society_id,society_other)
   values(new.id,coalesce(new.passive_start_date,t),'reactivation',new.society_id,new.society_other) returning * into p;
 else
  select * into p from public.rfe_passive_periods where member_id=new.id order by (not closed) desc,episode_number desc limit 1 for update;
  if not found then raise exception 'Missing passive membership history'; end if;
  update public.rfe_passive_periods set
   started_on=case when p.source='initial' then coalesce(new.passive_start_date,new.joined_date) else p.started_on end,
   closed=new.membership_status<>'passiv',end_reason=case when new.membership_status<>'passiv' then new.membership_status end,
   end_year=new.end_year,end_month=new.end_month,end_day=new.end_day
  where id=p.id returning * into p;
  if old.society_id is not distinct from new.society_id and old.society_other=new.society_other then return new; end if;
 end if;
 insert into public.rfe_passive_period_societies(period_id,effective_on,society_id,society_other)
 values(p.id,case when tg_op='INSERT' or (tg_op='UPDATE' and old.membership_status<>'passiv' and new.membership_status='passiv') then coalesce(p.started_on,'1900-01-01'::date) else t end,new.society_id,new.society_other)
 on conflict(period_id,effective_on) do update set society_id=excluded.society_id,society_other=excluded.society_other;
 return new;
end $$;
revoke all on function public.rfe_passive_track_period() from public,anon,authenticated;
grant execute on function public.rfe_passive_track_period() to service_role;
create trigger rfe_passive_period_track after insert or update on public.rfe_passive_members for each row execute function public.rfe_passive_track_period();
-- A known start/end rules out dues for years without passive membership; unknown borders remain unknown.
create function public.rfe_passive_year_possible(mid uuid,yr int) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.rfe_passive_periods p where p.member_id=mid
 and (p.started_on is null or extract(year from p.started_on)<=yr)
 and (p.end_year is null or p.end_year>=yr))
$$;
revoke all on function public.rfe_passive_year_possible(uuid,int) from public,anon,authenticated;
grant execute on function public.rfe_passive_year_possible(uuid,int) to service_role;
-- Idempotent current-year charges. Never infer historical dues from an absent payment.
create function public.rfe_passive_ensure_current_dues() returns void
language sql security invoker set search_path='' as $$
 with inserted as (
 insert into public.rfe_passive_dues(member_id,year,due_cents)
 select id,extract(year from (now() at time zone 'Europe/Berlin'))::int,annual_fee_cents
 from public.rfe_passive_members
 where membership_status='passiv' and (joined_date is null or joined_date<=(now() at time zone 'Europe/Berlin')::date)
 on conflict(member_id,year) do nothing
 returning *)
 insert into public.rfe_passive_history(actor_id,entity,entity_id,operation,current_value)
 select null,'due',member_id::text||':'||year::text,'create',to_jsonb(inserted) from inserted
$$;
revoke all on function public.rfe_passive_ensure_current_dues() from public,anon,authenticated;
grant execute on function public.rfe_passive_ensure_current_dues() to service_role;
-- Read API: one explicit entry point, authorisation checked before any data access.
create function public.rfe_passive_api(p_actor uuid,p_action text,p_input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if not public.rfe_passive_can_manage(p_actor) then
  return jsonb_build_object('error','Keine Berechtigung.','status',403);
 end if;
 if p_action='list' then
  perform public.rfe_passive_ensure_current_dues();
  select jsonb_build_object(
   'members',coalesce((select jsonb_agg(to_jsonb(m) order by lower(m.last_name),lower(m.first_name)) from public.rfe_passive_members m),'[]'::jsonb),
   'societies',coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from public.rfe_passive_societies s),'[]'::jsonb),
   'dues',coalesce((select jsonb_agg(to_jsonb(d)||jsonb_build_object('paid_cents',coalesce(p.paid,0),'donation_cents',coalesce(p.donated,0),'status',case when coalesce(p.paid,0)>=d.due_cents then 'bezahlt' else 'offen' end))
      from public.rfe_passive_dues d left join (select member_id,year,sum(contribution_cents) paid,sum(donation_cents) donated from public.rfe_passive_payments where not voided group by member_id,year) p using(member_id,year)),'[]'::jsonb),
   'periods',coalesce((select jsonb_agg(to_jsonb(p) order by p.episode_number) from public.rfe_passive_periods p),'[]'::jsonb),
   'period_societies',coalesce((select jsonb_agg(to_jsonb(s) order by s.effective_on) from public.rfe_passive_period_societies s),'[]'::jsonb),
   'columns',coalesce((select to_jsonb(columns) from public.rfe_passive_preferences where user_id=p_actor),'null'::jsonb)
  ) into result;
  return result;
 end if;
 return jsonb_build_object('error','Unbekannte Aktion.','status',400);
end $$;
revoke all on function public.rfe_passive_api(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rfe_passive_api(uuid,text,jsonb) to service_role;
commit;
