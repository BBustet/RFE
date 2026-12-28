-- Atomic import of one reviewed row: no partial member/booking writes or silent overwrites.
begin;
create function public.rfe_passive_import_row(p_actor uuid,p_input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare info jsonb; member jsonb; response jsonb; mid uuid; existing jsonb; p jsonb; y int; fee int; paid int; donated int; existing_due int;
 current_paid bigint; current_donation bigint; booking_count int; result_count int:=0; skipped int:=0; previous_error text;
 today date:=(now() at time zone 'Europe/Berlin')::date; mode text:=p_input->>'mode';
begin
 if not public.rfe_passive_can_manage(p_actor) then return jsonb_build_object('error','Keine Berechtigung.','status',403); end if;
 if mode is null or mode not in ('new','update','payments') or jsonb_typeof(p_input->'member') is distinct from 'object' or jsonb_typeof(p_input->'periods') is distinct from 'array' or jsonb_array_length(p_input->'periods')>60 then
  return jsonb_build_object('error','Ungültiger Importdatensatz.','status',400);
 end if;
 -- Serialise duplicate checks against other imports and ordinary member inserts.
 lock table public.rfe_passive_members in share row exclusive mode;
 member:=p_input->'member';
 if mode='new' then
  if coalesce((p_input->>'allow_duplicate')::boolean,false) is not true and exists(
   select 1 from public.rfe_passive_members x where
    (lower(btrim(x.first_name))=lower(btrim(member->>'first_name')) and lower(btrim(x.last_name))=lower(btrim(member->>'last_name')))
    or (btrim(coalesce(member->>'email',''))<>'' and lower(btrim(x.email))=lower(btrim(member->>'email')))
  ) then return jsonb_build_object('error','Mögliches Duplikat. Bitte Mitglied auswählen oder Neuanlage ausdrücklich bestätigen.','status',409); end if;
  member:=member-'id';
 elsif mode in ('update','payments') then
  mid:=(p_input->>'existing_id')::uuid;
  select to_jsonb(x) into existing from public.rfe_passive_members x where id=mid for update;
  if not found then return jsonb_build_object('error','Ausgewähltes Mitglied nicht gefunden.','status',404); end if;
  member:=(existing||member)||jsonb_build_object('id',mid);
  -- An omitted/blank mapped cell is not an instruction to erase an existing field.
 end if;
 if mode<>'payments' then
  response:=public.rfe_passive_write_api(p_actor,'saveMember',member);
  if response->>'ok' is distinct from 'true' then raise exception using errcode='P0001',message=coalesce(response->>'error','Mitglied konnte nicht gespeichert werden.'); end if;
  mid:=(response->>'id')::uuid;
 end if;
 select to_jsonb(x) into info from public.rfe_passive_members x where id=mid;
 for p in select value from jsonb_array_elements(p_input->'periods') loop
  y:=(p->>'year')::int;fee:=coalesce((p->>'due_cents')::int,(info->>'annual_fee_cents')::int);paid:=coalesce((p->>'paid_cents')::int,0);donated:=coalesce((p->>'donation_cents')::int,0);
  if y is null or y<1900 or y>extract(year from today) or fee<=0 or fee>100000000 or paid<0 or paid>fee or donated<0 or (paid::bigint+donated::bigint)>100000000 or
   (info->>'joined_date' is not null and y<extract(year from (info->>'joined_date')::date)) or (info->>'end_year' is not null and y>(info->>'end_year')::int) then
   raise exception using errcode='P0001',message='Ungültige Angaben zum Beitragsjahr.';
  end if;
  select due_cents into existing_due from public.rfe_passive_dues where member_id=mid and year=y for update;
  select count(*)::int,coalesce(sum(contribution_cents) filter(where not voided),0),coalesce(sum(donation_cents) filter(where not voided),0) into booking_count,current_paid,current_donation
   from public.rfe_passive_payments where member_id=mid and year=y;
  if booking_count>0 then
   if existing_due=fee and current_paid=paid and current_donation=donated then skipped:=skipped+1;continue;end if;
   raise exception using errcode='P0001',message='Beitragsjahr '||y||' enthält bereits Zahlungen. Bitte einzeln prüfen; es wird nichts überschrieben.';
  end if;
  if existing_due is not null and existing_due<>fee then
   raise exception using errcode='P0001',message='Beitragsjahr '||y||' hat bereits einen abweichenden Sollbetrag. Bitte einzeln prüfen.';
  end if;
  if existing_due is null then
   response:=public.rfe_passive_write_api(p_actor,'saveDue',jsonb_build_object('member_id',mid,'year',y,'due_cents',fee));
   if response->>'ok' is distinct from 'true' then raise exception using errcode='P0001',message=coalesce(response->>'error','Beitragsjahr konnte nicht angelegt werden.');end if;
  end if;
  if paid+donated>0 then
   -- Keep donation separate even if an old contribution was only partially paid.
   insert into public.rfe_passive_payments(member_id,year,contribution_cents,donation_cents,paid_on,method,notes)
    values(mid,y,paid,donated,nullif(p->>'paid_on','')::date,btrim(coalesce(p->>'method','')), 'Excel-Import') returning to_jsonb(rfe_passive_payments) into response;
   if nullif(p->>'paid_on','')::date>today then raise exception using errcode='P0001',message='Zahlungsdatum liegt in der Zukunft.';end if;
   insert into public.rfe_passive_history(actor_id,entity,entity_id,operation,current_value) values(p_actor,'payment',response->>'id','create',response);
  elsif existing_due is not null then skipped:=skipped+1;continue;
  end if;
  result_count:=result_count+1;
 end loop;
 return jsonb_build_object('ok',true,'id',mid,'periods_imported',result_count,'periods_unchanged',skipped);
exception when raise_exception then
 get stacked diagnostics previous_error=message_text;
 return jsonb_build_object('error',previous_error,'status',409);
when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation or not_null_violation or foreign_key_violation or unique_violation or numeric_value_out_of_range then
 return jsonb_build_object('error','Ungültiger Datensatz. Es wurde nichts für diese Zeile gespeichert.','status',400);
end $$;
revoke all on function public.rfe_passive_import_row(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.rfe_passive_import_row(uuid,jsonb) to service_role;
commit;
