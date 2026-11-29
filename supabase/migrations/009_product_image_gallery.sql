begin;

alter table public.products
  add column if not exists image_gallery text[] not null default '{}';

update public.products
set image_gallery = array[image_path]
where image_path is not null and cardinality(image_gallery) = 0;

drop function if exists public.list_shop_products_with_images(uuid);
create function public.list_shop_products_with_images(p_shop_id uuid)
returns table (
  id uuid, shop_id uuid, name text, brand text, category text, variant text, sku text,
  purchase_price numeric, selling_price numeric, stock integer, low_stock_at integer,
  active boolean, image_path text, image_gallery text[], created_at timestamptz
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query select p.id, p.shop_id, p.name, p.brand, p.category, p.variant, p.sku,
    case when public.is_shop_owner(p.shop_id) then p.purchase_price else 0::numeric end,
    p.selling_price, p.stock, p.low_stock_at, p.active, p.image_path, p.image_gallery, p.created_at
    from public.products p where p.shop_id = p_shop_id order by p.name;
end $$;

drop function if exists public.get_public_catalog_with_images(text);
create function public.get_public_catalog_with_images(p_slug text)
returns table (
  id uuid, name text, brand text, category text, variant text,
  selling_price numeric, stock integer, image_path text, image_gallery text[]
) language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.brand, p.category, p.variant, p.selling_price, p.stock,
    p.image_path, p.image_gallery
  from public.products p join public.shops s on s.id = p.shop_id
  where s.slug = lower(trim(p_slug)) and s.online_enabled and p.active and p.stock > 0
  order by p.category, p.name
$$;

do $$
declare
  v_definition text;
  v_old_insert text := 'active, image_path)';
  v_new_insert text := 'active, image_path, image_gallery)';
  v_old_image text := $old$case when v_row->>'image_path' like p_shop_id::text || '/%' or v_row->>'image_path' like 'https://res.cloudinary.com/%' then v_row->>'image_path' else null end$old$;
  v_new_image text := $new$case when v_row->>'image_path' like p_shop_id::text || '/%' or v_row->>'image_path' like 'https://res.cloudinary.com/%' then v_row->>'image_path' else null end,
      case
        when jsonb_typeof(v_row->'image_gallery') = 'array' then
          coalesce(array(
            select image_url
            from jsonb_array_elements_text(v_row->'image_gallery') as images(image_url)
            where image_url like 'https://res.cloudinary.com/%'
          ), '{}'::text[])
        when v_row->>'image_path' like 'https://res.cloudinary.com/%' then array[v_row->>'image_path']
        else '{}'::text[]
      end$new$;
begin
  select pg_get_functiondef('public.restore_shop_backup_with_images(uuid, jsonb)'::regprocedure)
  into v_definition;
  if position(v_old_insert in v_definition) = 0 or position(v_old_image in v_definition) = 0 then
    raise exception 'Could not locate the product image restore expressions';
  end if;
  v_definition := replace(v_definition, v_old_insert, v_new_insert);
  v_definition := replace(v_definition, v_old_image, v_new_image);
  execute v_definition;
end $$;

revoke all on function public.list_shop_products_with_images(uuid) from public, anon, authenticated;
revoke all on function public.get_public_catalog_with_images(text) from public, anon, authenticated;
grant execute on function public.list_shop_products_with_images(uuid) to authenticated;
grant execute on function public.get_public_catalog_with_images(text) to anon, authenticated;

commit;
