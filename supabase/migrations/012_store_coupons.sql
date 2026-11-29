begin;

create table if not exists public.store_coupons (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  code text not null,
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  discount_value numeric(12,2) not null check (discount_value > 0),
  minimum_subtotal numeric(12,2) not null default 0 check (minimum_subtotal >= 0),
  maximum_discount numeric(12,2) check (maximum_discount is null or maximum_discount > 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  usage_limit integer check (usage_limit is null or usage_limit > 0),
  used_count integer not null default 0 check (used_count >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (discount_type <> 'percent' or discount_value <= 100),
  check (expires_at is null or expires_at > starts_at),
  unique (shop_id, code)
);

alter table public.sales
  add column if not exists coupon_code text,
  add column if not exists coupon_discount numeric(12,2) not null default 0 check (coupon_discount >= 0);

alter table public.store_coupons enable row level security;
grant select, insert, update on public.store_coupons to authenticated;
drop policy if exists "owners manage store coupons" on public.store_coupons;
create policy "owners manage store coupons" on public.store_coupons
  for all to authenticated
  using (public.is_shop_owner(shop_id))
  with check (public.is_shop_owner(shop_id));

create index if not exists store_coupons_shop_active_idx on public.store_coupons(shop_id, active);

create or replace function public.validate_online_coupon(
  p_slug text,
  p_code text,
  p_subtotal numeric
) returns table (is_valid boolean, message text, discount_amount numeric)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_shop_id uuid;
  v_coupon store_coupons%rowtype;
  v_discount numeric := 0;
  v_now timestamptz := now();
begin
  select s.id into v_shop_id from shops s
  where s.slug = lower(trim(p_slug)) and s.online_enabled;
  if v_shop_id is null then
    return query select false, 'The store is not available.', 0::numeric;
    return;
  end if;
  if coalesce(trim(p_code), '') = '' then
    return query select false, 'Enter a coupon code.', 0::numeric;
    return;
  end if;
  if p_subtotal is null or p_subtotal <= 0 then
    return query select false, 'Add an item to your cart first.', 0::numeric;
    return;
  end if;

  select c.* into v_coupon from store_coupons c
  where c.shop_id = v_shop_id and c.code = upper(trim(p_code));
  if not found or not v_coupon.active then
    return query select false, 'This coupon is not valid.', 0::numeric;
    return;
  end if;
  if v_coupon.starts_at > v_now then
    return query select false, 'This coupon is not active yet.', 0::numeric;
    return;
  end if;
  if v_coupon.expires_at is not null and v_coupon.expires_at <= v_now then
    return query select false, 'This coupon has expired.', 0::numeric;
    return;
  end if;
  if v_coupon.usage_limit is not null and v_coupon.used_count >= v_coupon.usage_limit then
    return query select false, 'This coupon has reached its usage limit.', 0::numeric;
    return;
  end if;
  if p_subtotal < v_coupon.minimum_subtotal then
    return query select false, format('Minimum order for this coupon is ₹%s.', trim(to_char(v_coupon.minimum_subtotal, 'FM999999999990.00'))), 0::numeric;
    return;
  end if;

  if v_coupon.discount_type = 'percent' then
    v_discount := p_subtotal * v_coupon.discount_value / 100;
  else
    v_discount := v_coupon.discount_value;
  end if;
  if v_coupon.maximum_discount is not null then
    v_discount := least(v_discount, v_coupon.maximum_discount);
  end if;
  v_discount := round(least(v_discount, p_subtotal), 2);
  return query select true, 'Coupon applied.', v_discount;
end $$;

drop function if exists public.place_online_order(text, text, text, jsonb);
create function public.place_online_order(
  p_slug text,
  p_customer_name text,
  p_mobile text,
  p_items jsonb,
  p_coupon_code text default null
) returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_shop shops%rowtype;
  v_coupon store_coupons%rowtype;
  v_sale_id uuid;
  v_item jsonb;
  v_product products%rowtype;
  v_subtotal numeric := 0;
  v_discount numeric := 0;
  v_discount_pct numeric := 0;
  v_taxable numeric := 0;
  v_tax numeric := 0;
  v_total numeric := 0;
  v_qty integer;
begin
  select * into v_shop from shops where slug = lower(trim(p_slug)) and online_enabled;
  if not found then raise exception 'Store not found'; end if;
  if coalesce(trim(p_customer_name), '') = '' or trim(p_mobile) !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter name and a valid 10-digit mobile number';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Cart is empty';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'quantity', '') !~ '^[1-9][0-9]*$'
      or coalesce(v_item->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Cart contains an invalid item';
    end if;
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from products
    where id = (v_item->>'product_id')::uuid and shop_id = v_shop.id and active
    for update;
    if not found or v_product.stock < v_qty then
      raise exception 'An item is unavailable or has insufficient stock';
    end if;
    v_subtotal := v_subtotal + v_qty * v_product.selling_price;
  end loop;

  if coalesce(trim(p_coupon_code), '') <> '' then
    select * into v_coupon from store_coupons
    where shop_id = v_shop.id and code = upper(trim(p_coupon_code))
    for update;
    if not found or not v_coupon.active or v_coupon.starts_at > now()
      or (v_coupon.expires_at is not null and v_coupon.expires_at <= now())
      or (v_coupon.usage_limit is not null and v_coupon.used_count >= v_coupon.usage_limit)
      or v_subtotal < v_coupon.minimum_subtotal then
      raise exception 'This coupon is invalid, expired, or no longer available';
    end if;
    if v_coupon.discount_type = 'percent' then
      v_discount := v_subtotal * v_coupon.discount_value / 100;
    else
      v_discount := v_coupon.discount_value;
    end if;
    if v_coupon.maximum_discount is not null then
      v_discount := least(v_discount, v_coupon.maximum_discount);
    end if;
    v_discount := round(least(v_discount, v_subtotal), 2);
  end if;

  v_taxable := v_subtotal - v_discount;
  if v_subtotal > 0 then v_discount_pct := v_discount / v_subtotal * 100; end if;
  if v_shop.gst_enabled then v_tax := round(v_taxable * v_shop.gst_rate / 100, 2); end if;
  v_total := v_taxable + v_tax;
  insert into sales(
    shop_id, source, status, customer_name, mobile, subtotal, discount_pct,
    coupon_code, coupon_discount, tax_rate, tax_amount, total
  )
  values(
    v_shop.id, 'online', 'pending', trim(p_customer_name), trim(p_mobile), v_subtotal,
    v_discount_pct, nullif(upper(trim(coalesce(p_coupon_code, ''))), ''), v_discount,
    case when v_shop.gst_enabled then v_shop.gst_rate else 0 end, v_tax, v_total
  )
  returning id into v_sale_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_product from products where id = (v_item->>'product_id')::uuid and shop_id = v_shop.id;
    v_qty := (v_item->>'quantity')::integer;
    insert into sale_items(sale_id, product_id, product_name, quantity, unit_price, unit_cost)
    values(v_sale_id, v_product.id, v_product.name, v_qty, v_product.selling_price, v_product.purchase_price);
  end loop;

  if v_coupon.id is not null then
    update store_coupons set used_count = used_count + 1 where id = v_coupon.id;
  end if;
  return v_sale_id;
end $$;

drop function if exists public.list_shop_sales(uuid);
create function public.list_shop_sales(p_shop_id uuid)
returns table (
  id uuid, bill_no bigint, source text, status text, sale_date timestamptz, customer_name text,
  mobile text, subtotal numeric, discount_pct numeric, tax_amount numeric, total numeric,
  sale_items jsonb, payments jsonb, coupon_code text, coupon_discount numeric
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query
    select s.id, s.bill_no, s.source, s.status, s.sale_date, s.customer_name, s.mobile,
      s.subtotal, s.discount_pct, s.tax_amount, s.total,
      coalesce(items.rows, '[]'::jsonb), coalesce(payments.rows, '[]'::jsonb),
      s.coupon_code, s.coupon_discount
    from sales s
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'product_id', i.product_id, 'product_name', i.product_name,
        'quantity', i.quantity, 'unit_price', i.unit_price,
        'unit_cost', case when public.is_shop_owner(s.shop_id) then i.unit_cost else 0 end
      ) order by i.id) as rows
      from sale_items i where i.sale_id = s.id
    ) items on true
    left join lateral (
      select jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'method', p.method, 'paid_at', p.paid_at) order by p.paid_at) as rows
      from public.payments p where p.sale_id = s.id
    ) payments on true
    where s.shop_id = p_shop_id order by s.sale_date desc limit 500;
