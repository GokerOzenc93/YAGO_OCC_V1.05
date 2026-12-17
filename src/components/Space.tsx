import * as THREE from 'three';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { Line, Html } from '@react-three/drei';
import { useThree, useFrame } from '@react-three/fiber';
import { useAppStore, OrthoMode, SnapType, useChrome, type SceneToolStatus } from '../store';
import { useDraft, setSpaceOpen, setPanelOpen, setAids, cancelCommand, commandActive, SNAP_LABEL, type SnapKind } from './Draft';
import { dimActive } from './Dim';
import { SnapGlyph, PANEL_W, PANEL_SLIDE_MS, PANEL_CSS, P, Section, TIP_BOX, tipField } from './DraftView';
import { Icon, type IconName } from './Ui';
import { newAccessoryLayer, saveAccessoryLayer } from './AccessoryService';

/* MEKÂN ÇİZİMİ (Space) — sağdaki Space paneli (Sketch ile aynı yuva) ve sahne katmanı (SpaceLayer).
   Bu aşamada yalnız DUVAR çalışır; kolon / kiriş / kapı / pencere / set / niş düğmeleri yerinde, sıradaki aşamalarda bağlanacak.

   Model: düğüm grafı. Duvar = iki düğüm (a, b) + kalınlık + yükseklik; düğümler duvar EKSENİ üzerindedir ve komşu duvarlarca paylaşılır →
   bir düğüm taşınınca ona bağlı bütün duvarlar birlikte uzar / döner, köşeler (gönye) her karede yeniden çözülür.
   Plan koordinatı: x = dünya X, y = dünya −Z (üstten bakışta ekranın yukarısı); açılar mimari / CAD alışkanlığıyla +X'ten saat yönünün tersine.
   Zemin duvarlardan türetilir (kapalı oda → dış kontur + taşma, açık duvar dizisi → dışbükey zarf + taşma); kalınlığı yoktur, z-fight'a karşı
   derinlikte geri itilir. Duvarlar ve zemin katman yöneticisinde "Wall" / "Floor" katmanındadır. */

// ═════════════════════════════════════════════════ 1. TEMEL ═════════════════════════════════════════════════
type P2 = { x: number; y: number };
const v2 = (x: number, y: number): P2 => ({ x, y });
const add = (a: P2, b: P2) => v2(a.x + b.x, a.y + b.y);
const sub = (a: P2, b: P2) => v2(a.x - b.x, a.y - b.y);
const mul = (a: P2, k: number) => v2(a.x * k, a.y * k);
const dot = (a: P2, b: P2) => a.x * b.x + a.y * b.y;
const len = (a: P2) => Math.hypot(a.x, a.y);
const dist = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (a: P2) => { const l = len(a) || 1; return v2(a.x / l, a.y / l); };
const leftN = (d: P2) => v2(-d.y, d.x);
const dirOf = (a: number) => v2(Math.cos(a), Math.sin(a));
const RAD = Math.PI / 180;
const normDeg = (d: number) => ((d % 360) + 360) % 360;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const fmtMm = (n: number) => (Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1));
const fmtDeg = (n: number) => { const r = Math.round(n * 10) / 10; return `${Number.isInteger(r) ? r : r.toFixed(1)}°`; };
const UI_FONT = "'Inter','SF Pro Text',system-ui,sans-serif";
const MONO_FONT = "'SF Mono','Fira Code','Cascadia Code',monospace";
/** Plan noktası → dünya (y = yükseklik). */
const w3 = (p: P2, y: number) => new THREE.Vector3(p.x, y, -p.y);
const a3 = (p: P2, y: number): [number, number, number] => [p.x, y, -p.y];

function lineX(p: P2, u: P2, q: P2, v: P2): P2 | null {
  const c = u.x * v.y - u.y * v.x;
  if (Math.abs(c) < 1e-9) return null;
  const s = ((q.x - p.x) * v.y - (q.y - p.y) * v.x) / c;
  return add(p, mul(u, s));
}
function closestOnSeg(p: P2, a: P2, b: P2): P2 {
  const ab = sub(b, a), l2 = dot(ab, ab);
  return l2 ? add(a, mul(ab, clamp(dot(sub(p, a), ab) / l2, 0, 1))) : a;
}
const areaOf = (poly: P2[]) => {
  let s = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a.x * b.y - b.x * a.y; }
  return s / 2;
};
/** Açık / kapalı çizginin paralel kopyası: kenar i (pts[i]→pts[i+1]) SOLA ds[i] kadar kayar; köşe = komşu kopyaların kesişimi (sivride orta nokta). */
function offsetPath(pts: P2[], ds: number[], closed: boolean): P2[] {
  const n = pts.length, m = closed ? n : n - 1;
  if (n < 2) return pts.map(p => ({ ...p }));
  const dirs: P2[] = [], nrm: P2[] = [];
  for (let i = 0; i < m; i++) { const d = unit(sub(pts[(i + 1) % n], pts[i])); dirs.push(d); nrm.push(leftN(d)); }
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const ep = closed ? (i - 1 + m) % m : i - 1, en = closed ? i % m : i;
    if (ep < 0) { out.push(add(pts[i], mul(nrm[en], ds[en]))); continue; }
    if (en >= m) { out.push(add(pts[i], mul(nrm[ep], ds[ep]))); continue; }
    const p = add(pts[i], mul(nrm[ep], ds[ep])), q = add(pts[i], mul(nrm[en], ds[en]));
    const X = lineX(p, dirs[ep], q, dirs[en]), lim = 4 * Math.max(Math.abs(ds[ep]), Math.abs(ds[en]), 1);
    out.push(X && dist(X, pts[i]) <= lim ? X : mul(add(p, q), 0.5));
  }
  return out;
}

// ═════════════════════════════════════════════════ 2. DUVAR GEOMETRİSİ ═════════════════════════════════════════════════
export interface SpaceWall { id: string; a: string; b: string; t: number; h: number }
type Graph = { nodes: Record<string, P2>; walls: SpaceWall[] };
/** Duvarın plan konturu: poly = katı (ExtrudeGeometry), edges = çizilecek kenarlar (birleşim dikişleri hariç). */
type Ol = { poly: P2[]; edges: [P2, P2][] };
type End = { w: SpaceWall; d: P2; ang: number; L: P2; R: P2 };
const olCache = new WeakMap<SpaceWall[], { nodes: Record<string, P2>; map: Map<string, Ol> }>();
/** Gönyeli duvar konturları. Her düğümde duvar uçları açıya göre dizilir; ardışık iki ucun arasındaki köşe = birinin SOL, ötekinin SAĞ
 *  yüz çizgisinin kesişimi. Tek uçlu düğüm düz kesilir; 3+ uçlu düğümde düğüm noktası da konturlara girer (göbek dolar). */
function outlines(g: Graph): Map<string, Ol> {
  const hit = olCache.get(g.walls);
  if (hit && hit.nodes === g.nodes) return hit.map;
  const ends = new Map<string, End[]>(), byKey = new Map<string, End>();
  for (const w of g.walls) {
    const a = g.nodes[w.a], b = g.nodes[w.b];
    if (!a || !b || dist(a, b) < 1e-6) continue;
    const d = unit(sub(b, a)), nd = mul(d, -1);
    const ea: End = { w, d, ang: Math.atan2(d.y, d.x), L: a, R: a }, eb: End = { w, d: nd, ang: Math.atan2(nd.y, nd.x), L: b, R: b };
    for (const [id, e, k] of [[w.a, ea, 0], [w.b, eb, 1]] as [string, End, number][]) {
      if (!ends.has(id)) ends.set(id, []);
      ends.get(id)!.push(e);
      byKey.set(`${w.id}:${k}`, e);
    }
  }
  for (const [id, list] of ends) {
    const n = g.nodes[id];
    list.sort((p, q) => p.ang - q.ang);
    for (const e of list) { const h = mul(leftN(e.d), e.w.t / 2); e.L = add(n, h); e.R = sub(n, h); }
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i++) {
      const e = list[i], f = list[(i + 1) % list.length];
      const p = add(n, mul(leftN(e.d), e.w.t / 2)), q = sub(n, mul(leftN(f.d), f.w.t / 2));
      const X = lineX(p, e.d, q, f.d);
      if (X && dist(X, n) <= 4 * Math.max(e.w.t, f.w.t)) { e.L = X; f.R = X; }
    }
  }
  const map = new Map<string, Ol>();
  for (const w of g.walls) {
    const A = byKey.get(`${w.id}:0`), B = byKey.get(`${w.id}:1`);
    if (!A || !B) continue;
    const da = ends.get(w.a)!.length, db = ends.get(w.b)!.length;
    const poly = [A.R, B.L, ...(db > 1 ? [g.nodes[w.b]] : []), B.R, A.L, ...(da > 1 ? [g.nodes[w.a]] : [])];
    const edges: [P2, P2][] = [[A.R, B.L], [B.R, A.L]];
    if (db === 1) edges.push([B.L, B.R]);
    if (da === 1) edges.push([A.L, A.R]);
    map.set(w.id, { poly, edges });
  }
  olCache.set(g.walls, { nodes: g.nodes, map });
  return map;
}
/** Zeminler: HER ZAMAN DİKDÖRTGEN (Goker, 17 Aralık 2026 — "zemin her zaman dikdörtgen olsun, duvarın anlık en dış sınırlarını görsün").
 *  Her bağlı duvar grubunun konturlarının en dış sınırı (plan X / Y'ye hizalı kutu) taşma kadar büyütülür; üst üste binen kutular birleşir
 *  (aynı düzlemde iki zemin z-fight yapmasın). Çizim sürerken imleçteki geçici duvar da sayılır → zemin canlı büyür. */
/** Yürüme kipi (RenderMode) çarpışması: duvarların dış hat parçaları, dünya XZ düzleminde [x1, z1, x2, z2] (plan y → dünya −z). */
export function wallCollisionSegments(): number[][] {
  const s = useSpace.getState(), out: number[][] = [];
  for (const o of outlines({ nodes: s.nodes, walls: s.walls }).values()) for (const [p, q] of o.edges) out.push([p.x, -p.y, q.x, -q.y]);
  return out;
}
function floorsOf(g: Graph, over: number): P2[][] {
  const ol = outlines(g), parent = new Map<string, string>();
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  for (const w of g.walls) for (const id of [w.a, w.b]) if (!parent.has(id)) parent.set(id, id);
  for (const w of g.walls) parent.set(find(w.a), find(w.b));
  type R = { x0: number; y0: number; x1: number; y1: number };
  const boxes = new Map<string, R>();
  for (const w of g.walls) {
    const poly = ol.get(w.id)?.poly; if (!poly) continue;
    const k = find(w.a), r = boxes.get(k) ?? { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const p of poly) { r.x0 = Math.min(r.x0, p.x); r.y0 = Math.min(r.y0, p.y); r.x1 = Math.max(r.x1, p.x); r.y1 = Math.max(r.y1, p.y); }
    boxes.set(k, r);
  }
  let rects = [...boxes.values()].map(r => ({ x0: r.x0 - over, y0: r.y0 - over, x1: r.x1 + over, y1: r.y1 + over }));
  for (let merged = true; merged;) {
    merged = false;
    outer: for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      if (a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1) {
        rects[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
        rects = rects.filter((_, k) => k !== j); merged = true; break outer;
      }
    }
  }
  return rects.filter(r => r.x1 - r.x0 > 1 && r.y1 - r.y0 > 1).map(r => [v2(r.x0, r.y0), v2(r.x1, r.y0), v2(r.x1, r.y1), v2(r.x0, r.y1)]);
}

