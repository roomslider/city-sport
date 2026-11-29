begin;

do $$
declare
  v_duplicates jsonb;
  v_section_conflicts jsonb;
begin
  select jsonb_agg(to_jsonb(duplicate_groups))
  into v_duplicates
  from (
    select p.shop_id, lower(trim(p.name)) as normalized_name,
      lower(trim(p.brand)) as normalized_brand, lower(trim(p.category)) as normalized_category,
      lower(trim(p.size)) as normalized_size, lower(trim(p.color)) as normalized_color,
      jsonb_agg(jsonb_build_object('id', p.id, 'stock', p.stock, 'sku', p.sku) order by p.id) as rows
    from public.products p
    group by p.shop_id, lower(trim(p.name)), lower(trim(p.brand)),
      lower(trim(p.category)), lower(trim(p.size)), lower(trim(p.color))
    having count(*) > 1
  ) duplicate_groups;

  if v_duplicates is not null then
    raise exception 'Exact duplicate variants need owner review before migration.'
      using detail = v_duplicates::text;
  end if;

  select jsonb_agg(to_jsonb(conflicting_groups))
  into v_section_conflicts
  from (
    select p.shop_id, lower(trim(p.name)) as normalized_name,
      lower(trim(p.brand)) as normalized_brand, lower(trim(p.category)) as normalized_category,
      array_agg(distinct coalesce(p.section, 'sports')) as sections
    from public.products p
    group by p.shop_id, lower(trim(p.name)), lower(trim(p.brand)), lower(trim(p.category))
    having count(distinct coalesce(p.section, 'sports')) > 1
  ) conflicting_groups;

  if v_section_conflicts is not null then
    raise exception 'Products grouped together have conflicting sections; review before migration.'
      using detail = v_section_conflicts::text;
  end if;
end $$;

create table public.product_variant_migration_function_archive (
  signature text primary key,
  definition text not null
);

insert into public.product_variant_migration_function_archive(signature, definition)
select p.oid::regprocedure::text, pg_get_functiondef(p.oid)
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'log_opening_stock',
    'set_product_variant_label',
    'list_shop_products',
    'list_shop_products_with_images',
    'get_public_catalog',
    'get_public_catalog_with_images',
    'list_shop_sales',
    'record_purchase',
    'adjust_stock',
    'create_sale',
    'update_counter_sale',
    'delete_counter_sale',
    'confirm_online_order',
    'cancel_online_order',
    'place_online_order',
    'restore_shop_backup',
    'restore_shop_backup_with_images'
  );

drop trigger if exists products_opening_stock on public.products;
drop trigger if exists sale_items_variant_label on public.sale_items;
drop trigger if exists purchase_items_variant_label on public.purchase_items;
drop trigger if exists stock_movements_variant_label on public.stock_movements;

drop function if exists public.log_opening_stock();
drop function if exists public.set_product_variant_label();
drop function if exists public.list_shop_products(uuid);
drop function if exists public.list_shop_products_with_images(uuid);
drop function if exists public.get_public_catalog(text);
drop function if exists public.get_public_catalog_with_images(text);
drop function if exists public.list_shop_sales(uuid);
drop function if exists public.record_purchase(uuid, uuid, jsonb, numeric, text);
drop function if exists public.adjust_stock(uuid, uuid, integer, text, text);
drop function if exists public.create_sale(uuid, text, text, jsonb, numeric, numeric, text);
drop function if exists public.update_counter_sale(uuid, text, text, jsonb, numeric);
drop function if exists public.delete_counter_sale(uuid);
drop function if exists public.confirm_online_order(uuid);
drop function if exists public.cancel_online_order(uuid);
drop function if exists public.place_online_order(text, text, text, jsonb, text);
drop function if exists public.place_online_order(text, text, text, jsonb);
drop function if exists public.restore_shop_backup(uuid, jsonb);
drop function if exists public.restore_shop_backup_with_images(uuid, jsonb);

alter table public.sale_items
  drop constraint if exists sale_items_product_id_fkey;
alter table public.purchase_items
  drop constraint if exists purchase_items_product_id_fkey;
alter table public.stock_movements
  drop constraint if exists stock_movements_product_id_fkey;

alter table public.products rename to products_flat_archive;
alter table public.products_flat_archive rename constraint products_pkey to products_flat_archive_pkey;
alter table public.products_flat_archive rename constraint products_shop_id_sku_key to products_flat_archive_shop_id_sku_key;
alter index public.products_shop_name_idx rename to products_flat_archive_shop_name_idx;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  name text not null,
  description text not null default '',
  brand text not null default '',
  category text not null default '',
  section text not null default 'sports' check (section in ('sports', 'nutrition')),
  active boolean not null default true,
  image_path text,
  image_gallery text[] not null default '{}',
  featured boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (id, shop_id)
);

