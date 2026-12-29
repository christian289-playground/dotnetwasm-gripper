import { boot, ready, fail, model, part, solid, generate } from './lab.js';
import { objects } from './objects.js';
import { soup } from './soup.js';
import { Stage } from './stage.js';
import * as shapes from './shapes.js';

const $ = id => document.getElementById(id);
const CHANNELS = 16, FAR = 0.2;
const DEFAULTS = { length: 90, gap: 88, curve: 22, friction: 0.7, thick: 10, force: 20 };
const FIELDS = [
  ['length', '손가락 길이', 50, 150, 5, 'mm'], ['gap', '최대 간격', 40, 140, 2, 'mm'],
  ['curve', '패드 곡률', 0, 48, 2, '/m'], ['friction', '패드 마찰계수', 0.2, 1.2, 0.05, ''],
  ['thick', '손가락 두께', 6, 16, 1, 'mm'], ['force', '쥐는 힘', 5, 60, 1, 'N']
];
const PHASES = ['접근', '쥐기', '들기', '이동', '내리기', '놓기', '확인'];
const VERDICTS = ['성공', '벌림 부족', '닿지 않음', '찌그러짐', '떨어뜨림', '위치 벗어남', '넘어짐'];
const SUMMARY = ['code', 'phase', 'time', 'slip', 'tilt', 'peak', 'crush', 'area', 'hold', 'need', 'use', 'mass',
  'acceleration', 'dx', 'dz', 'yaw', 'comY', 'comZ', 'blocked', 'miss', 'rows', 'columns'];
const still = matchMedia('(prefers-reduced-motion: reduce)');
const design = { ...DEFAULTS };
const inputs = {}, items = [], slots = [];
let lab, stage, jaw, current = 0, tool, run = null, clock = 0, playing = false, speed = 1, finished = null;
let round = 0, busy = false, skip = false, tries = 0, records = load();

function load() {
  try { return JSON.parse(localStorage.getItem('gripper-designs')) ?? []; } catch { return []; }
}

const describe = { curve: v => v ? `${v}/m · R${Math.round(1000 / v)}` : '평면', friction: v => v.toFixed(2) };

// ── design ────────────────────────────────────────────────────────────────
const memo = {};
async function shape(name, code) {
  if (memo[name]?.code !== code) memo[name] = { code, ...await solid(code) };
  return memo[name];
}

async function rebuild() {
  const [finger, pad, palm] = [await shape('finger', shapes.finger(design)), await shape('pad', shapes.pad(design)), await shape('palm', shapes.palm(design))];
  const [grams, fingers, pads, frame, flex, low, high, padThickness] = lab.SetGripper(finger.stl, pad.stl, palm.stl, design.gap, design.friction, design.force);
  tool = { grams, flex, low, high, open: (design.gap / 2 + padThickness) / 1000 };
  stage.tool({ finger: finger.scene.clone(), pad: pad.scene.clone(), palm: palm.scene.clone(), jaw }, { length: design.length / 1000, open: tool.open });
  $('grams').textContent = `${grams.toFixed(0)} g`;
  $('grams').title = `손가락 ${fingers.toFixed(0)} g · 패드 ${pads.toFixed(0)} g · 틀 ${frame.toFixed(0)} g`;
  $('range').textContent = `${low.toFixed(0)}–${high.toFixed(0)} mm`;
  $('flex').textContent = `${flex.toFixed(1)} mm`;
}

let building = null, stale = false;
function changed() {
  for (const [key, , , , , unit] of FIELDS) {
    inputs[key].value = design[key];
    const text = describe[key]?.(design[key]) ?? `${design[key]} ${unit}`;
    inputs[key].nextElementSibling.textContent = text;
    inputs[key].setAttribute('aria-valuetext', text);
  }
  stale = true;
  building ??= (async () => {
    try {
      while (stale) { stale = false; await rebuild(); }
      rest();
    } catch (error) { fail(error); } finally { building = null; }
  })();
  return building;
}

/** Object at the start, open hand above it: the fit is visible before a trial. */
function rest() {
  const item = items[current];
  run = finished = null;
  playing = false;
  clock = 0;
  stage.path(new Float32Array(0), []);
  stage.pose({ handY: item.size.y + 0.012, handZ: FAR, close: 0, bend: 0, x: 0, y: item.standing, z: FAR, tilt: item.rest, yaw: 0, comY: item.comY, comZ: item.comZ });
  $('verdict').hidden = true;
  hud();
}

