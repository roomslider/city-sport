begin;

update public.products p
set section = backup.previous_section
from public.product_section_migration_017_backup backup
where p.id = backup.product_id
  and p.section = 'nutrition';

drop table public.product_section_migration_017_backup;

commit;
