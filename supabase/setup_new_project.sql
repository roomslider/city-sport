-- 001_initial_schema.sql
create extension if not exists pgcrypto;

create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  gst_enabled boolean not null default false,
  gst_rate numeric(5,2) not null default 0 check (gst_rate between 0 and 100),
  online_enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.memberships (
  shop_id uuid not null references public.shops on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (shop_id, user_id)
);

create table if not exists public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  unique (shop_id, email)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  name text not null,
  brand text not null default '',
  category text not null default '',
  variant text not null default '',
  sku text,
  purchase_price numeric(12,2) not null default 0 check (purchase_price >= 0),
  selling_price numeric(12,2) not null default 0 check (selling_price >= 0),
  stock integer not null default 0 check (stock >= 0),
  low_stock_at integer not null default 5 check (low_stock_at >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (shop_id, sku)
);
create index if not exists products_shop_name_idx on public.products(shop_id, name);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  name text not null,
  mobile text not null default '',
  email text not null default '',
  address text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  supplier_id uuid references public.suppliers on delete set null,
  purchase_date date not null default current_date,
  total numeric(12,2) not null default 0,
  paid numeric(12,2) not null default 0,
  note text not null default '',
  created_at timestamptz not null default now(),
  check (paid >= 0 and paid <= total)
);

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases on delete cascade,
  product_id uuid references public.products on delete set null,
  product_name text not null,
  quantity integer not null check (quantity > 0),
  unit_cost numeric(12,2) not null check (unit_cost >= 0)
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  bill_no bigint generated always as identity,
  source text not null default 'counter' check (source in ('counter', 'online')),
  status text not null default 'completed' check (status in ('completed', 'pending', 'cancelled')),
  sale_date timestamptz not null default now(),
  customer_name text not null default '',
  mobile text not null default '',
  subtotal numeric(12,2) not null default 0,
  discount_pct numeric(5,2) not null default 0,
  tax_rate numeric(5,2) not null default 0,
  tax_amount numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  created_by uuid references auth.users on delete set null,
  check (discount_pct between 0 and 100 and tax_rate between 0 and 100)
);
create index if not exists sales_shop_date_idx on public.sales(shop_id, sale_date desc);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales on delete cascade,
  product_id uuid references public.products on delete set null,
  product_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unit_cost numeric(12,2) not null default 0
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  method text not null default 'Cash' check (method in ('Cash', 'UPI', 'Card')),
  paid_at timestamptz not null default now()
);

create table if not exists public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  paid_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  expense_date date not null default current_date,
  category text not null,
  description text not null default '',
  amount numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  product_id uuid references public.products on delete set null,
  product_name text not null,
  quantity_delta integer not null check (quantity_delta <> 0),
  reason text not null check (reason in ('purchase', 'sale', 'online_order', 'damage', 'return', 'manual')),
  note text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid references auth.users on delete set null
);

create or replace function public.log_opening_stock()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.stock > 0 then
    insert into stock_movements(shop_id, product_id, product_name, quantity_delta, reason, note, created_by)
    values(new.shop_id, new.id, new.name, new.stock, 'manual', 'Opening stock', auth.uid());
  end if;
  return new;
end $$;
create trigger products_opening_stock after insert on public.products
for each row execute function public.log_opening_stock();

create or replace function public.is_shop_member(p_shop_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from memberships where shop_id = p_shop_id and user_id = auth.uid()) $$;

create or replace function public.is_shop_owner(p_shop_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from memberships where shop_id = p_shop_id and user_id = auth.uid() and role = 'owner') $$;