create index products_shop_name_idx on public.products(shop_id, name);
create index products_section_order_idx
  on public.products(shop_id, section, featured desc, sort_order, created_at);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null,
  shop_id uuid not null references public.shops on delete cascade,
  size text not null default '',
  color text not null default '',
  sku text,
  purchase_price numeric(12,2) not null default 0 check (purchase_price >= 0),
  selling_price numeric(12,2) not null default 0 check (selling_price >= 0),
  stock integer not null default 0 check (stock >= 0),
  low_stock_at integer not null default 5 check (low_stock_at >= 0),
  active boolean not null default true,
  image_path text,
  image_gallery text[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint product_variants_product_shop_fkey
    foreign key (product_id, shop_id) references public.products(id, shop_id) on delete cascade,
  constraint product_variants_product_size_color_key unique (product_id, size, color),
  constraint product_variants_shop_sku_key unique (shop_id, sku),
  unique (id, product_id, shop_id)
);

create index product_variants_product_idx on public.product_variants(product_id);
create index product_variants_shop_stock_idx on public.product_variants(shop_id, active, stock);

create table public.product_variant_migration_map (
  old_product_id uuid primary key,
  product_id uuid not null,
  variant_id uuid not null,
  migrated_at timestamptz not null default now()
);

insert into public.product_variant_migration_map(old_product_id, product_id, variant_id)
select p.id,
  first_value(p.id) over (
    partition by p.shop_id, lower(trim(p.name)), lower(trim(p.brand)), lower(trim(p.category))
    order by p.created_at, p.id
    rows between unbounded preceding and unbounded following
  ),
  p.id
from public.products_flat_archive p;

with representatives as (
  select distinct on (p.shop_id, lower(trim(p.name)), lower(trim(p.brand)), lower(trim(p.category)))
    p.*
  from public.products_flat_archive p
  order by p.shop_id, lower(trim(p.name)), lower(trim(p.brand)), lower(trim(p.category)),
    p.created_at, p.id
)
insert into public.products(
  id, shop_id, name, description, brand, category, section, active,
  image_path, image_gallery, featured, sort_order, created_at
)
select r.id, r.shop_id, r.name, coalesce(r.description, ''), r.brand, r.category,
  coalesce(r.section, 'sports'),
  bool_or(grouped.active),
  r.image_path, coalesce(r.image_gallery, '{}'), bool_or(grouped.featured),
  min(grouped.sort_order), min(grouped.created_at)
from representatives r
join public.product_variant_migration_map m on m.product_id = r.id
join public.products_flat_archive grouped on grouped.id = m.old_product_id
group by r.id, r.shop_id, r.name, r.description, r.brand, r.category, r.section,
  r.image_path, r.image_gallery;

insert into public.product_variants(
  id, product_id, shop_id, size, color, sku, purchase_price, selling_price,
  stock, low_stock_at, active, image_path, image_gallery, created_at
)
select old.id, m.product_id, old.shop_id, coalesce(old.size, ''), coalesce(old.color, ''),
  old.sku, old.purchase_price, old.selling_price, old.stock, old.low_stock_at, old.active,
  old.image_path, coalesce(old.image_gallery, '{}'), old.created_at
from public.products_flat_archive old
join public.product_variant_migration_map m on m.old_product_id = old.id;

alter table public.sale_items add column variant_id uuid;
alter table public.purchase_items add column variant_id uuid;
alter table public.stock_movements add column variant_id uuid;

update public.sale_items i
set variant_id = m.variant_id,
    product_id = m.product_id,
    product_name = concat_ws(' - ', p.name,
      nullif(concat_ws(' / ', nullif(trim(v.size), ''), nullif(trim(v.color), '')), ''))
from public.product_variant_migration_map m
join public.products p on p.id = m.product_id
join public.product_variants v on v.id = m.variant_id
where i.product_id = m.old_product_id;

update public.purchase_items i
set variant_id = m.variant_id,
    product_id = m.product_id,
    product_name = concat_ws(' - ', p.name,
      nullif(concat_ws(' / ', nullif(trim(v.size), ''), nullif(trim(v.color), '')), ''))
from public.product_variant_migration_map m
join public.products p on p.id = m.product_id
join public.product_variants v on v.id = m.variant_id
where i.product_id = m.old_product_id;

update public.stock_movements m
set variant_id = map.variant_id,
    product_id = map.product_id,
    product_name = concat_ws(' - ', p.name,
      nullif(concat_ws(' / ', nullif(trim(v.size), ''), nullif(trim(v.color), '')), ''))
from public.product_variant_migration_map map
join public.products p on p.id = map.product_id
join public.product_variants v on v.id = map.variant_id
where m.product_id = map.old_product_id;

alter table public.sale_items
  add constraint sale_items_product_id_fkey
  foreign key (product_id) references public.products(id) on delete set null,
  add constraint sale_items_variant_id_fkey
  foreign key (variant_id) references public.product_variants(id) on delete set null;
alter table public.purchase_items
  add constraint purchase_items_product_id_fkey
  foreign key (product_id) references public.products(id) on delete set null,
  add constraint purchase_items_variant_id_fkey
  foreign key (variant_id) references public.product_variants(id) on delete set null;
alter table public.stock_movements
  add constraint stock_movements_product_id_fkey
  foreign key (product_id) references public.products(id) on delete set null,
  add constraint stock_movements_variant_id_fkey
  foreign key (variant_id) references public.product_variants(id) on delete set null;

alter table public.products enable row level security;
alter table public.product_variants enable row level security;

