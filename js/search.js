// Buscador del panel de adivinar (lógica pura).

export function normalize(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

export function filterMobs(mobs, query) {
  const q = normalize(query);
  return mobs
    .filter((mob) => {
      if (!q) return true;
      if (normalize(mob.name).includes(q)) return true;
      return (mob.aliases ?? []).some((alias) => normalize(alias).includes(q));
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}
