"use client";

/**
 * A small in-memory cache for GET requests whose data rarely changes during a session (a
 * school's classes, its students, the dashboard's attendance charts). Pages that load the same
 * list share one response instead of each calling the server again, which saves serverless CPU.
 *
 * - Works like `fetch`: callers get a normal Response back.
 * - Only successful GETs are cached, per signed-in user (the token is part of the key).
 * - Two calls for the same URL at the same time share one request.
 * - Any change this tab sends to the API (POST, PUT, PATCH, DELETE through `fetch` or axios) clears the
 *   whole cache straight away, so someone never sees stale data after changing something.
 *   Changes made by other people show up when the entry expires (`ttlMs`).
 */

type Entry = { at: number; status: number; type: string; body: string };

const cache = new Map<string, Entry>();
const inFlight = new Map<string, Promise<Entry>>();
const DEFAULT_TTL = 2 * 60 * 1000;
// Bumped on every clear, so a GET that started before a change can't refill the cache with old data
let generation = 0;

export function clearClientCache() {
  generation += 1;
  cache.clear();
  inFlight.clear();
}

// Watch this tab's own changes once, without altering any request or response
if (typeof window !== "undefined" && !(window as Window & { __kcCacheHook?: boolean }).__kcCacheHook) {
  (window as Window & { __kcCacheHook?: boolean }).__kcCacheHook = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method !== "GET" && method !== "HEAD") clearClientCache();
    return original(input, init);
  };
  // axios sends through XMLHttpRequest, so its changes clear the cache too
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, ...rest: unknown[]) {
    if (method.toUpperCase() !== "GET" && method.toUpperCase() !== "HEAD") clearClientCache();
    return (open as (...args: unknown[]) => void).call(this, method, ...rest);
  } as typeof XMLHttpRequest.prototype.open;
}

const keyFor = (url: string) => `${typeof window !== "undefined" ? localStorage.getItem("token") || "" : ""}|${url}`;
// How long each kind of list may be reused. Classes rarely change. Attendance changes through the day,
// but this tab's own marking clears the cache at once, so 5 minutes only delays other people's marks.
const ttlFor = (url: string) =>
  /^\/api\/(teacher\/classes|teacher\/attendance|staff-attendance)/.test(url) ? 5 * 60 * 1000 : DEFAULT_TTL;
const toResponse = (e: Entry) => new Response(e.body, { status: e.status, headers: { "Content-Type": e.type } });

/** `fetch` for a GET whose response can be reused for `ttlMs` (by default, see `ttlFor`). */
export async function cachedFetch(url: string, init?: RequestInit, ttlMs = ttlFor(url)): Promise<Response> {
  if (typeof window === "undefined" || (init?.method && init.method.toUpperCase() !== "GET")) return fetch(url, init);
  const key = keyFor(url);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return toResponse(hit);

  let pending = inFlight.get(key);
  if (!pending) {
    const started = generation;
    pending = fetch(url, init).then(async (res) => {
      const entry = { at: Date.now(), status: res.status, type: res.headers.get("Content-Type") || "application/json", body: await res.text() };
      if (res.ok && started === generation) cache.set(key, entry);
      return entry;
    });
    inFlight.set(key, pending);
    pending.finally(() => inFlight.get(key) === pending && inFlight.delete(key)).catch(() => {});
  }
  return toResponse(await pending);
}
