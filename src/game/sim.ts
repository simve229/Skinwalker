import { C, los, move, reveal, sees, tick, type BrainPlayer, type BrainSkin } from "./brain.ts";
import { FLOORS, brainMap, lockerSpot, readMarkers } from "./map.ts";
import { perks } from "./abilities.ts";
import { BUTTON_REACH, buttonAt, cabinPlacement } from "./shopAim.ts";
import {
  FLOOR_COUNT,
  MOVE_EPS,
  SHOP,
  SPRINT,
  STAMINA,
  STAMINA_REGEN,
  WALK,
  quotaFor,
  surplusOf,
  type GameEvent,
  type InputCmd,
  type InvItem,
  type LootItem,
  type PlayerSnap,
  type RoundPhase,
  type ShopKey,
  type SkinSnap,
  type Snap,
} from "./types.ts";

const USE = 1.8;
const PICK = 6;
const BODY = 0.32;
const DT_SHOOT = 450;
const DT_PHOTO = 700;

const TIERS: { p: number; min: number; max: number; heavy: boolean; names: string[] }[] = [
  { p: 0.67, min: 10, max: 25, heavy: false, names: ["plechovka", "hrnek", "klíče", "kniha"] },
  { p: 0.25, min: 30, max: 60, heavy: false, names: ["rádio", "hodiny", "foťák", "lampa"] },
  { p: 0.05, min: 100, max: 150, heavy: true, names: ["trezor", "socha"] },
  // poklady: vzácné, drahé a lehké
  { p: 0.03, min: 70, max: 95, heavy: false, names: ["zlatá cihla", "koruna", "diamant"] },
];

type Player = PlayerSnap & {
  recX: number;
  recZ: number;
  nextShot: number;
  nextPhoto: number;
  sprintLock: boolean;
  adrUntil: number;
  deadAt: number;
};

const emptyCmd = (): InputCmd => ({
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
});

function dist(a: { x: number; z: number }, b: { x: number; z: number }) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function heading(yaw: number) {
  return {
    fx: -Math.sin(yaw),
    fz: -Math.cos(yaw),
    rx: Math.cos(yaw),
    rz: -Math.sin(yaw),
  };
}

function cellAt(x: number, z: number) {
  return [Math.floor(x / 2), Math.floor(z / 2)] as const;
}

function blocked(rows: readonly string[], x: number, z: number, selfHidden = false) {
  const r = BODY;
  const pts = [
    [x - r, z - r],
    [x + r, z - r],
    [x - r, z + r],
    [x + r, z + r],
    [x, z],
  ];
  for (const [px, pz] of pts) {
    const [cx, cz] = cellAt(px, pz);
    const ch = rows[cz]?.[cx];
    if (ch === undefined || ch === "#") return true;
    if (ch === "K" && !selfHidden) return true;
  }
  return false;
}

function slide(rows: readonly string[], x: number, z: number, dx: number, dz: number, hidden: boolean) {
  let nx = x + dx;
  let nz = z;
  if (!blocked(rows, nx, nz, hidden)) x = nx;
  nx = x;
  nz = z + dz;
  if (!blocked(rows, nx, nz, hidden)) z = nz;
  return { x, z };
}

function nearestOpen(rows: readonly string[], x: number, z: number) {
  const [cx, cz] = cellAt(x, z);
  for (let rad = 1; rad < 8; rad++) {
    for (let dz = -rad; dz <= rad; dz++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const ch = rows[cz + dz]?.[cx + dx];
        if (ch && ch !== "#" && ch !== "K") {
          return { x: (cx + dx + 0.5) * 2, z: (cz + dz + 0.5) * 2 };
        }
      }
    }
  }
  return { x, z };
}

function itemSize(i: { heavy: boolean }) {
  return i.heavy ? 2 : 1;
}

type SkinBody = BrainSkin & {
  yaw: number;
  frozenUntil: number;
  flareLatch: boolean;
  anim: number;
  calmUntil: number;
  nextShift: number;
  mimicSince: number;
  forced: boolean;
  /** Kdo ho postřelil: na toho neútočí, dokud se znovu nepromění. */
  shy?: string | null;
  apart?: { x: number; z: number; until: number } | null;
  flee: { x: number; z: number; until: number } | null;
  prevX: number;
  prevZ: number;
};

export class Sim {
  now = 0;
  floor = 1;
  mapId = 0;
  rows: string[] = FLOORS[0];
  nav: string[] = brainMap(FLOORS[0]);
  players: Player[] = [];
  loots: LootItem[] = [];
  lootSpots: { x: number; z: number }[] = [];
  lockers: { x: number; z: number }[] = [];
  spots: { x: number; z: number }[] = [];
  elevator = { x: 4, z: 4 };
  bank = 0;
  quota = 60;
  lives = 10;
  ammo = 2;
  flare: { x: number; z: number; until: number } | null = null;
  lure: { x: number; z: number; until: number } | null = null;
  phase: "play" | "end" = "play";
  round: RoundPhase = "floor";
  until = 0;
  won = false;
  skins: SkinBody[] = [];
  private nextId = 1;

  constructor(roster: { id: string; name: string; model: number; bot?: boolean }[]) {
    this.players = roster.map((p, i) => this.make(p.id, p.name, p.model, !!p.bot, i));
    this.loadFloor(Math.floor(Math.random() * FLOORS.length));
  }

