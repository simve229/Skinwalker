// Přepis řeči (Whisper na procesoru) a výběr útržku (Llama přes Ollama).
const MODEL = process.env.OLLAMA_MODEL || "llama3.1:8b";
const OLLAMA = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
let whisper;
let fronta = Promise.resolve();
let whisperStav = "načítá se";

function stav() {
  return { whisper: whisperStav, model: MODEL, ollama: OLLAMA };
}

async function start() {
  const { pipeline } = await import("@huggingface/transformers");
  console.log("Načítám Whisper (poprvé se stahuje, chvíli to potrvá)...");
  whisperStav = "stahuje se";
  whisper = await pipeline("automatic-speech-recognition", "onnx-community/whisper-small", {
    dtype: "q8",
  });
  whisperStav = "připraven";
  console.log("Whisper připraven.");
}

function prepis(chunky) {
  const buf = Buffer.concat(chunky);
  const audio = new Float32Array(buf.length / 2);
  for (let i = 0; i < audio.length; i++) audio[i] = buf.readInt16LE(i * 2) / 32768;
  const vysledek = fronta
    .then(async () => {
      if (!whisper) return "";
      const r = await whisper(audio, { language: "czech", task: "transcribe" });
      return String(r.text || "").trim();
    })
    .catch((e) => {
      console.log("Chyba přepisu: " + e.message);
      return "";
    });
  fronta = vysledek;
  return vysledek;
}

async function vyber(rozhovor, vety) {
  const zadani =
    "Jsi skinwalker v hororové hře. Chceš nalákat hráče hlasem jejich kamaráda.\n" +
    "Poslední rozhovor:\n" +
    rozhovor.join("\n") +
    "\n\nVěty, které můžeš přehrát:\n" +
    vety.map((v, i) => i + ": (" + v.jmeno + ") " + v.text).join("\n") +
    '\n\nVyber větu, která nejpřirozeněji navazuje na rozhovor. Odpověz jen JSON {"cislo": N}.';
  try {
    const res = await fetch(OLLAMA + "/api/chat", {
      method: "POST",
      body: JSON.stringify({
        model: MODEL,
        stream: false,
        format: "json",
        keep_alive: "30m",
        messages: [{ role: "user", content: zadani }],
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error("Ollama vrátila " + res.status);
    const n = Number(JSON.parse((await res.json()).message.content).cislo);
    if (vety[n]) return vety[n];
  } catch (e) {
    console.log("Llama neodpověděla (" + e.message + "), vybírám náhodně.");
  }
  return vety[Math.floor(Math.random() * vety.length)];
}

module.exports = { start, prepis, vyber, stav };
