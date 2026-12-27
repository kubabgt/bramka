import { TYPES, Sim, blank, check, decode, encode, gateCount, rowsOf, stars } from './engine.js';
import { LEVELS } from './levels.js';

const $ = id => document.getElementById(id);
const board = $('board');
const GRID = 10;
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('bramka.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bramka.' + k, JSON.stringify(v)); } catch { /* tryb prywatny */ } },
};
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

let level = null;            // null = tryb swobodny
let circuit, sim, undo = [], redo = [], sel = null, result = null;
let view = { x: 0, y: 0, w: 800, h: 500 };
let drag = null, clock = null, done = store.get('done', {});

/* ---------- kształty ---------- */
const BODY = {
  AND: 'M12 0H32A20 20 0 0 1 32 40H12Z',
  OR: 'M8 0Q18 20 8 40H22Q44 38 54 20Q44 2 22 0Z',
  NOT: 'M12 2L46 20L12 38Z',
};
const SEGS = { a: '14 10 26 5', b: '40 13 5 24', c: '40 41 5 24', d: '14 65 26 5', e: '9 41 5 24', f: '9 13 5 24', g: '14 37 26 5' };
const DIG = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg', 'abcefg', 'fgedc', 'afed', 'bcdeg', 'afged', 'afge'];

function pinPos(n, side, i) {
  if (side === 'out') {
    if (n.type === 'DFF') return [80, i ? 60 : 20];
    return n.type === 'IN' || n.type === 'CLK' ? [60, 20] : [80, 20];
  }
  if (n.type === 'SEG') return [0, 10 + i * 20];
  if (n.type === 'DFF') return [0, i ? 60 : 20];
  return [0, TYPES[n.type].in === 1 ? 20 : i ? 30 : 10];
}

function shape(n, on, val = 0) {
  const t = n.type, neg = ['NAND', 'NOR', 'XNOR', 'NOT'].includes(t);
  const base = t === 'NAND' ? 'AND' : ['NOR', 'XOR', 'XNOR'].includes(t) ? 'OR' : t;
  if (t === 'IN' || t === 'CLK') return `<path class="lead" d="M40 20H60"/><rect class="body key" width="40" height="40" rx="4"/>
    <text class="val" x="20" y="20">${t === 'CLK' ? '⎍' : on ? 1 : 0}</text>${n.label ? `<text x="20" y="-12">${esc(n.label)}</text>` : ''}`;
  if (t === 'OUT') return `<path class="lead" d="M0 20H20"/><circle class="body lamp" cx="40" cy="20" r="20"/>
    <text class="val" x="40" y="20">${on ? 1 : 0}</text>${n.label ? `<text x="40" y="-12">${esc(n.label)}</text>` : ''}`;
  if (t === 'DFF') return `<path class="lead" d="M0 20H14M0 60H14M66 20H80M66 60H80"/><rect class="body" x="14" width="52" height="80" rx="2"/>
    <path class="lead" d="M14 52L24 60L14 68"/><text x="25" y="20">D</text><text x="54" y="20">Q</text><text x="52" y="60">¬Q</text>`;
  if (t === 'SEG') return `<rect class="body" x="10" y="-5" width="66" height="90" rx="4"/><g transform="translate(16 2)">${Object.entries(SEGS)
    .map(([k, r]) => { const [x, y, w, h] = r.split(' '); return `<rect class="seg${DIG[val].includes(k) ? ' hot' : ''}" x="${x}" y="${y}" width="${w}" height="${h}" rx="2"/>`; }).join('')}</g><path class="lead" d="M0 10H10M0 30H10M0 50H10M0 70H10"/>`;
  const tip = { AND: 52, OR: 54, NOT: 46 }[base], two = base !== 'NOT';
  return `<path class="lead" d="${two ? 'M0 10H13M0 30H13' : 'M0 20H12'}M${tip} 20H80"/><path class="body" d="${BODY[base]}"/>
    ${t === 'XOR' || t === 'XNOR' ? '<path class="lead" d="M2 0Q12 20 2 40"/>' : ''}${neg ? `<circle class="body" cx="${tip + 5}" cy="20" r="5"/>` : ''}`;
}

