import assert from "node:assert/strict";
import { tick, type BrainPlayer, type BrainSkin } from "./brain.ts";
import { FLOORS, validate } from "./map.ts";
import { filterLine } from "./filter.ts";

for (const rows of FLOORS) validate(rows);

function arena() {
  return Array.from({ length: 30 }, (_, z) => {
    let s = "";
    for (let x = 0; x < 30; x++) s += x === 0 || z === 0 || x === 29 || z === 29 || x === 10 ? "#" : ".";
    return s;
  });
}

const map = arena();
let morphs = 0;
for (let trial = 0; trial < 100; trial++) {
  const now0 = 100_000;
  const skin: BrainSkin = {
    x: 5,
    z: 17,
    mode: "stalk",
    as: null,
    voiceAt: 0,
    runAt: 0,
    until: 0,
  };
  const players: BrainPlayer[] = [
    { id: "a", x: 36, z: 17, alive: true, hidden: false, lastMove: now0 },
    { id: "b", x: 44, z: 17, alive: true, hidden: false, lastMove: now0 },
    { id: "idle", x: 50, z: 17, alive: true, hidden: false, lastMove: now0 - 20_000 },
  ];
  let guard = 0;
  while (skin.mode === "stalk" && guard < 40) {
    tick(map, [{ x: 5, z: 17 }], skin, players, now0 + guard * 50, 0.05, () => {});
    guard++;
  }
  assert.equal(skin.mode, "morph", "trial " + trial + " stayed " + skin.mode);
  assert.notEqual(skin.as, "idle");
  for (const p of players) {
    if (!p.alive) continue;
    const dist = Math.hypot(skin.x - p.x, skin.z - p.z);
    assert.ok(dist > 15, "morph at " + dist);
  }
  morphs++;
}
assert.equal(morphs, 100);

{
  const now0 = 50_000;
  const skin: BrainSkin = { x: 5, z: 17, mode: "stalk", as: null, voiceAt: 0, runAt: 0, until: 0 };
  const players: BrainPlayer[] = [
    { id: "near", x: 8, z: 17, alive: true, hidden: false, lastMove: now0 },
    { id: "far", x: 40, z: 17, alive: true, hidden: false, lastMove: now0 },
  ];
  for (let i = 0; i < 30; i++) tick(map, [{ x: 5, z: 17 }], skin, players, now0, 0.05, () => {});
  assert.notEqual(skin.mode, "morph");
  assert.notEqual(skin.mode, "mimic");
}

const keep = filterLine("Kde jsi?");
assert.equal(keep.keep, true);
assert.equal(keep.type, "otazka");
assert.ok(keep.score >= 6);
const call = filterLine("Pojď sem");
assert.equal(call.keep, true);
const leak = filterLine("jmenuji se Novák a bydlím v Brně 777123456");
assert.equal(leak.keep, false);
const junk = filterLine("asdf");
assert.equal(junk.keep, false);

console.log("brain+map+filter ok");
