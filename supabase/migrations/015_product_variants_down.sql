begin;

do $$
begin
  if to_regclass('public.products_flat_archive') is null
    or to_regclass('public.product_variants') is null then
    raise exception 'Product variants migration is not installed.';
  end if;
  if exists (
    select 1 from public.sale_items where variant_id is null
  ) or exists (
    select 1 from public.purchase_items where variant_id is null
  ) or exists (
    select 1 from public.stock_movements where variant_id is null
  ) then
    raise exception 'Some post-migration history has no variant reference. Review it before rollback.';
  end if;
end $$;

drop trigger if exists product_variants_opening_stock on public.product_variants;
drop trigger if exists sale_items_variant_label on public.sale_items;
drop trigger if exists purchase_items_variant_label on public.purchase_items;
drop trigger if exists stock_movements_variant_label on public.stock_movements;

update public.products_flat_archive old
set name = p.name,
    description = p.description,
    brand = p.brand,
    category = p.category,
    section = p.section,
    active = v.active,
    image_path = coalesce(v.image_path, p.image_path),
    image_gallery = case when cardinality(v.image_gallery) > 0 then v.image_gallery else p.image_gallery end,
    featured = p.featured,
    sort_order = p.sort_order,
    size = v.size,
    color = v.color,
    sku = v.sku,
    purchase_price = v.purchase_price,
    selling_price = v.selling_price,
    stock = v.stock,
    low_stock_at = v.low_stock_at
from public.product_variants v
join public.products p on p.id = v.product_id
where old.id = v.id;

insert into public.products_flat_archive(
  id, shop_id, name, description, brand, category, section, variant, size, color, sku,
  purchase_price, selling_price, stock, low_stock_at, active, image_path, image_gallery,
  featured, sort_order, created_at
)
select v.id, p.shop_id, p.name, p.description, p.brand, p.category, p.section, '',
  v.size, v.color, v.sku, v.purchase_price, v.selling_price, v.stock, v.low_stock_at,
  v.active, coalesce(v.image_path, p.image_path),
  case when cardinality(v.image_gallery) > 0 then v.image_gallery else p.image_gallery end,
  p.featured, p.sort_order, v.created_at
from public.product_variants v
join public.products p on p.id = v.product_id
where not exists (select 1 from public.products_flat_archive old where old.id = v.id);

alter table public.sale_items drop constraint if exists sale_items_product_id_fkey;
alter table public.sale_items drop constraint if exists sale_items_variant_id_fkey;
alter table public.purchase_items drop constraint if exists purchase_items_product_id_fkey;
alter table public.purchase_items drop constraint if exists purchase_items_variant_id_fkey;
alter table public.stock_movements drop constraint if exists stock_movements_product_id_fkey;
alter table public.stock_movements drop constraint if exists stock_movements_variant_id_fkey;

update public.sale_items set product_id = variant_id;
update public.purchase_items set product_id = variant_id;
update public.stock_movements set product_id = variant_id;

alter table public.sale_items drop column variant_id;
alter table public.purchase_items drop column variant_id;
alter table public.stock_movements drop column variant_id;

drop policy if exists "owners manage products" on public.products;
drop policy if exists "owners manage product variants" on public.product_variants;

drop function if exists public.log_variant_opening_stock();
drop function if exists public.set_product_variant_label();
drop function if exists public.save_product_variant(uuid, uuid, uuid, jsonb, jsonb);
drop function if exists public.list_shop_products_with_variants(uuid);
drop function if exists public.get_public_catalog_with_variants(text);
drop function if exists public.list_shop_sales_with_variants(uuid);
drop function if exists public.record_variant_purchase(uuid, uuid, jsonb, numeric, text);
drop function if exists public.adjust_variant_stock(uuid, uuid, integer, text, text);
drop function if exists public.create_variant_sale(uuid, text, text, jsonb, numeric, numeric, text);
drop function if exists public.update_variant_counter_sale(uuid, text, text, jsonb, numeric);
drop function if exists public.delete_variant_counter_sale(uuid);
drop function if exists public.confirm_variant_online_order(uuid);
drop function if exists public.cancel_variant_online_order(uuid);
drop function if exists public.place_variant_online_order(text, text, text, jsonb, text);

drop table public.product_variants;
drop table public.products;
alter table public.products_flat_archive rename to products;
alter table public.products rename constraint products_flat_archive_pkey to products_pkey;
alter table public.products rename constraint products_flat_archive_shop_id_sku_key to products_shop_id_sku_key;
alter index public.products_flat_archive_shop_name_idx rename to products_shop_name_idx;

alter table public.sale_items
  add constraint sale_items_product_id_fkey
  foreign key (product_id) references public.products(id) on delete set null;
alter table public.purchase_items
  add constraint purchase_items_product_id_fkey
  foreign key (product_id) references public.products(id) on delete set null;
alter table public.stock_movements
  add constraint stock_movements_product_id_fkey
  foreign key (product_id) references public.products(id) on delete set null;

do $$
declare
  v_function record;
begin
  for v_function in
    select definition from public.product_variant_migration_function_archive
  loop
    execute v_function.definition;
  end loop;
end $$;

create trigger products_opening_stock
  after insert on public.products
  for each row execute function public.log_opening_stock();
create trigger sale_items_variant_label
  before insert on public.sale_items
  for each row execute function public.set_product_variant_label();
create trigger purchase_items_variant_label
  before insert on public.purchase_items
  for each row execute function public.set_product_variant_label();
create trigger stock_movements_variant_label
  before insert on public.stock_movements
  for each row execute function public.set_product_variant_label();

grant execute on function public.list_shop_products(uuid) to authenticated;
grant execute on function public.list_shop_products_with_images(uuid) to authenticated;
grant execute on function public.get_public_catalog(text) to anon, authenticated;
grant execute on function public.get_public_catalog_with_images(text) to anon, authenticated;
grant execute on function public.list_shop_sales(uuid) to authenticated;
grant execute on function public.record_purchase(uuid, uuid, jsonb, numeric, text) to authenticated;
grant execute on function public.adjust_stock(uuid, uuid, integer, text, text) to authenticated;
grant execute on function public.create_sale(uuid, text, text, jsonb, numeric, numeric, text) to authenticated;
grant execute on function public.update_counter_sale(uuid, text, text, jsonb, numeric) to authenticated;
grant execute on function public.delete_counter_sale(uuid) to authenticated;
grant execute on function public.confirm_online_order(uuid) to authenticated;
grant execute on function public.cancel_online_order(uuid) to authenticated;
grant execute on function public.place_online_order(text, text, text, jsonb, text) to anon, authenticated;
grant execute on function public.restore_shop_backup(uuid, jsonb) to authenticated;
grant execute on function public.restore_shop_backup_with_images(uuid, jsonb) to authenticated;

drop table public.product_variant_migration_map;
drop table public.product_variant_migration_function_archive;

notify pgrst, 'reload schema';
commit;
