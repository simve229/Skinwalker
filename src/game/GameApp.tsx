import { Backpack, Camera, Crosshair, Flame, Hand, HeartPulse, Package, PackageOpen, Radio, Syringe, Target } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { ABILITIES, perks } from "./abilities";
import { los } from "./brain";
import { FLOORS } from "./map";
import { chooseLine } from "./chooser";
import { filterLine, type LineType } from "./filter";
import { Sfx } from "./audio";
import { Match } from "./match";
import type { GameEvent, InvItem, LobbyPlayer, RoundPhase, ShopKey, SkinSnap, Snap } from "./types";
import { SHOP, surplusOf } from "./types";
import { decodePcm, encodePcm, Voice } from "./voice";
import { NightWorld, type Quality } from "./world";
import { seesMerchant } from "./shopAim";

type Screen = "intro" | "lobby" | "live" | "full" | "busy";
type Settings = { volume: number; mouse: number; touch: number; quality: Quality };
type Hud = {
  stamina: number;
  ammo: number;
  film: number;
  flares: number;
  adrenalin: number;
  radio: number;
  bank: number;
  quota: number;
  floor: number;
  lives: number;
  hidden: boolean;
  dead: boolean;
  phase: "play" | "end";
  round: RoundPhase;
  until: number;
  now: number;
  won: boolean;
  inElevator: boolean;
  slots: number;
  model: number;
  sel: number;
  inv: InvItem[];
  heavy: boolean;
  spare: number;
  posture: number;
  gunLeft: number;
  flareLeft: number;
  filmLeft: number;
};
type Tag = { id: string; name: string; x: number; y: number };
type Clip = { id: string; owner: string; score: number; at: number; played: number; samples: Float32Array; type?: LineType; good?: boolean };

declare global {
  interface Window {
    __controlsTest?: {
      getYaw: () => number;
      getSpeed: () => number;
      getPos: () => { x: number; z: number };
      setKeys: (codes: string[]) => void;
    };
  }
}

const SETTINGS_KEY = "skinwalker-settings";
const JOBS = ABILITIES.map((a) => a.job);
const GOODS: { key: ShopKey; label: string; note: string; Pic: typeof Camera }[] = [
  { key: "gun", label: "Zbraň", note: "Neomezené náboje na 5 minut.", Pic: Crosshair },
  { key: "ammo", label: "Náboje", note: "3 náboje do společné zásoby.", Pic: Target },
  { key: "flares", label: "Světlice", note: "5 minut je používáš bez spotřeby. Na chvíli zmrazí monstrum.", Pic: Flame },
  { key: "film", label: "Polaroid", note: "5 minut fotíš bez spotřeby filmu.", Pic: Camera },
  { key: "adrenalin", label: "Adrenalin", note: "Sprint bez únavy.", Pic: Syringe },
  { key: "radio", label: "Vábnička", note: "Monstrum k ní 5 sekund jde.", Pic: Radio },
  { key: "bag", label: "Batoh", note: "O 2 místa víc v inventáři.", Pic: Backpack },
  { key: "life", label: "Život", note: "Jeden život navíc pro tým.", Pic: HeartPulse },
];

function Icon({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="mx-auto h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

function itemAt(inv: InvItem[], cell: number) {
  let c = 0;
  for (let i = 0; i < inv.length; i++) {
    const w = inv[i].heavy ? 2 : 1;
    if (cell >= c && cell < c + w) return i;
    c += w;
  }
  return -1;
}

function packSlots(inv: InvItem[], slots: number, sel: number) {
  const cells: { label: string; index: number; on: boolean; span: boolean }[] = [];
  let c = 0;
  for (let i = 0; i < inv.length && c < slots; i++) {
    const w = inv[i].heavy ? 2 : 1;
    cells.push({
      label: `${inv[i].name} ${inv[i].value}`,
      index: i,
      on: i === sel,
      span: w === 2,
    });
    c += w;
  }
  while (c < slots) {
    cells.push({ label: "", index: -1, on: false, span: false });
    c += 1;
  }
  return cells;
}

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { volume: 0.8, mouse: 0.0022, touch: 0.005, quality: "med", ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return { volume: 0.8, mouse: 0.0022, touch: 0.005, quality: "med" };
}

function peerId() {
  const k = "skinwalker-id";
  let id = sessionStorage.getItem(k) ?? "";
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    id = crypto.randomUUID();
    sessionStorage.setItem(k, id);
  }
  return id;
}

function makeCode() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 4; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}

function skinList(snap: Snap | null): SkinSnap[] {
  if (!snap) return [];
  return snap.skins?.length ? snap.skins : [snap.skin];
}