  private make(id: string, name: string, model: number, bot: boolean, i: number): Player {
    return {
      id,
      name,
      model,
      x: 4,
      z: 4,
      yaw: 0,
      pitch: 0,
      alive: true,
      hidden: false,
      inElevator: false,
      stamina: STAMINA,
      carrying: false,
      heavy: false,
      speed: 0,
      posture: 0,
      bot,
      lastMove: 0,
      gone: false,
      slots: 6 + perks(model).extraSlots,
      sel: 0,
      inv: [],
      film: 0,
      flares: 0,
      adrenalin: perks(model).startAdrenalin,
      radio: 0,
      gunUntil: 0,
      flareFreeUntil: 0,
      filmFreeUntil: 0,
      stunUntil: 0,
      recX: 4,
      recZ: 4,
      nextShot: 0,
      nextPhoto: 0,
      sprintLock: false,
      adrUntil: 0,
      deadAt: 0,
    };
  }

  private used(p: Player) {
    return p.inv.reduce((n, i) => n + itemSize(i), 0);
  }

  private rosterCount() {
    return this.players.filter((p) => !p.gone).length || 1;
  }

  private randomFloor() {
    const n = FLOORS.length;
    if (n < 2) return 0;
    let id = Math.floor(Math.random() * n);
    if (id === this.mapId) id = (id + 1) % n;
    return id;
  }

  private loadFloor(mapId: number) {
    this.mapId = mapId % FLOORS.length;
    this.rows = FLOORS[this.mapId];
    this.nav = brainMap(this.rows);
    const m = readMarkers(this.rows);
    this.spots = m.spots;
    this.lockers = m.lockers;
    this.elevator = m.elevator;
    this.lootSpots = m.loots;
    this.quota = quotaFor(this.rosterCount(), this.floor);
    this.spawnLoot();
    this.flare = null;
    this.lure = null;
    this.round = "floor";
    this.until = 0;
    const ranked = [...this.spots].sort((a, b) => dist(b, this.elevator) - dist(a, this.elevator));
    const a = ranked[0] ?? { x: 30, z: 30 };
    const b = [...ranked.slice(0, Math.ceil(ranked.length / 2))].sort((p, q) => dist(q, a) - dist(p, a))[0] ??
      { x: a.x + 20, z: a.z + 12 };
    this.skins = [this.blankSkin(a.x, a.z, 7000), this.blankSkin(b.x, b.z, 12000)];
    this.players.forEach((p, i) => {
      const cab = cabinPlacement(this.elevator);
      const n = Math.max(1, this.players.length);
      const ix = (i - (n - 1) / 2) * 0.75;
      const iz = cab.depth * 0.22;
      const cos = Math.cos(cab.yaw);
      const sin = Math.sin(cab.yaw);
      p.x = cab.x + ix * cos + iz * sin;
      p.z = cab.z - ix * sin + iz * cos;
      p.yaw = cab.yaw;
      p.hidden = false;
      p.speed = 0;
      p.recX = p.x;
      p.recZ = p.z;
      p.lastMove = this.now;
      p.stamina = STAMINA;
      p.sprintLock = false;
      if (blocked(this.rows, p.x, p.z, false)) {
        const o = nearestOpen(this.rows, this.elevator.x, this.elevator.z);
        p.x = o.x;
        p.z = o.z;
        p.recX = p.x;
        p.recZ = p.z;
      }
      const [cx, cz] = cellAt(p.x, p.z);
      p.inElevator = this.rows[cz]?.[cx] === "E";
      p.carrying = p.inv.length > 0;
      p.heavy = p.inv.some((it) => it.heavy);
    });
  }

  private spawnLoot() {
    // Rozházet po celé mapě: nejdřív po jednom místu z každé místnosti v náhodném pořadí.
    const room = (p: { x: number; z: number }) =>
      `${Math.floor((p.x / 2 - 1) / 11)}:${Math.floor((p.z / 2 - 1) / 11)}`;
    const shuffled = [...this.lootSpots].sort(() => Math.random() - 0.5);
    const first = new Map<string, (typeof shuffled)[number]>();
    for (const p of shuffled) if (!first.has(room(p))) first.set(room(p), p);
    const firsts = new Set(first.values());
    // pop() bere od konce, proto jdou první místa z místností až nakonec.
    const free = [...shuffled.filter((p) => !firsts.has(p)), ...firsts];
    this.loots = [];
    while (free.length && this.loots.length < 18) {
      let r = Math.random();
      const t = TIERS.find((tier) => (r -= tier.p) < 0) ?? TIERS[0];
      const value = t.min + Math.floor(Math.random() * (t.max - t.min + 1));
      const name = t.names[Math.floor(Math.random() * t.names.length)];
      const pos = free.pop();
      if (!pos) break;
      this.loots.push({ id: this.nextId++, ...pos, name, value, heavy: t.heavy });
    }
  }

