import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const outputIndex = process.argv.indexOf("--output");
const outputPath = outputIndex >= 0 ? process.argv[outputIndex + 1] : "";

if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before running this report.");
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

const rows = [];
for (let offset = 0; ; offset += 1000) {
  const { data, error } = await supabase
    .from("products")
    .select("id,shop_id,name,brand,category,size,color,stock,section,sku")
    .order("shop_id")
    .order("id")
    .range(offset, offset + 999);
  if (error) throw error;
  rows.push(...(data || []));
  if (!data || data.length < 1000) break;
}

const normalize = (value) => String(value ?? "").trim().toLowerCase();
const groupKey = (row) => [row.shop_id, normalize(row.name), normalize(row.brand), normalize(row.category)].join("\u001f");
const variantKey = (row) => [groupKey(row), normalize(row.size), normalize(row.color)].join("\u001f");
const groups = new Map();
const variants = new Map();

for (const row of rows) {
  const key = groupKey(row);
  groups.set(key, [...(groups.get(key) || []), row]);
  const vKey = variantKey(row);
  variants.set(vKey, [...(variants.get(vKey) || []), row]);
}

const exactDuplicates = [...variants.values()]
  .filter((items) => items.length > 1)
  .map((items) => ({
    shop_id: items[0].shop_id,
    product_key: {
      name: String(items[0].name || "").trim(),
      brand: String(items[0].brand || "").trim(),
      category: String(items[0].category || "").trim(),
    },
    variant_key: {
      size: String(items[0].size || "").trim(),
      color: String(items[0].color || "").trim(),
    },
    rows: items.map(({ id, stock, sku }) => ({ id, stock, sku })),
    stock_will_not_be_summed: true,
  }));

const sectionConflicts = [...groups.values()]
  .filter((items) => new Set(items.map((item) => item.section || "sports")).size > 1)
  .map((items) => ({
    shop_id: items[0].shop_id,
    product_key: {
      name: String(items[0].name || "").trim(),
      brand: String(items[0].brand || "").trim(),
      category: String(items[0].category || "").trim(),
    },
    sections: [...new Set(items.map((item) => item.section || "sports"))],
    product_ids: items.map((item) => item.id),
  }));

const report = {
  report_type: "flat-product-variant-migration-dry-run",
  generated_at: new Date().toISOString(),
  source_product_rows: rows.length,
  target_product_groups: groups.size,
  variant_rows_to_create: rows.length,
  exact_duplicate_variant_groups: exactDuplicates.length,
  conflicting_section_groups: sectionConflicts.length,
  safe_to_apply_without_manual_decisions: exactDuplicates.length === 0 && sectionConflicts.length === 0,
  note: "No rows were changed. Exact duplicate variants are reported and stock will never be summed automatically.",
  exact_duplicates: exactDuplicates,
  section_conflicts: sectionConflicts,
};

const text = JSON.stringify(report, null, 2);
console.log(text);
if (outputPath) fs.writeFileSync(outputPath, `${text}\n`, "utf8");
if (!report.safe_to_apply_without_manual_decisions) {
  console.error("Review duplicate variants/section conflicts before applying the SQL migration.");
  process.exitCode = 2;
}
