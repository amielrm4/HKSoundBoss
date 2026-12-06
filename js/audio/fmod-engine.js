// Único módulo que toca el objeto FMOD (especificación 8).

import {
  BANKS_DIR, FMOD_RUNTIME_SCRIPT, FMOD_BANKS,
  EVENTS, SNAPSHOTS, BUSES, PARAMS, LIMITS,
} from "./fmod-names.js";
import { mapToFmod } from "../coords.js";

export class FmodBootError extends Error {
  constructor(code, details) {
    super(`${code}: ${details}`);
    this.name = "FmodBootError";
    this.code = code;
    this.details = details;
  }
}

export class FmodAudioEngine {
  constructor() {
    this.F = null;
    this.studio = null;
    this.core = null;
    this.descs = new Map();            // ruta -> EventDescription | null
    this.enemyInst = new Map();        // enemyId -> EventInstance
    this.enemyMeta = new Map();        // enemyId -> { mobId, x, y }
    this.ambientSnap = null;
    this.moveSnap = null;
    this.previewInst = null;
    this.previewSnap = null;
    this.previewMobId = null;
    this.onPreviewEnded = null;
    this.loadedBanks = [];
    this.listener = { x: 0, y: 0 };
    this.globals = { [PARAMS.racha]: 0 };
    this._out = {}; // reutilizado para evitar allocations en el bucle
    this._lastStudioUpdate = 0;
    this._lastListenerUpdate = 0;
  }

  _check(result, what) {
    if (result !== this.F.OK) throw new Error(`FMOD ${what}: ${this.F.ErrorString(result)}`);
  }

  async init(mobs, onProgress) {
    const wanted = [...FMOD_BANKS.common, ...FMOD_BANKS.hk, ...FMOD_BANKS.ss];
    const exists = await Promise.all(wanted.map(async (b) => {
      try { return (await fetch(`${BANKS_DIR}/${b}`, { method: "HEAD" })).ok; }
      catch { return false; }
    }));
    const present = wanted.filter((_, i) => exists[i]);
    const missing = FMOD_BANKS.common.filter((b) => !present.includes(b));
    if (missing.length) throw new FmodBootError("banks-comunes-ausentes", missing.join(", "));
    if (!present.some((b) => FMOD_BANKS.hk.includes(b) || FMOD_BANKS.ss.includes(b))) {
      throw new FmodBootError("sin-bancos-de-enemigos", "Falta Enemigos_HK.bank y/o Enemigos_SS.bank");
    }
    onProgress?.(0.2);

    await this._loadScript(FMOD_RUNTIME_SCRIPT);
    onProgress?.(0.4);
    await this._bootModule(present);
    onProgress?.(0.7);

    const F = this.F;
    const out = {};
    this._check(F.Studio_System_Create(out), "Studio_System_Create");
    this.studio = out.val;
    this._check(this.studio.getCoreSystem(out), "getCoreSystem");
    this.core = out.val;
    // Usar la tasa del dispositivo (0 = por defecto) para evitar resampling en móvil.
    this._check(this.core.setSoftwareFormat(0, F.SPEAKERMODE_DEFAULT, 0), "setSoftwareFormat");
    // Búferes grandes para móvil: reduce underruns/stuttering (más latencia, más estable).
    this._check(this.core.setDSPBufferSize(4096, 4), "setDSPBufferSize");
    // 20 voces: suficiente para 5 bosses + preview + UI en móvil.
    this._check(this.studio.initialize(20, F.STUDIO_INIT_NORMAL, F.INIT_NORMAL, null), "initialize");
    for (const b of present) {
      this._check(this.studio.loadBankFile("/" + b, F.STUDIO_LOAD_BANK_NORMAL, out), `loadBankFile ${b}`);
      this.loadedBanks.push(b);
    }
    this.setMasterVolume(1); // el juego siempre suena al 100 %; el volumen lo controla el dispositivo
    onProgress?.(0.9);

    const required = [...Object.values(SNAPSHOTS)];
    const absent = required.filter((r) => !this._desc(r));
    if (absent.length) throw new FmodBootError("eventos-ausentes", absent.join(", "));
    ["uiCorrect", "uiWrong", "uiMove"].forEach((k) => {
      if (!this._desc(EVENTS[k])) console.warn(`FMOD: falta ${EVENTS[k]} (no crítico)`);
    });

    const games = { hk: false, ss: false };
    const availableMobIds = { hk: [], ss: [] };
    for (const g of ["hk", "ss"]) {
      const hasBank = FMOD_BANKS[g].every((b) => present.includes(b));
      const hasPreview = !!this._desc(EVENTS.preview(g));
      if (!hasBank || !hasPreview) continue;
      for (const m of mobs.filter((m) => m.game === g)) {
        if (this._desc(EVENTS.enemy(g, m.id))) availableMobIds[g].push(m.id);
        else console.warn(`FMOD: falta ${EVENTS.enemy(g, m.id)}; se excluye`);
      }
      games[g] = availableMobIds[g].length > 0;
    }
    onProgress?.(1);
    return { games, availableMobIds };
  }

