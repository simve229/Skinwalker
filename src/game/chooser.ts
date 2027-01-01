import type { LineType } from "./filter";

/**
 * Jednoduchá "AI" skinwalkera: vybírá, kterou nahranou větu použít.
 * lure = láká hráče, question = hráč se ptal, call = hráč volal.
 */
export type Situation = "lure" | "question" | "call";

type Line = { score: number; played: number; type?: LineType; good?: boolean };

const WEIGHTS: Record<Situation, Record<LineType, number>> = {
  lure: { volani: 40, otazka: 30, odpoved: 5, reakce: 0 },
  question: { odpoved: 40, volani: 20, reakce: 10, otazka: 0 },
  call: { odpoved: 40, volani: 25, otazka: 10, reakce: 5 },
};

export function chooseLine<T extends Line>(lines: T[], situation: Situation, now = Date.now(), random = Math.random): T | undefined {
  let best: T | undefined;
  let bestScore = -Infinity;
  for (const line of lines) {
    let s = WEIGHTS[situation][line.type ?? "reakce"];
    if (line.good) s += 20; // srozumitelná věta
    s += Math.min(line.score, 10);
    if (line.played && now - line.played < 45000) s -= 60; // neopakovat se
    s += random() * 15;
    if (s > bestScore) {
      best = line;
      bestScore = s;
    }
  }
  return best;
}
