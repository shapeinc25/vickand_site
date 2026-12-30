// Daily totals and the private page that shows them. The totals hold no player numbers.
// The key sits after the # of the private link, so it never reaches a log. STATS_HASH is its SHA-256.
const SUMS =
  "SELECT day, COUNT(DISTINCT player) AS players, COUNT(*) AS rounds, COUNT(ms) AS solved, " +
  "COUNT(DISTINCT CASE WHEN ms IS NOT NULL THEN player END) AS solvers, " +
  "MIN(moves * 1000000 + ms) / 1000000 AS moves, MIN(moves * 1000000 + ms) % 1000000 AS ms " +
  "FROM rounds WHERE scope = 'live' ";

export const totals = (env, today) =>
  env.DB.prepare(
    "INSERT INTO days (day, players, rounds, solved, solvers, moves, ms) " +
      SUMS +
      "AND day < ? GROUP BY day ON CONFLICT (day) DO UPDATE SET players = excluded.players, rounds = excluded.rounds, " +
      "solved = excluded.solved, solvers = excluded.solvers, moves = excluded.moves, ms = excluded.ms",
  ).bind(today);

const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex",
};

export async function stats(request, env, today) {
  const { pathname } = new URL(request.url);
  if (request.method !== "GET") return new Response("Not found", { status: 404 });
  if (pathname === "/stats")
    return new Response(PAGE, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
  if (pathname !== "/stats/data") return new Response("Not found", { status: 404 });
  const { success } = await env.LIMIT.limit({ key: "stats " + request.headers.get("CF-Connecting-IP") });
  if (!success) return new Response("Too many requests", { status: 429 });
  const key = (request.headers.get("Authorization") || "").replace("Bearer ", "");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hex = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (hex !== env.STATS_HASH) return new Response("Not found", { status: 404, headers });
  const { results } = await env.DB.prepare(
    "SELECT * FROM (" +
      SUMS +
      "GROUP BY day) UNION ALL SELECT day, players, rounds, solved, solvers, moves, ms FROM days " +
      "WHERE day NOT IN (SELECT day FROM rounds WHERE scope = 'live') ORDER BY day DESC LIMIT 400",
  ).all();
  return Response.json({ today, days: results }, { headers });
}

const PAGE = String.raw`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Puzzle stats — Vickand</title><style>
@font-face{font-family:C;src:url(https://vickand.com/assets/changa-one-400-latin-Ch4KLBZb.woff2) format("woff2");font-display:swap}
@font-face{font-family:Z;src:url(https://vickand.com/assets/zilla-slab-400-latin-Cp-AgxXU.woff2) format("woff2");font-display:swap}
*{box-sizing:border-box;margin:0}body{max-width:640px;margin:0 auto;padding:28px 22px 48px;background:#e5e2df;color:#2c2929;font:18px/1.45 Z,Georgia,serif}
h1,h2,b,dd{font-family:C,Impact,sans-serif;font-weight:400;line-height:1}h1{font-size:40px}h2{font-size:26px;margin:44px 0 12px}
dl{display:grid;grid-template-columns:1fr 1fr;gap:26px 20px;margin-top:30px}dd{font-size:58px;margin:0}dt,small,th{color:#5e5959;font-size:16px}dl div{display:flex;flex-direction:column-reverse;justify-content:flex-end}dt{margin-top:4px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums lining-nums}th{font-weight:400;padding:0 0 6px}td{padding:12px 0;border-top:1px solid #c9c4c0}th,td{text-align:right}th:first-child,td:first-child{text-align:left}
p{margin-top:18px}small{display:block;margin-top:26px}[hidden]{display:none}</style></head><body>
<h1>Impossible puzzle.</h1><p id="note">Loading…</p><main hidden><dl id="now"></dl><h2>Day by day</h2><table><thead><tr><th>Day<th>Players<th>Rounds<th>Solved<th>Best</tr></thead><tbody></tbody></table><h2>Since launch</h2><dl id="all"></dl><small id="foot"></small></main>
<script>
var $=function(id){return document.getElementById(id)};
function best(d){if(!d||d.moves===null)return"–";var s=Math.floor(d.ms/1000);return d.moves+" in "+Math.floor(s/60)+":"+String(s%60).padStart(2,"0")}
function fill(id,list){$(id).replaceChildren.apply($(id),list.map(function(x){var w=document.createElement("div"),t=document.createElement("dt"),v=document.createElement("dd");t.textContent=x[1];v.textContent=x[0];w.append(t,v);return w}))}
function name(day){return new Date(day+"T12:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"})}
function load(){var key=location.hash.slice(1);if(!key){$("note").textContent="Open this page with your private link.";return}
fetch("/stats/data",{headers:{Authorization:"Bearer "+key}}).then(function(r){if(!r.ok)throw r.status;return r.json()}).then(function(d){
var zero={players:0,rounds:0,solved:0,moves:null},now=d.days.find(function(x){return x.day===d.today})||zero,sum=function(k){return d.days.reduce(function(a,x){return a+x[k]},0)};
var top=d.days.filter(function(x){return x.moves!==null}).sort(function(a,b){return a.moves-b.moves||a.ms-b.ms})[0];
fill("now",[[now.players,"players today"],[now.rounds,"rounds started"],[now.solved,"rounds solved"],[now.moves===null?"–":now.moves,now.moves===null?"best moves":"best moves, in "+best(now).split(" in ")[1]]]);
fill("all",[[sum("rounds"),"rounds started"],[sum("solved"),"rounds solved"],[top?top.moves:"–","best moves (7 is perfect)"],[d.days.length,"days with players"]]);
document.querySelector("tbody").replaceChildren.apply(document.querySelector("tbody"),d.days.map(function(x){var r=document.createElement("tr");[name(x.day),x.players,x.rounds,x.solved,best(x)].forEach(function(v){r.insertCell().textContent=v});return r}));
var h=new Date(d.today+"T00:00:00Z").toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"});
$("foot").textContent="A new day starts at "+h+" your time. A player is one browser, counted once a day.";
$("note").textContent="Updated "+new Date().toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"});document.querySelector("main").hidden=false}).catch(function(e){$("note").textContent=e===404?"This link isn’t right. Check that you copied all of it.":"The numbers didn’t load. Check your connection and reload."})}
load();document.addEventListener("visibilitychange",function(){if(!document.hidden)load()});
</script></body></html>`;
