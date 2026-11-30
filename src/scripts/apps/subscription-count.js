const summary = document.getElementById("release-count-summary");

if (summary) {
  fetch("/api/release-subscription")
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      if (!Number.isSafeInteger(data?.count) || data.count < 0) return;
      summary.querySelector("[data-release-count]").textContent = new Intl.NumberFormat(
        document.documentElement.lang,
      ).format(data.count);
      summary.hidden = false;
      document.querySelector(".soon-game-title").hidden = true;
      summary.closest(".soon-front").setAttribute("aria-describedby", summary.id);
    })
    .catch(() => {});
}
