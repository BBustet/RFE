create table public.rfe_announcements (
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(btrim(title)) between 1 and 150),
 body text not null check(length(btrim(body)) between 1 and 6000),
 audience_all boolean not null default false,
 groups text[] not null default '{}' check(groups <@ array['vorstand','aktiv','unterstuetzer']::text[] and cardinality(groups)<=3),
 recipients uuid[] not null default '{}',
 publish_at timestamptz not null default now(),
 pinned boolean not null default false,
 require_receipt boolean not null default false,
 allow_comments boolean not null default false,
 created_by uuid references public.rfe_accounts(user_id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(audience_all or cardinality(groups)>0 or cardinality(recipients)>0)
);
create index rfe_ann_publish_idx on public.rfe_announcements(publish_at desc);
create table public.rfe_announcement_reads (
 announcement_id uuid not null references public.rfe_announcements(id) on delete cascade,
 user_id uuid not null references public.rfe_accounts(user_id) on delete cascade,
 read_at timestamptz not null default now(),
 confirmed_at timestamptz,
 primary key(announcement_id,user_id)
);
create table public.rfe_announcement_comments (
 id uuid primary key default gen_random_uuid(),
 announcement_id uuid not null references public.rfe_announcements(id) on delete cascade,
 user_id uuid references public.rfe_accounts(user_id) on delete set null,
 body text not null check(length(btrim(body)) between 1 and 1000),
 created_at timestamptz not null default now()
);
create index rfe_ann_comments_idx on public.rfe_announcement_comments(announcement_id,created_at);
create table public.rfe_announcement_files (
 id uuid primary key default gen_random_uuid(),
 announcement_id uuid not null references public.rfe_announcements(id) on delete cascade,
 name text not null check(length(name) between 1 and 180),
 mime text not null check(mime in ('image/jpeg','image/png','image/webp','image/gif','application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/plain')),
 size_bytes integer not null check(size_bytes between 1 and 5242880),
 object_path text not null unique,
 ready boolean not null default false,
 created_by uuid references public.rfe_accounts(user_id) on delete set null,
 created_at timestamptz not null default now()
);
create index rfe_ann_files_idx on public.rfe_announcement_files(announcement_id);
alter table public.rfe_announcements enable row level security;
alter table public.rfe_announcement_reads enable row level security;
alter table public.rfe_announcement_comments enable row level security;
alter table public.rfe_announcement_files enable row level security;
revoke all on public.rfe_announcements,public.rfe_announcement_reads,public.rfe_announcement_comments,public.rfe_announcement_files from public,anon,authenticated;
grant select,insert,update,delete on public.rfe_announcements,public.rfe_announcement_reads,public.rfe_announcement_comments,public.rfe_announcement_files to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('rfe-announcements','rfe-announcements',false,5242880,array['image/jpeg','image/png','image/webp','image/gif','application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/plain']);
create function public.rfe_announcements_api(p_actor uuid,p_action text,p_input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path=''
as $$
declare
 a public.rfe_accounts%rowtype;
 n public.rfe_announcements%rowtype;
 prior public.rfe_announcements%rowtype;
 f public.rfe_announcement_files%rowtype;
 manager boolean;
 eligible boolean;
 everyone boolean;
 group_list text[];
 person_list uuid[];
 chosen_time timestamptz;
 file_id uuid;
begin
 select * into a from public.rfe_accounts where user_id=p_actor and active and not must_change_password;
 if not found then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
 manager:=a.is_admin or 'vorstand'=any(a.roles);
 if p_action='list' then
   return jsonb_build_object('can_manage',manager,
   'messages',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'preview',left(x.body,180),'publish_at',x.publish_at,'pinned',x.pinned,'published',x.publish_at<=now(),'is_recipient',x.audience_all or x.groups&&a.roles or a.user_id=any(x.recipients),'unread',r.read_at is null,'require_receipt',x.require_receipt,'confirmed',r.confirmed_at is not null,'allow_comments',x.allow_comments,'author',coalesce(m.first_name||' '||m.last_name,'Vorstand')) order by (x.publish_at<=now() and x.pinned) desc,x.publish_at desc) from public.rfe_announcements x left join public.rfe_announcement_reads r on r.announcement_id=x.id and r.user_id=a.user_id left join public.rfe_accounts m on m.user_id=x.created_by where manager or (x.publish_at<=now() and (x.audience_all or x.groups&&a.roles or a.user_id=any(x.recipients)))),'[]'::jsonb),
   'people',case when manager then coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',m.first_name||' '||m.last_name) order by m.last_name,m.first_name) from public.rfe_accounts m where m.active),'[]'::jsonb) else '[]'::jsonb end);
 elsif p_action='save' then
   if not manager then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
   everyone:=coalesce((p_input->>'audience_all')::boolean,false);
   select coalesce(array_agg(distinct v),'{}'::text[]) into group_list from jsonb_array_elements_text(coalesce(p_input->'groups','[]'::jsonb)) v;
   select coalesce(array_agg(distinct v::uuid),'{}'::uuid[]) into person_list from jsonb_array_elements_text(coalesce(p_input->'recipients','[]'::jsonb)) v;
   if everyone then group_list:='{}';person_list:='{}';end if;
   if (not everyone and cardinality(group_list)=0 and cardinality(person_list)=0) or not(group_list<@array['vorstand','aktiv','unterstuetzer']::text[]) or exists(select 1 from unnest(person_list) u where not exists(select 1 from public.rfe_accounts m where m.user_id=u and m.active)) then return jsonb_build_object('error','Bitte gültige Empfänger auswählen.','status',400);end if;
   chosen_time:=coalesce(nullif(p_input->>'publish_at','')::timestamp at time zone 'Europe/Berlin',now());
   if nullif(p_input->>'id','') is not null then
     select * into prior from public.rfe_announcements where id=(p_input->>'id')::uuid for update;
     if not found then return jsonb_build_object('error','Mitteilung nicht gefunden.','status',404);end if;
     -- A published announcement cannot be silently moved into the future.
     if prior.publish_at<=now() then chosen_time:=prior.publish_at;end if;
     update public.rfe_announcements set title=btrim(p_input->>'title'),body=btrim(p_input->>'body'),audience_all=everyone,groups=group_list,recipients=person_list,publish_at=chosen_time,pinned=coalesce((p_input->>'pinned')::boolean,false),require_receipt=coalesce((p_input->>'require_receipt')::boolean,false),allow_comments=coalesce((p_input->>'allow_comments')::boolean,false),updated_at=now() where id=prior.id returning * into n;
     if (prior.title,prior.body,prior.audience_all,prior.groups,prior.recipients,prior.require_receipt) is distinct from (n.title,n.body,n.audience_all,n.groups,n.recipients,n.require_receipt) then delete from public.rfe_announcement_reads where announcement_id=n.id;end if;
   else
     insert into public.rfe_announcements(title,body,audience_all,groups,recipients,publish_at,pinned,require_receipt,allow_comments,created_by)
     values(btrim(p_input->>'title'),btrim(p_input->>'body'),everyone,group_list,person_list,chosen_time,coalesce((p_input->>'pinned')::boolean,false),coalesce((p_input->>'require_receipt')::boolean,false),coalesce((p_input->>'allow_comments')::boolean,false),a.user_id) returning * into n;
   end if;
   return jsonb_build_object('id',n.id);
 end if;
 if p_action in ('fileInfo','fileReady','fileDelete','fileForget') then
   select * into f from public.rfe_announcement_files where id=(p_input->>'file_id')::uuid;
   if not found then return jsonb_build_object('error','Datei nicht gefunden.','status',404);end if;
   select * into n from public.rfe_announcements where id=f.announcement_id for update;
 else
   select * into n from public.rfe_announcements where id=(p_input->>'id')::uuid for update;
 end if;
 if not found then return jsonb_build_object('error','Mitteilung nicht gefunden.','status',404);end if;
 eligible:=n.publish_at<=now() and (n.audience_all or n.groups&&a.roles or a.user_id=any(n.recipients));
 if not(manager or eligible) then return jsonb_build_object('error','Mitteilung nicht gefunden.','status',404);end if;
 if p_action='detail' then
   if eligible then insert into public.rfe_announcement_reads(announcement_id,user_id) values(n.id,a.user_id) on conflict do nothing;end if;
   return jsonb_build_object('message',to_jsonb(n)-'created_by'-'recipients'-'groups'||jsonb_build_object('published',n.publish_at<=now(),'is_recipient',eligible,'publish_local',to_char(timezone('Europe/Berlin',n.publish_at),'YYYY-MM-DD"T"HH24:MI'),'groups',case when manager then to_jsonb(n.groups) else '[]'::jsonb end,'recipients',case when manager then to_jsonb(n.recipients) else '[]'::jsonb end,'confirmed',exists(select 1 from public.rfe_announcement_reads r where r.announcement_id=n.id and r.user_id=a.user_id and r.confirmed_at is not null)),
   'comments',case when n.allow_comments then coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'body',c.body,'author',coalesce(m.first_name||' '||m.last_name,'Ehemaliges Mitglied'),'created_at',c.created_at) order by c.created_at) from public.rfe_announcement_comments c left join public.rfe_accounts m on m.user_id=c.user_id where c.announcement_id=n.id),'[]'::jsonb) else '[]'::jsonb end,
   'files',coalesce((select jsonb_agg(jsonb_build_object('id',z.id,'name',z.name,'mime',z.mime,'size_bytes',z.size_bytes,'ready',z.ready) order by z.created_at) from public.rfe_announcement_files z where z.announcement_id=n.id and (z.ready or manager)),'[]'::jsonb),
   'receipts',case when manager and n.require_receipt and n.publish_at<=now() then coalesce((select jsonb_agg(jsonb_build_object('name',m.first_name||' '||m.last_name,'confirmed_at',r.confirmed_at) order by m.last_name,m.first_name) from public.rfe_accounts m left join public.rfe_announcement_reads r on r.user_id=m.user_id and r.announcement_id=n.id where m.active and (n.audience_all or n.groups&&m.roles or m.user_id=any(n.recipients))),'[]'::jsonb) else '[]'::jsonb end);
 elsif p_action='confirm' then
   if not eligible or not n.require_receipt then return jsonb_build_object('error','Keine Lesebestätigung erforderlich.','status',403);end if;
   insert into public.rfe_announcement_reads(announcement_id,user_id,confirmed_at) values(n.id,a.user_id,now()) on conflict(announcement_id,user_id) do update set confirmed_at=coalesce(public.rfe_announcement_reads.confirmed_at,now());
   return jsonb_build_object('ok',true);
 elsif p_action='comment' then
   if not eligible or not n.allow_comments then return jsonb_build_object('error','Kommentare sind nicht erlaubt.','status',403);end if;
   insert into public.rfe_announcement_comments(announcement_id,user_id,body) values(n.id,a.user_id,btrim(p_input->>'body'));
   return jsonb_build_object('ok',true);
 elsif p_action='fileReserve' then
   if not manager then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
   perform pg_advisory_xact_lock(73668211);
   if (select count(*) from public.rfe_announcement_files where announcement_id=n.id)>=5 then return jsonb_build_object('error','Maximal fünf Anhänge pro Mitteilung.','status',400);end if;
   if (select coalesce(sum(size_bytes),0) from public.rfe_announcement_files)+coalesce((p_input->>'size_bytes')::integer,0)>209715200 then return jsonb_build_object('error','Das interne Speicherlimit von 200 MB ist erreicht.','status',400);end if;
   file_id:=gen_random_uuid();
   insert into public.rfe_announcement_files(id,announcement_id,name,mime,size_bytes,object_path,created_by)
   values(file_id,n.id,p_input->>'name',p_input->>'mime',(p_input->>'size_bytes')::integer,n.id::text||'/'||file_id::text,a.user_id) returning * into f;
   return jsonb_build_object('id',f.id,'path',f.object_path);
 elsif p_action='fileInfo' then
   if not f.ready then return jsonb_build_object('error','Der Upload ist noch nicht abgeschlossen.','status',409);end if;
   return jsonb_build_object('path',f.object_path,'name',f.name,'mime',f.mime);
 elsif p_action='fileReady' then
   if not manager then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
   update public.rfe_announcement_files set ready=true where id=f.id;return jsonb_build_object('ok',true);
 elsif p_action='fileDelete' then
   if not manager then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
   return jsonb_build_object('path',f.object_path);
 elsif p_action='fileForget' then
   if not manager then return jsonb_build_object('error','Keine Berechtigung.','status',403);end if;
   delete from public.rfe_announcement_files where id=f.id;return jsonb_build_object('ok',true);
 end if;
 return jsonb_build_object('error','Unbekannte Aktion.','status',400);
exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or invalid_parameter_value or numeric_value_out_of_range then
 return jsonb_build_object('error','Bitte alle Felder prüfen.','status',400);
end;
$$;
revoke all on function public.rfe_announcements_api(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rfe_announcements_api(uuid,text,jsonb) to service_role;