# SportsHub Shop Manager

Next.js app using the SportsHub HTML file as a visual reference. The live inventory, counter bills, and online orders use one Supabase database; the original HTML/localStorage file is not the application backend.

## Run locally

1. Install Node.js 20 or newer.
2. Create a Supabase project.
3. In the Supabase SQL Editor, apply the migrations appropriate for your existing database. Before applying `015_product_variants.sql`, run and review the variant migration dry-run report below; do not apply it while exact duplicate variants or section conflicts need decisions.
4. Copy `.env.example` to `.env.local` and set the project URL and publishable/anon key.
5. In Supabase Auth settings, configure the email verification behavior you want for owner and staff accounts.
6. Run `npm install`, then `npm run dev`, and open `http://localhost:3000` for the public marketplace.
7. Open `http://localhost:3000/admin` to sign in and manage the shop. The owner can add a staff email invitation; staff then create an account using that same email.

The Supabase publishable/anon key is intended for browser use. Do not put a service-role key in `NEXT_PUBLIC_*` variables or commit secrets.

## Online catalog

The home page is the single public marketplace; it shows the one online-enabled store's catalog from the same inventory as the shop manager. Customers can browse without an account, choose delivery or store pickup, and submit contact and fulfillment details at checkout. Delivery requires a complete address and PIN code; a map pin is optional. Customers can select cash or UPI as a preference, but payment is arranged directly with the shop and no payment gateway is configured. Orders appear in the dedicated **Admin → Online orders** queue and move through pending, confirmed, preparing, ready, out for delivery (delivery only), and delivered/collected. Stock is deducted atomically on confirmation and restored if an unpaid, un-dispatched order is cancelled. Stock is not reserved while an order is pending.

The site can be installed from supported mobile and desktop browsers using **Install app** in the header. The home-screen icon uses City Sports' red-and-black logo; iPhone/iPad users can use **Share → Add to Home Screen**.

The customer-facing **Terms of Use**, **Privacy Policy**, **Legal Notice & Copyright**, and **Company** pages are linked from the site footer. Search-engine metadata is set per page; `/robots.txt` and `/sitemap.xml` include the public pages and current product pages. Update the operator and contact details in those pages if they change. When the owner enables Edit Mode on `/`, the homepage hero text and images can be updated; image order uses the first image as the cover. Brand/category groups have per-section up/down ordering controls, saved in the shop's homepage settings.

Owners can add up to 8 JPG, PNG, or WebP product photos (up to 5 MB each) from `/admin`; images are uploaded to Cloudinary through a server route and shown on the mobile-friendly marketplace and product pages. Photo galleries are included in backup and restore. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in `.env.local` (never use a `NEXT_PUBLIC_` prefix for the secret), then restart the app. Uploads require an authenticated shop owner.

Products can be categorized using the suggested sports categories or a custom category. Each product has one or more variants; size, colour, SKU, price, cost, stock, and variant photos belong to each variant. Products without size or colour use one default variant. The admin inventory groups variants under one product, while sales, purchases, and stock movements track the specific variant.

To use `citysports.vercel.app`, deploy this project to the Vercel project/domain that serves that address, or connect its source project to this app. The original website source is not part of this workspace, so it cannot be modified or automatically synced from here.

Settings supports JSON backup and restore, including backups from the previous HTML app. Restore replaces the shop's products, bills, purchases, suppliers, expenses, and stock movement history.

## Sports and Nutrition sections

The public store has `/sports` and `/nutrition` routes plus Sports/Nutrition buttons beside **Shop now** in the homepage hero. Products use a `section` value of `sports` or `nutrition`, and public catalog queries only return active products. Run Supabase migrations in filename order, including `014_sections_sort_order.sql`.

### Owner Edit Mode

Sign in at `/admin`, then open `/`, `/sports`, or `/nutrition`. Owners see a floating **Edit Mode** button. With it enabled, cards support inline name/price/stock edits, hide/show, confirmed archive, camera/gallery photo upload, and touch drag reorder. Reorder is limited to the current section/category view. On the homepage, **Add product** appears beside the hero buttons while Edit Mode is on.

## Product pages, photos, and reviews

Product cards open `/product/<product-name>`; duplicate names add a brand/category suffix so each product remains addressable. Older ID-based links continue to resolve. Product details support variant size/colour selection, a per-colour photo gallery, swipe and zoom, stock status, WhatsApp sharing, category recommendations, and product-specific Open Graph metadata. Cards include colour swatches and only show ratings after an owner approves reviews. Customers can submit pending reviews; owners moderate them from **Admin → Reviews**.

If the variant migration has not already been applied, first set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in your shell and generate a report with `node scripts/report-product-variant-migration.mjs --output variant-migration-report.json`. Review every exact duplicate and section conflict in the report; the SQL migration aborts if these need a decision and never sums duplicate stock. After resolving them, apply `015_product_variants.sql` in the Supabase SQL Editor, then apply `016_product_reviews.sql`. For existing catalogs with nutrition items incorrectly classified as Sports, apply `017_classify_nutrition_products.sql`; it backs up changed sections for rollback. To support genuine per-variant MRP, apply `018_variant_mrp.sql` after 017. Apply `019_home_settings_and_variant_backup.sql` to enable homepage customization and variant-aware backup restore. Apply `020_web_push_notifications.sql` to enable owner/customer Web Push subscriptions, then apply `021_online_checkout_and_order_status.sql` for delivery checkout and the admin order workflow. Apply `022_customer_order_history.sql` followed by `023_customer_accounts_and_order_history.sql` to enable account-based order history and unique customer usernames/mobile profiles; 023 requires Google sign-in to be configured and updates existing orders that match a signed-in email. Apply `024_in_app_notifications.sql` after 023 to enable the customer notification bell, automatic order-status alerts, and the admin new-order inbox. Migration 021 revokes direct public order placement so checkout must include valid delivery details; apply it only after 015 and 020. Keep a fresh JSON backup before running migrations; do not run down migrations against live data without exporting affected records. Migration 019's down migration refuses to remove non-empty homepage settings.

