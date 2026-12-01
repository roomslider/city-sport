import type { Metadata } from "next";
import LegalPageLayout from "@/components/LegalPageLayout";

export const metadata: Metadata = {
  title: "Terms of Use",
  description: "Terms for browsing City Sports, placing orders and arranging delivery or pickup.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return <LegalPageLayout title="Terms of use" description="Please read these terms before using the City Sports website.">
    <p>These terms apply when you browse the City Sports website or submit an order request. The site is operated by City Sports, operated by Hari Om Choudhary (“City Sports”, “we”, “us”).</p>
    <h2>Browsing and product information</h2>
    <p>We aim to keep product descriptions, prices, photos, variants and stock information accurate. Colours may look different on different screens, and product information or availability can change. The shop confirms final availability, price, applicable taxes and order details with you.</p>
    <h2>Order requests and payment</h2>
    <p>Submitting checkout creates a pending order; it does not reserve stock or confirm a sale. The shop reviews availability and updates the order through confirmation, preparation and delivery or pickup. You may choose cash or UPI as a preference, but this website does not collect payment. Pay only through an arrangement confirmed directly by the shop.</p>
    <h2>Delivery, pickup and cancellations</h2>
    <p>Choose delivery or store pickup at checkout. For delivery, provide a complete address and PIN code; an optional map pin can help the shop locate it. The shop confirms serviceability, any delivery fee and timing before dispatch. You may contact the shop to request a cancellation; once an order is dispatched, delivered or collected, changes depend on the shop’s confirmation.</p>
    <h2>Returns and exchanges</h2>
    <p>Return or exchange eligibility is confirmed by the shop for each order. Contact the shop before sending an item back. Please provide your order details and describe any issue; do not assume an item has been accepted for return until the shop confirms it.</p>
    <h2>Acceptable use</h2>
    <p>Use the site lawfully and provide accurate contact details when making an order request. Do not interfere with the site, attempt unauthorized access, submit fraudulent requests, or misuse content or other customers’ information.</p>
    <h2>Site availability and liability</h2>
    <p>We may update or temporarily suspend parts of the site for maintenance or operational reasons. To the extent allowed by applicable law, the website is provided as available; these terms do not limit any consumer rights that cannot legally be excluded.</p>
    <h2>Questions and disputes</h2>
    <p>Contact us first so we can try to resolve a concern. These terms are governed by applicable Indian law, without limiting any rights or remedies available to consumers under that law.</p>
    <p><strong>Contact:</strong> <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a> · <a href="tel:+919131181848">+91 91311 81848</a></p>
  </LegalPageLayout>;
}
