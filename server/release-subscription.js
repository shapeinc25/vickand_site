import { setTimeout as delay } from "node:timers/promises";
import { Resend } from "resend";
import site from "../src/data/site.json" with { type: "json" };

const welcomeCopy = {
  en: {
    subject: "Thanks for subscribing to Vickand",
    hello: "Thanks for subscribing!",
    news: "We’ll email you when we release a new app or game.",
    signoff: "The Vickand team",
    footer: "You can unsubscribe at any time.",
    unsubscribe: "Unsubscribe",
    privacy: "Privacy policy",
  },
  ru: {
    subject: "Спасибо за подписку на новости Vickand",
    hello: "Спасибо за подписку!",
    news: "Напишем вам, когда выпустим новое приложение или игру.",
    signoff: "Команда Vickand",
    footer: "Вы можете отписаться в любое время.",
    unsubscribe: "Отписаться",
    privacy: "Политика конфиденциальности",
  },
  uk: {
    subject: "Дякуємо за підписку на новини Vickand",
    hello: "Дякуємо за підписку!",
    news: "Напишемо вам, коли випустимо новий застосунок або гру.",
    signoff: "Команда Vickand",
    footer: "Ви можете відписатися будь-коли.",
    unsubscribe: "Відписатися",
    privacy: "Політика конфіденційності",
  },
};

export async function verifyFormChallenge(token, env, verifyFetch = fetch, expectedAction) {
  if (typeof token !== "string" || !token || token.length > 2048) return false;
  const response = await verifyFetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }),
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new Error("Turnstile verification unavailable");
  const result = await response.json();
  return (
    result.success === true &&
    result.action === expectedAction &&
    result.hostname === new URL(env.SITE_URL || site.origin).hostname
  );
}

export function verifyReleaseChallenge(token, env, verifyFetch = fetch) {
  return verifyFormChallenge(token, env, verifyFetch, "release_subscribe");
}

async function countActive(contacts, segmentId, newContactId) {
  const ids = new Set(newContactId ? [newContactId] : []);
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

async function joinSegment(contacts, segmentId, email) {
  let existing = await contacts.get({ email });
  if (existing.error?.statusCode === 404) {
    const created = await contacts.create({ email, unsubscribed: false, segments: [{ id: segmentId }] });
    if (created.data?.id) return { id: created.data.id, joined: true };
    if (![409, 422].includes(created.error?.statusCode)) throw new Error("Subscriber could not be saved");
    existing = await contacts.get({ email });
  }
  if (existing.error || !existing.data?.id) throw new Error("Subscriber unavailable");
  if (existing.data.unsubscribed) return null;
  const contactId = existing.data.id;
  let after;
  do {
    const { data, error } = await contacts.segments.list({ contactId, limit: 100, after });
    if (error || !Array.isArray(data?.data)) throw new Error("Subscriber segments unavailable");
    if (data.data.some(({ id }) => id === segmentId)) return { id: contactId, joined: false };
    if (!data.has_more) break;
    const next = data.data.at(-1)?.id;
    if (!next || next === after) throw new Error("Subscriber segment pagination stalled");
    after = next;
  } while (after);
  const added = await contacts.segments.add({ contactId, segmentId });
  if (added.error?.statusCode === 409) return { id: contactId, joined: false };
  if (added.error || !added.data?.id) throw new Error("Segment membership unavailable");
  return { id: contactId, joined: true };
}

async function sendWelcome({ env, client, email, locale, version, id }) {
  const copy = welcomeCopy[locale];
  const base = env.SITE_URL || site.origin;
  const prefix = locale === "en" ? "" : `/${locale}`;
  const preferences = new URL(`${prefix}/email-preferences/`, base).href;
  const privacy = new URL(`${prefix}/privacy/`, base).href;
  const icon = new URL("/icon-192.png", base).href;
  const message = {
    from: env.RESEND_FROM_EMAIL,
    to: [email],
    replyTo: site.publisher.email,
    subject: copy.subject,
    text: `${copy.hello}\n\n${copy.news}\n\n${copy.signoff}\n\n${copy.footer}\n${copy.unsubscribe}: ${preferences}\n${copy.privacy}: ${privacy}`,
    html: `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${copy.subject}</title></head>
<body><p><strong>${copy.hello}</strong></p><p>${copy.news}</p>
<p><img src="${icon}" width="32" height="32" alt="" style="vertical-align:middle;margin-right:4px;">${copy.signoff}</p>
<p>${copy.footer}<br><a href="${preferences}">${copy.unsubscribe}</a> · <a href="${privacy}">${copy.privacy}</a></p></body></html>`,
    tags: [
      { name: "source", value: "website-release-welcome" },
      { name: "language", value: locale },
      { name: "consent_version", value: version },
    ],
  };
  const sender = client(env.RESEND_API_KEY).emails;
  const options = { idempotencyKey: `release-welcome/${id}` };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await delay(1100);
    const sent = await sender.send(message, options).catch(() => null);
    if (sent?.data?.id || sent?.error?.name === "invalid_idempotent_request") return;
    if (sent?.error?.statusCode && sent.error.statusCode < 500 && sent.error.statusCode !== 429) break;
  }
  throw new Error("Welcome email was not accepted");
}

export async function subscribeToReleases({ email, locale, version, env, client, logger }) {
  const segmentId = env.RESEND_RELEASE_SEGMENT_ID;
  const { contacts } = client(env.RESEND_RECEIVING_API_KEY);
  const address = email.toLowerCase();
  const subscription = await joinSegment(contacts, segmentId, address);
  if (!subscription) return { status: "withdrawn" };

  const [count, emailDelivery] = await Promise.allSettled([
    countActive(contacts, segmentId, subscription.joined ? subscription.id : undefined),
    subscription.joined ? sendWelcome({ env, client, email: address, locale, version, id: subscription.id }) : null,
  ]);
  if (count.status === "rejected") logger.error("Release subscriber count could not be refreshed");
  if (emailDelivery.status === "rejected") logger.error("Release welcome email could not be sent");
  return {
    status: "subscribed",
    count: count.status === "fulfilled" ? count.value : null,
    added: subscription.joined,
  };
}

const json = (body, status = 200, cache = false) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...(cache ? { "Vercel-CDN-Cache-Control": "public, s-maxage=60" } : {}),
      "X-Content-Type-Options": "nosniff",
    },
  });

export function createReleaseSubscriptionHandler({ env = process.env, client = (key) => new Resend(key) } = {}) {
  return async function handle(request) {
    if (request.method !== "GET") return json({ error: "method" }, 405);
    if (new URL(request.url).search) return json({ error: "invalid" }, 400);
    const { RESEND_RECEIVING_API_KEY: key, RESEND_RELEASE_SEGMENT_ID: segmentId } = env;
    if (!key || !segmentId) return json({ error: "unavailable" }, 503);
    try {
      return json({ count: await countActive(client(key).contacts, segmentId) }, 200, true);
    } catch {
      return json({ error: "unavailable" }, 503);
    }
  };
}
