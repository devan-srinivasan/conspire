import type { BoardCard, Edge } from "./types";

export type Pos = { x: number; y: number };

const THEORY_GAP_X = 780, THEORY_GAP_Y = 580, RING = 270, RING_STEP = 200, LOOSE_GAP = 280;

/**
 * Where each card wants to be. Theories form a grid; every fact and event is placed on a ring
 * around the theory it is tied to (nearer ties first), or midway between several theories.
 * Cards tied to nothing wait in a row underneath. The physics pulls cards toward these spots.
 */
export function organize(cards: BoardCard[], edges: Edge[]): Map<number, Pos> {
  const out = new Map<number, Pos>();
  const theories = cards.filter((c) => c.kind === "theory").sort((a, b) => a.id - b.id);
  const cols = Math.max(1, Math.ceil(Math.sqrt(theories.length)));
  theories.forEach((t, i) => out.set(t.id, { x: (i % cols) * THEORY_GAP_X, y: Math.floor(i / cols) * THEORY_GAP_Y }));

  const neighbours = new Map<number, number[]>();
  for (const e of edges) {
    neighbours.set(e.from, [...(neighbours.get(e.from) ?? []), e.to]);
    neighbours.set(e.to, [...(neighbours.get(e.to) ?? []), e.from]);
  }

  // Breadth-first outwards from the theories: each card inherits the theories of its nearer neighbours.
  const owners = new Map<number, Set<number>>(theories.map((t) => [t.id, new Set([t.id])]));
  const depth = new Map<number, number>(theories.map((t) => [t.id, 0]));
  let frontier = theories.map((t) => t.id);
  for (let d = 1; frontier.length; d++) {
    const next = new Set<number>();
    for (const id of frontier) {
      for (const n of neighbours.get(id) ?? []) {
        if (depth.has(n) && depth.get(n)! < d) continue;
        depth.set(n, d);
        owners.set(n, new Set([...(owners.get(n) ?? []), ...owners.get(id)!]));
        next.add(n);
      }
    }
    frontier = [...next];
  }

  // Group cards that share the same set of theories and fan each group out on a ring.
  const groups = new Map<string, number[]>();
  for (const c of [...cards].sort((a, b) => a.id - b.id)) {
    if (c.kind === "theory" || !owners.has(c.id)) continue;
    const key = `${[...owners.get(c.id)!].sort().join(",")}@${depth.get(c.id)}`;
    groups.set(key, [...(groups.get(key) ?? []), c.id]);
  }
  for (const [key, ids] of groups) {
    const theoryIds = key.split("@")[0].split(",").map(Number);
    const centre = {
      x: theoryIds.reduce((s, t) => s + out.get(t)!.x, 0) / theoryIds.length,
      y: theoryIds.reduce((s, t) => s + out.get(t)!.y, 0) / theoryIds.length,
    };
    const radius = theoryIds.length > 1 ? 150 : RING + RING_STEP * (Number(key.split("@")[1]) - 1);
    // Rings are wider than tall because cards are wider than they are high.
    ids.forEach((id, i) => {
      const angle = Math.PI / 2 + (2 * Math.PI * i) / ids.length + (ids.length === 1 ? Math.PI / 3 : 0);
      out.set(id, { x: centre.x + Math.cos(angle) * radius * 1.45, y: centre.y + Math.sin(angle) * radius });
    });
  }

  // Unconnected cards: a tidy row below everything else.
  const baseY = Math.max(0, ...[...out.values()].map((p) => p.y)) + 330;
  cards
    .filter((c) => !out.has(c.id))
    .sort((a, b) => (a.eventAt ?? "").localeCompare(b.eventAt ?? "") || a.id - b.id)
    .forEach((c, i) => out.set(c.id, { x: (i % 5) * LOOSE_GAP, y: baseY + Math.floor(i / 5) * 220 }));
  return out;
}
