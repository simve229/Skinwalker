import * as THREE from "three";

type V = [number, number, number];
const mats = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: number, metal = 0, rough = 0.6, glow = 0.18) {
  const k = [color, metal, rough, glow].join();
  let m = mats.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, emissive: color, emissiveIntensity: glow });
    mats.set(k, m);
  }
  return m;
}

const cache = new Map<string, THREE.Group>();

export function lootModel(name: string): THREE.Group {
  let proto = cache.get(name);
  if (!proto) cache.set(name, (proto = build(name)));
  return proto.clone();
}

function build(name: string) {
  const g = new THREE.Group();
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, p: V, r: V = [0, 0, 0]) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(...p);
    o.rotation.set(...r);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
  };
  const box = (s: V, m: THREE.Material, p: V, r?: V) => put(new THREE.BoxGeometry(...s), m, p, r);
  const cyl = (top: number, bot: number, h: number, m: THREE.Material, p: V, r?: V, seg = 20) =>
    put(new THREE.CylinderGeometry(top, bot, h, seg), m, p, r);
  const ring = (rad: number, tube: number, m: THREE.Material, p: V, r?: V, arc = Math.PI * 2) =>
    put(new THREE.TorusGeometry(rad, tube, 8, 24, arc), m, p, r);
  const ball = (rad: number, m: THREE.Material, p: V) => put(new THREE.SphereGeometry(rad, 16, 12), m, p);

  const steel = mat(0xb8c0c8, 0.6, 0.35);
  const dark = mat(0x22262b, 0.3, 0.5);
  const gold = mat(0xf2c14e, 0.55, 0.3, 0.3);
  const brass = mat(0xb08a45, 0.5, 0.4);
  const wood = mat(0x7a4a28, 0, 0.7);
  const cream = mat(0xe8dfc8);
  const red = mat(0xa83a32);
  const FLAT: V = [Math.PI / 2, 0, 0];

  switch (name) {
    case "plechovka":
      cyl(0.11, 0.11, 0.3, steel, [0, 0.16, 0]);
      cyl(0.113, 0.113, 0.18, red, [0, 0.16, 0]);
      for (const y of [0.015, 0.31]) ring(0.105, 0.012, steel, [0, y, 0], FLAT);
      ring(0.03, 0.008, dark, [0.03, 0.315, 0], FLAT);
      break;
    case "hrnek": {
      const c = mat(0x3f7fa8, 0.05, 0.3);
      put(new THREE.CylinderGeometry(0.12, 0.1, 0.24, 20, 1, true), c, [0, 0.12, 0]);
      cyl(0.1, 0.1, 0.02, c, [0, 0.01, 0]);
      cyl(0.11, 0.11, 0.01, mat(0x3b2416), [0, 0.2, 0]);
      ring(0.12, 0.012, c, [0, 0.24, 0], FLAT);
      ring(0.065, 0.018, c, [0.11, 0.12, 0], [0, 0, -Math.PI / 2], Math.PI);
      break;
    }
    case "klíče":
      ring(0.08, 0.012, steel, [0, 0.02, 0], FLAT);
      for (const [a, m] of [[-0.6, brass], [0.1, steel], [0.8, brass]] as const) {
        const at = (d: number, side = 0): V => [Math.cos(a) * d - Math.sin(a) * side, 0.02, Math.sin(a) * d + Math.cos(a) * side];
        ring(0.035, 0.012, m, at(0.11), FLAT);
        box([0.17, 0.018, 0.022], m, at(0.22), [0, -a, 0]);
        for (const d of [0.25, 0.29]) box([0.022, 0.018, 0.04], m, at(d, 0.025), [0, -a, 0]);
      }
      break;
    case "kniha":
      box([0.3, 0.07, 0.4], cream, [0.01, 0.05, 0]);
      for (const y of [0.01, 0.09]) box([0.32, 0.018, 0.42], red, [0, y, 0]);
      box([0.025, 0.098, 0.42], red, [-0.16, 0.05, 0]);
      box([0.16, 0.004, 0.08], gold, [0, 0.101, -0.08]);
      break;
    case "rádio":
      box([0.46, 0.28, 0.17], wood, [0, 0.16, 0]);
      cyl(0.09, 0.09, 0.02, dark, [-0.1, 0.16, 0.09], FLAT);
      for (const r of [0.035, 0.065]) ring(r, 0.006, steel, [-0.1, 0.16, 0.102]);
      box([0.17, 0.07, 0.01], cream, [0.11, 0.21, 0.09]);
      box([0.006, 0.07, 0.012], red, [0.13, 0.21, 0.092]);
      for (const x of [0.06, 0.16]) cyl(0.028, 0.028, 0.035, brass, [x, 0.09, 0.095], FLAT);
      cyl(0.006, 0.006, 0.36, steel, [0.24, 0.43, 0], [0, 0, -0.35]);
      break;
    case "hodiny":
      cyl(0.19, 0.19, 0.1, brass, [0, 0.23, 0], FLAT, 28);
      cyl(0.16, 0.16, 0.01, cream, [0, 0.23, 0.052], FLAT, 28);
      box([0.014, 0.11, 0.008], dark, [0, 0.275, 0.062]);
      box([0.085, 0.018, 0.008], dark, [0.035, 0.23, 0.062]);
      for (const x of [-0.11, 0.11]) {
        ball(0.055, brass, [x, 0.42, 0]);
        cyl(0.018, 0.025, 0.09, dark, [x, 0.045, 0]);
      }
      break;
    case "foťák":
      box([0.36, 0.2, 0.14], dark, [0, 0.11, 0]);
      box([0.362, 0.05, 0.142], steel, [0, 0.235, 0]);
      cyl(0.08, 0.085, 0.09, steel, [0, 0.11, 0.11], FLAT);
      cyl(0.055, 0.055, 0.02, mat(0x3a6ea5, 0.7, 0.1), [0, 0.11, 0.16], FLAT);
      box([0.09, 0.05, 0.08], dark, [-0.08, 0.28, 0]);
      cyl(0.022, 0.022, 0.03, red, [0.11, 0.275, 0]);
      break;
    case "lampa":
      cyl(0.12, 0.14, 0.04, brass, [0, 0.02, 0]);
      cyl(0.015, 0.015, 0.32, brass, [0, 0.2, 0]);
      ball(0.05, mat(0xffe7a8, 0, 0.4, 1), [0, 0.36, 0]);
      put(new THREE.CylinderGeometry(0.09, 0.18, 0.18, 20, 1, true), mat(0x4f7a52, 0, 0.7, 0.25), [0, 0.43, 0]);
      for (const [r, y] of [[0.09, 0.52], [0.18, 0.34]]) ring(r, 0.008, brass, [0, y, 0], FLAT);
      break;
    case "trezor": {
      const body = mat(0x3d4a45, 0.45, 0.45);
      box([0.6, 0.52, 0.44], body, [0, 0.3, 0]);
      box([0.5, 0.42, 0.03], mat(0x55655e, 0.45, 0.4), [0, 0.3, 0.23]);
      cyl(0.07, 0.07, 0.04, steel, [-0.08, 0.33, 0.26], FLAT);
      for (const a of [0, 1.05, 2.1]) box([0.2, 0.022, 0.02], steel, [0.12, 0.3, 0.27], [0, 0, a]);
      for (const y of [0.18, 0.42]) box([0.04, 0.07, 0.04], dark, [-0.27, y, 0.24]);
      for (const x of [-0.23, 0.23]) for (const z of [-0.16, 0.16]) box([0.08, 0.05, 0.08], dark, [x, 0.025, z]);
      break;
    }
    case "socha": {
      const stone = mat(0xd8d4cc, 0.05, 0.5, 0.12);
      box([0.36, 0.14, 0.36], mat(0x4a4642), [0, 0.07, 0]);
      cyl(0.09, 0.16, 0.4, stone, [0, 0.34, 0]);
      cyl(0.13, 0.09, 0.2, stone, [0, 0.64, 0]);
      for (const s of [-1, 1]) cyl(0.03, 0.035, 0.32, stone, [s * 0.16, 0.6, 0], [0, 0, s * 0.35]);
      cyl(0.04, 0.045, 0.07, stone, [0, 0.77, 0]);
      ball(0.09, stone, [0, 0.87, 0]);
      break;
    }
    case "zlatá cihla":
      cyl(0.11, 0.16, 0.1, gold, [0, 0.055, 0], [0, Math.PI / 4, 0], 4);
      g.children[0].scale.set(1.8, 1, 1);
      break;
    case "koruna":
      put(new THREE.CylinderGeometry(0.15, 0.14, 0.09, 24, 1, true), gold, [0, 0.06, 0]);
      for (const y of [0.015, 0.105]) ring(0.145, 0.012, gold, [0, y, 0], FLAT);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const x = Math.cos(a) * 0.145;
        const z = Math.sin(a) * 0.145;
        cyl(0, 0.035, 0.11, gold, [x, 0.16, z], undefined, 8);
        ball(0.022, i % 2 ? red : mat(0x2f6fd0, 0.3, 0.15, 0.4), [x * 1.04, 0.06, z * 1.04]);
      }
      break;
    default: {
      // diamant
      const gem = mat(0x9fe8ff, 0.3, 0.05, 0.55);
      box([0.2, 0.06, 0.2], mat(0x5a1f3a), [0, 0.03, 0]);
      cyl(0.07, 0.11, 0.06, gem, [0, 0.2, 0], undefined, 8);
      cyl(0.11, 0, 0.11, gem, [0, 0.115, 0], undefined, 8);
    }
  }
  // otevřené tvary potřebují vidět i zevnitř
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && (m.geometry as THREE.CylinderGeometry).parameters?.openEnded) {
      m.material = (m.material as THREE.MeshStandardMaterial).clone();
      (m.material as THREE.Material).side = THREE.DoubleSide;
    }
  });
  return g;
}
