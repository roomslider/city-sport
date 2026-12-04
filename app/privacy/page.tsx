import type { Metadata } from "next";
import LegalPageLayout from "@/components/LegalPageLayout";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Learn what information City Sports uses when you browse, order or contact the store.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return <LegalPageLayout title="Privacy policy" description="How City Sports handles information used to provide this website and respond to customers.">
    <p>This policy applies to City Sports’ website and order-request service. City Sports is operated by Hari Om Choudhary. We use information only as needed to run the store, respond to requests and maintain the service.</p>
    <h2>Information you provide</h2>
    <p>When you place an order, we receive your name and mobile number, the requested products and quantities, your delivery or pickup choice, and your preferred payment method. For delivery, we also store the address, locality, city, PIN code and any optional landmark or delivery instructions you enter. Email is optional. If you choose to add a map pin, the coordinates you approve are stored with that order and shown to the shop. If you choose Google sign-in, authentication is handled through Supabase and Google; basic account details such as your email, display name and profile image may be available to the site. Signed-in customers can create a unique username and save a mobile number to their account so they can view their own order history.</p>
    <h2>Information stored on your device</h2>
    <p>Your cart and wishlist are saved in your browser’s local storage so they remain available when you return on that device. Clearing browser storage removes those saved items. The site also uses essential browser storage required by its sign-in and application features.</p>
    <h2>Location, notifications and maps</h2>
    <p>The site requests your device location automatically for the header area label, subject to your browser’s permission. For that label, coordinates are sent to OpenStreetMap to identify your nearby colony or locality; only the returned area name is saved in your browser. You can use <strong>Set your location</strong> to retry if access is denied. If you add a checkout map pin, its coordinates are saved with that order so the shop can find the delivery address. You can place an order without sharing device location by entering the address manually. Opening the shop's map link shares the route information with Google Maps, which handles it under Google’s own privacy terms. In-app order alerts are shown to signed-in customers and shop team members; browser push is optional and requested only after you choose to enable it. Order alerts are not marketing messages.</p>
    <h2>Reviews and public information</h2>
    <p>Product reviews you submit are held for moderation. If approved, the rating, name you provide and comment may be displayed publicly with the product. Do not include sensitive personal information in a review.</p>
    <h2>How information is used and shared</h2>
    <p>We use order and contact details to check availability, follow up about an order and provide customer support. The site uses service providers such as <a href="https://supabase.com/privacy" target="_blank" rel="noreferrer">Supabase</a> for database and authentication, <a href="https://vercel.com/legal/privacy-policy" target="_blank" rel="noreferrer">Vercel</a> for hosting, <a href="https://cloudinary.com/privacy" target="_blank" rel="noreferrer">Cloudinary</a> for product images, and Google services for sign-in, fonts and directions. These providers process information needed to provide their services under their own terms and privacy notices. We do not sell your personal information.</p>
    <h2>Retention and your choices</h2>
    <p>We keep business and order records for as long as needed for store operations and applicable legal obligations. You may ask us to access, correct or delete personal information by contacting us. Some records may need to be retained where required by law or to complete an order or resolve a dispute. You can revoke browser location or notification permissions in your device or site settings, and you can clear local cart and wishlist data through your browser.</p>
    <h2>Children and policy changes</h2>
    <p>This service is intended for people able to make a purchase request under applicable law. We may update this policy when the service or legal requirements change; the current version will be posted on this page.</p>
    <p><strong>Privacy contact:</strong> <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a> · <a href="tel:+919131181848">+91 91311 81848</a></p>
  </LegalPageLayout>;
}
