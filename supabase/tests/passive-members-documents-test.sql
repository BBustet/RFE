begin;
set local role service_role;
do $$
declare board uuid:='00000000-0000-4000-8000-000000000001'; normal uuid:='00000000-0000-4000-8000-000000000003';
 mid uuid; fid uuid; res jsonb; yr int:=extract(year from (now() at time zone 'Europe/Berlin'))::int;
begin
 mid:=(public.rfe_passive_write_api(board,'saveMember','{"first_name":"Synthetic","last_name":"Document"}')->>'id')::uuid;
 perform public.rfe_passive_ensure_current_dues();
 perform public.rfe_passive_ensure_current_dues();
 if (select count(*) from public.rfe_passive_dues where member_id=mid and year=yr)<>1 then raise exception 'Duplicate annual dues'; end if;
 if (select count(*) from public.rfe_passive_history where entity='due' and entity_id=mid::text||':'||yr and actor_id is null)<>1 then raise exception 'Automatic due audit missing';end if;
 if public.rfe_passive_documents_api(normal,'list',jsonb_build_object('member_id',mid))->>'status'<>'403' then raise exception 'Unauthorized read'; end if;
 res:=public.rfe_passive_documents_api(board,'reserve',jsonb_build_object('member_id',mid,'name','Test.pdf','mime','application/pdf','size_bytes',100));
 fid:=(res->>'id')::uuid;
 if fid is null or res->>'path'<>mid::text||'/'||fid::text then raise exception 'Invalid document reservation: %',res; end if;
 if public.rfe_passive_documents_api(board,'info',jsonb_build_object('file_id',fid))->>'status'<>'409' then raise exception 'Pending attachment readable';end if;
 res:=public.rfe_passive_documents_api(board,'ready',jsonb_build_object('file_id',fid));
 if res->>'state'<>'ready' then raise exception 'Ready failed'; end if;
 if jsonb_array_length(public.rfe_passive_documents_api(board,'list',jsonb_build_object('member_id',mid))->'documents')<>1 then raise exception 'Document list failed'; end if;
 if public.rfe_passive_documents_api(normal,'info',jsonb_build_object('file_id',fid))->>'status'<>'403' then raise exception 'Unauthorized download'; end if;
 if public.rfe_passive_documents_api(board,'deletePrepare',jsonb_build_object('file_id',fid))->>'status'<>'409' then raise exception 'Missing confirmation accepted'; end if;
 res:=public.rfe_passive_documents_api(board,'deletePrepare',jsonb_build_object('file_id',fid,'confirmed',true));
 if res->>'state'<>'deleting' then raise exception 'Delete preparation failed'; end if;
 res:=public.rfe_passive_documents_api(board,'deleteFinish',jsonb_build_object('file_id',fid));
 if res->>'state'<>'removed' then raise exception 'Delete finish failed'; end if;
 if (select count(*) from public.rfe_passive_history where entity='document' and entity_id=fid::text)<>2 then raise exception 'Document audit missing';end if;
 if jsonb_array_length(public.rfe_passive_documents_api(board,'list',jsonb_build_object('member_id',mid))->'documents')<>0 then raise exception 'Removed document listed';end if;
end $$;
reset role;
insert into storage.objects(bucket_id) values('rfe-passive-documents');
set local role authenticated;
do $$ begin
 if exists(select from storage.objects where bucket_id='rfe-passive-documents') then raise exception 'Private object visible despite restrictive policy';end if;
 begin
  insert into storage.objects(bucket_id) values('rfe-passive-documents');
  raise exception 'Private object writable';
 exception when insufficient_privilege then null;
 end;
 if has_function_privilege(current_user,'public.rfe_passive_documents_api(uuid,text,jsonb)','execute') then raise exception 'RPC exposed';end if;
end $$;
reset role;
rollback;
