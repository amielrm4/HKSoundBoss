// Dibujado del mapa 2D y eventos de puntero. No contiene llamadas de FMOD.

import { MAP } from "./config.js";

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// Siluetas de sala en coordenadas normalizadas: evocan el mapa de Hallownest.
const ROOMS = [
  [[0.10, 0.18], [0.25, 0.12], [0.34, 0.22], [0.28, 0.38], [0.12, 0.36]],
  [[0.36, 0.10], [0.56, 0.08], [0.61, 0.25], [0.46, 0.33], [0.34, 0.23]],
  [[0.63, 0.14], [0.88, 0.10], [0.92, 0.30], [0.76, 0.38], [0.62, 0.27]],
  [[0.16, 0.45], [0.42, 0.42], [0.48, 0.60], [0.30, 0.72], [0.13, 0.61]],
  [[0.50, 0.40], [0.72, 0.42], [0.78, 0.60], [0.62, 0.70], [0.47, 0.58]],
  [[0.80, 0.43], [0.93, 0.38], [0.94, 0.62], [0.82, 0.68], [0.76, 0.56]],
  [[0.22, 0.76], [0.42, 0.71], [0.47, 0.90], [0.25, 0.93]],
  [[0.55, 0.75], [0.83, 0.72], [0.88, 0.91], [0.60, 0.94]],
];

export class MapView {
  constructor(canvas, handlers = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.handlers = handlers;
    this.round = null;
    this.selectedId = null;
    this.cssW = 0;
    this.cssH = 0;
    this.bg = null;
    this.pin = null;
    this._press = null;

    const bg = new Image();
    bg.onload = () => { this.bg = bg; this.draw(); };
    bg.src = "assets/ui/map-bg.jpg";
    const pin = new Image();
    pin.onload = () => { this.pin = pin; this.draw(); };
    pin.src = "assets/ui/knight-pin.png";

    window.addEventListener("resize", () => this.resize());
    // Usar pointerup para selecci?n/movimiento: evita que el click sintetizado del tap
    // caiga sobre UI que aparece encima (panel/backdrop) y la cierre al instante.
    canvas.addEventListener("pointerdown", (event) => this._onPointerDown(event));
    canvas.addEventListener("pointerup", (event) => this._onPointerUp(event));
    canvas.addEventListener("pointercancel", () => { this._press = null; });
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.cssW = rect.width;
    this.cssH = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  setRound(round) {
    this.round = round;
    this.selectedId = null;
    this.draw();
  }

  setSelected(id) {
    this.selectedId = id;
    this.draw();
  }

  toScreen(x, y) {
    return { px: (x / MAP.w) * this.cssW, py: (y / MAP.h) * this.cssH };
  }

  toMapFromClient(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: round1(clamp(((clientX - rect.left) / rect.width) * MAP.w, MAP.margin, MAP.w - MAP.margin)),
      y: round1(clamp(((clientY - rect.top) / rect.height) * MAP.h, MAP.margin, MAP.h - MAP.margin)),
    };
  }

  _hitEnemy(clientX, clientY, pointerType) {
    const rect = this.canvas.getBoundingClientRect();
    const radius = pointerType === "touch" ? 28 : 18;
    return this.round.enemies.find((enemy) => {
      if (enemy.status !== "active") return false;
      const p = this.toScreen(enemy.x, enemy.y);
      return Math.hypot(clientX - rect.left - p.px, clientY - rect.top - p.py) <= radius;
    });
  }

