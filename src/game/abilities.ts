/** Pasivní schopnost každé postavy. Pořadí odpovídá číslu modelu (a JOBS v GameApp). */
export const ABILITIES = [
  { job: "Údržba", name: "Silák", text: "Těžký náklad tě nezpomalí." },
  { job: "Evidence", name: "Účetní", text: "Loot prodaný ve výtahu má o 20 % vyšší cenu." },
  { job: "Laboratoř", name: "Chemik", text: "Začínáš s adrenalinem a působí dvakrát déle." },
  { job: "Ostraha", name: "Ostrostřelec", text: "Postřelený skinwalker dá pokoj dvakrát déle." },
  { job: "Archiv", name: "Velké kapsy", text: "Uneseš o 2 místa víc." },
  { job: "Stáž", name: "Mladé nohy", text: "Sprint vydrží dvakrát déle." },
];

export function perks(model: number) {
  const m = ((model % 6) + 6) % 6;
  return {
    heavyFree: m === 0,
    sellBonus: m === 1 ? 1.2 : 1,
    startAdrenalin: m === 2 ? 1 : 0,
    adrenalinMs: m === 2 ? 40000 : 20000,
    calmMs: m === 3 ? 18000 : 9000,
    extraSlots: m === 4 ? 2 : 0,
    staminaDrain: m === 5 ? 0.5 : 1,
  };
}
