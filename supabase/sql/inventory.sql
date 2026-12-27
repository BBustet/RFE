-- RFE inventory: private data, service-role RPC only. No public assets or personal data.
create table rfe_private.instruments (
 id uuid primary key default gen_random_uuid(), number text not null unique check(length(number) between 1 and 50),
 kind text not null check(kind in ('Fanfare','kleines Horn','großes Horn','Lanze','Marschtrommel','Snare','Trompete','Posaune')),
 ownership text not null check(ownership in ('club','private')), maker text not null default '', model text not null default '',
 serial text not null default '', acquired date, price numeric(12,2) check(price>=0), condition text not null default 'good' check(condition in ('good','damaged','broken','repair')), notes text not null default ''
);
create table rfe_private.instrument_loans (
 id uuid primary key default gen_random_uuid(), instrument_id uuid not null references rfe_private.instruments(id),
 user_id uuid not null references public.rfe_accounts(user_id), issued_at timestamptz not null default now(), confirmed_at timestamptz, returned_at timestamptz
);
create unique index instrument_one_current on rfe_private.instrument_loans(instrument_id) where returned_at is null;
create table rfe_private.uniform_stock (
 id uuid primary key default gen_random_uuid(), number text not null unique check(length(number) between 1 and 50),
 kind text not null check(kind in ('Krawatte','Emblem','Schulterstücke','Uniformjacke (alt)','Uniformjacke (neu)','Winterjacke')),
 size text not null check(length(size) between 1 and 40), total integer not null check(total between 0 and 10000),
 damaged integer not null default 0 check(damaged>=0), broken integer not null default 0 check(broken>=0), repair integer not null default 0 check(repair>=0), notes text not null default '',
 unique(kind,size), check(damaged+broken+repair<=total)
);
create table rfe_private.uniform_loans (
 id uuid primary key default gen_random_uuid(), stock_id uuid not null references rfe_private.uniform_stock(id),
 user_id uuid not null references public.rfe_accounts(user_id), quantity integer not null check(quantity between 1 and 10000),
 mode text not null check(mode in ('club','deposit','purchase')), condition text not null check(condition in ('good','damaged','broken','repair')),
 payment text check(payment in ('unpaid','partial','paid')), issued_at timestamptz not null default now(), confirmed_at timestamptz,
 returned_at timestamptz, refunded boolean not null default false,
 check((mode='club' and payment is null) or (mode<>'club' and payment is not null)),
 check(returned_at is null or mode='deposit')
);
create table rfe_private.inventory_shirts (
 user_id uuid primary key references public.rfe_accounts(user_id), blue boolean not null default false, white boolean not null default false
);
create table rfe_private.inventory_reports (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.rfe_accounts(user_id),
 target_kind text not null check(target_kind in ('instrument','uniform')), target_id uuid not null,
 target_label text not null, description text not null check(length(description) between 1 and 1000),
 photo bytea check(octet_length(photo) between 4 and 1048576), created_at timestamptz not null default now(),
 resolved_at timestamptz, check(photo is not null or resolved_at is not null)
);
create table rfe_private.inventory_notices (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.rfe_accounts(user_id), message text not null, created_at timestamptz not null default now(), read_at timestamptz
);
alter table rfe_private.instruments enable row level security;
alter table rfe_private.instrument_loans enable row level security;
alter table rfe_private.uniform_stock enable row level security;
alter table rfe_private.uniform_loans enable row level security;
alter table rfe_private.inventory_shirts enable row level security;
alter table rfe_private.inventory_reports enable row level security;
alter table rfe_private.inventory_notices enable row level security;
revoke all on rfe_private.instruments,rfe_private.instrument_loans,rfe_private.uniform_stock,rfe_private.uniform_loans,rfe_private.inventory_shirts,rfe_private.inventory_reports,rfe_private.inventory_notices from public,anon,authenticated;
grant select,insert,update,delete on rfe_private.instruments,rfe_private.instrument_loans,rfe_private.uniform_stock,rfe_private.uniform_loans,rfe_private.inventory_shirts,rfe_private.inventory_reports,rfe_private.inventory_notices to service_role;
create index inventory_notices_user on rfe_private.inventory_notices(user_id,created_at desc);
create index inventory_uniform_stock on rfe_private.uniform_loans(stock_id);
create index inventory_instrument_user on rfe_private.instrument_loans(user_id);
create index inventory_uniform_user on rfe_private.uniform_loans(user_id);

