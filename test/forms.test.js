import test from "node:test";
import assert from "node:assert/strict";
import { createFormsHandler } from "../server/forms.js";

const valid = {
  kind: "contact",
  turnstileToken: "valid-ux-token",
  name: "Site test",
  email: "delivered@resend.dev",
  help: "Game UX",
  message:
    "Please review the onboarding. Players often miss the first hint and leave before creating their first game.",
};
const config = {
  SITE_URL: "https://vickand.com/",
  TURNSTILE_SECRET: "test-secret-not-a-real-key",
  RESEND_API_KEY: "test-not-a-real-key",
  RESEND_FROM_EMAIL: "Vickand <notifications@vickand.com>",
  CONTACT_TO_EMAIL: "delivered@resend.dev",
  RESEND_CONTACT_TEMPLATE_ID: "contact-template",
};
function request(body = valid, headers = {}, method = "POST") {
  return new Request("https://vickand.com/api/forms", {
    method,
    headers: {
      "content-type": "application/json",
      origin: "https://vickand.com",
      "idempotency-key": "test-request-00000001",
      ...headers,
    },
    ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
}
const validTurnstile = async (_url, { body }) =>
  Response.json({
    success: body.get("response") === "valid-ux-token",
    action: "ux_contact",
    hostname: "vickand.com",
  });
function fixture(result = { data: { id: "email-1" }, error: null }, overrides = {}, verifyFetch = validTurnstile) {
  const calls = [],
    logger = { error() {}, info() {} };
  const handler = createFormsHandler({
    env: { ...config, ...overrides },
    logger,
    verifyFetch,
    client: () => ({
      emails: {
        async send(...args) {
          calls.push(args);
          return result;
        },
      },
    }),
  });
  return { handler, calls };
}

test("accepts a contact form, fixes the recipient and escapes template content", async () => {
  const { handler, calls } = fixture();
  const response = await handler(request({ ...valid, name: "<script>alert(1)</script>", to: "bounced@resend.dev" }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(calls[0][0].to, [config.CONTACT_TO_EMAIL]);
  assert.equal(calls[0][0].replyTo, valid.email);
  assert.equal(calls[0][0].template.variables.NAME, "&lt;script&gt;alert(1)&lt;/script&gt;");
  assert.equal(calls[0][0].template.variables.SENDER_EMAIL, valid.email);
  assert.equal(calls[0][0].template.variables.LINK, "Not provided");
  assert.equal(calls[0][0].template.variables.EMAIL, undefined);
  assert.equal(calls[0][0].html, undefined);
});
test("rejects malformed, oversized and cross-origin submissions without sending", async () => {
  const { handler, calls } = fixture();
  for (const [req, status] of [
    [request("{"), 400],
    [request({ ...valid, email: "bad" }), 400],
    [request(valid, { origin: "https://unrelated.example" }), 403],
    [request(valid, { "content-type": "text/plain" }), 415],
    [request({ ...valid, message: "x".repeat(17000) }), 413],
    [request({ ...valid, help: "unknown" }), 400],
    [request({ ...valid, message: undefined }), 400],
    [request({ ...valid, message: "   " }), 400],
    [request({ ...valid, message: "x".repeat(99) }), 400],
    [request({ ...valid, message: "x".repeat(1801) }), 400],
    [request({ ...valid, link: "javascript:alert(1)" }), 400],
    [request(valid, { "idempotency-key": "" }), 400],
    [request(undefined, {}, "GET"), 405],
  ])
    assert.equal((await handler(req)).status, status);
  assert.equal(calls.length, 0);
});
test("a filled honeypot never sends email", async () => {
  const { handler, calls } = fixture();
  assert.equal((await handler(request({ ...valid, website: "spam" }))).status, 200);
  assert.equal(calls.length, 0);
});
test("missing configuration never produces a false success", async () => {
  const { handler, calls } = fixture(undefined, { RESEND_CONTACT_TEMPLATE_ID: "" });
  assert.equal((await handler(request())).status, 503);
  assert.equal(calls.length, 0);
});
test("Resend rejections and transport failures remain retryable failures", async () => {
  const { handler } = fixture({ data: null, error: { name: "rate_limit_exceeded" } });
  assert.equal((await handler(request())).status, 503);
  const offline = createFormsHandler({
    env: config,
    verifyFetch: validTurnstile,
    logger: { error() {} },
    client: () => ({
      emails: {
        send() {
          throw new Error("offline");
        },
      },
    }),
  });
  assert.equal((await offline(request())).status, 503);
});
test("retries keep an idempotency key; edited messages get a different one", async () => {
  const { handler, calls } = fixture();
  await handler(request());
  await handler(request());
  await handler(request({ ...valid, message: valid.message + " Please check the first level as well." }));
  assert.equal(calls[0][1].idempotencyKey, calls[1][1].idempotencyKey);
  assert.notEqual(calls[1][1].idempotencyKey, calls[2][1].idempotencyKey);
});
test("support requests use a fixed recipient and validated issue without requiring a new template", async () => {
  const { handler, calls } = fixture();
  const body = {
    kind: "support",
    name: "Website visitor",
    email: valid.email,
    issue: "Email preferences",
    details: "Please stop release news.",
    locale: "uk",
    to: "attacker@example.invalid",
  };
  assert.equal((await handler(request(body))).status, 200);
  assert.deepEqual(calls[0][0].to, [config.CONTACT_TO_EMAIL]);
  assert.equal(calls[0][0].template.id, config.RESEND_CONTACT_TEMPLATE_ID);
  assert.equal(calls[0][0].template.variables.HELP, "Support: Email preferences");
  assert.equal((await handler(request({ ...body, issue: "untrusted" }))).status, 400);
  assert.equal((await handler(request({ ...body, name: "", details: "" }))).status, 200);
  assert.equal(calls[1][0].template.variables.NAME, "Not provided");
  assert.equal(calls[1][0].template.variables.MESSAGE, "Not provided");
  assert.equal((await handler(request({ ...body, details: "a".repeat(1801) }))).status, 400);
  assert.equal(calls.length, 2);
});

test("UX request requires a fresh valid Turnstile token for the exact action and hostname", async () => {
  const used = new Set();
  const { handler, calls } = fixture(undefined, {}, async (_url, { body }) => {
    const token = body.get("response");
    const success = !used.has(token) && ["fresh", "wrong-action", "wrong-host"].includes(token);
    used.add(token);
    return Response.json({
      success,
      action: token === "wrong-action" ? "release_subscribe" : "ux_contact",
      hostname: token === "wrong-host" ? "evil.example" : "vickand.com",
    });
  });
  for (const token of [undefined, "invalid", "wrong-action", "wrong-host"]) {
    assert.equal((await handler(request({ ...valid, turnstileToken: token }))).status, 403);
  }
  assert.equal(calls.length, 0);
  assert.equal((await handler(request({ ...valid, turnstileToken: "fresh" }))).status, 200);
  assert.equal((await handler(request({ ...valid, turnstileToken: "fresh" }))).status, 403);
  assert.equal(calls.length, 1);
  const noSecret = fixture(undefined, { TURNSTILE_SECRET: "" });
  assert.equal((await noSecret.handler(request())).status, 503);
  assert.equal(noSecret.calls.length, 0);
  const offline = fixture(undefined, {}, async () => {
    throw new Error("offline");
  });
  assert.equal((await offline.handler(request())).status, 503);
  assert.equal(offline.calls.length, 0);
});

test("consent metadata is retained only for an accepted, bot-verified lead", async () => {
  const { handler, calls } = fixture();
  const consent = { version: "2026-12-24-v1", locale: "ru", consentedAt: new Date().toISOString() };
  const response = await handler(request({ ...valid, adsConsent: consent }));
  assert.deepEqual(await response.json(), { ok: true, adsMeasurementRecorded: true });
  assert.equal(
    calls[0][0].headers["X-Vickand-Ads-Consent"],
    `allow; version=2026-12-24-v1; language=ru; selected=${consent.consentedAt}`,
  );
  assert.deepEqual(
    await (await handler(request({ ...valid, adsConsent: { ...consent, locale: "invalid\r\n" } }))).json(),
    { ok: true },
  );
  assert.equal(calls[1][0].headers, undefined);
  assert.deepEqual(await (await handler(request())).json(), { ok: true });
  assert.equal(calls[2][0].headers, undefined);
});
