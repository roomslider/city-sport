# SportsHub Shop Manager

Next.js app using the SportsHub HTML file as a visual reference. The live inventory, counter bills, and online orders use one Supabase database; the original HTML/localStorage file is not the application backend.

## Run locally

1. Install Node.js 20 or newer.
2. Create a Supabase project.
3. In the Supabase SQL Editor, run the files in `supabase/migrations` in filename order.
4. Copy `.env.example` to `.env.local` and set the project URL and publishable/anon key.
5. In Supabase Auth settings, configure the email verification behavior you want for owner and staff accounts.
6. Run `npm install`, then `npm run dev`, and open `http://localhost:3000` for the public marketplace.
7. Open `http://localhost:3000/admin` to sign in and manage the shop. The owner can add a staff email invitation; staff then create an account using that same email.

The Supabase publishable/anon key is intended for browser use. Do not put a service-role key in `NEXT_PUBLIC_*` variables or commit secrets.

## Online catalog

The home page is the single public marketplace; it shows the one online-enabled store's catalog from the same inventory as the shop manager. There are no separate customer-facing store pages or shop-creation controls. Customers can browse without an account and place unpaid order requests. Orders do not reserve inventory until confirmed; confirmation checks and deducts stock atomically, so counter sales cannot oversell the same units. No payment gateway is configured.

Owners can add up to 8 JPG, PNG, or WebP product photos (up to 5 MB each) from `/admin`; images are uploaded to Cloudinary through a server route and shown as a selectable gallery on the mobile-friendly marketplace product grid. Photo galleries are included in backup and restore. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` in `.env.local` (never use a `NEXT_PUBLIC_` prefix for the secret), then restart the app. Uploads require an authenticated shop owner.

Products can be categorized using the suggested sports categories or a custom category. Size and colour are optional inventory attributes; each combination is a separate stock item, while matching products are grouped together on the marketplace with size/colour selectors.

To use `citysports.vercel.app`, deploy this project to the Vercel project/domain that serves that address, or connect its source project to this app. The original website source is not part of this workspace, so it cannot be modified or automatically synced from here.

Settings supports JSON backup and restore, including backups from the previous HTML app. Restore replaces the shop's products, bills, purchases, suppliers, expenses, and stock movement history.

## Sports and Nutrition sections

The public store has `/sports` and `/nutrition` routes plus a Sports/Nutrition button switcher between the homepage hero and catalog. Products use a `section` value of `sports` or `nutrition`, and public catalog queries only return active products. Run Supabase migrations in filename order, including `014_sections_sort_order.sql`.

### Owner Edit Mode

Sign in at `/admin`, then open `/`, `/sports`, or `/nutrition`. Owners see a floating **Edit Mode** button. With it enabled, cards support inline name/price/stock edits, hide/show, confirmed delete, camera/gallery photo upload, and touch drag reorder. Reorder is limited to the currently visible section/category. The **Add product** button appears between the hero and catalog while Edit Mode is on.

### Customer account and permissions

The top-right Account menu supports Google sign-in and displays the customer's Google profile. Enable Google under **Supabase → Authentication → Providers**, configure the Google OAuth client, and add your local/deployed site URLs under **Authentication → URL Configuration** (including redirect URLs such as `http://localhost:3000` and `https://citysports.vercel.app`). Google login creates/signs in a customer account; it does not grant shop-admin access. Existing owner access remains controlled by shop membership.

Notification and location permissions are requested only after the customer taps their respective Account menu buttons. Location is used on-device to open directions to the store. If notifications are enabled, the browser shows an order-received notification after the customer submits a request; this does not set up background push notifications.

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

- Customer: open `/`, `/sports`, and `/nutrition`; confirm the section switcher, category/search filters, active-only products, out-of-stock badges, and no cross-section leakage.
- Admin: sign in at `/admin`, open a public section, confirm **Edit Mode** can add a product and update name, price, stock, photo, visibility, delete, and order.
- Account: configure Supabase Google OAuth, test sign-in/profile, opt-in notification/location controls, and confirm location is not requested automatically.
- Mobile: test camera/gallery upload, compressed preview, long-press drag reorder, header section switcher, profile/cart buttons, and two-column cards.
- Data: run the category dry-run, review its report, then apply only after approval; run nutrition import dry-run before apply.
