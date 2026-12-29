// The board: seven overlapping circles on a triangular lattice, sharing 42 petals.
// Used by the page and by the score server, so both agree on what a turn does.
const key = (a, b) => ((a[0] - b[0] || a[1] - b[1]) < 0 ? `${a}|${b}` : `${b}|${a}`);
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
// Clockwise on screen, 60 degrees apart.
const around = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];

export const petals = [];
const index = {};
for (let q = -2; q <= 2; q++)
  for (let r = -2; r <= 2; r++)
    for (const step of [
      [0, 1],
      [1, -1],
      [1, 0],
    ]) {
      const from = [q, r];
      const to = add(from, step);
      if ([from, to].some(([a, b]) => Math.max(Math.abs(a), Math.abs(b), Math.abs(a + b)) > 2)) continue;
      index[key(from, to)] = petals.length;
      petals.push([from, to]);
    }

export const centres = [[0, 0], ...around];
// Each circle holds six petals from its middle and six along its rim; a turn moves both sets round.
export const circles = centres.map((centre) => {
  const rim = around.map((step) => add(centre, step));
  return [rim.map((point) => index[key(centre, point)]), rim.map((point, i) => index[key(point, rim[(i + 1) % 6])])];
});
export const home = circles[0][0];

export const turn = (state, circle, steps) =>
  state.map((petal) => {
    for (const ring of circles[circle]) {
      const at = ring.indexOf(petal);
      if (at >= 0) return ring[(at + steps + 6) % 6];
    }
    return petal;
  });
export const countHome = (state) => state.filter((petal) => home.includes(petal)).length;

const move = (state, map) => state.map((petal) => index[key(...petals[petal].map(map))]);
// The board looks the same after a sixth of a turn or in a mirror, which gives 12 variants of one position.
export const variant = (state, n) => {
  let result = n >= 6 ? move(state, ([q, r]) => [r, q]) : state;
  for (let i = 0; i < n % 6; i++) result = move(result, ([q, r]) => [-r, q + r]);
  return result;
};
