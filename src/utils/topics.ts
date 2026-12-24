/**
 * Topics are shared by assessments and CBT questions. Each belongs to a school and a subject,
 * and can optionally be limited to some classes. Two names are the same topic when they match
 * ignoring capital letters and extra spaces ("Fractions" = " fractions ").
 *
 * No imports, so the browser, the server and the tests can all use it.
 */

/** Same limit as CBT question topics (cleanTopics in server/lib/questionBank.ts). */
export const TOPIC_NAME_MAX = 40;
/** Most topics one assessment can have. */
export const MAX_TOPICS_PER_ASSESSMENT = 8;

/** The name as shown: trimmed, single spaces, at most 40 characters. Empty when nothing is left. */
export function cleanTopicName(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, TOPIC_NAME_MAX)
    .trim();
}

/** What makes two names the same topic: the cleaned name in lower case. */
export function topicKey(raw: unknown): string {
  return cleanTopicName(raw).toLowerCase();
}

/** Names from a list or a "a; b, c" string, cleaned, without repeats (first spelling wins). */
export function splitTopicNames(raw: unknown, max = MAX_TOPICS_PER_ASSESSMENT): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[;,\n]/) : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const name = cleanTopicName(item);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= max) break;
  }
  return out;
}

export const TOPIC_HINT = "Adding a topic helps show what students need support with.";
