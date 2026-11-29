begin;

comment on column public.products.image_path is
  'Cloudinary secure image URL; retained as image_path for backup compatibility.';

drop policy if exists "Shop owners upload product images" on storage.objects;
drop policy if exists "Shop owners update product images" on storage.objects;

do $$
declare
  v_definition text;
  v_old_expression text := $old$case when v_row->>'image_path' like p_shop_id::text || '/%' then v_row->>'image_path' else null end$old$;
  v_new_expression text := $new$case when v_row->>'image_path' like p_shop_id::text || '/%' or v_row->>'image_path' like 'https://res.cloudinary.com/%' then v_row->>'image_path' else null end$new$;
begin
  select pg_get_functiondef('public.restore_shop_backup_with_images(uuid, jsonb)'::regprocedure)
  into v_definition;
  if position(v_old_expression in v_definition) = 0 then
    raise exception 'Could not locate the product image restore expression';
  end if;
  v_definition := replace(v_definition, v_old_expression, v_new_expression);
  execute v_definition;
end $$;

commit;
