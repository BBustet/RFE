-- Only genuine mistaken entries without recorded payments, documents or active transfers.
-- No deletion of actual club data occurs when installing this function.
begin;
grant delete on public.rfe_passive_members,public.rfe_passive_periods,public.rfe_passive_period_societies,public.rfe_passive_dues,public.rfe_passive_history to service_role;
create function public.rfe_passive_delete_mistake(p_actor uuid,p_member uuid,p_confirmed boolean) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare m public.rfe_passive_members%rowtype;
begin
 -- Do not trust the request's role. Lock the verified administrator account for this transaction.
 perform 1 from public.rfe_accounts a where a.user_id=p_actor and a.active and not a.must_change_password and a.is_admin for share;
 if not found then return jsonb_build_object('error','Nur Administratoren dürfen Fehleinträge löschen.','status',403);end if;
 if p_member is null then return jsonb_build_object('error','Mitglied fehlt.','status',400);end if;
 -- All financial writes and document reservations lock the same member row.
 select * into m from public.rfe_passive_members where id=p_member for update;
 if not found then return jsonb_build_object('error','Mitglied nicht gefunden.','status',404);end if;
 if m.linked_account_id is not null or m.membership_status='aktiv'
    or exists(select 1 from public.rfe_passive_periods where member_id=m.id and source<>'initial')
    or (select count(*) from public.rfe_passive_periods where member_id=m.id)<>1 then
  return jsonb_build_object('error','Löschen gesperrt: Es gibt einen Mitgliedschaftswechsel.','status',409);
 end if;
 if exists(select 1 from public.rfe_passive_payments where member_id=m.id)
    or exists(select 1 from public.rfe_passive_history h where h.entity='payment' and (h.previous->>'member_id'=m.id::text or h.current_value->>'member_id'=m.id::text)) then
  return jsonb_build_object('error','Löschen gesperrt: Es wurden bereits Zahlungen oder Spenden erfasst (auch stornierte).','status',409);
 end if;
 if exists(select 1 from public.rfe_passive_documents where member_id=m.id)
    or exists(select 1 from public.rfe_passive_history h where h.entity='document' and (h.previous->>'member_id'=m.id::text or h.current_value->>'member_id'=m.id::text)) then
  return jsonb_build_object('error','Löschen gesperrt: Es wurden bereits Dokumente hinterlegt oder reserviert.','status',409);
 end if;
 if p_confirmed is not true then return jsonb_build_object('ok',true,'eligible',true);end if;
 -- Open dues are merely expected amounts, not payments. Remove all derived records and
 -- the mistaken entry's own audit rows, leaving unrelated club history untouched.
 delete from public.rfe_passive_history h where (h.entity='member' and h.entity_id=m.id::text)
  or (h.entity='due' and split_part(h.entity_id,':',1)=m.id::text);
 delete from public.rfe_passive_dues where member_id=m.id;
 delete from public.rfe_passive_period_societies where period_id in (select id from public.rfe_passive_periods where member_id=m.id);
 delete from public.rfe_passive_periods where member_id=m.id;
 delete from public.rfe_passive_members where id=m.id;
 return jsonb_build_object('ok',true,'deleted',true);
exception when foreign_key_violation then
 -- Any new dependency rolls the entire transaction back.
 return jsonb_build_object('error','Löschen gesperrt: Es existieren weitere zugehörige Daten.','status',409);
end $$;
revoke all on function public.rfe_passive_delete_mistake(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.rfe_passive_delete_mistake(uuid,uuid,boolean) to service_role;
commit;
