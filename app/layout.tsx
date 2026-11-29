import type { Metadata } from "next";
import "./globals.css";
import { CommerceProvider } from "@/components/CommerceProvider";

export const metadata: Metadata = {
  metadataBase: new URL("https://citysports.vercel.app"),
  title: "City Sports — Gear Up. Game On.",
  description: "Browse sports gear and order online from City Sports.",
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
