-- Admin-only RFE resource overview; no new public data tables.
create table if not exists rfe_private.backup_usage (
 id boolean primary key default true check(id),
 artifact_count integer not null check(artifact_count between 0 and 10000),
 artifact_bytes bigint not null check(artifact_bytes between 0 and 1000000000000),
 reported_at timestamptz not null default now()
);
alter table rfe_private.backup_usage enable row level security;
revoke all on table rfe_private.backup_usage from public, anon, authenticated;
grant usage on schema rfe_private to service_role;
grant select,insert,update on table rfe_private.backup_usage to service_role;

create or replace function public.rfe_backup_usage_report(p_count integer,p_bytes bigint)
returns jsonb language plpgsql set search_path='' as $$
begin
 if p_count is null or p_bytes is null or p_count<0 or p_count>10000 or p_bytes<0 or p_bytes>1000000000000 then
    return jsonb_build_object('error','Ungültiger Messwert.','status',400);
 end if;
 insert into rfe_private.backup_usage(id,artifact_count,artifact_bytes,reported_at)
 values(true,p_count,p_bytes,now())
 on conflict(id) do update set artifact_count=excluded.artifact_count,artifact_bytes=excluded.artifact_bytes,reported_at=excluded.reported_at;
 return jsonb_build_object('ok',true);
end $$;

create or replace function public.rfe_admin_usage(p_actor uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare b jsonb;
begin
 if not exists(select 1 from public.rfe_accounts a where a.user_id=p_actor and a.active and a.is_admin and not a.must_change_password) then
    return jsonb_build_object('error','Keine Berechtigung.','status',403);
 end if;
 select jsonb_build_object('artifact_count',u.artifact_count,'artifact_bytes',u.artifact_bytes,'reported_at',u.reported_at) into b from rfe_private.backup_usage u where u.id;
 return jsonb_build_object(
   'measured_at',now(),
   'database_bytes',pg_database_size(current_database()),
   'storage_bytes',(select coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]{1,15}$' then (o.metadata->>'size')::bigint else 0 end),0) from storage.objects o),
   'storage_unknown_objects',(select count(*) from storage.objects o where coalesce(o.metadata->>'size','') !~ '^[0-9]{1,15}$'),
   'storage_objects',(select count(*) from storage.objects),
   'attachment_reserved_bytes',(select coalesce(sum(f.size_bytes),0) from public.rfe_announcement_files f),
   'attachment_count',(select count(*) from public.rfe_announcement_files f where f.ready),
   'registered_accounts',(select count(*) from public.rfe_accounts),
   'enabled_accounts',(select count(*) from public.rfe_accounts a where a.active),
   'backup',b
 );
end $$;
revoke execute on function public.rfe_backup_usage_report(integer,bigint) from public,anon,authenticated;
grant execute on function public.rfe_backup_usage_report(integer,bigint) to service_role;
revoke execute on function public.rfe_admin_usage(uuid) from public,anon,authenticated;
grant execute on function public.rfe_admin_usage(uuid) to service_role;
