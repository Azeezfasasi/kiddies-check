/**
 * Per-student question and option order for CBT exams. The order comes from a seed stored on
 * the attempt, so a student who reloads sees the same order. Answers are saved by question and
 * option id, so marking doesn't depend on the order shown.
 */

/** Small seeded random number generator (mulberry32). */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Options like "All of the above" or "None of these" only make sense in their place. */
const PINNED = /\b(all|none|both|neither)\b.*\b(above|below|these|of them|options)\b/i;

export const newShuffleSeed = () => Math.floor(Math.random() * 2 ** 31) + 1;

type Option = { text?: string };
type Question = { type?: string; options?: Option[] };

/**
 * Objective questions come first (Section A) and theory questions after them (Section B);
 * the order is mixed within each section.
 */
export function arrangeForStudent<Q extends Question>(questions: Q[], shuffle: { seed?: number | null; questions?: boolean; options?: boolean } | null | undefined): Q[] {
  const objective = questions.filter((q) => q.type !== "theory");
  const theory = questions.filter((q) => q.type === "theory");
  const sections = theory.length && objective.length ? [...objective, ...theory] : questions;
  if (!shuffle?.seed || (!shuffle.questions && !shuffle.options)) return sections;
  const rand = seeded(shuffle.seed);
  const ordered = shuffle.questions ? [...shuffled(objective, rand), ...shuffled(theory, rand)] : sections;
  if (!shuffle.options) return ordered;
  return ordered.map((q) => {
    const options = q.options ?? [];
    // True / false keeps its usual order; options that refer to the others stay where they are
    if (q.type === "true-false" || options.length < 3) return q;
    const movable = options.map((o, i) => (PINNED.test(o.text ?? "") ? -1 : i)).filter((i) => i >= 0);
    if (movable.length < 2) return q;
    const mixed = shuffled(movable, rand);
    const next = [...options];
    movable.forEach((slot, k) => (next[slot] = options[mixed[k]]));
    return { ...q, options: next };
  });
}
