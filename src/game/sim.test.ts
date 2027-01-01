import { buttonAt } from "./shopAim.ts";
import assert from "node:assert/strict";
import { Sim } from "./sim.ts";
import type { InputCmd } from "./types.ts";

function cmd(partial: Partial<InputCmd> = {}): InputCmd {
  return {
    ax: 0,
    az: 0,
    yaw: 0,
    pitch: 0,
    sprint: false,
    posture: 0,
    use: false,
    shoot: false,
    photo: false,
    flare: false,
    drop: false,
    radio: false,
    adrenalin: false,
    slot: -1,
    buy: "",
    ...partial,
  };
}

const sim = new Sim([{ id: "p", name: "A", model: 0 }]);
const move = cmd({ az: 1 });
const inputs = new Map([["p", move]]);
const z0 = sim.players[0].z;
const x0 = sim.players[0].x;
for (let i = 0; i < 20; i++) sim.step(0.05, inputs);
assert.ok(sim.players[0].z < z0 - 1, "W should move toward -Z, z " + sim.players[0].z + " from " + z0);
assert.ok(Math.abs(sim.players[0].x - x0) < 0.25, "W should not strafe");

move.az = 0;
move.ax = -1;
move.yaw = 0;
const x1 = sim.players[0].x;
for (let i = 0; i < 20; i++) sim.step(0.05, inputs);
assert.ok(sim.players[0].x < x1 - 0.8, "A should strafe left (-X at yaw 0), x " + sim.players[0].x);

let stood = sim.players[0].lastMove;
const x2 = sim.players[0].x;
const z2 = sim.players[0].z;
move.ax = 0;
move.yaw = 1.2;
for (let i = 0; i < 10; i++) sim.step(0.05, inputs);
assert.equal(sim.players[0].lastMove, stood, "look must not refresh lastMove");
assert.ok(Math.hypot(sim.players[0].x - x2, sim.players[0].z - z2) < 0.05);

{
  const bag = new Sim([{ id: "p", name: "A", model: 0 }]);
  const p = bag.players[0];
  bag.loots = Array.from({ length: 9 }, (_, i) => ({
    id: 100 + i,
    name: "hrnek",
    value: 10,
    heavy: false,
    x: p.x,
    z: p.z,
  }));
  const use = cmd({ use: true });
  const inp = new Map([["p", use]]);
  for (let i = 0; i < 9; i++) {
    use.use = true;
    bag.step(0.05, inp);
  }
  assert.equal(p.inv.length, 6, "seventh slot needs a bag");
  assert.equal(bag.loots.length, 3);
  bag.bank = 0;
  bag.round = "ride";
  bag.until = bag.now + 60_000;
  bag.step(0.05, new Map([["p", cmd({ buy: "gun" })]]));
  assert.equal(p.gunUntil, 0, "purchase without money fails");
  assert.equal(bag.bank, 0);
  bag.bank = 200;
  bag.step(0.05, new Map([["p", cmd({ buy: "bag" })]]));
  assert.equal(p.slots, 8);
  assert.equal(bag.bank, 80);
  bag.round = "floor";
  for (let i = 0; i < 4; i++) bag.step(0.05, new Map([["p", cmd({ use: true })]]));
  assert.equal(p.inv.length, 8, "bag holds eight");
  assert.equal(bag.loots.length, 1, "ninth still stays on the floor");
}

{
  const door = new Sim([{ id: "p", name: "A", model: 0 }]);
  const p = door.players[0];
  assert.equal(door.round, "floor");
  door.bank = 0;
  door.step(0.05, new Map([["p", cmd({ use: true })]]));
  assert.equal(door.round, "floor", "elevator waits for the quota");
  door.bank = door.quota;
  door.loots = [];
  p.x = buttonAt(door.elevator).x;
  p.z = buttonAt(door.elevator).z;
  door.step(0.05, new Map([["p", cmd({ use: true })]]));
  assert.equal(door.round, "closing");
  door.round = "floor";
  door.bank = door.quota;
  door.step(0.05, new Map([["p", cmd({ buy: "gun" })]]));
  assert.equal(p.gunUntil, 0, "quota is not spendable");
  door.bank = door.quota + 90;
  door.step(0.05, new Map([["p", cmd({ buy: "gun" })]]));
  assert.ok(p.gunUntil > door.now - 1000, "surplus buys the gun");
  assert.equal(door.bank, door.quota);
}

console.log("sim controls ok", { x: sim.players[0].x, z: sim.players[0].z });
