// The design viewer (/dev/designs.html): compares looks for the board pieces and parts. Development
// page, not part of the build. Guide: README.md here.
//
//   design=<id>   a folder of ./designs, or `current` (today's printed models)
//   view=         lineup | board | late | belts | parts | owners | seams | joins
//   az, el        camera turn and height angle in degrees; zoom (1 = everything fits); cx, cz (mm)
//   focus=        a section of the view (parts: belts, buildings, small; owners: colours, plants), a kind (tesseractFact, or
//                 tesseractFact:2 for the second), or a piece's number
//   t=            the moment of the animation, in seconds, held still; nohud=1 hides the controls;
//                 cargo=0 no material on the belts; labels=0; detail=far: what the game draws zoomed out

import * as THREE from 'three';
import { MODEL_NAMES, loadModels, type ModelLib } from '../../src/table/models';
import { VIEWS, makeStage, type View } from './lib/boards';
import { BLEED, paintFace, seamCheck, variantsOf, type SeamResult } from './lib/face';
import { EXTRA_MODELS } from './lib/printed';
import { DesignTable } from './lib/table';
import { PIECE_KINDS, type Design, type PieceKind } from './lib/types';

const files = import.meta.glob<{ default: Design }>('./designs/*/index.ts');
const idOf = (path: string): string => path.split('/')[2]!;
const loaders = new Map(Object.entries(files).map(([p, f]) => [idOf(p), f]));
const listed = [...loaders.keys()].filter(id => !id.startsWith('_')).sort();

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view'), select = $<HTMLSelectElement>('design'), errorBox = $('error'), labels = $('labels'), about = $('about');

export type Params = Partial<Record<'design' | 'view' | 'az' | 'el' | 'zoom' | 'cx' | 'cz' | 'focus' | 't' | 'nohud' | 'cargo' | 'labels' | 'detail', string>>;
let params: Params = Object.fromEntries(new URLSearchParams(location.search));
document.body.classList.toggle('nohud', params.nohud === '1');

const win = window as unknown as { __ready: boolean; __error: string | null; __stats: unknown; __designs: unknown };
win.__ready = false;
win.__error = null;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
// A shader a design got wrong is an error to show, not just a line in the console.
renderer.debug.onShaderError = (gl, program, vs, fs): void => {
  const log = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)].filter(Boolean).join('\n');
  fail(new Error(`Shader error:\n${log}`));
};

let lib: ModelLib | null = null;
let design: Design | null = null;
let designId = '';
let table: DesignTable | null = null;
let view: View = 'board';
const loaded = new Map<string, Design>();

function fail(e: unknown): void {
  const text = e instanceof Error ? `${e.message}\n\n${e.stack ?? ''}` : String(e);
  win.__error = win.__error ? `${win.__error}\n${text}` : text;
  errorBox.textContent = `This design could not be drawn.\n\n${win.__error}`;
  errorBox.hidden = false;
  console.error(e);
}

async function load(id: string): Promise<Design | null> {
  if (id === 'current') return null;
  const hit = loaded.get(id);
  if (hit) return hit;
  const f = loaders.get(id);
  if (!f) throw new Error(`There is no design "${id}". Folders in dev/designs/designs: ${[...loaders.keys()].join(', ')}`);
  const d = (await f()).default;
  if (!d || (d.type !== 'flat' && d.type !== 'solid')) throw new Error(`designs/${id}/index.ts has no default export of type FlatDesign or SolidDesign`);
  if (d.id !== id) console.warn(`designs/${id}: its id is "${d.id}", it should be the folder's name`);
  loaded.set(id, d);
  return d;
}

const size = (): { w: number; h: number } => ({ w: canvas.clientWidth, h: canvas.clientHeight });
const still = (): boolean => params.t !== undefined || params.nohud === '1';
const start = performance.now();
/** The moment drawn: held at t=, or at 1.5 s in pictures without the controls, else running. */
const now = (): number => (params.t !== undefined ? Number(params.t) : params.nohud === '1' ? 1.5 : (performance.now() - start) / 1000);

let drawn = false, queued = false;
function draw(): void {
  queued = false;
  if (!table) return;
  const { w, h } = size(), dpr = Math.min(devicePixelRatio || 1, 2);
  const s = renderer.getSize(new THREE.Vector2());
  if (s.x !== w || s.y !== h || renderer.getPixelRatio() !== dpr) { renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); }
  try { table.draw(w, h, now()); } catch (e) { fail(e); table = null; return; }
  drawn = true;
  placeLabels();
  if (table.animated && !still()) redraw();
}
function redraw(): void { if (!queued) { queued = true; requestAnimationFrame(draw); } }

