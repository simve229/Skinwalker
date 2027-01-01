import { MAP_SPAN } from "./map.ts";

/** Kabina je zapuštěná do obvodové zdi. Záda (lokální −Z) sedí na vnitřní straně zdi. */

export function cabinPlacement(elev: { x: number; z: number }) {
  const depth = 3.6;
  const width = 5.2;
  const height = 2.82;
  const span = MAP_SPAN;
  const inset = 2 + depth / 2;
  const west = elev.x;
  const east = span - elev.x;
  const north = elev.z;
  const south = span - elev.z;
  const edge = Math.min(west, east, north, south);
  let x = elev.x;
  let z = elev.z;
  let yaw = 0;
  if (edge === west) {
    yaw = Math.PI / 2;
    x = inset;
    z = elev.z;
  } else if (edge === east) {
    yaw = -Math.PI / 2;
    x = span - inset;
    z = elev.z;
  } else if (edge === south) {
    yaw = Math.PI;
    x = elev.x;
    z = span - inset;
  } else {
    yaw = 0;
    x = elev.x;
    z = inset;
  }
  return { x, z, yaw, depth, width, height };
}

export function cabinYaw(x: number, z: number) {
  return cabinPlacement({ x, z }).yaw;
}

/** Obchodník stojí u zadní stěny kabiny. */
export function merchantAt(elevator: { x: number; z: number }) {
  const c = cabinPlacement(elevator);
  const lz = -c.depth * 0.32;
  return {
    x: c.x + Math.sin(c.yaw) * lz,
    z: c.z + Math.cos(c.yaw) * lz,
  };
}

export function seesMerchant(
  p: { x: number; z: number; alive: boolean; inElevator: boolean } | undefined,
  yaw: number,
  pitch: number,
  elevator: { x: number; z: number } | undefined,
) {
  if (!p || !p.alive || !p.inElevator || !elevator) return false;
  const m = merchantAt(elevator);
  const dx = m.x - p.x;
  const dz = m.z - p.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.2 || dist > 4.6) return false;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const dot = (dx / dist) * fx + (dz / dist) * fz;
  return dot > 0.62 && Math.abs(pitch) < 1.1;
}

/** Tlačítko odjezdu na pravé stěně kabiny, blíž ke dveřím. */
export const BUTTON_REACH = 2.2;

export function buttonAt(elevator: { x: number; z: number }) {
  const c = cabinPlacement(elevator);
  const lx = c.width / 2 - 0.15;
  const lz = c.depth * 0.22;
  return {
    x: c.x + Math.cos(c.yaw) * lx + Math.sin(c.yaw) * lz,
    z: c.z - Math.sin(c.yaw) * lx + Math.cos(c.yaw) * lz,
  };
}
