begin;

create table public.product_variant_mrp_function_archive (
  signature text primary key,
  definition text not null
);
revoke all on table public.product_variant_mrp_function_archive from public, anon, authenticated;
insert into public.product_variant_mrp_function_archive(signature, definition)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid)
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'save_product_variant',
    'list_shop_products_with_variants',
    'get_public_catalog_with_variants'
  );

alter table public.product_variants
  add column mrp numeric(12,2),
  add constraint product_variants_mrp_check
    check (mrp is null or mrp >= selling_price);

create or replace function public.save_product_variant(
  p_shop_id uuid, p_product_id uuid, p_variant_id uuid, p_product jsonb, p_variant jsonb
) returns void language plpgsql security definer set search_path = public
as $$
declare
  v_existing_product boolean;
  v_existing_variant boolean;
  v_selling_price numeric;
  v_mrp numeric;
begin
  if not public.is_shop_owner(p_shop_id) then raise exception 'Owner access required'; end if;
  if p_product_id is null or p_variant_id is null
    or jsonb_typeof(p_product) <> 'object' or jsonb_typeof(p_variant) <> 'object'
    or coalesce(trim(p_product->>'name'), '') = '' then
    raise exception 'Product details and one variant are required';
  end if;

  select exists(select 1 from public.products where id = p_product_id and shop_id = p_shop_id)
    into v_existing_product;
  if v_existing_product then
    update public.products set
      name = trim(p_product->>'name'),
      description = coalesce(p_product->>'description', ''),
      brand = coalesce(p_product->>'brand', ''),
      category = coalesce(p_product->>'category', ''),
      section = coalesce(p_product->>'section', 'sports'),
      active = coalesce((p_product->>'active')::boolean, true),
      image_path = nullif(p_product->>'image_path', ''),
      image_gallery = coalesce(array(select jsonb_array_elements_text(coalesce(p_product->'image_gallery', '[]'::jsonb))), '{}'),
      featured = coalesce((p_product->>'featured')::boolean, false),
      sort_order = coalesce((p_product->>'sort_order')::integer, 0)
    where id = p_product_id and shop_id = p_shop_id;
  else
    insert into public.products(
      id, shop_id, name, description, brand, category, section, active,
      image_path, image_gallery, featured, sort_order
    ) values (
      p_product_id, p_shop_id, trim(p_product->>'name'),
      coalesce(p_product->>'description', ''), coalesce(p_product->>'brand', ''),
      coalesce(p_product->>'category', ''), coalesce(p_product->>'section', 'sports'),
      coalesce((p_product->>'active')::boolean, true), nullif(p_product->>'image_path', ''),
      coalesce(array(select jsonb_array_elements_text(coalesce(p_product->'image_gallery', '[]'::jsonb))), '{}'),
      coalesce((p_product->>'featured')::boolean, false),
      coalesce((p_product->>'sort_order')::integer, 0)
    );
  end if;

  select exists(select 1 from public.product_variants where id = p_variant_id)
    into v_existing_variant;
  if v_existing_variant and not exists(
    select 1 from public.product_variants
    where id = p_variant_id and product_id = p_product_id and shop_id = p_shop_id
  ) then
    raise exception 'Variant does not belong to this product';
  end if;

  v_selling_price := nullif(p_variant->>'selling_price', '')::numeric;
  if v_existing_variant then
    if v_selling_price is null then
      select selling_price into v_selling_price from public.product_variants
      where id = p_variant_id and product_id = p_product_id and shop_id = p_shop_id;
    end if;
    if p_variant ? 'mrp' and nullif(p_variant->>'mrp', '') is not null then
      v_mrp := (p_variant->>'mrp')::numeric;
    elsif p_variant ? 'mrp' then
      v_mrp := null;
    else
      select mrp into v_mrp from public.product_variants
      where id = p_variant_id and product_id = p_product_id and shop_id = p_shop_id;
    end if;
  else
    v_selling_price := coalesce(v_selling_price, 0);
    v_mrp := nullif(p_variant->>'mrp', '')::numeric;
  end if;
  if v_mrp is not null and v_mrp < v_selling_price then
    raise exception 'MRP must be equal to or greater than the selling price.';
  end if;

  if v_existing_variant then
    update public.product_variants set
      size = coalesce(p_variant->>'size', ''),
      color = coalesce(p_variant->>'color', ''),
      sku = nullif(trim(p_variant->>'sku'), ''),
      purchase_price = coalesce(nullif(p_variant->>'purchase_price', '')::numeric, purchase_price),
      selling_price = coalesce(v_selling_price, selling_price),
      mrp = v_mrp,
      low_stock_at = coalesce(nullif(p_variant->>'low_stock_at', '')::integer, low_stock_at),
      active = coalesce((p_variant->>'active')::boolean, active),
      image_path = nullif(p_variant->>'image_path', ''),
      image_gallery = coalesce(array(select jsonb_array_elements_text(coalesce(p_variant->'image_gallery', '[]'::jsonb))), image_gallery)
    where id = p_variant_id and product_id = p_product_id and shop_id = p_shop_id;
  else
    insert into public.product_variants(
      id, product_id, shop_id, size, color, sku, purchase_price, selling_price, mrp,
      stock, low_stock_at, active, image_path, image_gallery
    ) values (
      p_variant_id, p_product_id, p_shop_id, coalesce(p_variant->>'size', ''),
      coalesce(p_variant->>'color', ''), nullif(trim(p_variant->>'sku'), ''),
      coalesce(nullif(p_variant->>'purchase_price', '')::numeric, 0),
      v_selling_price, v_mrp,
      coalesce(nullif(p_variant->>'stock', '')::integer, 0),
      coalesce(nullif(p_variant->>'low_stock_at', '')::integer, 5),
      coalesce((p_variant->>'active')::boolean, true),
      nullif(p_variant->>'image_path', ''),
      coalesce(array(select jsonb_array_elements_text(coalesce(p_variant->'image_gallery', '[]'::jsonb))), '{}')
    );
  end if;
