import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const fileArgIndex = process.argv.indexOf("--file");
const file = fileArgIndex >= 0 ? process.argv[fileArgIndex + 1] : "";
const shopArgIndex = process.argv.indexOf("--shop");
const apply = process.argv.includes("--apply");
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const shopId = shopArgIndex >= 0 ? process.argv[shopArgIndex + 1] : process.env.SHOP_ID;

if (!file || !url || !key || !shopId) {
  console.error("Usage: node scripts/import-nutrition.mjs --file sportshub-backup.json --shop <shop-uuid> [--apply]");
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const nutritionCategories = new Set([
  "Whey Protein", "Plant Protein", "Creatine", "Pre-Workout", "BCAA/EAA",
  "Mass Gainer", "Vitamins", "Omega-3", "Herbal",
]);

const backup = JSON.parse(fs.readFileSync(file, "utf8"));
const rows = Array.isArray(backup.products) ? backup.products : [];

const supabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

const ids = rows.map((row) => String(row.id || "")).filter(Boolean);
let existing = [];
if (ids.length) {
  const { data, error } = await supabase
    .from("products")
    .select("id")
    .eq("shop_id", shopId)
    .in("id", ids);
  if (error) throw error;
  existing = data || [];
}
const existingIds = new Set(existing.map((row) => row.id));

let insertCount = 0;
let updateCount = 0;
for (const row of rows) {
  const category = String(row.category || "").trim();
  const section = nutritionCategories.has(category) ? "nutrition" : "sports";
  const payload = {
    name: String(row.name || "Product"),
    description: String(row.description || ""),
    brand: String(row.brand || ""),
    category,
    section,
    variant: String(row.variant || ""),
    size: String(row.size || ""),
    color: String(row.color || ""),
    sku: row.sku ? String(row.sku) : null,
    purchase_price: Number(row.purchase_price ?? row.cost ?? 0),
    selling_price: Number(row.selling_price ?? row.price ?? 0),
    stock: Number(row.stock ?? 0),
    low_stock_at: Number(row.low_stock_at ?? row.min ?? 5),
    active: row.active === false ? false : true,
    image_path: typeof row.image_path === "string" ? row.image_path : null,
    image_gallery: Array.isArray(row.image_gallery) ? row.image_gallery : [],
  };
  const id = String(row.id || "");
  if (id && existingIds.has(id)) {
    updateCount++;
    if (apply) {
      const { error } = await supabase.from("products").update(payload).eq("id", id).eq("shop_id", shopId);
      if (error) throw error;
    }
  } else {
    insertCount++;
    if (apply) {
      const payloadWithId = id ? { id, shop_id: shopId, ...payload } : { shop_id: shopId, ...payload };
      const { error } = await supabase.from("products").insert(payloadWithId);
      if (error) throw error;
    }
  }
}

console.log(`DRY-RUN/REPORT: ${rows.length} products: ${updateCount} merge/update, ${insertCount} insert.`);
if (!apply) console.log("No database changes made. Re-run with --apply.");
else console.log("Import applied. Existing products were merged by id; no products were deleted.");
