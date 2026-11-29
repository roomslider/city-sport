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
