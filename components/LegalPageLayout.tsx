import type { ReactNode } from "react";
import Link from "next/link";
import InstallAppButton from "@/components/InstallAppButton";

export default function LegalPageLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return <main className="marketplace city-sports cs-legal-page">
    <header className="cs-header">
      <div className="cs-nav">
        <Link className="cs-logo" href="/"><span className="cs-logo-mark">🏆</span><b>CITY <em>SPORTS</em></b></Link>
        <nav className="cs-nav-links" aria-label="Main navigation">
          <Link href="/sports">Sports</Link><Link href="/nutrition">Nutrition</Link><Link href="/company">Company</Link><Link href="/cart">Cart</Link>
        </nav>
        <div className="cs-header-actions"><InstallAppButton /></div>
      </div>
    </header>
    <section className="cs-legal-content">
      <div className="cs-section-title"><small>— City Sports information</small><h1>{title}</h1><p>{description}</p></div>
      <article className="cs-legal-card">{children}</article>
    </section>
    <footer className="cs-footer">
      <b>CITY SPORTS</b><p>Gear up. Game on.</p>
      <nav className="cs-legal-links" aria-label="Legal and company links">
        <Link href="/terms">Terms of use</Link><Link href="/privacy">Privacy</Link><Link href="/legal">Legal notice</Link><Link href="/company">Company</Link>
      </nav>
      <small>© {new Date().getFullYear()} City Sports. All rights reserved.</small>
    </footer>
  </main>;
}