  _onPointerDown(event) {
    if (!this.round) return;
    this._press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      type: event.pointerType,
      time: performance.now(),
    };
  }

  _onPointerUp(event) {
    if (!this.round || !this._press) return;
    const press = this._press;
    this._press = null;
    if (press.id !== event.pointerId) return;
    // Ignorar gestos de scroll/arrastre largos.
    const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (moved > 12) return;

    const hit = this._hitEnemy(event.clientX, event.clientY, press.type);
    if (hit) this.handlers.onSelect?.(hit.id);
    else this.handlers.onMove?.(this.toMapFromClient(event.clientX, event.clientY));
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx || !this.cssW) return;
    const w = this.cssW;
    const h = this.cssH;

    ctx.clearRect(0, 0, w, h);

    if (this.bg) {
      ctx.save();
      ctx.globalAlpha = 0.18;
      this._drawCover(this.bg, w, h);
      ctx.restore();
    }

    const shade = ctx.createLinearGradient(0, 0, w * 0.2, h);
    shade.addColorStop(0, "#17202b66");
    shade.addColorStop(0.55, "#0a0e14aa");
    shade.addColorStop(1, "#080b10dd");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);

    this._drawRooms(ctx, w, h);
    this._drawGrid(ctx, w, h);

    if (this.round) {
      this._drawTrail(ctx);
      for (const enemy of this.round.enemies) this._drawEnemy(ctx, enemy);
      this._drawPlayer(ctx);
    }

    this._drawCompass(ctx, w, h);

    const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.22, w / 2, h / 2, Math.max(w, h) * 0.72);
    vignette.addColorStop(0, "#00000000");
    vignette.addColorStop(1, "#030509b8");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }

  _drawCover(img, w, h) {
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    this.ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }

  _drawRooms(ctx, w, h) {
    ctx.save();
    ctx.lineWidth = 1;
    for (const room of ROOMS) {
      ctx.beginPath();
      room.forEach(([nx, ny], i) => {
        const x = nx * w;
        const y = ny * h;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = "#ffffff06";
      ctx.fill();
      ctx.strokeStyle = "#c9a9612e";
      ctx.stroke();
    }
    ctx.setLineDash([2, 7]);
    ctx.strokeStyle = "#c9a96124";
    for (const [a, b] of [[0, 3], [1, 4], [2, 5], [3, 6], [4, 7]]) {
      const from = ROOMS[a][0];
      const to = ROOMS[b][0];
      ctx.beginPath();
      ctx.moveTo(from[0] * w, from[1] * h);
      ctx.lineTo(to[0] * w, to[1] * h);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawGrid(ctx, w, h) {
    ctx.save();
    ctx.strokeStyle = "#ffffff0c";
    ctx.lineWidth = 1;
    for (let x = 10; x < MAP.w; x += 10) {
      const p = this.toScreen(x, 0);
      ctx.beginPath(); ctx.moveTo(p.px, 0); ctx.lineTo(p.px, h); ctx.stroke();
    }
    for (let y = 10; y < MAP.h; y += 10) {
      const p = this.toScreen(0, y);
      ctx.beginPath(); ctx.moveTo(0, p.py); ctx.lineTo(w, p.py); ctx.stroke();
    }
    ctx.restore();
  }

  _drawTrail(ctx) {
    const points = this.round.trail;
    if (!points.length) return;
    ctx.save();
    ctx.setLineDash([5, 6]);
    ctx.strokeStyle = "#c9a96177";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    points.forEach((point, i) => {
      const p = this.toScreen(point.x, point.y);
      if (i === 0) ctx.moveTo(p.px, p.py);
      else ctx.lineTo(p.px, p.py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    points.forEach((point, i) => {
      const p = this.toScreen(point.x, point.y);
      ctx.fillStyle = "#0a0e14";
      ctx.strokeStyle = "#c9a961";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(p.px, p.py, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#f0d99b";
      ctx.font = "600 10px Cinzel, Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), p.px, p.py + 0.5);
    });
    ctx.restore();
  }

  _drawEnemy(ctx, enemy) {
    const p = this.toScreen(enemy.x, enemy.y);
    const correct = enemy.status === "correct";
    const failed = enemy.status === "failed";
    const active = enemy.status === "active";
    const color = correct ? "#7fb57e" : failed ? "#c2564f" : "#c9a961";
    const selected = this.selectedId === enemy.id;
    const pulse = active ? 1 + Math.sin(performance.now() / 420 + enemy.id) * 0.12 : 1;

    ctx.save();
    if (active) {
      const glow = ctx.createRadialGradient(p.px, p.py, 2, p.px, p.py, 26 * pulse);
      glow.addColorStop(0, "#c9a96177");
      glow.addColorStop(1, "#c9a96100");
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(p.px, p.py, 26 * pulse, 0, Math.PI * 2); ctx.fill();
    }

    ctx.translate(p.px, p.py);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#0a0e14";
    ctx.strokeStyle = color;
    ctx.lineWidth = selected ? 3 : 2;
    ctx.beginPath();
    ctx.rect(-11 * pulse, -11 * pulse, 22 * pulse, 22 * pulse);
    ctx.fill(); ctx.stroke();
    ctx.rotate(-Math.PI / 4);

    ctx.fillStyle = color;
    ctx.font = "700 13px Cinzel, Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(active ? "?" : correct ? "✓" : "✗", 0, 1);
    ctx.restore();

    if (selected) {
      ctx.save();
      ctx.strokeStyle = "#f0d99b";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(p.px, p.py, 19, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    if (!active) {
      const label = this.handlers.labelFor?.(enemy.mobId) ?? enemy.mobId;
      ctx.save();
      ctx.font = "600 11px Cinzel, Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = correct ? "#b6d6b3" : "#d7a49e";
      ctx.fillText(label, p.px, p.py + 16);
      ctx.restore();
    }
  }

  _drawPlayer(ctx) {
    const p = this.toScreen(this.round.player.x, this.round.player.y);
    ctx.save();
    const glow = ctx.createRadialGradient(p.px, p.py, 2, p.px, p.py, 30);
    glow.addColorStop(0, "#e8e8f055");
    glow.addColorStop(1, "#e8e8f000");
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(p.px, p.py, 30, 0, Math.PI * 2); ctx.fill();

    if (this.pin) {
      const size = 34;
      ctx.drawImage(this.pin, p.px - size / 2, p.py - size / 2 - 3, size, size);
    } else {
      ctx.fillStyle = "#e8e8f0";
      ctx.beginPath(); ctx.arc(p.px, p.py, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#0a0e14";
      ctx.font = "700 13px Cinzel, Georgia, serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("K", p.px, p.py + 0.5);
    }
    ctx.restore();
  }

  _drawCompass(ctx, w) {
    const cx = w - 38;
    const cy = 38;
    ctx.save();
    ctx.strokeStyle = "#c9a96177";
    ctx.fillStyle = "#080b10aa";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy - 16); ctx.lineTo(cx - 5, cy + 6); ctx.lineTo(cx, cy + 2); ctx.lineTo(cx + 5, cy + 6); ctx.closePath();
    ctx.fillStyle = "#c9a961";
    ctx.fill();
    ctx.fillStyle = "#f0d99b";
    ctx.font = "600 10px Cinzel, Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("N", cx, cy - 26);
    ctx.restore();
  }
}

function round1(n) {
  return Math.round(n * 10) / 10;
}
