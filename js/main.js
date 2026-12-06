// Arranque y bucle del juego. No contiene nombres ni llamadas de FMOD.

import { FmodAudioEngine, FmodBootError } from "./audio/fmod-engine.js";
import { MOVE_MS, MAX_FAILURES, GAME_ID, DIFFICULTY_ID } from "./config.js";
import { generateRound } from "./round.js";
import { MapView } from "./map-view.js";
import { GuessPanel } from "./guess-panel.js";
import { scoreRound } from "./scoring.js";

const byId = (id) => document.getElementById(id);
const engine = new FmodAudioEngine();
const screens = ["boot-screen", "error-screen", "menu-screen", "game-screen", "results-screen"];

let mobs = [];
let difficulty = null;
let availableIds = [];
let round = null;
let mapView = null;
let panel = null;
let anim = null;
let audioTimer = null;
let rafId = null;

function show(id) {
  for (const screen of screens) byId(screen).hidden = screen !== id;
}

function showError(err) {
  const code = err instanceof FmodBootError ? err.code : "error-fmod";
  console.error(`No se pudo iniciar el audio (${code}):`, err);
  byId("error-detail").textContent = "El sonido del juego no ha podido cargarse.";
  byId("error-help").textContent =
    "Recarga la página. Si el problema continúa, comprueba que el sonido esté activado en tu dispositivo.";
  show("error-screen");
}

function nameOf(mobId) {
  return mobs.find((mob) => mob.id === mobId)?.name ?? mobId;
}

function message(text, kind = "") {
  const element = byId("game-message");
  element.textContent = text;
  element.className = `game-message${kind ? ` ${kind}` : ""}`;
}

function setBootProgress(progress) {
  const bar = byId("boot-progress");
  bar.querySelector("span").style.width = `${Math.round(progress * 100)}%`;
  bar.setAttribute("aria-valuenow", String(progress));
}

function renderMenuGallery() {
  const gallery = byId("menu-gallery");
  gallery.replaceChildren();
  for (const mob of mobs.filter((item) => item.game === GAME_ID && availableIds.includes(item.id))) {
    const item = document.createElement("div");
    item.className = "gallery__item";
    const img = document.createElement("img");
    img.src = `assets/mobs/${mob.game}/${mob.id}.png`;
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    const label = document.createElement("span");
    label.textContent = mob.name;
    item.append(img, label);
    gallery.append(item);
  }
}

function movesUsed() {
  return Math.max(0, difficulty.moves - round.movesLeft);
}

function currentScore() {
  return scoreRound({
    movesUsed: movesUsed(),
    maxMoves: difficulty.moves,
    failures: round.failures,
    maxFailures: MAX_FAILURES,
    won: true,
  });
}

function updateHud() {
  if (!round || !difficulty) return;
  byId("hud-game").textContent = "Hollow Knight";
  byId("hud-status").textContent = difficulty.label;
  byId("hud-moves").textContent = String(round.movesLeft);
  byId("hud-failures").textContent = `${round.failures}/${MAX_FAILURES}`;
  byId("hud-hits").textContent = `${round.enemies.filter((enemy) => enemy.status === "correct").length}/${round.enemies.length}`;

  const score = byId("hud-score");
  const next = String(currentScore());
  if (score.textContent !== next) {
    score.textContent = next;
    score.classList.remove("is-bumped");
    void score.offsetWidth;
    score.classList.add("is-bumped");
  }

  const pips = byId("hud-pips");
  pips.replaceChildren();
  for (let i = 0; i < MAX_FAILURES; i += 1) {
    const pip = document.createElement("span");
    pip.className = `pip${i < round.failures ? " is-spent" : ""}`;
    pips.append(pip);
  }
  panel?.setFailures(round.failures);
}

