"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { authRedirectUrl } from "@/lib/auth-url";

type CustomerNotification = {
  id: string;
  title: string;
  body: string;
  notification_type: string;
  sale_id: string | null;
  target_url: string;
  created_at: string;
  read_at: string | null;
};

function vapidKeyBytes(value: string) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(window.atob(base64), (character) => character.charCodeAt(0));
}

export default function CustomerAccountMenu({ shopId = "" }: { shopId?: string }) {
  const [user, setUser] = useState<User | null>(null);
  const [customerProfile, setCustomerProfile] = useState<{ username: string; mobile: string } | null>(null);
  const [profileUsername, setProfileUsername] = useState("");
  const [profileMobile, setProfileMobile] = useState("");
  const [profileLoading, setProfileLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
  const [notificationsError, setNotificationsError] = useState("");
  const [message, setMessage] = useState("");
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("default");
  const [directionsUrl, setDirectionsUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [locationReminder, setLocationReminder] = useState<5 | 10 | null>(null);
  const locationReminderTimers = useRef<number[]>([]);

  const clearLocationReminders = () => {
    locationReminderTimers.current.forEach((timer) => window.clearTimeout(timer));
    locationReminderTimers.current = [];
  };

  useEffect(() => () => clearLocationReminders(), []);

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

  const loadNotifications = useCallback(async () => {
    if (!user || !supabase) {
      setNotifications([]);
      return;
    }
    const { data, error } = await supabase.rpc("list_customer_notifications");
    if (error) throw error;
    setNotifications((data || []) as CustomerNotification[]);
    setNotificationsError("");
  }, [user?.id]);

  useEffect(() => {
    const client = supabase;
    if (!user || !client) {
      setNotifications([]);
      setNotificationsOpen(false);
      setNotificationsError("");
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        const { data, error } = await client.rpc("list_customer_notifications");
        if (error) throw error;
        if (active) {
          setNotifications((data || []) as CustomerNotification[]);
          setNotificationsError("");
        }
      } catch (error) {
        if (active) setNotificationsError(error instanceof Error ? error.message : "Notifications could not be loaded.");
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 20000);
    return () => { active = false; window.clearInterval(timer); };
  }, [user?.id]);

  useEffect(() => {
    if (!user || !supabase) {
      setCustomerProfile(null);
      setProfileLoading(false);
      return;
    }
    const client = supabase;
    let active = true;
    setProfileLoading(true);
    void (async () => {
      try {
        const { data, error } = await client.rpc("get_customer_profile");
        if (error) throw error;
        const profile = Array.isArray(data) ? data[0] : data;
        if (!active) return;
        const nextProfile = profile && typeof profile.username === "string" && typeof profile.mobile === "string"
          ? { username: profile.username, mobile: profile.mobile }
          : null;
        setCustomerProfile(nextProfile);
        if (!nextProfile) setOpen(true);
        setProfileUsername(nextProfile?.username || "");
        setProfileMobile(nextProfile?.mobile || "");
      } catch (error) {
        if (active) {
          setOpen(true);
          setMessage(error instanceof Error ? error.message : "Could not load your customer profile.");
        }
      } finally {
        if (active) setProfileLoading(false);
      }
    })();
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    setNotificationPermission(typeof window !== "undefined" && "Notification" in window
      ? Notification.permission
      : "unsupported");
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
        console.error("Could not register the push notification service worker.", error);
      });
    }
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
      options: { redirectTo: authRedirectUrl("/") },
    });
    if (error) {
      setBusy(false);
      setMessage(error.message);
    }
  };

  const saveCustomerProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) return;
    const username = profileUsername.trim().toLowerCase();
    const mobile = profileMobile.replace(/\D/g, "");
    if (!/^[a-z0-9_]{3,20}$/.test(username)) {
      setMessage("Username must be 3–20 characters using letters, numbers or underscores.");
      return;
    }
    if (!/^[6-9][0-9]{9}$/.test(mobile)) {
      setMessage("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await supabase.rpc("save_customer_profile", {
        p_username: username,
        p_mobile: mobile,
      });
      if (error) {
        if (error.code === "23505") throw new Error("That username is already taken. Choose another one.");
        throw error;
      }
      const profile = Array.isArray(data) ? data[0] : data;
      if (!profile || typeof profile.username !== "string" || typeof profile.mobile !== "string") {
        throw new Error("Profile was saved without a confirmation. Please refresh and check again.");
      }
      const savedProfile = { username: profile.username, mobile: profile.mobile };
      setCustomerProfile(savedProfile);
      setProfileUsername(savedProfile.username);
      setProfileMobile(savedProfile.mobile);
      window.dispatchEvent(new CustomEvent("citysports:customer-profile-updated", { detail: savedProfile }));
      setMessage("Your profile is ready.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save your profile.");
    } finally {
      setBusy(false);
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
      if (permission !== "granted") {
        setMessage(permission === "denied"
          ? "Notifications are blocked in browser settings."
          : "Notification permission was not granted.");
        return;
      }

      const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!publicKey) {
        setMessage("Notifications are enabled in this browser, but Web Push needs the VAPID key configured on the deployed site.");
        return;
      }
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        setMessage("This browser does not support background push notifications.");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription()
        || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes(publicKey) });

      if (user && shopId && supabase) {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (session) {
          const response = await fetch("/api/push/subscribe", {
            method: "POST",
            headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ shopId, subscription: subscription.toJSON() }),
          });
          const result = await response.json() as { error?: string; saved?: boolean };
          if (!response.ok) throw new Error(result.error || "Push subscription could not be saved.");
          if (result.saved) {
            setMessage("Notifications enabled. You will be notified about new online orders.");
            return;
          }
        }
      }
      setMessage("Notifications enabled. We’ll use this device for order updates after you place an order.");
    } catch (error) {
      console.error("Could not enable Web Push notifications.", error);
      setMessage(error instanceof Error ? error.message : "Could not enable push notifications in this browser.");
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
        clearLocationReminders();
        setLocationReminder(null);
        setDirectionsUrl(`https://www.google.com/maps/dir/?api=1&origin=${coords.latitude},${coords.longitude}&destination=22.6975%2C75.8763611&travelmode=driving`);
        setMessage("Location is only used to create directions on your device.");
        setBusy(false);
      },
      (error) => {
        setMessage(error.code === error.PERMISSION_DENIED
          ? "Location permission was denied. You can change it in browser settings."
          : "Could not get your location. Please try again.");
        if (error.code === error.PERMISSION_DENIED && locationReminderTimers.current.length === 0) {
          clearLocationReminders();
          locationReminderTimers.current = [
            window.setTimeout(() => setLocationReminder(5), 5 * 60 * 1000),
            window.setTimeout(() => setLocationReminder(10), 10 * 60 * 1000),
          ];
        }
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
  const unreadNotifications = notifications.filter((notification) => !notification.read_at).length;

  const openCustomerNotification = async (notification: CustomerNotification) => {
    if (!notification.read_at && supabase) {
      const { error } = await supabase.rpc("mark_app_notification_read", { p_notification_id: notification.id });
      if (error) {
        setNotificationsError(error.message);
        return;
      }
      setNotifications((current) => current.map((item) => item.id === notification.id
        ? { ...item, read_at: new Date().toISOString() }
        : item));
    }
    setNotificationsOpen(false);
    window.location.assign(notification.target_url);
  };

  return <div className="cs-account">
    {locationReminder && <div className="cs-location-reminder" role="status">
      <span><b>{locationReminder}-minute reminder:</b> location access was declined. Change your browser’s site permission, then retry.</span>
      <button type="button" onClick={requestLocation} disabled={busy}>{busy ? "Trying…" : "Retry location"}</button>
      <button type="button" aria-label="Dismiss location reminder" onClick={() => setLocationReminder(null)}>×</button>
    </div>}
    <button
      type="button"
      className="cs-profile-button"
      aria-label={user ? `Account: ${displayName}` : "Open account menu"}
      aria-expanded={open}
      onClick={() => { setOpen((value) => !value); setNotificationsOpen(false); setMessage(""); }}
    >
      {avatar ? <img src={String(avatar)} alt="" /> : <span aria-hidden="true">♙</span>}
      <span className="cs-profile-label">{user ? "Profile" : "Account"}</span>
    </button>
    <button
      type="button"
      className="cs-notification-button"
      aria-label={user ? `Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ""}` : "Sign in to view notifications"}
      aria-expanded={notificationsOpen}
      onClick={() => {
        setNotificationsOpen((value) => !value);
        setOpen(false);
        if (user) void loadNotifications().catch((error: unknown) => setNotificationsError(error instanceof Error ? error.message : "Notifications could not be loaded."));
      }}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none">
        <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M10 21h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      {unreadNotifications > 0 && <span className="cs-notification-count">{unreadNotifications > 99 ? "99+" : unreadNotifications}</span>}
    </button>
    {notificationsOpen && <section className="cs-notification-panel" aria-label="Notifications">
      <header><strong>Notifications</strong><button type="button" aria-label="Close notifications" onClick={() => setNotificationsOpen(false)}>×</button></header>
      {!user ? <p>Sign in to see order updates.</p> : notificationsError ? <p role="alert">{notificationsError}</p> : notifications.length ? (
        <div className="cs-notification-list">{notifications.map((notification) => <button
          type="button"
          key={notification.id}
          className={`cs-notification-item${notification.read_at ? "" : " unread"}`}
          onClick={() => void openCustomerNotification(notification)}
        >
          <strong>{notification.title}</strong>
          <span>{notification.body}</span>
          <small>{new Date(notification.created_at).toLocaleString()}</small>
        </button>)}</div>
      ) : <p>No notifications yet.</p>}
    </section>}
    {open && <div className="cs-account-menu">
      {user ? <>
        <strong>{displayName}</strong>
        {user.email && <small>{user.email}</small>}
        {profileLoading ? <small>Loading customer profile…</small> : customerProfile ? (
          <small>@{customerProfile.username} · {customerProfile.mobile}</small>
        ) : <form className="cs-customer-profile-form" onSubmit={(event) => void saveCustomerProfile(event)}>
          <strong>Complete your customer profile</strong>
          <label htmlFor="customer-username">Unique username</label>
          <input id="customer-username" required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]{3,20}" autoComplete="username" value={profileUsername} onChange={(event) => setProfileUsername(event.target.value)} placeholder="e.g. player_07" />
          <small>3–20 letters, numbers or underscores.</small>
          <label htmlFor="customer-mobile">Mobile number</label>
          <input id="customer-mobile" required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} autoComplete="tel-national" value={profileMobile} onChange={(event) => setProfileMobile(event.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="10-digit mobile number" />
          <button type="submit" disabled={busy}>{busy ? "Saving profile…" : "Save profile"}</button>
        </form>}
        <button type="button" onClick={() => void enableNotifications()} disabled={notificationPermission === "unsupported"}>
          {notificationPermission === "granted" ? "✓ Notifications enabled" : "Enable notifications"}
        </button>
        <button type="button" onClick={requestLocation} disabled={busy}>{busy ? "Getting location…" : "Get directions from my location"}</button>
        {directionsUrl && <a href={directionsUrl} target="_blank" rel="noreferrer">Open directions ↗</a>}
        <button type="button" onClick={() => void signOut()}>Sign out</button>
      </> : <>
        <strong>Your City Sports account</strong>
        <small>Google se sign in karke account setup karein.</small>
        <button type="button" onClick={() => void signInWithGoogle()} disabled={busy}>{busy ? "Opening Google…" : "Continue with Google"}</button>
        <button type="button" onClick={() => void enableNotifications()} disabled={notificationPermission === "unsupported"}>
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