// ═════════════════════════════════════════════════ 3. DEPO VE İŞLEMLER ═════════════════════════════════════════════════
type Justify = 'left' | 'centre' | 'right';
type AngleMode = 'axis' | 'corner';
type Snap = { kind: SnapKind; p: P2; nodeId?: string; wallId?: string; center?: boolean };
type Track = { from: P2; ang: number; kind: 'ortho' | 'polar' | 'lock' };
/** Çizilen dizi: tıklanan noktalar (referans çizgisi), düğümleri, düğüm bu diziye mi ait (konum ofsetle yeniden hesaplanır), eksen ofseti. */
type Chain = { pts: P2[]; ids: string[]; own: boolean[]; d: number };
type Snapshot = { nodes: Record<string, P2>; walls: SpaceWall[]; chain: Chain | null };
type Dyn = { field: 'len' | 'ang'; len: number | null; ang: number | null; typed: string };
export interface SpaceState {
  nodes: Record<string, P2>; walls: SpaceWall[];
  tool: 'wall' | null;
  /** Yeni duvar ayarları: yükseklik, kalınlık, referans çizgisi (sol yüz / eksen / sağ yüz), açı girişi (X ekseninden / iki duvar arası). */
  cfg: { h: number; t: number; justify: Justify; angle: AngleMode };
  floor: { on: boolean; over: number };
  show: { wall: boolean; floor: boolean };
  /** Katman yöneticisindeki "Wall" / "Floor" katmanları (ilk duvarla oluşur). */
  layers: { wall: string | null; floor: string | null };
  chain: Chain | null;
  cursor: { p: P2; snap: Snap | null; track: Track | null; base: P2 | null } | null;
  dyn: Dyn;
  sel: string | null; hover: string | null;
  /** Tutamakla düğüm taşıma: çapa = seçili duvarın öteki ucu (uzunluk / açı ondan ölçülür). */
  move: { nodeId: string; wallId: string; orig: P2; anchor: P2 | null; drag: boolean } | null;
  undo: Snapshot[]; redo: Snapshot[];
}
const DYN0: Dyn = { field: 'len', len: null, ang: null, typed: '' };
export const useSpace = create<SpaceState>(() => ({
  nodes: {}, walls: [], tool: null,
  cfg: { h: 2700, t: 200, justify: 'centre', angle: 'axis' },
  floor: { on: true, over: 100 }, show: { wall: true, floor: true }, layers: { wall: null, floor: null },
  chain: null, cursor: null, dyn: DYN0, sel: null, hover: null, move: null, undo: [], redo: [],
}));
const get = useSpace.getState, set = useSpace.setState;
let seq = 0;
const uid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
const justOff = (c: SpaceState['cfg']) => (c.justify === 'left' ? -c.t / 2 : c.justify === 'right' ? c.t / 2 : 0);
const newWall = (a: string, b: string, c: SpaceState['cfg']): SpaceWall => ({ id: uid('w'), a, b, t: c.t, h: c.h });
const degreeOf = (walls: SpaceWall[], id: string) => walls.reduce((n, w) => n + (w.a === id ? 1 : 0) + (w.b === id ? 1 : 0), 0);
function prune(nodes: Record<string, P2>, walls: SpaceWall[], keep: string[] = []): Record<string, P2> {
  const used = new Set<string>(keep);
  for (const w of walls) { used.add(w.a); used.add(w.b); }
  const out: Record<string, P2> = {};
  for (const [id, p] of Object.entries(nodes)) if (used.has(id)) out[id] = p;
  return out;
}
/** Aynı iki düğüm arasındaki ikinci duvarı ve sıfır boylu duvarları atar. */
function cleanWalls(nodes: Record<string, P2>, walls: SpaceWall[]): SpaceWall[] {
  const seen = new Set<string>();
  return walls.filter(w => {
    if (w.a === w.b || !nodes[w.a] || !nodes[w.b] || dist(nodes[w.a], nodes[w.b]) < 0.5) return false;
    const k = w.a < w.b ? `${w.a}|${w.b}` : `${w.b}|${w.a}`;
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
}
/** Duvarı p noktasında ikiye böler (T birleşimi); yeni düğümün kimliği. Uca çok yakınsa o uç döner. */
function splitWall(nodes: Record<string, P2>, walls: SpaceWall[], wallId: string, p: P2): string | null {
  const i = walls.findIndex(w => w.id === wallId);
  if (i < 0) return null;
  const w = walls[i];
  if (dist(nodes[w.a], p) < 1) return w.a;
  if (dist(nodes[w.b], p) < 1) return w.b;
  const id = uid('n');
  nodes[id] = { ...p };
  walls[i] = { ...w, b: id };
  walls.push({ ...w, id: uid('w'), a: id });
  return id;
}
/** Dizinin kendi düğümleri referans çizgisinden eksene (ofset) taşınır. */
function placeChain(nodes: Record<string, P2>, ch: Chain, closed: boolean) {
  const pts = ch.d ? offsetPath(ch.pts, ch.pts.map(() => ch.d), closed) : ch.pts;
  ch.ids.forEach((id, i) => { if (ch.own[i]) nodes[id] = { ...pts[i] }; });
}
const snapshot = (): Snapshot => { const s = get(); return { nodes: s.nodes, walls: s.walls, chain: s.chain }; };
const pushUndo = () => set(s => ({ undo: [...s.undo.slice(-79), snapshot()], redo: [] }));
function restore(u: Snapshot, undo: Snapshot[], redo: Snapshot[]) {
  const s = get();
  set({
    nodes: u.nodes, walls: u.walls, chain: s.tool ? u.chain : null, undo, redo, move: null, dyn: DYN0,
    sel: s.sel && u.walls.some(w => w.id === s.sel) ? s.sel : null, hover: null,
  });
  refreshCursor();
}
export function spaceUndo(): boolean {
  const s = get(), u = s.undo[s.undo.length - 1];
  if (!u) return false;
  restore(u, s.undo.slice(0, -1), [...s.redo, snapshot()]);
  return true;
}
export function spaceRedo(): boolean {
  const s = get(), r = s.redo[s.redo.length - 1];
  if (!r) return false;
  restore(r, [...s.undo, snapshot()], s.redo.slice(0, -1));
  return true;
}
/** "Wall" ve "Floor" katmanları katman yöneticisinde yoksa oluşturulur (adıyla bulunur; silinmişse yeniden). */
function ensureLayers() {
  const app = useAppStore.getState(), s = get();
  const has = (id: string | null) => !!id && app.accessoryLayers.some(l => l.id === id);
  const byName = (n: string) => app.accessoryLayers.find(l => l.name.trim().toLowerCase() === n)?.id ?? null;
  let wall = has(s.layers.wall) ? s.layers.wall : byName('wall'), floor = has(s.layers.floor) ? s.layers.floor : byName('floor');
  if (!wall) { const l = newAccessoryLayer('Wall', '#a8a29e'); void saveAccessoryLayer(l); wall = l.id; }
  if (!floor) { const l = newAccessoryLayer('Floor', '#b8956a'); void saveAccessoryLayer(l); floor = l.id; }
  if (wall !== s.layers.wall || floor !== s.layers.floor) set({ layers: { wall, floor } });
}
/** Katman yöneticisi satırı: bu katmanda kaç duvar / zemin var (yoksa null). */
export function spaceLayerUse(layerId: string): string | null {
  const s = get();
  if (layerId === s.layers.wall && s.walls.length) return `${s.walls.length} wall${s.walls.length === 1 ? '' : 's'}`;
  if (layerId === s.layers.floor && s.walls.length && s.floor.on) {
    const n = floorsOf({ nodes: s.nodes, walls: s.walls }, s.floor.over).length;
    return n ? `${n} floor${n === 1 ? '' : 's'}` : null;
  }
  return null;
}

// ── Araç ──
export function startWallTool() {
  if (commandActive()) cancelCommand();
  if (get().move) cancelMove();
  (document.activeElement as HTMLElement | null)?.blur?.();
  set({ tool: 'wall', sel: null, hover: null, dyn: DYN0, cursor: null, chain: null });
  ensureLayers();
  // Plan görünüşü: üstten (ekranın yukarısı = dünya −Z), ortografik — Scene.CameraController geçişi yumuşak yapar.
  (window as unknown as { __snapView?: (d: THREE.Vector3, u: THREE.Vector3) => void }).__snapView?.(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1));
}
export function exitSpaceTool() {
  finishChain();
  set({ tool: null, cursor: null, dyn: DYN0 });
}
export function finishChain() {
  const s = get(), ch = s.chain;
  if (!ch) return;
  if (ch.ids.length === 1) set({ nodes: prune(s.nodes, s.walls), chain: null, dyn: DYN0, undo: s.undo.slice(0, -1) });   // duvarsız başlangıç
  else set({ chain: null, dyn: DYN0 });
}
export function closeChain() {
  const ch = get().chain;
  if (ch && ch.pts.length >= 3) addPoint({ ...ch.pts[0] }, null);
}
/** Diziye nokta: ilk tık başlangıç, sonrakiler duvar; başlangıca dönüş odayı kapatır. Eksen kipinde var olan düğüme / duvar eksenine
 *  yakalanan nokta ona bağlanır (duvar bölünür → T birleşimi). */
function addPoint(p: P2, snap: Snap | null) {
  const s = get();
  if (s.tool !== 'wall') return;
  ensureLayers();
  const nodes = { ...s.nodes }, walls = [...s.walls], ch = s.chain;
  const attach = (lastId?: string): string | null => {
    if (s.cfg.justify !== 'centre' || !snap) return null;
    if (snap.nodeId && nodes[snap.nodeId]) return snap.nodeId === lastId ? null : snap.nodeId;
    if (snap.center && snap.wallId) return splitWall(nodes, walls, snap.wallId, snap.p);
    return null;
  };
  if (!ch) {
    pushUndo();
    const ex = attach(), id = ex ?? uid('n');
    if (!ex) nodes[id] = { ...p };
    set({ nodes, walls, chain: { pts: [{ ...p }], ids: [id], own: [!ex], d: justOff(s.cfg) }, dyn: DYN0, sel: null });
    return;
  }
  const last = ch.pts[ch.pts.length - 1], lastId = ch.ids[ch.ids.length - 1];
  if (dist(p, last) < 1) return;
  if (ch.pts.length >= 3 && dist(p, ch.pts[0]) < 0.5) {
    pushUndo();
    walls.push(newWall(lastId, ch.ids[0], s.cfg));
    placeChain(nodes, ch, true);
    set({ nodes, walls, chain: null, dyn: DYN0 });
    return;
  }
  const ex = attach(lastId);
  if (ex && walls.some(w => (w.a === ex && w.b === lastId) || (w.b === ex && w.a === lastId))) return;   // aynı duvar ikinci kez
  pushUndo();
  const id = ex ?? uid('n');
  if (!ex) nodes[id] = { ...p };
  walls.push(newWall(lastId, id, s.cfg));
  const next: Chain = { ...ch, pts: [...ch.pts, { ...p }], ids: [...ch.ids, id], own: [...ch.own, !ex] };
  placeChain(nodes, next, false);
  set({ nodes, walls, chain: next, dyn: DYN0 });
}
/** Çizim sürerken sahnede gösterilen grafik: dizi + imleçteki geçici duvar (köşeler canlı çözülür). */
function previewGraph(s: Pick<SpaceState, 'nodes' | 'walls' | 'chain' | 'cursor' | 'tool' | 'cfg'>): { g: Graph; temp: string | null } {
  const base = { g: { nodes: s.nodes, walls: s.walls }, temp: null };
  if (s.tool !== 'wall' || !s.chain || !s.cursor) return base;
  const ch = s.chain, p = s.cursor.p, lastId = ch.ids[ch.ids.length - 1];
  if (dist(p, ch.pts[ch.pts.length - 1]) < 1) return base;
  const nodes = { ...s.nodes }, walls = [...s.walls], tid = '__tmpw';
  if (ch.pts.length >= 3 && dist(p, ch.pts[0]) < 0.5) {
    walls.push({ id: tid, a: lastId, b: ch.ids[0], t: s.cfg.t, h: s.cfg.h });
    placeChain(nodes, ch, true);
  } else {
    const sn = s.cursor.snap, nid = s.cfg.justify === 'centre' && sn?.nodeId && sn.nodeId !== lastId && nodes[sn.nodeId] ? sn.nodeId : '__tmpn';
    if (nid === '__tmpn') nodes[nid] = { ...p };
    walls.push({ id: tid, a: lastId, b: nid, t: s.cfg.t, h: s.cfg.h });
    placeChain(nodes, { ...ch, pts: [...ch.pts, p], ids: [...ch.ids, nid], own: [...ch.own, nid === '__tmpn'] }, false);
  }
  return { g: { nodes, walls }, temp: tid };
}

// ── Düğüm taşıma (tutamak) ──
let gripDown: { x: number; y: number } | null = null;
export function beginMove(nodeId: string, wallId: string, at?: { x: number; y: number }) {
  const s = get(), w = s.walls.find(x => x.id === wallId);
  if (s.tool || !w || !s.nodes[nodeId]) return;
  pushUndo();
  const other = w.a === nodeId ? w.b : w.a;
  gripDown = at ?? null;
  set({ move: { nodeId, wallId, orig: { ...s.nodes[nodeId] }, anchor: s.nodes[other] ? { ...s.nodes[other] } : null, drag: false }, dyn: DYN0, cursor: null, hover: null });
}
export function commitMove() {
  const s = get(), m = s.move;
  if (!m) return;
  gripDown = null;
  const snap = s.cursor?.snap ?? null, nodes = { ...s.nodes };
  let walls = [...s.walls], target: string | null = null;
  // Başka bir düğümün üstüne bırakıldıysa ikisi birleşir; bir duvarın eksenine bırakıldıysa duvar bölünür (T birleşimi).
  if (snap?.nodeId && snap.nodeId !== m.nodeId && nodes[snap.nodeId]) target = snap.nodeId;
  else if (snap?.center && snap.wallId) target = splitWall(nodes, walls, snap.wallId, snap.p);
  if (target && target !== m.nodeId) { walls = walls.map(w => ({ ...w, a: w.a === m.nodeId ? target! : w.a, b: w.b === m.nodeId ? target! : w.b })); delete nodes[m.nodeId]; }
  walls = cleanWalls(nodes, walls);
  set({ nodes: prune(nodes, walls), walls, move: null, dyn: DYN0, cursor: null, sel: walls.some(w => w.id === s.sel) ? s.sel : null });
}
export function cancelMove() {
  const s = get(), m = s.move;
  if (!m) return;
  gripDown = null;
  set({ nodes: { ...s.nodes, [m.nodeId]: m.orig }, move: null, dyn: DYN0, cursor: null, undo: s.undo.slice(0, -1) });
}

// ── Seçili duvar düzenleme ──
/** Uzunluk / açı değişince oynayan uç: serbest uç (bağlı olmayan) — ikisi de bağlıysa b. */
function freeEnd(s: SpaceState, w: SpaceWall): { fixed: string; free: string } {
  const moveA = degreeOf(s.walls, w.b) > 1 && degreeOf(s.walls, w.a) === 1;
  return moveA ? { fixed: w.b, free: w.a } : { fixed: w.a, free: w.b };
}
export function setWallLength(id: string, L: number) {
  const s = get(), w = s.walls.find(x => x.id === id);
  if (!w || !(L > 1)) return;
  const { fixed, free } = freeEnd(s, w), f = s.nodes[fixed], d = unit(sub(s.nodes[free], f));
  pushUndo();
  set({ nodes: { ...s.nodes, [free]: add(f, mul(d, L)) } });
}
/** Açı: a → b yönünün +X'ten açısı. */
export function setWallAngle(id: string, deg: number) {
  const s = get(), w = s.walls.find(x => x.id === id);
  if (!w || !isFinite(deg)) return;
  const { fixed, free } = freeEnd(s, w), f = s.nodes[fixed], L = dist(s.nodes[w.a], s.nodes[w.b]);
  const a = (free === w.b ? deg : deg + 180) * RAD;
  pushUndo();
  set({ nodes: { ...s.nodes, [free]: add(f, mul(dirOf(a), L)) } });
}
export function patchWall(id: string, p: Partial<Pick<SpaceWall, 't' | 'h'>>) {
  const s = get();
  if (!s.walls.some(w => w.id === id)) return;
  pushUndo();
  set({ walls: s.walls.map(w => (w.id === id ? { ...w, ...p } : w)) });
}
export function deleteWall(id: string) {
  const s = get();
  if (!s.walls.some(w => w.id === id)) return;
  pushUndo();
  const walls = s.walls.filter(w => w.id !== id);
  set({ walls, nodes: prune(s.nodes, walls), sel: s.sel === id ? null : s.sel, hover: null });
}
export const selectWall = (id: string | null) => set({ sel: id, hover: null });
/** Ayar değişimi: kalınlık / referans çizgisi dizinin ortasında değişirse dizi orada biter (eski duvarlar kaymasın). */
export function setWallCfg(p: Partial<SpaceState['cfg']>) {
  const s = get();
  if (s.chain && (('t' in p && p.t !== s.cfg.t) || ('justify' in p && p.justify !== s.cfg.justify))) finishChain();
  set({ cfg: { ...get().cfg, ...p } });
  refreshCursor();
}

// ── Yakalama + imleç ──
function findSnap(raw: P2, tol: number, base: P2 | null, exW: Set<string>, exN: Set<string>, g: Graph, extra: P2[]): Snap | null {
  const app = useAppStore.getState();
  if (!app.snapEnabled) return null;
  const on = app.snapSettings as unknown as Record<string, boolean>;
  let best: Snap | null = null, bd = Infinity, bp = 9;
  const take = (s: Snap, pr: number) => {
    const d = dist(raw, s.p);
    if (d > tol || pr > bp || (pr === bp && d >= bd)) return;
    best = s; bd = d; bp = pr;
  };
  const ol = outlines(g);
  if (on.endpoint) {
    for (const [id, p] of Object.entries(g.nodes)) if (!exN.has(id)) take({ kind: 'endpoint', p, nodeId: id }, 0);
    for (const w of g.walls) if (!exW.has(w.id)) for (const p of ol.get(w.id)?.poly ?? []) take({ kind: 'endpoint', p }, 0);
    for (const p of extra) take({ kind: 'endpoint', p }, 0);
  }
  for (const w of g.walls) {
    if (exW.has(w.id)) continue;
    const a = g.nodes[w.a], b = g.nodes[w.b];
    if (!a || !b) continue;
    if (on.midpoint) take({ kind: 'midpoint', p: mul(add(a, b), 0.5), wallId: w.id, center: true }, 1);
    const o = ol.get(w.id), segs: [P2, P2, boolean][] = [[a, b, true], ...(o ? o.edges.slice(0, 2).map(e => [e[0], e[1], false] as [P2, P2, boolean]) : [])];
    for (const [p, q, c] of segs) {
      if (on.perpendicular && base) {
        const ab = sub(q, p), l2 = dot(ab, ab);
        if (l2 > 1) { const t = dot(sub(base, p), ab) / l2; if (t > 0.002 && t < 0.998) take({ kind: 'perpendicular', p: add(p, mul(ab, t)), wallId: w.id, center: c }, 2); }
      }
      if (on.nearest) take({ kind: 'nearest', p: closestOnSeg(raw, p, q), wallId: w.id, center: c }, 3);
    }
  }
  return best;
}
let lastRaw: { p: P2; tol: number; shift: boolean } | null = null;
/** İmleç: yakalama → (kilitli açı | ortho | polar) → (kilitli uzunluk | 1 mm'ye yuvarlanmış uzunluk). Düğüm taşınıyorsa düğüm de gelir. */
function cursorAt(raw: P2, tol: number, shift: boolean) {
  lastRaw = { p: raw, tol, shift };
  const s = get();
  if (!s.tool && !s.move) return;
  const base = s.move ? s.move.anchor : s.chain ? s.chain.pts[s.chain.pts.length - 1] : null;
  const exW = new Set<string>(), exN = new Set<string>();
  if (s.move) { exN.add(s.move.nodeId); for (const w of s.walls) if (w.a === s.move.nodeId || w.b === s.move.nodeId) exW.add(w.id); }
  const locked = s.dyn.len !== null || s.dyn.ang !== null;
  const snap = locked ? null : findSnap(raw, tol, base, exW, exN, { nodes: s.nodes, walls: s.walls }, s.chain ? s.chain.pts : []);
  let p: P2, track: Track | null = null;
  if (snap) p = { ...snap.p };
  else if (base) {
    const v = sub(raw, base);
    let a = Math.atan2(v.y, v.x), L = len(v);
    if (s.dyn.ang !== null) { a = s.dyn.ang * RAD; L = Math.max(0, dot(v, dirOf(a))); track = { from: base, ang: a, kind: 'lock' }; }
    else {
      const ortho = (useAppStore.getState().orthoMode === OrthoMode.ON) !== shift, aids = useDraft.getState().aids;
      if (ortho) { a = Math.round(a / (Math.PI / 2)) * (Math.PI / 2); L = dot(v, dirOf(a)); track = { from: base, ang: a, kind: 'ortho' }; }
      else if (aids.polar) {
        const d = a / RAD, q = Math.round(d / aids.polarStep) * aids.polarStep;
        if (Math.abs(d - q) < 3) { a = q * RAD; L = dot(v, dirOf(a)); track = { from: base, ang: a, kind: 'polar' }; }
      }
      if (!track) a = (Math.round((a / RAD) * 2) / 2) * RAD;
    }
    L = s.dyn.len ?? Math.max(0, Math.round(L));
    p = add(base, mul(dirOf(a), L));
  } else p = v2(Math.round(raw.x), Math.round(raw.y));
  set({ cursor: { p, snap, track, base } });
  if (s.move) { const id = s.move.nodeId; set(st => ({ nodes: { ...st.nodes, [id]: { ...p } } })); }
}
function refreshCursor() { if (lastRaw) cursorAt(lastRaw.p, lastRaw.tol, lastRaw.shift); }
/** Son çizilen parçanın yönü ("iki duvar arası" açı girişinin referansı). */
function prevAngle(): number | null {
  const s = get(), ch = s.chain;
  if (s.move || !ch || ch.pts.length < 2) return null;
  const a = ch.pts[ch.pts.length - 2], b = ch.pts[ch.pts.length - 1];
  return Math.atan2(b.y - a.y, b.x - a.x);
}
/** İki duvar arasındaki açı (iç açı; + sola, − sağa döner; 180 = düz devam). */
const cornerOf = (prev: number, a: number) => {
  const turn = (((a - prev) / RAD + 540) % 360) - 180;
  return Math.abs(turn) < 1e-6 ? 180 : Math.sign(turn) * (180 - Math.abs(turn));
};
const fromCorner = (prev: number, c: number) => prev + Math.sign(c || 1) * (180 - Math.abs(c)) * RAD;

// ── Klavye girişi (dinamik giriş) ──
const parseTyped = (t: string) => { const v = parseFloat(t.replace(',', '.')); return isFinite(v) ? v : null; };
function lockField(): boolean {
  const s = get(), v = parseTyped(s.dyn.typed);
  if (v === null) return false;
  if (s.dyn.field === 'len') { if (v <= 0) return false; set({ dyn: { ...s.dyn, len: v, typed: '' } }); }
  else {
    const prev = s.cfg.angle === 'corner' ? prevAngle() : null;
    set({ dyn: { ...s.dyn, ang: normDeg(prev !== null ? fromCorner(prev, v) / RAD : v), typed: '' } });
  }
  return true;
}
function placeCurrent() {
  const s = get(), base = s.move ? s.move.anchor : s.chain ? s.chain.pts[s.chain.pts.length - 1] : null;
  if (!base) return;
  let p = s.cursor?.p;
  if (!p || !lastRaw) { const a = (s.dyn.ang ?? 0) * RAD; p = add(base, mul(dirOf(a), s.dyn.len ?? 0)); }
  if (s.move) { if (s.cursor) commitMove(); return; }
  addPoint(p, null);
  refreshCursor();
}
function enterKey() {
  const s = get();
  if (s.dyn.typed) {
    const was = s.dyn.field;
    if (!lockField()) { set({ dyn: { ...s.dyn, typed: '' } }); return; }
    refreshCursor();
    if (was === 'ang' && get().dyn.len === null) { set(st => ({ dyn: { ...st.dyn, field: 'len' } })); return; }
    placeCurrent();
    return;
  }
  if (s.dyn.len !== null || s.dyn.ang !== null) { placeCurrent(); return; }
  if (s.move) commitMove();
  else if (s.chain) finishChain();
}
function tabKey() {
  const f = get().dyn.field;
  lockField();
  set(st => ({ dyn: { ...st.dyn, field: f === 'len' ? 'ang' : 'len', typed: '' } }));
  refreshCursor();
}
function escKey() {
  const s = get();
  if (s.dyn.typed || s.dyn.len !== null || s.dyn.ang !== null) { set({ dyn: DYN0 }); refreshCursor(); return; }
  if (s.move) { cancelMove(); return; }
  if (s.chain) { finishChain(); return; }
  exitSpaceTool();
}
function backKey() {
  const s = get();
  if (s.dyn.typed) { set({ dyn: { ...s.dyn, typed: s.dyn.typed.slice(0, -1) } }); return; }
  if (s.chain && !s.move) spaceUndo();
}
/** Başka bir araç (çizim komutu, ölçü, panel yerleştirme / taşıma …) sürerken duvar seçimi devreye girmez. */
function otherBusy(): boolean {
  const d = useDraft.getState();
  if (d.cmd || d.planePick || dimActive()) return true;
  const a = useAppStore.getState();
  return !!(a.panelMoveMode || a.panelRotateMode || a.faceExtrudeMode || a.raycastMode || a.volumePickMode || a.doorPickMode || a.backPickMode
    || a.plinthPickMode || a.quickBodyMode || a.drawerEdit || a.drawerFit || a.hingeFit || a.liftFit || a.hangerFit);
}
/* Klavye: modül yüklenirken pencereye YAKALAMA aşamasında bağlanır → komut satırının (Terminal) ve sahnenin dinleyicilerinden önce çalışır.
   Araç sürerken rakamlar dinamik girişe, Enter / Boşluk / Tab / Esc / C araca gider; F8 / F3 / F10 Terminal'de kalır (imleç kendini tazeler). */
function onKeyDown(e: KeyboardEvent) {
  const s = get(), t = e.target as HTMLElement | null;
  const inField = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  const ctrl = e.ctrlKey || e.metaKey, k = e.key;
  if (!s.tool && !s.move) {
    if (inField || e.altKey) return;
    const open = useDraft.getState().spaceOpen;
    if (s.sel && k === 'Delete') { eat(); deleteWall(s.sel); return; }
    if (s.sel && k === 'Escape') { eat(); selectWall(null); return; }
    if (ctrl && (open || s.sel)) {
      const z = k.toLowerCase() === 'z', y = k.toLowerCase() === 'y';
      if (z && !e.shiftKey && s.undo.length) { eat(); spaceUndo(); }
      else if ((y || (z && e.shiftKey)) && s.redo.length) { eat(); spaceRedo(); }
    }
    return;
  }
  if (inField || /^F\d+$/.test(k)) return;
  if (ctrl) {
    const l = k.toLowerCase();
    if (l === 'z') { eat(); if (s.move) cancelMove(); else spaceUndo(); }
    else if (l === 'y') { eat(); spaceRedo(); }
    return;
  }
  if (e.altKey) return;
  if (/^[0-9.,]$/.test(k) || k === '-') { eat(); set({ dyn: { ...s.dyn, typed: s.dyn.typed + k } }); return; }
  if (k === 'Backspace') { eat(); backKey(); return; }
  if (k === 'Tab') { eat(); tabKey(); return; }
  if (k === 'Enter' || k === ' ') { eat(); enterKey(); return; }
  if (k === 'Escape') { eat(); escKey(); return; }
  if ((k === 'c' || k === 'C') && s.chain && s.chain.pts.length >= 3) { eat(); closeChain(); return; }
  if (k.length === 1 || k === 'Delete') eat();   // öteki harfler komut satırına gitmesin
}
/* Fare: yine modül düzeyinde yakalama aşaması; işleyiciler sahne katmanınca kurulur (kamera / sahne orada). */
type PtrApi = { down: (e: PointerEvent) => void; move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; click: (e: MouseEvent) => void };
let ptr: PtrApi | null = null;
if (typeof window !== 'undefined') {
  const W = window as unknown as { __yagoSpaceOff?: () => void };
  W.__yagoSpaceOff?.();   // HMR: eski dinleyiciler düşer
  const h: Record<string, (e: Event) => void> = {
    keydown: e => onKeyDown(e as KeyboardEvent),
    pointerdown: e => ptr?.down(e as PointerEvent), pointermove: e => ptr?.move(e as PointerEvent),
    pointerup: e => ptr?.up(e as PointerEvent), click: e => ptr?.click(e as MouseEvent),
  };
  for (const [k, f] of Object.entries(h)) window.addEventListener(k, f, true);
  W.__yagoSpaceOff = () => { for (const [k, f] of Object.entries(h)) window.removeEventListener(k, f, true); };
}

// ── Durum çubuğu yönergesi + abonelikler ──
const gk = (k: string, t: string) => ({ k, t });
let guideOn = false;
function syncGuide() {
  const s = get(), app = useAppStore.getState();
  if (!s.tool && !s.move) { if (guideOn) { guideOn = false; app.setSceneExStatus(null); } return; }
  const n = s.chain?.pts.length ?? 0;
  const g: SceneToolStatus = s.move
    ? { label: 'Wall node', type: null, steps: ['Grip', 'Place'], step: 1, text: 'Move the node — click to place, or type a length (Tab: angle) and press Enter',
      keys: [gk('Click', 'place'), gk('Tab', 'length ↔ angle'), gk('F8', 'ortho'), gk('Esc', 'cancel')] }
    : !n ? { label: 'Wall', type: null, steps: ['Start', 'Next point', 'Finish'], step: 0, text: 'Click the start point of the wall',
      keys: [gk('F8', 'ortho'), gk('F3', 'snap'), gk('Esc', 'exit')] }
    : { label: 'Wall', type: null, steps: ['Start', 'Next point', 'Finish'], step: 1,
      text: `Next point — type a length, Tab for the angle${n >= 3 ? ' · C closes the room' : ''}`,
      keys: [gk('Enter', 'finish'), gk('Tab', 'length ↔ angle'), gk('Backspace', 'undo point'), ...(n >= 3 ? [gk('C', 'close')] : []), gk('Esc', 'end')] };
  guideOn = true;
  app.setSceneExStatus(g);
}
useSpace.subscribe((a, b) => { if (a.tool !== b.tool || a.move !== b.move || a.chain?.pts.length !== b.chain?.pts.length) syncGuide(); });
useAppStore.subscribe((a, b) => {
  if (a.orthoMode !== b.orthoMode || a.snapEnabled !== b.snapEnabled || a.snapSettings !== b.snapSettings) refreshCursor();
  if (a.drawerEdit && !b.drawerEdit && useDraft.getState().spaceOpen) setSpaceOpen(false);   // çekmece atölyesinde mekân paneli yok
});
useDraft.subscribe((a, b) => {
  if (a.aids.polar !== b.aids.polar || a.aids.polarStep !== b.aids.polarStep) refreshCursor();
  if (b.spaceOpen && !a.spaceOpen) { if (get().move) cancelMove(); if (get().tool) exitSpaceTool(); set({ hover: null }); }
});

// ═════════════════════════════════════════════════ 4. MALZEMELER ═════════════════════════════════════════════════
/* Malzemeler kodla üretilir (dosya / ağ yok, yayında sorun çıkarmaz), PBR düzeninde: renk + normal + pürüzlülük haritası.
   Duvar = ince rulo dokulu boyalı sıva (1024 px / 1200 mm), zemin = uzun tahtalı, damarlı, gözenekli, pahlı açık meşe parke (2048 px / 2400 mm),
   yağlı mat yüzey (vernik yok, düşük yansıma). UV milimetre cinsinden → doku ölçüsü gerçek.
   "Render" hissi: sahnenin güçlü ortam ışığı (4.0) mekân yüzeylerinde kısılır, yerine yumuşak bir stüdyo ortamı (PMREM) ışık ve yansıma verir;
   zeminde duvar diplerine doğru yumuşak gölgelenme (AO haritası) ve duvar dibinde koyulaşma var. Dolapların görünümü değişmez.
   Malzeme yöneticisi gelince `spaceMats().wall / floor` değiştirilecek. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lattice = (n: number, m: number, r: () => number) => { const a = new Float32Array(n * m); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
/** Kendini tekrarlayan değer gürültüsü (n × m ızgara). */
function vn(l: Float32Array, n: number, m: number, u: number, v: number) {
  const x0 = Math.floor(u), y0 = Math.floor(v);
  let fx = u - x0, fy = v - y0;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const xa = ((x0 % n) + n) % n, xb = (xa + 1) % n, ya = ((y0 % m) + m) % m, yb = (ya + 1) % m;
  const a = l[ya * n + xa], b = l[ya * n + xb], c = l[yb * n + xa], d = l[yb * n + xb];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
type Pbr = { map: HTMLCanvasElement; normal: HTMLCanvasElement; rough: HTMLCanvasElement };
type Fill = (x: number, y: number, out: { r: number; g: number; b: number; h: number; ro: number }) => void;
/** S × S doku: fill her piksel için renk (0..255), yükseklik (0..1), pürüzlülük (0..1) yazar; normal haritası yükseklikten türetilir.
 *  `slice` verilirse iş ~10 ms'lik dilimlere bölünür (arayüz donmaz): yüksek çözünürlüklü dokular böyle arka planda üretilir. */
function* pbrSteps(S: number, strength: number, fill: Fill): Generator<void, Pbr, void> {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cm = mk(), cn = mk(), cr = mk();
  const im = new ImageData(S, S), inn = new ImageData(S, S), ir = new ImageData(S, S), H = new Float32Array(S * S);
  const o = { r: 0, g: 0, b: 0, h: 0, ro: 0 };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      fill(x, y, o);
      const i = y * S + x, j = i * 4;
      im.data[j] = o.r; im.data[j + 1] = o.g; im.data[j + 2] = o.b; im.data[j + 3] = 255;
      ir.data[j] = ir.data[j + 1] = ir.data[j + 2] = o.ro * 255; ir.data[j + 3] = 255;
      H[i] = o.h;
    }
    yield;
  }
  // Normal (OpenGL düzeni, yeşil = doku yukarısı = tuvalin yukarısı); doku kendini tekrarlar → kenarlar sarılır.
  for (let y = 0; y < S; y++) { yield; for (let x = 0; x < S; x++) {
    const l = H[y * S + ((x - 1 + S) % S)], r = H[y * S + ((x + 1) % S)], u = H[((y - 1 + S) % S) * S + x], d = H[((y + 1) % S) * S + x];
    let nx = -(r - l) * strength, ny = -(u - d) * strength, nz = 1;
    const k = 1 / Math.hypot(nx, ny, nz); nx *= k; ny *= k; nz *= k;
    const j = (y * S + x) * 4;
    inn.data[j] = (nx * 0.5 + 0.5) * 255; inn.data[j + 1] = (ny * 0.5 + 0.5) * 255; inn.data[j + 2] = (nz * 0.5 + 0.5) * 255; inn.data[j + 3] = 255;
  } }
  cm.getContext('2d')!.putImageData(im, 0, 0); cn.getContext('2d')!.putImageData(inn, 0, 0); cr.getContext('2d')!.putImageData(ir, 0, 0);
  return { map: cm, normal: cn, rough: cr };
}
/** Hemen (eşzamanlı) üretim. */
function pbrNow(S: number, f: { strength: number; fill: Fill }): Pbr {
  const g = pbrSteps(S, f.strength, f.fill);
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}
/** Arka planda üretim: ~10 ms'lik dilimler, aralarda arayüz çizilir. */
function pbrLater(S: number, f: { strength: number; fill: Fill }): Promise<Pbr> {
  const g = pbrSteps(S, f.strength, f.fill);
  return new Promise(done => {
    const run = () => {
      const t0 = performance.now();
      for (;;) { const r = g.next(); if (r.done) { done(r.value); return; } if (performance.now() - t0 > 10) break; }
      setTimeout(run, 0);
    };
    run();
  });
}
const PLASTER_MM = 1200, OAK_MM = 2400;
/** Boyalı sıva: çok hafif büyük ölçekli ton dalgası + ince rulo (portakal kabuğu) dokusu; renk neredeyse düz, derinliği ışık verir. */
function plasterFill(S: number): { strength: number; fill: Fill } {
  const r = rng(7);
  const L1 = lattice(3, 3, r), L2 = lattice(7, 7, r), F1 = lattice(110, 110, r), F2 = lattice(230, 230, r), F3 = lattice(420, 420, r);
  const base = [238, 233, 225];
  return { strength: 2.2 * S / 1024, fill: (x, y, o) => {
    const u = x / S, v = y / S;
    const low = 0.6 * vn(L1, 3, 3, u * 3, v * 3) + 0.4 * vn(L2, 7, 7, u * 7, v * 7);
    const peel = 0.55 * vn(F1, 110, 110, u * 110, v * 110) + 0.3 * vn(F2, 230, 230, u * 230, v * 230) + 0.15 * vn(F3, 420, 420, u * 420, v * 420);
    const sh = 0.975 + (low - 0.5) * 0.045 + (peel - 0.5) * 0.018;
    o.r = base[0] * sh; o.g = base[1] * sh; o.b = base[2] * sh;
    o.h = peel * 0.9 + low * 0.1;
    o.ro = 0.86 + (peel - 0.5) * 0.08;
  } };
}
/** Açık meşe parke: 200 mm genişlikte, 700–2400 mm boylu tahtalar (sıra başına rastgele kaydırma); her tahtanın kendi tonu, damar akışı,
 *  yarısında düz biçilmiş (katedral) halka deseni, uzamış gözenekler ve iki yanında ince pah. Doku 2400 mm'de bir kendini tekrarlar. */
