import { AUTH_EXPIRED_MESSAGE, classifyMetaError, metaNumber, type ErrorKind } from "../../../../utils/whatsappDelivery";

/**
 * Who actually delivers WhatsApp messages. The app only talks to this interface, so the Cloud API
 * can be swapped (or mocked in tests) without touching the alerts.
 */

export type OutgoingTemplate = {
  to: string; // +234...
  template: { name: string; language: string };
  bodyParams?: string[];
  /** The variable end of a URL button, when the template has one */
  buttonParam?: string | null;
};

/** A normal text message: only allowed within 24 hours of the person messaging us (free replies). */
export type OutgoingText = { to: string; body: string };

export type SendResult =
  | { ok: true; id: string }
  | { ok: false; kind: ErrorKind; code: number | null; message: string; http?: number };

export type ConnectionResult =
  | { ok: true; displayNumber: string; verifiedName: string; quality: string; throughput: string }
  | { ok: false; kind: ErrorKind; code: number | null; message: string };

export interface WhatsAppProvider {
  readonly name: string;
  sendTemplate(msg: OutgoingTemplate): Promise<SendResult>;
  sendText(msg: OutgoingText): Promise<SendResult>;
  checkConnection(): Promise<ConnectionResult>;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;

type CloudOptions = { token: string; phoneNumberId: string; graphVersion: string; fetchImpl?: FetchLike; timeoutMs?: number };

/** Builds the Cloud API request body for a template message. */
export function templateBody(msg: OutgoingTemplate) {
  const components: unknown[] = [];
  if (msg.bodyParams?.length) components.push({ type: "body", parameters: msg.bodyParams.map((text) => ({ type: "text", text })) });
  if (msg.buttonParam) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: msg.buttonParam }] });
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: metaNumber(msg.to),
    type: "template",
    template: { name: msg.template.name, language: { code: msg.template.language }, ...(components.length ? { components } : {}) },
  };
}

/** Builds the Cloud API request body for a text reply (links are not previewed). */
export function textBody(msg: OutgoingText) {
  return { messaging_product: "whatsapp", recipient_type: "individual", to: metaNumber(msg.to), type: "text", text: { preview_url: false, body: msg.body } };
}

type GraphError = { error?: { code?: number; message?: string; error_data?: { details?: string } } };

/** Meta's WhatsApp Cloud API. The token only ever goes into the Authorization header. */
export function createCloudProvider({ token, phoneNumberId, graphVersion, fetchImpl, timeoutMs = 15_000 }: CloudOptions): WhatsAppProvider {
  const doFetch = (fetchImpl || (fetch as unknown as FetchLike)) as FetchLike;
  const base = `https://graph.facebook.com/${graphVersion}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const missing = (): ConnectionResult & SendResult => ({
    ok: false,
    kind: "config",
    code: null,
    message: !token ? "WHATSAPP_ACCESS_TOKEN isn't set on the server." : "WHATSAPP_PHONE_NUMBER_ID isn't set on the server.",
  });

  const fromError = (status: number, body: GraphError) => {
    const code = typeof body?.error?.code === "number" ? body.error.code : null;
    const c = classifyMetaError(code, status);
    // For errors we have no wording of our own for, add Meta's explanation
    const detail = body?.error?.error_data?.details || body?.error?.message;
    const message = /\(code \d+\)/.test(c.message) && detail ? `${c.message} ${detail}` : c.message;
    return { ok: false as const, kind: c.kind, code, message, http: status };
  };

  /** One POST to /messages. Timeouts and dropped connections are "unknown": never resent. */
  async function postMessage(payload: unknown): Promise<SendResult> {
    if (!token || !phoneNumberId) return missing();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await doFetch(`${base}/${phoneNumberId}/messages`, { method: "POST", headers, body: JSON.stringify(payload), signal: ctrl.signal });
    } catch (error) {
      const e = error as { name?: string; cause?: { code?: string } };
      const code = e?.cause?.code || "";
      // Couldn't connect at all: nothing reached Meta, so trying again is safe
      if (["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN", "ENETUNREACH"].includes(code)) {
        return { ok: false, kind: "retryable", code: null, message: "Couldn't reach Meta (network). Will try again." };
      }
      // Timed out or dropped mid-way: Meta may have sent it, so never resend automatically
      return { ok: false, kind: "unknown", code: null, message: e?.name === "AbortError" ? "Meta didn't answer in time. It may or may not have been sent." : "The connection to Meta dropped. It may or may not have been sent." };
    } finally {
      clearTimeout(timer);
    }
    const body = (await res.json().catch(() => null)) as (GraphError & { messages?: { id?: string }[] }) | null;
    const id = body?.messages?.[0]?.id;
    if (res.status >= 200 && res.status < 300 && id) return { ok: true, id };
    if (res.status >= 200 && res.status < 300) return { ok: false, kind: "unknown", code: null, message: "Meta accepted the request but returned no message id.", http: res.status };
    return fromError(res.status, body || {});
  }

  return {
    name: "cloud",
    sendTemplate: (msg) => postMessage(templateBody(msg)),
    sendText: (msg) => postMessage(textBody(msg)),
    async checkConnection() {
      if (!token || !phoneNumberId) return missing();
      try {
        const res = await doFetch(`${base}/${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating,throughput`, { method: "GET", headers });
        const body = (await res.json().catch(() => ({}))) as GraphError & { display_phone_number?: string; verified_name?: string; quality_rating?: string; throughput?: { level?: string } };
        if (res.status >= 200 && res.status < 300) {
          return { ok: true, displayNumber: body.display_phone_number || "", verifiedName: body.verified_name || "", quality: body.quality_rating || "", throughput: body.throughput?.level || "" };
        }
        const r = fromError(res.status, body);
        return { ok: false, kind: r.kind, code: r.code, message: r.kind === "auth" ? AUTH_EXPIRED_MESSAGE : r.message };
      } catch {
        return { ok: false, kind: "retryable", code: null, message: "Couldn't reach Meta to check the connection." };
      }
    },
  };
}

/** Records messages instead of sending them. Used by tests and WHATSAPP_PROVIDER=mock. */
export function createMockProvider(
  script: (msg: OutgoingTemplate, n: number) => SendResult = (_m, n) => ({ ok: true, id: `wamid.MOCK${Date.now()}${n}` }),
  textScript: (msg: OutgoingText, n: number) => SendResult = (_m, n) => ({ ok: true, id: `wamid.MOCKTXT${Date.now()}${n}` })
) {
  const sent: OutgoingTemplate[] = [];
  const texts: OutgoingText[] = [];
  const provider: WhatsAppProvider & { sent: OutgoingTemplate[]; texts: OutgoingText[] } = {
    name: "mock",
    sent,
    texts,
    async sendTemplate(msg) {
      sent.push(msg);
      return script(msg, sent.length);
    },
    async sendText(msg) {
      texts.push(msg);
      return textScript(msg, texts.length);
    },
    async checkConnection() {
      return { ok: true, displayNumber: "+1 555 000 0000 (mock)", verifiedName: "Mock", quality: "GREEN", throughput: "STANDARD" };
    },
  };
  return provider;
}
