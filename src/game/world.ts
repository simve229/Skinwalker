import * as THREE from "three";
import { FLOORS, lockerSpot } from "./map";
import type { SkinSnap, Snap } from "./types";
import { cabinPlacement } from "./shopAim";

/** Dvoukřídlá plechová skříňka s průduchy a klikami. */
function lockerFront() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#24353b";
  g.fillRect(0, 0, 256, 512);
  for (const x of [8, 131]) {
    const shade = g.createLinearGradient(x, 0, x + 117, 0);
    shade.addColorStop(0, "#4d6d77");
    shade.addColorStop(0.5, "#5e828c");
    shade.addColorStop(1, "#3c5961");
    g.fillStyle = shade;
    g.fillRect(x, 8, 117, 496);
    g.fillStyle = "#17242a";
    for (let i = 0; i < 6; i++) {
      g.fillRect(x + 22, 40 + i * 16, 73, 7);
      g.fillRect(x + 22, 410 + i * 12, 73, 5);
    }
    g.fillStyle = "#c9d2d6";
    g.fillRect(x === 8 ? x + 96 : x + 12, 238, 10, 44);
  }
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.6 ? "110,60,25" : "0,0,0"},${Math.random() * 0.35})`;
    g.fillRect(Math.random() * 256, 300 + Math.random() ** 0.4 * 212, 2 + Math.random() * 6, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Kovové pláty se spárami a nýty, nebo slzičkový plech na podlahu. */
function steel(floor: boolean) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = floor ? "#3b3f43" : "#80878d";
  g.fillRect(0, 0, 512, 512);
  if (!floor) {
    for (let y = 0; y < 512; y += 2) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? "255,255,255" : "0,0,0"},${Math.random() * 0.09})`;
      g.fillRect(0, y, 512, 2);
    }
    for (const x of [0, 256]) {
      g.fillStyle = "#2c3034";
      g.fillRect(x, 0, 6, 512);
      g.fillStyle = "#b9c0c5";
      g.fillRect(x + 6, 0, 3, 512);
      for (let y = 24; y < 512; y += 77) {
        g.fillStyle = "#43484d";
        g.beginPath();
        g.arc(x + 26, y, 7, 0, Math.PI * 2);
        g.arc(x + 232, y, 7, 0, Math.PI * 2);
        g.fill();
      }
    }
  } else {
    g.fillStyle = "#777d83";
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        g.save();
        g.translate(x * 64 + 32, y * 64 + 32);
        g.rotate((x + y) % 2 ? Math.PI / 4 : -Math.PI / 4);
        g.fillRect(-22, -5, 44, 10);
        g.restore();
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, floor ? 2 : 1);
  return t;
}
import { lootModel } from "./lootModels";
import { buildTextures, makeMaterial } from "./textures";
import { PLAYERS, PROPS, preloadCast, takeModel } from "./cast";

export type Quality = "low" | "med" | "high";

type Rig = {
  root: THREE.Group;
  yaw: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  head: THREE.Group;
  crate: THREE.Mesh;
  model: number;
  phase: number;
  swing: number;
  fall: number;
  ready: boolean;
  monster?: boolean;
  eyes?: THREE.Mesh[];
  jaw?: THREE.Object3D;
  mixer?: THREE.AnimationMixer;
  idle?: THREE.AnimationAction;
  walk?: THREE.AnimationAction;
  clips?: Record<string, THREE.AnimationAction | undefined>;
  clip: string;
  once: string | null;
  posture: number;
  wasAlive: boolean;
  animT: number;
  walking: boolean;
  lastPos: THREE.Vector3;
  gltf?: boolean;
  longArms?: THREE.Object3D[];
};

const LOOKS = [
  { suit: 0x1e3a4c, accent: 0xc6a15a, hair: 0x24180f, skin: 0xc49a7a, hat: "cap" as const, boot: 0x1a120c, tall: 1.02, wide: 0.96 },
  { suit: 0x4a3030, accent: 0xd7dee8, hair: 0x120e0c, skin: 0xa87860, hat: "none" as const, boot: 0x2a2420, tall: 0.96, wide: 1.08 },
  { suit: 0x1c3330, accent: 0x9fd3e0, hair: 0x4a3728, skin: 0xd2a88a, hat: "none" as const, boot: 0x141816, tall: 1.08, wide: 0.9 },
  { suit: 0x243044, accent: 0x8fa2b5, hair: 0x0e0e0e, skin: 0xb9896c, hat: "helm" as const, boot: 0x1c2228, tall: 1.04, wide: 1.02 },
  { suit: 0x3a3428, accent: 0xa8845a, hair: 0x5c4030, skin: 0xc4a07a, hat: "none" as const, boot: 0x2a2016, tall: 0.98, wide: 1 },
  { suit: 0x2c2438, accent: 0xc45c4a, hair: 0x1c140e, skin: 0x8d624c, hat: "hood" as const, boot: 0x140e12, tall: 1.06, wide: 0.94 },
];

function damp(a: number, b: number, lambda: number, dt: number) {
  return a + (b - a) * (1 - Math.exp(-lambda * dt));
}
function dampAng(a: number, b: number, lambda: number, dt: number) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * (1 - Math.exp(-lambda * dt));
}

