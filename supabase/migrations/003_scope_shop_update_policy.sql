drop policy if exists "owners update shop" on public.shops;
create policy "owners update shop" on public.shops
  for update to authenticated
  using (public.is_shop_owner(id))
  with check (public.is_shop_owner(id));
