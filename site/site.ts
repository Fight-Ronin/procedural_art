import { buildPiece, type Piece, type PieceMeta, type ShaderModule } from '../visualization/piece.ts';
import type { Snapshot } from '../visualization/params/store.ts';
import { Player } from './player.ts';
import type { SiteConfig } from '../visualization/live.ts';
import { defaultValue, type ParamSpec } from '../visualization/params/schema.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const METAS = import.meta.glob<{ default: PieceMeta }>('../artwork/*/meta.json', { eager: true });
const POSTERS = import.meta.glob<string>('../artwork/*/poster.webp', { eager: true, query: '?url', import: 'default' });
// Lazy: a visitor downloads a piece's shaders when they open that piece.
const SHADERS = import.meta.glob<{ default: ShaderModule }>(['../artwork/*/*.frag', '../artwork/*/*.vert']);

interface Strip {
  id: string; slug: string; dir: string; title: string; meta: PieceMeta; room: SiteConfig;
  el: HTMLAnchorElement; pic: HTMLElement; img: HTMLImageElement; name: HTMLElement; word: HTMLElement;
  /** Width of the word in em at each stop of the width axis. */
  em: number[];
  /** Width along the wall, and the left edge on screen, both in pixels. */
  w: number; x: number; piece?: Promise<Piece>;
}
const STOPS = [50, 75, 100, 125, 150, 175, 200];
const wall = $('wall'), run = $('run'), film = $('film'), bar = $('bar'), foot = $('foot'), panel = $('panel'), line = $('line');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const portrait = matchMedia('(max-width: 760px)');

// A piece goes on the wall once its meta.json has a `site` block. One still being
// built hangs only on the wall of whoever is building it, to be seen among the rest.
const DRAFT: SiteConfig | undefined = import.meta.env.DEV
  ? { ground: '#000000', ink: '#ffffff', about: 'A draft: its meta.json has no site block, so the public wall leaves it out.', knobs: [] } : undefined;
const strips: Strip[] = Object.entries(METAS).flatMap(([key, mod]) => {
  const meta = mod.default, room = meta.site ?? DRAFT;
  if (!room) return [];
  const dir = key.split('/')[2];
  const el = document.createElement('a'), pic = document.createElement('span');
  const img = new Image(), name = document.createElement('span'), word = document.createElement('b');
  el.className = 'strip'; pic.className = 'pic'; name.className = 'name';
  el.href = `#${meta.slug ?? dir.slice(4)}`; word.textContent = meta.title;
  img.src = POSTERS[`../artwork/${dir}/poster.webp`] ?? ''; img.alt = ''; img.draggable = false;
  pic.style.setProperty('--g', room.ground);
  pic.style.setProperty('--still', `url("${img.src}")`);
  pic.append(img); name.append(word); el.append(pic, name);
  return [{ id: meta.id, slug: meta.slug ?? dir.slice(4), dir, title: meta.title, meta, room, el, pic, img, name, word, em: [], w: 0, x: 0 }];
}).sort((a, b) => a.id.localeCompare(b.id));
film.append(...strips.map((s) => s.el));

const N = strips.length;
let open = Math.max(0, strips.findIndex((s) => s.slug === 'ember'));
let inside = false;
/** Length of the wall on screen, of a closed strip, and of the whole run. */
let V = 0, thin = 0, total = 0;
let W = 0, H = 0, label = 0, openSize = 0, stage: [number, number] = [1, 1];
/** Height of the words under the wall and inside a piece, and the scale the wall shows a full-screen picture at. */
let band = 0, roomBand = 0, small = 1;

let player: Player | null = null;
try { player = new Player(); } catch { /* no WebGL2: the stills still stand */ }

/* ---------- layout ---------- */

