"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const LOCATION_STORAGE_KEY = "citysports-header-location";
const LAST_LOOKUP_STORAGE_KEY = "citysports-header-location-lookup-at";

type ReverseGeocodeResult = {
  address?: Record<string, unknown>;
  display_name?: unknown;
};

function firstAddressPart(address: Record<string, unknown>, keys: string[]) {
  return keys
    .map((key) => address[key])
    .find((value): value is string => typeof value === "string" && value.trim().length > 0);
}

function locationLabel(result: ReverseGeocodeResult) {
  const address = result.address || {};
  const neighborhood = firstAddressPart(address, ["neighbourhood", "suburb", "quarter", "residential", "city_district", "hamlet", "locality"]);
  const city = firstAddressPart(address, ["city", "town", "village", "municipality"]);
  const parts = [neighborhood, city].filter((part, index, all) => part && all.indexOf(part) === index);
  if (parts.length) return parts.join(", ");
  if (typeof result.display_name === "string") {
    return result.display_name.split(",").slice(0, 2).map((part) => part.trim()).filter(Boolean).join(", ");
  }
  return "";
}

export default function HeaderLocation() {
  const [label, setLabel] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const requestedLocation = useRef(false);

  const detectLocation = useCallback(async () => {
    if (!navigator.geolocation) {
      setError("Location access is not available in this browser.");
      return;
    }

    setLoading(true);
    setError("");
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 60000,
        });
      });
      const lastLookup = Number(window.localStorage.getItem(LAST_LOOKUP_STORAGE_KEY) || 0);
      const waitMs = Math.max(0, 1000 - (Date.now() - lastLookup));
      if (waitMs) await new Promise((resolve) => window.setTimeout(resolve, waitMs));
      window.localStorage.setItem(LAST_LOOKUP_STORAGE_KEY, String(Date.now()));
      const query = new URLSearchParams({
        format: "jsonv2",
        addressdetails: "1",
        zoom: "16",
        lat: String(position.coords.latitude),
        lon: String(position.coords.longitude),
      });
      const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${query}`, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Could not look up your area.");
      const result = await response.json() as ReverseGeocodeResult;
      const nextLabel = locationLabel(result);
      if (!nextLabel) throw new Error("Could not identify your area. Please try again.");
      window.localStorage.setItem(LOCATION_STORAGE_KEY, nextLabel);
      setLabel(nextLabel);
    } catch (locationError) {
      setError(locationError instanceof Error && locationError.message
        ? locationError.message
        : "Location access was denied or unavailable.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLabel(window.localStorage.getItem(LOCATION_STORAGE_KEY) || "");
    if (!requestedLocation.current) {
      requestedLocation.current = true;
      void detectLocation();
    }
  }, [detectLocation]);

  return <div className="cs-header-location-wrap">
    <button
      type="button"
      className="cs-header-location"
      onClick={() => void detectLocation()}
      disabled={loading}
      aria-label={label ? `Deliver to ${label}. Change location` : "Set your delivery location"}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none">
        <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="12" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.8" />
      </svg>
      <span className="cs-header-location-copy">
        <small>{loading ? "Finding your location" : "Deliver to"}</small>
        <span>{label || "Set your location"}</span>
      </span>
      <span className="cs-header-location-chevron" aria-hidden="true">⌄</span>
    </button>
    {error && <span className="cs-header-location-error" role="status">{error}</span>}
  </div>;
}
