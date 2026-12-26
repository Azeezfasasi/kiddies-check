/* Kiddies Check: phone notifications (web push), added to the service worker next-pwa builds.
 * Plain promises (no async/await) because this file is compiled for older phones on its own. */

const FALLBACK = { title: "Kiddies Check", body: "You have a new notification. Tap to open.", url: "/dashboard" };

/** Only pages on our own site: a path starting with a single "/". */
function safePath(raw) {
  var s = typeof raw === "string" ? raw.trim() : "";
  if (s.charAt(0) !== "/" || s.charAt(1) === "/" || s.indexOf("\\") !== -1) return FALLBACK.url;
  try {
    var u = new URL(s, self.location.origin);
    return u.origin === self.location.origin ? u.pathname + u.search + u.hash : FALLBACK.url;
  } catch (e) {
    return FALLBACK.url;
  }
}

self.addEventListener("push", function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = {};
  }
  // Every push shows a notification (iPhone cancels subscriptions that receive silent pushes)
  var title = typeof data.title === "string" && data.title ? data.title : FALLBACK.title;
  var options = {
    body: typeof data.body === "string" && data.body ? data.body : FALLBACK.body,
    icon: "/icon-192x192.png?v=2",
    badge: "/icon-maskable-192x192.png?v=2",
    tag: typeof data.tag === "string" && data.tag ? data.tag : "kiddies-check",
    renotify: true,
    data: { url: safePath(data.url), id: typeof data.id === "string" && /^[a-f0-9]{24}$/i.test(data.id) ? data.id : "" },
  };
  var jobs = [self.registration.showNotification(title, options)];
  // An open app refreshes its bell straight away
  jobs.push(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(function (list) {
        list.forEach(function (c) {
          c.postMessage({ type: "kc-push" });
        });
      })
      .catch(function () {})
  );
  // The unread count on the app icon, where the phone supports it
  if (typeof data.badge === "number" && self.navigator && "setAppBadge" in self.navigator) {
    jobs.push((data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(function () {}));
  }
  event.waitUntil(Promise.all(jobs));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  // /open checks the login first (signed out: log in, then this page); the page checks permission again
  var data = event.notification.data || {};
  // n: the bell entry, marked read when it opens
  var target = "/open?to=" + encodeURIComponent(safePath(data.url)) + (data.id ? "&n=" + data.id : "");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (new URL(c.url).origin === self.location.origin && "focus" in c) {
          return c.focus().then(function (w) {
            return w && "navigate" in w ? w.navigate(target) : self.clients.openWindow(target);
          });
        }
      }
      return self.clients.openWindow(target);
    })
  );
});

// The browser replaced the subscription: tell the server, which keeps it with the same person
self.addEventListener("pushsubscriptionchange", function (event) {
  var old = event.oldSubscription;
  if (!old) return;
  var next = event.newSubscription
    ? Promise.resolve(event.newSubscription)
    : self.registration.pushManager.subscribe(old.options);
  event.waitUntil(
    next
      .then(function (sub) {
        return fetch("/api/push/renew", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ oldEndpoint: old.endpoint, subscription: sub.toJSON() }),
        });
      })
      .catch(function () {})
  );
});
