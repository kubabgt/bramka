// Silnik symulacji układów logicznych. Bez DOM, działa też w Node (testy).

export const TYPES = {
  IN:   { in: 0, out: 1, name: 'Wejście' },
  CLK:  { in: 0, out: 1, name: 'Zegar' },
  OUT:  { in: 1, out: 0, name: 'Wyjście' },
  NOT:  { in: 1, out: 1, name: 'NOT', fn: a => !a },
  AND:  { in: 2, out: 1, name: 'AND', fn: (a, b) => a && b },
  OR:   { in: 2, out: 1, name: 'OR', fn: (a, b) => a || b },
  NAND: { in: 2, out: 1, name: 'NAND', fn: (a, b) => !(a && b) },
  NOR:  { in: 2, out: 1, name: 'NOR', fn: (a, b) => !(a || b) },
  XOR:  { in: 2, out: 1, name: 'XOR', fn: (a, b) => a !== b },
  XNOR: { in: 2, out: 1, name: 'XNOR', fn: (a, b) => a === b },
  DFF:  { in: 2, out: 2, name: 'Przerzutnik D' }, // wejścia: D, zegar; wyjścia: Q, ¬Q
  SEG:  { in: 4, out: 0, name: 'Wyświetlacz' },   // wejścia: bity 1, 2, 4, 8
};

export const isGate = t => !['IN', 'OUT', 'CLK', 'SEG'].includes(t);

export class Sim {
  /** @param prev poprzednia symulacja: przejmujemy jej stan, żeby edycja nie kasowała pamięci */
  constructor(circuit, prev = null) {
    this.nodes = circuit.nodes;
    this.byId = new Map(circuit.nodes.map(n => [n.id, n]));
    this.src = new Map(); // "id:pin" wejścia -> [id, pin] źródła
    for (const w of circuit.wires) this.src.set(w.to.join(':'), w.from);
    this.out = new Map();
    this.lastClk = new Map();
    for (const n of circuit.nodes) {
      const old = prev?.out.get(n.id);
      const init = n.type === 'DFF' ? [false, true] : Array(TYPES[n.type].out).fill(false);
      this.out.set(n.id, old ? [...old] : init);
      if (n.type === 'IN' || n.type === 'CLK') this.out.set(n.id, [!!n.on]);
      if (n.type === 'DFF') this.lastClk.set(n.id, prev?.lastClk.get(n.id));
    }
    this.stable = true;
    // Włączenie zasilania to nie zbocze: nowe przerzutniki zapamiętują zastany poziom zegara.
    this.combinational();
    for (const [id, c] of this.lastClk) if (c === undefined) this.lastClk.set(id, this.input(id, 1));
    this.settle();
  }

  input(id, pin) {
    const s = this.src.get(id + ':' + pin);
    return s ? !!this.out.get(s[0])?.[s[1]] : false;
  }

  /** Bramki liczone kolejno w miejscu, dzięki czemu zatrzaski SR się ustalają. */
  combinational() {
    const limit = this.nodes.length * 2 + 8;
    for (let i = 0; i < limit; i++) {
      let changed = false;
      for (const n of this.nodes) {
        const fn = TYPES[n.type].fn;
        if (!fn) continue;
        const v = fn(this.input(n.id, 0), this.input(n.id, 1));
        const o = this.out.get(n.id);
        if (o[0] !== v) { o[0] = v; changed = true; }
      }
      if (!changed) return true;
    }
    return false;
  }

  /** Zbocza zegara próbkują wszystkie D naraz: rejestr przesuwny nie "przecieka". */
  settle() {
    const flops = this.nodes.filter(n => n.type === 'DFF');
    for (let round = 0; round < flops.length + 8; round++) {
      if (!this.combinational()) return (this.stable = false);
      const latch = [];
      for (const f of flops) {
        const c = this.input(f.id, 1);
        if (c && !this.lastClk.get(f.id)) latch.push([f.id, this.input(f.id, 0)]);
        this.lastClk.set(f.id, c);
      }
      if (!latch.length) return (this.stable = true);
      for (const [id, d] of latch) this.out.set(id, [d, !d]);
    }
    return (this.stable = false);
  }

  set(id, v) {
    this.byId.get(id).on = !!v;
    this.out.get(id)[0] = !!v;
    return this.settle();
  }
}

export const gateCount = c => c.nodes.filter(n => isGate(n.type)).length;

/** Porównuje układ z misją. Zwraca wiersze tabeli wraz z wynikiem każdego. */
export function check(circuit, level) {
  const c = structuredClone(circuit);
  const find = (type, label) => c.nodes.find(n => n.type === type && n.label === label)?.id;
  const ins = level.in.map(l => find('IN', l));
  const outs = level.out.map(l => find('OUT', l));
  for (const n of c.nodes) if (n.type === 'IN') n.on = false;
  const sim = new Sim(c);
  const rows = rowsOf(level).map(r => {
    level.in.forEach((_, i) => sim.set(ins[i], r.in[i]));
    const got = outs.map(id => +sim.input(id, 0));
    const ok = sim.stable && r.out.every((e, i) => e === null || e === got[i]);
    return { ...r, got, ok };
  });
  return { rows, ok: rows.every(r => r.ok), gates: gateCount(circuit) };
}

export function rowsOf(level) {
  if (level.seq) return level.seq.map(([i, o]) => ({ in: i, out: o }));
  const n = level.in.length;
  return Array.from({ length: 1 << n }, (_, k) => {
    const bits = level.in.map((_, i) => (k >> (n - 1 - i)) & 1);
    return { in: bits, out: level.truth(...bits).map(Number) };
  });
}

export const stars = (level, gates) => gates <= level.par ? 3 : gates <= Math.ceil(level.par * 1.5) ? 2 : 1;

/** Startowy układ misji: same wejścia i wyjścia. */
export function blank(level) {
  const nodes = [];
  level.in.forEach((label, i) => nodes.push({ id: 'i' + i, type: 'IN', label, x: 40, y: 60 + i * 80, on: false }));
  level.out.forEach((label, i) => nodes.push({ id: 'o' + i, type: 'OUT', label, x: 620, y: 60 + i * 80 }));
  return { nodes, wires: [] };
}

export function encode(c) {
  const idx = new Map(c.nodes.map((n, i) => [n.id, i]));
  const json = JSON.stringify([
    c.nodes.map(n => [n.type, n.x, n.y, n.label ?? 0, n.on ? 1 : 0]),
    c.wires.map(w => [idx.get(w.from[0]), w.from[1], idx.get(w.to[0]), w.to[1]]),
  ]);
  return btoa(String.fromCharCode(...new TextEncoder().encode(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Dane z linku są niezaufane, więc sprawdzamy każdy element. */
export function decode(str) {
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const [ns, ws] = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0))));
  if (ns.length > 500 || ws.length > 1500) throw new Error('Układ jest za duży');
  const nodes = ns.map(([type, x, y, label, on], i) => {
    if (!Object.hasOwn(TYPES, type) || !Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Zły element');
    return { id: 'n' + i, type, x, y, on: !!on, ...(label ? { label: String(label).slice(0, 6) } : {}) };
  });
  const seen = new Set();
  const wires = ws.map(([a, ap, b, bp]) => {
    const key = b + ':' + bp;
    if (!nodes[a] || !nodes[b] || !(ap >= 0 && ap < TYPES[nodes[a].type].out) || !(bp >= 0 && bp < TYPES[nodes[b].type].in) || seen.has(key)) throw new Error('Zły przewód');
    seen.add(key);
    return { from: ['n' + a, ap], to: ['n' + b, bp] };
  });
  return { nodes, wires };
}
