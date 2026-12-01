begin;

alter table public.sales
  add column if not exists fulfillment_status text not null default 'not_applicable',
  add column if not exists delivery_type text not null default 'pickup',
  add column if not exists delivery_address text not null default '',
  add column if not exists delivery_area text not null default '',
  add column if not exists delivery_landmark text not null default '',
  add column if not exists delivery_city text not null default '',
  add column if not exists delivery_postal_code text not null default '',
  add column if not exists delivery_latitude double precision,
  add column if not exists delivery_longitude double precision,
  add column if not exists delivery_instructions text not null default '',
  add column if not exists customer_email text,
  add column if not exists payment_preference text not null default 'cash';

update public.sales
set fulfillment_status = case
      when status = 'pending' then 'pending'
      when status = 'cancelled' then 'cancelled'
      else 'delivered'
    end,
    delivery_type = 'delivery'
where source = 'online' and fulfillment_status = 'not_applicable';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_fulfillment_status_check'
  ) then
    alter table public.sales add constraint sales_fulfillment_status_check
      check (fulfillment_status in (
        'not_applicable', 'pending', 'confirmed', 'preparing', 'ready',
        'out_for_delivery', 'delivered', 'cancelled'
      ));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_delivery_type_check'
  ) then
    alter table public.sales add constraint sales_delivery_type_check
      check (delivery_type in ('delivery', 'pickup'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_payment_preference_check'
  ) then
    alter table public.sales add constraint sales_payment_preference_check
      check (payment_preference in ('cash', 'upi'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_delivery_coordinates_check'
  ) then
    alter table public.sales add constraint sales_delivery_coordinates_check
      check (
        (delivery_latitude is null and delivery_longitude is null)
        or (
          delivery_latitude between -90 and 90
          and delivery_longitude between -180 and 180
        )
      );
  end if;
end $$;

create index if not exists sales_online_orders_idx
  on public.sales(shop_id, fulfillment_status, sale_date desc)
  where source = 'online';

create or replace function public.place_online_checkout(
  p_slug text,
  p_customer_name text,
  p_mobile text,
  p_items jsonb,
  p_coupon_code text default null,
  p_delivery_type text default 'delivery',
  p_delivery_address text default null,
  p_delivery_area text default null,
  p_delivery_landmark text default null,
  p_delivery_city text default null,
  p_delivery_postal_code text default null,
  p_delivery_latitude double precision default null,
  p_delivery_longitude double precision default null,
  p_delivery_instructions text default null,
  p_customer_email text default null,
  p_payment_preference text default 'cash'
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sale_id uuid;
begin
  if p_delivery_type is null or p_delivery_type not in ('delivery', 'pickup') then
    raise exception 'Choose delivery or store pickup';
  end if;
  if p_payment_preference is null or p_payment_preference not in ('cash', 'upi') then
    raise exception 'Choose cash or UPI payment';
  end if;
  if p_delivery_type = 'delivery' and (
    length(trim(coalesce(p_delivery_address, ''))) < 8
    or length(trim(coalesce(p_delivery_address, ''))) > 240
    or length(trim(coalesce(p_delivery_area, ''))) < 2
    or length(trim(coalesce(p_delivery_area, ''))) > 120
    or length(trim(coalesce(p_delivery_city, ''))) < 2
    or length(trim(coalesce(p_delivery_city, ''))) > 80
    or coalesce(trim(p_delivery_postal_code), '') !~ '^[0-9]{6}$'
  ) then
    raise exception 'Enter a complete delivery address and a valid 6-digit PIN code';
  end if;
  if length(trim(coalesce(p_delivery_landmark, ''))) > 120
    or length(trim(coalesce(p_delivery_instructions, ''))) > 300 then
    raise exception 'Delivery notes are too long';
  end if;
  if (p_delivery_latitude is null) <> (p_delivery_longitude is null)
    or p_delivery_latitude is not null and (
      p_delivery_latitude not between -90 and 90
      or p_delivery_longitude not between -180 and 180
    ) then
    raise exception 'The selected map location is invalid';
  end if;
  if length(trim(coalesce(p_customer_email, ''))) > 320
    or coalesce(trim(p_customer_email), '') <> ''
    and trim(p_customer_email) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then
    raise exception 'Enter a valid email address';
  end if;

  v_sale_id := public.place_variant_online_order(
    p_slug, p_customer_name, p_mobile, p_items, p_coupon_code
  );
  update public.sales
  set delivery_type = p_delivery_type,
      delivery_address = case when p_delivery_type = 'delivery' then trim(p_delivery_address) else '' end,
      delivery_area = case when p_delivery_type = 'delivery' then trim(p_delivery_area) else '' end,
      delivery_landmark = case when p_delivery_type = 'delivery' then trim(coalesce(p_delivery_landmark, '')) else '' end,
      delivery_city = case when p_delivery_type = 'delivery' then trim(p_delivery_city) else '' end,
      delivery_postal_code = case when p_delivery_type = 'delivery' then trim(p_delivery_postal_code) else '' end,
      delivery_latitude = case when p_delivery_type = 'delivery' then p_delivery_latitude else null end,
      delivery_longitude = case when p_delivery_type = 'delivery' then p_delivery_longitude else null end,
      delivery_instructions = case when p_delivery_type = 'delivery' then trim(coalesce(p_delivery_instructions, '')) else '' end,
      customer_email = nullif(lower(trim(coalesce(p_customer_email, ''))), ''),
      payment_preference = p_payment_preference
  where id = v_sale_id;
  return v_sale_id;
end $$;

create or replace function public.confirm_variant_online_order(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales%rowtype;
  v_item public.sale_items%rowtype;
  v_variant public.product_variants%rowtype;
  v_product public.products%rowtype;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or not public.is_shop_member(v_sale.shop_id) then
    raise exception 'Order not found';
  end if;
  if v_sale.source <> 'online'
    or v_sale.status <> 'pending'
    or v_sale.fulfillment_status <> 'pending' then
    raise exception 'Only pending online orders can be confirmed';
  end if;

  for v_item in
    select * from public.sale_items
    where sale_id = p_sale_id
    order by variant_id
    for update
  loop
    if v_item.variant_id is null then
      raise exception 'An ordered variant is no longer available';
    end if;
    select * into v_variant from public.product_variants
      where id = v_item.variant_id and shop_id = v_sale.shop_id for update;
    if not found or v_variant.stock < v_item.quantity then
      raise exception 'Insufficient stock for %', v_item.product_name;
    end if;
    select * into v_product from public.products where id = v_variant.product_id;
    update public.product_variants
      set stock = stock - v_item.quantity
      where id = v_variant.id and stock >= v_item.quantity;
    if not found then
      raise exception 'Insufficient stock for %', v_item.product_name;
    end if;
    insert into public.stock_movements(
      shop_id, product_id, variant_id, product_name, quantity_delta, reason, note, created_by
    ) values (
      v_sale.shop_id, v_product.id, v_variant.id, v_item.product_name,
      -v_item.quantity, 'online_order', 'Confirmed online order', auth.uid()
    );
  end loop;
  update public.sales
  set status = 'completed', fulfillment_status = 'confirmed'
  where id = p_sale_id;
end $$;

create or replace function public.update_online_order_status(
  p_sale_id uuid,
  p_next_status text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales%rowtype;
  v_item public.sale_items%rowtype;
  v_variant public.product_variants%rowtype;
  v_product public.products%rowtype;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or not public.is_shop_member(v_sale.shop_id) then
    raise exception 'Order not found';
  end if;
  if v_sale.source <> 'online' then
    raise exception 'Only online orders have delivery statuses';
  end if;
  if p_next_status is null
    or p_next_status not in ('preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled') then
    raise exception 'Choose a valid next order status';
  end if;

  if p_next_status = 'cancelled' then
    if v_sale.fulfillment_status not in ('pending', 'confirmed', 'preparing', 'ready') then
      raise exception 'This order can no longer be cancelled';
    end if;
    if exists (select 1 from public.payments where sale_id = p_sale_id) then
      raise exception 'Record a refund before cancelling an order with payments';
    end if;
    if v_sale.fulfillment_status <> 'pending' then
      for v_item in
        select * from public.sale_items
        where sale_id = p_sale_id
        order by variant_id
        for update
      loop
        if v_item.variant_id is null then
          raise exception 'Cannot restore stock: an ordered variant is unavailable';
        end if;
        select * into v_variant from public.product_variants
          where id = v_item.variant_id and shop_id = v_sale.shop_id for update;
        if not found then
          raise exception 'Cannot restore stock: an ordered variant is unavailable';
        end if;
        select * into v_product from public.products where id = v_variant.product_id;
        update public.product_variants set stock = stock + v_item.quantity
          where id = v_variant.id;
        insert into public.stock_movements(
          shop_id, product_id, variant_id, product_name, quantity_delta, reason, note, created_by
        ) values (
          v_sale.shop_id, v_product.id, v_variant.id, v_item.product_name,
          v_item.quantity, 'return', 'Cancelled online order', auth.uid()
        );
      end loop;
    end if;
    update public.sales
    set status = 'cancelled', fulfillment_status = 'cancelled'
    where id = p_sale_id;
    return;
  end if;

  if not (
    (v_sale.fulfillment_status = 'confirmed' and p_next_status = 'preparing')
    or (v_sale.fulfillment_status = 'preparing' and p_next_status = 'ready')
    or (
      v_sale.fulfillment_status = 'ready'
      and (
        (v_sale.delivery_type = 'delivery' and p_next_status = 'out_for_delivery')
        or (v_sale.delivery_type = 'pickup' and p_next_status = 'delivered')
      )
    )
    or (v_sale.fulfillment_status = 'out_for_delivery' and p_next_status = 'delivered')
  ) then
    raise exception 'Invalid order status transition from % to %',
      v_sale.fulfillment_status, p_next_status;
  end if;

  update public.sales
  set fulfillment_status = p_next_status,
      status = case when p_next_status = 'delivered' then 'completed' else status end
  where id = p_sale_id;
end $$;

create or replace function public.cancel_variant_online_order(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.update_online_order_status(p_sale_id, 'cancelled');
end $$;

create or replace function public.list_shop_online_orders(p_shop_id uuid)
returns table (
  id uuid,
  bill_no bigint,
  status text,
  fulfillment_status text,
  sale_date timestamptz,
  customer_name text,
  mobile text,
  customer_email text,
  delivery_type text,
  delivery_address text,
  delivery_area text,
  delivery_landmark text,
  delivery_city text,
  delivery_postal_code text,
  delivery_latitude double precision,
  delivery_longitude double precision,
  delivery_instructions text,
  payment_preference text,
  subtotal numeric,
  tax_amount numeric,
  total numeric,
  sale_items jsonb,
  payments jsonb,
  coupon_code text,
  coupon_discount numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then
    raise exception 'Shop access required';
  end if;
  return query
    select s.id, s.bill_no, s.status, s.fulfillment_status, s.sale_date,
      s.customer_name, s.mobile, s.customer_email, s.delivery_type,
      s.delivery_address, s.delivery_area, s.delivery_landmark, s.delivery_city,
      s.delivery_postal_code, s.delivery_latitude, s.delivery_longitude,
      s.delivery_instructions, s.payment_preference, s.subtotal, s.tax_amount, s.total,
      coalesce(items.rows, '[]'::jsonb), coalesce(payments.rows, '[]'::jsonb),
      s.coupon_code, s.coupon_discount
    from public.sales s
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'product_id', i.product_id, 'variant_id', i.variant_id,
        'product_name', i.product_name, 'quantity', i.quantity,
        'unit_price', i.unit_price,
        'unit_cost', case when public.is_shop_owner(s.shop_id) then i.unit_cost else 0 end
      ) order by i.id) as rows
      from public.sale_items i where i.sale_id = s.id
    ) items on true
    left join lateral (
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'amount', p.amount, 'method', p.method, 'paid_at', p.paid_at
      ) order by p.paid_at) as rows
      from public.payments p where p.sale_id = s.id
    ) payments on true
    where s.shop_id = p_shop_id and s.source = 'online'
    order by s.sale_date desc
    limit 500;
end $$;

revoke all on function public.place_variant_online_order(text, text, text, jsonb, text)
  from public, anon, authenticated;
revoke all on function public.place_online_checkout(
  text, text, text, jsonb, text, text, text, text, text, text, text,
  double precision, double precision, text, text, text
) from public, anon, authenticated;
revoke all on function public.confirm_variant_online_order(uuid)
  from public, anon, authenticated;
revoke all on function public.update_online_order_status(uuid, text)
  from public, anon, authenticated;
revoke all on function public.cancel_variant_online_order(uuid)
  from public, anon, authenticated;
revoke all on function public.list_shop_online_orders(uuid)
  from public, anon, authenticated;

grant execute on function public.place_online_checkout(
  text, text, text, jsonb, text, text, text, text, text, text, text,
  double precision, double precision, text, text, text
) to anon, authenticated;
grant execute on function public.confirm_variant_online_order(uuid) to authenticated;
grant execute on function public.update_online_order_status(uuid, text) to authenticated;
grant execute on function public.cancel_variant_online_order(uuid) to authenticated;
grant execute on function public.list_shop_online_orders(uuid) to authenticated;

alter table public.web_push_events
  drop constraint if exists web_push_events_event_type_check;
alter table public.web_push_events
  add constraint web_push_events_event_type_check
  check (event_type in (
    'new_order', 'order_confirmed', 'order_cancelled', 'order_preparing',
    'order_ready', 'order_out_for_delivery', 'order_delivered'
  ));

notify pgrst, 'reload schema';
commit;
