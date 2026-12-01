import { money } from "@/lib/marketplace";

export default function ProductPrice({
  price,
  mrp,
  from = false,
  className = "",
}: {
  price: number;
  mrp?: number | null;
  from?: boolean;
  className?: string;
}) {
  const comparePrice = Number(mrp);
  const hasDiscount = Number.isFinite(comparePrice) && comparePrice > price;
  const discountPercent = hasDiscount ? Math.round((comparePrice - price) / comparePrice * 100) : 0;

  return <span className={`cs-price-display${className ? ` ${className}` : ""}`}>
    {hasDiscount && <del>{money(comparePrice)}</del>}
    <strong>{from ? `From ${money(price)}` : money(price)}</strong>
    {hasDiscount && <small>{discountPercent}% OFF</small>}
  </span>;
}