create function public.rfe_inventory_api(p_actor uuid,p_action text,p_input jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 a public.rfe_accounts%rowtype; manager boolean; x jsonb; y jsonb; ident uuid; target uuid; recipient uuid;
 i rfe_private.instruments%rowtype; il rfe_private.instrument_loans%rowtype; s rfe_private.uniform_stock%rowtype; ul rfe_private.uniform_loans%rowtype; r rfe_private.inventory_reports%rowtype;
 n integer; used integer; damaged_count integer; broken_count integer; repair_count integer; qty integer; state text; m text; num text; label text; photo_bytes bytea; pay text; owner_type text;
begin
 select * into a from public.rfe_accounts where user_id=p_actor and active and not must_change_password;
 if not found then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
 manager:=a.is_admin or 'vorstand'=any(a.roles);
 if p_action='notices' then
   return jsonb_build_object('notices',(select coalesce(jsonb_agg(to_jsonb(v) order by v.created_at desc),'[]') from (select id,message,created_at,read_at from rfe_private.inventory_notices where user_id=p_actor and (read_at is null or created_at>=now()-interval '30 days')) v));
 end if;
 if p_action='read' then
   update rfe_private.inventory_notices set read_at=now() where user_id=p_actor and read_at is null and (p_input->>'id' is null or id=(p_input->>'id')::uuid);
   return jsonb_build_object('ok',true);
 end if;
 if p_action in ('list','export') then
   if p_action='export' and not a.is_admin then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
   return jsonb_build_object('can_manage',manager,'can_export',a.is_admin,
     'instruments',(select coalesce(jsonb_agg(to_jsonb(t) order by t.number),'[]') from rfe_private.instruments t where manager or exists(select 1 from rfe_private.instrument_loans l where l.instrument_id=t.id and l.user_id=p_actor and l.returned_at is null)),
     'instrument_loans',(select coalesce(jsonb_agg(to_jsonb(t) order by t.issued_at desc),'[]') from rfe_private.instrument_loans t where manager or (t.user_id=p_actor and t.returned_at is null)),
     'stock',(select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('assigned',q.used,'available_good',t.total-q.used-t.damaged-t.broken-t.repair) order by t.kind,t.size),'[]') from rfe_private.uniform_stock t cross join lateral (select coalesce(sum(l.quantity),0)::integer used from rfe_private.uniform_loans l where l.stock_id=t.id and l.returned_at is null and l.mode<>'purchase') q where manager),
     'uniform_loans',(select coalesce(jsonb_agg(to_jsonb(t)||jsonb_build_object('kind',st.kind,'size',st.size,'number',st.number) order by t.issued_at desc),'[]') from rfe_private.uniform_loans t join rfe_private.uniform_stock st on st.id=t.stock_id where manager or t.user_id=p_actor),
     'shirts',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from rfe_private.inventory_shirts t where manager or t.user_id=p_actor),
     'members',(select coalesce(jsonb_agg(jsonb_build_object('id',user_id,'name',first_name||' '||last_name,'active',active) order by last_name,first_name),'[]') from public.rfe_accounts where manager or user_id=p_actor),
     'reports',(select coalesce(jsonb_agg(to_jsonb(t)-'photo'||jsonb_build_object('has_photo',photo is not null) order by t.created_at desc),'[]') from rfe_private.inventory_reports t where manager or t.user_id=p_actor));
 end if;
 if p_action='photo' then
   select * into r from rfe_private.inventory_reports where id=(p_input->>'id')::uuid and (manager or user_id=p_actor);
   if not found or r.photo is null then return jsonb_build_object('error','Foto nicht verfügbar.','status',404); end if;
   return jsonb_build_object('photo',replace(encode(r.photo,'base64'),E'\n',''));
 end if;
 -- Serialize stock mutations and quota checks, including batch actions.
 perform pg_advisory_xact_lock(754352628);
 if p_action='shirts' then
   insert into rfe_private.inventory_shirts(user_id,blue,white) values(p_actor,coalesce((p_input->>'blue')::boolean,false),coalesce((p_input->>'white')::boolean,false))
   on conflict(user_id) do update set blue=excluded.blue,white=excluded.white;
 elsif p_action='confirm' then
   ident:=(p_input->>'id')::uuid;
   if p_input->>'kind'='instrument' then
     update rfe_private.instrument_loans set confirmed_at=coalesce(confirmed_at,now()) where id=ident and user_id=p_actor and returned_at is null;
   elsif p_input->>'kind'='uniform' then
     update rfe_private.uniform_loans set confirmed_at=coalesce(confirmed_at,now()) where id=ident and user_id=p_actor and returned_at is null;
   else raise exception 'Ungültige Zuweisung.'; end if;
   if not found then return jsonb_build_object('error','Zuweisung nicht gefunden.','status',404); end if;
 elsif p_action='report' then
   ident:=(p_input->>'id')::uuid;m:=p_input->>'kind';
   if m='instrument' then
     select t.kind||' · '||t.number into label from rfe_private.instrument_loans l join rfe_private.instruments t on t.id=l.instrument_id where l.id=ident and l.user_id=p_actor and l.returned_at is null;
   elsif m='uniform' then
     select t.kind||' · '||t.size into label from rfe_private.uniform_loans l join rfe_private.uniform_stock t on t.id=l.stock_id where l.id=ident and l.user_id=p_actor and l.returned_at is null;
   end if;
   if label is null then return jsonb_build_object('error','Keine eigene Zuweisung.','status',403); end if;
   if length(coalesce(p_input->>'photo','')) not between 8 and 1398104 then raise exception 'Ein Foto bis 1 MB ist erforderlich.'; end if;
   photo_bytes:=decode(p_input->>'photo','base64');
   if octet_length(photo_bytes) not between 4 and 1048576 or substring(photo_bytes from 1 for 3)<>decode('ffd8ff','hex') or substring(photo_bytes from octet_length(photo_bytes)-1 for 2)<>decode('ffd9','hex') then raise exception 'Bitte ein gültiges JPEG-Foto hochladen.'; end if;
   if (select coalesce(sum(octet_length(photo)),0) from rfe_private.inventory_reports)+octet_length(photo_bytes)>31457280 then raise exception 'Speichergrenze für Schadensfotos erreicht. Bitte den Vorstand kontaktieren.'; end if;
   insert into rfe_private.inventory_reports(user_id,target_kind,target_id,target_label,description,photo) values(p_actor,m,ident,label,btrim(p_input->>'description'),photo_bytes);
   insert into rfe_private.inventory_notices(user_id,message) select user_id,'Neue Schadensmeldung: '||label from public.rfe_accounts where active and (is_admin or 'vorstand'=any(roles));
 else
   if not manager then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
   if p_action='instrumentSave' then
     ident:=nullif(p_input->>'id','')::uuid;num:=nullif(btrim(p_input->>'number'),'');owner_type:=p_input->>'ownership';
     if ident is not null and not exists(select 1 from rfe_private.instruments where id=ident) then raise exception 'Instrument nicht gefunden.'; end if;
     if num is null then num:='I-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)); end if;
     if ident is null then
       insert into rfe_private.instruments(number,kind,ownership,maker,model,serial,acquired,price,condition,notes) values(num,p_input->>'kind',owner_type,left(coalesce(p_input->>'maker',''),100),left(coalesce(p_input->>'model',''),100),left(coalesce(p_input->>'serial',''),100),nullif(p_input->>'acquired','')::date,nullif(p_input->>'price','')::numeric,p_input->>'condition',left(coalesce(p_input->>'notes',''),1000));
     else
       update rfe_private.instruments set number=num,kind=p_input->>'kind',ownership=owner_type,maker=left(coalesce(p_input->>'maker',''),100),model=left(coalesce(p_input->>'model',''),100),serial=left(coalesce(p_input->>'serial',''),100),acquired=nullif(p_input->>'acquired','')::date,price=nullif(p_input->>'price','')::numeric,condition=p_input->>'condition',notes=left(coalesce(p_input->>'notes',''),1000) where id=ident;
     end if;
   elsif p_action='instrumentIssue' then
     ident:=(p_input->>'id')::uuid;recipient:=(p_input->>'user_id')::uuid;
     select * into i from rfe_private.instruments where id=ident;
     if not found or i.condition in ('broken','repair') then raise exception 'Dieses Instrument ist nicht ausgabefähig.'; end if;
     if not exists(select 1 from public.rfe_accounts where user_id=recipient and active) then raise exception 'Benutzer nicht aktiv.'; end if;
     insert into rfe_private.instrument_loans(instrument_id,user_id) values(ident,recipient);
     insert into rfe_private.inventory_notices(user_id,message) values(recipient,'Instrument erhalten? Bitte bestätigen: '||i.kind);
   elsif p_action='instrumentReturn' then
     update rfe_private.instrument_loans set returned_at=now() where id=(p_input->>'id')::uuid and returned_at is null;
     if not found then raise exception 'Keine offene Ausgabe.'; end if;
   elsif p_action='stockSave' then
     ident:=nullif(p_input->>'id','')::uuid;num:=nullif(btrim(p_input->>'number'),'');
     if num is null then num:='U-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)); end if;
     n:=(p_input->>'total')::integer;damaged_count:=(p_input->>'damaged')::integer;broken_count:=(p_input->>'broken')::integer;repair_count:=(p_input->>'repair')::integer;
     select coalesce(sum(quantity),0)::integer into used from rfe_private.uniform_loans where stock_id=ident and returned_at is null and mode<>'purchase';
     if n<used+damaged_count+broken_count+repair_count then raise exception 'Gesamtbestand kleiner als zugewiesene und markierte Stückzahl.'; end if;
     if ident is null then
       insert into rfe_private.uniform_stock(number,kind,size,total,damaged,broken,repair,notes) values(num,p_input->>'kind',btrim(p_input->>'size'),n,damaged_count,broken_count,repair_count,left(coalesce(p_input->>'notes',''),1000));
     else
       select * into s from rfe_private.uniform_stock where id=ident;
       if not found then raise exception 'Bestand nicht gefunden.'; end if;
       if exists(select 1 from rfe_private.uniform_loans where stock_id=ident) and (s.kind<>p_input->>'kind' or s.size<>btrim(p_input->>'size')) then raise exception 'Teil und Größe sind bei bestehenden Zuweisungen nicht änderbar.'; end if;
       update rfe_private.uniform_stock set number=num,kind=p_input->>'kind',size=btrim(p_input->>'size'),total=n,damaged=damaged_count,broken=broken_count,repair=repair_count,notes=left(coalesce(p_input->>'notes',''),1000) where id=ident;
     end if;
   elsif p_action='uniformIssue' then
     recipient:=(p_input->>'user_id')::uuid;
     if not exists(select 1 from public.rfe_accounts where user_id=recipient and active) then raise exception 'Benutzer nicht aktiv.'; end if;
     if jsonb_typeof(p_input->'items') is distinct from 'array' or jsonb_array_length(p_input->'items') not between 1 and 30 then raise exception 'Bitte 1 bis 30 Positionen auswählen.'; end if;
     for x in select value from jsonb_array_elements(p_input->'items') loop
       select * into s from rfe_private.uniform_stock where id=(x->>'id')::uuid;
       if not found then raise exception 'Bestand nicht gefunden.'; end if;
       qty:=(x->>'quantity')::integer;state:=x->>'condition';m:=x->>'mode';pay:=case when m='club' then null else x->>'payment' end;
       if qty is null or qty<1 or qty>10000 or state is null or state not in ('good','damaged') or m is null or m not in ('club','deposit','purchase') or (m<>'club' and s.kind<>'Uniformjacke (neu)') then raise exception 'Ungültige Ausgabe.'; end if;
       select coalesce(sum(quantity),0)::integer into used from rfe_private.uniform_loans where stock_id=s.id and returned_at is null and mode<>'purchase';
       if (case when state='good' then s.total-used-s.damaged-s.broken-s.repair else s.damaged end)<qty then raise exception 'Nicht genügend verfügbare Teile: % (%).',s.kind,s.size; end if;
       insert into rfe_private.uniform_loans(stock_id,user_id,quantity,mode,condition,payment) values(s.id,recipient,qty,m,state,pay);
       update rfe_private.uniform_stock set total=total-case when m='purchase' then qty else 0 end,damaged=damaged-case when state='damaged' then qty else 0 end where id=s.id;
     end loop;
     insert into rfe_private.inventory_notices(user_id,message) values(recipient,'Uniformteile erhalten? Bitte im Inventar bestätigen.');
   elsif p_action='uniformReturn' then
     if jsonb_typeof(p_input->'items') is distinct from 'array' or jsonb_array_length(p_input->'items') not between 1 and 30 then raise exception 'Bitte Rückgaben auswählen.'; end if;
     for x in select value from jsonb_array_elements(p_input->'items') loop
       select * into ul from rfe_private.uniform_loans where id=(x->>'id')::uuid and returned_at is null and mode<>'purchase';
       if not found then raise exception 'Keine offene Vereinsausgabe.'; end if;
       qty:=(x->>'quantity')::integer;state:=x->>'condition';
       if qty is null or qty<1 or qty>ul.quantity or state is null or state not in ('good','damaged','broken','repair') then raise exception 'Ungültige Rückgabe.'; end if;
       update rfe_private.uniform_stock set damaged=damaged+case when state='damaged' then qty else 0 end,broken=broken+case when state='broken' then qty else 0 end,repair=repair+case when state='repair' then qty else 0 end where id=ul.stock_id;
       if qty=ul.quantity then
         if ul.mode='deposit' then update rfe_private.uniform_loans set returned_at=now(),condition=state where id=ul.id;
         else delete from rfe_private.uniform_loans where id=ul.id; end if;
       else
         update rfe_private.uniform_loans set quantity=quantity-qty where id=ul.id;
         if ul.mode='deposit' then insert into rfe_private.uniform_loans(stock_id,user_id,quantity,mode,condition,payment,issued_at,confirmed_at,returned_at) values(ul.stock_id,ul.user_id,qty,ul.mode,state,ul.payment,ul.issued_at,ul.confirmed_at,now()); end if;
       end if;
     end loop;
   elsif p_action='uniformUpdate' then
     select * into ul from rfe_private.uniform_loans where id=(p_input->>'id')::uuid;
     if not found then raise exception 'Zuweisung nicht gefunden.'; end if;
     update rfe_private.uniform_loans set condition=coalesce(p_input->>'condition',condition),payment=case when mode='club' then null else coalesce(p_input->>'payment',payment) end,refunded=case when returned_at is not null and mode='deposit' then coalesce((p_input->>'refunded')::boolean,refunded) else false end where id=ul.id;
   elsif p_action='resolveReport' then
     update rfe_private.inventory_reports set resolved_at=coalesce(resolved_at,now()) where id=(p_input->>'id')::uuid;
     if not found then raise exception 'Meldung nicht gefunden.'; end if;
   elsif p_action='removeReportPhoto' then
     update rfe_private.inventory_reports set photo=null where id=(p_input->>'id')::uuid and resolved_at is not null;
     if not found then raise exception 'Nur erledigte Meldungen können ohne Foto archiviert werden.'; end if;
   else raise exception 'Unbekannte Aktion.';
   end if;
 end if;
 return jsonb_build_object('ok',true);
exception
 when unique_violation then return jsonb_build_object('error','Inventarnummer, Bestandsposition oder Ausgabe existiert bereits.','status',409);
 when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value or datetime_field_overflow or invalid_datetime_format then return jsonb_build_object('error','Bitte Eingaben prüfen.','status',400);
 when raise_exception then return jsonb_build_object('error',SQLERRM,'status',400);
end $$;
revoke execute on function public.rfe_inventory_api(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rfe_inventory_api(uuid,text,jsonb) to service_role;

