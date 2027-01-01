import * as THREE from "three";

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(size = 512) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) throw new Error("canvas");
  return { c, g, size };
}

function noiseFill(
  g: CanvasRenderingContext2D,
  size: number,
  seed: number,
  base: [number, number, number],
  amp: number,
) {
  const rand = rng(seed);
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const n = (rand() - 0.5) * amp;
    img.data[i * 4] = base[0] + n;
    img.data[i * 4 + 1] = base[1] + n * 0.95;
    img.data[i * 4 + 2] = base[2] + n * 0.9;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

function cracks(g: CanvasRenderingContext2D, size: number, seed: number, color: string, count: number) {
  const rand = rng(seed);
  g.strokeStyle = color;
  g.lineWidth = 1;
  for (let i = 0; i < count; i++) {
    g.beginPath();
    let x = rand() * size;
    let y = rand() * size;
    g.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += (rand() - 0.5) * 40;
      y += (rand() - 0.4) * 36;
      g.lineTo(x, y);
    }
    g.stroke();
  }
}

function heightToNormal(src: HTMLCanvasElement) {
  const s = src.width;
  const g = src.getContext("2d");
  if (!g) throw new Error("2d");
  const img = g.getImageData(0, 0, s, s);
  const { c, g: ng } = canvas(s);
  const out = ng.createImageData(s, s);
  const h = (x: number, y: number) => {
    const xx = (x + s) % s;
    const yy = (y + s) % s;
    const i = (yy * s + xx) * 4;
    return (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3;
  };
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = h(x + 1, y) - h(x - 1, y);
      const dy = h(x, y + 1) - h(x, y - 1);
      const i = (y * s + x) * 4;
      out.data[i] = 128 - dx * 0.5;
      out.data[i + 1] = 128 + dy * 0.5;
      out.data[i + 2] = 255;
      out.data[i + 3] = 255;
    }
  }
  ng.putImageData(out, 0, 0);
  return c;
}

function roughFrom(src: HTMLCanvasElement, bias = 170) {
  const s = src.width;
  const g = src.getContext("2d");
  if (!g) throw new Error("2d");
  const img = g.getImageData(0, 0, s, s);
  const { c, g: rg } = canvas(s);
  const out = rg.createImageData(s, s);
  for (let i = 0; i < s * s; i++) {
    const v = bias - (img.data[i * 4] - 120) * 0.25;
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v;
    out.data[i * 4 + 3] = 255;
  }
  rg.putImageData(out, 0, 0);
  return c;
}

function tex(c: HTMLCanvasElement, color: boolean, rx: number, ry: number) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeMaterial(
  color: HTMLCanvasElement,
  rx: number,
  ry: number,
  extra?: Partial<THREE.MeshStandardMaterialParameters>,
) {
  return new THREE.MeshStandardMaterial({
    map: tex(color, true, rx, ry),
    normalMap: tex(heightToNormal(color), false, rx, ry),
    roughnessMap: tex(roughFrom(color), false, rx, ry),
    roughness: 1,
    metalness: 0,
    ...extra,
  });
}

export function buildTextures() {
  const wall = canvas();
  noiseFill(wall.g, wall.size, 3, [92, 90, 86], 28);
  cracks(wall.g, wall.size, 9, "rgba(40,38,34,0.55)", 18);
  wall.g.fillStyle = "rgba(30,28,26,0.18)";
  for (let i = 0; i < 30; i++) {
    const rand = rng(20 + i);
    wall.g.fillRect(rand() * 512, rand() * 512, 20 + rand() * 60, 8 + rand() * 20);
  }

  const peel = canvas();
  noiseFill(peel.g, peel.size, 11, [138, 126, 108], 22);
  peel.g.fillStyle = "rgba(48, 82, 84, 0.72)";
  const rand = rng(42);
  for (let i = 0; i < 40; i++) {
    peel.g.beginPath();
    peel.g.ellipse(rand() * 512, rand() * 512, 18 + rand() * 50, 10 + rand() * 24, rand() * 3, 0, Math.PI * 2);
    peel.g.fill();
  }
  cracks(peel.g, peel.size, 15, "rgba(70,50,40,0.45)", 10);

  const floor = canvas();
  floor.g.fillStyle = "#3c403c";
  floor.g.fillRect(0, 0, 512, 512);
  const tile = 64;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const shade = 58 + ((x * 3 + y * 5) % 7) * 3;
      floor.g.fillStyle = `rgb(${shade},${shade - 1},${shade - 3})`;
      floor.g.fillRect(x * tile + 2, y * tile + 2, tile - 4, tile - 4);
    }
  }
  noiseFillAlpha(floor);

  const ceil = canvas();
  noiseFill(ceil.g, ceil.size, 21, [70, 74, 78], 16);
  ceil.g.strokeStyle = "rgba(30,32,34,0.8)";
  ceil.g.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    ceil.g.beginPath();
    ceil.g.moveTo(0, i * 128);
    ceil.g.lineTo(512, i * 128);
    ceil.g.stroke();
    ceil.g.beginPath();
    ceil.g.moveTo(i * 128, 0);
    ceil.g.lineTo(i * 128, 512);
    ceil.g.stroke();
  }

  const metal = canvas();
  noiseFill(metal.g, metal.size, 33, [78, 70, 62], 18);
  metal.g.strokeStyle = "rgba(120,64,32,0.55)";
  metal.g.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const y = (i * 37) % 512;
    metal.g.beginPath();
    metal.g.moveTo(0, y);
    metal.g.lineTo(512, y + 12);
    metal.g.stroke();
  }

  const wood = canvas();
  wood.g.fillStyle = "#6a4b30";
  wood.g.fillRect(0, 0, 512, 512);
  const wr = rng(70);
  for (let i = 0; i < 14; i++) {
    wood.g.fillStyle = `rgba(40,24,12,${0.15 + wr() * 0.25})`;
    wood.g.fillRect(0, i * 36, 512, 34);
    wood.g.strokeStyle = "rgba(30,16,8,0.35)";
    wood.g.beginPath();
    wood.g.moveTo(0, i * 36 + 10 + wr() * 8);
    wood.g.bezierCurveTo(180, i * 36, 300, i * 36 + 20, 512, i * 36 + 6);
    wood.g.stroke();
  }

  return { wall: wall.c, peel: peel.c, floor: floor.c, ceil: ceil.c, metal: metal.c, wood: wood.c };
}

