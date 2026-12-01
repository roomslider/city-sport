begin;

create table public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  audience text not null check (audience in ('owner', 'customer')),
  user_id uuid references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  unique (shop_id, audience, endpoint),
  check (audience <> 'owner' or user_id is not null)
);

create index web_push_subscriptions_owner_idx
  on public.web_push_subscriptions(shop_id, audience, user_id);

create table public.web_push_order_subscriptions (
  sale_id uuid not null references public.sales(id) on delete cascade,
  subscription_id uuid not null references public.web_push_subscriptions(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (sale_id, subscription_id)
);

create table public.web_push_events (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  event_type text not null check (event_type in ('new_order', 'order_confirmed', 'order_cancelled')),
  created_at timestamptz not null default now(),
  unique (sale_id, event_type)
);

alter table public.web_push_subscriptions enable row level security;
alter table public.web_push_order_subscriptions enable row level security;
alter table public.web_push_events enable row level security;

revoke all on public.web_push_subscriptions, public.web_push_order_subscriptions, public.web_push_events
  from public, anon, authenticated;

grant all on public.web_push_subscriptions, public.web_push_order_subscriptions, public.web_push_events
  to service_role;

notify pgrst, 'reload schema';
commit;