const curve = ([x1, y1], [x2, y2]) => {
  const d = Math.max(30, Math.abs(x2 - x1) / 2);
  // Sprzężenia zwrotne prowadzimy łukiem, żeby nie chowały się za bramką.
  if (x2 < x1) { const m = Math.min(y1, y2) - 50; return `M${x1} ${y1}C${x1 + 45} ${y1} ${x1 + 45} ${m} ${(x1 + x2) / 2} ${m}S${x2 - 45} ${y2} ${x2} ${y2}`; }
  return `M${x1} ${y1}C${x1 + d} ${y1} ${x2 - d} ${y2} ${x2} ${y2}`;
};
const at = (id, side, pin) => { const n = sim.byId.get(id), [x, y] = pinPos(n, side, pin); return [n.x + x, n.y + y]; };

function draw() {
  const wires = circuit.wires.map((w, i) => {
    const d = curve(at(w.from[0], 'out', w.from[1]), at(w.to[0], 'in', w.to[1]));
    const hot = sim.out.get(w.from[0])[w.from[1]];
    return `<path class="whit" data-w="${i}" d="${d}"/><path class="wire${hot ? ' hot' : ''}${sel === 'w' + i ? ' sel' : ''}" d="${d}"/>`;
  }).join('');
  const nodes = circuit.nodes.map(n => {
    const T = TYPES[n.type];
    const on = T.out ? sim.out.get(n.id)[0] : sim.input(n.id, 0);
    const val = n.type === 'SEG' ? [0, 1, 2, 3].reduce((s, i) => s + (sim.input(n.id, i) << i), 0) : 0;
    const pins = ['in', 'out'].flatMap(side => Array.from({ length: T[side] }, (_, i) => {
      const [x, y] = pinPos(n, side, i);
      const hot = side === 'out' ? sim.out.get(n.id)[i] : sim.input(n.id, i);
      return `<circle class="hit" data-pin="${n.id}:${side}:${i}" cx="${x}" cy="${y}" r="${side === 'in' && T.in > 1 ? 10 : 14}"/><circle class="pin${hot ? ' hot' : ''}" cx="${x}" cy="${y}" r="4.5" pointer-events="none"/>`;
    })).join('');
    return `<g class="node${sel === n.id ? ' sel' : ''}${on ? ' on' : ''}" data-n="${n.id}" transform="translate(${n.x} ${n.y})"><rect width="70" height="${TYPES[n.type].in > 2 || n.type === 'DFF' ? 80 : 40}" fill="transparent"/>${shape(n, on, val)}${pins}</g>`;
  }).join('');
  const draft = drag?.kind === 'wire' ? `<path class="wire draft" d="${drag.side === 'out' ? curve(drag.from, drag.p) : curve(drag.p, drag.from)}"/>` : '';
  board.innerHTML = `<defs><pattern id="g" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#dfe7dd"/></pattern></defs>
    <rect x="${view.x}" y="${view.y}" width="${view.w}" height="${view.h}" fill="url(#g)"/>${wires}${nodes}${draft}`;
  board.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
  $('del').disabled = !sel || (level && ['IN', 'OUT'].includes(sim.byId.get(sel)?.type));
  $('status').textContent = sim.stable ? '' : 'Układ się nie ustala: sygnał krąży w pętli.';
}

/* ---------- zmiany układu ---------- */
const key = () => 'c.' + (level?.id ?? 'free');
function commit(fn) {
  undo.push(JSON.stringify(circuit)); if (undo.length > 100) undo.shift();
  redo = []; fn(); changed();
}
function changed() {
  result = null; sim = new Sim(circuit, sim); store.set(key(), circuit); runClock(); draw(); panel();
}
function travel(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(circuit)); circuit = JSON.parse(from.pop()); sel = null; changed();
}
function remove() {
  if ($('del').disabled) return;
  commit(() => {
    if (/^w\d+$/.test(sel)) circuit.wires.splice(+sel.slice(1), 1);
    else {
      circuit.nodes = circuit.nodes.filter(n => n.id !== sel);
      circuit.wires = circuit.wires.filter(w => w.from[0] !== sel && w.to[0] !== sel);
    }
    sel = null;
  });
}
const snap = v => Math.round(v / GRID) * GRID;
function add(type, x, y) {
  let id; do id = 'e' + Math.random().toString(36).slice(2, 8); while (sim.byId.has(id));
  if (x === undefined) {
    x = view.x + view.w / 2 - 40; y = view.y + view.h / 2 - 20;
    while (circuit.nodes.some(n => Math.abs(n.x - snap(x)) < 60 && Math.abs(n.y - snap(y)) < 50)) y += 60;
  }
  commit(() => { circuit.nodes.push({ id, type, x: snap(x), y: snap(y) }); sel = id; });
}
function connect(a, b) {
  const [out, inn] = a.side === 'out' ? [a, b] : [b, a];
  if (out.side !== 'out' || inn.side !== 'in') return;
  commit(() => {
    circuit.wires = circuit.wires.filter(w => !(w.to[0] === inn.id && w.to[1] === inn.pin));
    circuit.wires.push({ from: [out.id, out.pin], to: [inn.id, inn.pin] });
  });
}
function runClock() {
  const has = circuit.nodes.some(n => n.type === 'CLK');
  if (has && !clock) clock = setInterval(() => {
    if (document.hidden || drag) return;
    for (const n of circuit.nodes) if (n.type === 'CLK') sim.set(n.id, !n.on);
    draw();
  }, 500);
  if (!has) { clearInterval(clock); clock = null; }
}

