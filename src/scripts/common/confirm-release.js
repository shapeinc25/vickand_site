const panel = document.getElementById("confirm-release");
const prefix = "#confirm-release=";
const token = location.hash.startsWith(prefix) ? location.hash.slice(prefix.length) : "";

if (panel && token) {
  panel.hidden = false;
  const button = panel.querySelector("button");
  const status = panel.querySelector("[role='status']");
  const t = (value) => window.__t?.(value) ?? value;
  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "";
    try {
      const response = await fetch("/api/release-subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (response.status === 400) {
        status.textContent = t("This link has expired or is invalid. Request a new link on the home page.");
        button.hidden = true;
        return;
      }
      if (!response.ok) throw new Error("Confirmation unavailable");
      const result = await response.json();
      if (result.status === "withdrawn") {
        status.textContent = t("This address has opted out. Contact support to subscribe again.");
      } else if (result.status === "confirmed") {
        status.textContent = t("Subscription confirmed. You’ll receive Vickand release news.");
      } else throw new Error("Confirmation unavailable");
      button.hidden = true;
      history.replaceState(null, "", location.pathname + location.search);
    } catch {
      status.textContent = t("We couldn’t confirm your subscription. Please try again.");
      button.disabled = false;
    }
  });
}
