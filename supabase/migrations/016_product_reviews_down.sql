-- Destructive rollback: this drops all customer-submitted product reviews and rate-limit records.
-- Back up those tables before running this file.
begin;

drop function if exists public.submit_product_review(uuid, smallint, text, text, text, text);
drop table if exists public.product_review_rate_limits;
drop table if exists public.product_reviews;
drop function if exists public.sync_product_rating_from_review();
drop function if exists public.refresh_product_rating(uuid);

drop index if exists public.products_section_category_sort_idx;
drop index if exists public.products_section_brand_active_idx;
drop index if exists public.product_variants_product_active_idx;
alter table public.products drop column if exists rating_average;
alter table public.products drop column if exists rating_count;

drop function if exists public.get_public_catalog_with_variants(text);
create function public.get_public_catalog_with_variants(p_slug text)
returns table (
  id uuid, product_id uuid, name text, description text, brand text, category text, section text,
  variant text, size text, color text, selling_price numeric, stock integer,
  image_path text, image_gallery text[], featured boolean, sort_order integer, active boolean
) language sql stable security definer set search_path = public
as $$
  select v.id, p.id, p.name, p.description, p.brand, p.category, p.section,
    ''::text, v.size, v.color, v.selling_price, v.stock,
    coalesce(v.image_path, p.image_path),
    case when cardinality(v.image_gallery) > 0 then v.image_gallery else p.image_gallery end,
    p.featured, p.sort_order, v.active
  from public.products p
  join public.shops s on s.id = p.shop_id
  join public.product_variants v on v.product_id = p.id and v.shop_id = p.shop_id
  where s.slug = lower(trim(p_slug))
    and s.online_enabled and p.active and v.active
  order by p.featured desc, p.sort_order, p.created_at, p.category, p.name,
    v.selling_price, v.size, v.color
$$;
revoke all on function public.get_public_catalog_with_variants(text) from public, anon, authenticated;
grant execute on function public.get_public_catalog_with_variants(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