async function boot() {
  show("boot-screen");
  setBootProgress(0);
  byId("boot-status").textContent = "Preparando el audio…";
  try {
    const [mobsResponse, difficultyResponse] = await Promise.all([
      fetch("data/mobs.json"),
      fetch("data/difficulties.json"),
    ]);
    if (!mobsResponse.ok) throw new Error(`data/mobs.json: HTTP ${mobsResponse.status}`);
    if (!difficultyResponse.ok) throw new Error(`data/difficulties.json: HTTP ${difficultyResponse.status}`);
    mobs = await mobsResponse.json();
    const difficulties = await difficultyResponse.json();
    difficulty = { id: DIFFICULTY_ID, ...difficulties[DIFFICULTY_ID] };

    const info = await engine.init(mobs, (progress) => {
      setBootProgress(progress);
      byId("boot-status").textContent = `Cargando audio… ${Math.round(progress * 100)} %`;
    });
    availableIds = info.availableMobIds[GAME_ID] ?? [];

    renderMenuGallery();
    byId("start-button").disabled = availableIds.length === 0;

    panel = new GuessPanel({
      root: byId("guess-panel"),
      empty: byId("guess-empty"),
      title: byId("guess-title"),
      search: byId("guess-search"),
      list: byId("guess-list"),
      confirm: byId("guess-confirm"),
      close: byId("guess-close"),
      message: byId("guess-message"),
      pips: byId("guess-pips"),
      backdrop: byId("guess-backdrop"),
    }, mobs.filter((mob) => availableIds.includes(mob.id)), GAME_ID, {
      onPreview: preview,
      onStopPreview: () => engine.stopPreview(),
      onConfirm: confirmGuess,
    });
    engine.onPreviewEnded = () => panel?.clearPreview();

    show("menu-screen");
  } catch (err) {
    console.error("No se pudo iniciar el audio:", err);
    showError(err);
  }
}

