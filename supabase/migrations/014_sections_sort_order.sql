begin;

alter table public.products
  add column if not exists section text not null default 'sports',
  add column if not exists sort_order integer not null default 0,
  add column if not exists featured boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'products_section_check'
      and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint products_section_check check (section in ('sports', 'nutrition'));
  end if;
end $$;

create index if not exists products_section_sort_idx
  on public.products(shop_id, section, featured desc, sort_order asc, created_at asc);

drop function if exists public.list_shop_products_with_images(uuid);
create function public.list_shop_products_with_images(p_shop_id uuid)
returns table (
  id uuid, shop_id uuid, name text, description text, brand text, category text, section text,
  variant text, size text, color text, sku text, purchase_price numeric, selling_price numeric,
  stock integer, low_stock_at integer, active boolean, image_path text, image_gallery text[],
  featured boolean, sort_order integer, created_at timestamptz
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query select p.id, p.shop_id, p.name, p.description, p.brand, p.category, p.section,
    p.variant, p.size, p.color, p.sku,
    case when public.is_shop_owner(p.shop_id) then p.purchase_price else 0::numeric end,
    p.selling_price, p.stock, p.low_stock_at, p.active, p.image_path, p.image_gallery,
    p.featured, p.sort_order, p.created_at
    from public.products p
    where p.shop_id = p_shop_id
    order by p.featured desc, p.sort_order asc, p.created_at asc, p.name, p.size, p.color;
end $$;

drop function if exists public.get_public_catalog_with_images(text);
create function public.get_public_catalog_with_images(p_slug text)
returns table (
  id uuid, name text, description text, brand text, category text, section text,
  variant text, size text, color text, selling_price numeric, stock integer,
  image_path text, image_gallery text[], featured boolean, sort_order integer, active boolean
) language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.description, p.brand, p.category, p.section,
    p.variant, p.size, p.color, p.selling_price, p.stock,
    p.image_path, p.image_gallery, p.featured, p.sort_order, p.active
  from public.products p join public.shops s on s.id = p.shop_id
  where s.slug = lower(trim(p_slug))
    and s.online_enabled
    and p.active
  order by p.featured desc, p.sort_order asc, p.created_at asc, p.category, p.name, p.size, p.color
$$;

revoke all on function public.list_shop_products_with_images(uuid) from public, anon, authenticated;
revoke all on function public.get_public_catalog_with_images(text) from public, anon, authenticated;
grant execute on function public.list_shop_products_with_images(uuid) to authenticated;
grant execute on function public.get_public_catalog_with_images(text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
