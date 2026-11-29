export default function ProductLoading() {
  return <main className="marketplace city-sports cs-product-detail-page" aria-busy="true">
    <header className="cs-header"><div className="cs-nav">
      <div className="cs-logo"><span className="cs-logo-mark">🏆</span><b>CITY <em>SPORTS</em></b></div>
      <span className="cs-skeleton-block cs-loading-nav" />
    </div></header>
    <section className="cs-detail-shell">
      <span className="cs-skeleton-block cs-loading-back" />
      <div className="cs-detail-loading">
        <span className="cs-skeleton-block cs-detail-loading-image" />
        <div className="cs-detail-loading-copy">
          <span className="cs-skeleton-block" /><span className="cs-skeleton-block" />
          <span className="cs-skeleton-block" /><span className="cs-skeleton-block" />
          <span className="cs-skeleton-block" /><span className="cs-skeleton-block" />
        </div>
      </div>
    </section>
  </main>;
}