function mesh(w: number, h: number, d: number, color: number, py: number, mat?: THREE.Material) {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(0, py, 0);
  const m = mat ?? new THREE.MeshStandardMaterial({ color, roughness: 0.74, metalness: 0.05 });
  const o = new THREE.Mesh(geo, m);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

function plant(body: THREE.Object3D, headTarget: number) {
  body.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let headY = 0;
  body.traverse((o) => {
    if (/head$/i.test(o.name) && !/headtop|top_end/i.test(o.name)) {
      headY = Math.max(headY, o.getWorldPosition(v).y);
    }
  });
  if (headY < 0.2) {
    const box = new THREE.Box3().setFromObject(body);
    headY = Math.max(0.2, box.max.y);
  }
  body.scale.setScalar(headTarget / headY);
  body.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(body);
  body.position.x -= (box.min.x + box.max.x) * 0.5;
  body.position.y -= box.min.y;
  body.position.z -= (box.min.z + box.max.z) * 0.5;
}


const SKIN_TINTS = [0xfff1e6, 0xf0d0b4, 0xe4b08e, 0xc98462, 0xa86a4a, 0x8d5340];

function dressActor(mat: THREE.MeshStandardMaterial, name: string, tint: number) {
  const n = name.toLowerCase();
  if (n.includes("skin") || n.includes("face")) {
    mat.color.setHex(tint);
    mat.map = photo("/tex/skin.jpg", true, 2, 2);
    mat.normalMap = photo("/tex/skin_nor.jpg", false, 2, 2);
    mat.roughness = 0.52;
    mat.metalness = 0;
    mat.emissive.set(0x2a1612);
    mat.emissiveIntensity = 0.12;
  } else if (n.includes("shirt") || n.includes("top")) {
    mat.color.set(0x9aafc4);
    mat.map = photo("/tex/cotton_jersey.jpg", true, 2, 2);
    mat.roughness = 0.78;
    mat.metalness = 0;
  } else if (n.includes("pant")) {
    mat.color.set(0x8b93a3);
    mat.map = photo("/tex/denim.jpg", true, 2, 2);
    mat.roughness = 0.84;
    mat.metalness = 0;
  } else if (n.includes("belt") || n.includes("shoe") || n.includes("boot")) {
    mat.color.set(0x6a4a36);
    mat.map = photo("/tex/cloth.jpg", true, 2, 2);
    mat.roughness = 0.66;
    mat.metalness = 0.05;
  } else if (n.includes("hair")) {
    mat.roughness = 0.62;
    mat.metalness = 0.02;
  }
  mat.needsUpdate = true;
}

function paintMonster(mat: THREE.MeshStandardMaterial) {
  mat.map = photo("/tex/skin.jpg", true, 1.6, 1.6);
  mat.normalMap = photo("/tex/skin_nor.jpg", false, 1.6, 1.6);
  mat.color.set(0xf0cbb8);
  mat.roughness = 0.5;
  mat.metalness = 0;
  mat.emissive.set(0x6a241c);
  mat.emissiveIntensity = 0.7;
  mat.transparent = false;
  mat.opacity = 1;
  mat.depthWrite = true;
  mat.needsUpdate = true;
}

function exposedWalls(rows: string[], mat: THREE.Material, y0: number, y1: number, push: number) {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const wall = (x: number, z: number) => rows[z]?.[x] === "#";
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) => {
    pos.push(x, y, z);
    nrm.push(nx, ny, nz);
    uv.push(u, v);
    return pos.length / 3 - 1;
  };
  for (let z = 0; z < rows.length; z++) {
    const row = rows[z];
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== "#") continue;
      const x0 = x * 2;
      const x1 = x0 + 2;
      const z0 = z * 2;
      const z1 = z0 + 2;
      if (!wall(x + 1, z)) {
        const a = vert(x1 + push, y0, z1, 1, 0, 0, z1, y0);
        const b = vert(x1 + push, y0, z0, 1, 0, 0, z0, y0);
        const c = vert(x1 + push, y1, z0, 1, 0, 0, z0, y1);
        const d = vert(x1 + push, y1, z1, 1, 0, 0, z1, y1);
        idx.push(a, b, c, a, c, d);
      }
      if (!wall(x - 1, z)) {
        const a = vert(x0 - push, y0, z0, -1, 0, 0, z0, y0);
        const b = vert(x0 - push, y0, z1, -1, 0, 0, z1, y0);
        const c = vert(x0 - push, y1, z1, -1, 0, 0, z1, y1);
        const d = vert(x0 - push, y1, z0, -1, 0, 0, z0, y1);
        idx.push(a, b, c, a, c, d);
      }
      if (!wall(x, z + 1)) {
        const a = vert(x0, y0, z1 + push, 0, 0, 1, x0, y0);
        const b = vert(x1, y0, z1 + push, 0, 0, 1, x1, y0);
        const c = vert(x1, y1, z1 + push, 0, 0, 1, x1, y1);
        const d = vert(x0, y1, z1 + push, 0, 0, 1, x0, y1);
        idx.push(a, b, c, a, c, d);
      }
      if (!wall(x, z - 1)) {
        const a = vert(x1, y0, z0 - push, 0, 0, -1, x1, y0);
        const b = vert(x0, y0, z0 - push, 0, 0, -1, x0, y0);
        const c = vert(x0, y1, z0 - push, 0, 0, -1, x0, y1);
        const d = vert(x1, y1, z0 - push, 0, 0, -1, x1, y1);
        idx.push(a, b, c, a, c, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const photoCache = new Map<string, THREE.Texture>();

function photo(url: string, srgb: boolean, rx: number, ry: number) {
  const key = `${url}|${rx}|${ry}|${srgb ? 1 : 0}`;
  const hit = photoCache.get(key);
  if (hit) return hit;
  const t = new THREE.TextureLoader().load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  photoCache.set(key, t);
  return t;
}

function foto(mat: THREE.MeshStandardMaterial, name: string, rx: number, ry: number) {
  mat.map = photo(`/assets/tex/${name}.jpg`, true, rx, ry);
  mat.normalMap = photo(`/assets/tex/${name}_normal.jpg`, false, rx, ry);
  mat.roughnessMap = photo(`/assets/tex/${name}_rough.jpg`, false, rx, ry);
  mat.roughness = 1;
  mat.metalness = 0.04;
  mat.needsUpdate = true;
  return mat;
}

export class NightWorld {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(72, 1, 0.08, 200);
  private viewScene = new THREE.Scene();
  private viewCam = new THREE.PerspectiveCamera(72, 1, 0.05, 8);
  private gun = new THREE.Group();
  private handL = new THREE.Group();
  private handR = new THREE.Group();
  private spot: THREE.SpotLight;
  private flash: THREE.PointLight;
  private hemi: THREE.HemisphereLight;
  private lamps: THREE.PointLight[] = [];
  private lampT = 0;
  private doors: THREE.Mesh[] = [];
  private doorOpen = 0;
  private button: THREE.MeshStandardMaterial | null = null;
  private bulbs: { x: number; z: number }[] = [];
  private players = new Map<string, Rig>();
  private skinHumans: (Rig | null)[] = [];
  private skinMonsters: Rig[] = [];
  private skinModels: number[] = [];
  private mapId = -1;
  private floorN = -1;
  private trash: THREE.Object3D[] = [];
  private mats: THREE.Material[] = [];
  private shakeMag = 0;
  private muzzle = 0;
  private mobile: boolean;
  private quality: Quality;
  private shadows = false;
  private tmp = new THREE.Vector3();
  private keyLight: THREE.PointLight | null = null;
  private flareObj: THREE.Mesh | null = null;
  private flareLight: THREE.PointLight | null = null;
  private merchant: THREE.Group | null = null;
  private merchantMixer: THREE.AnimationMixer | null = null;
  private lootSig = "";
  private copyId: string | null = null;
  readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, opts: { mobile: boolean; quality: Quality }) {
    this.canvas = canvas;
    this.mobile = opts.mobile;
    this.quality = opts.quality;
    this.shadows = !opts.mobile && opts.quality !== "low";
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: !opts.mobile, powerPreference: "high-performance" });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.45;
    renderer.shadowMap.enabled = this.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x1a222c, 1);
    this.renderer = renderer;
    this.scene.background = new THREE.Color(0x1a222c);
    this.scene.fog = new THREE.FogExp2(0x1a222c, 0.032);
    this.hemi = new THREE.HemisphereLight(0xc5d4e4, 0x3a342c, 1.35);
    this.scene.add(this.hemi);
    this.scene.add(new THREE.AmbientLight(0xb7c6d4, 0.55));

    this.spot = new THREE.SpotLight(0xfff4e5, 140, 18, 0.45, 0.4, 1);
    this.spot.castShadow = this.shadows;
    this.spot.shadow.mapSize.set(1024, 1024);
    this.spot.shadow.camera.near = 0.2;
    this.spot.shadow.camera.far = 18;
    this.spot.shadow.bias = -0.0004;
    const target = new THREE.Object3D();
    target.position.set(0, 0, -1);
    this.camera.add(this.spot);
    this.camera.add(target);
    this.spot.target = target;
    this.spot.position.set(0.15, -0.05, 0);
    this.flash = new THREE.PointLight(0xffe2b0, 0, 4, 2);
    this.flash.position.set(0, 0, -0.5);
    this.camera.add(this.flash);
    this.scene.add(this.camera);

    this.gun.position.set(0.3, -0.26, -0.5);
    const body = mesh(0.08, 0.08, 0.28, 0x2a3036, 0);
    const grip = mesh(0.05, 0.12, 0.05, 0x1a120c, -0.06);
    grip.position.set(0, -0.02, 0.06);
    const lamp = mesh(0.05, 0.05, 0.12, 0xc6a15a, 0);
    lamp.position.set(-0.12, 0.02, -0.05);
    this.gun.add(body, grip, lamp);
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xf0c8b0,
      map: photo("/tex/skin.jpg", true, 1, 1),
      normalMap: photo("/tex/skin_nor.jpg", false, 1, 1),
      roughness: 0.5,
    });
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: 0xc5d0dc,
      map: photo("/tex/cotton_jersey.jpg", true, 1, 1),
      roughness: 0.78,
    });
    const arm = (side: number) => {
      const g = new THREE.Group();
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.26, 12), sleeveMat);
      sleeve.position.y = 0.02;
      const wrist = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.11), skinMat);
      wrist.position.set(side * 0.01, -0.14, 0.02);
      g.add(sleeve, wrist);
      return g;
    };
    this.handR = arm(1);
    this.handR.position.set(-0.04, -0.02, 0.08);
    this.handL = arm(-1);
    this.handL.position.set(-0.46, -0.1, -0.18);
    this.gun.add(this.handR);
    this.viewCam.add(this.gun);
    this.viewCam.add(this.handL);
    this.viewScene.add(this.viewCam);
    this.viewScene.add(new THREE.AmbientLight(0xd7e2ea, 1.1));
    const viewKey = new THREE.DirectionalLight(0xfff4e5, 2.4);
    viewKey.position.set(0.4, 0.8, 1);
    this.viewScene.add(viewKey);

    this.ensureMonsters(2);
    this.setQuality(opts.quality);
    this.resize();
    void preloadCast()
      .then(() => {
        try {
          for (const rig of this.skinMonsters) this.scene.remove(rig.root);
          for (const rig of this.skinHumans) if (rig) this.scene.remove(rig.root);
          this.skinMonsters = [];
          this.skinHumans = [];
          this.skinModels = [];
          this.ensureMonsters(2);
          for (const rig of this.players.values()) this.scene.remove(rig.root);
          this.players.clear();
          this.mapId = -1;
          this.lootSig = "";
        } catch (err) {
          console.error(err);
        }
      })
      .catch((err) => console.error(err));
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.shadows = !this.mobile && q !== "low";
    this.renderer.shadowMap.enabled = this.shadows;
    this.spot.castShadow = this.shadows;
    const cap = this.mobile ? 1.5 : q === "high" ? 2 : q === "low" ? 1 : 1.5;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
  }

  resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.viewCam.aspect = w / h;
    this.viewCam.updateProjectionMatrix();
  }

  shake(n: number) {
    this.shakeMag = Math.max(this.shakeMag, n);
  }

  muzzleFlash() {
    this.muzzle = performance.now() + 50;
  }

  private makeHuman(model: number): Rig {
    const gl = this.makeGltf(PLAYERS[model % PLAYERS.length], 1.62, false, model);
    if (gl) {
      gl.model = model;
      return gl;
    }
    return this.makeBoxHuman(model);
  }

  private makeGltf(url: string, height: number, monster: boolean, _tone = 0): Rig | null {
    const src = takeModel(url);
    if (!src) return null;
    const root = new THREE.Group();
    const yaw = new THREE.Group();
    root.add(yaw);
    const body = src.scene;
    body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      o.userData.keepGeo = true;
      if (monster && /trident|weapon/i.test(o.name)) o.visible = false;
      if (!mesh.isMesh) return;
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      if (monster) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            if (mat.map) {
              mat.emissive.set(0x1a0806);
              mat.emissiveIntensity = 0.16;
            } else {
              mat.emissive.set(0x5a2018);
              mat.emissiveIntensity = 0.55;
            }
            mat.roughness = Math.min(0.72, mat.roughness || 0.7);
          }
        }
      }
    });
    plant(body, height);
    if (monster) {
      const glow = new THREE.PointLight(0xff3a28, 2.2, 4, 2);
      glow.position.set(0, 0.45, 0.1);
      root.add(glow);
    }
    yaw.add(body);
    const mixer = new THREE.AnimationMixer(body);
    const byName = (name: string) => src.clips.find((a) => a.name === name || a.name.endsWith("|" + name));
    const bind = (name: string, loop: boolean) => {
      let clip = byName(name);
      if (!clip) return undefined;
      if (name === "crawl") {
        const end = Math.max(4, Math.floor(clip.duration * 30 * 0.7));
        clip = THREE.AnimationUtils.subclip(clip, "crawl", 0, end, 30);
      }
      const action = mixer.clipAction(clip);
      action.enabled = true;
      action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      action.clampWhenFinished = !loop;
      return action;
    };
    const clips: Record<string, THREE.AnimationAction | undefined> = {
      idle: bind("idle", true),
      walk: bind("walk", true),
      run: bind("run", true),
      crouch: bind("crouch", true),
      crouchpose: bind("crouchpose", true),
      fall: bind("fall", false),
      lie: bind("lie", true),
      crawl: bind("crawl", true),
      standup: bind("standup", false),
    };
    if (!clips.idle) {
      const najdi = (re: RegExp) => src.clips.find((a) => re.test(a.name));
      const idleClip = najdi(/^idle$/i) || najdi(/idle/i) || src.clips[0];
      const walkClip = najdi(/^walk$/i) || najdi(/walk|run/i) || idleClip;
      if (idleClip) clips.idle = mixer.clipAction(idleClip);
      if (walkClip) clips.walk = mixer.clipAction(walkClip);
    }
    clips.idle?.play();
    const idle = clips.idle;
    const walk = clips.walk || clips.idle;
    const longArms: THREE.Object3D[] = [];
    const eyes: THREE.Mesh[] = [];
    if (monster) {
      body.traverse((o) => {
        if (/upperarm|lowerarm/i.test(o.name)) longArms.push(o);
        if (/head$/i.test(o.name)) {
          const mat = new THREE.MeshStandardMaterial({
            color: 0x1a0505,
            emissive: 0xff1a08,
            emissiveIntensity: 2.4,
            roughness: 0.15,
          });
          const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), mat);
          const e2 = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), mat);
          e1.position.set(-0.06, 0.04, 0.12);
          e2.position.set(0.06, 0.04, 0.12);
          o.add(e1, e2);
          eyes.push(e1, e2);
        }
      });
    }
    const dummy = new THREE.Group();
    const crate = mesh(0.28, 0.22, 0.28, 0x6a5344, 0);
    crate.position.set(0.28, 0.85, 0.25);
    crate.visible = false;
    yaw.add(crate);
    return {
      root,
      yaw,
      legL: dummy,
      legR: dummy,
      armL: dummy,
      armR: dummy,
      head: dummy,
      crate,
      model: monster ? -1 : 0,
      phase: 0,
      swing: 0,
      fall: 0,
      ready: false,
      monster,
      eyes,
      mixer,
      idle,
      walk,
      clips,
      clip: "idle",
      once: null,
      posture: 0,
      wasAlive: true,
      animT: 0,
      walking: false,
      lastPos: new THREE.Vector3(),
      gltf: true,
      longArms,
    };
  }

  private makeBoxHuman(model: number): Rig {
    const look = LOOKS[model % LOOKS.length];
    const cloth = new THREE.MeshStandardMaterial({ color: look.suit, roughness: 0.82, metalness: 0.04 });
    const skin = new THREE.MeshStandardMaterial({ color: look.skin, roughness: 0.62, metalness: 0 });
    const dark = new THREE.MeshStandardMaterial({ color: look.boot, roughness: 0.7, metalness: 0.08 });
    const trim = new THREE.MeshStandardMaterial({ color: look.accent, roughness: 0.45, metalness: 0.2 });
    const root = new THREE.Group();
    const yaw = new THREE.Group();
    yaw.scale.set(look.wide, look.tall, look.wide);
    root.add(yaw);
    const hip = 0.92;
    const legL = new THREE.Group();
    const legR = new THREE.Group();
    legL.position.set(-0.11, hip, 0);
    legR.position.set(0.11, hip, 0);
    for (const leg of [legL, legR]) {
      leg.add(mesh(0.15, 0.46, 0.16, look.suit, -0.22, cloth));
      leg.add(mesh(0.13, 0.4, 0.14, look.boot, -0.64, dark));
      const boot = mesh(0.16, 0.1, 0.22, look.boot, -0.86, dark);
      boot.position.z = 0.03;
      leg.add(boot);
    }
    const torso = mesh(0.4, 0.5, 0.22, look.suit, 0.28, cloth);
    torso.position.y = hip;
    const chest = mesh(0.28, 0.16, 0.06, look.accent, 0.38, trim);
    chest.position.set(0, hip, 0.12);
    const belt = mesh(0.42, 0.08, 0.24, look.boot, 0.02, dark);
    belt.position.y = hip;
    const armL = new THREE.Group();
    const armR = new THREE.Group();
    armL.position.set(-0.3, hip + 0.4, 0);
    armR.position.set(0.3, hip + 0.4, 0);
    armL.add(mesh(0.12, 0.34, 0.12, look.suit, -0.16, cloth));
    armL.add(mesh(0.1, 0.3, 0.1, look.skin, -0.46, skin));
    armR.add(mesh(0.12, 0.34, 0.12, look.suit, -0.16, cloth));
    armR.add(mesh(0.1, 0.3, 0.1, look.skin, -0.46, skin));
    const handL = mesh(0.1, 0.08, 0.08, look.skin, -0.64, skin);
    const handR = mesh(0.1, 0.08, 0.08, look.skin, -0.64, skin);
    armL.add(handL);
    armR.add(handR);
    const head = new THREE.Group();
    head.position.y = hip + 0.64;
    head.add(mesh(0.24, 0.28, 0.24, look.skin, 0.16, skin));
    const hair = mesh(0.26, 0.12, 0.26, look.hair, 0.32);
    head.add(hair);
    const brow = mesh(0.2, 0.04, 0.06, look.hair, 0.22);
    brow.position.z = 0.12;
    head.add(brow);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.3, metalness: 0.1 });
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), eyeMat);
    const eyeR = eyeL.clone();
    eyeL.position.set(-0.06, 0.16, 0.12);
    eyeR.position.set(0.06, 0.16, 0.12);
    head.add(eyeL, eyeR);
    if (look.hat === "cap") {
      const cap = mesh(0.3, 0.07, 0.3, look.accent, 0.38, trim);
      const brim = mesh(0.3, 0.03, 0.12, look.accent, 0.34, trim);
      brim.position.z = 0.16;
      head.add(cap, brim);
    } else if (look.hat === "helm") {
      head.add(mesh(0.32, 0.18, 0.32, 0x3a4552, 0.34));
      const lamp = mesh(0.08, 0.06, 0.06, 0xfff1c9, 0.18);
      lamp.position.set(0.1, 0, 0.16);
      (lamp.material as THREE.MeshStandardMaterial).emissive = new THREE.Color(0xc6a15a);
      (lamp.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.6;
      head.add(lamp);
    } else if (look.hat === "hood") {
      head.add(mesh(0.34, 0.26, 0.32, look.suit, 0.28, cloth));
    }
    const crate = mesh(0.22, 0.16, 0.22, 0x6b4e32, 0.08);
    crate.position.set(0.22, hip + 0.12, 0.18);
    crate.visible = false;
    yaw.add(legL, legR, torso, chest, belt, armL, armR, head, crate);
    return {
      root, yaw, legL, legR, armL, armR, head, crate, model, phase: 0, swing: 0, fall: 0, ready: false,
      animT: 0, walking: false, lastPos: new THREE.Vector3(), clip: "idle", once: null, posture: 0, wasAlive: true,
    };
  }

  private makeMonster(): Rig {
    const gl = this.makeGltf("/assets/models/monster.glb", 1.85, true);
    if (gl) return gl;
    const hide = new THREE.MeshStandardMaterial({ color: 0x140e14, roughness: 0.55, metalness: 0.08 });
    const raw = new THREE.MeshStandardMaterial({ color: 0x2a1a22, roughness: 0.42, metalness: 0.05 });
    const root = new THREE.Group();
    const yaw = new THREE.Group();
    root.add(yaw);
    const legL = new THREE.Group();
    const legR = new THREE.Group();
    legL.position.set(-0.14, 1.2, 0.05);
    legR.position.set(0.14, 1.2, 0.05);
    for (const leg of [legL, legR]) {
      const thigh = mesh(0.11, 0.7, 0.11, 0x120c12, -0.28, hide);
      thigh.rotation.x = -0.35;
      const shin = mesh(0.09, 0.7, 0.09, 0x1a1016, -0.7, raw);
      shin.rotation.x = 0.55;
      shin.position.z = 0.12;
      const foot = mesh(0.12, 0.06, 0.28, 0x0c080c, -1.05, hide);
      foot.position.z = 0.18;
      leg.add(thigh, shin, foot);
    }
    const torso = mesh(0.38, 0.95, 0.18, 0x100c12, 0.42, hide);
    torso.position.set(0, 1.15, 0.08);
    torso.rotation.x = 0.35;
    const rib = mesh(0.42, 0.08, 0.2, 0x24161c, 0.55, raw);
    rib.position.set(0, 1.35, 0.12);
    const armL = new THREE.Group();
    const armR = new THREE.Group();
    armL.position.set(-0.28, 1.85, 0.1);
    armR.position.set(0.28, 1.85, 0.1);
    for (const arm of [armL, armR]) {
      const upper = mesh(0.08, 0.7, 0.08, 0x160f16, -0.3, hide);
      upper.rotation.z = arm === armL ? 0.15 : -0.15;
      const fore = mesh(0.07, 0.75, 0.07, 0x1c1218, -0.85, raw);
      arm.add(upper, fore);
      for (let f = 0; f < 3; f++) {
        const claw = mesh(0.025, 0.22, 0.025, 0x3a3030, -1.28, raw);
        claw.position.x = (f - 1) * 0.045;
        claw.rotation.x = -0.4;
        arm.add(claw);
      }
    }
    const head = new THREE.Group();
    head.position.set(0, 2.05, 0.22);
    head.rotation.x = 0.4;
    const skull = mesh(0.22, 0.36, 0.26, 0x1a1216, 0.12, hide);
    head.add(skull);
    const jaw = new THREE.Group();
    jaw.position.set(0, -0.02, 0.06);
    jaw.add(mesh(0.16, 0.08, 0.18, 0x120c10, -0.04, raw));
    head.add(jaw);
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xfff6e8,
      emissive: 0xffe2b0,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    const e1 = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), eyeMat);
    const e2 = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), eyeMat);
    e1.position.set(-0.06, 0.16, 0.12);
    e2.position.set(0.07, 0.18, 0.11);
    e2.scale.set(0.7, 1.3, 1);
    head.add(e1, e2);
    const crate = mesh(0.1, 0.1, 0.1, 0x000000, 0);
    crate.visible = false;
    yaw.add(legL, legR, torso, rib, armL, armR, head, crate);
    return {
      root,
      yaw,
      legL,
      legR,
      armL,
      armR,
      head,
      crate,
      jaw,
      model: -1,
      phase: 0,
      swing: 0,
      fall: 0,
      ready: false,
      monster: true,
      eyes: [e1, e2],
      animT: 0,
      walking: false,
      lastPos: new THREE.Vector3(),
      clip: "idle",
      once: null,
      posture: 0,
      wasAlive: true,
    };
  }

  private clearLevel() {
    for (const o of this.trash) {
      this.scene.remove(o);
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        if (m.geometry && !m.userData.keepGeo) m.geometry.dispose();
      });
    }
    this.trash = [];
    for (const l of this.lamps) this.scene.remove(l);
    this.lamps = [];
    if (this.keyLight) this.scene.remove(this.keyLight);
    this.keyLight = null;
  }

  private buildLevel(rows: string[], level: number) {
    this.clearLevel();
    const themes = [
      { wall: "/tex/wall.jpg", nor: "/tex/wall_nor.jpg", ground: "/tex/floor.jpg", tint: 0xffffff, lamp: 0xc5d4e0, fog: 0x05070a },
      { wall: "/tex/peel.jpg", nor: "", ground: "/tex/floor.jpg", tint: 0xe4d2b8, lamp: 0xe7c08a, fog: 0x120e0a },
      { wall: "/tex/metal.jpg", nor: "", ground: "/tex/ceil.jpg", tint: 0xb7c8c4, lamp: 0x7ec8b4, fog: 0x06110f },
      { wall: "/tex/brick.jpg", nor: "", ground: "/tex/floor.jpg", tint: 0xd2b0a0, lamp: 0xd08464, fog: 0x140a08 },
      { wall: "/tex/peel.jpg", nor: "", ground: "/tex/metal.jpg", tint: 0xa8a8c4, lamp: 0x9890d0, fog: 0x0a0a16 },
    ];
    const theme = themes[(Math.max(1, level) - 1) % themes.length];
    this.scene.fog = new THREE.FogExp2(theme.fog, 0.028 + (level % 3) * 0.004);
    const tex = buildTextures();
    const wallA = makeMaterial(tex.wall, 2, 2);
    const wallB = makeMaterial(tex.peel, 2, 2);
    wallA.color.setHex(theme.tint);
    wallB.color.setHex(theme.tint);
    const floorM = makeMaterial(tex.floor, 28, 28);
    const ceilM = makeMaterial(tex.ceil, 18, 18);
    const metal = makeMaterial(tex.metal, 1, 1, { metalness: 0.55, roughness: 0.55 });
    const wood = makeMaterial(tex.wood, 1, 1);
    this.mats.push(wallA, wallB, floorM, ceilM, metal, wood);
    const n = (Math.max(1, level) - 1) % 5;
    foto(wallA, "wall", 0.42 + n * 0.03, 0.4);
    wallA.color.setHex(theme.tint);
    wallA.roughness = 0.62;
    wallA.color.multiplyScalar(1.35);
    foto(floorM, "floor", 8, 8);
    floorM.roughness = 0.7;
    floorM.color.multiplyScalar(1.4);
    foto(ceilM, "ceiling", 6, 6);
    ceilM.roughness = 0.75;
    ceilM.color.multiplyScalar(1.25);
    metal.map = photo("/tex/metal.jpg", true, 1, 1);
    wood.map = photo("/tex/wood.jpg", true, 0.7, 0.7);
    const walls = exposedWalls(rows, wallA, 0, 3, 0);
    const skirt = exposedWalls(rows, wood, 0, 0.18, 0.045);
    this.scene.add(walls, skirt);
    this.trash.push(walls, skirt);
    const span = rows.length * 2;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(span, span), floorM);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(span / 2, 0, span / 2);
    ground.receiveShadow = true;
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(span, span), ceilM);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(span / 2, 3, span / 2);
    this.scene.add(ground, ceil);
    this.trash.push(ground, ceil);

    // Jedna lampa uprostřed každé místnosti; skutečných světel je jen 8 a jdou za hráčem.
    this.bulbs = [];
    for (let z = 6; z < rows.length; z += 11) {
      for (let x = 6; x < rows.length; x += 11) {
        if (rows[z]?.[x] !== "#") this.bulbs.push({ x: x * 2 + 1, z: z * 2 + 1 });
      }
    }
    for (const s of this.bulbs) {
      const bulb = new THREE.Mesh(
        new THREE.BoxGeometry(0.6, 0.08, 0.6),
        new THREE.MeshStandardMaterial({ color: 0xc6d0c8, emissive: theme.lamp, emissiveIntensity: 1.2 }),
      );
      bulb.position.set(s.x, 2.95, s.z);
      this.scene.add(bulb);
      this.trash.push(bulb);
    }
    for (let i = 0; i < Math.min(8, this.bulbs.length); i++) {
      const light = new THREE.PointLight(theme.lamp, 8, 18, 1.4);
      light.position.set(this.bulbs[i].x, 2.7, this.bulbs[i].z);
      this.scene.add(light);
      this.lamps.push(light);
    }
    this.keyLight = new THREE.PointLight(0x9fd3e0, 0.4, 6, 2);
    this.scene.add(this.keyLight);
    this.placeClutter(rows);
  }

  private placeClutter(rows: string[]) {
    const kinds = ["chair", "desk", "bed", "shelf", "lamp", "sofa", "table", "cabinet"] as const;
    const tall: Record<(typeof kinds)[number], number> = {
      chair: 0.9,
      desk: 0.75,
      bed: 0.5,
      shelf: 1.7,
      lamp: 1.45,
      sofa: 0.75,
      table: 0.55,
      cabinet: 1.15,
    };
    let n = 0;
    for (let z = 2; z < rows.length - 2 && n < 18; z++) {
      for (let x = 2; x < rows[z].length - 2 && n < 18; x++) {
        if (rows[z][x] !== ".") continue;
        const west = rows[z][x - 1] === "#";
        const east = rows[z][x + 1] === "#";
        const north = rows[z - 1]?.[x] === "#";
        const south = rows[z + 1]?.[x] === "#";
        if (!west && !east && !north && !south) continue;
        if ((x * 5 + z * 3) % 7 !== 0) continue;
        const kind = kinds[(x + z) % kinds.length];
        const obj = this.prop(PROPS[kind], tall[kind], 0.62);
        if (!obj) continue;
        const ox = west ? -0.55 : east ? 0.55 : 0;
        const oz = north ? -0.55 : south ? 0.55 : 0;
        obj.position.set(x * 2 + 1 + ox, 0, z * 2 + 1 + oz);
        obj.rotation.y = (x + z) % 2 === 0 ? 0 : Math.PI / 2;
        obj.userData.kind = "furn";
        this.scene.add(obj);
        this.trash.push(obj);
        n++;
      }
    }
  }

  private prop(url: string, height: number, shade: number) {
    const src = takeModel(url);
    if (!src) return null;
    const root = new THREE.Group();
    const body = src.scene;
    body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      o.userData.keepGeo = true;
      if (!mesh.isMesh) return;
      mesh.castShadow = this.shadows;
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mesh.material = mats.map((mat) => {
        const copy = mat.clone();
        if (copy instanceof THREE.MeshStandardMaterial) {
          copy.color.multiplyScalar(shade);
          copy.roughness = Math.max(copy.roughness, 0.62);
        }
        return copy;
      });
    });
    const box = new THREE.Box3().setFromObject(body);
    const h = Math.max(0.01, box.max.y - box.min.y);
    const s = height / h;
    body.scale.setScalar(s);
    body.position.set(-(box.min.x + box.max.x) * 0.5 * s, -box.min.y * s, -(box.min.z + box.max.z) * 0.5 * s);
    root.add(body);
    return root;
  }

  private ensureProps(snap: Snap) {
    const sig =
      snap.mapId +
      ":" +
      snap.loots.map((l) => `${l.id}@${l.x.toFixed(2)},${l.z.toFixed(2)}`).join("|") +
      ":" +
      snap.lockers.length +
      ":" +
      snap.elevator.x.toFixed(1);
    if (sig === this.lootSig && this.trash.some((o) => o.userData.kind === "locker")) {
      this.poseMerchant(snap);
      return;
    }
    this.lootSig = sig;
    for (const o of [...this.trash]) {
      if (o.userData.kind === "loot" || o.userData.kind === "locker" || o.userData.kind === "elev" || o.userData.kind === "merchant") {
        this.scene.remove(o);
        this.trash = this.trash.filter((t) => t !== o);
      }
    }
    this.merchant = null;
    this.merchantMixer = null;
    snap.loots.forEach((l, i) => {
      const mesh = lootModel(l.name);
      mesh.position.set(l.x, 0.02, l.z);
      mesh.rotation.y = (l.id % 7) * 0.45;
      mesh.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      mesh.userData.kind = "loot";
      mesh.userData.i = i;
      this.scene.add(mesh);
      this.trash.push(mesh);
    });
    const metal = this.mats[4];
    const paint = new THREE.MeshStandardMaterial({ color: 0x3f5a63, roughness: 0.55, metalness: 0.4 });
    const front = new THREE.MeshStandardMaterial({ map: lockerFront(), roughness: 0.5, metalness: 0.35 });
    for (const k of snap.lockers) {
      const spot = lockerSpot(FLOORS[snap.mapId] ?? FLOORS[0], k);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.2, 0.86), [paint, paint, paint, paint, front, paint]);
      cab.position.set(spot.x, 1.1, spot.z);
      // přední stěna (+Z) míří od zdi
      cab.rotation.y = Math.atan2(-spot.dx, -spot.dz);
      cab.castShadow = true;
      cab.userData.kind = "locker";
      this.scene.add(cab);
      this.trash.push(cab);
    }
    const cabin = new THREE.Group();
    cabin.userData.kind = "elev";
    const cab = cabinPlacement(snap.elevator);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.45,
      roughness: 0.55,
      emissive: 0x0b1c22,
      emissiveIntensity: 0.2,
      map: steel(false),
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.8,
      metalness: 0.1,
      map: steel(true),
    });
    const back = new THREE.Mesh(new THREE.BoxGeometry(cab.width, cab.height, 0.16), wallMat);
    back.position.set(0, cab.height / 2, -cab.depth / 2);
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.14, cab.height, cab.depth), wallMat);
    sideL.position.set(-cab.width / 2, cab.height / 2, 0);
    const sideR = sideL.clone();
    sideR.position.x = cab.width / 2;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(cab.width - 0.2, 0.08, cab.depth - 0.15), floorMat);
    deck.position.set(0, 0.04, 0);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(cab.width, 0.18, 0.22), wallMat);
    lintel.position.set(0, cab.height - 0.06, cab.depth / 2 - 0.08);
    cabin.add(back, sideL, sideR, deck, lintel);
    const doorMat = wallMat.clone();
    this.doors = [-1, 1].map((side) => {
      const door = new THREE.Mesh(new THREE.BoxGeometry(cab.width / 2, cab.height - 0.15, 0.08), doorMat);
      door.userData.side = side;
      door.userData.width = cab.width / 2;
      door.position.set((side * cab.width) / 4, (cab.height - 0.15) / 2, cab.depth / 2);
      cabin.add(door);
      return door;
    });
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.55, 0.36),
      new THREE.MeshStandardMaterial({ color: 0x1c1f22, metalness: 0.6, roughness: 0.4 }),
    );
    plate.position.set(cab.width / 2 - 0.11, 1.3, cab.depth * 0.22);
    this.button = new THREE.MeshStandardMaterial({ color: 0x551111, emissive: 0xff2a1a, emissiveIntensity: 0.9 });
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 20), this.button);
    knob.rotation.z = Math.PI / 2;
    knob.position.set(cab.width / 2 - 0.18, 1.34, cab.depth * 0.22);
    const sign = document.createElement("canvas");
    sign.width = 256;
    sign.height = 64;
    const ink = sign.getContext("2d")!;
    ink.fillStyle = "#f2c14e";
    ink.fillRect(0, 0, 256, 64);
    ink.fillStyle = "#111";
    ink.font = "bold 44px monospace";
    ink.textAlign = "center";
    ink.fillText("ODJEZD", 128, 47);
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.44, 0.11),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sign) }),
    );
    label.rotation.y = -Math.PI / 2;
    label.position.set(cab.width / 2 - 0.16, 1.67, cab.depth * 0.22);
    cabin.add(plate, knob, label);
    cabin.position.set(cab.x, 0, cab.z);
    cabin.rotation.y = cab.yaw;
    this.scene.add(cabin);
    this.trash.push(cabin);
    const merchant = new THREE.Group();
    const trader = takeModel("/assets/models/trader.glb");
    if (trader) {
      const body = trader.scene;
      body.traverse((o) => {
        const mesh = o as THREE.Mesh;
        o.userData.keepGeo = true;
        if (mesh.isMesh) {
          mesh.castShadow = this.shadows;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
        }
      });
      plant(body, 1.68);
      merchant.add(body);
      this.merchantMixer = new THREE.AnimationMixer(body);
      const idleClip = trader.clips.find((a) => /idle/i.test(a.name)) || trader.clips[0];
      if (idleClip) this.merchantMixer.clipAction(idleClip).play();
    } else {
      const coat = new THREE.MeshStandardMaterial({ color: 0x1a1612, roughness: 0.75 });
      const pallor = new THREE.MeshStandardMaterial({ color: 0xcbb8a2, roughness: 0.55 });
      merchant.add(mesh(0.42, 1.15, 0.22, 0x1a1612, 1.15, coat));
      merchant.add(mesh(0.22, 0.28, 0.2, 0xcbb8a2, 1.85, pallor));
    }
    const counter = this.prop(PROPS.desk, 0.72, 0.85) ?? mesh(1.15, 0.72, 0.42, 0x2a241c, 0.36);
    counter.position.set(0, 0, 0.85);
    merchant.add(counter);
    merchant.position.set(0, 0, -cab.depth * 0.16);
    merchant.userData.kind = "merchant";
    cabin.add(merchant);
    this.merchant = merchant;
    const bulb = new THREE.PointLight(0xfff1d2, 9, 8, 1.5);
    bulb.position.set(0, 2.45, -0.2);
    cabin.add(bulb);
    this.keyLight?.position.set(snap.elevator.x, 2.6, snap.elevator.z);
  }

  private poseMerchant(_snap: Snap) {
    if (this.merchant) this.merchant.visible = true;
  }

  private playClip(rig: Rig, name: string, loop: boolean, fade = 0.16) {
    const next = rig.clips?.[name] || rig.clips?.idle || rig.idle;
    if (!next) return;
    const key = rig.clips?.[name] ? name : "idle";
    if (rig.clip === key && next.isRunning()) return;
    const prev = rig.clips?.[rig.clip] || rig.idle;
    if (prev && prev !== next) prev.fadeOut(fade);
    next.reset().fadeIn(fade).setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.enabled = true;
    next.paused = false;
    next.play();
    rig.clip = key;
    rig.once = loop ? null : key;
  }

  private clipDone(rig: Rig, name: string) {
    const action = rig.clips?.[name];
    if (!action) return true;
    const duration = action.getClip().duration;
    return duration < 0.05 || action.time >= duration - 0.04;
  }

  private pose(rig: Rig, speed: number, dt: number, alive: boolean, posture = 0) {
    if (rig.mixer && rig.gltf && (rig.clips?.idle || rig.idle)) {
      rig.yaw.rotation.x = 0;
      rig.yaw.position.y = 0;
      const done = rig.once ? this.clipDone(rig, rig.once) : false;
      if (!alive) {
        rig.wasAlive = false;
        if (rig.clip !== "fall" && rig.clip !== "lie") this.playClip(rig, "fall", false, 0.12);
        else if (rig.clip === "fall" && done) this.playClip(rig, "lie", true, 0.05);
      } else if (!rig.wasAlive) {
        rig.wasAlive = true;
        this.playClip(rig, "standup", false, 0.12);
      } else if (rig.once === "standup" && !done) {
        /* dohrát vstávání */
      } else if (rig.once === "fall" && posture === 2 && !done) {
        /* pád na zem */
      } else if (posture === 2 && rig.posture !== 2) {
        this.playClip(rig, "fall", false, 0.1);
      } else if (rig.posture === 2 && posture !== 2) {
        this.playClip(rig, "standup", false, 0.12);
      } else if (posture === 2) {
        // plazení je v klipu otočené dopředu; v klidu drží poslední snímek pádu
        this.playClip(rig, speed > 0.25 ? "crawl" : "lie", true, 0.12);
      } else if (posture === 1) {
        this.playClip(rig, speed > 0.25 ? "crouch" : "crouchpose", true, 0.14);
      } else if (speed > 5.4 && rig.clips?.run) {
        this.playClip(rig, "run", true, 0.12);
      } else if (speed > 0.35) {
        this.playClip(rig, "walk", true, 0.14);
      } else {
        this.playClip(rig, "idle", true, 0.18);
      }
      if (alive) rig.posture = posture;
      const active = rig.clips?.[rig.clip];
      if (active && rig.clip === "walk") active.timeScale = Math.min(2.4, Math.max(0.85, speed / 1.7));
      if (active && rig.clip === "run") active.timeScale = Math.min(1.7, Math.max(0.85, speed / 4.9));
      if (active && rig.clip === "crouch") active.timeScale = Math.min(3.2, Math.max(0.9, speed / 0.65));
      if (active && rig.clip === "crawl") active.timeScale = 1.15;
      rig.mixer.update(dt);
      rig.root.traverse((o) => {
        const skinned = o as THREE.SkinnedMesh;
        if (skinned.isSkinnedMesh) skinned.skeleton.update();
      });
      return;
    }
    const target = alive && speed > 0.35 ? Math.min(0.9, 0.35 + speed * 0.12) : 0;
    rig.swing = damp(rig.swing, target, 5, dt);
    const rate = alive ? Math.max(1.2, speed * 2.1) : 0;
    if (rig.swing > 0.05) rig.phase += dt * rate;
    const s = Math.sin(rig.phase) * rig.swing;
    rig.legL.rotation.x = s;
    rig.legR.rotation.x = -s;
    rig.armL.rotation.x = -s * 0.85;
    rig.armR.rotation.x = s * 0.85;
    rig.fall = damp(rig.fall, alive ? 0 : 1, 4, dt);
    rig.yaw.rotation.x = rig.fall * 1.25;
    rig.yaw.position.y = -rig.fall * 0.75;
  }

  private ensureMonsters(n: number) {
    while (this.skinMonsters.length < n) {
      const rig = this.makeMonster();
      rig.root.visible = false;
      this.scene.add(rig.root);
      this.skinMonsters.push(rig);
      this.skinHumans.push(null);
      this.skinModels.push(-2);
    }
  }

  private showSkin(i: number, skin: SkinSnap, snap: Snap, dt: number) {
    if (skin.as) {
      const orig = snap.players.find((p) => p.id === skin.as);
      if (i === 0 && orig) this.copyId = orig.id;
      const model = orig?.model ?? 0;
      if (!this.skinHumans[i] || this.skinModels[i] !== model) {
        const prev = this.skinHumans[i];
        if (prev) this.scene.remove(prev.root);
        const human = this.makeHuman(model);
        this.skinHumans[i] = human;
        this.skinModels[i] = model;
        this.scene.add(human.root);
      }
    }
    const morphWindow = skin.mode === "chase" && snap.now < skin.runAt;
    const morphT = morphWindow ? 1 - (skin.runAt - snap.now) / 2000 : skin.mode === "chase" ? 1 : 0;
    const showHuman = skin.mode === "mimic" || skin.mode === "morph" || (morphWindow && morphT < 0.5);
    const showMonster = skin.mode === "stalk" || skin.mode === "chase";
    const human = this.skinHumans[i];
    if (human) {
      human.root.visible = showHuman;
      human.root.position.x = damp(human.root.position.x, skin.x, 10, dt);
      human.root.position.z = damp(human.root.position.z, skin.z, 10, dt);
      if (!human.ready) {
        human.root.position.set(skin.x, 0, skin.z);
        human.lastPos.copy(human.root.position);
        human.ready = true;
      }
      human.yaw.rotation.y = dampAng(human.yaw.rotation.y, skin.yaw + Math.PI, 10, dt);
      const stretch = morphWindow ? 1 + morphT * 0.6 : 1;
      human.root.scale.set(1 - (stretch - 1) * 0.3, stretch, 1 - (stretch - 1) * 0.3);
      this.pose(human, skin.anim, dt, true, 0);
      if (skin.mode === "morph") human.root.visible = Math.sin(snap.now * 0.03 + i) > -0.2;
    }
    const monster = this.skinMonsters[i];
    if (!monster) return;
    monster.root.visible = showMonster && !(morphWindow && morphT < 0.5);
    monster.root.position.x = skin.x;
    monster.root.position.z = skin.z;
    monster.yaw.rotation.y = skin.yaw + Math.PI;
    const tall = skin.mode === "stalk" ? 0.86 : 1;
    monster.root.scale.set(tall, tall, tall);
    this.pose(monster, skin.anim, dt, true, 0);
    const reach = skin.mode === "chase" ? -1.15 : skin.mode === "stalk" ? -0.35 : -0.15;
    monster.armL.rotation.x = reach;
    monster.armR.rotation.x = reach;
    if (monster.jaw) monster.jaw.rotation.x = skin.mode === "chase" ? 0.7 : 0.15;
    for (const e of monster.eyes ?? []) {
      (e.material as THREE.MeshStandardMaterial).emissiveIntensity = skin.mode === "chase" ? 4 : 0.55;
    }
  }

  sync(
    snap: Snap,
    dt: number,
    selfId: string,
    look: { yaw: number; pitch: number; hop?: number },
    view: { x: number; y: number; z: number; yaw: number; pitch: number } | null,
  ) {
    const closed = snap.round === "ride" || (snap.round === "closing" && snap.until - snap.now < 1500);
    this.doorOpen += ((closed ? 0 : 1) - this.doorOpen) * Math.min(1, dt * 3);
    const width = 1 - this.doorOpen * 0.86;
    for (const door of this.doors) {
      const { side, width: w } = door.userData as { side: number; width: number };
      door.scale.x = width;
      door.position.x = side * (w - (w * width) / 2);
    }
    if (this.button) {
      const ready = snap.round !== "floor" || snap.bank >= snap.quota;
      this.button.color.setHex(ready ? 0x115522 : 0x551111);
      this.button.emissive.setHex(ready ? 0x2aff6a : 0xff2a1a);
    }
    if (snap.mapId !== this.mapId || snap.floor !== this.floorN) {
      this.mapId = snap.mapId;
      this.floorN = snap.floor;
      this.buildLevel(FLOORS[snap.mapId] ?? FLOORS[0], snap.floor);
      this.ensureProps(snap);
    } else this.ensureProps(snap);

    for (const o of this.trash) {
      if (o.userData.kind === "loot") o.visible = true;
      if (o.userData.kind === "elev") {
        const open = snap.bank >= snap.quota && snap.round === "floor";
        o.traverse((c) => {
          let n: THREE.Object3D | null = c;
          while (n) {
            if (n === this.merchant) return;
            n = n.parent;
          }
          const mat = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (!mat?.emissive) return;
          mat.emissive.setHex(open ? 0x145e6a : 0x0b1c22);
          mat.emissiveIntensity = open ? 0.55 : 0.12;
        });
      }
      if (o.userData.kind === "merchant") o.visible = true;
    }
    if (this.keyLight) this.keyLight.intensity = snap.bank >= snap.quota && snap.round === "floor" ? 4 : 0.35;

    const seen = new Set<string>();
    for (const p of snap.players) {
      if (p.bot && p.id === selfId) continue;
      seen.add(p.id);
      let rig = this.players.get(p.id);
      if (!rig || rig.model !== p.model) {
        if (rig) this.scene.remove(rig.root);
        rig = this.makeHuman(p.model);
        this.players.set(p.id, rig);
        this.scene.add(rig.root);
      }
      if (!rig.ready) {
        rig.root.position.set(p.x, 0, p.z);
        rig.lastPos.copy(rig.root.position);
        rig.ready = true;
      } else {
        rig.root.position.x = damp(rig.root.position.x, p.x, p.id === selfId ? 18 : 10, dt);
        rig.root.position.z = damp(rig.root.position.z, p.z, p.id === selfId ? 18 : 10, dt);
      }
      const face = p.id === selfId && p.alive ? look.yaw : p.yaw;
      rig.yaw.rotation.y = dampAng(rig.yaw.rotation.y, face + Math.PI, 14, dt);
      rig.head.rotation.x = p.pitch * 0.35;
      const downed = !p.alive || (p.stunUntil ?? 0) > snap.now;
      const own = p.id === selfId && p.alive && !downed;
      rig.root.visible = !p.hidden && !own;
      if (!own && rig.gltf) {
        rig.root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh && mesh !== rig.crate) mesh.visible = true;
        });
      }
      rig.crate.visible = p.carrying && p.alive && !downed;
      const anim = p.speed;
      this.pose(rig, downed ? 0 : anim, dt, !downed && p.alive, p.hidden ? 0 : (p.posture ?? 0));
    }
    for (const [id, rig] of this.players) {
      if (!seen.has(id)) {
        this.scene.remove(rig.root);
        this.players.delete(id);
      }
    }

    const list = snap.skins?.length ? snap.skins : [snap.skin];
    this.ensureMonsters(list.length);
    let frantic = false;
    list.forEach((skin, i) => {
      this.showSkin(i, skin, snap, dt);
      const morphWindow = skin.mode === "chase" && snap.now < skin.runAt;
      if (skin.mode === "morph" || morphWindow) frantic = true;
    });
    for (let i = list.length; i < this.skinMonsters.length; i++) {
      this.skinMonsters[i].root.visible = false;
      if (this.skinHumans[i]) this.skinHumans[i]!.root.visible = false;
    }

    if (!this.flareObj) {
      this.flareObj = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 10, 10),
        new THREE.MeshStandardMaterial({ color: 0xffb060, emissive: 0xff6a1a, emissiveIntensity: 2 }),
      );
      this.flareLight = new THREE.PointLight(0xff7a2a, 0, 8, 2);
      this.scene.add(this.flareObj, this.flareLight);
    }
    const flareOn = !!snap.flare && snap.now < snap.flare.until;
    this.flareObj.visible = flareOn;
    if (snap.flare && this.flareLight) {
      this.flareObj.position.set(snap.flare.x, 0.2, snap.flare.z);
      this.flareLight.position.set(snap.flare.x, 1.2, snap.flare.z);
      this.flareLight.intensity = flareOn ? 12 : 0;
    }

    this.lampT += dt;
    this.merchantMixer?.update(dt);
    {
      const cam = this.camera.position;
      const dist = (b: { x: number; z: number }) => (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2;
      const near = [...this.bulbs].sort((a, b) => dist(a) - dist(b));
      this.lamps.forEach((l, i) => l.position.set(near[i].x, 2.7, near[i].z));
    }
    this.lamps.forEach((l, i) => {
      let f = 7.2 + Math.sin(this.lampT * 6 + i * 1.7) * 1.3;
      if (Math.sin(this.lampT * 23 + i * 4) > 0.92 || Math.random() < 0.015) f = 1.2;
      if (frantic) f *= 0.2 + Math.abs(Math.sin(this.lampT * 40 + i));
      l.intensity = f;
    });

    const self = snap.players.find((p) => p.id === selfId);
    const stunned = !!self && (self.stunUntil ?? 0) > snap.now;
    const eye = !self || self.hidden ? 1.55 : stunned ? 0.28 : self.posture === 2 ? 0.32 : self.posture === 1 ? 1.05 : 1.62;
    const cam = view ?? {
      x: self?.x ?? snap.elevator.x,
      y: eye + (view ? 0 : look.hop || 0),
      z: self?.z ?? snap.elevator.z,
      yaw: look.yaw,
      pitch: look.pitch,
    };
    const bob = self && self.alive && !view && (self.posture ?? 0) === 0 ? Math.sin(this.lampT * (self.speed > 4 ? 14 : 9)) * Math.min(0.04, self.speed * 0.008) : 0;
    this.camera.position.set(cam.x, cam.y + bob, cam.z);
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = cam.yaw;
    this.camera.rotation.x = cam.pitch;
    this.shakeMag *= Math.exp(-dt * 5);
    this.camera.position.x += Math.sin(this.lampT * 30) * this.shakeMag;
    this.camera.position.y += Math.cos(this.lampT * 27) * this.shakeMag * 0.6;
    this.flash.intensity = performance.now() < this.muzzle ? 30 : 0;
    const swing = self && self.alive && !view ? Math.sin(this.lampT * (self.speed > 4 ? 12 : 8)) * Math.min(0.55, self.speed * 0.09) : 0;
    const fp = !!self?.alive && !self.hidden && !view;
    this.handL.visible = fp;
    this.handR.visible = fp;
    this.gun.visible = fp;
    this.gun.position.y = -0.26 + bob * 0.4;
    this.handR.rotation.x = -swing * 0.45;
    this.handL.rotation.x = swing;
    this.viewCam.position.copy(this.camera.position);
    this.viewCam.quaternion.copy(this.camera.quaternion);
  }

  render() {
    this.renderer.autoClear = false;
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.viewScene, this.viewCam);
  }

  project(x: number, y: number, z: number) {
    this.tmp.set(x, y, z).project(this.camera);
    if (this.tmp.z > 1) return null;
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    return { x: (this.tmp.x * 0.5 + 0.5) * w, y: (-this.tmp.y * 0.5 + 0.5) * h };
  }

  listener() {
    const e = this.camera.matrixWorld.elements;
    return {
      x: this.camera.position.x,
      y: this.camera.position.y,
      z: this.camera.position.z,
      fx: -e[8],
      fy: -e[9],
      fz: -e[10],
    };
  }

  dispose() {
    this.clearLevel();
    this.renderer.dispose();
    for (const m of this.mats) m.dispose();
  }
}

export { LOOKS };
