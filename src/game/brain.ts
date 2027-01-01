/** Skinwalker brain — pravidla ze zadání, beze změny chování. */

export const C = {
  CELL: 2,
  SAFE: 15,
  IDLE: 15000,
  MORPH: 2000,
  CHASE: 15000,
  /** Napodobování trvá 5× déle než strašidelná forma. */
  MIMIC: 75000,
  WALK: 4.0,
  RUN: 7.2,
  CATCH: 1.2,
  HEAR: 12,
};

export type BrainPos = { x: number; z: number };
export type BrainPlayer = BrainPos & {
  id: string;
  alive: boolean;
  hidden: boolean;
  inElevator?: boolean;
  lastMove: number;
};
export type BrainSkin = BrainPos & {
  mode: "stalk" | "morph" | "mimic" | "chase";
  as: string | null;
  voiceAt: number;
  runAt: number;
  until: number;
  yaw?: number;
  /** Kde naposledy někoho viděl. */
  seenAt?: BrainPos | null;
  /** Kam se právě toulá. */
  goal?: BrainPos | null;
};

export const VIEW = { RANGE: 24, HALF_ANGLE: (60 * Math.PI) / 180 };

const d = (a: BrainPos, b: BrainPos) => Math.hypot(a.x - b.x, a.z - b.z);
const cell = (p: BrainPos) => [Math.floor(p.x / C.CELL), Math.floor(p.z / C.CELL)] as const;
const free = (m: readonly string[], x: number, z: number) =>
  m[z]?.[x] !== undefined && m[z][x] !== "#";
const center = (x: number, z: number) => ({ x: (x + 0.5) * C.CELL, z: (z + 0.5) * C.CELL });

export function los(m: readonly string[], a: BrainPos, b: BrainPos) {
  const n = Math.ceil(d(a, b) / 0.25);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const [x, z] = cell({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    if (!free(m, x, z)) return false;
  }
  return true;
}

/** Vidí jen výřez před sebou; zeď, skříňka („#“) i výtah („E“) pohled zastaví. */
export function sees(m: readonly string[], s: BrainSkin, p: BrainPos) {
  const l = d(s, p);
  if (l > VIEW.RANGE) return false;
  if (s.yaw !== undefined && l > 0.3) {
    const dot = (-Math.sin(s.yaw) * (p.x - s.x) - Math.cos(s.yaw) * (p.z - s.z)) / l;
    if (dot < Math.cos(VIEW.HALF_ANGLE)) return false;
  }
  const n = Math.ceil(l / 0.25);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const [x, z] = cell({ x: s.x + (p.x - s.x) * t, z: s.z + (p.z - s.z) * t });
    if (!free(m, x, z) || m[z][x] === "E") return false;
  }
  return true;
}

function nextStep(m: readonly string[], from: BrainPos, to: BrainPos) {
  const [sx, sz] = cell(from);
  const [gx, gz] = cell(to);
  if (sx === gx && sz === gz) return to;
  const q: [number, number][] = [[gx, gz]];
  const seen = new Set([gx + "," + gz]);
  for (let i = 0; i < q.length; i++) {
    const [x, z] = q[i];
    for (const [nx, nz] of [
      [x + 1, z],
      [x - 1, z],
      [x, z + 1],
      [x, z - 1],
    ] as const) {
      if (nx === sx && nz === sz) return center(x, z);
      const k = nx + "," + nz;
      if (free(m, nx, nz) && m[nz][nx] !== "E" && !seen.has(k)) {
        seen.add(k);
        q.push([nx, nz]);
      }
    }
  }
  return from;
}

export function move(m: readonly string[], s: BrainPos, to: BrainPos, speed: number, dt: number) {
  const w = nextStep(m, s, to);
  const l = d(s, w);
  const [cx, cz] = cell(w);
  if (l < 0.01 || m[cz]?.[cx] === "E") return;
  const k = Math.min(1, (speed * dt) / l);
  s.x += (w.x - s.x) * k;
  s.z += (w.z - s.z) * k;
}

const canMorph = (m: readonly string[], s: BrainPos, ps: BrainPlayer[]) =>
  ps.every((p) => !p.alive || (d(s, p) > C.SAFE && !los(m, s, p)));

