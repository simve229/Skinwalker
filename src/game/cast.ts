import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

export const PLAYERS = [
  "/assets/models/player1.glb",
  "/assets/models/player2.glb",
  "/assets/models/player3.glb",
  "/assets/models/player4.glb",
  "/assets/models/player5.glb",
  "/assets/models/player6.glb",
];

export const PROPS = {
  box: "/assets/box.glb",
  chair: "/assets/chair.glb",
  desk: "/assets/desk.glb",
  bed: "/assets/bed.glb",
  shelf: "/assets/shelf.glb",
  lamp: "/assets/lamp.glb",
  sofa: "/assets/sofa.glb",
  table: "/assets/table.glb",
  cabinet: "/assets/cabinet.glb",
} as const;

const ALL = [...PLAYERS, "/assets/models/monster.glb", "/assets/models/trader.glb", ...Object.values(PROPS)];

type Src = { scene: THREE.Object3D; clips: THREE.AnimationClip[] };

const cache = new Map<string, Src>();
let pending: Promise<void> | null = null;

export function preloadCast() {
  if (!pending) {
    pending = (async () => {
      for (const url of ALL) {
        try {
          const response = await fetch(url);
          const buf = await response.arrayBuffer();
          const gltf = await Promise.race([
            new GLTFLoader().parseAsync(buf, ""),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
          ]);
          if (gltf) cache.set(url, { scene: gltf.scene, clips: gltf.animations });
          else console.error("glb skip", url);
        } catch (err) {
          console.error("glb", url, err);
        }
      }
    })();
  }
  return pending;
}

export function takeModel(url: string): Src | null {
  const src = cache.get(url);
  if (!src) return null;
  return { scene: cloneSkinned(src.scene), clips: src.clips };
}

export function pickClip(clips: THREE.AnimationClip[], keys: string[]) {
  const lower = keys.map((k) => k.toLowerCase());
  return clips.find((c) => lower.some((k) => c.name.toLowerCase().includes(k)));
}
