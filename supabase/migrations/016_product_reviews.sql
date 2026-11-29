begin;

alter table public.products
  add column if not exists rating_average numeric(3,2) not null default 0
    check (rating_average between 0 and 5),
  add column if not exists rating_count integer not null default 0
    check (rating_count >= 0);

create index if not exists products_section_category_sort_idx
  on public.products(shop_id, section, category, active, featured desc, sort_order, created_at);

create index if not exists products_section_brand_active_idx
  on public.products(shop_id, section, brand, active);

create index if not exists product_variants_product_active_idx
  on public.product_variants(product_id, active, size, color);

create table public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  name text not null default '' check (char_length(name) <= 80),
  comment text check (comment is null or char_length(comment) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'hidden')),
  created_at timestamptz not null default now()
);

create index product_reviews_product_status_created_idx
  on public.product_reviews(product_id, status, created_at desc);

create table public.product_review_rate_limits (
  client_key_hash text primary key,
  window_started_at timestamptz not null default now(),
  submission_count integer not null default 0 check (submission_count >= 0)
);

alter table public.product_reviews enable row level security;
alter table public.product_review_rate_limits enable row level security;

revoke all on public.product_reviews, public.product_review_rate_limits
  from public, anon, authenticated;
grant select on public.product_reviews to anon, authenticated;
grant update (status), delete on public.product_reviews to authenticated;

drop policy if exists "public reads approved product reviews" on public.product_reviews;
create policy "public reads approved product reviews" on public.product_reviews
  for select to anon, authenticated using (status = 'approved');

drop policy if exists "owners moderate product reviews" on public.product_reviews;
create policy "owners moderate product reviews" on public.product_reviews
  for select to authenticated using (
    exists (
      select 1 from public.products p
      where p.id = product_id and public.is_shop_owner(p.shop_id)
    )
  );
create policy "owners update review status" on public.product_reviews
  for update to authenticated using (
    exists (
      select 1 from public.products p
      where p.id = product_id and public.is_shop_owner(p.shop_id)
    )
  ) with check (
    status in ('pending', 'approved', 'hidden')
    and exists (
      select 1 from public.products p
      where p.id = product_id and public.is_shop_owner(p.shop_id)
    )
  );
create policy "owners delete product reviews" on public.product_reviews
  for delete to authenticated using (
    exists (
      select 1 from public.products p
      where p.id = product_id and public.is_shop_owner(p.shop_id)
    )
  );

create or replace function public.refresh_product_rating(p_product_id uuid)
returns void language sql security definer set search_path = public
as $$
  update public.products p
  set rating_average = coalesce(r.average_rating, 0),
      rating_count = coalesce(r.review_count, 0)
  from (
    select round(avg(pr.rating)::numeric, 2) as average_rating, count(*)::integer as review_count
    from public.product_reviews pr
    where pr.product_id = p_product_id and pr.status = 'approved'
  ) r
  where p.id = p_product_id
$$;

create or replace function public.sync_product_rating_from_review()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_product_rating(old.product_id);
    return old;
  end if;
  if tg_op = 'UPDATE' and old.product_id <> new.product_id then
    perform public.refresh_product_rating(old.product_id);
  end if;
  perform public.refresh_product_rating(new.product_id);
  return new;
end $$;

create trigger product_reviews_update_rating
  after insert or update of status, product_id or delete on public.product_reviews
  for each row execute function public.sync_product_rating_from_review();

create or replace function public.submit_product_review(
  p_product_id uuid,
  p_rating smallint,
  p_name text,
  p_comment text,
  p_client_key_hash text,
  p_honeypot text
) returns table (accepted boolean, rate_limited boolean)
language plpgsql security definer set search_path = public
as $$
declare
  v_count integer;
begin
  if p_rating not between 1 and 5 then raise exception 'Choose a rating from 1 to 5.'; end if;
  if char_length(coalesce(p_name, '')) > 80 or char_length(coalesce(p_comment, '')) > 1000 then
    raise exception 'Name or comment is too long.';
  end if;
  if coalesce(p_client_key_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Review could not be verified.';
  end if;
  if not exists (
    select 1 from public.products p join public.shops s on s.id = p.shop_id
    where p.id = p_product_id and p.active and s.online_enabled
  ) then raise exception 'This product is not available for review.'; end if;

  insert into public.product_review_rate_limits(client_key_hash, window_started_at, submission_count)
  values(p_client_key_hash, now(), 1)
  on conflict (client_key_hash) do update
  set window_started_at = case
        when product_review_rate_limits.window_started_at <= now() - interval '1 hour' then now()
        else product_review_rate_limits.window_started_at
      end,
      submission_count = case
        when product_review_rate_limits.window_started_at <= now() - interval '1 hour' then 1
        else product_review_rate_limits.submission_count + 1
      end
  returning submission_count into v_count;

  if coalesce(trim(p_honeypot), '') <> '' then
    return query select false, false;
    return;
  end if;
  if v_count > 3 then
    return query select false, true;
    return;
  end if;

  insert into public.product_reviews(product_id, rating, name, comment, status)
  values(p_product_id, p_rating, trim(coalesce(p_name, '')), nullif(trim(coalesce(p_comment, '')), ''), 'pending');
  return query select true, false;
end $$;

drop function if exists public.get_public_catalog_with_variants(text);
create function public.get_public_catalog_with_variants(p_slug text)
returns table (
  id uuid, product_id uuid, name text, description text, brand text, category text, section text,
  variant text, size text, color text, selling_price numeric, stock integer,
  image_path text, image_gallery text[], product_image_path text, product_image_gallery text[],
  featured boolean, sort_order integer, active boolean, rating_average numeric, rating_count integer
) language sql stable security definer set search_path = public
as $$
  select v.id, p.id, p.name, p.description, p.brand, p.category, p.section,
    ''::text, v.size, v.color, v.selling_price, v.stock,
    v.image_path, v.image_gallery, p.image_path, p.image_gallery,
    p.featured, p.sort_order, v.active, p.rating_average, p.rating_count
  from public.products p
  join public.shops s on s.id = p.shop_id
  join public.product_variants v on v.product_id = p.id and v.shop_id = p.shop_id
  where s.slug = lower(trim(p_slug)) and s.online_enabled and p.active and v.active
  order by p.featured desc, p.sort_order, p.created_at, p.category, p.name,
    v.selling_price, v.size, v.color
$$;

revoke all on function public.refresh_product_rating(uuid) from public, anon, authenticated;
revoke all on function public.sync_product_rating_from_review() from public, anon, authenticated;
revoke all on function public.submit_product_review(uuid, smallint, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.get_public_catalog_with_variants(text) from public, anon, authenticated;
grant execute on function public.submit_product_review(uuid, smallint, text, text, text, text)
  to anon, authenticated;
grant execute on function public.get_public_catalog_with_variants(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
