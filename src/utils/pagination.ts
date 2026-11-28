/**
 * Page numbers to show in a pager: the first and last page, the current page and its
 * neighbours, with "…" for the gaps. Keeps the pager short however many pages there are.
 *   pageNumbers(1, 27)  -> [1, 2, "…", 27]
 *   pageNumbers(10, 27) -> [1, "…", 9, 10, 11, "…", 27]
 */
export function pageNumbers(current: number, total: number, siblings = 1): (number | "…")[] {
  if (total <= 5 + siblings * 2) return Array.from({ length: total }, (_, i) => i + 1);
  const start = Math.max(2, current - siblings);
  const end = Math.min(total - 1, current + siblings);
  const pages: (number | "…")[] = [1];
  if (start > 2) pages.push("…");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("…");
  pages.push(total);
  return pages;
}
