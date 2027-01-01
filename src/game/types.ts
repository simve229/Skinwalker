export type Phase = "play" | "end";

export type RoundPhase = "floor" | "closing" | "ride" | "lost" | "won";

export type SkinMode = "stalk" | "morph" | "mimic" | "chase";

export type ShopKey = "gun" | "flares" | "film" | "adrenalin" | "radio" | "bag" | "ammo" | "life";

export const SHOP: Record<ShopKey, number> = {
  gun: 90,
  flares: 55,
  film: 50,
  adrenalin: 40,
  radio: 35,
  bag: 120,
  ammo: 25,
  life: 120,
};

/** Kolik z kasy jde utratit. Kvótou se platí odjezd, ne pult. */
export function surplusOf(bank: number, quota: number, round: RoundPhase) {
  if (round === "ride") return Math.max(0, bank);
  return Math.max(0, bank - quota);
}

export function quotaFor(players: number, floor: number) {
  return Math.round(players * 60 * (1 + 0.08 * (floor - 1)));
}

export type InputCmd = {
  ax: number;
  az: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  /** 0 stoj, 1 skrčení, 2 plazení. */
  posture: number;
  use: boolean;
  shoot: boolean;
  photo: boolean;
  flare: boolean;
  drop: boolean;
  radio: boolean;
  adrenalin: boolean;
  /** Index předmětu v batohu, nebo -1. */
  slot: number;
  buy: string;
};

export type GameEvent =
  | { t: "killed"; id: string }
  | { t: "mimic"; id: string }
  | { t: "reveal" }
  | { t: "shot"; id: string; hit: boolean; dry?: boolean; victim?: string }
  | { t: "photo"; id: string; hit: boolean }
  | { t: "floor" }
  | { t: "ride" }
  | { t: "alarm" }
  | { t: "win" }
  | { t: "lose" }
  | { t: "pickup"; id: string }
  | { t: "drop"; id: string }
  | { t: "buy"; id: string; key: string }
  | { t: "hide"; id: string; on: boolean }
  | { t: "flare"; id: string };

export type InvItem = { name: string; value: number; heavy: boolean };

export type LootItem = InvItem & { id: number; x: number; z: number };

export type PlayerSnap = {
  id: string;
  name: string;
  model: number;
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  alive: boolean;
  hidden: boolean;
  inElevator: boolean;
  stamina: number;
  carrying: boolean;
  heavy: boolean;
  speed: number;
  /** 0 stoj, 1 skrčení, 2 plazení. */
  posture: number;
  bot: boolean;
  lastMove: number;
  gone: boolean;
  slots: number;
  sel: number;
  inv: InvItem[];
  film: number;
  flares: number;
  adrenalin: number;
  radio: number;
  /** Absolutní čas simulace, do kdy neplatí spotřeba. */
  gunUntil: number;
  flareFreeUntil: number;
  filmFreeUntil: number;
  /** Simulační čas, do kdy leží po zásahu. */
  stunUntil: number;
};

export type SkinSnap = {
  x: number;
  z: number;
  yaw: number;
  mode: SkinMode;
  as: string | null;
  runAt: number;
  until: number;
  voiceAt: number;
  frozenUntil: number;
  anim: number;
  flareLatch: boolean;
};

export type Snap = {
  now: number;
  floor: number;
  mapId: number;
  phase: Phase;
  round: RoundPhase;
  until: number;
  won: boolean;
  bank: number;
  quota: number;
  lives: number;
  ammo: number;
  flare: { x: number; z: number; until: number } | null;
  elevator: { x: number; z: number };
  players: PlayerSnap[];
  skin: SkinSnap;
  skins: SkinSnap[];
  loots: LootItem[];
  lockers: { x: number; z: number }[];
  events: GameEvent[];
};

export type LobbyPlayer = {
  id: string;
  name: string;
  model: number;
  consent: boolean;
};

export const MAX_PLAYERS = 6;
export const WALK = 4.5;
export const SPRINT = 6.5;
export const STAMINA = 6;
export const STAMINA_REGEN = 8;
export const FLOOR_COUNT = 30;
export const MOVE_EPS = 0.3;
