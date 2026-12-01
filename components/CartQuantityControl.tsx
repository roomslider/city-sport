"use client";

import type { MouseEvent } from "react";
import { useCommerce } from "@/components/CommerceProvider";

type Props = {
  productId: string;
  productName: string;
  stock: number;
  addLabel: string;
  addClassName?: string;
  detail?: boolean;
};

export default function CartQuantityControl({
  productId,
  productName,
  stock,
  addLabel,
  addClassName = "cs-add",
  detail = false,
}: Props) {
  const { cart, addToCart, setCartQuantity } = useCommerce();
  const quantity = cart.find((item) => item.product_id === productId)?.quantity || 0;
  const stopNavigation = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
  };

  if (!quantity) {
    return <button
      className={addClassName}
      type="button"
      disabled={stock < 1}
      aria-label={`Add ${productName} to cart`}
      onClick={(event) => {
        stopNavigation(event);
        addToCart(productId, stock);
      }}
    >{stock > 0 ? addLabel : "Sold out"}</button>;
  }

  return <div className={`cs-quantity ${detail ? "cs-detail-quantity" : "cs-card-quantity"}`} aria-label={`${quantity} ${productName} in cart`}>
    <button type="button" aria-label={`Remove one ${productName}`} onClick={(event) => {
      stopNavigation(event);
      setCartQuantity(productId, quantity - 1, stock);
    }}>−</button>
    <b aria-live="polite">{quantity}</b>
    <button type="button" aria-label={`Add one ${productName}`} disabled={quantity >= stock} onClick={(event) => {
      stopNavigation(event);
      setCartQuantity(productId, quantity + 1, stock);
    }}>+</button>
  </div>;
}
