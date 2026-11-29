import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const filePath = process.argv[2];
const apply = process.argv.includes("--apply");
const dryRun = process.argv.includes("--dry-run") || !apply;
const shopIdIndex = process.argv.indexOf("--shop-id");
const targetShopId = shopIdIndex >= 0 ? process.argv[shopIdIndex + 1] : process.env.CITYSPORT_SHOP_ID;
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

if (!filePath || !url || !serviceRoleKey || !targetShopId || !uuidPattern.test(targetShopId)) {
  console.error("Usage: node scripts/import-product-variants.mjs <backup.json> [--shop-id UUID] [--apply]");
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. Without --apply, this only validates and reports.");
  process.exit(1);
}

const backup = JSON.parse(fs.readFileSync(filePath, "utf8"));
if (!backup || typeof backup !== "object" || !backup.shop || typeof backup.shop !== "object") {
  throw new Error("Backup must contain a shop object.");
}

for (const key of ["products", "product_variants", "sales", "purchases", "suppliers", "expenses", "stock_movements"]) {
  if (!Array.isArray(backup[key])) throw new Error(`Backup must contain a ${key} array.`);
}

const supabase = createClient(url, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

function combineRows(table, rows, nestedRows = []) {
  const result = new Map();
  for (const row of [...rows, ...nestedRows]) {
    if (!row || typeof row !== "object" || Array.isArray(row) || !uuidPattern.test(row.id || "")) {
      throw new Error(`${table} contains a row without a valid id.`);
    }
    const previous = result.get(row.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(row)) {
      throw new Error(`${table} contains conflicting copies of id ${row.id}.`);
    }
    result.set(row.id, row);
  }
  return [...result.values()];
}

const saleItems = combineRows("sale_items", backup.sale_items || [], backup.sales.flatMap((sale) =>
  (sale.sale_items || sale.items || []).map((item) => ({ ...item, sale_id: item.sale_id || sale.id }))));
const purchaseItems = combineRows("purchase_items", backup.purchase_items || [], backup.purchases.flatMap((purchase) =>
  (purchase.purchase_items || purchase.items || []).map((item) => ({ ...item, purchase_id: item.purchase_id || purchase.id }))));
const payments = combineRows("payments", backup.payments || [], backup.sales.flatMap((sale) =>
  (sale.payments || []).map((payment) => ({ ...payment, sale_id: payment.sale_id || sale.id }))));
const supplierPayments = combineRows("supplier_payments", backup.supplier_payments || [], backup.purchases.flatMap((purchase) =>
  (purchase.supplier_payments || []).map((payment) => ({ ...payment, purchase_id: payment.purchase_id || purchase.id }))));

function assertRows(table, rows, required = []) {
  for (const row of rows) {
    for (const field of required) {
      if (row[field] === undefined || row[field] === null || row[field] === "") {
        throw new Error(`${table} row ${row.id} is missing ${field}.`);
      }
    }
  }
}

assertRows("products", backup.products, ["name"]);
assertRows("product_variants", backup.product_variants, ["product_id"]);
assertRows("sales", backup.sales, []);
assertRows("purchases", backup.purchases, []);
assertRows("sale_items", saleItems, ["sale_id", "product_id", "variant_id"]);
assertRows("purchase_items", purchaseItems, ["purchase_id", "product_id", "variant_id"]);
assertRows("stock_movements", backup.stock_movements, ["product_id", "variant_id"]);

function ensureUniqueIds(table, rows) {
  const ids = new Set();
  for (const row of rows) {
    if (!uuidPattern.test(row.id || "")) throw new Error(`${table} contains a row without a valid id.`);
    if (ids.has(row.id)) throw new Error(`${table} contains duplicate id ${row.id}.`);
    ids.add(row.id);
  }
  return ids;
}

const productIds = ensureUniqueIds("products", backup.products);
const variantIds = ensureUniqueIds("product_variants", backup.product_variants);
const salesById = ensureUniqueIds("sales", backup.sales);
const purchasesById = ensureUniqueIds("purchases", backup.purchases);
ensureUniqueIds("suppliers", backup.suppliers);
ensureUniqueIds("expenses", backup.expenses);
ensureUniqueIds("stock_movements", backup.stock_movements);
ensureUniqueIds("sale_items", saleItems);
ensureUniqueIds("purchase_items", purchaseItems);
ensureUniqueIds("payments", payments);
ensureUniqueIds("supplier_payments", supplierPayments);
const productReferences = new Set([
  ...backup.products.map((row) => row.id),
  ...backup.product_variants.map((row) => row.product_id),
  ...saleItems.map((row) => row.product_id),
  ...purchaseItems.map((row) => row.product_id),
  ...backup.stock_movements.map((row) => row.product_id),
].filter(Boolean));
const variantReferences = new Set([
  ...saleItems.map((row) => row.variant_id),
  ...purchaseItems.map((row) => row.variant_id),
  ...backup.stock_movements.map((row) => row.variant_id),
].filter(Boolean));

for (const variant of backup.product_variants) {
  if (!uuidPattern.test(variant.product_id || "")) {
    throw new Error(`Variant ${variant.id} has an invalid product_id.`);
  }
  if (variant.shop_id && backup.shop.id && variant.shop_id !== backup.shop.id) {
    throw new Error(`Variant ${variant.id} belongs to a different source shop.`);
  }
}

for (const item of saleItems) {
  if (!salesById.has(item.sale_id)) throw new Error(`Sale item ${item.id} refers to missing sale ${item.sale_id}.`);
  if (!uuidPattern.test(item.product_id || "") || !uuidPattern.test(item.variant_id || "")) throw new Error(`Sale item ${item.id} has invalid product or variant references.`);
}
for (const item of purchaseItems) {
  if (!purchasesById.has(item.purchase_id)) throw new Error(`Purchase item ${item.id} refers to missing purchase ${item.purchase_id}.`);
  if (!uuidPattern.test(item.product_id || "") || !uuidPattern.test(item.variant_id || "")) throw new Error(`Purchase item ${item.id} has invalid product or variant references.`);
}
for (const movement of backup.stock_movements) {
  if (!uuidPattern.test(movement.product_id || "") || !uuidPattern.test(movement.variant_id || "")) throw new Error(`Stock movement ${movement.id} has invalid product or variant references.`);
}

async function fetchExisting(table, ids, columns) {
  const found = new Map();
  const allIds = [...ids];
  for (let offset = 0; offset < allIds.length; offset += 200) {
    const { data, error } = await supabase.from(table).select(columns).in("id", allIds.slice(offset, offset + 200));
    if (error) throw new Error(`Could not validate ${table} references: ${error.message}`);
    for (const row of data || []) found.set(row.id, row);
  }
  return found;
}

const [existingProducts, existingVariants, existingSales, existingPurchases] = await Promise.all([
  fetchExisting("products", productReferences, "id,shop_id"),
  fetchExisting("product_variants", new Set([...variantIds, ...variantReferences]), "id,product_id,shop_id"),
  fetchExisting("sales", salesById, "id,shop_id"),
  fetchExisting("purchases", purchasesById, "id,shop_id"),
]);

for (const id of productReferences) {
  const source = backup.products.find((row) => row.id === id);
  const existing = existingProducts.get(id);
  if (!source && !existing) throw new Error(`Referenced product ${id} is missing from both backup and database.`);
  if (existing && existing.shop_id !== targetShopId) throw new Error(`Existing product ${id} belongs to a different destination shop.`);
}
for (const variant of backup.product_variants) {
  const existing = existingVariants.get(variant.id);
  if (existing && (existing.shop_id !== targetShopId || existing.product_id !== variant.product_id)) {
    throw new Error(`Existing variant ${variant.id} belongs to a different shop or product.`);
  }
  if (!productIds.has(variant.product_id) && !existingProducts.has(variant.product_id)) {
    throw new Error(`Variant ${variant.id} refers to missing product ${variant.product_id}.`);
  }
}
for (const id of variantReferences) {
  const source = backup.product_variants.find((row) => row.id === id);
  const existing = existingVariants.get(id);
  if (!source && !existing) throw new Error(`Referenced variant ${id} is missing from both backup and database.`);
  if (existing && existing.shop_id !== targetShopId) throw new Error(`Existing variant ${id} belongs to a different destination shop.`);
}
for (const item of [...saleItems, ...purchaseItems, ...backup.stock_movements]) {
  const incomingVariant = backup.product_variants.find((row) => row.id === item.variant_id);
  const existingVariant = existingVariants.get(item.variant_id);
  const variantProductId = incomingVariant?.product_id || existingVariant?.product_id;
  if (!productIds.has(item.product_id) && !existingProducts.has(item.product_id)) {
    throw new Error(`Row ${item.id} refers to missing product ${item.product_id}.`);
  }
  if (variantProductId !== item.product_id) {
    throw new Error(`Row ${item.id} has a variant_id/product_id mismatch or missing variant.`);
  }
}
for (const sale of backup.sales) {
  const existing = existingSales.get(sale.id);
  if (existing && existing.shop_id !== targetShopId) throw new Error(`Existing sale ${sale.id} belongs to a different destination shop.`);
}
for (const purchase of backup.purchases) {
  const existing = existingPurchases.get(purchase.id);
  if (existing && existing.shop_id !== targetShopId) throw new Error(`Existing purchase ${purchase.id} belongs to a different destination shop.`);
}

function stripNestedRows(rows) {
  return rows.map(({ sale_items: _saleItems, items: _items, payments: _payments, purchase_items: _purchaseItems, supplier_payments: _supplierPayments, ...row }) => row);
}

const batches = [
  ["products", backup.products.map((row) => ({ ...row, shop_id: targetShopId }))],
  ["product_variants", backup.product_variants.map((row) => ({ ...row, shop_id: targetShopId }))],
  ["suppliers", backup.suppliers.map((row) => ({ ...row, shop_id: targetShopId }))],
  ["purchases", stripNestedRows(backup.purchases).map((row) => ({ ...row, shop_id: targetShopId }))],
  ["purchase_items", stripNestedRows(purchaseItems)],
  ["supplier_payments", supplierPayments],
  ["sales", stripNestedRows(backup.sales).map((row) => ({ ...row, shop_id: targetShopId }))],
  ["sale_items", stripNestedRows(saleItems)],
  ["payments", payments],
  ["expenses", backup.expenses.map((row) => ({ ...row, shop_id: targetShopId }))],
  ["stock_movements", backup.stock_movements.map((row) => ({ ...row, shop_id: targetShopId }))],
];

const report = {
  mode: dryRun ? "dry-run" : "apply",
  destination_shop_id: targetShopId,
  backup_shop: backup.shop.name || backup.shop.slug || backup.shop.id || "unknown",
  counts: Object.fromEntries(batches.map(([table, rows]) => [table, rows.length])),
  existing_ids_to_update: {
    products: [...productIds].filter((id) => existingProducts.has(id)).length,
    product_variants: [...variantIds].filter((id) => existingVariants.has(id)).length,
    sales: [...salesById].filter((id) => existingSales.has(id)).length,
    purchases: [...purchasesById].filter((id) => existingPurchases.has(id)).length,
  },
  deletes: 0,
};

if (dryRun) {
  console.log(JSON.stringify(report, null, 2));
  console.log("Dry run complete. Pass --apply to upsert these rows; no rows were changed.");
  process.exit(0);
}

for (const [table, rows] of batches) {
  for (let offset = 0; offset < rows.length; offset += 200) {
    const { error } = await supabase.from(table).upsert(rows.slice(offset, offset + 200), { onConflict: "id" });
    if (error) throw new Error(`Failed to merge ${table}: ${error.message}`);
  }
}

console.log(JSON.stringify(report, null, 2));
console.log("Import complete. Existing rows were merged by id; no records were deleted.");
