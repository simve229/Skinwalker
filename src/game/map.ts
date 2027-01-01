/** 56×56, 1 znak = 2 m. Obvod je zeď. E výtah, S úkryt, L materiál, K skříňka. */

const W = 56;
const H = 56;
export const MAP_SPAN = W * 2;

function rng(seed: number) {
  let s = (Math.abs(seed) % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function grid(): string[][] {
  return Array.from({ length: H }, () => Array<string>(W).fill("#"));
}

function carve(g: string[][], x: number, z: number, w: number, h: number) {
  for (let zz = z; zz < z + h; zz++) {
    for (let xx = x; xx < x + w; xx++) {
      if (zz > 0 && xx > 0 && zz < H - 1 && xx < W - 1) g[zz][xx] = ".";
    }
  }
}

function flood(g: string[][], sx: number, sz: number) {
  const seen = new Set<string>();
  const q: [number, number][] = [[sx, sz]];
  seen.add(sx + "," + sz);
  for (let i = 0; i < q.length; i++) {
    const [x, z] = q[i];
    for (const [nx, nz] of [
      [x + 1, z],
      [x - 1, z],
      [x, z + 1],
      [x, z - 1],
    ] as const) {
      const k = nx + "," + nz;
      if (seen.has(k)) continue;
      const ch = g[nz]?.[nx];
      if (ch === undefined || ch === "#") continue;
      seen.add(k);
      q.push([nx, nz]);
    }
  }
  return seen;
}

const COLS = [1, 12, 23, 34, 45];
const ROWS = [1, 12, 23, 34, 45];
const ROOM = 10;

function openDoor(g: string[][], cx: number, cy: number, dx: number, dy: number, rand: () => number) {
  if (dx < 0) return openDoor(g, cx - 1, cy, 1, 0, rand);
  if (dy < 0) return openDoor(g, cx, cy - 1, 0, 1, rand);
  if (dx === 1) {
    const x = COLS[cx] + ROOM;
    const z0 = ROWS[cy] + 1 + Math.floor(rand() * 7);
    g[z0][x] = ".";
    if (z0 + 1 < ROWS[cy] + ROOM) g[z0 + 1][x] = ".";
    return;
  }
  const z = ROWS[cy] + ROOM;
  const x0 = COLS[cx] + 1 + Math.floor(rand() * 7);
  g[z][x0] = ".";
  if (x0 + 1 < COLS[cx] + ROOM) g[z][x0 + 1] = ".";
}

function build(variant: number): string[] {
  const rand = rng(91000 + variant * 7919);
  const g = grid();
  for (let cy = 0; cy < 5; cy++) {
    for (let cx = 0; cx < 5; cx++) carve(g, COLS[cx], ROWS[cy], ROOM, ROOM);
  }

  const seen = Array.from({ length: 5 }, () => Array<boolean>(5).fill(false));
  const stack: [number, number][] = [[Math.floor(rand() * 5), Math.floor(rand() * 5)]];
  seen[stack[0][1]][stack[0][0]] = true;
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const next = dirs.filter(([dx, dy]) => {
      const nx = cx + dx;
      const ny = cy + dy;
      return nx >= 0 && ny >= 0 && nx < 5 && ny < 5 && !seen[ny][nx];
    });
    if (!next.length) {
      stack.pop();
      continue;
    }
    const [dx, dy] = next[Math.floor(rand() * next.length)];
    openDoor(g, cx, cy, dx, dy, rand);
    seen[cy + dy][cx + dx] = true;
    stack.push([cx + dx, cy + dy]);
  }
  for (let i = 0; i < 8; i++) {
    const cx = Math.floor(rand() * 4);
    const cy = Math.floor(rand() * 5);
    if (rand() < 0.5) openDoor(g, cx, cy, 1, 0, rand);
    else openDoor(g, Math.floor(rand() * 5), Math.floor(rand() * 4), 0, 1, rand);
  }

  for (let cy = 0; cy < 5; cy++) {
    for (let cx = 0; cx < 5; cx++) {
      if (rand() < 0.25) continue;
      const horiz = rand() < 0.5;
      const ox = COLS[cx] + 2 + Math.floor(rand() * 4);
      const oz = ROWS[cy] + 2 + Math.floor(rand() * 4);
      const len = 3 + Math.floor(rand() * 2);
      for (let k = 0; k < len; k++) {
        const x = horiz ? ox + k : ox;
        const z = horiz ? oz : oz + k;
        if (x >= COLS[cx] + 2 && x <= COLS[cx] + 6 && z >= ROWS[cy] + 2 && z <= ROWS[cy] + 6) g[z][x] = "#";
      }
    }
  }

  const east = variant % 2 === 0;
  const idx = Math.floor(rand() * 5);
  const ex = east ? W - 3 : COLS[idx] + 4;
  const ez = east ? ROWS[idx] + 3 : H - 3;
  const stamp = (cx: number, cz: number) => {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        const z = cz + dz;
        if (x <= 0 || z <= 0 || x >= W - 1 || z >= H - 1) continue;
        g[z][x] = "E";
      }
    }
  };
  stamp(ex, ez);

  for (let pass = 0; pass < 30; pass++) {
    const reach = flood(g, ex, ez);
    let punched = false;
    for (let z = 1; z < H - 1 && !punched; z++) {
      for (let x = 1; x < W - 1 && !punched; x++) {
        if (g[z][x] !== "#") continue;
        let touchesReach = false;
        let touchesLost = false;
        for (const [nx, nz] of [
          [x + 1, z],
          [x - 1, z],
          [x, z + 1],
          [x, z - 1],
        ] as const) {
          if (reach.has(nx + "," + nz)) touchesReach = true;
          else if (g[nz]?.[nx] && g[nz][nx] !== "#") touchesLost = true;
        }
        if (touchesReach && touchesLost) {
          g[z][x] = ".";
          punched = true;
        }
      }
    }
    if (!punched) break;
  }

  for (let i = 0; i < W; i++) {
    g[0][i] = "#";
    g[H - 1][i] = "#";
    g[i][0] = "#";
    g[i][W - 1] = "#";
  }
  stamp(ex, ez);

  const byWall: [number, number][] = [];
  for (let z = 2; z < H - 2; z++) {
    for (let x = 2; x < W - 2; x++) {
      if (g[z][x] !== ".") continue;
      const wall = g[z - 1][x] === "#" || g[z + 1][x] === "#" || g[z][x - 1] === "#" || g[z][x + 1] === "#";
      const elev = g[z - 1][x] === "E" || g[z + 1][x] === "E" || g[z][x - 1] === "E" || g[z][x + 1] === "E";
      if (wall && !elev) byWall.push([x, z]);
    }
  }
  for (let i = byWall.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = byWall[i];
    byWall[i] = byWall[j];
    byWall[j] = tmp;
  }
  const lockers: [number, number][] = [];
  for (const gap of [8, 4, 2]) {
    for (const [x, z] of byWall) {
      if (lockers.length >= 8) break;
      if (g[z][x] !== ".") continue;
      if (lockers.some(([px, pz]) => Math.abs(px - x) + Math.abs(pz - z) < gap)) continue;
      lockers.push([x, z]);
      g[z][x] = "K";
    }
  }
  const shelters: [number, number][] = [];
  for (const [x, z] of byWall) {
    if (shelters.length >= 10) break;
    if (g[z][x] !== ".") continue;
    if (shelters.some(([px, pz]) => Math.abs(px - x) + Math.abs(pz - z) < 7)) continue;
    shelters.push([x, z]);
    g[z][x] = "S";
  }
  if (shelters.length < 8) {
    for (let z = 2; z < H - 2 && shelters.length < 8; z++) {
      for (let x = 2; x < W - 2 && shelters.length < 8; x++) {
        if (g[z][x] !== ".") continue;
        g[z][x] = "S";
        shelters.push([x, z]);
      }
    }
  }

  const open: [number, number][] = [];
  for (let z = 2; z < H - 2; z++) {
    for (let x = 2; x < W - 2; x++) if (g[z][x] === ".") open.push([x, z]);
  }
  for (let i = open.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = open[i];
    open[i] = open[j];
    open[j] = tmp;
  }
  const picked: [number, number][] = [];
  const crowded = (x: number, z: number, dist: number) =>
    picked.some(([px, pz]) => Math.abs(px - x) + Math.abs(pz - z) < dist);
  for (const dist of [5, 3, 2]) {
    for (const [x, z] of open) {
      if (picked.length >= 72) break;
      if (g[z][x] !== ".") continue;
      if (crowded(x, z, dist)) continue;
      picked.push([x, z]);
    }
  }
  for (const [x, z] of picked) g[z][x] = "L";

  const lane = (x: number, z: number) => {
    if (x <= 0 || z <= 0 || x >= W - 1 || z >= H - 1) return;
    if (g[z][x] === "#" || g[z][x] === "K") g[z][x] = ".";
  };
  for (let i = 0; i <= 4; i++) {
    lane(ex, ez - i);
    lane(ex - i, ez);
    lane(ex - i, ez - 2);
  }
  stamp(ex, ez);
  // Skříňka musí stát u zdi; kterým směrem zeď zmizela, tu zrušíme.
  for (let z = 1; z < H - 1; z++) {
    for (let x = 1; x < W - 1; x++) {
      if (g[z][x] === "K" && ![g[z - 1][x], g[z + 1][x], g[z][x - 1], g[z][x + 1]].includes("#")) g[z][x] = ".";
    }
  }
  const rowsOut = g.map((r) => r.join(""));
  validate(rowsOut);
  return rowsOut;
}
export function validate(rows: readonly string[]) {
  if (rows.length !== H) throw new Error("map height");
  for (const r of rows) {
    if (r.length !== W) throw new Error("map width");
    if (!r.startsWith("#") || !r.endsWith("#")) throw new Error("map border");
  }
  if (!rows[0].split("").every((c) => c === "#") || !rows[H - 1].split("").every((c) => c === "#")) {
    throw new Error("map perimeter");
  }
  const s = rows.join("").split("").filter((c) => c === "S").length;
  const l = rows.join("").split("").filter((c) => c === "L").length;
  const e = rows.join("").split("").filter((c) => c === "E").length;
  const k = rows.join("").split("").filter((c) => c === "K").length;
  if (s < 8) throw new Error("shelters " + s);
  if (l < 60) throw new Error("loot " + l);
  if (e !== 9) throw new Error("elevator " + e);
  if (k < 4) throw new Error("lockers " + k);
}

