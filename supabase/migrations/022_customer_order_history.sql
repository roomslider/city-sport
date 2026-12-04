begin;

create or replace function public.list_customer_orders(
  p_slug text,
  p_mobile text default null,
  p_customer_email text default null
) returns table (
  sale_id uuid,
  bill_no bigint,
  status text,
  fulfillment_status text,
  sale_date timestamptz,
  total numeric,
  delivery_type text,
  payment_preference text,
  sale_items jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.id, s.bill_no, s.status, s.fulfillment_status, s.sale_date,
    s.total, s.delivery_type, s.payment_preference,
    coalesce(items.rows, '[]'::jsonb)
  from public.sales s
  join public.shops shop on shop.id = s.shop_id
  left join lateral (
    select jsonb_agg(jsonb_build_object(
      'product_name', i.product_name,
      'quantity', i.quantity,
      'unit_price', i.unit_price
    ) order by i.id) as rows
    from public.sale_items i
    where i.sale_id = s.id
  ) items on true
  where shop.slug = p_slug
    and s.source = 'online'
    and (
      (
        nullif(trim(coalesce(p_mobile, '')), '') is not null
        and s.mobile = regexp_replace(trim(p_mobile), '\D', '', 'g')
      )
      or
      (
        nullif(trim(coalesce(p_customer_email, '')), '') is not null
        and lower(coalesce(s.customer_email, '')) =
            lower(trim(p_customer_email))
      )
    )
  order by s.sale_date desc
  limit 50;
$$;

revoke all on function public.list_customer_orders(text, text, text)
  from public, anon, authenticated;
grant execute on function public.list_customer_orders(text, text, text)
  to anon, authenticated;

notify pgrst, 'reload schema';
commit;
