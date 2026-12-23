-- Twinkling Treats: product image storage
-- Public reads are intentional: approved product photographs appear on the public storefront.
begin;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('product-images','product-images',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=true,file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp'];
create policy "product_images_public_storage_read" on storage.objects for select to anon,authenticated using (bucket_id='product-images');
create policy "product_images_staff_upload" on storage.objects for insert to authenticated with check (bucket_id='product-images' and public.has_role(array['super_admin','admin','content_manager']::public.app_role[]));
create policy "product_images_staff_update" on storage.objects for update to authenticated using (bucket_id='product-images' and public.has_role(array['super_admin','admin','content_manager']::public.app_role[])) with check (bucket_id='product-images' and public.has_role(array['super_admin','admin','content_manager']::public.app_role[]));
create policy "product_images_staff_delete" on storage.objects for delete to authenticated using (bucket_id='product-images' and public.has_role(array['super_admin','admin','content_manager']::public.app_role[]));
commit;
