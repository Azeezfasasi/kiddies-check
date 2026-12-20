import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { getHeroSlides } from "@/app/server/controllers/heroController";
import { getHomeAbout } from "@/app/server/controllers/homeAboutController";
import { getWhyRayobContent } from "@/app/server/controllers/whyRayobController";
import { getClients } from "@/app/server/controllers/clientController";
import { getTestimonials } from "@/app/server/controllers/testimonialController";

/**
 * Public homepage content (hero slides, about, why KiddiesCheck, partners, testimonials), read from
 * the server data cache instead of MongoDB on every visit. The homepage is rendered from these and
 * served as a static page that refreshes at most hourly; the public GET routes read them too.
 *
 * An edit in the admin dashboard calls `siteContentChanged()`, which drops the cached copies and the
 * cached pages at once, so changes show straight away rather than after the hour.
 */
export const SITE_CONTENT_TAG = "site-content";
const HOUR = 3600;

// Plain JSON, so the data cache can store it and client components can receive it as props
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const cached = <T,>(key: string, load: () => Promise<T>) =>
  unstable_cache(async () => plain(await load()), [key], { tags: [SITE_CONTENT_TAG], revalidate: HOUR });

// The testimonials and clients controllers report failures in the result instead of throwing.
// Throw here so a failed read is never cached as an empty list.
const unwrap = async <T,>(result: Promise<{ success: boolean; error?: string } & Record<string, unknown>>, key: string) => {
  const r = await result;
  if (!r.success) throw new Error(r.error || `Couldn't load ${key}`);
  return r[key] as T;
};

export const getCachedHeroSlides = cached("hero-slides", getHeroSlides);
export const getCachedHomeAbout = cached("home-about", getHomeAbout);
export const getCachedWhyRayob = cached("why-rayob", getWhyRayobContent);
export const getCachedClients = cached("clients", () => unwrap<unknown[]>(getClients(), "clients"));
export const getCachedTestimonials = cached("testimonials", () => unwrap<unknown[]>(getTestimonials(), "testimonials"));

/** Every homepage section in one pass. A section that fails comes back as null and shows its default. */
export async function getHomepageContent() {
  const safe = <T,>(p: Promise<T>) =>
    p.catch((error) => {
      console.error("Homepage content error:", error);
      return null;
    });
  const [heroSlides, homeAbout, whyRayob, clients, testimonials] = await Promise.all([
    safe(getCachedHeroSlides()),
    safe(getCachedHomeAbout()),
    safe(getCachedWhyRayob()),
    safe(getCachedClients()),
    safe(getCachedTestimonials()),
  ]);
  return { heroSlides, homeAbout, whyRayob, clients, testimonials };
}

/** Call after any change to homepage content so visitors see it straight away. */
export function siteContentChanged() {
  revalidateTag(SITE_CONTENT_TAG);
  revalidatePath("/");
}

/**
 * Wraps an admin write handler: when it succeeds, the cached homepage content is dropped.
 * The handler's response is returned unchanged.
 */
export function revalidatesSiteContent<A extends unknown[]>(handler: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    const res = await handler(...args);
    if (res.ok) siteContentChanged();
    return res;
  };
}