function choose(index) {
  if (current !== index || !stage.yaw.children.length) stage.show(items[index].root);
  current = index;
  const { name, mass, size, friction, assumed, note, grip } = items[index];
  $('item-name').textContent = name;
  $('item-data').textContent = `${(mass * 1000).toFixed(0)} g · ${grip ?? `폭 ${(size.x * 1000).toFixed(0)} mm`} · μ ${friction}${assumed ? ' 가정' : ''}`;
  $('item-note').textContent = note;
  [...$('items').children].forEach((b, i) => b.setAttribute('aria-pressed', i === index));
}

// ── trials ────────────────────────────────────────────────────────────────
function attempt(item, seed) {
  const values = lab.Try(item, seed), meta = Object.fromEntries(SUMMARY.map((key, i) => [key, values[i]]));
  return { item, seed, ...meta };
}

/** Recomputes a trial (it is deterministic) and loads its recording. */
function open(item, seed) {
  const meta = attempt(item, seed), bytes = lab.Frames();
  const frames = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const count = frames.length / CHANNELS;
  choose(item);
  run = { ...meta, frames, count, patches: lab.Patches(), end: frames[(count - 1) * CHANNELS] };
  const points = new Float32Array(count * 3), uses = [];
  for (let i = 0; i < count; i++) {
    points.set([frames[i * CHANNELS + 6], frames[i * CHANNELS + 7], frames[i * CHANNELS + 8]], i * 3);
    uses.push(frames[i * CHANNELS + 13] ? 1 : frames[i * CHANNELS + 10]);
  }
  stage.path(points, uses);
  clock = 0;
  return run;
}

function explain(r) {
  const at = PHASES[r.phase];
  switch (r.code) {
    case 0: return `미끄럼 ${r.slip.toFixed(1)} mm · 마찰 한계의 ${(r.use * 100).toFixed(0)}% 사용${r.slip > 3 ? '. 놓칠 뻔했습니다.' : ''}`;
    case 1: return `손가락이 높이 ${r.blocked.toFixed(0)} mm에서 물체에 걸렸습니다. 간격을 넓히세요.`;
    case 2: return `끝까지 닫아도 사이가 ${tool.low.toFixed(0)} mm 남습니다. 간격을 줄이세요.`;
    case 3: return `압력 ${r.peak.toFixed(0)} kPa가 한계 ${r.crush.toFixed(0)} kPa를 넘었습니다. 힘을 줄이거나 곡률을 맞추세요.`;
    case 4: return r.phase === 1 || r.use === 0 ? '패드가 물체를 붙잡지 못하고 빠졌습니다.' : `${at} 중 필요한 힘이 마찰 한계의 ${r.use >= 3 ? '300% 이상' : (r.use * 100).toFixed(0) + '%'}에 이르러 빠졌습니다.`;
    case 5: return `목표에서 ${r.miss.toFixed(0)} mm 벗어났습니다.`;
    default: return '기울어진 채 놓여 넘어졌습니다.';
  }
}

function verdict() {
  const box = $('verdict');
  box.hidden = false;
  box.classList.toggle('fail', run.code !== 0);
  box.children[0].textContent = VERDICTS[run.code];
  box.children[1].textContent = explain(run);
}

/** Resolves when the recording reaches its end or is replaced. */
function play(rate = 1) {
  finished?.();
  speed = rate;
  $('verdict').hidden = true;
  if (still.matches) { clock = run.end; frame(); verdict(); return Promise.resolve(); }
  if (clock >= run.end) clock = 0;
  playing = true;
  last = performance.now();
  requestAnimationFrame(tick);
  hud();
  return new Promise(done => { finished = done; });
}

let last = 0;
function tick(now) {
  if (!playing || !run) return;
  // A slow renderer drops frames, never time.
  stage.pace(now - last);
  clock = Math.min(run.end, clock + Math.max(0, now - last) / 1000 * speed);
  last = now;
  frame();
  if (clock >= run.end || skip) {
    clock = run.end;
    playing = false;
    frame();
    verdict();
    finished?.();
    finished = null;
  } else requestAnimationFrame(tick);
}

function frame() {
  const { frames, count } = run, at = Math.min(count - 1, clock / run.end * (count - 1));
  const i = Math.floor(at), j = Math.min(count - 1, i + 1), mix = at - i;
  const v = k => frames[i * CHANNELS + k] * (1 - mix) + frames[j * CHANNELS + k] * mix;
  const phase = frames[i * CHANNELS + 1], crushed = run.code === 3 && phase === 1 && v(5) >= design.force * 0.98;
  stage.trail.geometry.instanceCount = i;
  stage.pose({ handY: v(2), handZ: v(3), close: v(4), bend: v(5) / design.force * tool.flex / 1000, x: v(6), y: v(7), z: v(8), tilt: v(9), yaw: run.yaw, comY: run.comY, comZ: run.comZ, squash: crushed ? 0.86 : 1 });
  hud(i);
}