function placeLabels(): void {
  if (!table) return;
  const { w, h } = size(), list = params.labels === '0' ? [] : table.stage.labels;
  while (labels.children.length < list.length) labels.append(document.createElement('span'));
  while (labels.children.length > list.length) labels.lastChild!.remove();
  list.forEach((l, i) => {
    const el = labels.children[i] as HTMLElement, p = table!.project(l.x, l.z, w, h);
    el.textContent = l.text;
    el.style.left = `${p.x}px`; el.style.top = `${p.y}px`;
    el.style.fontSize = `${Math.min(16, Math.max(9, 5 * table!.view.scale))}px`;
  });
}

/** Aim the camera from the parameters. */
function aim(): void {
  if (!table) return;
  const { w, h } = size(), az = Number(params.az ?? 0), el = Number(params.el ?? table.stage.el);
  const whole = table.fit(w, h, az, el);
  const area = params.focus ? table.focusOn(params.focus) : null;
  if (params.focus && !area) console.warn(`focus=${params.focus}: nothing of that name in this view`);
  const at = area ? table.fit(w, h, az, el, area) : whole;
  table.view = { az, el, cx: Number(params.cx ?? at.cx), cz: Number(params.cz ?? at.cz), scale: params.zoom ? whole.scale * Number(params.zoom) : at.scale };
}

let seams: SeamResult[] | null = null;
async function show(keepCamera: boolean): Promise<void> {
  win.__ready = false;
  win.__error = null;
  errorBox.hidden = true;
  const id = params.design ?? listed[0] ?? 'current';
  const v = (VIEWS as readonly string[]).includes(params.view ?? '') ? params.view as View : 'board';
  const was = keepCamera && table && v === view ? { ...table.view } : null;
  const t0 = performance.now();
  try {
    lib ??= await loadModels('../models', [...MODEL_NAMES, ...EXTRA_MODELS]);
    if (id !== designId) seams = null;
    design = await load(id);
    designId = id; view = v;
    table?.dispose();
    table = null;
    const stage = makeStage(view, design);
    table = new DesignTable(renderer, lib, design, params.cargo === '0' ? { ...stage, cargoEvery: 0 } : stage, params.detail === 'far' ? 'far' : 'near');
    aim();
    if (was) table.view = was;
  } catch (e) { fail(e); }
  hud();
  drawn = false;
  draw();
  if (table && drawn) {
    const m = table.measure();
    try { if (design?.type === 'flat') seams ??= seamCheck(design); } catch (e) { fail(e); }
    win.__stats = { design: id, view, pieces: table.stage.board.length, belts: table.stage.belts.length, ...m, buildMs: Math.round(performance.now() - t0), seams };
    draw();
  } else win.__stats = { design: id, view, error: win.__error };
  // Two frames: everything is on the screen, not only sent.
  await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  win.__ready = true;
}

// ── Controls ────────────────────────────────────────────────────────────────────────────────────

const ids = (): string[] => ['current', ...listed, ...(designId.startsWith('_') ? [designId] : [])];
function hud(): void {
  const all = ids();
  select.replaceChildren(...all.map(id => { const o = document.createElement('option'), d = loaded.get(id); o.value = id; o.textContent = id === 'current' ? 'Today (3D printed)' : d ? `${d.type === 'flat' ? 'Flat' : '3D'}: ${d.name}` : id; return o; }));
  select.value = designId;
  about.replaceChildren();
  const b = document.createElement('b'), p = document.createElement('div');
  b.textContent = design?.name ?? 'Today (3D printed)';
  p.textContent = design?.blurb ?? 'The models of the printed set, as the game shows them now.';
  about.append(b, p);
  for (const el of $('views').children) el.setAttribute('aria-pressed', String((el as HTMLElement).dataset['view'] === view));
}

/** Keep the address in step, so it can be copied. */
function remember(): void {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, design: designId || params.design, view })) if (v !== undefined && !['cx', 'cz', 'zoom', 'az', 'el', 'focus'].includes(k)) q.set(k, v);
  if (table) {
    const { w, h } = size(), c = table.view;
    q.set('az', String(Math.round(c.az))); q.set('el', String(Math.round(c.el)));
    q.set('zoom', (c.scale / table.fit(w, h, c.az, c.el).scale).toFixed(2)); q.set('cx', c.cx.toFixed(0)); q.set('cz', c.cz.toFixed(0));
  }
  history.replaceState(null, '', `?${q}`);
}