function noiseFillAlpha(floor: { g: CanvasRenderingContext2D }) {
  const rand = rng(99);
  floor.g.fillStyle = "rgba(20,16,12,0.25)";
  for (let i = 0; i < 80; i++) floor.g.fillRect(rand() * 512, rand() * 512, 8 + rand() * 30, 4 + rand() * 10);
}


export type LootLook = {
  url: string;
  color: number;
  metalness: number;
  roughness: number;
  emissive: number;
  emissiveIntensity: number;
  shape: "can" | "mug" | "flat" | "book" | "radio" | "clock" | "camera" | "lamp" | "safe" | "statue";
  repeat: number;
};

const LOOTS: Record<string, LootLook> = {
  plechovka: { url: "/tex/rusty.jpg", color: 0xd46545, metalness: 0.55, roughness: 0.4, emissive: 0x000000, emissiveIntensity: 0, shape: "can", repeat: 1.2 },
  hrnek: { url: "/tex/plaster.jpg", color: 0xf7f3ee, metalness: 0.02, roughness: 0.45, emissive: 0x000000, emissiveIntensity: 0, shape: "mug", repeat: 1 },
  klíče: { url: "/tex/bluesteel.jpg", color: 0xe6c85a, metalness: 0.7, roughness: 0.3, emissive: 0x000000, emissiveIntensity: 0, shape: "flat", repeat: 1.4 },
  kniha: { url: "/tex/denim.jpg", color: 0xa33b3b, metalness: 0, roughness: 0.7, emissive: 0x000000, emissiveIntensity: 0, shape: "book", repeat: 1 },
  rádio: { url: "/tex/dark_paneled_wood.jpg", color: 0x3e6b4a, metalness: 0.08, roughness: 0.55, emissive: 0x000000, emissiveIntensity: 0, shape: "radio", repeat: 1 },
  hodiny: { url: "/tex/brown_planks_05.jpg", color: 0xf3e2c0, metalness: 0.12, roughness: 0.42, emissive: 0x000000, emissiveIntensity: 0, shape: "clock", repeat: 1 },
  foťák: { url: "/tex/cloth.jpg", color: 0x2c3138, metalness: 0.25, roughness: 0.45, emissive: 0x000000, emissiveIntensity: 0, shape: "camera", repeat: 1.3 },
  lampa: { url: "/tex/cotton_jersey.jpg", color: 0xf0c14d, metalness: 0.05, roughness: 0.5, emissive: 0x000000, emissiveIntensity: 0, shape: "lamp", repeat: 1.2 },
  trezor: { url: "/tex/metal.jpg", color: 0xb7c0c8, metalness: 0.65, roughness: 0.32, emissive: 0x000000, emissiveIntensity: 0, shape: "safe", repeat: 1 },
  socha: { url: "/tex/marble.jpg", color: 0xeee6dc, metalness: 0.04, roughness: 0.4, emissive: 0x000000, emissiveIntensity: 0, shape: "statue", repeat: 1 },
};

export function lootLook(name: string): LootLook {
  return LOOTS[name] ?? LOOTS.kniha;
}