To validate/import a new-shape backup, run `npm run import-product-variants -- city-sports-variants-backup.json --shop-id <shop-uuid>`; this defaults to a dry run and validates product/variant references. Add `--apply` only after reviewing the dry-run output. The importer merges records by ID and does not delete existing records.

Set `REVIEW_RATE_LIMIT_SECRET` to a private random secret for review rate limiting (for example, generate one with `openssl rand -hex 32`). Existing Cloudinary variables are unchanged. Public catalog responses are cached for 60 seconds and revalidated after admin changes. Listings render all filtered products on one page and request a card-only response; product details load the full public catalog.

### Lighthouse (mobile)

Measured against the committed pre-change build in a temporary local checkout. The baseline uses Lighthouse performance score, FCP, LCP, CLS, and TBT:

| Route | Before: score | FCP | LCP | CLS | TBT | After |
|---|---:|---:|---:|---:|---:|---|
| `/` | 75 | 1,647 ms | 2,925 ms | 0.005 | 779 ms | Pending |
| `/sports` | 70 | 2,511 ms | 3,222 ms | 0.002 | 827 ms | Pending |
| `/nutrition` | 74 | 2,659 ms | 3,221 ms | 0.001 | 597 ms | Pending |
| `/product/engraver` | 71 | 1,708 ms | 4,872 ms | 0.000 | 382 ms | Pending |

### Manual checks

- Customer: open `/`, `/sports`, and `/nutrition`; verify section isolation, active-only listings, filters, out-of-stock labels, whole-card links, and no Edit Mode controls.
- Product page: choose each size/colour and confirm the URL and image change; test missing-photo fallback, gallery swipe/zoom, stock states, WhatsApp details/link, recommendations, browser Back, and share-preview metadata.
- Reviews: submit a rating with optional name/comment, confirm it remains pending, approve it as owner, then verify the approved average/count on cards; hide/delete and confirm aggregates update. Test the form honeypot and rate limit.
- Admin/mobile: sign in as owner and test Edit Mode, name/price/stock, hide/show/archive, camera/gallery upload and compression, same-photo-for-colour, touch long-press reorder, and review moderation. Confirm regular customers cannot access admin write APIs.
- Loading/performance: throttle to slow 3G and compare skeleton dimensions with loaded cards/details; verify retry states, image fade-in, and reduced-motion behavior. Run mobile Lighthouse on all four routes and fill the **After** column above.

### Customer account and permissions

The top-right Account menu supports Google sign-in and displays the customer's Google profile. Enable Google under **Supabase → Authentication → Providers**, configure the Google OAuth client, and add your local/deployed site URLs under **Authentication → URL Configuration** (including redirect URLs such as `http://localhost:3000` and `https://citysports.vercel.app`). Google login creates/signs in a customer account; it does not grant shop-admin access. Existing owner access remains controlled by shop membership.

Notification and location permissions are requested only after the customer taps their respective controls. The checkout map pin is optional; when approved, its coordinates are saved with the order for delivery. Web Push sends the owner new-order alerts and opted-in customers order status updates. Generate VAPID keys with `npx web-push generate-vapid-keys`; configure `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` in Vercel, and set `SUPABASE_SERVICE_ROLE_KEY` privately on the server. Apply migration 020 before 021. The owner enables notifications from the Profile menu; customers opt in before checkout. Push requires HTTPS and a supported browser.

### Category report and nutrition import

Before changing existing categories, run:

```bash
npm run normalize-categories -- --dry-run
npm run normalize-categories -- --apply
```

Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the terminal only for scripts. Review the dry-run report before `--apply`.

For a merge-only import of a SportsHub JSON backup:

```bash
npm run import-nutrition -- --file sportshub-backup.json --shop <shop-uuid>
npm run import-nutrition -- --file sportshub-backup.json --shop <shop-uuid> --apply
```

The import merges products by product id and does not delete existing products. Products in the nine nutrition categories are assigned `section="nutrition"`; other imported products remain in Sports.

## Manual test checklist

- Customer: open `/`, `/sports`, and `/nutrition`; confirm hero section buttons, category/search filters, active-only products, out-of-stock badges, and no cross-section leakage.
- Admin: sign in at `/admin`, open a public section, confirm **Edit Mode** can add a product and update name, price, stock, photo, visibility, delete, and order.
- Account: configure Supabase Google OAuth, test sign-in/profile, opt-in notification/location controls, and confirm location is not requested automatically.
- Mobile: test camera/gallery upload, compressed preview, long-press drag reorder, header section switcher, profile/cart buttons, and two-column cards.
- Data: run the category dry-run, review its report, then apply only after approval; run nutrition import dry-run before apply.
