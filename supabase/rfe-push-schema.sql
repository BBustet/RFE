create extension if not exists pg_cron;
create extension if not exists pg_net;
create table if not exists public.rfe_push_config (
 id boolean primary key default true check(id),
 vapid_public text not null, vapid_private text not null, cron_hash text not null
);
create table if not exists public.rfe_push_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.rfe_accounts(user_id) on delete cascade,
 endpoint text unique not null check(length(endpoint)<=2048),
 p256dh text not null check(length(p256dh)<=100),
 auth text not null check(length(auth)<=50),
 categories text[] not null check(categories <@ array['new_event','event_change','announcement','response_reminder','maybe_reminder','decision','board_request','board_overdue']::text[]),
 created_at timestamptz not null default now(), registered_at timestamptz not null default now()
);
create index if not exists rfe_push_subscriptions_user_idx on public.rfe_push_subscriptions(user_id);
create table if not exists public.rfe_push_deliveries (
 subscription_id uuid not null references public.rfe_push_subscriptions(id) on delete cascade,
 event_key text not null, kind text not null, attempted_at timestamptz not null default now(),
 status text not null default 'claimed' check(status in ('claimed','accepted','failed')),
 primary key(subscription_id,event_key)
);
create index if not exists rfe_push_deliveries_age_idx on public.rfe_push_deliveries(attempted_at);
alter table public.rfe_push_config enable row level security;
alter table public.rfe_push_subscriptions enable row level security;
alter table public.rfe_push_deliveries enable row level security;
revoke all on public.rfe_push_config,public.rfe_push_subscriptions,public.rfe_push_deliveries from public,anon,authenticated;
grant select,insert,update,delete on public.rfe_push_config,public.rfe_push_subscriptions,public.rfe_push_deliveries to service_role;
create or replace function public.rfe_push_claim() returns jsonb language sql set search_path='' as $fn$
 with subs as (
 select s.*,a.roles,(a.is_admin or 'vorstand'=any(a.roles)) as manager
 from public.rfe_push_subscriptions s join public.rfe_accounts a on a.user_id=s.user_id
 where a.active and not a.must_change_password and s.registered_at>=coalesce(a.session_cutoff,'-infinity'::timestamptz)
 ), candidates as (
 select s.id sid,'new:'||e.id as event_key,'new_event' as kind,e.created_at as at
 from subs s join public.rfe_events e on e.groups&&s.roles
 where 'new_event'=any(s.categories) and e.created_at>=greatest(s.created_at,now()-interval '2 days') and (e.event_date+e.starts) at time zone 'Europe/Berlin'>now()
 union all
 select s.id,'change:'||n.id,'event_change',n.created_at from subs s join public.rfe_event_notices n on n.recipient=s.user_id join public.rfe_events e on e.id=n.event_id
 where 'event_change'=any(s.categories) and n.message like 'Termin geändert:%' and n.read_at is null and n.created_at>=greatest(s.created_at,now()-interval '2 days') and (e.groups&&s.roles or s.manager)
 union all
 select s.id,'ann:'||n.id,'announcement',n.publish_at from subs s join public.rfe_announcements n on (n.audience_all or n.groups&&s.roles or s.user_id=any(n.recipients))
 where 'announcement'=any(s.categories) and not n.deleting and n.publish_at<=now() and n.publish_at>=greatest(s.created_at,now()-interval '2 days') and not exists(select 1 from public.rfe_announcement_reads r where r.announcement_id=n.id and r.user_id=s.user_id)
 union all
 select s.id,'response:'||e.id||':'||e.response_deadline,'response_reminder',(e.response_deadline at time zone 'Europe/Berlin')-interval '24 hours' from subs s join public.rfe_events e on e.groups&&s.roles
 where 'response_reminder'=any(s.categories) and e.response_deadline at time zone 'Europe/Berlin' between now() and now()+interval '24 hours' and not exists(select 1 from public.rfe_event_responses r where r.event_id=e.id and r.user_id=s.user_id) and not exists(select 1 from public.rfe_response_requests q where q.event_id=e.id and q.user_id=s.user_id and q.status='pending')
 union all
 select s.id,'maybe:'||e.id||':'||e.event_date||':'||e.starts,'maybe_reminder',((e.event_date+e.starts-interval '3 days') at time zone 'Europe/Berlin')-interval '24 hours' from subs s join public.rfe_event_responses r on r.user_id=s.user_id join public.rfe_events e on e.id=r.event_id and e.groups&&s.roles
 where 'maybe_reminder'=any(s.categories) and r.answer='maybe' and (e.event_date+e.starts-interval '3 days') at time zone 'Europe/Berlin' between now() and now()+interval '24 hours' and not exists(select 1 from public.rfe_response_requests q where q.event_id=e.id and q.user_id=s.user_id and q.status='pending')
 union all
 select s.id,'decision:'||q.id,'decision',q.decided_at from subs s join public.rfe_response_requests q on q.user_id=s.user_id
 where 'decision'=any(s.categories) and q.status in ('approved','rejected') and q.decided_at>=greatest(s.created_at,now()-interval '2 days')
 union all
 select s.id,'request:'||q.id,'board_request',q.created_at from subs s cross join public.rfe_response_requests q
 where s.manager and 'board_request'=any(s.categories) and q.status='pending' and q.created_at>=greatest(s.created_at,now()-interval '2 days')
 union all
 select s.id,'overdue:'||e.id||':'||r.user_id||':'||e.event_date||':'||e.starts,'board_overdue',(e.event_date+e.starts-interval '3 days') at time zone 'Europe/Berlin' from subs s cross join public.rfe_event_responses r join public.rfe_events e on e.id=r.event_id join public.rfe_accounts a on a.user_id=r.user_id and a.active and a.roles&&e.groups
 where s.manager and 'board_overdue'=any(s.categories) and r.answer='maybe' and (e.event_date+e.starts-interval '3 days') at time zone 'Europe/Berlin'<now() and (e.event_date+e.starts) at time zone 'Europe/Berlin'>now()
 ), selected as (
 select c.sid,c.event_key,c.kind from candidates c where not exists(select 1 from public.rfe_push_deliveries d where d.subscription_id=c.sid and d.event_key=c.event_key) order by c.at,c.sid,c.event_key limit 80
 ), claimed as (
 insert into public.rfe_push_deliveries(subscription_id,event_key,kind) select sid,event_key,kind from selected on conflict do nothing returning subscription_id,event_key,kind
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,'key',c.event_key,'kind',c.kind)),'[]'::jsonb) from claimed c join subs s on s.id=c.subscription_id;
$fn$;
revoke all on function public.rfe_push_claim() from public,anon,authenticated;
grant execute on function public.rfe_push_claim() to service_role;
