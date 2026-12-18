// The service worker: it runs in the background, even when the website is closed.
// It shows notifications when the server sends a push, and handles taps on them.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// ---- a push arrived: show it ----
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "DueNow", body: event.data ? event.data.text() : "" };
  }

  const urgency = data.urgency || 3;
  const maxButtons = (self.Notification && Notification.maxActions) || 2;
  const actions = (data.actions || []).slice(0, maxButtons).map((a) => ({ action: a.action, title: a.title }));

  event.waitUntil(
    self.registration.showNotification(data.title || "DueNow", {
      body: data.body || "",
      icon: "/icon.svg",
      badge: "/icon.svg",
      tag: data.tag || undefined, // same tag = replaces the older notification
      renotify: Boolean(data.tag),
      requireInteraction: urgency >= 5, // critical ones stay on screen until you act
      silent: urgency <= 2,
      vibrate: urgency >= 5 ? [300, 100, 300, 100, 300] : urgency >= 4 ? [200, 100, 200] : [100],
      actions,
      data: { url: data.url || "/", actions: data.actions || [] },
    })
  );
});

// ---- a notification (or one of its buttons) was tapped ----
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const button = (data.actions || []).find((a) => a.action === event.action);

  event.waitUntil(button ? runButton(button, data) : openPage(data.url || "/"));
});

// Done / Later / Pending: tell the server straight away, without opening anything.
async function runButton(button, data) {
  try {
    const res = await fetch(button.url + "&j=1", { method: "POST" });
    const result = await res.json();
    await self.registration.showNotification(result.heading || "Updated", {
      body: result.detail || "",
      icon: "/icon.svg",
      tag: "result",
      silent: true,
    });
  } catch {
    // No connection: open the page instead so nothing is lost.
    await openPage(data.url || "/");
  }
}

async function openPage(url) {
  const target = new URL(url, self.location.origin).href;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const w of windows) {
    if ("focus" in w) {
      await w.focus();
      if ("navigate" in w) return w.navigate(target);
      return;
    }
  }
  return self.clients.openWindow(target);
}
