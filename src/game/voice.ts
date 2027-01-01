/** Proximity hlas: věty 1–6 s, ticho 700 ms, přehrání přes PannerNode jako živý hlas. */

const RATE = 8000;

function downsample(input: Float32Array, from: number, to: number) {
  if (from === to) return input;
  const ratio = from / to;
  const len = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) out[i] = input[Math.min(input.length - 1, Math.floor(i * ratio))];
  return out;
}

export function encodePcm(samples: Float32Array) {
  const bytes = new Uint8Array(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    let v = s < 0 ? s * 0x8000 : s * 0x7fff;
    v = v | 0;
    bytes[i * 2] = v & 0xff;
    bytes[i * 2 + 1] = (v >> 8) & 0xff;
  }
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + step)));
  }
  return btoa(bin);
}

export function decodePcm(b64: string) {
  const bin = atob(b64);
  const samples = new Float32Array(Math.floor(bin.length / 2));
  for (let i = 0; i < samples.length; i++) {
    const v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
    const s = v > 0x7fff ? v - 0x10000 : v;
    samples[i] = s / 0x8000;
  }
  return samples;
}

function join(parts: Float32Array[], total: number) {
  const out = new Float32Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

type Live = { id: string; parts: string[]; n: number };

export class Voice {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private proc: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private chunks: Float32Array[] = [];
  private chunkLen = 0;
  private talking = false;
  private silenceAt = 0;
  private level = 0;
  private recog: { start: () => void; stop: () => void; abort?: () => void } | null = null;
  private transcript = "";
  private consented = false;
  private enabled = false;
  private busyUntil = 0;
  private bus: GainNode | null = null;
  private active: { p: PannerNode; until: number; at: () => { x: number; y: number; z: number } }[] = [];
  onUtterance: ((samples: Float32Array) => void) | null = null;
  /** Celá věta (až 6 s) pro skinwalkera; živý hlas jde dál po krátkých kusech. */
  onPhrase: ((samples: Float32Array, text: string) => void) | null = null;
  private phrase: Float32Array[] = [];
  private phraseLen = 0;

  attach(ctx: AudioContext, destination: AudioNode) {
    if (this.bus) return;
    this.ctx = ctx;
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(destination);
    this.bus = bus;
  }

  attached() {
    return !!this.ctx;
  }

  setConsent(v: boolean) {
    this.consented = v;
    if (!v) this.stopMic();
  }

  setEnabled(v: boolean) {
    this.enabled = v;
    if (!v) this.stopMic();
  }

  getLevel() {
    return this.level;
  }

  snippetBusy() {
    return this.ctx ? this.ctx.currentTime < this.busyUntil : false;
  }

  async startMic() {
    if (!this.consented || !this.ctx || this.stream) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      video: false,
    });
    this.stream = stream;
    const source = this.ctx.createMediaStreamSource(stream);
    const proc = this.ctx.createScriptProcessor(4096, 1, 1);
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    source.connect(proc);
    proc.connect(mute);
    mute.connect(this.ctx.destination);
    proc.onaudioprocess = (e) => this.onAudio(e.inputBuffer.getChannelData(0));
    this.source = source;
    this.proc = proc;
    this.startRecog();
  }

  stopMic() {
    this.proc?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.proc = null;
    this.source = null;
    this.stream = null;
    this.chunks = [];
    this.chunkLen = 0;
    this.talking = false;
    this.phrase = [];
    this.phraseLen = 0;
    try {
      this.recog?.stop();
    } catch {
      /* ignore */
    }
    this.recog = null;
  }

  private startRecog() {
    const Ctor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "cs-CZ";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (ev) => {
      let text = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const row = ev.results[i];
        if (row?.isFinal) text += row[0]?.transcript ?? "";
      }
      if (text.trim()) this.transcript = (this.transcript + " " + text).trim().slice(-240);
    };
    rec.onend = () => {
      if (this.stream) {
        try {
          rec.start();
        } catch {
          /* already started */
        }
      }
    };
    try {
      rec.start();
      this.recog = rec;
    } catch {
      this.recog = null;
    }
  }

  private onAudio(input: Float32Array) {
    if (!this.ctx) return;
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    const rms = Math.sqrt(sum / input.length);
    this.level = Math.min(1, rms * 8);
    const now = performance.now();
    if (!this.enabled || !this.consented || this.snippetBusy()) {
      this.chunks = [];
      this.chunkLen = 0;
      this.talking = false;
      this.phrase = [];
      this.phraseLen = 0;
      this.transcript = "";
      return;
    }
    const down = downsample(input, this.ctx.sampleRate, RATE);
    if (rms > 0.015) {
      this.talking = true;
      this.silenceAt = now;
    }
    if (this.talking) {
      this.chunks.push(down);
      this.chunkLen += down.length;
      const sec = this.chunkLen / RATE;
      const silent = rms <= 0.015 && now - this.silenceAt >= 280;
      if ((silent && sec >= 0.35) || sec >= 1.6) this.finish();
    }
    const paused = !this.talking && now - this.silenceAt >= 700;
    if (this.phraseLen && (paused || this.phraseLen / RATE >= 6)) this.finishPhrase();
  }

  private finish() {
    const total = this.chunkLen;
    this.talking = false;
    const seconds = total / RATE;
    const parts = this.chunks;
    this.chunks = [];
    this.chunkLen = 0;
    if (seconds < 0.35 || seconds > 2.3) return;
    const samples = join(parts, total);
    this.phrase.push(samples);
    this.phraseLen += total;
    this.onUtterance?.(samples);
  }

  private finishPhrase() {
    const samples = join(this.phrase, this.phraseLen);
    this.phrase = [];
    this.phraseLen = 0;
    const text = this.transcript.trim();
    this.transcript = "";
    this.onPhrase?.(samples, text);
  }

  play(
    samples: Float32Array,
    at: () => { x: number; y: number; z: number },
    mimic: boolean,
  ) {
    if (!this.ctx || !this.bus) return;
    const buf = this.ctx.createBuffer(1, samples.length, RATE);
    const data = buf.getChannelData(0);
    data.set(samples);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.9;
    const panner = this.ctx.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "linear";
    panner.refDistance = 1;
    panner.maxDistance = 12;
    panner.rolloffFactor = 1;
    const pos = at();
    panner.positionX.value = pos.x;
    panner.positionY.value = pos.y;
    panner.positionZ.value = pos.z;
    src.connect(gain).connect(panner).connect(this.bus);
    src.start();
    const until = this.ctx.currentTime + samples.length / RATE;
    this.active.push({ p: panner, until, at });
    this.busyUntil = Math.max(this.busyUntil, until + 0.15);
    src.onended = () => {
      gain.disconnect();
      panner.disconnect();
    };
  }

  follow() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.active = this.active.filter((a) => {
      if (a.until < now) return false;
      const p = a.at();
      a.p.positionX.value = p.x;
      a.p.positionY.value = p.y;
      a.p.positionZ.value = p.z;
      return true;
    });
  }
}

type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((ev: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }>;
  }) => void) | null;
  onend: (() => void) | null;
};

export const VOICE_RATE = RATE;

export type { Live };