/* ---------- mysz i dotyk ---------- */
const point = e => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(board.getScreenCTM().inverse()); return [p.x, p.y]; };
const pinAt = e => { const d = document.elementFromPoint(e.clientX, e.clientY)?.dataset?.pin; if (!d) return null; const [id, side, pin] = d.split(':'); return { id, side, pin: +pin }; };
const fingers = new Map();
let armed = null; // pin wybrany dotknięciem

board.addEventListener('pointerdown', e => {
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  board.setPointerCapture(e.pointerId);
  const p = point(e), pin = pinAt(e);
  if (fingers.size === 2) { drag = { kind: 'pinch' }; return; }
  if (pin) {
    if (armed && armed.side !== pin.side) { connect(armed, pin); armed = null; return; }
    drag = { kind: 'wire', ...pin, from: at(pin.id, pin.side, pin.pin), p, start: [e.clientX, e.clientY] };
  } else if (e.target.closest('[data-n]')) {
    const n = sim.byId.get(e.target.closest('[data-n]').dataset.n);
    sel = n.id; drag = { kind: 'node', n, dx: p[0] - n.x, dy: p[1] - n.y, before: JSON.stringify(circuit), moved: false };
  } else if (e.target.dataset.w) sel = 'w' + e.target.dataset.w;
  else { sel = null; drag = { kind: 'pan', cx: e.clientX, cy: e.clientY, x: view.x, y: view.y }; }
  armed = null; draw();
});
board.addEventListener('pointermove', e => {
  if (!fingers.has(e.pointerId)) return;
  const old = new Map(fingers); fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (!drag) return;
  if (drag.kind === 'pinch' && fingers.size === 2) {
    const dist = m => { const [a, b] = [...m.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
    const [a, b] = [...fingers.values()];
    zoom(dist(old) / dist(fingers), { clientX: (a[0] + b[0]) / 2, clientY: (a[1] + b[1]) / 2 }); return;
  }
  const p = point(e);
  if (drag.kind === 'node') {
    const x = snap(p[0] - drag.dx), y = snap(p[1] - drag.dy);
    if (x === drag.n.x && y === drag.n.y) return;
    drag.n.x = x; drag.n.y = y; drag.moved = true;
  } else if (drag.kind === 'wire') drag.p = p;
  else if (drag.kind === 'pan') {
    const k = view.w / board.clientWidth;
    view.x = drag.x - (e.clientX - drag.cx) * k; view.y = drag.y - (e.clientY - drag.cy) * k;
  }
  draw();
});
function up(e) {
  fingers.delete(e.pointerId);
  const d = drag; drag = null;
  if (!d) return;
  if (d.kind === 'node') {
    if (d.moved) { undo.push(d.before); redo = []; store.set(key(), circuit); }
    else if (d.n.type === 'IN' && e.type === 'pointerup') { sim.set(d.n.id, !d.n.on); store.set(key(), circuit); panel(); }
  }
  if (d.kind === 'wire' && e.type === 'pointerup') {
    const pin = pinAt(e);
    if (pin && pin.side !== d.side) return connect(d, pin);
    if (Math.hypot(e.clientX - d.start[0], e.clientY - d.start[1]) < 8) {
      armed = d; draw(); $('status').textContent = 'Teraz wskaż drugi koniec przewodu.'; return;
    }
  }
  draw();
}
board.addEventListener('pointerup', up);
board.addEventListener('pointercancel', up);

function zoom(f, e) {
  const [x, y] = point(e), w = Math.min(4000, Math.max(300, view.w * f)); f = w / view.w;
  view = { x: x - (x - view.x) * f, y: y - (y - view.y) * f, w, h: view.h * f }; draw();
}
board.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12, e); }, { passive: false });