  _loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = res;
      s.onerror = () => rej(new FmodBootError("runtime-no-encontrado", src));
      document.head.appendChild(s);
    });
  }

  _bootModule(banks) {
    return new Promise((resolve, reject) => {
      const F = {};
      F.window = window;
      F.INITIAL_MEMORY = 128 * 1024 * 1024;
      F.preRun = () => {
        for (const b of banks) F.FS_createPreloadedFile("/", b, `${BANKS_DIR}/${b}`, true, false);
      };
      F.onRuntimeInitialized = () => { this.F = F; resolve(); };
      F.onAbort = (m) => reject(new FmodBootError("fmod-abort", String(m)));
      if (typeof window.FMODModule !== "function") {
        reject(new FmodBootError("runtime-no-encontrado", "FMODModule no definido"));
        return;
      }
      const ready = window.FMODModule(F);
      ready?.catch?.((e) => reject(new FmodBootError("fmod-abort", e instanceof Error ? e.message : String(e))));
    });
  }

  _desc(path) {
    if (this.descs.has(path)) return this.descs.get(path);
    const out = {};
    const d = this.studio.getEvent(path, out) === this.F.OK ? out.val : null;
    this.descs.set(path, d);
    return d;
  }

  _create(path) {
    const d = this._desc(path);
    if (!d) throw new Error(`FMOD: no existe ${path}`);
    const out = {};
    this._check(d.createInstance(out), `createInstance ${path}`);
    return out.val;
  }

  _fire(path) {
    const inst = this._create(path);
    inst.start();
    inst.release();
  }

  _stopRelease(inst, immediate = false) {
    if (!inst) return;
    inst.stop(immediate ? this.F.STUDIO_STOP_IMMEDIATE : this.F.STUDIO_STOP_ALLOWFADEOUT);
    inst.release();
  }

  // Único sitio donde se construyen atributos 3D de FMOD (8.3).
  _attrs(x, y) {
    const p = mapToFmod(x, y);
    if (!this._attrs3d) this._attrs3d = this.F._3D_ATTRIBUTES();
    const a = this._attrs3d;
    a.position.x = p.x; a.position.y = p.y; a.position.z = p.z;
    a.velocity.x = 0;   a.velocity.y = 0;   a.velocity.z = 0;
    a.forward.x = 0;    a.forward.y = 0;    a.forward.z = 1;
    a.up.x = 0;         a.up.y = 1;         a.up.z = 0;
    return a;
  }

  resume() { this.core.mixerSuspend(); this.core.mixerResume(); }

  // Pestaña en segundo plano / visible: las llama main.js sin tocar FMOD.
  suspend() { this.core.mixerSuspend(); }
  restore() { this.core.mixerResume(); }

  startRound(round, d) {
    const st = this.studio;
    st.setParameterByName(PARAMS.racha, 0, false);
    this.globals[PARAMS.racha] = 0;

    // Snapshot de ambiente: se crea una vez y se mantiene activo toda la ronda.
    this.ambientSnap = this._create(SNAPSHOTS.ZonaAbierta);
    this.ambientSnap.start();
    // Snapshot de previa: se crea una vez, se inicia/detiene según se use.
    this.previewSnap = this._create(SNAPSHOTS.Previa);
    this.forceListenerPosition(round.player.x, round.player.y);

    for (const e of round.enemies) {
      const inst = this._create(EVENTS.enemy(round.game, e.mobId));
      inst.set3DAttributes(this._attrs(e.x, e.y));
      inst.setParameterByName(PARAMS.pitchOffset, e.pitchOffset, false);
      inst.setParameterByName(PARAMS.gananciaOffset, e.gainOffset, false);
      inst.setParameterByName(PARAMS.adivinado, 0, false);
      inst.start();
      this.enemyInst.set(e.id, inst);
      this.enemyMeta.set(e.id, { mobId: e.mobId, x: e.x, y: e.y });
    }
  }

  endRound() {
    for (const inst of this.enemyInst.values()) this._stopRelease(inst);
    this.enemyInst.clear();
    this.enemyMeta.clear();
    if (this.ambientSnap) {
      this.ambientSnap.stop(this.F.STUDIO_STOP_IMMEDIATE);
      this.ambientSnap.release();
      this.ambientSnap = null;
    }
    if (this.moveSnap) {
      this.moveSnap.stop(this.F.STUDIO_STOP_IMMEDIATE);
      this.moveSnap.release();
      this.moveSnap = null;
    }
    if (this.previewSnap) {
      this.previewSnap.stop(this.F.STUDIO_STOP_IMMEDIATE);
      this.previewSnap.release();
      this.previewSnap = null;
    }
    this.stopPreview();
  }

  setListenerPosition(x, y) {
    this.listener = { x, y };
    // Throttle: en móvil actualizar el listener cada frame dispara coste 3D innecesario.
    const now = performance.now();
    if (this._lastListenerUpdate && (now - this._lastListenerUpdate) < 50) return;
    this._lastListenerUpdate = now;
    this.studio.setListenerAttributes(0, this._attrs(x, y), null);
  }

  // Fuerza actualización inmediata del listener (tras movimiento/teletransporte).
  forceListenerPosition(x, y) {
    this.listener = { x, y };
    this._lastListenerUpdate = performance.now();
    this.studio.setListenerAttributes(0, this._attrs(x, y), null);
  }

  beginMove() {
    this.moveSnap = this._create(SNAPSHOTS.Moviendo);
    this.moveSnap.start();
    if (this._desc(EVENTS.uiMove)) this._fire(EVENTS.uiMove);
  }

  endMove() {
    this._stopRelease(this.moveSnap);
    this.moveSnap = null;
  }

  setEnemyMuted(id, muted) {
    this.enemyInst.get(id)?.setParameterByName(PARAMS.adivinado, muted ? 1 : 0, false);
  }

  playPreview(game, mobId) {
    // Detener preview anterior si hay uno sonando.
    if (this.previewInst) {
      this.previewInst.stop(this.F.STUDIO_STOP_IMMEDIATE);
      this.previewInst.release();
      this.previewInst = null;
    }
    this.previewMobId = null;

    // Detener ZonaAbierta y activar Previa.
    if (this.ambientSnap) this.ambientSnap.stop(this.F.STUDIO_STOP_IMMEDIATE);
    if (this.previewSnap) this.previewSnap.start();

    this.previewInst = this._create(EVENTS.preview(game));
    this.previewInst.setParameterByNameWithLabel(PARAMS.mobId, mobId, false);
    this.previewInst.start();
    this.previewMobId = mobId;
  }

  stopPreview() {
    // Detener instancia de preview si hay una.
    if (this.previewInst) {
      this.previewInst.stop(this.F.STUDIO_STOP_IMMEDIATE);
      this.previewInst.release();
      this.previewInst = null;
    }
    this.previewMobId = null;

    // Detener Previa, reactivar ZonaAbierta (si existen).
    if (this.previewSnap) this.previewSnap.stop(this.F.STUDIO_STOP_IMMEDIATE);
    if (this.ambientSnap) this.ambientSnap.start();
  }

  isPreviewPlaying() { return !!this.previewInst; }

  playFeedback(kind, streak) {
    const racha = kind === "acierto" ? Math.min(streak, LIMITS.rachaMax) : 0;
    this.studio.setParameterByName(PARAMS.racha, racha, false);
    this.globals[PARAMS.racha] = racha;
    const path = kind === "acierto" ? EVENTS.uiCorrect : EVENTS.uiWrong;
    if (this._desc(path)) this._fire(path);
  }

  playOutcome(outcome) {
    const path = outcome === "won" ? EVENTS.uiWin : EVENTS.uiLose;
    if (this._desc(path)) this._fire(path);
  }

  setMasterVolume(v) {
    const out = {};
    if (this.studio.getBus(BUSES.master, out) === this.F.OK) out.val.setVolume(v);
  }

  update() {
    if (!this.studio) return;
    this.studio.update();
    if (this.previewInst) {
      this.previewInst.getPlaybackState(this._out);
      if (this._out.val === this.F.STUDIO_PLAYBACK_STOPPED) {
        this.stopPreview();
        this.onPreviewEnded?.();
      }
    }
  }

  // Lecturas para el panel de depuración (sección 10).
  getDebugInfo() {
    const read = (inst, name) => {
      if (!inst) return null;
      const value = {};
      const final = {};
      if (inst.getParameterByName(name, value, final) !== this.F.OK) return null;
      return final.value ?? value.value ?? null;
    };
    const enemies = [];
    for (const [id, inst] of this.enemyInst) {
      const meta = this.enemyMeta.get(id) ?? { mobId: "", x: 0, y: 0 };
      let distance = read(inst, PARAMS.distance);
      let direction = read(inst, PARAMS.direction);
      const estimated = distance === null || direction === null;
      if (distance === null) distance = Math.hypot(meta.x - this.listener.x, meta.y - this.listener.y);
      if (direction === null) {
        direction = Math.atan2(meta.x - this.listener.x, this.listener.y - meta.y) * 180 / Math.PI;
      }
      enemies.push({
        id,
        mobId: meta.mobId,
        distance,
        direction,
        pitchOffset: read(inst, PARAMS.pitchOffset),
        gananciaOffset: read(inst, PARAMS.gananciaOffset),
        adivinado: read(inst, PARAMS.adivinado),
        estimated,
      });
    }
    const snapshots = [
      [this.ambientSnap, "ambiente"],
      [this.moveSnap, "moviendo"],
      [this.previewSnap, "previa"],
    ].filter(([inst]) => inst).map(([, name]) => name);

    return {
      engine: "FMOD",
      banks: [...this.loadedBanks],
      game: null,
      listener: { ...this.listener },
      snapshots,
      globals: { ...this.globals },
      enemies,
      preview: this.previewMobId,
    };
  }

  dispose() {
    this.endMove();
    this.endRound();
    this.studio?.release();
  }

  // Comprobación de la tabla 8.2 para dev/fmod-check.html. Solo FMOD, sin motor alternativo.
  async checkCalls(mobs = []) {
    const results = [];
    const F = this.F;
    const add = (name, ok, detail = "") => {
      results.push({ name, ok: !!ok, detail: String(detail) });
      return !!ok;
    };
    const code = (name, fn) => {
      try {
        const r = fn();
        return r === F.OK
          ? add(name, true)
          : add(name, false, `FMOD ${r}: ${F.ErrorString(r)}`);
      } catch (e) {
        return add(name, false, e instanceof Error ? e.message : String(e));
      }
    };
    const act = (name, fn) => {
      try { fn(); return add(name, true); }
      catch (e) { return add(name, false, e instanceof Error ? e.message : String(e)); }
    };
    const delay = (ms) => new Promise((r) => setTimeout(r, ms));

    // Desbloqueo: mixerSuspend() y mixerResume().
    code("resume(): mixerSuspend + mixerResume", () => {
      const a = this.core.mixerSuspend();
      return a === F.OK ? this.core.mixerResume() : a;
    });

    // getEvent de todas las rutas del contrato.
    const paths = [
      EVENTS.uiCorrect, EVENTS.uiWrong, EVENTS.uiMove,
      EVENTS.preview("hk"), EVENTS.preview("ss"),
      ...Object.values(SNAPSHOTS),
      ...mobs.map((m) => EVENTS.enemy(m.game, m.id)),
    ];
    for (const path of [...new Set(paths)]) {
      const out = {};
      const r = this.studio.getEvent(path, out);
      add(`getEvent ${path}`, r === F.OK, r === F.OK ? "" : F.ErrorString(r));
    }

    // Instancia de enemigo por juego (3D, parámetros, start, lectura, stop, release).
    for (const g of ["hk", "ss"]) {
      if (!mobs.some((m) => m.game === g)) {
        add(`instancia de enemigo ${g}`, true, "Sin mobs de este juego en el catálogo");
        continue;
      }
      const mob = mobs.find((m) => m.game === g && this._desc(EVENTS.enemy(g, m.id)));
      if (!mob) { add(`instancia de enemigo ${g}`, false, "No hay enemigo disponible en los bancos"); continue; }
      const path = EVENTS.enemy(g, mob.id);
      let inst = null;
      if (!act(`createInstance ${path}`, () => { inst = this._create(path); })) continue;
      act(`set3DAttributes ${path}`, () => inst.set3DAttributes(this._attrs(20, 30)));
      code(`setParameterByName ${PARAMS.pitchOffset}`, () => inst.setParameterByName(PARAMS.pitchOffset, 1.5, false));
      code(`setParameterByName ${PARAMS.gananciaOffset}`, () => inst.setParameterByName(PARAMS.gananciaOffset, 2, false));
      code(`setParameterByName ${PARAMS.adivinado}`, () => inst.setParameterByName(PARAMS.adivinado, 0, false));
      code(`start ${path}`, () => inst.start());
      code("studio.update()", () => this.studio.update());
      const distance = {};
      const distanceFinal = {};
      const direction = {};
      const directionFinal = {};
      code(`getParameterByName ${PARAMS.distance}`, () => inst.getParameterByName(PARAMS.distance, distance, distanceFinal));
      code(`getParameterByName ${PARAMS.direction}`, () => inst.getParameterByName(PARAMS.direction, direction, directionFinal));
      add("valores leídos del enemigo", true,
        `${PARAMS.distance}=${distanceFinal.value ?? distance.value ?? "?"}, ` +
        `${PARAMS.direction}=${directionFinal.value ?? direction.value ?? "?"}`);
      act(`stop/release ${path}`, () => this._stopRelease(inst));
    }

    // Escucha previa: snapshot Previa, etiqueta MobID y getPlaybackState hasta STOPPED.
    for (const g of ["hk", "ss"]) {
      const path = EVENTS.preview(g);
      if (!this._desc(path)) continue;
      const mob = mobs.find((m) => m.game === g && this._desc(EVENTS.enemy(g, m.id)));
      if (!mob) continue;
      let snap = null;
      let inst = null;
      act(`createInstance ${SNAPSHOTS.Previa} (${g})`, () => { snap = this._create(SNAPSHOTS.Previa); });
      code(`start ${SNAPSHOTS.Previa} (${g})`, () => snap?.start());
      act(`createInstance ${path}`, () => { inst = this._create(path); });
      code(`setParameterByNameWithLabel ${PARAMS.mobId} (${g})`,
        () => inst.setParameterByNameWithLabel(PARAMS.mobId, mob.id, false));
      code(`start ${path}`, () => inst.start());
      // Los eventos mínimos no tienen audio: se detienen explícitamente y se
      // comprueba el estado hasta STUDIO_PLAYBACK_STOPPED (flujo de stopPreview).
      code(`stop ${path}`, () => inst.stop(F.STUDIO_STOP_IMMEDIATE));
      let stopped = false;
      for (let i = 0; i < 80 && !stopped; i++) {
        this.studio.update();
        const state = {};
        inst.getPlaybackState(state);
        if (state.val === F.STUDIO_PLAYBACK_STOPPED) stopped = true;
        else await delay(100);
      }
      add(`getPlaybackState ${path}`, stopped, stopped ? "STUDIO_PLAYBACK_STOPPED" : "No terminó en 8 s");
      act(`stop/release ${path}`, () => this._stopRelease(inst));
      act(`stop/release ${SNAPSHOTS.Previa} (${g})`, () => this._stopRelease(snap));
    }

    // Snapshots: crear, arrancar y detener con fundido.
    for (const [key, path] of Object.entries(SNAPSHOTS)) {
      let inst = null;
      if (!act(`createInstance ${path}`, () => { inst = this._create(path); })) continue;
      code(`start ${path}`, () => inst.start());
      await delay(50);
      act(`stop/release ${path}`, () => this._stopRelease(inst));
      void key;
    }

    // Oyente y bus maestro.
    act("setListenerAttributes (50, 37)", () => this.setListenerPosition(50, 37));
    act(`getBus ${BUSES.master} + setVolume`, () => {
      const out = {};
      const r = this.studio.getBus(BUSES.master, out);
      if (r !== F.OK) throw new Error(`FMOD getBus: ${F.ErrorString(r)}`);
      out.val.setVolume(1);
    });

    // Sonidos de UI (no críticos; solo si existen).
    for (const k of ["uiMove", "uiCorrect", "uiWrong"]) {
      if (this._desc(EVENTS[k])) act(`start/release ${EVENTS[k]}`, () => this._fire(EVENTS[k]));
    }

    act("endRound(): stop/release general", () => this.endRound());
    return results;
  }
}
