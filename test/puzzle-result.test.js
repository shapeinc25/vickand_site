import test from "node:test";
import assert from "node:assert/strict";
import { handler, read } from "../server/impossible-puzzle/result.js";

const get = (query) => handler(new Request("https://vickand.com/api/puzzle-result/?" + query));

test("a result code is read, and anything else is refused", () => {
  assert.deepEqual(read("25-108-94"), { moves: 25, seconds: 108, rank: 94 });
  assert.equal(read("25-108-f").rank, "f");
  for (const bad of ["", null, "6-10-f", "25-301-f", "25-10-101", "25-10-<b>", "a-b-c"]) assert.equal(read(bad), null);
});

test("a shared link previews the banner and leads to the puzzle", async () => {
  const html = await get("code=21-108-94&lang=ru").text();
  assert.match(html, /Невозможная головоломка: 21 ход, 1:48/);
  assert.match(html, /og:image" content="https:\/\/vickand\.com\/ru\/impossiblepuzzle\/r\/21-108-94\/banner\.png"/);
  assert.match(html, /location\.replace\("\/ru\/impossiblepuzzle\/"\)/);
  assert.equal(get("code=<script>").headers.get("Location"), "/impossiblepuzzle/");
});

test("every language draws its banner", async () => {
  for (const lang of ["en", "ru", "uk", "constructor"])
    for (const code of ["1000-300-100", "22-5-f", "7-60-x"]) {
      const response = get(`code=${code}&lang=${lang}&banner=1`);
      assert.equal(response.headers.get("Content-Type"), "image/png");
      assert.deepEqual([...new Uint8Array(await response.arrayBuffer()).slice(1, 4)], [80, 78, 71]);
    }
});
