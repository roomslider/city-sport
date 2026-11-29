grant update, delete on public.suppliers to authenticated;

alter table public.purchases
  drop constraint if exists purchases_supplier_id_fkey;

alter table public.purchases
  add constraint purchases_supplier_id_fkey
  foreign key (supplier_id) references public.suppliers(id) on delete restrict;
