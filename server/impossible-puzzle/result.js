// A shared result has its own address, /impossiblepuzzle/r/25-108-94/, so the link itself shows the player's banner.
// The code holds moves, seconds and rank: a percentage, "f" for first of the day, or "x" when it is unknown.
import { Resvg } from "@resvg/resvg-js";
import { home, petals } from "../../src/scripts/puzzle/geometry.js";
import { clock, movesWord } from "../../src/scripts/puzzle/words.js";
import glyphs from "./glyphs.json" with { type: "json" };

const CODE = /^(\d{1,4})-(\d{1,3})-(\d{1,3}|f|x)$/;
const TEXT = {
  en: { title: "Impossible puzzle", first: "1st so far today", beaten: "of players beaten", brag: "Can you beat me?" },
  ru: { title: "Невозможная головоломка", first: "1-й сегодня", beaten: "игроков позади", brag: "Сможете лучше?" },
  uk: { title: "Неможлива головоломка", first: "1-й сьогодні", beaten: "гравців позаду", brag: "Зможете краще?" },
};
const INK = "#2c2929";
const WHEEL = ["#ff5c00", "#e9e037", "#2ecf49", "#2f9de1", "#4b64c0", "#7a47d3"];

export function read(code) {
  const match = CODE.exec(code || "");
  if (!match) return null;
  const [moves, seconds] = [Number(match[1]), Number(match[2])];
  const rank = /\d/.test(match[3]) ? Number(match[3]) : match[3];
  return moves < 7 || moves > 1000 || seconds > 300 || rank > 100 ? null : { moves, seconds, rank };
}

function write(text, face, size, x, y, room) {
  const letters = [...text].map((letter) => glyphs[face][letter]);
  const width = letters.reduce((sum, [advance]) => sum + advance, 0);
  const scale = Math.min(size, (room * 1000) / width) / 1000;
  let at = 0;
  const paths = letters.map(([advance, path]) => {
    const placed = path && `<path transform="translate(${at})" d="${path}"/>`;
    at += advance;
    return placed;
  });
  return `<g fill="${INK}" transform="translate(${x} ${y}) scale(${scale} ${-scale})">${paths.join("")}</g>`;
}

export function picture({ moves, seconds, rank }, lang) {
  const words = TEXT[lang];
  const point = ([q, r]) => `${100 * (q + r / 2)} ${50 * r * Math.sqrt(3)}`;
  const petal = (i) => {
    const [from, to] = petals[i].map(point);
    return `M${from}A100 100 0 0 1 ${to}A100 100 0 0 1 ${from}Z`;
  };
  const line = rank === "f" ? words.first : rank === "x" ? "" : `${rank}% ${words.beaten}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#e5e2df"/><image href="${glyphs.logo}" x="67" y="52" width="100" height="100"/>
${write("vickand.com/impossiblepuzzle", "body", 34, 184, 113, 470)}
${write(words.title + ".", "display", 46, 72, 292, 490)}
${write(`${moves} ${movesWord(lang, moves)}`, "display", 104, 72, 402, 490)}
${write(clock(seconds), "display", 104, 72, 506, 490)}
${line && write(line, "body", 34, 72, 566, 490)}
<g transform="translate(880 315) scale(1.29)" fill="none" stroke="${INK}" stroke-width=".9">
<circle r="213" stroke-width="3.2"/><path stroke-opacity=".36" d="${petals.map((_, i) => petal(i)).join("")}"/>
${home.map((i, n) => `<path fill="${WHEEL[n]}" d="${petal(i)}"/>`).join("")}</g></svg>`;
  return new Resvg(svg, { fitTo: { mode: "width", value: 1200 }, font: { loadSystemFonts: false } }).render().asPng();
}

export function page(result, code, lang, origin) {
  const words = TEXT[lang];
  const play = `${lang === "en" ? "" : "/" + lang}/impossiblepuzzle/`;
  const url = `${origin}${play}r/${code}/`;
  const title = `${words.title}: ${result.moves} ${movesWord(lang, result.moves)}, ${clock(result.seconds)}`;
  // Not under /api/: robots.txt closes that to the apps that fetch previews.
  const image = `${url}banner.png`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${words.brag}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Vickand"><meta property="og:url" content="${url}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${words.brag}">
<meta property="og:image" content="${image}"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${image}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#e5e2df;font:20px Georgia,serif}a{color:${INK}}</style>
</head><body><a href="${play}">${words.title}</a><script>location.replace("${play}")</script></body></html>`;
}

export function handler(request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const lang = Object.hasOwn(TEXT, url.searchParams.get("lang") || "") ? url.searchParams.get("lang") : "en";
  const result = read(code);
  if (!result) return new Response(null, { status: 302, headers: { Location: "/impossiblepuzzle/" } });
  const headers = { "Cache-Control": "public, max-age=3600, s-maxage=604800", "X-Robots-Tag": "noindex" };
  if (url.searchParams.has("banner"))
    return new Response(picture(result, lang), { headers: { ...headers, "Content-Type": "image/png" } });
  // Test links show their own address; everything else is the real site.
  const origin = url.hostname.endsWith(".vercel.app") ? `https://${url.hostname}` : "https://vickand.com";
  return new Response(page(result, code, lang, origin), {
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}