function pickTarget(ps: BrainPlayer[], now: number) {
  const alive = ps.filter((p) => p.alive);
  const moving = alive.filter((p) => now - p.lastMove < C.IDLE);
  if (alive.length < 2 || !moving.length) return null;
  const iso = (p: BrainPlayer) => Math.min(...alive.filter((o) => o !== p).map((o) => d(p, o)));
  if (Math.random() < 0.2) return moving[Math.floor(Math.random() * moving.length)];
  return moving.sort((a, b) => iso(b) - iso(a))[0];
}

export function reveal(s: BrainSkin, now: number) {
  if (s.mode === "chase") return;
  s.mode = "chase";
  s.as = null;
  s.runAt = now + C.MORPH;
  s.until = s.runAt + C.CHASE;
}

export function tick(
  m: readonly string[],
  spots: BrainPos[],
  s: BrainSkin,
  ps: BrainPlayer[],
  now: number,
  dt: number,
  emit: (ev: "killed" | "mimic", id: string) => void,
  others: BrainSkin[] = [],
) {
  const alive = ps.filter((p) => p.alive);
  if (!alive.length) return;
  const nearest = (list: BrainPlayer[]) => [...list].sort((a, b) => d(s, a) - d(s, b))[0];
  const hunt = alive.filter((p) => !p.hidden && !p.inElevator);
  const seen = hunt.filter((p) => sees(m, s, p));
  // Ve strašidelné formě je vždy nejvýš jeden.
  const taken = others.some((o) => o.mode === "chase");

  if (s.mode === "stalk" && seen.length && !taken) {
    s.mode = "chase";
    s.as = null;
    s.runAt = now;
    s.until = now + C.CHASE;
  }

  if (s.mode === "chase") {
    if (now < s.runAt) return;
    if (!hunt.length) {
      s.mode = "stalk";
      return;
    }
    const prey = seen.length ? nearest(seen) : null;
    if (prey) s.seenAt = { x: prey.x, z: prey.z };
    if (s.seenAt && d(s, s.seenAt) > 0.4) move(m, s, s.seenAt, C.RUN, dt);
    else {
      // Na místě, kde kořist zmizela, se rozhlíží.
      s.seenAt = null;
      s.yaw = (s.yaw ?? 0) + 2.5 * dt;
    }
    if (prey && d(s, prey) < C.CATCH) {
      prey.alive = false;
      s.seenAt = null;
      emit("killed", prey.id);
    }
    return;
  }

  if (s.mode === "stalk") {
    const t = pickTarget(ps, now);
    if (t && canMorph(m, s, ps)) {
      s.mode = "morph";
      s.as = t.id;
      s.until = now + C.MORPH;
      return;
    }
    const far = (p: BrainPos) => Math.min(...alive.map((o) => d(p, o)));
    // Každý se toulá jinam: náhodný cíl dál od ostatních.
    if (!s.goal || d(s, s.goal) < 1.5) {
      const apart = spots.filter((p) => others.every((o) => d(p, o.goal ?? o) > 30));
      const pool = apart.length ? apart : [...spots].sort((a, b) => far(b) - far(a)).slice(0, 4);
      s.goal = pool[Math.floor(Math.random() * pool.length)] ?? null;
    }
    if (s.goal) move(m, s, s.goal, C.WALK, dt);
    return;
  }
  if (s.mode === "morph") {
    if (!canMorph(m, s, ps)) {
      s.mode = "stalk";
      s.as = null;
    } else if (now >= s.until) {
      s.mode = "mimic";
      s.voiceAt = now + 5000;
    }
  } else {
    const orig = alive.find((p) => p.id === s.as);
    const free2 = alive.filter((p) => p.id !== s.as);
    const unclaimed = free2.filter((p) => others.every((o) => o.mode !== "mimic" || d(o, p) > 12));
    const victim = nearest(unclaimed.length ? unclaimed : free2);
    if (!orig || !victim) {
      s.mode = "stalk";
      s.as = null;
      return;
    }
    if (d(s, victim) > 4) move(m, s, victim, C.WALK, dt);
    if (now >= s.voiceAt && d(s, victim) < C.HEAR) {
      emit("mimic", orig.id);
      s.voiceAt = now + 12000 + Math.random() * 13000;
    }
  }
}
