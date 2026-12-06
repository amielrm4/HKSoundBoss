// Panel de adivinar: buscador, escucha previa y confirmación. Sin llamadas de FMOD.

import { MAX_FAILURES } from "./config.js";
import { filterMobs } from "./search.js";

function thumbnail(mob) {
  const img = document.createElement("img");
  img.className = "thumb";
  img.src = `assets/mobs/${mob.game}/${mob.id}.png`;
  img.alt = "";
  img.width = 48;
  img.height = 48;
  img.loading = "lazy";
  img.decoding = "async";
  return img;
}

export class GuessPanel {
  constructor(els, mobs, game, handlers = {}) {
    this.els = els;
    this.mobs = mobs;
    this.game = game;
    this.handlers = handlers;
    this.enemy = null;
    this.failures = 0;
    this.maxFailures = MAX_FAILURES;
    this.query = "";
    this.selectedMobId = null;
    this.previewMobId = null;
    this._openedAt = 0;

    els.search.addEventListener("input", () => {
      this.query = els.search.value;
      this.selectedMobId = null;
      this.render();
    });
    els.confirm.addEventListener("click", () => this.confirm());
    els.close.addEventListener("click", () => this.close());
    els.list.addEventListener("click", (event) => this._onClick(event));
    // En m?vil el tap sintetiza pointer/click al levantar; si el panel se abri? justo antes,
    // ese evento cae sobre el backdrop y lo cierra. Se ignora durante una ventana corta.
    const swallowOpenTap = (e) => {
      if (performance.now() - this._openedAt < 700) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    els.backdrop?.addEventListener("pointerdown", swallowOpenTap);
    els.backdrop?.addEventListener("pointerup", swallowOpenTap);
    els.backdrop?.addEventListener("touchstart", swallowOpenTap, { passive: false });
    els.backdrop?.addEventListener("touchend", swallowOpenTap, { passive: false });
    els.backdrop?.addEventListener("click", (e) => {
      if (performance.now() - this._openedAt < 700) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      this.close();
    });
  }

  open(enemy, context = {}) {
    this.enemy = enemy;
    this.failures = context.failures ?? 0;
    this.maxFailures = context.maxFailures ?? MAX_FAILURES;
    this.query = "";
    this.selectedMobId = null;
    this.previewMobId = null;
    this.els.search.value = "";
    this._openedAt = performance.now();
    this.els.root.hidden = false;
    if (this.els.backdrop) {
      this.els.backdrop.hidden = false;
      // Bloquear el click/pointerup sintetizado del mismo tap que abri? el panel.
      this.els.backdrop.style.pointerEvents = "none";
      clearTimeout(this._backdropUnlockTimer);
      this._backdropUnlockTimer = setTimeout(() => {
        if (this.els.backdrop) this.els.backdrop.style.pointerEvents = "";
      }, 450);
    }
    document.body.classList.add("sheet-open");
    this.els.message.textContent = "Escucha con atenci?n y elige el nombre correcto.";
    this.render();
  }  }

  close(keepPreview = false) {
    this.enemy = null;
    this.selectedMobId = null;
    if (!keepPreview) {
      this.previewMobId = null;
      this.handlers.onStopPreview?.();
    }
    this.els.root.hidden = true;
    if (this.els.backdrop) {
      this.els.backdrop.hidden = true;
      this.els.backdrop.style.pointerEvents = "";
    }
    clearTimeout(this._backdropUnlockTimer);
    document.body.classList.remove("sheet-open");
    // Si el input lleg? a enfocarse por el gesto t?ctil, quitar foco para cerrar teclado.
    if (document.activeElement === this.els.search) this.els.search.blur();
  }  }

  setFailures(failures) {
    this.failures = failures;
    this._renderPips();
  }

  setPreview(mobId) {
    this.previewMobId = mobId;
    this.render();
  }

  clearPreview() {
    this.previewMobId = null;
    this.render();
  }

  _onClick(event) {
    const preview = event.target.closest("button[data-preview]");
    if (preview) {
      this.handlers.onPreview?.(preview.dataset.preview);
      return;
    }
    const row = event.target.closest("li[data-mob]");
    if (!row || row.classList.contains("descartado")) return;
    this.selectedMobId = row.dataset.mob;
    this.render();
  }

  confirm() {
    if (!this.enemy || !this.selectedMobId) return;
    const { enemy, selectedMobId } = this;
    this.selectedMobId = null;
    this.handlers.onConfirm?.(selectedMobId, enemy.id);
  }

  _renderPips() {
    const pips = this.els.pips;
    if (!pips) return;
    pips.replaceChildren();
    for (let i = 0; i < this.maxFailures; i += 1) {
      const pip = document.createElement("span");
      pip.className = `pip${i < this.failures ? " is-spent" : ""}`;
      pips.append(pip);
    }
  }

  render() {
    if (!this.enemy) return;
    const { els, enemy } = this;
    els.title.textContent = `Presencia #${enemy.id}`;
    this._renderPips();

    const searching = this.query.trim().length > 0;
    const rows = searching
      ? filterMobs(this.mobs.filter((mob) => mob.game === this.game), this.query)
      : [];
    els.list.replaceChildren();

    if (!searching) {
      els.empty.textContent = "Escribe un nombre para ver las presencias.";
      els.empty.hidden = false;
      els.confirm.disabled = true;
      return;
    }

    els.empty.textContent = "Ningún nombre coincide con la búsqueda.";
    els.empty.hidden = rows.length > 0;

    for (const mob of rows) {
      const discarded = enemy.failedGuesses.includes(mob.id);
      const li = document.createElement("li");
      li.dataset.mob = mob.id;
      li.className = `mob-row${discarded ? " descartado" : ""}${this.selectedMobId === mob.id ? " seleccionado" : ""}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(this.selectedMobId === mob.id));

      li.append(thumbnail(mob));
      const name = document.createElement("span");
      name.className = "mob-name";
      name.textContent = mob.name;
      li.append(name);

      const button = document.createElement("button");
      button.type = "button";
      button.dataset.preview = mob.id;
      button.className = "preview-button";
      const playing = this.previewMobId === mob.id;
      button.textContent = playing ? "■" : "▶";
      button.setAttribute("aria-label", `${playing ? "Detener" : "Escuchar"} ${mob.name}`);
      li.append(button);
      els.list.append(li);
    }

    const selectedDiscarded = enemy.failedGuesses.includes(this.selectedMobId);
    els.confirm.disabled = !this.selectedMobId || selectedDiscarded;
  }

  handleKey(event) {
    if (this.els.root.hidden) return false;
    const tag = event.target.tagName;
    const typing = tag === "INPUT" || tag === "TEXTAREA";

    if (event.key === "/" && !typing) {
      event.preventDefault();
      this.els.search.focus();
      return true;
    }
    if (event.key === "Escape") {
      this.close();
      return true;
    }
    if (event.key === "Enter") {
      if (typing || this.selectedMobId) {
        event.preventDefault();
        this.confirm();
        return true;
      }
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const options = [...this.els.list.querySelectorAll("li[data-mob]:not(.descartado)")];
      if (!options.length) return true;
      const current = options.findIndex((li) => li.dataset.mob === this.selectedMobId);
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next = (current + delta + options.length) % options.length;
      event.preventDefault();
      this.selectedMobId = options[next].dataset.mob;
      this.render();
      options[next].scrollIntoView({ block: "nearest" });
      return true;
    }
    return false;
  }
}
