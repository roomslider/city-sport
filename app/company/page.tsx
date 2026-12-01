import type { Metadata } from "next";
import Link from "next/link";
import LegalPageLayout from "@/components/LegalPageLayout";

export const metadata: Metadata = {
  title: "About City Sports",
  description: "Contact and store information for City Sports in Indore, Madhya Pradesh.",
  alternates: { canonical: "/company" },
};

export default function CompanyPage() {
  return <LegalPageLayout title="About City Sports" description="Sports gear and nutrition products from our store in Indore.">
    <p>City Sports is a sporting goods store operated by Hari Om Choudhary. Browse the online catalog, add products to your cart and send an order request. The store confirms availability and arranges delivery or pickup directly with you.</p>
    <h2>Store details</h2>
    <address>
      City Sports<br />
      B1, Prince Palace, AB Road, Janki Nagar,<br />
      opposite Sky Heights, Navlakha,<br />
      Indore, Madhya Pradesh 452001, India
    </address>
    <p><strong>Phone:</strong> <a href="tel:+919131181848">+91 91311 81848</a><br /><strong>Email:</strong> <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a></p>
    <p><Link href="/sports">Browse sports</Link> · <Link href="/nutrition">Browse nutrition</Link> · <Link href="/#location">Directions to the store</Link></p>
  </LegalPageLayout>;
}
