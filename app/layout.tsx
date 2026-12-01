import type { Metadata } from "next";
import "./globals.css";
import { CommerceProvider } from "@/components/CommerceProvider";

export const metadata: Metadata = {
  metadataBase: new URL("https://citysports.vercel.app"),
  title: {
    default: "City Sports | Sports Gear & Nutrition in Indore",
    template: "%s | City Sports",
  },
  description: "Browse sports gear and order online from City Sports.",
  applicationName: "City Sports",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
  openGraph: {
    type: "website",
    siteName: "City Sports",
    title: "City Sports | Sports Gear & Nutrition in Indore",
    description: "Browse sports gear and nutrition products from City Sports in Indore.",
    url: "https://citysports.vercel.app",
    images: [{ url: "/icon-512.png", width: 512, height: 512, alt: "City Sports red and black logo" }],
  },
  twitter: {
    card: "summary",
    title: "City Sports | Sports Gear & Nutrition in Indore",
    description: "Browse sports gear and nutrition products from City Sports in Indore.",
    images: ["/icon-512.png"],
  },
  keywords: ["sports shop Indore", "sports gear", "sports equipment", "nutrition products", "City Sports"],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600;700&family=Barlow+Condensed:wght@500;600;700&family=Bebas+Neue&display=swap" rel="stylesheet" />
      </head>
      <body><CommerceProvider>{children}</CommerceProvider></body>
    </html>
  );
}