  step(dt: number, inputs: Map<string, InputCmd>): GameEvent[] {
    const events: GameEvent[] = [];
    if (this.phase !== "play") return events;
    this.now += dt * 1000;

    for (const p of this.players) {
      if (p.bot) this.driveBot(p);
      const cmd = inputs.get(p.id) ?? emptyCmd();
      this.apply(p, cmd, dt, events);
      if (p.bot && this.botPickUp) {
        this.botPickUp = false;
        this.pickUp(p, events);
      }
      cmd.use = false;
      cmd.shoot = false;
      cmd.photo = false;
      cmd.flare = false;
      cmd.drop = false;
      cmd.radio = false;
      cmd.adrenalin = false;
      cmd.buy = "";
    }

    if (this.flare && this.now > this.flare.until) this.flare = null;
    if (this.lure && this.now > this.lure.until) this.lure = null;
    for (const s of this.skins) {
      if (this.flare && dist(s, this.flare) < 6) {
        if (!s.flareLatch) {
          s.frozenUntil = Math.max(s.frozenUntil, this.now + 3000);
          s.flareLatch = true;
          events.push({ t: "flare", id: "skin" });
        }
      } else s.flareLatch = false;
    }

    const aliveBefore = new Map(this.players.map((p) => [p.id, p.alive]));
    const brainPlayers: BrainPlayer[] = this.players
      .filter((p) => !p.gone)
      .map((p) => ({
        id: p.id,
        x: p.x,
        z: p.z,
        alive: p.alive,
        hidden: p.hidden || p.gone,
        inElevator: p.inElevator,
        lastMove: p.lastMove,
      }));
    const emit = (ev: "killed" | "mimic", id: string) => {
      if (ev === "killed") {
        const pl = this.players.find((p) => p.id === id);
        if (pl?.alive) {
          pl.alive = false;
          pl.hidden = false;
          pl.deadAt = this.now;
        }
      }
      events.push(ev === "killed" ? { t: "killed", id } : { t: "mimic", id });
    };
    const hunting = this.round === "floor" || this.round === "closing";
    for (const s of this.skins) this.driveSkin(s, hunting, brainPlayers, dt, emit);
    for (const p of this.players) {
      const b = brainPlayers.find((o) => o.id === p.id);
      if (b && !b.alive && p.alive) {
        p.alive = false;
        p.hidden = false;
        p.deadAt = this.now;
      }
    }
    for (const p of this.players) {
      if (aliveBefore.get(p.id) && !p.alive) this.dropAll(p, false);
    }

    for (const s of this.skins) {
      const moved = Math.hypot(s.x - s.prevX, s.z - s.prevZ);
      if (moved > 0.001) {
        s.yaw = Math.atan2(-(s.x - s.prevX), -(s.z - s.prevZ));
        s.anim = moved / dt;
      } else s.anim = 0;
      s.prevX = s.x;
      s.prevZ = s.z;
      this.ownShift(s);
    }

    this.revive(events);
    this.elevatorTick(events);

    const humans = this.players.filter((p) => !p.gone && !p.bot);
    const livingHumans = humans.filter((p) => p.alive);
    if (humans.length > 0 && livingHumans.length === 0 && this.lives < 1 && this.phase === "play" && this.round !== "ride") {
      this.phase = "end";
      this.round = "lost";
      this.won = false;
      events.push({ t: "lose" });
    }

    for (const p of this.players) {
      p.carrying = p.inv.length > 0;
      p.heavy = p.inv.some((i) => i.heavy);
    }

    if (typeof globalThis !== "undefined" && (globalThis as { __QA?: boolean }).__QA) {
      const near = Math.min(...this.players.filter((p) => p.alive).map((p) => Math.min(...this.skins.map((s) => dist(p, s)))));
      if (Math.floor(this.now / 1000) !== Math.floor((this.now - dt * 1000) / 1000)) {
        const s = this.skins[0];
        console.info(`[skin] ${s?.mode} as=${s?.as ?? "-"} near=${Number.isFinite(near) ? near.toFixed(1) : "-"}`);
      }
    }
    return events;
  }

  private revive(events: GameEvent[]) {
    if (this.phase !== "play") return;
    if (this.round !== "floor" && this.round !== "closing") return;
    for (const p of this.players) {
      if (p.gone || p.alive) continue;
      if (!p.deadAt) p.deadAt = this.now;
      if (this.now - p.deadAt < 10000) continue;
      if (p.bot) {
        this.placeInCabin(p);
        p.alive = true;
        p.deadAt = 0;
        p.posture = 0;
        p.stunUntil = 0;
        continue;
      }
      if (this.lives < 1) continue;
      this.lives -= 1;
      this.placeInCabin(p);
      p.alive = true;
      p.deadAt = 0;
      p.posture = 0;
      p.stunUntil = 0;
      events.push({ t: "hide", id: p.id, on: false });
    }
  }

  private placeInCabin(p: Player) {
    const cab = cabinPlacement(this.elevator);
    p.x = cab.x + Math.sin(cab.yaw) * cab.depth * 0.18;
    p.z = cab.z + Math.cos(cab.yaw) * cab.depth * 0.18;
    p.yaw = cab.yaw;
    p.hidden = false;
    p.speed = 0;
    p.recX = p.x;
    p.recZ = p.z;
    const [cx, cz] = cellAt(p.x, p.z);
    p.inElevator = this.rows[cz]?.[cx] === "E";
    if (blocked(this.rows, p.x, p.z, false)) {
      const o = nearestOpen(this.rows, this.elevator.x, this.elevator.z);
      p.x = o.x;
      p.z = o.z;
      p.recX = p.x;
      p.recZ = p.z;
      const [bx, bz] = cellAt(p.x, p.z);
      p.inElevator = this.rows[bz]?.[bx] === "E";
    }
  }