end $$;

drop function public.list_shop_products_with_variants(uuid);
create function public.list_shop_products_with_variants(p_shop_id uuid)
returns table (
  id uuid, product_id uuid, shop_id uuid, name text, description text, brand text, category text,
  section text, variant text, size text, color text, sku text, purchase_price numeric,
  selling_price numeric, mrp numeric, stock integer, low_stock_at integer, active boolean, image_path text,
  image_gallery text[], featured boolean, sort_order integer, created_at timestamptz
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query
  select v.id, p.id, p.shop_id, p.name, p.description, p.brand, p.category, p.section,
    ''::text, v.size, v.color, v.sku,
    case when public.is_shop_owner(p.shop_id) then v.purchase_price else 0::numeric end,
    v.selling_price, v.mrp, v.stock, v.low_stock_at, (p.active and v.active),
    coalesce(v.image_path, p.image_path),
    case when cardinality(v.image_gallery) > 0 then v.image_gallery else p.image_gallery end,
    p.featured, p.sort_order, v.created_at
  from public.products p
  join public.product_variants v on v.product_id = p.id and v.shop_id = p_shop_id
  where p.shop_id = p_shop_id
  order by p.featured desc, p.sort_order, p.created_at, p.name, v.size, v.color;
end $$;

drop function public.get_public_catalog_with_variants(text);
create function public.get_public_catalog_with_variants(p_slug text)
returns table (
  id uuid, product_id uuid, name text, description text, brand text, category text, section text,
  variant text, size text, color text, selling_price numeric, mrp numeric, stock integer,
  image_path text, image_gallery text[], product_image_path text, product_image_gallery text[],
  featured boolean, sort_order integer, active boolean, rating_average numeric, rating_count integer
) language sql stable security definer set search_path = public
as $$
  select v.id, p.id, p.name, p.description, p.brand, p.category, p.section,
    ''::text, v.size, v.color, v.selling_price, v.mrp, v.stock,
    v.image_path, v.image_gallery, p.image_path, p.image_gallery,
    p.featured, p.sort_order, v.active, p.rating_average, p.rating_count
  from public.products p
  join public.shops s on s.id = p.shop_id
  join public.product_variants v on v.product_id = p.id and v.shop_id = p.shop_id
  where s.slug = lower(trim(p_slug)) and s.online_enabled and p.active and v.active
  order by p.featured desc, p.sort_order, p.created_at, p.category, p.name,
    v.selling_price, v.size, v.color
$$;

revoke all on function public.save_product_variant(uuid, uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.list_shop_products_with_variants(uuid) from public, anon, authenticated;
revoke all on function public.get_public_catalog_with_variants(text) from public, anon, authenticated;
grant execute on function public.save_product_variant(uuid, uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.list_shop_products_with_variants(uuid) to authenticated;
grant execute on function public.get_public_catalog_with_variants(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
