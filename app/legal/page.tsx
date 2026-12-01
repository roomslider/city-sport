import type { Metadata } from "next";
import LegalPageLayout from "@/components/LegalPageLayout";

export const metadata: Metadata = {
  title: "Legal Notice & Copyright",
  description: "Business operator, contact and copyright information for City Sports.",
  alternates: { canonical: "/legal" },
};

export default function LegalNoticePage() {
  return <LegalPageLayout title="Legal notice & copyright" description="Business identity and contact information for this website.">
    <h2>Website operator</h2>
    <p><strong>Trading name:</strong> City Sports<br /><strong>Operator:</strong> Hari Om Choudhary<br /><strong>Business address:</strong> B1, Prince Palace, AB Road, Janki Nagar, opposite Sky Heights, Navlakha, Indore, Madhya Pradesh 452001, India</p>
    <p><strong>Phone:</strong> <a href="tel:+919131181848">+91 91311 81848</a><br /><strong>Email:</strong> <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a></p>
    <h2>Orders</h2>
    <p>Online checkout submits an unpaid order request. The store confirms stock, final order details and delivery or pickup directly with the customer. Return or exchange eligibility is confirmed by the store for each order.</p>
    <h2>Copyright</h2>
    <p>© {new Date().getFullYear()} City Sports. All rights reserved. Unless otherwise stated, the website’s original text, branding, design and other original materials are owned by or used by City Sports. Product names, trademarks and images may belong to their respective owners.</p>
    <h2>Reporting an issue</h2>
    <p>For website, privacy, content or accessibility concerns, contact <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a> or call <a href="tel:+919131181848">+91 91311 81848</a>.</p>
  </LegalPageLayout>;
}