  private elevatorTick(events: GameEvent[]) {
    if (this.round !== "closing" && this.round !== "ride") return;
    if (this.now < this.until) return;
    if (this.round === "closing") {
      for (const p of this.players) {
        if (p.alive && !p.gone && !p.inElevator) {
          this.dropAll(p, false);
          p.alive = false;
          p.hidden = false;
          p.deadAt = this.now;
          events.push({ t: "killed", id: p.id });
        }
      }
      const anyone = this.players.some((p) => p.alive && !p.gone && !p.bot);
      if (!anyone && this.lives < 1) {
        this.round = "lost";
        this.phase = "end";
        this.won = false;
        events.push({ t: "lose" });
        return;
      }
      if (!anyone) return;
      this.bank -= this.quota;
      if (this.bank < 0) this.bank = 0;
      if (this.floor >= FLOOR_COUNT) {
        this.round = "won";
        this.phase = "end";
        this.won = true;
        events.push({ t: "win" });
        return;
      }
      this.floor += 1;
      this.round = "ride";
      this.until = this.now + 3000;
      events.push({ t: "ride" });
      return;
    }
    for (const p of this.players) {
      if (!p.gone) p.alive = true;
    }
    this.loadFloor(this.randomFloor());
    events.push({ t: "floor" });
  }

  private blankSkin(x: number, z: number, shift: number): SkinBody {
    return {
      x,
      z,
      yaw: 0,
      mode: "stalk",
      as: null,
      voiceAt: 0,
      runAt: 0,
      until: 0,
      frozenUntil: 0,
      flareLatch: false,
      anim: 0,
      calmUntil: 0,
      nextShift: shift,
      mimicSince: 0,
      forced: false,
      flee: null,
      prevX: x,
      prevZ: z,
    };
  }

  private packSkin(s: SkinBody): SkinSnap {
    return {
      x: s.x,
      z: s.z,
      yaw: s.yaw,
      mode: s.mode,
      as: s.as,
      runAt: s.runAt,
      until: s.until,
      voiceAt: s.voiceAt,
      frozenUntil: s.frozenUntil,
      anim: s.anim,
      flareLatch: s.flareLatch,
    };
  }

  private driveSkin(
    s: SkinBody,
    hunting: boolean,
    brainPlayers: BrainPlayer[],
    dt: number,
    emit: (ev: "killed" | "mimic", id: string) => void,
  ) {
    if (!hunting || this.now < s.frozenUntil) return;
    if (s.mode !== "mimic") s.mimicSince = 0;
    if (s.mode === "morph" || s.mode === "mimic") s.shy = null;
    if (s.mode === "chase" && this.now >= s.until) {
      this.scareSkin(s, s);
      return;
    }
    if (this.lure) {
      this.pushSkin(s, this.lure, C.WALK, dt);
      return;
    }
    if (s.forced && s.mode === "morph") {
      const watched = brainPlayers.some(
        (p) => p.alive && !p.hidden && !p.inElevator && sees(this.nav, s, p),
      );
      if (watched && !this.skins.some((o) => o !== s && o.mode === "chase")) {
        s.forced = false;
        s.mode = "chase";
        s.as = null;
        s.runAt = this.now;
        s.until = this.now + C.CHASE;
      } else if (this.now >= s.until) {
        s.mode = "mimic";
        s.voiceAt = this.now + 4000;
        s.forced = false;
        s.mimicSince = this.now;
        return;
      } else return;
    }
    if (s.flee && this.now < s.flee.until) {
      s.mode = "stalk";
      s.as = null;
      s.forced = false;
      move(this.nav, s, s.flee, C.RUN, dt);
      return;
    }
    if (this.now < s.calmUntil) {
      s.mode = "stalk";
      s.as = null;
      s.forced = false;
      if (s.flee) move(this.nav, s, s.flee, C.WALK, dt);
      return;
    }
    // Druhý se nedrží prvního: když se potkají a nikoho nevidí, odejde jinam.
    const [first, second] = this.skins;
    if (s === second && s.mode !== "chase" && !brainPlayers.some((p) => p.alive && !p.hidden && sees(this.nav, s, p))) {
      if ((!s.apart || this.now >= s.apart.until) && dist(s, first) < 14) {
        const far = [...this.spots].sort((a, b) => dist(b, first) - dist(a, first));
        const to = far[Math.floor(Math.random() * Math.min(6, far.length))];
        s.apart = to ? { x: to.x, z: to.z, until: this.now + 8000 } : null;
      }
      if (s.apart && this.now < s.apart.until) {
        move(this.nav, s, s.apart, C.WALK, dt);
        return;
      }
    }
    const prey = s.shy ? brainPlayers.map((p) => (p.id === s.shy ? { ...p, hidden: true } : p)) : brainPlayers;
    tick(this.nav, this.spots, s, prey, this.now, dt, emit, this.skins.filter((o) => o !== s));
  }

