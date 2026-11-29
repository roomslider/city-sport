"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type CartItem = { product_id: string; quantity: number };

type CommerceContextValue = {
  cart: CartItem[];
  wishlist: string[];
  ready: boolean;
  storageError: string;
  addToCart: (productId: string, stock: number) => void;
  setCartQuantity: (productId: string, quantity: number, stock: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  toggleWishlist: (productId: string) => void;
  removeFromWishlist: (productId: string) => void;
};

const CART_KEY = "sportshub_marketplace_cart_v1";
const WISHLIST_KEY = "sportshub_marketplace_wishlist_v1";
const CommerceContext = createContext<CommerceContextValue | null>(null);

function isCartItem(value: unknown): value is CartItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return typeof item.product_id === "string" && Number.isSafeInteger(item.quantity) && Number(item.quantity) > 0;
}

function readCart(): CartItem[] {
  const value: unknown = JSON.parse(window.localStorage.getItem(CART_KEY) || "[]");
  if (!Array.isArray(value)) throw new Error("Saved cart data is invalid.");
  return value.filter(isCartItem);
}

function readWishlist(): string[] {
  const value: unknown = JSON.parse(window.localStorage.getItem(WISHLIST_KEY) || "[]");
  if (!Array.isArray(value)) throw new Error("Saved wishlist data is invalid.");
  return value.filter((item): item is string => typeof item === "string");
}

export function CommerceProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    const errors: string[] = [];
    try {
      setCart(readCart());
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Saved cart data could not be loaded.");
    }
    try {
      setWishlist(readWishlist());
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Saved wishlist data could not be loaded.");
    } finally {
      setReady(true);
    }
    setLoadError(errors.join(" "));
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(CART_KEY, JSON.stringify(cart));
      window.localStorage.setItem(WISHLIST_KEY, JSON.stringify(wishlist));
      setSaveError("");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Cart and wishlist could not be saved.");
    }
  }, [cart, wishlist, ready]);

  const addToCart = useCallback((productId: string, stock: number) => {
    setCart((current) => {
      const existing = current.find((item) => item.product_id === productId);
      if (stock < 1 || (existing?.quantity || 0) >= stock) return current;
      return existing
        ? current.map((item) => item.product_id === productId ? { ...item, quantity: item.quantity + 1 } : item)
        : [...current, { product_id: productId, quantity: 1 }];
    });
  }, []);

  const setCartQuantity = useCallback((productId: string, quantity: number, stock: number) => {
    setCart((current) => current.flatMap((item) => {
      if (item.product_id !== productId) return [item];
      if (quantity <= 0) return [];
      return [{ ...item, quantity: Math.min(Math.floor(quantity), Math.max(stock, 1)) }];
    }));
  }, []);

  const removeFromCart = useCallback((productId: string) => {
    setCart((current) => current.filter((item) => item.product_id !== productId));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const toggleWishlist = useCallback((productId: string) => {
    setWishlist((current) => current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId]);
  }, []);

  const removeFromWishlist = useCallback((productId: string) => {
    setWishlist((current) => current.filter((id) => id !== productId));
  }, []);

  const value = useMemo(() => ({
    cart, wishlist, ready, storageError: loadError || saveError, addToCart, setCartQuantity, removeFromCart, clearCart, toggleWishlist, removeFromWishlist,
  }), [cart, wishlist, ready, loadError, saveError, addToCart, setCartQuantity, removeFromCart, clearCart, toggleWishlist, removeFromWishlist]);

  return <CommerceContext.Provider value={value}>{children}</CommerceContext.Provider>;
}

export function useCommerce() {
  const context = useContext(CommerceContext);
  if (!context) throw new Error("CommerceProvider is missing.");
  return context;
}
