const summary = document.getElementById("release-count-summary");
const number = summary.querySelector("[data-release-count]");
const format = new Intl.NumberFormat(document.documentElement.lang);
let displayed;

function show(count) {
  if (!Number.isSafeInteger(count) || count < 0) return;
  displayed = count;
  number.textContent = format.format(count);
  summary.hidden = false;
  document.querySelector(".soon-game-title").hidden = true;
  summary.closest(".soon-front").setAttribute("aria-describedby", summary.id);
}

window.addEventListener("vickand:release-count", ({ detail }) => {
  if (Number.isSafeInteger(detail.count)) show(detail.count);
  else if (detail.added && displayed !== undefined) show(displayed + 1);
});

export async function loadSubscriberCount() {
  if (displayed !== undefined) return;
  try {
    const response = await fetch("/api/release-subscription");
    if (!response.ok) return;
    const { count } = await response.json();
    if (displayed === undefined) show(count);
  } catch {
    // The mini-games remain available when the count service is offline.
  }
}