create or replace function public.list_shop_products(p_shop_id uuid)
returns table (
  id uuid, shop_id uuid, name text, brand text, category text, variant text, sku text,
  purchase_price numeric, selling_price numeric, stock integer, low_stock_at integer, active boolean, created_at timestamptz
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query select p.id, p.shop_id, p.name, p.brand, p.category, p.variant, p.sku,
    case when public.is_shop_owner(p.shop_id) then p.purchase_price else 0::numeric end,
    p.selling_price, p.stock, p.low_stock_at, p.active, p.created_at
    from products p where p.shop_id = p_shop_id order by p.name;
end $$;

create or replace function public.get_public_catalog(p_slug text)
returns table (
  id uuid, name text, brand text, category text, variant text, selling_price numeric, stock integer
) language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.brand, p.category, p.variant, p.selling_price, p.stock
  from products p join shops s on s.id = p.shop_id
  where s.slug = lower(trim(p_slug)) and s.online_enabled and p.active and p.stock > 0
  order by p.name
$$;

create or replace function public.list_shop_sales(p_shop_id uuid)
returns table (
  id uuid, bill_no bigint, source text, status text, sale_date timestamptz, customer_name text,
  mobile text, subtotal numeric, discount_pct numeric, tax_amount numeric, total numeric,
  sale_items jsonb, payments jsonb
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query
    select s.id, s.bill_no, s.source, s.status, s.sale_date, s.customer_name, s.mobile,
      s.subtotal, s.discount_pct, s.tax_amount, s.total,
      coalesce(items.rows, '[]'::jsonb), coalesce(payments.rows, '[]'::jsonb)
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

alter table public.shops enable row level security;
alter table public.memberships enable row level security;
alter table public.staff_invites enable row level security;
alter table public.products enable row level security;
alter table public.suppliers enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.payments enable row level security;
alter table public.supplier_payments enable row level security;
alter table public.expenses enable row level security;
alter table public.stock_movements enable row level security;

create policy "shop members read shop" on public.shops for select using (public.is_shop_member(id));
create policy "public reads online shop" on public.shops for select using (online_enabled);
create policy "owners update shop" on public.shops for update using (public.is_shop_owner(id)) with check (public.is_shop_owner(id));
create policy "members read memberships" on public.memberships for select using (public.is_shop_member(shop_id));
create policy "owners manage memberships" on public.memberships for all using (public.is_shop_owner(shop_id)) with check (public.is_shop_owner(shop_id));
create policy "owners manage invites" on public.staff_invites for all using (public.is_shop_owner(shop_id)) with check (public.is_shop_owner(shop_id));
create policy "owners manage products" on public.products for all using (public.is_shop_owner(shop_id)) with check (public.is_shop_owner(shop_id));
create policy "owners manage suppliers" on public.suppliers for all using (public.is_shop_owner(shop_id)) with check (public.is_shop_owner(shop_id));
create policy "owners manage purchases" on public.purchases for all using (public.is_shop_owner(shop_id)) with check (public.is_shop_owner(shop_id));
create policy "owners manage purchase items" on public.purchase_items for all using (
  exists(select 1 from public.purchases p where p.id = purchase_id and public.is_shop_owner(p.shop_id))
) with check (
  exists(select 1 from public.purchases p where p.id = purchase_id and public.is_shop_owner(p.shop_id))
);
create policy "members read sales" on public.sales for select using (public.is_shop_member(shop_id));
create policy "owners read sale items" on public.sale_items for select using (
  exists(select 1 from public.sales s where s.id = sale_id and public.is_shop_owner(s.shop_id))
);
create policy "members read payments" on public.payments for select using (
  exists(select 1 from public.sales s where s.id = sale_id and public.is_shop_member(s.shop_id))
);
create policy "owners manage supplier payments" on public.supplier_payments for all using (
  exists(select 1 from public.purchases p where p.id = purchase_id and public.is_shop_owner(p.shop_id))
) with check (
  exists(select 1 from public.purchases p where p.id = purchase_id and public.is_shop_owner(p.shop_id))
);
create policy "owners manage expenses" on public.expenses for all using (public.is_shop_owner(shop_id)) with check (public.is_shop_owner(shop_id));
create policy "members read stock movements" on public.stock_movements for select using (public.is_shop_member(shop_id));

create or replace function public.create_shop(p_name text, p_slug text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_shop_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if trim(coalesce(p_name, '')) = '' then raise exception 'Shop name is required'; end if;
  if coalesce(p_slug, '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then raise exception 'Shop address must use lowercase letters, numbers and hyphens'; end if;
  if exists(select 1 from memberships where user_id = auth.uid()) then raise exception 'Account already belongs to a shop'; end if;
  insert into shops(name, slug) values (trim(p_name), lower(trim(p_slug))) returning id into v_shop_id;
  insert into memberships(shop_id, user_id, role) values(v_shop_id, auth.uid(), 'owner');
  return v_shop_id;
end $$;

create or replace function public.invite_staff(p_shop_id uuid, p_email text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_shop_owner(p_shop_id) then raise exception 'Owner access required'; end if;
  if trim(coalesce(p_email, '')) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then raise exception 'Enter a valid email address'; end if;
  insert into staff_invites(shop_id, email) values(p_shop_id, lower(trim(p_email)))
  on conflict(shop_id, email) do nothing;
end $$;

create or replace function public.accept_staff_invite()
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_shop_id uuid; v_email text;
begin
  select lower(email) into v_email from auth.users where id = auth.uid();
  select shop_id into v_shop_id from staff_invites where email = v_email order by created_at limit 1;
  if v_shop_id is null then raise exception 'No staff invitation found for this account'; end if;
  insert into memberships(shop_id, user_id, role) values(v_shop_id, auth.uid(), 'staff')
  on conflict(shop_id, user_id) do nothing;
  delete from staff_invites where shop_id = v_shop_id and email = v_email;
  return v_shop_id;
end $$;

create or replace function public.record_purchase(
  p_shop_id uuid, p_supplier_id uuid, p_items jsonb, p_paid numeric, p_note text
) returns uuid language plpgsql security definer set search_path = public
as $$
declare v_purchase_id uuid; v_item jsonb; v_product products%rowtype; v_total numeric := 0;
begin
  if not public.is_shop_owner(p_shop_id) then raise exception 'Owner access required'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item'; end if;
  if p_supplier_id is not null and not exists(select 1 from suppliers where id = p_supplier_id and shop_id = p_shop_id) then
    raise exception 'Supplier does not belong to this shop';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_product from products where id = (v_item->>'product_id')::uuid and shop_id = p_shop_id for update;
    if not found then raise exception 'Product not found'; end if;
    if (v_item->>'quantity')::integer <= 0 or (v_item->>'unit_cost')::numeric < 0 then raise exception 'Invalid purchase quantity or cost'; end if;
    v_total := v_total + (v_item->>'quantity')::integer * (v_item->>'unit_cost')::numeric;
  end loop;
  if p_paid < 0 or p_paid > v_total then raise exception 'Invalid amount paid'; end if;
  insert into purchases(shop_id, supplier_id, total, paid, note)
  values(p_shop_id, p_supplier_id, v_total, p_paid, coalesce(p_note, '')) returning id into v_purchase_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_product from products where id = (v_item->>'product_id')::uuid and shop_id = p_shop_id for update;
    update products set stock = stock + (v_item->>'quantity')::integer,
      purchase_price = (v_item->>'unit_cost')::numeric where id = v_product.id;
    insert into purchase_items(purchase_id, product_id, product_name, quantity, unit_cost)
    values(v_purchase_id, v_product.id, v_product.name, (v_item->>'quantity')::integer, (v_item->>'unit_cost')::numeric);
    insert into stock_movements(shop_id, product_id, product_name, quantity_delta, reason, note, created_by)
    values(p_shop_id, v_product.id, v_product.name, (v_item->>'quantity')::integer, 'purchase', coalesce(p_note, ''), auth.uid());
  end loop;
  return v_purchase_id;
end $$;

create or replace function public.adjust_stock(
  p_shop_id uuid, p_product_id uuid, p_delta integer, p_reason text, p_note text
) returns void language plpgsql security definer set search_path = public
as $$
declare v_product products%rowtype;
begin
  if not public.is_shop_owner(p_shop_id) then raise exception 'Owner access required'; end if;
  if p_delta = 0 or p_reason not in ('damage', 'return', 'manual') then raise exception 'Invalid stock adjustment'; end if;
  select * into v_product from products where id = p_product_id and shop_id = p_shop_id for update;
  if not found then raise exception 'Product not found'; end if;
  update products set stock = stock + p_delta where id = p_product_id and stock + p_delta >= 0;
  if not found then raise exception 'Adjustment would make stock negative'; end if;
  insert into stock_movements(shop_id, product_id, product_name, quantity_delta, reason, note, created_by)
  values(p_shop_id, p_product_id, v_product.name, p_delta, p_reason, coalesce(p_note, ''), auth.uid());
end $$;

create or replace function public.create_sale(
  p_shop_id uuid, p_customer_name text, p_mobile text, p_items jsonb,
  p_discount_pct numeric, p_paid numeric, p_method text
) returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_sale_id uuid; v_item jsonb; v_product products%rowtype;
  v_subtotal numeric := 0; v_discount numeric; v_tax_rate numeric := 0;
  v_tax numeric; v_total numeric; v_qty integer; v_amount numeric;
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Bill has no items'; end if;
  if p_discount_pct < 0 or p_discount_pct > 100 then raise exception 'Invalid discount'; end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty <= 0 then raise exception 'Invalid quantity'; end if;
    select * into v_product from products where id = (v_item->>'product_id')::uuid and shop_id = p_shop_id for update;
    if not found or v_product.stock < v_qty then raise exception 'Insufficient stock for %', coalesce(v_product.name, 'product'); end if;
    v_subtotal := v_subtotal + v_qty * v_product.selling_price;
  end loop;
  select case when gst_enabled then gst_rate else 0 end into v_tax_rate from shops where id = p_shop_id;
  v_discount := round(v_subtotal * p_discount_pct / 100, 2);
  v_tax := round((v_subtotal - v_discount) * v_tax_rate / 100, 2);
  v_total := v_subtotal - v_discount + v_tax;
  if p_paid < 0 or p_paid > v_total then raise exception 'Invalid payment amount'; end if;
  if p_paid < v_total and coalesce(trim(p_mobile), '') !~ '^[6-9][0-9]{9}$' then raise exception 'A valid 10-digit mobile number is required for dues'; end if;
  if p_method not in ('Cash', 'UPI', 'Card') then raise exception 'Invalid payment method'; end if;
  insert into sales(shop_id, customer_name, mobile, subtotal, discount_pct, tax_rate, tax_amount, total, created_by)
  values(p_shop_id, coalesce(trim(p_customer_name), ''), coalesce(trim(p_mobile), ''),
    v_subtotal, p_discount_pct, v_tax_rate, v_tax, v_total, auth.uid()) returning id into v_sale_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_product from products where id = (v_item->>'product_id')::uuid and shop_id = p_shop_id for update;
    v_qty := (v_item->>'quantity')::integer;
    update products set stock = stock - v_qty where id = v_product.id and stock >= v_qty;
    if not found then raise exception 'Insufficient stock for %', v_product.name; end if;
    insert into sale_items(sale_id, product_id, product_name, quantity, unit_price, unit_cost)
    values(v_sale_id, v_product.id, v_product.name, v_qty, v_product.selling_price, v_product.purchase_price);
    insert into stock_movements(shop_id, product_id, product_name, quantity_delta, reason, created_by)
    values(p_shop_id, v_product.id, v_product.name, -v_qty, 'sale', auth.uid());
  end loop;
  if p_paid > 0 then insert into payments(sale_id, amount, method) values(v_sale_id, p_paid, p_method); end if;
  return v_sale_id;
end $$;

create or replace function public.receive_sale_payment(p_sale_id uuid, p_amount numeric, p_method text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_sale sales%rowtype; v_paid numeric;
begin
  select * into v_sale from sales where id = p_sale_id for update;
  if not found or not public.is_shop_member(v_sale.shop_id) then raise exception 'Sale not found'; end if;
  select coalesce(sum(amount), 0) into v_paid from payments where sale_id = p_sale_id;
  if p_amount <= 0 or p_amount > v_sale.total - v_paid then raise exception 'Invalid payment amount'; end if;
  if p_method not in ('Cash', 'UPI', 'Card') then raise exception 'Invalid payment method'; end if;
  insert into payments(sale_id, amount, method) values(p_sale_id, p_amount, p_method);
end $$;

create or replace function public.update_counter_sale(
  p_sale_id uuid, p_customer_name text, p_mobile text, p_items jsonb, p_discount_pct numeric
) returns void language plpgsql security definer set search_path = public
as $$
declare
  v_sale sales%rowtype; v_item jsonb; v_old_item sale_items%rowtype; v_product products%rowtype;
  v_subtotal numeric := 0; v_discount numeric; v_tax numeric; v_tax_rate numeric;
  v_total numeric; v_paid numeric; v_qty integer;
begin
  select * into v_sale from sales where id = p_sale_id for update;
  if not found or not public.is_shop_owner(v_sale.shop_id) then raise exception 'Sale not found'; end if;
  if v_sale.source <> 'counter' or v_sale.status <> 'completed' then raise exception 'Only completed counter bills can be edited'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Bill needs at least one item'; end if;
  if p_discount_pct < 0 or p_discount_pct > 100 then raise exception 'Invalid discount'; end if;
  select coalesce(sum(amount), 0) into v_paid from payments where sale_id = p_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty <= 0 then raise exception 'Invalid item quantity'; end if;
    select * into v_product from products where id = (v_item->>'product_id')::uuid and shop_id = v_sale.shop_id for update;
    if not found then raise exception 'Product not found'; end if;
  end loop;

  for v_old_item in select * from sale_items where sale_id = p_sale_id loop
    if v_old_item.product_id is not null then
      update products set stock = stock + v_old_item.quantity where id = v_old_item.product_id and shop_id = v_sale.shop_id;
      insert into stock_movements(shop_id, product_id, product_name, quantity_delta, reason, note, created_by)
      values(v_sale.shop_id, v_old_item.product_id, v_old_item.product_name, v_old_item.quantity, 'return', 'Bill edit stock reversal', auth.uid());
    end if;
  end loop;
  delete from sale_items where sale_id = p_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from products where id = (v_item->>'product_id')::uuid and shop_id = v_sale.shop_id for update;
    if v_product.stock < v_qty then raise exception 'Insufficient stock for %', v_product.name; end if;
    v_subtotal := v_subtotal + v_qty * v_product.selling_price;
  end loop;
  select case when gst_enabled then gst_rate else 0 end into v_tax_rate from shops where id = v_sale.shop_id;
  v_discount := round(v_subtotal * p_discount_pct / 100, 2);
  v_tax := round((v_subtotal - v_discount) * v_tax_rate / 100, 2);
  v_total := v_subtotal - v_discount + v_tax;
  if v_paid > v_total then raise exception 'Payments exceed the updated bill total'; end if;
  if v_paid < v_total and coalesce(trim(p_mobile), '') !~ '^[6-9][0-9]{9}$' then raise exception 'A valid mobile is required for a due bill'; end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from products where id = (v_item->>'product_id')::uuid and shop_id = v_sale.shop_id for update;
    update products set stock = stock - v_qty where id = v_product.id and stock >= v_qty;
    if not found then raise exception 'Insufficient stock for %', v_product.name; end if;
    insert into sale_items(sale_id, product_id, product_name, quantity, unit_price, unit_cost)
    values(p_sale_id, v_product.id, v_product.name, v_qty, v_product.selling_price, v_product.purchase_price);
    insert into stock_movements(shop_id, product_id, product_name, quantity_delta, reason, note, created_by)
    values(v_sale.shop_id, v_product.id, v_product.name, -v_qty, 'sale', 'Bill edit', auth.uid());
  end loop;
  update sales set customer_name = coalesce(trim(p_customer_name), ''), mobile = coalesce(trim(p_mobile), ''),
    subtotal = v_subtotal, discount_pct = p_discount_pct, tax_rate = v_tax_rate, tax_amount = v_tax, total = v_total
  where id = p_sale_id;
end $$;

create or replace function public.delete_counter_sale(p_sale_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_sale sales%rowtype; v_item sale_items%rowtype;
begin
  select * into v_sale from sales where id = p_sale_id for update;
  if not found or not public.is_shop_owner(v_sale.shop_id) then raise exception 'Sale not found'; end if;
  if v_sale.source <> 'counter' or v_sale.status <> 'completed' then raise exception 'Only completed counter bills can be deleted'; end if;
  for v_item in select * from sale_items where sale_id = p_sale_id loop
    if v_item.product_id is not null then
      update products set stock = stock + v_item.quantity where id = v_item.product_id and shop_id = v_sale.shop_id;
      insert into stock_movements(shop_id, product_id, product_name, quantity_delta, reason, note, created_by)
      values(v_sale.shop_id, v_item.product_id, v_item.product_name, v_item.quantity, 'return', 'Deleted bill', auth.uid());
    end if;
  end loop;
  delete from sales where id = p_sale_id;
end $$;

create or replace function public.receive_supplier_payment(p_purchase_id uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = public
as $$
declare v_purchase purchases%rowtype; v_paid numeric;
begin
  select * into v_purchase from purchases where id = p_purchase_id for update;
  if not found or not public.is_shop_owner(v_purchase.shop_id) then raise exception 'Purchase not found'; end if;
  select v_purchase.paid + coalesce(sum(amount), 0) into v_paid from supplier_payments where purchase_id = p_purchase_id;
  if p_amount <= 0 or p_amount > v_purchase.total - v_paid then raise exception 'Invalid payment amount'; end if;
  insert into supplier_payments(purchase_id, amount) values(p_purchase_id, p_amount);
end $$;

create or replace function public.confirm_online_order(p_sale_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_sale sales%rowtype; v_item sale_items%rowtype; v_product products%rowtype;
begin
  select * into v_sale from sales where id = p_sale_id for update;
  if not found or not public.is_shop_member(v_sale.shop_id) then raise exception 'Order not found'; end if;
  if v_sale.source <> 'online' or v_sale.status <> 'pending' then raise exception 'Only pending online orders can be confirmed'; end if;
  for v_item in select * from sale_items where sale_id = p_sale_id order by product_id loop
    if v_item.product_id is null then raise exception 'An ordered product is no longer available'; end if;
    select * into v_product from products where id = v_item.product_id and shop_id = v_sale.shop_id for update;
    if not found or v_product.stock < v_item.quantity then raise exception 'Insufficient stock for %', coalesce(v_product.name, v_item.product_name); end if;
    update products set stock = stock - v_item.quantity where id = v_product.id and stock >= v_item.quantity;
    if not found then raise exception 'Insufficient stock for %', v_product.name; end if;
    insert into stock_movements(shop_id, product_id, product_name, quantity_delta, reason, note, created_by)
    values(v_sale.shop_id, v_product.id, v_product.name, -v_item.quantity, 'online_order', 'Confirmed online order', auth.uid());
  end loop;
  update sales set status = 'completed' where id = p_sale_id;
end $$;

create or replace function public.cancel_online_order(p_sale_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_sale sales%rowtype;
begin
  select * into v_sale from sales where id = p_sale_id for update;
  if not found or not public.is_shop_member(v_sale.shop_id) then raise exception 'Order not found'; end if;
  if v_sale.source <> 'online' or v_sale.status <> 'pending' then raise exception 'Only pending online orders can be cancelled'; end if;
  update sales set status = 'cancelled' where id = p_sale_id;
end $$;

create or replace function public.place_online_order(
  p_slug text, p_customer_name text, p_mobile text, p_items jsonb
) returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_shop shops%rowtype; v_sale_id uuid; v_item jsonb; v_product products%rowtype;
  v_subtotal numeric := 0; v_tax numeric := 0; v_total numeric := 0; v_qty integer;
begin
  select * into v_shop from shops where slug = lower(trim(p_slug)) and online_enabled;
  if not found then raise exception 'Store not found'; end if;
  if coalesce(trim(p_customer_name), '') = '' or trim(p_mobile) !~ '^[6-9][0-9]{9}$' then raise exception 'Enter name and a valid 10-digit mobile number'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Cart is empty'; end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from products where id = (v_item->>'product_id')::uuid and shop_id = v_shop.id and active for update;
    if not found or v_qty <= 0 or v_product.stock < v_qty then raise exception 'An item is unavailable or has insufficient stock'; end if;
    v_subtotal := v_subtotal + v_qty * v_product.selling_price;
  end loop;
  if v_shop.gst_enabled then v_tax := round(v_subtotal * v_shop.gst_rate / 100, 2); end if;
  v_total := v_subtotal + v_tax;
  insert into sales(shop_id, source, status, customer_name, mobile, subtotal, tax_rate, tax_amount, total)
  values(v_shop.id, 'online', 'pending', trim(p_customer_name), trim(p_mobile), v_subtotal,
    case when v_shop.gst_enabled then v_shop.gst_rate else 0 end, v_tax, v_total)
  returning id into v_sale_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    select * into v_product from products where id = (v_item->>'product_id')::uuid and shop_id = v_shop.id for update;
    v_qty := (v_item->>'quantity')::integer;
    insert into sale_items(sale_id, product_id, product_name, quantity, unit_price, unit_cost)
    values(v_sale_id, v_product.id, v_product.name, v_qty, v_product.selling_price, v_product.purchase_price);
  end loop;
  return v_sale_id;
end $$;

create or replace function public.restore_shop_backup(p_shop_id uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_row jsonb; v_child jsonb; v_old_key text; v_mapped text; v_new_id uuid;
  v_product_map jsonb := '{}'::jsonb; v_supplier_map jsonb := '{}'::jsonb; v_purchase_map jsonb := '{}'::jsonb;
  v_sale_id uuid; v_purchase_id uuid; v_product_id uuid; v_supplier_id uuid;
  v_date date; v_when timestamptz; v_amount numeric; v_qty integer; v_reason text; v_method text;
begin
  if not public.is_shop_owner(p_shop_id) then raise exception 'Owner access required'; end if;
  if jsonb_typeof(p_data->'shop') <> 'object' or jsonb_typeof(p_data->'products') <> 'array'
    or jsonb_typeof(p_data->'sales') <> 'array' or jsonb_typeof(p_data->'expenses') <> 'array' then
    raise exception 'Backup format is invalid';
  end if;

  delete from sales where shop_id = p_shop_id;
  delete from expenses where shop_id = p_shop_id;
  delete from purchases where shop_id = p_shop_id;
  delete from suppliers where shop_id = p_shop_id;
  delete from stock_movements where shop_id = p_shop_id;
  delete from products where shop_id = p_shop_id;

  update shops set
    name = coalesce(nullif(p_data->'shop'->>'name', ''), name),
    gst_enabled = coalesce((p_data->'shop'->>'gst_enabled')::boolean, gst_enabled),
    gst_rate = coalesce((p_data->'shop'->>'gst_rate')::numeric, gst_rate),
    online_enabled = coalesce((p_data->'shop'->>'online_enabled')::boolean, online_enabled)
  where id = p_shop_id;

  for v_row in select value from jsonb_array_elements(p_data->'products') loop
    v_old_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
    v_new_id := gen_random_uuid();
    insert into products(id, shop_id, name, brand, category, variant, sku, purchase_price, selling_price, stock, low_stock_at, active)
    values(
      v_new_id, p_shop_id, coalesce(v_row->>'name', 'Product'), coalesce(v_row->>'brand', ''),
      coalesce(v_row->>'category', v_row->>'cat', ''), coalesce(v_row->>'variant', ''),
      nullif(v_row->>'sku', ''), coalesce(nullif(v_row->>'purchase_price', '')::numeric, nullif(v_row->>'cost', '')::numeric, 0),
      coalesce(nullif(v_row->>'selling_price', '')::numeric, nullif(v_row->>'price', '')::numeric, 0),
      coalesce(nullif(v_row->>'stock', '')::integer, 0),
      coalesce(nullif(v_row->>'low_stock_at', '')::integer, nullif(v_row->>'min', '')::integer, 5),
      coalesce((v_row->>'active')::boolean, true)
    );
    v_product_map := v_product_map || jsonb_build_object(v_old_key, v_new_id::text);
  end loop;

  for v_row in select value from jsonb_array_elements(coalesce(p_data->'suppliers', '[]'::jsonb)) loop
    v_old_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
    v_new_id := gen_random_uuid();
    insert into suppliers(id, shop_id, name, mobile, email, address)
    values(v_new_id, p_shop_id, coalesce(v_row->>'name', 'Supplier'), coalesce(v_row->>'mobile', ''),
      coalesce(v_row->>'email', ''), coalesce(v_row->>'address', ''));
    v_supplier_map := v_supplier_map || jsonb_build_object(v_old_key, v_new_id::text);
  end loop;

  for v_row in select value from jsonb_array_elements(coalesce(p_data->'purchases', '[]'::jsonb)) loop
    v_old_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
    v_new_id := gen_random_uuid();
    v_supplier_id := null;
    v_mapped := v_supplier_map->>coalesce(v_row->>'supplier_id', '');
    if v_mapped is not null then v_supplier_id := v_mapped::uuid; end if;
    v_date := coalesce(nullif(v_row->>'purchase_date', '')::date, current_date);
    insert into purchases(id, shop_id, supplier_id, purchase_date, total, paid, note)
    values(v_new_id, p_shop_id, v_supplier_id, v_date,
      coalesce(nullif(v_row->>'total', '')::numeric, 0), coalesce(nullif(v_row->>'paid', '')::numeric, 0),
      coalesce(v_row->>'note', ''));
    v_purchase_map := v_purchase_map || jsonb_build_object(v_old_key, v_new_id::text);
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'purchase_items', '[]'::jsonb)) loop
      v_product_id := null;
      v_mapped := v_product_map->>coalesce(v_child->>'product_id', '');
      if v_mapped is not null then v_product_id := v_mapped::uuid; end if;
      insert into purchase_items(purchase_id, product_id, product_name, quantity, unit_cost)
      values(v_new_id, v_product_id, coalesce(v_child->>'product_name', 'Product'),
        (v_child->>'quantity')::integer, coalesce(nullif(v_child->>'unit_cost', '')::numeric, 0));
    end loop;
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'supplier_payments', '[]'::jsonb)) loop
      v_amount := coalesce(nullif(v_child->>'amount', '')::numeric, 0);
      if v_amount > 0 then
        insert into supplier_payments(purchase_id, amount, paid_at)
        values(v_new_id, v_amount, coalesce(nullif(v_child->>'paid_at', '')::timestamptz, now()));
      end if;
    end loop;
  end loop;

  for v_row in select value from jsonb_array_elements(p_data->'sales') loop
    if nullif(v_row->>'sale_date', '') is not null then
      v_when := (v_row->>'sale_date')::timestamptz;
    else
      v_when := (coalesce(nullif(v_row->>'date', '')::date, current_date)::timestamp
        + coalesce(to_timestamp(nullif(v_row->>'time', ''), 'HH12:MI AM')::time, time '12:00'))
        at time zone current_setting('TimeZone');
    end if;
    insert into sales(shop_id, source, status, sale_date, customer_name, mobile, subtotal, discount_pct, tax_rate, tax_amount, total)
    values(
      p_shop_id,
      case when v_row->>'source' = 'online' then 'online' else 'counter' end,
      case when v_row->>'status' in ('pending', 'cancelled') then v_row->>'status' else 'completed' end,
      v_when, coalesce(v_row->>'customer_name', v_row->>'customer', ''), coalesce(v_row->>'mobile', ''),
      coalesce(nullif(v_row->>'subtotal', '')::numeric, nullif(v_row->>'sub', '')::numeric, 0),
      coalesce(nullif(v_row->>'discount_pct', '')::numeric, nullif(v_row->>'disc', '')::numeric, 0),
      coalesce(nullif(v_row->>'tax_rate', '')::numeric, 0), coalesce(nullif(v_row->>'tax_amount', '')::numeric, 0),
      coalesce(nullif(v_row->>'total', '')::numeric, 0)
    ) returning id into v_sale_id;
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'sale_items', v_row->'items', '[]'::jsonb)) loop
      v_product_id := null;
      v_mapped := v_product_map->>coalesce(v_child->>'product_id', v_child->>'pid', '');
      if v_mapped is not null then v_product_id := v_mapped::uuid; end if;
      v_qty := coalesce(nullif(v_child->>'quantity', '')::integer, nullif(v_child->>'qty', '')::integer, 0);
      if v_qty > 0 then
        insert into sale_items(sale_id, product_id, product_name, quantity, unit_price, unit_cost)
        values(v_sale_id, v_product_id, coalesce(v_child->>'product_name', v_child->>'name', 'Product'), v_qty,
          coalesce(nullif(v_child->>'unit_price', '')::numeric, nullif(v_child->>'price', '')::numeric, 0),
          coalesce(nullif(v_child->>'unit_cost', '')::numeric, nullif(v_child->>'cost', '')::numeric, 0));
      end if;
    end loop;
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'payments', v_row->'pay', '[]'::jsonb)) loop
      v_amount := coalesce(nullif(v_child->>'amount', '')::numeric, nullif(v_child->>'amt', '')::numeric, 0);
      v_method := case when v_child->>'method' in ('Cash', 'UPI', 'Card') then v_child->>'method' else 'Cash' end;
      if v_amount > 0 then
        if nullif(v_child->>'paid_at', '') is not null then
          v_when := (v_child->>'paid_at')::timestamptz;
        else
          v_when := (coalesce(nullif(v_child->>'date', '')::date, current_date)::timestamp
            + coalesce(to_timestamp(nullif(v_child->>'time', ''), 'HH12:MI AM')::time, time '12:00'))
            at time zone current_setting('TimeZone');
        end if;
        insert into payments(sale_id, amount, method, paid_at) values(v_sale_id, v_amount, v_method, v_when);
      end if;
    end loop;
  end loop;

  for v_row in select value from jsonb_array_elements(p_data->'expenses') loop
    insert into expenses(shop_id, expense_date, category, description, amount)
    values(p_shop_id, coalesce(nullif(v_row->>'expense_date', '')::date, nullif(v_row->>'date', '')::date, current_date),
      coalesce(v_row->>'category', v_row->>'cat', 'Other'), coalesce(v_row->>'description', v_row->>'desc', ''),
      coalesce(nullif(v_row->>'amount', '')::numeric, nullif(v_row->>'amt', '')::numeric, 0));
  end loop;

  if jsonb_typeof(p_data->'stock_movements') = 'array' then
    delete from stock_movements where shop_id = p_shop_id;
    for v_row in select value from jsonb_array_elements(p_data->'stock_movements') loop
      v_product_id := null;
      v_mapped := v_product_map->>coalesce(v_row->>'product_id', '');
      if v_mapped is not null then v_product_id := v_mapped::uuid; end if;
      v_reason := case when v_row->>'reason' in ('purchase', 'sale', 'online_order', 'damage', 'return', 'manual') then v_row->>'reason' else 'manual' end;
      v_qty := coalesce(nullif(v_row->>'quantity_delta', '')::integer, 0);
      if v_qty <> 0 then
        insert into stock_movements(shop_id, product_id, product_name, quantity_delta, reason, note, created_at)
        values(p_shop_id, v_product_id, coalesce(v_row->>'product_name', 'Product'), v_qty, v_reason,
          coalesce(v_row->>'note', ''), coalesce(nullif(v_row->>'created_at', '')::timestamptz, now()));
      end if;
    end loop;
  end if;
end $$;

grant execute on function public.create_shop(text, text) to authenticated;
grant execute on function public.list_shop_products(uuid) to authenticated;
grant execute on function public.get_public_catalog(text) to anon, authenticated;
grant execute on function public.list_shop_sales(uuid) to authenticated;
grant execute on function public.invite_staff(uuid, text) to authenticated;
grant execute on function public.accept_staff_invite() to authenticated;
grant execute on function public.record_purchase(uuid, uuid, jsonb, numeric, text) to authenticated;
grant execute on function public.adjust_stock(uuid, uuid, integer, text, text) to authenticated;
grant execute on function public.create_sale(uuid, text, text, jsonb, numeric, numeric, text) to authenticated;
grant execute on function public.receive_sale_payment(uuid, numeric, text) to authenticated;
grant execute on function public.update_counter_sale(uuid, text, text, jsonb, numeric) to authenticated;
grant execute on function public.delete_counter_sale(uuid) to authenticated;
grant execute on function public.receive_supplier_payment(uuid, numeric) to authenticated;
grant execute on function public.confirm_online_order(uuid) to authenticated;
grant execute on function public.cancel_online_order(uuid) to authenticated;
grant execute on function public.place_online_order(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.restore_shop_backup(uuid, jsonb) to authenticated;

-- 002_security_and_indexes.sql
begin;

drop policy if exists "shop members read shop" on public.shops;
drop policy if exists "public reads online shop" on public.shops;
create policy "public reads online shop" on public.shops
  for select to anon using (online_enabled);
create policy "members read shop" on public.shops
  for select to authenticated using (online_enabled or public.is_shop_member(id));

drop policy if exists "members read memberships" on public.memberships;
drop policy if exists "owners manage memberships" on public.memberships;
create policy "members read memberships" on public.memberships
  for select to authenticated using (public.is_shop_member(shop_id));

drop policy if exists "owners manage invites" on public.staff_invites;
create policy "owners manage invites" on public.staff_invites
  for all to authenticated
  using (public.is_shop_owner(shop_id))
  with check (public.is_shop_owner(shop_id));

drop policy if exists "owners manage products" on public.products;
create policy "owners manage products" on public.products
  for all to authenticated
  using (public.is_shop_owner(shop_id))
  with check (public.is_shop_owner(shop_id));

drop policy if exists "owners manage suppliers" on public.suppliers;
create policy "owners manage suppliers" on public.suppliers
  for all to authenticated
  using (public.is_shop_owner(shop_id))
  with check (public.is_shop_owner(shop_id));

drop policy if exists "owners manage purchases" on public.purchases;
create policy "owners manage purchases" on public.purchases
  for all to authenticated
  using (public.is_shop_owner(shop_id))
  with check (public.is_shop_owner(shop_id));

drop policy if exists "owners manage purchase items" on public.purchase_items;
create policy "owners manage purchase items" on public.purchase_items
  for all to authenticated
  using (exists(select 1 from public.purchases p where p.id = purchase_id and public.is_shop_owner(p.shop_id)))
  with check (exists(select 1 from public.purchases p where p.id = purchase_id and public.is_shop_owner(p.shop_id)));

drop policy if exists "members read sales" on public.sales;
create policy "members read sales" on public.sales
  for select to authenticated using (public.is_shop_member(shop_id));

drop policy if exists "owners read sale items" on public.sale_items;
create policy "owners read sale items" on public.sale_items
  for select to authenticated
  using (exists(select 1 from public.sales s where s.id = sale_id and public.is_shop_owner(s.shop_id)));

drop policy if exists "members read payments" on public.payments;
create policy "members read payments" on public.payments
  for select to authenticated
  using (exists(select 1 from public.sales s where s.id = sale_id and public.is_shop_member(s.shop_id)));

drop policy if exists "owners manage supplier payments" on public.supplier_payments;
create policy "owners manage supplier payments" on public.supplier_payments
  for all to authenticated
  using (exists(select 1 from public.purchases p where p.id = purchase_id and public.is_shop_owner(p.shop_id)))
  with check (exists(select 1 from public.purchases p where p.id = purchase_id and public.is_shop_owner(p.shop_id)));

drop policy if exists "owners manage expenses" on public.expenses;
create policy "owners manage expenses" on public.expenses
  for all to authenticated using (public.is_shop_owner(shop_id))
  with check (public.is_shop_owner(shop_id));

drop policy if exists "members read stock movements" on public.stock_movements;
create policy "members read stock movements" on public.stock_movements
  for select to authenticated using (public.is_shop_member(shop_id));

revoke all on function public.is_shop_member(uuid) from public, anon, authenticated;
revoke all on function public.is_shop_owner(uuid) from public, anon, authenticated;
revoke all on function public.log_opening_stock() from public, anon, authenticated;
revoke all on function public.create_shop(text, text) from public, anon, authenticated;
revoke all on function public.list_shop_products(uuid) from public, anon, authenticated;
revoke all on function public.get_public_catalog(text) from public, anon, authenticated;
revoke all on function public.list_shop_sales(uuid) from public, anon, authenticated;
revoke all on function public.invite_staff(uuid, text) from public, anon, authenticated;
revoke all on function public.accept_staff_invite() from public, anon, authenticated;
revoke all on function public.record_purchase(uuid, uuid, jsonb, numeric, text) from public, anon, authenticated;
revoke all on function public.adjust_stock(uuid, uuid, integer, text, text) from public, anon, authenticated;
revoke all on function public.create_sale(uuid, text, text, jsonb, numeric, numeric, text) from public, anon, authenticated;
revoke all on function public.receive_sale_payment(uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.update_counter_sale(uuid, text, text, jsonb, numeric) from public, anon, authenticated;
revoke all on function public.delete_counter_sale(uuid) from public, anon, authenticated;
revoke all on function public.receive_supplier_payment(uuid, numeric) from public, anon, authenticated;
revoke all on function public.confirm_online_order(uuid) from public, anon, authenticated;
revoke all on function public.cancel_online_order(uuid) from public, anon, authenticated;
revoke all on function public.place_online_order(text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.restore_shop_backup(uuid, jsonb) from public, anon, authenticated;

grant execute on function public.is_shop_member(uuid) to authenticated;
grant execute on function public.is_shop_owner(uuid) to authenticated;
grant execute on function public.create_shop(text, text) to authenticated;
grant execute on function public.list_shop_products(uuid) to authenticated;
grant execute on function public.get_public_catalog(text) to anon, authenticated;
grant execute on function public.list_shop_sales(uuid) to authenticated;
grant execute on function public.invite_staff(uuid, text) to authenticated;
grant execute on function public.accept_staff_invite() to authenticated;
grant execute on function public.record_purchase(uuid, uuid, jsonb, numeric, text) to authenticated;
grant execute on function public.adjust_stock(uuid, uuid, integer, text, text) to authenticated;
grant execute on function public.create_sale(uuid, text, text, jsonb, numeric, numeric, text) to authenticated;
grant execute on function public.receive_sale_payment(uuid, numeric, text) to authenticated;
grant execute on function public.update_counter_sale(uuid, text, text, jsonb, numeric) to authenticated;
grant execute on function public.delete_counter_sale(uuid) to authenticated;
grant execute on function public.receive_supplier_payment(uuid, numeric) to authenticated;
grant execute on function public.confirm_online_order(uuid) to authenticated;
grant execute on function public.cancel_online_order(uuid) to authenticated;
grant execute on function public.place_online_order(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.restore_shop_backup(uuid, jsonb) to authenticated;

create index if not exists memberships_user_id_idx on public.memberships(user_id);
create index if not exists payments_sale_id_idx on public.payments(sale_id);
create index if not exists purchase_items_product_id_idx on public.purchase_items(product_id);
create index if not exists purchase_items_purchase_id_idx on public.purchase_items(purchase_id);
create index if not exists purchases_shop_id_idx on public.purchases(shop_id);
create index if not exists purchases_supplier_id_idx on public.purchases(supplier_id);
create index if not exists sale_items_product_id_idx on public.sale_items(product_id);
create index if not exists sale_items_sale_id_idx on public.sale_items(sale_id);
create index if not exists sales_created_by_idx on public.sales(created_by);
create index if not exists stock_movements_created_by_idx on public.stock_movements(created_by);
create index if not exists stock_movements_product_id_idx on public.stock_movements(product_id);
create index if not exists stock_movements_shop_id_idx on public.stock_movements(shop_id);
create index if not exists supplier_payments_purchase_id_idx on public.supplier_payments(purchase_id);
create index if not exists suppliers_shop_id_idx on public.suppliers(shop_id);
create index if not exists expenses_shop_id_idx on public.expenses(shop_id);

commit;

-- 003_scope_shop_update_policy.sql
drop policy if exists "owners update shop" on public.shops;
create policy "owners update shop" on public.shops
  for update to authenticated
  using (public.is_shop_owner(id))
  with check (public.is_shop_owner(id));

-- 004_grant_application_table_privileges.sql
grant usage on schema public to anon, authenticated;

grant select on public.shops to anon, authenticated;
grant update on public.shops to authenticated;

grant select on public.memberships to authenticated;

grant select, insert, update on public.products to authenticated;

grant select, insert on public.suppliers to authenticated;
grant select on public.purchases, public.purchase_items, public.supplier_payments to authenticated;
grant select, insert, delete on public.expenses to authenticated;
grant select on public.stock_movements to authenticated;

-- 005_product_images.sql
begin;

alter table public.products add column if not exists image_path text;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

grant insert, update on storage.objects to authenticated;

drop policy if exists "Shop owners upload product images" on storage.objects;
create policy "Shop owners upload product images" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and public.is_shop_owner(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "Shop owners update product images" on storage.objects;
create policy "Shop owners update product images" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'product-images'
    and public.is_shop_owner(((storage.foldername(name))[1])::uuid)
  )
  with check (
    bucket_id = 'product-images'
    and public.is_shop_owner(((storage.foldername(name))[1])::uuid)
  );

create or replace function public.list_shop_products_with_images(p_shop_id uuid)
returns table (
  id uuid, shop_id uuid, name text, brand text, category text, variant text, sku text,
  purchase_price numeric, selling_price numeric, stock integer, low_stock_at integer,
  active boolean, image_path text, created_at timestamptz
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query select p.id, p.shop_id, p.name, p.brand, p.category, p.variant, p.sku,
    case when public.is_shop_owner(p.shop_id) then p.purchase_price else 0::numeric end,
    p.selling_price, p.stock, p.low_stock_at, p.active, p.image_path, p.created_at
    from products p where p.shop_id = p_shop_id order by p.name;
end $$;

create or replace function public.get_public_catalog_with_images(p_slug text)
returns table (
  id uuid, name text, brand text, category text, variant text,
  selling_price numeric, stock integer, image_path text
) language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.brand, p.category, p.variant, p.selling_price, p.stock, p.image_path
  from products p join shops s on s.id = p.shop_id
  where s.slug = lower(trim(p_slug)) and s.online_enabled and p.active and p.stock > 0
  order by p.category, p.name
$$;

create or replace function public.restore_shop_backup_with_images(p_shop_id uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_row jsonb; v_child jsonb; v_old_key text; v_mapped text; v_new_id uuid;
  v_product_map jsonb := '{}'::jsonb; v_supplier_map jsonb := '{}'::jsonb; v_purchase_map jsonb := '{}'::jsonb;
  v_sale_id uuid; v_purchase_id uuid; v_product_id uuid; v_supplier_id uuid;
  v_date date; v_when timestamptz; v_amount numeric; v_qty integer; v_reason text; v_method text;
begin
  if not public.is_shop_owner(p_shop_id) then raise exception 'Owner access required'; end if;
  if jsonb_typeof(p_data->'shop') <> 'object' or jsonb_typeof(p_data->'products') <> 'array'
    or jsonb_typeof(p_data->'sales') <> 'array' or jsonb_typeof(p_data->'expenses') <> 'array' then
    raise exception 'Backup format is invalid';
  end if;

  delete from sales where shop_id = p_shop_id;
  delete from expenses where shop_id = p_shop_id;
  delete from purchases where shop_id = p_shop_id;
  delete from suppliers where shop_id = p_shop_id;
  delete from stock_movements where shop_id = p_shop_id;
  delete from products where shop_id = p_shop_id;

  update shops set
    name = coalesce(nullif(p_data->'shop'->>'name', ''), name),
    gst_enabled = coalesce((p_data->'shop'->>'gst_enabled')::boolean, gst_enabled),
    gst_rate = coalesce((p_data->'shop'->>'gst_rate')::numeric, gst_rate),
    online_enabled = coalesce((p_data->'shop'->>'online_enabled')::boolean, online_enabled)
  where id = p_shop_id;

  for v_row in select value from jsonb_array_elements(p_data->'products') loop
    v_old_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
    v_new_id := gen_random_uuid();
    insert into products(id, shop_id, name, brand, category, variant, sku, purchase_price, selling_price, stock, low_stock_at, active, image_path)
    values(
      v_new_id, p_shop_id, coalesce(v_row->>'name', 'Product'), coalesce(v_row->>'brand', ''),
      coalesce(v_row->>'category', v_row->>'cat', ''), coalesce(v_row->>'variant', ''),
      nullif(v_row->>'sku', ''), coalesce(nullif(v_row->>'purchase_price', '')::numeric, nullif(v_row->>'cost', '')::numeric, 0),
      coalesce(nullif(v_row->>'selling_price', '')::numeric, nullif(v_row->>'price', '')::numeric, 0),
      coalesce(nullif(v_row->>'stock', '')::integer, 0),
      coalesce(nullif(v_row->>'low_stock_at', '')::integer, nullif(v_row->>'min', '')::integer, 5),
      coalesce((v_row->>'active')::boolean, true),
      case when v_row->>'image_path' like p_shop_id::text || '/%' then v_row->>'image_path' else null end
    );
    v_product_map := v_product_map || jsonb_build_object(v_old_key, v_new_id::text);
  end loop;

  for v_row in select value from jsonb_array_elements(coalesce(p_data->'suppliers', '[]'::jsonb)) loop
    v_old_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
    v_new_id := gen_random_uuid();
    insert into suppliers(id, shop_id, name, mobile, email, address)
    values(v_new_id, p_shop_id, coalesce(v_row->>'name', 'Supplier'), coalesce(v_row->>'mobile', ''),
      coalesce(v_row->>'email', ''), coalesce(v_row->>'address', ''));
    v_supplier_map := v_supplier_map || jsonb_build_object(v_old_key, v_new_id::text);
  end loop;

  for v_row in select value from jsonb_array_elements(coalesce(p_data->'purchases', '[]'::jsonb)) loop
    v_old_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
    v_new_id := gen_random_uuid();
    v_supplier_id := null;
    v_mapped := v_supplier_map->>coalesce(v_row->>'supplier_id', '');
    if v_mapped is not null then v_supplier_id := v_mapped::uuid; end if;
    v_date := coalesce(nullif(v_row->>'purchase_date', '')::date, current_date);
    insert into purchases(id, shop_id, supplier_id, purchase_date, total, paid, note)
    values(v_new_id, p_shop_id, v_supplier_id, v_date,
      coalesce(nullif(v_row->>'total', '')::numeric, 0), coalesce(nullif(v_row->>'paid', '')::numeric, 0),
      coalesce(v_row->>'note', ''));
    v_purchase_map := v_purchase_map || jsonb_build_object(v_old_key, v_new_id::text);
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'purchase_items', '[]'::jsonb)) loop
      v_product_id := null;
      v_mapped := v_product_map->>coalesce(v_child->>'product_id', '');
      if v_mapped is not null then v_product_id := v_mapped::uuid; end if;
      insert into purchase_items(purchase_id, product_id, product_name, quantity, unit_cost)
      values(v_new_id, v_product_id, coalesce(v_child->>'product_name', 'Product'),
        (v_child->>'quantity')::integer, coalesce(nullif(v_child->>'unit_cost', '')::numeric, 0));
    end loop;
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'supplier_payments', '[]'::jsonb)) loop
      v_amount := coalesce(nullif(v_child->>'amount', '')::numeric, 0);
      if v_amount > 0 then
        insert into supplier_payments(purchase_id, amount, paid_at)
        values(v_new_id, v_amount, coalesce(nullif(v_child->>'paid_at', '')::timestamptz, now()));
      end if;
    end loop;
  end loop;

  for v_row in select value from jsonb_array_elements(p_data->'sales') loop
    if nullif(v_row->>'sale_date', '') is not null then
      v_when := (v_row->>'sale_date')::timestamptz;
    else
      v_when := (coalesce(nullif(v_row->>'date', '')::date, current_date)::timestamp
        + coalesce(to_timestamp(nullif(v_row->>'time', ''), 'HH12:MI AM')::time, time '12:00'))
        at time zone current_setting('TimeZone');
    end if;
    insert into sales(shop_id, source, status, sale_date, customer_name, mobile, subtotal, discount_pct, tax_rate, tax_amount, total)
    values(
      p_shop_id,
      case when v_row->>'source' = 'online' then 'online' else 'counter' end,
      case when v_row->>'status' in ('pending', 'cancelled') then v_row->>'status' else 'completed' end,
      v_when, coalesce(v_row->>'customer_name', v_row->>'customer', ''), coalesce(v_row->>'mobile', ''),
      coalesce(nullif(v_row->>'subtotal', '')::numeric, nullif(v_row->>'sub', '')::numeric, 0),
      coalesce(nullif(v_row->>'discount_pct', '')::numeric, nullif(v_row->>'disc', '')::numeric, 0),
      coalesce(nullif(v_row->>'tax_rate', '')::numeric, 0), coalesce(nullif(v_row->>'tax_amount', '')::numeric, 0),
      coalesce(nullif(v_row->>'total', '')::numeric, 0)
    ) returning id into v_sale_id;
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'sale_items', v_row->'items', '[]'::jsonb)) loop
      v_product_id := null;
      v_mapped := v_product_map->>coalesce(v_child->>'product_id', v_child->>'pid', '');
      if v_mapped is not null then v_product_id := v_mapped::uuid; end if;
      v_qty := coalesce(nullif(v_child->>'quantity', '')::integer, nullif(v_child->>'qty', '')::integer, 0);
      if v_qty > 0 then
        insert into sale_items(sale_id, product_id, product_name, quantity, unit_price, unit_cost)
        values(v_sale_id, v_product_id, coalesce(v_child->>'product_name', v_child->>'name', 'Product'), v_qty,
          coalesce(nullif(v_child->>'unit_price', '')::numeric, nullif(v_child->>'price', '')::numeric, 0),
          coalesce(nullif(v_child->>'unit_cost', '')::numeric, nullif(v_child->>'cost', '')::numeric, 0));
      end if;
    end loop;
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'payments', v_row->'pay', '[]'::jsonb)) loop
      v_amount := coalesce(nullif(v_child->>'amount', '')::numeric, nullif(v_child->>'amt', '')::numeric, 0);
      v_method := case when v_child->>'method' in ('Cash', 'UPI', 'Card') then v_child->>'method' else 'Cash' end;
      if v_amount > 0 then
        if nullif(v_child->>'paid_at', '') is not null then
          v_when := (v_child->>'paid_at')::timestamptz;
        else
          v_when := (coalesce(nullif(v_child->>'date', '')::date, current_date)::timestamp
            + coalesce(to_timestamp(nullif(v_child->>'time', ''), 'HH12:MI AM')::time, time '12:00'))
            at time zone current_setting('TimeZone');
        end if;
        insert into payments(sale_id, amount, method, paid_at) values(v_sale_id, v_amount, v_method, v_when);
      end if;
    end loop;
  end loop;

  for v_row in select value from jsonb_array_elements(p_data->'expenses') loop
    insert into expenses(shop_id, expense_date, category, description, amount)
    values(p_shop_id, coalesce(nullif(v_row->>'expense_date', '')::date, nullif(v_row->>'date', '')::date, current_date),
      coalesce(v_row->>'category', v_row->>'cat', 'Other'), coalesce(v_row->>'description', v_row->>'desc', ''),
      coalesce(nullif(v_row->>'amount', '')::numeric, nullif(v_row->>'amt', '')::numeric, 0));
  end loop;

  if jsonb_typeof(p_data->'stock_movements') = 'array' then
    delete from stock_movements where shop_id = p_shop_id;
    for v_row in select value from jsonb_array_elements(p_data->'stock_movements') loop
      v_product_id := null;
      v_mapped := v_product_map->>coalesce(v_row->>'product_id', '');
      if v_mapped is not null then v_product_id := v_mapped::uuid; end if;
      v_reason := case when v_row->>'reason' in ('purchase', 'sale', 'online_order', 'damage', 'return', 'manual') then v_row->>'reason' else 'manual' end;
      v_qty := coalesce(nullif(v_row->>'quantity_delta', '')::integer, 0);
      if v_qty <> 0 then
        insert into stock_movements(shop_id, product_id, product_name, quantity_delta, reason, note, created_at)
        values(p_shop_id, v_product_id, coalesce(v_row->>'product_name', 'Product'), v_qty, v_reason,
          coalesce(v_row->>'note', ''), coalesce(nullif(v_row->>'created_at', '')::timestamptz, now()));
      end if;
    end loop;
  end if;
end $$;

revoke all on function public.list_shop_products_with_images(uuid) from public, anon, authenticated;
revoke all on function public.get_public_catalog_with_images(text) from public, anon, authenticated;
revoke all on function public.restore_shop_backup_with_images(uuid, jsonb) from public, anon, authenticated;

grant execute on function public.list_shop_products_with_images(uuid) to authenticated;
grant execute on function public.get_public_catalog_with_images(text) to anon, authenticated;
grant execute on function public.restore_shop_backup_with_images(uuid, jsonb) to authenticated;

commit;

-- 006_cloudinary_product_images.sql
begin;

comment on column public.products.image_path is
  'Cloudinary secure image URL; retained as image_path for backup compatibility.';

drop policy if exists "Shop owners upload product images" on storage.objects;
drop policy if exists "Shop owners update product images" on storage.objects;

do $$
declare
  v_definition text;
  v_old_expression text := $old$case when v_row->>'image_path' like p_shop_id::text || '/%' then v_row->>'image_path' else null end$old$;
  v_new_expression text := $new$case when v_row->>'image_path' like p_shop_id::text || '/%' or v_row->>'image_path' like 'https://res.cloudinary.com/%' then v_row->>'image_path' else null end$new$;
begin
  select pg_get_functiondef('public.restore_shop_backup_with_images(uuid, jsonb)'::regprocedure)
  into v_definition;
  if position(v_old_expression in v_definition) = 0 then
    raise exception 'Could not locate the product image restore expression';
  end if;
  v_definition := replace(v_definition, v_old_expression, v_new_expression);
  execute v_definition;
end $$;

commit;

-- 007_remove_unused_storage_upload_grants.sql
revoke insert, update on storage.objects from authenticated;

-- 008_single_store_marketplace.sql
create unique index if not exists shops_single_store_only
  on public.shops ((true));

-- 009_product_image_gallery.sql
begin;

alter table public.products
  add column if not exists image_gallery text[] not null default '{}';

update public.products
set image_gallery = array[image_path]
where image_path is not null and cardinality(image_gallery) = 0;

drop function if exists public.list_shop_products_with_images(uuid);
create function public.list_shop_products_with_images(p_shop_id uuid)
returns table (
  id uuid, shop_id uuid, name text, brand text, category text, variant text, sku text,
  purchase_price numeric, selling_price numeric, stock integer, low_stock_at integer,
  active boolean, image_path text, image_gallery text[], created_at timestamptz
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query select p.id, p.shop_id, p.name, p.brand, p.category, p.variant, p.sku,
    case when public.is_shop_owner(p.shop_id) then p.purchase_price else 0::numeric end,
    p.selling_price, p.stock, p.low_stock_at, p.active, p.image_path, p.image_gallery, p.created_at
    from public.products p where p.shop_id = p_shop_id order by p.name;
end $$;

drop function if exists public.get_public_catalog_with_images(text);
create function public.get_public_catalog_with_images(p_slug text)
returns table (
  id uuid, name text, brand text, category text, variant text,
  selling_price numeric, stock integer, image_path text, image_gallery text[]
) language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.brand, p.category, p.variant, p.selling_price, p.stock,
    p.image_path, p.image_gallery
  from public.products p join public.shops s on s.id = p.shop_id
  where s.slug = lower(trim(p_slug)) and s.online_enabled and p.active and p.stock > 0
  order by p.category, p.name
$$;

do $$
declare
  v_definition text;
  v_old_insert text := 'active, image_path)';
  v_new_insert text := 'active, image_path, image_gallery)';
  v_old_image text := $old$case when v_row->>'image_path' like p_shop_id::text || '/%' or v_row->>'image_path' like 'https://res.cloudinary.com/%' then v_row->>'image_path' else null end$old$;
  v_new_image text := $new$case when v_row->>'image_path' like p_shop_id::text || '/%' or v_row->>'image_path' like 'https://res.cloudinary.com/%' then v_row->>'image_path' else null end,
      case
        when jsonb_typeof(v_row->'image_gallery') = 'array' then
          coalesce(array(
            select image_url
            from jsonb_array_elements_text(v_row->'image_gallery') as images(image_url)
            where image_url like 'https://res.cloudinary.com/%'
          ), '{}'::text[])
        when v_row->>'image_path' like 'https://res.cloudinary.com/%' then array[v_row->>'image_path']
        else '{}'::text[]
      end$new$;
begin
  select pg_get_functiondef('public.restore_shop_backup_with_images(uuid, jsonb)'::regprocedure)
  into v_definition;
  if position(v_old_insert in v_definition) = 0 or position(v_old_image in v_definition) = 0 then
    raise exception 'Could not locate the product image restore expressions';
  end if;
  v_definition := replace(v_definition, v_old_insert, v_new_insert);
  v_definition := replace(v_definition, v_old_image, v_new_image);
  execute v_definition;
end $$;

revoke all on function public.list_shop_products_with_images(uuid) from public, anon, authenticated;
revoke all on function public.get_public_catalog_with_images(text) from public, anon, authenticated;
grant execute on function public.list_shop_products_with_images(uuid) to authenticated;
grant execute on function public.get_public_catalog_with_images(text) to anon, authenticated;

commit;

-- 010_product_size_colour_variants.sql
begin;

alter table public.products
  add column if not exists size text not null default '',
  add column if not exists color text not null default '';

drop function if exists public.list_shop_products_with_images(uuid);
create function public.list_shop_products_with_images(p_shop_id uuid)
returns table (
  id uuid, shop_id uuid, name text, brand text, category text, variant text, size text, color text, sku text,
  purchase_price numeric, selling_price numeric, stock integer, low_stock_at integer,
  active boolean, image_path text, image_gallery text[], created_at timestamptz
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query select p.id, p.shop_id, p.name, p.brand, p.category, p.variant, p.size, p.color, p.sku,
    case when public.is_shop_owner(p.shop_id) then p.purchase_price else 0::numeric end,
    p.selling_price, p.stock, p.low_stock_at, p.active, p.image_path, p.image_gallery, p.created_at
    from public.products p where p.shop_id = p_shop_id order by p.name, p.size, p.color;
end $$;

drop function if exists public.get_public_catalog_with_images(text);
create function public.get_public_catalog_with_images(p_slug text)
returns table (
  id uuid, name text, brand text, category text, variant text, size text, color text,
  selling_price numeric, stock integer, image_path text, image_gallery text[]
) language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.brand, p.category, p.variant, p.size, p.color,
    p.selling_price, p.stock, p.image_path, p.image_gallery
  from public.products p join public.shops s on s.id = p.shop_id
  where s.slug = lower(trim(p_slug)) and s.online_enabled and p.active and p.stock > 0
  order by p.category, p.name, p.size, p.color
$$;

do $$
declare
  v_definition text;
  v_old_columns text := 'variant, sku, purchase_price';
  v_new_columns text := 'variant, size, color, sku, purchase_price';
  v_old_values text := $old$coalesce(v_row->>'variant', ''),
      nullif(v_row->>'sku', '')$old$;
  v_new_values text := $new$coalesce(v_row->>'variant', ''),
      coalesce(v_row->>'size', ''), coalesce(v_row->>'color', ''),
      nullif(v_row->>'sku', '')$new$;
begin
  select pg_get_functiondef('public.restore_shop_backup_with_images(uuid, jsonb)'::regprocedure)
  into v_definition;
  if position(v_old_columns in v_definition) = 0 or position(v_old_values in v_definition) = 0 then
    raise exception 'Could not locate the product size/colour restore expressions';
  end if;
  v_definition := replace(v_definition, v_old_columns, v_new_columns);
  v_definition := replace(v_definition, v_old_values, v_new_values);
  execute v_definition;
end $$;

create or replace function public.set_product_variant_label()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_name text;
  v_size text;
  v_color text;
  v_variant text;
begin
  if new.product_id is null then return new; end if;
  select p.name, p.size, p.color into v_name, v_size, v_color
  from public.products p where p.id = new.product_id;
  if not found then return new; end if;
  v_variant := concat_ws(' / ', nullif(trim(v_size), ''), nullif(trim(v_color), ''));
  new.product_name := concat_ws(' · ', v_name, nullif(v_variant, ''));
  return new;
end $$;

drop trigger if exists sale_items_variant_label on public.sale_items;
create trigger sale_items_variant_label
  before insert on public.sale_items
  for each row execute function public.set_product_variant_label();

drop trigger if exists purchase_items_variant_label on public.purchase_items;
create trigger purchase_items_variant_label
  before insert on public.purchase_items
  for each row execute function public.set_product_variant_label();

drop trigger if exists stock_movements_variant_label on public.stock_movements;
create trigger stock_movements_variant_label
  before insert on public.stock_movements
  for each row execute function public.set_product_variant_label();

revoke all on function public.list_shop_products_with_images(uuid) from public, anon, authenticated;
revoke all on function public.get_public_catalog_with_images(text) from public, anon, authenticated;
grant execute on function public.list_shop_products_with_images(uuid) to authenticated;
grant execute on function public.get_public_catalog_with_images(text) to anon, authenticated;

commit;

-- 011_product_descriptions.sql
begin;

alter table public.products
  add column if not exists description text not null default '';

drop function if exists public.list_shop_products_with_images(uuid);
create function public.list_shop_products_with_images(p_shop_id uuid)
returns table (
  id uuid, shop_id uuid, name text, description text, brand text, category text, variant text, size text, color text, sku text,
  purchase_price numeric, selling_price numeric, stock integer, low_stock_at integer,
  active boolean, image_path text, image_gallery text[], created_at timestamptz
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query select p.id, p.shop_id, p.name, p.description, p.brand, p.category, p.variant, p.size, p.color, p.sku,
    case when public.is_shop_owner(p.shop_id) then p.purchase_price else 0::numeric end,
    p.selling_price, p.stock, p.low_stock_at, p.active, p.image_path, p.image_gallery, p.created_at
    from public.products p where p.shop_id = p_shop_id order by p.name, p.size, p.color;
end $$;

drop function if exists public.get_public_catalog_with_images(text);
create function public.get_public_catalog_with_images(p_slug text)
returns table (
  id uuid, name text, description text, brand text, category text, variant text, size text, color text,
  selling_price numeric, stock integer, image_path text, image_gallery text[]
) language sql stable security definer set search_path = public
as $$
  select p.id, p.name, p.description, p.brand, p.category, p.variant, p.size, p.color,
    p.selling_price, p.stock, p.image_path, p.image_gallery
  from public.products p join public.shops s on s.id = p.shop_id
  where s.slug = lower(trim(p_slug)) and s.online_enabled and p.active and p.stock > 0
  order by p.category, p.name, p.size, p.color
$$;

do $$
declare
  v_definition text;
  v_old_columns text := 'name, brand, category, variant, size, color, sku, purchase_price';
  v_new_columns text := 'name, description, brand, category, variant, size, color, sku, purchase_price';
  v_old_values text := $old$coalesce(v_row->>'name', 'Product'), coalesce(v_row->>'brand', ''),$old$;
  v_new_values text := $new$coalesce(v_row->>'name', 'Product'), coalesce(v_row->>'description', ''), coalesce(v_row->>'brand', ''),$new$;
begin
  select pg_get_functiondef('public.restore_shop_backup_with_images(uuid, jsonb)'::regprocedure)
  into v_definition;
  if position(v_old_columns in v_definition) = 0 or position(v_old_values in v_definition) = 0 then
    raise exception 'Could not locate the product description restore expressions';
  end if;
  v_definition := replace(v_definition, v_old_columns, v_new_columns);
  v_definition := replace(v_definition, v_old_values, v_new_values);
  execute v_definition;
end $$;

revoke all on function public.list_shop_products_with_images(uuid) from public, anon, authenticated;
revoke all on function public.get_public_catalog_with_images(text) from public, anon, authenticated;
grant execute on function public.list_shop_products_with_images(uuid) to authenticated;
grant execute on function public.get_public_catalog_with_images(text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- 012_store_coupons.sql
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

-- 013_supplier_edit_delete.sql
grant update, delete on public.suppliers to authenticated;

alter table public.purchases
  drop constraint if exists purchases_supplier_id_fkey;

alter table public.purchases
  add constraint purchases_supplier_id_fkey
  foreign key (supplier_id) references public.suppliers(id) on delete restrict;