function measure(): void {
  const cs = getComputedStyle(document.documentElement);
  const px = (name: string) => parseFloat(cs.getPropertyValue(name));
  band = px('--band'); roomBand = px('--room');
  label = portrait.matches ? px('--label') : 0;
  W = wall.clientWidth; H = wall.clientHeight;
  // The picture is always the whole screen; the wall shows it a little smaller, cropped to a strip.
  stage = [W, H];
  small = portrait.matches ? 1 : (H - band) / H;
  openSize = portrait.matches ? Math.round(H * 0.42) : Math.round(Math.min(W * 0.4, (H - band) * 1.1));
  // Closed strips have a width of their own: more pieces make the wall longer, not tighter.
  V = portrait.matches ? H - px('--base') : W;
  const least = portrait.matches ? 64 : Math.min(148, Math.max(96, W * 0.09));
  thin = Math.max(least, (V - openSize) / (N - 1));
  total = openSize + (N - 1) * thin;
  film.style.width = `${W}px`; film.style.height = `${H}px`;
  run.style.width = portrait.matches ? '' : `${total}px`; run.style.height = portrait.matches ? `${total + H - V}px` : '';
  bar.hidden = total <= V + 1;
  const short = Math.min(...stage) * small;
  for (const s of strips) {
    s.img.style.width = s.img.style.height = `${short}px`;
  }
  document.documentElement.style.setProperty('--word', `${roomWord()}px`);
  if (player) player.stage = stage;
}
const roomWord = () => (portrait.matches ? W - 32 : Math.round(W * 0.26));

function measureWords(): void {
  for (const s of strips) {
    s.word.style.fontSize = '100px';
    s.em = STOPS.map((v) => { s.word.style.fontStretch = `${v}%`; return s.word.offsetWidth / 100; });
  }
}

/** Set a word to exactly fill `width`: the width axis does the work, size only gives way at its ends. */
/** `widest` caps the axis: closed names share one plain width, and only the open one stretches. */
function fit(s: Strip, width: number, size: number, widest: number, grow = 1): void {
  const want = width / size, em = s.em;
  let v = 200;
  if (want > em[em.length - 1]) size = Math.min(size * grow, width / em[em.length - 1]);
  if (want <= em[0]) { v = 50; size = width / em[0]; }
  else for (let i = 1; i < em.length; i++) {
    if (want <= em[i]) { v = STOPS[i - 1] + 25 * (want - em[i - 1]) / (em[i] - em[i - 1]); break; }
  }
  s.word.style.fontSize = `${size.toFixed(2)}px`;
  s.word.style.fontStretch = `${Math.min(v, widest).toFixed(1)}%`;
}

let k = 0; // 0 on the wall, 1 inside a piece
/** Scroll position, and where it is being taken; null while the visitor has it. */
let cam = 0, camGoal: number | null = null;
const inRange = (v: number) => Math.min(total - V, Math.max(0, v));
const centred = (i: number) => inRange(i * thin + openSize / 2 - V / 2);
const goalWidth = (i: number) => (i !== open ? thin : inside ? (portrait.matches ? H : W) : openSize);
function setScroll(v: number): void { if (portrait.matches) wall.scrollTop = v; else wall.scrollLeft = v; }

const scaleAt = (t: number) => small + (1 - small) * t;

function layout(ms: number): boolean {
  const ease = calm.matches ? 1 : 1 - Math.exp(-ms / 110);
  let moving = false;
  k += ((inside ? 1 : 0) - k) * ease;
  if (Math.abs(k - (inside ? 1 : 0)) > 0.002) moving = true; else k = inside ? 1 : 0;
  strips.forEach((s, i) => {
    const goal = goalWidth(i);
    s.w += (goal - s.w) * ease;
    if (Math.abs(goal - s.w) < 0.3) s.w = goal; else moving = true;
  });
  if (camGoal !== null) {
    cam += (camGoal - cam) * ease;
    if (Math.abs(camGoal - cam) < 0.3) { cam = camGoal; if (!inside) camGoal = null; } else moving = true;
    setScroll(cam);
  }
  // Rounded edges, shared by neighbours: no seam ever opens between two strips.
  let a = -cam;
  strips.forEach((s, i) => {
    const from = Math.round(a), to = Math.round((a += s.w));
    s.x = from;
    const st = s.el.style, off = to <= 0 || from >= (portrait.matches ? H : W);
    st.visibility = off ? 'hidden' : '';
    if (off) return;
    if (portrait.matches) { st.top = `${from}px`; st.height = `${to - from}px`; st.left = '0'; st.width = `${W}px`; }
    else { st.left = `${from}px`; st.width = `${to - from}px`; st.top = '0'; st.height = `${H}px`; }
    const g = Math.min(1, Math.max(0, (s.w - thin) / (openSize - thin)));
    const me = i === open ? k : 0;
    if (portrait.matches) fit(s, label - 26 + me * 90, 16 + g * 4 + me * 16, 100 + 100 * g);
    else fit(s, (s.w - 20) * (1 - me) + roomWord() * me, 18 + g * 54, 100 + 100 * g, 1 + 0.25 * g);
    if (!portrait.matches) {
      s.pic.style.bottom = `${band * (1 - me)}px`;
      s.name.style.height = `${band + (roomBand - band) * me}px`;
    } else { s.pic.style.bottom = ''; s.name.style.height = ''; }
    s.img.style.transform = me ? `translate(-50%,-50%) scale(${scaleAt(me) / small})` : '';
    s.word.style.opacity = i === open ? '' : String(1 - k);
    s.word.style.left = `${(portrait.matches ? 16 : 10) + (portrait.matches ? 0 : 14) * me}px`;
  });
  if (!bar.hidden) {
    const track = bar.clientWidth, thumb = Math.max(44, track * V / total);
    (bar.firstElementChild as HTMLElement).style.cssText =
      `width:${thumb}px;transform:translateX(${(track - thumb) * Math.min(1, cam / (total - V))}px)`;
  }
  return moving;
}

