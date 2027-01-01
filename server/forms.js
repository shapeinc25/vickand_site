import { createHash } from "node:crypto";
import { Resend } from "resend";
import { subscribeToReleases, verifyReleaseChallenge, verifyFormChallenge } from "./release-subscription.js";
import legal from "../src/data/legal.json" with { type: "json" };

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const SUPPORT_ISSUES = new Set(["Bug report", "Feedback", "Other", "Email preferences", "Privacy request"]);
const LOCALES = new Set(["en", "ru", "uk"]);
const ADS_CONSENT_VERSION = "2026-12-24-v1";
const ADS_CONSENT_MAX_AGE = 180 * 24 * 60 * 60 * 1000;
function advertisingConsentHeader(value) {
  if (
    !value ||
    value.version !== ADS_CONSENT_VERSION ||
    !LOCALES.has(value.locale) ||
    typeof value.consentedAt !== "string"
  )
    return null;
  const timestamp = Date.parse(value.consentedAt);
  const now = Date.now();
  if (!Number.isFinite(timestamp) || timestamp > now + 5 * 60_000 || timestamp < now - ADS_CONSENT_MAX_AGE) return null;
  // ISO serialization and fixed version/language prevent header injection.
  return `allow; version=${ADS_CONSENT_VERSION}; language=${value.locale}; selected=${new Date(timestamp).toISOString()}`;
}
const HELP = new Set([
  "UX Audit & Usability",
  "User Flows & Onboarding",
  "UI Design",
  "Game UX",
  "Design System",
  "Branding & Brand Guidelines",
  "Marketing Materials",
  "Not sure yet",
]);
const json = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
const escape = (value) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );

