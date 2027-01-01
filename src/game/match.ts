import { P2PRoom, type PeerInfo } from "@/lib/multiplayer";
import { Sim } from "./sim";
import {
  MAX_PLAYERS,
  type GameEvent,
  type InputCmd,
  type LobbyPlayer,
  type Snap,
} from "./types";

const empty = (): InputCmd => ({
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

type Handler = {
  onLobby: (players: LobbyPlayer[], phase: "lobby" | "play" | "end") => void;
  onSnap: (snap: Snap) => void;
  onEvents: (now: number, events: GameEvent[]) => void;
  onFull: () => void;
  onBusy: () => void;
  onVoice: (from: string, pcm: string) => void;
  onClip: (from: string, id: string, score: number, pcm: string, type: string, good: boolean) => void;
  onPeers: (peers: PeerInfo[]) => void;
};

type Bag = { n: number; parts: string[]; extra: Record<string, unknown> };

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object";
}

export class Match {
  snap: Snap | null = null;
  lobby: LobbyPlayer[] = [];
  peers: PeerInfo[] = [];
  local = false;
  selfId: string;
  name: string;
  model: number;
  consent = false;
  private sim: Sim | null = null;
  private p2p: P2PRoom | null = null;
  private acc = 0;
  private sendAcc = 0;
  private localCmd = empty();
  private cmds = new Map<string, InputCmd>();
  private playing = false;
  private bags = new Map<string, Bag>();
  private opts: Handler;

  constructor(selfId: string, name: string, model: number, opts: Handler) {
    this.selfId = selfId;
    this.name = name;
    this.model = model;
    this.opts = opts;
  }

  setProfile(name: string, model: number, consent: boolean) {
    this.name = name;
    this.model = model;
    this.consent = consent;
    const me = this.lobby.find((p) => p.id === this.selfId);
    if (me) {
      me.name = name;
      me.model = model;
      me.consent = consent;
    }
    if (this.p2p && this.isHost()) this.pushLobby();
    else this.p2p?.send({ k: "profile", name, model, consent });
  }

  async open(room: string) {
    this.close();
    this.local = false;
    this.playing = false;
    this.lobby = [{ id: this.selfId, name: this.name, model: this.model, consent: this.consent }];
    const p2p = new P2PRoom({
      room,
      selfId: this.selfId,
      name: this.name,
      onPeersChanged: (peers) => {
        this.peers = peers;
        this.opts.onPeers(peers);
        this.p2p?.send({ k: "hello", name: this.name, model: this.model, consent: this.consent });
        if (this.isHost()) this.pushLobby();
      },
      onMessage: (from, data) => this.onMessage(from, data),
    });
    this.p2p = p2p;
    await p2p.join();
    this.opts.onLobby(this.lobby, "lobby");
  }

  startPractice() {
    this.close();
    this.local = true;
    this.playing = true;
    const botModel = (this.model + 3) % 6;
    this.sim = new Sim([
      { id: this.selfId, name: this.name, model: this.model },
      { id: "bot-svedek", name: "Svědek", model: botModel, bot: true },
    ]);
    this.snap = this.sim.snapshot([]);
    this.opts.onSnap(this.snap);
  }

  requestStart() {
    if (this.local) return;
    if (this.isHost()) this.begin();
    else this.p2p?.send({ k: "start" });
  }

  again() {
    if (this.local) {
      this.startPractice();
      return;
    }
    if (this.isHost()) this.begin();
    else this.p2p?.send({ k: "again" });
  }

  private begin() {
    const roster = this.lobby.slice(0, MAX_PLAYERS).map((p) => ({
      id: p.id,
      name: p.name,
      model: p.model,
    }));
    if (roster.length < 2) return;
    const seen = new Set<number>();
    for (const p of roster) {
      if (seen.has(p.model)) {
        for (let m = 0; m < 6; m++)
          if (!seen.has(m)) {
            p.model = m;
            break;
          }
      }
      seen.add(p.model);
    }
    // Svědek pomáhá i ve hře více hráčů.
    const model = [0, 1, 2, 3, 4, 5].find((n) => !seen.has(n)) ?? 0;
    this.sim = new Sim([...roster, { id: "bot-svedek", name: "Svědek", model, bot: true }]);
    this.playing = true;
    this.acc = 0;
    const snap = this.sim.snapshot([{ t: "floor" }]);
    this.snap = snap;
    this.opts.onSnap(snap);
    this.opts.onEvents(snap.now, snap.events);
    this.p2p?.broadcast({ k: "snap", s: snap });
    this.pushLobby();
  }

  motion(part: Pick<InputCmd, "ax" | "az" | "yaw" | "pitch" | "sprint" | "posture">) {
    Object.assign(this.localCmd, part);
  }

  edge(key: "use" | "shoot" | "photo" | "flare" | "drop" | "radio" | "adrenalin") {
    if (this.p2p && !this.local && !this.isHost()) {
      this.p2p.send({ k: "act", [key]: true });
      return;
    }
    this.localCmd[key] = true;
  }

  select(slot: number) {
    this.localCmd.slot = slot;
  }

  buy(key: string) {
    if (this.p2p && !this.local && !this.isHost()) {
      this.p2p.send({ k: "act", buy: key });
      return;
    }
    this.localCmd.buy = key;
  }

  frame(dt: number) {
    if (!this.playing || !this.sim) return this.snap;
    const host = this.local || this.isHost();
    if (!host) {
      this.sendAcc += dt;
      if (this.sendAcc >= 0.05 && this.p2p) {
        this.sendAcc = 0;
        const c = this.localCmd;
        this.p2p.broadcast({
          k: "in",
          ax: c.ax,
          az: c.az,
          yaw: c.yaw,
          pitch: c.pitch,
          sprint: c.sprint,
          posture: c.posture,
          slot: c.slot,
        });
      }
      return this.snap;
    }
    this.acc += Math.min(0.1, dt);
    const events: GameEvent[] = [];
    const inputs = new Map<string, InputCmd>();
    inputs.set(this.selfId, this.localCmd);
    for (const [id, cmd] of this.cmds) inputs.set(id, cmd);
    let steps = 0;
    while (this.acc >= 0.05 && steps < 5) {
      events.push(...this.sim.step(0.05, inputs));
      this.acc -= 0.05;
      steps++;
    }
    const snap = this.sim.snapshot(events);
    this.snap = snap;
    if (events.length) this.opts.onEvents(snap.now, events);
    this.opts.onSnap(snap);
    if (this.p2p) {
      this.p2p.broadcast({ k: "snap", s: { ...snap, events: [] } });
      if (events.length) this.p2p.send({ k: "ev", now: snap.now, events });
    }
    return snap;
  }

  sendPcm(kind: "voice" | "clip", pcm: string, extra: Record<string, unknown> = {}) {
    if (!this.p2p) return;
    const id = crypto.randomUUID().replace(/-/g, "");
    const size = 8000;
    const n = Math.max(1, Math.ceil(pcm.length / size));
    for (let i = 0; i < n; i++) {
      this.p2p.send({ k: kind, id, i, n, pcm: pcm.slice(i * size, (i + 1) * size), ...extra });
    }
  }

  private isHost() {
    let min = this.selfId;
    for (const p of this.peers) if (p.id < min) min = p.id;
    return min === this.selfId;
  }

  private pushLobby() {
    this.ensureSelf();
    const phase = this.playing ? (this.snap?.phase ?? "play") : "lobby";
    this.opts.onLobby(this.lobby, phase);
    this.p2p?.send({ k: "lobby", players: this.lobby, phase });
  }

  private ensureSelf() {
    if (!this.lobby.some((p) => p.id === this.selfId)) {
      this.lobby.unshift({ id: this.selfId, name: this.name, model: this.model, consent: this.consent });
    }
  }

  private onMessage(from: string, data: unknown) {
    if (!isObj(data) || typeof data.k !== "string") return;
    if (data.k === "hello" || data.k === "profile") {
      if (!this.isHost()) return;
      const name = String(data.name ?? "Hlídač").slice(0, 16);
      const model = Number(data.model) || 0;
      const consent = !!data.consent;
      const known = this.lobby.find((p) => p.id === from);
      if (!known && this.playing) {
        this.p2p?.send({ k: "busy" }, from);
        return;
      }
      if (!known && this.lobby.length >= MAX_PLAYERS) {
        this.p2p?.send({ k: "full" }, from);
        return;
      }
      if (known) {
        known.name = name;
        known.model = model;
        known.consent = consent;
        this.sim?.markGone(from, false);
      } else this.lobby.push({ id: from, name, model, consent });
      this.pushLobby();
      return;
    }
    if (data.k === "lobby" && !this.isHost()) {
      const players = Array.isArray(data.players) ? (data.players as LobbyPlayer[]) : [];
      this.lobby = players;
      this.opts.onLobby(players, data.phase === "play" || data.phase === "end" ? data.phase : "lobby");
      return;
    }
    if (data.k === "full") {
      this.opts.onFull();
      return;
    }
    if (data.k === "busy") {
      this.opts.onBusy();
      return;
    }
    if ((data.k === "start" || data.k === "again") && this.isHost()) {
      const ready = this.lobby.length >= 2 && this.lobby.every((p) => p.consent);
      if (ready) this.begin();
      return;
    }
    if (data.k === "in") {
      const cmd = this.cmd(from);
      cmd.ax = Number(data.ax) || 0;
      cmd.az = Number(data.az) || 0;
      cmd.yaw = Number(data.yaw) || 0;
      cmd.pitch = Number(data.pitch) || 0;
      cmd.sprint = !!data.sprint;
      cmd.posture = data.posture === 2 ? 2 : data.posture === 1 ? 1 : 0;
      if (typeof data.slot === "number") cmd.slot = data.slot;
      return;
    }
    if (data.k === "act") {
      const cmd = this.cmd(from);
      if (data.use) cmd.use = true;
      if (data.shoot) cmd.shoot = true;
      if (data.photo) cmd.photo = true;
      if (data.flare) cmd.flare = true;
      if (data.drop) cmd.drop = true;
      if (data.radio) cmd.radio = true;
      if (data.adrenalin) cmd.adrenalin = true;
      if (typeof data.buy === "string") cmd.buy = data.buy;
      return;
    }
    if (data.k === "snap" && isObj(data.s)) {
      const snap = data.s as Snap;
      this.snap = snap;
      this.playing = snap.phase === "play" || snap.phase === "end";
      this.opts.onSnap(snap);
      return;
    }
    if (data.k === "ev" && Array.isArray(data.events)) {
      this.opts.onEvents(Number(data.now) || 0, data.events as GameEvent[]);
      return;
    }
    if ((data.k === "voice" || data.k === "clip") && typeof data.pcm === "string" && typeof data.id === "string") {
      this.reassemble(from, data);
    }
  }

  private reassemble(from: string, data: Record<string, unknown>) {
    const id = String(data.id);
    const i = Number(data.i) || 0;
    const n = Number(data.n) || 1;
    let bag = this.bags.get(id);
    if (!bag) {
      bag = { n, parts: [], extra: data };
      this.bags.set(id, bag);
    }
    bag.parts[i] = String(data.pcm);
    if (bag.parts.filter(Boolean).length < n) return;
    const pcm = bag.parts.join("");
    this.bags.delete(id);
    if (data.k === "voice") this.opts.onVoice(from, pcm);
    else this.opts.onClip(from, id, Number(data.score) || 0, pcm, String(data.type ?? "reakce"), data.good === true);
  }

  private cmd(id: string) {
    let c = this.cmds.get(id);
    if (!c) {
      c = empty();
      this.cmds.set(id, c);
    }
    return c;
  }

  close() {
    this.p2p?.close();
    this.p2p = null;
    this.sim = null;
    this.playing = false;
    this.snap = null;
    this.lobby = [];
    this.cmds.clear();
    this.acc = 0;
  }
}