/** Bring strip i fully on screen, moving no further than that. */
function reveal(i: number, margin = 0): void {
  const now = camGoal ?? cam, at = i * thin;
  const to = inRange(Math.max(Math.min(now, at - margin), at + openSize - V + margin));
  if (Math.abs(to - cam) > 0.5) camGoal = to;
}

/* ---------- live ---------- */

let ticket = 0, liveIndex = -1, shown = false, timer = 0;

async function pieceOf(s: Strip): Promise<Piece> {
  s.piece ??= (async () => {
    const files: Record<string, ShaderModule> = {};
    await Promise.all(Object.entries(SHADERS).filter(([key]) => key.split('/')[2] === s.dir)
      .map(async ([key, get]) => { files[key.split('/').pop()!] = (await get()).default; }));
    return buildPiece(s.dir, s.meta, files as never);
  })();
  return s.piece;
}

function goLive(delay: number): void {
  clearTimeout(timer);
  if (!player || (liveIndex === open)) return;
  const mine = ++ticket, i = open;
  player.canvas.classList.remove('on');
  liveIndex = -1; shown = false;
  timer = window.setTimeout(async () => {
    const alive = () => mine === ticket;
    try {
      const piece = await pieceOf(strips[i]);
      if (!alive()) return;
      strips[i].pic.append(player!.canvas);
      if (!(await player!.load(piece, alive))) return;
      player!.playing = !calm.matches; player!.grownAtOnce = calm.matches;
      lampMoved = false; carriedAt = 0;
      // It starts from bare stone, not from the still, so a visit can open on a druse nobody has seen.
      if (player!.develop) another();
      liveIndex = i;
      controls();
    } catch (e) { console.error(e); if (alive() && inside) line.textContent = 'This device cannot run this piece, so the still is shown.'; }
  }, delay);
}

function show(i: number, enter = inside, delay = 260, margin = 0): void {
  const changed = i !== open, left = inside && !enter;
  open = i;
  strips.forEach((s, j) => s.el.classList.toggle('open', j === i));
  inside = enter;
  if (inside) camGoal = i * thin; else if (left) camGoal = centred(i); else if (changed) reveal(i, margin);
  document.body.classList.toggle('in', inside);
  document.body.classList.remove('quiet', 'set');
  panel.hidden = !inside;
  const root = document.documentElement.style, r = strips[i].room;
  root.setProperty('--ground', inside ? r.ground : '#000');
  root.setProperty('--ink', inside ? r.ink : '#fff');
  document.title = inside ? `${strips[i].title}, Procedural Art` : 'Procedural Art';
  strips.forEach((s, j) => { s.el.tabIndex = inside && j !== i ? -1 : 0; });
  if (player && !inside) player.view = { z: 1, x: 0, y: 0 };
  $<HTMLAnchorElement>('source').href =
    `https://github.com/Fight-Ronin/procedural_art${inside ? `/tree/main/artwork/${strips[i].dir}` : ''}`;
  if (changed || liveIndex < 0) goLive(delay);
  if (inside) controls();
  wake(); say();
}