// ── readouts ──────────────────────────────────────────────────────────────
function hud(i) {
  $('play').textContent = playing ? '❚❚' : '▶';
  $('play').setAttribute('aria-label', playing ? '멈춤' : '재생');
  $('scrub').disabled = !run;
  $('scrub').value = run ? clock / run.end : 0;
  const at = k => run && i !== undefined ? run.frames[i * CHANNELS + k] : 0;
  const lost = at(13) > 0, use = at(10);
  $('phase').textContent = !run ? '대기' : lost ? '놓침' : PHASES[at(1)];
  $('use').textContent = lost ? '100%↑' : use > 0 ? `${(use * 100).toFixed(0)}%` : '–';
  $('use').style.color = lost || use >= 1 ? 'var(--bad)' : use > 0 ? 'var(--good)' : '';
  const patch = run && i !== undefined ? at(11) : -1;
  $('pressure-now').textContent = patch >= 0 ? `${at(14).toFixed(0)} kPa` : '–';
  pads(patch);
  chart();
}

function pads(patch) {
  for (const [side, id] of [[1, 'pad-left'], [0, 'pad-right']]) {
    const canvas = $(id), rows = run?.rows ?? 30, columns = run?.columns ?? 13;
    if (canvas.width !== columns || canvas.height !== rows) { canvas.width = columns; canvas.height = rows; }
    const pen = canvas.getContext('2d'), image = pen.createImageData(columns, rows);
    if (patch >= 0) for (let j = 0; j < rows; j++) for (let k = 0; k < columns; k++) {
      const p = run.patches[(patch * 2 + side) * rows * columns + j * columns + k] / 255;
      if (!p) continue;
      const s = Math.sqrt(p);
      image.data.set([90 + 165 * Math.min(1, s * 1.3), 60 + 190 * s * s, 215 - 120 * s, 255], ((rows - 1 - j) * columns + k) * 4);
    }
    pen.putImageData(image, 0, 0);
  }
}

let backdrop = null;
function chart() {
  const canvas = $('load'), ratio = Math.min(devicePixelRatio, 2), w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w) return;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  if (backdrop?.run !== run || backdrop.w !== w) {
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    plot(pen, w, h);
    backdrop = { run, w, image: pen.getImageData(0, 0, canvas.width, canvas.height) };
  } else pen.putImageData(backdrop.image, 0, 0);
  if (!run) return;
  pen.fillStyle = '#fff';
  pen.fillRect(clock / run.end * (w - 2), 0, 2, h);
}

function plot(pen, w, h) {
  const top = 6, base = h - 17, y = use => base - Math.min(1.5, use) / 1.5 * (base - top);
  pen.font = '11px system-ui, sans-serif';
  if (run) {
    const { frames, count } = run;
    for (let i = 0, from = 0; i <= count; i++) {
      if (i < count && frames[i * CHANNELS + 1] === frames[from * CHANNELS + 1]) continue;
      const phase = frames[from * CHANNELS + 1], x0 = from / count * w, x1 = i / count * w;
      pen.fillStyle = phase % 2 ? '#20222c' : '#282b37';
      pen.fillRect(x0, 0, x1 - x0, h);
      pen.fillStyle = '#a3a8bb';
      if (x1 - x0 > 26) pen.fillText(PHASES[phase], x0 + 5, h - 5);
      from = i;
    }
    pen.beginPath();
    for (let i = 0; i < count; i++) {
      const x = i / (count - 1) * w, use = frames[i * CHANNELS + 13] ? 0 : frames[i * CHANNELS + 10];
      i ? pen.lineTo(x, y(use)) : pen.moveTo(x, y(use));
    }
    pen.strokeStyle = run.code && run.code !== 5 ? '#ff8f89' : '#63dfba';
    pen.lineWidth = 2;
    pen.stroke();
  } else {
    pen.fillStyle = '#20222c';
    pen.fillRect(0, 0, w, h);
  }
  pen.setLineDash([5, 4]);
  pen.lineWidth = 1;
  pen.strokeStyle = '#ff8f89';
  pen.beginPath();
  pen.moveTo(0, y(1));
  pen.lineTo(w, y(1));
  pen.stroke();
  pen.setLineDash([]);
  pen.fillStyle = '#ffb0ab';
  pen.fillText(w > 420 ? '마찰 한계 100% · 이 선을 넘으면 미끄러집니다' : '마찰 한계 100%', 6, y(1) - 4);
}

