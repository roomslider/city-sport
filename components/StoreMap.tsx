"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { Layer, Map as LeafletMap, Marker } from "leaflet";

type LeafletNamespace = typeof import("leaflet");
type Coordinates = { lat: number; lng: number; accuracy: number };
type RouteResponse = {
  code?: string;
  routes?: {
    distance: number;
    duration: number;
    geometry: { type: "LineString"; coordinates: [number, number][] };
  }[];
};

const SHOP_LOCATION = { lat: 22.6975, lng: 75.8763611 };
const SHOP_COORDINATES = [SHOP_LOCATION.lat, SHOP_LOCATION.lng] as [number, number];

function formatDistance(kilometres: number) {
  return kilometres < 1 ? `${Math.round(kilometres * 1000)} m` : `${kilometres.toFixed(1)} km`;
}

function formatDuration(minutes: number) {
  const total = Math.max(1, Math.round(minutes));
  return total >= 60 ? `${Math.floor(total / 60)} hr ${total % 60} min` : `${total} min`;
}

function directDistance(from: Coordinates, to: typeof SHOP_LOCATION) {
  const radians = (value: number) => value * Math.PI / 180;
  const latitudeDelta = radians(to.lat - from.lat);
  const longitudeDelta = radians(to.lng - from.lng);
  const arc = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(arc));
}

function getCurrentLocation() {
  return new Promise<Coordinates>((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser does not support location access."));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: Math.round(position.coords.accuracy),
      }),
      (error) => reject(new Error(error.code === error.PERMISSION_DENIED
        ? "Location permission was denied. Allow location access in your browser and try again."
        : "Could not get your location. Check your connection and try again.")),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  });
}

export default function StoreMap() {
  const mapElement = useRef<HTMLDivElement>(null);
  const leaflet = useRef<LeafletNamespace | null>(null);
  const map = useRef<LeafletMap | null>(null);
  const userMarker = useRef<Marker | null>(null);
  const routeLayer = useRef<Layer | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [loadingLocation, setLoadingLocation] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [directionsUrl, setDirectionsUrl] = useState("");

  useEffect(() => {
    const element = mapElement.current;
    if (!element) return;

    let cancelled = false;
    let instance: LeafletMap | null = null;
    let observer: IntersectionObserver | null = null;

    const initializeMap = async () => {
      try {
        const L = await import("leaflet");
        if (cancelled || !mapElement.current) return;

        leaflet.current = L;
        instance = L.map(mapElement.current, { scrollWheelZoom: false }).setView(SHOP_COORDINATES, 15);
        map.current = instance;

        const canvas = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/";
        L.tileLayer(`${canvas}World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
          maxNativeZoom: 16,
          maxZoom: 19,
          attribution: "Tiles © Esri, DeLorme, NAVTEQ",
        }).addTo(instance);
        L.tileLayer(`${canvas}World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, {
          maxNativeZoom: 16,
          maxZoom: 19,
        }).addTo(instance);
        L.marker(SHOP_COORDINATES, {
          icon: L.divIcon({
            className: "cs-shop-marker-icon",
            html: '<span aria-hidden="true">🏆</span>',
            iconSize: [46, 46],
            iconAnchor: [23, 42],
          }),
        }).addTo(instance).bindPopup("City Sports");

        setMapReady(true);
      } catch {
        if (!cancelled) setError("The map could not be loaded. You can still open the shop in Google Maps.");
      }
    };

    if ("IntersectionObserver" in window) {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer?.disconnect();
          void initializeMap();
        }
      }, { rootMargin: "300px" });
      observer.observe(element);
    } else {
      void initializeMap();
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      instance?.remove();
      if (map.current === instance) map.current = null;
      leaflet.current = null;
    };
  }, []);

  async function showRoute() {
    setLoadingLocation(true);
    setError("");
    setStatus("Requesting your location…");
    setDirectionsUrl("");

    try {
      const location = await getCurrentLocation();
      const L = leaflet.current;
      const activeMap = map.current;
      if (!L || !activeMap) throw new Error("Map is not ready yet. Please try again in a moment.");

      const userCoordinates: [number, number] = [location.lat, location.lng];
      if (userMarker.current) {
        userMarker.current.setLatLng(userCoordinates);
      } else {
        userMarker.current = L.marker(userCoordinates, {
          icon: L.divIcon({
            className: "cs-user-marker-icon",
            html: "<span></span>",
            iconSize: [20, 20],
            iconAnchor: [10, 10],
          }),
        }).addTo(activeMap).bindPopup("Your location");
      }

      if (routeLayer.current) activeMap.removeLayer(routeLayer.current);
      setStatus(`Location found (±${location.accuracy} m). Finding a driving route…`);

      let roadRoute: NonNullable<RouteResponse["routes"]>[number] | undefined;
      let routeError = "";
      try {
        const response = await fetch(
          `https://router.project-osrm.org/route/v1/driving/${location.lng},${location.lat};${SHOP_LOCATION.lng},${SHOP_LOCATION.lat}?overview=full&geometries=geojson`,
        );
        if (!response.ok) throw new Error(`Routing service returned ${response.status}.`);
        const result = await response.json() as RouteResponse;
        if (result.code !== "Ok" || !result.routes?.[0]) throw new Error("No driving route was found.");
        roadRoute = result.routes[0];
      } catch (routeFailure) {
        routeError = routeFailure instanceof Error ? routeFailure.message : "The driving route could not be loaded.";
      }

      if (roadRoute) {
        routeLayer.current = L.geoJSON(roadRoute.geometry, {
          style: { color: "#ef2b2d", weight: 5, opacity: 0.95 },
        }).addTo(activeMap);
        setStatus(`${formatDistance(roadRoute.distance / 1000)} · about ${formatDuration(roadRoute.duration / 60)} by road.`);
      } else {
        routeLayer.current = L.polyline([userCoordinates, SHOP_COORDINATES], {
          color: "#ef2b2d",
          weight: 4,
          dashArray: "8 10",
        }).addTo(activeMap);
        setStatus(`${formatDistance(directDistance(location, SHOP_LOCATION))} direct distance. Road route is unavailable${routeError ? ` (${routeError})` : ""}.`);
      }

      activeMap.fitBounds(L.latLngBounds(userCoordinates, SHOP_COORDINATES), { padding: [40, 40] });
      const directions = new URL("https://www.google.com/maps/dir/");
      directions.searchParams.set("api", "1");
      directions.searchParams.set("origin", `${location.lat},${location.lng}`);
      directions.searchParams.set("destination", `${SHOP_LOCATION.lat},${SHOP_LOCATION.lng}`);
      directions.searchParams.set("travelmode", "driving");
      setDirectionsUrl(directions.toString());
    } catch (locationError) {
      setStatus("");
      setError(locationError instanceof Error ? locationError.message : "Could not get your location.");
    } finally {
      setLoadingLocation(false);
    }
  }

  return <div className="cs-map-widget">
    <div className="cs-map-controls">
      <button className="cs-map-route-button" type="button" onClick={() => void showRoute()} disabled={!mapReady || loadingLocation}>
        {loadingLocation ? "Finding route…" : "📍 Use my location & show route"}
      </button>
      {status && <p role="status">{status}</p>}
      {error && <p className="cs-map-error" role="alert">{error}</p>}
      {directionsUrl && <a className="cs-map-directions" href={directionsUrl} target="_blank" rel="noreferrer">Open turn-by-turn directions in Google Maps ↗</a>}
    </div>
    <div ref={mapElement} className="cs-leaflet-map" role="application" aria-label="Dark map showing City Sports and route" />
  </div>;
}