const CAMERA = ['az', 'el', 'zoom', 'cx', 'cz', 'focus'] as const;
function go(change: Params, keepCamera: boolean): Promise<void> {
  params = { ...params, ...change };
  if (!keepCamera) for (const k of CAMERA) if (!(k in change)) delete params[k];
  return show(keepCamera);
}
const step = (d: number): void => { const all = ids(); void go({ design: all[(all.indexOf(designId) + d + all.length) % all.length]! }, true).then(remember); };
$('prev').onclick = (): void => step(-1);
$('next').onclick = (): void => step(1);
select.onchange = (): void => { void go({ design: select.value }, true).then(remember); };
for (const v of VIEWS) {
  const b = document.createElement('button');
  b.dataset['view'] = v;
  b.textContent = { lineup: 'Pieces', board: 'Board', late: 'Late game', belts: 'Belts', parts: 'Parts', owners: 'Owners', seams: 'Seams', joins: 'Joins' }[v];
  b.onclick = (): void => { void go({ view: v }, false).then(remember); };
  $('views').append(b);
}
let settle = 0;
function change(f: (v: DesignTable['view']) => void): void {
  if (!table) return;
  f(table.view);
  redraw();
  clearTimeout(settle);
  settle = window.setTimeout(remember, 300);
}
$('left').onclick = (): void => change(v => { v.az -= 30; });
$('right').onclick = (): void => change(v => { v.az += 30; });
$('lower').onclick = (): void => change(v => { v.el = Math.max(15, v.el - 15); });
$('higher').onclick = (): void => change(v => { v.el = Math.min(90, v.el + 15); });
$('in').onclick = (): void => change(v => { v.scale *= 1.3; });
$('out').onclick = (): void => change(v => { v.scale /= 1.3; });
$('whole').onclick = (): void => { if (!table) return; const { w, h } = size(), v = table.view; Object.assign(v, table.fit(w, h, v.az, v.el)); change(() => undefined); };
addEventListener('keydown', e => { if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); });
addEventListener('resize', redraw);

/** Move the board by screen pixels. */
function pan(v: DesignTable['view'], dx: number, dy: number): void {
  const a = (v.az * Math.PI) / 180, s = Math.max(0.2, Math.sin((v.el * Math.PI) / 180)), u = -dx / v.scale, f = -dy / v.scale / s;
  v.cx += Math.cos(a) * u + Math.sin(a) * f;
  v.cz += -Math.sin(a) * u + Math.cos(a) * f;
}
function zoomAt(v: DesignTable['view'], x: number, y: number, k: number): void {
  const { w, h } = size(), dx = x - w / 2, dy = y - h / 2;
  pan(v, -dx, -dy); v.scale = Math.min(60, Math.max(0.2, v.scale * k)); pan(v, dx, dy);
}
const fingers = new Map<number, { x: number; y: number }>();
canvas.onpointerdown = (e): void => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
canvas.onpointerup = canvas.onpointercancel = (e): void => { fingers.delete(e.pointerId); };
canvas.onpointermove = (e): void => {
  const p = fingers.get(e.pointerId);
  if (!p) return;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  const old = { ...p };
  p.x = e.clientX; p.y = e.clientY;
  change(v => {
    if (!other) { pan(v, p.x - old.x, p.y - old.y); return; }
    const k = Math.hypot(p.x - other.x, p.y - other.y) / (Math.hypot(old.x - other.x, old.y - other.y) || 1);
    pan(v, (p.x - old.x) / 2, (p.y - old.y) / 2);
    zoomAt(v, (p.x + other.x) / 2, (p.y + other.y) / 2, k);
  });
};
canvas.addEventListener('wheel', e => { e.preventDefault(); change(v => zoomAt(v, e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015))); }, { passive: false });

// ── For scripts ─────────────────────────────────────────────────────────────────────────────────

win.__designs = {
  /** Show something else; resolves when it is drawn. Camera parameters not given go back to the view's own. */
  goto: async (p: Params): Promise<unknown> => { await go(p, false); return win.__stats; },
  sections: (): string[] => (table ? [...table.stage.sections.keys()] : []),
  /** The bare face of a flat design as a PNG data address, with 3 mm of bleed. */
  print: async (kind: string, variant: number, dpi: number): Promise<{ url: string; w: number; h: number }> => {
    const d = await load(params.design ?? 'current');
    if (!d || d.type !== 'flat') throw new Error('Only flat designs can be printed');
    if (!(PIECE_KINDS as readonly string[]).includes(kind)) throw new Error(`No kind "${kind}": ${PIECE_KINDS.join(', ')}`);
    if (variant < 0 || variant >= variantsOf(d, kind as PieceKind)) throw new Error(`${kind} has ${variantsOf(d, kind as PieceKind)} variant(s)`);
    const c = paintFace(d, kind as PieceKind, variant, dpi / 25.4);
    return { url: c.toDataURL('image/png'), w: c.width, h: c.height };
  },
  bleed: BLEED,
};

void document.fonts.ready.then(() => show(false)).then(async () => {
  // The other designs' names, for the list; one that does not load only keeps its folder's name.
  if (params.nohud === '1') return;
  for (const id of listed) await load(id).catch(() => null);
  hud();
});
