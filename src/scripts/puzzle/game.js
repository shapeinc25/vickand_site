import { banner } from "./banner.js";
import { centres, circles, countHome, home, petals, turn } from "./geometry.js";

const API = import.meta.env.VITE_PUZZLE_API || "https://impossible-puzzle-api.vickand.com";
const LIMIT = 300000;
const SIZE = 100;
const RING = 213;
const $ = (id) => document.getElementById("puzzle-" + id);
const svg = $("svg");
const disc = $("disc");
const copy = Object.fromEntries(
  [...document.querySelectorAll("#puzzle-copy [data-key]")].map((n) => [n.dataset.key, n.textContent]),
);
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const point = ([q, r]) => [SIZE * (q + r / 2), (SIZE * r * Math.sqrt(3)) / 2];
const middle = centres.map(point);

const memory = {
  get(name) {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  set(name, value) {
    try {
      localStorage.setItem(name, value);
    } catch {}
  },
};
const newId = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
let player = memory.get("puzzle-player");
if (!/^[a-f0-9]{32}$/.test(player || "")) memory.set("puzzle-player", (player = newId()));

async function api(path, body) {
  const response = await fetch(
    API + path,
    body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ player, ...body }),
    },
  );
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

const el = (name, attributes = {}, parent) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  parent?.append(node);
  return node;
};
const petalPath = (i) => {
  const [from, to] = petals[i].map(point).map((p) => p.map((v) => v.toFixed(2)).join(" "));
  return `M${from}A${SIZE} ${SIZE} 0 0 1 ${to}A${SIZE} ${SIZE} 0 0 1 ${from}Z`;
};
const clock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const took = (ms) => clock(Math.floor(ms / 1000) * 1000);

// Russian and Ukrainian change the word with the number.
const forms = { en: ["move", "moves", "moves"], ru: ["ход", "хода", "ходов"], uk: ["хід", "ходи", "ходів"] };
const lang = document.documentElement.lang;
const word = (n) => (forms[lang] || forms.en)[{ one: 0, few: 1 }[new Intl.PluralRules(lang).select(n)] ?? 2];

let picture = null; // the banner for the last result
let round = null; // { id, state, moves, ends }
let spin = null; // the circle being turned
let result = null;
let layers = null;

/* ---- text ---- */
const note = (...lines) =>
  $("note").replaceChildren(...lines.flatMap((line, i) => (i ? [document.createElement("br"), line] : [line])));
const stat = (slot, value, label) => {
  $(slot).textContent = value;
  if (label !== undefined) $(slot + "-label").textContent = label;
};
function show(state, title) {
  document.body.dataset.state = state;
  if (title) $("title").textContent = title;
}

/* ---- board ---- */
const track = () => {
  svg.replaceChildren();
  el("circle", { r: RING, class: "track" }, svg);
  const length = 2 * Math.PI * RING;
  return el(
    "circle",
    { r: RING, class: "time", transform: "rotate(-90)", "stroke-dasharray": length, "stroke-dashoffset": 0 },
    svg,
  );
};
let time = track();
const setTime = (left) =>
  time.setAttribute("stroke-dashoffset", 2 * Math.PI * RING * (1 - Math.max(0, Math.min(1, left / LIMIT))));

function build() {
  time = track();
  const group = (name) => el("g", { class: name }, svg);
  layers = { grid: group("grid"), fill: group("fill"), spin: group("spin"), aim: group("aim"), dots: group("dots") };
  layers.grid.append(...petals.map((_, i) => el("path", { d: petalPath(i) })));
  layers.aim.append(...home.map((i) => el("path", { d: petalPath(i) })));
  layers.focus = el("circle", { r: SIZE, class: "focus" }, layers.dots);
  layers.dots.append(
    ...middle.map(([cx, cy], i) =>
      el("circle", {
        cx,
        cy,
        r: 5,
        tabindex: 0,
        role: "button",
        "aria-label": `${copy.circle} ${i + 1}`,
        "data-circle": i,
      }),
    ),
  );
  draw();
}
function draw() {
  layers.fill.replaceChildren(...round.state.map((i) => el("path", { d: petalPath(i) })));
  layers.spin.replaceChildren();
}
function mark(circle) {
  if (!layers) return;
  layers.focus.classList.toggle("on", circle >= 0);
  if (circle >= 0) {
    layers.focus.setAttribute("cx", middle[circle][0]);
    layers.focus.setAttribute("cy", middle[circle][1]);
  }
}
function lift(circle) {
  const held = circles[circle].flat();
  const [cx, cy] = middle[circle];
  layers.fill.replaceChildren(
    ...round.state.filter((i) => !held.includes(i)).map((i) => el("path", { d: petalPath(i) })),
  );
  layers.spin.replaceChildren();
  el("circle", { cx, cy, r: SIZE, class: "paper" }, layers.spin);
  const turning = el("g", {}, layers.spin);
  for (const i of held) el("path", { d: petalPath(i), class: round.state.includes(i) ? "on" : "" }, turning);
  el("circle", { cx, cy, r: SIZE, class: "edge" }, layers.spin);
  return (angle) => turning.setAttribute("transform", `rotate(${angle} ${cx} ${cy})`);
}