function randomSeed() {
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

function startAudioLoop() {
  if (audioTimer) return;
  // Actualizaci?n de audio desacoplada del render. Encadenado para evitar solapamientos.
  const tickAudio = () => {
    if (audioTimer === null) return;
    try { engine.update(); } catch (e) { console.error("FMOD update:", e); }
    audioTimer = setTimeout(tickAudio, 40); // 25 Hz: estable en m?vil
  };
  audioTimer = setTimeout(tickAudio, 0);
}

function stopAudioLoop() {
  if (audioTimer) { clearTimeout(audioTimer); audioTimer = null; }
}

function startRound() {
  if (!availableIds.length || !difficulty) return;
  // Limpiar ronda anterior si exist?a (evita fugas de instancias FMOD).
  if (round) {
    if (anim) { engine.endMove(); anim = null; }
    engine.endRound();
  }
  stopAnimation();
  engine.restore(); // desbloqueo de audio dentro del gesto del usuario (solo mixerResume, sin glitch)
  const seed = randomSeed();
  round = generateRound({
    game: GAME_ID,
    mobIds: availableIds,
    seed,
    difficulty,
    difficultyId: difficulty.id,
  });

  byId("round-seed").textContent = String(round.seed);
  panel.close();
  engine.startRound(round, difficulty);
  mapView.setRound(round);
  updateHud();
  message("Selecciona una presencia para identificarla o el mapa para moverte.");
  show("game-screen");
  mapView.resize(); // el canvas estaba oculto al crear el MapView

  startAudioLoop();
}

function stopAnimation() {
  if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
}

function tick(now) {
  if (!anim || !round) { rafId = null; return; }
  const t = Math.min(1, (now - anim.start) / MOVE_MS);
  const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  round.player.x = Math.round((anim.from.x + (anim.to.x - anim.from.x) * eased) * 10) / 10;
  round.player.y = Math.round((anim.from.y + (anim.to.y - anim.from.y) * eased) * 10) / 10;
  engine.setListenerPosition(round.player.x, round.player.y);
  if (t >= 1) {
    round.player.x = anim.to.x;
    round.player.y = anim.to.y;
    round.movesLeft -= 1;
    round.trail.push({ ...round.player });
    anim = null;
    engine.endMove();
    engine.forceListenerPosition(round.player.x, round.player.y);
    updateHud();
    mapView.draw();
    rafId = null;
    return;
  }
  mapView.draw();
  rafId = requestAnimationFrame(tick);
}

function requestMove(point) {
  if (!round || anim) return;
  if (round.movesLeft <= 0) {
    message("Sin movimientos", "fail");
    return;
  }
  panel.close();
  anim = { start: performance.now(), from: { ...round.player }, to: point };
  engine.beginMove();
  if (!rafId) rafId = requestAnimationFrame(tick);
}

function selectEnemy(id) {
  if (!round || anim) return;
  const enemy = round.enemies.find((item) => item.id === id && item.status === "active");
  if (!enemy) return;
  mapView.setSelected(id);
  // Abrir en el siguiente tick para que el click/pointerup sintetizado del tap
  // termine antes de mostrar backdrop/panel (evita cierre inmediato en m?vil).
  setTimeout(() => {
    const current = round?.enemies.find((item) => item.id === id && item.status === "active");
    if (!current || !round) return;
    panel.open(current, { failures: round.failures, maxFailures: MAX_FAILURES });
  }, 0);
}

function preview(mobId) {
  if (engine.isPreviewPlaying() && engine.previewMobId === mobId) engine.stopPreview();
  else engine.playPreview(GAME_ID, mobId);
  panel?.setPreview(engine.previewMobId);
}

function confirmGuess(mobId, enemyId) {
  if (!round) return;
  const enemy = round.enemies.find((item) => item.id === enemyId && item.status === "active");
  if (!enemy) return;

  if (mobId === enemy.mobId) {
    enemy.status = "correct";
    round.streak += 1;
    engine.playFeedback("acierto", round.streak);
    if (difficulty.muteOnResolve) engine.setEnemyMuted(enemy.id, true);
    // preview del enemigo acertado (suena junto al acierto, sin taparlo)
    engine.playPreview(round.game, enemy.mobId);
    message(`¡Correcto! Era ${nameOf(mobId)}`, "ok");
  } else {
    engine.stopPreview();
    enemy.failedGuesses.push(mobId);
    round.failures += 1;
    round.streak = 0;
    engine.playFeedback("fallo", 0);

    if (round.failures >= MAX_FAILURES) {
      message(`No es ${nameOf(mobId)}. Era ${nameOf(enemy.mobId)}. Sin fallos restantes.`, "fail");
      panel.close();
      mapView.setSelected(null);
      mapView.draw();
      updateHud();
      finishRound({ lost: true });
      return;
    }

    message(`No es ${nameOf(mobId)}. Fallos: ${round.failures}/${MAX_FAILURES}`, "fail");
  }

  panel.close(mobId === enemy.mobId);
  mapView.setSelected(null);
  mapView.draw();
  updateHud();
  if (round.enemies.every((item) => item.status !== "active")) finishRound();
}

function finishRound({ early = false, lost = false } = {}) {
  if (!round) return;
  if (anim) {
    engine.endMove();
    anim = null;
  }
  panel?.close();
  engine.stopPreview();
  if (early || lost) {
    for (const enemy of round.enemies) {
      if (enemy.status === "active") enemy.status = "failed";
    }
  }
  round.outcome = early || lost ? "lost" : "won";
  round.movesUsed = movesUsed();
  round.score = scoreRound({
    movesUsed: round.movesUsed,
    maxMoves: difficulty.moves,
    failures: round.failures,
    maxFailures: MAX_FAILURES,
    won: round.outcome === "won",
  });
  engine.playOutcome(round.outcome);
  engine.endRound();
  stopAnimation();
  // Mantener el audio loop un momento para que suene el outcome, luego parar.
  const finishedRound = round;
  showResults();
  setTimeout(() => {
    const results = document.getElementById("results-screen");
    if (results && !results.hidden && round === finishedRound) stopAudioLoop();
  }, 4000);
}

function showResults() {
  const total = round.score;
  const won = round.outcome === "won";
  byId("results-screen").querySelector(".results-card").dataset.outcome = round.outcome;
  byId("results-medal").querySelector("span").textContent = won ? "✦" : "✕";
  byId("results-title").textContent = won ? "Victoria" : "Derrota";
  byId("results-score").textContent = String(total);
  byId("results-detail").textContent =
    `Movimientos usados: ${round.movesUsed}/${difficulty.moves} · Fallos: ${round.failures}/${MAX_FAILURES}`;

  const key = `hallownest:best:${GAME_ID}:${difficulty.id}`;
  let best = 0;
  try { best = Number(localStorage.getItem(key)) || 0; } catch { /* sin localStorage */ }
  const isRecord = round.outcome === "won" && total > best;
  byId("results-record").textContent = isRecord ? "¡Nuevo récord!" : "";
  if (isRecord) {
    try { localStorage.setItem(key, String(total)); } catch { /* sin localStorage */ }
  }

  const correct = round.enemies.filter((enemy) => enemy.status === "correct");
  const base = correct.length ? Math.floor(total / correct.length) : 0;
  let remainder = correct.length ? total - base * correct.length : 0;
  for (const enemy of round.enemies) {
    if (enemy.status === "correct") {
      enemy.points = base + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
    } else {
      enemy.points = 0;
    }
  }

  const body = byId("results-body");
  body.replaceChildren();
  for (const enemy of round.enemies) {
    const row = document.createElement("tr");

    const index = document.createElement("td");
    index.textContent = String(enemy.id);

    const boss = document.createElement("td");
    const bossCell = document.createElement("span");
    bossCell.className = "boss-cell";
    const mob = mobs.find((item) => item.id === enemy.mobId);
    if (mob) {
      const img = document.createElement("img");
      img.className = "thumb";
      img.src = `assets/mobs/${mob.game}/${mob.id}.png`;
      img.alt = "";
      img.loading = "lazy";
      bossCell.append(img);
    }
    bossCell.append(document.createTextNode(nameOf(enemy.mobId)));
    boss.append(bossCell);

    const result = document.createElement("td");
    const isCorrect = enemy.status === "correct";
    result.textContent = isCorrect ? "Correcto" : "Fallido";
    result.className = isCorrect ? "result-ok" : "result-fail";

    const points = document.createElement("td");
    points.textContent = String(enemy.points);

    row.append(index, boss, result, points);
    body.append(row);
  }
  show("results-screen");
}

function backToMenu() {
  round = null;
  stopAudioLoop();
  stopAnimation();
  mapView.setRound(null);
  show("menu-screen");
}

mapView = new MapView(byId("map-canvas"), {
  onSelect: selectEnemy,
  onMove: requestMove,
  labelFor: nameOf,
});

byId("retry-button").addEventListener("click", boot);
byId("start-button").addEventListener("click", startRound);
byId("finish-button").addEventListener("click", () => finishRound({ early: true }));
byId("replay-button").addEventListener("click", startRound);
byId("back-menu-button").addEventListener("click", backToMenu);

document.addEventListener("visibilitychange", () => {
  if (!engine.core) return;
  if (document.hidden) {
    // Pasa a segundo plano (cambio de pestaña, botón home, bloqueo de pantalla).
    stopAudioLoop();
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    engine.stopPreview(); // no dejar sonar la preview en segundo plano
    engine.suspend();     // mixerSuspend: detiene el mezclador FMOD
  } else {
    // Vuelve a primer plano
    engine.restore();     // mixerResume: reanuda el mezclador FMOD
    if (round) {
      startAudioLoop();
      if (!rafId) rafId = requestAnimationFrame(tick);
    }
  }
});

document.addEventListener("keydown", (event) => {
  if (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA") return;
  panel?.handleKey(event);
});

boot();
