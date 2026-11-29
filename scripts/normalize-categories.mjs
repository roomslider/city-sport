import { createClient } from "@supabase/supabase-js";

const apply = process.argv.includes("--apply");
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const categoryMap = new Map([
  ["cricket", "Cricket"],
  ["cricket ball", "Cricket"],
  ["cricket leather ball", "Cricket"],
  ["football", "Football"],
  ["badminton", "Badminton"],
  ["tennis", "Tennis"],
  ["gym", "Gym & Fitness"],
  ["gym fitness", "Gym & Fitness"],
  ["sports equipment", "Sports Equipment"],
  ["balls", "Balls"],
  ["bats", "Bats"],
  ["sportswear", "Sportswear & Clothing"],
  ["sportswear clothing", "Sportswear & Clothing"],
  ["footwear", "Footwear"],
  ["shoes", "Footwear"],
  ["accessories", "Accessories"],
]);

function normalizeCategory(value) {
  const trimmed = String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ");
  if (!trimmed) return "Sports Equipment";
  const compact = trimmed.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").trim();
  if (categoryMap.has(compact)) return categoryMap.get(compact);
  return trimmed
    .split(" ")
    .map((word) => word.length ? word[0].toUpperCase() + word.slice(1).toLowerCase() : "")
    .join(" ");
}

const supabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

const { data: products, error } = await supabase
  .from("products")
  .select("id,shop_id,name,category,section")
  .order("created_at", { ascending: true });

if (error) throw error;

const changes = (products || []).map((product) => {
  const category = normalizeCategory(product.category);
  return {
    id: product.id,
    shop_id: product.shop_id,
    name: product.name,
    fromCategory: product.category || "",
    toCategory: category,
    fromSection: product.section,
    categoryChanged: (product.category || "").trim() !== category,
  };
}).filter((item) => item.categoryChanged || item.fromSection !== "sports");

console.log(`DRY-RUN/REPORT: ${changes.length} of ${products?.length || 0} products need changes.`);
for (const item of changes) {
  console.log(`${item.name} (${item.id}): category "${item.fromCategory}" -> "${item.toCategory}", section -> "sports"`);
}

if (!apply) {
  console.log("No database changes made. Re-run with --apply after reviewing this report.");
  process.exit(0);
}

for (const item of changes) {
  const { error: updateError } = await supabase
    .from("products")
    .update({ category: item.toCategory, section: "sports" })
    .eq("id", item.id)
    .eq("shop_id", item.shop_id);
  if (updateError) throw updateError;
}

console.log(`Applied ${changes.length} category/section changes.`);
