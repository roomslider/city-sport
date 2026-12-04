begin;

alter function public.place_online_checkout(
  text, text, text, jsonb, text, text, text, text, text, text, text,
  double precision, double precision, text, text, text
) rename to place_online_checkout_authenticated_impl;

revoke all on function public.place_online_checkout_authenticated_impl(
  text, text, text, jsonb, text, text, text, text, text, text, text,
  double precision, double precision, text, text, text
) from public, anon, authenticated;

create function public.place_online_checkout(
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
begin
  if auth.uid() is null then
    raise exception 'Sign in is required to place an order';
  end if;
  if coalesce(trim(p_mobile), '') !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter a valid 10-digit Indian mobile number';
  end if;
  if p_delivery_type = 'delivery'
    and length(trim(coalesce(p_delivery_landmark, ''))) < 2 then
    raise exception 'Enter a nearby landmark for delivery';
  end if;

  return public.place_online_checkout_authenticated_impl(
    p_slug, p_customer_name, p_mobile, p_items, p_coupon_code, p_delivery_type,
    p_delivery_address, p_delivery_area, p_delivery_landmark, p_delivery_city,
    p_delivery_postal_code, p_delivery_latitude, p_delivery_longitude,
    p_delivery_instructions, p_customer_email, p_payment_preference
  );
end;
$$;

revoke all on function public.place_online_checkout(
  text, text, text, jsonb, text, text, text, text, text, text, text,
  double precision, double precision, text, text, text
) from public, anon, authenticated;
grant execute on function public.place_online_checkout(
  text, text, text, jsonb, text, text, text, text, text, text, text,
  double precision, double precision, text, text, text
) to authenticated;

commit;
