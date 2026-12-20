import { revalidatePath, revalidateTag, unstable_cache } from "next/cache";
import { getHeroSlides } from "@/app/server/controllers/heroController";
import { getHomeAbout } from "@/app/server/controllers/homeAboutController";
import { getWhyRayobContent } from "@/app/server/controllers/whyRayobController";
import { getClients } from "@/app/server/controllers/clientController";
import { getTestimonials } from "@/app/server/controllers/testimonialController";
import { getAllGalleries } from "@/app/server/controllers/galleryController";
import { connectDB } from "@/app/server/db/connect";
import Blog from "@/app/server/models/Blog";
import Gallery from "@/app/server/models/Gallery";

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

/*
 * The public blog and gallery pages, the same way: rendered on the server from these cached copies,
 * so visitors' browsers don't call /api/blog or /api/gallery. Any change clears them (see below).
 */
export const BLOG_TAG = "blog";
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a blog post or gallery as plain JSON
type PlainRecord = Record<string, any>;
export const GALLERY_TAG = "gallery";

/** Every post, as GET /api/blog returns them (the pages show the published ones). */
export const getCachedBlogs = unstable_cache(
  async () => {
    await connectDB();
    return plain(await Blog.find().sort({ publishDate: -1 })) as unknown as PlainRecord[];
  },
  ["blogs"],
  { tags: [BLOG_TAG], revalidate: HOUR }
);

/** Active galleries, as GET /api/gallery?status=active&limit=100 returns them (the /gallery page). */
export const getCachedActiveGalleries = unstable_cache(
  async () => {
    await connectDB();
    let status = 200;
    let data: unknown = null;
    const res = {
      status(code: number) {
        status = code;
        return res;
      },
      json(body: unknown) {
        data = body;
        return body;
      },
    };
    await getAllGalleries({ query: { status: "active", page: "1", limit: "100", sortBy: "-createdAt" } }, res);
    if (status !== 200) throw new Error("Couldn't load galleries");
    return plain(data as { galleries?: PlainRecord[] });
  },
  ["galleries-active"],
  { tags: [GALLERY_TAG], revalidate: HOUR }
);

/** One gallery, as GET /api/gallery/:id returns it, but without counting a view (see /api/gallery/:id/view). */
export const getCachedGallery = unstable_cache(
  async (id: string) => {
    if (!/^[a-f\d]{24}$/i.test(id)) return null;
    await connectDB();
    return plain(await Gallery.findById(id)) as unknown as PlainRecord | null;
  },
  ["gallery"],
  { tags: [GALLERY_TAG], revalidate: HOUR }
);

/** Wraps a blog or gallery write handler: when it succeeds, that section's cached pages are dropped. */
export function revalidatesPublic(tag: typeof BLOG_TAG | typeof GALLERY_TAG) {
  return <A extends unknown[]>(handler: (...args: A) => Promise<Response>) =>
    async (...args: A) => {
      const res = await handler(...args);
      if (res.ok) {
        revalidateTag(tag);
        revalidatePath(tag === BLOG_TAG ? "/blog" : "/gallery", "layout");
      }
      return res;
    };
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
