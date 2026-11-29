export default function MarketplaceLoading({ home = false }: { home?: boolean }) {
  return <main className="marketplace city-sports cs-route-loading" aria-busy="true">
    <header className="cs-header"><div className="cs-nav">
      <div className="cs-logo"><span className="cs-logo-mark">🏆</span><b>CITY <em>SPORTS</em></b></div>
      <div className="cs-skeleton-block cs-loading-nav" />
    </div></header>
    <section className="cs-hero">
      <div className="cs-hero-copy">
        <span className="cs-skeleton-block cs-loading-tag" />
        <span className="cs-skeleton-block cs-loading-hero-title" />
        <span className="cs-skeleton-block cs-loading-hero-copy" />
        <div className="cs-loading-hero-buttons">
          {Array.from({ length: home ? 4 : 2 }, (_, index) => <span className="cs-skeleton-block cs-loading-hero-button" key={index} />)}
        </div>
      </div>
      <span className="cs-skeleton-block cs-loading-hero-art" />
    </section>
    <section className="cs-shop">
      <div className="cs-section-title"><span className="cs-skeleton-block cs-loading-section-title" /></div>
      <div className="cs-tools">
        <div className="cs-chips" aria-hidden="true">{Array.from({ length: 5 }, (_, index) => <span className="cs-skeleton-block cs-skeleton-chip" key={index} />)}</div>
        <div className="cs-filter-selects"><span className="cs-skeleton-block cs-loading-filter" /><span className="cs-skeleton-block cs-loading-filter" /></div>
      </div>
      <div className="cs-product-grid cs-skeleton-grid">
        {Array.from({ length: 8 }, (_, index) => <article className="cs-product-card cs-skeleton-card" key={index}>
          <div className="product-gallery"><div className="cs-skeleton-block cs-skeleton-image"><span>🏆</span><b>CITY <em>SPORTS</em></b></div></div>
          <div className="cs-product-info">
            <span className="cs-skeleton-block cs-skeleton-tag" /><span className="cs-skeleton-block cs-skeleton-title" />
            <span className="cs-skeleton-block cs-skeleton-brand" /><span className="cs-skeleton-block cs-skeleton-colors" />
            <div className="cs-skeleton-bottom"><div><span className="cs-skeleton-block cs-skeleton-price" /><span className="cs-skeleton-block cs-skeleton-rating" /><span className="cs-skeleton-block cs-skeleton-stock" /></div><span className="cs-skeleton-block cs-skeleton-button" /></div>
          </div>
        </article>)}
      </div>
    </section>
  </main>;
}