/* ---- turning ---- */
function settle() {
  if (!spin?.settling) return;
  cancelAnimationFrame(spin.frame);
  const { circle, steps } = spin;
  spin = null;
  if (!round) return;
  if (steps) {
    round.state = turn(round.state, circle, steps);
    round.moves.push([circle, steps]);
    memory.set("puzzle-round", JSON.stringify({ id: round.id, moves: round.moves }));
  }
  draw();
  progress();
  if (countHome(round.state) === 6) solved();
}
function release(circle, rotate, angle, target) {
  const steps = ((Math.round(target / 60) % 6) + 6) % 6;
  spin = { circle, steps, settling: true };
  const from = performance.now();
  const length = calm ? 0 : Math.min(260, 90 + Math.abs(target - angle) * 2.5);
  const frame = (now) => {
    const t = length ? Math.min(1, Math.max(0, (now - from) / length)) : 1;
    rotate(angle + (target - angle) * (1 - (1 - t) ** 3));
    if (t < 1) spin.frame = requestAnimationFrame(frame);
    else settle();
  };
  spin.frame = requestAnimationFrame(frame);
}
const step = (circle, steps) => {
  settle();
  if (!round || spin) return;
  release(circle, lift(circle), 0, steps * 60);
};
const place = (event) => {
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
  return [p.x, p.y];
};
const nearest = ([x, y]) => {
  if (Math.hypot(x, y) > 2 * SIZE + 8) return -1;
  const far = middle.map(([cx, cy]) => Math.hypot(x - cx, y - cy));
  return far.indexOf(Math.min(...far));
};
const playing = () => round && document.body.dataset.state === "play";

svg.addEventListener("pointerdown", (event) => {
  if (event.button || !playing()) return;
  settle();
  if (!round || spin) return;
  const at = place(event);
  const circle = nearest(at);
  if (circle < 0) return;
  event.preventDefault();
  svg.setPointerCapture(event.pointerId);
  spin = {
    circle,
    pointer: event.pointerId,
    last: at,
    angle: 0,
    from: [event.clientX, event.clientY],
    moved: false,
    rotate: lift(circle),
  };
  mark(-1);
});
svg.addEventListener("pointermove", (event) => {
  if (!playing()) return;
  if (!spin) return mark(event.pointerType === "mouse" ? nearest(place(event)) : -1);
  if (spin.pointer !== event.pointerId) return;
  if (!spin.moved && Math.hypot(event.clientX - spin.from[0], event.clientY - spin.from[1]) < 6) return;
  spin.moved = true;
  const at = place(event);
  const [cx, cy] = middle[spin.circle];
  // Too close to the middle, a tiny movement would whirl the circle around.
  if (Math.hypot(at[0] - cx, at[1] - cy) > 10 && Math.hypot(spin.last[0] - cx, spin.last[1] - cy) > 10) {
    const degrees = ([x, y]) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
    spin.angle += ((degrees(at) - degrees(spin.last) + 540) % 360) - 180;
    spin.rotate(spin.angle);
  }
  spin.last = at;
});
const drop = (event) => {
  if (!spin || spin.pointer !== event.pointerId) return;
  const { circle, rotate, angle, moved } = spin;
  // A tap turns the circle one step clockwise.
  const target = event.type === "pointercancel" ? 0 : moved ? Math.round(angle / 60) * 60 : 60;
  release(circle, rotate, angle, target);
};
svg.addEventListener("pointerup", drop);
svg.addEventListener("pointercancel", drop);
svg.addEventListener("pointerleave", () => !spin && mark(-1));
svg.addEventListener("keydown", (event) => {
  const circle = event.target.dataset?.circle;
  const steps = { ArrowRight: 1, Enter: 1, " ": 1, ArrowLeft: -1 }[event.key];
  if (circle === undefined || !steps || !playing()) return;
  event.preventDefault();
  if (!event.repeat) step(Number(circle), steps);
});

