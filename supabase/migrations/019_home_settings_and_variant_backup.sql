begin;

alter table public.shops
  add column if not exists home_settings jsonb not null default '{}'::jsonb;

create or replace function public.restore_shop_backup_with_variants(p_shop_id uuid, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row jsonb;
  v_child jsonb;
  v_key text;
  v_product_key text;
  v_variant_key text;
  v_product_id uuid;
  v_variant_id uuid;
  v_supplier_id uuid;
  v_purchase_id uuid;
  v_sale_id uuid;
  v_mapped text;
  v_map jsonb := '{}'::jsonb;
  v_variant_map jsonb := '{}'::jsonb;
  v_default_variant_map jsonb := '{}'::jsonb;
  v_supplier_map jsonb := '{}'::jsonb;
  v_quantity integer;
  v_amount numeric;
  v_status text;
  v_source text;
  v_reason text;
  v_when timestamptz;
  v_home_settings jsonb;
begin
  if not public.is_shop_owner(p_shop_id) then
    raise exception 'Owner access required';
  end if;
  if jsonb_typeof(p_data->'shop') is distinct from 'object'
    or jsonb_typeof(p_data->'products') is distinct from 'array'
    or jsonb_typeof(p_data->'sales') is distinct from 'array'
    or jsonb_typeof(p_data->'expenses') is distinct from 'array' then
    raise exception 'Backup format is invalid';
  end if;

  perform 1 from public.shops where id = p_shop_id for update;
  if not found then raise exception 'Shop not found'; end if;

  delete from public.sales where shop_id = p_shop_id;
  delete from public.expenses where shop_id = p_shop_id;
  delete from public.purchases where shop_id = p_shop_id;
  delete from public.suppliers where shop_id = p_shop_id;
  delete from public.stock_movements where shop_id = p_shop_id;
  delete from public.products where shop_id = p_shop_id;

  v_home_settings := p_data->'shop'->'home_settings';
  update public.shops
    set name = coalesce(nullif(p_data->'shop'->>'name', ''), name),
        gst_enabled = coalesce((p_data->'shop'->>'gst_enabled')::boolean, gst_enabled),
        gst_rate = coalesce((p_data->'shop'->>'gst_rate')::numeric, gst_rate),
        online_enabled = coalesce((p_data->'shop'->>'online_enabled')::boolean, online_enabled),
        home_settings = coalesce(v_home_settings, home_settings)
    where id = p_shop_id;

  for v_row in select value from jsonb_array_elements(p_data->'products') loop
    v_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
    if v_map ? v_key then raise exception 'Backup contains duplicate product id %', v_key; end if;
    v_product_id := case
      when v_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_key::uuid
      else gen_random_uuid()
    end;
    if coalesce(nullif(v_row->>'section', ''), 'sports') not in ('sports', 'nutrition') then
      raise exception 'Product % has an invalid section', v_key;
    end if;
    insert into public.products (
      id, shop_id, name, description, brand, category, section, active,
      image_path, image_gallery, featured, sort_order, created_at
    ) values (
      v_product_id, p_shop_id, coalesce(nullif(v_row->>'name', ''), 'Product'),
      coalesce(v_row->>'description', ''), coalesce(v_row->>'brand', ''),
      coalesce(v_row->>'category', v_row->>'cat', ''),
      coalesce(nullif(v_row->>'section', ''), 'sports'),
      coalesce((v_row->>'active')::boolean, true),
      case when coalesce(v_row->>'image_path', '') like 'https://res.cloudinary.com/%'
        or coalesce(v_row->>'image_path', '') like p_shop_id::text || '/%'
        then nullif(v_row->>'image_path', '') else null end,
      case when jsonb_typeof(v_row->'image_gallery') = 'array'
        then array(
          select image from jsonb_array_elements_text(v_row->'image_gallery') as images(image)
          where image like 'https://res.cloudinary.com/%' or image like p_shop_id::text || '/%'
        )
        else '{}'::text[] end,
      coalesce((v_row->>'featured')::boolean, false),
      coalesce(nullif(v_row->>'sort_order', '')::integer, 0),
      coalesce(nullif(v_row->>'created_at', '')::timestamptz, now())
    );
    v_map := v_map || jsonb_build_object(v_key, v_product_id::text);
  end loop;

  if jsonb_typeof(p_data->'product_variants') = 'array' then
    for v_row in select value from jsonb_array_elements(p_data->'product_variants') loop
      v_product_key := coalesce(nullif(v_row->>'product_id', ''), '');
      v_mapped := v_map->>v_product_key;
      if v_mapped is null then raise exception 'Variant refers to missing product %', v_product_key; end if;
      v_product_id := v_mapped::uuid;
      v_variant_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
      if v_variant_map ? v_variant_key then raise exception 'Backup contains duplicate variant id %', v_variant_key; end if;
      v_variant_id := case
        when v_variant_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_variant_key::uuid
        else gen_random_uuid()
      end;
      insert into public.product_variants (
        id, product_id, shop_id, size, color, sku, purchase_price, selling_price,
        mrp, stock, low_stock_at, active, image_path, image_gallery, created_at
      ) values (
        v_variant_id, v_product_id, p_shop_id, coalesce(v_row->>'size', ''),
        coalesce(v_row->>'color', ''), nullif(trim(v_row->>'sku'), ''),
        coalesce(nullif(v_row->>'purchase_price', '')::numeric, 0),
        coalesce(nullif(v_row->>'selling_price', '')::numeric, 0),
        nullif(v_row->>'mrp', '')::numeric,
        coalesce(nullif(v_row->>'stock', '')::integer, 0),
        coalesce(nullif(v_row->>'low_stock_at', '')::integer, 5),
        coalesce((v_row->>'active')::boolean, true),
        case when coalesce(v_row->>'image_path', '') like 'https://res.cloudinary.com/%'
          or coalesce(v_row->>'image_path', '') like p_shop_id::text || '/%'
          then nullif(v_row->>'image_path', '') else null end,
        case when jsonb_typeof(v_row->'image_gallery') = 'array'
          then array(
            select image from jsonb_array_elements_text(v_row->'image_gallery') as images(image)
            where image like 'https://res.cloudinary.com/%' or image like p_shop_id::text || '/%'
          )
          else '{}'::text[] end,
        coalesce(nullif(v_row->>'created_at', '')::timestamptz, now())
      );
      v_variant_map := v_variant_map || jsonb_build_object(v_variant_key, v_variant_id::text);
      if not (v_default_variant_map ? v_product_key) then
        v_default_variant_map := v_default_variant_map || jsonb_build_object(v_product_key, v_variant_id::text);
      end if;
    end loop;
  else
    for v_row in select value from jsonb_array_elements(p_data->'products') loop
      v_key := coalesce(nullif(v_row->>'id', ''), '');
      v_product_id := (v_map->>v_key)::uuid;
      v_variant_key := coalesce(nullif(v_row->>'variant_id', ''), v_key, gen_random_uuid()::text);
      v_variant_id := case
        when v_variant_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_variant_key::uuid
        else gen_random_uuid()
      end;
      insert into public.product_variants (
        id, product_id, shop_id, size, color, sku, purchase_price, selling_price,
        stock, low_stock_at, active, image_path, image_gallery, created_at
      ) values (
        v_variant_id, v_product_id, p_shop_id, coalesce(v_row->>'size', v_row->>'variant', ''),
        coalesce(v_row->>'color', ''), nullif(trim(v_row->>'sku'), ''),
        coalesce(nullif(v_row->>'purchase_price', '')::numeric, nullif(v_row->>'cost', '')::numeric, 0),
        coalesce(nullif(v_row->>'selling_price', '')::numeric, nullif(v_row->>'price', '')::numeric, 0),
        coalesce(nullif(v_row->>'stock', '')::integer, 0),
        coalesce(nullif(v_row->>'low_stock_at', '')::integer, nullif(v_row->>'min', '')::integer, 5),
        coalesce((v_row->>'active')::boolean, true),
        case when coalesce(v_row->>'image_path', '') like 'https://res.cloudinary.com/%'
          or coalesce(v_row->>'image_path', '') like p_shop_id::text || '/%'
          then nullif(v_row->>'image_path', '') else null end,
        '{}'::text[],
        coalesce(nullif(v_row->>'created_at', '')::timestamptz, now())
      );
      v_variant_map := v_variant_map || jsonb_build_object(v_variant_key, v_variant_id::text);
      v_default_variant_map := v_default_variant_map || jsonb_build_object(v_key, v_variant_id::text);
    end loop;
  end if;

  for v_row in select value from jsonb_array_elements(coalesce(p_data->'suppliers', '[]'::jsonb)) loop
    v_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
    v_supplier_id := case
      when v_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_key::uuid
      else gen_random_uuid()
    end;
    insert into public.suppliers(id, shop_id, name, mobile, email, address, created_at)
    values(v_supplier_id, p_shop_id, coalesce(v_row->>'name', 'Supplier'),
      coalesce(v_row->>'mobile', ''), coalesce(v_row->>'email', ''),
      coalesce(v_row->>'address', ''), coalesce(nullif(v_row->>'created_at', '')::timestamptz, now()));
    v_supplier_map := v_supplier_map || jsonb_build_object(v_key, v_supplier_id::text);
  end loop;

  for v_row in select value from jsonb_array_elements(coalesce(p_data->'purchases', '[]'::jsonb)) loop
    v_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
    v_purchase_id := case
      when v_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_key::uuid
      else gen_random_uuid()
    end;
    v_supplier_id := null;
    v_mapped := v_supplier_map->>coalesce(v_row->>'supplier_id', '');
    if v_mapped is not null then v_supplier_id := v_mapped::uuid; end if;
    insert into public.purchases(id, shop_id, supplier_id, purchase_date, total, paid, note, created_at)
    values(v_purchase_id, p_shop_id, v_supplier_id,
      coalesce(nullif(v_row->>'purchase_date', '')::date, current_date),
      coalesce(nullif(v_row->>'total', '')::numeric, 0),
      coalesce(nullif(v_row->>'paid', '')::numeric, 0),
      coalesce(v_row->>'note', ''), coalesce(nullif(v_row->>'created_at', '')::timestamptz, now()));
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'purchase_items', '[]'::jsonb)) loop
      v_product_key := coalesce(v_child->>'product_id', '');
      v_mapped := v_map->>v_product_key;
      v_product_id := case when v_mapped is null then null else v_mapped::uuid end;
      v_variant_key := coalesce(v_child->>'variant_id', '');
      v_mapped := v_variant_map->>v_variant_key;
      if v_mapped is null then v_mapped := v_default_variant_map->>v_product_key; end if;
      v_variant_id := case when v_mapped is null then null else v_mapped::uuid end;
      insert into public.purchase_items(
        purchase_id, product_id, variant_id, product_name, quantity, unit_cost
      ) values (
        v_purchase_id, v_product_id, v_variant_id,
        coalesce(v_child->>'product_name', 'Product'),
        coalesce(nullif(v_child->>'quantity', '')::integer, 1),
        coalesce(nullif(v_child->>'unit_cost', '')::numeric, 0)
      );
    end loop;
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'supplier_payments', '[]'::jsonb)) loop
      v_amount := coalesce(nullif(v_child->>'amount', '')::numeric, 0);
      if v_amount > 0 then
        insert into public.supplier_payments(purchase_id, amount, paid_at)
        values(v_purchase_id, v_amount, coalesce(nullif(v_child->>'paid_at', '')::timestamptz, now()));
      end if;
    end loop;
  end loop;

  for v_row in select value from jsonb_array_elements(p_data->'sales') loop
    v_key := coalesce(nullif(v_row->>'id', ''), gen_random_uuid()::text);
    v_sale_id := case
      when v_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v_key::uuid
      else gen_random_uuid()
    end;
    v_source := case when v_row->>'source' = 'online' then 'online' else 'counter' end;
    v_status := case when v_row->>'status' in ('pending', 'cancelled') then v_row->>'status' else 'completed' end;
    if nullif(v_row->>'sale_date', '') is not null then
      v_when := (v_row->>'sale_date')::timestamptz;
    else
      v_when := (
        coalesce(nullif(v_row->>'date', '')::date, current_date)::timestamp
        + coalesce(to_timestamp(nullif(v_row->>'time', ''), 'HH12:MI AM')::time, time '12:00')
      ) at time zone current_setting('TimeZone');
    end if;
    insert into public.sales(
      id, shop_id, source, status, sale_date, customer_name, mobile,
      subtotal, discount_pct, tax_rate, tax_amount, total, coupon_code, coupon_discount
    ) values (
      v_sale_id, p_shop_id, v_source, v_status, v_when,
      coalesce(v_row->>'customer_name', v_row->>'customer', ''),
      coalesce(v_row->>'mobile', ''),
      coalesce(nullif(v_row->>'subtotal', '')::numeric, nullif(v_row->>'sub', '')::numeric, 0),
      coalesce(nullif(v_row->>'discount_pct', '')::numeric, nullif(v_row->>'disc', '')::numeric, 0),
      coalesce(nullif(v_row->>'tax_rate', '')::numeric, 0),
      coalesce(nullif(v_row->>'tax_amount', '')::numeric, 0),
      coalesce(nullif(v_row->>'total', '')::numeric, 0),
      nullif(v_row->>'coupon_code', ''),
      coalesce(nullif(v_row->>'coupon_discount', '')::numeric, 0)
    );
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'sale_items', v_row->'items', '[]'::jsonb)) loop
      v_product_key := coalesce(v_child->>'product_id', v_child->>'pid', '');
      v_mapped := v_map->>v_product_key;
      v_product_id := case when v_mapped is null then null else v_mapped::uuid end;
      v_variant_key := coalesce(v_child->>'variant_id', '');
      v_mapped := v_variant_map->>v_variant_key;
      if v_mapped is null then v_mapped := v_default_variant_map->>v_product_key; end if;
      v_variant_id := case when v_mapped is null then null else v_mapped::uuid end;
      v_quantity := coalesce(nullif(v_child->>'quantity', '')::integer, nullif(v_child->>'qty', '')::integer, 0);
      if v_quantity < 0 then raise exception 'Sale item quantity cannot be negative'; end if;
      if v_quantity > 0 then
        insert into public.sale_items(
          sale_id, product_id, variant_id, product_name, quantity, unit_price, unit_cost
        ) values (
          v_sale_id, v_product_id, v_variant_id,
          coalesce(v_child->>'product_name', v_child->>'name', 'Product'),
          v_quantity,
          coalesce(nullif(v_child->>'unit_price', '')::numeric, nullif(v_child->>'price', '')::numeric, 0),
          coalesce(nullif(v_child->>'unit_cost', '')::numeric, nullif(v_child->>'cost', '')::numeric, 0)
        );
      end if;
    end loop;
    for v_child in select value from jsonb_array_elements(coalesce(v_row->'payments', v_row->'pay', '[]'::jsonb)) loop
      v_amount := coalesce(nullif(v_child->>'amount', '')::numeric, nullif(v_child->>'amt', '')::numeric, 0);
      if v_amount > 0 then
        insert into public.payments(sale_id, amount, method, paid_at)
        values(
          v_sale_id, v_amount,
          case when v_child->>'method' in ('Cash', 'UPI', 'Card') then v_child->>'method' else 'Cash' end,
          case when nullif(v_child->>'paid_at', '') is not null
            then (v_child->>'paid_at')::timestamptz
            else (
              coalesce(nullif(v_child->>'date', '')::date, current_date)::timestamp
              + coalesce(to_timestamp(nullif(v_child->>'time', ''), 'HH12:MI AM')::time, time '12:00')
            ) at time zone current_setting('TimeZone')
          end
        );
      end if;
    end loop;
  end loop;

  for v_row in select value from jsonb_array_elements(p_data->'expenses') loop
    insert into public.expenses(shop_id, expense_date, category, description, amount)
    values(
      p_shop_id,
      coalesce(nullif(v_row->>'expense_date', '')::date, nullif(v_row->>'date', '')::date, current_date),
      coalesce(v_row->>'category', v_row->>'cat', 'Other'),
      coalesce(v_row->>'description', v_row->>'desc', ''),
      coalesce(nullif(v_row->>'amount', '')::numeric, nullif(v_row->>'amt', '')::numeric, 0)
    );
  end loop;

  for v_row in select value from jsonb_array_elements(coalesce(p_data->'stock_movements', '[]'::jsonb)) loop
    v_product_key := coalesce(v_row->>'product_id', '');
    v_mapped := v_map->>v_product_key;
    v_product_id := case when v_mapped is null then null else v_mapped::uuid end;
    v_variant_key := coalesce(v_row->>'variant_id', '');
    v_mapped := v_variant_map->>v_variant_key;
    if v_mapped is null then v_mapped := v_default_variant_map->>v_product_key; end if;
    v_variant_id := case when v_mapped is null then null else v_mapped::uuid end;
    v_quantity := coalesce(nullif(v_row->>'quantity_delta', '')::integer, 0);
    if v_quantity <> 0 then
      v_reason := case when v_row->>'reason' in ('purchase', 'sale', 'online_order', 'damage', 'return', 'manual')
        then v_row->>'reason' else 'manual' end;
      insert into public.stock_movements(
        shop_id, product_id, variant_id, product_name, quantity_delta, reason, note, created_at
      ) values(
        p_shop_id, v_product_id, v_variant_id,
        coalesce(v_row->>'product_name', 'Product'), v_quantity, v_reason,
        coalesce(v_row->>'note', ''), coalesce(nullif(v_row->>'created_at', '')::timestamptz, now())
      );
    end if;
  end loop;

  for v_row in select value from jsonb_array_elements(coalesce(p_data->'product_reviews', '[]'::jsonb)) loop
    v_product_key := coalesce(v_row->>'product_id', '');
    v_mapped := v_map->>v_product_key;
    if v_mapped is null then raise exception 'Review refers to missing product %', v_product_key; end if;
    insert into public.product_reviews(id, product_id, rating, name, comment, status, created_at)
    values(
      coalesce(nullif(v_row->>'id', '')::uuid, gen_random_uuid()), v_mapped::uuid,
      coalesce(nullif(v_row->>'rating', '')::smallint, 5),
      coalesce(v_row->>'name', ''), nullif(v_row->>'comment', ''),
      case when v_row->>'status' in ('pending', 'approved', 'hidden') then v_row->>'status' else 'pending' end,
      coalesce(nullif(v_row->>'created_at', '')::timestamptz, now())
    );
  end loop;
end $$;

revoke all on function public.restore_shop_backup_with_variants(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.restore_shop_backup_with_variants(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