let settled = false;
function wake(): void { settled = false; }

let last = performance.now(), busyUntil = 0, holdAt = 0;
function tick(now: number): void {
  const ms = Math.min(now - last, 250);
  last = now;
  if (!settled) {
    settled = !layout(Math.min(ms, 100));
    // The controls arrive once the picture has stopped moving, never across a sliding title.
    document.body.classList.toggle('set', inside && settled);
    if (settled) stir();
  }
  // An open strip scrolled out of sight costs nothing.
  if (player && liveIndex === open && strips[open].x < V && strips[open].x + strips[open].w > 0) {
    // The crop widens before the strip does and narrows after it has closed.
    player.crop = inside || k > 0.01 ? stage : portrait.matches ? [W - label, openSize] : [openSize, H - band];
    player.scale = scaleAt(k);
    const c = player.canvas.style;
    c.width = `${player.crop[0]}px`; c.height = `${player.crop[1]}px`;
    if (!shown) {
      if (player.frame < player.warm) player.advance(2);
      if (player.frame >= player.warm) { shown = true; player.canvas.classList.add('on'); }
    }
    // Until then nobody sees the canvas, so the time goes to getting there.
    giveBack(ms, now);
    if (shown) player.draw(ms, now < busyUntil);
    // A finished growth is held for a few seconds, then another one starts.
    // Not while somebody is working the lamp: then this one is theirs.
    if (player.finished && player.playing && !lampMoved) { holdAt ||= now; if (now - holdAt > (player.develop ? 14000 : 6000) && player.view.z === 1) { holdAt = 0; another(); } }
    else holdAt = 0;
  }
  rest(now);
  requestAnimationFrame(tick);
}

/* The words leave after a while without a hand on them, and come back at a real movement. */
let stirred = 0, overFoot = false, travel = 0, travelAt = 0;
function stir(): void { stirred = performance.now(); document.body.classList.remove('quiet'); }
function rest(now: number): void {
  const held = overFoot || foot.matches(':has(:focus-visible)');
  if (inside && settled && liveIndex === open && !held && now - stirred > 3200) document.body.classList.add('quiet');
}
foot.addEventListener('pointerenter', () => { overFoot = true; });
foot.addEventListener('pointerleave', () => { overFoot = false; stir(); });
foot.addEventListener('focusin', stir);
addEventListener('pointermove', (e) => {
  if (!inside || e.pointerType !== 'mouse' || e.buttons) return;
  if (!document.body.classList.contains('quiet')) { stir(); return; }
  if (e.timeStamp - travelAt > 400) travel = 0;
  travelAt = e.timeStamp; travel += Math.abs(e.movementX) + Math.abs(e.movementY);
  if (travel > 24) { travel = 0; stir(); }
});

let lampMoved = false, carriedAt = 0;
type Slide = ParamSpec & { min: number; max: number };
const ranges = (names: string[]) => names.map((n) => player!.store.specs.find((x) => x.name === n) as Slide);
/** Drag the lamp behind the picture, or the thing in it: it follows the hand, `dx` and `dy` in stage pixels. */
function drag(dx: number, dy: number): void {
  const { lamp, carry } = strips[open].room, st = player!.store;
  if (carry) {
    const unit = Math.min(...stage), by = [dx / unit, -dy / unit], at = ranges(carry);
    at.forEach((s, i) => st.set(carry[i], Math.min(s.max, Math.max(s.min, (st.get(carry[i]) as number) + by[i]))));
    carriedAt = performance.now();
    return;
  }
  if (!lamp) return;
  const [az, el] = ranges(lamp);
  const turn = (st.get(lamp[0]) as number) + dx / stage[1] * 130, span = az.max - az.min;
  st.set(lamp[0], az.min + (((turn - az.min) % span) + span) % span);
  st.set(lamp[1], Math.min(el.max, Math.max(el.min, (st.get(lamp[1]) as number) - dy / stage[1] * 70)));
  lampMoved = true;
}

