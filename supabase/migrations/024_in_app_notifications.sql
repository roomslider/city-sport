begin;

create table public.app_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references auth.users(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  sale_id uuid references public.sales(id) on delete cascade,
  audience text not null check (audience in ('customer', 'admin')),
  notification_type text not null check (notification_type in ('order_status', 'admin_message', 'new_order')),
  title text not null,
  body text not null,
  target_url text not null,
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index app_notifications_recipient_idx
  on public.app_notifications(recipient_user_id, audience, created_at desc);
create index app_notifications_unread_idx
  on public.app_notifications(recipient_user_id, shop_id, audience)
  where read_at is null;

alter table public.app_notifications enable row level security;
revoke all on public.app_notifications from public, anon, authenticated;
grant all on public.app_notifications to service_role;

alter table public.web_push_events
  drop constraint if exists web_push_events_event_type_check;
alter table public.web_push_events
  add constraint web_push_events_event_type_check
  check (event_type in (
    'new_order', 'order_confirmed', 'order_preparing', 'order_ready',
    'order_out_for_delivery', 'order_delivered', 'order_cancelled'
  ));

create or replace function public.notify_admins_of_online_order()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.source = 'online' then
    insert into public.app_notifications(
      recipient_user_id, shop_id, sale_id, audience, notification_type,
      title, body, target_url, dedupe_key
    )
    select m.user_id, new.shop_id, new.id, 'admin', 'new_order',
      'New online order',
      format('Order B%s from %s needs attention.', new.bill_no, coalesce(nullif(new.customer_name, ''), 'a customer')),
      '/admin?inbox=orders',
      format('new_order:%s:%s', new.id, m.user_id)
    from public.memberships m
    where m.shop_id = new.shop_id
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists sales_notify_admins_new_online_order on public.sales;
create trigger sales_notify_admins_new_online_order
after insert on public.sales
for each row execute function public.notify_admins_of_online_order();

create or replace function public.notify_customer_of_order_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_title text;
  v_body text;
begin
  if new.source <> 'online'
    or new.customer_user_id is null
    or new.fulfillment_status is not distinct from old.fulfillment_status then
    return new;
  end if;

  v_title := case new.fulfillment_status
    when 'confirmed' then 'Order confirmed'
    when 'preparing' then 'Order being prepared'
    when 'ready' then 'Order ready'
    when 'out_for_delivery' then 'Order out for delivery'
    when 'delivered' then 'Order delivered'
    when 'cancelled' then 'Order cancelled'
    else 'Order updated'
  end;
  v_body := case new.fulfillment_status
    when 'confirmed' then 'City Sports confirmed your order.'
    when 'preparing' then 'City Sports is preparing your order.'
    when 'ready' then case when new.delivery_type = 'pickup'
      then 'Your order is ready to collect at the store.'
      else 'Your order is ready for dispatch.' end
    when 'out_for_delivery' then 'Your City Sports order is out for delivery.'
    when 'delivered' then case when new.delivery_type = 'pickup'
      then 'Your order has been collected. Thank you!'
      else 'Your City Sports order has been delivered.' end
    when 'cancelled' then 'City Sports could not fulfill your order. Please contact the shop.'
    else 'Your order status has been updated.'
  end;

  insert into public.app_notifications(
    recipient_user_id, shop_id, sale_id, audience, notification_type,
    title, body, target_url, dedupe_key
  ) values (
    new.customer_user_id, new.shop_id, new.id, 'customer', 'order_status',
    v_title, v_body, '/cart#order-history-title',
    format('order_status:%s:%s', new.id, new.fulfillment_status)
  )
  on conflict (dedupe_key) do nothing;
  return new;
end;
$$;

drop trigger if exists sales_notify_customer_order_status on public.sales;
create trigger sales_notify_customer_order_status
after update of fulfillment_status on public.sales
for each row execute function public.notify_customer_of_order_status();

create or replace function public.list_customer_notifications()
returns table (
  id uuid,
  title text,
  body text,
  notification_type text,
  sale_id uuid,
  target_url text,
  created_at timestamptz,
  read_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select n.id, n.title, n.body, n.notification_type, n.sale_id,
    n.target_url, n.created_at, n.read_at
  from public.app_notifications n
  where auth.uid() is not null
    and n.recipient_user_id = auth.uid()
    and n.audience = 'customer'
  order by n.created_at desc
  limit 50;
$$;

create or replace function public.list_admin_notifications(p_shop_id uuid)
returns table (
  id uuid,
  title text,
  body text,
  notification_type text,
  sale_id uuid,
  target_url text,
  created_at timestamptz,
  read_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select n.id, n.title, n.body, n.notification_type, n.sale_id,
    n.target_url, n.created_at, n.read_at
  from public.app_notifications n
  where auth.uid() is not null
    and n.recipient_user_id = auth.uid()
    and n.shop_id = p_shop_id
    and n.audience = 'admin'
    and exists (
      select 1 from public.memberships m
      where m.shop_id = n.shop_id and m.user_id = auth.uid()
    )
  order by n.created_at desc
  limit 100;
$$;

create or replace function public.mark_app_notification_read(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.app_notifications
  set read_at = coalesce(read_at, now())
  where id = p_notification_id
    and recipient_user_id = auth.uid()
    and auth.uid() is not null;
  return found;
end;
$$;

revoke all on function public.list_customer_notifications()
  from public, anon, authenticated;
revoke all on function public.list_admin_notifications(uuid)
  from public, anon, authenticated;
revoke all on function public.mark_app_notification_read(uuid)
  from public, anon, authenticated;
grant execute on function public.list_customer_notifications() to authenticated;
grant execute on function public.list_admin_notifications(uuid) to authenticated;
grant execute on function public.mark_app_notification_read(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
