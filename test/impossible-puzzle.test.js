import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { createHash } from "node:crypto";
import worker from "../server/impossible-puzzle/worker.js";
import { circles, countHome, home, petals, turn, variant } from "../src/scripts/puzzle/geometry.js";

const player = "a".repeat(32);
const other = "b".repeat(32);
const site = "https://vickand.com";

function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(fs.readFileSync(new URL("../server/impossible-puzzle/schema.sql", import.meta.url), "utf8"));
  const prepare = (sql) => {
    let values = [];
    const statement = {
      bind: (...args) => ((values = args), statement),
      first: async () => db.prepare(sql).get(...values) ?? null,
      run: async () => db.prepare(sql).run(...values),
      all: async () => ({ results: db.prepare(sql).all(...values) }),
    };
    return statement;
  };
  // One turn away from solved, so the test can finish a round. The live positions need seven.
  const mask = turn(home, 1, 1).reduce((sum, petal) => sum + 2 ** petal, 0);
  const env = {
    DB: { prepare },
    LIMIT: { limit: async () => ({ success: true }) },
    SEED: "test",
    BASES: mask.toString(36),
    ORIGINS: site,
  };
  const call = async (path, body, origin = site) => {
    const response = await worker.fetch(
      new Request("https://api.test" + path, {
        method: body ? "POST" : "GET",
        headers: { Origin: origin },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      env,
    );
    return { status: response.status, data: response.status === 200 ? await response.json() : null };
  };
  return { db, call, env };
}

// Finds the one turn that solves it, then pads to the seven moves the server requires.
function solution(state) {
  for (let circle = 0; circle < 7; circle++)
    for (let steps = 1; steps < 6; steps++)
      if (countHome(turn(state, circle, steps)) === 6)
        return [[circle, steps], ...Array.from({ length: 6 }, () => [0, 1])];
}

test("the board has 42 petals and a full turn changes nothing", () => {
  assert.equal(petals.length, 42);
  assert.equal(new Set(circles.flat(2)).size, 42);
  const state = [0, 5, 11, 20, 33, 41];
  for (let circle = 0; circle < 7; circle++) assert.deepEqual(turn(turn(state, circle, 2), circle, 4), state);
  for (let n = 0; n < 12; n++) assert.equal(countHome(variant(home, n)), 6);
});

test("a finished round is saved once, with the server's time", async () => {
  const { db, call } = setup();
  const { data } = await call("/start", { player });
  db.exec("UPDATE rounds SET started = started - 60000");
  const moves = solution(data.petals);
  const first = await call("/finish", { id: data.id, player, moves });
  assert.equal(first.data.moves, 7);
  assert.ok(first.data.ms >= 60000 && first.data.ms < 62000);
  assert.equal(first.data.others, 0);
  const again = await call("/finish", { id: data.id, player, moves: [...moves, [0, 1]] });
  assert.equal(again.data.moves, 7);
  assert.equal((await call("/today")).data.best.moves, 7);
});

test("false claims are refused", async () => {
  const { db, call } = setup();
  const { data } = await call("/start", { player });
  const moves = solution(data.petals);
  assert.equal((await call("/finish", { id: data.id, player, moves })).status, 400, "faster than a hand");
  db.exec("UPDATE rounds SET started = started - 60000");
  const wrong = Array.from({ length: 7 }, () => [0, 1]);
  assert.equal((await call("/finish", { id: data.id, player, moves: wrong })).status, 400, "not solved");
  assert.equal((await call("/finish", { id: data.id, player, moves: [[0, 9]] })).status, 400, "no such turn");
  assert.equal((await call("/finish", { id: data.id, player: other, moves })).status, 400, "someone else's round");
  assert.equal((await call("/start", { player }, "https://example.com")).status, 404, "another site");
  db.exec("UPDATE rounds SET started = started - 300000");
  assert.equal((await call("/finish", { id: data.id, player, moves })).data.late, true);
});

test("a reload keeps the clock, a new round brings a new puzzle", async () => {
  const { db, call } = setup();
  const first = (await call("/start", { player })).data;
  db.exec("UPDATE rounds SET started = started - 100000");
  const reload = (await call("/start", { player })).data;
  assert.equal(reload.id, first.id);
  assert.ok(reload.left <= 200000);
  assert.deepEqual((await call("/start", { player: other })).data.petals, first.petals, "same first puzzle for all");
  db.exec("UPDATE rounds SET started = started - 300000");
  assert.notEqual((await call("/start", { player })).data.id, first.id);
});

test("ranking goes by moves, then time, and test links stay apart", async () => {
  const { db, call } = setup();
  const add = (id, scope, who, moves, ms) =>
    db
      .prepare("INSERT INTO rounds VALUES (?, ?, ?, ?, 0, ?, ?, ?)")
      .run(id, scope, new Date().toISOString().slice(0, 10), who, Date.now() - 400000, moves, ms);
  add("1", "live", "p1", 7, 1000);
  add("2", "live", "p2", 8, 1000);
  add("3", "live", "p3", null, null);
  add("4", "live", "p3", 7, 250000);
  add("5", "live", "p4", null, null);
  add("6", "test", "p5", 20, 1000);
  const { data } = await call("/start", { player });
  db.prepare("UPDATE rounds SET started = started - 60000 WHERE id = ?").run(data.id);
  const result = (await call("/finish", { id: data.id, player, moves: solution(data.petals) })).data;
  assert.equal(result.others, 4);
  assert.equal(result.beaten, 3);
  const preview = "https://vickand-site-git-impossible-puzzle-x.vercel.app";
  assert.equal((await call("/today", null, preview)).data.best.moves, 20);
});

test("results are deleted within a week", async () => {
  const { db, env } = setup();
  for (let age = 0; age < 9; age++)
    db.prepare("INSERT INTO rounds VALUES (?, 'live', date('now', ?), 'p', 0, 0, 7, 1000)").run(
      String(age),
      `-${age} days`,
    );
  await worker.scheduled({}, env);
  const left = db.prepare("SELECT id FROM rounds ORDER BY id").all();
  assert.deepEqual(
    left.map((row) => row.id),
    ["0", "1", "2", "3", "4", "5"],
  );
});

test("daily totals outlive the results, and only the key opens them", async () => {
  const { db, env } = setup();
  env.STATS_HASH = createHash("sha256").update("key").digest("hex");
  const add = (id, scope, age, who, moves, ms) =>
    db
      .prepare("INSERT INTO rounds VALUES (?, ?, date('now', ?), ?, 0, 0, ?, ?)")
      .run(id, scope, `-${age} days`, who, moves, ms);
  add("1", "live", 6, "p1", 9, 80000);
  add("2", "live", 6, "p1", 9, 70000);
  add("3", "live", 6, "p2", null, null);
  add("4", "live", 1, "p1", null, null);
  add("5", "live", 0, "p1", 12, 60000);
  add("6", "test", 6, "p3", 7, 1000);
  await worker.scheduled({}, env);
  await worker.scheduled({}, env);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM days").get().n, 2, "today is not closed yet");
  const get = (path, key) =>
    worker.fetch(new Request("https://api.test" + path, { headers: { Authorization: "Bearer " + key } }), env);
  assert.equal((await get("/stats/data", "wrong")).status, 404);
  assert.equal((await get("/stats/data", "")).status, 404);
  const { days } = await (await get("/stats/data", "key")).json();
  assert.deepEqual(
    days.map((d) => [d.players, d.rounds, d.solved, d.solvers, d.moves, d.ms]),
    [
      [1, 1, 1, 1, 12, 60000],
      [1, 1, 0, 0, null, null],
      [2, 3, 2, 1, 9, 70000],
    ],
  );
  assert.ok(!JSON.stringify(days).includes("p1"));
  assert.match(await (await get("/stats", "")).text(), /Impossible puzzle/);
});
