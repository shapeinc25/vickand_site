import test from "node:test";
import assert from "node:assert/strict";
import { createFormsHandler } from "../server/forms.js";
import { createReleaseSubscriptionHandler } from "../server/release-subscription.js";
import legal from "../src/data/legal.json" with { type: "json" };

const address = "new-subscriber@example.invalid";
const base = "https://vickand.com";
const env = {
  SITE_URL: base,
  RESEND_API_KEY: "test-sending-key",
  RESEND_FROM_EMAIL: "Vickand <notifications@vickand.com>",
  RESEND_RECEIVING_API_KEY: "test-contacts-key",
  RESEND_RELEASE_SEGMENT_ID: "release-segment",
  TURNSTILE_SECRET: "test-secret",
};
const statusRequest = () => new Request(base + "/api/release-subscription");
const formRequest = (overrides = {}) =>
  new Request(base + "/api/forms", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "test-releases-01" },
    body: JSON.stringify({
      kind: "waitlist",
      email: address,
      locale: "ru",
      launchConsent: true,
      consentVersion: legal.releaseConsentVersion,
      turnstileToken: "test-token",
      ...overrides,
    }),
  });

test("direct signup verifies the challenge, returns the updated count and sends one welcome email", async () => {
  const messages = [],
    redeemed = new Set(),
    audience = new Map(),
    membership = new Map();
  const client = (key) => {
    if (key === env.RESEND_API_KEY) {
      return {
        emails: {
          async send(message, options) {
            messages.push({ message, options });
            return { data: { id: "mail" } };
          },
        },
      };
    }
    assert.equal(key, env.RESEND_RECEIVING_API_KEY);
    return {
      contacts: {
        async get({ email }) {
          const data = audience.get(email);
          return data ? { data } : { error: { statusCode: 404 } };
        },
        async create({ email, segments, unsubscribed }) {
          const data = { id: `contact-${audience.size}`, email, unsubscribed };
          audience.set(email, data);
          membership.set(data.id, segments);
          return { data };
        },
        segments: {
          async list({ contactId }) {
            return { data: { data: membership.get(contactId) || [], has_more: false } };
          },
          async add({ contactId, segmentId }) {
            membership.set(contactId, [{ id: segmentId }]);
            return { data: { id: contactId } };
          },
        },
        async list({ segmentId }) {
          assert.equal(segmentId, env.RESEND_RELEASE_SEGMENT_ID);
          return {
            data: {
              data: [...audience.values()].filter(({ id }) =>
                membership.get(id)?.some((segment) => segment.id === segmentId),
              ),
              has_more: false,
            },
          };
        },
      },
    };
  };
  const verifyFetch = async (url, { method, body }) => {
    assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    assert.equal(method, "POST");
    assert.equal(body.get("secret"), env.TURNSTILE_SECRET);
    const token = body.get("response");
    const success = !redeemed.has(token);
    redeemed.add(token);
    return Response.json({
      success,
      action: token === "wrong-action" ? "contact" : "release_subscribe",
      hostname: token === "wrong-host" ? "example.invalid" : "vickand.com",
    });
  };
  const formHandler = createFormsHandler({ env, client, verifyFetch });
  const countHandler = createReleaseSubscriptionHandler({ env, client });
  assert.deepEqual(await (await countHandler(statusRequest())).json(), { count: 0 });
  for (const token of ["", "wrong-action", "wrong-host"]) {
    assert.equal((await formHandler(formRequest({ turnstileToken: token }))).status, 403);
  }
  assert.equal((await formHandler(formRequest({ launchConsent: false }))).status, 400);
  assert.equal((await formHandler(formRequest({ consentVersion: "old" }))).status, 400);
  assert.equal(audience.size, 0);
  assert.equal(messages.length, 0);

  const first = await formHandler(formRequest());
  assert.deepEqual(await first.json(), { ok: true, count: 1, added: true });
  assert.equal(first.headers.get("cache-control"), "no-store");
  assert.equal((await formHandler(formRequest())).status, 403);
  assert.deepEqual(await (await formHandler(formRequest({ turnstileToken: "fresh-token" }))).json(), {
    ok: true,
    count: 1,
    added: false,
  });
  assert.equal(messages.length, 1);
  const { message, options } = messages[0];
  assert.deepEqual(message.to, [address]);
  assert.match(message.subject, /Спасибо за подписку/);
  assert.match(message.html, /icon-192\.png/);
  assert.match(message.html, /\/ru\/privacy\//);
  assert.match(message.html, /\/ru\/email-preferences\//);
  assert.match(message.text, /отписаться в любое время/);
  assert.doesNotMatch(message.text, /confirm-release/);
  assert.ok(
    message.tags.some(({ name, value }) => name === "consent_version" && value === legal.releaseConsentVersion),
  );
  assert.equal(options.idempotencyKey, "release-welcome/contact-0");

  const other = "existing@example.invalid";
  audience.set(other, { id: "existing", email: other, unsubscribed: false });
  assert.deepEqual(await (await formHandler(formRequest({ email: other, turnstileToken: "other-token" }))).json(), {
    ok: true,
    count: 2,
    added: true,
  });
  assert.equal(messages.length, 2);

  audience.get(address).unsubscribed = true;
  const withdrawn = await formHandler(formRequest({ turnstileToken: "withdrawn-token" }));
  assert.equal(withdrawn.status, 409);
  assert.deepEqual(await withdrawn.json(), { error: "opted-out" });
  assert.equal(messages.length, 2);
  assert.deepEqual(await (await countHandler(statusRequest())).json(), { count: 1 });
  assert.equal((await countHandler(new Request(statusRequest(), { method: "POST" }))).status, 405);
});

test("public count traverses segment pages and does not expose contact records", async () => {
  const makeHandler = (returns) =>
    createReleaseSubscriptionHandler({
      env,
      client: () => ({ contacts: { list: returns } }),
    });
  const handler = makeHandler(async ({ after }) => ({
    data: after
      ? {
          data: [
            { id: "b", unsubscribed: false },
            { id: "c", unsubscribed: true },
          ],
          has_more: false,
        }
      : {
          data: [
            { id: "a", email: address, unsubscribed: false },
            { id: "b", unsubscribed: false },
          ],
          has_more: true,
        },
  }));
  const response = await handler(statusRequest());
  assert.deepEqual(await response.json(), { count: 2 });
  assert.match(response.headers.get("vercel-cdn-cache-control"), /s-maxage=60/);
  assert.equal((await makeHandler(async () => ({ error: { statusCode: 503 } }))(statusRequest())).status, 503);
});
