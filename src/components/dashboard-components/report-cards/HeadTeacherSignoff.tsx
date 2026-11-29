"use client";

import { formatSignoffDate, type ReportCardSignoff } from "@/utils/reportCardSignoff";

/**
 * The head teacher's printed sign-off: signature over the school stamp, name, title and date.
 * Images load with crossOrigin so they're kept when the card is turned into a PDF.
 */
export function SignatureBlock({ signoff }: { signoff: ReportCardSignoff }) {
  const date = formatSignoffDate(signoff.signedDate || new Date().toISOString().slice(0, 10));
  return (
    <div className="relative w-[300px] text-center font-normal">
      <div className="relative flex h-[72px] items-end justify-center">
        {signoff.stampUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={signoff.stampUrl}
            alt="School stamp"
            crossOrigin="anonymous"
            className="pointer-events-none absolute right-0 top-[-14px] h-[96px] w-[96px] -rotate-6 object-contain opacity-80"
          />
        )}
        {signoff.signatureUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={signoff.signatureUrl} alt={`Signature of ${signoff.name}`} crossOrigin="anonymous" className="relative max-h-[64px] max-w-[220px] object-contain" />
        )}
      </div>
      <div className="mt-1 border-t border-black pt-1">
        <p className="text-[13px] font-bold leading-tight">{signoff.name}</p>
        <p className="text-[12px] leading-tight">{signoff.title}</p>
        <p className="text-[12px] leading-tight">Date: {date}</p>
      </div>
    </div>
  );
}

/** "Please return this card to the school on Monday, 12 January 2027, when next term begins." */
export function ReturnNote({ signoff }: { signoff: ReportCardSignoff }) {
  if (!signoff.nextTermBegins) return null;
  return (
    <p className="text-[12px] font-medium italic">
      Please return this card to the school on <span className="font-bold not-italic">{formatSignoffDate(signoff.nextTermBegins, true)}</span>, when next term
      begins.
    </p>
  );
}

/** "Head Teacher's" / "Principal's" … for the comments heading. */
export const possessive = (title: string) => `${title || "Head Teacher"}${/s$/i.test(title) ? "'" : "'s"}`;