create policy "owners manage products" on public.products
  for all to authenticated
  using (public.is_shop_owner(shop_id))
  with check (public.is_shop_owner(shop_id));
create policy "owners manage product variants" on public.product_variants
  for all to authenticated
  using (public.is_shop_owner(shop_id))
  with check (public.is_shop_owner(shop_id));

grant select, insert, update, delete on public.products to authenticated;
grant select, insert, update, delete on public.product_variants to authenticated;

create or replace function public.log_variant_opening_stock()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_name text;
  v_label text;
begin
  if new.stock > 0 then
    select name into v_name from public.products where id = new.product_id;
    v_label := concat_ws(' - ', v_name,
      nullif(concat_ws(' / ', nullif(trim(new.size), ''), nullif(trim(new.color), '')), ''));
    insert into public.stock_movements(
      shop_id, product_id, variant_id, product_name, quantity_delta, reason, note, created_by
    ) values (
      new.shop_id, new.product_id, new.id, v_label, new.stock, 'manual', 'Opening stock', auth.uid()
    );
  end if;
  return new;
end $$;

create trigger product_variants_opening_stock
  after insert on public.product_variants
  for each row execute function public.log_variant_opening_stock();

create or replace function public.set_product_variant_label()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_name text;
  v_size text;
  v_color text;
begin
  if new.variant_id is null then return new; end if;
  select p.name, v.size, v.color into v_name, v_size, v_color
  from public.product_variants v
  join public.products p on p.id = v.product_id
  where v.id = new.variant_id;
  if not found then return new; end if;
  new.product_id := (select product_id from public.product_variants where id = new.variant_id);
  new.product_name := concat_ws(' - ', v_name,
    nullif(concat_ws(' / ', nullif(trim(v_size), ''), nullif(trim(v_color), '')), ''));
  return new;
end $$;

create trigger sale_items_variant_label
  before insert or update of variant_id on public.sale_items
  for each row execute function public.set_product_variant_label();
create trigger purchase_items_variant_label
  before insert or update of variant_id on public.purchase_items
  for each row execute function public.set_product_variant_label();
create trigger stock_movements_variant_label
  before insert or update of variant_id on public.stock_movements
  for each row execute function public.set_product_variant_label();

create or replace function public.save_product_variant(
  p_shop_id uuid, p_product_id uuid, p_variant_id uuid, p_product jsonb, p_variant jsonb
) returns void language plpgsql security definer set search_path = public
as $$
declare
  v_existing_product boolean;
  v_existing_variant boolean;
begin
  if not public.is_shop_owner(p_shop_id) then raise exception 'Owner access required'; end if;
  if p_product_id is null or p_variant_id is null
    or jsonb_typeof(p_product) <> 'object' or jsonb_typeof(p_variant) <> 'object'
    or coalesce(trim(p_product->>'name'), '') = '' then
    raise exception 'Product details and one variant are required';
  end if;

  select exists(select 1 from public.products where id = p_product_id and shop_id = p_shop_id)
    into v_existing_product;
  if v_existing_product then
    update public.products set
      name = trim(p_product->>'name'),
      description = coalesce(p_product->>'description', ''),
      brand = coalesce(p_product->>'brand', ''),
      category = coalesce(p_product->>'category', ''),
      section = coalesce(p_product->>'section', 'sports'),
      active = coalesce((p_product->>'active')::boolean, true),
      image_path = nullif(p_product->>'image_path', ''),
      image_gallery = coalesce(array(select jsonb_array_elements_text(coalesce(p_product->'image_gallery', '[]'::jsonb))), '{}'),
      featured = coalesce((p_product->>'featured')::boolean, false),
      sort_order = coalesce((p_product->>'sort_order')::integer, 0)
    where id = p_product_id and shop_id = p_shop_id;
  else
    insert into public.products(
      id, shop_id, name, description, brand, category, section, active,
      image_path, image_gallery, featured, sort_order
    ) values (
      p_product_id, p_shop_id, trim(p_product->>'name'),
      coalesce(p_product->>'description', ''), coalesce(p_product->>'brand', ''),
      coalesce(p_product->>'category', ''), coalesce(p_product->>'section', 'sports'),
      coalesce((p_product->>'active')::boolean, true), nullif(p_product->>'image_path', ''),
      coalesce(array(select jsonb_array_elements_text(coalesce(p_product->'image_gallery', '[]'::jsonb))), '{}'),
      coalesce((p_product->>'featured')::boolean, false),
      coalesce((p_product->>'sort_order')::integer, 0)
    );
  end if;

  select exists(select 1 from public.product_variants where id = p_variant_id)
    into v_existing_variant;
  if v_existing_variant and not exists(
    select 1 from public.product_variants
    where id = p_variant_id and product_id = p_product_id and shop_id = p_shop_id
  ) then
    raise exception 'Variant does not belong to this product';
  end if;
  if v_existing_variant then
    update public.product_variants set
      size = coalesce(p_variant->>'size', ''),
      color = coalesce(p_variant->>'color', ''),
      sku = nullif(trim(p_variant->>'sku'), ''),
      purchase_price = coalesce(nullif(p_variant->>'purchase_price', '')::numeric, purchase_price),
      selling_price = coalesce(nullif(p_variant->>'selling_price', '')::numeric, selling_price),
      low_stock_at = coalesce(nullif(p_variant->>'low_stock_at', '')::integer, low_stock_at),
      active = coalesce((p_variant->>'active')::boolean, active),
      image_path = nullif(p_variant->>'image_path', ''),
      image_gallery = coalesce(array(select jsonb_array_elements_text(coalesce(p_variant->'image_gallery', '[]'::jsonb))), image_gallery)
    where id = p_variant_id and product_id = p_product_id and shop_id = p_shop_id;
  else
    insert into public.product_variants(
      id, product_id, shop_id, size, color, sku, purchase_price, selling_price,
      stock, low_stock_at, active, image_path, image_gallery
    ) values (
      p_variant_id, p_product_id, p_shop_id, coalesce(p_variant->>'size', ''),
      coalesce(p_variant->>'color', ''), nullif(trim(p_variant->>'sku'), ''),
      coalesce(nullif(p_variant->>'purchase_price', '')::numeric, 0),
      coalesce(nullif(p_variant->>'selling_price', '')::numeric, 0),
      coalesce(nullif(p_variant->>'stock', '')::integer, 0),
      coalesce(nullif(p_variant->>'low_stock_at', '')::integer, 5),
      coalesce((p_variant->>'active')::boolean, true),
      nullif(p_variant->>'image_path', ''),
      coalesce(array(select jsonb_array_elements_text(coalesce(p_variant->'image_gallery', '[]'::jsonb))), '{}')
    );
  end if;
