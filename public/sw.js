self.addEventListener("fetch", (event) => {
  if (event.request.method === "GET" && new URL(event.request.url).origin === self.location.origin) {
    event.respondWith(fetch(event.request));
  }
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (error) {
    console.error("Could not read the push notification payload.", error);
  }
  const title = typeof payload.title === "string" ? payload.title : "City Sports";
  const body = typeof payload.body === "string" ? payload.body : "You have an update from City Sports.";
  const url = typeof payload.url === "string" && payload.url.startsWith("/") ? payload.url : "/";
  const tag = typeof payload.tag === "string" ? payload.tag : "city-sports-update";
  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag,
    data: { url },
    icon: "/icon-192.png",
    badge: "/icon-192.png",
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data && typeof event.notification.data.url === "string"
    ? event.notification.data.url
    : "/";
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    const existing = clients.find((client) => client.url === target && "focus" in client);
    if (existing && "focus" in existing) return existing.focus();
    return self.clients.openWindow(target);
  }));
});
