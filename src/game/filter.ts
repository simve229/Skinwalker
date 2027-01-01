/** Filtr hlášek. Stejná pravidla jako prompt pro llama3.2 — běží i bez místní Ollamy. */

export const FILTER_PROMPT = `Jsi filtr hlášek pro hororovou hru. Vrať jen JSON
{"keep": true/false, "type": "volani|otazka|odpoved|reakce", "score": 0-10}.
keep=true jen pro srozumitelnou větu, která dává smysl i bez kontextu
(např. "Kde jsi?", "Pojď sem"). Když se žádná nehodí, keep=false.
Osobní údaje: keep=false.
Věta: "PREPIS"`;

export type LineType = "volani" | "otazka" | "odpoved" | "reakce";

export type FilterResult = {
  keep: boolean;
  type: LineType;
  score: number;
};

const CALLS = [
  "kde jsi",
  "kdo je tam",
  "kdo je",
  "pojd sem",
  "pojď sem",
  "pomoc",
  "tady",
  "slysis",
  "slyšíš",
  "pockej",
  "počkej",
  "stuj",
  "stůj",
  "utikej",
  "utíkej",
  "nechod",
  "nechoď",
  "bacha",
  "halo",
  "haló",
  "hej",
  "otevri",
  "otevři",
  "vytah",
  "výtah",
  "nasel jsem",
  "našel jsem",
  "je tu",
  "za mnou",
  "svetlo",
  "světlo",
  "potichu",
  "nebehej",
  "neběhej",
];

function fold(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function personal(raw: string, flat: string) {
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(raw)) return true;
  if (/(?:\+?\d[\d\s-]{7,}\d)/.test(raw)) return true;
  if (/\b\d{6}\s*\/?\s*\d{3,4}\b/.test(raw)) return true;
  if (/\b(jmenuji se|jmenuju se|bydlim|bydlím|adresa|rodne cislo|rodné číslo)\b/.test(flat))
    return true;
  return false;
}

export function filterLine(text: string): FilterResult {
  const raw = text.replace(/\s+/g, " ").trim().slice(0, 240);
  const flat = fold(raw);
  const words = flat.split(" ").filter(Boolean);
  let type: LineType = "reakce";
  if (/[?]/.test(raw) || /^(kde|kdo|co|proc|jak|kam|kolik|cis|je)\b/.test(flat)) type = "otazka";
  else if (/\b(pojd|pomoc|tady|halo|hej|utikej|pockej|stuj)\b/.test(flat)) type = "volani";
  else if (/^(ano|ne|jsem|mam|vidim|slysim|jdu|cekam)\b/.test(flat)) type = "odpoved";

  if (!raw || personal(raw, flat)) return { keep: false, type, score: 0 };
  const known = CALLS.some((p) => flat.includes(fold(p)));
  const vowels = /[aeiouy]/.test(flat);
  let score = 0;
  if (vowels && words.length >= 2 && flat.length >= 4) score = 5;
  if (vowels && known && words.length === 1 && flat.length >= 3) score = 6;
  if (known) score += 2;
  if (type === "otazka" || type === "volani") score += 1;
  if (words.length >= 2 && words.length <= 8) score += 1;
  if (flat.length > 80 || words.length > 14) score -= 3;
  if (!vowels || /^(.)\1{3,}/.test(flat.replace(/\s/g, ""))) score = 0;
  score = Math.max(0, Math.min(10, score));
  const keep = score >= 6 && words.length >= 1 && flat.length >= 3;
  return { keep, type, score };
}
