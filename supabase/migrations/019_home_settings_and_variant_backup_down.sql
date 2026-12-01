begin;

drop function if exists public.restore_shop_backup_with_variants(uuid, jsonb);
do $$
begin
  if exists (
    select 1 from public.shops
    where home_settings <> '{}'::jsonb
  ) then
    raise exception 'Homepage settings contain data; export them before rolling back migration 019';
  end if;
end $$;
alter table public.shops drop column if exists home_settings;

notify pgrst, 'reload schema';
commit;