end $$;

create or replace function public.list_shop_products_with_variants(p_shop_id uuid)
returns table (
  id uuid, product_id uuid, shop_id uuid, name text, description text, brand text, category text,
  section text, variant text, size text, color text, sku text, purchase_price numeric,
  selling_price numeric, stock integer, low_stock_at integer, active boolean, image_path text,
  image_gallery text[], featured boolean, sort_order integer, created_at timestamptz
) language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  return query
  select v.id, p.id, p.shop_id, p.name, p.description, p.brand, p.category, p.section,
    ''::text, v.size, v.color, v.sku,
    case when public.is_shop_owner(p.shop_id) then v.purchase_price else 0::numeric end,
    v.selling_price, v.stock, v.low_stock_at, (p.active and v.active),
    coalesce(v.image_path, p.image_path),
    case when cardinality(v.image_gallery) > 0 then v.image_gallery else p.image_gallery end,
    p.featured, p.sort_order, v.created_at
  from public.products p
  join public.product_variants v on v.product_id = p.id and v.shop_id = p_shop_id
  where p.shop_id = p_shop_id
  order by p.featured desc, p.sort_order, p.created_at, p.name, v.size, v.color;
end $$;

create or replace function public.get_public_catalog_with_variants(p_slug text)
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
  order by p.featured desc, p.sort_order, p.created_at, p.category, p.name, v.selling_price, v.size, v.color
$$;

create or replace function public.list_shop_sales_with_variants(p_shop_id uuid)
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
    where s.shop_id = p_shop_id
    order by s.sale_date desc limit 500;
end $$;

create or replace function public.record_variant_purchase(
  p_shop_id uuid, p_supplier_id uuid, p_items jsonb, p_paid numeric, p_note text
) returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_purchase_id uuid;
  v_item jsonb;
  v_variant public.product_variants%rowtype;
  v_product public.products%rowtype;
  v_total numeric := 0;
  v_quantity integer;
  v_cost numeric;
  v_label text;