// ── contest ───────────────────────────────────────────────────────────────
function deal(number) {
  round = number;
  slots.length = 0;
  slots.push(...[...lab.Draw(round, 5)].map(item => ({ item, runs: [] })));
  $('round').textContent = `문제 ${round}`;
  $('score').hidden = true;
  list();
}

function list(active = -1) {
  $('slots').replaceChildren(...slots.map(({ item, runs }, n) => {
    const li = document.createElement('li'), won = runs.filter(r => r.code === 0).length;
    li.className = n === active ? 'running' : '';
    const image = new Image();
    image.src = items[item].portrait;
    image.alt = '';
    const head = document.createElement('div'), title = document.createElement('h3'), sub = document.createElement('span');
    title.textContent = items[item].name;
    sub.textContent = runs.length ? `${won}/${runs.length} 성공` : `${(items[item].mass * 1000).toFixed(0)} g`;
    head.append(title, sub);
    const strip = document.createElement('div');
    strip.className = 'runs';
    strip.append(...runs.map((r, k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = r.code ? 'fail' : '';
      b.textContent = r.code ? '✕' : '✓';
      b.disabled = busy;
      b.title = `질량 ${r.mass.toFixed(0)} g · 위치 오차 ${r.dz.toFixed(1)} mm · 각도 ${(r.yaw * 57.3).toFixed(1)}° · 가속 ${r.acceleration.toFixed(1)} m/s²`;
      b.setAttribute('aria-label', `${items[item].name} ${k + 1}회 ${VERDICTS[r.code]} 다시 보기`);
      b.onclick = () => { open(item, r.seed); $('scene').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth', block: 'center' }); play(); };
      return b;
    }));
    li.append(image, head, strip);
    const failed = runs.find(r => r.code);
    if (failed) {
      const p = document.createElement('p');
      p.textContent = `${VERDICTS[failed.code]}: ${failed.why}`;
      li.append(p);
    }
    return li;
  }));
}

function lock(on) {
  busy = on;
  $('controls').disabled = on;
  for (const id of ['try', 'reset', 'new-round', 'contest', 'repeats']) $(id).disabled = on;
  for (const b of document.querySelectorAll('#items button, #records button, #clear')) b.disabled = on;
  $('skip').hidden = !on;
}

const breathe = () => new Promise(done => setTimeout(done));

async function contest() {
  await building;
  const repeats = +$('repeats').value;
  skip = false;
  lock(true);
  try {
    for (const slot of slots) slot.runs = [];
    $('score').hidden = true;
    for (const [n, slot] of slots.entries()) {
      for (let k = 0; k < repeats; k++) {
        const r = attempt(slot.item, lab.Seed(round, n, k));
        slot.runs.push({ ...r, why: explain(r) });
        list(n);
        await breathe();
      }
      const shown = slot.runs.find(r => r.code) ?? slot.runs[0];
      if (!skip || n === slots.length - 1) { open(slot.item, shown.seed); await play(2.5); }
    }
    settle(repeats);
  } catch (error) { fail(error); } finally {
    skip = false;
    lock(false);
    list();
  }
}

function settle(repeats) {
  const all = slots.flatMap(s => s.runs), won = all.filter(r => r.code === 0).length;
  const [win, light] = lab.Score(won, all.length, tool.grams), box = $('score');
  box.hidden = false;
  box.children[0].innerHTML = `${win + light}<small> / 1000점</small>`;
  box.children[1].children[0].style.width = `${win / 10}%`;
  box.children[1].children[1].style.width = `${light / 10}%`;
  box.children[2].textContent = `성공 ${won}/${all.length}회 ${win}점 + 재료 ${tool.grams.toFixed(0)} g ${light}점`;
  records.push({ id: (records.at(-1)?.id ?? 0) + 1, round, repeats, design: { ...design }, grams: tool.grams, won, total: all.length, score: win + light });
  records = records.slice(-12);
  save();
}

function save() {
  try { localStorage.setItem('gripper-designs', JSON.stringify(records)); } catch { /* private mode: the table still works for this visit */ }
  compare();
}

function compare() {
  $('empty').hidden = records.length > 0;
  $('clear').hidden = !records.length;
  document.querySelector('.table').hidden = !records.length;
  const best = Math.max(...records.map(r => r.score));
  $('records').replaceChildren(...records.toSorted((a, b) => b.score - a.score || a.grams - b.grams).map(r => {
    const tr = document.createElement('tr'), d = r.design;
    tr.className = r.score === best ? 'best' : '';
    for (const text of [`설계 ${r.id}`, `${r.round}`, d.length, d.gap, d.curve, d.friction.toFixed(2), d.thick, `${d.force} N`, `${r.grams.toFixed(0)} g`, `${r.won}/${r.total}`, r.score])
      tr.insertCell().textContent = text;
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = '다시 도전';
    b.disabled = busy;
    b.setAttribute('aria-label', `설계 ${r.id}와 문제 ${r.round} 불러오기`);
    b.onclick = async () => {
      Object.assign(design, d);
      $('repeats').value = r.repeats;
      deal(r.round);
      await changed();
      document.querySelector('.bench').scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth' });
    };
    tr.insertCell().append(b);
    return tr;
  }));
}

// ── wiring ────────────────────────────────────────────────────────────────
function wire() {
  for (const [key, label, min, max, step, unit] of FIELDS) {
    const row = document.createElement('label'), output = document.createElement('output');
    const input = inputs[key] = Object.assign(document.createElement('input'), { type: 'range', id: key, min, max, step });
    row.append(label, input, output);
    input.before(output);
    input.after(output);
    output.style.gridArea = '1 / 2';
    input.oninput = () => { design[key] = +input.value; changed(); };
    $('controls').append(row);
  }
  $('reset').onclick = () => { Object.assign(design, DEFAULTS); changed(); };
  $('try').onclick = async () => { await building; open(current, 1000 + tries++); play(); };
  $('play').onclick = async () => {
    if (playing) { playing = false; finished?.(); finished = null; return hud(Math.floor(clock / run.end * (run.count - 1))); }
    if (!run) { await building; open(current, 1000 + tries++); }
    play();
  };
  $('scrub').oninput = event => {
    playing = false;
    clock = event.target.value * run.end;
    frame();
    clock >= run.end ? verdict() : $('verdict').hidden = true;
  };
  $('scene').onkeydown = event => {
    if (event.key === ' ') { event.preventDefault(); if (!busy) $('play').click(); }
    if (run && !busy && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      playing = false;
      clock = Math.min(run.end, Math.max(0, clock + (event.key === 'ArrowLeft' ? -0.05 : 0.05)));
      frame();
    }
  };
  for (const [id, close] of [['view-wide', false], ['view-close', true]]) $(id).onclick = () => {
    stage.view(close);
    $('view-wide').setAttribute('aria-pressed', !close);
    $('view-close').setAttribute('aria-pressed', close);
  };
  $('stl').onclick = () => {
    const { bytes } = generate(`${shapes.finger(design)}\n${shapes.pad(design)}\ngrip = finger | add(pad | move(-0.1, 0, 0))`, 'stl');
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([bytes], { type: 'model/stl' })), download: `gripper-finger-${design.length}mm.stl` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  $('new-round').onclick = () => deal(1 + crypto.getRandomValues(new Uint16Array(1))[0] % 9999);
  $('contest').onclick = contest;
  $('skip').onclick = () => { skip = true; };
  $('clear').onclick = () => { records = []; save(); };
  addEventListener('resize', chart);
}

try {
  const { exports } = await boot();
  lab = exports.Lab;
  stage = new Stage($('scene'));
  const loaded = await Promise.all(objects.map(o => model(o.model)));
  for (const [i, o] of objects.entries()) {
    const { root, tris, size } = soup(loaded[i], o.turn);
    const [, tilt, comY, comZ, standing] = lab.AddItem(new Uint8Array(tris.buffer), o.mass, o.friction, o.crush);
    Stage.lit(root);
    items.push({ ...o, root, size, rest: tilt, comY, comZ, standing, portrait: stage.portrait(root) });
    const button = document.createElement('button'), image = new Image();
    button.type = 'button';
    image.src = items[i].portrait;
    image.alt = '';
    button.append(image, o.name);
    button.onclick = () => { choose(i); rest(); };
    $('items').append(button);
  }
  const names = ['table', 'beam', 'carriage', 'mast', 'motor', 'collar'];
  stage.fixed(Object.fromEntries(await Promise.all(names.map(async n => [n, await part(shapes[n])]))));
  jaw = await part(shapes.jaw);
  wire();
  choose(0);
  await changed();
  stage.resize();
  deal(1 + crypto.getRandomValues(new Uint16Array(1))[0] % 9999);
  compare();
  ready();
  if (!still.matches) { open(0, 1000 + tries++); play(); }
} catch (error) { fail(error); }