/* ---- a round ---- */
function progress() {
  const done = Math.round((countHome(round.state) / 6) * 100);
  stat("b", round.moves.length, word(round.moves.length));
  if ($("c").textContent !== done + "%") $("status").textContent = `${done}% ${copy.done}`;
  stat("c", done + "%", copy.done);
}
function tick() {
  if (!playing()) return;
  const left = round.ends - performance.now();
  if (left <= 0) return over();
  setTime(left);
  const text = clock(left);
  if ($("a").textContent !== text) $("a").textContent = text;
  setTimeout(tick, 100);
}
let busy = false;
async function start() {
  if (busy) return;
  busy = true;
  const opening = document.body.dataset.state;
  disc.setAttribute("aria-busy", "true");
  try {
    const data = await api("/start", {});
    round = { id: data.id, state: data.petals, moves: [], ends: performance.now() + data.left };
    // After a reload the round goes on, with the moves already made.
    try {
      const saved = JSON.parse(memory.get("puzzle-round"));
      if (saved?.id === round.id)
        for (const [circle, steps] of saved.moves) {
          round.state = turn(round.state, circle, steps);
          round.moves.push([circle, steps]);
        }
    } catch {}
    result = picture = null;
    build();
    note(copy.turn, copy.goal);
    stat("a", clock(data.left), copy.left);
    progress();
    show("play", copy.play);
    layers.dots.querySelector("[data-circle]").focus({ preventScroll: true });
    tick();
    if (countHome(round.state) === 6) solved();
  } catch {
    show(opening);
    note(copy.offline);
  }
  disc.removeAttribute("aria-busy");
  busy = false;
}
function over() {
  const moves = round.moves.length;
  const done = Math.round((countHome(round.state) / 6) * 100);
  if (spin?.frame) cancelAnimationFrame(spin.frame);
  round = spin = layers = null;
  time = track();
  setTime(0);
  disc.firstElementChild.textContent = copy.closed;
  disc.disabled = true;
  stat("a", "0:00", copy.left);
  stat("b", moves, word(moves));
  stat("c", done + "%", copy.done);
  note(copy.hidden);
  $("again").textContent = copy.retry;
  show("over", copy.over);
  $("again").focus({ preventScroll: true });
  $("status").textContent = `${copy.over} ${copy.hidden}`;
}
async function solved() {
  const { id, moves, ends } = round;
  const local = LIMIT - (ends - performance.now());
  round = null;
  mark(-1);
  // The petals take the colours of the Vickand wheel.
  layers.fill.replaceChildren(...home.map((i, n) => el("path", { d: petalPath(i), class: "won won-" + n })));
  layers.aim.replaceChildren();
  layers.dots.replaceChildren();
  stat("a", took(local), copy.time);
  stat("b", moves.length, `${copy.best} 7`);
  stat("c", "…", copy.beaten);
  note(copy.sharenote);
  $("again").textContent = copy.again;
  show("solved", copy.solved);
  $("share").focus({ preventScroll: true });
  result = { moves: moves.length, ms: local };
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const data = await api("/finish", { id, moves });
      if (result === null || document.body.dataset.state !== "solved") return;
      if (data.late) throw new Error("late");
      result = data;
      stat("a", took(data.ms));
      if (data.others) stat("c", Math.round((data.beaten / data.others) * 100) + "%", copy.beaten);
      else stat("c", copy.place, copy.first);
      // Drawn ahead of the tap: phones only open the share sheet straight from one.
      banner({
        title: title + ".",
        moves: `${data.moves} ${word(data.moves)}`,
        time: took(data.ms),
        rank: `${$("c").textContent} ${$("c-label").textContent}`,
        address: "vickand.com/impossiblepuzzle",
        won: home,
        path: petalPath,
      })
        .then((file) => result === data && (picture = file))
        .catch(() => {});
      $("status").textContent = `${copy.solved} ${took(data.ms)}, ${data.moves} ${word(data.moves)}`;
      return;
    } catch (error) {
      if (/late|^4(?!29)/.test(error.message)) break;
      await new Promise((done) => setTimeout(done, 800 * 2 ** attempt));
    }
  }
  if (document.body.dataset.state !== "solved" || !result) return;
  stat("c", "–");
  note(copy.unsaved);
}

disc.addEventListener("click", start);
$("again").addEventListener("click", () => {
  disc.disabled = false;
  start();
});
const title = document.title.split(" — ")[0];
const address = location.origin + location.pathname;
$("share").addEventListener("click", async () => {
  if (!result) return;
  const text = `${title}: ${result.moves} ${word(result.moves)}, ${took(result.ms)}. ${copy.brag}`;
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    // With a picture some apps drop the link, so it travels inside the text.
    const withPicture = picture && { files: [picture], text: `${text} ${address}` };
    try {
      await navigator.share(withPicture && navigator.canShare?.(withPicture) ? withPicture : { text, url: address });
    } catch {}
    return;
  }
  try {
    await navigator.clipboard.writeText(`${text} ${address}`);
    $("share").textContent = $("status").textContent = copy.copied;
    setTimeout(() => ($("share").textContent = copy.share), 2000);
  } catch {}
});

api("/today")
  .then(({ best }) => {
    if (best && document.body.dataset.state === "start")
      $("note").append(
        document.createElement("br"),
        `${copy.today} ${best.moves} ${word(best.moves)}, ${took(best.ms)}.`,
      );
  })
  .catch(() => {});