  /** Proměna běží i když se na něj kouká. Mozek by ji jinak hned zrušil. */
  private ownShift(s: SkinBody) {
    if (this.round !== "floor" && this.round !== "closing") return;
    if (this.now < s.calmUntil || s.mode === "chase" || (s.forced && s.mode === "morph")) return;
    const alive = this.players.filter((p) => p.alive && !p.gone && !p.hidden);
    if (s.mode === "mimic") {
      if (!s.mimicSince) s.mimicSince = this.now;
      if (this.now - s.mimicSince > C.MIMIC) {
        s.mode = "stalk";
        s.as = null;
        s.mimicSince = 0;
        s.nextShift = this.now + 4000;
      }
      return;
    }
    if (s.mode !== "stalk" || this.now < s.nextShift || !alive.length) return;
    const watched = alive.some((p) => !p.inElevator && los(this.nav, s, p));
    if (watched) return;
    const who = alive[Math.floor(Math.random() * alive.length)];
    s.mode = "morph";
    s.as = who.id;
    s.until = this.now + C.MORPH;
    s.forced = true;
    s.nextShift = this.now + 14000 + Math.random() * 8000;
  }

  private scareSkin(s: SkinBody, from: { x: number; z: number }, calm = 9000) {
    s.mode = "stalk";
    s.as = null;
    s.forced = false;
    s.mimicSince = 0;
    s.calmUntil = this.now + calm;
    s.nextShift = s.calmUntil + 3000;
    const far = [...this.spots].sort((a, b) => dist(b, from) - dist(a, from))[0];
    s.flee = far ? { x: far.x, z: far.z, until: this.now + 4500 } : null;
  }

  private aimedSkin(p: Player, maxDist: number, dotMin: number) {
    let best: SkinBody | null = null;
    let bestD = maxDist;
    if (Math.abs(p.pitch) >= 0.85) return null;
    for (const s of this.skins) {
      const d = dist(p, s);
      if (d < 0.35 || d >= bestD) continue;
      if (this.aimDot(p, s) < dotMin) continue;
      if (!los(this.nav, p, s)) continue;
      best = s;
      bestD = d;
    }
    return best;
  }

  private pushSkin(s: SkinBody, to: { x: number; z: number }, speed: number, dt: number) {
    const before = s.x + s.z;
    this.stepSkin(s, to, speed, dt);
    if (Math.abs(s.x + s.z - before) > 0.02) return;
    const dx = to.x - s.x;
    const dz = to.z - s.z;
    const l = Math.hypot(dx, dz) || 1;
    this.stepSkin(s, { x: s.x - (dz / l) * 3, z: s.z + (dx / l) * 3 }, speed, dt);
  }

