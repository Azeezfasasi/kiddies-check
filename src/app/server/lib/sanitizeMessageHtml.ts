import sanitizeHtml from "sanitize-html";

/**
 * Cleans rich text from the TipTap editor before it is stored, shown in inboxes or emailed.
 * Keeps the formatting the editor produces (headings, lists, links, images, quotes) and removes
 * everything else: scripts, event handlers, styles, iframes and non-http(s) links.
 */
export function sanitizeMessageHtml(html: unknown): string {
  return sanitizeHtml(String(html ?? ""), {
    allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "strike", "h2", "h3", "ul", "ol", "li", "blockquote", "a", "img", "hr", "code", "pre"],
    allowedAttributes: {
      a: ["href", "target", "rel"],
      img: ["src", "alt", "title"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["https"] },
    transformTags: {
      // Links open in a new tab without giving the page access to the inbox
      a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer" }),
    },
  }).trim();
}

/** Plain-text version (previews, length checks). */
export function htmlToText(html: string): string {
  // Keep a space where paragraphs, headings, list items and line breaks end, so words don't run together
  const spaced = String(html ?? "").replace(/<\/(p|h[1-6]|li|blockquote|div|pre)>|<br\s*\/?>/gi, " ");
  return sanitizeHtml(spaced, { allowedTags: [], allowedAttributes: {} }).replace(/\s+/g, " ").trim();
}
