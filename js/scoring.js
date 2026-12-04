// Puntuación de ronda (lógica pura).
//
// La puntuación es global: los movimientos y los fallos se acumulan durante
// toda la ronda. Una victoria perfecta (0 movimientos, 0 fallos) da 100 y la
// peor victoria posible (todos los movimientos y N-1 fallos) da 10.
//
// Pesos: los movimientos valen 60 puntos en total y los fallos 30. El 10
// restante es el suelo de una victoria.

const MOVE_WEIGHT = 60;
const FAILURE_WEIGHT = 30;

const ratio = (value, max) => (max > 0 ? Math.min(1, Math.max(0, value / max)) : 0);

export function scoreRound({
  movesUsed = 0,
  maxMoves = 0,
  failures = 0,
  maxFailures = 3,
  won = true,
} = {}) {
  // El fallo N (o cualquier derrota) deja la ronda en 0.
  if (!won || failures >= maxFailures) return 0;

  const movePenalty = MOVE_WEIGHT * ratio(movesUsed, maxMoves);
  const failurePenalty = FAILURE_WEIGHT * ratio(failures, Math.max(1, maxFailures - 1));

  return Math.round(100 - movePenalty - failurePenalty);
}
