// Conversión de coordenadas del mapa a FMOD (lógica pura; especificación 5.1).

export function mapToFmod(x, y) {
  return { x, y: 0, z: -y };
}
