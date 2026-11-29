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
