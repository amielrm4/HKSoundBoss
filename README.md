# HKSoundBoss

**Entra aquí al** [minijuego](https://amielrm4.github.io/HKSoundBoss)

**Repositorio:** [amielrm4/HKSoundBoss](https://github.com/amielrm4/HKSoundBoss)


## Descripción del proyecto

Hollow Knight: Sound Boss es un minijuego web para todos los dispositivos de resolución de puzles por medio de audio. Está ambientado en Hallownest, uno de los mundos de la saga de Hollow Knight.

### Mecánicas de juego

Cada partida contiene cinco bosses distintos, de un total de 18, esparcidos por un mapa 2D. Emiten, simultáneamente, sonidos propios y distintivos, pero correspondientemente espaciados en torno a sus posiciones en el mapa.

El jugador cuenta con tres movimientos para cambiar su posicionamiento en el tablero, de forma que pueda acercarse o alejarse de las distintas presencias (bosses), y así conseguir localizar en el espacio qué boss corresponde a cada presencia; contará con tres fallos máximo para conseguirlo, alterando estos su puntuación final.

### Arquitectura técnica

- **Separación audio-lógica:** El mapa, la aparición de enemigos y todo lo relativo a la lógica del juego es gestionado por JavaScript, que también se encarga de enviar y gestionar coordenadas 3D, parámetros, iniciar y pausar snapshots, y cargar los bancos y la compatibilidad con FMOD Studio.
- La espacialización, reverberación, efectos, mezcla final y más, son ejecutados por el motor de FMOD Studio.

---

## Correr en local

1. Clona o descarga el repositorio
2. Abre una consola en la raíz del proyecto.
3. Ejecuta el servidor local indicando el número de puerto (`XXXX`):
   ```bash
   python -m http.server XXXX
   ```
4. Abre en tu navegador: `http://localhost:XXXX/index.html`

## Correr en línea (PC o móvil)

- Accede directamente desde: [amielrm4.github.io/HKSoundBoss](https://amielrm4.github.io/HKSoundBoss)