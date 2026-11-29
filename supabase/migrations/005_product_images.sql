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
