import test from "node:test";
import assert from "node:assert/strict";
import { createFormsHandler } from "../server/forms.js";
import { createReleaseSubscriptionHandler } from "../server/release-subscription.js";
import legal from "../src/data/legal.json" with { type: "json" };

const email = "new-subscriber@example.invalid";
const env = {
  SITE_URL: "https://vickand.com/",
  RESEND_API_KEY: "test-sending-key",
  RESEND_FROM_EMAIL: "Vickand <notifications@vickand.com>",
  RESEND_RECEIVING_API_KEY: "test-contacts-key",
  RESEND_RELEASE_SEGMENT_ID: "release-segment",
  RELEASE_SIGNUP_SECRET: "ab".repeat(32),
};
const request = (token) =>
  new Request("https://vickand.com/api/release-subscription", {
    ...(token === undefined
      ? {}
      : {
          method: "POST",
          body: JSON.stringify({ token }),
          headers: { "Content-Type": "application/json" },
        }),
  });

test("confirmation adds one active address across requests and existing withdrawals stay respected", async () => {
  const messages = [];
  const audience = new Map();
  const client = (key) => {
    if (key === env.RESEND_API_KEY) {
      return {
        emails: {
          async send(message, options) {
            if (messages.some((entry) => entry.options.idempotencyKey === options.idempotencyKey))
              return { error: { name: "invalid_idempotent_request" } };
            messages.push({ message, options });
            return { data: { id: "mail" } };
          },
        },
      };
    }
    assert.equal(key, env.RESEND_RECEIVING_API_KEY);
    return {
      contacts: {
        async get({ email: address }) {
          const data = audience.get(address);
          return data ? { data } : { error: { statusCode: 404 } };
        },
        async create({ email: address, segments, unsubscribed }) {
          assert.deepEqual(segments, [{ id: env.RESEND_RELEASE_SEGMENT_ID }]);
          const data = { id: "one", email: address, unsubscribed };
          audience.set(address, data);
          return { data };
        },
        segments: {
          async add({ segmentId }) {
            assert.equal(segmentId, env.RESEND_RELEASE_SEGMENT_ID);
            return { data: { id: "one" } };
          },
        },
        async list({ segmentId }) {
          assert.equal(segmentId, env.RESEND_RELEASE_SEGMENT_ID);
          return { data: { data: [...audience.values()], has_more: false } };
        },
      },
    };
  };
  const formHandler = createFormsHandler({ env, client });
  const submit = () =>
    formHandler(
      new Request("https://vickand.com/api/forms", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": "test-releases-01" },
        body: JSON.stringify({
          kind: "waitlist",
          email,
          locale: "ru",
          launchConsent: true,
          consentVersion: legal.releaseConsentVersion,
        }),
      }),
    );
  assert.deepEqual(await (await submit()).json(), { ok: true, confirmationRequired: true });
  assert.deepEqual(await (await submit()).json(), { ok: true, confirmationRequired: true });
  assert.equal(messages.length, 1);
  assert.deepEqual(messages[0].message.to, [email]);
  const link = new URL(messages[0].message.text.split("\n").at(-1));
  assert.equal(link.pathname, "/ru/email-preferences/");
  assert.equal(link.search, "");
  assert.ok(!link.href.includes(email));
  const token = link.hash.replace("#confirm-release=", "");

  const handler = createReleaseSubscriptionHandler({ env, client });
  assert.deepEqual(await (await handler(request())).json(), { count: 0 });
  assert.equal(audience.size, 0);
  assert.equal((await handler(request("bad" + token))).status, 400);
  assert.deepEqual(await (await handler(request(token))).json(), { status: "confirmed" });
  assert.deepEqual(await (await handler(request(token))).json(), { status: "confirmed" });

  const later = createReleaseSubscriptionHandler({ env, client, now: () => Date.now() + 25 * 3600_000 });
  const response = await later(request());
  assert.deepEqual(await response.json(), { count: 1 });
  assert.match(response.headers.get("vercel-cdn-cache-control"), /s-maxage=60/);
  assert.equal((await later(request(token))).status, 400);

  audience.get(email).unsubscribed = true;
  assert.deepEqual(await (await handler(request())).json(), { count: 0 });
  assert.deepEqual(await (await handler(request(token))).json(), { status: "withdrawn" });
  assert.equal(audience.size, 1);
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
            { id: "a", email, unsubscribed: false },
            { id: "b", unsubscribed: false },
          ],
          has_more: true,
        },
  }));
  assert.deepEqual(await (await handler(request())).json(), { count: 2 });
  assert.equal((await makeHandler(async () => ({ error: { statusCode: 503 } }))(request())).status, 503);
});
