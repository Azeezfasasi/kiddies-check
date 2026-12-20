"use client";

import Image from "next/image";

// Partners come from the server with the page (see app/page.tsx)
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- saved CMS content, shape set by the admin editor
export default function ClientsLogoSlider({ clients }: { clients?: any[] | null }) {
  const partners = [...(clients || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  if (partners.length === 0) return null;

  // The list is rendered twice and slid by half its width, so the loop is seamless
  const loop = [...partners, ...partners];

  return (
    <section className="bg-white py-14 sm:py-16" aria-label="Our partners">
      <p className="text-center text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
        Proudly supported by our partners
      </p>
      <div
        className="group relative mt-8 overflow-hidden"
        style={{
          maskImage: 'linear-gradient(to right, transparent, black 10%, black 90%, transparent)',
          WebkitMaskImage: 'linear-gradient(to right, transparent, black 10%, black 90%, transparent)',
        }}
      >
        <ul className="flex w-max gap-6 motion-safe:animate-kc-marquee group-hover:[animation-play-state:paused] sm:gap-10">
          {loop.map((partner, i) => (
            <li
              key={`${partner._id || partner.name}-${i}`}
              aria-hidden={i >= partners.length ? true : undefined}
              className="flex h-20 w-36 shrink-0 items-center justify-center rounded-2xl bg-kc-cream/70 px-5 sm:h-24 sm:w-44"
            >
              <Image
                src={partner.logo}
                alt={i >= partners.length ? "" : partner.name}
                width={140}
                height={70}
                unoptimized
                className="max-h-[70%] w-auto max-w-full object-contain opacity-70 grayscale transition duration-300 hover:opacity-100 hover:grayscale-0"
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