function fit() {
  const r = board.clientWidth / board.clientHeight || 1.5;
  const xs = circuit.nodes.map(n => n.x), ys = circuit.nodes.map(n => n.y);
  const x0 = Math.min(0, ...xs) - 40, y0 = Math.min(0, ...ys) - 30, x1 = Math.max(720, ...xs.map(x => x + 120)), y1 = Math.max(300, ...ys.map(y => y + 110));
  const w = Math.max(x1 - x0, (y1 - y0) * r), h = w / r;
  view = { x: (x0 + x1 - w) / 2, y: (y0 + y1 - h) / 2, w, h }; draw();
}
new ResizeObserver(fit).observe(board);

/* ---------- panele ---------- */
function palette() {
  const list = level ? level.gates : ['IN', 'CLK', 'OUT', 'SEG', 'NOT', 'AND', 'OR', 'NAND', 'NOR', 'XOR', 'XNOR', 'DFF'];
  $('palette').innerHTML = list.map(t => `<button data-t="${t}" title="Kliknij albo przeciągnij na planszę"><svg viewBox="0 0 80 ${t === 'DFF' || t === 'SEG' ? 80 : 40}" aria-hidden="true">${shape({ type: t }, false)}</svg>${TYPES[t].name}</button>`).join('');
}
$('palette').addEventListener('click', e => { const b = e.target.closest('button'); if (b) add(b.dataset.t); });
$('palette').addEventListener('pointerdown', e => {
  const b = e.target.closest('button'); if (!b || e.pointerType === 'touch') return;
  addEventListener('pointerup', u => {
    const r = board.getBoundingClientRect();
    if (u.clientX > r.left && u.clientX < r.right && u.clientY > r.top && u.clientY < r.bottom) { const [x, y] = point(u); add(b.dataset.t, x - 40, y - 20); }
  }, { once: true });
});

function nav() {
  $('missions').innerHTML = LEVELS.map((l, i) => `<button data-l="${i}" aria-current="${level === l}"><span class="no">${i + 1}</span>${l.title}<span class="st" ${done[l.id] ? `aria-label="gwiazdki: ${done[l.id]} z 3"` : ''}>${'★'.repeat(done[l.id] ?? 0)}</span></button>`).join('')
    + `<hr><button data-l="-1" aria-current="${!level}"><span class="no">∞</span>Tryb swobodny</button>`;
}
$('missions').addEventListener('click', e => { const b = e.target.closest('button'); if (b) open(+b.dataset.l); });