/** What was carried goes back once the hand has been away a while. Held still, it stays where it was put. */
function giveBack(ms: number, now: number): void {
  const names = strips[open].room.carry;
  if (!names || !carriedAt || !player!.playing) return;
  if (fingers.size) carriedAt = now;
  if (now - carriedAt < 5000) return;
  const st = player!.store, ease = 1 - Math.exp(-ms / 600);
  let away = 0;
  ranges(names).forEach((s, i) => {
    const v = st.get(names[i]) as number, home = defaultValue(s) as number, d = home - v;
    away = Math.max(away, Math.abs(d));
    st.set(names[i], Math.abs(d) < 1e-4 ? home : v + d * ease);
  });
  if (away < 1e-4) carriedAt = 0;
}

function another(): void { lampMoved = false; player?.another(); }

/* ---------- inside a piece ---------- */

function say(): void {
  if (!inside) {
    line.textContent = player ? 'Computed on your GPU while you look.'
      : 'No WebGL2 here, so these are stills.';
    return;
  }
  if (!player) { line.textContent = ''; return; }
  const z = player.view.z;
  const { lamp, carry, drag: does = 'move the lamp' } = strips[open].room;
  if (z < 1.02) line.textContent = lamp || carry ? `Drag to ${does}. Scroll to go in` : 'Scroll to go in';
  else {
    const tall = stage[1] * Math.min(devicePixelRatio || 1, 2) * z;
    const unit = 10 ** Math.max(0, Math.floor(Math.log10(tall)) - 1);
    line.textContent = `×${z < 10 ? z.toFixed(1) : Math.round(z)}, a detail of a picture ${(Math.round(tall / unit) * unit).toLocaleString('en')} pixels tall`;
  }
}

function controls(): void {
  const s = strips[open], live = player && liveIndex === open;
  $('about').textContent = s.room.about;
  const looks = $('looks'), knobs = $('knobs');
  looks.replaceChildren(); knobs.replaceChildren();
  $('acts').style.visibility = live ? '' : 'hidden';
  if (!live || !player) return;
  const pl = player;
  // Print presets are for the exporter, and a preset equal to the defaults is "Original" already.
  pl.store.reset();
  const base = JSON.stringify(pl.store.snapshot());
  const presets = (s.meta.presets ?? []).filter((p) => {
    if (p.name.startsWith('still')) return false;
    pl.load_(p.values as Snapshot);
    const same = JSON.stringify(pl.store.snapshot()) === base;
    pl.store.reset();
    return !same;
  });
  const button = (words: string, on: boolean, go: () => void) => {
    const b = document.createElement('button');
    b.textContent = words; b.setAttribute('aria-pressed', String(on));
    b.onclick = () => { go(); looks.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); sliders(); };
    looks.append(b);
  };
  const again = () => { if (pl.regrow) pl.restart(); };
  button('original', true, () => { pl.store.reset(); again(); });
  presets.slice(0, 5).forEach((p) => button(p.label ?? p.name.replace(/-/g, ' '), false, () => { pl.load_(p.values as Snapshot); again(); }));
  const inputs: (() => void)[] = [];
  const sliders = () => inputs.forEach((f) => f());
  for (const knob of s.room.knobs) {
    const [name, short, when] = knob.split('|');
    const spec = pl.store.specs.find((x) => x.name === name);
    if (spec?.kind !== 'float' && spec?.kind !== 'int') continue; // buildPiece has refused any other
    const l = document.createElement('label'), i = document.createElement('input');
    l.textContent = short ?? spec.label.replace(/\s*\(.*\)/, ''); i.type = 'range'; i.id = `k-${name}`;
    i.min = String(spec.min); i.max = String(spec.max); i.step = String(spec.kind === 'int' ? spec.step : (spec.max - spec.min) / 400);
    const put = () => { pl.store.set(name, Number(i.value)); busy(); };
    if (when !== 'release') i.oninput = put;
    i.onchange = () => { put(); again(); };
    inputs.push(() => { i.value = String(pl.store.get(name)); });
    l.append(i); knobs.append(l);
  }
  sliders();
  $('seed').hidden = !pl.stateful && !s.room.again;
  $('seed').textContent = s.room.again ?? 'Start again';
  $('hold').textContent = pl.playing ? 'Hold still' : 'Let it run';
  say();
}
const busy = () => { busyUntil = performance.now() + 260; };
const hold = () => { if (player) { player.playing = !player.playing; controlsHold(); } };
const controlsHold = () => { $('hold').textContent = player!.playing ? 'Hold still' : 'Let it run'; };
$('hold').onclick = hold;
$('seed').onclick = another;

