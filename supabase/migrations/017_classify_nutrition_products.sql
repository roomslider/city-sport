begin;

create table public.product_section_migration_017_backup (
  product_id uuid primary key,
  previous_section text not null,
  migrated_at timestamptz not null default now()
);

alter table public.product_section_migration_017_backup enable row level security;
revoke all on table public.product_section_migration_017_backup from public, anon, authenticated;

with nutrition_categories as (
  select p.id, p.section
  from public.products p
  where regexp_replace(lower(btrim(coalesce(p.category, ''))), '[[:space:]]+', '', 'g') in (
    'wheyprotein',
    'plantprotein',
    'creatine',
    'pre-workout',
    'preworkout',
    'bcaa/eaa',
    'bcaa&eaa',
    'bcaaandeaa',
    'massgainer',
    'vitamins',
    'omega-3',
    'omega3',
    'herbal'
  )
)
insert into public.product_section_migration_017_backup(product_id, previous_section)
select id, section
from nutrition_categories
where section <> 'nutrition';

update public.products p
set section = 'nutrition'
where regexp_replace(lower(btrim(coalesce(p.category, ''))), '[[:space:]]+', '', 'g') in (
  'wheyprotein',
  'plantprotein',
  'creatine',
  'pre-workout',
  'preworkout',
  'bcaa/eaa',
  'bcaa&eaa',
  'bcaaandeaa',
  'massgainer',
  'vitamins',
  'omega-3',
  'omega3',
  'herbal'
)
and p.section <> 'nutrition';

commit;
