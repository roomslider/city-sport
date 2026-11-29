"use client";

import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

export default function CustomerAccountMenu() {
  const [user, setUser] = useState<User | null>(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("default");
  const [directionsUrl, setDirectionsUrl] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setUser(data.session?.user || null);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    setNotificationPermission(typeof window !== "undefined" && "Notification" in window
      ? Notification.permission
      : "unsupported");
  }, []);

  const signInWithGoogle = async () => {
    if (!supabase) {
      setMessage("Sign-in setup is unavailable right now.");
      return;
    }
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (error) {
      setBusy(false);
      setMessage(error.message);
    }
  };

  const enableNotifications = async () => {
    if (!("Notification" in window)) {
      setNotificationPermission("unsupported");
      setMessage("This browser does not support notifications.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      setMessage(permission === "granted"
        ? "Notifications enabled on this device."
        : permission === "denied"
          ? "Notifications are blocked in browser settings."
          : "Notification permission was not granted.");
    } catch {
      setMessage("Could not request notification permission in this browser.");
    }
  };

  const requestLocation = () => {
    if (!navigator.geolocation) {
      setMessage("Location is not supported by this browser.");
      return;
    }
    setBusy(true);
    setMessage("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setDirectionsUrl(`https://www.google.com/maps/dir/?api=1&origin=${coords.latitude},${coords.longitude}&destination=22.6975%2C75.8763611&travelmode=driving`);
        setMessage("Location is only used to create directions on your device.");
        setBusy(false);
      },
      (error) => {
        setMessage(error.code === error.PERMISSION_DENIED
          ? "Location permission was denied. You can change it in browser settings."
          : "Could not get your location. Please try again.");
        setBusy(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };

  const signOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    setMessage(error ? error.message : "Signed out.");
    if (!error) setOpen(false);
  };

  const displayName = user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email;
  const avatar = user?.user_metadata?.avatar_url || user?.user_metadata?.picture;

  return <div className="cs-account">
    <button
      type="button"
      className="cs-profile-button"
      aria-label={user ? `Account: ${displayName}` : "Open account menu"}
      aria-expanded={open}
      onClick={() => { setOpen((value) => !value); setMessage(""); }}
    >
      {avatar ? <img src={String(avatar)} alt="" /> : <span aria-hidden="true">♙</span>}
      <span className="cs-profile-label">{user ? "Profile" : "Account"}</span>
    </button>
    {open && <div className="cs-account-menu">
      {user ? <>
        <strong>{displayName}</strong>
        {user.email && <small>{user.email}</small>}
        <button type="button" onClick={() => void enableNotifications()} disabled={notificationPermission === "granted" || notificationPermission === "unsupported"}>
          {notificationPermission === "granted" ? "✓ Notifications enabled" : "Enable notifications"}
        </button>
        <button type="button" onClick={requestLocation} disabled={busy}>{busy ? "Getting location…" : "Get directions from my location"}</button>
        {directionsUrl && <a href={directionsUrl} target="_blank" rel="noreferrer">Open directions ↗</a>}
        <button type="button" onClick={() => void signOut()}>Sign out</button>
      </> : <>
        <strong>Your City Sports account</strong>
        <small>Google se sign in karke account setup karein.</small>
        <button type="button" onClick={() => void signInWithGoogle()} disabled={busy}>{busy ? "Opening Google…" : "Continue with Google"}</button>
        <button type="button" onClick={() => void enableNotifications()} disabled={notificationPermission === "granted" || notificationPermission === "unsupported"}>
          {notificationPermission === "granted" ? "✓ Notifications enabled" : "Enable notifications"}
        </button>
        <button type="button" onClick={requestLocation} disabled={busy}>{busy ? "Getting location…" : "Get directions from my location"}</button>
        {directionsUrl && <a href={directionsUrl} target="_blank" rel="noreferrer">Open directions ↗</a>}
      </>}
      {notificationPermission === "denied" && <small>Notifications blocked in browser settings.</small>}
      {message && <small role="status">{message}</small>}
    </div>}
  </div>;
}
