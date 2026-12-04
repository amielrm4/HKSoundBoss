// Generación de ronda (lógica pura). Cada boss aparece como máximo una vez.

import { MAP } from "./config.js";
import { mulberry32 } from "./rng.js";

const round1 = (n) => Math.round(n * 10) / 10;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const between = (rng, [lo, hi]) => lo + rng() * (hi - lo);

function shuffle(rng, values) {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function farEnough(point, others, minDistance) {
  return others.every((p) => Math.hypot(p.x - point.x, p.y - point.y) >= minDistance);
}

function place(rng, others, minDistance, fallback, bounds) {
  const [xlo, xhi] = bounds?.x ?? [MAP.margin, MAP.w - MAP.margin];
  const [ylo, yhi] = bounds?.y ?? [MAP.margin, MAP.h - MAP.margin];
  for (let relax = 0; relax < 6; relax++) {
    const distance = minDistance * Math.pow(0.9, relax);
    for (let attempt = 0; attempt < 500; attempt++) {
      const point = {
        x: between(rng, [xlo, xhi]),
        y: between(rng, [ylo, yhi]),
      };
      if (farEnough(point, others, distance)) return point;
    }
  }
  return fallback;
}

export function generateRound({ game, mobIds, seed, difficulty, difficultyId }) {
  if (!mobIds.length) throw new Error("No hay bosses disponibles");

  const rng = mulberry32(seed >>> 0);
  const pool = [...new Set(mobIds)];
  const count = Math.min(difficulty.enemies, pool.length);
  const bosses = shuffle(rng, pool).slice(0, count);
  const enemies = [];

  for (let i = 0; i < count; i++) {
    const point = place(rng, enemies, 12, { x: MAP.w / 2, y: MAP.h / 2 });
    enemies.push({
      id: i + 1,
      mobId: bosses[i],
      x: round1(point.x),
      y: round1(point.y),
      pitchOffset: round1(between(rng, difficulty.pitchOffsetRange)),
      gainOffset: round1(between(rng, difficulty.gainOffsetRange)),
      status: "active",
      failedGuesses: [],
      points: 0,
    });
  }

  const centerBounds = {
    x: [MAP.w * 0.3, MAP.w * 0.7],
    y: [MAP.h * 0.3, MAP.h * 0.7],
  };
  const fallback = {
    x: clamp(MAP.w / 2, ...centerBounds.x),
    y: clamp(MAP.h / 2, ...centerBounds.y),
  };
  const playerPoint = place(rng, enemies, 15, fallback, centerBounds);
  const player = { x: round1(playerPoint.x), y: round1(playerPoint.y) };

  return {
    seed: seed >>> 0,
    game,
    difficultyId,
    player,
    trail: [{ ...player }],
    movesLeft: difficulty.moves,
    failures: 0,
    streak: 0,
    enemies,
  };
}