end $$;

do $$
declare
  v_definition text;
  v_old_insert text := 'discount_pct, tax_rate, tax_amount, total)';
  v_new_insert text := 'discount_pct, coupon_code, coupon_discount, tax_rate, tax_amount, total)';
  v_old_values text := $old$coalesce(nullif(v_row->>'discount_pct', '')::numeric, nullif(v_row->>'disc', '')::numeric, 0),
      coalesce(nullif(v_row->>'tax_rate', '')::numeric, 0), coalesce(nullif(v_row->>'tax_amount', '')::numeric, 0),$old$;
  v_new_values text := $new$coalesce(nullif(v_row->>'discount_pct', '')::numeric, nullif(v_row->>'disc', '')::numeric, 0),
      nullif(upper(trim(coalesce(v_row->>'coupon_code', ''))), ''),
      coalesce(nullif(v_row->>'coupon_discount', '')::numeric, 0),
      coalesce(nullif(v_row->>'tax_rate', '')::numeric, 0), coalesce(nullif(v_row->>'tax_amount', '')::numeric, 0),$new$;
begin
  select pg_get_functiondef('public.restore_shop_backup_with_images(uuid, jsonb)'::regprocedure)
  into v_definition;
  if position(v_old_insert in v_definition) = 0 or position(v_old_values in v_definition) = 0 then
    raise exception 'Could not locate the sale coupon backup expressions';
  end if;
  v_definition := replace(v_definition, v_old_insert, v_new_insert);
  v_definition := replace(v_definition, v_old_values, v_new_values);
  execute v_definition;
end $$;

revoke all on function public.validate_online_coupon(text, text, numeric) from public, anon, authenticated;
grant execute on function public.validate_online_coupon(text, text, numeric) to anon, authenticated;
revoke all on function public.place_online_order(text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.place_online_order(text, text, text, jsonb, text) to anon, authenticated;
revoke all on function public.list_shop_sales(uuid) from public, anon, authenticated;
grant execute on function public.list_shop_sales(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
