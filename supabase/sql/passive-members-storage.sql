-- Run only against Supabase, after passive-members-documents.sql.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('rfe-passive-documents','rfe-passive-documents',false,5242880,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
-- Even if another permissive policy is added, authenticated/anonymous clients cannot access this bucket.
drop policy if exists rfe_passive_documents_private on storage.objects;
create policy rfe_passive_documents_private on storage.objects as restrictive for all to anon,authenticated
using(bucket_id<>'rfe-passive-documents') with check(bucket_id<>'rfe-passive-documents');
commit;
