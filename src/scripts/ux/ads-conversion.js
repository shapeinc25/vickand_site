// Basic, single-purpose consent mode: do not contact Google before the optional
// consent AND a confirmed lead. Never include contact-form fields in the event.
const adsTagId = "AW-18048746045";
const leadDestination = `${adsTagId}/57-jCM2bv9MdEL2EqJ5D`;
const landing = new URLSearchParams(location.search);
const paidLanding =
  ["gclid", "gbraid", "wbraid"].some((key) => Boolean(landing.get(key))) ||
  (landing.get("utm_source") === "google" && landing.get("utm_medium") === "cpc");
const liveOrigin = ["vickand.com", "www.vickand.com"].includes(location.hostname);
const optIn = document.getElementById("ux-ad-consent");
const choice = document.getElementById("ux-ad-measurement");
const recorded = new Set();
let initialized = false;

if (paidLanding && optIn && choice) {
  optIn.hidden = false;
  window.addEventListener("vickand:ux-lead-confirmed", ({ detail }) => {
    if (!liveOrigin || !choice.checked || !detail?.requestId || recorded.has(detail.requestId)) return;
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
    window.gtag("event", "conversion", {
      send_to: leadDestination,
      transaction_id: detail.requestId,
    });
  });
}