begin
  if not public.is_shop_owner(p_shop_id) then raise exception 'Owner access required'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item'; end if;
  if p_supplier_id is not null and not exists(
    select 1 from public.suppliers where id = p_supplier_id and shop_id = p_shop_id
  ) then raise exception 'Supplier does not belong to this shop'; end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'quantity', '') !~ '^[1-9][0-9]*$'
      or coalesce(v_item->>'variant_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Invalid variant or purchase quantity';
    end if;
    select * into v_variant from public.product_variants
      where id = (v_item->>'variant_id')::uuid and shop_id = p_shop_id for update;
    if not found then raise exception 'Variant not found'; end if;
    v_quantity := (v_item->>'quantity')::integer;
    v_cost := coalesce(nullif(v_item->>'unit_cost', '')::numeric, v_variant.purchase_price);
    if v_cost < 0 then raise exception 'Purchase cost cannot be negative'; end if;
    v_total := v_total + v_quantity * v_cost;
  end loop;
  if p_paid < 0 or p_paid > v_total then raise exception 'Invalid amount paid'; end if;

  insert into public.purchases(shop_id, supplier_id, total, paid, note)
    values(p_shop_id, p_supplier_id, v_total, p_paid, coalesce(p_note, ''))
    returning id into v_purchase_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_variant from public.product_variants
      where id = (v_item->>'variant_id')::uuid and shop_id = p_shop_id for update;
    select * into v_product from public.products where id = v_variant.product_id;
    v_quantity := (v_item->>'quantity')::integer;
    v_cost := coalesce(nullif(v_item->>'unit_cost', '')::numeric, v_variant.purchase_price);
    v_label := concat_ws(' - ', v_product.name,
      nullif(concat_ws(' / ', nullif(trim(v_variant.size), ''), nullif(trim(v_variant.color), '')), ''));
    update public.product_variants
      set stock = stock + v_quantity, purchase_price = v_cost
      where id = v_variant.id;
    insert into public.purchase_items(
      purchase_id, product_id, variant_id, product_name, quantity, unit_cost
    ) values (v_purchase_id, v_product.id, v_variant.id, v_label, v_quantity, v_cost);
    insert into public.stock_movements(
      shop_id, product_id, variant_id, product_name, quantity_delta, reason, note, created_by
    ) values(p_shop_id, v_product.id, v_variant.id, v_label, v_quantity, 'purchase', coalesce(p_note, ''), auth.uid());
  end loop;
  return v_purchase_id;
end $$;

create or replace function public.adjust_variant_stock(
  p_shop_id uuid, p_variant_id uuid, p_delta integer, p_reason text, p_note text
) returns void language plpgsql security definer set search_path = public
as $$
declare
  v_variant public.product_variants%rowtype;
  v_product public.products%rowtype;
  v_label text;
begin
  if not public.is_shop_owner(p_shop_id) then raise exception 'Owner access required'; end if;
  if p_delta = 0 or p_reason not in ('damage', 'return', 'manual') then raise exception 'Invalid stock adjustment'; end if;
  select * into v_variant from public.product_variants
    where id = p_variant_id and shop_id = p_shop_id for update;
  if not found then raise exception 'Variant not found'; end if;
  if v_variant.stock + p_delta < 0 then raise exception 'Adjustment would make stock negative'; end if;
  select * into v_product from public.products where id = v_variant.product_id;
  v_label := concat_ws(' - ', v_product.name,
    nullif(concat_ws(' / ', nullif(trim(v_variant.size), ''), nullif(trim(v_variant.color), '')), ''));
  update public.product_variants set stock = stock + p_delta where id = p_variant_id;
  insert into public.stock_movements(
    shop_id, product_id, variant_id, product_name, quantity_delta, reason, note, created_by
  ) values(p_shop_id, v_product.id, v_variant.id, v_label, p_delta, p_reason, coalesce(p_note, ''), auth.uid());
end $$;

create or replace function public.create_variant_sale(
  p_shop_id uuid, p_customer_name text, p_mobile text, p_items jsonb,
  p_discount_pct numeric, p_paid numeric, p_method text
) returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_sale_id uuid;
  v_item jsonb;
  v_variant public.product_variants%rowtype;
  v_product public.products%rowtype;
  v_subtotal numeric := 0;
  v_discount numeric;
  v_tax_rate numeric := 0;
  v_tax numeric;
  v_total numeric;
  v_quantity integer;
  v_label text;
begin
  if not public.is_shop_member(p_shop_id) then raise exception 'Shop access required'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Bill has no items'; end if;
  if p_discount_pct < 0 or p_discount_pct > 100 then raise exception 'Invalid discount'; end if;

  for v_item in
    select jsonb_build_object('variant_id', variant_id, 'quantity', sum(quantity)::integer)
    from (
      select (value->>'variant_id')::uuid as variant_id, (value->>'quantity')::integer as quantity
      from jsonb_array_elements(p_items)
      where coalesce(value->>'variant_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and coalesce(value->>'quantity', '') ~ '^[1-9][0-9]*$'
    ) valid_items
    group by variant_id
  loop
    select * into v_variant from public.product_variants
      where id = (v_item->>'variant_id')::uuid and shop_id = p_shop_id for update;
    if not found or v_variant.stock < (v_item->>'quantity')::integer then
      raise exception 'Insufficient stock or invalid variant';
    end if;
    select * into v_product from public.products where id = v_variant.product_id;
    v_subtotal := v_subtotal + (v_item->>'quantity')::integer * v_variant.selling_price;
  end loop;

  if jsonb_array_length(p_items) <> (
    select count(*) from jsonb_array_elements(p_items)
    where coalesce(value->>'variant_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and coalesce(value->>'quantity', '') ~ '^[1-9][0-9]*$'
  ) then raise exception 'Bill contains an invalid variant or quantity'; end if;

  select case when gst_enabled then gst_rate else 0 end into v_tax_rate
    from public.shops where id = p_shop_id;
  v_discount := round(v_subtotal * p_discount_pct / 100, 2);
  v_tax := round((v_subtotal - v_discount) * v_tax_rate / 100, 2);
  v_total := v_subtotal - v_discount + v_tax;
  if p_paid < 0 or p_paid > v_total then raise exception 'Invalid payment amount'; end if;
  if p_paid < v_total and coalesce(trim(p_mobile), '') !~ '^[6-9][0-9]{9}$' then
    raise exception 'A valid 10-digit mobile number is required for dues';
  end if;
  if p_method not in ('Cash', 'UPI', 'Card') then raise exception 'Invalid payment method'; end if;

  insert into public.sales(shop_id, customer_name, mobile, subtotal, discount_pct, tax_rate, tax_amount, total, created_by)
  values(p_shop_id, coalesce(trim(p_customer_name), ''), coalesce(trim(p_mobile), ''),
    v_subtotal, p_discount_pct, v_tax_rate, v_tax, v_total, auth.uid())
  returning id into v_sale_id;

  for v_item in
    select jsonb_build_object('variant_id', variant_id, 'quantity', sum(quantity)::integer)
    from (
      select (value->>'variant_id')::uuid as variant_id, (value->>'quantity')::integer as quantity
      from jsonb_array_elements(p_items)
    ) valid_items
    group by variant_id
  loop
    select * into v_variant from public.product_variants
      where id = (v_item->>'variant_id')::uuid and shop_id = p_shop_id for update;
    select * into v_product from public.products where id = v_variant.product_id;
    v_quantity := (v_item->>'quantity')::integer;
    update public.product_variants set stock = stock - v_quantity
      where id = v_variant.id and stock >= v_quantity;
    if not found then raise exception 'Insufficient stock for %', v_product.name; end if;
    v_label := concat_ws(' - ', v_product.name,
      nullif(concat_ws(' / ', nullif(trim(v_variant.size), ''), nullif(trim(v_variant.color), '')), ''));
    insert into public.sale_items(
      sale_id, product_id, variant_id, product_name, quantity, unit_price, unit_cost
    ) values(v_sale_id, v_product.id, v_variant.id, v_label, v_quantity, v_variant.selling_price, v_variant.purchase_price);
    insert into public.stock_movements(
      shop_id, product_id, variant_id, product_name, quantity_delta, reason, created_by
    ) values(p_shop_id, v_product.id, v_variant.id, v_label, -v_quantity, 'sale', auth.uid());
  end loop;
  if p_paid > 0 then
    insert into public.payments(sale_id, amount, method) values(v_sale_id, p_paid, p_method);
  end if;
  return v_sale_id;
end $$;

create or replace function public.update_variant_counter_sale(
  p_sale_id uuid, p_customer_name text, p_mobile text, p_items jsonb, p_discount_pct numeric
) returns void language plpgsql security definer set search_path = public
as $$
declare
  v_sale public.sales%rowtype;
  v_old_item public.sale_items%rowtype;
  v_item jsonb;
  v_variant public.product_variants%rowtype;
  v_product public.products%rowtype;
  v_subtotal numeric := 0;
  v_discount numeric;
  v_tax_rate numeric := 0;
  v_tax numeric;
  v_total numeric;
  v_paid numeric;
  v_quantity integer;
  v_label text;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or not public.is_shop_owner(v_sale.shop_id) then raise exception 'Sale not found'; end if;
  if v_sale.source <> 'counter' or v_sale.status <> 'completed' then raise exception 'Only completed counter bills can be edited'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Bill needs at least one item'; end if;
  if p_discount_pct < 0 or p_discount_pct > 100 then raise exception 'Invalid discount'; end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'quantity', '') !~ '^[1-9][0-9]*$'
      or coalesce(v_item->>'variant_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Bill contains an invalid variant or quantity';
    end if;
    select * into v_variant from public.product_variants
      where id = (v_item->>'variant_id')::uuid and shop_id = v_sale.shop_id for update;
    if not found then raise exception 'Variant not found'; end if;
  end loop;

  select coalesce(sum(amount), 0) into v_paid from public.payments where sale_id = p_sale_id;
  for v_old_item in select * from public.sale_items where sale_id = p_sale_id for update loop
    if v_old_item.variant_id is not null then
      update public.product_variants set stock = stock + v_old_item.quantity
        where id = v_old_item.variant_id and shop_id = v_sale.shop_id;
      insert into public.stock_movements(
        shop_id, product_id, variant_id, product_name, quantity_delta, reason, note, created_by
      ) values(v_sale.shop_id, v_old_item.product_id, v_old_item.variant_id, v_old_item.product_name,
        v_old_item.quantity, 'return', 'Bill edit stock reversal', auth.uid());
    end if;
  end loop;

  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_variant from public.product_variants
      where id = (v_item->>'variant_id')::uuid and shop_id = v_sale.shop_id for update;
    select * into v_product from public.products where id = v_variant.product_id;
    v_quantity := (v_item->>'quantity')::integer;
    v_subtotal := v_subtotal + v_quantity * v_variant.selling_price;
  end loop;

  select case when gst_enabled then gst_rate else 0 end into v_tax_rate
    from public.shops where id = v_sale.shop_id;
  v_discount := round(v_subtotal * p_discount_pct / 100, 2);
  v_tax := round((v_subtotal - v_discount) * v_tax_rate / 100, 2);
  v_total := v_subtotal - v_discount + v_tax;
  if v_paid > v_total then raise exception 'Payments exceed the updated bill total'; end if;
  if v_paid < v_total and coalesce(trim(p_mobile), '') !~ '^[6-9][0-9]{9}$' then
    raise exception 'A valid mobile is required for a due bill';
  end if;

  delete from public.sale_items where sale_id = p_sale_id;
  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_variant from public.product_variants
      where id = (v_item->>'variant_id')::uuid and shop_id = v_sale.shop_id for update;
    select * into v_product from public.products where id = v_variant.product_id;
    v_quantity := (v_item->>'quantity')::integer;
    update public.product_variants set stock = stock - v_quantity
      where id = v_variant.id and stock >= v_quantity;
    if not found then raise exception 'Insufficient stock for %', v_product.name; end if;
    v_label := concat_ws(' - ', v_product.name,
      nullif(concat_ws(' / ', nullif(trim(v_variant.size), ''), nullif(trim(v_variant.color), '')), ''));
    insert into public.sale_items(
      sale_id, product_id, variant_id, product_name, quantity, unit_price, unit_cost
    ) values(p_sale_id, v_product.id, v_variant.id, v_label, v_quantity, v_variant.selling_price, v_variant.purchase_price);
    insert into public.stock_movements(
      shop_id, product_id, variant_id, product_name, quantity_delta, reason, note, created_by
    ) values(v_sale.shop_id, v_product.id, v_variant.id, v_label, -v_quantity, 'sale', 'Bill edit', auth.uid());
  end loop;
  update public.sales set customer_name = coalesce(trim(p_customer_name), ''),
    mobile = coalesce(trim(p_mobile), ''), subtotal = v_subtotal,
    discount_pct = p_discount_pct, tax_rate = v_tax_rate, tax_amount = v_tax, total = v_total
  where id = p_sale_id;
end $$;

create or replace function public.delete_variant_counter_sale(p_sale_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_sale public.sales%rowtype;
  v_item public.sale_items%rowtype;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or not public.is_shop_owner(v_sale.shop_id) then raise exception 'Sale not found'; end if;
  if v_sale.source <> 'counter' or v_sale.status <> 'completed' then raise exception 'Only completed counter bills can be deleted'; end if;
  for v_item in select * from public.sale_items where sale_id = p_sale_id for update loop
    if v_item.variant_id is null then raise exception 'Cannot restore stock: a sale item has no variant reference'; end if;
    update public.product_variants set stock = stock + v_item.quantity
      where id = v_item.variant_id and shop_id = v_sale.shop_id;
    if not found then raise exception 'Cannot restore stock: a variant is unavailable'; end if;
    insert into public.stock_movements(
      shop_id, product_id, variant_id, product_name, quantity_delta, reason, note, created_by
    ) values(v_sale.shop_id, v_item.product_id, v_item.variant_id, v_item.product_name,
      v_item.quantity, 'return', 'Deleted bill', auth.uid());
  end loop;
  delete from public.sales where id = p_sale_id;
end $$;

create or replace function public.confirm_variant_online_order(p_sale_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_sale public.sales%rowtype;
  v_item public.sale_items%rowtype;
  v_variant public.product_variants%rowtype;
  v_product public.products%rowtype;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or not public.is_shop_member(v_sale.shop_id) then raise exception 'Order not found'; end if;
  if v_sale.source <> 'online' or v_sale.status <> 'pending' then raise exception 'Only pending online orders can be confirmed'; end if;
  for v_item in select * from public.sale_items where sale_id = p_sale_id order by variant_id for update loop
    if v_item.variant_id is null then raise exception 'An ordered variant is no longer available'; end if;
    select * into v_variant from public.product_variants
      where id = v_item.variant_id and shop_id = v_sale.shop_id for update;
    if not found or v_variant.stock < v_item.quantity then
      raise exception 'Insufficient stock for %', v_item.product_name;
    end if;
    select * into v_product from public.products where id = v_variant.product_id;
    update public.product_variants set stock = stock - v_item.quantity
      where id = v_variant.id and stock >= v_item.quantity;
    if not found then raise exception 'Insufficient stock for %', v_item.product_name; end if;
    insert into public.stock_movements(
      shop_id, product_id, variant_id, product_name, quantity_delta, reason, note, created_by
    ) values(v_sale.shop_id, v_product.id, v_variant.id, v_item.product_name,
      -v_item.quantity, 'online_order', 'Confirmed online order', auth.uid());
  end loop;
  update public.sales set status = 'completed' where id = p_sale_id;
end $$;

create or replace function public.cancel_variant_online_order(p_sale_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_sale public.sales%rowtype;
begin
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or not public.is_shop_member(v_sale.shop_id) then raise exception 'Order not found'; end if;
  if v_sale.source <> 'online' or v_sale.status <> 'pending' then raise exception 'Only pending online orders can be cancelled'; end if;
  update public.sales set status = 'cancelled' where id = p_sale_id;
end $$;

create or replace function public.place_variant_online_order(
  p_slug text, p_customer_name text, p_mobile text, p_items jsonb, p_coupon_code text default null
) returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_shop public.shops%rowtype;
  v_coupon public.store_coupons%rowtype;
  v_sale_id uuid;
  v_item jsonb;
  v_variant public.product_variants%rowtype;
  v_product public.products%rowtype;
  v_subtotal numeric := 0;
  v_discount numeric := 0;
  v_discount_pct numeric := 0;
  v_tax numeric := 0;
  v_total numeric := 0;
  v_quantity integer;
  v_label text;
begin
  select * into v_shop from public.shops where slug = lower(trim(p_slug)) and online_enabled;
  if not found then raise exception 'Store not found'; end if;
  if coalesce(trim(p_customer_name), '') = '' or coalesce(trim(p_mobile), '') !~ '^[6-9][0-9]{9}$' then
    raise exception 'Enter name and a valid 10-digit mobile number';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Cart is empty'; end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'quantity', '') !~ '^[1-9][0-9]*$'
      or coalesce(v_item->>'variant_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Cart contains an invalid item';
    end if;
    v_quantity := (v_item->>'quantity')::integer;
    select * into v_variant from public.product_variants
      where id = (v_item->>'variant_id')::uuid and shop_id = v_shop.id and active for update;
    if not found or v_variant.stock < v_quantity then raise exception 'An item is unavailable or has insufficient stock'; end if;
    select * into v_product from public.products where id = v_variant.product_id and active;
    if not found then raise exception 'An item is unavailable'; end if;
    v_subtotal := v_subtotal + v_quantity * v_variant.selling_price;
  end loop;

  if coalesce(trim(p_coupon_code), '') <> '' then
    select * into v_coupon from public.store_coupons
      where shop_id = v_shop.id and code = upper(trim(p_coupon_code)) for update;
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
    if v_coupon.maximum_discount is not null then v_discount := least(v_discount, v_coupon.maximum_discount); end if;
    v_discount := round(least(v_discount, v_subtotal), 2);
  end if;

  if v_subtotal > 0 then v_discount_pct := v_discount / v_subtotal * 100; end if;
  if v_shop.gst_enabled then v_tax := round((v_subtotal - v_discount) * v_shop.gst_rate / 100, 2); end if;
  v_total := v_subtotal - v_discount + v_tax;
  insert into public.sales(
    shop_id, source, status, customer_name, mobile, subtotal, discount_pct,
    coupon_code, coupon_discount, tax_rate, tax_amount, total
  ) values (
    v_shop.id, 'online', 'pending', trim(p_customer_name), trim(p_mobile), v_subtotal,
    v_discount_pct, nullif(upper(trim(coalesce(p_coupon_code, ''))), ''), v_discount,
    case when v_shop.gst_enabled then v_shop.gst_rate else 0 end, v_tax, v_total
  ) returning id into v_sale_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_variant from public.product_variants
      where id = (v_item->>'variant_id')::uuid and shop_id = v_shop.id;
    select * into v_product from public.products where id = v_variant.product_id;
    v_quantity := (v_item->>'quantity')::integer;
    v_label := concat_ws(' - ', v_product.name,
      nullif(concat_ws(' / ', nullif(trim(v_variant.size), ''), nullif(trim(v_variant.color), '')), ''));
    insert into public.sale_items(
      sale_id, product_id, variant_id, product_name, quantity, unit_price, unit_cost
    ) values(v_sale_id, v_product.id, v_variant.id, v_label, v_quantity, v_variant.selling_price, v_variant.purchase_price);
  end loop;
  if v_coupon.id is not null then
    update public.store_coupons set used_count = used_count + 1 where id = v_coupon.id;
  end if;
  return v_sale_id;
end $$;

revoke all on table public.products_flat_archive, public.product_variant_migration_map,
  public.product_variant_migration_function_archive from public, anon, authenticated;
revoke all on function public.log_variant_opening_stock() from public, anon, authenticated;
revoke all on function public.set_product_variant_label() from public, anon, authenticated;
revoke all on function public.save_product_variant(uuid, uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.list_shop_products_with_variants(uuid) from public, anon, authenticated;
revoke all on function public.get_public_catalog_with_variants(text) from public, anon, authenticated;
revoke all on function public.list_shop_sales_with_variants(uuid) from public, anon, authenticated;
revoke all on function public.record_variant_purchase(uuid, uuid, jsonb, numeric, text) from public, anon, authenticated;
revoke all on function public.adjust_variant_stock(uuid, uuid, integer, text, text) from public, anon, authenticated;
revoke all on function public.create_variant_sale(uuid, text, text, jsonb, numeric, numeric, text) from public, anon, authenticated;
revoke all on function public.update_variant_counter_sale(uuid, text, text, jsonb, numeric) from public, anon, authenticated;
revoke all on function public.delete_variant_counter_sale(uuid) from public, anon, authenticated;
revoke all on function public.confirm_variant_online_order(uuid) from public, anon, authenticated;
revoke all on function public.cancel_variant_online_order(uuid) from public, anon, authenticated;
revoke all on function public.place_variant_online_order(text, text, text, jsonb, text) from public, anon, authenticated;

grant execute on function public.list_shop_products_with_variants(uuid) to authenticated;
grant execute on function public.save_product_variant(uuid, uuid, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.get_public_catalog_with_variants(text) to anon, authenticated;
grant execute on function public.list_shop_sales_with_variants(uuid) to authenticated;
grant execute on function public.record_variant_purchase(uuid, uuid, jsonb, numeric, text) to authenticated;
grant execute on function public.adjust_variant_stock(uuid, uuid, integer, text, text) to authenticated;
grant execute on function public.create_variant_sale(uuid, text, text, jsonb, numeric, numeric, text) to authenticated;
grant execute on function public.update_variant_counter_sale(uuid, text, text, jsonb, numeric) to authenticated;
grant execute on function public.delete_variant_counter_sale(uuid) to authenticated;
grant execute on function public.confirm_variant_online_order(uuid) to authenticated;
grant execute on function public.cancel_variant_online_order(uuid) to authenticated;
grant execute on function public.place_variant_online_order(text, text, text, jsonb, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
