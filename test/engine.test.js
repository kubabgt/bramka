import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, check, decode, encode, stars, Sim } from '../js/engine.js';
import { LEVELS } from '../js/levels.js';

// Wzorcowe rozwiązania: [typ bramki, źródła wejść...]; "wyj" to źródła wyjść.
// Źródło: iN = wejście misji, gN = bramka, gN.1 = drugie wyjście bramki.
const SOL = {
  not: { g: ['NAND i0 i0'], o: 'g0' },
  and: { g: ['NAND i0 i1', 'NAND g0 g0'], o: 'g1' },
  or: { g: ['NAND i0 i0', 'NAND i1 i1', 'NAND g0 g1'], o: 'g2' },
  xor: { g: ['NAND i0 i1', 'NAND i0 g0', 'NAND i1 g0', 'NAND g1 g2'], o: 'g3' },
  maj: { g: ['AND i0 i1', 'OR i0 i1', 'AND i2 g1', 'OR g0 g2'], o: 'g3' },
  mux: { g: ['NOT i0', 'AND i1 g0', 'AND i2 i0', 'OR g1 g2'], o: 'g3' },
  half: { g: ['AND i0 i1', 'XOR i0 i1'], o: 'g0 g1' },
  full: { g: ['XOR i0 i1', 'AND i0 i1', 'XOR g0 i2', 'AND g0 i2', 'OR g1 g3'], o: 'g4 g2' },
  dec: { g: ['NOR i0 i1', 'AND i0 i1', 'NOT i0', 'AND g2 i1', 'NOR g2 i1'], o: 'g0 g3 g4 g1' },
  cmp: { g: ['NOT i0', 'NOT i1', 'AND i0 g1', 'AND g0 i1', 'NOR g2 g3'], o: 'g2 g4 g3' },
  add2: { g: ['XOR i1 i3', 'AND i1 i3', 'XOR i0 i2', 'AND i0 i2', 'XOR g2 g1', 'AND g2 g1', 'OR g3 g5'], o: 'g6 g4 g0' },
  latch: { g: ['NOR i1 g1', 'NOR i0 g0'], o: 'g0' },
  tog: { g: ['DFF g0.1 i0'], o: 'g0' },
  cnt: { g: ['DFF g0.1 i0', 'DFF g1.1 g0.1'], o: 'g1 g0' },
};

function build(level, { g, o }) {
  const c = blank(level);
  const ref = s => { const [id, p] = s.split('.'); return [id, +(p ?? 0)]; };
  g.forEach((line, i) => {
    const [type, ...ins] = line.split(' ');
    assert.ok(level.gates.includes(type), `${level.id}: ${type} niedozwolona`);
    c.nodes.push({ id: 'g' + i, type, x: 0, y: 0 });
    ins.forEach((s, p) => c.wires.push({ from: ref(s), to: ['g' + i, p] }));
  });
  o.split(' ').forEach((s, i) => c.wires.push({ from: ref(s), to: ['o' + i, 0] }));
  return c;
}

for (const level of LEVELS) {
  test(`misja "${level.title}" ma rozwiązanie na 3 gwiazdki`, () => {
    const c = build(level, SOL[level.id]);
    const r = check(c, level);
    assert.ok(r.ok, JSON.stringify(r.rows));
    assert.equal(stars(level, r.gates), 3);
    assert.ok(!check(blank(level), level).ok, 'pusty układ nie może przechodzić');
    assert.ok(check(decode(encode(c)), level).ok, 'link zachowuje układ');
  });
}

test('rejestr przesuwny przesuwa o jeden bit na takt', () => {
  const c = { nodes: [{ id: 'd', type: 'IN', on: true }, { id: 'c', type: 'IN' }, { id: 'a', type: 'DFF' }, { id: 'b', type: 'DFF' }],
    wires: [{ from: ['d', 0], to: ['a', 0] }, { from: ['c', 0], to: ['a', 1] }, { from: ['a', 0], to: ['b', 0] }, { from: ['c', 0], to: ['b', 1] }] };
  const s = new Sim(c);
  s.set('c', 1);
  assert.deepEqual([s.out.get('a')[0], s.out.get('b')[0]], [true, false]);
  s.set('c', 0); s.set('c', 1);
  assert.equal(s.out.get('b')[0], true);
});

test('bramka NOT spięta sama ze sobą jest wykrywana jako niestabilna', () => {
  const s = new Sim({ nodes: [{ id: 'n', type: 'NOT' }], wires: [{ from: ['n', 0], to: ['n', 0] }] });
  assert.equal(s.stable, false);
});

test('uszkodzony link jest odrzucany', () => {
  assert.throws(() => decode('abc'));
  assert.throws(() => decode(btoa('[[["constructor",0,0,0,0]],[]]')));
});
