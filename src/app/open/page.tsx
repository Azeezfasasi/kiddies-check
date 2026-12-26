"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeLink } from "@/utils/push";

/**
 * Where a notification tap lands: signed in, straight to the page; signed out, log in first and
 * then that page. Only pages on this site. The page itself checks what the person may see.
 */
function Open() {
  const router = useRouter();
  const params = useSearchParams();
  useEffect(() => {
    const to = safeLink(params.get("to"));
    const signedIn = !!localStorage.getItem("token");
    router.replace(signedIn ? to : `/login?next=${encodeURIComponent(to)}`);
  }, [params, router]);
  return <p className="p-8 text-center text-sm text-slate-500">Opening…</p>;
}

export default function OpenPage() {
  return (
    <Suspense fallback={<p className="p-8 text-center text-sm text-slate-500">Opening…</p>}>
      <Open />
    </Suspense>
  );
}
