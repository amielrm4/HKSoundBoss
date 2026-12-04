// Nombres exactos del contrato con FMOD (sección 7). Lógica pura: sin DOM.

export const BANKS_DIR = "fmod/banks";
export const FMOD_RUNTIME_SCRIPT = "lib/fmod/fmodstudio.js";

export const FMOD_BANKS = {
  common: ["Master.bank", "Master.strings.bank", "Sistema.bank"],
  hk: ["Enemigos_HK.bank"],
  ss: ["Enemigos_SS.bank"],
};

// Segmento de ruta por juego
export const GAME_SEGMENT = { hk: "HK", ss: "SS" };

export const EVENTS = {
  enemy: (game, mobId) => `event:/Enemigos/${GAME_SEGMENT[game]}/${mobId}`,
  preview: (game) => `event:/Preview/${GAME_SEGMENT[game]}`,
  noise: "event:/Ambiente/Ruido",
  uiCorrect: "event:/UI/Acierto",
  uiWrong: "event:/UI/Fallo",
  uiMove: "event:/UI/Mover",
  uiHover: "event:/UI/Hover",
  uiWin: "event:/UI/Victoria",
  uiLose: "event:/UI/Derrota",
};

// Las claves coinciden con difficulty.ambientSnapshot
export const SNAPSHOTS = {
  ZonaAbierta: "snapshot:/ZonaAbierta",
  Cueva: "snapshot:/Cueva",
  Niebla: "snapshot:/Niebla",
  Previa: "snapshot:/Previa",
  Moviendo: "snapshot:/Moviendo",
};

// Los únicos enemigos son bosses y todos comparten el mismo group bus.
// No existen bus:/Enemigos/Voladores, /Terrestres ni /Jefes.
export const BUSES = {
  master: "bus:/",
  enemigos: "bus:/Enemigos",
  ambiente: "bus:/Ambiente",
  preview: "bus:/Preview",
  ui: "bus:/UI",
  reverb: "bus:/Reverb",
};

export const PARAMS = {
  // Locales de cada evento de enemigo
  adivinado: "Adivinado",
  pitchOffset: "PitchOffset",
  gananciaOffset: "GananciaOffset",
  // Local (etiquetado) de Preview/HK y Preview/SS
  mobId: "MobID",
  // Globales. Sidechain se mantiene en el contrato y lo fija startRound(),
  // pero en esta versión no hay ducking entre buses de enemigos.
  ruido: "Ruido",
  sidechain: "Sidechain",
  racha: "Racha",
  // Integrados (los calcula FMOD; JS solo los lee para depurar)
  distance: "Distance",
  direction: "Direction",
};

export const LIMITS = { rachaMax: 5, maxFailedGuesses: 3 };