export function createFormsHandler({
  env = process.env,
  client = (key) => new Resend(key),
  logger = console,
  verifyFetch = fetch,
} = {}) {
  return async function handle(request) {
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    const origin = request.headers.get("origin");
    const allowed = new Set([new URL(request.url).origin, new URL(env.SITE_URL || "https://vickand.com/").origin]);
    if (origin && !allowed.has(origin)) return json({ error: "This form must be sent from our website." }, 403);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return json({ error: "Send the form as JSON." }, 415);
    }
    if (Number(request.headers.get("content-length")) > 16384) return json({ error: "Your message is too long." }, 413);
    let body;
    try {
      const raw = await request.text();
      if (Buffer.byteLength(raw) > 16384) return json({ error: "Your message is too long." }, 413);
      body = JSON.parse(raw);
    } catch {
      return json({ error: "The form could not be read. Please try again." }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid form." }, 400);
    if (typeof body.website === "string" && body.website.trim()) return json({ ok: true });
    const field = (key, max) =>
      typeof body[key] === "string" && body[key].trim().length <= max ? body[key].trim() : "";
    const kind = field("kind", 20);
    const email = field("email", 254);
    if (!EMAIL.test(email)) return json({ error: "Enter a valid email address." }, 400);
    const requestId = request.headers.get("idempotency-key") || "";
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(requestId))
      return json({ error: "Please refresh the page and try again." }, 400);
    let variables, templateId;
    if (kind === "support") {
      const name = field("name", 120),
        issue = field("issue", 80),
        details = field("details", 1800);
      if (!SUPPORT_ISSUES.has(issue)) return json({ error: "Choose an issue." }, 400);
      if ((body.name && !name) || /[\r\n]/.test(name) || (body.details && !details))
        return json({ error: "Please check the name and details." }, 400);
      variables = {
        NAME: name || "Not provided",
        SENDER_EMAIL: email,
        HELP: `Support: ${issue}`,
        LINK: new URL("/support/", env.SITE_URL || "https://vickand.com").href,
        MESSAGE: details || "Not provided",
      };
      templateId = env.RESEND_SUPPORT_TEMPLATE_ID || env.RESEND_CONTACT_TEMPLATE_ID;
    } else if (kind === "contact") {
      const name = field("name", 120),
        help = field("help", 80);
      const link = field("link", 1000),
        message = field("message", 1800);
      if (!name || /[\r\n]/.test(name) || !HELP.has(help))
        return json({ error: "Enter your name and choose what you need help with." }, 400);
      if (message.length < 100) return json({ error: "Describe your project in 100 to 1800 characters." }, 400);
      if (body.link !== undefined && (typeof body.link !== "string" || body.link.trim().length > 1000))
        return json({ error: "Please shorten your product link." }, 400);
      if (link) {
        try {
          if (!["http:", "https:"].includes(new URL(link).protocol)) throw new Error();
        } catch {
          return json({ error: "Use a complete http:// or https:// product link." }, 400);
        }
      }
      variables = {
        NAME: name,
        SENDER_EMAIL: email,
        HELP: help,
        LINK: link || "Not provided",
        MESSAGE: message,
      };
      templateId = env.RESEND_CONTACT_TEMPLATE_ID;
    } else if (kind === "waitlist") {
      if (
        body.launchConsent !== true ||
        body.consentVersion !== legal.releaseConsentVersion ||
        !LOCALES.has(body.locale)
      )
        return json({ error: "Please explicitly request release news using the current form." }, 400);
      if (
        !env.TURNSTILE_SECRET ||
        !env.RESEND_RELEASE_SEGMENT_ID ||
        !env.RESEND_RECEIVING_API_KEY ||
        !env.RESEND_API_KEY ||
        !env.RESEND_FROM_EMAIL
      )
        return json({ error: "unavailable" }, 503);
      try {
        if (!(await verifyReleaseChallenge(body.turnstileToken, env, verifyFetch)))
          return json({ error: "challenge" }, 403);
        const result = await subscribeToReleases({
          email,
          locale: body.locale,
          version: body.consentVersion,
          env,
          client,
          logger,
        });
        if (result.status === "withdrawn") return json({ error: "opted-out" }, 409);
        return json({ ok: true, count: result.count, added: result.added });
      } catch {
        logger.error("Release signup service could not be reached");
        return json({ error: "unavailable" }, 503);
      }
    } else return json({ error: "Unknown form." }, 400);
    variables = Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, escape(value)]));
    if (Object.values(variables).some((value) => value.length > 2000))
      return json({ error: "Please shorten your message." }, 400);
    if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL || !EMAIL.test(env.CONTACT_TO_EMAIL || "") || !templateId) {
      logger.error("Website email configuration is incomplete", { kind });
      return json(
        { error: "Email is temporarily unavailable. Please email support@vickand.com or try again later." },
        503,
      );
    }
    if (kind === "contact") {
      if (!env.TURNSTILE_SECRET) {
        logger.error("UX request bot verification is not configured");
        return json({ error: "unavailable" }, 503);
      }
      try {
        if (!(await verifyFormChallenge(body.turnstileToken, env, verifyFetch, "ux_contact")))
          return json({ error: "challenge" }, 403);
      } catch {
        logger.error("UX request bot verification unavailable");
        return json({ error: "unavailable" }, 503);
      }
    }
    // The existing private notification email retains the exact consent version,
    // language and timestamp; no new recipient or extra email is needed.
    const adsConsent = kind === "contact" ? advertisingConsentHeader(body.adsConsent) : null;
    const fingerprint = createHash("sha256")
      .update(JSON.stringify({ kind, email, variables, ...(adsConsent ? { adsConsent } : {}) }))
      .digest("hex");
    try {
      const { data, error } = await client(env.RESEND_API_KEY).emails.send(
        {
          from: env.RESEND_FROM_EMAIL,
          to: [env.CONTACT_TO_EMAIL],
          replyTo: email,
          template: { id: templateId, variables },
          ...(adsConsent ? { headers: { "X-Vickand-Ads-Consent": adsConsent } } : {}),
          tags: [
            { name: "source", value: `website-${kind}` },
            ...(LOCALES.has(body.locale) ? [{ name: "language", value: body.locale }] : []),
          ],
        },
        { idempotencyKey: `website/${kind}/${requestId}/${fingerprint}` },
      );
      if (error || !data?.id) {
        logger.error("Website email was not accepted", { kind, error: error?.name || "missing_email_id" });
        return json({ error: "Your message was not sent. Please try again shortly." }, 503);
      }
      logger.info("Website email accepted", { kind, emailId: data.id });
      return json({ ok: true, ...(adsConsent ? { adsMeasurementRecorded: true } : {}) });
    } catch {
      logger.error("Website email service could not be reached", { kind });
      return json({ error: "Your message was not sent. Please try again shortly." }, 503);
    }
  };
}
