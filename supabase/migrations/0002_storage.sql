-- Caisse Claire — private bucket for receipt photos.
-- Files live at <structure_id>/<receipt_id>.jpg ; members read, admins/contributors upload.
-- No update or delete policy: a receipt file is evidence and is never replaced.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 20971520, array['image/jpeg','image/png','application/pdf'])
on conflict (id) do nothing;

drop policy if exists "receipts read" on storage.objects;
create policy "receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'receipts'
         and public.has_role(((storage.foldername(name))[1])::uuid, array['admin','contributor','viewer']));

drop policy if exists "receipts upload" on storage.objects;
create policy "receipts upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts'
              and public.has_role(((storage.foldername(name))[1])::uuid, array['admin','contributor']));
