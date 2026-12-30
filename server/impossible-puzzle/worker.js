// Score server for /impossiblepuzzle/, a Cloudflare Worker with a D1 database.
// It hands out a puzzle only when a round starts, keeps the time itself and replays the moves before it saves a score.
// Secrets: SEED (picks the day's puzzles) and BASES (the starting positions). Neither belongs in this public repository.
import { stats, totals } from "./stats.js";
import { countHome, turn, variant } from "../../src/scripts/puzzle/geometry.js";

const LIMIT = 300000;
const GRACE = 3000;
const BEST = 7;
const KEEP_DAYS = 7;
const DAY = 86400000;
const PREVIEW = /^https:\/\/vickand-site-[a-z0-9-]+\.vercel\.app$/;
const ID = /^[a-f0-9]{32}$/;

const today = (now) => new Date(now).toISOString().slice(0, 10);

async function puzzle(env, day, n) {
  const secret = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.SEED),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = new DataView(await crypto.subtle.sign("HMAC", secret, new TextEncoder().encode(`${day}:${n}`)));
  const bases = env.BASES.split(" ");
  let mask = parseInt(bases[bytes.getUint32(0) % bases.length], 36);
  const state = [];
  for (let i = 0; mask > 0; i++, mask = Math.floor(mask / 2)) if (mask % 2) state.push(i);
  return variant(state, bytes.getUint32(4) % 12);
}

async function start(env, scope, { player }, now) {
  const day = today(now);
  const last = await env.DB.prepare(
    "SELECT id, day, n, started, ms FROM rounds WHERE scope = ? AND player = ? AND day >= ? ORDER BY started DESC LIMIT 1",
  )
    .bind(scope, player, today(now - LIMIT))
    .first();
  // Reloading the page returns to the running round instead of restarting the clock.
  if (last && last.ms === null && last.started + LIMIT > now)
    return { id: last.id, petals: await puzzle(env, last.day, last.n), left: last.started + LIMIT - now };
  const n = last && last.day === day ? last.n + 1 : 0;
  const id = crypto.randomUUID().replaceAll("-", "");
  await env.DB.prepare("INSERT INTO rounds (id, scope, day, player, n, started) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, scope, day, player, n, now)
    .run();
  return { id, petals: await puzzle(env, day, n), left: LIMIT };
}

async function standing(env, round, now) {
  // Other players count once they have finished, or run out of time, today.
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS others, COALESCE(SUM(score IS NULL OR score > ?), 0) AS beaten FROM (
      SELECT MIN(moves * 1000000 + ms) AS score FROM rounds
      WHERE scope = ? AND day = ? AND player <> ? AND (ms IS NOT NULL OR started < ?) GROUP BY player)`,
  )
    .bind(round.moves * 1000000 + round.ms, round.scope, round.day, round.player, now - LIMIT)
    .first();
  return { ms: round.ms, moves: round.moves, best: BEST, others: row.others, beaten: row.beaten };
}

async function finish(env, scope, { id, player, moves }, now) {
  if (!ID.test(id) || !Array.isArray(moves) || moves.length < BEST || moves.length > 1000) return null;
  const round = await env.DB.prepare("SELECT * FROM rounds WHERE id = ? AND player = ? AND scope = ?")
    .bind(id, player, scope)
    .first();
  if (!round) return null;
  if (round.ms !== null) return standing(env, round, now);
  const ms = now - round.started;
  if (ms > LIMIT + GRACE) return { late: true };
  let state = await puzzle(env, round.day, round.n);
  for (const move of moves) {
    if (!Array.isArray(move)) return null;
    const [circle, steps] = move;
    if (!Number.isInteger(circle) || circle < 0 || circle > 6) return null;
    if (!Number.isInteger(steps) || steps < 1 || steps > 5) return null;
    state = turn(state, circle, steps);
  }
  // No hand turns a circle faster than this.
  if (countHome(state) !== 6 || ms < moves.length * 150) return null;
  round.moves = moves.length;
  round.ms = Math.min(ms, LIMIT);
  await env.DB.prepare("UPDATE rounds SET moves = ?, ms = ? WHERE id = ? AND ms IS NULL")
    .bind(round.moves, round.ms, id)
    .run();
  return standing(env, round, now);
}

async function best(env, scope, now) {
  const row = await env.DB.prepare(
    "SELECT moves, ms FROM rounds WHERE scope = ? AND day = ? AND ms IS NOT NULL ORDER BY moves, ms LIMIT 1",
  )
    .bind(scope, today(now))
    .first();
  return { best: row || null };
}

export default {
  // Runs once a day. The privacy page promises that results are gone within a week.
  // The daily totals are written first, so nothing is lost.
  async scheduled(event, env) {
    await totals(env, today(Date.now())).run();
    await env.DB.prepare("DELETE FROM rounds WHERE day <= ?")
      .bind(today(Date.now() - (KEEP_DAYS - 1) * DAY))
      .run();
  },
  async fetch(request, env) {
    if (new URL(request.url).pathname.startsWith("/stats")) return stats(request, env, today(Date.now()));
    const origin = request.headers.get("Origin") || "";
    const live = env.ORIGINS.split(" ").includes(origin);
    if (!live && !PREVIEW.test(origin)) return new Response("Not found", { status: 404 });
    // Test links keep their own ranking, so trying things out never touches the real one.
    const scope = live ? "live" : "test";
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      "Cache-Control": "no-store",
      Vary: "Origin",
    };
    const reply = (body, status = 200) => Response.json(body, { status, headers });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const { pathname } = new URL(request.url);
    const now = Date.now();
    try {
      if (request.method === "GET" && pathname === "/today") return reply(await best(env, scope, now));
      const action = { "/start": start, "/finish": finish }[pathname];
      if (request.method !== "POST" || !action) return reply({ error: "Not found" }, 404);
      const { success } = await env.LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") || "" });
      if (!success) return reply({ error: "Too many requests" }, 429);
      const text = await request.text();
      if (text.length > 16384) return reply({ error: "Too large" }, 413);
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
      if (!body || !ID.test(body.player)) return reply({ error: "Bad request" }, 400);
      const result = await action(env, scope, body, now);
      return result ? reply(result) : reply({ error: "Not accepted" }, 400);
    } catch (error) {
      console.error(error);
      return reply({ error: "Unavailable" }, 500);
    }
  },
};