function zoom(f: number, px = W / 2, py = stage[1] / 2): void {
  if (!player || liveIndex !== open) return;
  const v = player.view, z = Math.min(strips[open].room.deep ?? (player.stateful ? 12 : 64), Math.max(1, v.z * f));
  const dx = px - W / 2, dy = stage[1] / 2 - py;
  v.x += dx / v.z - dx / z; v.y += dy / v.z - dy / z; v.z = z;
  clamp(); busy(); say();
}
function clamp(): void {
  const v = player!.view, mx = stage[0] / 2 * (1 - 1 / v.z), my = stage[1] / 2 * (1 - 1 / v.z);
  v.x = Math.min(mx, Math.max(-mx, v.x)); v.y = Math.min(my, Math.max(-my, v.y));
}
const top = () => wall.getBoundingClientRect().top;
wall.addEventListener('wheel', (e) => {
  if (!inside) {
    scrolledAt = performance.now();
    // Sideways and touch scrolling stay native; a plain wheel is turned sideways here.
    if (portrait.matches || Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.ctrlKey) { camGoal = null; return; }
    e.preventDefault();
    camGoal = inRange((camGoal ?? cam) + e.deltaY * (e.deltaMode === 1 ? 32 : 1)); wake();
    return;
  }
  e.preventDefault();
  zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.0025)), e.clientX, e.clientY - top());
}, { passive: false });

let scrolledAt = 0;
wall.addEventListener('scroll', () => {
  if (inside || camGoal !== null) return;
  cam = portrait.matches ? wall.scrollTop : wall.scrollLeft;
  scrolledAt = performance.now(); wake();
}, { passive: true });
wall.addEventListener('touchstart', () => { if (!inside) camGoal = null; }, { passive: true });

let grip: number | null = null; // where on the thumb it was taken, in pixels
const barTo = (x: number) => {
  const track = bar.clientWidth, thumb = (bar.firstElementChild as HTMLElement).offsetWidth;
  return inRange((x - bar.getBoundingClientRect().left - grip!) / (track - thumb) * (total - V));
};
bar.addEventListener('pointerdown', (e) => {
  const t = bar.firstElementChild!.getBoundingClientRect();
  const on = e.clientX >= t.left && e.clientX <= t.right;
  grip = on ? e.clientX - t.left : t.width / 2;
  bar.setPointerCapture(e.pointerId);
  if (!on) { camGoal = barTo(e.clientX); wake(); }
});
bar.addEventListener('pointermove', (e) => { if (grip !== null) { camGoal = null; cam = barTo(e.clientX); setScroll(cam); wake(); } });
for (const t of ['pointerup', 'pointercancel'] as const) bar.addEventListener(t, () => { grip = null; });

// A strip is a link, and the browser's own drag of a link cancels the pointer
// after its first few pixels: the lamp took one step and the hand lost it.
wall.addEventListener('dragstart', (e) => e.preventDefault());
const fingers = new Map<number, [number, number]>();
wall.addEventListener('pointerdown', (e) => {
  if (!inside) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]); wall.setPointerCapture(e.pointerId);
});
wall.addEventListener('pointermove', (e) => {
  const was = fingers.get(e.pointerId);
  if (!inside || !was || !player) return;
  const now: [number, number] = [e.clientX, e.clientY];
  if (fingers.size === 2) {
    const other = [...fingers].find(([id]) => id !== e.pointerId)![1];
    const d = (p: [number, number]) => Math.hypot(p[0] - other[0], p[1] - other[1]);
    zoom(d(now) / Math.max(1, d(was)), (now[0] + other[0]) / 2, (now[1] + other[1]) / 2 - top());
  } else if (player.view.z < 1.02 && (strips[open].room.lamp || strips[open].room.carry) && liveIndex === open) {
    drag(now[0] - was[0], now[1] - was[1]); busy();
  } else {
    player.view.x -= (now[0] - was[0]) / player.view.z; player.view.y += (now[1] - was[1]) / player.view.z;
    clamp(); busy();
  }
  fingers.set(e.pointerId, now);
});
// On a touch screen a tap on the picture calls the words or sends them away.
let tap = { x: 0, y: 0, at: -1e9 };
wall.addEventListener('pointerdown', (e) => { tap = { x: e.clientX, y: e.clientY, at: inside && settled ? e.timeStamp : -1e9 }; });
wall.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'mouse' || e.timeStamp - tap.at > 300 || Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10) return;
  if (document.body.classList.contains('quiet')) stir(); else stirred = -1e9;
});
for (const t of ['pointerup', 'pointercancel'] as const) wall.addEventListener(t, (e) => fingers.delete(e.pointerId));
wall.addEventListener('dblclick', (e) => { if (inside) zoom(2.5, e.clientX, e.clientY - top()); });