function nearestSkin(snap: Snap | null, x: number, z: number) {
  const list = skinList(snap);
  let best = list[0];
  let bestD = Infinity;
  for (const s of list) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

function skinPos(snap: Snap | null) {
  const s = nearestSkin(snap, 0, 0) ?? snap?.skin;
  if (!s) return { x: 0, y: 1.4, z: 0 };
  return { x: s.x, y: 1.5, z: s.z };
}

export function GameApp() {
  const [screen, setScreen] = useState<Screen>("intro");
  const [name, setName] = useState("");
  const [room, setRoom] = useState("");
  const [model, setModel] = useState(0);
  const [consent, setConsent] = useState(false);
  const [lobby, setLobby] = useState<LobbyPlayer[]>([]);
  const [qr, setQr] = useState("");
  const [level, setLevel] = useState(0);
  const [settings, setSettings] = useState<Settings>({
    volume: 0.8,
    mouse: 0.0022,
    touch: 0.005,
    quality: "med",
  });
  const [gear, setGear] = useState(false);
  const [hud, setHud] = useState<Hud | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [locked, setLocked] = useState(false);
  const [touch, setTouch] = useState(false);
  const [portrait, setPortrait] = useState(false);
  const [soundAsk, setSoundAsk] = useState(false);
  const [netWarn, setNetWarn] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const shopRef = useRef(false);
  const setShop = (open: boolean) => {
    shopRef.current = open;
    setShopOpen(open);
  };
  const [spec, setSpec] = useState(0);
  const [hint, setHint] = useState(true);

  const nameRef = useRef(name);
  const modelRef = useRef(model);
  const consentRef = useRef(consent);
  const settingsRef = useRef(settings);
  const selfRef = useRef("");
  const matchRef = useRef<Match | null>(null);
  const sfxRef = useRef<Sfx | null>(null);
  const voiceRef = useRef<Voice | null>(null);
  const worldRef = useRef<NightWorld | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<HTMLCanvasElement | null>(null);
  const keysRef = useRef(new Set<string>());
  const yawRef = useRef(0);
  const pitchRef = useRef(0);
  const speedRef = useRef(0);
  const posRef = useRef({ x: 0, z: 0 });
  const snapRef = useRef<Snap | null>(null);
  const stickRef = useRef({ on: false, x: 0, y: 0 });
  const sprintRef = useRef(false);
  const [sprinting, setSprinting] = useState(false);
  const postureRef = useRef(0);
  const [posture, setPostureState] = useState(0);
  const setSprint = (on: boolean) => {
    sprintRef.current = on;
    setSprinting(on);
  };
  const setPosture = (n: number) => {
    postureRef.current = n;
    setPostureState(n);
    if (n !== 0) setSprint(false);
  };
  const edgesRef = useRef({
    use: false,
    shoot: false,
    photo: false,
    flare: false,
    drop: false,
    radio: false,
    adrenalin: false,
  });
  const clipsRef = useRef<Clip[]>([]);
  const spokeRef = useRef(new Map<string, number>());
  const echoAt = useRef(0);
  const replyAt = useRef(0);
  const lastOtherVoice = useRef(0);
  const seenRef = useRef(new Set<string>());
  const specRef = useRef(0);
  const screenRef = useRef(screen);
  nameRef.current = name;
  modelRef.current = model;
  consentRef.current = consent;
  settingsRef.current = settings;
  screenRef.current = screen;
  specRef.current = spec;

  useEffect(() => {
    const isQa = new URLSearchParams(location.search).get("qa") === "1";
    const savedName = sessionStorage.getItem("skinwalker-name") || "";
    const savedRoom = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
    if (savedName) setName(savedName);
    if (savedRoom) setRoom(savedRoom);
    setSettings(loadSettings());
    const id = peerId();
    selfRef.current = id;
    if (isQa) (globalThis as { __QA?: boolean }).__QA = true;
    const sfx = new Sfx();
    const voice = new Voice();
    sfxRef.current = sfx;
    voiceRef.current = voice;
    const unlock = () => {
      sfx.unlock();
      sfx.setVolume(settingsRef.current.volume);
      const out = sfx.output();
      if (sfx.ctx && out && !voice.attached()) voice.attach(sfx.ctx, out);
      setSoundAsk(sfx.ctx?.state === "suspended");
    };
    const onVis = () => {
      if (document.visibilityState === "visible") {
        void sfx.ctx?.resume();
        setSoundAsk(sfx.ctx?.state === "suspended");
      }
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    document.addEventListener("visibilitychange", onVis);

    const remember = (owner: string, clipId: string, score: number, samples: Float32Array, type: LineType = "reakce", good = false) => {
      const mine = clipsRef.current.filter((c) => c.owner === owner);
      const rest = clipsRef.current.filter((c) => c.owner !== owner);
      if (!mine.some((c) => c.id === clipId)) {
        mine.push({ id: clipId, owner, score, at: Date.now(), played: 0, samples, type, good });
      }
      while (mine.length > 40) {
        mine.sort((a, b) => a.score - b.score || a.at - b.at);
        mine.shift();
      }
      clipsRef.current = [...rest, ...mine];
    };

    const takeEvents = (now: number, events: GameEvent[]) => {
      for (const e of events) {
        const k = now + ":" + JSON.stringify(e);
        if (seenRef.current.has(k)) continue;
        seenRef.current.add(k);
        if (seenRef.current.size > 200) seenRef.current.clear();
        const snap = snapRef.current;
        if (e.t === "shot" && e.id === id) {
          if (e.dry) sfx.dryFire();
          else {
            sfx.shotLocal(e.hit);
            worldRef.current?.muzzleFlash();
            worldRef.current?.shake(e.hit ? 0.05 : 0.03);
          }
        }
        if (e.t === "photo" && e.id === id) sfx.shutterLocal();
        if (e.t === "reveal") {
          sfx.morphAt(snap?.skin.x ?? 0, snap?.skin.z ?? 0);
          sfx.screamAt(snap?.skin.x ?? 0, snap?.skin.z ?? 0);
          worldRef.current?.shake(0.08);
        }
        if (e.t === "flare") sfx.flareAt(snap?.skin.x ?? 0, snap?.skin.z ?? 0);
        if (e.t === "hide") {
          const p = snap?.players.find((o) => o.id === e.id);
          if (p) sfx.doorAt(p.x, p.z);
        }
        if (e.t === "floor" || e.t === "win" || e.t === "alarm" || e.t === "ride") sfx.elevatorLocal();
        if (e.t === "killed" && e.id === id) worldRef.current?.shake(0.12);
        if (e.t === "mimic") {
          const fresh = clipsRef.current.filter((c) => c.owner === e.id);
          if (fresh.length && voiceRef.current) {
            const pick = chooseLine(fresh, "lure")!;
            pick.played = Date.now();
            voiceRef.current.play(pick.samples, () => skinPos(snapRef.current), true);
          }
        }
        if (e.t === "win" || e.t === "lose") clipsRef.current = [];
      }
    };

    voice.onUtterance = (samples) => {
      matchRef.current?.sendPcm("voice", encodePcm(samples));
      spokeRef.current.set(id, Date.now());
    };

    voice.onPhrase = (samples, text) => {
      const pcm = encodePcm(samples);
      const sec = samples.length / 8000;
      if (sec >= 0.35 && sec <= 7) {
        const clipId = crypto.randomUUID().replace(/-/g, "");
        const line = filterLine(text);
        remember(id, clipId, Math.max(1, Math.round(sec * 4)), samples, line.type, line.keep);
        matchRef.current?.sendPcm("clip", pcm, { score: Math.max(1, Math.round(sec * 4)), type: line.type, good: line.keep });
      }
      void (async () => {
        let result = filterLine(text);
        try {
          const res = await fetch("/api/voice-filter", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text }),
          });
          if (res.ok) {
            const j = (await res.json()) as { keep?: boolean; type?: Clip["id"]; score?: number };
            result = {
              keep: !!j.keep,
              type: result.type,
              score: Number(j.score) || 0,
            };
          }
        } catch {
          /* místní filtr stačí */
        }
        const snap = snapRef.current;
        const me = snap?.players.find((p) => p.id === id);
        const hunter = nearestSkin(snap, me?.x ?? 0, me?.z ?? 0);
        const ask = result.keep && (result.type === "otazka" || result.type === "volani");
        if (snap && me && hunter && ask && hunter.mode === "mimic" && hunter.as && hunter.as !== me.id) {
          const near = Math.hypot(me.x - hunter.x, me.z - hunter.z) < 12;
          const nowMs = Date.now();
          const fresh = clipsRef.current.filter((c) => c.owner === hunter.as);
          if (near && fresh.length && nowMs >= replyAt.current && nowMs - lastOtherVoice.current >= 600) {
            replyAt.current = nowMs + 8000;
            const pick = chooseLine(fresh, result.type === "otazka" ? "question" : "call")!;
            window.setTimeout(() => {
              pick.played = Date.now();
              voiceRef.current?.play(pick.samples, () => skinPos(snapRef.current), true);
            }, 700 + Math.random() * 900);
          }
        }
      })();
    };

    const match = new Match(id, nameRef.current || "Hlídač", modelRef.current, {
      onLobby: (players) => setLobby(players),
      onSnap: (snap) => {
        snapRef.current = snap;
      },
      onEvents: takeEvents,
      onFull: () => setScreen("full"),
      onBusy: () => setScreen("busy"),
      onVoice: (from, pcm) => {
        if (from === id) return;
        lastOtherVoice.current = Date.now();
        spokeRef.current.set(from, Date.now());
        const snap = snapRef.current;
        const p = snap?.players.find((o) => o.id === from);
        if (!p || !p.alive) return;
        voice.play(decodePcm(pcm), () => {
          const q = snapRef.current?.players.find((o) => o.id === from);
          return { x: q?.x ?? p.x, y: 1.5, z: q?.z ?? p.z };
        }, false);
      },
      onClip: (from, clipId, score, pcm, type, good) => remember(from, clipId, score, decodePcm(pcm), type as LineType, good),
      onPeers: (peers) => setNetWarn(peers.some((p) => p.connectionState === "failed")),
    });
    matchRef.current = match;
    if (isQa) {
      match.setProfile("Hlídač", 0, true);
      match.startPractice();
      const me = match.snap?.players.find((p) => p.id === id);
      if (me) {
        yawRef.current = me.yaw;
        posRef.current = { x: me.x, z: me.z };
      }
      snapRef.current = match.snap;
      setScreen("live");
    }
    if (import.meta.env.DEV || isQa) {
      window.__controlsTest = {
        getYaw: () => yawRef.current,
        getSpeed: () => speedRef.current,
        getPos: () => posRef.current,
        setKeys: (codes) => {
          keysRef.current = new Set(codes);
        },
      };
    }

    const down = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === "KeyE" || e.code === "KeyF" || e.code === "KeyG" || e.code === "KeyQ" || e.code === "KeyR" || e.code === "KeyT" || e.code === "Space" || e.code === "KeyC" || e.code === "KeyX") {
        e.preventDefault();
      }
      keysRef.current.add(e.code);
      if (e.code === "KeyE") edgesRef.current.use = true;
      if (e.code === "KeyF") edgesRef.current.photo = true;
      if (e.code === "KeyG") edgesRef.current.flare = true;
      if (e.code === "KeyQ") edgesRef.current.drop = true;
      if (e.code === "KeyR") edgesRef.current.radio = true;
      if (e.code === "KeyT") edgesRef.current.adrenalin = true;
      if (e.code === "ShiftLeft" || e.code === "ShiftRight") setSprint(!sprintRef.current);
      if (e.code === "KeyC" || e.code === "ControlLeft" || e.code === "ControlRight") {
        setPosture(postureRef.current === 1 ? 0 : 1);
      }
      if (e.code === "KeyX" || e.code === "KeyZ" || e.code === "KeyY") {
        setPosture(postureRef.current === 2 ? 0 : 2);
      }
      if (e.code.startsWith("Digit")) {
        const n = Number(e.code.slice(5)) - 1;
        const self = snapRef.current?.players.find((p) => p.id === selfRef.current);
        if (self && n >= 0 && n < self.slots) match.select(itemAt(self.inv, n));
      }
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    const blur = () => {
      keysRef.current.clear();
      setSprint(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", onVis);
      match.close();
      voice.stopMic();
      sfx.dispose();
      delete window.__controlsTest;
    };
  }, []);

  useEffect(() => {
    if (screen !== "live") return;
    const canvas = canvasRef.current;
    const match = matchRef.current;
    const sfx = sfxRef.current;
    const voice = voiceRef.current;
    if (!canvas || !match || !sfx || !voice) return;
    const mobile = matchMedia("(pointer: coarse)").matches;
    const world = new NightWorld(canvas, { mobile, quality: settingsRef.current.quality });
    worldRef.current = world;
    const me = match.snap?.players.find((p) => p.id === selfRef.current);
    if (me) yawRef.current = me.yaw;

    const steps = new Map<string, number>();
    let hop = 0;
    let hopV = 0;
    let last = performance.now();
    let hudAt = 0;
    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const keys = keysRef.current;
      let ax = 0;
      let az = 0;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) ax -= 1;
      if (keys.has("KeyD") || keys.has("ArrowRight")) ax += 1;
      if (keys.has("KeyW") || keys.has("ArrowUp")) az += 1;
      if (keys.has("KeyS") || keys.has("ArrowDown")) az -= 1;
      if (stickRef.current.on) {
        ax = stickRef.current.x;
        az = stickRef.current.y;
      }
      const mag = Math.hypot(ax, az);
      if (mag > 1) {
        ax /= mag;
        az /= mag;
      }
      const snapBefore = snapRef.current;
      const selfBefore = snapBefore?.players.find((p) => p.id === selfRef.current);
      const dead = !!selfBefore && !selfBefore.alive;
      if (!dead) {
        match.motion({
          ax,
          az,
          yaw: yawRef.current,
          pitch: pitchRef.current,
          sprint: sprintRef.current && mag > 0.05 && postureRef.current === 0,
          posture: postureRef.current,
        });
        const edges = edgesRef.current;
        const looking =
          !!selfBefore &&
          seesMerchant(selfBefore, yawRef.current, pitchRef.current, snapBefore?.elevator);
        if (edges.use) {
          if (looking) {
            const next = !shopRef.current;
            setShop(next);
            if (next) document.exitPointerLock?.();
          } else {
            setShop(false);
            match.edge("use");
          }
        }
        if (edges.shoot) match.edge("shoot");
        if (edges.photo) match.edge("photo");
        if (edges.flare) match.edge("flare");
        if (edges.drop) match.edge("drop");
        if (edges.radio) match.edge("radio");
        if (edges.adrenalin) match.edge("adrenalin");
      } else {
        match.motion({ ax: 0, az: 0, yaw: yawRef.current, pitch: pitchRef.current, sprint: false, posture: 0 });
      }
      edgesRef.current = {
        use: false,
        shoot: false,
        photo: false,
        flare: false,
        drop: false,
        radio: false,
        adrenalin: false,
      };
      match.frame(dt);
      const snap = match.snap;
      if (!snap) return;
      snapRef.current = snap;
      if (snap.round === "ride" && document.pointerLockElement) document.exitPointerLock();
      const self = snap.players.find((p) => p.id === selfRef.current);
      if (self) {
        speedRef.current = self.speed;
        posRef.current = { x: self.x, z: self.z };
        if (self.stamina <= 0 && sprintRef.current) setSprint(false);
      }
      if (self && (!self.alive || !self.inElevator) && shopRef.current) setShop(false);
      const canHop = !!self && self.alive && !self.hidden && (self.posture ?? 0) === 0 && (self.stunUntil ?? 0) <= snap.now;
      if (keys.has("Space") && hop <= 0 && canHop) hopV = 14.8;
      hopV -= 55 * dt;
      hop = Math.max(0, hop + hopV * dt);
      if (hop <= 0) hopV = 0;
      if (!canHop) {
        hop = 0;
        hopV = 0;
      }
      let view: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;
      if (self && !self.alive) {
        const living = snap.players.filter((p) => p.alive);
        const t = living[specRef.current % Math.max(1, living.length)];
        if (t && living.length) {
          const fx = -Math.sin(t.yaw);
          const fz = -Math.cos(t.yaw);
          view = { x: t.x - fx * 2.4, y: 1.9, z: t.z - fz * 2.4, yaw: t.yaw, pitch: 0.22 };
        }
      }
      world.sync(snap, dt, selfRef.current, { yaw: yawRef.current, pitch: pitchRef.current, hop }, view);
      world.render();
      const ear = world.listener();
      sfx.updateListener(ear.x, ear.y, ear.z, ear.fx, ear.fy, ear.fz);
      voice.follow();
      const nowMs = Date.now();
      if (nowMs >= echoAt.current && voice) {
        const humans = snap.players.filter((p) => p.alive && !p.hidden && !p.gone);
        const skins = skinList(snap);
        for (const speaker of humans) {
          const spoke = spokeRef.current.get(speaker.id) ?? 0;
          if (nowMs - spoke > 2200) continue;
          const alone = skins.find((s) => Math.hypot(speaker.x - s.x, speaker.z - s.z) <= 7);
          if (!alone) continue;
          const crowd = humans.some(
            (o) => o.id !== speaker.id && Math.hypot(o.x - speaker.x, o.z - speaker.z) < 7,
          );
          if (crowd) continue;
          const mine = clipsRef.current.filter((c) => c.owner === speaker.id);
          const pool = mine.length ? mine : clipsRef.current;
          if (!pool.length) continue;
          const pick = chooseLine(pool, "lure")!;
          echoAt.current = nowMs + 5000;
          pick.played = nowMs;
          voice.play(
            pick.samples,
            () => {
              const s = nearestSkin(snapRef.current, speaker.x, speaker.z);
              return { x: s?.x ?? 0, y: 1.05, z: s?.z ?? 0 };
            },
            true,
          );
          break;
        }
      }

      const nearMonster =
        !!self &&
        self.alive &&
        skinList(snap).some((s) => s.mode === "chase" && Math.hypot(self.x - s.x, self.z - s.z) < 8);
      sfx.setHeart(nearMonster);

      const rows = FLOORS[snap.mapId] ?? FLOORS[0];
      for (const p of snap.players) {
        if (!p.alive || p.hidden || p.speed < 0.4) continue;
        const acc = (steps.get(p.id) ?? 0) + p.speed * dt;
        const stride = p.speed > 4.2 ? 1.7 : 1.45;
        if (acc >= stride) {
          steps.set(p.id, 0);
          if (p.id !== selfRef.current) sfx.stepAt(p.x, 0.1, p.z, p.model);
          else sfx.stepAt(ear.x, ear.y - 1.4, ear.z, p.model);
        } else steps.set(p.id, acc);
      }
      skinList(snap).forEach((s, i) => {
        if (s.anim > 0.4 && (s.mode === "mimic" || s.mode === "chase")) {
          const key = "skin" + i;
          const acc = (steps.get(key) ?? 0) + s.anim * dt;
          if (acc > 1.5) {
            steps.set(key, 0);
            sfx.stepAt(s.x, 0.1, s.z, 2);
          } else steps.set(key, acc);
        }
      });

      if (now - hudAt > 120) {
        hudAt = now;
        if (self) {
          setHud({
            stamina: self.stamina,
            ammo: snap.ammo,
            film: self.film,
            flares: self.flares,
            adrenalin: self.adrenalin,
            radio: self.radio,
            bank: snap.bank,
            quota: snap.quota,
            floor: snap.floor,
            lives: snap.lives,
            hidden: self.hidden,
            dead: !self.alive,
            phase: snap.phase,
            round: snap.round,
            until: snap.until,
            now: snap.now,
            won: snap.won,
            inElevator: self.inElevator,
            slots: self.slots,
            model: self.model,
            sel: self.sel,
            inv: self.inv,
            heavy: self.heavy,
            spare: surplusOf(snap.bank, snap.quota, snap.round),
            posture: self.posture ?? 0,
            gunLeft: Math.max(0, self.gunUntil - snap.now),
            flareLeft: Math.max(0, self.flareFreeUntil - snap.now),
            filmLeft: Math.max(0, self.filmFreeUntil - snap.now),
          });
        }
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        const nextTags: Tag[] = [];
        const eye = { x: ear.x, z: ear.z };
        for (const p of snap.players) {
          if (p.id === selfRef.current && p.alive) continue;
          if (p.hidden) continue;
          if (Math.hypot(p.x - eye.x, p.z - eye.z) > 12) continue;
          if (!los(rows, eye, p)) continue;
          const pr = world.project(p.x, p.alive ? 2.05 : 0.4, p.z);
          if (!pr || pr.x < 0 || pr.y < 0 || pr.x > w || pr.y > h) continue;
          nextTags.push({ id: p.id, name: p.alive ? p.name : p.name, x: pr.x, y: pr.y });
        }
        for (const s of skinList(snap)) {
          if ((s.mode === "mimic" || s.mode === "morph") && s.as) {
            const orig = snap.players.find((p) => p.id === s.as);
            if (orig && Math.hypot(s.x - eye.x, s.z - eye.z) < 12 && los(rows, eye, s)) {
              const pr = world.project(s.x, 2.05, s.z);
              if (pr) nextTags.push({ id: "echo-" + s.x.toFixed(1), name: orig.name, x: pr.x, y: pr.y });
            }
          }
        }
        setTags(nextTags);
      }
    };
    raf = requestAnimationFrame(loop);
    const look = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return;
      const s = settingsRef.current.mouse;
      yawRef.current -= e.movementX * s;
      pitchRef.current = Math.max(-1.35, Math.min(1.35, pitchRef.current - e.movementY * s));
    };
    const down = (e: MouseEvent) => {
      if (e.button !== 0) return;
      if (document.pointerLockElement !== canvas) {
        canvas.requestPointerLock?.().catch(() => {});
        return;
      }
      edgesRef.current.shoot = true;
    };
    const lockChange = () => setLocked(document.pointerLockElement === canvas);
    canvas.addEventListener("mousemove", look);
    canvas.addEventListener("mousedown", down);
    document.addEventListener("pointerlockchange", lockChange);
    const ro = new ResizeObserver(() => world.resize());
    ro.observe(canvas);
    world.resize();
    if (consentRef.current) {
      sfx.unlock();
      const out = sfx.output();
      if (sfx.ctx && out) voice.attach(sfx.ctx, out);
      voice.setConsent(true);
      voice.setEnabled(true);
      void voice.startMic().catch(() => {});
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("mousemove", look);
      canvas.removeEventListener("mousedown", down);
      document.removeEventListener("pointerlockchange", lockChange);
      document.exitPointerLock?.();
      world.dispose();
      worldRef.current = null;
      voice.setEnabled(false);
    };
  }, [screen]);

  useEffect(() => {
    const q1 = matchMedia("(pointer: coarse), (max-width: 900px)");
    const q2 = matchMedia("(orientation: portrait) and (max-width: 900px)");
    const apply = () => {
      setTouch(q1.matches);
      setPortrait(q2.matches);
    };
    apply();
    q1.addEventListener("change", apply);
    q2.addEventListener("change", apply);
    return () => {
      q1.removeEventListener("change", apply);
      q2.removeEventListener("change", apply);
    };
  }, []);

  useEffect(() => {
    if (screen !== "lobby" || !room) return;
    const link = new URL(location.href);
    link.searchParams.set("room", room);
    link.searchParams.delete("qa");
    void QRCode.toDataURL(link.toString(), {
      margin: 1,
      width: 180,
      color: { dark: "#d7dee8", light: "#121820" },
    }).then(setQr);
  }, [screen, room]);

  useEffect(() => {
    const c = mapRef.current;
    if (!c || screen !== "intro") return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const rows = FLOORS[0];
    const n = 40;
    const s = 4;
    c.width = n * s;
    c.height = n * s;
    rows.forEach((row, z) => {
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        ctx.fillStyle =
          ch === "#" ? "#1a232e" : ch === "E" ? "#9fd3e0" : ch === "L" ? "#c6a15a" : ch === "K" ? "#8b98a8" : "#121820";
        ctx.fillRect(x * s, z * s, s - 0.4, s - 0.4);
      }
    });
  }, [screen]);

  useEffect(() => {
    if (screen !== "lobby") return;
    let id = 0;
    const tick = () => {
      setLevel(voiceRef.current?.getLevel() ?? 0);
      id = window.setTimeout(tick, 120);
    };
    id = window.setTimeout(tick, 120);
    return () => clearTimeout(id);
  }, [screen]);

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    sfxRef.current?.setVolume(settings.volume);
    worldRef.current?.setQuality(settings.quality);
  }, [settings]);

  function profile(next?: Partial<{ name: string; model: number; consent: boolean }>) {
    const n = (next?.name ?? nameRef.current).trim().slice(0, 16) || "Hlídač";
    const m = next?.model ?? modelRef.current;
    const c = next?.consent ?? consentRef.current;
    sessionStorage.setItem("skinwalker-name", n);
    matchRef.current?.setProfile(n, m, c);
  }

  async function createRoom() {
    const code = makeCode();
    setRoom(code);
    const url = new URL(location.href);
    url.searchParams.set("room", code);
    history.replaceState(null, "", url);
    profile();
    await matchRef.current?.open(code);
    setScreen("lobby");
  }

  async function joinRoom() {
    const code = room.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    if (code.length < 4) return;
    setRoom(code);
    const url = new URL(location.href);
    url.searchParams.set("room", code);
    history.replaceState(null, "", url);
    profile();
    await matchRef.current?.open(code);
    setScreen("lobby");
  }

  function startPractice() {
    profile();
    matchRef.current?.setProfile(nameRef.current.trim() || "Hlídač", modelRef.current, true);
    setConsent(true);
    consentRef.current = true;
    matchRef.current?.startPractice();
    const me = matchRef.current?.snap?.players.find((p) => p.id === selfRef.current);
    if (me) yawRef.current = me.yaw;
    setScreen("live");
  }

  function startOnline() {
    if (!consent) return;
    profile();
    matchRef.current?.requestStart();
    setScreen("live");
  }

  function playAgain() {
    clipsRef.current = [];
    matchRef.current?.again();
    setHud(null);
    setShop(false);
  }

  function leave() {
    clipsRef.current = [];
    matchRef.current?.close();
    setScreen("intro");
    setHud(null);
    setShop(false);
    setLobby([]);
  }

  const ready = lobby.length >= 2 && lobby.every((p) => p.consent);
  const meLobby = lobby.find((p) => p.id === selfRef.current);

  return (
    <main className="fixed inset-0 bg-night text-ink font-sans">
      {screen === "intro" && (
        <section className="mx-auto flex h-full max-w-5xl flex-col justify-center gap-8 px-6 py-10 md:flex-row md:items-center">
          <div className="max-w-md flex-1">
            <p className="font-mono text-xs tracking-[0.28em] text-frost">SMĚNA 03 · PŘÍSTUP OMEZEN</p>
            <h1 className="mt-3 font-mono text-5xl font-medium tracking-tight text-ink">SKINWALKER</h1>
            <p className="mt-4 max-w-sm text-base leading-relaxed text-mist">
              Opuštěná noční budova, pět pater. Seber věci a ve výtahu je pusť do kasy. Až kasa pokryje kvótu, stiskni výtah. Nesvěřuj každý hlas.
            </p>
            <label className="mt-8 block text-sm text-mist">
              Jméno
              <input
                className="mt-2 w-full border border-line bg-panel px-3 py-3 text-ink outline-none focus:border-frost"
                maxLength={16}
                value={name}
                placeholder="Jak ti říkají"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="mt-4 block text-sm text-mist">
              Kód místnosti
              <input
                className="mt-2 w-full border border-line bg-panel px-3 py-3 font-mono uppercase tracking-[0.2em] text-ink outline-none focus:border-frost"
                maxLength={8}
                value={room}
                placeholder="A4K2"
                onChange={(e) => setRoom(e.target.value.toUpperCase())}
              />
            </label>
            <label className="mt-4 block text-sm text-mist">
              Postava
              <select
                className="mt-2 w-full border border-line bg-panel px-3 py-3 text-ink outline-none focus:border-frost"
                value={model}
                onChange={(e) => {
                  const m = Number(e.target.value);
                  setModel(m);
                  modelRef.current = m;
                }}
              >
                {ABILITIES.map((a, i) => (
                  <option key={a.job} value={i}>
                    {a.job} – {a.name}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs">{ABILITIES[model % 6].text}</span>
            </label>
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" className="bg-frost px-4 py-3 font-medium text-night" onClick={() => void createRoom()}>
                Vytvořit
              </button>
              <button type="button" className="border border-line px-4 py-3" onClick={() => void joinRoom()}>
                Připojit
              </button>
            </div>
            <button type="button" className="mt-4 text-sm text-mist underline-offset-4 hover:text-ink hover:underline" onClick={startPractice}>
              Cvičná směna se svědkem
            </button>
            <p className="mt-2 font-mono text-xs text-mist">verze 9</p>
          </div>
          <div className="border border-line bg-panel p-4">
            <p className="mb-3 font-mono text-xs tracking-widest text-mist">PŮDORYS</p>
            <canvas ref={mapRef} className="h-auto w-full max-w-xs" />
            <p className="mt-3 max-w-xs text-xs leading-relaxed text-mist">
              Výtah, bedny, skříňky. Zdi drží. Světlo ne.
            </p>
          </div>
        </section>
      )}

      {screen === "lobby" && (
        <section className="mx-auto flex h-full max-w-3xl flex-col gap-6 overflow-auto px-6 py-8">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="font-mono text-xs tracking-[0.22em] text-mist">MÍSTNOST</p>
              <h2 className="font-mono text-4xl text-frost">{room}</h2>
            </div>
            {qr && <img src={qr} alt="QR kód místnosti" className="h-28 w-28 border border-line bg-panel" />}
          </div>
          <ul className="divide-y divide-line border border-line">
            {lobby.map((p) => (
              <li key={p.id} className="flex items-center justify-between px-3 py-3">
                <span>{p.name || "Hlídač"}</span>
                <span className="font-mono text-xs text-mist">
                  {JOBS[p.model % 6]}
                  {p.consent ? " · souhlas" : " · čeká"}
                </span>
              </li>
            ))}
            {lobby.length === 0 && <li className="px-3 py-3 text-mist">Připojování…</li>}
          </ul>
          {netWarn && (
            <p className="text-sm text-amber">Někoho nejde spojit napřímo. Zkus stejnou síť, nebo chvíli počkej.</p>
          )}
          <fieldset>
            <legend className="text-sm text-mist">Postava</legend>
            <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
              {JOBS.map((job, i) => {
                const taken = lobby.some((p) => p.model === i && p.id !== meLobby?.id);
                return (
                  <button
                    key={job}
                    type="button"
                    onClick={() => {
                      setModel(i);
                      modelRef.current = i;
                      profile({ model: i });
                    }}
                    className={`border px-2 py-3 text-xs ${model === i ? "border-frost text-frost" : "border-line text-mist"}`}
                  >
                    <span className={`mx-auto mb-2 block h-8 w-8 swatch-${i}`} />
                    {job}
                    {taken ? " · obsazeno" : ""}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-sm text-frost">
              {ABILITIES[model % 6].name}: {ABILITIES[model % 6].text}
            </p>
          </fieldset>
          <label className="flex items-start gap-3 text-sm leading-relaxed">
            <input
              type="checkbox"
              className="mt-1"
              checked={consent}
              onChange={(e) => {
                setConsent(e.target.checked);
                consentRef.current = e.target.checked;
                profile({ consent: e.target.checked });
                if (e.target.checked) {
                  sfxRef.current?.unlock();
                  const out = sfxRef.current?.output();
                  const ctx = sfxRef.current?.ctx;
                  if (ctx && out) voiceRef.current?.attach(ctx, out);
                  voiceRef.current?.setConsent(true);
                  void voiceRef.current?.startMic().catch(() => {});
                }
              }}
            />
            <span>Souhlasím s nahráváním hlasu v téhle místnosti. Útržky se smažou, když směna skončí.</span>
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="border border-line px-3 py-2 text-sm"
              onClick={() => {
                sfxRef.current?.unlock();
                voiceRef.current?.setConsent(true);
                setConsent(true);
                consentRef.current = true;
                profile({ consent: true });
                void voiceRef.current?.startMic().catch(() => {});
              }}
            >
              Test mikrofonu
            </button>
            <span className="h-2 flex-1 bg-panel-2">
              <span className="block h-full bg-frost" style={{ width: `${Math.round(level * 100)}%` }} />
            </span>
          </div>
          <div className="mt-auto flex flex-wrap gap-3">
            <button type="button" disabled={!ready || !consent} className="bg-frost px-4 py-3 font-medium text-night" onClick={startOnline}>
              Start
            </button>
            <button type="button" className="border border-line px-4 py-3" onClick={leave}>
              Zpět
            </button>
          </div>
          <p className="text-xs text-mist">Start jde od dvou hráčů. Sedmý už se dovnitř nevejde.</p>
        </section>
      )}

      {(screen === "full" || screen === "busy") && (
        <section className="grid h-full place-items-center px-6 text-center">
          <div>
            <h2 className="font-mono text-3xl">{screen === "full" ? "Místnost je plná" : "Směna už běží"}</h2>
            <p className="mt-3 text-mist">{screen === "full" ? "Šest lidí stačí." : "Počkej na další kód."}</p>
            <button type="button" className="mt-6 border border-line px-4 py-3" onClick={leave}>
              Zpět
            </button>
          </div>
        </section>
      )}

      {screen === "live" && (
        <div className="absolute inset-0 touch-none">
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
          <div className="vignette pointer-events-none absolute inset-0" />
          <div className="pointer-events-none absolute top-1/2 left-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 border border-frost/80" />
          {tags.map((t) => (
            <div
              key={t.id}
              className="pointer-events-none absolute font-mono text-xs tracking-wide text-ink"
              style={{ left: t.x, top: t.y, transform: "translate(-50%, -140%)" }}
            >
              {t.name}
            </div>
          ))}
          {hud && hud.phase === "play" && (
            <div className="pointer-events-none absolute top-4 right-6 left-6 flex items-start justify-between gap-4 font-mono text-xs tracking-wide">
              <div className="bg-panel/80 px-3 py-2 text-mist">
                <div className="text-ink">
                  Patro {hud.floor}/30 · životy {hud.lives} · kasa {hud.bank}/{hud.quota}
                </div>
                <div className="text-amber">Přebytek {hud.spare}</div>
                <div className="mt-2 h-1.5 w-36 bg-panel-2">
                  <div className="h-full bg-frost" style={{ width: `${(hud.stamina / 6) * 100}%` }} />
                </div>
                <div className="mt-1 text-mist">
                  {hud.heavy ? "Těžký náklad, bez sprintu" : "Dech"}
                  {hud.posture === 2 ? " · plazení" : hud.posture === 1 ? " · skrčení" : ""}
                  {hud.inElevator ? " · výtah" : ""}
                </div>
                <div className="mt-1 text-frost">
                  {ABILITIES[hud.model % 6].name}: {ABILITIES[hud.model % 6].text}
                </div>
                {hud.round === "floor" && hud.bank >= hud.quota && (
                  <div className="mt-1 text-frost">Kvóta splněna: stiskni tlačítko ODJEZD ve výtahu</div>
                )}
                {hud.round === "closing" && (
                  <div className="mt-1 text-amber">Houkání {Math.max(0, Math.ceil((hud.until - hud.now) / 1000))} s</div>
                )}
                {hud.round === "ride" && (
                  <div className="mt-1 text-frost">Jízda {Math.max(0, Math.ceil((hud.until - hud.now) / 1000))} s</div>
                )}
              </div>
              <div className="w-40 bg-panel/80 px-3 py-2 text-right text-ink">
                <div>Náboje {hud.gunLeft > 0 ? `∞ ${Math.ceil(hud.gunLeft / 1000)}s` : hud.ammo}</div>
                <div>Snímky {hud.filmLeft > 0 ? `∞ ${Math.ceil(hud.filmLeft / 1000)}s` : hud.film}</div>
                <div>Světlice {hud.flareLeft > 0 ? `∞ ${Math.ceil(hud.flareLeft / 1000)}s` : hud.flares}</div>
                <div>Adrenalin {hud.adrenalin}</div>
                <div>Vábnička {hud.radio}</div>
              </div>
            </div>
          )}
          {hud && hud.phase === "play" && (
            <div className="pointer-events-auto absolute bottom-16 left-1/2 z-10 flex w-max max-w-[92vw] flex-wrap justify-center -translate-x-1/2 gap-1 md:bottom-5">
              {packSlots(hud.inv, hud.slots, hud.sel).map((cell, i) => (
                <button
                  key={i}
                  type="button"
                  className={`min-w-14 border px-1 py-2 text-center font-mono text-[10px] leading-tight ${cell.span ? "min-w-28" : ""} ${cell.on ? "border-frost text-frost" : "border-line bg-panel/80 text-mist"}`}
                  onClick={() => cell.index >= 0 && matchRef.current?.select(cell.index)}
                >
                  {cell.label || "—"}
                </button>
              ))}
            </div>
          )}
          {hud?.inElevator && hud.phase === "play" && !hud.dead && !shopOpen && (
            <p className="pointer-events-none absolute bottom-28 left-1/2 z-10 -translate-x-1/2 text-center font-mono text-xs text-amber">
              Q hodí loot na zem výtahu. Na obchodníka se dívej a stiskni ikonu ruky.
            </p>
          )}
          {shopOpen && hud?.phase === "play" && !hud.dead && (
            <div className="pointer-events-auto absolute inset-0 z-50 flex touch-auto items-center justify-center bg-night/70 p-3">
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Obchodník"
                className="flex max-h-full min-h-0 w-full max-w-5xl flex-col border border-frost bg-panel font-mono"
              >
                <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                  <span className="text-lg text-frost">Obchodník</span>
                  <span className="text-sm text-amber">Přebytek {hud.spare}</span>
                  <button
                    type="button"
                    className="grid h-10 w-10 place-items-center border border-line text-xl text-ink"
                    onClick={() => setShop(false)}
                    aria-label="Zavřít"
                  >
                    ×
                  </button>
                </div>
                <div className="grid min-h-0 flex-1 touch-pan-y grid-cols-2 content-start gap-3 overflow-y-auto overscroll-contain p-3 md:grid-cols-4">
                  {GOODS.map((g) => {
                    const price = SHOP[g.key];
                    const full = g.key === "bag" && hud.slots >= 8 + perks(hud.model).extraSlots;
                    return (
                      <div key={g.key} className="flex flex-col items-center border border-line bg-panel-2 p-3 text-center">
                        <div className="grid h-20 w-full place-items-center bg-night text-frost">
                          <g.Pic className="h-12 w-12" strokeWidth={1.5} aria-hidden />
                        </div>
                        <div className="mt-2 text-sm text-ink">{g.label}</div>
                        <p className="mt-1 mb-3 text-xs leading-snug text-mist">{g.note}</p>
                        <button
                          type="button"
                          disabled={full || hud.spare < price}
                          className="mt-auto w-full bg-frost px-2 py-2 text-xs font-medium text-night disabled:opacity-40"
                          onClick={() => matchRef.current?.buy(g.key)}
                        >
                          {full ? "Už máš" : `Koupit za ${price}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
          {hud?.hidden && (
            <p className="pointer-events-none absolute bottom-28 left-1/2 -translate-x-1/2 font-mono text-sm text-frost">
              Ve skříni. Ikona ruky tě pustí ven.
            </p>
          )}
          {hud?.dead && hud.phase === "play" && (
            <div className="absolute bottom-24 left-1/2 flex -translate-x-1/2 flex-col items-center gap-3">
              <p className="font-mono text-sm text-mist">
                {hud.lives > 0 ? `Výtah tě vrátí. Zbývá ${hud.lives} životů.` : "Jen se díváš. Živí tě neslyší."}
              </p>
              <button type="button" className="pointer-events-auto border border-line bg-panel px-4 py-2" onClick={() => setSpec((n) => n + 1)}>
                Další
              </button>
            </div>
          )}
          {hud?.phase === "end" && (
            <div className="absolute inset-0 grid place-items-center bg-night/80 px-6 text-center">
              <div>
                <h2 className="font-mono text-4xl">{hud.won ? "Přežili jste" : "Zemřeli jste"}</h2>
                <p className="mt-3 text-mist">{hud.won ? "Výtah vyjel. Budova zůstala." : "Budova si vás nechala."}</p>
                <div className="mt-6 flex justify-center gap-3">
                  <button type="button" className="bg-frost px-4 py-3 font-medium text-night" onClick={playAgain}>
                    Hrát znovu
                  </button>
                  <button type="button" className="border border-line px-4 py-3" onClick={leave}>
                    Odejít
                  </button>
                </div>
              </div>
            </div>
          )}
          {!locked && !touch && hud?.phase !== "end" && (
            <button
              type="button"
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 border border-frost bg-night/80 px-6 py-3 font-mono tracking-widest text-frost"
              onClick={() => canvasRef.current?.requestPointerLock?.().catch(() => {})}
            >
              Start
            </button>
          )}
          {soundAsk && (
            <button
              type="button"
              className="absolute bottom-6 left-1/2 -translate-x-1/2 border border-amber bg-panel px-4 py-2 text-amber"
              onClick={() => {
                sfxRef.current?.unlock();
                void sfxRef.current?.ctx?.resume();
                setSoundAsk(false);
              }}
            >
              Klepni pro zvuk
            </button>
          )}
          {hint && !touch && (
            <p className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 font-mono text-xs text-mist">
              WASD · Shift běh · C skrčení · X plazení · mezerník skok · myš střela · E sebrat / skříň / výtah · Q prodej · 1–6 místo · F foto · G světlice · R vábnička · T adrenalin
            </p>
          )}
          <button
            type="button"
            className="absolute top-4 right-48 border border-line bg-panel/80 px-2 py-1 font-mono text-xs text-mist"
            onClick={() => {
              setGear((v) => !v);
              setHint(false);
            }}
          >
            Nastavení
          </button>
          {touch && hud?.phase === "play" && !hud.dead && (
            <>
              <div
                className="inset-bl absolute h-36 w-36 rounded-full border border-line bg-panel/40"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  stickRef.current.on = true;
                }}
                onPointerMove={(e) => {
                  if (!stickRef.current.on) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  const dx = e.clientX - (r.left + r.width / 2);
                  const dy = e.clientY - (r.top + r.height / 2);
                  const lim = r.width / 2;
                  stickRef.current.x = Math.max(-1, Math.min(1, dx / lim));
                  stickRef.current.y = Math.max(-1, Math.min(1, -dy / lim));
                }}
                onPointerUp={() => {
                  stickRef.current = { on: false, x: 0, y: 0 };
                }}
              />
              <div
                className="absolute top-0 right-0 bottom-40 w-1/2"
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  if (e.buttons === 0 && e.pointerType === "mouse") return;
                  const s = settingsRef.current.touch;
                  yawRef.current -= e.movementX * s;
                  pitchRef.current = Math.max(-1.35, Math.min(1.35, pitchRef.current - e.movementY * s));
                }}
              />
              <div className="inset-br absolute grid grid-cols-2 gap-2">
                <button aria-label="Běh" title="Běh" type="button" className="touch-btn" data-on={sprinting ? "1" : "0"} onPointerDown={() => setSprint(!sprintRef.current)}>
                  <Icon><circle cx="15" cy="4" r="2" /><path d="M13 8l-3 6 4 3-1 5 M10 14l-3 4H3 M13 8l-5 1-2 3 M13 8l3 4h4" /></Icon>
                </button>
                <button aria-label="Skrčit" title="Skrčit" type="button" className="touch-btn" data-on={posture === 1 ? "1" : "0"} onPointerDown={() => setPosture(postureRef.current === 1 ? 0 : 1)}>
                  <Icon><circle cx="13" cy="7" r="2" /><path d="M12 10l-3 5h6l-2 6h3 M9 15l-2 6H4 M12 11l5 3" /></Icon>
                </button>
                <button aria-label="Plazit" title="Plazit" type="button" className="touch-btn" data-on={posture === 2 ? "1" : "0"} onPointerDown={() => setPosture(postureRef.current === 2 ? 0 : 2)}>
                  <Icon><circle cx="19" cy="12" r="2" /><path d="M16 14l-7 2-6 1 M9 16l3 4 M16 14l1 6h4" /></Icon>
                </button>
                <button aria-label="Střela" title="Střela" type="button" className="touch-btn" onPointerDown={() => (edgesRef.current.shoot = true)}>
                  <Crosshair className="mx-auto h-7 w-7" aria-hidden />
                </button>
                <button aria-label="Skok" title="Skok"
                  type="button"
                  className="touch-btn"
                  onPointerDown={() => keysRef.current.add("Space")}
                  onPointerUp={() => keysRef.current.delete("Space")}
                  onPointerLeave={() => keysRef.current.delete("Space")}
                >
                  <Icon><circle cx="12" cy="4" r="2" /><path d="M12 7v7l-4 3 1 3 M12 14l4 3-1 3 M5 5l7 4 7-4 M6 23h12" /></Icon>
                </button>
                <button aria-label="Použít" title="Použít" type="button" className="touch-btn" onPointerDown={() => (edgesRef.current.use = true)}>
                  <Hand className="mx-auto h-7 w-7" aria-hidden />
                </button>
                <button aria-label="Foto" title="Foto" type="button" className="touch-btn" onPointerDown={() => (edgesRef.current.photo = true)}>
                  <Camera className="mx-auto h-7 w-7" aria-hidden />
                </button>
                <button aria-label="Pustit" title="Pustit" type="button" className="touch-btn" onPointerDown={() => (edgesRef.current.drop = true)}>
                  <PackageOpen className="mx-auto h-7 w-7" aria-hidden />
                </button>
              </div>
            </>
          )}
          {portrait && (
            <div className="absolute inset-0 z-20 grid place-items-center bg-night px-8 text-center">
              <p className="font-mono text-lg">Otoč telefon na šířku</p>
            </div>
          )}
        </div>
      )}

      {gear && (
        <div className="absolute top-14 right-4 z-30 w-64 border border-line bg-panel p-4 text-sm">
          <label className="block text-mist">
            Hlasitost
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={settings.volume}
              className="mt-2 w-full"
              onChange={(e) => setSettings({ ...settings, volume: Number(e.target.value) })}
            />
          </label>
          <label className="mt-3 block text-mist">
            Myš
            <input
              type="range"
              min={0.0008}
              max={0.006}
              step={0.0001}
              value={settings.mouse}
              className="mt-2 w-full"
              onChange={(e) => setSettings({ ...settings, mouse: Number(e.target.value) })}
            />
          </label>
          <label className="mt-3 block text-mist">
            Dotyk
            <input
              type="range"
              min={0.002}
              max={0.012}
              step={0.0005}
              value={settings.touch}
              className="mt-2 w-full"
              onChange={(e) => setSettings({ ...settings, touch: Number(e.target.value) })}
            />
          </label>
          <label className="mt-3 block text-mist">
            Grafika
            <select
              className="mt-2 w-full border border-line bg-night px-2 py-2 text-ink"
              value={settings.quality}
              onChange={(e) => setSettings({ ...settings, quality: e.target.value as Quality })}
            >
              <option value="low">Nízká</option>
              <option value="med">Střední</option>
              <option value="high">Vysoká</option>
            </select>
          </label>
        </div>
      )}
    </main>
  );
}