function oakFill(S: number): { strength: number; fill: Fill } {
  const ROWS = 12, r = rng(23), pxmm = S / OAK_MM, bev = 2.6 * S / 2048;
  const patterns = [[2400], [1200, 1200], [1500, 900], [1700, 700], [1000, 1400], [800, 800, 800], [1600, 800]];
  const rows = Array.from({ length: ROWS }, () => {
    const pat = patterns[Math.floor(r() * patterns.length)], off = Math.floor(r() * S);
    const cuts: number[] = []; let acc = 0;
    for (const p of pat) { acc += p * pxmm; cuts.push(acc); }
    return { off, cuts, boards: pat.map(() => ({ tone: r(), ring: r() < 0.55, rc: 0.25 + r() * 0.5, rf: 5 + r() * 5, rs: r() * 50, ga: r() * 40 })) };
  });
  const W1 = lattice(5, 30, r), G1 = lattice(8, 240, r), G2 = lattice(24, 700, r), P1 = lattice(260, 1300, r), K = lattice(6, 6, r);
  const pale = [224, 196, 154], honey = [188, 142, 92];
  const RH = S / ROWS;
  return { strength: 3.2 * S / 2048, fill: (x, y, o) => {
    const row = Math.floor(y / RH), R = rows[row], ly = y - row * RH, xs = (x - R.off + S * 2) % S;
    let k = 0; while (k < R.cuts.length - 1 && xs >= R.cuts[k]) k++;
    const x0 = k ? R.cuts[k - 1] : 0, Lb = R.cuts[k] - x0, lx = xs - x0, B = R.boards[k];
    const u = xs / S, v = y / S, warp = vn(W1, 5, 30, u * 5 + B.ga, v * 30) * 2.4;
    const streak = 0.62 * vn(G1, 8, 240, u * 8 + B.ga, v * 240 + warp * 3) + 0.38 * vn(G2, 24, 700, u * 24 + B.ga, v * 700 + warp * 9);
    let ring = 0;
    if (B.ring) {
      const t = lx / Lb - B.rc, c = (ly / RH - 0.5) * 2.2 + t * t * 3.2 + warp * 0.12;
      ring = Math.pow(0.5 + 0.5 * Math.sin((c * B.rf + B.rs) * Math.PI * 2), 3.5);
    }
    const pore = smooth(0.78, 0.96, vn(P1, 260, 1300, u * 260 + B.ga * 7, v * 1300 + warp * 6));
    const mott = vn(K, 6, 6, u * 6, v * 6);
    const tone = clamp(B.tone * 0.85 + (mott - 0.5) * 0.25, 0, 1);
    let sh = 0.8 + streak * 0.3 - ring * 0.13 - pore * 0.2;
    let h = 0.55 + (streak - 0.5) * 0.08 - ring * 0.03 - pore * 0.22, ro = 0.72 + pore * 0.14 + ring * 0.03;   // yağlı mat parke: güneş / pencere yansıması parlama yapmaz
    // Pah: tahta kenarına 2.5 px kala yüzey aşağı kıvrılır, birleşim çizgisi koyu.
    const e = Math.min(ly, RH - 1 - ly, lx, Lb - 1 - lx);
    if (e < bev) { const q = 1 - e / bev; h -= q * q * 0.5; sh *= 1 - q * 0.32; ro = Math.max(ro, 0.7 * q + ro * (1 - q)); }
    for (let c = 0; c < 3; c++) { const b = pale[c] + (honey[c] - pale[c]) * tone; if (c === 0) o.r = b * sh; else if (c === 1) o.g = b * sh; else o.b = b * sh; }
    o.h = h; o.ro = ro;
  } };
}
const HATCH_U = { uGap: { value: 7 }, uW: { value: 0.6 } };
/** Üstten bakışta duvar kesiti: ekran uzayında 45° tarama (yakınlaştırmayla sıklaşmaz, CAD'deki gibi). */
function hatchMat(ink: string, fill: string) {
  return new THREE.ShaderMaterial({
    uniforms: { uInk: { value: new THREE.Color(ink) }, uFill: { value: new THREE.Color(fill) }, uGap: HATCH_U.uGap, uW: HATCH_U.uW },
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uInk; uniform vec3 uFill; uniform float uGap; uniform float uW;
      void main(){
        float d = mod(gl_FragCoord.x - gl_FragCoord.y, uGap), k = min(d, uGap - d);
        gl_FragColor = vec4(mix(uFill, uInk, 1.0 - smoothstep(uW, uW + 1.0, k)), 1.0);
        #include <colorspace_fragment>
      }`,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
}
/** Mekân yüzeylerinde sahnenin ortam ışığı kısılır (düz, çizgi film gibi görünmesin); eksik ışığı ortam haritası (PMREM) verir. */
const AMBIENT_K = 0.22;
function spaceLit<M extends THREE.Material>(m: M): M {
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
      'vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', `vec3 irradiance = getAmbientLightIrradiance( ambientLightColor ) * ${AMBIENT_K.toFixed(2)};`));
  };
  m.customProgramCacheKey = () => `yago-space-lit-${AMBIENT_K}`;
  return m;
}
type WallLook = 'base' | 'hover' | 'sel' | 'temp';
type Mats = { wall: Record<WallLook, THREE.MeshStandardMaterial>; hatch: Record<WallLook, THREE.ShaderMaterial>; floor: THREE.MeshPhysicalMaterial; swatch: { wall: string; floor: string } };
let MATS: Mats | null = null;
export function spaceMats(): Mats {
  if (MATS) return MATS;
  const tex = (c: HTMLCanvasElement, srgb: boolean, rep: number) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / rep, 1 / rep); t.anisotropy = 16;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return t;
  };
  const swatch = (c: HTMLCanvasElement, sx: number, sy: number) => {
    const o = document.createElement('canvas'); o.width = 120; o.height = 72;
    o.getContext('2d')!.drawImage(c, 0, 0, sx, sy, 0, 0, 120, 72);
    return o.toDataURL('image/png');
  };
  // Önce düşük çözünürlük (anında, ~60 ms), ardından yüksek çözünürlük (1024 / 2048 px) arka planda dilim dilim → aynı dokulara yazılır.
  const pl = pbrNow(256, plasterFill(256)), oak = pbrNow(512, oakFill(512));
  const plMap = tex(pl.map, true, PLASTER_MM), plNor = tex(pl.normal, false, PLASTER_MM), plRough = tex(pl.rough, false, PLASTER_MM);
  const wall = (emissive: number, opacity = 1) => spaceLit(new THREE.MeshStandardMaterial({
    color: '#e9e3d9', map: plMap, normalMap: plNor, normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: plRough, roughness: 1, metalness: 0,
    vertexColors: true, envMapIntensity: 0.75,
    // Yüzler derinlikte hafif geri itilir → 3B kontur çizgileri (edgeless) yüzle kavga etmeden üstte kalır (zemin daha da geride).
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    emissive: new THREE.Color('#ea580c'), emissiveIntensity: emissive, transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
  }));
  const floorMap = tex(oak.map, true, OAK_MM), floorNor = tex(oak.normal, false, OAK_MM), floorRough = tex(oak.rough, false, OAK_MM);
  const upgrade = async () => {
    // Ölçü değiştiği için GPU dokusu baştan kurulur (önce dispose, sonra yeni kaynak): aynı dokuya büyük görüntü yazmak (texSubImage)
    // taşma hatası verir ve doku sessizce düşük çözünürlükte kalırdı.
    const swap = (t: THREE.Texture, c: HTMLCanvasElement) => { t.dispose(); t.source = new THREE.Source(c); t.needsUpdate = true; };
    const hp = await pbrLater(1024, plasterFill(1024));
    swap(plMap, hp.map); swap(plNor, hp.normal); swap(plRough, hp.rough);
    const hf = await pbrLater(2048, oakFill(2048));
    swap(floorMap, hf.map); swap(floorNor, hf.normal); swap(floorRough, hf.rough);
    if (MATS) MATS.swatch = { wall: swatch(hp.map, 300, 180), floor: swatch(hf.map, 700, 420) };
    useSpace.setState(st => ({ show: { ...st.show } }));   // panelin örnek görselleri yenilensin
  };
  setTimeout(() => void upgrade(), 50);
  const wallBase = wall(0), wallHover = wall(0.12), wallSel = wall(0.3);
  // Realtime render: üzerine gelme / seçim görünümleri izde temel duvar malzemesiyle çizilir (vurgu değişince sahne yeniden kurulmaz).
  // Render eşi: aynı dokular, kabartma çok hafif — güneş yalayınca iri pütür değil boyalı sıva görünsün; ortam ışığını render sahnesinden alır.
  const wallRt = wall(0); wallRt.normalScale.setScalar(0.16); wallRt.envMapIntensity = 1;
  wallBase.userData.rtBase = wallRt; wallHover.userData.rtBase = wallBase; wallSel.userData.rtBase = wallBase;
  MATS = {
    wall: { base: wallBase, hover: wallHover, sel: wallSel, temp: wall(0.12, 0.62) },
    hatch: { base: hatchMat('#78716c', '#f1ede6'), hover: hatchMat('#c2410c', '#f8ece0'), sel: hatchMat('#ea580c', '#fcdcc4'), temp: hatchMat('#ea580c', '#fff6ee') },
    // Zemin: kalınlığı yok; derinlikte geri itilir → aynı düzlemdeki gövde altları / duvar dipleri her zaman önde (z-fight yok).
    floor: spaceLit(new THREE.MeshPhysicalMaterial({
      color: '#ece0cf', map: floorMap, normalMap: floorNor, normalScale: new THREE.Vector2(0.8, 0.8),
      // Vernik (clearcoat) YOK, yansıma gücü düşük: kamera dönerken zeminde ışık patlaması / parlama görünmez; aydınlanma aynı kalır.
      roughnessMap: floorRough, roughness: 1, metalness: 0, specularIntensity: 0.35, envMapIntensity: 0.55,
      polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 6,
    })),
    swatch: { wall: swatch(pl.map, 75, 45), floor: swatch(oak.map, 175, 105) },
  };
  return MATS;
}
/** Mekân için yumuşak stüdyo ortamı: sıcak beyaz kubbe (yukarısı aydınlık, aşağısı koyu) + iki büyük ışık panosu (pencere / tavan).
 *  Bir kez üretilir; duvar ve zemin malzemelerine bağlanır (dolapların malzemesine dokunmaz). */
let ENV: THREE.Texture | null = null;
function spaceEnv(gl: THREE.WebGLRenderer): THREE.Texture {
  if (ENV) return ENV;
  const sc = new THREE.Scene(), dome = new THREE.SphereGeometry(10, 48, 24), pos = dome.getAttribute('position'), col: number[] = [];
  const top = new THREE.Color('#d9d6d0'), hor = new THREE.Color('#9c958b'), low = new THREE.Color('#3a3631'), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 10;
    if (y >= 0) c.copy(hor).lerp(top, Math.pow(y, 0.6)); else c.copy(hor).lerp(low, Math.min(1, -y * 1.8));
    col.push(c.r, c.g, c.b);
  }
  dome.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  sc.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (w: number, h: number, at: [number, number, number], k: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k * 0.97, k * 0.92), side: THREE.DoubleSide }));
    m.position.set(...at); m.lookAt(0, 0, 0); sc.add(m);
  };
  panel(7, 4.5, [7.5, 3, 4.5], 4.2);   // pencere (sağ ön) — yüzleri ayıran ana yön
  panel(8, 8, [0, 9.2, 0], 1.3);       // tavan
  panel(4, 2.5, [-8, 1.5, -3], 0.5);   // zayıf dolgu
  const pm = new THREE.PMREMGenerator(gl);
  ENV = pm.fromScene(sc, 0.035).texture;
  pm.dispose();
  return ENV;
}
/** Zemin AO haritası: duvar konturları zeminin sınır kutusuna çizilip bulanıklaştırılır → duvar diplerine doğru yumuşak koyulaşma. */
function floorAo(floor: P2[], walls: P2[][]): THREE.CanvasTexture | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of floor) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const W = x1 - x0, H = y1 - y0;
  if (!(W > 1 && H > 1)) return null;
  const k = 512 / Math.max(W, H), cw = Math.max(8, Math.ceil(W * k)), ch = Math.max(8, Math.ceil(H * k));
  const a = document.createElement('canvas'), b = document.createElement('canvas');
  a.width = b.width = cw; a.height = b.height = ch;
  const ca = a.getContext('2d')!, cb = b.getContext('2d')!;
  ca.fillStyle = '#fff'; ca.fillRect(0, 0, cw, ch); ca.fillStyle = '#000';
  for (const poly of walls) {
    ca.beginPath();
    poly.forEach((p, i) => { const X = (p.x - x0) * k, Y = (y1 - p.y) * k; if (i) ca.lineTo(X, Y); else ca.moveTo(X, Y); });
    ca.closePath(); ca.fill();
  }
  cb.fillStyle = '#fff'; cb.fillRect(0, 0, cw, ch);
  cb.filter = `blur(${Math.max(1.5, 300 * k).toFixed(1)}px)`;
  cb.drawImage(a, 0, 0);
  const t = new THREE.CanvasTexture(b);
  t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  // Zeminin UV'si plan milimetresidir: harita kendi dönüşümüyle sınır kutusuna oturur (flipY: tuvalin altı = en küçük y).
  t.repeat.set(1 / (cw / k), 1 / (ch / k)); t.offset.set(-x0 / (cw / k), -y0 / (ch / k));
  return t;
}

// ═════════════════════════════════════════════════ 5. SAHNE KATMANI ═════════════════════════════════════════════════
const COL = { edge: '#3f3a36', ink: '#292524', accent: '#ea580c', track: '#0f766e', ref: '#a8a29e', dim: '#57534e' };
const keyOf = (poly: P2[]) => poly.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(';');
const shapeOf = (poly: P2[]) => new THREE.Shape(poly.map(p => new THREE.Vector2(p.x, p.y)));
function worldPerPixel(camera: THREE.Camera, h: number, at: THREE.Vector3) {
  const pc = camera as THREE.PerspectiveCamera;
  if (pc.isPerspectiveCamera) return (2 * Math.tan((pc.fov * RAD) / 2) * pc.position.distanceTo(at)) / Math.max(h, 1);
  const oc = camera as THREE.OrthographicCamera;
  return (oc.top - oc.bottom) / (oc.zoom || 1) / Math.max(h, 1);
}
type WallProps = { id: string; poly: P2[]; pk: string; h: number; look: WallLook; top: boolean };
/** Duvar katısı + yükseklik boyunca hafif gölgelenme (dipte zemine değen koyuluk, yukarı doğru açılır) — düz beyaz blok gibi durmasın. */
function wallGeometry(poly: P2[], h: number) {
  const g = new THREE.ExtrudeGeometry(shapeOf(poly), { depth: h, bevelEnabled: false, curveSegments: 1 });
  const pos = g.getAttribute('position'), col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i), t = clamp(z / Math.max(h, 1), 0, 1);
    const c = 0.8 + 0.2 * Math.sqrt(t) - (z < 60 ? 0.06 * (1 - z / 60) : 0);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = c;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const WallMesh: React.FC<WallProps> = React.memo(({ id, poly, pk, h, look, top }) => {
  const geo = useMemo(() => wallGeometry(poly, h), [pk, h]);   // eslint-disable-line react-hooks/exhaustive-deps
  const flat = useMemo(() => (top ? new THREE.ShapeGeometry(shapeOf(poly)) : null), [pk, top]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Seçili / üzerine gelinen duvarın konturu (katının kenarları): seçili = kalın turuncu + arkada kalan kenarlar soluk (duvar başka bir
  // şeyin arkasında kalsa da seçili olduğu anlaşılır); üzerine gelinen = ince açık turuncu.
  const ring = look === 'sel' || look === 'hover';
  const edges = useMemo(() => {
    if (!ring) return null;
    const e = new THREE.EdgesGeometry(geo, 25), a = e.getAttribute('position'), out: [number, number, number][] = [];
    for (let i = 0; i < a.count; i++) out.push([a.getX(i), a.getY(i), a.getZ(i)]);
    e.dispose();
    return out;
  }, [geo, ring]);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => flat?.dispose(), [flat]);
  const m = spaceMats();
  return (
    // Plan (x, y) → dünya (x, z = −y); katı yerel +Z'ye (yukarı) çekilir.
    <group rotation-x={-Math.PI / 2}>
      <mesh geometry={geo} material={m.wall[look]} receiveShadow userData={{ spaceWall: id }} renderOrder={look === 'temp' ? 3 : 0} />
      {flat && <mesh geometry={flat} position-z={h + 1} material={m.hatch[look]} userData={{ spaceWall: id }} renderOrder={2} />}
      {edges && !top && (
        <>
          <Line points={edges} segments color={COL.accent} lineWidth={look === 'sel' ? 2.6 : 1.5} renderOrder={6} transparent opacity={look === 'sel' ? 1 : 0.7} />
          {look === 'sel' && <Line points={edges} segments color={COL.accent} lineWidth={1.2} depthTest={false} renderOrder={7} transparent opacity={0.3}
            dashed dashSize={60} gapSize={45} />}
        </>
      )}
    </group>
  );
}, (a, b) => a.pk === b.pk && a.h === b.h && a.look === b.look && a.top === b.top && a.id === b.id);
/** Zemin: kendi AO haritalı malzeme kopyası (duvar diplerinde yumuşak gölgelenme). */
const FloorMesh: React.FC<{ poly: P2[]; walls: P2[][] }> = React.memo(({ poly, walls = [] }) => {
  const k = keyOf(poly), wk = walls.map(keyOf).join('|');
  const geo = useMemo(() => new THREE.ShapeGeometry(shapeOf(poly)), [k]);   // eslint-disable-line react-hooks/exhaustive-deps
  const mat = useMemo(() => {
    const m = spaceLit(spaceMats().floor.clone());
    m.aoMap = floorAo(poly, walls); m.aoMapIntensity = 1;
    return m;
  }, [k, wk]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => { mat.aoMap?.dispose(); mat.dispose(); }, [mat]);
  return <mesh geometry={geo} material={mat} rotation-x={-Math.PI / 2} receiveShadow userData={{ spaceFloor: true }} />;
}, (a, b) => {
  // Eski sürümden kalan (walls'suz) props ile karşılaştırılırsa da çökmesin.
  const wa = a.walls ?? [], wb = b.walls ?? [];
  return keyOf(a.poly ?? []) === keyOf(b.poly ?? []) && wa.length === wb.length && wa.every((w, i) => keyOf(w) === keyOf(wb[i]));
});

/** Ölçü etiketi: tıklanınca yazılır (onCommit varsa), Enter onaylar, Esc vazgeçer. Html ayrı bir React kökünde çizilir → kontrollü
 *  input orada tuş kaçırır; giriş kontrolsüzdür, değer onayda okunur. */
const DimLabel: React.FC<{ at: THREE.Vector3; text: string; tone: 'ink' | 'accent'; onCommit?: (v: number) => void; title?: string }> = ({ at, text, tone, onCommit, title }) => {
  const [edit, setEdit] = useState(false);
  const closed = useRef(false);
  const done = (el: HTMLInputElement, ok: boolean) => {
    if (closed.current) return;
    closed.current = true;
    const v = parseTyped(el.value);
    if (ok && v !== null && v > 0) onCommit?.(v);
    setEdit(false);
  };
  return (
    <Html position={at} center zIndexRange={[44, 0]} style={{ pointerEvents: onCommit ? 'auto' : 'none' }}>
      {edit ? (
        <input autoFocus className="sp-dim-in" defaultValue={text} onBlur={e => done(e.currentTarget, true)} onFocus={e => e.currentTarget.select()}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') done(e.currentTarget, true); if (e.key === 'Escape') done(e.currentTarget, false); }} />
      ) : (
        <button type="button" className={`sp-dim ${tone}${onCommit ? ' edit' : ''}`} title={title}
          onPointerDown={e => e.stopPropagation()} onClick={() => { if (onCommit) { closed.current = false; setEdit(true); } }}>{text}</button>
      )}
    </Html>
  );
};
/** Mimari ölçü çizgisi: uzatma çizgileri + 45° işaretler + etiket. side = ölçünün duvardan uzaklığı (dünya, işaretli). */
const DimRun: React.FC<{ a: P2; b: P2; side: number; gap: number; y: number; wpp: number; color: string; text: string; tone: 'ink' | 'accent';
  onCommit?: (v: number) => void; title?: string }> = ({ a, b, side, gap, y, wpp, color, text, tone, onCommit, title }) => {
  const d = unit(sub(b, a)), n = mul(leftN(d), Math.sign(side) || 1), off = Math.abs(side);
  const pa = add(a, mul(n, off)), pb = add(b, mul(n, off)), tk = mul(unit(add(d, n)), 4.5 * wpp);
  const ext = (p: P2): [number, number, number][] => [a3(add(p, mul(n, gap)), y), a3(add(p, mul(n, off + 6 * wpp)), y)];
  const segs: [number, number, number][] = [
    ...ext(a), ...ext(b), a3(pa, y), a3(pb, y),
    a3(sub(pa, tk), y), a3(add(pa, tk), y), a3(sub(pb, tk), y), a3(add(pb, tk), y),
  ];
  return (
    <>
      <Line points={segs} segments color={color} lineWidth={1} depthTest={false} renderOrder={1100} transparent />
      <DimLabel at={w3(mul(add(pa, pb), 0.5), y)} text={text} tone={tone} onCommit={onCommit} title={title} />
    </>
  );
};
const Grip: React.FC<{ at: THREE.Vector3; live: boolean; onDown: (e: React.PointerEvent) => void }> = ({ at, live, onDown }) => (
  <Html position={at} center zIndexRange={[45, 0]} style={{ pointerEvents: live ? 'auto' : 'none' }}>
    <div className={`sp-grip${live ? '' : ' moving'}`} onPointerDown={onDown} title="Move this node — drag, or click then click the new place (type a length for an exact size)" />
  </Html>
);
const WallTip: React.FC = () => {
  const cursor = useSpace(s => s.cursor), dyn = useSpace(s => s.dyn), move = useSpace(s => !!s.move), started = useSpace(s => !!s.chain);
  const corner = useSpace(s => s.cfg.angle === 'corner');
  if (!cursor) return null;
  const base = cursor.base, text = move ? 'Node' : started ? 'Next point' : 'Start point';
  if (!base) return <div style={TIP_BOX}><span style={{ color: '#706b65' }}>{text}</span><span style={{ fontFamily: MONO_FONT, color: '#1c1917' }}>{fmtMm(cursor.p.x)}, {fmtMm(cursor.p.y)}</span></div>;
  const L = dist(base, cursor.p), a = Math.atan2(cursor.p.y - base.y, cursor.p.x - base.x), prev = corner ? prevAngle() : null;
  const shownAng = prev !== null ? cornerOf(prev, a) : normDeg(a / RAD);
  return (
    <div style={TIP_BOX}>
      <span style={{ color: '#706b65' }}>{text}</span>
      <span style={tipField(dyn.field === 'len', dyn.len !== null)}>{dyn.field === 'len' && dyn.typed ? dyn.typed : fmtMm(dyn.len ?? L)}</span>
      <span style={tipField(dyn.field === 'ang', dyn.ang !== null)}>{dyn.field === 'ang' && dyn.typed ? dyn.typed : fmtDeg(shownAng)}</span>
      {prev !== null && <span style={{ fontSize: 9.5, color: '#a8a29e', letterSpacing: '0.04em' }}>CORNER</span>}
    </div>
  );
};
/** Açı yayı: taban noktada referans yönden (X ekseni ya da önceki duvar) çizilen yöne. */
const AngleArc: React.FC<{ at: P2; from: number; to: number; y: number; wpp: number; label: string }> = ({ at, from, to, y, wpp, label }) => {
  let sweep = to - from;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  while (sweep <= -Math.PI) sweep += 2 * Math.PI;
  const r = 34 * wpp, n = Math.max(6, Math.ceil(Math.abs(sweep) / (6 * RAD)));
  const arc = Array.from({ length: n + 1 }, (_, i) => a3(add(at, mul(dirOf(from + (sweep * i) / n), r)), y));
  const ref: [number, number, number][] = [a3(at, y), a3(add(at, mul(dirOf(from), r * 1.6)), y)];
  if (Math.abs(sweep) < 0.5 * RAD) return null;
  return (
    <>
      <Line points={ref} color={COL.ref} lineWidth={1} dashed dashSize={3 * wpp} gapSize={2.5 * wpp} depthTest={false} renderOrder={1100} transparent />
      <Line points={arc} color={COL.accent} lineWidth={1.2} depthTest={false} renderOrder={1100} transparent />
      <Html position={w3(add(at, mul(dirOf(from + sweep / 2), r + 16 * wpp)), y)} center zIndexRange={[44, 0]} style={{ pointerEvents: 'none' }}>
        <span className="sp-ang">{label}</span>
      </Html>
    </>
  );
};

export const SpaceLayer: React.FC = () => {
  const camera = useThree(s => s.camera), gl = useThree(s => s.gl), scene = useThree(s => s.scene), size = useThree(s => s.size);
  const controls = useThree(s => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  const nodes = useSpace(s => s.nodes), walls = useSpace(s => s.walls), tool = useSpace(s => s.tool), chain = useSpace(s => s.chain);
  const cursor = useSpace(s => s.cursor), cfg = useSpace(s => s.cfg), floor = useSpace(s => s.floor), show = useSpace(s => s.show);
  const sel = useSpace(s => s.sel), hover = useSpace(s => s.hover), move = useSpace(s => s.move);
  const [wpp, setWpp] = useState(1);
  const [top, setTop] = useState(false);
  const group = useRef<THREE.Group>(null);
  const live = useRef({ camera, scene, wpp, group });
  live.current = { camera, scene, wpp, group };

  const dg = useMemo(() => previewGraph({ nodes, walls, chain, cursor, tool, cfg }), [nodes, walls, chain, cursor, tool, cfg]);
  const ol = useMemo(() => outlines(dg.g), [dg]);
  const floors = useMemo(() => (floor.on && dg.g.walls.length ? floorsOf(dg.g, floor.over) : []), [dg, floor]);   // geçici duvar dahil: zemin çizerken büyür
  const wallPolys = useMemo(() => dg.g.walls.map(w => ol.get(w.id)?.poly).filter((p): p is P2[] => !!p), [dg, ol]);
  // Mekân ortamı (yansıma + yumuşak ışık) bir kez üretilip duvar / zemin malzemelerine bağlanır.
  useMemo(() => {
    if (!dg.g.walls.length) return;
    const env = spaceEnv(gl), m = spaceMats();
    for (const x of [...Object.values(m.wall), m.floor]) if (x.envMap !== env) { x.envMap = env; x.needsUpdate = true; }
  }, [gl, dg.g.walls.length > 0]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Üstten bakış (plan) algısı + piksel başına dünya ölçüsü; tarama sıklığı ekran pikseline bağlı.
  const tmp = useMemo(() => new THREE.Vector3(), []), wppRef = useRef(1), topRef = useRef(false);
  useFrame(({ clock }) => {
    const isTop = camera.getWorldDirection(tmp).y < -0.985;
    if (isTop !== topRef.current) { topRef.current = isTop; setTop(isTop); }
    const w = worldPerPixel(camera, size.height, controls?.target ?? tmp.set(0, 0, 0));
    if (Math.abs(w - wppRef.current) / wppRef.current > 0.06) { wppRef.current = w; setWpp(w); }
    const dpr = gl.getPixelRatio();
    HATCH_U.uGap.value = 7 * dpr; HATCH_U.uW.value = 0.55 * dpr;
    if (sel) spaceMats().wall.sel.emissiveIntensity = 0.26 + 0.09 * Math.sin(clock.elapsedTime * 3.2);   // seçili duvar hafifçe "nefes alır"
  });
  const busy = !!tool || !!move;
  useEffect(() => {
    const el = gl.domElement;
    if (busy) { el.style.cursor = 'crosshair'; return () => { el.style.cursor = ''; }; }
    if (hover) { el.style.cursor = 'pointer'; return () => { el.style.cursor = ''; }; }
    return undefined;
  }, [gl, busy, hover]);

  // Fare (modül düzeyindeki yakalama dinleyicisi buraya düşer): çizim, düğüm taşıma, boştayken duvar seçimi / vurgusu.
  useEffect(() => {
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let rightDown: { x: number; y: number } | null = null, leftDown: { x: number; y: number; wall: string | null } | null = null;
    // swallow: ardından gelen click yutulur. downEaten: pointerdown yutulduysa pointerup da yutulur — yutulmadıysa (duvar seçimi)
    // pointerup yörünge kontrolüne MUTLAKA ulaşmalı, yoksa kontrol sürüklemede kalır ve kamera fareyle dönmeye devam eder.
    let swallow = false, downEaten = false, raf = 0;
    const ray = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, live.current.camera);
      return rc.ray;
    };
    const ground = (e: MouseEvent): P2 | null => {
      const r = ray(e);
      if (Math.abs(r.direction.y) < 1e-6) return null;
      const t = -r.origin.y / r.direction.y;
      if (t <= 0) return null;
      const w = r.origin.clone().addScaledVector(r.direction, t);
      return v2(w.x, -w.z);
    };
    const tol = () => 10 * live.current.wpp;
    const inCube = (e: MouseEvent) => { const r = el.getBoundingClientRect(); return Math.hypot(e.clientX - (r.right - 125), e.clientY - (r.bottom - 155)) < 80; };
    const stop = (e: Event) => e.stopPropagation();
    const shown = (o: THREE.Object3D | null) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
    const solid = (o: THREE.Object3D) => {
      const any = o as THREE.Object3D & { isMesh?: boolean; isLine2?: boolean; isLineSegments2?: boolean; material?: THREE.Material | THREE.Material[] };
      if (!any.isMesh || any.isLine2 || any.isLineSegments2 || o.userData.spaceFloor || !shown(o)) return false;
      const m = any.material;
      if (!m || Array.isArray(m)) return true;
      return m.type !== 'ShadowMaterial' && !(m.transparent && m.opacity < 0.5);
    };
    /** İmlecin altındaki duvar — önünde başka bir katı (gövde, panel) yoksa. */
    const wallAt = (e: MouseEvent): string | null => {
      const L = live.current, grp = L.group.current;
      if (!grp || !get().show.wall) return null;
      ray(e);
      rc.camera = L.camera;
      const h0 = rc.intersectObject(grp, true).find(h => h.object.userData.spaceWall);
      if (!h0) return null;
      const occ = rc.intersectObjects(L.scene.children.filter(o => o !== grp), true).find(h => solid(h.object));
      return occ && occ.distance < h0.distance - 1 ? null : (h0.object.userData.spaceWall as string);
    };
    ptr = {
      move: e => {
        const s = get();
        if (s.tool || s.move) {
          if (s.move && gripDown && !s.move.drag && Math.hypot(e.clientX - gripDown.x, e.clientY - gripDown.y) > 5) set({ move: { ...s.move, drag: true } });
          if (e.target !== el) return;
          const g = ground(e);
          if (g) cursorAt(g, tol(), e.shiftKey);
          if (e.buttons === 0) stop(e);   // gövde / panel vurguları tetiklenmesin
          return;
        }
        if (e.buttons !== 0 || e.target !== el) return;
        if (!s.walls.length || !(useDraft.getState().spaceOpen || s.sel) || otherBusy()) { if (s.hover) set({ hover: null }); return; }
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; const id = wallAt(e); if (id !== get().hover) set({ hover: id }); });
      },
      down: e => {
        if (e.target !== el || inCube(e)) return;
        const s = get();
        if (s.move) {
          if (e.button === 2) { rightDown = { x: e.clientX, y: e.clientY }; return; }
          if (e.button !== 0) return;
          const g = ground(e);
          if (g) cursorAt(g, tol(), e.shiftKey);
          commitMove(); swallow = true; downEaten = true; stop(e);
          return;
        }
        if (s.tool) {
          if (e.button === 2) { rightDown = { x: e.clientX, y: e.clientY }; return; }
          if (e.button !== 0) return;
          const g = ground(e);
          if (g) { cursorAt(g, tol(), e.shiftKey); const c = get().cursor; if (c) addPoint(c.p, c.snap); refreshCursor(); }
          swallow = true; downEaten = true; stop(e);
          return;
        }
        if (e.button === 0 && !otherBusy()) leftDown = { x: e.clientX, y: e.clientY, wall: s.walls.length && s.show.wall ? wallAt(e) : null };
      },
      up: e => {
        const s = get();
        if (e.button === 2 && rightDown) {
          const still = Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y) < 5;
          rightDown = null;
          if (still) { if (s.move) commitMove(); else if (s.tool && s.chain) finishChain(); }   // sağ tık (sürüklemeden) = Enter
        }
        if (e.button === 0 && s.move?.drag) { commitMove(); swallow = true; }   // tutamak sürüklenip bırakıldı
        if (e.button === 0 && s.move) gripDown = null;
        if (e.button === 0 && leftDown && !s.tool && !s.move) {
          const still = Math.hypot(e.clientX - leftDown.x, e.clientY - leftDown.y) < 5, w = leftDown.wall;
          if (still && w) { selectWall(w); swallow = true; }
          else if (still && s.sel) selectWall(null);
        }
        if (e.button === 0) leftDown = null;
        if (downEaten && e.button === 0) { stop(e); downEaten = false; }
      },
      click: e => { if (swallow) { stop(e); swallow = false; } },
    };
    return () => { ptr = null; cancelAnimationFrame(raf); };
  }, [gl]);

  // ── çizimler ──
  const lookOf = (id: string): WallLook => (id === dg.temp ? 'temp' : id === sel || id === move?.wallId ? 'sel' : id === hover ? 'hover' : 'base');
  const strokes = useMemo(() => {
    if (!top) return null;
    const by: Record<'base' | 'accent', [number, number, number][]> = { base: [], accent: [] };
    for (const w of dg.g.walls) {
      const o = ol.get(w.id), k = lookOf(w.id) === 'base' ? 'base' : 'accent';
      if (o) for (const [p, q] of o.edges) by[k].push(a3(p, w.h + 1.5), a3(q, w.h + 1.5));
    }
    return by;
  }, [top, dg, ol, sel, hover, move]);   // eslint-disable-line react-hooks/exhaustive-deps
  // 3B kontur (edgeless): duvar kütlesinin dış hatları ince koyu çizgiyle — alt ve üst kenarlar + köşe dikmeleri. Birleşim dikişleri
  // (gönye yüzleri) ve düz devam eden noktalar (T bağlantısında bölünmüş duvarın arka yüzü) çizilmez → duvarlar tek kütle gibi okunur.
  const outline3d = useMemo(() => {
    if (top) return null;
    const pts: [number, number, number][] = [], LIFT = 0.6;
    const corners = new Map<string, { p: P2; h: number; dirs: P2[] }>();
    const at = (p: P2, q: P2, h: number) => {
      const k = `${Math.round(p.x * 2)},${Math.round(p.y * 2)}`;
      let c = corners.get(k);
      if (!c) corners.set(k, (c = { p, h, dirs: [] }));
      c.h = Math.max(c.h, h); c.dirs.push(unit(sub(q, p)));
    };
    for (const w of dg.g.walls) {
      const o = ol.get(w.id);
      if (o) for (const [p, q] of o.edges) {
        if (dist(p, q) < 0.5) continue;
        pts.push(a3(p, LIFT), a3(q, LIFT), a3(p, w.h), a3(q, w.h));
        at(p, q, w.h); at(q, p, w.h);
      }
    }
    for (const c of corners.values()) {
      const straight = c.dirs.length === 2 && dot(c.dirs[0], c.dirs[1]) < -0.9995;
      if (!straight) pts.push(a3(c.p, LIFT), a3(c.p, c.h));
    }
    return pts;
  }, [top, dg, ol]);

  const selWall = sel ? walls.find(w => w.id === sel) ?? null : null;
  const centroid = useMemo(() => {
    const ps = Object.values(nodes);
    return ps.length ? mul(ps.reduce((a, p) => add(a, p), v2(0, 0)), 1 / ps.length) : v2(0, 0);
  }, [nodes]);
  /** Ölçü duvarın dışına (odanın merkezinden uzağa) yazılır. */
  const dimFor = (w: SpaceWall, tone: 'ink' | 'accent', editable: boolean) => {
    const a = nodes[w.a], b = nodes[w.b];
    if (!a || !b) return null;
    const mid = mul(add(a, b), 0.5), n = leftN(unit(sub(b, a))), s = dot(n, sub(centroid, mid)) > 0 ? -1 : 1;
    return (
      <DimRun key={`d${w.id}`} a={a} b={b} side={s * (w.t / 2 + 24 * wpp)} gap={w.t / 2 + 3 * wpp} y={w.h + 3} wpp={wpp} color={tone === 'accent' ? COL.accent : COL.dim}
        text={fmtMm(dist(a, b))} tone={tone} title={editable ? 'Wall length — click to type a new length' : undefined}
        onCommit={editable ? v => setWallLength(w.id, v) : undefined} />
    );
  };
  const grips = (w: SpaceWall) => [w.a, w.b].map(id => nodes[id] && (
    <Grip key={`g${id}`} at={w3(nodes[id], w.h + 3)} live={!move} onDown={e => {
      e.stopPropagation(); e.preventDefault();
      if (get().move) { commitMove(); return; }
      beginMove(id, w.id, { x: e.clientX, y: e.clientY });
    }} />
  ));

  const yTop = cfg.h + 3, base = cursor?.base ?? null;
  const drawing = tool === 'wall' && !!cursor;
  const segLen = base && cursor ? dist(base, cursor.p) : 0;
  const curAng = base && cursor ? Math.atan2(cursor.p.y - base.y, cursor.p.x - base.x) : 0;
  const prevA = drawing && cfg.angle === 'corner' ? prevAngle() : null;
  const trackLen = wpp * 6000;
  const moveWalls = move ? walls.filter(w => w.a === move.nodeId || w.b === move.nodeId) : [];

  return (
    <>
      {show.floor && floors.map((f, i) => <FloorMesh key={i} poly={f} walls={wallPolys} />)}
      {show.wall && (
        <group ref={group}>
          {dg.g.walls.map(w => {
            const o = ol.get(w.id);
            return o ? <WallMesh key={w.id} id={w.id} poly={o.poly} pk={keyOf(o.poly)} h={w.h} look={lookOf(w.id)} top={top} /> : null;
          })}
        </group>
      )}
      {show.wall && outline3d && outline3d.length > 0 && <Line points={outline3d} segments color={COL.edge} lineWidth={1} renderOrder={4} transparent opacity={0.82} />}
      {show.wall && strokes && strokes.base.length > 0 && <Line points={strokes.base} segments color={COL.ink} lineWidth={1.3} renderOrder={4} />}
      {show.wall && strokes && strokes.accent.length > 0 && <Line points={strokes.accent} segments color={COL.accent} lineWidth={1.8} renderOrder={5} />}

      {/* Seçili duvar: uzunluk ölçüsü (tıklanınca yazılır) + uç tutamakları; taşınırken bağlı duvarların canlı ölçüleri. */}
      {show.wall && selWall && !move && dimFor(selWall, 'accent', true)}
      {show.wall && selWall && !tool && grips(selWall)}
      {move && moveWalls.map(w => dimFor(w, 'accent', false))}
      {move && !selWall && moveWalls[0] && grips(moveWalls[0])}

      {/* Çizim: referans çizgisi (tıklanan noktalar), izleme çizgisi, açı yayı, canlı uzunluk, yakalama işareti, imleç yanındaki giriş. */}
      {drawing && chain && (
        <Line points={[...chain.pts, ...(cursor && segLen > 0.5 ? [cursor.p] : [])].map(p => a3(p, yTop))} color={COL.accent} lineWidth={1.2} dashed
          dashSize={6 * wpp} gapSize={4 * wpp} depthTest={false} renderOrder={1101} transparent />
      )}
      {(drawing || move) && cursor?.track && (
        <Line points={[a3(cursor.track.from, yTop), a3(add(cursor.track.from, mul(dirOf(cursor.track.ang), trackLen)), yTop)]} color={COL.track} lineWidth={1}
          dashed dashSize={3 * wpp} gapSize={3 * wpp} depthTest={false} renderOrder={1100} transparent opacity={0.75} />
      )}
      {drawing && base && segLen > 40 * wpp && (
        <>
          <AngleArc at={base} from={prevA !== null ? prevA + Math.PI : 0} to={curAng} y={yTop} wpp={wpp}
            label={fmtDeg(prevA !== null ? Math.abs(cornerOf(prevA, curAng)) : normDeg(curAng / RAD))} />
          {/* Ölçü, duvar gövdesinin OLMADIĞI yana yazılır (sol yüz kipinde gövde sağda kalır, sağ yüz kipinde solda). */}
          <DimRun a={base} b={cursor!.p} side={(cfg.justify === 'right' ? -1 : 1) * ((cfg.justify === 'centre' ? cfg.t / 2 : 0) + 22 * wpp)}
            gap={3 * wpp} y={yTop} wpp={wpp} color={COL.accent} text={fmtMm(segLen)} tone="accent" />
        </>
      )}
      {(drawing || move) && cursor?.snap && (
        <Html position={w3(cursor.snap.p, yTop)} center zIndexRange={[46, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, transform: 'translateY(9px)' }}>
            <SnapGlyph kind={cursor.snap.kind} />
            <span style={{ ...TIP_BOX, padding: '1px 5px', fontSize: 9.5, color: COL.track, fontWeight: 600 }}>{SNAP_LABEL[cursor.snap.kind]}</span>
          </div>
        </Html>
      )}
      {(drawing || move) && cursor && (
        <Html position={w3(cursor.p, 0)} zIndexRange={[47, 0]} style={{ pointerEvents: 'none', transform: 'translate(20px, 18px)' }}><WallTip /></Html>
      )}
    </>
  );
};

// ═════════════════════════════════════════════════ 6. SPACE PANELİ ═════════════════════════════════════════════════
const SPACE_CSS = `
  .sp-grid{display:grid;gap:8px}
  .sp-tool{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;width:50px;height:50px;padding:0;border:none;
    border-radius:7px;background:transparent;color:#292524;cursor:pointer;outline:none;font:500 9.5px ${UI_FONT};letter-spacing:0.02em;
    transition:background .12s,color .12s,box-shadow .12s,transform .12s}
  .sp-tool:hover{background:rgba(0,0,0,0.045);color:#1c1917;transform:translateY(-1px)}
  .sp-tool:active{transform:scale(0.95)}
  .sp-tool.on{background:#fff;color:#ea580c;box-shadow:0 0 0 1px rgba(234,88,12,0.38),0 2px 6px -2px rgba(234,88,12,0.35);transform:none}
  .sp-tool.on::after{content:'';position:absolute;top:5px;right:5px;width:5px;height:5px;border-radius:50%;background:#ea580c;animation:sp-pulse 1.4s ease-in-out infinite}
  .sp-tool.soon{color:#a8a29e}
  .sp-tool.soon:hover{background:rgba(0,0,0,0.03);color:#78716c;transform:none}
  .sp-tool.soon span.yi{opacity:.6}
  @keyframes sp-pulse{0%,100%{box-shadow:0 0 0 0 rgba(234,88,12,0.45)}50%{box-shadow:0 0 0 4px rgba(234,88,12,0)}}
  .sp-field{display:flex;flex-direction:column;gap:4px;min-width:0}
  .sp-field .dp-num{width:100%;box-sizing:border-box}
  .sp-art{display:block;width:100%;border-radius:8px;background:#fbfaf7;box-shadow:0 0 0 1px #e9e4dc}
  .sp-art .zone{cursor:pointer}
  .sp-art .zone:hover rect{fill:rgba(234,88,12,0.06)}
  .sp-row{display:flex;align-items:center;gap:8px;min-height:30px}
  .sp-swatch{flex:1;min-width:0;display:flex;align-items:center;gap:8px;padding:4px;border-radius:8px;background:#fff;box-shadow:0 0 0 1px #e6e1d9}
  .sp-swatch img{width:42px;height:28px;border-radius:5px;object-fit:cover;box-shadow:inset 0 0 0 1px rgba(0,0,0,0.06)}
  .sp-swatch b{display:block;font:600 11px ${UI_FONT};color:#1c1917}
  .sp-swatch small{display:block;font:500 9.5px ${UI_FONT};color:#9c9590;letter-spacing:0.04em;text-transform:uppercase}
  .sp-layer{display:flex;align-items:center;gap:8px;height:30px;padding:0 4px 0 9px;border-radius:7px;background:#fff;box-shadow:0 0 0 1px #e6e1d9}
  .sp-layer i{width:10px;height:10px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(0,0,0,0.12);flex-shrink:0}
  .sp-layer span{flex:1;min-width:0;font:500 11.5px ${UI_FONT};color:#1c1917;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .sp-layer em{font:500 10px ${UI_FONT};font-style:normal;color:#9c9590}
  .sp-eye{width:26px;height:24px;display:flex;align-items:center;justify-content:center;border:none;border-radius:6px;background:transparent;color:#57534e;cursor:pointer;outline:none}
  .sp-eye:hover{background:rgba(0,0,0,0.05);color:#1c1917}
  .sp-eye.off{color:#c4bdb4}
  .sp-del{display:flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 11px;border:none;border-radius:7px;background:#fff;
    box-shadow:0 0 0 1px #f1d5cc;color:#b91c1c;font:500 12px ${UI_FONT};cursor:pointer;outline:none;transition:box-shadow .12s,background .12s}
  .sp-del:hover{background:#fef2f0;box-shadow:0 0 0 1px #e8b4a8}
  .sp-grip{width:11px;height:11px;border-radius:2.5px;background:#fff;box-shadow:0 0 0 1.6px #ea580c,0 1px 3px rgba(40,30,20,0.35);cursor:move;
    transition:transform .12s,background .12s}
  .sp-grip:hover{transform:scale(1.35);background:#ea580c}
  .sp-grip.moving{background:#ea580c;transform:scale(1.15)}
  .sp-dim{border:none;padding:1px 6px;border-radius:5px;font:600 11px ${MONO_FONT};white-space:nowrap;background:rgba(253,252,250,0.95);
    box-shadow:0 0 0 1px rgba(60,50,40,0.16),0 2px 6px -2px rgba(40,30,20,0.25);color:#44403c;outline:none}
  .sp-dim.accent{color:#c2410c;box-shadow:0 0 0 1px rgba(234,88,12,0.45),0 2px 6px -2px rgba(234,88,12,0.3)}
  .sp-dim.edit{cursor:text}
  .sp-dim.edit:hover{background:#fff7ed}
  .sp-dim-in{width:70px;padding:2px 6px;border:none;border-radius:5px;outline:none;text-align:center;font:600 11px ${MONO_FONT};color:#1c1917;background:#fff;
    box-shadow:0 0 0 1.5px #ea580c,0 0 0 4px rgba(234,88,12,0.15)}
  .sp-ang{display:inline-block;padding:0 4px;border-radius:4px;font:600 10px ${MONO_FONT};color:#c2410c;background:rgba(253,252,250,0.92);white-space:nowrap}
`;
if (typeof document !== 'undefined') {
  const el = document.getElementById('yago-space-css') ?? Object.assign(document.createElement('style'), { id: 'yago-space-css' });
  el.textContent = SPACE_CSS;
  if (!el.parentNode) document.head.appendChild(el);
}

type ToolDef = { id: string; icon: IconName; label: string; desc: string; ready: boolean };
const TOOL_GROUPS: { cap: string; tools: ToolDef[] }[] = [
  { cap: 'Walls', tools: [{ id: 'wall', icon: 'space-wall', label: 'Wall', desc: 'Wall — click points in plan, type lengths and angles', ready: true }] },
  { cap: 'Structure', tools: [
    { id: 'column', icon: 'space-column', label: 'Column', desc: 'Column — comes in the next step', ready: false },
    { id: 'beam', icon: 'space-beam', label: 'Beam', desc: 'Beam — comes in the next step', ready: false }] },
  { cap: 'Openings', tools: [
    { id: 'door', icon: 'space-door', label: 'Door', desc: 'Door opening — comes in the next step', ready: false },
    { id: 'window', icon: 'space-window', label: 'Window', desc: 'Window — comes in the next step', ready: false }] },
  { cap: 'Recesses', tools: [
    { id: 'ledge', icon: 'space-ledge', label: 'Ledge', desc: 'Ledge (set) — comes in the next step', ready: false },
    { id: 'niche', icon: 'space-niche', label: 'Niche', desc: 'Niche — comes in the next step', ready: false }] },
];
type Hint = { title: string; key?: string } | null;
type TipFn = (title: string, key?: string) => { onMouseEnter: () => void; onMouseLeave: () => void };

/** Sayı kutusu: başlık üstte, birim sağda; Enter / odak kaybı onaylar. */
const NumField: React.FC<{ cap: string; value: number; unit: string; onCommit: (v: number) => void; min?: number; tip?: ReturnType<TipFn>; deg?: boolean }> =
  ({ cap, value, unit, onCommit, min = 0, tip, deg }) => {
    const shown = deg ? String(Math.round(value * 10) / 10) : fmtMm(value);
    const [txt, setTxt] = useState(shown);
    useEffect(() => setTxt(shown), [shown]);
    const commit = () => { const v = parseTyped(txt); if (v !== null && (deg || v > min) && v !== value) onCommit(v); else setTxt(shown); };
    return (
      <div className="sp-field" {...tip}>
        <span className="dp-cap">{cap}</span>
        <label className="dp-num">
          <input value={txt} onChange={e => setTxt(e.target.value)} onBlur={commit} onFocus={e => e.target.select()}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setTxt(shown); (e.target as HTMLInputElement).blur(); } }} />
          <span>{unit}</span>
        </label>
      </div>
    );
  };

/** Referans çizgisi seçimi — plan kesiti: duvar şeridi (taralı), çizim yönü oku ve kesikli referans çizgisi; şeride tıklayarak da seçilir. */
const JustifyArt: React.FC<{ value: Justify; t: number; onPick: (j: Justify) => void }> = ({ value, t, onPick }) => {
  const [hov, setHov] = useState<Justify | null>(null);
  const Y = { left: 24, centre: 37, right: 50 } as const, y = Y[value];
  const zones: [Justify, number, number][] = [['left', 6, 30.5], ['centre', 30.5, 43.5], ['right', 43.5, 68]];
  return (
    <svg viewBox="0 0 236 74" className="sp-art" aria-hidden>
      <defs>
        <pattern id="sp-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="#a8a29e" strokeWidth="1" />
        </pattern>
      </defs>
      <rect x="30" y="24" width="176" height="26" fill="#f3efe8" />
      <rect x="30" y="24" width="176" height="26" fill="url(#sp-hatch)" />
      <path d="M30 24H206M30 50H206" stroke="#44403c" strokeWidth="1.4" />
      <path d="M30 24V50M206 24V50" stroke="#44403c" strokeWidth="0.8" />
      <path d="M17 24V50M14 24h6M14 50h6" stroke="#9c9590" strokeWidth="0.9" />
      <text x="13" y="40.5" fontSize="8.5" fontFamily={MONO_FONT} fill="#78716c" textAnchor="end" transform="rotate(-90 13 37)">{fmtMm(t)}</text>
      {hov && hov !== value && <line x1="22" y1={Y[hov]} x2="214" y2={Y[hov]} stroke="#d6a487" strokeWidth="1.2" strokeDasharray="4 3" />}
      <line x1="22" y1={y} x2="212" y2={y} stroke="#ea580c" strokeWidth="1.6" strokeDasharray="6 3.5" style={{ transition: 'all .25s cubic-bezier(.4,0,.2,1)' }} />
      <circle cx="30" cy={y} r="3.2" fill="#fff" stroke="#ea580c" strokeWidth="1.6" style={{ transition: 'all .25s cubic-bezier(.4,0,.2,1)' }} />
      <path d={`M212 ${y - 4}l7 4-7 4z`} fill="#ea580c" style={{ transition: 'all .25s cubic-bezier(.4,0,.2,1)' }} />
      <text x="118" y="16" fontSize="8" fontFamily={UI_FONT} fill="#9c9590" textAnchor="middle" letterSpacing="0.06em">LEFT FACE</text>
      <text x="118" y="66" fontSize="8" fontFamily={UI_FONT} fill="#9c9590" textAnchor="middle" letterSpacing="0.06em">RIGHT FACE</text>
      {zones.map(([j, a, b]) => (
        <g key={j} className="zone" onClick={() => onPick(j)} onMouseEnter={() => setHov(j)} onMouseLeave={() => setHov(null)}>
          <rect x="4" y={a} width="228" height={b - a} rx="4" fill="transparent" />
        </g>
      ))}
    </svg>
  );
};
const AngleGlyph: React.FC<{ corner: boolean }> = ({ corner }) => (
  <svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden>
    {corner ? <><path d="M2 12h8l5-9" /><path d="M7 12a3 3 0 0 1 4.6-2.4" strokeWidth="1" /></> : <><path d="M2 12h14" strokeDasharray="2 2" strokeWidth="1" /><path d="M2 12l11-9" /><path d="M8 12a6 6 0 0 0-1.2-3.7" strokeWidth="1" /></>}
  </svg>
);

/* SOL SEKME ŞERİDİ: yandan açılan panellerin dikey sekmeleri, sol kenarda alt alta (Space / Sketch sekmesinin görünümü, aynada).
   Şerit açık panelin sağ kenarına yapışır ve onunla birlikte kayar. Aynı anda tek panel açık: biri açılınca öteki kapanır.
   İleride yeni yan panel eklemek = SIDE_TABS'a bir satır. Çekmece atölyesinde gizli (orada şerit atölyenin parçası). */
type SideKey = 'edit' | 'space' | 'sketch';
const SIDE_TABS: { key: SideKey; label: string; title: string }[] = [
  { key: 'edit', label: 'Edit', title: 'Parameters, assembly and accessories' },
  { key: 'space', label: 'Space', title: 'Space tools — walls, floor' },
  { key: 'sketch', label: 'Sketch', title: 'Sketch tools' },
];
const SIDE_CSS = `
  .sd-tabs{position:absolute;top:0;display:flex;flex-direction:column;justify-content:center;gap:6px;width:26px;pointer-events:none;
    transition:left ${PANEL_SLIDE_MS}ms cubic-bezier(0.4,0,0.2,1)}
  .sd-tab{position:relative;width:26px;height:92px;padding:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
    background:${P.bg};border:1px solid ${P.group};border-left:none;border-radius:0 11px 11px 0;cursor:pointer;outline:none;pointer-events:auto;
    transition:transform .22s cubic-bezier(0.4,0,0.2,1),box-shadow .22s,background .15s;
    box-shadow:2px 1px 8px rgba(40,30,20,0.09),0.5px 0 1px rgba(40,30,20,0.05),inset 0 0.5px 0 rgba(255,255,255,0.95)}
  .sd-tab span{writing-mode:vertical-rl;transform:rotate(180deg);font:600 10px ${UI_FONT};letter-spacing:0.2em;text-transform:uppercase;color:${P.body};transition:color .15s}
  .sd-tab i{width:5px;height:5px;border-radius:50%;background:${P.accent};box-shadow:0 0 0 3px rgba(234,88,12,0.15)}
  .sd-tab:hover{box-shadow:4px 3px 16px rgba(40,30,20,0.16),1.5px 0 4px rgba(40,30,20,0.10),inset 0 0.5px 0 rgba(255,255,255,0.95)}
  .sd-tab:hover span{color:${P.accent}}
  .sd-tab.shut:hover{transform:translateX(3px)}
  .sd-tab.open{background:#fff;border-color:${P.border}}
  .sd-tab.open span{color:${P.accent}}
  .sd-tab.open::before{content:'';position:absolute;right:-1px;top:16px;bottom:16px;width:2px;border-radius:2px;background:linear-gradient(180deg,transparent,#f97316 50%,transparent)}
  .sd-tab:focus-visible{box-shadow:0 0 0 2px rgba(234,88,12,0.35)}
`;
export const SideTabs: React.FC = () => {
  const sb = useAppStore(s => s.sidebarInset), win = useAppStore(s => !!s.drawerEdit);
  const space = useDraft(s => s.spaceOpen), sketch = useDraft(s => s.panelOpen);
  const sketchCmd = useDraft(s => !!s.cmd), spaceBusy = useSpace(s => !!s.tool || !!s.move);
  const chromeBottom = useChrome().bottom;
  const open: SideKey | null = sb > 0 ? 'edit' : space ? 'space' : sketch ? 'sketch' : null;
  // Tek yuva: Space / Sketch açılınca sola yaslı şerit kapanır; şerit açılınca (sekme, gövdeye çift tık) Space / Sketch kapanır.
  // Çekmece atölyesinde dokunulmaz (Sketch orada atölyenin içinde, şerit atölyenin ayar sütunu).
  const prev = useRef({ sb, space, sketch });
  useEffect(() => {
    const p = prev.current;
    prev.current = { sb, space, sketch };
    if (useAppStore.getState().drawerEdit) return;
    if ((space && !p.space) || (sketch && !p.sketch)) { if (sb > 0) useAppStore.getState().requestSidebarClose(); return; }
    if (sb > 0 && !(p.sb > 0)) { if (space) setSpaceOpen(false); if (sketch) setPanelOpen(false); }
  }, [sb, space, sketch]);
  if (win) return null;
  const left = open === 'edit' ? sb : open ? PANEL_W : 0;
  const click = (k: SideKey) => {
    const st = useAppStore.getState();
    if (k === open) {
      if (k === 'edit') st.requestSidebarClose(); else if (k === 'space') setSpaceOpen(false); else setPanelOpen(false);
      return;
    }
    if (k === 'edit') { setSpaceOpen(false); setPanelOpen(false); st.requestSidebarOpen(); }
    else { if (sb > 0) st.requestSidebarClose(); if (k === 'space') setSpaceOpen(true); else setPanelOpen(true); }
  };
  return (
    <div data-side-tabs="" className="sd-tabs" style={{ left: `min(${left}px, calc(100% - 26px))`, bottom: chromeBottom, zIndex: 45 }}>
      <style>{SIDE_CSS}</style>
      {SIDE_TABS.map(t => {
        const on = t.key === open, busy = t.key === 'sketch' ? sketchCmd : t.key === 'space' ? spaceBusy : false;
        return (
          <button key={t.key} type="button" className={`sd-tab ${on ? 'open' : 'shut'}`} onClick={() => click(t.key)} aria-expanded={on}
            title={on ? `Close — ${t.title}` : t.title}>
            <span>{t.label}</span>
            {busy && <i />}
          </button>
        );
      })}
    </div>
  );
};

export const SpacePanel: React.FC = () => {
  const open = useDraft(s => s.spaceOpen), other = useDraft(s => s.panelOpen), shown = useDraft(s => s.spaceOpen || (!s.panelOpen && s.dockLast === 'space'));
  const drawer = useAppStore(s => !!s.drawerEdit), chromeBottom = useChrome().bottom;
  const tool = useSpace(s => s.tool), cfg = useSpace(s => s.cfg), floor = useSpace(s => s.floor), show = useSpace(s => s.show), layers = useSpace(s => s.layers);
  const walls = useSpace(s => s.walls), nodes = useSpace(s => s.nodes), sel = useSpace(s => s.sel), chain = useSpace(s => !!s.chain), move = useSpace(s => !!s.move);
  const accessoryLayers = useAppStore(s => s.accessoryLayers);
  const ortho = useAppStore(s => s.orthoMode) === OrthoMode.ON, toggleOrtho = useAppStore(s => s.toggleOrthoMode);
  const snapOn = useAppStore(s => s.snapEnabled), setSnapOn = useAppStore(s => s.setSnapEnabled);
  const snapSettings = useAppStore(s => s.snapSettings), toggleSnap = useAppStore(s => s.toggleSnapSetting);
  const polar = useDraft(s => s.aids.polar), polarStep = useDraft(s => s.aids.polarStep);
  const [hint, setHint] = useState<Hint>(null);
  const hintOff = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepHint = () => { if (hintOff.current) { clearTimeout(hintOff.current); hintOff.current = null; } };
  const dropHint = () => { keepHint(); hintOff.current = setTimeout(() => { hintOff.current = null; setHint(null); }, 90); };
  useEffect(() => keepHint, []);
  const tip: TipFn = (title, key) => ({ onMouseEnter: () => { keepHint(); setHint({ title, key }); }, onMouseLeave: dropHint });
  const mats = useMemo(() => (open ? spaceMats() : null), [open]);   // dokular ilk açılışta üretilir
  if (drawer) return null;

  const selWall = sel ? walls.find(w => w.id === sel) ?? null : null;
  const selLen = selWall && nodes[selWall.a] && nodes[selWall.b] ? dist(nodes[selWall.a], nodes[selWall.b]) : 0;
  const selAng = selWall && nodes[selWall.a] && nodes[selWall.b] ? normDeg(Math.atan2(nodes[selWall.b].y - nodes[selWall.a].y, nodes[selWall.b].x - nodes[selWall.a].x) / RAD) : 0;
  const total = walls.reduce((n, w) => n + (nodes[w.a] && nodes[w.b] ? dist(nodes[w.a], nodes[w.b]) : 0), 0);
  const area = floor.on && walls.length ? floorsOf({ nodes, walls }, floor.over).reduce((n, f) => n + Math.abs(areaOf(f)), 0) : 0;
  const layerOf = (id: string | null) => accessoryLayers.find(l => l.id === id) ?? null;
  const run = (t: ToolDef) => {
    if (!t.ready) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (tool === t.id) exitSpaceTool(); else startWallTool();
  };
  const prompt = move ? 'Move the node — click to place · type a length, Tab for the angle'
    : tool ? (chain ? 'Next point — type a length · Tab angle · Enter finish · C close' : 'Click the start point of the wall') : null;
  const readout = hint
    ? <><span style={{ flex: 1, minWidth: 0, color: P.ink, fontWeight: 600, overflowWrap: 'anywhere' }}>{hint.title}</span>
      {hint.key && <kbd style={{ flexShrink: 0, font: `500 10px/16px ${MONO_FONT}`, color: '#c2410c', background: 'rgba(234,88,12,0.08)', padding: '0 5px', borderRadius: 4 }}>{hint.key}</kbd>}</>
    : prompt
      ? <><i style={{ width: 6, height: 6, margin: '5px 0', borderRadius: '50%', background: P.accent, flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, color: P.mute, overflowWrap: 'anywhere' }}>{prompt}</span></>
      : walls.length
        ? <span style={{ color: P.mute }}><b style={{ color: P.ink, fontWeight: 600 }}>{walls.length}</b> wall{walls.length === 1 ? '' : 's'} · <b style={{ color: P.ink, fontWeight: 600 }}>{(total / 1000).toFixed(2)}</b> m
          {area > 0 && <> · floor <b style={{ color: P.ink, fontWeight: 600 }}>{(area / 1e6).toFixed(2)}</b> m²</>}</span>
        : <span style={{ color: P.faint }}>Start with Wall — the view turns to plan.</span>;
  const snapKinds: [SnapKind, string][] = [['endpoint', 'Endpoint'], ['midpoint', 'Midpoint'], ['perpendicular', 'Perpendicular'], ['nearest', 'Nearest']];

  return (
    <div className="dp-root" style={{
      position: 'absolute', top: 0, left: 0, bottom: chromeBottom, width: PANEL_W, zIndex: open ? 36 : 35, pointerEvents: 'none',
      transform: open || other ? 'translateX(0)' : `translateX(-${PANEL_W}px)`, transition: `transform ${PANEL_SLIDE_MS}ms cubic-bezier(0.4,0,0.2,1)`,
    }}>
      <style>{PANEL_CSS}</style>
      {/* Açma sekmesi sol sekme şeridinde (SideTabs). */}
      <div style={{
        display: 'flex', flexDirection: 'column', height: '100%', background: P.bg, borderRight: `1px solid ${P.border}`, visibility: shown ? 'visible' : 'hidden',
        pointerEvents: 'auto', boxShadow: open ? '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)' : 'none',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 40, padding: '0 6px 0 14px', background: P.head, borderBottom: `1px solid ${P.soft}`, flexShrink: 0 }}>
          <span style={{ color: P.accent, display: 'flex' }}><Icon name="space" size={20} /></span>
          <span style={{ fontSize: 12.5, fontWeight: 600, letterSpacing: '0.01em' }}>Space</span>
          <span style={{ fontSize: 10.5, fontWeight: 500, color: tool ? '#c2410c' : P.mute, background: tool ? 'rgba(234,88,12,0.08)' : 'rgba(60,50,40,0.06)', padding: '2px 7px', borderRadius: 99, whiteSpace: 'nowrap' }}>
            {tool ? 'Drawing walls' : walls.length ? `${walls.length} wall${walls.length === 1 ? '' : 's'}` : 'Empty'}
          </span>
          <button className="dp-x" style={{ marginLeft: 'auto' }} onClick={() => setSpaceOpen(false)} aria-label="Close" {...tip('Close the panel')}><Icon name="close" size={20} /></button>
        </div>
        <div className="dp-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
          <Section title="Build">
            <div className="dp-flow">
              {TOOL_GROUPS.map(g => (
                <div key={g.cap} className="dp-blk">
                  <span className="dp-cap">{g.cap}</span>
                  <div className="dp-card" style={{ gridTemplateColumns: `repeat(${g.tools.length}, 50px)` }}>
                    {g.tools.map(t => (
                      <button key={t.id} className={`sp-tool${tool === t.id ? ' on' : ''}${t.ready ? '' : ' soon'}`} aria-disabled={!t.ready} aria-pressed={tool === t.id}
                        onClick={() => run(t)} {...tip(t.ready && tool === t.id ? 'Wall — click again to stop drawing' : t.desc, t.ready ? 'Esc' : undefined)}>
                        <Icon name={t.icon} size={24} />{t.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Section>

          {selWall && (
            <Section title="Selected wall" right={<button className="dp-x" onClick={() => selectWall(null)} aria-label="Deselect" {...tip('Deselect', 'Esc')}><Icon name="close" size={18} /></button>}>
              <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <NumField cap="Length" value={selLen} unit="mm" onCommit={v => setWallLength(selWall.id, v)} tip={tip('Length along the wall axis — the free end moves')} />
                <NumField cap="Angle" value={selAng} unit="°" deg onCommit={v => setWallAngle(selWall.id, v)} tip={tip('Direction from the X axis, counter-clockwise')} />
                <NumField cap="Height" value={selWall.h} unit="mm" onCommit={v => patchWall(selWall.id, { h: v })} />
                <NumField cap="Thickness" value={selWall.t} unit="mm" min={10} onCommit={v => patchWall(selWall.id, { t: v })} />
              </div>
              <div className="sp-row" style={{ marginTop: 10 }}>
                <span style={{ flex: 1, fontSize: 11, color: P.faint, lineHeight: '14px' }}>Drag a square grip to move a corner</span>
                <button className="sp-del" onClick={() => deleteWall(selWall.id)} {...tip('Delete the wall', 'Del')}><Icon name="delete" size={16} />Delete</button>
              </div>
            </Section>
          )}

          <Section title="Wall">
            <span className="dp-cap" style={{ display: 'block', marginBottom: 5 }}>Drawing line</span>
            <JustifyArt value={cfg.justify} t={cfg.t} onPick={j => setWallCfg({ justify: j })} />
            <div className="dp-seg" style={{ marginTop: 7 }}>
              {([['left', 'Left face'], ['centre', 'Centre'], ['right', 'Right face']] as [Justify, string][]).map(([j, l]) => (
                <button key={j} className={cfg.justify === j ? 'on' : ''} onClick={() => setWallCfg({ justify: j })}
                  {...tip(j === 'centre' ? 'Points are on the wall axis — joins to other walls' : `Points are on the ${l.toLowerCase()} — draw along a known inner or outer size`)}>{l}</button>
              ))}
            </div>
            <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 12 }}>
              <NumField cap="Height" value={cfg.h} unit="mm" onCommit={v => setWallCfg({ h: v })} tip={tip('Height of the next walls')} />
              <NumField cap="Thickness" value={cfg.t} unit="mm" min={10} onCommit={v => setWallCfg({ t: v })} tip={tip('Thickness of the next walls')} />
            </div>
            <div className="dp-steps" style={{ marginTop: 6 }}>
              {[100, 150, 200, 250, 300].map(t => (
                <button key={t} className={`dp-step${cfg.t === t ? ' on' : ''}`} onClick={() => setWallCfg({ t })} {...tip(`${t} mm wall`)}>{t}</button>
              ))}
            </div>
            <span className="dp-cap" style={{ display: 'block', margin: '12px 0 5px' }}>Typed angle</span>
            <div className="dp-seg">
              <button className={cfg.angle === 'axis' ? 'on' : ''} onClick={() => setWallCfg({ angle: 'axis' })}
                {...tip('Angle from the X axis, counter-clockwise (0° right, 90° up)')}><AngleGlyph corner={false} />From X axis</button>
              <button className={cfg.angle === 'corner' ? 'on' : ''} onClick={() => setWallCfg({ angle: 'corner' })}
                {...tip('Angle between the last wall and the new one — 90 turns left, −90 turns right')}><AngleGlyph corner />Between walls</button>
            </div>
          </Section>

          <Section title="Floor" right={<button className={`dp-switch${floor.on ? ' on' : ''}`} onClick={() => useSpace.setState(s => ({ floor: { ...s.floor, on: !s.floor.on } }))}
            aria-pressed={floor.on} aria-label="Automatic floor" {...tip(`Automatic floor ${floor.on ? 'on' : 'off'} — follows the walls`)} />}>
            <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr', alignItems: 'end' }}>
              <NumField cap="Overhang" value={floor.over} unit="mm" min={-1} onCommit={v => useSpace.setState(s => ({ floor: { ...s.floor, over: Math.max(0, v) } }))}
                tip={tip('How far the floor runs past the outer face of the walls')} />
              <div style={{ fontSize: 10.5, color: P.faint, lineHeight: '13px', paddingBottom: 3 }}>No thickness — sits under the walls</div>
            </div>
            <span className="dp-cap" style={{ display: 'block', margin: '12px 0 5px' }}>Materials</span>
            <div className="sp-row">
              <div className="sp-swatch" {...tip('Wall material — will be chosen in the material manager')}>
                {mats && <img src={mats.swatch.wall} alt="" />}<div><b>Plaster</b><small>Wall</small></div>
              </div>
              <div className="sp-swatch" {...tip('Floor material — will be chosen in the material manager')}>
                {mats && <img src={mats.swatch.floor} alt="" />}<div><b>Light oak</b><small>Floor</small></div>
              </div>
            </div>
          </Section>

          <Section title="Layers">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {([['wall', layers.wall, 'Wall'], ['floor', layers.floor, 'Floor']] as ['wall' | 'floor', string | null, string][]).map(([k, id, def]) => {
                const l = layerOf(id), on = show[k];
                return (
                  <div key={k} className="sp-layer" {...tip(l ? `Layer "${l.name}" in the layer manager` : 'Created in the layer manager with the first wall')}>
                    <i style={{ background: l?.color ?? '#e7e2da' }} /><span>{l?.name ?? def}</span>
                    <em>{k === 'wall' ? `${walls.length} wall${walls.length === 1 ? '' : 's'}` : floor.on && walls.length ? 'auto' : 'off'}</em>
                    <button className={`sp-eye${on ? '' : ' off'}`} aria-pressed={on} aria-label={`${def} visibility`}
                      onClick={() => useSpace.setState(s => ({ show: { ...s.show, [k]: !s.show[k] }, ...(k === 'wall' && on ? { sel: null, hover: null } : {}) }))}>
                      <Icon name="eye" size={16} muted={!on} />
                    </button>
                  </div>
                );
              })}
            </div>
          </Section>

          <Section title="Drafting aids" closed>
            <div className="dp-chips">
              <button className={`dp-chip${ortho ? ' on' : ''}`} onClick={toggleOrtho} aria-pressed={ortho} {...tip('Ortho — walls only horizontal / vertical (Shift flips it)', 'F8')}>
                <Icon name="ortho" size={18} />Ortho<kbd>F8</kbd>
              </button>
              <button className={`dp-chip${polar ? ' on' : ''}`} onClick={() => setAids({ polar: !polar })} aria-pressed={polar} {...tip(`Polar — angles lock every ${polarStep}°`, 'F10')}>
                <Icon name="polar" size={18} />Polar<kbd>F10</kbd>
              </button>
              <button className={`dp-chip wide${snapOn ? ' on' : ''}`} onClick={() => setSnapOn(!snapOn)} aria-pressed={snapOn} {...tip('Object snap — wall ends, faces, middles', 'F3')}>
                <Icon name="snap" size={18} />Object snap<kbd>F3</kbd>
              </button>
              {snapKinds.map(([k, l]) => {
                const on = !!snapSettings[k as unknown as SnapType];
                return (
                  <button key={k} className={`dp-chip${on ? ' on' : ''}${snapOn ? '' : ' dim'}`} onClick={() => toggleSnap(k as unknown as SnapType)} aria-pressed={on}
                    {...tip(k === 'nearest' ? 'Nearest — start a wall anywhere on another wall (T join)' : `${l} snap`)}>
                    <SnapGlyph kind={k} size={18} color="currentColor" />{l}
                  </button>
                );
              })}
            </div>
          </Section>
        </div>
        <div onMouseEnter={() => { if (hint) keepHint(); }} onMouseLeave={dropHint} style={{
          display: 'flex', alignItems: 'flex-start', gap: 7, minHeight: 34, padding: '9px 14px', boxSizing: 'border-box', borderTop: `1px solid ${P.soft}`,
          background: P.head, fontSize: 11.5, lineHeight: '16px', flexShrink: 0,
        }}>{readout}</div>
      </div>
    </div>
  );
};