function panel() {
  if (!level) {
    $('panel').innerHTML = `<h2>Tryb swobodny</h2><p>Wszystkie elementy, bez celu. Dodaj zegar i przerzutniki, żeby zbudować licznik, a wynik pokaż na wyświetlaczu.</p>
      <ul><li>Przewód: przeciągnij od nóżki do nóżki.</li><li>Kliknięcie wejścia zmienia je między 0 i 1.</li><li>Kółko myszy przybliża, a przeciąganie tła przesuwa widok.</li><li><kbd>Delete</kbd> usuwa zaznaczenie.</li></ul>
      <p>Bramki w układzie: ${gateCount(circuit)}</p><button class="main" id="demo">Wczytaj przykład: licznik 0–F</button>`;
    $('demo').onclick = () => commit(() => { circuit = demo(); sel = null; queueMicrotask(fit); });
    return;
  }
  const rows = result?.rows ?? rowsOf(level), now = level.in.map((_, i) => +!!sim.byId.get('i' + i)?.on).join();
  const i = LEVELS.indexOf(level), n = gateCount(circuit);
  const st = result?.ok && stars(level, result.gates);
  $('panel').innerHTML = `<h2>${level.title}</h2><p>${level.text}</p><details><summary>Podpowiedź</summary><p>${level.hint}</p></details>
    <table><thead><tr>${level.in.map(x => `<th>${x}</th>`).join('')}${level.out.map((x, k) => `<th class="${k ? '' : 'div'}">${esc(x)}</th>`).join('')}${result ? '<th class="div">jest</th>' : ''}</tr></thead><tbody>
    ${rows.map(r => `<tr class="${result ? (r.ok ? 'ok' : 'bad') : ''}${!level.seq && r.in.join() === now ? ' now' : ''}">${r.in.map(v => `<td>${v}</td>`).join('')}${r.out.map((v, k) => `<td class="${k ? '' : 'div'}">${v}</td>`).join('')}${result ? `<td class="div got">${r.got.join(' ')} ${r.ok ? '✓' : '✗'}</td>` : ''}</tr>`).join('')}</tbody></table>
    ${result ? `<div class="res${result.ok ? ' win' : ''}" role="status"><b>${result.ok ? `Działa! ${'★'.repeat(st)}${'☆'.repeat(3 - st)}` : `Zgadza się ${rows.filter(r => r.ok).length} z ${rows.length} wierszy`}</b>
      ${result.ok ? (st < 3 ? `Użyte bramki: ${result.gates}. Na trzy gwiazdki: ${level.par}.` : 'Zadanie zrobione w limicie bramek.') : 'Porównaj kolumnę „jest” z oczekiwanymi wyjściami.'}
      ${result.ok ? `<br><button class="main" id="next">${LEVELS[i + 1] ? 'Następna misja' : 'Do trybu swobodnego'}</button>` : ''}</div>` : ''}
    <p>Bramki: ${n}, na trzy gwiazdki: ${level.par}</p><button class="main" id="check">Sprawdź układ</button>`;
  $('check').onclick = () => {
    result = check(circuit, level);
    if (result.ok) { done[level.id] = Math.max(done[level.id] ?? 0, stars(level, result.gates)); store.set('done', done); nav(); }
    panel(); $('panel').querySelector('.res').scrollIntoView({ block: 'nearest' });
  };
  if ($('next')) $('next').onclick = () => open(LEVELS[i + 1] ? i + 1 : -1);
}

function demo() {
  const nodes = [{ id: 'clk', type: 'CLK', x: 20, y: 160, on: false }], wires = [];
  for (let i = 0; i < 4; i++) {
    nodes.push({ id: 'f' + i, type: 'DFF', x: 140 + i * 150, y: 120 });
    wires.push({ from: ['f' + i, 1], to: ['f' + i, 0] }, { from: i ? ['f' + (i - 1), 1] : ['clk', 0], to: ['f' + i, 1] }, { from: ['f' + i, 0], to: ['seg', i] });
  }
  nodes.push({ id: 'seg', type: 'SEG', x: 760, y: 240 });
  return { nodes, wires };
}

function open(i, given) {
  level = LEVELS[i] ?? null; undo = []; redo = []; sel = null; result = null; sim = null; armed = null;
  circuit = given ?? store.get(key(), null) ?? (level ? blank(level) : demo());
  store.set('last', i); $('missions').classList.remove('open'); $('menuBtn').setAttribute('aria-expanded', false);
  sim = new Sim(circuit); runClock(); palette(); nav(); panel(); fit();
}

$('undo').onclick = () => travel(undo, redo);
$('redo').onclick = () => travel(redo, undo);
$('del').onclick = remove;
$('fit').onclick = fit;
$('clear').onclick = () => commit(() => { circuit = level ? blank(level) : { nodes: [], wires: [] }; sel = null; });
$('menuBtn').onclick = () => $('menuBtn').setAttribute('aria-expanded', $('missions').classList.toggle('open'));
$('share').onclick = async () => {
  const url = `${location.origin}${location.pathname}#c=${encode(circuit)}`;
  try { await navigator.clipboard.writeText(url); $('share').textContent = 'Skopiowano'; }
  catch { prompt('Skopiuj link do układu:', url); }
  setTimeout(() => ($('share').textContent = 'Kopiuj link'), 1800);
};
addEventListener('keydown', e => {
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (k === 'delete' || k === 'backspace') { e.preventDefault(); remove(); }
  else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); travel(redo, undo); }
  else if (mod && k === 'z') { e.preventDefault(); travel(undo, redo); }
  else if (k === 'escape') { armed = null; sel = null; draw(); }
});

let shared = null;
if (location.hash.startsWith('#c=')) {
  try { shared = decode(location.hash.slice(3)); } catch { queueMicrotask(() => ($('status').textContent = 'Ten link do układu jest uszkodzony.')); }
  history.replaceState(null, '', location.pathname);
}
shared ? open(-1, shared) : open(store.get('last', 0));
