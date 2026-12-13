"use client";

import { useEffect, useState } from "react";

export const TERM_OPTIONS = ["First Term", "Second Term", "Third Term"];
const TERM_LABEL: Record<string, string> = { first: "First Term", second: "Second Term", third: "Third Term" };

/** "2026/2027" for the school year a date falls in (from September). */
const sessionOf = (d: Date) => {
  const y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}/${y + 1}`;
};

/**
 * Sessions and the current term from the academic calendar, for the term and session
 * dropdowns. Without a calendar it falls back to last, this and next school year.
 */
export function useAcademicTerms() {
  const [sessions, setSessions] = useState<string[]>([]);
  const [current, setCurrent] = useState<{ term: string; session: string } | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let live = true;
    const token = localStorage.getItem("token");
    fetch("/api/admin/academic-calendar", { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!live) return;
        const terms: { session: string; term: string; isCurrent?: boolean }[] = d?.success && Array.isArray(d.terms) ? d.terms : [];
        const list = [...new Set(terms.map((t) => t.session).filter(Boolean))].sort().reverse();
        const now = sessionOf(new Date());
        const [a] = now.split("/").map(Number);
        setSessions(list.length ? list : [`${a + 1}/${a + 2}`, now, `${a - 1}/${a}`]);
        const cur = terms.find((t) => t.isCurrent);
        setCurrent(cur ? { term: TERM_LABEL[cur.term] || "First Term", session: cur.session } : null);
      })
      .catch(() => {})
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, []);

  return { sessions, current, loaded };
}
