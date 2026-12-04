begin;

alter table public.sales
  add column if not exists customer_user_id uuid references auth.users(id) on delete set null;

create index if not exists sales_customer_orders_idx
  on public.sales(customer_user_id, sale_date desc)
  where source = 'online';

update public.sales s
set customer_user_id = u.id
from auth.users u
where s.customer_user_id is null
  and s.source = 'online'
  and s.customer_email is not null
  and lower(trim(s.customer_email)) = lower(u.email);

create table if not exists public.customer_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  mobile text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_profiles_username_check
    check (username ~ '^[a-z0-9_]{3,20}$'),
  constraint customer_profiles_mobile_check
    check (mobile ~ '^[6-9][0-9]{9}$')
);

create unique index if not exists customer_profiles_username_unique
  on public.customer_profiles(lower(username));

alter table public.customer_profiles enable row level security;
revoke all on public.customer_profiles from public, anon, authenticated;

create or replace function public.save_customer_profile(
  p_username text,
  p_mobile text
) returns table (username text, mobile text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_username text := lower(trim(coalesce(p_username, '')));
  v_mobile text := regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g');
begin
  if v_user_id is null then
    raise exception 'Sign in to save your customer profile';
  end if;
  if v_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'Username must be 3–20 characters using letters, numbers or underscores';
  end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter a valid 10-digit Indian mobile number';
  end if;

  insert into public.customer_profiles as current_profile(user_id, username, mobile, updated_at)
  values (v_user_id, v_username, v_mobile, now())
  on conflict (user_id) do update
    set username = excluded.username,
        mobile = excluded.mobile,
        updated_at = now();

  return query
    select current_profile.username, current_profile.mobile
    from public.customer_profiles current_profile
    where current_profile.user_id = v_user_id;
end;
$$;

create or replace function public.get_customer_profile()
returns table (username text, mobile text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select profile.username, profile.mobile
  from public.customer_profiles profile
  where profile.user_id = auth.uid();
$$;

drop function if exists public.list_customer_orders(text, text, text);

create function public.list_customer_orders(p_slug text)
returns table (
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
  where auth.uid() is not null
    and s.customer_user_id = auth.uid()
    and s.source = 'online'
    and shop.slug = p_slug
  order by s.sale_date desc
  limit 50;
$$;

create or replace function public.link_online_sale_to_customer()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.source = 'online' then
    new.customer_user_id := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists sales_link_online_customer on public.sales;
create trigger sales_link_online_customer
before insert on public.sales
for each row execute function public.link_online_sale_to_customer();

revoke all on function public.save_customer_profile(text, text)
  from public, anon, authenticated;
revoke all on function public.get_customer_profile()
  from public, anon, authenticated;
revoke all on function public.list_customer_orders(text)
  from public, anon, authenticated;
grant execute on function public.save_customer_profile(text, text)
  to authenticated;
grant execute on function public.get_customer_profile()
  to authenticated;
grant execute on function public.list_customer_orders(text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
