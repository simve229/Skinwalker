const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");
const mozek = require("./mozek");

const rozhovor = [];
mozek.start().catch((e) => console.log("Whisper se nenačetl: " + e.message));

const PORT = Number(process.env.PORT || 3000);
const KOD = process.env.KOD || crypto.randomBytes(4).toString("hex");
const stranka = path.join(__dirname, "index.html");

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  if (url.pathname === "/stav") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ...mozek.stav(), kod: KOD, hracu: hraci.size }));
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  fs.createReadStream(stranka).pipe(res);
});

const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
const hraci = new Map();

function seznam() {
  const msg = JSON.stringify({
    hraci: [...hraci].map(([id, h]) => ({ id, jmeno: h.jmeno })),
  });
  for (const h of hraci.values()) {
    if (h.ws.readyState === 1) h.ws.send(msg);
  }
}

wss.on("connection", (ws, req) => {
  const q = new URL(req.url, "http://x").searchParams;
  if (q.get("k") !== KOD) return ws.close(4001);
  let id = 1;
  while (hraci.has(id)) id++;
  if (id > 6) return ws.close(4002);
  hraci.set(id, { ws, jmeno: (q.get("jmeno") || "Hráč " + id).slice(0, 16) });
  seznam();

  const hrac = hraci.get(id);
  Object.assign(hrac, { utrzky: [], ted: [], posledni: 0 });

  ws.on("message", (data, binary) => {
    if (!binary) return;
    if (Date.now() - hrac.posledni > 700) uloz(hrac);
    hrac.posledni = Date.now();
    if (hrac.ted.length < 120) hrac.ted.push(data);
    const paket = Buffer.concat([Buffer.from([id, 0]), data]);
    for (const [jine, h] of hraci) {
      if (jine !== id && h.ws.bufferedAmount < 64000 && h.ws.readyState === 1) h.ws.send(paket);
    }
  });
  ws.on("close", () => {
    for (let i = rozhovor.length - 1; i >= 0; i--) if (rozhovor[i].h === hrac) rozhovor.splice(i, 1);
    hraci.delete(id);
    seznam();
  });
  ws.on("error", () => {});
});

function skore(text) {
  const t = text.toLowerCase();
  const slova = t.split(/\s+/).length;
  let b = 0;
  if (slova >= 2 && slova <= 8) b += 2;
  if (slova === 1 || slova > 15) b -= 2;
  if (
    /pojď|poď|sem|tady|tu jsem|pomoc|počkej|kde (jsi|seš|ste|jste)|našel|našla|podívej|koukni|za mnou|slyšíš/.test(
      t,
    )
  )
    b += 4;
  if (t.includes("?")) b += 1;
  for (const x of hraci.values()) if (t.includes(x.jmeno.toLowerCase().slice(0, 4))) b += 2;
  return b;
}

async function uloz(h) {
  const data = h.ted;
  h.ted = [];
  if (data.length < 16) return;
  const text = await mozek.prepis(data);
  if (text.length < 3) return;
  h.utrzky.push({ data, text, jmeno: h.jmeno, cas: Date.now(), pouzito: 0 });
  if (h.utrzky.length > 30) {
    let nej = 0;
    for (let i = 1; i < h.utrzky.length - 1; i++) {
      if (skore(h.utrzky[i].text) < skore(h.utrzky[nej].text)) nej = i;
    }
    h.utrzky.splice(nej, 1);
  }
  rozhovor.push({ h, veta: h.jmeno + ": " + text });
  if (rozhovor.length > 12) rozhovor.shift();
  console.log(h.jmeno + ": " + text);
}

setInterval(() => {
  for (const h of hraci.values()) if (h.ted.length && Date.now() - h.posledni > 700) uloz(h);
}, 300);

const ticho = (h) => Date.now() - h.posledni > 4000;

async function skinwalker() {
  try {
    const vety = [];
    for (const [id, h] of hraci) {
      if (!ticho(h)) continue;
      for (const u of h.utrzky) {
        if (Date.now() - u.cas > 30000 && Date.now() - u.pouzito > 180000) vety.push({ ...u, id, h, u });
      }
    }
    if (hraci.size < 2 || !vety.length) return;
    vety.sort((x, y) => y.cas - x.cas);
    const v = await mozek.vyber(
      rozhovor.map((r) => r.veta),
      vety.slice(0, 40),
    );
    if (hraci.get(v.id) !== v.h || !ticho(v.h)) return;
    v.u.pouzito = Date.now();
    console.log("Skinwalker (" + v.jmeno + "): " + v.text);
    let za = 0;
    for (const data of v.data) {
      setTimeout(() => {
        for (const [jine, x] of hraci) {
          if (jine !== v.id && x.ws.readyState === 1) {
            x.ws.send(Buffer.concat([Buffer.from([v.id, 0]), data]));
          }
        }
      }, za);
      za += data.length / 32;
    }
  } finally {
    setTimeout(skinwalker, 20000 + Math.random() * 25000);
  }
}
setTimeout(skinwalker, 30000);

server.listen(PORT, () => {
  console.log("");
  console.log("Skinwalker — hlas s Ollamou");
  console.log("Na tomto PC:     http://localhost:" + PORT + "/?k=" + KOD);
  console.log("Model:           " + (process.env.OLLAMA_MODEL || "llama3.1:8b"));
  console.log("Kamarádům pošli adresu z cloudflared a na konec přidej:  /?k=" + KOD);
  console.log("");
});
