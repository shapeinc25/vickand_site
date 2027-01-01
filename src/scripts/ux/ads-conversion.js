// Basic, single-purpose consent mode: do not contact Google before the optional
// consent AND a confirmed lead. Never include contact-form fields in the event.
const adsTagId = "AW-18048746045";
const leadDestination = `${adsTagId}/57-jCM2bv9MdEL2EqJ5D`;
const landing = new URLSearchParams(location.search);
const paidLanding =
  ["gclid", "gbraid", "wbraid"].some((key) => Boolean(landing.get(key))) ||
  (landing.get("utm_source") === "google" && landing.get("utm_medium") === "cpc");
// Keep the initial attribution on same-site UX navigation, including locale switches.
// Do not forward arbitrary query parameters, or identifiers to other pages/domains.
if (paidLanding) {
  const attributionKeys = [
    "gclid",
    "gbraid",
    "wbraid",
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
  ];
  document.querySelectorAll("a[href]").forEach((link) => {
    const href = link.getAttribute("href");
    if (!href || href.startsWith("#")) return;
    try {
      const target = new URL(href, location.href);
      if (target.origin !== location.origin || !/^\/(?:ru\/|uk\/)?ux\/$/.test(target.pathname)) return;
      for (const key of attributionKeys) {
        if (landing.has(key)) target.searchParams.set(key, landing.get(key));
      }
      link.href = target.pathname + target.search + target.hash;
    } catch {
      /* Leave unrelated or invalid links alone. */
    }
  });
}
const liveOrigin = ["vickand.com", "www.vickand.com"].includes(location.hostname);
const optIn = document.getElementById("ux-ad-consent");
const allow = document.getElementById("ux-ad-allow");
const decline = document.getElementById("ux-ad-decline");
const settings = document.getElementById("ux-ad-settings");
const preferenceKey = "vickand:ad-measurement:v1";
const preferenceLifetime = 180 * 24 * 60 * 60 * 1000;
const consentVersion = "2026-12-24-v1";
let preference = null;
let consentReceipt = null;
try {
  const saved = JSON.parse(localStorage.getItem(preferenceKey));
  if (
    saved &&
    saved.version === consentVersion &&
    saved.expires > Date.now() &&
    ["allow", "decline"].includes(saved.choice)
  ) {
    preference = saved.choice;
    if (preference === "allow" && typeof saved.consentedAt === "string" && ["en", "ru", "uk"].includes(saved.locale)) {
      consentReceipt = { version: saved.version, locale: saved.locale, consentedAt: saved.consentedAt };
    } else if (preference === "allow") preference = null;
  }
} catch {
  /* Storage may be disabled; consent remains session-local. */
}
function savePreference(value) {
  preference = value;
  const now = new Date();
  const locale = document.documentElement.lang;
  consentReceipt = value === "allow" ? { version: consentVersion, locale, consentedAt: now.toISOString() } : null;
  try {
    localStorage.setItem(
      preferenceKey,
      JSON.stringify({
        choice: value,
        expires: now.getTime() + preferenceLifetime,
        version: consentVersion,
        ...(consentReceipt || {}),
      }),
    );
  } catch {
    /* Still honor the choice for this page. */
  }
  optIn.hidden = true;
  if (value === "decline" && initialized) {
    window.gtag("consent", "update", { ad_storage: "denied", ad_user_data: "denied" });
  }
}
const recorded = new Set();
let initialized = false;

if (optIn && allow && decline) {
  const requestForm = document.getElementById("ux-req-form");
  if (requestForm) {
    const updateTyping = () =>
      document.body.classList.toggle(
        "ux-ad-typing",
        Boolean(document.activeElement?.matches("#ux-req-form input:not([type=hidden]), #ux-req-form textarea")),
      );
    requestForm.addEventListener("focusin", updateTyping);
    requestForm.addEventListener("focusout", () => queueMicrotask(updateTyping));
  }
  if (settings && (paidLanding || preference)) {
    settings.hidden = false;
    settings.addEventListener("click", () => {
      optIn.hidden = false;
      allow.focus({ preventScroll: true });
    });
  }
  if (paidLanding && !preference) optIn.hidden = false;
  allow.addEventListener("click", () => savePreference("allow"));
  decline.addEventListener("click", () => savePreference("decline"));
  window.addEventListener("vickand:ux-lead-consent", ({ detail }) => {
    if (
      liveOrigin &&
      paidLanding &&
      preference === "allow" &&
      navigator.globalPrivacyControl !== true &&
      consentReceipt &&
      detail
    ) {
      detail.receipt = { ...consentReceipt };
    }
  });
  window.addEventListener("vickand:ux-lead-confirmed", ({ detail }) => {
    if (
      !liveOrigin ||
      !paidLanding ||
      preference !== "allow" ||
      navigator.globalPrivacyControl === true ||
      !detail?.recorded ||
      !detail?.requestId ||
      recorded.has(detail.requestId)
    )
      return;
    recorded.add(detail.requestId);
    // Queue the conversion for the asynchronous Google tag, without delaying
    // the already-successful submission if script loading is blocked.
    if (!initialized) {
      initialized = true;
      window.dataLayer ||= [];
      window.gtag ||= function () {
        window.dataLayer.push(arguments);
      };
      window.gtag("consent", "default", {
        ad_storage: "denied",
        analytics_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      });
      window.gtag("consent", "update", { ad_storage: "granted", ad_user_data: "granted" });
      window.gtag("js", new Date());
      window.gtag("config", adsTagId, {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
      const script = document.createElement("script");
      script.src = `https://www.googletagmanager.com/gtag/js?id=${adsTagId}`;
      script.async = true;
      document.head.appendChild(script);
    }
    window.gtag("consent", "update", { ad_storage: "granted", ad_user_data: "granted" });
    window.gtag("event", "conversion", {
      send_to: leadDestination,
      transaction_id: detail.requestId,
    });
  });
}