/* ---------- moving between them ---------- */

const enter = (i: number) => { const to = `#${strips[i].slug}`; if (location.hash === to) route(); else location.hash = to; };
const leave = () => { history.replaceState(null, '', location.pathname + location.search); show(open, false); strips[open].el.focus({ preventScroll: true }); };
const side = (d: number) => { const i = (open + d + N) % N; if (inside) enter(i); else {
  show(i, false, 260, thin);
  strips[i].el.style.visibility = ''; // an off-screen strip is hidden, and a hidden one cannot take focus
  strips[i].el.focus({ preventScroll: true });
} };
function route(): void {
  const i = strips.findIndex((s) => `#${s.slug}` === location.hash);
  if (i >= 0) show(i, true, 0); else show(open, false);
}
let dwell = 0, dwellOn = -1;
strips.forEach((s, i) => {
  // Only a pointer that is itself moving opens a strip; strips scrolling under it do not.
  s.el.addEventListener('pointermove', (e) => {
    if (inside || e.pointerType !== 'mouse' || (!e.movementX && !e.movementY)) return;
    if (i === open) { clearTimeout(dwell); dwellOn = -1; return; }
    if (i === dwellOn || performance.now() - scrolledAt < 180) return;
    clearTimeout(dwell); dwellOn = i;
    dwell = window.setTimeout(() => { dwellOn = -1; if (!inside) { (document.activeElement as HTMLElement | null)?.blur(); show(i); } }, 90);
  });
  s.el.addEventListener('pointerleave', () => { if (dwellOn === i) { clearTimeout(dwell); dwellOn = -1; } });
  s.el.addEventListener('focus', () => { if (!inside && i !== open && s.el.matches(':focus-visible')) show(i, false, 260, thin); });
  s.el.addEventListener('click', (e) => {
    e.preventDefault();
    if (inside) return;
    // First touch opens the strip, the second goes in. A mouse has already opened it.
    if (i !== open) show(i); else enter(i);
  });
});
addEventListener('hashchange', route);
$('home').onclick = $('back').onclick = (e) => { e.preventDefault(); leave(); };
$('prev').onclick = () => side(-1);
$('next').onclick = () => side(1);
addEventListener('keydown', (e) => {
  if (inside) stir();
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') side(1);
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') side(-1);
  else if (e.key === 'Escape' && inside) leave();
  else if (e.key === ' ' && inside && (e.target as HTMLElement).tagName !== 'BUTTON') { e.preventDefault(); hold(); }
  else if (inside && (e.key === '+' || e.key === '=')) zoom(1.3);
  else if (inside && e.key === '-') zoom(1 / 1.3);
});
addEventListener('resize', () => { measure(); place(); wake(); });

/** Put everything where it ends up, without a transition. */
function place(): void {
  strips.forEach((s, i) => { s.w = goalWidth(i); });
  k = inside ? 1 : 0; cam = inside ? open * thin : centred(open); camGoal = inside ? cam : null; setScroll(cam);
}

document.fonts.load('600 100px "Science Gothic"').finally(() => {
  measureWords(); measure();
  route(); place();
  requestAnimationFrame(tick);
});
if (import.meta.env.DEV || location.search.includes('probe')) Object.assign(window, { __site: { player: () => player, strips, state: () => ({ cam, camGoal, open, inside, V, thin, total }) } });