export const FLOORS: string[][] = Array.from({ length: 100 }, (_, i) => build(i));

export type Marker = { x: number; z: number };

export function cellCenter(x: number, z: number): Marker {
  return { x: (x + 0.5) * 2, z: (z + 0.5) * 2 };
}

export function readMarkers(rows: readonly string[]) {
  const spots: Marker[] = [];
  const loots: Marker[] = [];
  const lockers: Marker[] = [];
  let elevator: Marker = { x: 4, z: 4 };
  const elevCells: Marker[] = [];
  rows.forEach((row, z) => {
    for (let x = 0; x < row.length; x++) {
      const p = cellCenter(x, z);
      const ch = row[x];
      if (ch === "S") spots.push(p);
      else if (ch === "L") loots.push(p);
      else if (ch === "K") lockers.push(p);
      else if (ch === "E") elevCells.push(p);
    }
  });
  if (elevCells.length) {
    elevator = {
      x: elevCells.reduce((n, p) => n + p.x, 0) / elevCells.length,
      z: elevCells.reduce((n, p) => n + p.z, 0) / elevCells.length,
    };
  }
  return { spots, loots, lockers, elevator };
}

/** Mapa pro mozek: skříňka je překážka, značky na podlaze ne. */
export function brainMap(rows: readonly string[]): string[] {
  return rows.map((r) => r.replaceAll("K", "#"));
}

/** Posun skříňky ze středu políčka zády ke zdi; dx,dz míří ke zdi. */
export function lockerSpot(rows: readonly string[], k: Marker) {
  const x = Math.floor(k.x / 2);
  const z = Math.floor(k.z / 2);
  const [dx, dz] = ([[0, -1], [0, 1], [-1, 0], [1, 0]] as const).find(([a, b]) => rows[z + b]?.[x + a] === "#") ?? [0, -1];
  return { x: k.x + dx * 0.55, z: k.z + dz * 0.55, dx, dz };
}
