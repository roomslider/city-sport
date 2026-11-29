grant usage on schema public to anon, authenticated;

grant select on public.shops to anon, authenticated;
grant update on public.shops to authenticated;

grant select on public.memberships to authenticated;

grant select, insert, update on public.products to authenticated;

grant select, insert on public.suppliers to authenticated;
grant select on public.purchases, public.purchase_items, public.supplier_payments to authenticated;
grant select, insert, delete on public.expenses to authenticated;
grant select on public.stock_movements to authenticated;
