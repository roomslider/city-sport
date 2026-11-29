begin;

alter table public.products
  add column if not exists size text not null default '',
  add column if not exists color text not null default '';

drop function if exists public.list_shop_products_with_images(uuid);
create function public.list_shop_products_with_images(p_shop_id uuid)
returns table (
  id uuid, shop_id uuid, name text, brand text, category text, variant text, size text, color text, sku text,
  purchase_price numeric, selling_price numeric, stock integer, low_stock_at integer,
  active boolean, image_path text, image_gallery text[], created_at timestamptz
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query select p.id, p.shop_id, p.name, p.brand, p.category, p.variant, p.size, p.color, p.sku,
    case when public.is_shop_owner(p.shop_id) then p.purchase_price else 0::numeric end,
    p.selling_price, p.stock, p.low_stock_at, p.active, p.image_path, p.image_gallery, p.created_at
    from public.products p where p.shop_id = p_shop_id order by p.name, p.size, p.color;
end $$;

drop function if exists public.get_public_catalog_with_images(text);
create function public.get_public_catalog_with_images(p_slug text)
returns table (
  id uuid, name text, brand text, category text, variant text, size text, color text,
  selling_price numeric, stock integer, image_path text, image_gallery text[]
) language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.brand, p.category, p.variant, p.size, p.color,
    p.selling_price, p.stock, p.image_path, p.image_gallery
  from public.products p join public.shops s on s.id = p.shop_id
  where s.slug = lower(trim(p_slug)) and s.online_enabled and p.active and p.stock > 0
  order by p.category, p.name, p.size, p.color
$$;

do $$
declare
  v_definition text;
  v_old_columns text := 'variant, sku, purchase_price';
  v_new_columns text := 'variant, size, color, sku, purchase_price';
  v_old_values text := $old$coalesce(v_row->>'variant', ''),
      nullif(v_row->>'sku', '')$old$;
  v_new_values text := $new$coalesce(v_row->>'variant', ''),
      coalesce(v_row->>'size', ''), coalesce(v_row->>'color', ''),
      nullif(v_row->>'sku', '')$new$;
begin
  select pg_get_functiondef('public.restore_shop_backup_with_images(uuid, jsonb)'::regprocedure)
  into v_definition;
  if position(v_old_columns in v_definition) = 0 or position(v_old_values in v_definition) = 0 then
    raise exception 'Could not locate the product size/colour restore expressions';
  end if;
  v_definition := replace(v_definition, v_old_columns, v_new_columns);
  v_definition := replace(v_definition, v_old_values, v_new_values);
  execute v_definition;
end $$;

create or replace function public.set_product_variant_label()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_name text;
  v_size text;
  v_color text;
  v_variant text;
begin
  if new.product_id is null then return new; end if;
  select p.name, p.size, p.color into v_name, v_size, v_color
  from public.products p where p.id = new.product_id;
  if not found then return new; end if;
  v_variant := concat_ws(' / ', nullif(trim(v_size), ''), nullif(trim(v_color), ''));
  new.product_name := concat_ws(' · ', v_name, nullif(v_variant, ''));
  return new;
end $$;

drop trigger if exists sale_items_variant_label on public.sale_items;
create trigger sale_items_variant_label
  before insert on public.sale_items
  for each row execute function public.set_product_variant_label();

drop trigger if exists purchase_items_variant_label on public.purchase_items;
create trigger purchase_items_variant_label
  before insert on public.purchase_items
  for each row execute function public.set_product_variant_label();

drop trigger if exists stock_movements_variant_label on public.stock_movements;
create trigger stock_movements_variant_label
  before insert on public.stock_movements
  for each row execute function public.set_product_variant_label();

revoke all on function public.list_shop_products_with_images(uuid) from public, anon, authenticated;
revoke all on function public.get_public_catalog_with_images(text) from public, anon, authenticated;
grant execute on function public.list_shop_products_with_images(uuid) to authenticated;
grant execute on function public.get_public_catalog_with_images(text) to anon, authenticated;

commit;