  private stepSkin(s: SkinBody, to: { x: number; z: number }, speed: number, dt: number) {
    const dx = to.x - s.x;
    const dz = to.z - s.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.05) return;
    const k = Math.min(1, (speed * dt) / l);
    const nx = s.x + dx * k;
    const nz = s.z + dz * k;
    const [cx, cz] = cellAt(nx, nz);
    const ch = this.nav[cz]?.[cx];
    if (ch === undefined || ch === "#" || ch === "E") return;
    s.x = nx;
    s.z = nz;
  }

  private botPickUp = false;

  /** Nejkratší cesta po mřížce: vrátí další políčko a cíl nejbližší po chodbách. */
  private route(p: Player, goals: { x: number; z: number }[]) {
    const key = (x: number, z: number) => z * 1000 + x;
    const wanted = new Map(goals.map((g) => [key(...cellAt(g.x, g.z)), g]));
    const [sx, sz] = cellAt(p.x, p.z);
    const queue: [number, number][] = [[sx, sz]];
    const from = new Map<number, number>([[key(sx, sz), -1]]);
    for (let i = 0; i < queue.length; i++) {
      const [x, z] = queue[i];
      const goal = wanted.get(key(x, z));
      if (goal) {
        let step = key(x, z);
        while (from.get(step) !== -1 && from.get(step) !== key(sx, sz)) step = from.get(step)!;
        const nx = step % 1000;
        const nz = Math.floor(step / 1000);
        return { goal, last: nx === x && nz === z, next: { x: nx * 2 + 1, z: nz * 2 + 1 } };
      }
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const nz = z + dz;
        const ch = this.rows[nz]?.[nx];
        if (ch === undefined || ch === "#" || ch === "K" || from.has(key(nx, nz))) continue;
        from.set(key(nx, nz), key(x, z));
        queue.push([nx, nz]);
      }
    }
    return null;
  }

  private driveBot(p: Player) {
    const cmd = emptyCmd();
    const home = this.round !== "floor" || p.inv.length > 0 || !this.loots.length;
    const way = this.route(p, home ? [this.elevator] : this.loots);
    if (p.alive && way) {
      if (!home && dist(p, way.goal) <= PICK && way.last) this.botPickUp = true;
      if (home && p.inElevator && p.inv.length > 0) cmd.drop = true;
      let to = way.last ? way.goal : way.next;
      // Když je moc stranou od osy políčka, nejdřív se srovná, aby nedrhl o roh.
      const [cx, cz] = cellAt(p.x, p.z);
      const mid = { x: cx * 2 + 1, z: cz * 2 + 1 };
      const sideways = Math.abs(way.next.x - mid.x) > 0.1 ? Math.abs(p.z - mid.z) : Math.abs(p.x - mid.x);
      if (!way.last && sideways > 0.45) to = mid;
      const dx = to.x - p.x;
      const dz = to.z - p.z;
      const len = Math.hypot(dx, dz);
      if (len > 0.15) {
        p.yaw = Math.atan2(-dx / len, -dz / len);
        cmd.az = 1;
      }
    }
    cmd.yaw = p.yaw;
    cmd.pitch = 0;
    (p as Player & { _bot?: InputCmd })._bot = cmd;
  }

  private apply(p: Player, cmdIn: InputCmd, dt: number, events: GameEvent[]) {
    const botCmd = (p as Player & { _bot?: InputCmd })._bot;
    const cmd = p.bot && botCmd ? botCmd : cmdIn;
    if (!p.alive || p.gone) {
      p.speed = 0;
      return;
    }
    p.pitch = Math.max(-1.35, Math.min(1.35, cmd.pitch || 0));
    if (!p.bot) p.yaw = cmd.yaw;
    if (typeof cmd.slot === "number" && cmd.slot >= 0) p.sel = cmd.slot;
    if (p.hidden) {
      p.speed = 0;
      if (cmd.use) this.toggleHide(p, events);
      return;
    }
    if ((p.stunUntil ?? 0) > this.now) {
      p.speed = 0;
      p.pitch = Math.max(-1.35, Math.min(1.35, cmd.pitch || 0));
      if (!p.bot) p.yaw = cmd.yaw;
      return;
    }

    let ax = Math.max(-1, Math.min(1, cmd.ax));
    let az = Math.max(-1, Math.min(1, cmd.az));
    const mag = Math.hypot(ax, az);
    if (mag > 1) {
      ax /= mag;
      az /= mag;
    }
    const moving = mag > 0.08;
    const posture = p.hidden ? 0 : cmd.posture === 2 ? 2 : cmd.posture === 1 ? 1 : 0;
    p.posture = posture;
    const heavy = p.inv.some((i) => i.heavy);
    const adr = this.now < p.adrUntil;
    if (p.stamina <= 0 && !adr) p.sprintLock = true;
    if (p.sprintLock && p.stamina > 1) p.sprintLock = false;
    const canSprint = posture === 0 && (!heavy || perks(p.model).heavyFree) && moving && cmd.sprint && (adr || (!p.sprintLock && p.stamina > 0));
    let speed = canSprint ? SPRINT : p.bot ? WALK * 0.75 : WALK;
    if (posture === 1) speed = 2;
    if (posture === 2) speed = 1.15;
    if (heavy && !perks(p.model).heavyFree) speed = Math.min(speed, 3.2);
    if (canSprint && !adr) p.stamina = Math.max(0, p.stamina - dt * perks(p.model).staminaDrain);
    else p.stamina = Math.min(STAMINA, p.stamina + (STAMINA / STAMINA_REGEN) * dt);

    const h = heading(p.yaw);
    const dx = (h.fx * az + h.rx * ax) * speed * dt;
    const dz = (h.fz * az + h.rz * ax) * speed * dt;
    const beforeX = p.x;
    const beforeZ = p.z;
    const next = slide(this.rows, p.x, p.z, dx, dz, false);
    p.x = next.x;
    p.z = next.z;
    p.speed = Math.hypot(p.x - beforeX, p.z - beforeZ) / Math.max(dt, 1e-4);
    if (Math.hypot(p.x - p.recX, p.z - p.recZ) >= MOVE_EPS) {
      p.lastMove = this.now;
      p.recX = p.x;
      p.recZ = p.z;
    }
    const [cx, cz] = cellAt(p.x, p.z);
    p.inElevator = this.rows[cz]?.[cx] === "E";

    if (cmd.use) this.use(p, events);
    if (cmd.drop) this.dropSelected(p, events);
    if (cmd.buy) this.buy(p, cmd.buy, events);
    if (cmd.shoot) this.shoot(p, events);
    if (cmd.photo) this.photo(p, events);
    if (cmd.flare) this.placeFlare(p, events);
    if (cmd.radio) this.useRadio(p, events);
    if (cmd.adrenalin) this.useAdr(p);
  }

  private toggleHide(p: Player, events: GameEvent[]) {
    p.hidden = false;
    const out = nearestOpen(this.rows, p.x, p.z);
    p.x = out.x;
    p.z = out.z;
    p.recX = p.x;
    p.recZ = p.z;
    const [cx, cz] = cellAt(p.x, p.z);
    p.inElevator = this.rows[cz]?.[cx] === "E";
    events.push({ t: "hide", id: p.id, on: false });
  }

  private use(p: Player, events: GameEvent[]) {
    // Pořadí: tlačítko odjezdu, loot, skříňka.
    const atButton = p.inElevator && dist(p, buttonAt(this.elevator)) <= BUTTON_REACH;
    if (atButton && this.round === "floor" && this.bank >= this.quota) {
      this.round = "closing";
      this.until = this.now + 15000;
      events.push({ t: "alarm" });
      return;
    }
    if (this.round === "floor" || this.round === "closing") {
      if (this.pickUp(p, events)) return;
    }
    const locker = this.lockers.find((k) => dist(p, k) < USE * 3 && los(this.nav, p, k));
    if (locker && this.round !== "ride") {
      p.hidden = true;
      const spot = lockerSpot(this.rows, locker);
      p.x = spot.x;
      p.z = spot.z;
      p.speed = 0;
      p.inElevator = false;
      events.push({ t: "hide", id: p.id, on: true });
    }
  }

  private pickUp(p: Player, events: GameEvent[]) {
    let best: LootItem | null = null;
    let bestD = PICK;
    for (const item of this.loots) {
      const dd = dist(p, item);
      if (dd <= bestD && los(this.nav, p, item)) {
        best = item;
        bestD = dd;
      }
    }
    if (!best) return false;
    if (this.used(p) + itemSize(best) > p.slots) return false;
    this.loots = this.loots.filter((l) => l.id !== best.id);
    p.inv.push({ name: best.name, value: best.value, heavy: best.heavy });
    events.push({ t: "pickup", id: p.id });
    return true;
  }

  private dropSelected(p: Player, events: GameEvent[]) {
    if (!p.inv.length) return;
    const i = Math.max(0, Math.min(p.sel, p.inv.length - 1));
    this.dropItem(p, i, true);
    events.push({ t: "drop", id: p.id });
  }

  private dropItem(p: Player, i: number, sell: boolean) {
    const [item] = p.inv.splice(i, 1);
    if (!item) return;
    if (sell && p.inElevator && p.alive) this.bank += Math.round(item.value * perks(p.model).sellBonus);
    else {
      const spot = this.outsideElevator(p.x, p.z);
      this.loots.push({ id: this.nextId++, ...item, x: spot.x, z: spot.z });
    }
    if (p.sel >= p.inv.length) p.sel = Math.max(0, p.inv.length - 1);
  }

  private outsideElevator(x: number, z: number) {
    const [cx, cz] = cellAt(x, z);
    if (this.rows[cz]?.[cx] !== "E") return { x, z };
    let best: { x: number; z: number } | null = null;
    let bestD = Infinity;
    for (let zc = 1; zc < this.rows.length - 1; zc++) {
      const row = this.rows[zc];
      for (let xc = 1; xc < row.length - 1; xc++) {
        const ch = row[xc];
        if (ch === "#" || ch === "E" || ch === "K") continue;
        const spot = { x: (xc + 0.5) * 2, z: (zc + 0.5) * 2 };
        const dd = dist(spot, { x, z });
        if (dd < bestD) {
          best = spot;
          bestD = dd;
        }
      }
    }
    return best ?? { x, z };
  }

  private dropAll(p: Player, sell: boolean) {
    while (p.inv.length) this.dropItem(p, p.inv.length - 1, sell);
  }

  private buy(p: Player, key: string, events: GameEvent[]) {
    if (this.round === "lost" || this.round === "won" || !p.alive || p.gone || !p.inElevator) return;
    if (!(key in SHOP)) return;
    const shopKey = key as ShopKey;
    const price = SHOP[shopKey];
    if (surplusOf(this.bank, this.quota, this.round) < price) return;
    const until = this.now + 5 * 60 * 1000;
    if (shopKey === "gun") p.gunUntil = until;
    else if (shopKey === "flares") p.flareFreeUntil = until;
    else if (shopKey === "film") p.filmFreeUntil = until;
    else if (shopKey === "bag") {
      const max = 8 + perks(p.model).extraSlots;
      if (p.slots >= max) return;
      p.slots = max;
    } else if (shopKey === "adrenalin") p.adrenalin += 1;
    else if (shopKey === "radio") p.radio += 1;
    else if (shopKey === "ammo") this.ammo += 3;
    else if (shopKey === "life") this.lives += 1;
    else return;
    this.bank -= price;
    events.push({ t: "buy", id: p.id, key: shopKey });
  }

  private aimDot(p: Player, target: { x: number; z: number }) {
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const h = heading(p.yaw);
    return (dx / len) * h.fx + (dz / len) * h.fz;
  }

  private shoot(p: Player, events: GameEvent[]) {
    if (this.now < p.nextShot || this.round === "ride") return;
    const freeGun = this.now < p.gunUntil;
    if (!freeGun && this.ammo <= 0) {
      p.nextShot = this.now + 280;
      events.push({ t: "shot", id: p.id, hit: false, dry: true });
      return;
    }
    p.nextShot = this.now + DT_SHOOT;
    if (!freeGun) this.ammo -= 1;
    let victim: Player | null = null;
    let best = 16;
    if (Math.abs(p.pitch) < 0.85) {
      for (const other of this.players) {
        if (other.id === p.id || !other.alive || other.hidden || other.gone) continue;
        const d = dist(p, other);
        if (d < 0.35 || d >= best) continue;
        if (this.aimDot(p, other) < 0.88) continue;
        if (!los(this.nav, p, other)) continue;
        victim = other;
        best = d;
      }
    }
    if (victim) victim.stunUntil = this.now + 3000;
    const hitSkin = this.aimedSkin(p, 15, 0.92);
    if (hitSkin) {
      this.scareSkin(hitSkin, p, perks(p.model).calmMs);
      hitSkin.shy = p.id;
    }
    events.push({ t: "shot", id: p.id, hit: !!hitSkin || !!victim, victim: victim?.id });
  }

  private photo(p: Player, events: GameEvent[]) {
    const freeFilm = this.now < p.filmFreeUntil;
    if ((!freeFilm && p.film <= 0) || this.now < p.nextPhoto || this.round === "ride") return;
    p.nextPhoto = this.now + DT_PHOTO;
    if (!freeFilm) p.film -= 1;
    const hitSkin = this.aimedSkin(p, 8, 0.8);
    if (hitSkin) {
      // Focením ho vyprovokuje znovu.
      hitSkin.shy = null;
      this.skins.some((o) => o !== hitSkin && o.mode === "chase") || reveal(hitSkin, this.now);
      events.push({ t: "reveal" });
    }
    events.push({ t: "photo", id: p.id, hit: !!hitSkin });
  }

  private placeFlare(p: Player, events: GameEvent[]) {
    const freeFlare = this.now < p.flareFreeUntil;
    if ((!freeFlare && p.flares <= 0) || this.round === "ride") return;
    if (!freeFlare) p.flares -= 1;
    this.flare = { x: p.x, z: p.z, until: this.now + 3000 };
    for (const s of this.skins) {
      if (dist(s, p) < 6) s.frozenUntil = Math.max(s.frozenUntil, this.now + 3000);
    }
    events.push({ t: "flare", id: p.id });
  }

  private useRadio(p: Player, events: GameEvent[]) {
    if (p.radio <= 0 || this.round === "ride") return;
    p.radio -= 1;
    this.lure = { x: p.x, z: p.z, until: this.now + 5000 };
    events.push({ t: "flare", id: p.id });
  }

  private useAdr(p: Player) {
    if (p.adrenalin <= 0 || this.now < p.adrUntil) return;
    p.adrenalin -= 1;
    p.adrUntil = this.now + perks(p.model).adrenalinMs;
    p.sprintLock = false;
    p.stamina = STAMINA;
  }

  snapshot(events: GameEvent[]): Snap {
    return {
      now: this.now,
      floor: this.floor,
      mapId: this.mapId,
      phase: this.phase,
      round: this.round,
      until: this.until,
      won: this.won,
      bank: this.bank,
      quota: this.quota,
      lives: this.lives,
      ammo: this.ammo,
      flare: this.flare ? { ...this.flare } : null,
      elevator: { ...this.elevator },
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        model: p.model,
        x: p.x,
        z: p.z,
        yaw: p.yaw,
        pitch: p.pitch,
        alive: p.alive,
        hidden: p.hidden,
        inElevator: p.inElevator,
        stamina: p.stamina,
        carrying: p.inv.length > 0,
        heavy: p.inv.some((i) => i.heavy),
        speed: p.speed,
        posture: p.posture,
        bot: p.bot,
        lastMove: p.lastMove,
        gone: p.gone,
        slots: p.slots,
        sel: p.sel,
        inv: p.inv.map((i) => ({ ...i })),
        film: p.film,
        flares: p.flares,
        adrenalin: p.adrenalin,
        radio: p.radio,
        gunUntil: p.gunUntil,
        flareFreeUntil: p.flareFreeUntil,
        filmFreeUntil: p.filmFreeUntil,
        stunUntil: p.stunUntil ?? 0,
      })),
      skin: this.packSkin(this.skins[0]),
      skins: this.skins.map((s) => this.packSkin(s)),
      loots: this.loots.map((l) => ({ ...l })),
      lockers: this.lockers.map((l) => ({ ...l })),
      events,
    };
  }

  restore(s: Snap) {
    this.now = s.now;
    this.floor = s.floor;
    this.mapId = s.mapId;
    this.rows = FLOORS[this.mapId] ?? FLOORS[0];
    this.nav = brainMap(this.rows);
    this.phase = s.phase;
    this.round = s.round;
    this.until = s.until;
    this.won = s.won;
    this.bank = s.bank;
    this.quota = s.quota;
    this.lives = s.lives ?? 10;
    this.ammo = s.ammo;
    this.flare = s.flare ? { ...s.flare } : null;
    this.elevator = { ...s.elevator };
    this.loots = s.loots.map((l) => ({ ...l }));
    this.lockers = s.lockers.map((l) => ({ ...l }));
    const m = readMarkers(this.rows);
    this.spots = m.spots;
    this.lootSpots = m.loots;
    const incoming = s.skins?.length ? s.skins : [s.skin];
    this.skins = incoming.map((raw, i) => {
      const body = this.blankSkin(raw.x, raw.z, 8000 + i * 5000);
      body.yaw = raw.yaw;
      body.mode = raw.mode;
      body.as = raw.as;
      body.runAt = raw.runAt;
      body.until = raw.until;
      body.voiceAt = raw.voiceAt;
      body.frozenUntil = raw.frozenUntil;
      body.anim = raw.anim;
      body.flareLatch = raw.flareLatch;
      return body;
    });
    this.players = s.players.map((p) => ({
      ...p,
      inv: p.inv.map((i) => ({ ...i })),
      recX: p.x,
      recZ: p.z,
      nextShot: 0,
      nextPhoto: 0,
      sprintLock: false,
      adrUntil: 0,
      deadAt: p.alive ? 0 : s.now,
      posture: p.posture ?? 0,
      stunUntil: p.stunUntil ?? 0,
    }));
  }

  markGone(id: string, gone: boolean) {
    const p = this.players.find((o) => o.id === id);
    if (p) p.gone = gone;
  }

  removeIfGone(id: string) {
    const p = this.players.find((o) => o.id === id);
    if (!p) return;
    this.dropAll(p, false);
    p.alive = false;
    p.gone = true;
  }
}

export { C } from "./brain.ts";
export type { InvItem };
