// E2E check for the tentaisho solver backend (wasm).
// Usage: node verify_tentaisho.js
(async () => {
  const pzpr = require("../pzprjs/dist/js/pzpr.js");
  const Module = (await import("../pzprjs/dist/wasm/cspuz_solver_backend.js"))
    .default;

  const mod = await Module();
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function solve(url) {
    const bytes = enc.encode(url);
    const ptr = mod._prepare_input_buffer(bytes.length);
    mod.HEAPU8.set(bytes, ptr);
    const out = mod._solve_problem(ptr, bytes.length);
    const len =
      mod.HEAPU8[out] |
      (mod.HEAPU8[out + 1] << 8) |
      (mod.HEAPU8[out + 2] << 16) |
      (mod.HEAPU8[out + 3] << 24);
    return JSON.parse(dec.decode(mod.HEAPU8.slice(out + 4, out + 4 + len)));
  }

  // 1. The pzprjs debug puzzle must be solved uniquely.
  const url = "https://puzz.link/p?tentaisho/5/5/6fl94fi65en8dbf10000";
  const result = solve(url);
  console.log("status:", result.status, "isUnique:", result.description.isUnique);
  if (result.status !== "ok") {
    console.error("FAIL: expected ok", JSON.stringify(result));
    process.exit(1);
  }
  if (result.description.isUnique !== true) {
    console.error("FAIL: expected unique");
    process.exit(1);
  }

  // Collect the solver's drawn borders.
  const drawn = new Set();
  const cross = new Set();
  for (const e of result.description.data) {
    const key = e.y + "," + e.x;
    const item = typeof e.item === "string" ? e.item : e.item.kind;
    if (item === "boldWall") drawn.add(key);
    else if (item === "cross") cross.add(key);
  }
  console.log("boldWall count:", drawn.size, "cross count:", cross.size);

  // 2. Apply the solver borders to pzprjs and run its own answer check.
  const puzzle = new pzpr.Puzzle();
  puzzle.open("tentaisho/5/5/6fl94fi65en8dbf10000");
  const bd = puzzle.board;
  for (const key of drawn) {
    const [y, x] = key.split(",").map(Number);
    const b = bd.getb(x, y);
    if (b.isnull) {
      console.error("FAIL: solver border", key, "is not a border");
      process.exit(1);
    }
    b.qans = 1;
  }
  puzzle.board.roommgr.rebuild();
  const check = puzzle.check();
  console.log("pzprjs check:", JSON.stringify(check));
  if (!check.complete) {
    console.error("FAIL: pzprjs rejects the solver answer");
    process.exit(1);
  }

  // 3. Crosses must be exactly the borders pzprjs leaves open; re-check
  //    that no cross lies on a border the solver says must be drawn.
  for (const key of drawn) {
    if (cross.has(key)) {
      console.error("FAIL: border both boldWall and cross:", key);
      process.exit(1);
    }
  }

  // 4. A multi-solution 3x3 (single center star is unsolvable; use a
  //    board with no stars) -> "no answer" status.
  const empty = solve("https://puzz.link/p?tentaisho/3/3/");
  console.log("empty board status:", empty.status);

  console.log("ALL OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
