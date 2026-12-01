import * as webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

export type BrowserPushSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

export type StoredPushSubscription = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

export function parseBrowserPushSubscription(value: unknown): BrowserPushSubscription | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as { endpoint?: unknown; keys?: unknown };
  if (typeof candidate.endpoint !== "string" || candidate.endpoint.length > 4096) return null;
  try {
    if (new URL(candidate.endpoint).protocol !== "https:") return null;
  } catch {
    return null;
  }
  if (!candidate.keys || typeof candidate.keys !== "object" || Array.isArray(candidate.keys)) return null;
  const keys = candidate.keys as { p256dh?: unknown; auth?: unknown };
  if (typeof keys.p256dh !== "string" || keys.p256dh.length > 256
    || typeof keys.auth !== "string" || keys.auth.length > 256
    || !keys.p256dh || !keys.auth) return null;
  return { endpoint: candidate.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

export async function sendWebPushNotifications(
  client: SupabaseClient,
  subscriptions: StoredPushSubscription[],
  payload: { title: string; body: string; url: string; tag: string },
) {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return { configured: false, sent: 0, failed: 0 };
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const results = await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, JSON.stringify(payload));
      return { id: subscription.id, sent: true, expired: false };
    } catch (error) {
      const statusCode = error && typeof error === "object" && "statusCode" in error
        ? Number(error.statusCode) : undefined;
      if (statusCode === 404 || statusCode === 410) {
        const { error: deleteError } = await client.from("web_push_subscriptions").delete().eq("id", subscription.id);
        if (deleteError) console.error("Could not remove expired push subscription.", deleteError);
        return { id: subscription.id, sent: false, expired: true };
      }
      console.error("Web Push delivery failed.", { subscriptionId: subscription.id, error });
      return { id: subscription.id, sent: false, expired: false };
    }
  }));
  return {
    configured: true,
    sent: results.filter((result) => result.sent).length,
    failed: results.filter((result) => !result.sent && !result.expired).length,
  };
}
