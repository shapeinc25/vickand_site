import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { Resend } from "resend";

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const EXPIRY_MS = 24 * 60 * 60 * 1000;
const SEND_WINDOW_MS = 6 * 60 * 60 * 1000;
const LINK_PREFIX = "confirm-release=";
const emails = {
  en: [
    "Confirm your Vickand release subscription",
    "Confirm your address to receive news about new Vickand apps and games. The link expires in 24 hours. If you did not request this, you can ignore this email.",
  ],
  ru: [
    "Подтвердите подписку на релизы Vickand",
    "Подтвердите адрес, чтобы получать новости о новых приложениях и играх Vickand. Ссылка действует 24 часа. Если вы не запрашивали подписку, просто проигнорируйте письмо.",
  ],
  uk: [
    "Підтвердьте підписку на релізи Vickand",
    "Підтвердьте адресу, щоб отримувати новини про нові застосунки й ігри Vickand. Посилання діє 24 години. Якщо ви не запитували підписку, просто проігноруйте лист.",
  ],
};

function signupKey(env) {
  const secret = env.RELEASE_SIGNUP_SECRET || "";
  return /^[a-f0-9]{64}$/i.test(secret) ? Buffer.from(secret, "hex") : null;
}

function encodeLink(key, payload) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function decodeLink(key, token, now) {
  if (typeof token !== "string" || token.length > 1200 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  try {
    const bytes = Buffer.from(token, "base64url");
    const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(12, 28));
    const payload = JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8"));
    if (
      typeof payload.email !== "string" ||
      !EMAIL.test(payload.email) ||
      payload.email.length > 254 ||
      !Number.isFinite(payload.issuedAt) ||
      payload.issuedAt > now ||
      now - payload.issuedAt >= EXPIRY_MS ||
      typeof payload.version !== "string"
    )
      return null;
    return payload;
  } catch {
    return null;
  }
}

export async function sendReleaseConfirmation({ email, locale, version, env, client, now = Date.now() }) {
  const key = signupKey(env);
  if (!key || !env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL) return false;
  const address = email.toLowerCase();
  const fingerprint = createHmac("sha256", key)
    .update("release-email\n" + address)
    .digest("hex");
  const bucket = Math.floor(now / SEND_WINDOW_MS);
  const token = encodeLink(key, { email: address, locale, version, issuedAt: now });
  const route = locale === "en" ? "/email-preferences/" : `/${locale}/email-preferences/`;
  const url = new URL(route, env.SITE_URL || "https://vickand.com/");
  url.hash = LINK_PREFIX + token;
  const [subject, intro] = emails[locale];
  const sent = await client(env.RESEND_API_KEY).emails.send(
    {
      from: env.RESEND_FROM_EMAIL,
      to: [address],
      subject,
      text: `${intro}\n\n${url.href}`,
      tags: [
        { name: "source", value: "website-release-confirmation" },
        { name: "language", value: locale },
        { name: "consent_version", value: version },
      ],
    },
    { idempotencyKey: `release-confirmation/${fingerprint}/${bucket}` },
  );
  // The first send already supplied a valid link. Do not send a second email on a retry.
  return Boolean(sent.data?.id) || sent.error?.name === "invalid_idempotent_request";
}

const json = (body, status = 200, ttl = null) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...(ttl ? { "Vercel-CDN-Cache-Control": `public, s-maxage=${ttl}` } : {}),
      "X-Content-Type-Options": "nosniff",
    },
  });

async function countActive(contacts, segmentId) {
  const ids = new Set();
  let after;
  do {
    const { data, error } = await contacts.list({ segmentId, limit: 100, after });
    if (error || !Array.isArray(data?.data)) throw new Error("Subscriber list unavailable");
    for (const contact of data.data) {
      if (contact.unsubscribed === false) ids.add(contact.id);
    }
    if (!data.has_more) break;
    const next = data.data.at(-1)?.id;
    if (!next || next === after) throw new Error("Subscriber pagination stalled");
    after = next;
  } while (after);
  return ids.size;
}

async function confirm(contacts, segmentId, email) {
  let existing = await contacts.get({ email });
  if (existing.error?.statusCode === 404) {
    const created = await contacts.create({ email, unsubscribed: false, segments: [{ id: segmentId }] });
    if (created.data?.id) return "confirmed";
    // Another click can create the contact first. Re-read its consent state.
    if (created.error?.statusCode !== 409 && created.error?.statusCode !== 422)
      throw new Error("Subscriber could not be saved");
    existing = await contacts.get({ email });
  }
  if (existing.error || !existing.data?.id) throw new Error("Subscriber unavailable");
  if (existing.data.unsubscribed) return "withdrawn";
  const options = { id: existing.data.id, segmentId };
  const added = await contacts.segments.add(options);
  if (added.error && added.error.statusCode !== 409) throw new Error("Segment membership unavailable");
  return "confirmed";
}

export function createReleaseSubscriptionHandler({
  env = process.env,
  client = (key) => new Resend(key),
  now = Date.now,
} = {}) {
  return async function handle(request) {
    if (!["GET", "POST"].includes(request.method)) return json({ error: "method" }, 405);
    const { RESEND_RECEIVING_API_KEY: key, RESEND_RELEASE_SEGMENT_ID: segmentId } = env;
    if (!key || !segmentId) return json({ error: "unavailable" }, 503);
    const { contacts } = client(key);
    try {
      if (request.method === "GET") {
        if (new URL(request.url).search) return json({ error: "invalid" }, 400);
        return json({ count: await countActive(contacts, segmentId) }, 200, 60);
      }
      const origin = request.headers.get("origin");
      const siteOrigin = new URL(env.SITE_URL || "https://vickand.com/").origin;
      if (origin && ![siteOrigin, new URL(request.url).origin].includes(origin)) return json({ error: "invalid" }, 403);
      if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
        return json({ error: "invalid" }, 415);
      const secret = signupKey(env);
      if (!secret) return json({ error: "unavailable" }, 503);
      if (Number(request.headers.get("content-length")) > 2048) return json({ error: "invalid" }, 413);
      let token;
      try {
        const body = await request.text();
        if (Buffer.byteLength(body) > 2048) return json({ error: "invalid" }, 413);
        token = JSON.parse(body)?.token;
      } catch {
        return json({ error: "invalid" }, 400);
      }
      const payload = decodeLink(secret, token, now());
      if (!payload) return json({ error: "invalid" }, 400);
      return json({ status: await confirm(contacts, segmentId, payload.email) });
    } catch {
      return json({ error: "unavailable" }, 503);
    }
  };
}
