/** Syntetické zvuky ve stejném duchu jako CC0 efekty — kroky, výstřel, řev, hukot. */

function noiseBuffer(ctx: AudioContext, seconds: number, seed = 1) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let s = seed;
  for (let i = 0; i < n; i++) {
    s = (s * 16807) % 2147483647;
    d[i] = (s / 2147483647) * 2 - 1;
  }
  return buf;
}

function envBuffer(ctx: AudioContext, seconds: number, seed: number, shape: (t: number) => number) {
  const buf = noiseBuffer(ctx, seconds, seed);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] *= shape(i / d.length);
  return buf;
}

export class Sfx {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private music: GainNode | null = null;
  private steps: AudioBuffer[] = [];
  private shot: AudioBuffer | null = null;
  private dry: AudioBuffer | null = null;
  private shutter: AudioBuffer | null = null;
  private flare: AudioBuffer | null = null;
  private heart: AudioBuffer | null = null;
  private morph: AudioBuffer | null = null;
  private scream: AudioBuffer | null = null;
  private elevator: AudioBuffer | null = null;
  private door: AudioBuffer | null = null;
  private ambient: AudioBufferSourceNode | null = null;
  private heartNode: AudioBufferSourceNode | null = null;
  private heartGain: GainNode | null = null;
  volume = 0.8;

  unlock() {
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;
      const master = ctx.createGain();
      const sfx = ctx.createGain();
      const music = ctx.createGain();
      sfx.connect(master);
      music.connect(master);
      master.connect(ctx.destination);
      this.master = master;
      this.sfx = sfx;
      this.music = music;
      this.applyVolume();
      this.steps = [3, 7, 11, 19].map((seed) =>
        envBuffer(ctx, 0.12, seed, (t) => Math.exp(-t * 18) * (0.6 + (seed % 5) * 0.08)),
      );
      this.shot = envBuffer(ctx, 0.18, 4, (t) => Math.exp(-t * 10));
      this.dry = envBuffer(ctx, 0.05, 2, (t) => (t < 0.2 ? 1 : 0));
      this.shutter = envBuffer(ctx, 0.08, 6, (t) => (t < 0.15 || (t > 0.45 && t < 0.6) ? 0.8 : 0));
      this.flare = envBuffer(ctx, 0.6, 12, (t) => Math.exp(-t * 3) * 0.5);
      this.heart = envBuffer(ctx, 0.22, 8, (t) => (t < 0.08 ? 1 - t * 8 : t < 0.16 ? (t - 0.08) * 6 : 0));
      this.morph = envBuffer(ctx, 0.7, 14, (t) => Math.sin(t * 40) * Math.exp(-t * 2));
      this.scream = envBuffer(ctx, 0.8, 16, (t) => Math.sin(t * 90) * Math.exp(-t * 1.4) * 0.8);
      this.elevator = envBuffer(ctx, 1.2, 18, (t) => 0.3 * (1 - Math.abs(t - 0.5) * 1.4));
      this.door = envBuffer(ctx, 0.45, 22, (t) => Math.sin(t * Math.PI) * 0.5);
      const amb = noiseBuffer(ctx, 2, 50);
      const ad = amb.getChannelData(0);
      for (let i = 0; i < ad.length; i++) ad[i] *= 0.15;
      const src = ctx.createBufferSource();
      src.buffer = amb;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 280;
      src.connect(filter).connect(music);
      src.start();
      this.ambient = src;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  output() {
    return this.master;
  }

  setVolume(v: number) {
    this.volume = v;
    this.applyVolume();
  }

  private applyVolume() {
    if (!this.master) return;
    const g = this.volume * this.volume;
    this.master.gain.setTargetAtTime(g, this.ctx!.currentTime, 0.03);
  }

  private spatial(buf: AudioBuffer, x: number, y: number, z: number, gain = 0.8, max = 14) {
    if (!this.ctx || !this.sfx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createPanner();
    p.panningModel = "HRTF";
    p.distanceModel = "linear";
    p.refDistance = 1;
    p.maxDistance = max;
    p.rolloffFactor = 1;
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
    src.connect(g).connect(p).connect(this.sfx);
    src.start();
  }

  private local(buf: AudioBuffer, gain = 0.5) {
    if (!this.ctx || !this.sfx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.sfx);
    src.start();
  }

  stepAt(x: number, y: number, z: number, variant: number) {
    const b = this.steps[variant % this.steps.length];
    if (b) this.spatial(b, x, y, z, 0.45, 14);
  }

  shotLocal(hit: boolean) {
    if (this.shot) this.local(this.shot, hit ? 0.55 : 0.4);
  }

  dryFire() {
    if (this.dry) this.local(this.dry, 0.3);
  }

  shutterLocal() {
    if (this.shutter) this.local(this.shutter, 0.45);
  }

  flareAt(x: number, z: number) {
    if (this.flare) this.spatial(this.flare, x, 1, z, 0.5, 16);
  }

  doorAt(x: number, z: number) {
    if (this.door) this.spatial(this.door, x, 1, z, 0.4, 10);
  }

  elevatorLocal() {
    if (this.elevator) this.local(this.elevator, 0.35);
  }

  morphAt(x: number, z: number) {
    if (this.morph) this.spatial(this.morph, x, 1.4, z, 0.7, 18);
  }

  screamAt(x: number, z: number) {
    if (this.scream) this.spatial(this.scream, x, 1.6, z, 0.75, 22);
  }

  setHeart(on: boolean) {
    if (!this.ctx || !this.music || !this.heart) return;
    if (on && !this.heartNode) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.heart;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0.35;
      src.connect(g).connect(this.music);
      src.start();
      this.heartNode = src;
      this.heartGain = g;
    } else if (!on && this.heartNode) {
      try {
        this.heartNode.stop();
      } catch {
        /* already ended */
      }
      this.heartNode = null;
      this.heartGain = null;
    }
  }

  updateListener(x: number, y: number, z: number, fx: number, fy: number, fz: number) {
    const l = this.ctx?.listener;
    if (!l) return;
    l.positionX.value = x;
    l.positionY.value = y;
    l.positionZ.value = z;
    l.forwardX.value = fx;
    l.forwardY.value = fy;
    l.forwardZ.value = fz;
    l.upX.value = 0;
    l.upY.value = 1;
    l.upZ.value = 0;
  }

  dispose() {
    this.ambient?.stop();
    this.heartNode?.stop();
    void this.ctx?.close();
    this.ctx = null;
  }
}
