import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { appScale, backspaceBusy, openKeys, useTouch } from '../Input';
import { Line } from '@react-three/drei/core/Line';
import { Html } from '@react-three/drei/web/Html';
import { useThree, useFrame } from '@react-three/fiber';
import { useAppStore, ViewMode, OrthoMode, SnapType, RT_EDGE, kickFrames, useChrome, PANEL_W, SIDE_TAB_W, SPACE_W, MAT_W, CAT_W, HDL_W, FRM_W, ACC_W, PANEL_SLIDE, playPanelEntrance, requestRebuild, type SceneToolStatus, type SketchFeature } from './store';
import { useDraft, setSpaceOpen, setPanelOpen, setMatOpen, setCatOpen, setHdlOpen, setFrmOpen, setAccOpen, setAids, cancelCommand, commandActive, tessellate, SNAP_LABEL, type Entity, type Shape2, type SnapKind } from './Draft';
import { dimActive } from './Dim';
import { type PressAt, pressStart, pressStill, sketchFeaturesKey } from './Geometry';
import { SnapGlyph, PANEL_CSS, P, Section, DockBar, TIP_BOX, tipField, beginFacePick, editSpaceSketch, editTopOutline } from './DraftView';
import { type SolvedStep, type SpaceHost, carrySteps, cutEdges, cutHost, setSpaceHosts, setTopPlan, setWallPlan, spaceChanged, trimSegs } from './SketchHost';
import { type RunEnv, type RunMod, type RunResult, type RunTarget, type SpaceTop, type TopEdge, moveTopEdge, polySh, restOn, runMods, shiftTop, solveRun, topArea, topEdges, topOutline, topParts, topSize,
  type SinkSide, type TopSink, bowlWider, inPoly, sinkAxes, sinkBowls, sinkCuts, sinkFits, sinkGaps, sinkHoles, sinkRim, solveSink } from './Worktop';
import { type SplashEnd, type SplashEnv, type SplashLine, type SplashOver, type SplashRun, type SplashSeg, type SplashSolved, type SpaceTile, type TileLook, type WallUnit, gapAround, overBase, solveRunTile, solveTiles, splashLines, splashMesh, splashNodes, unitSpan,
  wallUnits } from './Splash';
import { initMeshCut, meshCutReady } from './CutWorker';
import { Icon, type IconName, useAutoDispose, useSelMark } from './Ui';
import { newAccessoryLayer, onAccessoryGeometry, saveAccessoryLayer } from './AccessoryService';
import { useMats, useMatChain, useMatsTick, matForChain, skinMat, dressMat, ensureBoxUV, type MatChain } from './MaterialService';
import { setNotchSource, requestNotchSync } from './NotchService';
import { useForms } from './DoorForms';
import { type SceneItem, type SinkAsk, type SinkPose, type SinkWell, itemParts, setTopSinkSource, sinkInfo, useItems, wellCuts } from './ItemService';

/* MEKÂN ÇİZİMİ (Space) — soldaki Space paneli (Sketch ile aynı yuva) ve sahne katmanı (SpaceLayer).
   Çalışanlar: DUVAR, KOLON, KİRİŞ; kapı / pencere / set / niş düğmeleri yerinde, sıradaki aşamalarda bağlanacak.

   Model: düğüm grafı. Duvar = iki düğüm (a, b) + kalınlık + yükseklik; düğümler duvar EKSENİ üzerindedir ve komşu duvarlarca paylaşılır →
   bir düğüm taşınınca ona bağlı bütün duvarlar birlikte uzar / döner, köşeler (gönye) her karede yeniden çözülür.
   Plan koordinatı: x = dünya X, y = dünya −Z (üstten bakışta ekranın yukarısı); açılar mimari / CAD alışkanlığıyla +X'ten saat yönünün tersine.
   Zemin duvarlardan (ve kolonlardan) türetilir: her zaman dikdörtgen, en dış sınır + taşma; kalınlığı yoktur, z-fight'a karşı derinlikte
   geri itilir. Duvarlar, kolon / kirişler ve zemin katman yöneticisinde "Wall" / "Structure" / "Floor" katmanındadır. */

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
/** inner: mekânın iç yüzünün tarafı (a → b yönüne göre +1 sol, −1 sağ) — çizilen noktalar o yüzdedir; ölçüler o yüzden alınır. */
export interface SpaceWall {
  id: string; a: string; b: string; t: number; h: number; inner?: 1 | -1;
  /** Eğimli duvar: a / b ucundaki üst kot (yoksa h). h her zaman ikisinin büyüğüdür (sınır yüksekliği: etiketler, kiriş desteği). */
  ha?: number; hb?: number;
  /** Üzerine çizilen adımlar (Sketch: Shape · Cut · Pocket) — bkz. SketchHost. */ sk?: SketchFeature[];
}
const endH = (w: SpaceWall, e: 'a' | 'b') => (e === 'a' ? w.ha : w.hb) ?? w.h;
/** Uç kotlarını toparlar: h = büyük olan; iki uç eşitse eğim alanları silinir (düz duvar). */
function normH(w: SpaceWall): SpaceWall {
  const a = endH(w, 'a'), b = endH(w, 'b'), { ha: _a, hb: _b, ...rest } = w;
  void _a; void _b;
  return Math.abs(a - b) < 0.05 ? { ...rest, h: Math.max(a, b) } : { ...rest, h: Math.max(a, b), ha: a, hb: b };
}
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
  const s = useSpace.getState();
  // Duvarlar + kolonlar (zemine basan kütleler; kiriş başın üstünde kalır) — birleşik dış hat.
  const ms = massesOf(s.show.wall ? { nodes: s.nodes, walls: s.walls } : { nodes: {}, walls: [] }, s.show.struct ? s.cols : [], []);
  // Kapı boşluklarından geçilir (300 mm kesit: pencere altı duvar kalır).
  return planLines(atCut(cutMasses(ms, s.show.wall ? framesOf(s) : []), 300)).map(l => [l.a.x, -l.a.y, l.b.x, -l.b.y]);
}
/** Katalogdan modül yerleştirme (CatalogService): duvarların uzun yüz kenarları dünya XZ düzleminde (plan y → dünya −z).
 *  a → b yüz çizgisi, n = duvardan DIŞARI (odaya) bakan birim normal, h = duvarın yüksekliği. Uç kesikleri dahil değildir. */
export type WallFace = { id: string; a: [number, number]; b: [number, number]; n: [number, number]; h: number };
export function wallSnapFaces(): WallFace[] {
  const s = useSpace.getState();
  if (!s.show.wall) return [];
  const g = { nodes: s.nodes, walls: s.walls }, ol = outlines(g), out: WallFace[] = [];
  for (const w of s.walls) {
    const o = ol.get(w.id), A = s.nodes[w.a], B = s.nodes[w.b];
    if (!o || !A || !B) continue;
    const ln = leftN(unit(sub(B, A)));
    for (const [k, e] of [o.edges[0], o.edges[1]].entries()) {
      if (!e || dist(e[0], e[1]) < 1) continue;
      const n = mul(ln, k === 0 ? -1 : 1);   // edges[0] = sağ yüz, edges[1] = sol yüz
      out.push({ id: w.id, a: [e[0].x, -e[0].y], b: [e[1].x, -e[1].y], n: [n.x, -n.y], h: w.h });
    }
  }
  return out;
}
function floorsOf(g: Graph, over: number, extra: P2[][] = []): P2[][] {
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
  // Kolonlar da zemine basar: duvarın dışında kalan kolonun altı da zemin olsun (kutusu ötekilerle birleşir).
  extra.forEach((poly, i) => {
    const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const p of poly) { r.x0 = Math.min(r.x0, p.x); r.y0 = Math.min(r.y0, p.y); r.x1 = Math.max(r.x1, p.x); r.y1 = Math.max(r.y1, p.y); }
    boxes.set(`__x${i}`, r);
  });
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

// ═════════════════════════════════════════════════ 2b. KOLON, KİRİŞ VE BİRLEŞİK KÜTLE ═════════════════════════════════════════════════
/* Kolon = plan dikdörtgeni (merkez, en w yerel X boyunca, derinlik d yerel Y boyunca, dönüş) zeminden h yüksekliğe.
   Kiriş = eksen (a → b) boyunca genişliği w olan şerit, üstü `top` kotunda, d kadar sarkar (alt yüzü top − d).
   Duvar / kolon / kiriş TEK KÜTLE gibi okunur (Goker, 17 Aralık 2026 — "kolon duvarla birleştiği zaman ek gibi olmasın"): aynı sıva malzemesi,
   kontur çizgileri her nesnenin kendi kenarlarından değil birleşik kütlenin gerçek kenarlarından çıkarılır — aynı düzlemde devam eden yüzlerde
   (kolon duvarın yüzüyle aynı hizada, iki kolon yan yana, kiriş kolona oturuyor) çizgi çıkmaz; içe dönük köşeler ve basamaklar çizilir. */
export interface SpaceColumn { id: string; c: P2; w: number; d: number; rot: number; h: number; sk?: SketchFeature[] }
export interface SpaceBeam { id: string; a: P2; b: P2; w: number; d: number; top: number; sk?: SketchFeature[] }
const colAxes = (rot: number) => { const ux = dirOf(rot * RAD); return { ux, uy: leftN(ux) }; };
function colPoly(c: Pick<SpaceColumn, 'c' | 'w' | 'd' | 'rot'>): P2[] {
  const { ux, uy } = colAxes(c.rot), X = mul(ux, c.w / 2), Y = mul(uy, c.d / 2);
  return [sub(sub(c.c, X), Y), sub(add(c.c, X), Y), add(add(c.c, X), Y), add(sub(c.c, X), Y)];
}
function beamPoly(b: Pick<SpaceBeam, 'a' | 'b' | 'w'>): P2[] {
  const n = mul(leftN(unit(sub(b.b, b.a))), b.w / 2);
  return [sub(b.a, n), sub(b.b, n), add(b.b, n), add(b.a, n)];
}
/** Kutu yarı ölçüsü bir yön boyunca (döndürülmüş kolonun o yöndeki yarı kalınlığı). */
const halfAlong = (rot: number, w: number, d: number, v: P2) => { const { ux, uy } = colAxes(rot); return (w / 2) * Math.abs(dot(ux, v)) + (d / 2) * Math.abs(dot(uy, v)); };

type MassKind = 'wall' | 'col' | 'beam' | 'top';
/** Eğimli üst (yalnız duvar): vz = kontur köşelerinin üst kotu (a ucundaki köşeler ha, b ucundakiler hb — komşu duvarla ortak gönye kenarında
 *  iki duvar da düğüm kotunu kullanır, basamak olmaz). cut = iki uç kesiğinin eksen koordinatı (yanal konuma göre) → içerideki nokta için kot. */
type Slope = { o: P2; d: P2; n: P2; ha: number; hb: number; a: [number, number, number, number]; b: [number, number, number, number] };
type Mass = { id: string; kind: MassKind; poly: P2[]; z0: number; z1: number; bb: [number, number, number, number]; vz?: number[]; slope?: Slope; /** tezgah: delikler ve boyunun yönü */ holes?: P2[][]; rot?: number };
/** Duvar konturunun köşe üst kotları (düz duvarda undefined). */
function wallVz(g: Graph, w: SpaceWall, poly: P2[]): { vz: number[]; slope: Slope } | null {
  const ha = endH(w, 'a'), hb = endH(w, 'b'), A = g.nodes[w.a], B = g.nodes[w.b];
  if (Math.abs(ha - hb) < 0.05 || !A || !B) return null;
  const L = dist(A, B), d = unit(sub(B, A)), n = leftN(d);
  const uv = poly.map(p => [dot(sub(p, A), d), dot(sub(p, A), n)] as [number, number]), atA = uv.map(([u]) => u < L / 2);
  const cut = (side: boolean): Slope['a'] => {
    let lo = -1, hi = -1;
    uv.forEach(([, v], i) => { if (atA[i] !== side) return; if (lo < 0 || v < uv[lo][1]) lo = i; if (hi < 0 || v > uv[hi][1]) hi = i; });
    return lo < 0 ? [0, side ? 0 : L, 0, side ? 0 : L] : [uv[lo][1], uv[lo][0], uv[hi][1], uv[hi][0]];
  };
  return { vz: atA.map(x => (x ? ha : hb)), slope: { o: A, d, n, ha, hb, a: cut(true), b: cut(false) } };
}
/** Kütlenin p noktasındaki üst kotu. */
function topAt(m: Mass, p: P2): number {
  const s = m.slope;
  if (!s) return m.z1;
  const r = sub(p, s.o), u = dot(r, s.d), v = dot(r, s.n);
  const at = ([v0, u0, v1, u1]: Slope['a']) => u0 + (u1 - u0) * (Math.abs(v1 - v0) < 1e-6 ? 0.5 : clamp((v - v0) / (v1 - v0), 0, 1));
  const ua = at(s.a), ub = at(s.b);
  return s.ha + (s.hb - s.ha) * (ub - ua > 1e-6 ? clamp((u - ua) / (ub - ua), 0, 1) : 0.5);
}
function mass(id: string, kind: MassKind, poly: P2[], z0: number, z1: number): Mass {
  const bb: Mass['bb'] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of poly) { bb[0] = Math.min(bb[0], p.x); bb[1] = Math.min(bb[1], p.y); bb[2] = Math.max(bb[2], p.x); bb[3] = Math.max(bb[3], p.y); }
  return { id, kind, poly, z0, z1, bb };
}
function massesOf(g: Graph, cols: SpaceColumn[], beams: SpaceBeam[]): Mass[] {
  const ol = outlines(g), out: Mass[] = [];
  for (const w of g.walls) { const o = ol.get(w.id); if (o) out.push({ ...mass(w.id, 'wall', o.poly, 0, w.h), ...wallVz(g, w, o.poly) }); }
  for (const c of cols) if (c.w > 0.5 && c.d > 0.5 && c.h > 0.5) out.push(mass(c.id, 'col', colPoly(c), 0, c.h));
  for (const b of beams) if (dist(b.a, b.b) > 0.5 && b.w > 0.5 && b.d > 0.5) out.push(mass(b.id, 'beam', beamPoly(b), Math.max(0, b.top - b.d), b.top));
  return out;
}
function pip(p: P2, poly: P2[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
const inMass = (m: Mass, p: P2) => p.x >= m.bb[0] && p.x <= m.bb[2] && p.y >= m.bb[1] && p.y <= m.bb[3] && pip(p, m.poly);
const cross = (a: P2, b: P2) => a.x * b.y - a.y * b.x;
/** p → q parçasını öteki kütle kenarlarıyla kesiştiği / üst üste bindiği yerlerden böler (0..1 parametreleri). */
function cuts(p: P2, q: P2, ms: Mass[]): number[] {
  const d = sub(q, p), L2 = dot(d, d), L = Math.sqrt(L2), ts = [0, 1];
  if (L < 1e-6) return ts;
  const x0 = Math.min(p.x, q.x) - 1, x1 = Math.max(p.x, q.x) + 1, y0 = Math.min(p.y, q.y) - 1, y1 = Math.max(p.y, q.y) + 1;
  for (const m of ms) {
    if (m.bb[2] < x0 || m.bb[0] > x1 || m.bb[3] < y0 || m.bb[1] > y1) continue;
    const P = m.poly;
    for (let i = 0; i < P.length; i++) {
      const r = P[i], s = P[(i + 1) % P.length], e = sub(s, r), c = cross(d, e), el = len(e);
      if (el < 1e-6) continue;
      if (Math.abs(c) < 1e-7 * L * el) {
        if (Math.abs(cross(sub(r, p), d)) / L < 0.01) for (const v of [r, s]) { const t = dot(sub(v, p), d) / L2; if (t > 0 && t < 1) ts.push(t); }
        continue;
      }
      const rp = sub(r, p), t = cross(rp, e) / c, u = cross(rp, d) / c;
      if (t > 0 && t < 1 && u >= -1e-6 && u <= 1 + 1e-6) ts.push(t);
    }
  }
  ts.sort((a, b) => a - b);
  const out = [0];
  for (const t of ts) if ((t - out[out.length - 1]) * L > 0.05) out.push(t);
  out[out.length - 1] = 1;
  return out.length < 2 ? [0, 1] : out;
}
const segKey = (a: P2, b: P2, z: number) => {
  const A = `${Math.round(a.x * 10)},${Math.round(a.y * 10)}`, B = `${Math.round(b.x * 10)},${Math.round(b.y * 10)}`;
  return `${A < B ? A + '|' + B : B + '|' + A}|${Math.round(z * 10)}`;
};
const EPS = 0.4;
/** Plan noktasında, o kotta (z0..z1 aralığındaki) kütlelerin birleşiminin köşesi mi? Düğüme gelen kenar yönleri arasındaki dilimler
 *  doluluk için yoklanır; sınır ışınları yoksa (iç / dış) ya da tam karşılıklı ikiyse (düz devam) köşe değildir. */
function isCorner(p: P2, act: Mass[]): boolean {
  const angs: number[] = [];
  for (const m of act) {
    const P = m.poly;
    for (let i = 0; i < P.length; i++) {
      const r = P[i], s = P[(i + 1) % P.length];
      if (dist(closestOnSeg(p, r, s), p) > 0.02) continue;
      if (dist(p, r) > 0.02) angs.push(Math.atan2(r.y - p.y, r.x - p.x));
      if (dist(p, s) > 0.02) angs.push(Math.atan2(s.y - p.y, s.x - p.x));
    }
  }
  if (!angs.length) return false;
  angs.sort((a, b) => a - b);
  const u = angs.filter((a, i) => !i || a - angs[i - 1] > 1e-5), n = u.length;
  const full = (a: number) => act.some(m => inMass(m, add(p, mul(dirOf(a), EPS))));
  const o = u.map((a, i) => full(i + 1 < n ? (a + u[i + 1]) / 2 : (a + u[0] + 2 * Math.PI) / 2));
  const rays = u.filter((_, i) => o[(i - 1 + n) % n] !== o[i]);
  if (!rays.length) return false;
  return !(rays.length === 2 && Math.abs(Math.abs(rays[0] - rays[1]) - Math.PI) < 1e-3);
}
type Seg3 = [P2, P2, number, number];
/** Birleşik kütlenin 3B kontur çizgileri. Aday = her kütle kenarı, her kot profilinde: düz kotlar (taban / üst / kiriş altı) ve eğimli
 *  duvarların üst çizgisi (kenar boyunca uçtan uca değişen kot). Kenarın iki yanı ve altı / üstü (4 çeyrek) yoklanır — çizgi yalnız yüz orada
 *  GERÇEKTEN kırılıyorsa çizilir (düz devam eden düşey ya da yatay yüzde değil). Dikme aday = köşeler + kenar kesişimleri; o noktadaki her
 *  kot aralığında birleşim kesitinin köşesiyse çizilir. */
function featureLines(ms: Mass[]): { h: Seg3[]; v: [P2, number, number][] } {
  const r2 = (z: number) => Math.round(z * 100) / 100, ZE = 1;
  const flat = [...new Set(ms.flatMap(m => (m.slope ? [r2(m.z0)] : [r2(m.z0), r2(m.z1)])))].sort((a, b) => a - b);
  const slopes = ms.filter(m => m.slope);
  const occ = (p: P2, z: number) => ms.some(m => z > m.z0 && z < m.z1 && inMass(m, p) && z < topAt(m, p));
  // Kıvrım: kenarın 20 mm iki yanında üst kot, kenardaki kota göre aynı doğru üzerinde değilse (eğim kırılıyor).
  const topOf = (p: P2) => { let t = -Infinity; for (const m of ms) if (inMass(m, p)) t = Math.max(t, topAt(m, p)); return t; };
  const crease = (mid: P2, n: P2, z: number) => {
    const o = mul(n, 20 / EPS), a = topOf(add(mid, o)), b = topOf(sub(mid, o));
    return isFinite(a) && isFinite(b) && Math.abs(a - z) < 400 && Math.abs(b - z) < 400 && Math.abs(a + b - 2 * z) > 0.4;
  };
  const seen = new Set<string>(), h: Seg3[] = [];
  for (const m of ms) {
    const P = m.poly;
    for (let i = 0; i < P.length; i++) {
      const j = (i + 1) % P.length, p = P[i], q = P[j];
      if (dist(p, q) < 0.3) continue;
      const ts = cuts(p, q, ms), d = sub(q, p), n = mul(leftN(unit(d)), EPS);
      for (let k = 0; k + 1 < ts.length; k++) {
        const A = add(p, mul(d, ts[k])), B = add(p, mul(d, ts[k + 1]));
        if (dist(A, B) < 0.3) continue;
        const mid = mul(add(A, B), 0.5), Lp = add(mid, n), Rp = sub(mid, n);
        const prof: [number, number][] = [];
        for (const z of flat) if (z >= m.z0 - 0.01 && z <= m.z1 + 0.01) prof.push([z, z]);
        for (const sm of slopes) {
          if (sm === m && m.vz) prof.push([m.vz[i] + (m.vz[j] - m.vz[i]) * ts[k], m.vz[i] + (m.vz[j] - m.vz[i]) * ts[k + 1]]);
          else if (sm !== m && mid.x >= sm.bb[0] - 1 && mid.x <= sm.bb[2] + 1 && mid.y >= sm.bb[1] - 1 && mid.y <= sm.bb[3] + 1) prof.push([topAt(sm, A), topAt(sm, B)]);
        }
        for (const [zA, zB] of prof) {
          const z = (zA + zB) / 2;
          const la = occ(Lp, z + ZE), lb = occ(Lp, z - ZE), ra = occ(Rp, z + ZE), rb = occ(Rp, z - ZE);
          if (la === lb && ra === rb) continue;
          // İki yan da aynı (üst yüz düz devam ediyor gibi): yalnız eğim burada DEĞİŞİYORSA (bölücüde / köşede kıvrım) çizilir.
          if (la === ra && lb === rb && !(slopes.length && !la && lb && crease(mid, n, z))) continue;
          const key = segKey(A, B, z);
          if (seen.has(key)) continue;
          seen.add(key); h.push([A, B, zA, zB]);
        }
      }
    }
  }
  const cand = new Map<string, P2>();
  const addC = (p: P2) => { const k = `${Math.round(p.x * 10)},${Math.round(p.y * 10)}`; if (!cand.has(k)) cand.set(k, p); };
  for (const m of ms) for (const p of m.poly) addC(p);
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const A = ms[i], B = ms[j];
    if (A.bb[2] < B.bb[0] || B.bb[2] < A.bb[0] || A.bb[3] < B.bb[1] || B.bb[3] < A.bb[1]) continue;
    for (let a = 0; a < A.poly.length; a++) for (let b = 0; b < B.poly.length; b++) {
      const p = A.poly[a], d = sub(A.poly[(a + 1) % A.poly.length], p), r = B.poly[b], e = sub(B.poly[(b + 1) % B.poly.length], r), c = cross(d, e);
      if (Math.abs(c) < 1e-9) continue;
      const rp = sub(r, p), t = cross(rp, e) / c, u = cross(rp, d) / c;
      if (t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6) addC(add(p, mul(d, t)));
    }
  }
  const v: [P2, number, number][] = [];
  for (const p of cand.values()) {
    const near = ms.filter(m => p.x >= m.bb[0] - 1 && p.x <= m.bb[2] + 1 && p.y >= m.bb[1] - 1 && p.y <= m.bb[3] + 1);
    // Eğimli duvarın kendi köşesinde kot, köşenin kotudur (gönye kenarında komşusuyla aynı).
    const tops = near.map(m => { const vi = m.vz ? m.poly.findIndex(q => dist(q, p) < 0.05) : -1; return vi >= 0 ? m.vz![vi] : topAt(m, p); });
    const levels = slopes.length ? [...new Set([...flat, ...near.map((m, i) => (m.slope ? r2(tops[i]) : r2(m.z1)))])].sort((a, b) => a - b) : flat;
    let run: [number, number] | null = null;
    for (let k = 0; k + 1 < levels.length; k++) {
      const z0 = levels[k], z1 = levels[k + 1];
      if (z1 - z0 < 0.5) continue;
      const zm = (z0 + z1) / 2;
      const act = near.filter((m, i) => zm > m.z0 && zm < tops[i]);
      if (act.length && isCorner(p, act)) {
        if (run && Math.abs(run[1] - z0) < 0.01) run[1] = z1;
        else { if (run) v.push([p, run[0], run[1]]); run = [z0, z1]; }
      } else if (run) { v.push([p, run[0], run[1]]); run = null; }
    }
    if (run) v.push([p, run[0], run[1]]);
  }
  return { h, v };
}
/** Planda (üstten) birleşik kütlenin dış hatları: kenarın bir yanı dolu, öteki boşsa çizilir (duvar–kolon, kolon–kolon dikişi yok). */
function planLines(ms: Mass[]): { a: P2; b: P2; id: string; z: number }[] {
  const occ = (p: P2) => ms.some(m => inMass(m, p));
  const seen = new Set<string>(), out: { a: P2; b: P2; id: string; z: number }[] = [];
  for (const m of ms) {
    const P = m.poly;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length];
      if (dist(p, q) < 0.3) continue;
      const ts = cuts(p, q, ms), d = sub(q, p), n = mul(leftN(unit(d)), EPS);
      for (let k = 0; k + 1 < ts.length; k++) {
        const A = add(p, mul(d, ts[k])), B = add(p, mul(d, ts[k + 1]));
        if (dist(A, B) < 0.3) continue;
        const mid = mul(add(A, B), 0.5);
        if (occ(add(mid, n)) === occ(sub(mid, n))) continue;
        const key = segKey(A, B, 0);
        if (seen.has(key)) continue;
        seen.add(key); out.push({ a: A, b: B, id: m.id, z: m.z1 });
      }
    }
  }
  return out;
}
/** Işın o + u·t'nin kütlelere ilk girdiği t (yoksa null). Başlangıç bir kütlenin içindeyse (yaslı / gömülü yön) null. */
function rayHit(o: P2, u: P2, ms: Mass[], max = 40000): number | null {
  if (ms.some(m => inMass(m, add(o, mul(u, 0.5))))) return null;
  let best: number | null = null;
  for (const m of ms) {
    const P = m.poly;
    for (let i = 0; i < P.length; i++) {
      const r = P[i], e = sub(P[(i + 1) % P.length], r), c = cross(u, e);
      if (Math.abs(c) < 1e-9) continue;
      const ro = sub(r, o), t = cross(ro, e) / c, w = cross(ro, u) / c;
      if (t > 0.01 && w >= -1e-6 && w <= 1 + 1e-6 && t < (best ?? max)) best = t;
    }
  }
  return best;
}

// ═════════════════════════════════════════════════ 3. DEPO VE İŞLEMLER ═════════════════════════════════════════════════
type AngleMode = 'axis' | 'corner';
/** join: var olan bir duvarın SERBEST ucu — tıklanınca yeni duvar o uca birleşir (ortak düğüm, köşe gönyelenir). */
type Snap = { kind: SnapKind; p: P2; nodeId?: string; wallId?: string; center?: boolean; join?: { node: string; wall: string } };
type Track = { from: P2; ang: number; kind: 'ortho' | 'polar' | 'lock' };
/** Çizilen dizi: tıklanan noktalar (referans çizgisi), düğümleri, düğüm bu diziye mi ait (konum ofsetle yeniden hesaplanır), eksen ofseti. */
/** joinA: dizi var olan bir duvarın ucundan başladı (ilk parça çizilince o uçla birleşir); lock: iç taraf o duvardan alındı, dönüşle değişmez. */
type Chain = { pts: P2[]; ids: string[]; own: boolean[]; d: number; joinA?: { node: string; wall: string }; lock?: boolean };
type Snapshot = { nodes: Record<string, P2>; walls: SpaceWall[]; cols: SpaceColumn[]; beams: SpaceBeam[]; opens: SpaceOpening[]; tops: SpaceTop[]; tiles: SpaceTile[]; chain: Chain | null };
type Dyn = { field: 'len' | 'ang'; len: number | null; ang: number | null; typed: string };
type Tool = 'wall' | 'column' | 'beam' | 'split' | 'door' | 'window' | 'top' | 'tile';
/** Seramik aracı: ilk nokta · imlecin gösterdiği uç (nokta mı) · sonucun kendisi (sıra ya da üst parça) · neden olmadığı. */
type TileRun = { from: SplashEnd | null; over: (SplashEnd & { z: number; node: boolean }) | null; ghost: SpaceTile | null; err: string | null };
/** Tezgah aracı: gösterilen başlangıç, imlecin altındaki bitiş ve ikisinin çözümü (ya da neden olmadığı). */
type TopRun = { from: RunTarget | null; over: RunTarget | null; res: RunResult | null; err: string | null };
/** Kolon taşıma (orta tutamak) ya da kiriş ucu taşıma (uç tutamağı). */
type Grab = { kind: 'col'; id: string; orig: SpaceColumn; drag: boolean } | { kind: 'beam'; id: string; end: 'a' | 'b'; orig: SpaceBeam; drag: boolean }
  | { kind: 'beamMove'; id: string; orig: SpaceBeam; drag: boolean }
  /** Kapı / pencere taşıma: imlecin altındaki duvara oturur (başka duvara da geçebilir). */
  | { kind: 'open'; id: string; orig: SpaceOpening; drag: boolean }
  /** Tezgah: `i` verilmişse o kenarı kendine paralel kayar (ölçü değişir), yoksa tezgah taşınır. */
  | { kind: 'top'; id: string; i: number | null; orig: SpaceTop; drag: boolean }
  | { kind: 'sink'; id: string; orig: SpaceTop; drag: boolean }
  /** Seramik: sıranın ucu (`end`) ya da üst parçanın yeri. */
  | { kind: 'tile'; id: string; end: 'a' | 'b' | null; orig: SpaceTile; drag: boolean }
  /** Duvarı paralel kaydırma (ok tutamağı): n = iç yüz normali, from = okun dünya konumu, d = kayma (+ içeri), typed = yazılan değer. */
  /** gap0 = başlarken referans karşı yüze iç mesafe (yoksa null) — yazılan değer o mesafedir; off = tutulan noktanın yüzden uzaklığı. */
  | { kind: 'wall'; id: string; n: P2; from: P2; d: number; typed: string; carry: Carry; orig: Pick<SpaceState, 'nodes' | 'cols' | 'beams' | 'opens'>; drag: boolean;
    gap0: number | null; off: number | null };
export interface SpaceState {
  nodes: Record<string, P2>; walls: SpaceWall[]; cols: SpaceColumn[]; beams: SpaceBeam[];
  tool: Tool | null;
  /** Yeni duvar ayarları: yükseklik, kalınlık, referans çizgisi (sol yüz / eksen / sağ yüz), açı girişi (X ekseninden / iki duvar arası). */
  cfg: { h: number; t: number; angle: AngleMode };
  /** Yeni kolon: en (yerel X — duvara yaslanınca duvar boyunca), derinlik, yükseklik, ek dönüş (0 / 90). */
  ccfg: { w: number; d: number; h: number; rot: number };
  /** Yeni kiriş: genişlik, sarkma (derinlik), üst kotu, yön tercihi (0: en kısa açıklık, 90: ona dik olan). */
  bcfg: { w: number; d: number; top: number; rot: number };
  floor: { on: boolean; over: number };
  show: { wall: boolean; floor: boolean; struct: boolean; /** eski çizimlerde yok = açık */ top?: boolean; tile?: boolean } & Record<OLayer, boolean>;
  /** Katman yöneticisindeki "Wall" / "Floor" / "Structure" katmanları (ilk duvar / kolon / kirişle oluşur). */
  layers: { wall: string | null; floor: string | null; struct: string | null; top?: string | null; tile?: string | null } & Partial<Record<OLayer, string | null>>;
  chain: Chain | null;
  cursor: { p: P2; snap: Snap | null; track: Track | null; base: P2 | null } | null;
  dyn: Dyn;
  /** Seçili / üzerine gelinen nesne: duvar, kolon ya da kiriş kimliği. */
  sel: string | null; hover: string | null;
  /** Tutamakla düğüm taşıma: çapa = seçili duvarın öteki ucu (uzunluk / açı ondan ölçülür). */
  move: { nodeId: string; wallId: string; orig: P2; anchor: P2 | null; drag: boolean } | null;
  /** Kolon aracında imleçteki (yaslanmış) kolon + yaslandığı çizgiler (kılavuz). */
  ghost: { col: SpaceColumn; guides: [P2, P2][] } | null;
  /** Kiriş aracında imleçteki kiriş (iki destek arasına oturmuş) + yaslandığı çizgiler. */
  bghost: { beam: SpaceBeam; guides: [P2, P2][] } | null;
  grab: Grab | null;
  /** Bölücü aracı: imleçteki bölme yeri. at = eksendeki nokta, fp = iç yüzdeki nokta, pa / pb = duvarın iç yüz uçları, d = `from` ucundan iç yüz
   *  mesafesi (yazılabilir), rm = imleç var olan bir bölücünün üstünde (tık onu kaldırır). */
  sghost: { wall: string; at: P2; fp: P2; pa: P2; pb: P2; from: 'a' | 'b'; d: number; L: number; ok: boolean; rm: string | null } | null;
  /** Bölücü aracında yazılan mesafe + Tab ile öteki uçtan ölçme. */
  styped: string; sflip: boolean;
  /** Kapı / pencereler + yeni kapı / pencere ayarı + araçtaki aday (ok: yer uygun, from: mesafenin ölçüldüğü iç yüz ucu) + onay bekliyor mu
   *  + yazılan mesafe / Tab ile öteki uç. */
  opens: SpaceOpening[]; ocfg: Record<OpenKind, OCfg>;
  oghost: { o: SpaceOpening; ok: boolean; from: 'a' | 'b' } | null; opend: boolean; otyped: string; oflip: boolean;
  /** Seçili duvarın karşı mesafesinde referans alınan kütle (duvar / kolon kimliği) — oka tıklanarak seçilir; yoksa en geniş karşı yüz. */
  wref: string | null;
  /** Düzenlenen çizim adımı (nesne o adım olmadan görünür) · ağ çekirdeği yüklenince artar (kesimler yeniden üretilir). */
  skHide: string | null; skTick: number;
  /** Tezgahlar + yeni tezgah ayarı: kip (dolaptan … ya da serbest) · kalınlık · öne / yana çıkıntı · arkadaki duvara dayan · serbest çizimde üst kot.
   *  trun: gösterme kipi · tpts: serbest çizimin noktaları · tguide: taşırken yaslanılan çizgiler. */
  tops: SpaceTop[]; tcfg: { mode: 'run' | 'free'; t: number; front: number; side: number; back: boolean; top: number };
  trun: TopRun; tpts: P2[]; tguide: [P2, P2][];
  /** Tezgah arası seramikler (Splash.ts) + yeni seramiğin ayarı: kip (noktadan noktaya · seramiğin üstüne) · sıranın yüksekliği (auto: üst dolaplara kadar) · üst parçanın eni ve boyu · görünüş. */
  tiles: SpaceTile[]; lcfg: { mode: 'run' | 'over'; h: number; auto: boolean; ow: number; oh: number } & TileLook; lrun: TileRun;
  undo: Snapshot[]; redo: Snapshot[];
}
const RUN0: TopRun = { from: null, over: null, res: null, err: null };
const TILE0: TileRun = { from: null, over: null, ghost: null, err: null };
const DYN0: Dyn = { field: 'len', len: null, ang: null, typed: '' };
export const useSpace = create<SpaceState>(() => ({
  nodes: {}, walls: [], cols: [], beams: [], tool: null,
  cfg: { h: 2700, t: 200, angle: 'axis' },
  ccfg: { w: 400, d: 400, h: 2700, rot: 0 },
  bcfg: { w: 250, d: 500, top: 2700, rot: 0 },
  floor: { on: true, over: 100 }, show: { wall: true, floor: true, struct: true, glass: true, pvc: true, door: true, hw: true, sill: true }, layers: { wall: null, floor: null, struct: null },
  chain: null, cursor: null, dyn: DYN0, sel: null, hover: null, move: null, ghost: null, bghost: null, grab: null, sghost: null, styped: '', sflip: false, wref: null, skHide: null, skTick: 0, undo: [], redo: [],
  tops: [], tcfg: { mode: 'run', t: 40, front: 20, side: 0, back: true, top: 900 }, trun: RUN0, tpts: [], tguide: [],
  tiles: [], lcfg: { mode: 'run', h: 600, auto: true, ow: 900, oh: 700, t: 10, tw: 150, th: 75, bond: 'brick', col: '#e9e6df' }, lrun: TILE0,
  opens: [], oghost: null, opend: false, otyped: '', oflip: false,
  ocfg: {
    door: { model: '01ML201', w: 1110, h: 2180, sill: 0, swing: 'in', hand: 'l' },
    window: { model: 'C', w: 1200, h: 1220, sill: 900, swing: 'in', hand: 'l' },
  },
}));
const get = useSpace.getState, set = useSpace.setState;
let seq = 0;
const uid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;
/** Çizilen noktalar MEKÂNIN İÇ YÜZÜDÜR, kalınlık arkaya (dışa) gider (Goker, 17 Aralık 2026 — "mekânın içi her zaman net kalır; iç / dış /
 *  merkez sormaya gerek yok"). İç taraf dizinin dönüş yönünden çıkar: saat yönünün tersine (alan > 0) iç sol, duvar gövdesi sağda → eksen
 *  sağa kayar (−t/2); saat yönünde tersi. Düz dizide iç taraf, öteki duvarların bulunduğu taraftır; hiçbiri yoksa sol. Dizi döndükçe
 *  (yeni nokta, imleç) taraf yeniden çözülür ve dizinin kendi düğümleri yeni eksene taşınır. */
function faceOff(pts: P2[], t: number, others: P2[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i], pts[i - 1]);
  const A = pts.length >= 3 ? areaOf(pts) : 0;
  if (Math.abs(A) > 1e-3 * L * L) return A > 0 ? -t / 2 : t / 2;
  if (others.length && pts.length >= 2 && dist(pts[0], pts[pts.length - 1]) > 1) {
    const c = mul(others.reduce((a, p) => add(a, p), v2(0, 0)), 1 / others.length), side = cross(sub(pts[pts.length - 1], pts[0]), sub(c, pts[0]));
    if (Math.abs(side) > 1) return side > 0 ? -t / 2 : t / 2;
  }
  return -t / 2;
}
/** Duvarın iç yüzü tarafı: kayıtlı değilse duvarların ağırlık merkezinin bulunduğu yan (eski çizimler). */
function innerSide(g: Graph, w: SpaceWall): 1 | -1 {
  if (w.inner) return w.inner;
  const a = g.nodes[w.a], b = g.nodes[w.b], ps = Object.values(g.nodes);
  if (!a || !b || !ps.length) return 1;
  const c = mul(ps.reduce((x, p) => add(x, p), v2(0, 0)), 1 / ps.length);
  return dot(leftN(unit(sub(b, a))), sub(c, a)) >= 0 ? 1 : -1;
}
/** İç yüz kenarı a → b sırasıyla (eksen yönünde) ve uzunluğu. */
function innerFace(g: Graph, w: SpaceWall, o: Ol | undefined): { p: P2; q: P2; L: number } | null {
  const a = g.nodes[w.a], b = g.nodes[w.b];
  if (!a || !b || !o) return null;
  const e = o.edges[innerSide(g, w) > 0 ? 1 : 0], d = unit(sub(b, a));
  if (!e) return null;
  const [p, q] = dot(e[0], d) <= dot(e[1], d) ? [e[0], e[1]] : [e[1], e[0]];
  return { p, q, L: dist(p, q) };
}
const chainD = (nodes: Record<string, P2>, ch: Pick<Chain, 'ids' | 'lock' | 'd'>, pts: P2[], t: number) =>
  (ch.lock ? ch.d : faceOff(pts, t, Object.entries(nodes).filter(([id]) => !ch.ids.includes(id) && id !== '__tmpn').map(([, p]) => p)));
/** Uç uca birleştirme (Goker, 17 Aralık 2026 — "sonradan uç uca eklenen duvarlar yaklaşınca işaretlensin, tıklayınca yakalansın, taşımak
 *  için bütünleşsin; açılı olsa bile açıları tam düzelsin"): yeni duvarın `drop` ucu, var olan duvarın serbest `keep` ucuyla tek düğüm olur.
 *  Ortak düğüm iki duvarın EKSEN çizgilerinin kesişimine taşınır → ikisinin de yönü korunur, iç yüzler tıklanan iç köşede buluşur, köşeyi
 *  `outlines` gönyeler. Düz devamda (aynı eksen) düğüm yerinde kalır; paralel ama kaçık eksenlerde (farklı kalınlık) birleşmez. */
function mergeEnds(nodes: Record<string, P2>, walls: SpaceWall[], keep: string, drop: string): boolean {
  if (keep === drop) return false;
  const we = walls.find(w => w.a === keep || w.b === keep), wi = walls.findIndex(w => w.a === drop || w.b === drop);
  if (!we || wi < 0 || walls[wi] === we) return false;
  const wn = walls[wi], E = nodes[keep], N = nodes[drop], Oe = nodes[we.a === keep ? we.b : we.a], On = nodes[wn.a === drop ? wn.b : wn.a];
  if (!E || !N || !Oe || !On || dist(E, Oe) < 1 || dist(N, On) < 1) return false;
  const de = unit(sub(E, Oe)), dn = unit(sub(N, On));
  let X: P2 | null = E;
  if (Math.abs(cross(de, dn)) < 1e-4) { if (Math.abs(cross(de, sub(N, Oe))) > 1 || dot(de, dn) > 0) return false; }
  else { X = lineX(Oe, de, On, dn); if (!X || dist(X, E) > 4 * Math.max(we.t, wn.t) || dot(sub(X, Oe), de) < 1 || dot(sub(X, On), dn) < 1) return false; }
  nodes[keep] = { ...X };
  walls[wi] = { ...wn, a: wn.a === drop ? keep : wn.a, b: wn.b === drop ? keep : wn.b };
  delete nodes[drop];
  return true;
}
/** İmlecin yakınındaki serbest duvar ucu (uç kesiğinin herhangi bir yeri): yakalama noktası o ucun İÇ yüz köşesidir. */
function findJoin(raw: P2, tol: number, s: Pick<SpaceState, 'nodes' | 'walls' | 'chain'>): Snap | null {
  const g = { nodes: s.nodes, walls: s.walls }, ol = outlines(g), own = new Set(s.chain?.ids ?? []);
  let best: Snap | null = null, bd = tol;
  for (const w of s.walls) {
    const o = ol.get(w.id), f = innerFace(g, w, o);
    if (!o || !f) continue;
    for (const e of ['a', 'b'] as const) {
      const id = w[e];
      if (own.has(id) || degreeOf(s.walls, id) !== 1) continue;
      const P = e === 'a' ? f.p : f.q, n = g.nodes[id], Q = add(n, sub(n, P));   // dış yüz köşesi = iç köşenin düğüme göre yansıması
      const d = dist(raw, closestOnSeg(raw, P, Q));
      if (d < bd) { bd = d; best = { kind: 'endpoint', p: P, join: { node: id, wall: w.id } }; }
    }
  }
  return best;
}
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
  const id = uid('n'), L = dist(nodes[w.a], nodes[w.b]) || 1;
  const hm = endH(w, 'a') + (endH(w, 'b') - endH(w, 'a')) * clamp(dist(nodes[w.a], p) / L, 0, 1);   // eğimli duvar: bölme noktasının kotu
  const was: Graph | null = w.sk?.length ? { nodes: { ...nodes }, walls: [...walls] } : null;
  nodes[id] = { ...p };
  walls[i] = normH({ ...w, b: id, ha: endH(w, 'a'), hb: hm });
  walls.push(normH({ ...w, id: uid('w'), a: id, ha: hm, hb: endH(w, 'b') }));
  if (was) {   // üzerindeki çizimler dünyada yerinde kalır: her parça kendi yüzüne düşeni alır
    const old = wallRest(was, wallId), now: Graph = { nodes: { ...nodes }, walls: [...walls] };
    for (const k of [i, walls.length - 1]) { const to = wallRest(now, walls[k].id); walls[k] = { ...walls[k], sk: old && to ? carrySteps(w.sk!, old, to, () => uid('sk')) : undefined }; }
  }
  return id;
}
/** Dizinin duvarlarına iç yüz tarafı: eksen sağa kaydıysa (d < 0) iç yüz soldadır. */
const markInner = (walls: SpaceWall[], ids: string[], d: number): SpaceWall[] =>
  walls.map(w => (ids.includes(w.a) && ids.includes(w.b) ? { ...w, inner: d < 0 ? 1 : -1 } : w));
/** Dizinin kendi düğümleri referans çizgisinden eksene (ofset) taşınır. */
function placeChain(nodes: Record<string, P2>, ch: Chain, closed: boolean) {
  const pts = ch.d ? offsetPath(ch.pts, ch.pts.map(() => ch.d), closed) : ch.pts;
  ch.ids.forEach((id, i) => { if (ch.own[i]) nodes[id] = { ...pts[i] }; });
}
const snapshot = (): Snapshot => { const s = get(); return { nodes: s.nodes, walls: s.walls, cols: s.cols, beams: s.beams, opens: s.opens, tops: s.tops, tiles: s.tiles, chain: s.chain }; };
const pushUndo = () => set(s => ({ undo: [...s.undo.slice(-79), snapshot()], redo: [] }));
/** Kimliğin türü: duvar / kolon / kiriş / kapı / pencere (yoksa null). */
/** Evyenin durduğu tezgah. */
const sinkOf = (s: Pick<SpaceState, 'tops'>, id: string | null): { top: SpaceTop; sink: TopSink } | null => { if (id) for (const top of s.tops) { const sink = top.sinks?.find(x => x.id === id); if (sink) return { top, sink }; } return null; };
function kindOf(s: Pick<SpaceState, 'walls' | 'cols' | 'beams' | 'opens' | 'tops' | 'tiles'>, id: string | null): MassKind | OpenKind | 'sink' | 'tile' | null {
  if (!id) return null;
  return s.walls.some(w => w.id === id) ? 'wall' : s.cols.some(c => c.id === id) ? 'col' : s.beams.some(b => b.id === id) ? 'beam' : s.tops.some(t => t.id === id) ? 'top' : sinkOf(s, id) ? 'sink' : s.tiles?.some(t => t.id === id) ? 'tile'
    : s.opens.find(o => o.id === id)?.kind ?? null;
}
function restore(u: Snapshot, undo: Snapshot[], redo: Snapshot[]) {
  const s = get();
  set({
    nodes: u.nodes, walls: u.walls, cols: u.cols, beams: u.beams, opens: u.opens, tops: u.tops ?? [], tiles: u.tiles ?? [], chain: s.tool === 'wall' ? u.chain : null, undo, redo, move: null, grab: null, dyn: DYN0,
    oghost: null, opend: false, tguide: [], lrun: TILE0,
    sel: kindOf(u, s.sel) ? s.sel : null, hover: null,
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
function ensureLayers(struct = false) {
  const app = useAppStore.getState(), s = get();
  const has = (id: string | null) => !!id && app.accessoryLayers.some(l => l.id === id);
  const byName = (n: string) => app.accessoryLayers.find(l => l.name.trim().toLowerCase() === n)?.id ?? null;
  const mk = (name: string, color: string) => { const l = newAccessoryLayer(name, color); void saveAccessoryLayer(l); return l.id; };
  const wall = (has(s.layers.wall) ? s.layers.wall : byName('wall')) ?? mk('Wall', '#a8a29e');
  const floor = (has(s.layers.floor) ? s.layers.floor : byName('floor')) ?? mk('Floor', '#b8956a');
  let st = has(s.layers.struct) ? s.layers.struct : byName('structure');
  if (!st && (struct || s.cols.length || s.beams.length)) st = mk('Structure', '#8a8580');
  if (wall !== s.layers.wall || floor !== s.layers.floor || st !== s.layers.struct) set({ layers: { ...s.layers, wall, floor, struct: st } });
}
/** Tezgah katmanı: ilk tezgahla. */
function ensureTopLayer() {
  const app = useAppStore.getState(), cur = get().layers.top;
  if (cur && app.accessoryLayers.some(l => l.id === cur)) return;
  const had = app.accessoryLayers.find(l => l.name.trim().toLowerCase() === 'worktop')?.id;
  const id = had ?? (() => { const l = newAccessoryLayer('Worktop', '#b7a58c'); void saveAccessoryLayer(l); return l.id; })();
  set({ layers: { ...get().layers, top: id } });
}
/** Seramik katmanı: ilk seramikle. */
function ensureTileLayer() {
  const app = useAppStore.getState(), cur = get().layers.tile;
  if (cur && app.accessoryLayers.some(l => l.id === cur)) return;
  const had = app.accessoryLayers.find(l => l.name.trim().toLowerCase() === 'tiles')?.id;
  set({ layers: { ...get().layers, tile: had ?? (() => { const l = newAccessoryLayer('Tiles', '#9fb3b5'); void saveAccessoryLayer(l); return l.id; })() } });
}
/** Kapı / pencere katmanları (Glass, Plastic, Door, Metal, Sill) katman yöneticisinde yoksa oluşturulur — ilk kapı / pencereyle. */
function ensureOpenLayers() {
  const app = useAppStore.getState(), s = get(), next = { ...s.layers };
  let changed = false;
  for (const L of OPEN_LAYERS) {
    const cur = next[L.k];
    if (cur && app.accessoryLayers.some(l => l.id === cur)) continue;
    const found = app.accessoryLayers.find(l => l.name.trim().toLowerCase() === L.name.toLowerCase())?.id;
    next[L.k] = found ?? (() => { const l = newAccessoryLayer(L.name, L.color); void saveAccessoryLayer(l); return l.id; })();
    changed = true;
  }
  if (changed) set({ layers: next });
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** Katman yöneticisi satırı: bu katmanda kaç duvar / zemin / kolon–kiriş var (yoksa null). */
export function spaceLayerUse(layerId: string): string | null {
  const s = get();
  if (layerId === s.layers.wall && s.walls.length) {
    const n = (k: OpenKind) => s.opens.filter(o => o.kind === k).length;
    return [plural(s.walls.length, 'wall'), n('door') && plural(n('door'), 'door'), n('window') && plural(n('window'), 'window')].filter(Boolean).join(' · ');
  }
  if (layerId === s.layers.struct && (s.cols.length || s.beams.length)) return [s.cols.length && plural(s.cols.length, 'column'), s.beams.length && plural(s.beams.length, 'beam')].filter(Boolean).join(' · ');
  if (layerId === s.layers.top && s.tops.length) return plural(s.tops.length, 'worktop');
  if (layerId === s.layers.tile && s.tiles.length) return `${s.tiles.length} tiled`;
  const ol = OPEN_LAYERS.find(L => s.layers[L.k] === layerId);
  if (ol) {
    const n = (k: OpenKind) => s.opens.filter(o => o.kind === k && modelLayers(openModel(o.model)).has(ol.k)).length;
    return [n('door') && plural(n('door'), 'door'), n('window') && plural(n('window'), 'window')].filter(Boolean).join(' · ') || null;
  }
  if (layerId === s.layers.floor && (s.walls.length || s.cols.length) && s.floor.on) {
    const n = floorsOf({ nodes: s.nodes, walls: s.walls }, s.floor.over, s.cols.map(colPoly)).length;
    return n ? plural(n, 'floor') : null;
  }
  return null;
}

// ═════════════════════════════════════════════════ KAPI / PENCERE MODELLERİ ═════════════════════════════════════════════════
/* Goker'in DWG kitaplığından (WallObjects: Door 73, window 41 model) elden geçirilip PARAMETRİK yeniden çizildi — DWG'nin kendisi okunmaz.
   Varsayılan ölçüler DWG adından (cm → mm): en × boy × derinlik. Profil / kasa / pervaz genişlikleri, kol ve menteşe ölçüleri SABİT mm'dir
   (DWG'den ölçüldü): ölçü değişince yalnız paneller, camlar ve aralıklar uzar — kol, kulp, menteşe bozulmaz.
   Model koordinatı (mm): x = duvar boşluğunun solundan sağa (İÇERİDEN bakınca), z = boşluk tabanından yukarı, y = iç yüzden (0) dış yüze (T).
   Parçalar x-z düzleminde bir dış hat (delikli olabilir) + y aralığı: sahnede y boyunca çekilir. */
type OP = [number, number];
type OMat = 'frame' | 'pvc' | 'leaf' | 'glass' | 'metal' | 'chrome' | 'sill' | 'gold' | 'groove' | 'wall' | 'panel' | 'dark' | 'slat' | 'rubber';
/** Parça: x-z dış hattı y boyunca çekilir; sw varsa profil süpürülür, ms varsa DWG ağı konur (o / y0 / y1 o zaman önizleme izi). ne: kontur çizilmez. */
interface OPiece { o: OP[]; h?: OP[][]; y0: number; y1: number; m: OMat; c?: string; sw?: OSweep; ms?: OMeshRef; ne?: boolean }
type OpenKind = 'door' | 'window';
interface OCtx { hw: number; hh: number; T: number; swing: 'in' | 'out'; hand: 'l' | 'r' }
interface OModel {
  id: string; kind: OpenKind; name: string; group: string;
  /** DWG ölçüsü (mm): dış en × boy × derinlik. */ W: number; H: number; D: number;
  /** Pervazın boşluktan taşması (yan / üst): boşluk = W − 2·ov, H − ovT. */ ov: number; ovT: number;
  /** Açılış yönü sorulur mu (kanatlı kapı); sürme / sabit / boşlukta sorulmaz. */ swing: boolean;
  /** Kemerli üst (yarım daire): boşluğun köşeleri duvarla doldurulur. */ arch?: boolean;
  build: (c: OCtx) => OPiece[];
}
const Rq = (x0: number, z0: number, x1: number, z1: number): OP[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const arcPts = (cx: number, cz: number, r: number, a0: number, a1: number, n = 24): OP[] =>
  Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cz + r * Math.sin(a)] as OP; });
/** Kalın çizgi (oluk / çıta) parçası: a → b, genişlik w. */
function segPoly(a: OP, b: OP, w: number): OP[] {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = (-dz / L) * w / 2, nz = (dx / L) * w / 2;
  return [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]];
}
/** Basit çokgen ofseti (köşe açıortayı; dışbükey / hafif içbükey biçimler için yeter). d > 0 dışa. */
function offsetPoly(P: OP[], d: number): OP[] {
  let A = 0;
  for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; A += p[0] * q[1] - q[0] * p[1]; }
  const s = A > 0 ? 1 : -1, n = P.length;
  return P.map((p, i) => {
    const a = P[(i - 1 + n) % n], b = P[(i + 1) % n];
    const e1 = [p[0] - a[0], p[1] - a[1]], e2 = [b[0] - p[0], b[1] - p[1]];
    const l1 = Math.hypot(e1[0], e1[1]) || 1, l2 = Math.hypot(e2[0], e2[1]) || 1;
    const n1 = [(e1[1] / l1) * s, (-e1[0] / l1) * s], n2 = [(e2[1] / l2) * s, (-e2[0] / l2) * s];
    const m = [n1[0] + n2[0], n1[1] + n2[1]], ml = Math.hypot(m[0], m[1]) || 1, k = d / Math.max(0.35, (m[0] * n1[0] + m[1] * n1[1]) / ml);
    return [p[0] + (m[0] / ml) * k, p[1] + (m[1] / ml) * k] as OP;
  });
}
/** Çokgenin z yüksekliğindeki yatay kesiti (en sol / en sağ x) — çıtalar cam biçimine göre kırpılır. */
function spanAt(P: OP[], z: number): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    if ((a[1] - z) * (b[1] - z) > 0 || a[1] === b[1]) continue;
    const x = a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
    lo = Math.min(lo, x); hi = Math.max(hi, x);
  }
  return lo < hi ? [lo, hi] : null;
}
// ── Detay: profil süpürme ve DWG ağları ──
/* Goker, 18 Aralık 2026 — "dwgleri aç, çizimler çok detaysız, daha detaylı çiz": kasa, pervaz, kanat, çıta, PVC kasa / kanat, denizlik artık
   kutu değil — kesit PROFİLİ yol boyunca süpürülür (köşelerde gönyeli, eğride kemer boyunca). Profiller DWG kesitlerinden ölçüldü
   (01LR201C kasa / pervaz / cam çıtası, 02D1 oluklu pervaz, A_120x122x20 PVC kasa / kanat). Kapı kolu, rozet, anahtar rozeti, pencere kolu
   ve pencere menteşesi DWG'deki ağların kendisidir (0,1 mm'ye yuvarlanıp gömüldü) — ölçü değişse de sabit kalır. */
/** Süpürme: yol x-z düzleminde; profil [n, y] — n yolun SAĞINA (kapalı yol saat yönü tersine çevrilir → n > 0 dışa), y derinlik. */
interface OSweep { path: OP[]; closed: boolean; pr: OP[] }
type OMeshId = 'dlever' | 'drose' | 'dkey' | 'wlever' | 'whinge';
/** Gömülü ağ yerleşimi: ağın a (sağa) · b (yüzden dışa) · c (yukarı) ekseni → model x = x + sx·a′, y = y + sy·b, z = z + c′ (a′, c′: a-c düzleminde r kadar döndürülmüş). */
interface OMeshRef { id: OMeshId; x: number; y: number; z: number; sx: number; sy: number; r?: number }
/** Profil köşelerini yuvarlar: r[i] > 0 olan köşe teğet daire yayıyla değişir (adım ≤ 22,5° → yay üstünde kontur çizgisi çıkmaz). */
function fillet(P: OP[], r: number[]): OP[] {
  const out: OP[] = [], N = P.length;
  P.forEach((p, i) => {
    const rr = r[i] ?? 0;
    const a = P[(i - 1 + N) % N], b = P[(i + 1) % N];
    const ux = p[0] - a[0], uz = p[1] - a[1], wx = b[0] - p[0], wz = b[1] - p[1], lu = Math.hypot(ux, uz), lw = Math.hypot(wx, wz);
    if (!rr || !lu || !lw) { out.push(p); return; }
    const cr = ux * wz - uz * wx, phi = Math.acos(Math.max(-1, Math.min(1, (ux * wx + uz * wz) / (lu * lw))));
    if (phi < 1e-3) { out.push(p); return; }
    const t = Math.min(rr * Math.tan(phi / 2), lu * 0.48, lw * 0.48), R = t / Math.tan(phi / 2), s = cr > 0 ? 1 : -1;
    const A: OP = [p[0] - (ux / lu) * t, p[1] - (uz / lu) * t];
    const O: OP = [A[0] - s * (uz / lu) * R, A[1] + s * (ux / lu) * R];
    const a0 = Math.atan2(A[1] - O[1], A[0] - O[0]), k = Math.max(2, Math.ceil(phi / (Math.PI / 8)));
    for (let j = 0; j <= k; j++) { const an = a0 + (s * phi * j) / k; out.push([O[0] + R * Math.cos(an), O[1] + R * Math.sin(an)]); }
  });
  return out;
}
const polyArea = (P: OP[]) => { let A = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; A += p[0] * q[1] - q[0] * p[1]; } return A / 2; };
/** Yol köşelerinde gönye: her noktada konum, açıortay yönü ve ölçek (profil n · k kadar kayar). Ardışık çift noktalar atılır. */
function miterOf(path: OP[], closed: boolean): { p: OP; m: OP; k: number }[] {
  const P: OP[] = [];
  for (const q of path) { const l = P[P.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 0.01) P.push(q); }
  if (closed && P.length > 2 && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.01) P.pop();
  const n = P.length;
  const nrm = (a: OP, b: OP): OP => { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [dz / L, -dx / L]; };
  return P.map((p, i) => {
    const prev = i > 0 ? P[i - 1] : closed ? P[n - 1] : null, next = i < n - 1 ? P[i + 1] : closed ? P[0] : null;
    if (!prev) return { p, m: nrm(p, next ?? p), k: 1 };
    if (!next) return { p, m: nrm(prev, p), k: 1 };
    const a = nrm(prev, p), b = nrm(p, next), sx = a[0] + b[0], sz = a[1] + b[1], L = Math.hypot(sx, sz);
    if (L < 1e-6) return { p, m: a, k: 1 };
    const m: OP = [sx / L, sz / L];
    return { p, m, k: 1 / Math.max(0.2, m[0] * a[0] + m[1] * a[1]) };
  });
}
const offPath = (V: { p: OP; m: OP; k: number }[], n: number): OP[] => V.map(v => [v.p[0] + v.m[0] * n * v.k, v.p[1] + v.m[1] * n * v.k] as OP);
/** Profil süpürme parçası. Kapalı yol saat yönü tersine çevrilir (n > 0 hep dışa). o / h: önizleme için ön görünüş izi. */
function sweep(path: OP[], closed: boolean, pr: OP[], m: OMat, c?: string): OPiece {
  const P = closed && polyArea(path) < 0 ? [...path].reverse() : path;
  const V = miterOf(P, closed), ns = pr.map(p => p[0]), ys = pr.map(p => p[1]);
  const a = offPath(V, Math.max(...ns)), b = offPath(V, Math.min(...ns));
  return { o: closed ? a : [...a, ...b.reverse()], h: closed ? [b] : undefined, y0: Math.min(...ys), y1: Math.max(...ys), m, c, sw: { path: P, closed, pr } };
}
/** Profil yüze göre (n, h) yazılır — h yüzden dışa yükseklik: iç yüzde y = yüz − h, dış yüzde y = yüz + h. */
const onFace = (pr: OP[], face: number, s: -1 | 1): OP[] => pr.map(([n, h]) => [n, face + s * h] as OP);
/** Düz çıta / kayıt: a → b doğrusu boyunca profil. */
const bar = (a: OP, b: OP, pr: OP[], m: OMat, c?: string) => sweep([a, b], false, pr, m, c);

const OMESH = new Map<OMeshId, { v: Int16Array; i: Uint16Array; bb: number[] }>();
/** Gömülü ağ (köşe: int16 · 0,1 mm, üçgen: uint16) — ilk kullanımda çözülür. */
function omesh(id: OMeshId) {
  let x = OMESH.get(id);
  if (!x) {
    const dec = (s: string) => { const b = atob(s), u = new Uint8Array(b.length); for (let k = 0; k < b.length; k++) u[k] = b.charCodeAt(k); return u.buffer; };
    const [vs, is] = OMESH_SRC[id], v = new Int16Array(dec(vs)), i = new Uint16Array(dec(is)), bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let k = 0; k < v.length; k++) { const c = k % 3, q = v[k] / 10; if (q < bb[c]) bb[c] = q; if (q > bb[c + 3]) bb[c + 3] = q; }
    x = { v, i, bb };
    OMESH.set(id, x);
  }
  return x;
}
/** DWG ağı parçası (kontursuz: yuvarlak yüzeyde çizgi kalabalığı olmasın). */
function meshPiece(id: OMeshId, x: number, y: number, z: number, sx: number, sy: number, m: OMat, r = 0): OPiece {
  const { bb } = omesh(id), cs = Math.cos(r), sn = Math.sin(r);
  const o = ([[bb[0], bb[2]], [bb[3], bb[2]], [bb[3], bb[5]], [bb[0], bb[5]]] as OP[]).map(([a, c]) => [x + sx * (a * cs - c * sn), z + a * sn + c * cs] as OP);
  const ya = y + sy * bb[1], yb = y + sy * bb[4];
  return { o, y0: Math.min(ya, yb), y1: Math.max(ya, yb), m, ne: true, ms: { id, x, y, z, sx, sy, r } };
}
/** Ayna (x → W − x): sağ menteşe / aynalı pencere. Açık yollar ters çevrilir (n yönü korunur), ağlar sx ile aynalanır. */
function mirrorX(ps: OPiece[], W: number): OPiece[] {
  const X = (P: OP[]) => P.map(([x, z]) => [W - x, z] as OP);
  return ps.map(p => ({
    ...p, o: X(p.o), h: p.h?.map(X),
    sw: p.sw && { ...p.sw, path: X(p.sw.path).reverse() },
    ms: p.ms && { ...p.ms, x: W - p.ms.x, sx: -p.ms.sx },
  }));
}
/** Halka parça: dış hat − iç hat. */
/** Kemerli boşluğun üst köşeleri (duvar dolgusu): boşluk dikdörtgen açılır, kemerin dışı duvarla kapanır. */
const spandrels = (hw: number, hh: number, zs: number, T: number): OPiece[] => {
  const R = hw / 2;
  return [
    { o: [[0, zs], [0, hh], [R, hh], ...arcPts(R, zs, R, Math.PI / 2, Math.PI, 14).slice(1, -1)], y0: 0, y1: T, m: 'wall' },
    { o: [[hw, zs], [hw, hh], [R, hh], ...arcPts(R, zs, R, Math.PI / 2, 0, 14).slice(1, -1)], y0: 0, y1: T, m: 'wall' },
  ];
};
const ringPiece = (inner: OP[], w: number, y0: number, y1: number, m: OMat, c?: string): OPiece => ({ o: offsetPoly(inner, w), h: [inner], y0, y1, m, c });

// ── Kapı kanadı süslemeleri (kanat koordinatı: lx 0..LW menteşe tarafından, lz 0..LH alttan) ──
/** Konum: ≥ 0 baştan mm, < 0 sondan mm, [f, ek] = f · boy + ek (orana bağlı, ölçüyle uzar). */
type Q = number | [number, number];
const qv = (v: Q, L: number) => (Array.isArray(v) ? v[0] * L + v[1] : v >= 0 ? v : L + v);
type GlassShape = 'rect' | 'bow' | 'tilt' | 'cap' | 'circle';
type Deco =
  | { k: 'g'; x: [Q, Q]; z: [Q, Q]; bars?: number; grid?: [number, number]; bead?: 'w' | 'dark' | 'gold' | 'none'; sh?: GlassShape }
  | { k: 'p'; x: [Q, Q]; z: [Q, Q]; st?: 'mold' | 'gold' | 'raised' | 'double' | 'flat'; sh?: GlassShape }
  | { k: 'l'; pts: [Q, Q][]; w?: number }
  | { k: 's'; x: [Q, Q]; z: [Q, Q]; c: string };
function shapeOfQ(sh: GlassShape | undefined, x0: number, z0: number, x1: number, z1: number): OP[] {
  const w = x1 - x0, h = z1 - z0;
  if (sh === 'bow') {   // kum saati: yanlar içe kavisli
    const sag = Math.min(0.2 * w, 120), L: OP[] = [], Rr: OP[] = [];
    for (let i = 0; i <= 16; i++) { const t = i / 16, z = z0 + h * t, s = sag * Math.sin(Math.PI * t); L.push([x0 + s, z]); Rr.push([x1 - s, z]); }
    return [...Rr, ...L.reverse()];
  }
  if (sh === 'tilt') {   // eğik cam: üst / alt kenar eğik, sağ kenar içe kavisli
    const R: OP[] = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12; R.push([x1 - Math.min(0.12 * w, 70) * Math.sin(Math.PI * t), z0 + 0.08 * h * (1 - t) * 0 + (h - 0.06 * h) * t + 0.03 * h]); }
    return [[x0, z0], ...R, [x0 + 0.04 * w, z1]];
  }
  if (sh === 'cap') {   // omuzlu kemer üst (02D2 / 02D95)
    const rise = Math.min(0.12 * h, 0.18 * w, 160), sh0 = z1 - rise, P: OP[] = [[x0, z0], [x1, z0], [x1, sh0]];
    for (let i = 0; i <= 16; i++) { const t = i / 16, x = x1 - w * t; P.push([x, sh0 + rise * Math.sin(Math.PI * t)]); }
    P.push([x0, sh0]);
    return P;
  }
  if (sh === 'circle') { const r = Math.min(w, h) / 2; return arcPts((x0 + x1) / 2, (z0 + z1) / 2, r, 0, Math.PI * 2, 40).slice(0, -1); }
  return Rq(x0, z0, x1, z1);
}

// ── Kol ve menteşe (SABİT ölçü — DWG ağları: kol 130 × 25, rozet ø50, anahtar rozeti 100 mm altta, rozet kilit kenarından 63) ──
const circ = (cx: number, cz: number, r: number, n = 18): OP[] => arcPts(cx, cz, r, 0, Math.PI * 2, n).slice(0, -1);
/** Kapı kolu (iki yüze, DWG ağı): lockX = kanat kilit kenarı, toHinge = kilit kenarından menteşeye yön (±1), zc = kol kotu, yIn / yOut = kanat yüzleri.
 *  Kol menteşe tarafına uzanır (DWG); dışarıdan bakınca da aynı yöne. */
function doorHandle(out: OPiece[], lockX: number, toHinge: number, zc: number, yIn: number, yOut: number, m: OMat = 'metal') {
  const rx = lockX + toHinge * 63, sx = -toHinge;
  for (const [y, sy] of [[yIn, -1], [yOut, 1]] as const)
    out.push(meshPiece('drose', rx, y, zc, sx, sy, m), meshPiece('dlever', rx, y, zc, sx, sy, m), meshPiece('dkey', rx, y, zc - 100, sx, sy, m));
}
/** Kapı menteşesi: yuvarlak gövde (ø14) + uç topuzları, menteşe kenarında açılış yüzünde. */
function doorHinge(out: OPiece[], x: number, y: number, z: number, m: OMat = 'chrome') {
  out.push(bar([x, z - 50], [x, z + 50], circ(0, y, 7, 16), m));
  for (const s of [-1, 1]) out.push(bar([x, z + s * 50], [x, z + s * 56], circ(0, y, 4.5, 12), m));
}
/** Pencere kolu (DWG ağı, iç yüzde): x, z = pivot; 'down' kanat (kol aşağı), 'side' vasistas (kol yana). */
const winHandle = (out: OPiece[], x: number, z: number, y: number, dir: 'down' | 'side' = 'down', m: OMat = 'chrome') =>
  out.push(meshPiece('wlever', x, y, z, 1, -1, m, dir === 'side' ? Math.PI / 2 : 0));
/** Pencere menteşesi (DWG ağı: 80 mm silindir + bilezikler); yatay için r = π/2. */
const winHinge = (out: OPiece[], x: number, z: number, y: number, horiz = false, m: OMat = 'chrome') => out.push(meshPiece('whinge', x, y, z, 1, -1, m, horiz ? Math.PI / 2 : 0));

// ── Kanatlı kapı ──
/* Aile ölçüleri (mm; n boşluk kenarından DUVARA doğru +, boşluğa doğru −):
   kj kasa (boşluk kenarı → ışık kenarı), le kanat kenarı (boşluk kenarından), ov pervaz taşması, lt kanat kalınlığı, ly kanadın iç yüzü (y),
   jamb(T, lt) kasa kesiti (içeri açılan), arch pervaz kesiti (n, h). */
type Fam = { kj: number; le: number; ov: number; gap: number; lt: number; ly: number; jamb: (T: number, lt: number) => OP[]; arP: OP[] };
/** 01 iç kapı (DWG 01LR201C): pervaz 100 × 18 kenarları R4 + iç kenarda ince oluk; kasa 33 (10 lambalı, pervazın altına girer), duvardan
 *  8 taşar; kanat 42, duvar yüzünden 3 dışarıda; kanat kasa ışığına 5,5 biner. */
const F01: Fam = {
  kj: 33, le: 27.5, ov: 96, gap: 13, lt: 42, ly: -3,
  jamb: T => fillet([[2, -8], [-23, -8], [-23, 41], [-33, 41], [-33, T + 8], [2, T + 8]], [0, 3, 0, 0, 3, 0]),
  arP: fillet([[-4, 0], [-4, 18], [5, 18], [5, 16.5], [8, 16.5], [8, 18], [96, 18], [96, 0]], [0, 4, 0, 0, 0, 0, 4, 0]),
};
/** 02 kapı (DWG 02D1): kasa 70 × duvar, pervaz 60 × 15 üç V oluklu (kasanın üstünde), kanat 65 duvar yüzüyle aynı; 12'lik lamba. */
const F02: Fam = {
  kj: 70, le: 75, ov: 0, gap: 10, lt: 65, ly: 0,
  jamb: (T, lt) => { const s0 = Math.min(lt + 2, T - 8), s1 = Math.min(lt + 32, T); return [[0, 0], [-70, 0], [-70, s0], [-82, s0], [-82, s1], [-70, s1], [-70, T], [0, T]]; },
  arP: fillet([[-60, 0], [-60, 12], [-57, 15], [-53, 15], [-50, 12], [-47, 15], [-33, 15], [-30, 12], [-27, 15], [-13, 15], [-10, 12], [-7, 15], [-3, 15], [0, 12], [0, 0]],
    [0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 0]),   // oluklar yuvarlatılmış: gölgeyle okunur, çizgi kalabalığı yapmaz
};
/** Boşluk kenarı yolu (sağ alt → yukarı → üst / kemer → sol alt; tabanda açık): n > 0 duvara. */
function uPath(hw: number, hh: number, arch: boolean, d = 0): OP[] {
  if (!arch) return [[hw - d, 0], [hw - d, hh - d], [d, hh - d], [d, 0]];
  const R = hw / 2, zs = hh - R;
  return [[hw - d, 0], ...arcPts(R, zs, R - d, 0, Math.PI, 32), [d, 0]];
}
/** Kanat yüzüne profiller (h > 0 yüzden dışa). */
const PR_BEAD = (dg: number) => fillet([[8, 0], [8, 4], [-14, 4], [-14, -dg], [0, -dg], [0, 0]], [0, 2, 2, 0, 0, 0]);   // DWG cam çıtası 22 × 4
const PR_MOLD = fillet([[0, 0], [0, 3], [3, 6], [8, 8], [14, 8], [18, 6], [22, 2], [22, 0]], [0, 1.5, 2, 3, 3, 2, 1.5, 0]);   // bolection çıta 22 × 8
const PR_HALF = (w: number) => fillet([[0, 0], [0, w / 4], [w / 2, w / 2], [w, w / 4], [w, 0]], [0, w / 4, w / 3, w / 4, 0]);   // yarım yuvarlak
interface DoorSpec { leaf?: string; deco?: Deco[]; arch?: boolean; side?: { w: number; deco?: Deco[] }; double?: boolean; frame?: string; trim?: 'gold' }
function swingDoor(c: OCtx, f: Fam, sp: DoorSpec): OPiece[] {
  const out: OPiece[] = [], { hw, hh, T } = c, fr = sp.frame, lf = sp.leaf;
  const R = hw / 2, zs = sp.arch ? hh - R : hh;
  const inn = c.swing === 'in', Y = (y: number) => (inn ? y : T - y);   // dışa açılanda kasa / kanat duvar içinde aynalanır
  const lt = Math.min(f.lt, T - 4), ly0 = inn ? f.ly : T - f.ly - lt, ly1 = ly0 + lt;
  // Kasa (boşluk kenarı boyunca, köşede gönyeli) + iki yüzde pervaz.
  const U = uPath(hw, hh, !!sp.arch);
  out.push(sweep(U, false, f.jamb(T, lt).map(([n, y]) => [n, Y(y)] as OP), 'frame', fr));
  for (const [face, s] of [[0, -1], [T, 1]] as const) out.push(sweep(U, false, onFace(f.arP, face, s), 'frame', fr));
  if (sp.arch) out.push(...spandrels(hw, hh, zs, T));
  // Yan sabit (kilit tarafında): kayıt + panel.
  const sw = sp.side ? Math.min(sp.side.w, hw * 0.4) : 0, mull = sp.side ? f.kj : 0;
  const lx1 = hw - f.kj - sw - mull;   // kanat alanı sağ sınırı (kayıt solu)
  if (sw) {
    out.push({ o: Rq(lx1, 0, lx1 + mull, hh - f.kj), y0: 0, y1: T, m: 'frame', c: fr });
    const s0 = Y(Math.min(lt + 2, T - 8)), s1 = Y(Math.min(lt + 32, T));
    out.push({ o: Rq(lx1 - 12, 0, lx1, hh - f.kj), y0: Math.min(s0, s1), y1: Math.max(s0, s1), m: 'frame', c: fr });   // kayıttaki lamba
  }
  // Kanat(lar).
  const lA = f.le, lB = sw ? lx1 - (f.le - f.kj) : hw - f.le;
  const leaves: [number, number, boolean][] = sp.double ? [[lA, (lA + lB) / 2 - 2, false], [(lA + lB) / 2 + 2, lB, true]] : [[lA, lB, false]];
  const lz0 = f.gap, topZ = sp.arch ? hh : hh - f.le;
  for (const [a, b, second] of leaves) {
    const LW = b - a, LH = topZ - lz0;
    const L = (x: number) => (second ? b - x : a + x);   // ikinci kanat aynalı
    const outline: OP[] = sp.arch ? [[a, lz0], [b, lz0], [b, zs], ...arcPts(R, zs, R - f.le, 0, Math.PI, 32).slice(1, -1), [a, zs]] : Rq(a, lz0, b, lz0 + LH);
    const holes: OP[][] = [];
    const face = (pr: OP[], s: -1 | 1) => onFace(pr, s < 0 ? ly0 : ly1, s);
    const rect = (d: { x: [Q, Q]; z: [Q, Q]; sh?: GlassShape }): OP[] => {
      const x0 = L(qv(d.x[0], LW)), x1 = L(qv(d.x[1], LW));
      return shapeOfQ(d.sh, Math.min(x0, x1), lz0 + qv(d.z[0], LH), Math.max(x0, x1), lz0 + qv(d.z[1], LH));
    };
    for (const d of sp.deco ?? []) {
      if (d.k === 'g') {
        // Cam (DWG: 4 mm, kanat ortasında) + iki yüzde profilli cam çıtası (22 × 4, kanada 8 biner) + kayıtlar.
        const P = rect(d);
        holes.push(P);
        const gm = lt / 2, dg = gm - 2;
        out.push({ o: offsetPoly(P, 6), y0: ly0 + gm - 2, y1: ly0 + gm + 2, m: 'glass' });
        const bm: OMat = d.bead === 'dark' ? 'dark' : d.bead === 'gold' ? 'gold' : 'leaf';
        if (d.bead !== 'none') for (const s of [-1, 1] as const) out.push(sweep(P, true, face(PR_BEAD(dg), s), bm, bm === 'leaf' ? lf : undefined));
        const bx0 = Math.min(...P.map(p => p[0])), bx1 = Math.max(...P.map(p => p[0])), z0 = Math.min(...P.map(p => p[1])), z1 = Math.max(...P.map(p => p[1]));
        const bm2: OMat = d.bead === 'dark' ? 'dark' : 'leaf', BAR = fillet([[-11, ly0 - 4], [11, ly0 - 4], [11, ly1 + 4], [-11, ly1 + 4]], [2, 2, 2, 2]);
        for (let i = 1; i <= (d.bars ?? 0); i++) {
          const z = z0 + ((z1 - z0) * i) / ((d.bars ?? 0) + 1), s0 = spanAt(P, z) ?? [bx0, bx1];
          out.push(bar([s0[0] - 6, z], [s0[1] + 6, z], BAR, bm2, lf));
        }
        if (d.grid) {
          const [gc, gr] = d.grid;
          for (let i = 1; i < gc; i++) { const x = bx0 + ((bx1 - bx0) * i) / gc; out.push(bar([x, z0 - 6], [x, z1 + 6], BAR, 'leaf', lf)); }
          for (let i = 1; i < gr; i++) { const z = z0 + ((z1 - z0) * i) / gr; out.push(bar([bx0 - 6, z], [bx1 + 6, z], BAR, 'leaf', lf)); }
        }
      } else if (d.k === 'p') {
        const P = rect(d), st = d.st ?? 'mold';
        if (st === 'flat') {   // V oluk: koyu ince iz
          for (const s of [-1, 1] as const) out.push({ ...ringPiece(P, 4, s < 0 ? ly0 - 0.6 : ly1, s < 0 ? ly0 : ly1 + 0.6, 'groove') });
          continue;
        }
        if (st === 'raised') {
          // Kabartma tabla: kanatta boşluk; tabla göbeği 10 içeride, 46 mm eğimli pah, düz alan 2 mm geride; kanat kenarında yarım yuvarlak çıta.
          holes.push(P);
          out.push({ o: offsetPoly(P, 8), y0: ly0 + 10, y1: ly1 - 10, m: 'leaf', c: lf });
          const F = offsetPoly(P, -50);
          out.push({ o: F, y0: ly0 + 2, y1: ly1 - 2, m: 'leaf', c: lf });
          for (const s of [-1, 1] as const) {
            out.push(sweep(P, true, face([[-1, -10], [-1, -8], [-50, -2], [-50, -10]], s), 'leaf', lf));
            out.push(sweep(P, true, face(PR_HALF(8), s), 'leaf', lf));
          }
          continue;
        }
        // Çıtalı panel (bolection): yüze oturan 22 × 8 profil; 'double' içte ikinci ince çıta, 'gold' dış çıta altın + içte ince çıta.
        const m1: OMat = st === 'gold' ? 'gold' : 'leaf';
        for (const s of [-1, 1] as const) {
          out.push(sweep(P, true, face(PR_MOLD, s), m1, m1 === 'leaf' ? lf : undefined));
          if (st === 'double' || st === 'gold') out.push(sweep(offsetPoly(P, -34), true, face(PR_HALF(st === 'gold' ? 6 : 8), s), 'leaf', lf));
        }
      } else if (d.k === 'l') {
        const w = d.w ?? 4;
        for (let i = 0; i + 1 < d.pts.length; i++) {
          const p = segPoly([L(qv(d.pts[i][0], LW)), lz0 + qv(d.pts[i][1], LH)], [L(qv(d.pts[i + 1][0], LW)), lz0 + qv(d.pts[i + 1][1], LH)], w);
          out.push({ o: p, y0: ly0 - 0.6, y1: ly0, m: 'groove' }, { o: p, y0: ly1, y1: ly1 + 0.6, m: 'groove' });
        }
      } else if (d.k === 's') {
        const x0 = L(qv(d.x[0], LW)), x1 = L(qv(d.x[1], LW));
        out.push({ o: Rq(Math.min(x0, x1), lz0 + qv(d.z[0], LH), Math.max(x0, x1), lz0 + qv(d.z[1], LH)), y0: ly0 - 0.8, y1: ly1 + 0.8, m: 'leaf', c: d.c });
      }
    }
    out.push({ o: outline, h: holes, y0: ly0, y1: ly1, m: 'leaf', c: lf });
    // Kol: kilit kenarında; çift kanatta yalnız ikinci (aktif) kanatta.
    if (!sp.double || second) {
      const lock = second ? a : b, toH = second ? 1 : -1;
      doorHandle(out, lock, toH, Math.min(1050, lz0 + LH - 300), ly0, ly1, sp.trim === 'gold' ? 'gold' : 'metal');
    }
    // Menteşeler: menteşe kenarında, açılış yüzünde (üç adet).
    const hx = second ? b + 2 : a - 2, hy = inn ? ly0 : ly1;
    const zt = sp.arch ? Math.min(lz0 + LH - 220, zs - 150) : lz0 + LH - 220;   // kemerde üst menteşe kemer başlangıcının altında
    for (const z of [lz0 + 220, (lz0 + 220 + zt) / 2, zt]) doorHinge(out, hx, hy, z);
  }
  // Yan sabit panel (kilit tarafı).
  if (sw) {
    const a = lx1 + mull, b = hw - f.kj, z0 = 0, z1 = hh - f.kj, SW = b - a, SH = z1 - z0, sy0 = T / 2 - 20, sy1 = T / 2 + 20;
    const holes: OP[][] = [];
    for (const d of sp.side?.deco ?? []) {
      if (d.k !== 'g' && d.k !== 'p') continue;
      const P = shapeOfQ(d.sh, a + qv(d.x[0], SW), z0 + qv(d.z[0], SH), a + qv(d.x[1], SW), z0 + qv(d.z[1], SH));
      if (d.k === 'g') {
        holes.push(P);
        out.push({ o: offsetPoly(P, 6), y0: T / 2 - 2, y1: T / 2 + 2, m: 'glass' });
        for (const s of [-1, 1] as const) out.push(sweep(P, true, onFace(PR_BEAD(18), s < 0 ? sy0 : sy1, s), 'leaf', lf));
      } else if (d.k === 'p') for (const [y0, y1] of [[sy0 - 0.6, sy0], [sy1, sy1 + 0.6]]) out.push({ ...ringPiece(P, 4, y0, y1, 'groove') });
    }
    out.push({ o: Rq(a, z0, b, z1), h: holes, y0: sy0, y1: sy1, m: 'leaf', c: lf });
  }
  return c.hand === 'r' ? mirrorX(out, hw) : out;
}

// ── PVC doğrama: pencere, balkon kapısı, sürme, cam bölme ──
/* Yerleşim dili: h(…) yan yana, v(…) üst üste, s(…) sürme kanatlar (üst üste biner, kayıt yok).
   Hücre: F sabit cam, L sol menteşeli kanat (kol sağda), R sağ menteşeli, T vasistas (kol üstte), D balkon kapısı kanadı (kol 1050'de),
   P dolu panel, V panjur, O boş. Ekler: #cxr cam kayıtları (sütun x satır), :ölçü (> 2 → mm sabit, ≤ 2 → oran). */
type WCell = { t: string; g?: [number, number]; s: number };
type WNode = { d: 'h' | 'v' | 's'; s: number; c: (WNode | WCell)[] };
function parseLay(src: string): WNode {
  let i = 0;
  const ws = () => { while (src[i] === ' ') i++; };
  const num = () => { const m = /^[0-9.]+/.exec(src.slice(i)); i += m ? m[0].length : 0; return m ? parseFloat(m[0]) : 1; };
  const item = (): WNode | WCell => {
    ws();
    const ch = src[i];
    if ((ch === 'h' || ch === 'v' || ch === 's') && src[i + 1] === '(') {
      i += 2; const c: (WNode | WCell)[] = [];
      for (ws(); src[i] !== ')'; ws()) c.push(item());
      i++;
      const n: WNode = { d: ch, s: 1, c };
      if (src[i] === ':') { i++; n.s = num(); }
      return n;
    }
    const t = src[i++], cell: WCell = { t, s: 1 };
    for (;;) {
      if (src[i] === '#') { i++; const a = num(); i++; const b = num(); cell.g = [a, b]; continue; }
      if (src[i] === ':') { i++; cell.s = num(); continue; }
      break;
    }
    return cell;
  };
  const r = item();
  return 'd' in r ? r : { d: 'h', s: 1, c: [r] };
}
/** Boyları dağıtır: > 2 → mm sabit, ≤ 2 → kalan alanda oran. */
function split(total: number, sizes: number[], gap: number): number[] {
  const free = total - gap * (sizes.length - 1), fixed = sizes.reduce((n, s) => n + (s > 2 ? s : 0), 0), wsum = sizes.reduce((n, s) => n + (s > 2 ? 0 : s), 0);
  return sizes.map(s => (s > 2 ? s : wsum ? ((free - fixed) * s) / wsum : 0));
}
interface WinSpec { lay: string; door?: boolean; arch?: 'fan' | 'plain' | 'split'; sill?: boolean; alu?: boolean; panel?: string }
/* PVC sistemi (DWG A_120x122x20 kesitinden): kasa 62 görünür × 67 derin, duvar tarafında 17'lik R3 burunlu dudak, ışık tarafı 5 geride;
   kayıt 76; kanat kasaya 12 biner, yüzü 50, kasadan 8,7 içeride, R3 burun; eğimli cam çıtası 20, siyah conta; çift cam 4-24-4 + ara çıta. */
const FW = 62, MW = 76, OVL = 12;
const PR_FR = fillet([[0, 0], [-17, 0], [-17, 5], [-62, 5], [-62, 67], [0, 67]], [0, 3, 0, 0, 2, 0]);
const PR_MU = fillet([[-38, 5], [38, 5], [38, 67], [-38, 67]], [1.5, 1.5, 1.5, 1.5]);
const PR_SA = fillet([[0, 4], [0, -8.7], [-50, -8.7], [-50, 2], [-52, 2], [-52, 50], [-62, 50], [-62, 58], [-14, 58], [-14, 4]], [0, 3, 1.5, 0, 0, 0, 0, 1.5, 0, 0]);
const PR_BS = fillet([[-50, -4], [-53, -4], [-70, 7], [-70, 14], [-52, 14]], [0, 2, 1.5, 0, 0]);   // kanat cam çıtası
const PR_BF = fillet([[0, 5], [-3, 5], [-20, 14], [-20, 20], [0, 20]], [0, 2, 1.5, 0, 0]);         // sabit cam çıtası
function pvc(c: OCtx, sp: WinSpec): OPiece[] {
  const out: OPiece[] = [], { hw, hh, T } = c;
  const sillH = sp.door ? 0 : sp.sill === false ? 0 : 20;
  const fd = Math.min(67, T - 4), fy0 = Math.max(2, T / 2 - fd / 2), k = fd / 67;   // kasa duvarın ortasında; ince duvarda derinlik oranla
  const Yp = (pr: OP[]): OP[] => pr.map(([n, y]) => [n, fy0 + y * k] as OP);
  const box = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, m: OMat, col?: string) => {
    if (x1 - x0 > 0.1 && z1 - z0 > 0.1) out.push({ o: Rq(x0, z0, x1, z1), y0, y1, m, c: col });
  };
  /** Çift cam (iki 4 mm cam + gri ara çıta) — P cam kenarı, gy0 iç camın iç yüzü (profil y'si). */
  const glaze = (P: OP[], gy0: number, gy1: number) => {
    const a = fy0 + gy0 * k, b = fy0 + gy1 * k;
    out.push({ o: P, y0: a, y1: a + 4, m: 'glass' }, { o: P, y0: b - 4, y1: b, m: 'glass' });
    out.push({ ...ringPiece(offsetPoly(P, -12), 12, a + 4, b - 4, 'slat') });
  };
  /** Gürcü kayıtları (camın iki yüzünde + camlar arasında beyaz ara kayıt). */
  const muntins = (g: [number, number] | undefined, P: OP[], gy0: number, gy1: number) => {
    if (!g) return;
    const xs = P.map(p => p[0]), zs = P.map(p => p[1]), ga = Math.min(...xs), gb = Math.max(...xs), za = Math.min(...zs), zb = Math.max(...zs);
    const a = fy0 + gy0 * k, b = fy0 + gy1 * k;
    const prs: [OP[], OMat][] = [[fillet([[-11, a], [-11, a - 7], [11, a - 7], [11, a]], [0, 2, 2, 0]), 'frame'], [fillet([[-11, b], [-11, b + 7], [11, b + 7], [11, b]], [0, 2, 2, 0]), 'frame'],
      [[[-9, a + 4], [9, a + 4], [9, b - 4], [-9, b - 4]], 'frame']];
    const [gc, gr] = g;
    for (let i = 1; i < gc; i++) { const x = ga + ((gb - ga) * i) / gc; for (const [pr, m] of prs) out.push(bar([x, za], [x, zb], pr, m)); }
    for (let i = 1; i < gr; i++) { const z = za + ((zb - za) * i) / gr; for (const [pr, m] of prs) out.push(bar([ga, z], [gb, z], pr, m)); }
  };
  // Denizlik (iç tarafta 22 taşar, ön kenarlar yuvarlak) / eşik.
  if (sillH) out.push(bar([0, sillH], [hw, sillH], fillet([[0, -22], [0, fy0 + 10], [sillH, fy0 + 10], [sillH, -22]], [6, 0, 0, 6]), 'sill'));
  const bot = sillH, top = sp.arch ? hh - hw / 2 : hh, R = hw / 2;
  // Kasa: boşluk çevresi boyunca profil (kemerde kemer boyunca).
  const hole: OP[] = sp.arch ? [[0, bot], [hw, bot], ...arcPts(R, top, R, 0, Math.PI, 36)] : Rq(0, bot, hw, top);
  out.push(sweep(hole, true, Yp(PR_FR), 'frame'));
  const fixedGlass = (P: OP[], g?: [number, number]) => {   // sabit cam: çıta + conta + çift cam + dış dudak
    out.push(sweep(P, true, Yp(PR_BF), 'frame'), sweep(P, true, Yp([[-20, 20], [-20, 17], [-23, 20]]), 'rubber'));
    out.push(sweep(P, true, Yp(fillet([[0, 52], [-8, 52], [-8, 56], [0, 60]], [0, 0, 2, 0])), 'frame'), sweep(P, true, Yp([[-8, 52], [-11, 52], [-8, 55]]), 'rubber'));
    glaze(offsetPoly(P, -4), 20, 52);
    muntins(g, offsetPoly(P, -20), 20, 52);
  };
  if (sp.arch) {
    out.push(...spandrels(hw, hh, top, T));
    out.push(bar([FW, top], [hw - FW, top], Yp(PR_MU), 'frame'));   // kemer altı kayıt
    const ri = R - FW, h2 = MW / 2, a0 = Math.asin(Math.min(0.95, h2 / ri)), zA = top + h2;
    const arcIn: OP[] = arcPts(R, top, ri, a0, Math.PI - a0, 28);
    if (sp.lay === 'P') out.push({ o: arcIn, y0: fy0 + 10 * k, y1: fy0 + 57 * k, m: 'panel', c: sp.panel });   // kör panel: kemer de dolu
    else {
      fixedGlass(arcIn);
      const hub = ri * 0.36, BR = Yp(fillet([[-11, 20], [-11, 12], [11, 12], [11, 20]], [0, 2, 2, 0]));
      if (sp.arch === 'fan') {
        for (const a of [Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4])
          out.push(bar([R + Math.cos(a) * (hub + 11), top + Math.sin(a) * (hub + 11)], [R + Math.cos(a) * (ri - 18), top + Math.sin(a) * (ri - 18)], BR, 'frame'));
        out.push(sweep(arcPts(R, top, hub, Math.asin(Math.min(0.95, h2 / hub)), Math.PI - Math.asin(Math.min(0.95, h2 / hub)), 16).reverse(), false, BR, 'frame'));
      } else if (sp.arch === 'split') out.push(bar([R, zA], [R, top + ri - 18], BR, 'frame'));
    }
  }
  const x0 = FW, x1 = hw - FW, z0 = bot + FW, z1 = sp.arch ? top - MW / 2 : top - FW;
  // Yerleşim.
  const cell = (cl: WCell, a: number, b: number, za: number, zb: number) => {
    const t = cl.t;
    if (t === 'O') return;
    if (t === 'P' || t === 'V') {
      if (t === 'P') box(a, za, b, zb, fy0 + 10 * k, fy0 + 57 * k, 'panel', sp.panel);
      else box(a, za, b, zb, fy0 + 53 * k, fy0 + 57 * k, 'dark');   // panjur: arkası koyu
      if (t === 'P') out.push(sweep(Rq(a, za, b, zb), true, Yp(fillet([[0, 5], [-3, 5], [-14, 10], [0, 10]], [0, 2, 0, 0])), 'frame'));
      if (t === 'V') for (let z = zb - 20; z > za + 30; z -= 45) out.push(bar([a, z], [b, z], fillet([[0, fy0 + 2], [5, fy0 + 2], [33, fy0 + 34], [28, fy0 + 34]], [1, 1, 1, 1]), 'slat'));
      return;
    }
    if (t === 'F') { fixedGlass(Rq(a, za, b, zb), cl.g); return; }
    // Açılır kanat: kasa / kayıt ışık kenarına 12 biner.
    const sa = a - OVL, sb = b + OVL, sza = za - OVL, szb = zb + OVL, S = Rq(sa, sza, sb, szb);
    out.push(sweep(S, true, Yp(PR_SA), 'frame'), sweep(S, true, Yp(PR_BS), 'frame'));
    out.push(sweep(S, true, Yp([[-70, 14], [-70, 11], [-73, 14]]), 'rubber'), sweep(S, true, Yp([[-62, 50], [-65, 50], [-62, 47]]), 'rubber'));
    out.push(sweep(S, true, Yp([[0, 4], [0, 5], [-12, 5], [-12, 4]]), 'rubber'));   // kanat–kasa contası
    glaze(offsetPoly(S, -58), 14, 48);
    muntins(cl.g, offsetPoly(S, -70), 14, 48);
    const yF = fy0 - 8.7 * k, zm = (sza + szb) / 2;
    if (t === 'L' || t === 'D' || t === 'R') {
      const lockR = t !== 'R', hx = lockR ? sb - 25 : sa + 25;
      const hz = t === 'D' ? Math.max(sza + 200, Math.min(1050, szb - 200)) : Math.max(sza + 150, Math.min(zm, szb - 150));
      winHandle(out, hx, hz, yF);
      if (t === 'D') out.push(meshPiece('wlever', hx, fy0 + 58 * k, hz, 1, 1, 'chrome'));   // balkon kapısı: dış yüzde de kol
      const hgx = lockR ? sa - 6.4 : sb + 6.4;
      for (const z of [sza + 130, szb - 130]) winHinge(out, hgx, z, fy0 - 1.25 * k);
    } else if (t === 'T') {
      winHandle(out, (sa + sb) / 2, szb - 25, yF, 'side');
      for (const x of [sa + 130, sb - 130]) winHinge(out, x, sza - 6.4, fy0 - 1.25 * k, true);
    }
  };
  const lay = (n: WNode, a: number, b: number, za: number, zb: number) => {
    if (n.d === 's') {   // sürme: kanatlar iki rayda, 60 mm bindirmeli
      const kk = n.c.length, ov = 60, wv = (b - a + ov * (kk - 1)) / kk, half = fd / 2;
      n.c.forEach((it, i) => {
        const sa = a + i * (wv - ov), sb = sa + wv, y0 = fy0 + (i % 2 ? half + 2 : 4), y1 = y0 + Math.min(34, half - 6), cl = it as WCell, S = Rq(sa, za, sb, zb);
        out.push(sweep(S, true, fillet([[0, y0], [-60, y0], [-60, y1], [0, y1]], [2.5, 1.5, 0, 0]), 'frame'));
        out.push(sweep(S, true, fillet([[-60, y0 + 2], [-63, y0 + 2], [-74, y0 + 8], [-74, y0 + 12], [-60, y0 + 12]], [0, 2, 1.5, 0, 0]), 'frame'));
        const G = offsetPoly(S, -66), gm = (y0 + y1) / 2;
        out.push({ o: G, y0: gm - 7, y1: gm - 3, m: 'glass' }, { o: G, y0: gm + 3, y1: gm + 7, m: 'glass' });
        if (cl.g) muntins(cl.g, offsetPoly(S, -74), (gm - 7 - fy0) / k, (gm + 7 - fy0) / k);
        // Çekme kolu: kanadın dış (bindirmesiz) kenarında, yuvarlak çubuk.
        const hx = i === 0 ? sa + 30 : sb - 30, hz = sp.door ? Math.min(1050, (za + zb) / 2) : (za + zb) / 2;
        const yb = Math.min(y0, fy0);
        out.push(bar([hx, hz - 70], [hx, hz + 70], fillet([[-10, yb - 4], [-10, yb - 22], [10, yb - 22], [10, yb - 4]], [0, 4, 4, 0]), 'chrome'));
      });
      return;
    }
    const sizes = n.c.map(x => x.s);
    if (n.d === 'h') {
      const ws = split(b - a, sizes, MW);
      let x = a;
      n.c.forEach((it, i) => {
        if (i) { out.push(bar([x + MW / 2, za], [x + MW / 2, zb], Yp(PR_MU), 'frame')); x += MW; }
        if ('d' in it) lay(it, x, x + ws[i], za, zb); else cell(it, x, x + ws[i], za, zb);
        x += ws[i];
      });
    } else {
      // v: yukarıdan aşağı yazılır (üstteki ilk).
      const hs = split(zb - za, sizes, MW);
      let z = zb;
      n.c.forEach((it, i) => {
        if (i) { out.push(bar([a, z - MW / 2], [b, z - MW / 2], Yp(PR_MU), 'frame')); z -= MW; }
        if ('d' in it) lay(it, a, b, z - hs[i], z); else cell(it, a, b, z - hs[i], z);
        z -= hs[i];
      });
    }
  };
  lay(parseLay(sp.lay), x0, x1, z0, z1);
  const res = out.map(p => (p.m === 'frame' ? { ...p, m: 'pvc' as OMat } : p));   // doğrama plastik: PVC katmanı / malzemesi
  return c.hand === 'r' ? mirrorX(res, hw) : res;
}

// ── Katalog ──
const m = (id: string, kind: OpenKind, group: string, name: string, cm: [number, number, number], o: Partial<OModel> & { build: OModel['build'] }): OModel =>
  ({ id, kind, group, name, W: cm[0] * 10, H: cm[1] * 10, D: cm[2] * 10, ov: 0, ovT: 0, swing: false, ...o });
const d01 = (id: string, name: string, sp: DoorSpec, group = 'Interior'): OModel =>
  m(id, 'door', group, name, [111, 218, 12], { ov: F01.ov, ovT: F01.ov, swing: true, build: c => swingDoor(c, F01, sp) });
const d02 = (id: string, name: string, cm: [number, number, number], sp: DoorSpec, group = 'Entrance & classic'): OModel =>
  m(id, 'door', group, name, cm, { swing: true, arch: sp.arch, build: c => swingDoor(c, F02, sp) });
const dp = (id: string, name: string, cm: [number, number, number], sp: WinSpec, swing = false, group = 'Balcony & sliding'): OModel =>
  m(id, 'door', group, name, cm, { swing, build: c => pvc(c, { ...sp, door: true }) });
const w = (id: string, name: string, cm: [number, number, number], sp: WinSpec, group: string): OModel =>
  m(id, 'window', group, name, cm, { arch: !!sp.arch, build: c => pvc(c, sp) });

// İç kapı süsleri (kanat 870 × 2047 — kenar paylar sabit, aralar oranla)
const G = (x: [Q, Q], z: [Q, Q], o: Partial<Extract<Deco, { k: 'g' }>> = {}): Deco => ({ k: 'g', x, z, ...o });
const Pn = (x: [Q, Q], z: [Q, Q], st: Extract<Deco, { k: 'p' }>['st'] = 'mold', sh?: GlassShape): Deco => ({ k: 'p', x, z, st, sh });
const Hl = (z: Q, x0: Q = 0, x1: Q = -0.001): Deco => ({ k: 'l', pts: [[x0, z], [x1, z]] });
const Vl = (x: Q, z0: Q, z1: Q): Deco => ({ k: 'l', pts: [[x, z0], [x, z1]] });
const RL = (x0: Q, z0: Q, x1: Q, z1: Q): Deco => ({ k: 'l', pts: [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]] });
const curveL = (side: 1 | -1, inset: number, sag: number): Deco => ({
  k: 'l', pts: Array.from({ length: 13 }, (_, i) => { const t = i / 12; const x = inset + sag * Math.sin(Math.PI * t); return [side > 0 ? x : -x - 0.001, [t, 0]] as [Q, Q]; }),
});
const UP: [Q, Q] = [[0.44, 60], -150];   // üst cam / panel
const MID3: [Q, Q] = [300, -150];
const OPEN_MODELS: OModel[] = [
  // ── 01 iç kapılar ──
  d01('01LIMA203', 'Lima — flush', {}),
  d01('01LN201', 'Line — strip', { leaf: '#ddddc0', deco: [{ k: 's', x: [[0.78, 0], [0.78, 40]], z: [0, -0.001], c: '#ffffff' }] }),
  d01('01LR201', 'Line 201 — band', { deco: [Hl([0.45, 0]), Hl([0.45, 55])] }),
  d01('01LR201C', 'Line 201 — glass', { deco: [G([150, -150], MID3, { bars: 2 })] }, 'Interior glass'),
  d01('01LR202', 'Line 202 — grooves', { deco: [Hl([0.2, 0]), Hl([0.4, 0]), Hl([0.6, 0]), Hl([0.8, 0])] }),
  d01('01LR202C', 'Line 202 — dark glass', { deco: [G([150, -150], MID3, { bars: 2, bead: 'dark' })] }, 'Interior glass'),
  d01('01LR203', 'Line 203 — panel lines', { deco: [Vl(120, 120, -120), Vl(-120, 120, -120), Hl([0.25, 0], 120, -120), Hl([0.5, 0], 120, -120), Hl([0.75, 0], 120, -120)] }),
  d01('01LR203C', 'Line 203 — glass', { deco: [G([150, -150], [[0.28, 0], -150], { bars: 2 }), Hl([0.2, 0], 120, -120)] }, 'Interior glass'),
  d01('01LR205', 'Line 205 — offset grooves', { deco: [Hl([0.82, 0], 0, [0.45, 0]), Hl([0.62, 0], [0.55, 0], -0.001), Hl([0.42, 0], 0, [0.45, 0]), Hl([0.22, 0], [0.55, 0], -0.001)] }),
  d01('01LR205C', 'Line 205 — glass', { deco: [G([150, -150], [[0.25, 0], -150], { bars: 2 })] }, 'Interior glass'),
  d01('01LR207', 'Line 207 — frames', { deco: [RL(120, [0.42, 0], [0.55, 0], -150), RL([0.45, 0], 150, -150, [0.62, 0])] }),
  d01('01LR207C', 'Line 207 — glass', { deco: [G([130, [0.6, 0]], [[0.42, 0], -150]), RL([0.45, 0], 150, -150, [0.62, 0])] }, 'Interior glass'),
  d01('01LR208', 'Line 208 — brick', { deco: [Hl([0.2, 0]), Hl([0.4, 0]), Hl([0.6, 0]), Hl([0.8, 0]), Vl([0.33, 0], [0.8, 0], -0.001), Vl([0.66, 0], [0.6, 0], [0.8, 0]), Vl([0.4, 0], [0.4, 0], [0.6, 0]), Vl([0.6, 0], [0.2, 0], [0.4, 0]), Vl([0.33, 0], 0, [0.2, 0])] }),
  d01('01LR208C', 'Line 208 — glass', { deco: [G([150, -150], [[0.22, 0], -150], { bars: 2 })] }, 'Interior glass'),
  d01('01LR209', 'Line 209 — slant', { deco: [0.15, 0.32, 0.5, 0.68, 0.85].map(t => ({ k: 'l', pts: [[0, [t, -60]], [-100, [t, 60]]] }) as Deco).concat([curveL(-1, 100, 70)]) }),
  d01('01LR209C', 'Line 209 — glass', { deco: [G([120, -110], [180, -170], { sh: 'tilt' })] }, 'Interior glass'),
  d01('01LR210', 'Line 210 — curves', { deco: [curveL(1, 110, 90), curveL(-1, 110, 90), Hl([0.33, 0], 200, -200), Hl([0.66, 0], 200, -200)] }),
  d01('01LR210C', 'Line 210 — glass', { deco: [G([130, -130], [140, -140], { bars: 2, sh: 'bow' })] }, 'Interior glass'),
  d01('01LR212', 'Line 212 — band', { deco: [Hl([0.45, 0]), Hl([0.45, 70])] }),
  d01('01LR212C', 'Line 212 — glass', { deco: [G([150, -150], [[0.12, 0], -150], { bars: 2 })] }, 'Interior glass'),
  d01('01LS201', 'Classic 201', { deco: [Pn([130, -130], UP), Pn([130, -130], [180, [0.3, 0]])] }, 'Interior panel'),
  d01('01ML201', 'Modern 201', { deco: [Pn([130, -130], [150, -150], 'double')] }, 'Interior panel'),
  d01('01ML201C', 'Modern 201 — glass', { deco: [G([140, -140], [160, -160])] }, 'Interior glass'),
  d01('01ML202', 'Modern 202 — gold', { deco: [Pn([130, -130], UP, 'gold'), Pn([130, -130], [180, [0.3, 0]], 'gold')] }, 'Interior panel'),
  d01('01ML202C', 'Modern 202 — gold glass', { deco: [G([130, -130], UP, { bead: 'gold' }), Pn([130, -130], [180, [0.3, 0]], 'gold')] }, 'Interior glass'),
  d01('01ML203', 'Modern 203', { deco: [Pn([130, -130], UP, 'double'), Pn([130, -130], [180, [0.3, 0]], 'double')] }, 'Interior panel'),
  d01('01ML203C', 'Modern 203 — glass', { deco: [G([140, -140], UP), Pn([130, -130], [180, [0.3, 0]], 'double')] }, 'Interior glass'),
  d01('01ML204', 'Modern 204', { deco: [Pn([130, -130], [130, -130], 'double')] }, 'Interior panel'),
  d01('01ML204C', 'Modern 204 — glass', { deco: [G([150, -150], [180, -150], { bead: 'dark' })] }, 'Interior glass'),
  d01('01ML206', 'Modern 206', { deco: [Pn([130, -130], [[0.47, 0], -130], 'flat'), Pn([130, -130], [130, [0.42, 0]], 'flat')] }, 'Interior panel'),
  d01('01ML206C', 'Modern 206 — glass', { deco: [G([140, -140], [200, -160])] }, 'Interior glass'),
  d01('01ML207', 'Modern 207', { deco: [Pn([130, -130], [[0.55, 0], -130], 'double'), Pn([130, -130], [[0.38, 0], [0.5, 0]], 'double'), Pn([130, -130], [150, [0.33, 0]], 'double')] }, 'Interior panel'),
  d01('01ML207C', 'Modern 207 — grid glass', { deco: [G([140, -140], [[0.3, 0], -140], { grid: [2, 3] }), Pn([130, -130], [150, [0.25, 0]], 'mold')] }, 'Interior glass'),
  d01('01ML208', 'Modern 208', { deco: [Pn([130, -130], [180, -150], 'mold')] }, 'Interior panel'),
  d01('01ML208C', 'Modern 208 — grid glass', { deco: [G([140, -140], [[0.3, 0], -140], { grid: [2, 3] })] }, 'Interior glass'),
  d01('01ML209', 'Modern 209', { deco: [Pn([130, -130], [150, -150], 'flat')] }, 'Interior panel'),
  d01('01ML209C', 'Modern 209 — grid glass', { deco: [G([140, -140], [150, -140], { grid: [2, 3] })] }, 'Interior glass'),
  d01('01ML210', 'Modern 210', { deco: [Pn([140, -140], [160, -160], 'mold')] }, 'Interior panel'),
  d01('01ML210C', 'Modern 210 — glass', { deco: [G([150, -150], [180, -150])] }, 'Interior glass'),
  d01('01ML2201', 'Modern 2201', { deco: [Pn([130, -130], [150, -150], 'raised')] }, 'Interior panel'),
  d01('01ML2201C', 'Modern 2201 — glass', { deco: [G([140, -140], [200, -150])] }, 'Interior glass'),
  d01('01ML2202', 'Modern 2202', { deco: [Pn([130, -130], UP, 'raised'), Pn([130, -130], [180, [0.32, 0]], 'raised')] }, 'Interior panel'),
  d01('01ML2202C', 'Modern 2202 — glass', { deco: [G([140, -140], UP), G([140, -140], [180, [0.32, 0]])] }, 'Interior glass'),
  d01('01ML2203', 'Modern 2203', { deco: [Pn([130, -130], [[0.68, 0], -150], 'raised'), Pn([130, -130], [[0.36, 0], [0.62, 0]], 'raised'), Pn([130, -130], [150, [0.3, 0]], 'raised')] }, 'Interior panel'),
  d01('01ML2203C', 'Modern 2203 — glass', { deco: [G([150, -150], [[0.68, 0], -160]), G([150, -150], [[0.38, 0], [0.6, 0]]), G([150, -150], [160, [0.3, 0]])] }, 'Interior glass'),
  // ── 02 kapılar ──
  d02('02D1', 'Entrance — grooves', [102, 205, 20], { deco: [Hl([0.2, 0], 60, -0.001), Hl([0.4, 0], 60, -0.001), Hl([0.6, 0], 60, -0.001), Hl([0.8, 0], 60, -0.001), Vl(60, 0, -0.001)] }),
  d02('02D2', 'Classic — arch glass', [105, 205, 20], { deco: [G([120, -120], [[0.48, 0], -120], { sh: 'cap' }), Pn([120, -120], [150, [0.4, 0]], 'raised')] }),
  d02('02D3', 'Arch door', [102, 216, 20], { arch: true, leaf: '#f6f1dc' }, 'Arch'),
  d02('02D4', 'Arch door — porthole', [102, 216, 20], { arch: true, deco: [G([[0.5, -230], [0.5, 230]], [[0.84, -230], [0.84, 230]], { sh: 'circle' })] }, 'Arch'),
  dp('02D5C', 'Glass door — grid', [100, 215, 20], { lay: 'D#2x4' }, true, 'Entrance & classic'),
  dp('02D7', 'Sliding — 2 panes', [170, 210, 20], { lay: 's(F F)' }),
  m('02D8', 'door', 'Special', 'Opening — no door', [90, 210, 20], { build: c => [
    { o: Rq(0, 0, 20, c.hh), y0: 0, y1: c.T, m: 'frame' }, { o: Rq(c.hw - 20, 0, c.hw, c.hh), y0: 0, y1: c.T, m: 'frame' }, { o: Rq(20, c.hh - 20, c.hw - 20, c.hh), y0: 0, y1: c.T, m: 'frame' }] }),
  d02('02D92', 'Side light — panels', [142, 201, 20], { deco: [0, 1, 2, 3].map(i => Pn([110, -110], [[0.04 + i * 0.24, 0], [0.22 + i * 0.24, 0]], 'flat')),
    side: { w: 320, deco: [0, 1, 2, 3].map(i => Pn([60, -60], [[0.04 + i * 0.24, 0], [0.22 + i * 0.24, 0]], 'flat')) } }, 'Side light'),
  d02('02D92C', 'Side light — glass', [142, 201, 20], { deco: [0, 1, 2, 3].map(i => G([110, -110], [[0.05 + i * 0.235, 0], [0.22 + i * 0.235, 0]])),
    side: { w: 320, deco: [0, 1, 2, 3].map(i => G([70, -70], [[0.05 + i * 0.235, 0], [0.22 + i * 0.235, 0]])) } }, 'Side light'),
  d02('02D93', 'Side light — tall', [142, 201, 20], { deco: [0, 1, 2, 3].map(i => Pn([110, -110], [[0.04 + i * 0.24, 0], [0.22 + i * 0.24, 0]], 'flat')),
    side: { w: 360, deco: [Pn([70, -70], [120, -120], 'flat')] } }, 'Side light'),
  d02('02D93C', 'Side light — tall glass', [142, 201, 20], { deco: [0, 1, 2, 3].map(i => G([110, -110], [[0.05 + i * 0.235, 0], [0.22 + i * 0.235, 0]])),
    side: { w: 360, deco: [G([80, -80], [120, -120])] } }, 'Side light'),
  d02('02D93C1', 'Classic — bow glass', [101, 207, 20], { deco: [G([110, -110], [110, -110], { sh: 'bow' })] }),
  d02('02D95', 'Classic — carved', [95, 205, 20], { deco: [Pn([120, -120], [[0.42, 0], -130], 'mold', 'cap'), Pn([120, -120], [130, [0.36, 0]], 'mold', 'cap')] }),
  m('02D96', 'door', 'Special', 'Glass wall', [400, 250, 20], { build: c => pvc(c, { lay: 'v(h(F#2x1 F#3x1 F#2x1 F#3x1):380 h(F#2x4 F#3x4 F#2x4 F#3x4))', door: true }) }),
  m('02D97', 'door', 'Special', 'Glass wall — passage', [400, 250, 20], { build: c => pvc(c, { lay: 'v(h(F#2x1 F#3x1 F#2x1):380 h(F#2x4 O:900 F#2x4))', door: true }) }),
  d02('02D9', 'Entrance — panels', [101, 201, 20], { deco: [0, 1, 2, 3, 4].map(i => Pn([140, -110], [[0.03 + i * 0.195, 0], [0.18 + i * 0.195, 0]], 'flat')).concat([Vl(60, 0, -0.001)]) }),
  dp('02D9C', 'Sliding — narrow', [101, 201, 20], { lay: 's(F F)' }),
  dp('02PVC2', 'Sliding — 2 panes', [160, 210, 20], { lay: 's(F F)' }),
  d02('02PVC3', 'Double door — glass strips', [200, 210, 20], { double: true, leaf: '#ece4cc', deco: [0, 1, 2, 3].map(i => G([150, -150], [[0.1 + i * 0.21, 0], [0.24 + i * 0.21, 0]])) }),
  dp('02PVC4', 'Sliding — wide', [240, 210, 20], { lay: 's(F F)' }),
  dp('02PVC55', 'Sliding — 3 panes', [300, 210, 20], { lay: 's(F F F)' }),
  dp('02PVC72', 'Sliding — grid', [160, 210, 20], { lay: 's(F#2x5 F#2x5)' }),
  dp('02PVC73', 'Sliding — grid wide', [200, 210, 20], { lay: 's(F#2x5 F#2x5)' }),
  dp('02PVC74', 'Sliding — grid 240', [240, 210, 20], { lay: 's(F#3x5 F#3x5)' }),
  dp('02PVC75', 'Sliding — grid 3 panes', [300, 210, 20], { lay: 's(F#2x5 F#2x5 F#2x5)' }),
  dp('02PVC96', 'Balcony door', [90, 210, 20], { lay: 'D' }, true),
  dp('02PVC97', 'Balcony door — grid', [90, 210, 20], { lay: 'D#3x5' }, true),
  // ── Pencereler ──
  w('A', 'Fixed + casement', [120, 122, 20], { lay: 'h(F R)' }, 'Casement'),
  w('B', 'Casement pair — deep', [120, 122, 20], { lay: 'h(L R)' }, 'Casement'),
  w('C', 'Casement pair', [120, 122, 20], { lay: 'h(L R)' }, 'Casement'),
  w('D', '3 panes 140', [140, 122, 20], { lay: 'h(L F R)' }, 'Casement'),
  w('E', '3 panes 160', [160, 122, 20], { lay: 'h(L F R)' }, 'Casement'),
  w('F', '3 panes 180', [180, 122, 20], { lay: 'h(L F R)' }, 'Casement'),
  w('G', '3 panes 200', [200, 122, 20], { lay: 'h(L F:1.4 R)' }, 'Casement'),
  w('H', 'Single — hinge left', [60, 122, 20], { lay: 'L' }, 'Casement'),
  w('I', 'Single — hinge right', [60, 122, 20], { lay: 'R' }, 'Casement'),
  w('J', 'Sliding 140', [140, 122, 20], { lay: 's(F F)' }, 'Sliding'),
  w('K', 'Sliding 3 panes', [160, 122, 20], { lay: 's(F F F)' }, 'Sliding'),
  w('L', 'Sliding 180', [180, 122, 20], { lay: 's(F F)' }, 'Sliding'),
  w('M', 'Transom + casement', [60, 122, 20], { lay: 'v(T:380 L)' }, 'Transom'),
  w('N', 'Fixed top + casement', [60, 122, 20], { lay: 'v(F:330 L)' }, 'Transom'),
  w('O', 'Transom + fixed', [120, 122, 20], { lay: 'h(v(T:330 L) F)' }, 'Transom'),
  w('P', 'Transom row', [120, 122, 20], { lay: 'v(h(T F):330 h(L R))' }, 'Transom'),
  w('R', 'Tall pair', [160, 192, 20], { lay: 'h(L R)' }, 'Casement'),
  w('S', 'Tilt 120', [120, 62, 20], { lay: 'T' }, 'Small'),
  w('T', 'Casement 60 × 62', [60, 62, 20], { lay: 'L' }, 'Small'),
  w('U', 'Fixed 60 × 62', [60, 62, 20], { lay: 'F' }, 'Small'),
  w('V', 'Single — grid', [60, 122, 20], { lay: 'L#2x4' }, 'Grid'),
  w('Y', 'Single — grid right', [60, 122, 20], { lay: 'R#2x4' }, 'Grid'),
  w('Z31', 'Pair — grid', [120, 122, 20], { lay: 'h(L#2x4 R#2x4)' }, 'Grid'),
  w('Z32', 'Pair — grid light', [120, 122, 20], { lay: 'h(L#2x3 R#2x3)' }, 'Grid'),
  w('Z33', 'Pair — grid 120', [120, 122, 20], { lay: 'h(L#2x4 R#2x4)' }, 'Grid'),
  w('Z34', '3 panes — grid 140', [140, 122, 20], { lay: 'h(L#2x4 F#2x4 R#2x4)' }, 'Grid'),
  w('Z35', '3 panes — grid 160', [160, 122, 20], { lay: 'h(L#2x4 F#2x4 R#2x4)' }, 'Grid'),
  w('Z36', '3 panes — grid 180', [180, 122, 20], { lay: 'h(L#2x4 F#3x4 R#2x4)' }, 'Grid'),
  w('Z37', '3 panes — grid 200', [200, 122, 20], { lay: 'h(L#2x4 F#4x4:1.4 R#2x4)' }, 'Grid'),
  w('Z38', 'Arch — fan', [112, 138, 20], { lay: 'h(L R)', arch: 'fan' }, 'Arch'),
  w('Z39', 'Arch — pair', [120, 142, 20], { lay: 'h(L R)', arch: 'split' }, 'Arch'),
  w('Z49', 'Transom grid row', [160, 172, 20], { lay: 'v(h(F#2x1 F#2x1 F#2x1):360 h(L F R))' }, 'Transom'),
  w('Z51', 'Tall pair — grid', [156, 201, 20], { lay: 'h(L#2x5 R#2x5)' }, 'Grid'),
  w('Z52', 'Tall 3 — grid', [221, 201, 20], { lay: 'h(L#2x5 F#2x5 R#2x5)' }, 'Grid'),
  w('Z53', 'Tall + transom — grid', [146, 238, 20], { lay: 'v(F#3x1:360 L#3x4)' }, 'Grid'),
  w('Z54', 'Sliding tall — grid', [266, 238, 20], { lay: 's(F#3x4 F#3x4)' }, 'Sliding'),
  w('Z55', 'Blind panel', [50, 50, 20], { lay: 'P', panel: '#eee8da', sill: false }, 'Accent'),
  w('Z56', 'Blind arch', [50, 50, 20], { lay: 'P', panel: '#eee8da', arch: 'plain', sill: false }, 'Accent'),
  w('Z57', 'Blind arch light', [50, 50, 20], { lay: 'P', panel: '#f3eee2', arch: 'plain', sill: false }, 'Accent'),
  w('Z58', 'Round panel', [60, 60, 20], { lay: 'P', panel: '#eee8da', sill: false }, 'Accent'),
  w('Z59', 'Louvre vent', [60, 60, 20], { lay: 'V', sill: false }, 'Accent'),
];
const openModel = (id: string): OModel => OPEN_MODELS.find(x => x.id === id) ?? OPEN_MODELS[0];
/** Kapı / pencere parçalarının katmanları (Goker, 18 Aralık 2026 — "cam cam katmanında, pencereler plastikse plastik katmanında"): cam →
 *  Glass, PVC doğrama → Plastic, ahşap kapı kasa / kanat / pervaz → Door, kol / menteşe → Metal, denizlik → Sill. Plastic ve Metal
 *  katman yöneticisinde zaten varsa (adıyla) onlar kullanılır; yoksa oluşturulur. Kemer köşe dolgusu duvardır. */
type OLayer = 'glass' | 'pvc' | 'door' | 'hw' | 'sill';
/** Malzeme yöneticisinde kapı / pencere parçasının adı. */
const OPART_LABEL: Partial<Record<OMat, string>> = { frame: 'Frame', pvc: 'PVC', leaf: 'Leaf', glass: 'Glass', metal: 'Handle', chrome: 'Hinge', gold: 'Hardware', sill: 'Sill',
  panel: 'Panel', groove: 'Groove', dark: 'Trim', rubber: 'Seal', slat: 'Slat' };
const OPEN_LAYERS: { k: OLayer; name: string; color: string }[] = [
  { k: 'glass', name: 'Glass', color: '#7fb3d5' }, { k: 'pvc', name: 'Plastic', color: '#c9c4bb' }, { k: 'door', name: 'Room door', color: '#b08a5f' },
  { k: 'hw', name: 'Metal', color: '#55595e' }, { k: 'sill', name: 'Sill', color: '#d9cdb8' },
];
const layerOfMat = (m: OMat): OLayer | 'wall' =>
  m === 'glass' ? 'glass' : m === 'pvc' || m === 'slat' || m === 'panel' || m === 'rubber' ? 'pvc' : m === 'metal' || m === 'chrome' || m === 'dark' ? 'hw'
    : m === 'sill' ? 'sill' : m === 'wall' ? 'wall' : 'door';
/** Modelin hangi katmanlarda parçası var (sayaçlar için; varsayılan ölçüden bir kez). */
const OLAY_CACHE = new Map<string, Set<OLayer | 'wall'>>();
function modelLayers(md: OModel): Set<OLayer | 'wall'> {
  let x = OLAY_CACHE.get(md.id);
  if (!x) {
    const { hw, hh } = holeOf(md, md.W, md.H);
    x = new Set(md.build({ hw, hh, T: 200, swing: 'in', hand: 'l' }).map(p => layerOfMat(p.m)));
    OLAY_CACHE.set(md.id, x);
  }
  return x;
}
/** Boşluk (duvarda açılan) = model ölçüsü − pervaz taşması. */
const holeOf = (md: OModel, W: number, H: number) => ({ hw: Math.max(200, W - 2 * md.ov), hh: Math.max(200, H - md.ovT) });

/** Model kanatları (tasarım koordinatı, menteşe solda): [menteşe x, kilit x] — planda açılış yayı için. */
function leavesOf(md: OModel, hw: number): [number, number][] {
  if (!md.swing) return [];
  if (md.id.startsWith('01')) return [[F01.le, hw - F01.le]];
  if (md.group === 'Balcony & sliding' || md.id === '02D5C') return [[FW - OVL, hw - FW + OVL]];
  if (md.id === '02PVC3') { const mid = hw / 2; return [[F02.le, mid - 2], [hw - F02.le, mid + 2]]; }
  const side = md.id === '02D92' || md.id === '02D92C' ? 320 : md.id === '02D93' || md.id === '02D93C' ? 360 : 0;
  const sw = side ? Math.min(side, hw * 0.4) + F02.kj : 0;
  return [[F02.le, hw - F02.le - sw]];
}

/** DWG ağları (01LR201C kol / rozet / anahtar rozeti, A_120x122x20 pencere kolu / menteşe): köşe int16 · 0,1 mm (a, b, c), üçgen uint16, base64. */
const OMESH_SRC: Record<OMeshId, [string, string]> = {
  dlever: ['oPvQAdL/oPvNAcf/eADQAdL/oPvUAfX/oPvTAen/eADUAfX/oPvSAd7/eADTAen/oPvJAbz/oPvFAbH/eADJAbz/oPvAAVgAoPvFAU8AeADAAVgAoPvQAS4AoPvSASIAeADQAS4AoPvJAUQAoPvNATkAeADJAUQAeADNATkAoPvTARcAeADSASIAeADFAU8AeADNAcf/oPu7AWEAeAC7AWEAeADSAd7/oPvUAQsAeADTARcAoPvAAaj/oPu7AZ//eADAAaj/oPvUAQAAeADUAQAAjgCvAWMAgwC+AVcAjgC5AVQAjgCkAW0AgwC0AWcAlACeAWUAlACnAVwAlACWAWkAjgCQAXQAgwCcAXkAjgCaAXMAlACQAWoAlgC1Aez/lgC1ARQAlgC2AQAAlgCyAdj/lgCyASgAlgCtAcf/lgCtATkAlgCmAbb/lgCmAUoAlgCeAav/lgCeAVUAlgCYAVwAlgCbAaf/lgCYAaT/lgCVAaP/lgCTAV4AlgCTAaH/lgCRAaH/lgCQAV8AlgCQAaH/lgCPAaH/lgCNAV8AlgCNAaH/lgCLAaP/lgCIAVwAlgCIAaT/lgCFAaf/lgCCAVUAlgCCAav/lgB+AbD/lgB6AUoAlgB6Abb/lgBzAcf/lgBzATkAlgBuASgAlgBuAdj/lgBrAez/lgBrARQAlgBqAQAAlACwAU8AgwCoAXMAlAC4AT0AjgDHASwAlAC9ASoAjgDHAdT/gwDNAdL/jgDBAcD/gwDIAb7/jgC5Aaz/gwDRARcAjgDKARYAjgDBAUAAlAC9Adb/lADAAev/jgDKAer/lADAARUAgwDIAUIAlADBAQAAjgDMAQAAgwDRAen/gwC+Aan/jgCvAZ3/lAC4AcP/gwDSAQAAlACwAbH/gwDNAS4AlACnAaT/jgCqAZj/gwCvAZP/jgCkAZP/lACjAZ//lACWAZf/lACbAZn/jgCgAZD/jgCQAYz/gwCJAYb/jgCLAYz/gwCjAYr/jgCaAY3/lACNAZb/lACQAZb/lACeAZv/gwCcAYf/jgCVAYz/gwCXAYb/lACTAZb/gwC0AZn/gwCoAY3/gwCEAYf/jgCGAY3/jgBxAZ3/lAB5AaT/lAB9AZ//jgB8AZP/gwBxAZP/jgB2AZj/lACKAZf/lACCAZv/jgBsAaT/lAB0Aar/jgCAAZD/lACFAZn/jgBnAaz/lABwAbH/jgBfAcD/gwBYAb7/gwBsAZn/gwBiAan/gwB4AY3/gwB9AYr/gwBmAaH/lABoAcP/jgBVAQAAlABgARUAlABfAQAAjgBfAUAAjgBZASwAgwBTAS4AjgBZAdT/lABjAdb/jgBWAer/gwBTAdL/jgBnAVQAlAB5AVwAlABwAU8AjgBxAWMAgwBsAWcAjgB8AW0AjgBWARYAlABjASoAlABoAT0AgwBYAUIAlABgAev/gwBOAQAAgwBPARcAgwBiAVcAewCcAXsAeACQAX0AeACWAXwAfQCpAXQAeACjAXgAeACpAXQAjgCGAXMAlACKAWkAeACcAXsAeACvAW8AgwCQAXsAgwCEAXkAgwB4AXMAeAC1AWkAlACCAWUAeADUAQsAeAC7AZ//eAC1AZf/fQC1AZj/eADFAbH/egCXAYT/eACWAYT/egCQAYP/egCcAYX/eACjAYj/eACcAYX/fQCwAZL/ewCpAYz/gwCQAYX/eACQAYP/eACvAZH/eACpAYz/ewCkAYj/egCJAYT/eABrAZf/fQBwAZL/eABxAZH/ewB8AYj/ewB3AYz/eABbAbH/egCEAYX/eAB9AYj/eAB3AYz/eABgAaj/eABlAZ//eACKAYT/eACEAYX/fQBrAZj/eABbAU8AeABXAUQAeABMAQsAfQBNAQAAeABMAQAAeABTAcf/ewBNAen/eABMAfX/gwBPAen/eABNAen/eABTATkAeABRAS4AeABOASIAewBNARcAeABNARcAeABgAVgAeABOAd7/eABRAdL/eABrAWkAeABlAWEAeABxAW8AfQB3AXQAewCEAXsAeAB9AXgAeACEAXsAeAB3AXQAeABXAbz/eACKAXwAoPuQAX0AoPuWAXwAAACQAX0AoPucAXsAoPujAXgAoPupAXQAoPuvAW8AoPu1AWkAoPtrAZf/x/9xAZH/oPtxAZH/OgBxAZH/9f+KAYT/AACPAYP/oPuKAYT/CwCKAYP/oPu1AZf/AACQAYP/oPuQAYP/6f+DAYX/oPuEAYX/oPt9AYj/6f+EAYX/oPuvAZH/oPujAYj/oPucAYX/oPupAYz/oPt3AYz/0v93AYz/LgB3AYz/oPuWAYT/9f+JAYT/oPtbAbH/qP9gAaj/oPtgAaj/WQBgAaj/p/9fAan/oPtlAZ//vP9rAZf/RQBrAZf/u/9qAZj/3f98AYj/3f99AYj/oPtTATkAjP9RAS4AoPtRAS4AdQBRAS4Ajf9RATAAoPtNAen/iP9OAd7/oPtOAd7/iP9OAeD/jP9RAdL/oPtRAdL/dQBRAdL/i/9QAdT/oPtOASIAhf9NARcAoPtNARcAhv9NARkAhP9MAQsAoPtMAQsAhP9MAQ4AoPtTAcf/mP9XAbz/oPtXAbz/aQBXAbz/l/9WAb7/g/9MAQAAoPtMAQAAhP9MAQIAn/9bAbH/YQBbAbH/nv9aAbP/kf9TAcf/bwBTAcf/kP9TAcn/oPtXAUQAkf9TATkAbwBTATkAk/9UATsAiP9OASIAif9PASUAoPtlAWEAqP9gAVgAoPtgAVgAWQBgAVgAqf9hAVoAsv9lAZ//TwBlAZ//sP9kAaD/oPtbAU8AmP9XAUQAaQBXAUQAmf9YAUYAoPtMAfX/hf9NAen/hf9NAez/oPtxAW8AvP9rAWkAoPtrAWkARQBrAWkAvf9sAWkAn/9bAU8AYQBbAU8Aof9cAVAA6v+EAXsAoPuEAXsAoPuKAXwAyP9yAXAAoPt3AXQAx/9xAW8AOgBxAW8A9f+LAX0ADACKAX0AhP9MAfX/hP9MAff/0/94AXUAoPt9AXgA0v93AXQALgB3AXQAsv9lAWEATwBlAWEAs/9mAWIA3/9+AXgA3v99AXgA3/99AXgA3v99AYj/IgB9AYj/FwCDAYX/IwB9AYj/6v+EAYX/FwCEAYX/CwCJAYT/IwB+AXgAFwCEAXsAGACEAXsA9f+KAXwAIwB9AXgADACKAXwAhfuwAU8Ahfu4AT0Ai/vBAUAAi/u5AVQAlfvIAUIAlfucAXkAi/uQAXQAi/uaAXMAi/vHASwAi/vKARYAlfvRARcAhfuWAWkAhfueAWUAi/ukAW0AhfunAVwAi/uvAWMAgvu1ARQAgvu1Aez/gvu2AQAAgvuyASgAgvuyAdj/gvutATkAgvutAcf/gvumAUoAgvumAbb/gvueAav/gvueAVUAgvuYAVwAgvubAaf/gvuYAaT/gvuVAaP/gvuTAV4AgvuTAaH/gvuQAV8AgvuRAaH/gvuQAaH/gvuNAV8AgvuPAaH/gvuNAaH/gvuIAVwAgvuLAaP/gvuIAaT/gvuCAVUAgvuFAaf/gvuCAav/gvt6AUoAgvt+AbD/gvt6Abb/gvtzAcf/gvtzATkAgvtuASgAgvtuAdj/gvtrAez/gvtrARQAgvtqAQAAlfu+AVcAhfuQAWoAlfvNAS4AlfuoAXMAlfu0AWcAhfu9ASoAlfvNAdL/i/vBAcD/lfvIAb7/hfu9Adb/i/vHAdT/i/vKAer/hfu4AcP/lfvRAen/hfunAaT/i/uvAZ3/i/u5Aaz/lfuvAZP/i/ukAZP/lfuoAY3/hfvAARUAhfvAAev/i/vMAQAAlfvSAQAAhfvBAQAAlfu+Aan/hfuwAbH/lfu0AZn/i/uqAZj/hfujAZ//hfuTAZb/i/uVAYz/i/uaAY3/i/uLAYz/hfuQAZb/hfuNAZb/lfucAYf/lfuXAYb/lfuJAYb/i/uQAYz/i/uGAY3/hfuKAZf/lfujAYr/lfuEAYf/hfubAZn/i/ugAZD/hfuWAZf/hfueAZv/lft4AY3/i/uAAZD/i/t8AZP/lfuQAYX/lft9AYr/hfuFAZn/i/txAZ3/hft9AZ//hft5AaT/i/tfAcD/hftwAbH/hftoAcP/i/tnAaz/hft0Aar/i/tWAer/lftPAen/lftTAdL/i/tZAdT/i/tsAaT/lftmAaH/hftjAdb/lftxAZP/i/t2AZj/hfuCAZv/lftYAb7/hftgAev/lftOAQAAi/tVAQAAlftiAan/lftsAZn/i/txAWMAhfuCAWUAi/t8AW0AlftTAS4AlftPARcAi/tZASwAlftYAUIAi/tfAUAAi/tWARYAhftgARUAlftsAWcAlftiAVcAlft4AXMAi/uGAXMAlfuEAXkAi/tnAVQAhfuKAWkAlfuQAXsAhftfAQAAhftoAT0AhftjASoAhftwAU8Ahft5AVwAnvucAXsAm/upAXQAnPu1AZj/nvukAYj/nvupAYz/nPuwAZL/n/ucAYX/n/uQAYP/n/uXAYT/n/uJAYT/n/uEAYX/nvt8AYj/nPtrAZj/nPtwAZL/nvt3AYz/m/t3AXQAnvuEAXsAiP+QAd7/hf+QAen/hf9aAOn/n/+QAbH/mP+QAbz/mP9aALz/jP+QAdL/iP9aAN7/hP+QAfX/g/+QAQAAg/9aAAAAhP9aAPX/kf+QAcf/kf9aAMf/jP9aANL/RQCQAZf/OgBaAJH/OgCQAZH/6v9aAIX/6v+QAYX/9f+QAYT/LgBaAIz/LgCQAYz/IwBaAIj/IwCQAYj/YQCQAbH/WQCQAaj/WQBaAKj/qP+QAaj/n/9aALH/DABaAIT/DACQAYT/FwCQAYX/sv9aAJ//sv+QAZ//vP+QAZf/0v9aAIz/0v+QAYz/3v+QAYj/qP9aAKj/3v9aAIj/x/9aAJH/x/+QAZH/AABaAIP/TwCQAZ//RQBaAJf/vP9aAJf/FwBaAIX/ewCQAen/eQCQAd7/eQBaAN7/dQCQAdL/bwCQAcf/bwBaAMf/9f9aAIT/aQCQAbz/aQBaALz/dQCQAS4AeQCQASIAeQBaACIAfQBaAAsAewCQARcAfQCQAQsAfQCQAfX/ewBaAOn/YQBaALH/TwBaAJ//ewBaABcAdQBaANL/YQCQAU8AaQCQAUQAaQBaAEQAbwCQATkAdQBaAC4AfQBaAPX/fQCQAQAAWQCQAVgAYQBaAE8AbwBaADkA9f+QAXwA6v+QAXsA9f9aAHwA3v+QAXgA0v+QAXQA3v9aAHgAOgCQAW8AOgBaAG8ALgCQAXQAIwCQAXgALgBaAHQAFwCQAXsADACQAXwAFwBaAHsAWQBaAFgATwCQAWEAIwBaAHgARQCQAWkARQBaAGkATwBaAGEADABaAHwAsv+QAWEAqP+QAVgAsv9aAGEAhP+QAQsAhP9aAAsAx/+QAW8A0v9aAHQAfQBaAAAAvP+QAWkAvP9aAGkA6v9aAHsAkf+QATkAmP+QAUQAmP9aAEQAhf+QARcAiP+QASIAiP9aACIAhf9aABcAn/+QAU8An/9aAE8AjP+QAS4AjP9aAC4Ax/9aAG8AAABaAH0Akf9aADkAqP9aAFgA',
    'AAACAAEAAwAFAAQABAAHAAYACAAKAAkACwANAAwADgAQAA8AEQATABIAEgAUAA4ADwAWABUADAAXABEAAQAYAAgAGQAaAAsABgAbAAAAFQAdABwAHgAgAB8AIQAiAAMAIwAlACQAJgAjACcAKAApACMAKgAoACYAKwAtACwALgAqAC0ALwAxADAAMAAyAC8AMAAzADIAMwA0ADIAMwA1ADQANQA2ADQANQA3ADYANwA4ADYANwA5ADgAOQA6ADgAOgA7ADgAOgA8ADsAOgA9ADwAOgA+AD0APgA/AD0APgBAAD8APgBBAEAAQQBCAEAAQQBDAEIAQQBEAEMARABFAEMARABGAEUARABHAEYARwBIAEYARwBJAEgARwBKAEkASgBLAEkASgBMAEsASgBNAEwATQBOAEwATQBPAE4ATQBQAE8AUABRAE8AUQBSAE8AUQBTAFIAUQBUAFMAVABVAFMAKQBWACUALQAmAFcAWABaAFkAWwBdAFwAXQBfAF4AWQBhAGAAVgBYAGIAYwBlAGQAWgBmAGEAJQBiAGcAZABpAGgAZQBbAGoAYABhAGkAXwBsAGsAZgBoAGkAbQBbAGMAbgBpAGUAbwBdAG0AYgBZAHAAcQBfAG8AcgB0AHMAdQBsAHEAdgB4AHcAeQB7AHoAeAB9AHwAewB/AH4AdwB0AIAAfQCCAIEAggB5AIMAgAByAHUAhAB9AHYAbAByAIUAdAB4AIYAfwCCAIQAewCIAIcAiQCLAIoAjACOAI0AiAB+AI8AjgCQAIsAkQCKAJIAkwCPAJQAlQCSAJYAlwCYAJUAiQCZAI4AlQCaAJEAkwCMAJsAiACTAJwAjACUAJAAkQCdAIkAlwCWAJ4AnwChAKAAogCkAKMApQCeAKYApwCoAKUAqQCrAKoArACuAK0ArwCgALAAogCxAKsAqQCyAKIApQCmALMArwC0AJ8AnwC0AKcAowC1AK8AnwCzAKEApQCoAJcAowCwALEArAC2AKkAtwC5ALgAugC8ALsAvQC+AC4AtwC/ALkAEwBnABQAugDAALwAwQAsALcAvQArAMIAugC7ALcALAC6ALcAGgAkAA0ArgC9AMMAxAAnABoADQAkABcArgDFAL4AtwC7AL8AwAAnAMQArACqAMUAFwBnABMAYADGAB0AFgBgAB0AawDHACAAxwDJAMgABQBqAAcAygBrACAAJABnABcABwBqABsAZwBwABQAJwAkABoAXAAYAAIAXgDKAAoAVwAnALoAEABwABYAbgBqAAUAxgBuACIAGwBcAAIAJwDAALoAIgBuAAUAcABgABYAywDNAMwAOQA3AFYAGABeAAoAzgDQAM8AyQBzANEAhgDSANEAgwDLAM4AywDMANAAawDJAMcA0wDNAMsAQQA+ACoAzQDUAMwAyQDRAMgA0QDSANUA0gDXANYA1wDOAM8AfADXANIAzgDLANAAYABuAMYA0gDWANUAPgA6ACgAMgBjAGQAXABeABgANABjADIAPQCAADwAMwAwAGYAawCFAMkAPACAAHUAOwB1ADgALwBkAGgAQACEAHYAPwB2AHcAOABxAG8AOgA5ACkANwA1AFgAMAAxAGgAfACBANcAagBcABsANgBvAG0ANQAzAFoAQgB/AIQA0wDYAM0A2QDbANoAhwCcANwAnADdANwAmADeAJoAfgB/AEIAmwCNANoA2gDbAN0A3ADgAN8A3ADhAOAA4gDjAJ0A3QDbAOEAXgBrAMoAzQDYAOQA3wDgAOUA3gDiAJoA4wDZAOYA2ADlAOQA3ADdAOEAegDfANgAmQDmAI0A5wDoALIA6QDrAOoA6gC0AOkAqADsAJgA7QDvAO4A7gDwAO0A8QDyAKQAnQDmAJkA8wD1APQA9AC1APMA9gDnALYAnQDjAOYA9wD4AKgA6QC1APQA9AD1AOkA6ADxALIA6wDuALQAtADqAOsA8gDzAKQA8AD3AO8A7wDtAPAA+QD6AK0A+wD5AK0A+gD2ALYAigBJAEsAkABGAEgAwgD9APwA/AD9AP4AtADuAO8AngBOAE8ArQD8APsAlABFAEYA/QD/AP4A/AAAAfsAjwBDAEUA7AABAZgAwQC4AP0A7wD3AKgA/AD+AAAB/QC4AAIBiwBIAEkAlgBMAE4A/QACAf8AsgDxAKQAKwAuAC0AKwAsAMEAoQCzAFMAxQBEAL4AsABQALEALQBXACwAKAAjACYAKQAlACMAJAAlAGcAzQDkANQApADzALUArQD6ALYAqgBHAMUAJwAjACQAswBSAFMAqwBNAEoAtQDpALQAVgBiACUAvgBBAC4ArQDDAPwAKgAmAC0AkgBLAEwApgBPAFIAoQBUAKAAsQBNAKsAoABRALAAtgDnALIAJgAnAFcAjACNAJsAWgBhAFkAqACYAJcApQCXAJ4AeAB8AIYAiACcAIcApwDvAKgAZABlAGkApwClALMAtADvAKcAcQBsAF8AZgBpAGEAfwB5AIIAeQB6ANMAiAB7AH4AggCDAIEAbwBfAF0AhQByAHMAdACGAHMAgAB0AHIAWABZAGIAawBsAIUAdwB4AHQAYABpAG4AeQDTAIMAfQCBAHwAbQBdAFsAZwBiAHAAXABdAF4AXgBfAGsAewB5AH8AewCHAHoAkwCIAI8AagBbAFwAmQCNAI4AkQCJAIoAmgCdAJEAdQByAGwAdgB9AHgAhACCAH0AkwCbAJwAcABZAGAAbgBlAGoAYwBbAGUAjACTAJQAiQCOAIsAlQCRAJIAmACaAJUAlwCVAJYAnQCZAIkAjgCMAJAAnwCnALMAtQC0AK8ArgDDAK0ANgBtADQArwCwAKMAsgCkAKIAowCxAKIAwQC3ALgALgBBACoAKwDBAMIAFABwABAANwBYAFYALwBoADEANABtAGMAqQCqAKwAOgApACgAogCrAKkAOABvADYArADFAK4AnwCgAK8ArgC+AL0A1wDPANYAgQDOANcAPAB1ADsANQBaAFgApAC1AKMAOAB1AHEAvQDCAMMAhQBzAMkAPQB3AIAAtgCyAKkAMgBkAC8AQAB2AD8AhgB8ANIAgQCDAM4AvQAuACsAcwCGANEAOQBWACkAMwBmAFoALABXALoAMABoAGYArQC2AKwAyADRANUAgwDTAMsAPgAoACoAsABRAFAAiwCQAEgAoABUAFEAmgDiAJ0AlgCSAEwAoQBVAFQAngCWAE4AqwBKAKoAxQBHAEQAfgBCAEMAnACbAN0AmwDaAN0AlACPAEUAegCHAN8A5gDaAI0AjwB+AEMAqgBKAEcAkACUAEYAkgCKAEsAuAAEAQMBAwEFAbgAQgCEAEAAqAD4AOwAvwAHAQYB2ADfAOUA5gDZANoAPwB3AD0AmAABAd4AhwDcAN8AwgDBAP0AsQBQAE0AigCLAEkApgCeAE8A0wB6ANgAoQBTAFUAswCmAFIAvgBEAEEAwwDCAPwAvAAJAQgBuQAGAQQBuwAIAQcBCgHEABkACQHAAAoBCwENAQwBDAEOAQsBDgHbAAsBDwERARABEAESAQ8BEAHUABIB1ADkABIBHwDHABMBFAEVAcwAzADUABQBFgEYARcBFwEZARYBEwHIABoBzwAcARsB1QAdARoB4QANAR4BHgEfAeEAHwEgAeEA0AAhARwB1gAbAR0BIgEXAREBEQEPASIBCQDKAB4AIwElASQBJAEmASMBJgEnASMBJgHiACcBHADGACEAKAELASkBKQEqASgBKgErASgBKgHZACsBLAEeARgBGAEtASwBLgEwAS8BLwExAS4BMQEyAS4BMwE1ATQBNAH3ADMB9wA2ATMBNQE4ATcBNwE5ATUBOQE6ATUBOwE9ATwBPAH1ADsB9QA+ATsBPQFAAT8BPwHpAD0B6QBBAT0BQgFEAUMBQwFFAUIBRQFGAUIBQAFIAUcBRwHrAEAB6wBJAUABRAEjAUoBSgFLAUQBSwFMAUQBOAFCAU0BTQFOATgBTgFPATgBUAEuAVEBUQFSAVABUgFTAVABMAE7AVQBVAHzADAB8wBVATABVgFYAVcBVwFZAVYBWQFaAVYBJQEoAVsBWwFcASUBXAFdASUBXAHjAF0BXgFQAV8BXwFgAV4BYAFhAV4BYgEzAWMBYwHwAGIB8ABkAWIBZQFnAWYBZgFoAWUBaAFpAWUBaAH5AGkBuAC5AAQBFAAQAA4AHQDGABwAGgANAAsAFgAdABUAIgAFAAMAWAFeAWoBagFrAVgBawFsAVgBbQFvAW4BbgFtAW0BwADEAAoBuwC8AAgBcAFxAWUBZQFyAXABcgFzAXABcwH7AHABBQEDAXQBdAF1AQUBdQG4AAUBdQECAbgAuQC/AAYBSAFiAXYBdgHuAEgB7gB3AUgBeAF5AXEBcQF6AXgBegF7AXgBewF7AXgBewEAAXsBxAAaABkAZwFWAXwBfAF9AWcBfQF+AWcBfQH6AH4BfwFuAXkBeQGAAX8BgAGBAX8BvwC7AAcBDQAXAAwAEwAUABIAvADAAAkBEAAWAA8AFwATABEA1QDWAB0BzAAVASEBXQHjAOIA4gAlAV0B4gAkASUB4gAmASQBxgAiACEABwAbAAYA1gDPABsBZAHwAO4A7gBiAWQB7gB2AWIBBQAHAAQAGAAKAAgA0ADMACEBDAENAeEA4QAOAQwB4QDbAA4BRQEBAewA7ABGAUUB7ABCAUYB7ABNAUIB7ABOAU0BOQH4APcA9wA6ATkB9wA1AToB9wA0ATUBKwHZAOMA4wAoASsB4wBbASgB4wBcAVsBNgH3APAA8AAzATYB8ABjATMBAgAYAAEALQEYARYBFgGCAS0BFgGDAYIBFgGEAYMBhAHlAIMB5QCFAYMB5QDgAIUBzwDQABwBCwHbANkA2QApAQsB2QAqASkBIADHAB8AEAERARUBFQEUARABJwHiAN4A3gAjAScB3gBKASMB3gBLAUoBGwACAAAAyADVABoBygAgAB4ASwHeAAEBAQFMAUsBAQFEAUwBAQFDAUQBAQFFAUMBTwFOAewA7AD4AE8B+AA4AU8B+AA3ATgB+AA5ATcBGQEXASIBIgGGARkBIgGHAYYBIgGIAYcBiAHkAIcB5ACHAYcB5ADlAIcBHwEeASwBLAEgAR8BLAHgACAB4ADhACABCgDKAAkAxwDIABMBbAFrAecA5wD2AGwB9gBYAWwB9gBXAVgB9gBZAVcBfgH6APkA+QBnAX4B+QBmAWcB+QBoAWYBQQHpAPUA9QA9AUEB9QA8AT0BMQHyAPEA8QAyATEB8QAuATIB8QBRAS4B8QBSAVEBaQH5APsA+wBlAWkB+wByAWUB+wBzAXIBbQFuAX8BfwGJAW0BiQFtAW0BiQGKAW0BiQGLAYoBiQH/AIsBiQH+AP8AegFxAXABcAH7AHoB+wB7AXoB+wAAAXsBdwHuAOsA6wBIAXcB6wBHAUgBUgHxAOgA6ABTAVIB6ABQAVMB6ABfAVAB6ABgAV8BPgH1APMA8wA7AT4B8wBUATsBdAEDAW8BbwGMAXQBYQFgAegA6ADnAGEB5wBeAWEB5wBqAV4B5wBrAWoBgAF5AXgBeAF7AYABewGBAYABewGNAYEBewGNAY0BewH+AI0BewEAAf4AVQHzAPIA8gAwAVUB8gAvATAB8gAxAS8BWQH2APoA+gBaAVkB+gBWAVoB+gB8AVYB+gB9AXwBjAFvAW0BbQFtAYwBbQGKAYwBigGOAYwBigECAY4BigGLAQIBiwH/AAIBSQHrAOkA6QBAAUkB6QA/AUABjwGRAZABkgGTAZEBlAGWAZUBlwGZAZgBmgGcAZsBmwGeAZ0BnwGhAaABoAGiAZ8BoAGjAaIBowGkAaIBowGlAaQBpQGmAaQBpQGnAaYBpwGoAaYBqAGpAaYBqAGqAakBqAGrAaoBqwGsAaoBrAGtAaoBrQGuAaoBrQGvAa4BrwGwAa4BrwGxAbABsQGyAbABsgGzAbABsgG0AbMBtAG1AbMBtQG2AbMBtQG3AbYBtwG4AbYBuAG5AbYBuAG6AbkBugG7AbkBuwG8AbkBuwG9AbwBvQG+AbwBvgG/AbwBvwHAAbwBvwHBAcABvwHCAcEBwgHDAcEBwwHEAcEBwwHFAcQBngHGAZIBxwGWAZoBkQHIAZcByQGcAZYBygGeAZwBkAGXAcsBnQGSAY8BzAHOAc0BzwHRAdAB0gHQAc0B0wHMAdAB1AHWAdUB1wHZAdgBywGYAdoB2wHcAdEB3QHTAdEB2gHcAd4BmQHdAdwBzgHfAdYB4AHNAdYB4QHXAeIB4wHVAeIB3wHhAdUB5AHmAeUB5wHpAegB6gHrAeUB7AHnAe0B7gHvAekB8AHqAeYB8QHuAecB8gHYAfMB6AHlAe0B9AHzAeYB9QHiAdgB9gH4AfcB6wH5Ae0B+gH3Ae4B9wH7Ae8B2QHwAfMB/AH+Af0B/wEBAgACAgIAAgMCBAIGAgUCBwL/AQYCCAL8AQkCCAIDAv4BBwIKAgECCwIMAvgB+AENAvsB/wECAg4CBAIPAgcCEAIRAgQCAgIIAhIC/AEMAhMCDAL9AQ0CFAIWAhUCFwIZAhgCGgIbAhcCGAIcAhACEQIcAh0CHgIUAh8CHgIgAhYCIAIiAiECHwIjAhoCFgIhAiQCIgIlApUBEQImAg8CGQIbAicCHAIZAigCGwIjAikCIwIUAioCAwEEASsCCQEKAcoBBwEsAisCxgEMAJMBCAEJASwCBAEGASsCCwAMAMYBAwErAiUCLALKAckBDgAPAMgBGQALAMYBIQKVAccBEQASAJMBCgEZAMoBLALJAZQBCQHKASwCDAARAJMBBwEIASwCDwAVAJkBBgEHASsCAwAEANMBBgAAAMwBHwATAS0CCQAeAN8B3QEhAAMAHQEbAS4CGgEdAS8CGgEvAjACzgEIAAkAAQAIAM4BzAEAAAEA3wEeAB8AyAEPAJkBBAAGANMBmQEVABwA3QEDANMBHAAhAN0BEgAOAMgBygEZAMYB3wEfAC0CGwExAi4CEwEaATAC0wEGAMwBGwEcATECIQEVATICLwIuAvABMQIzAusBHAEzAjECqgGbAZ0BMwIyAvkBmQEcAN0BrgGaAZsBLQIwAtcBLwLZATACpgGPAZABogHLAdoBqQGdAY8BsAHHAZoBnwHaAd4BpAGQAcsBowHbAc8BzAEBAM4BLgLqAfAB3wEtAuEBpwHSAeABrwHyAfQB6AGyAeQBNALsAfkBoAHeAdsBqAHgAdQBrAHjAfUB6QG0AbIBzgEJAN8BEQE0AjICsQH0AeQBEQEXATQCrQGsAfUBFwEYATUCGAEeATYCpQGjAc8BqAHUAeMBNQEGAjgBCQITAjcCJQEJAigBKAE3AgsBNwI4AgsBBgJCATgBHgENATkCIwESAiUBOQL2AfoBNQLxAewBEwILAjcCDQE4AjkCCQI3AigBMwEFAjUBYgEFAjMBDgIjAUQBOQI4AvYBCwE4Ag0BNQI2AvEBGAE2AjUCSAEQAmIBWAEfAl4BVgEfAlgBZQEeAmcBcQF5AToCbgFvATsCMAEXAjsBQAEQAkgBbwEDATsCeQE7AjoCAwElAjsCOwIiAjoCLgEXAjABGAJAAT0BXgEaAlABUAEaAi4BeQFuATsCOwEYAj0BZwEeAlYBCgK/AQEC/gG6Af0BJgIdAsQBHwIaAl4BAQK+AQACZQFxAToCAwK7Af4BDwLCAQoC7wG0AekBFwIYAjsBGgIXAi4B/QG4AQ0CEAIFAmIBJwIpArwBHQIoAsEBDQK3AfsBBQIGAjUBAAK9AQMCZQE6Ah4C+wG1Ae8BJgLFAcMBHgIfAlYBOgIgAh4CQgEOAkQB0QHTAdAB9AHyAfMByQHKAZwBnQGeAZIBzQHOAdYBygHGAZ4BmgGWAZwB0AHMAc0BGAIQAkAB0gHPAdABmwGcAZ4BkAGRAZcBKAInAsABFQIkArMBJALHAbABFQERATICxwGVAZYBxgGTAZIBjwGSAZEByAGZAZcBywGXAZgBlAHJAZYBmQHcAZgB3AHdAdEB2wHeAdwBzwHbAdEB4AHSAc0B1gHfAdUBkwHIAZEB1AHgAdYB1QHhAeIB4wHUAdUB2gGYAdwB9QHjAeIB2QHzAdgB1wHYAeIB8gH1AdgB8AHmAfMB6gHlAeYB5AH0AeYBKgIVArYBKQK5AbwBJQKUAZUB7AHxAecB/AH9AQwC+AH7AfcB+QHsAe0B7gHpAecBBwIBAv8B9wHvAe4BBAIHAgYC6AHkAeUBCAL+AfwBGQInAigCEgIIAgkCEQIPAgQC8QH6Ae4BHAIRAhACIwIbAhoCFgIkAhUC6wHtAeUB5wHoAe0B+gH2AfcBEwIMAgsCDgICAhICBgL/AQ4CFAIjAh8CBwIPAgoCGwIpAicCFAIVAioCIgKVASECIQLHASQCGwIZAhcCDAINAvgBCQL8ARMCHgIWAhQCKwKUASUCKwIsApQBkwESAMgBHQEuAi8C4QEtAtcBHAEhATMCEAIEAgUCGQIcAhgCMQLrAeoBIQEyAjMCLwLwAdkB9gELAvgBAgIDAggCHAIoAh0CIAIhAhYCEQIdAiYC/wEAAgICIwIqAikCLQITATACMALZAdcBMwL5AesBnwHeAaEBogHaAZ8BoAGhAd4BqwGoAeMBpQHPAdIBrAGrAeMBqgGdAakBHgE5AjYCEgIJAiUBDgISAiMBNgL6AfEBsQGvAfQBFwE1AjQCOAILAvYBOgIiAiAC6QGyAegBNAI1AuwBrwGtAfIBrQH1AfIBOwIlAiICowGgAdsB7wG1AbQB+wG3AbUBpgGQAaQBpwGlAdIBMgI0AvkBqAGnAeABpAHLAaIBNgI5AvoBMQLqAS4CNwILAjgCBgIOAkIBsgGxAeQBsAGaAa4BqQGPAaYBrgGbAaoBHQLBAcQBKQIqArkBYwE9AjwCPAI2AWMBNgE+AmMBDQK4AbcBKALAAcEBAQK/Ab4BQwFAAj8CPwJMAUMBTAFBAkMBNAE8AkICQgI6ATQBOgFDAjQBRwFFAkQCRAJ3AUcBdwFGAkcB/gG7AboBdgFEAj0CPQJkAXYBZAFHAnYBCgLCAb8BJgLDAQ8CTQFIAkACQAJGAU0BRgFJAk0BAAK+Ab0BDwLDAcIBAwK9AbsB/QG6AbgBFQKzAbYBNwFCAkgCSAJPATcBTwFKAjcBJwK8AcABKgK2AbkBJAKwAbMBJgLEAcUBSwJMAg4BDgFNAksCDwFOAoYBhgFPAg8BTwJQAg8BTQJRAiABIAFSAk0CUgJTAoUBhQFUAlICJgFWAlUCVQJXAiYBSgE/AlgCWAInAUoBJwFZAkoBWgKIARIBEgFbAloCWwKHAVoCWwJcAocBKwFdAlsBWwFeAisBXgJfAisBLAFgAh8BHwFhAiwBYQItASwBYQJiAi0BXQFjAiQBJAFYAl0BWAJeAl0BFgFkAoIBggFiAhYBYgIZARYBYgJPAhkBYQJlAgwBDAFmAmECZwIQARQBFAGIAWcCFAESAYgBFAFbAhIBaAJpAioBKgFLAmgCZgJqAikBKQFfAmYCgwFrAoQBhAGHAVwCXAJUAoQBVAKDAYQB9wBtAmwCbAJuAvcATgFwAm8CbwJxAk4BEAFyAiIBIgEPAVACUAIUASIBFAEQASIBRQFzAnACcAJ0AkUB8wB2AnUCdQJ3AvMAeAJ6AnkC7QBsAnsCewJ8Au0ASwFVAnMCcwJ9AksBVgJ+AlwBXAFoAlYC9AB5AnYCdgJ/AvQAOQFvAm0CbQKAAjkBYAGCAoECgQKDAmABMQF1AoQChAKFAjEBhgJ7AocCawGBAogCiAKJAmsBUgGEAoICggKKAlIBiwKMAm0BbQFtAYsCbQGNAosCjQJ0AYsCjQKMAXQBjgKPAngBeAGQAo4CkAKAAY4CkQKTApICkgJzAZECewGTAnsBkwKUAo0BjQGVApMClQJ7AZMCigGWAooBlgKXAnUBdQGOAZYCjgGYApYCmAKKAZYCiAKaApkCmQJZAYgCiQGUAo0BlAKWAosBiwGLAZQCiwGbApQCmwKNAZQCnAKRAp0CnQJoAZwCmgKcAp4CngJ9AZoClwIFAZ8CnwJ1AZcCnwKOAXUBLAEtAYIBggHgACwBggGFAeAAggGDAYUBoAKhAloBWgGiAqACogJ8AaACPwGjAkUCRQJJAT8BSQGkAj8BjwKlAnABcAGmAo8CpgJ6AY8C6gCHAnoCegKnAuoAdwFEAnYBdgFHAncBRwJGAncBqAKgAn4BfgGpAqgCqQJmAagCbQGMAm0BjAKOAn8BfwGBAYwCgQGqAowCqgJtAYwCNgE8AjQBNAFDAjYBQwI+AjYBXwGsAqsCqwJTAV8BUwGtAl8BVAGvAq4CrgI+AVQBPgGwAlQBPAGuAqMCowJBATwBQQGxAjwBagGyAqwCrAJhAWoBYQGzAmoBLwG0Aq8CrwJVAS8BVQG1Ai8BpQKoAmkBaQG2AqUCtgJyAaUCBQGLAnQBdAGMAQUBjAG3AgUBUQGrArQCtAIyAVEBMgG4AlEBZAE9AmMBYwE+AmQBPgJHAmQBVwGhArICsgJsAVcBbAG5AlcBRgFAAkMBQwFBAkYBQQJJAkYBYAJlAmECYQIfAWACeAJ5AvQA9AB/AngCOgFCAjcBNwFKAjoBSgJDAjoBhgJ8AnsCTwFIAk0BTQFJAk8BSQJKAk8BUwJrAoMBgwGFAVMCTAJRAk0CTQIOAUwCZwJyAhABXQJjAl0BXQFeAl0CXgJbAV0CcgJOAg8BDwEiAXICfQJzAkUBRQF0An0CcQJvAjkBOQGAAnECWgJnAogBagJdAisBKwFfAmoCXwIpAWoCTgJkAhYBFgEZAU4CGQFPAk4CTwKGAU4CgAJtAvcA9wBuAoAChgKHAuoA6gCnAoYCZAJgAiwBLAEtAWQCLQGCAWQCUQJTAlICUgIgAVECTAE/AkoBSgFZAkwBWQJBAkwBhAFrAocBawJaAocBhwFcAmsCXAKHAWsCZQJqAmYCZgIMAWUCfgJpAmgCaAJcAX4CVwJ+AlYCVgImAVcCJwFYAiQBJAFjAicBYwJZAicBdwJ1AjEBMQGFAncCVwJVAksBSwF9AlcCfwJ2AvMA8wB3An8CdAJwAk4BTgFxAnQCaQJMAksCSwIqAWkCbgJsAu0A7QB8Am4CVQGvAlQBVAG1AlUBVAGwArUCiQKIAlkBWQGZAokCbQGMAm0BbQFtAaoCqgKNAm0BjQJtAW0BbQFtAW0BkgKTAnsBewF7AZUClQKSAnsBmQKaAn0BfQGeApkCigKCAmABYAGDAooCgwKBAmsBawGJAoMCngKcAmgBaAGdAp4CjQGNAZsCmwKVAo0BnQKRAnMBcwGSAp0CmAKOAZ8CgQGAAZACkAKqAoEBfgGgAnwBfAGiAn4BogKpAn4BSQFFAkcBRwGkAkkBRwFGAqQCUwGrAlEBUQGtAlMBUQG4Aq0ChQKEAlIBUgGKAoUCaQGoAmYBZgGpAmkBqQK2AmkBWgGhAlcBVwG5AloBuQKiAloBnwIFAbcCeAGPAnoBegGmAngBpgKQAngBQQGjAj8BPwGxAkEBPwGkArECbAGyAmoBagG5AmwBagGzArkCYQGsAl8BXwGzAmEBXwGtArMCcAGlAnIBcgG2AnABtgKmAnABiwGWAooBigGKAZgCmAKbAooBmwKLAYoBiwGLAYoBtwKMAY0CMgG0Ai8BLwG4AjIBLwG1ArgCeAKnAnoCPgGuAjwBPAGwAj4BPAGxArACWwIUAVACUAJcAlsCUAJPAlwCTwJUAlwCTwJiAlQCYgJSAlQCYgJhAlICYQJNAlICYQJmAk0CZgJLAk0CZgJfAksCXwJoAksCXwJeAmgCXgJWAmgCXgJYAlYCWAJVAlYCWAI/AlUCPwJzAlUCPwJAAnMCQAJwAnMCQAJIAnACSAJvAnACSAJCAm8CQgJtAm8CQgI8Am0CPAJsAm0CPAI9AmwCPQJ7AmwCPQJEAnsCRAKHAnsCRAJFAocCRQJ6AocCRQKjAnoCowJ5AnoCowKuAnkCrgJ2AnkCrgKvAnYCrwJ1AnYCrwK0AnUCtAKEAnUCtAKrAoQCqwKCAoQCqwKsAoICrAKBAoICrAKyAoECsgKIAoECsgKhAogCoQKaAogCoQKgApoCoAKcApoCoAKoApwCqAKRApwCqAKlApECpQKTApECpQKPApMCjwKUApMCjwKOApQCjgKWApQCjgKMApYCjAKXApYCjAKLApcCiwIFAZcCcgJnAloCWgJOAnICWgJrAk4CawJkAk4CawJTAmQCUwJgAmQCUwJRAmACUQJlAmACUQJMAmUCTAJqAmUCTAJpAmoCaQJdAmoCaQJ+Al0CfgJjAl0CfgJXAmMCVwJZAmMCVwJ9AlkCfQJBAlkCfQJ0AkECdAJJAkECdAJxAkkCcQJKAkkCcQKAAkoCgAJDAkoCgAJuAkMCbgI+AkMCbgJ8Aj4CfAJHAj4CfAKGAkcChgJGAkcChgKnAkYCpwKkAkYCpwJ4AqQCeAKxAqQCeAJ/ArECfwKwArECfwJ3ArACdwK1ArACdwKFArUChQK4ArUChQKKArgCigKtArgCigKDAq0CgwKzAq0CgwKJArMCiQK5ArMCiQKZArkCmQKiArkCmQKeAqICngKpAqICngKdAqkCnQK2AqkCnQKSArYCkgKmArYCkgKVAqYClQKQAqYClQKbApACmwKqApACmwKYAqoCmAKNAqoCmAKfAo0CnwK3Ao0C'],
  drose: ['Df8AAAf/8AAAAAb/EP8AAAb/9AAAAAf/Cf8AAAn/9wAAAAn/B/8AAAz/+gAAAAz/Bv8AABD/+gAAABD/Bv8AAPAA+gAAAPAAB/8AAPQA+gAAAPQACf8AAPcA9wAAAPcADf8AAPkA9AAAAPkAEP8AAPoA8AAAAPoAAAAAAPoA+gAjABD/+gBGAIj/+gBGABD/+gBGAAAA+gBGAPAA+gA1APAA+gAjAPAA+gASABD/+gASAPAAAABGAPoAEP81APoAEP9GAPoAEP8jAPoAEP8SAPoAeABGAPoA8ABGAPoA8AA1APoA8AAjAPoA8AASAPoABv81APAABv9GAHgABv9GAPAABv9GAAAABv9GAIj/Bv9GABD/Bv81ABD/Bv8jAPAABv8jABD/Bv8SAPAABv8SABD/EP8SAAb/EP8jAAb/EP81AAb/EP9GAAb/iP9GAAb/AABGAAb/8ABGAAb/8AASAAb/8AAjAAb/8AA1AAb/+gA1AAz/+gBGAA7/+gBGAAz/+gASAAz/+gAjAAz/9wASAAn/9wA1AAn/+QBGAAv/9wBGAAn/9AA1AAf/8gBGAAb/9wAjAAn/9AASAAf/9gBGAAj/9ABGAAf/8ABQAAAAeABQABD/8ABQABD/AABQABD/iP9QABD/EP9QABD/EP9QAIj/EP9QAAAA8ABQAHgAEP9QAHgA8ABQAPAAEP9QAPAAeABQAPAAAABQAPAAiP9QAPAA9AAjAAf/+gBKAAAA9wBNAIj/+gBKAIj/+gBKAHgA9wBNAAAA9ABPAIj/9wBNAHgA9ABPAAAA+QBLABD/9wBNABD/9gBOABD/9gBOAPAA9wBNAPAA8gBQAPAA9ABPAHgA9ABPAPAA+gBIAPAA+gBKAPAA+QBLAPAA+gBIABD/+gBKABD/8gBQABD/+gASAPQA9wAjAPcA+gAjAPQA9ABPABD/9wA1APcA9wBGAPcA+QBGAPUA9gBGAPgA9wASAPcA9AASAPkA9AA1APkA+gA1APQA+gBGAPQA+gBGAPIA9AAjAPkA8gBGAPoAD/9GAAb/Df9GAAf/C/9GAAj/Df81AAf/Cf8jAAn/Df8jAAf/Cf8SAAn/Df8SAAf/Cf81AAn/B/8jAAz/9ABGAPkAB/8SAAz/B/81AAz/B/9GAA7/Cf9GAAn/CP9GAAv/B/9GAAz/AABPAAz/AABNAAn/eABNAAn/8ABQAA7/eABPAAz/8ABPAAz/AABKAAf/iP9KAAf/eABKAAf/iP9PAAz/iP9NAAn/8ABIAAb/8ABOAAv/8ABLAAj/8ABKAAf/8ABNAAn/EP9OAAv/EP9IAAb/EP9NAAn/EP9QAA7/EP9KAAf/B/8jAPQAB/81APQACf8jAPcAEP9PAAz/Df8jAPkACf81APcAB/8SAPQACf8SAPcADf8SAPkAEP9LAAj/Df81APkACP9GAPUAC/9GAPkACf9GAPcAB/9GAPMADv9GAPoAB/9IABD/B/9KAIj/Df9PAIj/C/9OABD/Df9PABD/CP9LABD/Cf9NAIj/B/9KABD/Cf9NAHgACf9NAAAADf9PAHgAB/9KAAAAB/9KAHgACf9NABD/D/9QABD/Df9PAAAAC/9OAPAADf9PAPAACP9LAPAACf9NAPAAB/9IAPAAB/9KAPAAD/9QAPAAeABKAPkAAABKAPkAeABNAPcAAABNAPcAeABPAPQAiP9NAPcAEP9LAPgAEP9NAPcAiP9KAPkAAABPAPQAEP9PAPQAEP9QAPIAiP9PAPQAEP9OAPUAEP9IAPoAEP9KAPkA8ABJAPoA8ABLAPkA8ABNAPcA8ABPAPUA8ABQAPMA+ABLAAv/9ABNAAn/9ABJAAf/9wBNAA7/9ABPAA3/9wBIAAn/+gBJAA3/9ABPAPMA+ABLAPUA9wBNAPIA9ABNAPcA9ABJAPkA9wBIAPcAD/9NAAn/C/9NAAv/Df9KAAf/+gBJAPMACP9KAA3/Cv9KAAn/Dv9PAA3/Cf9NAA7/Dv9PAPMAD/9NAPcAC/9NAPUACf9NAPIADf9KAPkACv9KAPcACP9KAPMA',
    'AAACAAEAAQADAAAAAwAEAAAAAwAFAAQABQAGAAQABQAHAAYABwAIAAYABwAJAAgACQAKAAgACQALAAoACwAMAAoACwANAAwADQAOAAwADQAPAA4ADwAQAA4ADwARABAAEQASABAAEQATABIAEwAUABIAFQAXABYAFgAYABUAGAAZABUAGQAaABUAGgAbABUAGwAcABUAGwAdABwAHQAJABwAHQALAAkAHgAgAB8AHwAhAB4AIQAiAB4AIgASAB4AEgAUAB4AFAAjAB4AFAATACMAEwAkACMAEwAlACQAEwAmACUAEwAnACYAKAAqACkAKQArACgAKwAsACgALAAtACgALQAuACgALgAvACgALgAwAC8AMAAxAC8AMAAyADEAMgAKADEAMgAIAAoAAQACADMAMwA0AAEANAA1AAEANQA2AAEANgA3AAEANwA4AAEAOAA5AAEAOQA6AAEAOQA7ADoAOQA8ADsAPQA/AD4AQABCAEEAQwBFAEQAPQBDAEQARgA8AEcASABCAEkAQQBIAD0APQA+ABcAPQBEAD8ASgBGAEsATABOAE0ATQBPAEwATwBQAEwAUABRAEwAUQBSAEwAUgBTAEwAUwBUAEwAUwBVAFQAVQBWAFQAVQBXAFYAVwBYAFYAVwBZAFgAVwBaAFkAFQA9ABcAWwA7ADwASwBGAEcAQwBIAFsAQwBGAEoACQAHAEAAFQBBAD0ABwAFAEIARgBbADwACQBAABwAAwABADoARQBDAEoAXABeAF0ASABJAFsAHABAAEEASQADADoAQgAFAEkAXwBcAGAABQADAEkABwBCAEAAHABBABUAYABdAGEASABDAD0AQgBIAEEAWwBJADsAYgBgAGMARwA8ADkASQA6ADsAQwBbAEYAZABlAF0AXQBlAGYAGQAYAF8AGABcAF8AZwBoAGIAaQBrAGoAaQBqAFQAGQBfAGwAbABfAG0AVABjAEwAbgBiAGgAFgAXAG8AbQBfAG4AXwBiAG4ATABhAE4AawBnAGoAFgBvAF4AFgBeAFwAXgBkAF0AZwBiAGoAbwBwAF4AYwBgAGEAYQBdAGYAGAAWAFwAVgBpAFQAYQBxAE4AXwBgAGIAcgB0AHMAXABdAGAATABjAGEAYQB1AHEAVABqAGMAXgBwAGQAYQBmAHUAagBiAGMAdgB4AHcAdgB3AHkAegB7ABEAdgB5AHwAdAB9AHYAewAnABMAcgAdABsAfAAlACYAcwB2AHwAfQB/AH4ADQAdAHIAGgAZAH8AfQB+AHgADwByAHoAewCAACcAfACBACUAegBzAIAAdAAaAH0AgQAkACUADwB6ABEAfQAaAH8ANgA1AIIAcwB0AHYAEQB7ABMADwANAHIAgwCFAIQAhQCHAIYAhwCJAIgAhgCLAIoAcwB8AIAAdgB9AHgAdAAbABoAeQCMAHwAfACMAIEAegCAAHsAiACNAIYAgAAmACcAggCFAIMANACHAIUADQALAB0AgAB8ACYAegByAHMAcgAbAHQAjgAuAI8ANAAzAIcAjQAwAIsAMwCJAIcAiwAuAI4AigCRAJAANQA0AIUAjgCPAJIABAAGAI0AjQAyADAAigCOAJEAhQCKAIQAiwAwAC4AhQCGAIoAhwCIAIYAAgAAAIkAAAAEAIgAjgCSAJEAiQAAAIgAMwACAIkANQCFAIIABgAyAI0ALgAtAI8AiwCOAIoAhACKAJAAjQCLAIYAkwCVAJQAlgCYAJcATwBNAJMAmQA3AJoABACNAIgAmwCZAJQAnACUAJ0AOQA4AJsAngA5AJsATQCWAJcAmQCaAJ0AlwCfAJUAoACbAJUAmwA4AJkABgAIADIAoAChAJsAnwCiAJUAoQCeAJsAlwCYAJ8ATQBOAJYAnACdAKMATwCTAJwANwA2AKQAmQA4ADcAowCdAKUAnACTAJQAUQBQAKYAmgCkAKcAqACqAKkApgCcAKsAUABPAJwArACtAKoAUACcAKYAmgA3AKQATQCXAJMArgCvAKgAogCgAJUAsACqAK8AnQCaALEAnQCxAKUAmgCnALEAkwCXAJUAlACZAJ0AlQCbAJQAqwCcAKMAqgCtAKkArACyAK0ALwCpACgAqQCtALMAIgAhALAAsACsAKoAtAC1AK0ArQC1ALMAIgCwABAAKACpALYAMQCoAC8ACgAMAK4AsgC0AK0ArwCqAKgAtwC0ALIAIQAfAKwADACvAK4ALwCoAKkAHwC3ALIAEACwAA4AqQCzALYAKAC2ACoAHwAgALcALAC5ALgAugC8ALsAuQC+AL0AIQCsALAAuAC5AL8AEgAiABAAwADCAMEAvwC5AL0ALAArALkAMQCuAKgAKQDEAMMAvgC7AMUACgCuADEAugDGALwAsACvAA4AwwDEAMAAuQDDAMEAwQDHAL4ADAAOAK8ALQAsALgAHwCyAKwAxwBTAFIAyADCAMAAyADJAMIAKwApAMMAygDLAMAAKQAqAMwAzADNAMQAugBSAMYAyQDOAMIAvQC+AMUAxADNAMoAzgBXAFUAwwDAAMEAUgBRAMYAKQDMAMQAxADKAMAAKwDDALkAwgDHAMEAxwBSALoAwgBVAFMAzgBVAMIAywDIAMAAvgC6ALsAwgBTAMcAuQDBAL4AxwC6AL4AzwDRANAA0gDRANMA1ADWANUA1wDUANUA1ADSANgA2QDbANoA2wBaANoA3ADbANkA2ABZAFoA1ADbANwA1gDUANwA0ADSANcA1wDeAN0A1wDVAN4A3wDPACMAIwDQAB4A1wDdACAAHgDXACAA4ADhANEA3wDgAM8A2gBaAFcA0wBYAFkA2ADTAFkA0QDiANMA0QDSANAA0gDTANgA0wDjAFgA1ADYANsA4wBWAFgA5ADmAOUARwA5AJ4A0gDUANcASwBHAOYAIwDPANAAHgDQANcA2wDYAFoA5gChAKAA4ADRAM8AJADfACMA5wDkAOgA5gCeAKEA5QCgAKIA0QDhAOIA4gDjANMARQBKAOkAbwDqAHAAPgA/AOoATgBxAJYA5gBHAJ4APwBEAOoARABFAOkAZADnAGUAdQBmAOgA5QDmAKAA5ADnAGQAPgDqAG8AcQDoAJYA6ACfAJgAlgDoAJgA6QBKAOYARADpAOQAFwA+AG8AcQB1AOgAZgBlAOcAZgDnAOgA6ADlAJ8A6wBrAGkA4wBpAFYAgQDfACQA7ABuAO0A6gBkAHAA7gDrAOIA6wBpAOMASgBLAOYAnwDlAKIA6gDkAGQA7gDsAOsA6ADkAOUA7wDfAIEA7wDgAN8ARADkAOoA7ADvAPAAjADvAIEA7QBoAGcA6wBnAGsAeQDvAIwA7gDgAO8A4gDrAOMA5ADpAOYA7ADtAOsA8QDzAPIAfwBsAPQAxgBRAKYA7gDhAOAA9QDyAPYAvADGAPcAvQDFAPgA6wDtAGcAfgB/APQA8ADvAHkAdwB4APAAeAD0AOwA4QDuAOIAdwDwAHkA9ABuAOwA9ABtAG4AbgBoAO0AeAB+APQAbABtAPQAfwAZAGwAeADsAPAA7ADuAO8AxgCmAPcAkgCPAPUAhACQAPYAuwC8APcApACCAPMAuwDyAPgApQCxAPEAuwD3APIAjwAtALgAxQC7APgAowClAPEA8gCjAPEAsQDzAPEAuAC/APUA9wCjAPIAjwC4APUApgCrAPcA9QC9APgA9wCrAKMAkQCSAPUAkQD1APYApwCkAPMA8wD2APIA+QDOAMkA2gBXAM4A+QDaAM4A+gDWANwA+gDcAPsA+wDIAPwA9QD4APIA1QDWAPoA+QDJAMgA/QD7AP4A2QDaAPkA+wD5AMgAkACRAPYA8wCDAIQA3ADZAPkAggCDAPMA9QC/AL0A/wD7APwAygD8AMsApAA2AIIA8wCEAPYAsQCnAPMAtwD9ALQAswD+AP8AKgC2AMwA/ADIAMsAzAD/AM0A/wD8AMoA3QD9ALcA3QDeAP0AtAD+ALUAtgCzAP8A/wDKAM0A1QD6AP0AIADdALcA3gDVAP0A/QD+ALQAtgD/AMwA+gD7AP0A/wD+APsAswC1AP4A3AD5APsA'],
  dkey: ['8gBGAAb/8ABGAAb/8AA1AAb/+gASABD/+gAjAAz/+gASAAz/+gA1AAz/+gBGAAz/+QBGAAv/9wAjAAn/9AASAAf/9wASAAn/+gAAABD/8AAjAAb/8AASAAb/9AAjAAf/+gAjABD/+gBGABD/+gAAAAz/9gBGAAj/9ABGAAf/9AA1AAf/9wA1AAn/9wBGAAn/+gBGAA7/9AAAAAf/8AAAAAb/+gBGAHgA+gBKAHgA+gBGAAAA+QBLAPAA9wBNAHgA9wAAAAn/9wBNAAAA+gBKAAAA9wBNAIj/+gBKAIj/+gBGAPAA+gBIAPAA+gBGAIj/+gBKAPAA9ABPAIj/9ABPAAAA9gBOAPAA9wBNAPAA8ABQAAAA8ABQAIj/8ABQABD/8gBQABD/8ABQAPAA8ABQAHgA8gBQAPAA9ABPABD/9gBOABD/9ABPAHgA9ABPAPAA+gBIABD/+gBKABD/9wBNABD/+QBLABD/+gASAPQA9wAjAPcA+gAjAPQA+gAAAPQA+gASAPAA9AA1APkA9wA1APcA9AASAPkA8AASAPoA9AAjAPkA9wASAPcA+gA1APQA+gBGAPMA+gA1APAA9wBGAPcA+QBGAPUA9AAAAPkA8AAjAPoA+gAjAPAA8wBGAPoA8AA1APoA8ABGAPoA9wAAAPcA8AAAAPoAEP8jAAb/Df81AAf/Df8jAAf/C/9GAAf/Cf81AAn/9QBGAPkACf8SAAn/Cf8jAAn/B/8SAAz/+gAAAPAAB/8jAAz/Df8SAAf/EP81AAb/Dv9GAAb/EP8SAAb/Bv81ABD/B/9GAA3/Bv9GABD/B/8AAAz/Bv8SABD/B/81AAz/CP9GAAv/Df8AAAf/Cf8AAAn/Bv8AABD/EP8AAAb/EP9GAAb/Cf9GAAn/Bv8jABD/8ABIAAb/eABKAAf/8ABLAAj/8ABKAAf/eABQABD/8ABQAA7/eABPAAz/eABNAAn/8ABOAAv/8ABNAAn/iP9PAAz/iP9NAAn/AABNAAn/AABGAAb/8ABPAAz/AABKAAf/iP9KAAf/AABPAAz/iP9GAAb/AABQABD/EP9NAAn/EP9LAAj/EP9PAAz/EP9OAAv/EP9IAAb/Df8jAPkACf8jAPcACf81APcAEP9QABD/Df8SAPkACf8SAPcAB/8SAPQAB/8jAPQABv81APAABv9GAPAAB/9GAPIAEP9KAAf/B/81APQAEP9QAA7/D/9GAPoADf81APkADf9GAPkABv8jAPAAEP8SAPoADf8AAPkAC/9GAPgACP9GAPUACf9GAPcABv8SAPAAEP8jAPoAB/8AAPQACf8AAPcAB/9GAPQAEP81APoABv8AAPAAB/9IABD/B/9KAIj/Bv9GAAAAB/9KAAAACf9NAHgAB/9KAHgAEP9GAPoAB/9KABD/EP8AAPoACP9LABD/Cf9NAIj/Bv9GAHgACf9NAAAADf9PAAAACf9NABD/C/9OABD/Df9PAIj/Df9PABD/D/9QABD/Df9PAHgAD/9QAPAAEP9QAPAACf9NAPAAC/9OAPAAEP9QAIj/B/9IAPAAB/9KAPAACP9LAPAAAABKAPkAiP9KAPkAAABNAPcAEP9QAAAADf9PAPAAiP9NAPcAAABPAPQAEP9QAPIAiP9QAPAAEP9KAPkAEP9LAPgAeABPAPQAeABNAPcAEP9NAPcAEP9OAPUAiP9PAPQAAABGAPoAiP9GAPoAeABKAPkAEP9IAPoAEP9PAPQAAABQAPAA8ABIAPoA8ABKAPkA8ABLAPgAeABGAPoA8gBNAAn/8ABQAPIA8ABPAPQA8ABOAPUA8ABNAPcAeABQAPAA8wBPAA3/+QBKAA3/+ABNAA7/9QBNAAv/9wBKAAn/9ABKAAf/9QBNAPUA+ABNAPIA8wBPAPMA9ABKAPkA8gBNAPcA+QBKAPMA9wBKAPcADv9PAA3/CP9KAA3/Cv9KAAn/C/9NAAv/D/9NAAn/Df9KAAf/Cf9NAA7/D/9NAPcAC/9NAPUADv9PAPMACf9NAPIACP9KAPMADf9KAPkACv9KAPcACwBQAFL/AABQAFH/FgBQAFX/IQBQAFv/KwBQAGP/MwBQAGz/OABQAHf/OwBQAIL/PABQAI3/PABQAJ7/PABQAK7/PABQAL//PABQAM//PABQAOD/PABQAPH/PABQAAEAPABQABIARQBQABsATQBQACYAVABQADMAWABQAEAAWgBQAE4AWgBQAFsAWABQAGkAVABQAHUATwBQAIEASABQAIwAPgBQAJYAMwBQAJ8AJwBQAKYAGwBQAKsADQBQAK4AAABQAK8A9f9QAFL/6v9QAFX/4P9QAFv/1v9QAGP/zv9QAGz/yf9QAHf/xf9QAIL/xP9QAI3/xP9QAJ7/xP9QAK7/xP9QAL//xP9QAM//xP9QAOD/xP9QAPH/xP9QAAEAu/9QABsAxP9QABIAtP9QACYArf9QADMAqf9QAEAAp/9QAE4Ap/9QAFsAqf9QAGkArP9QAHUAsv9QAIEAuf9QAIwAw/9QAJYAzf9QAJ8A2f9QAKYA5v9QAKsA8/9QAK4A9f8AAFL/6v8AAFX/4P8AAFv/1v8AAGP/zv8AAGz/yf8AAHf/AAAAAFH/xf8AAIL/xP8AAI3/xP8AAK7/xP8AAM//xP8AAPH/u/8AABsAxP8AABIAtP8AACYArf8AADMAqf8AAEAAp/8AAE4Ap/8AAFsAqf8AAGkArP8AAHUAsv8AAIEAuf8AAIwAw/8AAJYAzf8AAJ8A2f8AAKYA5v8AAKsA8/8AAK4AAAAAAK8AOAAAAHf/MwAAAGz/KwAAAGP/IQAAAFv/FgAAAFX/CwAAAFL/OwAAAIL/PAAAAI3/PAAAAK7/PAAAAM//PAAAAPH/RQAAABsAPAAAABIATQAAACYAVAAAADMAWAAAAEAAWgAAAE4AWgAAAFsAWAAAAGkAVAAAAHUATwAAAIEASAAAAIwAPgAAAJYAMwAAAJ8AJwAAAKYAGwAAAKsADQAAAK4APAAoAI3/PAAUAI3/xP88AI3/PAA8AI3/xP8UAI3/xP8oAI3/xP88ABIAxP8oABIAxP8UABIAPAAUABIAPAAoABIAPAA8ABIA',
    'AAACAAEAAwAFAAQABgAIAAcACQALAAoADAAFAAMACgAOAA0ADwANAAIAEAAEAAYAEAAGABEAEgALAAUAEwAVABQAFgAXAAgAFwAWABMABgAYABEAFAAVAAAAFgAVABMABgAWAAgABgAHABgAGQAaAA4AGwAdABwACQAKAA8AHAAfAB4ACQAWAAYAEgAgAAsACgAZAA4AHAAiACEAIgAkACMADAASAAUAJQAbACYAAwAEABAAJwAkACIAJgAcACgAFgAPABUAFQACAAAAGwAcACYAIQAjACkAIAAZAAoACwAJAAQADwAKAA0AKAAcAB4AFQAPAAIAHwAhACoACwAgAAoAKwAsAB8ALQAqACkALgAwAC8AMQAzADIAKQA1ADQAKQA0ADAAKQAjADUAHQAiABwAMwA3ADYAOAA5ACQAKwAfADYAJwARADgAMgA2ACoAJwA4ACQAIgAjACEANgAfACoAKgAhACkAIwA6ADUAHAAhAB8AHQAnACIANwArADYAMgAqAC0AJAA5ADsAOwA6ACMAMwA2ADIAHgAfACwAPAA+AD0APwBAADwAPQBCAEEAJAA7ACMAQwBFAEQALgApADAALQApAC4ARgA9AEUARwBJAEgAQgBLAEoARwBIAEsARgBDAEwARQBBAE0APABAAE4ATwBRAFAAUgA/ADwAPgBHAEIAPgBJAEcAQwBEAFMATABDAFMAVABWAFUAVQBYAFcARgBFAEMAUgA8AEYAQgBZAEEAQQBQAE0AWgBcAFsAPQA+AEIAPQBBAEUAPwBdAEAAQgBHAEsARgA8AD0ASQAlAEgAQQBPAFAAVQBWAFsAWwBeAFgAVgBfAFoAWQBPAEEAPABOAD4APgBOAEkARQBNAEQAUgBGAEwAQgBKAFkAYABVAGEAYQBVAFcAVABiAFYAYwBlAGQAZgBnAFwAaABkAGkAagBrAFoAZgBsAGcAYgBtAF8AawBcAFoAXgBoAFgAbgBgAGEAVwBYAG8AWABoAGkAbQBqAF8AVQBbAFgAXABnAHAAXABeAFsAYABUAFUAVgBaAFsAYgBfAFYAXgBjAGgAXwBqAFoAXABwAF4AaABjAGQAXgBwAGMAWABpAG8AcQABAHIAcwB0AHIAdQAvAHYAdwB5AHgAegBzAHgAewB9AHwAawBmAFwAAQB+AHIAdwB/AHkAdQB2AHcAgACBAHwAdABxAHIAggB4AH0AdgB/AHcAgACDAIEAhAB1AIIAcgCAAH0AcwByAHgAcgB+AIAAeQB6AHgAgAB+AIMAewCCAH0AfACGAIUAhwB7AIgAgwBuAIkAhACCAHsAdQB3AIIAfQCAAHwAggB3AHgAigCMAIsAjQCEAHsAjgCLAI8AkACPAJEAkgCUAJMAgQCVAIYAkQCLAJYAiAB8AIUAfACBAIYAgQCDAIkAgQCJAJUAjQB7AJcAlwB7AIcAeAByAH0AewB8AIgAmACaAJkAmwCRAJYAnACOAJ0AmQCeAIwAjACgAJ8AngCgAIwAoQCQAJEAnACiAI4AowCPAJAAnQCOAKQAlgClAJQAmQCaAJ4AogCmAIoAlgCfAKUAiwCMAJYAlgCMAJ8AigCZAIwAkgCWAJQAjwCLAJEAjgCKAIsApgCYAJkApwCQAKEAmwCWAJIAZQCpAKgApwCjAJAAZQCqAKkAowCkAI8AqwCtAKwApgCuAJgAqACpAK8AsACcAJ0AqgCrAKkApgCZAIoAqQCyALEAswCtAKsAtAC1ALIAsgC3ALYAuAC6ALkAjgCPAKQAuAC5ALcAogCKAI4AoQCRAJsArAC7ALQArwCpALEAqQCrALQAvAC9ALsAvgC/AKwAtQDAALgAwQDCAK0AswDBAK0ArQDDAKwAtQC4ALIAwACNALoAxADGAMUArQDCAMMAqgCzAKsAuwDHALUAvwDIALsAvwC7AKwAuADAALoAqQC0ALIAyAC8ALsAsQCyALYAswCTAMEAwwC+AKwAvQDHALsAtQDHAMAAsgC4ALcAqwCsALQAuwC1ALQAyQDGAMoAywDMAL0AxQDOAM0AxgDQAM8A0QDJANIAyQDTANIAyQDRAM4A1ADFANUA1gDQAMQA0wDMAMsAxQDJAM4A1QDXAK4A0gDTANgAxQDNANcAygDZAMwA2gDbANYA2ADTAMsA3ADQANYA1QDFANcA3QDWAMQA3gBzAHoAzwDgAN8A0ADiAOEA1ADEAMUAzwDjANkA3wAxAOMAUQDaAN0AygDPANkA5AB5AH8A0ADhAM8A0wDKAMwAxgDJAMUA3QDEANQAzwDfAOMA2gDWAN0ALwAwAHYAdgDkAH8AyQDKANMA5QDnAOYA4QDgAM8A0ADGAMQAxgDPAMoA3ADiANAA2wDcANYA6ADpAOcAeQDeAHoAMADkAHYANQDnAOQANQA6AOYA5ADnAHkA6QBzAN4A5QDmADsA6QBxAHQA5wDeAHkAFAAAAOkAGADlADgAOwDmADoAMAA0AOQA6AATAOkAOADlADkA5QA7ADkAAAABAHEA6QAAAHEAEwAUAOkANQDmAOcACADoAOUANAA1AOQA6QB0AHMA6gDrACsA7AAzAN8A5QDoAOcAHgAsAOsA6gDuAO0AEQAYADgA7AArADcA7gDhAOIA5wDpAN4A7gDiANwAGAAHAOUA6gArAOwA4ADsAN8A7QDuANwABwAIAOUA7wDqAPAAFwATAOgA4QDsAOAACAAXAOgA7AA3ADMA3wAzADEA6wAsACsA7wAoAB4ASwBIAO8A7QDbANoAWQDtAE8ASwDvAPAA7QDcANsA7wAeAOsA8ADqAO0AJgAoAO8AuQC6APEA4QDqAOwASAAlACYASgBLAPAA8ADtAFkATwDaAFEASgDwAFkASAAmAO8A7QDaAE8A7wDrAOoA8gD0APMA9QD2APQAugCNAJcA7gDqAOEAaQBkAPIA8QCHAIgAtwC5APEAhgCVAPYAhgD2APUA8gCvALEA8QCIAPQAqACvAPIAsQC2APcAZACoAPIAZABlAKgAtgC3APcAlwCHAPEAtwD0APcAtwDxAPQA9ACIAPUAiACFAPUAugCXAPEAhQCGAPUAaQDyAPMAiQBhAPYAlQCJAPYA+ADRANIA8gD3APQA9gDzAPQA0gD6APkAiQBuAGEA+gC8AMgAwwD7AL4A/AD5APsA0gDYAPoA2ADLAPoA9gBXAPMA+gDIAL8A+wC/AL4AzgDRAPgA/AD7AMMAYQBXAPYA+ADSAPkAywC9ALwAVwBvAPMAbwBpAPMA/QD5AP4A+gDLALwA8gCxAPcA+AD5AP0AkwCUAMEAzgD4AP0AlAD8AMEAmAD9AJoA+QC/APsA+QD6AL8A1wD9AJgA/AD+APkA/QD+AJ4AwQD8AMIApQCfAPwA/QCeAJoAnwD+APwArgDXAJgAlAClAPwAngD+AKAA/ADDAMIA1wDNAP0AzQDOAP0AnwCgAP4A1QCuAKYApgCiANUAogCcANUAnACwANUAsABTANUAUwDUANUAUwDdANQAUwBRAN0AUwBQAFEAUwBNAFAAUwBEAE0ABAAJAAYAFgAJAA8ALgAvAHUAdQCEAC4AhACNAC4AjQD/AC4AjQAAAf8A/wABAS4AAQECAS4AAgEDAS4AAwEEAS4ABAEFAS4ABQEGAS4ABgEHAS4ABwEtAC4ABwEIAS0ACAEJAS0ACQEKAS0ACgELAS0ACwEMAS0ADAENAS0ADQEOAS0ADgEyAC0ADgEPATIADwEQATIAEAERATIAEQESATIAEgETATIAEwEUATIAFAEVATIAFQEWATIAFgEXATIAFwEYATIAGAExADIAGAEZATEAGQEaATEAGgEbATEAGwEcATEAHAEdATEAHQEeATEAHgEfATEAjQDAACABIAEAAY0AwAAhASABwAAiASEBwAAjASIBwAAkASMBwAAlASQBwAAmASUBwAAnASYBwADHACcBxwAoAScBxwApASgBxwAqASkBxwArASoBxwAsASsBxwAtASwBxwAuAS0BxwC9AC4BvQAvAS4BLwEwAS4BvQAxAS8BvQAyATEBvQAzATIBvQA0ATMBvQA1ATQBvQA2ATUBvQA3ATYBvQA4ATcBvQA5ATgBvQA6ATkBvQA7AToBvQA8ATsBvQA9ATwBvQA+AT0BvQAfAT4BvQAxAB8BvQDjADEAvQDZAOMAvQDMANkABQALAAQAGgBtAGIAYgBUABoAVABgABoAYABuABoAbgCDABoAgwB+ABoAfgABABoAAQAOABoAAQANAA4AAQACAA0AkgCTALMAswCqAJIAqgBlAJIAZQBjAJIAYwCbAJIAYwBwAJsAcAChAJsAcABnAKEAZwCnAKEAZwBsAKcAagBtABoAGgAZAGoAGQBrAGoAGQAgAGsAIABmAGsAIAASAGYAEgBsAGYAEgAMAGwADAA/AWwAPwFAAWwAQAFBAWwAQQFCAWwAQgFDAWwAQwFEAWwARAGnAGwADABFAT8BRAFGAacARgFHAacARwFIAacASAFJAacASQFKAacASgFLAacASgFMAUsBSwFNAacATQFOAacATgFPAacATwFQAacAUAFRAacAUQFSAacAUgFTAacAUwFUAacAVAFVAacAVQFWAacAVgFXAacAVwFYAacAWAFZAacAWQFaAacAWgFbAacADABdAFwBXAFdAQwAXQFeAQwAXgFfAQwAXwFgAQwAYAFhAQwAYQFFAQwAXQBiAVwBXQBjAWIBXQBkAWMBXQBlAWQBXQBmAWUBXQBnAWYBZwFoAWYBXQBpAWcBXQBqAWkBXQBrAWoBXQBsAWsBXQBtAWwBXQBuAW0BXQBvAW4BXQBwAW8BXQBxAXABXQByAXEBXQBzAXIBXQB0AXMBXQB1AXQBXQB2AXUBXQBbAXYBXQCnAFsBXQCjAKcAXQA/AKMAPwCkAKMAPwBSAKQAUgCdAKQAUgBMAJ0ATACwAJ0ATABTALAAXAEGAQUBYgF4AXcBXQEFAQQBAQH/AGEBXgFdAQMBXwEBAWABYgFjAXgBeQEmAScBdwF6AQYBXQFcAQUBXQEEAQMBXwECAQEBegEHAQYBRQEAASABYgF3AQYBQwFCASQBQAEiAUEBQQEjAUIBRgFEASYBRwFGAXsBRgF8AXsBRAFDASUBPwEhAUABXgECAV8BXAFiAQYBfAEmAXkBRgEmAXwBYQH/AEUBPwEgASEBQgEjASQBQAEhASIBRQEgAT8BeQEnASgBKAEpAXkBKQEqAXkBKgErAXkBKwEsAXkBLAEtAXkBLQEuAXkBLgEwAXkBMAF9AXkBfQF8AXkBfQF+AXwBfgF7AXwBfgF/AXsBfwFHAXsBfwFMAUcBTAFIAUcBTAFJAUgBTAFKAUkBSwFMAX8BTQFLATEBQwEkASUB/wAAAUUBRAElASYBTwFOATMBQQEiASMBSwF/AX4BXgEDAQIBTgFNATIBYAEBAWEBSwF+AS8BVAFTATgBPQFZAVgBUgE1ATYBWwFaAT4BPAFYAVcBHQF1AXYBGwFzAXQBUAFPATQBPgFaAVkBVgE5AToBfQEwAS8BVQFUATkBOwFXAVYBUwE2ATcBfgF9AS8BUQE0ATUBZwGBAYABHgFbAR8BcQFyARkBbAFtARQBbwFwARcBawFsARMBaAFnAYABcAFxARgBGgFyAXMBagFrARIBZwFpARABggEQAQ8BgQEQAYIBaQFqAREBbQEWARUBHAF0AXUBbgEXARYBZwEQAYEBbQEVARQBcAEYARcBagESAREBTgEyATMBTQExATIBbgFvARcBVAE4ATkBPgFZAT0BHAF1AR0BawETARIBUwE3ATgBbAEUARMBaQERARABOwFWAToBbQFuARYBPAFXATsBHgF2AVsBSwEvATEBHwFbAT4BGwF0ARwBcQEZARgBGgFzARsBTwEzATQBUQFQATQBUgFRATUBPQFYATwBVgFVATkBHQF2AR4BcgEaARkBUwFSATYBggEPAQ4BDgENAYIBDQEMAYIBDAELAYIBCwEKAYIBCgEJAYIBCQEIAYIBCAEHAYIBBwF6AYIBegGBAYIBegF3AYEBdwGAAYEBdwF4AYABeAFoAYABeAFjAWgBYwFmAWgBYwFlAWYBYwFkAWUBEAARACcAJwAdABAAHQAbABAAGwAlABAAJQBJABAASQBOABAATgADABAATgBAAAMAQAAMAAMAQABdAAwA'],
  wlever: ['YgBvAFQASwBvAGgAaQBvAEUASwBvAJn/aQBvALz/YgBvAK3/tf9vAJn/tf9vAGgAl/9vALz/l/9vAEUAnv9vAK3/nv9vAFQAtf/YALP/vP/WAKX/tf8FASgAtf/8AKn/tf8QASMAtf8SAZz/tf8uAQEAtf8jAZH/tf82AYL/tf9SAcr/tf9OAWb/tf9uAZD/tf9hAUL/tf9nATL/tf99AWX/tf9wAQ7/tf+NAQz/tf98AZj+tf+YAZz+tf9/ATv+tf+cAT7+tf+dAeT9tf+AAeH9tf+ZAYj9tf98AYb9tf+RASz9tf9zASz9tf+FAc/8tf9oAdT8tf95AZH8tf9bAZH8vP8JATYA0/8PAUkALQAPAUkARAAJATYA0/+aAYj8LQCaAYj8x/+OAX78OQCOAX788f98AW/8DwB8AW/8QgCHAYH8QgBIAYH8OQBAAX38DwBMAW/88f9MAW/8x/9AAX380/83AYj8LQA3AYj8vv9IAYH8vv+HAYH80/+mAcr8LQCmAcr8vP+TAc38vP+GAYL8vP9KAYL80/9GAdn8vP9ZAdb8vP+gASv9vP+oAYf9vP+sAeP9vP+rAT/+vP+nAZ3+vP+bAQ7/vP+LAWn/vP97AZX/vP9fAdH/vP85AQoAvP8ZAS8AvP/2AJv/vP8LAY//vP8bAYX/vP8sAXj/vP9CAV7/vP9TAT3/vP9ZAS3/vP9iAQv/vP9uAZf+vP9xATv+vP9xAeH9vP9tAYf9vP9lAS390//uAIn/0//SAJH/0/8BAX//0/8QAXX/0/8eAWr/0/8yAVP/0/9BATX/0/9GASj/0/9PAQj/0/9aAZX+0/9dATr+0/9eAeH90/9aAYj90/9SATD9RABKAYL8SwBbAZH8RABZAdb8SwBoAdT8RABlAS39SwBzASz9RABtAYf9SwB8AYb9RABxAeH9SwCAAeH9RABxATv+SwB/ATv+RABuAZf+SwB8AZj+RABiAQv/SwBwAQ7/RABZAS3/SwBnATL/RABTAT3/SwBhAUL/RABCAV7/SwBOAWb/RAAsAXj/SwA2AYL/RAAbAYX/SwAjAZH/RAALAY//SwASAZz/RAD2AJv/SwD8AKn/RADWAKX/SwDYALP/SwAFASgARAAZAS8ASwAQASMARAA5AQoASwAuAQEARABfAdH/SwBSAcr/RAB7AZX/SwBuAZD/RACLAWn/SwB9AWX/RACbAQ7/SwCNAQz/RACnAZ3+SwCYAZz+RACrAT/+SwCcAT7+RACsAeP9SwCdAeT9RACoAYf9SwCZAYj9RACgASv9SwCRASz9RACTAc38SwCFAc/8RACGAYL8SwB5AZH8LQAkAT8ALQBJARYALQBwAdr/LQCNAZ3/LQCeAW7/LQCuARH/LQC6AZ7+LQC+AT/+LQC/AeP9LQC7AYb9LQCzASj9LQBGAdn80/+zASj90/+7AYb90/+/AeP90/++AT/+0/+6AZ7+0/+uARH/0/+eAW7/0/+NAZ3/0/9wAdr/0/9JARYA0/8kAT8ALQDSAJH/LQDuAIn/LQABAX//LQAQAXX/LQAeAWr/LQAyAVP/LQBBATX/LQBGASj/LQBPAQj/LQBaAZX+LQBdATr+LQBeAeH9LQBaAYj9LQBSATD9IgBVAFAAQABVAEEAIgBvAFAAQABvAEEAVgBVACsAVgBvACsAYgBVAA8AYgBvAA8AYgBVAPL/YgBvAPL/VgBVANb/VgBvANb/QABVAMD/QABvAMD/IgBVALH/IgBvALH/AABVAKz/AABvAKz/3v9VALH/3v9vALH/wP9VAMD/wP9vAMD/qv9VANb/qv9vANb/n/9VAPL/n/9vAPL/n/9VAA8An/9vAA8Aqv9VACsAqv9vACsAwP9VAEEAwP9vAEEA3v9VAFAA3v9vAFAAAABVAFUAAABvAFUAlgBEAAH/ggBVAAX/lgBEAP8AggBVAPwAhwBEAB4BeABVABEBZABEACoBYABVABkBnP9EACoBoP9VABkBef9EAB4BiP9VABEBav9EAP8Afv9VAPwAav9EAAH/fv9VAAX/ef9EAOP+iP9VAPD+nP9EANf+oP9VAOj+ZABEANf+YABVAOj+hwBEAOP+eABVAPD+av8AAAH/ef8AAOP+nP8AANf+ZAAAANf+hwAAAOP+lgAAAAH/lgAAAP8AhwAAAB4BZAAAACoBnP8AACoBef8AAB4Bav8AAP8A',
    'AAABAAIAAgABAAMABAADAAUABAACAAMAAwABAAYABgABAAcACAAHAAkACAAGAAcACAAKAAYABwALAAkACAAMAAoACgAMAA0ACAAJAAwADAAJAA4ADwAOABAAEQAQABIAEwASABQAEwARABIAEgAVABQAFAAVABYAFgAVABcAGAAXABkAGAAWABcAFwAaABkAGQAaABsAGwAaABwAHQAcAB4AHwAeACAAIQAfACAAIQAiAB8AIQAjACIAIgAjACQAJAAjACUAJgAlACcAKAAnACkAKgAoACkAKAAmACcAJgAkACUAHwAdAB4AHQAbABwAEQAPABAADwAMAA4ACwArAAkACQArAA4ABwAsAAsACwAsACsAAQAtAAcABwAtACwAAQAAAC0ALQAAAC4ALwAwADEAMQAwADIAMwAyADQAMwAxADIANQA2ADIAMgA2ADcANAA3ADgANAAyADcAOQA4ADoAOgA4ADcAOwA3ADwAOwA6ADcAMwA6ADEAMwA5ADoAOgA9ADEAMQA9AD4ALwA/ADAAMAA/AEAAPwAvAEEAQQAvADEAQgAxAD4AQgBBADEAPQBDAD4APgBDAEIAQwA9AEQARQBDAEQAOwBEADoAOgBEAD0ANAA4ADMAMwA4ADkAQwAqAEIAQgAqACkAQQBCACcAJwBCACkARgBBACUAJQBBACcARwBGACMAIwBGACUASABHACEAIQBHACMASAAhAEkASQAhACAASQAgAEoASgAgAB4ASgAeAEsASwAeABwASwAcAEwATAAcABoATAAaAE0ATQAaABcATQAXAE4ATgAXABUATgAVAE8ATwAVABIATwASAFAAUAASABAAUAAQACsAKwAQAA4AUQANAA8ADwANAAwAUgBRABEAEQBRAA8AUgARAFMAUwARABMAVABTABQAFABTABMAVAAUAFUAVQAUABYAVQAWAFYAVgAWABgAVgAYAFcAVwAYABkAVwAZAFgAWAAZABsAWAAbAFkAWQAbAB0AWQAdAFoAWgAdAB8AWgAfAFsAWwAfACIAXABbACQAJABbACIAXQBcACYAJgBcACQARQBdACgAKABdACYAQwBFACoAKgBFACgAUQBeAA0ADQBeAF8AUgBgAFEAUQBgAF4AUwBhAFIAUgBhAGAAVABiAFMAUwBiAGEAVQBjAFQAVABjAGIAVgBkAFUAVQBkAGMAVgBXAGQAZABXAGUAWABmAFcAVwBmAGUAWQBnAFgAWABnAGYAWgBoAFkAWQBoAGcAWwBpAFoAWgBpAGgAWwBcAGkAaQBcAGoAXABdAGoAagBdAGsAXQBFAGsAawBFAEQAbABtAG4AbgBtAG8AbgBvAHAAcABvAHEAcABxAHIAcgBxAHMAcgBzAHQAdABzAHUAdgB0AHcAdwB0AHUAeAB2AHkAeQB2AHcAegB4AHsAewB4AHkAfAB6AH0AfQB6AHsAfgB8AH8AfwB8AH0AgAB+AIEAgQB+AH8AggCAAIMAgwCAAIEAggCDAIQAhACDAIUAhgCEAIcAhwCEAIUAhgCHAIgAiACHAIkAiACJAIoAigCJAIsABAAFAIsAiwAFAIoAAAACAC4ALgACAIwAjQAuAI4AjgAuAIwAjwCNAJAAkACNAI4AkQCPAJIAkgCPAJAAkwCRAJQAlACRAJIAlQCTAJYAlgCTAJQAlwCVAJgAmACVAJYAmQCXAJoAmgCXAJgAmwCZAJwAnACZAJoAnQCbAJ4AngCbAJwAnQCeAJ8AnwCeAKAAnwCgAKEAoQCgAKIAoQCiAKMAowCiAKQAowCkAKUApQCkAKYAbAClAG0AbQClAKYALgCNAC0ALQCNAKcAjwCoAI0AjQCoAKcAjwCRAKgAqACRAKkAkQCTAKkAqQCTAKoAkwCVAKoAqgCVAKsAlQCXAKsAqwCXAKwAlwCZAKwArACZAK0AmQCbAK0ArQCbAK4AmwCdAK4ArgCdAK8AnwCwAJ0AnQCwAK8AoQCxAJ8AnwCxALAAowBAAKEAoQBAALEAMACjADIAMABAAKMAowClADIAMgClADUANgA1AGwAbAA1AKUAPAA3ALIAsgA3ADYAbACyADYAbABuALIABACLAAIAAgCLAIwAjACLAIkAjgCJAIcAkACHAIUAgwCQAIUAgwCSAJAAgwCBAJIAkgCBAJQAlACBAH8AfQCUAH8AfQCWAJQAfQB7AJYAlgB7AJgAmAB7AHkAmgB5AHcAnAB3AJ4AnACaAHcAdwB1AJ4AngB1AKAAoAB1AHMAogBzAHEApABxAG8ApgBvAG0ApgCkAG8ApACiAHEAogCgAHMAmgCYAHkAkACOAIcAjgCMAIkAQQBGAD8APwBGALMARgBHALMAswBHALQARwBIALQAtABIALUASQC2AEgASAC2ALUASgC3AEkASQC3ALYASwC4AEoASgC4ALcATAC5AEsASwC5ALgATQC6AEwATAC6ALkATgC7AE0ATQC7ALoATwC8AE4ATgC8ALsATwBQALwAvABQAL0AKwAsAFAAUAAsAL0ACgANAAYABgANAF8AXwBeAL4AvgBeAL8AXgBgAL8AvwBgAMAAYABhAMAAwABhAMEAYQBiAMEAwQBiAMIAYgBjAMIAwgBjAMMAYwBkAMMAwwBkAMQAZABlAMQAxABlAMUAZQBmAMUAxQBmAMYAZgBnAMYAxgBnAMcAZwBoAMcAxwBoAMgAaABpAMgAyABpAMkAaQBqAMkAyQBqAMoAagBrAMoAygBrAMsAawBEAMsAywBEALIAPACyADsAOwCyAEQAcADLAG4AbgDLALIAcgDKAHAAcADKAMsAdADJAHIAcgDJAMoAdAB2AMkAyQB2AMgAdgB4AMgAyAB4AMcAeAB6AMcAxwB6AMYAegB8AMYAxgB8AMUAfgDEAHwAfADEAMUAfgCAAMQAxACAAMMAgACCAMMAwwCCAMIAggCEAMIAwgCEAMEAhACGAMEAwQCGAMAAhgCIAMAAwACIAL8AiACKAL8AvwCKAL4ABQADAIoAigADAL4AvQAsAKcApwAsAC0AvAC9AKgAqAC9AKcAuwC8AKkAqQC8AKgAugC7AKoAqgC7AKkAuQC6AKsAqwC6AKoAuAC5AKwArAC5AKsAtwC4AK0ArQC4AKwAtgC3AK4ArgC3AK0AtQC2AK8ArwC2AK4AtAC1ALAAsAC1AK8AswC0ALEAsQC0ALAAPwCzAEAAQACzALEABgBfAAMAAwBfAL4AzADNAM4AzgDNAM8AzQDQAM8AzwDQANEA0ADSANEA0QDSANMA0gDUANMA0wDUANUA1ADWANUA1QDWANcA1gDYANcA1wDYANkA2ADaANkA2QDaANsA2gDcANsA2wDcAN0A3ADeAN0A3QDeAN8A3gDgAN8A3wDgAOEA4ADiAOEA4QDiAOMA4gDkAOMA4wDkAOUA5ADmAOUA5QDmAOcA5gDoAOcA5wDoAOkA6ADqAOkA6QDqAOsA6gDsAOsA6wDsAO0A7ADuAO0A7QDuAO8A7gDMAO8A7wDMAM4AzADsAM0AzADuAOwA7ADqAM0AzQDqANAA0ADqAOgA0gDoAOYA1ADmAOQA1gDkAOIA2ADiAOAA2gDgAN4A3ADaAN4A2gDYAOAA2ADWAOIA1gDUAOQA1ADSAOYA0gDQAOgA7wDOAO0A7QDOAOsA6wDOAM8A6QDPANEA5wDRANMA5QDTANUA4wDVANcA4QDXANkA3wDZANsA3QDfANsA3wDhANkA4QDjANcA4wDlANUA5QDnANMA5wDpANEA6QDrAM8A8ADxAPIA8gDxAPMA9ADyAPUA9QDyAPMA9gD0APcA9wD0APUA+AD2APkA+QD2APcA+AD5APoA+gD5APsA+gD7APwA/AD7AP0A/gD8AP8A/wD8AP0AAAH+AAEBAQH+AP8AAgEAAQMBAwEAAQEBBAECAQUBBQECAQMBBAEFAQYBBgEFAQcBBgEHAfAA8AAHAfEA/gAAAQgBCAEAAQkBAAECAQkBCQECAQoBAgEEAQoBCgEEAQsBBAEGAQsBCwEGAQwBBgHwAAwBDAHwAA0B8ADyAA0BDQHyAA4B8QAFAfMA8QAHAQUB8wAFAfcA9QDzAPcAAQH/AAMBAwH/AP0A+QD9APsA+QADAf0A+QD3AAMBAwH3AAUB8gD0AA4BDgH0AA8B9AD2AA8BDwH2ABAB9gD4ABABEAH4ABEB+AD6ABEBEQH6ABIB+gD8ABIBEgH8ABMB/gAIAfwA/AAIARMBDAENAQsBCwENAQ4BEAEOAQ8BEAELAQ4BEAERAQsBCwERAQoBCgERARMBCAEKARMBCAEJAQoBEQESARMB'],
  whinge: ['1P8LAAUBLADa/wUB1P/a/wUBLAALAAUB4v8qAAUBHgAqAAUB9f80AAUBCwA0AAUB9f80ABIB4v8qABIB1P/a/xIB1P8LABIBLAALABIBLADa/xIBHgAqABIBCwA0ABIB1P8LAO7+LADa/+7+1P/a/+7+LAALAO7+4v8qAO7+HgAqAO7+9f80AO7+CwA0AO7+9f80APv+4v8qAPv+1P/a//v+1P8LAPv+LAALAPv+LADa//v+HgAqAPv+CwA0APv+yv/a/+7+NgDa//v+NgDa/+7+yv/a//v+yv/a/wUBNgDa/wUByv/a/xIBNgDa/xIBwf/B/5ABPgDB/3D+PgDB/5ABwf/B/3D+JgAxAPv+NgANAAUBNgANAPv+JgAxAAUByv8NAPv+yv8NAAUB2v8xAPv+2v8xAAUByv8LABIB2v8xAJAB2v8xABIByv8LAJAByv8LAHD+yv/a/3D+yv8LAO7+8v8+AAUB8v8+APv+DgA+APv+DgA+AAUBNgALABIBJgAxABIB8v8+ABIBDgA+ABIBDgA+AHD+JgAxAO7+JgAxAHD+DgA+AO7+2v8xAHD+8v8+AO7+8v8+AHD+2v8xAO7+NgALAHD+NgALAO7+wf/O/3D+PgDO/3D+NgDa/3D+PgDO/5ABNgDa/5ABJgAxAJABNgALAJABwf/O/5AByv/a/5AB8v8+AJABDgA+AJAB',
    'AAABAAIAAAACAAAAAQAAAAMAAQADAAEAAwAAAAQAAwAEAAMAAwAEAAUAAwAFAAMABQAEAAYABQAGAAUABQAGAAcABQAHAAUABAAIAAYABAAGAAQACAAEAAkACAAJAAgACgAAAAIACgACAAoAAAAKAAsAAAALAAAADAAKAA0ADAANAAwACgAMAAsACgALAAoACwAMAAkACwAJAAsACQAMAA4ACQAOAAkACQAOAAgACQAIAAkACAAOAA8ACAAPAAgAAwANAAEAAwABAAMADQADAAwADQAMAA0ABQAMAAMABQADAAUADAAFAA4ADAAOAAwABwAOAAUABwAFAAcADgAHAA8ADgAPAA4ADQACAAEADQABAA0AAgANAAoAAgAKAAIACwAEAAAACwAAAAsABAALAAkABAAJAAQABgAPAAcABgAHAAYADwAGAAgADwAIAA8AEAARABIAEAASABAAEQAQABMAEQATABEAEwAQABQAEwAUABMAEwAUABUAEwAVABMAFQAUABYAFQAWABUAFQAWABcAFQAXABUAFAAYABYAFAAWABQAGAAUABkAGAAZABgAGgAQABIAGgASABoAEAAaABsAEAAbABAAHAAaAB0AHAAdABwAGgAcABsAGgAbABoAGwAcABkAGwAZABsAGQAcAB4AGQAeABkAGQAeABgAGQAYABkAGAAeAB8AGAAfABgAEwAdABEAEwARABMAHQATABwAHQAcAB0AFQAcABMAFQATABUAHAAVAB4AHAAeABwAFwAeABUAFwAVABcAHgAXAB8AHgAfAB4AHQASABEAHQARAB0AEgAdABoAEgAaABIAGwAUABAAGwAQABsAFAAbABkAFAAZABQAFgAfABcAFgAXABYAHwAWABgAHwAYAB8AIAAhACIAIQAgACMAIwAgACQAJQAmACcAJgAlACQAJgAkACAAKAApACoAKQAoACsALAAtAC4ALQAsAC8AJAAwACMAMAAkADEALgAlACEAJQAuAC0AMQAyADAAMgAxADMANAA1ADYANQA0ADcAIAA4ADkAOAAgADoAIwAlACEAJQAjACQAMgA7ADwAOwAyADMAPQAvACwALwA9AD4APAA+AD0APgA8ADsAMAAhACMAIQAwAC4ALgAwADIALgAyACwALAAyADwALAA8AD0ANAAnACYAJwA0AD8APwA0ADYAPwA2AEAAQAA2AEEAQABBAEIAQwBEAEUARABDAEYARwBIAEkASABHAEoASQBGAEMARgBJAEgARABLAEUASwBEAEwATAAgACIAIABMADoAOgBMAEoASgBMAEQASgBEAEgASABEAEYATQApACsAKQBNAE4ATgBNADkATgA5AE8ATwA5ADgATwA4AEsASwA4AEcASwBHAEUARQBHAEkARQBJAEMAOABKAEcASgA4ADoAIgBOAE8ATgAiAFAAUAAiACEAUAAhACUAUAAlACcAUAAnAFEAUAApAE4AKQBQACoAUgA/AEAAPwBSAFMAKgBUACgAVAAqAFAAVABQAFUAVQBQAFEAVQBRADcANwBRAFMANwBTAFIANwBSADUANQBSAFYAVgBSAFcAVQA0ACYANABVADcAVAA5AE0AOQBUACAAIABUACYAJgBUAFUAQgBSAEAAUgBCAFcAQQBXAEIAVwBBAFYANgBWAEEAVgA2ADUAKwBUAE0AVAArACgALQAkACUAJAAtADEAMQAtAC8AMQAvADMAMwAvADsAOwAvAD4A'],
};

// ═════════════════════════════════════════════════ KAPI / PENCERE: DUVARA OTURAN BOŞLUK ═════════════════════════════════════════════════
/* Goker, 17 Aralık 2026 — "kapıyı duvara yerleştirdikten sonra kapının boşluğunu duvardan çıkarsın, sonradan taşınabilsin, ölçüsü
   değiştirilebilsin (kolon / kiriş gibi sahnede dinamik); kapının açılış yönünü sorsun (içeri / dışarı), onayladıktan sonra yerleşsin;
   pencere alttan yüksekliğini de sorsun; DWG'deki ölçüler varsayılan gelsin; ölçü değişince kol / kulp bozulmasın".
   Kapı / pencere planda bir NOKTA (c, duvar ekseninde) + ev sahibi duvarla tutulur: duvar kayınca nokta da kayar (carryOf), düğüm
   taşınınca / duvar bölününce / birleşince nokta o anki eksene izdüşürülür (hostOf) — kimliği değişen duvarda da yerinde kalır. */
export interface SpaceOpening {
  id: string; kind: OpenKind; model: string; wall: string; c: P2;
  /** Model (DWG) ölçüsü: dış en × boy, mm. */ w: number; h: number;
  /** Zeminden alt kot (pencere); kapıda 0. */ sill: number;
  /** Kanadın açıldığı yön (içeri = odaya) ve menteşe tarafı (içeriden bakınca). */ swing: 'in' | 'out'; hand: 'l' | 'r';
}
type OCfg = { model: string; w: number; h: number; sill: number; swing: 'in' | 'out'; hand: 'l' | 'r' };
/** Pencere / kapı boşluklarının ODAYA bakan yüzü (dünya): c = boşluğun ortası (x, z) · n = odaya bakan yön · alt kot · duvarın boyu. Perde bunlara oturur. */
export interface OpeningFace { id: string; kind: OpenKind; c: [number, number]; n: [number, number]; w: number; h: number; sill: number; wallH: number }
export function openingFaces(): OpeningFace[] {
  const s = useSpace.getState();
  return framesOf(s).map(f => { const p = oAt(f, f.hw / 2, 0); return { id: f.o.id, kind: f.o.kind, c: [p.x, -p.y], n: [f.inN.x, -f.inN.y], w: f.hw, h: f.hh, sill: f.o.sill, wallH: topAtU(f.w, f.u, f.L) }; });
}
/** Boşluğun o anki duvardaki yeri: A + d·u eksende orta; inN odaya bakan normal; rgt içeriden bakınca sağ; lo / hi iki yüzün ortak boyu. */
type OFrame = { o: SpaceOpening; w: SpaceWall; md: OModel; A: P2; d: P2; L: number; u: number; inN: P2; rgt: P2; T: number; hw: number; hh: number; lo: number; hi: number };
function hostOf(g: Graph, o: SpaceOpening) {
  const fit = (w: SpaceWall, slack: number) => {
    const A = g.nodes[w.a], B = g.nodes[w.b];
    if (!A || !B || dist(A, B) < 1) return null;
    const L = dist(A, B), d = unit(sub(B, A)), r = sub(o.c, A), u = dot(r, d), v = Math.abs(dot(r, leftN(d)));
    return v <= w.t / 2 + slack && u >= -1 && u <= L + 1 ? { w, A, d, L, u, v } : null;
  };
  const own = g.walls.find(w => w.id === o.wall), f0 = own ? fit(own, 600) : null;
  if (f0) return f0;
  let best: ReturnType<typeof fit> = null;
  for (const w of g.walls) { const f = fit(w, 2); if (f && (!best || f.v < best.v)) best = f; }
  return best;
}
function openFrame(g: Graph, o: SpaceOpening, ol: Map<string, Ol>): OFrame | null {
  const h = hostOf(g, o), out = h ? ol.get(h.w.id) : null;
  if (!h || !out) return null;
  const { w, A, d } = h, md = openModel(o.model), { hw, hh } = holeOf(md, o.w, o.h), inN = mul(leftN(d), innerSide(g, w));
  let lo = -Infinity, hi = Infinity;
  for (const e of out.edges.slice(0, 2)) {
    if (!e) continue;
    const a = dot(sub(e[0], A), d), b = dot(sub(e[1], A), d);
    lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
  }
  if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = h.L; }
  const u = hi - lo >= hw ? clamp(h.u, lo + hw / 2, hi - hw / 2) : (lo + hi) / 2, f = mul(inN, -1);
  return { o, w, md, A, d, L: h.L, u, inN, rgt: v2(f.y, -f.x), T: w.t, hw, hh, lo, hi };
}
/** Model koordinatından (x sağa, y duvar içine) plana. */
const oAt = (f: OFrame, x: number, y: number): P2 => add(add(add(f.A, mul(f.d, f.u)), mul(f.inN, f.T / 2 - y)), mul(f.rgt, x - f.hw / 2));
function framesOf(s: Pick<SpaceState, 'nodes' | 'walls' | 'opens'>, list: SpaceOpening[] = s.opens): OFrame[] {
  if (!list.length) return [];
  const g = { nodes: s.nodes, walls: s.walls }, ol = outlines(g);
  return list.map(o => openFrame(g, o, ol)).filter((f): f is OFrame => !!f);
}
/** Duvarın üst kotu eksende u konumunda (eğimli duvar dahil). */
const topAtU = (w: SpaceWall, u: number, L: number) => endH(w, 'a') + (endH(w, 'b') - endH(w, 'a')) * clamp(u / Math.max(L, 1), 0, 1);
/** Yer uygun mu: iki yüzün ortak boyuna sığar, öteki boşluklarla çakışmaz, duvarın üstünden taşmaz. */
function openFits(s: Pick<SpaceState, 'nodes' | 'walls' | 'opens'>, f: OFrame): boolean {
  if (f.hi - f.lo < f.hw - 0.5) return false;
  const top = f.o.sill + f.hh;
  if (top > Math.min(topAtU(f.w, f.u - f.hw / 2, f.L), topAtU(f.w, f.u + f.hw / 2, f.L)) - 20) return false;
  const a0 = f.u - f.o.w / 2, a1 = f.u + f.o.w / 2, ids = new Set(runOf(s, f.w).map(r => r.id));
  return !framesOf(s, s.opens.filter(x => x.id !== f.o.id)).some(x => {
    if (!ids.has(x.w.id)) return false;
    const xu = dot(sub(add(x.A, mul(x.d, x.u)), f.A), f.d);
    return a0 < xu + x.o.w / 2 - 1 && xu - x.o.w / 2 + 1 < a1;
  });
}
/** Çokgeni eksen boyunca [u0, u1] dilimine kırpar. */
function clipU(P: P2[], A: P2, d: P2, u0: number, u1: number): P2[] {
  const half = (Q: P2[], f: (p: P2) => number) => {
    const out: P2[] = [];
    for (let i = 0; i < Q.length; i++) {
      const a = Q[i], b = Q[(i + 1) % Q.length], fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) out.push(add(a, mul(sub(b, a), fa / (fa - fb))));
    }
    return out;
  };
  let Q = P;
  if (isFinite(u0)) Q = half(Q, p => dot(sub(p, A), d) - u0);
  if (isFinite(u1)) Q = half(Q, p => u1 - dot(sub(p, A), d));
  return Q.length >= 3 ? Q : [];
}
/** Boşluklu duvar = dilimler: boşluk aralıklarında eşik altı + lento üstü, aralarda tam boy (CSG yok; birleşik kontur `featureLines`'tan). */
function wallCuts(wm: Mass, frs: OFrame[]): Mass[] {
  const { A, d } = frs[0];
  const holes = frs.map(f => ({ u0: f.u - f.hw / 2, u1: f.u + f.hw / 2, z0: f.o.sill, z1: f.o.sill + f.hh }));
  const br = [...new Set(holes.flatMap(h => [h.u0, h.u1]))].sort((a, b) => a - b), cuts = [-Infinity, ...br, Infinity], out: Mass[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i], b = cuts[i + 1];
    if (b - a < 0.5) continue;
    const P = clipU(wm.poly, A, d, a, b);
    if (!P.length) continue;
    const m = isFinite(a) && isFinite(b) ? (a + b) / 2 : isFinite(a) ? a + 1 : b - 1;
    const cov = holes.filter(h => h.u0 < m && m < h.u1).sort((x, y) => x.z0 - y.z0), segs: [number, number][] = [];
    let z = 0;
    for (const h of cov) { if (h.z0 > z + 0.5) segs.push([z, h.z0]); z = Math.max(z, h.z1); }
    segs.push([z, Infinity]);
    for (const [z0, z1] of segs) {
      const vz = !isFinite(z1) && wm.slope ? P.map(p => topAt(wm, p)) : undefined;
      const zt = isFinite(z1) ? z1 : vz ? Math.max(...vz) : wm.z1;
      if (zt - z0 < 1 || (vz && Math.min(...vz) - z0 < 1)) continue;
      out.push({ ...mass(wm.id, 'wall', P, z0, zt), ...(vz ? { vz, slope: wm.slope } : {}) });
    }
  }
  return out;
}
// ── ÇİZİM TAŞIYAN NESNELER (SketchHost) ──
/** Nesnenin yerel ekseni (X = boyunca, Y = yukarı) → dünya. Duvar: a düğümünden b'ye · kolon: merkezinden eni boyunca · kiriş: a ucundan b'ye. */
function hostMatrix(g: Graph, m: Mass, cols: SpaceColumn[], beams: SpaceBeam[]): { m: THREE.Matrix4; L: number; T: number } | null {
  let o: P2, d: P2, L: number, T: number;
  if (m.kind === 'top') { const t = topSize({ sh: polySh(m.poly), rot: m.rot ?? 0 }); o = t.o; d = t.d; L = t.L; T = t.W; }
  else if (m.kind === 'wall') { const w = g.walls.find(x => x.id === m.id), A = w && g.nodes[w.a], B = w && g.nodes[w.b]; if (!w || !A || !B) return null; o = A; d = unit(sub(B, A)); L = dist(A, B); T = w.t; }
  else if (m.kind === 'col') { const c = cols.find(x => x.id === m.id); if (!c) return null; o = c.c; d = colAxes(c.rot).ux; L = c.w; T = c.d; }
  else { const b = beams.find(x => x.id === m.id); if (!b) return null; o = b.a; d = unit(sub(b.b, b.a)); L = dist(b.a, b.b); T = b.w; }
  return { m: new THREE.Matrix4().makeBasis(new THREE.Vector3(d.x, 0, -d.y), new THREE.Vector3(0, 1, 0), new THREE.Vector3(d.y, 0, d.x)).setPosition(o.x, 0, -o.y), L, T };
}
const PLAN_UP = new THREE.Matrix4().makeRotationX(-Math.PI / 2);   // plan (x, y, yukarı z) → dünya
/** Nesnenin tam (boşluksuz, kesilmemiş) kapalı ağı, yerelinde. */
function wholeMesh(m: Mass, M: THREE.Matrix4): THREE.BufferGeometry {
  const g = wallGeometry(m.poly, m.z1 - m.z0, m.z0, m.z1, m.vz?.map(v => v - m.z0), m.holes);
  for (const k of ['color', 'uv', 'normal']) g.deleteAttribute(k);
  g.clearGroups();
  return g.applyMatrix4(M.clone().invert().multiply(PLAN_UP).multiply(new THREE.Matrix4().makeTranslation(0, 0, m.z0)));
}
interface HostBuild extends SpaceHost { key: string; steps: SolvedStep[]; core: THREE.Vector3; /** adımlı nesnenin plan koordinatında boyalı ağı (WallMesh) */ skin: THREE.BufferGeometry | null; mass: Mass; H: number }
const hostCache = new Map<string, HostBuild>();
const r2k = (n: number) => Math.round(n * 100) / 100;
/** Nesne: kesilmemiş ağ + boşluklar ve adımlar uygulanmış ağ (önbellekli). `hide`: düzenlenen adım. */
function buildHost(m: Mass, g: Graph, cols: SpaceColumn[], beams: SpaceBeam[], frs: OFrame[], sk: SketchFeature[] | undefined, hide: string | null): HostBuild | null {
  const fr = hostMatrix(g, m, cols, beams);
  if (!fr) return null;
  const boxes = frs.filter(f => f.w.id === m.id).map(f => ({ min: [f.u - f.hw / 2, f.o.sill > 0.5 ? f.o.sill : -1, -f.T / 2 - 1] as [number, number, number], max: [f.u + f.hw / 2, f.o.sill + f.hh, f.T / 2 + 1] as [number, number, number] }));
  const feats = sk ?? [], live = feats.filter(f => f.id !== hide), e = fr.m.elements;
  const key = JSON.stringify([[m.poly, ...(m.holes ?? [])].map(P => P.map(p => [r2k(p.x), r2k(p.y)])), r2k(m.z0), r2k(m.z1), m.vz?.map(r2k), e.map(v => Math.round(v * 1e4) / 1e4), boxes, meshCutReady()]) + sketchFeaturesKey(live);
  const had = hostCache.get(m.id);
  if (had && had.key === key) { had.feats = feats; return had; }
  const whole = wholeMesh(m, fr.m), vars = { L: r2k(fr.L), H: r2k(m.z1 - m.z0), T: r2k(fr.T) };
  const r = boxes.length || live.length ? cutHost(whole, boxes, live, vars) : null, bb = new THREE.Box3().setFromBufferAttribute(whole.getAttribute('position') as THREE.BufferAttribute);
  const H = m.kind === 'wall' ? g.walls.find(w => w.id === m.id)?.h ?? m.z1 : m.z1;
  const out: HostBuild = { id: m.id, kind: m.kind, m: fr.m, whole, geo: r?.geo ?? whole, feats, errors: r?.errors ?? {}, vars, key, steps: r?.steps ?? [], core: bb.getCenter(new THREE.Vector3()), skin: null, mass: m, H };
  if (r && r.steps.length) out.skin = hostSkin(r.geo, fr.m, H);
  if (had) { had.whole.dispose(); had.geo.dispose(); had.skin?.dispose(); }
  hostCache.set(m.id, out);
  return out;
}
/** Sahnede gösterilen ağ: plan koordinatında; dokusu ve yükseklik gölgesi `wallGeometry` ile aynı kuralda (kesilen duvar komşusundan ayrı durmasın). */
function hostSkin(geo: THREE.BufferGeometry, M: THREE.Matrix4, H: number): THREE.BufferGeometry {
  const g = toCreasedNormals(geo.clone().applyMatrix4(PLAN_UP.clone().invert().multiply(M)), 0.6), pos = g.getAttribute('position'), n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const uv = new Float32Array(pos.count * 2), col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    n.crossVectors(b.sub(a), c.sub(a));
    const flat = Math.abs(n.z) > 0.7 * n.length(), alongX = Math.abs(n.y) >= Math.abs(n.x);
    for (let k = i; k < i + 3; k++) {
      const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
      uv[k * 2] = flat || alongX ? x : y; uv[k * 2 + 1] = flat ? y : 1 - z;
      const t = clamp(z / Math.max(H, 1), 0, 1);
      col[k * 3] = col[k * 3 + 1] = col[k * 3 + 2] = 0.8 + 0.2 * Math.sqrt(t) - (z < 60 ? 0.06 * (1 - z / 60) : 0);
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const stepsOf = (s: Pick<SpaceState, 'walls' | 'cols' | 'beams'> & { tops?: SpaceTop[] }, id: string): SketchFeature[] | undefined => (s.walls.find(w => w.id === id) ?? s.cols.find(c => c.id === id) ?? s.beams.find(b => b.id === id) ?? s.tops?.find(t => t.id === id))?.sk;
/** Görünen bütün duvar / kolon / kirişler (Sketch yüz seçimi ve nokta yakalama kaynağı). */
function hostsNow(only?: string): HostBuild[] {
  const s = get(), g = { nodes: s.nodes, walls: s.walls };
  const ms = [...massesOf(s.show.wall ? g : { nodes: {}, walls: [] }, s.show.struct ? s.cols : [], s.show.struct ? s.beams : []), ...(s.show.top === false ? [] : s.tops.map(topMass))].filter(m => !only || m.id === only);
  const frs = s.show.wall && ms.some(m => m.kind === 'wall') ? framesOf(s) : [];
  return ms.flatMap(m => buildHost(m, g, s.cols, s.beams, frs, stepsOf(s, m.id), s.skHide) ?? []);
}
/** Tezgahın kütlesi (duvar kütlesine katılmaz: kendi kenarları çizilir). */
const topMasses = new WeakMap<SpaceTop, Mass>();
function topMass(t: SpaceTop): Mass {
  let m = topMasses.get(t);
  if (!m) { const o = topOutline(t.sh), holes = [...o.holes, ...sinkHoles(t).holes]; m = { ...mass(t.id, 'top', o.outer, t.z, t.z + t.t), rot: t.rot, ...(holes.length ? { holes } : {}) }; topMasses.set(t, m); }
  return m;
}
/** Duvarın kesilmemiş hâli (bölme / birleştirmede çizimleri taşımak için). */
function wallRest(g: Graph, id: string): Pick<SpaceHost, 'm' | 'whole' | 'vars'> | null {
  const m = massesOf(g, [], []).find(x => x.id === id), fr = m && hostMatrix(g, m, [], []);
  return m && fr ? { m: fr.m, whole: wholeMesh(m, fr.m), vars: { L: r2k(fr.L), H: r2k(m.z1), T: r2k(fr.T) } } : null;
}
/** Üst üste binen dış hat parçalarından nesnenin kendisininkileri ayırıp kesimle birlikte yeniden kurar (dünya, ikişerli noktalar). */
function hostLines(pts: [number, number, number][], hosts: HostBuild[]): [number, number, number][] {
  let rest = pts;
  const out: [number, number, number][] = [], v = (p: [number, number, number]) => new THREE.Vector3(...p);
  for (const h of hosts) {
    const inv = h.m.clone().invert(), own: [THREE.Vector3, THREE.Vector3][] = [], left: [number, number, number][] = [], P = h.mass.poly;
    for (let i = 0; i + 1 < rest.length; i += 2) {
      const a = rest[i], b = rest[i + 1], q = v2((a[0] + b[0]) / 2, -(a[2] + b[2]) / 2), y = (a[1] + b[1]) / 2;
      const on = y > h.mass.z0 - 1 && y < h.mass.z1 + 1 && (pip(q, P) || P.some((p, k) => dist(q, closestOnSeg(q, p, P[(k + 1) % P.length])) < 1));
      if (on) own.push([v(a).applyMatrix4(inv), v(b).applyMatrix4(inv)]); else left.push(a, b);
    }
    for (const [a, b] of [...trimSegs(own, h.steps, h.core), ...cutEdges(h.geo, h.steps)]) out.push(a.applyMatrix4(h.m).toArray() as [number, number, number], b.applyMatrix4(h.m).toArray() as [number, number, number]);
    rest = left;
  }
  return [...rest, ...out];
}
/** Kütleler, boşluklu duvarlar dilimlenmiş olarak (görünüm, kontur çizgileri, plan kesiti, yürüme çarpışması). */
function cutMasses(ms: Mass[], frames: OFrame[]): Mass[] {
  if (!frames.length) return ms;
  const by = new Map<string, OFrame[]>();
  for (const f of frames) by.set(f.w.id, [...(by.get(f.w.id) ?? []), f]);
  return ms.flatMap(m => (m.kind === 'wall' && by.has(m.id) ? wallCuts(m, by.get(m.id)!) : [m]));
}
/** Plan kesit kotu (mimari çizim): bu kotu kesen dilimler planda taranır — kapı boşluğu açık, pencere altı çizgiyle görünür. */
const PLAN_CUT = 1000;
const atCut = (ms: Mass[], z = PLAN_CUT) => ms.filter(m => m.z0 < z && m.z1 > z);

// ── Kapı / pencere aracı ──
const isOpenTool = (t: Tool | null): t is OpenKind => t === 'door' || t === 'window';
/** İmleçteki aday (araçta) ya da taşınan boşluk: imlecin altındaki duvara oturur; mesafe yakın İÇ YÜZ ucundan model kenarına ölçülür
 *  (10 mm adım, Shift 1 mm), iç yüzün ortasına yakalanır; yazılan değer mesafeyi sabitler (Tab: öteki uç). */
function openCursor(raw: P2, tol: number, shift: boolean) {
  const s = get(), mv = s.grab?.kind === 'open' ? s.grab : null;
  if (s.opend && !mv) return;
  const kind: OpenKind | null = mv ? mv.orig.kind : isOpenTool(s.tool) ? s.tool : null;
  if (!kind) return;
  const base: SpaceOpening = mv ? mv.orig : { id: '__oghost', kind, ...s.ocfg[kind], wall: '', c: raw };
  const g = { nodes: s.nodes, walls: s.walls }, ol = outlines(g), typed = mv ? null : parseTyped(s.otyped);
  let w: SpaceWall | null = null, bd = tol * 1.5;
  for (const x of s.walls) { const P = ol.get(x.id)?.poly; if (!P) continue; const dd = pointPolyDist(raw, P); if (dd < bd) { bd = dd; w = x; } }
  if (!w && typed !== null && s.oghost) w = s.walls.find(x => x.id === s.oghost!.o.wall) ?? null;
  if (!w || !s.nodes[w.a] || !s.nodes[w.b]) { if (!mv && s.oghost) set({ oghost: null }); return; }
  const A = s.nodes[w.a], d = unit(sub(s.nodes[w.b], A)), fi = innerFace(g, w, ol.get(w.id));
  if (!fi) return;
  const ui0 = dot(sub(fi.p, A), d), ui1 = dot(sub(fi.q, A), d), half = base.w / 2, step = shift ? 1 : 10;
  let u = dot(sub(raw, A), d);
  const from: 'a' | 'b' = (u - ui0 <= ui1 - u) !== s.oflip ? 'a' : 'b';
  if (typed !== null) u = from === 'a' ? ui0 + typed + half : ui1 - typed - half;
  else if (Math.abs(u - (ui0 + ui1) / 2) < tol) u = (ui0 + ui1) / 2;
  else { const r = Math.round((from === 'a' ? u - half - ui0 : ui1 - u - half) / step) * step; u = from === 'a' ? ui0 + r + half : ui1 - r - half; }
  const fr = openFrame(g, { ...base, wall: w.id, c: add(A, mul(d, u)) }, ol);
  if (!fr) return;
  const o: SpaceOpening = { ...base, wall: w.id, c: add(A, mul(d, fr.u)) };
  // Uzun pencere duvara sığmıyorsa alt kot sığacak kadar iner (panelde görünür, değiştirilebilir).
  if (o.kind === 'window' && !mv) {
    const room = Math.min(topAtU(w, fr.u - fr.hw / 2, fr.L), topAtU(w, fr.u + fr.hw / 2, fr.L)) - 20 - fr.hh;
    if (o.sill > room) o.sill = Math.max(0, Math.floor(room / 10) * 10);
  }
  const ok = openFits(s, { ...fr, o });
  if (mv) { if (ok) set({ opens: s.opens.map(x => (x.id === mv.id ? o : x)) }); return; }
  set({ oghost: { o, ok, from } });
}
/** Tıklama: yer uygunsa aday donar; seçimler ve onay (✕ Back · ✓ Place) SOL PANELDE — sahnede kart / düğme yok (Goker, 22 Ara 2026).
 *  Panel kapalıysa açılır (kapı: içeri / dışarı + menteşe, pencere: alttan yükseklik). */
function placeOpen() {
  const s = get();
  if (!isOpenTool(s.tool) || !s.oghost?.ok) return;
  if (s.opend) return;   // onay yalnız panelden (ya da Enter): sahneye ikinci tık yanlışlıkla yerleştirmesin
  set({ opend: true });
  if (!useDraft.getState().spaceOpen) setSpaceOpen(true);
}
/** Onay bekleyen aday (panelden ölçüsü / kotu değişmiş olabilir) yerine sığıyor mu. */
function pendingFits(s: SpaceState): boolean {
  const fr = s.oghost ? framesOf(s, [s.oghost.o])[0] : null;
  return !!fr && openFits(s, fr);
}
function confirmOpen() {
  const s = get(), g = s.oghost;
  if (!g) return;
  const fr = framesOf(s, [g.o])[0];
  if (!fr || !openFits(s, fr)) return;
  pushUndo();
  ensureLayers(); ensureOpenLayers();
  const o: SpaceOpening = { ...g.o, id: uid('o') };
  set({
    opens: [...s.opens, o], oghost: null, opend: false, otyped: '', oflip: false, sel: o.id, hover: null,
    ocfg: { ...s.ocfg, [o.kind]: { ...s.ocfg[o.kind], swing: o.swing, hand: o.hand, sill: o.sill } },
  });
  exitSpaceTool();   // tek seferlik: kapı / pencere yerleşince komut biter (yerleşen seçili kalır)
}
function cancelOpenPending() { set({ opend: false }); refreshCursor(); }
/** Paneldeki seçimler onay bekleyen adayı canlı değiştirir. */
function setPending(p: Partial<SpaceOpening>) { const g = get().oghost; if (g) set({ oghost: { ...g, o: { ...g.o, ...p } } }); }
/** Yeni kapı / pencere ayarı (model seçilince DWG ölçüleri gelir). */
function setOpenCfg(kind: OpenKind, p: Partial<OCfg>) {
  const s = get(), cur = s.ocfg[kind], md = p.model && p.model !== cur.model ? openModel(p.model) : null;
  const next = { ...cur, ...p, ...(md ? { w: md.W, h: md.H } : {}) };
  set({ ocfg: { ...s.ocfg, [kind]: next }, ...(s.oghost && s.oghost.o.kind === kind ? { oghost: { ...s.oghost, o: { ...s.oghost.o, ...p, ...(md ? { w: md.W, h: md.H } : {}) } } } : {}) });
  refreshCursor();
}
/** Yerleşmiş kapı / pencereyi değiştirir (ölçü, model, kot, açılış). Sığmayan ölçü uygulanmaz. */
function patchOpen(id: string, p: Partial<SpaceOpening>): boolean {
  const s = get(), o = s.opens.find(x => x.id === id);
  if (!o) return false;
  const md = p.model && p.model !== o.model ? openModel(p.model) : null;
  const n: SpaceOpening = { ...o, ...p, ...(md && p.w === undefined ? { w: md.W, h: md.H } : {}) };
  n.w = Math.max(n.w, 2 * openModel(n.model).ov + 300); n.h = Math.max(n.h, openModel(n.model).ovT + 300); n.sill = Math.max(0, n.sill);
  const fr = framesOf(s, [n])[0];
  if (!fr || !openFits(s, fr)) return false;
  pushUndo();
  set({ opens: s.opens.map(x => (x.id === id ? { ...n, c: add(fr.A, mul(fr.d, fr.u)) } : x)) });
  return true;
}
/** Yan mesafeler (iç yüz boyunca): model dış kenarından duvarın (bölücülerle bölünmüş düz devamı dahil) ucuna ya da komşu boşluğun
 *  kenarına. side −1: A tarafı, +1: B tarafı. */
function openGaps(s: Pick<SpaceState, 'nodes' | 'walls' | 'opens'>, f: OFrame): { side: -1 | 1; from: number; to: number }[] {
  const g = { nodes: s.nodes, walls: s.walls }, ol = outlines(g), run = runOf(g, f.w), ids = new Set(run.map(r => r.id));
  let ui0 = Infinity, ui1 = -Infinity;
  for (const r of run) {
    const fi = innerFace(g, r, ol.get(r.id));
    if (!fi) continue;
    for (const p of [fi.p, fi.q]) { const u = dot(sub(p, f.A), f.d); ui0 = Math.min(ui0, u); ui1 = Math.max(ui1, u); }
  }
  if (!isFinite(ui0)) return [];
  const a = f.u - f.o.w / 2, b = f.u + f.o.w / 2;
  let lo = ui0, hi = ui1;
  for (const x of framesOf(s, s.opens.filter(y => y.id !== f.o.id))) {
    if (!ids.has(x.w.id)) continue;
    const xu = dot(sub(add(x.A, mul(x.d, x.u)), f.A), f.d), xa = xu - x.o.w / 2, xb = xu + x.o.w / 2;
    if (xb <= a + 0.5) lo = Math.max(lo, xb);
    if (xa >= b - 0.5) hi = Math.min(hi, xa);
  }
  return [{ side: -1, from: lo, to: a }, { side: 1, from: b, to: hi }];
}
function setOpenGap(id: string, side: -1 | 1, v: number) {
  const s = get(), o = s.opens.find(x => x.id === id), f = o && framesOf(s, [o])[0];
  if (!o || !f || !(v >= 0)) return;
  const gp = openGaps(s, f).find(x => x.side === side);
  if (!gp) return;
  const du = side < 0 ? v - (gp.to - gp.from) : (gp.to - gp.from) - v;
  patchOpen(id, { c: add(f.A, mul(f.d, f.u + du)) });
}

// ── Araç ──
/* TEK SEFERLİK KOMUT (Goker, 22 Ara 2026: "işlem yapıldıktan sonra komuttan çık — her seferinde araçta kalmasın"): duvar dizisi bitince (oda
   kapandı · Enter / sağ tık · başka duvarın ucuna bağlandı), kolon / kiriş yerleşince, kapı / pencere onaylanınca araç kendiliğinden kapanır;
   yenisi için raydaki düğmeye yeniden basılır. İstisna: Split bir KİPtir (bölücüler ve köşe kotları yalnız o açıkken görünür) — açık kalır.
   Malzeme fırçası da açık kalır (Materials). */
/** Mekân aracını başlatır (duvar / kolon / kiriş): çizim komutu ve taşımalar biter, görünüş plana (üstten) döner. */
export function startSpaceTool(t: Tool) {
  if (commandActive()) cancelCommand();
  if (get().move) cancelMove();
  if (get().grab) cancelGrab();
  if (get().tool) exitSpaceTool();
  (document.activeElement as HTMLElement | null)?.blur?.();
  set({ tool: t, sel: null, hover: null, dyn: DYN0, cursor: null, chain: null, ghost: null, bghost: null, sghost: null, styped: '', sflip: false,
    oghost: null, opend: false, otyped: '', oflip: false, trun: RUN0, tpts: [], lrun: TILE0 });
  if (t === 'tile') return;   // görünüş değişmez: noktalar sahnede tıklanır
  if (t === 'top' && get().tcfg.mode === 'run') return;   // dolap gösterilir: görünüş değişmez
  if (t !== 'split' && t !== 'top' && !isOpenTool(t)) ensureLayers(t !== 'wall');
  // Plan görünüşü: üstten (ekranın yukarısı = dünya −Z), ortografik — Scene.CameraController geçişi yumuşak yapar.
  // Kapı / pencere perspektifte de yerleşir / kayar (imleç duvar yüzünden okunur) — plana zorlanmaz.
  if (!isOpenTool(t)) (window as unknown as { __snapView?: (d: THREE.Vector3, u: THREE.Vector3) => void }).__snapView?.(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1));
}
export function exitSpaceTool() {
  finishChain();
  set({ tool: null, cursor: null, dyn: DYN0, ghost: null, bghost: null, sghost: null, styped: '', sflip: false, oghost: null, opend: false, otyped: '', oflip: false, trun: RUN0, tpts: [], lrun: TILE0 });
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
  if (s.tool === 'beam') { placeBeam(); return; }
  if (s.tool === 'column') { placeColumn(); return; }
  if (s.tool === 'split') { placeSplit(); return; }
  if (isOpenTool(s.tool)) { placeOpen(); return; }
  if (s.tool === 'top') { addTopPoint(p); return; }
  if (s.tool !== 'wall') return;
  ensureLayers();
  const nodes = { ...s.nodes }, walls = [...s.walls], ch = s.chain;
  // İç yüz çiziminde noktalar düğümlere doğrudan bağlanmaz (düğümler eksende). Tek istisna serbest duvar ucu (snap.join): yeni duvar o
  // uçla birleşir — iç taraf o duvardan alınır (iç yüz çizgisi kesintisiz devam eder), ortak düğüm eksenlerin kesişimine oturur.
  const jn = snap?.join && nodes[snap.join.node] && degreeOf(walls, snap.join.node) === 1 ? snap.join : null;
  if (!ch) {
    pushUndo();
    const id = uid('n');
    nodes[id] = { ...p };
    const jw = jn ? walls.find(w => w.id === jn.wall) : null;
    // Gidiş yönü (duvarın öteki ucu → bu uç) boyunca iç yüz soldaysa eksen sağa kayar (d < 0).
    const side = jw ? innerSide({ nodes, walls }, jw) * (jw.b === jn!.node ? 1 : -1) : 1;
    set({ nodes, walls, chain: { pts: [{ ...p }], ids: [id], own: [true], d: -side * s.cfg.t / 2, ...(jw ? { joinA: jn!, lock: true } : {}) }, dyn: DYN0, sel: null });
    return;
  }
  const last = ch.pts[ch.pts.length - 1], lastId = ch.ids[ch.ids.length - 1];
  if (dist(p, last) < 1) return;
  if (ch.pts.length >= 3 && dist(p, ch.pts[0]) < 0.5) {
    pushUndo();
    walls.push(newWall(lastId, ch.ids[0], s.cfg));
    const d = chainD(s.nodes, ch, ch.pts, s.cfg.t);
    placeChain(nodes, { ...ch, d }, true);
    set({ nodes, walls: markInner(walls, ch.ids, d), chain: null, dyn: DYN0 });
    exitSpaceTool();   // oda kapandı: duvar komutu biter
    return;
  }
  pushUndo();
  const id = uid('n');
  nodes[id] = { ...p };
  walls.push(newWall(lastId, id, s.cfg));
  const pts = [...ch.pts, { ...p }];
  const next: Chain = { ...ch, pts, ids: [...ch.ids, id], own: [...ch.own, true], d: chainD(s.nodes, ch, pts, s.cfg.t) };
  placeChain(nodes, next, false);
  const marked = markInner(walls, next.ids, next.d);
  joinChain(nodes, marked, next);
  // Bitiş başka bir duvarın serbest ucunda: onunla birleşir ve dizi biter.
  if (jn && !next.ids.includes(jn.node) && mergeEnds(nodes, marked, jn.node, id)) { set({ nodes, walls: marked, chain: null, dyn: DYN0 }); exitSpaceTool(); return; }
  set({ nodes, walls: marked, chain: next, dyn: DYN0 });
}
/** Dizi bir duvar ucundan başladıysa ilk parça çizilince (ya da önizlemede) o uçla birleşir: dizinin ilk düğümü o duvarın düğümü olur. */
function joinChain(nodes: Record<string, P2>, walls: SpaceWall[], ch: Chain) {
  const j = ch.joinA;
  if (!j || ch.ids.length < 2 || ch.ids[0] === j.node || !ch.own[0] || !nodes[j.node]) return;
  if (mergeEnds(nodes, walls, j.node, ch.ids[0])) { ch.ids = [j.node, ...ch.ids.slice(1)]; ch.own = [false, ...ch.own.slice(1)]; }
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
    placeChain(nodes, { ...ch, d: chainD(s.nodes, ch, ch.pts, s.cfg.t) }, true);
  } else {
    const nid = '__tmpn', pts = [...ch.pts, p];
    nodes[nid] = { ...p };
    walls.push({ id: tid, a: lastId, b: nid, t: s.cfg.t, h: s.cfg.h });
    const tmp: Chain = { ...ch, pts, ids: [...ch.ids, nid], own: [...ch.own, true], d: chainD(s.nodes, ch, pts, s.cfg.t) };
    placeChain(nodes, tmp, false);
    joinChain(nodes, walls, tmp);   // önizlemede de birleşik görünür (gönyeli köşe)
    const jn = s.cursor.snap?.join;
    if (jn && !tmp.ids.includes(jn.node)) mergeEnds(nodes, walls, jn.node, nid);
  }
  return { g: { nodes, walls }, temp: tid };
}

// ── Düğüm taşıma (tutamak) ──
let gripDown: { x: number; y: number } | null = null;
/** Tık sayılan oynama (px): parmak fareden çok titrer. */
const slop = () => (useTouch.getState().on ? 10 : 5);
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
/** Uzunluk = İÇ YÜZ uzunluğu (mekânın net ölçüsü); eksen boyu köşe farkı korunarak buna göre ayarlanır. */
export function setWallLength(id: string, L: number) {
  const s = get(), w = s.walls.find(x => x.id === id);
  if (!w || !(L > 1)) return;
  const g = { nodes: s.nodes, walls: s.walls }, f0 = innerFace(g, w, outlines(g).get(w.id));
  const { fixed, free } = freeEnd(s, w), f = s.nodes[fixed], d = unit(sub(s.nodes[free], f));
  // Köşe gönyeleri uç taşındıkça değişir (bağlı duvar eğilir) → iç yüz tam L olana dek birkaç adımda düzeltilir.
  let Lx = f0 ? L + (dist(s.nodes[free], f) - f0.L) : L, nodes = s.nodes;
  for (let i = 0; i < 6 && Lx > 1; i++) {
    nodes = { ...s.nodes, [free]: add(f, mul(d, Lx)) };
    const g2 = { nodes, walls: s.walls }, fi = innerFace(g2, w, outlines(g2).get(w.id));
    if (!fi || Math.abs(fi.L - L) < 0.05) break;
    Lx += L - fi.L;
  }
  if (!(Lx > 1)) return;
  pushUndo();
  set({ nodes });
}
/** Duvarın iç yüz uzunluğu (yoksa eksen boyu). */
function wallLength(g: Graph, w: SpaceWall): number {
  const f = innerFace(g, w, outlines(g).get(w.id));
  return f ? f.L : g.nodes[w.a] && g.nodes[w.b] ? dist(g.nodes[w.a], g.nodes[w.b]) : 0;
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
  // Yükseklik yazılınca duvar düzleşir (iki uç aynı kot); eğim köşe kotlarından verilir (setNodeHeight).
  set({ walls: s.walls.map(w => (w.id === id ? (p.h !== undefined ? normH({ ...w, ...p, ha: p.h, hb: p.h }) : { ...w, ...p }) : w)) });
}
/** Düğümdeki duvar uçlarının üst kotu (köşe / bölücü yüksekliği); uçlar farklıysa en büyüğü. */
const nodeH = (walls: SpaceWall[], id: string) => Math.max(0, ...walls.flatMap(w => [...(w.a === id ? [endH(w, 'a')] : []), ...(w.b === id ? [endH(w, 'b')] : [])]));
/** Köşe / bölücü kotu (Goker, 17 Aralık 2026 — "bölücüden itibaren duvarları köşelerinden yukarıya aşağıya ölçülü eğimli yapabileyim"): düğümdeki
 *  BÜTÜN duvar uçları aynı kota gelir (köşe kesintisiz kalır); öteki uçlar yerinde durur → duvarın üstü o uca doğru eğilir. */
function setNodeHeight(id: string, v: number) {
  const s = get(), h = clamp(Math.round(v), 100, 20000);
  if (!s.walls.some(w => (w.a === id && Math.abs(endH(w, 'a') - h) > 0.05) || (w.b === id && Math.abs(endH(w, 'b') - h) > 0.05))) return;
  pushUndo();
  set({ walls: s.walls.map(w => (w.a === id || w.b === id ? normH({ ...w, ha: w.a === id ? h : endH(w, 'a'), hb: w.b === id ? h : endH(w, 'b') }) : w)) });
}
/** Bölücü = iki duvarın düz devam ettiği, başka duvar bağlanmayan düğüm. */
function dividerOf(s: Pick<SpaceState, 'nodes' | 'walls'>, id: string): [SpaceWall, SpaceWall] | null {
  const ws = s.walls.filter(w => w.a === id || w.b === id);
  if (ws.length !== 2) return null;
  const n = s.nodes[id], p = s.nodes[ws[0].a === id ? ws[0].b : ws[0].a], q = s.nodes[ws[1].a === id ? ws[1].b : ws[1].a];
  if (!n || !p || !q || dist(n, p) < 1 || dist(n, q) < 1) return null;
  const d1 = unit(sub(n, p)), d2 = unit(sub(q, n));
  return Math.abs(cross(d1, d2)) < 0.005 && dot(d1, d2) > 0 && ws[0].t === ws[1].t ? [ws[0], ws[1]] : null;
}
const stepKey = (f: SketchFeature) => JSON.stringify([f.op, f.depth, f.n, f.inset, f.shapes], (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v));
/** Bölücüyü kaldırır: iki parça tek duvar olur (uç kotları korunur, aradaki kırılma düzleşir). */
function removeDivider(id: string) {
  const s = get(), dv = dividerOf(s, id);
  if (!dv) return;
  const [w1, w2] = dv, e1 = w1.a === id ? 'b' : 'a', e2 = w2.a === id ? 'b' : 'a';
  pushUndo();
  // w1 yönünü korur: öteki ucu yerinde, bölücüdeki ucu w2'nin uzak ucuna gider.
  const merged = normH({ ...w1, ...(e1 === 'a' ? { b: w2[e2], ha: endH(w1, 'a'), hb: endH(w2, e2) } : { a: w2[e2], ha: endH(w2, e2), hb: endH(w1, 'b') }) });
  let walls = s.walls.filter(w => w.id !== w2.id).map(w => (w.id === w1.id ? merged : w));
  if (w1.sk?.length || w2.sk?.length) {
    const to = wallRest({ nodes: s.nodes, walls }, w1.id), g = { nodes: s.nodes, walls: s.walls };
    const sk = to ? [w1, w2].flatMap(w => { const from = wallRest(g, w.id); return from && w.sk ? carrySteps(w.sk, from, to, () => uid('sk'), true) : []; })
      .filter((f, i, all) => all.findIndex(x => stepKey(x) === stepKey(f)) === i) : [];   // bölücünün ikiye bıraktığı aynı çizim yeniden tek adım olur
    walls = walls.map(w => (w.id === w1.id ? { ...w, sk: sk.length ? sk : undefined } : w));
  }
  set({ walls, nodes: prune(s.nodes, walls), sel: s.sel === w2.id ? w1.id : s.sel });
}
/** Bölücü aracı (Goker, 17 Aralık 2026 — "duvara bir ölçü girerek bölücü atabileyim; bölücü yalnız bölücü modunda görünsün"): imlecin altındaki
 *  duvarda bölme yeri. Mesafe İÇ YÜZDEN, imlece yakın uçtan ölçülür (Tab: öteki uç), 10 mm adımla (Shift: 1 mm); orta noktaya yakalanır;
 *  yazılan değer mesafeyi sabitler. İmleç var olan bir bölücünün üstündeyse tık onu kaldırır. */
function splitCursor(raw: P2, tol: number, shift: boolean) {
  const s = get(), g = { nodes: s.nodes, walls: s.walls }, ol = outlines(g), typed = parseTyped(s.styped);
  let w: SpaceWall | null = null, bd = tol * 1.5;
  for (const x of s.walls) { const P = ol.get(x.id)?.poly; if (!P) continue; const d = pointPolyDist(raw, P); if (d < bd) { bd = d; w = x; } }
  if (!w && typed !== null && s.sghost) w = s.walls.find(x => x.id === s.sghost!.wall) ?? null;   // değer yazılıyken duvar elde kalır
  const f = w ? innerFace(g, w, ol.get(w.id)) : null, A = w ? s.nodes[w.a] : null, B = w ? s.nodes[w.b] : null;
  if (!w || !f || !A || !B || f.L < 20) { if (s.sghost) set({ sghost: null }); return; }
  const dir = unit(sub(B, A)), t = clamp(dot(sub(raw, f.p), dir), 0, f.L);
  // Var olan bölücü: imleç duvarın bölücü ucuna yakınsa (ve değer yazılmıyorsa) kaldırma durumu.
  if (typed === null) for (const id of [w.a, w.b]) {
    const n = s.nodes[id];
    if (dividerOf(s, id) && Math.abs(dot(sub(raw, n), dir)) < tol) {
      const fp = id === w.a ? f.p : f.q;
      set({ sghost: { wall: w.id, at: n, fp, pa: f.p, pb: f.q, from: id === w.a ? 'a' : 'b', d: 0, L: f.L, ok: true, rm: id } });
      return;
    }
  }
  const from: 'a' | 'b' = (t <= f.L / 2) !== s.sflip ? 'a' : 'b', step = shift ? 1 : 10;
  let d = typed ?? Math.round((from === 'a' ? t : f.L - t) / step) * step;
  if (typed === null && Math.abs(t - f.L / 2) < tol) d = f.L / 2;
  let ok = d >= 10 && d <= f.L - 10;
  d = clamp(d, 0, f.L);
  const fp = add(f.p, mul(dir, from === 'a' ? d : f.L - d)), at = add(A, mul(dir, dot(sub(fp, A), dir)));
  // Kapı / pencerenin içinden bölünmez (boşluk iki parçaya düşmesin).
  const ua = dot(sub(at, A), dir);
  if (framesOf(s).some(x => x.w.id === w!.id && Math.abs(ua - x.u) < x.o.w / 2 + 1)) ok = false;
  set({ sghost: { wall: w.id, at, fp, pa: f.p, pb: f.q, from, d, L: f.L, ok: ok && dist(at, A) > 5 && dist(at, B) > 5, rm: null } });
}
function placeSplit() {
  const s = get(), g = s.sghost;
  if (s.tool !== 'split' || !g || !g.ok) return;
  if (g.rm) { removeDivider(g.rm); set({ sghost: null, styped: '' }); return; }
  pushUndo();
  const nodes = { ...s.nodes }, walls = [...s.walls];
  splitWall(nodes, walls, g.wall, g.at);
  set({ nodes, walls, sghost: null, styped: '', sflip: false });
}
export function deleteWall(id: string) {
  const s = get();
  if (!s.walls.some(w => w.id === id)) return;
  pushUndo();
  const walls = s.walls.filter(w => w.id !== id), nodes = prune(s.nodes, walls);
  // Duvarla birlikte üstündeki kapı / pencereler de gider (başka duvarın eksenine düşen kalır).
  const alive = new Set(framesOf({ nodes, walls, opens: s.opens }).map(f => f.o.id));
  set({ walls, nodes, opens: s.opens.filter(o => alive.has(o.id)), sel: s.sel === id ? null : s.sel, hover: null });
}
/** Seçili nesneyi siler (duvar / kolon / kiriş). */
export function deleteItem(id: string) {
  const s = get(), k = kindOf(s, id);
  if (k === 'wall') { deleteWall(id); return; }
  if (!k) return;
  pushUndo();
  if (k === 'tile') { set({ tiles: s.tiles.filter(t => t.id !== id), sel: s.sel === id ? null : s.sel, hover: null }); return; }
  if (k === 'sink') { set({ tops: s.tops.map(t => (t.sinks?.some(x => x.id === id) ? { ...t, sinks: t.sinks.filter(x => x.id !== id) } : t)), sel: s.sel === id ? null : s.sel, hover: null }); return; }
  if (k === 'top') { set({ tops: s.tops.filter(t => t.id !== id), sel: s.sel === id ? null : s.sel, hover: null }); return; }
  if (k === 'door' || k === 'window') { set({ opens: s.opens.filter(o => o.id !== id), sel: s.sel === id ? null : s.sel, hover: null }); return; }
  set({ cols: s.cols.filter(c => c.id !== id), beams: s.beams.filter(b => b.id !== id), sel: s.sel === id ? null : s.sel, hover: null });
}
export const selectWall = (id: string | null) => set({ sel: id, hover: null });

// ── Kolon ──
type SnapLine = { p: P2; q: P2; center?: boolean };
/** Yaslanma çizgileri: duvar / kolon konturlarının kenarları (yüzler, uç kesitleri) + duvar eksenleri (kolon ekseni ortalanır). */
function snapLines(s: SpaceState, exId: string | null): SnapLine[] {
  const ms = massesOf({ nodes: s.nodes, walls: s.walls }, s.cols.filter(c => c.id !== exId), []), out: SnapLine[] = [];
  for (const m of ms) for (let i = 0; i < m.poly.length; i++) out.push({ p: m.poly[i], q: m.poly[(i + 1) % m.poly.length] });
  for (const w of s.walls) if (s.nodes[w.a] && s.nodes[w.b]) out.push({ p: s.nodes[w.a], q: s.nodes[w.b], center: true });
  return out;
}
/** Kutuyu u ekseni boyunca en yakın paralel çizgiye YÜZÜNDEN (eksen çizgisine ortasından) yaslar; çizgi kutunun yanında olmalı. */
function axisSnap(c: P2, u: P2, hu: number, v: P2, hv: number, lines: SnapLine[], tol: number): { shift: number; line: SnapLine } | null {
  const cu = dot(c, u), cv = dot(c, v);
  let best: { shift: number; line: SnapLine } | null = null;
  for (const l of lines) {
    if (dist(l.p, l.q) < 1 || Math.abs(dot(unit(sub(l.q, l.p)), u)) > 0.02) continue;
    const k = dot(l.p, u), a = dot(l.p, v), b = dot(l.q, v);
    if (Math.max(a, b) < cv - hv - tol || Math.min(a, b) > cv + hv + tol) continue;
    const opts = l.center ? [k - cu] : [k - (cu - hu), k - (cu + hu)];
    for (const sh of opts) if (Math.abs(sh) <= tol && (!best || Math.abs(sh) < Math.abs(best.shift) - 1e-6)) best = { shift: sh, line: l };
  }
  return best;
}
/** İmleçteki kolon: duvara yakınsa duvarın yönüne döner ve dik yönde beş konumdan imlece en yakınına oturur — duvarın iki yüzüne dışarıdan
 *  yaslı, dış yüzle aynı hizada içe gömülü (iki yan) ya da duvar eksenine ortalı. Duvar boyunca köşelere, duvar uçlarına ve öteki kolonlara
 *  yüzünden yaslanır. Uzakta ya da Shift basılıyken serbesttir (yine de yakın yüzlere yaslanır). */
function columnAt(raw: P2, tol: number, free: boolean, cfg: { w: number; d: number; h: number; rot: number }, exId: string | null, keep?: number): { c: P2; rot: number; guides: [P2, P2][] } {
  const s = get(), lines = snapLines(s, exId), guides: [P2, P2][] = [];
  let best: { w: SpaceWall; a: P2; d: P2; n: P2; t: number; sd: number } | null = null, bs = Infinity;
  if (!free) for (const w of s.walls) {
    const a = s.nodes[w.a], b = s.nodes[w.b];
    if (!a || !b || dist(a, b) < 1) continue;
    const d = unit(sub(b, a)), n = leftN(d), L = dist(a, b), t = dot(sub(raw, a), d), sd = dot(sub(raw, a), n);
    if (t < -tol || t > L + tol || Math.abs(sd) > w.t / 2 + Math.max(cfg.w, cfg.d) + tol) continue;
    const score = Math.max(0, Math.abs(sd) - w.t / 2);
    if (score < bs) { bs = score; best = { w, a, d, n, t, sd }; }
  }
  // Fareyle konum 10 mm adımla (mimari cm hassasiyeti); kesin mesafe sonra ölçü okuna yazılarak verilir.
  const r10 = (v: number) => Math.round(v / 10) * 10;
  let rot = cfg.rot, c = v2(r10(raw.x), r10(raw.y));
  if (best) {
    const { w, a, d, n, t, sd } = best;
    // Yeni kolonda ek dönüş (0 / 90) duvara göredir; taşınan kolon duvarın iki yönünden kendi yönüne yakın olanı alır (en / derinlik yer değiştirmez).
    const wa = normDeg(Math.atan2(d.y, d.x) / RAD) % 180, near = (x: number) => { const k = Math.abs(normDeg(x - (keep ?? 0)) % 180); return Math.min(k, 180 - k); };
    rot = keep === undefined ? normDeg(wa + cfg.rot) % 180 : (near(wa) <= near(wa + 90) ? wa : (wa + 90) % 180);
    const en = halfAlong(rot, cfg.w, cfg.d, n), ed = halfAlong(rot, cfg.w, cfg.d, d), ht = w.t / 2;
    const perps = [ht + en, -(ht + en), ...(en > ht ? [0, ht - en, en - ht] : [ht - en, en - ht])];
    const perp = perps.reduce((p, q) => (Math.abs(q - sd) < Math.abs(p - sd) ? q : p));
    c = add(add(a, mul(d, r10(t))), mul(n, perp));
    const sn = axisSnap(c, d, ed, n, en, lines, tol * 1.4);
    if (sn) { c = add(c, mul(d, sn.shift)); guides.push([sn.line.p, sn.line.q]); }
    // Yaslandığı duvar yüzü de kılavuz olarak görünsün.
    const o = outlines({ nodes: s.nodes, walls: s.walls }).get(w.id);
    if (o && Math.abs(perp) > 1e-6) { const e = o.edges[perp > 0 ? 1 : 0]; if (e) guides.push(e); }
  } else {
    const { ux, uy } = colAxes(rot);
    for (const [u, v, hu, hv] of [[ux, uy, cfg.w / 2, cfg.d / 2], [uy, ux, cfg.d / 2, cfg.w / 2]] as [P2, P2, number, number][]) {
      const sn = axisSnap(c, u, hu, v, hv, lines, tol);
      if (sn) { c = add(c, mul(u, sn.shift)); guides.push([sn.line.p, sn.line.q]); }
    }
  }
  return { c, rot, guides };
}
function colCursor(raw: P2, tol: number, shift: boolean) {
  const s = get();
  if (s.grab?.kind === 'col') {
    // Taşırken kolonun kendi yönü korunur; duvara yaklaşınca yeniden yaslanır (duvar yönüne döner).
    const o = s.grab.orig, r = columnAt(raw, tol, shift, { w: o.w, d: o.d, h: o.h, rot: o.rot }, o.id, o.rot);
    set({ cols: s.cols.map(c => (c.id === o.id ? { ...c, c: r.c, rot: r.rot } : c)), ghost: { col: { ...o, c: r.c, rot: r.rot }, guides: r.guides } });
    return;
  }
  const r = columnAt(raw, tol, shift, s.ccfg, null);
  set({ ghost: { col: { id: '__ghost', c: r.c, w: s.ccfg.w, d: s.ccfg.d, h: s.ccfg.h, rot: r.rot }, guides: r.guides } });
}
function placeColumn() {
  const s = get(), g = s.ghost;
  if (s.tool !== 'column' || !g) return;
  pushUndo();
  ensureLayers(true);
  const col: SpaceColumn = { ...g.col, id: uid('c') };
  set({ cols: [...s.cols, col], sel: col.id, hover: null });
  exitSpaceTool();   // tek seferlik: kolon yerleşti, komut biter (kolon seçili kalır)
}
export function patchColumn(id: string, p: Partial<Omit<SpaceColumn, 'id'>>) {
  const s = get();
  if (!s.cols.some(c => c.id === id)) return;
  pushUndo();
  set({ cols: s.cols.map(c => (c.id === id ? { ...c, ...p } : c)) });
}
/** Kolon / kiriş ölçü değişimi: duvara (ya da başka bir kütleye) en yakın / yaslı yüz yerinde kalır, karşı yüz uzar. */
function anchoredResize(c: SpaceColumn, axis: 'w' | 'd', v: number): P2 {
  const s = get(), { ux, uy } = colAxes(c.rot), u = axis === 'w' ? ux : uy, half = (axis === 'w' ? c.w : c.d) / 2;
  const ms = massesOf({ nodes: s.nodes, walls: s.walls }, s.cols.filter(x => x.id !== c.id), []);
  const gap = (dir: P2) => { const o = add(c.c, mul(dir, half)); return ms.some(m => inMass(m, add(o, mul(dir, 0.5)))) ? 0 : rayHit(o, dir, ms) ?? Infinity; };
  const gp = gap(u), gn = gap(mul(u, -1));
  if (gp === Infinity && gn === Infinity) return c.c;
  const dv = (v - half * 2) / 2;
  return gp <= gn ? sub(c.c, mul(u, dv)) : add(c.c, mul(u, dv));   // + yüz sabit → merkez −u'ya kayar
}
export function setColumnSize(id: string, axis: 'w' | 'd', v: number) {
  const c = get().cols.find(x => x.id === id);
  if (!c || !(v > 1)) return;
  patchColumn(id, { [axis]: v, c: anchoredResize(c, axis, v) });
}

// ── Kiriş ──
/** İmleçteki kiriş (Goker, 17 Aralık 2026 — "kiriş de kolon gibi nereye yerleşecekse uzunluğunu otomatik algılasın, tıklanınca yerleşsin";
 *  "duvarlara tıklamadan, farenin durduğu yere göre hesaplansın"). Fare nerede durursa kiriş orada, açıklığı kendiliğinden bulur:
 *  - ODA İÇİ: kiriş kotuna uzanan desteklere (duvar / kolon / öteki kiriş) iki yana ışın atılır; yön adayları duvar / kolon / kiriş yönleri
 *    ve X / Y. Öncelik: iki ucu desteğe değen > tek ucu değen; sonra kolona oturan uç sayısı; sonra en kısa açıklık (R: ona dik olan,
 *    taşırken kendi yönüne en yakın olan). Bir yanda destek yoksa en yakın duvar yüzünün DOĞRULTUSUNA (izdüşüm) kadar uzanır; o da
 *    yoksa imlece kadar (konsol); hiç destek yoksa imlece ortalı. Uçlar desteğin yüzünde biter. Yanal: kirişe paralel duvar / kolon yüzü
 *    kiriş genişliği kadar yakınsa kiriş o yüze dayanır (sağ / sol duvar mıknatısı); yoksa kolon / duvar eksenine ortalanır (Shift serbest).
 *  - DUVARIN ÜSTÜ: kiriş duvara geçmez — duvarın iç (oda) yüzüne yaslanır, duvar yönünde uzanır; boyu oda içindeki gibi bulunur. */
function beamAt(raw: P2, tol: number, free: boolean, cfg: { w: number; d: number; top: number; rot: number }, exId: string | null, keepAng?: number, exact = false):
  { a: P2; b: P2; guides: [P2, P2][] } | null {
  const s = get(), zb = cfg.top - cfg.d, half = cfg.w / 2, MIN = 300;
  if (!exact) raw = v2(Math.round(raw.x / 10) * 10, Math.round(raw.y / 10) * 10);   // 10 mm adım (kolon gibi)
  const all = massesOf({ nodes: s.nodes, walls: s.walls }, s.cols, s.beams.filter(b => b.id !== exId)).filter(m => m.z1 > zb + 1 && m.z0 < cfg.top - 1);
  if (all.some(m => m.kind !== 'wall' && inMass(m, raw))) return null;   // imleç bir kolonun / kirişin üstünde
  /** İki yana açıklık (kenarlardan ve eksenden ışın; ilk değilen yüz) + o uçtaki destek kolon mu. */
  const spanAt = (p: P2, u: P2, sup: Mass[]) => {
    const n = leftN(u);
    let tp = Infinity, tn = Infinity, cp = false, cn = false;
    for (const k of [-0.98, 0, 0.98]) {
      const o = add(p, mul(n, k * half));
      if (sup.some(m => inMass(m, o))) continue;
      for (const [dir, fwd] of [[u, true], [mul(u, -1), false]] as [P2, boolean][]) {
        const t = rayHit(o, dir, sup);
        if (t === null) continue;
        const col = sup.some(m => m.kind === 'col' && inMass(m, add(o, mul(dir, t + 1))));
        if (fwd) { if (t < tp) { tp = t; cp = col; } } else if (t < tn) { tn = t; cn = col; }
      }
    }
    return { tp, tn, cols: (cp ? 1 : 0) + (cn ? 1 : 0) };
  };

  // ── Duvarın üstü: kiriş duvarın İÇ yüzüne yaslanır (Goker: "kirişi her zaman duvarın içine doğru snaple, duvara geçmesin") ──
  // İç taraf: duvarların ağırlık merkezinin bulunduğu yan (tek duvarda imlecin bulunduğu yan). Kiriş o yüzün önünde, duvar yönünde
  // uzanır; boyunu oda içindeki gibi destekler (dik duvarların iç yüzü, kolon, kiriş) ya da izdüşüm belirler.
  const onWall = all.find(m => m.kind === 'wall' && inMass(m, raw));
  if (onWall && !exact) {
    const w = s.walls.find(x => x.id === onWall.id), A = w && s.nodes[w.a], B = w && s.nodes[w.b];
    if (!w || !A || !B || dist(A, B) < 1) return null;
    const u = unit(sub(B, A)), n = leftN(u), ps = Object.values(s.nodes);
    const c = mul(ps.reduce((a, p) => add(a, p), v2(0, 0)), 1 / Math.max(ps.length, 1));
    let side = Math.sign(dot(sub(c, A), n));
    if (Math.abs(dot(sub(c, A), n)) < 1) side = Math.sign(dot(sub(raw, A), n)) || 1;
    const q = add(add(A, mul(u, dot(sub(raw, A), u))), mul(n, side * (w.t / 2 + half)));
    const r = beamAt(q, tol, true, cfg, exId, Math.atan2(u.y, u.x) / RAD, true);
    const o = outlines({ nodes: s.nodes, walls: s.walls }).get(w.id), face = o?.edges[side > 0 ? 1 : 0];
    if (r && face) r.guides.push(face);
    return r;
  }

  // ── Oda içi ──
  const angs: number[] = [];
  const addA = (a: number) => { const v = normDeg(a) % 180; if (!angs.some(x => Math.abs(x - v) < 0.05 || Math.abs(x - v) > 179.95)) angs.push(v); };
  addA(0); addA(90);
  for (const w of s.walls) { const a = s.nodes[w.a], b = s.nodes[w.b]; if (a && b && dist(a, b) > 1) { const g = Math.atan2(b.y - a.y, b.x - a.x) / RAD; addA(g); addA(g + 90); } }
  for (const c of s.cols) { addA(c.rot); addA(c.rot + 90); }
  for (const b of s.beams) if (b.id !== exId && dist(b.a, b.b) > 1) { const g = Math.atan2(b.b.y - b.a.y, b.b.x - b.a.x) / RAD; addA(g); addA(g + 90); }
  const gap = (x: number, y: number) => { const k = Math.abs(normDeg(x - y) % 180); return Math.min(k, 180 - k); };
  // Karşıda duvar yoksa (Goker: "en mantıklı duvarın izdüşümünü al"): o yöne bakan duvar yüzlerinin SONSUZ doğrultuları — kirişe dik
  // duran yüzlerden ileride ilk kesileni. Kiriş oraya dek uzanır (L oda, girintili oda, kısa duvar karşısı).
  const faces: [P2, P2][] = [];
  for (const o of outlines({ nodes: s.nodes, walls: s.walls }).values()) for (const e of o.edges) if (dist(e[0], e[1]) > 1) faces.push(e);
  const proj = (p: P2, dir: P2): number => {
    let best = Infinity;
    for (const [a, b] of faces) {
      const e = sub(b, a);
      if (Math.abs(dot(unit(e), dir)) > 0.05) continue;   // yüz kirişe dik değil
      const c = cross(dir, e);
      if (Math.abs(c) < 1e-9) continue;
      const t = cross(sub(a, p), e) / c;
      if (t > 1 && t < best) best = t;
    }
    return best;
  };
  type Span = { tp: number; tn: number; cols: number; real: number; reach: number };
  /** Gerçek değmeler (destek) + yoksa izdüşüm; real = gerçek destekli uç sayısı, reach = boyu belli uç sayısı. */
  const full = (p: P2, u: P2): Span => {
    const r = spanAt(p, u, all), real = (isFinite(r.tp) ? 1 : 0) + (isFinite(r.tn) ? 1 : 0);
    const tp = isFinite(r.tp) ? r.tp : proj(p, u), tn = isFinite(r.tn) ? r.tn : proj(p, mul(u, -1));
    return { tp, tn, cols: r.cols, real, reach: (isFinite(tp) ? 1 : 0) + (isFinite(tn) ? 1 : 0) };
  };
  const span = (c: { tp: number; tn: number }) => (isFinite(c.tp) ? c.tp : 0) + (isFinite(c.tn) ? c.tn : 0);
  const cands = angs.map(a => ({ a, ...full(raw, dirOf(a * RAD)) })).filter(c => c.reach > 0);
  // Hiç destek / duvar doğrultusu yoksa: imlece ortalı, varsayılan boyda (X; R ile Y).
  if (!cands.length) {
    const u = dirOf((keepAng ?? (cfg.rot ? 90 : 0)) * RAD);
    return { a: sub(raw, mul(u, 1500)), b: add(raw, mul(u, 1500)), guides: [] };
  }
  // Öncelik: boyu iki ucundan belli > tek ucu; gerçek destekli uç sayısı; kolona oturan uç sayısı; en kısa açıklık.
  const rank = (p: Span, q: Span) => q.reach - p.reach || q.real - p.real || q.cols - p.cols || span(p) - span(q);
  cands.sort(rank);
  let pick = cands[0];
  if (keepAng !== undefined) pick = [...cands].sort((p, q) => gap(p.a, keepAng) - gap(q.a, keepAng) || rank(p, q))[0];
  else if (cfg.rot) pick = cands.find(c => gap(c.a, cands[0].a + 90) < 0.1) ?? cands[0];
  const u = dirOf(pick.a * RAD), n = leftN(u), guides: [P2, P2][] = [];
  let p = raw, sp: Span = pick;
  if (!free) {
    const cu = dot(raw, u), cn = dot(raw, n);
    const lo = cu - (isFinite(pick.tn) ? pick.tn : 1000), hi = cu + (isFinite(pick.tp) ? pick.tp : 1000);
    // 1) Yan duvara yaslanma (mıknatıs): kirişe paralel duvar / kolon yüzü yakınsa (kiriş genişliği kadar) kiriş o yüze dayanır.
    const reachN = Math.max(cfg.w * 1.2, tol * 4);
    let best: { q: P2; sp: Span; d: number; e: [P2, P2] } | null = null;
    const par: [P2, P2][] = [...faces];
    for (const c of s.cols) { const P = colPoly(c); P.forEach((x, k) => par.push([x, P[(k + 1) % 4]])); }
    for (const e of par) {
      const d = unit(sub(e[1], e[0]));
      if (Math.abs(cross(d, u)) > 0.02) continue;   // kirişe paralel değil
      const a = dot(e[0], u), b = dot(e[1], u);
      if (Math.max(a, b) < lo + 1 || Math.min(a, b) > hi - 1) continue;   // kirişin boyunca değil
      const k = dot(e[0], n);
      for (const target of [k - half, k + half]) {
        const sh = target - cn;
        if (Math.abs(sh) > reachN || (best && Math.abs(sh) >= best.d)) continue;
        const q = add(raw, mul(n, sh));
        if (all.some(m => inMass(m, q))) continue;   // yüzün öteki (duvar içi) tarafı değil
        const sq = full(q, u);
        if (sq.reach < pick.reach) continue;
        best = { q, sp: sq, d: Math.abs(sh), e };
      }
    }
    if (best) { p = best.q; sp = best.sp; guides.push(best.e); }
    else {
      // 2) Kolon / duvar eksenine ortalama, kiriş yüzlerine yaslanma.
      const lines = snapLines(s, null);
      for (const c of s.cols) { const { ux, uy } = colAxes(c.rot); lines.push({ p: sub(c.c, mul(ux, c.w / 2)), q: add(c.c, mul(ux, c.w / 2)), center: true }, { p: sub(c.c, mul(uy, c.d / 2)), q: add(c.c, mul(uy, c.d / 2)), center: true }); }
      for (const b of s.beams) if (b.id !== exId) { const P = beamPoly(b); P.forEach((x, k) => lines.push({ p: x, q: P[(k + 1) % 4] })); lines.push({ p: b.a, q: b.b, center: true }); }
      const sn = axisSnap(raw, n, half, u, Math.min(Math.max(hi - cu, cu - lo, MIN), 20000), lines, tol * 1.4);
      if (sn) {
        const q = add(raw, mul(n, sn.shift)), sq = full(q, u);
        if (sq.reach >= pick.reach) { p = q; sp = sq; guides.push([sn.line.p, sn.line.q]); }
      }
    }
  }
  // Boyu belirsiz kalan yan (ne destek ne duvar doğrultusu): imlece kadar, en az MIN boy.
  let { tp, tn } = sp;
  if (!isFinite(tp)) tp = Math.max(0, MIN - tn);
  if (!isFinite(tn)) tn = Math.max(0, MIN - tp);
  return { a: sub(p, mul(u, tn)), b: add(p, mul(u, tp)), guides };
}
function beamCursor(raw: P2, tol: number, shift: boolean) {
  const s = get(), g = s.grab;
  if (g?.kind === 'beamMove') {
    // Taşırken kiriş yeni yerinde de iki desteği arasına oturur; yönü korunur (o yönde açıklık yoksa en yakın yön).
    const o = g.orig, r = beamAt(raw, tol, shift, { w: o.w, d: o.d, top: o.top, rot: 0 }, o.id, Math.atan2(o.b.y - o.a.y, o.b.x - o.a.x) / RAD);
    if (r) set({ beams: s.beams.map(b => (b.id === o.id ? { ...b, a: r.a, b: r.b } : b)), bghost: { beam: { ...o, a: r.a, b: r.b }, guides: r.guides } });
    return;
  }
  const c = s.bcfg, r = beamAt(raw, tol, shift, c, null);
  set({ bghost: r ? { beam: { id: '__bghost', a: r.a, b: r.b, w: c.w, d: c.d, top: c.top }, guides: r.guides } : null });
}
function placeBeam() {
  const s = get(), g = s.bghost;
  if (s.tool !== 'beam' || !g) return;
  pushUndo();
  ensureLayers(true);
  const b: SpaceBeam = { ...g.beam, id: uid('b') };
  set({ beams: [...s.beams, b], sel: b.id, hover: null });
  exitSpaceTool();   // tek seferlik: kiriş yerleşti, komut biter (kiriş seçili kalır)
}
export function patchBeam(id: string, p: Partial<Omit<SpaceBeam, 'id'>>) {
  const s = get();
  if (!s.beams.some(b => b.id === id)) return;
  pushUndo();
  set({ beams: s.beams.map(b => (b.id === id ? { ...b, ...p } : b)) });
}
/** Kiriş genişliği: duvara (ya da başka kütleye) yaslı / yakın yan yüz yerinde kalır, öteki yana genişler — kiriş duvarın içine taşmaz. */
export function setBeamWidth(id: string, v: number) {
  const s = get(), b = s.beams.find(x => x.id === id);
  if (!b || !(v > 1)) return;
  const gp = gapsOf(s, id), t = (k: string) => gp.find(g => g.key === k)?.t ?? Infinity, p = t('+n'), q = t('-n'), n = leftN(unit(sub(b.b, b.a)));
  const mv = mul(n, p === q ? 0 : (p < q ? -1 : 1) * (v - b.w) / 2);
  patchBeam(id, { w: v, a: add(b.a, mv), b: add(b.b, mv) });
}
/** Kiriş boyu: duvara / kolona yaslı (ya da gömülü) uç yerinde kalır, öteki uç uzar. */
export function setBeamLength(id: string, L: number) {
  const s = get(), b = s.beams.find(x => x.id === id);
  if (!b || !(L > 1)) return;
  const d = unit(sub(b.b, b.a)), ms = massesOf({ nodes: s.nodes, walls: s.walls }, s.cols, []);
  const held = (p: P2) => ms.some(m => inMass(m, p));
  if (held(b.b) && !held(b.a)) patchBeam(id, { a: sub(b.b, mul(d, L)) });
  else patchBeam(id, { b: add(b.a, mul(d, L)) });
}

// ── Kolon / kiriş tutamakları ──
let grabDown: { x: number; y: number } | null = null;
export function beginGrab(g: { kind: 'col'; id: string } | { kind: 'beam'; id: string; end: 'a' | 'b' } | { kind: 'beamMove'; id: string } | { kind: 'wall'; id: string }
  | { kind: 'open'; id: string } | { kind: 'top'; id: string; i: number | null } | { kind: 'sink'; id: string } | { kind: 'tile'; id: string; end: 'a' | 'b' | null },
  at?: { x: number; y: number }) {
  const s = get();
  if (s.tool || s.move || s.grab) return;
  (document.activeElement as HTMLElement | null)?.blur?.();   // açık bir ölçü girişi varsa kapanır — yazılan rakamlar taşımaya gider
  pushUndo();
  grabDown = at ?? null;
  if (g.kind === 'wall') {
    const w = s.walls.find(x => x.id === g.id), sh = w && shiftFrame(s, w);
    if (w && sh) set({
      grab: { kind: 'wall', id: w.id, n: sh.n, from: sh.mid, d: 0, typed: '', carry: carryOf(s, w), orig: { nodes: s.nodes, cols: s.cols, beams: s.beams, opens: s.opens }, drag: false,
        gap0: refGap(s, w)?.t ?? null, off: null },
      hover: null, dyn: DYN0, cursor: null,
    });
    if (!get().grab) set({ undo: get().undo.slice(0, -1) });
    return;
  }
  if (g.kind === 'open') { const o = s.opens.find(x => x.id === g.id); if (o) set({ grab: { kind: 'open', id: o.id, orig: o, drag: false }, hover: null, dyn: DYN0, cursor: null }); }
  else if (g.kind === 'tile') { const t = s.tiles.find(x => x.id === g.id); if (t) set({ grab: { kind: 'tile', id: t.id, end: g.end, orig: t, drag: false }, hover: null, dyn: DYN0, cursor: null }); }
  else if (g.kind === 'sink') { const k = sinkOf(s, g.id); if (k) set({ grab: { kind: 'sink', id: g.id, orig: k.top, drag: false }, hover: null, dyn: DYN0, cursor: null }); }
  else if (g.kind === 'top') { const t = s.tops.find(x => x.id === g.id); if (t) set({ grab: { kind: 'top', id: t.id, i: g.i, orig: t, drag: false }, hover: null, dyn: DYN0, cursor: null }); }
  else if (g.kind === 'col') { const c = s.cols.find(x => x.id === g.id); if (c) set({ grab: { kind: 'col', id: c.id, orig: c, drag: false }, hover: null, dyn: DYN0, cursor: null }); }
  else if (g.kind === 'beam') { const b = s.beams.find(x => x.id === g.id); if (b) set({ grab: { kind: 'beam', id: b.id, end: g.end, orig: b, drag: false }, hover: null, dyn: DYN0, cursor: null }); }
  else { const b = s.beams.find(x => x.id === g.id); if (b) set({ grab: { kind: 'beamMove', id: b.id, orig: b, drag: false }, hover: null, dyn: DYN0, cursor: null }); }
  if (!get().grab) set({ undo: get().undo.slice(0, -1) });
}
export function commitGrab() {
  grabDown = null;
  const g0 = get().grab;
  if (g0?.kind === 'open' && get().opens.find(o => o.id === g0.id) === g0.orig) set(st => ({ undo: st.undo.slice(0, -1) }));
  if (g0?.kind === 'tile' && get().tiles.find(t => t.id === g0.id) === g0.orig) set(st => ({ undo: st.undo.slice(0, -1) }));
  if (g0?.kind === 'sink' && sinkOf(get(), g0.id)?.top === g0.orig) set(st => ({ undo: st.undo.slice(0, -1) }));
  if (g0?.kind === 'top' && get().tops.find(t => t.id === g0.id) === g0.orig) set(st => ({ undo: st.undo.slice(0, -1) }));
  set({ grab: null, ghost: null, bghost: null, cursor: null, dyn: DYN0, tguide: [], ...(g0?.kind === 'tile' ? { lrun: TILE0 } : {}) });
}
export function cancelGrab() {
  const s = get(), g = s.grab;
  if (!g) return;
  grabDown = null;
  if (g.kind === 'wall') { set({ ...g.orig, grab: null, cursor: null, dyn: DYN0, undo: s.undo.slice(0, -1) }); return; }
  if (g.kind === 'tile') { set({ tiles: s.tiles.map(t => (t.id === g.id ? g.orig : t)), grab: null, lrun: TILE0, cursor: null, dyn: DYN0, undo: s.undo.slice(0, -1) }); return; }
  if (g.kind === 'sink') { set({ tops: s.tops.map(t => (t.id === g.orig.id ? g.orig : t)), grab: null, cursor: null, dyn: DYN0, tguide: [], undo: s.undo.slice(0, -1) }); return; }
  if (g.kind === 'top') { set({ tops: s.tops.map(t => (t.id === g.id ? g.orig : t)), grab: null, cursor: null, dyn: DYN0, tguide: [], undo: s.undo.slice(0, -1) }); return; }
  if (g.kind === 'open') { set({ opens: s.opens.map(o => (o.id === g.id ? g.orig : o)), grab: null, cursor: null, dyn: DYN0, undo: s.undo.slice(0, -1) }); return; }
  set({
    cols: g.kind === 'col' ? s.cols.map(c => (c.id === g.id ? g.orig : c)) : s.cols,
    beams: g.kind !== 'col' ? s.beams.map(b => (b.id === g.id ? g.orig : b)) : s.beams,
    grab: null, ghost: null, bghost: null, cursor: null, dyn: DYN0, undo: s.undo.slice(0, -1),
  });
}

// ── Duvarı paralel kaydırma (Goker, 17 Aralık 2026 — "duvar olduğu gibi taşınabilsin, bağlı duvarlar, kolon, kiriş de taşınsın; ok çıksın,
//    değer girerek de kısaltabileyim; düğüm noktaları kalsın") ──
/** Duvarla birlikte gidenler: kendi iki düğümü + bu duvara (düğüm paylaşmadan) dayanan duvarların değen uç düğümleri → bağlı duvarlar
 *  uzar / kısalır; duvara değen / gömülü kolonlar ve paralel yaslı kirişler kayar; duvara dayanan kiriş ucu uzar / kısalır. */
type Carry = { nodes: string[]; cols: string[]; beams: { id: string; ends: ('a' | 'b')[] }[]; /** Birlikte kayan duvarlar: seçili duvar + düz devamları. */ run: string[];
  /** Bu duvarlardaki kapı / pencereler. */ opens: string[] };
const pointPolyDist = (p: P2, poly: P2[]) => (pip(p, poly) ? 0 : Math.min(...poly.map((a, i) => dist(p, closestOnSeg(p, a, poly[(i + 1) % poly.length])))));
const polyDist = (A: P2[], B: P2[]) => Math.min(...A.map(p => pointPolyDist(p, B)), ...B.map(p => pointPolyDist(p, A)));
/** Duvarla düz devam eden parçalar (bölücüyle ayrılmış ya da uç uca eklenmiş, aynı eksende): taşırken tek duvar gibi davranırlar. */
function runOf(s: Pick<SpaceState, 'nodes' | 'walls'>, w: SpaceWall): SpaceWall[] {
  const A = s.nodes[w.a], B = s.nodes[w.b];
  if (!A || !B || dist(A, B) < 1) return [w];
  const d = unit(sub(B, A)), run = [w];
  for (let grow = true; grow;) {
    grow = false;
    for (const x of s.walls) {
      if (run.includes(x) || !run.some(r => r.a === x.a || r.a === x.b || r.b === x.a || r.b === x.b)) continue;
      const p = s.nodes[x.a], q = s.nodes[x.b];
      if (!p || !q || dist(p, q) < 1 || Math.abs(cross(unit(sub(q, p)), d)) > 0.005 || Math.abs(cross(sub(p, A), d)) > 1) continue;
      run.push(x); grow = true;
    }
  }
  return run;
}
function carryOf(s: Pick<SpaceState, 'nodes' | 'walls' | 'cols' | 'beams' | 'opens'>, w: SpaceWall): Carry {
  const g = { nodes: s.nodes, walls: s.walls }, ol = outlines(g), TOL = 1.5, run = runOf(s, w), inRun = new Set(run.map(r => r.id));
  const polys = run.map(r => ol.get(r.id)?.poly ?? []).filter(P => P.length);
  const near = (p: P2) => polys.some(P => pointPolyDist(p, P) <= TOL), nearPoly = (Q: P2[]) => polys.some(P => polyDist(Q, P) <= TOL);
  const nodes = new Set(run.flatMap(r => [r.a, r.b]));
  for (const x of s.walls) if (!inRun.has(x.id)) for (const id of [x.a, x.b]) if (!nodes.has(id) && s.nodes[id] && near(s.nodes[id])) nodes.add(id);
  const cols = s.cols.filter(c => nearPoly(colPoly(c))).map(c => c.id);
  const d = s.nodes[w.a] && s.nodes[w.b] ? unit(sub(s.nodes[w.b], s.nodes[w.a])) : v2(1, 0);
  const beams: Carry['beams'] = [];
  for (const b of s.beams) {
    if (!nearPoly(beamPoly(b))) continue;
    if (Math.abs(cross(unit(sub(b.b, b.a)), d)) < 0.02) { beams.push({ id: b.id, ends: ['a', 'b'] }); continue; }
    const ends = (['a', 'b'] as const).filter(k => near(b[k]));
    if (ends.length) beams.push({ id: b.id, ends });
  }
  // Zincir: tümüyle kayan kolon / kirişe dayanan öteki kirişlerin o ucu da gelir (duvara yaslı kirişe oturan kiriş).
  for (let grow = true; grow;) {
    grow = false;
    const moved = [...s.cols.filter(c => cols.includes(c.id)).map(colPoly), ...s.beams.filter(b => beams.some(x => x.id === b.id && x.ends.length === 2)).map(beamPoly)];
    for (const b of s.beams) {
      const cur = beams.find(x => x.id === b.id);
      if (cur?.ends.length === 2) continue;
      const ends = (['a', 'b'] as const).filter(k => !cur?.ends.includes(k) && moved.some(P => pointPolyDist(b[k], P) <= TOL));
      if (!ends.length) continue;
      if (cur) cur.ends.push(...ends); else beams.push({ id: b.id, ends: [...ends] });
      grow = true;
    }
  }
  return { nodes: [...nodes], cols, beams, run: run.map(r => r.id), opens: framesOf(s).filter(f => inRun.has(f.w.id)).map(f => f.o.id) };
}
/** Okun yeri: iç yüzün ortası, iç normal (odaya doğru). */
function shiftFrame(s: Pick<SpaceState, 'nodes' | 'walls'>, w: SpaceWall): { mid: P2; n: P2 } | null {
  const g = { nodes: s.nodes, walls: s.walls }, f = innerFace(g, w, outlines(g).get(w.id)), a = s.nodes[w.a], b = s.nodes[w.b];
  if (!f || !a || !b) return null;
  // Yüzün ortası değil %30'u: ortada uzunluk ölçüsünün etiketi var.
  return { mid: add(f.p, mul(sub(f.q, f.p), 0.3)), n: mul(leftN(unit(sub(b, a))), innerSide(g, w)) };
}
/** Duvarın KARŞISI (Goker, 17 Aralık 2026 — "duvarın karşısında ne varsa mesafesini göstererek kaydır; farklı mesafelerde birden fazla duvar
 *  varsa oka tıklatarak referansı seçtir; iç mesafe dinamik güncellensin, ölçüden de değiştirilebilsin"): iç yüz boyunca sık aralıkla odaya
 *  doğru ışın atılır; ilk değilen duvar / kolon yüzleri (duvarla birlikte taşınan kolonlar hariç) mesafeye göre gruplanır — her farklı
 *  mesafe bir ölçü okudur, ok o yüzün karşısına denk gelen en uzun kesitin içinden çıkar. Eğik (paralel olmayan) yüzler sayılmaz. */
type WallGap = { t: number; o: P2; ids: string[]; span: number };
function wallGaps(s: Pick<SpaceState, 'nodes' | 'walls' | 'cols' | 'beams'>, w: SpaceWall): { n: P2; gaps: WallGap[] } | null {
  const g = { nodes: s.nodes, walls: s.walls }, f = innerFace(g, w, outlines(g).get(w.id)), a = s.nodes[w.a], b = s.nodes[w.b];
  if (!f || !a || !b || f.L < 1) return null;
  const n = mul(leftN(unit(sub(b, a))), innerSide(g, w)), carried = carryOf({ ...s, opens: [] }, w).cols;
  const ms = massesOf(g, s.cols.filter(c => !carried.includes(c.id)), []).filter(m => m.id !== w.id);
  const N = clamp(Math.ceil(f.L / 40), 8, 400), d = sub(f.q, f.p);
  const runs: { t: number; id: string; i0: number; i1: number }[] = [];
  for (let i = 0; i < N; i++) {
    const o = add(add(f.p, mul(d, (i + 0.5) / N)), mul(n, 0.5)), h = rayHit(o, n, ms);
    if (h === null) continue;
    const t = Math.round((h + 0.5) * 10) / 10, id = ms.find(m => inMass(m, add(o, mul(n, h + 1))))?.id ?? '';
    const last = runs[runs.length - 1];
    if (last && last.i1 === i - 1 && last.id === id && Math.abs(last.t - t) < 0.6) last.i1 = i; else runs.push({ t, id, i0: i, i1: i });
  }
  const by = new Map<number, { t: number; ids: Set<string>; span: number; best: [number, number] }>();
  for (const r of runs) {
    if (r.i1 === r.i0) continue;   // tek örnek: eğik yüz ya da kıl payı değme
    const k = Math.round(r.t), e = by.get(k) ?? { t: r.t, ids: new Set<string>(), span: 0, best: [r.i0, r.i1] as [number, number] };
    e.ids.add(r.id); e.span += r.i1 - r.i0 + 1;
    if (r.i1 - r.i0 > e.best[1] - e.best[0]) e.best = [r.i0, r.i1];
    by.set(k, e);
  }
  const gaps = [...by.values()].map(e => {
    // Uzun kesitte ok %30'dan çıkar (ortada duvarın uzunluk etiketi var), kısa kesitte ortasından.
    const [i0, i1] = e.best, len = ((i1 - i0 + 1) / N) * f.L, k = (i0 + (i1 - i0 + 1) * (len > 1200 ? 0.3 : 0.5)) / N;
    return { t: e.t, o: add(f.p, mul(d, k)), ids: [...e.ids], span: e.span };
  }).sort((p, q) => p.t - q.t);
  return { n, gaps };
}
/** Referans karşı yüz: oka tıklanarak seçilen (wref), yoksa en geniş karşı yüz (eşitse yakın olan). */
function refGap(s: Pick<SpaceState, 'nodes' | 'walls' | 'cols' | 'beams' | 'wref'>, w: SpaceWall, wg = wallGaps(s, w)): WallGap | null {
  if (!wg || !wg.gaps.length) return null;
  return wg.gaps.find(x => !!s.wref && x.ids.includes(s.wref)) ?? [...wg.gaps].sort((p, q) => q.span - p.span || p.t - q.t)[0];
}
/** Karşı mesafeyi v yapar: duvar o kadar kayar (bağlı duvar / kolon / kiriş birlikte). */
function setWallGap(id: string, gp: WallGap, v: number) {
  if (!(v >= 0)) return;
  set({ wref: gp.ids[0] ?? null });
  shiftWall(id, gp.t - v);
}
/** Kaymayı uygular (her zaman ilk duruma göre — birikmez). */
function applyShift(d: number) {
  const s = get(), g = s.grab;
  if (g?.kind !== 'wall') return;
  const v = mul(g.n, d), o = g.orig, nodes = { ...o.nodes }, carried = new Set(g.carry.nodes), dW = leftN(g.n);
  // Açılar korunur: kayan düğümün yerinde kalan TEK komşusu varsa (köşedeki öteki duvar ya da duvara dayanan duvarın kendisi) düğüm o komşunun
  // ekseni boyunca kayar — komşu dönmez, kayan duvar kendine paralel kalır (açılı köşe açısını korur, duvar gerektiği kadar uzar / kısalır).
  for (const id of g.carry.nodes) {
    const P = o.nodes[id];
    if (!P) continue;
    let np = add(P, v);
    const stay = s.walls.filter(w => (w.a === id || w.b === id) && !carried.has(w.a === id ? w.b : w.a));
    if (stay.length === 1) {
      const F = o.nodes[stay[0].a === id ? stay[0].b : stay[0].a];
      if (F && dist(F, P) > 1) {
        const dO = unit(sub(P, F)), X = Math.abs(cross(dO, dW)) > 0.02 ? lineX(F, dO, np, dW) : null;
        if (X && dot(sub(X, F), dO) > 10) np = X;
      }
    }
    nodes[id] = np;
  }
  set({
    nodes,
    cols: o.cols.map(c => (g.carry.cols.includes(c.id) ? { ...c, c: add(c.c, v) } : c)),
    beams: o.beams.map(b => { const k = g.carry.beams.find(x => x.id === b.id); return k ? { ...b, ...Object.fromEntries(k.ends.map(e => [e, add(b[e], v)])) } : b; }),
    opens: o.opens.map(x => (g.carry.opens.includes(x.id) ? { ...x, c: add(x.c, v) } : x)),
    grab: { ...g, d },
  });
}
function wallShiftCursor(raw: P2) {
  const g = get().grab;
  if (g?.kind !== 'wall' || g.typed) return;
  const k = dot(sub(raw, g.from), g.n);
  // İlk imleç konumu tutulan noktadır: duvar oradan itibaren imleçle gider (tutamak yüzün önünde durduğu için sıçramaz).
  if (g.off === null) { set({ grab: { ...g, off: k - g.d } }); return; }
  let d = k - g.off;
  // 10 mm adım: referans varsa KARŞI MESAFE yuvarlanır (karşı yüzün ötesine geçmez), yoksa kayma. Kesin değer yazılır.
  if (g.gap0 !== null) d = g.gap0 - Math.max(0, Math.round((g.gap0 - d) / 10) * 10); else d = Math.round(d / 10) * 10;
  applyShift(d);
}
/** Paneldeki "Move" alanı: duvarı d kadar kaydırır (+ içeri, − dışarı), bağlılar birlikte. */
function shiftWall(id: string, d: number) {
  if (!d || get().grab || get().move || get().tool) return;
  beginGrab({ kind: 'wall', id });
  applyShift(d);
  commitGrab();
}
/** Seçili kolon / kiriş: yüzlerinden dışarı doğru en yakın duvar / kolon yüzüne açıklıklar (ölçü okları). Ölçü yüzün ortasından değil
 *  çeyreğinden çıkar → yüz boyunca yazılan en / boy ölçüsünün etiketiyle çakışmaz. t = 0: o yön yaslı / gömülü (ölçü çizilmez). */
type Gap = { o: P2; u: P2; t: number; key: string };
function gapsOf(s: Pick<SpaceState, 'nodes' | 'walls' | 'cols' | 'beams'>, id: string): Gap[] {
  const c = s.cols.find(x => x.id === id), b = c ? null : s.beams.find(x => x.id === id);
  const g = { nodes: s.nodes, walls: s.walls }, out: Gap[] = [];
  const probe = (o: P2, u: P2, key: string, ms: Mass[]) => {
    if (ms.some(m => inMass(m, add(o, mul(u, 0.5))))) { out.push({ o, u, t: 0, key }); return; }
    const t = rayHit(o, u, ms);
    if (t !== null) out.push({ o, u, t, key });
  };
  if (c) {
    const ms = massesOf(g, s.cols.filter(x => x.id !== id), []), { ux, uy } = colAxes(c.rot);
    for (const [u, v, h, hv, key] of [[ux, uy, c.w / 2, c.d / 2, '+x'], [mul(ux, -1), uy, c.w / 2, c.d / 2, '-x'], [uy, ux, c.d / 2, c.w / 2, '+y'], [mul(uy, -1), ux, c.d / 2, c.w / 2, '-y']] as [P2, P2, number, number, string][])
      probe(add(add(c.c, mul(u, h)), mul(v, hv * 0.5)), u, key, ms);
  } else if (b && dist(b.a, b.b) > 1) {
    // Kiriş kotundaki kütleler: kirişin kotuna uzanan duvarlar, kolonlar ve öteki kirişler.
    const ms = massesOf(g, s.cols, s.beams.filter(x => x.id !== id)).filter(m => m.z1 > b.top - b.d + 1 && m.z0 < b.top - 1);
    const d = unit(sub(b.b, b.a)), n = leftN(d), q = add(b.a, mul(sub(b.b, b.a), 0.25));
    for (const [u, key] of [[n, '+n'], [mul(n, -1), '-n']] as [P2, string][]) probe(add(q, mul(u, b.w / 2)), u, key, ms);
  }
  return out;
}
/** Açıklık ölçüsüne yazılan değer: nesne o yönde kayar (açıklık = yazılan). */
export function setGap(id: string, key: string, v: number) {
  const s = get(), gp = gapsOf(s, id).find(x => x.key === key);
  if (!gp || !(gp.t > 0) || !(v >= 0)) return;
  const dv = mul(gp.u, gp.t - v);
  const c = s.cols.find(x => x.id === id);
  if (c) { patchColumn(id, { c: add(c.c, dv) }); return; }
  const b = s.beams.find(x => x.id === id);
  if (b) patchBeam(id, { a: add(b.a, dv), b: add(b.b, dv) });
}
/** Ayar değişimi: kalınlık / referans çizgisi dizinin ortasında değişirse dizi orada biter (eski duvarlar kaymasın). */
export function setWallCfg(p: Partial<SpaceState['cfg']>) {
  const s = get();
  if (s.chain && 't' in p && p.t !== s.cfg.t) finishChain();
  // Duvar yüksekliği değişince ona eşit duran kolon yüksekliği / kiriş üst kotu da izler (tavan aynı).
  if (p.h !== undefined && p.h !== s.cfg.h) {
    if (s.ccfg.h === s.cfg.h) set({ ccfg: { ...s.ccfg, h: p.h } });
    if (s.bcfg.top === s.cfg.h) set({ bcfg: { ...s.bcfg, top: p.h } });
  }
  set({ cfg: { ...get().cfg, ...p } });
  refreshCursor();
}
export function setColumnCfg(p: Partial<SpaceState['ccfg']>) { set({ ccfg: { ...get().ccfg, ...p } }); refreshCursor(); }
export function setBeamCfg(p: Partial<SpaceState['bcfg']>) { set({ bcfg: { ...get().bcfg, ...p } }); refreshCursor(); }

// ── TEZGAH (geometrisi Worktop.ts) ──
/* GÖSTEREREK (Goker, 30 Ara 2026: "başlangıç modülü göstereyim, bitişini duvar / modül / diğer tezgah gösterebileyim"): 1. tık başlangıç dolabı,
   2. tık bitiş; aradaki tezgah imleç gezerken görünür. SERBEST: noktalar tıklanır, ilk noktaya dönüş / C / Enter kapatır. İkisi de tek seferliktir. */
let modCache: { shapes: unknown; mods: RunMod[] } | null = null;
const modsNow = (): RunMod[] => { const { shapes } = useAppStore.getState(); if (modCache?.shapes !== shapes) modCache = { shapes, mods: runMods() }; return modCache!.mods; };
const ccw = (Q: P2[]) => (areaOf(Q) < 0 ? [...Q].reverse() : Q);
function runEnv(): RunEnv {
  const s = get();
  return { mods: modsNow(), tops: s.tops, walls: massesOf({ nodes: s.nodes, walls: s.walls }, s.cols, []).map(m => ({ id: m.id, kind: m.kind === 'col' ? 'col' as const : 'wall' as const, poly: ccw(m.poly) })) };
}
function aimRun(over: RunTarget | null) {
  const s = get(), { from } = s.trun;
  if (!from || !over) { if (from || over || s.trun.over) set({ trun: { ...RUN0, from, over } }); return; }
  const r = solveRun(from, over, s.tcfg, runEnv()), bad = typeof r === 'string';
  set({ trun: { from, over, res: bad ? null : r, err: bad ? r : null } });
}
let runAt = 0;
function clickRun(over: RunTarget | null) {
  if (!over) return;
  const { from } = get().trun;
  if (!from) { runAt = performance.now(); set({ trun: { ...RUN0, from: over } }); aimRun(over); return; }
  if (over.id === from.id && performance.now() - runAt < 450) return;   // çift tık tek dolaplık tezgah koymasın
  aimRun(over);
  const { res } = get().trun;
  if (res) addTop(res.poly, res.z, res.rot);
}
function addTop(poly: P2[], z: number, rot: number) {
  pushUndo(); ensureTopLayer();
  const t: SpaceTop = { id: uid('t'), sh: polySh(poly), z, t: get().tcfg.t, rot };
  set(s => ({ tops: [...s.tops, t], sel: t.id, hover: null }));
  exitSpaceTool();
}
function addTopPoint(p: P2) {
  const { tpts } = get(), last = tpts[tpts.length - 1];
  if (last && dist(p, last) < 1) return;
  if (tpts.length >= 3 && dist(p, tpts[0]) < 1) { finishTop(); return; }
  set({ tpts: [...tpts, { ...p }], dyn: DYN0, sel: null });
}
/** Altında dolap kalan hat dolapların üstüne oturur; yoksa ayardaki üst kota. */
const freeZ = (pts: P2[]) => restOn(pts, modsNow()) ?? Math.max(0, get().tcfg.top - get().tcfg.t);
const longDir = (pts: P2[]) => { const e = pts.map((p, i) => sub(pts[(i + 1) % pts.length], p)).reduce((a, b) => (len(b) > len(a) + 0.5 ? b : a)); return Math.atan2(e.y, e.x) / RAD; };
function finishTop() {
  const { tpts } = get();
  if (tpts.length < 3 || Math.abs(areaOf(tpts)) < 100) { exitSpaceTool(); return; }
  addTop(tpts, freeZ(tpts), longDir(tpts));
}
export function setTopCfg(p: Partial<SpaceState['tcfg']>) {
  const s = get(), mode = p.mode !== undefined && p.mode !== s.tcfg.mode;
  set({ tcfg: { ...s.tcfg, ...p } });
  if (mode && s.tool === 'top') { startSpaceTool('top'); return; }
  aimRun(get().trun.over); refreshCursor();
}
export function patchTop(id: string, p: Partial<Omit<SpaceTop, 'id'>>) {
  if (!get().tops.some(t => t.id === id)) return;
  pushUndo();
  set(s => ({ tops: s.tops.map(t => (t.id === id ? { ...t, ...p } : t)) }));
}
/** Kenarın dışındaki ilk duvar / kolon / öteki tezgaha açıklık (0: dayalı · null: yakında bir şey yok). */
function topGap(s: Pick<SpaceState, 'nodes' | 'walls' | 'cols' | 'tops'>, t: SpaceTop, e: TopEdge): number | null {
  const ms = [...massesOf({ nodes: s.nodes, walls: s.walls }, s.cols, []).filter(m => m.z1 > t.z), ...s.tops.filter(x => x.id !== t.id && x.z < t.z + t.t && x.z + x.t > t.z).map(topMass)];
  const o = mul(add(e.a, e.b), 0.5);
  return ms.some(m => inMass(m, add(o, mul(e.n, 0.5)))) ? 0 : rayHit(o, e.n, ms, 600);
}
function shiftTopEdge(id: string, i: number, off: number) {
  const t = get().tops.find(x => x.id === id), sh = t && Math.abs(off) > 0.01 ? moveTopEdge(t.sh, i, off) : null;
  if (sh) patchTop(id, { sh });
}
/** Kenar boyu yazıldı: komşu kenarlardan boşta olanı kayar, duvara / tezgaha dayalı olan yerinde kalır. */
function setTopLen(id: string, e: TopEdge, L: number) {
  const s = get(), t = s.tops.find(x => x.id === id);
  if (!t || !(L > 1)) return;
  const E = topEdges(t.sh), m = t.sh[0].v.length, next = E.find(x => x.i === (e.i + 1) % m), prev = E.find(x => x.i === (e.i - 1 + m) % m), d = unit(sub(e.b, e.a));
  const held = (x: TopEdge) => { const g = topGap(s, t, x); return g !== null && g < 1; };
  const k = [next, prev].filter((x): x is TopEdge => !!x?.free).sort((a, b) => Number(held(a)) - Number(held(b)))[0];
  if (k) shiftTopEdge(id, k.i, (L - e.L) * Math.abs(dot(d, k.n)));
}
/** Tezgahın yaslanabileceği hatlar: duvar / kolon yüzleri, dolap izleri, öteki tezgahlar. */
function topLines(exId: string | null): [P2, P2][] {
  const s = get(), ring = (Q: P2[]) => Q.map((p, i) => [p, Q[(i + 1) % Q.length]] as [P2, P2]);
  return [...massesOf({ nodes: s.nodes, walls: s.walls }, s.cols, []).flatMap(m => ring(m.poly)), ...modsNow().flatMap(m => m.segs), ...s.tops.filter(t => t.id !== exId).flatMap(t => ring(topOutline(t.sh).outer))].filter(([a, b]) => dist(a, b) > 1);
}
function topGrabCursor(raw: P2, tol: number, shift: boolean) {
  const s = get(), g = s.grab;
  if (g?.kind !== 'top') return;
  const lines = shift ? [] : topLines(g.id), E = topEdges(g.orig.sh), step = (v: number) => (shift ? Math.round(v) : Math.round(v / 10) * 10), guides: [P2, P2][] = [];
  /** Kenarın `off` kaymasına en yakın paralel hat. */
  const catchLine = (e: TopEdge, at: P2, off: number) => {
    let best: { off: number; l: [P2, P2] } | null = null;
    const d = unit(sub(e.b, e.a)), u0 = dot(at, d) - e.L / 2, u1 = u0 + e.L;
    for (const l of lines) {
      const a = dot(l[0], d), b = dot(l[1], d), k = dot(sub(l[0], e.a), e.n);
      if (Math.abs(cross(unit(sub(l[1], l[0])), d)) > 0.01 || Math.max(a, b) < u0 - 50 || Math.min(a, b) > u1 + 50 || Math.abs(k - off) > tol) continue;
      if (!best || Math.abs(k - off) < Math.abs(best.off - off)) best = { off: k, l };
    }
    return best;
  };
  let sh: SpaceTop['sh'] | null = null, sinks = g.orig.sinks;
  if (g.i !== null) {
    const e = E.find(x => x.i === g.i); if (!e) return;
    const off = dot(sub(raw, e.a), e.n), c = catchLine(e, mul(add(e.a, e.b), 0.5), off);
    if (c) guides.push(c.l);
    sh = moveTopEdge(g.orig.sh, e.i, c ? c.off : step(off));
  } else {
    let by = sub(raw, topCenter(g.orig)), first: P2 | null = null;
    by = v2(step(by.x), step(by.y));
    for (let k = 0; k < 2; k++) {   // birbirine dik iki yönde ayrı ayrı yaslanır
      let best: { n: P2; sh: number; l: [P2, P2] } | null = null;
      for (const e of E) {
        if (first && Math.abs(dot(e.n, first)) > 0.3) continue;
        const off = dot(by, e.n), c = catchLine(e, add(mul(add(e.a, e.b), 0.5), by), off);
        if (c && (!best || Math.abs(c.off - off) < Math.abs(best.sh))) best = { n: e.n, sh: c.off - off, l: c.l };
      }
      if (!best) break;
      by = add(by, mul(best.n, best.sh)); first = best.n; guides.push(best.l);
    }
    sh = shiftTop(g.orig.sh, by); sinks = sinks?.map(x => ({ ...x, p: add(x.p, by) }));   // evyeler tezgahla gider
  }
  if (sh) { const next = sh; set(st => ({ tops: st.tops.map(t => (t.id === g.id ? { ...t, sh: next, sinks } : t)), tguide: guides })); }
}
const topCenter = (t: Pick<SpaceTop, 'sh'>): P2 => { const b = mass('', 'top', topOutline(t.sh).outer, 0, 0).bb; return v2((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); };
// ── TEZGAH ARASI SERAMİK (geometrisi Splash.ts) ──
/* Goker, 30 Ara 2026: "tezgahın duvarla ilişkili kenarlarına, tezgahın noktalarına tıklayarak seramik atasın · davlumbaz gelen yere seramik üzerine seramik: genişliğini ve
   yüksekliğini verdikten sonra seramiğin üstüne yerleştirsin". 1. kip: iki nokta tıklanır, aradaki duvar kaplanır. 2. kip: ölçü yazılır, imleçteki parça seramiğin üstüne
   oturur (üst dolapların arasına / davlumbazın ortasına yakalanır). İkisi de tek seferliktir. */
let unitCache: { shapes: unknown; units: WallUnit[] } | null = null;
const unitsNow = (): WallUnit[] => { const { shapes } = useAppStore.getState(); if (unitCache?.shapes !== shapes) unitCache = { shapes, units: wallUnits() }; return unitCache!.units; };
type SplashNow = { key: unknown[]; env: SplashEnv; lines: SplashLine[]; solved: SplashSolved[] };
let splashCache: SplashNow | null = null;
/** Seramiklerin şimdiki hâli (tezgah, duvar, kolon, pencere, üst dolap değişince yeniden çözülür). */
function splashNow(): SplashNow {
  const s = get(), units = unitsNow(), key = [s.tiles, s.tops, s.nodes, s.walls, s.cols, s.opens, units], c = splashCache;
  if (c && key.every((k, i) => k === c.key[i])) return c;
  const same = c && key.slice(1).every((k, i) => k === c.key[i + 1]);
  const env: SplashEnv = same ? c.env : { tops: s.tops, units, masses: massesOf({ nodes: s.nodes, walls: s.walls }, s.cols, []).map(m => ({ poly: m.poly, z1: m.z1 })),
    holes: framesOf(s).map(f => ({ c: oAt(f, f.hw / 2, 0), d: f.d, w: Math.max(f.hw, f.o.w), z0: f.o.sill, z1: f.o.sill + f.hh + f.md.ovT })) };
  const lines = same ? c.lines : splashLines(env);
  return (splashCache = { key, env, lines, solved: s.tiles.length ? solveTiles(s.tiles, env, lines) : [] });
}
const tileLook = (c: TileLook): TileLook => ({ t: c.t, tw: c.tw, th: c.th, bond: c.bond, col: c.col });
/** Tıklanacak noktalar (araç açıkken ve uç taşınırken görünür). */
const tileDots = () => { const { lines } = splashNow(); return splashNodes(get().tops, lines); };
/** Yeni sıra var olan bir sıranın üstüne biniyor mu? */
const tileClash = (segs: SplashSeg[], exId: string | null) => splashNow().solved.some(o => o.tile.kind === 'run' && o.tile.id !== exId && o.segs.some(g => segs.some(s => dot(g.n, s.n) > 0.99 && Math.abs(dot(sub(s.a, g.a), g.n)) < 5
  && (() => { const a = dot(sub(s.a, g.a), g.d), b = dot(sub(s.b, g.a), g.d); return Math.min(Math.max(a, b), g.L) - Math.max(Math.min(a, b), 0) > 5; })())));
type TilePick = SplashEnd & { z: number; node: boolean };
/** Sıra kipi: imleçteki uç → aradaki seramik (ucu taşırken seramiğin kendisi değişir). */
function aimTileRun(over: TilePick | null) {
  const s = get(), g = s.grab?.kind === 'tile' && s.grab.orig.kind === 'run' ? s.grab : null, { env, lines } = splashNow();
  if (g) {
    if (!over || !g.end) return;
    const end: SplashEnd = { p: over.p, ...(over.top ? { top: over.top, i: over.i, n: over.n } : {}) }, next: SplashRun = { ...(g.orig as SplashRun), [g.end]: end }, r = solveRunTile(next, env, lines);
    if (r && !tileClash(r.segs, g.id)) set({ tiles: s.tiles.map(t => (t.id === g.id ? next : t)), lrun: { ...TILE0, over } });
    return;
  }
  const { from } = s.lrun;
  if (!s.tops.length) { set({ lrun: { ...TILE0, err: 'Draw a worktop first — the tiles stand on it' } }); return; }
  if (!lines.length) { set({ lrun: { ...TILE0, err: 'No worktop edge meets a wall' } }); return; }
  if (!from || !over) { set({ lrun: { from, over, ghost: null, err: null } }); return; }
  const c = s.lcfg, t: SplashRun = { id: '__tile', kind: 'run', a: from, b: { p: over.p, ...(over.top ? { top: over.top, i: over.i, n: over.n } : {}) }, h: c.h, auto: c.auto, ...tileLook(c) }, r = dist(from.p, over.p) < 2 ? null : solveRunTile(t, env, lines);
  const clash = !!r && tileClash(r.segs, null);
  set({ lrun: { from, over, ghost: r && !clash ? t : null, err: clash ? 'There are already tiles here' : !r && dist(from.p, over.p) >= 2 ? 'These two points are not joined by a wall' : null } });
}
let tileAt = 0;
function clickTile(over: TilePick | null) {
  const s = get(), { from } = s.lrun;
  if (s.lcfg.mode === 'over') { if (s.lrun.ghost) addTile(s.lrun.ghost); return; }
  if (!over) return;
  if (!from) { tileAt = performance.now(); set({ lrun: { ...TILE0, from: { p: over.p, ...(over.top ? { top: over.top, i: over.i, n: over.n } : {}) }, over } }); return; }
  if (performance.now() - tileAt < 350 && dist(from.p, over.p) < 2) return;
  aimTileRun(over);
  const { ghost } = get().lrun;
  if (ghost) addTile(ghost);
}
function addTile(t: SpaceTile) {
  pushUndo(); ensureTileLayer();
  const id = uid('q'); set(s => ({ tiles: [...s.tiles, { ...t, id }], sel: id, hover: null })); exitSpaceTool();
}
/** Üst parça: ışının değdiği seramik duvarı → parça onun üstünde; boşluğun kenarlarına, ortasına, davlumbazın ortasına yakalanır. */
function aimTileOver(ro: THREE.Vector3, rd: THREE.Vector3, tol: number, shift: boolean) {
  const s = get(), g = s.grab?.kind === 'tile' && s.grab.orig.kind === 'over' ? s.grab : null, o = g?.orig as SplashOver | undefined, c = s.lcfg, W = o?.w ?? c.ow, H = o?.h ?? c.oh, now = splashNow(), done = now.solved.filter(x => x.tile.id !== g?.id);
  if (!done.length) { if (!g) set({ lrun: { ...TILE0, err: s.tops.length ? 'Put the tiles on first — this piece goes on top of them' : 'Draw a worktop first — the tiles stand on it' } }); return; }
  let best: { k: number; seg: SplashSeg; u: number } | null = null;
  for (const x of done) for (const q of x.segs) {
    const N = new THREE.Vector3(q.n.x, 0, -q.n.y), den = rd.dot(N); if (den > -1e-5) continue;
    const k = w3(q.a, 0).sub(ro).dot(N) / den, p = ro.clone().addScaledVector(rd, k), u = dot(sub(v2(p.x, -p.z), q.a), q.d);
    if (k > 0 && u > -120 && u < q.L + 120 && p.y > q.z - 250 && p.y < q.z + q.h + Math.max(1500, H + 300) && (!best || k < best.k - 1)) best = { k, seg: q, u };
  }
  if (!best) { if (!g) set({ lrun: { ...TILE0 } }); return; }
  // Hat: aynı duvardaki sıranın boyu (üst üste konunca da alttaki sıra sınırdır).
  const q = best.seg, host = done.flatMap(x => (x.tile.kind === 'run' ? x.segs : [])).find(r => dot(r.n, q.n) > 0.99 && Math.abs(dot(sub(add(q.a, mul(q.d, best!.u)), r.a), r.n)) < 60 && (() => { const u = dot(sub(add(q.a, mul(q.d, q.L / 2)), r.a), r.d); return u > -1 && u < r.L + 1; })()) ?? q;
  const u0 = dot(sub(add(q.a, mul(q.d, best.u)), host.a), host.d), z0 = overBase(done, add(host.a, mul(host.d, u0)), host.n, 60)?.z ?? host.z + host.h, gap = gapAround(host, u0, z0, z0 + H, now.env.units), lim = (v: number) => clamp(v, Math.min(W / 2, host.L / 2), Math.max(host.L - W / 2, host.L / 2));
  let u = shift ? Math.round(u0) : Math.round(u0 / 10) * 10;
  if (!shift) { const at = [gap.mid, gap.open ? null : (gap.l + gap.r) / 2, gap.l + W / 2, gap.r - W / 2, host.L / 2].filter((v): v is number => v !== null).map(v => ({ v, k: Math.abs(v - u0) })).sort((a, b) => a.k - b.k)[0]; if (at && at.k < Math.max(tol * 3, 40)) u = at.v; else if (!gap.open && Math.abs(gap.r - gap.l - W) < 2) u = (gap.l + gap.r) / 2; }
  u = lim(u);
  const p = add(host.a, mul(host.d, u)), b = overBase(done, p, host.n, W), next: SplashOver = { ...(o ?? { id: '__tile', kind: 'over' as const, ...tileLook(c) }), c: p, n: host.n, w: W, h: H, z: b?.z ?? host.z + host.h };
  if (g) set({ tiles: s.tiles.map(t => (t.id === g.id ? next : t)) }); else set({ lrun: { ...TILE0, ghost: next } });
}
export function setTileCfg(p: Partial<SpaceState['lcfg']>) {
  const s = get(), mode = p.mode !== undefined && p.mode !== s.lcfg.mode;
  set({ lcfg: { ...s.lcfg, ...p } });
  if (mode && s.tool === 'tile') startSpaceTool('tile'); else if (s.tool === 'tile' && s.lcfg.mode === 'run') aimTileRun(s.lrun.over);
}
function patchTile(id: string, p: Partial<SplashRun> & Partial<SplashOver>) {
  const s = get(); if (!s.tiles.some(t => t.id === id)) return;
  pushUndo(); set({ tiles: s.tiles.map(t => (t.id === id ? { ...t, ...p } as SpaceTile : t)) });
}
/** Üst parçanın alttaki sıradaki yeri ve durduğu boşluk. */
function overPlace(t: SplashOver): { host: SplashSeg; u: number; z: number; gap: ReturnType<typeof gapAround> } | null {
  const now = splashNow(), host = now.solved.filter(x => x.tile.kind === 'run').flatMap(x => x.segs).find(r => dot(r.n, t.n) > 0.99 && Math.abs(dot(sub(t.c, r.a), r.n)) < 60 && (() => { const u = dot(sub(t.c, r.a), r.d); return u > -t.w / 2 && u < r.L + t.w / 2; })());
  if (!host) return null;
  const u = dot(sub(t.c, host.a), host.d), z = now.solved.find(x => x.tile.id === t.id)?.segs[0].z ?? t.z;
  return { host, u, z, gap: gapAround(host, u, z, z + t.h, now.env.units) };
}
/** Parçanın kenarından boşluğun kenarına mesafe yazıldı (l = hattın başı yanı). */
function setOverGap(id: string, side: 'l' | 'r', v: number) {
  const t = get().tiles.find(x => x.id === id), p = t?.kind === 'over' ? overPlace(t) : null; if (!t || t.kind !== 'over' || !p) return;
  const u = side === 'l' ? p.gap.l + v + t.w / 2 : p.gap.r - v - t.w / 2; if (Math.abs(u - p.u) > 0.01) patchTile(id, { c: add(p.host.a, mul(p.host.d, u)) });
}
/** Eni boşluk kadar olur ve boşluğa ortalanır. */
function fitOverGap(id: string) {
  const t = get().tiles.find(x => x.id === id), p = t?.kind === 'over' ? overPlace(t) : null; if (!t || !p || p.gap.open || p.gap.r - p.gap.l < 20) return;
  patchTile(id, { w: r2k(p.gap.r - p.gap.l), c: add(p.host.a, mul(p.host.d, (p.gap.l + p.gap.r) / 2)) });
}
// ── Evye (tezgahın parçası: Worktop.TopSink) ──
const writeSink = (id: string, fn: (s: TopSink) => TopSink) => set(st => ({ tops: st.tops.map(t => (t.sinks?.some(x => x.id === id) ? { ...t, sinks: t.sinks.map(x => (x.id === id ? fn(x) : x)) } : t)) }));
function sinkGrabCursor(raw: P2, tol: number, shift: boolean) {
  const g = get().grab;
  if (g?.kind !== 'sink') return;
  const s0 = g.orig.sinks!.find(x => x.id === g.id)!, { d, n } = sinkAxes(s0.dir), by = sub(raw, s0.p), q = (v: number) => (shift ? Math.round(v) : Math.round(v / 10) * 10), guides: [P2, P2][] = [];
  let u = dot(by, d); const v = q(dot(by, n));
  // Tekne dolabın ortasına yakalanır.
  const B = sinkInfo(s0.def).bowls, c = s0.p, off = (s0.flip ? -1 : 1) * (Math.min(...B.map(b => b.u - b.w / 2)) + Math.max(...B.map(b => b.u + b.w / 2))) / 2;
  const mid = shift ? undefined : modsNow().filter(m => inPoly(add(add(c, mul(d, u + off)), mul(n, v)), m.segs)).flatMap(m => { const us = m.segs.flat().map(p => dot(p, d)), k = (Math.min(...us) + Math.max(...us)) / 2 - dot(c, d); return [{ m, k: k - off }, { m, k }]; }).find(x => Math.abs(x.k - u) < tol);
  u = mid ? mid.k : q(u);
  if (mid) { const us = mid.m.segs.flat().map(p => dot(p, d)), k = (Math.min(...us) + Math.max(...us)) / 2, vs = mid.m.segs.flat().map(p => dot(p, n)); guides.push([add(mul(d, k), mul(n, Math.min(...vs))), add(mul(d, k), mul(n, Math.max(...vs)))]); }
  // Sığmadığı yere gitmez: önce iki yönde, olmazsa tek yönde kayar.
  for (const [a, b] of [[u, v], [u, 0], [0, v]]) { const next = { ...s0, p: add(s0.p, add(mul(d, a), mul(n, b))) }; if (sinkFits(g.orig, next, g.id)) { writeSink(g.id, () => next); set({ tguide: a === u ? guides : [] }); return; } }
}
/** Kenara uzaklık yazıldı. */
function setSinkGap(id: string, k: SinkSide, v: number): boolean {
  const f = sinkOf(get(), id); if (!f) return false;
  const g = sinkGaps(f.top, f.sink)[k], next = { ...f.sink, p: add(f.sink.p, mul(g.n, g.g - v)) };
  if (Math.abs(g.g - v) < 0.01 || !sinkFits(f.top, next, id)) return false;
  pushUndo(); writeSink(id, () => next); return true;
}
/** Damlalığın yanı: tekne yerinde kalır, damlalık öteki yana geçer; sığmazsa evye yerinde aynalanır. */
export function flipSink(id: string): boolean {
  const f = sinkOf(get(), id); if (!f) return false;
  const { d } = sinkAxes(f.sink.dir), B = sinkInfo(f.sink.def).bowls, off = (Math.min(...B.map(b => b.u - b.w / 2)) + Math.max(...B.map(b => b.u + b.w / 2))) / 2, k = f.sink.flip ? -1 : 1;
  for (const by of [2 * k * off, 0]) { const next: TopSink = { ...f.sink, flip: !f.sink.flip, p: add(f.sink.p, mul(d, by)) }; if (sinkFits(f.top, next, id)) { pushUndo(); writeSink(id, () => next); return true; } }
  return false;
}
/** Yerindeki evyeyi başka bir kayıtla değiştirir (tekne aynı yerde kalır; sığmazsa olmaz). */
export function swapSink(id: string, def: SceneItem): string | null {
  const f = sinkOf(get(), id); if (!f) return 'The sink is gone';
  const { d, n } = sinkAxes(f.sink.dir), g = sinkGaps(f.top, f.sink), mid = (x: SceneItem) => { const B = sinkInfo(x).bowls; return (Math.min(...B.map(b => b.u - b.w / 2)) + Math.max(...B.map(b => b.u + b.w / 2))) / 2; }, k = f.sink.flip ? -1 : 1;
  const front = (def.size[2] - f.sink.def.size[2]) / 2, du = Math.round(k * (mid(f.sink.def) - mid(def))), cp = JSON.parse(JSON.stringify(def)) as SceneItem;
  for (const a of [du, 0]) for (const b of [-front, 0, (g.f.g - g.b.g) / 2]) { const next: TopSink = { ...f.sink, def: cp, p: add(f.sink.p, add(mul(d, a), mul(n, b))) }; if (sinkFits(f.top, next, id)) { pushUndo(); writeSink(id, () => next); return null; } }
  return `${def.name} does not fit there`;
}
/** Işının gösterdiği dolap (tezgahın üstünden de gösterilir) ve onun üstündeki tezgahta evyenin iki yöndeki yeri. */
export function aimSink(ro: [number, number, number], rd: [number, number, number], def: SceneItem): { ask: SinkAsk | null; text: string; mod: string | null } {
  const s = get(), tops = s.show.top === false ? [] : s.tops, rc = new THREE.Raycaster(new THREE.Vector3(...ro), new THREE.Vector3(...rd).normalize()), mods = modsNow();
  if (!s.tops.length) return { ask: null, mod: null, text: 'There is no worktop yet — draw one first: Space › Worktop' };
  const hm = rc.intersectObjects(mods.map(m => m.mesh), false)[0], r = rc.ray;
  const ht = tops.flatMap(t => { const k = (t.z + t.t - r.origin.y) / r.direction.y, p = v2(r.origin.x + r.direction.x * k, -(r.origin.z + r.direction.z * k)); return k > 0 && r.direction.y < 0 && inMass(topMass({ ...t, sinks: undefined }), p) ? [{ t, k, p }] : []; }).sort((a, b) => a.k - b.k)[0];
  let mod = hm ? mods.find(m => m.mesh === hm.object) ?? null : null, top: SpaceTop | null = null, p = hm ? v2(hm.point.x, -hm.point.z) : v2(0, 0);
  const sits = (t: SpaceTop, m: RunMod) => t.z > m.y1 - 60 && t.z < m.y1 + 200;
  if (ht && (!hm || ht.k <= hm.distance + 1)) { top = ht.t; p = ht.p; mod = mods.find(m => sits(ht.t, m) && inPoly(p, m.segs)) ?? null; }
  else if (mod) { const m = mod, over = tops.filter(t => sits(t, m)).map(t => { const e = topOutline(t.sh).outer.map((a, i, l): [P2, P2] => [a, l[(i + 1) % l.length]]); return { t, k: inPoly(m.c, e) ? 1e9 : m.segs.filter(([a, b]) => inPoly(mul(add(a, b), 0.5), e)).length }; }).filter(x => x.k > 0).sort((a, b) => b.k - a.k)[0]; top = over?.t ?? null; }
  if (!mod && !top) return { ask: null, mod: null, text: 'Point at the cabinet the sink goes over' };
  if (!top) return { ask: null, mod: mod!.id, text: 'No worktop on this cabinet — draw one first: Space › Worktop' };
  // Öne bakan yön: dolabın önü (köşe dolabında bakana dönük olanı); dolapsız tezgahta (ada) bakana dönük uzun kenar.
  const eye = v2(-r.direction.x, r.direction.z), nt = leftN(topSize(top).d), face = mod?.fronts.length ? [...mod.fronts].sort((a, b) => dot(b, eye) - dot(a, eye))[0] : dot(nt, eye) > 0 ? nt : mul(nt, -1);
  const pose = (flip: boolean) => { const q = solveSink(top!, def, face, { mod: mod ?? undefined, p }, flip); return typeof q === 'string' ? q : { topId: top!.id, ...q } as SinkPose; };
  const hand = sinkInfo(def).hand, R = pose(false), L = hand ? pose(true) : null, ok = typeof R !== 'string' || (L && typeof L !== 'string');
  if (!ok) return { ask: null, mod: mod?.id ?? null, text: R as string };
  const l = L && typeof L !== 'string' ? L : null, rr = typeof R !== 'string' ? R : null;
  return { mod: mod?.id ?? null, ask: { l, r: rr, why: typeof R === 'string' ? R : typeof L === 'string' ? L : null, show: rr ? 'r' : 'l' }, text: mod && bowlWider(def, face, mod) ? 'The bowl is wider than this cabinet — its sides will be cut · click to place it' : mod ? 'Over this cabinet · click to place it' : 'Here on the worktop · click to place it' };
}
/** Evyenin dünyadaki duruşu (parça çerçevesi → dünya) ve tezgahta açılacak hat. */
function sinkMatrix(t: Pick<SpaceTop, 'z' | 't'>, s: Pick<TopSink, 'def' | 'p' | 'dir' | 'flip'>): THREE.Matrix4 {
  const { d, n } = sinkAxes(s.dir), i = sinkInfo(s.def), y = (i.under ? t.z : t.z + t.t + i.above) - s.def.size[1] / 2, k = s.flip ? -1 : 1;
  return new THREE.Matrix4().makeBasis(new THREE.Vector3(d.x * k, 0, -d.y * k), new THREE.Vector3(0, 1, 0), new THREE.Vector3(n.x, 0, -n.y)).setPosition(s.p.x, y, -s.p.y);
}
export function sinkGhost(def: SceneItem, q: SinkPose): { m: THREE.Matrix4; cut: THREE.Vector3[][] } | null {
  const t = get().tops.find(x => x.id === q.topId);
  return t ? { m: sinkMatrix(t, { def, ...q }), cut: sinkCuts({ def, ...q }).map(P => [...P, P[0]].map(p => w3(p, t.z + t.t + 1))) } : null;
}
export function placeSink(def: SceneItem, q: SinkPose): string | null {
  const t = get().tops.find(x => x.id === q.topId); if (!t) return null;
  const sink: TopSink = { id: uid('k'), def: JSON.parse(JSON.stringify(def)) as SceneItem, p: q.p, dir: q.dir, ...(q.flip ? { flip: true } : {}) };
  pushUndo(); set(s => ({ tops: s.tops.map(x => (x.id === t.id ? { ...x, sinks: [...(x.sinks ?? []), sink] } : x)), sel: sink.id, hover: null }));
  return sink.id;
}
/** Dolapların evye için kesilmesi: teknelerin yeri değişince (evye ya da dolap oynayınca) yalnız etkilenen dolabın panelleri yeniden kesilir. */
let wellTops: SpaceTop[] | null = null, wellNow: { defs: SceneItem[]; wells: SinkWell[] } = { defs: [], wells: [] }, wellT: ReturnType<typeof setTimeout> | null = null;
const wellSeen = new Map<string, string>();
setTopSinkSource(() => {
  const s = get(), tops = s.tops;
  if (tops !== wellTops && !(s.grab || s.move)) {
    wellTops = tops;
    const wells = tops.flatMap(t => { const bad = sinkHoles(t).bad; return (t.sinks ?? []).filter(k => !bad.has(k.id)).flatMap(k => { const i = sinkInfo(k.def), y1 = t.z + 1, y0 = (i.under ? t.z : t.z + t.t + i.above) - k.def.size[1]; return y1 - y0 < 2 ? [] : sinkBowls(k, 8).map(P => ({ pts: P.map((p): [number, number] => [p.x, -p.y]), y0, y1 })); }); });
    wellNow = { defs: tops.flatMap(t => (t.sinks ?? []).map(k => k.def)), wells: JSON.stringify(wells) === JSON.stringify(wellNow.wells) ? wellNow.wells : wells };
  }
  return wellNow;
});
function syncWells() {
  wellT = null;
  const st = useAppStore.getState(), s = get();
  if (st.engineBusy || s.grab || s.move) { pokeWells(400); return; }
  for (const b of st.shapes) {
    if (b.type === 'panel' || !b.geometry) continue;
    const sig = wellCuts(b).map(c => c.key).join(';'), was = wellSeen.get(b.id) ?? '';
    if (sig === was) continue;
    if (sig) wellSeen.set(b.id, sig); else wellSeen.delete(b.id);
    void requestRebuild(b.id, { connectorsOnly: true }).catch(e => console.warn('[YAGO][EVYE] dolap kesilemedi:', e));
  }
}
const pokeWells = (ms = 120) => { if (!wellT) wellT = setTimeout(syncWells, ms); };
/** Aksesuarlar tezgahın üstünde dursun (Items): kutusu, CatalogService.ModBox biçiminde. */
export function worktopBoxes(): { id: string; o: [number, number, number]; a: number; box: number[] }[] {
  const s = get();
  return (s.show.top === false ? [] : s.tops).map(t => { const z = topSize(t), o = add(z.o, mul(leftN(z.d), z.W)); return { id: t.id, o: [o.x, t.z, -o.y], a: t.rot * RAD, box: [0, 0, 0, z.L, t.t, z.W] }; });
}

// ── Yakalama + imleç ──
function findSnap(raw: P2, tol: number, base: P2 | null, exW: Set<string>, exN: Set<string>, g: Graph, extra: P2[], pts: Snap[] = [], more: [P2, P2][] = []): Snap | null {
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
  for (const [p, q] of more) {   // tezgah: dolap izleri ve öteki tezgahlar
    if (on.endpoint) { take({ kind: 'endpoint', p }, 0); take({ kind: 'endpoint', p: q }, 0); }
    if (on.midpoint) take({ kind: 'midpoint', p: mul(add(p, q), 0.5) }, 1);
    if (on.nearest) take({ kind: 'nearest', p: closestOnSeg(raw, p, q) }, 3);
  }
  for (const sp of pts) if (on[sp.kind] !== false) take(sp, sp.kind === 'midpoint' ? 1 : 0);   // kolon merkezi / yüz ortası, kiriş ucu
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
  if (s.tool === 'column' || s.grab?.kind === 'col') { colCursor(raw, tol, shift); return; }
  if (s.tool === 'beam' || s.grab?.kind === 'beamMove') { beamCursor(raw, tol, shift); return; }
  if (s.grab?.kind === 'wall') { wallShiftCursor(raw); return; }
  if (s.tool === 'split' && !s.move && !s.grab) { splitCursor(raw, tol, shift); return; }
  if ((isOpenTool(s.tool) && !s.move && !s.grab) || s.grab?.kind === 'open') { openCursor(raw, tol, shift); return; }
  if (s.grab?.kind === 'top') { topGrabCursor(raw, tol, shift); return; }
  if (s.grab?.kind === 'sink') { sinkGrabCursor(raw, tol, shift); return; }
  if (s.tool === 'tile' || s.grab?.kind === 'tile') return;
  if (s.tool === 'top' && s.tcfg.mode === 'run') return;
  if (!s.tool && !s.move && !s.grab) return;
  const free = s.tool === 'top';
  const bg = s.grab?.kind === 'beam' ? s.grab : null;
  const base = s.move ? s.move.anchor : bg ? (bg.end === 'a' ? bg.orig.b : bg.orig.a) : free ? s.tpts[s.tpts.length - 1] ?? null : s.chain ? s.chain.pts[s.chain.pts.length - 1] : null;
  const exW = new Set<string>(), exN = new Set<string>();
  if (s.move) { exN.add(s.move.nodeId); for (const w of s.walls) if (w.a === s.move.nodeId || w.b === s.move.nodeId) exW.add(w.id); }
  const locked = s.dyn.len !== null || s.dyn.ang !== null;
  // Kiriş ucu taşınırken: kolon merkezleri / yüz ortaları ve öteki kirişlerin uçları da yakalanır.
  const pts: Snap[] = [];
  if (bg) {
    for (const c of s.cols) {
      pts.push({ kind: 'center', p: c.c });
      const P = colPoly(c);
      P.forEach((p, i) => pts.push({ kind: 'midpoint', p: mul(add(p, P[(i + 1) % 4]), 0.5) }));
    }
    for (const b of s.beams) if (b.id !== bg?.id) pts.push({ kind: 'endpoint', p: b.a }, { kind: 'endpoint', p: b.b });
  }
  // Duvar çizerken serbest duvar ucuna yaklaşınca (geniş tolerans) "birleştir" yakalaması öteki yakalamaların önüne geçer.
  const join = s.tool === 'wall' && !locked ? findJoin(raw, tol * 1.8, s) : null;
  const snap = join ?? (locked ? null : findSnap(raw, tol, base, exW, exN, { nodes: s.nodes, walls: s.walls }, free ? s.tpts : s.chain ? s.chain.pts : [], pts, free ? topLines(null) : []));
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
  // Kiriş ucu: kiriş yönünde kısalır / uzar (yön korunur) — imleç / yakalanan nokta kiriş eksenine izdüşürülür.
  if (bg) {
    const o = bg.orig, fix = bg.end === 'a' ? o.b : o.a, u = unit(sub(bg.end === 'a' ? o.a : o.b, fix)), q = add(fix, mul(u, Math.max(10, dot(sub(p, fix), u))));
    set(st => ({ beams: st.beams.map(b => (b.id === bg.id ? { ...b, [bg.end]: q } : b)), cursor: st.cursor ? { ...st.cursor, p: q } : st.cursor }));
  }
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
  const s = get(), base = s.cursor?.base ?? (s.move ? s.move.anchor : s.chain ? s.chain.pts[s.chain.pts.length - 1] : null);
  if (!base) return;
  let p = s.cursor?.p;
  if (!p || !lastRaw) { const a = (s.dyn.ang ?? 0) * RAD; p = add(base, mul(dirOf(a), s.dyn.len ?? 0)); }
  if (s.move) { if (s.cursor) commitMove(); return; }
  if (s.grab) { if (s.cursor) commitGrab(); return; }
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
  else if (s.grab) commitGrab();
  else if (s.tool === 'top') finishTop();
  else if (s.chain) exitSpaceTool();   // dizi biter → duvar komutu da biter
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
  if (s.grab) { cancelGrab(); return; }
  exitSpaceTool();   // süren dizi varsa çizilen duvarlar kalır, komut biter
}
function backKey() {
  const s = get();
  if (s.dyn.typed) { set({ dyn: { ...s.dyn, typed: s.dyn.typed.slice(0, -1) } }); return; }
  if (s.tool === 'top') { set({ tpts: s.tpts.slice(0, -1) }); refreshCursor(); return; }
  if (s.chain && !s.move) spaceUndo();
}
/** Başka bir araç (çizim komutu, ölçü, panel yerleştirme / taşıma …) sürerken duvar seçimi devreye girmez. */
function otherBusy(): boolean {
  const d = useDraft.getState();
  if (d.cmd || d.planePick || d.activePlane !== 'ground' || dimActive() || (d.matOpen && !!useMats.getState().tool) || d.catPlacing) return true;
  const a = useAppStore.getState();
  return !!(a.panelMoveMode || a.panelRotateMode || a.faceExtrudeMode || a.raycastMode || a.volumePickMode || a.doorPickMode || a.backPickMode
    || a.plinthPickMode || a.quickBodyMode || a.drawerEdit || a.focusId || a.drawerFit || a.hingeFit || a.liftFit || a.hangerFit);
}
/* Klavye: modül yüklenirken pencereye YAKALAMA aşamasında bağlanır → komut satırının (Terminal) ve sahnenin dinleyicilerinden önce çalışır.
   Araç sürerken rakamlar dinamik girişe, Enter / Boşluk / Tab / Esc / C araca gider; F8 / F3 / F10 Terminal'de kalır (imleç kendini tazeler). */
function onKeyDown(e: KeyboardEvent) {
  const s = get(), t = e.target as HTMLElement | null;
  const inField = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  const ctrl = e.ctrlKey || e.metaKey, k = e.key;
  if (!s.tool && !s.move && !s.grab) {
    if (inField || e.altKey) return;
    const dr = useDraft.getState(), open = dr.spaceOpen;
    // Çizim (Sketch) sürerken tuşlar çizimindir; duvar / kolon / kiriş yüzünde çizimin geri alınacak adımı kalmadıysa son uygulanan adım geri alınır.
    if (dr.activePlane !== 'ground' || dr.cmd || dr.planePick) {
      const z = k.toLowerCase() === 'z', on = ctrl && !dr.cmd && !dr.session && dr.planes.some(p => p.id === dr.activePlane && p.spaceId);
      if (on && z && !e.shiftKey && !dr.undoStack.length && s.undo.length) { eat(); spaceUndo(); }
      else if (on && (z ? e.shiftKey : k.toLowerCase() === 'y') && !dr.redoStack.length && s.redo.length) { eat(); spaceRedo(); }
      return;
    }
    if (s.sel && k === 'Delete') { eat(); deleteItem(s.sel); return; }
    if (s.sel && k === 'Escape') { eat(); selectWall(null); return; }
    // Aksesuar paneli açıkken (evye oradan konur, silinir) son adım evyeyse o da buradan geri alınır.
    const only = (u?: Snapshot) => !!u && dr.accOpen && u.walls === s.walls && u.nodes === s.nodes && u.cols === s.cols && u.beams === s.beams && u.opens === s.opens && u.tiles === s.tiles && u.tops?.length === s.tops.length;
    if (ctrl && (open || s.sel || only(e.shiftKey || k.toLowerCase() === 'y' ? s.redo[s.redo.length - 1] : s.undo[s.undo.length - 1]))) {
      const z = k.toLowerCase() === 'z', y = k.toLowerCase() === 'y';
      if (z && !e.shiftKey && s.undo.length) { eat(); spaceUndo(); }
      else if ((y || (z && e.shiftKey)) && s.redo.length) { eat(); spaceRedo(); }
    }
    return;
  }
  if (inField || /^F\d+$/.test(k)) return;
  if (ctrl) {
    const l = k.toLowerCase();
    if (l === 'z') { eat(); if (s.move) cancelMove(); else if (s.grab) cancelGrab(); else if (s.tool === 'top' && s.tpts.length) backKey(); else spaceUndo(); }
    else if (l === 'y') { eat(); spaceRedo(); }
    return;
  }
  if (e.altKey) return;
  // Duvar kaydırma: yazılan değer = kayma (+ içeri, − dışarı); Enter uygular, Esc vazgeçer.
  if (s.grab?.kind === 'wall') {
    const g = s.grab;
    // Referans karşı yüz varsa yazılan değer KARŞI İÇ MESAFEDİR; yoksa kayma (+ içeri, − dışarı).
    const to = (v: number) => (g.gap0 !== null ? g.gap0 - Math.max(0, v) : v);
    if (/^[0-9.,]$/.test(k) || (k === '-' && g.gap0 === null)) { eat(); const typed = g.typed + (k === ',' ? '.' : k), v = parseFloat(typed); set({ grab: { ...g, typed } }); if (isFinite(v)) applyShift(to(v)); return; }
    if (k === 'Backspace') { eat(); const typed = g.typed.slice(0, -1), v = parseFloat(typed); set({ grab: { ...g, typed } }); applyShift(isFinite(v) ? to(v) : 0); return; }
    if (k === 'Enter' || k === ' ') { eat(); commitGrab(); return; }
    if (k === 'Escape') { eat(); cancelGrab(); return; }
    if (k.length === 1 || k === 'Delete' || k === 'Tab') eat();
    return;
  }
  // Bölücü aracı: rakamlar mesafe, Tab öteki uçtan ölçer, Enter böler.
  if (s.tool === 'split' && !s.move && !s.grab) {
    if (/^[0-9.,]$/.test(k)) { eat(); set({ styped: s.styped + (k === ',' ? '.' : k) }); refreshCursor(); return; }
    if (k === 'Backspace') { eat(); set({ styped: s.styped.slice(0, -1) }); refreshCursor(); return; }
    if (k === 'Tab') { eat(); set({ sflip: !s.sflip }); refreshCursor(); return; }
    if (k === 'Enter' || k === ' ') { eat(); placeSplit(); refreshCursor(); return; }
    if (k === 'Escape') { eat(); if (s.styped) { set({ styped: '' }); refreshCursor(); } else exitSpaceTool(); return; }
    if (k.length === 1 || k === 'Delete') eat();
    return;
  }
  // Kapı / pencere aracı: rakamlar yan mesafe, Tab öteki uçtan ölçer, Enter yerleştirir / onaylar, Esc onaydan geri döner.
  if (isOpenTool(s.tool) && !s.move && !s.grab) {
    if (s.opend) {
      if (k === 'Enter' || k === ' ') { eat(); confirmOpen(); return; }
      if (k === 'Escape') { eat(); cancelOpenPending(); return; }
      if (s.tool === 'door' && (k === 'i' || k === 'I' || k === 'o' || k === 'O')) { eat(); setPending({ swing: k.toLowerCase() === 'i' ? 'in' : 'out' }); return; }
      if (s.tool === 'door' && (k === 'l' || k === 'L' || k === 'r' || k === 'R')) { eat(); setPending({ hand: k.toLowerCase() === 'l' ? 'l' : 'r' }); return; }
      if (k.length === 1 || k === 'Tab' || k === 'Delete') eat();
      return;
    }
    if (/^[0-9.,]$/.test(k)) { eat(); set({ otyped: s.otyped + (k === ',' ? '.' : k) }); refreshCursor(); return; }
    if (k === 'Backspace') { eat(); set({ otyped: s.otyped.slice(0, -1) }); refreshCursor(); return; }
    if (k === 'Tab') { eat(); set({ oflip: !s.oflip }); refreshCursor(); return; }
    if (k === 'Enter' || k === ' ') { eat(); placeOpen(); return; }
    if (k === 'Escape') { eat(); if (s.otyped) { set({ otyped: '' }); refreshCursor(); } else exitSpaceTool(); return; }
    if (k.length === 1 || k === 'Delete') eat();
    return;
  }
  if (s.tool === 'tile') {
    if (k === 'Escape' || k === 'Backspace') { eat(); if (s.lrun.from) set({ lrun: { ...TILE0, over: s.lrun.over } }); else exitSpaceTool(); return; }
    if (k === 'Enter' && s.lrun.ghost) { eat(); addTile(s.lrun.ghost); return; }
    if (k.length === 1 || k === 'Delete' || k === 'Enter' || k === 'Tab') eat();
    return;
  }
  // Tezgah gösterme kipi: Esc / Backspace başlangıcı bırakır, sonra araçtan çıkar.
  if (s.tool === 'top' && s.tcfg.mode === 'run') {
    if (k === 'Escape' || k === 'Backspace') { eat(); if (s.trun.from) set({ trun: { ...RUN0, over: s.trun.over } }); else exitSpaceTool(); return; }
    if (k === 'Enter' && s.trun.res) { eat(); addTop(s.trun.res.poly, s.trun.res.z, s.trun.res.rot); return; }
    if (k.length === 1 || k === 'Delete' || k === 'Enter' || k === 'Tab') eat();
    return;
  }
  if (s.grab?.kind === 'open' || s.grab?.kind === 'top' || s.grab?.kind === 'sink' || s.grab?.kind === 'tile') {
    if (k === 'Enter' || k === ' ') { eat(); commitGrab(); return; }
    if (k === 'Escape') { eat(); cancelGrab(); return; }
    if (k.length === 1 || k === 'Delete' || k === 'Tab') eat();
    return;
  }
  // Kolon / kiriş aracı: R çevirir (kolon: en ↔ derinlik, kiriş: öteki açıklık yönü); rakam girişi yok.
  if (s.tool === 'column' || s.tool === 'beam' || s.grab?.kind === 'col' || s.grab?.kind === 'beamMove') {
    if (k === 'r' || k === 'R') {
      eat();
      if (s.tool === 'column') setColumnCfg({ rot: s.ccfg.rot ? 0 : 90 }); else if (s.tool === 'beam') setBeamCfg({ rot: s.bcfg.rot ? 0 : 90 });
      return;
    }
    if (k === 'Escape') { eat(); escKey(); return; }
    if (k.length === 1 || k === 'Delete' || k === 'Enter' || k === 'Tab') eat();
    return;
  }
  if (/^[0-9.,]$/.test(k) || k === '-') { eat(); set({ dyn: { ...s.dyn, typed: s.dyn.typed + k } }); return; }
  if (k === 'Backspace') { eat(); backKey(); return; }
  if (k === 'Tab') { eat(); tabKey(); return; }
  if (k === 'Enter' || k === ' ') { eat(); enterKey(); return; }
  if (k === 'Escape') { eat(); escKey(); return; }
  if ((k === 'c' || k === 'C') && s.chain && s.chain.pts.length >= 3) { eat(); closeChain(); return; }
  if ((k === 'c' || k === 'C') && s.tpts.length >= 3) { eat(); finishTop(); return; }
  if (k.length === 1 || k === 'Delete') eat();   // öteki harfler komut satırına gitmesin
}
// Backspace burada Esc değildir: yazılmış değer silinir · konmuş duvar noktası geri alınır (nokta kalmayınca yine Esc).
backspaceBusy.add(() => { const s = get(); return !!s.dyn.typed || (s.grab?.kind === 'wall' && !!s.grab.typed) || (s.tool === 'split' && !!s.styped) || (isOpenTool(s.tool) && !s.opend && !!s.otyped) || (s.tool === 'wall' && !!s.chain && !s.move && !s.grab) || (s.tool === 'top' && (!!s.trun.from || s.tpts.length > 0)); });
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
  if (!s.tool && !s.move && !s.grab) { if (guideOn) { guideOn = false; app.setSceneExStatus(null); } return; }
  const n = s.chain?.pts.length ?? 0;
  const g: SceneToolStatus = s.grab?.kind === 'wall'
    ? { label: 'Move wall', type: null, steps: ['Grip', 'Place'], step: 1,
      text: s.grab.gap0 !== null ? 'Move the wall — the distance to the opposite wall updates. Or type that distance' : 'Move the wall — or type a distance (− = outward)',
      keys: [gk('Click', 'place'), gk('Enter', 'apply'), gk('Esc', 'cancel')] }
    : s.grab?.kind === 'col'
    ? { label: 'Column', type: null, steps: ['Grip', 'Place'], step: 1, text: 'Move the column — it turns and sits against a wall face, corner or another column',
      keys: [gk('Click', 'place'), gk('Shift', 'free'), gk('Esc', 'cancel')] }
    : s.grab?.kind === 'beam' ? { label: 'Beam end', type: null, steps: ['Grip', 'Place'], step: 1, text: 'Move the beam end — click to place, or type a length (Tab: angle)',
      keys: [gk('Click', 'place'), gk('Tab', 'length ↔ angle'), gk('F8', 'ortho'), gk('Esc', 'cancel')] }
    : s.tool === 'column' ? { label: 'Column', type: null, steps: ['Place'], step: 0,
      text: 'Click to place — near a wall it turns and sits against the face, into corners and next to other columns',
      keys: [gk('Click', 'place'), gk('R', 'turn 90°'), gk('Shift', 'free'), gk('Esc', 'cancel')] }
    : s.grab?.kind === 'beamMove' ? { label: 'Beam', type: null, steps: ['Grip', 'Place'], step: 1, text: 'Move the beam — it spans between the supports under the cursor',
      keys: [gk('Click', 'place'), gk('Shift', 'free'), gk('Esc', 'cancel')] }
    : s.tool === 'beam' ? { label: 'Beam', type: null, steps: ['Place'], step: 0,
      text: 'Point between two walls / columns — the beam finds its length; click to place',
      keys: [gk('Click', 'place'), gk('R', 'other direction'), gk('Shift', 'free'), gk('Esc', 'cancel')] }
    : s.grab?.kind === 'open' ? { label: s.grab.orig.kind === 'door' ? 'Door' : 'Window', type: null, steps: ['Grip', 'Place'], step: 1,
      text: 'Move it along the wall — or onto another wall. Click to place', keys: [gk('Click', 'place'), gk('Shift', '1 mm'), gk('Esc', 'cancel')] }
    : s.grab?.kind === 'top' ? { label: 'Worktop', type: null, steps: ['Grip', 'Place'], step: 1,
      text: s.grab.i !== null ? 'Move the edge — it stops at walls, cabinets and other worktops. Click to place' : 'Move the worktop — it sits against walls, cabinets and other worktops. Click to place',
      keys: [gk('Click', 'place'), gk('Shift', '1 mm, no snap'), gk('Esc', 'cancel')] }
    : s.grab?.kind === 'sink' ? { label: 'Sink', type: null, steps: ['Grip', 'Place'], step: 1, text: 'Move the sink on the worktop. Click to place', keys: [gk('Click', 'place'), gk('Shift', '1 mm, no snap'), gk('Esc', 'cancel')] }
    : s.grab?.kind === 'tile' ? { label: 'Tiles', type: null, steps: ['Grip', 'Place'], step: 1, text: s.grab.end ? 'Move the end along the wall — it catches the worktop points. Click to place' : 'Move the piece along the tiles — it catches the gap between the cabinets. Click to place',
      keys: [gk('Click', 'place'), gk('Shift', '1 mm, no snap'), gk('Esc', 'cancel')] }
    : s.tool === 'tile' && s.lcfg.mode === 'over' ? { label: 'Tiles', type: null, steps: ['Size', 'Place'], step: 1, text: 'Point at the tiles — the piece sits on top of them. Click to place', keys: [gk('Click', 'place'), gk('Shift', '1 mm, no snap'), gk('Esc', 'cancel')] }
    : s.tool === 'tile' ? { label: 'Tiles', type: null, steps: ['First point', 'Last point'], step: s.lrun.from ? 1 : 0, text: s.lrun.from ? 'Click the point where the tiles end — they turn the corners by themselves' : 'Click the point of the worktop where the tiles start',
      keys: s.lrun.from ? [gk('Click', 'place'), gk('Esc', 'other start')] : [gk('Click', 'start here'), gk('Esc', 'cancel')] }
    : s.tool === 'top' && s.tcfg.mode === 'run' ? { label: 'Worktop', type: null, steps: ['Start cabinet', 'End'], step: s.trun.from ? 1 : 0,
      text: s.trun.from ? 'Click where it ends — a wall, a cabinet or another worktop' : 'Click the cabinet where the worktop starts',
      keys: s.trun.from ? [gk('Click', 'place'), gk('Esc', 'other start')] : [gk('Click', 'start here'), gk('Esc', 'cancel')] }
    : s.tool === 'top' ? { label: 'Worktop', type: null, steps: ['Start', 'Next point', 'Close'], step: s.tpts.length ? 1 : 0,
      text: s.tpts.length ? 'Next point — type a length, Tab for the angle' : 'Click the first corner of the worktop',
      keys: [...(s.tpts.length >= 3 ? [gk('Enter', 'close')] : []), ...(s.tpts.length ? [gk('Tab', 'length ↔ angle'), gk('Backspace', 'undo point')] : []), gk('F8', 'ortho'), gk('Esc', 'cancel')] }
    : isOpenTool(s.tool) ? { label: s.tool === 'door' ? 'Door' : 'Window', type: null, steps: ['Wall', 'Confirm'], step: s.opend ? 1 : 0,
      text: s.opend ? (s.tool === 'door' ? 'Opens inward or outward? Then Place' : 'Height from the floor? Then Place')
        : `Point at a wall — click to put the ${s.tool} there, or type the side distance`,
      keys: s.opend ? [gk('Enter', 'place'), ...(s.tool === 'door' ? [gk('I / O', 'in / out'), gk('L / R', 'hinge')] : []), gk('Esc', 'back')]
        : [gk('Tab', 'measure from other end'), gk('Enter', 'place'), gk('Shift', '1 mm'), gk('Esc', 'cancel')] }
    : s.tool === 'split' ? { label: 'Split', type: null, steps: ['Point', 'Split'], step: 0,
      text: 'Click a wall to split it — or type the distance, Enter. Click a ↕ height to slope the wall',
      keys: [gk('Tab', 'measure from other end'), gk('Enter', 'split'), gk('Shift', '1 mm'), gk('Esc', 'exit')] }
    : s.move
    ? { label: 'Wall node', type: null, steps: ['Grip', 'Place'], step: 1, text: 'Move the node — click to place, or type a length (Tab: angle) and press Enter',
      keys: [gk('Click', 'place'), gk('Tab', 'length ↔ angle'), gk('F8', 'ortho'), gk('Esc', 'cancel')] }
    : !n ? { label: 'Wall', type: null, steps: ['Start', 'Next point', 'Finish'], step: 0, text: 'Click the start point of the wall',
      keys: [gk('F8', 'ortho'), gk('F3', 'snap'), gk('Esc', 'cancel')] }
    : { label: 'Wall', type: null, steps: ['Start', 'Next point', 'Finish'], step: 1,
      text: `Next point — type a length, Tab for the angle${n >= 3 ? ' · C closes the room' : ''}`,
      keys: [gk('Enter', 'finish'), gk('Tab', 'length ↔ angle'), gk('Backspace', 'undo point'), ...(n >= 3 ? [gk('C', 'close')] : []), gk('Esc', 'finish')] };
  guideOn = true;
  app.setSceneExStatus(g);
}
useSpace.subscribe((a, b) => {
  if (a.tool !== b.tool || a.move !== b.move || !a.grab !== !b.grab || a.chain?.pts.length !== b.chain?.pts.length || a.opend !== b.opend || !a.trun.from !== !b.trun.from || a.tpts.length !== b.tpts.length || a.tcfg.mode !== b.tcfg.mode || a.lcfg.mode !== b.lcfg.mode || !a.lrun.from !== !b.lrun.from) syncGuide();
});
/* KERTİK (NotchService): kolon / kiriş dolabın içine giriyorsa dolap kendiliğinden kertilir. Mekân engelleri dünya koordinatında verir
   (plan y → dünya −z); kolon / kiriş eklenince, taşınınca, ölçüsü değişince, silinince (geri al / yinele dahil) kertikler yeniden eşitlenir.
   Tutamakla taşınırken beklenir, yerine konunca hemen (fare tuşu basılıyken de eşitleme başlamaz — NotchService.requestNotchSync). */
// ── DUVAR BLOĞUNUN PLANI (Goker, 27 Ara 2026: "duvarı üstten Sketch modunda tüm duvar bloğunu tek sefer seçip düzenleyebileyim, noktalardan
//    sketch kullanabileyim") ──
/* Çizim, duvarların İÇ YÜZ çizgileridir (kural: çizilen nokta mekânın içi, kalınlık arkaya). Her değişiklikte duvarlar BAŞLANGIÇ hâlinden yeniden
   kurulur: çizgi → duvar eşlemesi (kimlik, kalınlık, yükseklik, adımlar korunur) → iç taraf → eksen → ortak uçlar düğüm → dayanan uç T birleşimi.
   Kapı / pencere, kolon ve kirişler duvarlarıyla birlikte gider. Kaydedince tek geri alma adımıdır. */
type PEnd = 'a' | 'b';
type PSeg = { ent: string; j: number; n: number; p: P2; q: P2; w: string; left: boolean | null; pts: P2[] };
type PLast = { p: P2; q: P2; left: boolean };
let plan: {
  base: Snapshot; ids: Set<string>; pool: Map<string, SpaceWall>; first: { wall: string; left: boolean }[][] | null; patched: boolean;
  /** duvarın başlangıçtaki iç yüzü (a, b ucu) ve ekseni */ was: Map<string, { a: P2; b: P2; A: P2; B: P2; na: string; nb: string; t: number }>;
  /** duvarın son bilinen çizgisi · nesne biçimi → duvarları · dayanan uç → dayandığı duvar (+ ucun o duvar kayarken aldığı yerler: sürükleme sürerken çizgi eski yerinden yeniden gelir) */
  last: Map<string, PLast>; seen: Map<string, { v: P2[]; r: { wall: string; left: boolean }[] }>; prev: Set<string>; host: Map<string, { wall: string; at: P2[] }>;
  segs: PSeg[];
} | null = null;
const blockOf = (walls: SpaceWall[], id: string): SpaceWall[] => {
  const nodes = new Set<string>(), out = new Set(walls.filter(w => w.id === id));
  out.forEach(w => { nodes.add(w.a); nodes.add(w.b); });
  for (let n = -1; n !== out.size;) { n = out.size; for (const w of walls) if (!out.has(w) && (nodes.has(w.a) || nodes.has(w.b))) { out.add(w); nodes.add(w.a); nodes.add(w.b); } }
  return walls.filter(w => out.has(w));
};
/** Duvarın a ucu çizginin başında mı: iç yüz çizginin solunda ve duvarın a → b solunda ise yönler aynıdır. */
const aFirst = (w: SpaceWall, left: boolean) => left === ((w.inner ?? 1) > 0);
const lineOff = (p: P2, q: P2, x: P2) => cross(unit(sub(q, p)), sub(x, p));   // x'in p → q doğrusuna işaretli uzaklığı (+ sol)
function planOpen(ids: string[]): Shape2[] {
  const s = get(), g = { nodes: s.nodes, walls: s.walls }, ol = outlines(g);
  exitSpaceTool();
  const segs: { w: string; p: P2; q: P2 }[] = [];
  plan = { base: snapshot(), ids: new Set(), pool: new Map(), first: [], patched: false, was: new Map(), last: new Map(), seen: new Map(), prev: new Set(), host: new Map(), segs: [] };
  for (const w of s.walls) {
    const f = ids.includes(w.id) ? innerFace(g, w, ol.get(w.id)) : null;
    if (!f || f.L < 1) continue;
    const inner = innerSide(g, w);
    plan.ids.add(w.id); plan.pool.set(w.id, { ...w, inner });
    plan.was.set(w.id, { a: f.p, b: f.q, A: s.nodes[w.a], B: s.nodes[w.b], na: w.a, nb: w.b, t: w.t });
    segs.push(inner > 0 ? { w: w.id, p: f.p, q: f.q } : { w: w.id, p: f.q, q: f.p });   // iç yüz hep çizginin solunda → köşede uç başa değer
  }
  // Her duvar ayrı çizgidir: araçlar (Trim, Erase, Offset …) tek duvara uygulanır; ortak uçlar sürüklerken birlikte gider (DraftView.dragRun).
  plan.first = segs.map(x => [{ wall: x.w, left: true }]);
  set({ sel: null, hover: null });
  return segs.map(x => ({ t: 'line', a: { ...x.p }, b: { ...x.q } }));
}
/** Nesnenin düz parçaları; yay / daire 15° adımla bölünür. */
function planPts(e: Entity): { v: P2[]; closed: boolean } {
  const flat = e.t === 'line' ? [e.a, e.b] : e.t === 'pline' && !e.v.some(p => p.b) ? e.v : null;
  if (flat) return { v: flat.map(p => v2(p.x, p.y)), closed: e.t === 'pline' && !!e.closed };
  const v = tessellate(e, Math.PI / 12).map(p => v2(p.x, p.y)), closed = v.length > 3 && dist(v[0], v[v.length - 1]) < 0.01;
  return { v: closed ? v.slice(0, -1) : v, closed };
}
function planLive(ents: Entity[]): { n: number; fix: { id: string; i: number; p: P2 }[] } {
  const P = plan;
  if (!P) return { n: 0, fix: [] };
  // 1 · çizgiler ve duvar kimlikleri: aynı nesnenin aynı sıradaki kenarı aynı duvardır; biçimi değişen nesnede çizgi yerinden tanınır
  const segs: PSeg[] = [], used = new Set<string>(), sigs: { key: string; v: P2[]; at: PSeg[] }[] = [];
  ents.forEach((e, k) => {
    if (e.ref || e.cl) return;
    const { v, closed } = planPts(e), m = closed ? v.length : v.length - 1, key = `${e.id}|${v.length}|${closed ? 1 : 0}`, had = P.seen.get(key);
    const known = P.first ? P.first[k] : had && (P.prev.has(key) || had.v.every((p, i) => dist(p, v[i]) < 0.01)) ? had.r : undefined, at: PSeg[] = [];
    for (let j = 0; j < m; j++) {
      const p = v[j], q = v[(j + 1) % v.length], r = known?.[j], ok = !!r && !!r.wall && !used.has(r.wall);
      const sg: PSeg = { ent: e.id, j, n: v.length, p, q, w: ok ? r!.wall : '', left: ok ? r!.left : null, pts: closed ? [...v, v[0]] : v };
      at.push(sg);
      if (dist(p, q) < 1) continue;
      if (ok) used.add(r!.wall);
      segs.push(sg);
    }
    sigs.push({ key, v, at });
  });
  if (!segs.length) return { n: 0, fix: [] };
  P.first = null;
  const cand: { s: PSeg; w: string; c: number; left: boolean }[] = [];
  for (const s of segs) if (!s.w) for (const [w, l] of P.last) {
    if (used.has(w)) continue;
    const L = dist(s.p, s.q), L0 = dist(l.p, l.q), d = unit(sub(s.q, s.p)), same = dot(d, unit(sub(l.q, l.p))) > 0;
    if (Math.abs(lineOff(l.p, l.q, s.p)) < 1 && Math.abs(lineOff(l.p, l.q, s.q)) < 1) {
      const u0 = dot(sub(l.p, s.p), d), u1 = dot(sub(l.q, s.p), d), over = Math.min(L, Math.max(u0, u1)) - Math.max(0, Math.min(u0, u1));
      if (over > 1) cand.push({ s, w, c: 1 - over / Math.max(L, L0), left: same ? l.left : !l.left });
    } else if (dist(s.p, l.p) < 1 || dist(s.q, l.q) < 1) cand.push({ s, w, c: 2, left: l.left });
    else if (dist(s.p, l.q) < 1 || dist(s.q, l.p) < 1) cand.push({ s, w, c: 2, left: !l.left });
  }
  cand.sort((a, b) => a.c - b.c);
  for (const c of cand) if (!c.s.w && !used.has(c.w)) { c.s.w = c.w; c.s.left = c.left; used.add(c.w); }
  // yeni çizgi: kalınlık ve yükseklik değdiği (yoksa en yakın) duvardan
  const known = segs.filter(s => s.w);
  for (const s of segs) if (!s.w) {
    const mid = mul(add(s.p, s.q), 0.5), d = (k: PSeg) => (Math.min(dist(k.p, s.p), dist(k.p, s.q), dist(k.q, s.p), dist(k.q, s.q)) < 1 ? 0 : 1 + dist(mid, closestOnSeg(mid, k.p, k.q)));
    const m = known.length ? P.pool.get(known.reduce((a, b) => (d(b) < d(a) ? b : a)).w)! : [...P.pool.values()][0];
    s.w = uid('w'); used.add(s.w);
    P.pool.set(s.w, { id: s.w, a: '', b: '', t: m.t, h: m.h, inner: 1 });
  }
  // 2 · iç taraf: uç uca değen çizgide sürer (uç başa değiyorsa aynı yan); hiçbirine değmeyen dizide duvar aracının kuralı (faceOff)
  for (let open = segs.filter(s => s.left === null); open.length; open = open.filter(s => s.left === null)) {
    let hit = false;
    for (const s of open) for (const k of segs) if (k !== s && k.left !== null) {
      if (dist(s.p, k.q) < 0.5 || dist(s.q, k.p) < 0.5) { s.left = k.left; hit = true; break; }
      if (dist(s.p, k.p) < 0.5 || dist(s.q, k.q) < 0.5) { s.left = !k.left; hit = true; break; }
    }
    if (!hit) open[0].left = faceOff(open[0].pts, 2, segs.filter(k => k.ent !== open[0].ent).flatMap(k => [k.p, k.q])) < 0;
  }
  P.prev = new Set(sigs.map(x => x.key));
  for (const x of sigs) P.seen.set(x.key, { v: x.v, r: x.at.map(s => ({ wall: s.w, left: s.left ?? true })) });
  for (const s of segs) P.last.set(s.w, { p: s.p, q: s.q, left: !!s.left });
  // 3 · eksen ve düğümler
  type E = { s: PSeg; w: SpaceWall; end: PEnd; pt: P2; ax: P2; d: P2; still: boolean; axis: boolean; node: string; at: P2; host: string | null };
  const E: E[] = [];
  for (const s of segs) {
    const w = P.pool.get(s.w)!, was = P.was.get(s.w), d = unit(sub(s.q, s.p)), off = mul(leftN(d), ((s.left ? -1 : 1) * w.t) / 2);
    const axis = !!was && Math.abs(was.t - w.t) < 0.01 && Math.abs(lineOff(was.a, was.b, s.p)) < 0.05 && Math.abs(lineOff(was.a, was.b, s.q)) < 0.05;
    for (const k of [0, 1]) {
      const pt = k ? s.q : s.p, end: PEnd = aFirst(w, !!s.left) === (k === 0) ? 'a' : 'b';
      E.push({ s, w, end, pt, ax: add(pt, off), d, still: !!was && dist(was[end], pt) < 0.05, axis, node: '', at: pt, host: null });
    }
  }
  const nodeWas = (e: E) => { const x = P.was.get(e.w.id); return x ? (e.end === 'a' ? x.na : x.nb) : ''; };
  const groups: E[][] = [], taken = new Set<string>(), nodes: Record<string, P2> = {};
  for (const e of E) {
    if (groups.some(G => G.includes(e))) continue;
    const G = [e];
    for (let i = 0; i < G.length; i++) for (const f of E) if (!G.includes(f) && (dist(f.pt, G[i].pt) < 0.5 || (f.still && G[i].still && nodeWas(f) === nodeWas(G[i])))) G.push(f);
    groups.push(G);
  }
  const meet = (a: E, b: E) => (Math.abs(cross(a.d, b.d)) > 0.02 ? lineX(a.ax, a.d, b.ax, b.d) : null);
  for (const G of groups) {
    const n0 = nodeWas(G[0]), kept = n0 && G.every(e => e.still && e.axis && nodeWas(e) === n0), id = G.map(nodeWas).find(x => x && !taken.has(x)) ?? uid('n');
    let at = kept ? P.base.nodes[n0] : null, best = 0;
    if (!at) for (const a of G) for (const b of G) { const c = Math.abs(cross(a.d, b.d)), X = c > best ? meet(a, b) : null; if (X && dist(X, a.pt) < 6 * Math.max(a.w.t, b.w.t)) { best = c; at = X; } }
    taken.add(id); nodes[id] = { ...(at ?? G[0].ax) };
    for (const e of G) { e.node = id; e.at = nodes[id]; }
  }
  // 4 · başka duvara dayanan serbest uç: iki eksenin kesişimi (T); daha önce dayanıyorsa ve kendisi oynatılmadıysa duvar kayınca da peşinden gider
  const joins: { e: E; to: string; X: P2 }[] = [];
  for (const G of groups) {
    const e = G[0], key = `${e.w.id}|${e.end}`, mem = P.host.get(key);
    if (G.length > 1) {   // düğümü paylaşıp çizgisi değmeyen uç (duvarın arkasından dayanan dal): dayandığı duvar akılda tutulur
      for (const x of G) { const k = `${x.w.id}|${x.end}`, to = G.some(y => y !== x && dist(y.pt, x.pt) < 0.5) ? null : G.find(y => Math.abs(cross(y.d, x.d)) > 0.17); if (to) P.host.set(k, { wall: to.w.id, at: [x.pt] }); else P.host.delete(k); }
      continue;
    }
    let on: PSeg | null = mem?.at.some(p => dist(p, e.pt) < 0.05) ? segs.find(s => s.w === mem.wall) ?? null : null;
    on ??= segs.find(s => {
      const t = P.pool.get(s.w)!.t, d = unit(sub(s.q, s.p)), v = lineOff(s.p, s.q, e.pt) * (s.left ? -1 : 1), u = dot(sub(e.pt, s.p), d);
      return s !== e.s && Math.abs(cross(d, e.d)) > 0.17 && v > -1.5 && v < t + 1.5 && u > -e.w.t - t && u < dist(s.p, s.q) + e.w.t + t;
    }) ?? null;
    const [h0, h1] = on ? E.filter(x => x.s === on) : [], X = h0 ? meet(e, h0) : null;
    if (!on || !X) { P.host.delete(key); continue; }
    const L = dist(h0.at, h1.at), u = dot(sub(X, h0.at), unit(sub(h1.at, h0.at))), end = u < 2 ? h0 : u > L - 2 ? h1 : null;
    if (end ? dist(end.at, X) > 2 : false) { P.host.delete(key); continue; }
    delete nodes[e.node];
    if (!mem || mem.wall !== on.w || !mem.at.some(p => dist(p, e.pt) < 0.05)) P.host.set(key, { wall: on.w, at: [e.pt] });
    e.host = on.w;
    if (end) { e.node = end.node; e.at = nodes[end.node]; } else { e.at = X; joins.push({ e, to: on.w, X }); }
  }
  // 5 · duvarlar
  const base = P.base, walls = base.walls.filter(w => !P.ids.has(w.id)), others = prune(base.nodes, walls), ends = new Map<string, { A: P2; B: P2 }>();
  const made = segs.map(s => {
    const [x, y] = E.filter(e => e.s === s), a = x.end === 'a' ? x : y, b = x.end === 'a' ? y : x;
    ends.set(s.w, { A: a.at, B: b.at });
    return { ...P.pool.get(s.w)!, a: a.node, b: b.node };
  });
  const all: Record<string, P2> = { ...others, ...nodes };
  for (const { e, to, X } of joins) {   // dayanılan duvar o noktada bölünür (daha önce bölündüyse ilgili parçası)
    const at = [to, ...made.filter(w => w.id !== to).map(w => w.id)].find(id => { const w = made.find(k => k.id === id)!; return all[w.a] && all[w.b] && w.id !== e.w.id && dist(X, closestOnSeg(X, all[w.a], all[w.b])) < 0.5; });
    const id = at ? splitWall(all, made, at, X) : null, w = made.find(k => k.id === e.w.id)!;
    if (id) w[e.end] = id; else { all[e.node] = e.ax; }
  }
  walls.push(...cleanWalls(all, made));
  const g: Graph = { nodes: prune(all, walls), walls };
  // 6 · duvarla birlikte gidenler
  const g0: Graph = { nodes: base.nodes, walls: base.walls }, ol0 = outlines(g0), ol = outlines(g);
  const turned = (id: string) => { const w = P.pool.get(id), n = ends.get(id), o = P.was.get(id); return w && n && o ? { w, n, o, moved: dist(n.A, o.A) > 0.01 || dist(n.B, o.B) > 0.01 || Math.abs(w.t - o.t) > 0.01, axis: Math.abs(lineOff(o.A, o.B, n.A)) < 0.05 && Math.abs(lineOff(o.A, o.B, n.B)) < 0.05 && Math.abs(w.t - o.t) < 0.01 } : null; };
  /** Noktayı duvarının yeni yerine taşır: yakın olduğu (yoksa az oynayan) uca uzaklığı ve yüzden uzaklığı korunur. */
  const carry = (id: string, p: P2, size: number): { p: P2; rot: number } | null => {
    const T = turned(id);
    if (!T || !T.moved) return null;
    const { o, n } = T, L0 = dist(o.A, o.B), d0 = unit(sub(o.B, o.A)), d1 = unit(sub(n.B, n.A)), u = dot(sub(p, o.A), d0), v = dot(sub(p, o.A), leftN(d0));
    const fromA = u < 2 * size ? true : L0 - u < 2 * size ? false : dist(o.A, n.A) <= dist(o.B, n.B) + 0.01, dv = Math.abs(v) > 1 ? (Math.sign(v) * (T.w.t - o.t)) / 2 : 0;
    return { p: add(add(fromA ? n.A : n.B, mul(d1, fromA ? u : u - L0)), mul(leftN(d1), v + dv)), rot: Math.atan2(cross(d0, d1), dot(d0, d1)) / RAD };
  };
  const touch = (near: (poly: P2[]) => boolean) => [...P.was.keys()].filter(id => { const k = ol0.get(id)?.poly; return !!k && !!turned(id)?.moved && near(k); }).sort((a, b) => Number(turned(a)!.axis) - Number(turned(b)!.axis))[0];
  const opens = base.opens.flatMap(o => {
    const h = hostOf(g0, o), T = h && P.ids.has(h.w.id) ? turned(h.w.id) : null;
    if (h && !P.ids.has(h.w.id)) return [o];
    const c = T && !T.axis ? carry(h!.w.id, o.c, 0)!.p : o.c, to = hostOf(g, { ...o, c });
    return to ? [c === o.c && to.w.id === o.wall ? o : { ...o, c, wall: to.w.id }] : [];
  });
  const cols = base.cols.map(c => { const id = touch(k => polyDist(colPoly(c), k) <= 1.5), r = id ? carry(id, c.c, Math.max(c.w, c.d)) : null; return r ? { ...c, c: r.p, rot: normDeg(c.rot + r.rot) } : c; });
  const beams = base.beams.map(b => {
    const d = unit(sub(b.b, b.a)), side = touch(k => polyDist(beamPoly(b), k) <= 1.5 && Math.abs(cross(d, unit(sub(k[1], k[0])))) < 0.02), of = (e: PEnd) => side ?? touch(k => pointPolyDist(b[e], k) <= 1.5);
    const a = of('a'), z = of('b'), ra = a ? carry(a, b.a, b.w) : null, rb = z ? carry(z, b.b, b.w) : null;
    return ra || rb ? { ...b, a: ra?.p ?? b.a, b: rb?.p ?? b.b } : b;
  });
  P.segs = segs;
  set({ nodes: g.nodes, walls, opens, cols, beams });
  const fix = E.flatMap(e => {
    const w = e.host ? walls.find(x => x.id === e.w.id) : null, f = w && w[e.end] !== '' ? innerFace(g, w, ol.get(w.id)) : null;
    if (!w || !f || joins.some(x => x.to === w.id)) return [];
    const p = e.end === 'a' ? f.p : f.q, i = e.pt === e.s.p ? e.s.j : (e.s.j + 1) % e.s.n;
    if (dist(p, e.pt) < 0.05 || dist(p, e.pt) > 20000) return [];
    P.host.get(`${e.w.id}|${e.end}`)?.at.push(p);
    return [{ id: e.s.ent, i, p }];
  });
  return { n: segs.length, fix };
}
const planWalls = (seg: string | null): SpaceWall[] => {
  const ids = plan ? plan.segs.filter(s => !seg || `${s.ent}:${s.j}` === seg).map(s => s.w) : [];
  return ids.flatMap(id => plan!.pool.get(id) ?? []);
};
setWallPlan({
  block: id => {
    const s = get(), g = { nodes: s.nodes, walls: s.walls }, ws = s.show.wall ? blockOf(s.walls, id) : [], ol = outlines(g), top: number[] = [], wire: number[] = [], bb = new THREE.Box3();
    if (!ws.length) return null;
    const ids = new Set(ws.map(w => w.id));
    for (const m of massesOf(g, [], [])) {
      const poly = ids.has(m.id) ? ol.get(m.id)?.poly : null, fr = poly ? hostMatrix(g, m, [], []) : null;
      if (!poly || !fr) continue;
      for (const f of THREE.ShapeUtils.triangulateShape(poly.map(p => new THREE.Vector2(p.x, p.y)), [])) for (const k of f) { const v = w3(poly[k], m.vz?.[k] ?? m.z1); top.push(v.x, v.y, v.z); bb.expandByPoint(v); }
      const w = wholeMesh(m, fr.m).applyMatrix4(fr.m), pos = w.getAttribute('position');
      for (let i = 0; i < pos.count; i++) wire.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      w.dispose();
    }
    const geo = (a: number[]) => { const x = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); x.computeVertexNormals(); return x; }, sz = bb.getSize(new THREE.Vector3());
    return { id: ws[0].id, ids: [...ids], top: geo(top), wire: geo(wire), center: bb.getCenter(new THREE.Vector3()), size: Math.max(sz.x, sz.z, 500) };
  },
  open: planOpen, live: planLive, side: seg => (plan?.segs.find(s => `${s.ent}:${s.j}` === seg)?.left === false ? -1 : 1), changed: () => !!plan?.patched,
  info: seg => {
    const ws = planWalls(seg), one = (f: (w: SpaceWall) => number) => (ws.length && ws.every(w => Math.abs(f(w) - f(ws[0])) < 0.05) ? f(ws[0]) : null);
    return { n: ws.length, t: one(w => w.t), h: one(w => w.h) };
  },
  patch: (seg, p) => {
    if (!plan) return;
    for (const w of planWalls(seg)) plan.pool.set(w.id, p.h !== undefined ? normH({ ...w, ...p, ha: p.h, hb: p.h }) : { ...w, ...p });
    plan.patched = true;
  },
  close: save => {
    const P = plan;
    if (!P) return;
    plan = null;
    if (save) set(s => ({ undo: [...s.undo.slice(-79), P.base], redo: [] }));
    else { const { nodes, walls, cols, beams, opens } = P.base; set({ nodes, walls, cols, beams, opens }); }
  },
});
setSpaceHosts({
  list: () => hostsNow(), one: id => hostsNow(id)[0] ?? null,
  write: (id, next) => {
    const s = get(), put = <T extends { id: string; sk?: SketchFeature[] }>(l: T[]): T[] => (l.some(x => x.id === id) ? l.map(x => { if (x.id !== id) return x; const sk = next(x.sk ?? []); return { ...x, sk: sk.length ? sk : undefined }; }) : l);
    pushUndo(); set({ walls: put(s.walls), cols: put(s.cols), beams: put(s.beams), tops: put(s.tops) });
  },
  hide: featureId => { if (get().skHide !== featureId) set({ skHide: featureId }); },
});
useSpace.subscribe((a, b) => {
  if (a.nodes !== b.nodes || a.walls !== b.walls || a.cols !== b.cols || a.beams !== b.beams || a.opens !== b.opens || a.tops !== b.tops || a.show !== b.show || a.skHide !== b.skHide || a.skTick !== b.skTick) spaceChanged();
});
/* TEZGAHIN HATTI Sketch'te (Goker: "skecht modundan noktalarını değiştirip kırpıp özel bir şekil de verebileyim"): hat ve delikler çizim olarak açılır; nokta /
   kenar sürükleme, ölçü yazma, Trim, Fillet … hepsi onlarda çalışır. İçine çizilen kapalı şekil deliktir; hat ikiye bölünürse iki tezgah olur. */
let tplan: { id: string; ids: string[]; base: Snapshot; patched: boolean } | null = null;
const planTops = () => get().tops.filter(t => tplan?.ids.includes(t.id));
setTopPlan({
  face: id => {
    const t = get().tops.find(x => x.id === id);
    if (!t) return null;
    const m = topMass(t), geo = new THREE.ShapeGeometry(shapeOf(m.poly, m.holes)).applyMatrix4(PLAN_UP).translate(0, m.z1, 0), wire = wallGeometry(m.poly, t.t, t.z, m.z1, undefined, m.holes).applyMatrix4(PLAN_UP).translate(0, m.z0, 0), c = topCenter(t);
    return { y: m.z1, center: w3(c, m.z1), size: Math.max(m.bb[2] - m.bb[0], m.bb[3] - m.bb[1], 300), geo, wire };
  },
  open: id => { exitSpaceTool(); tplan = { id, ids: [id], base: snapshot(), patched: false }; set({ sel: null, hover: null }); return get().tops.find(t => t.id === id)?.sh ?? []; },
  live: shapes => {
    const cur = tplan && get().tops.find(t => t.id === tplan!.id);
    if (!tplan || !cur) return 0;
    const parts = topParts(shapes).filter(p => topArea(p) > 100).sort((a, b) => topArea(b) - topArea(a));
    if (!parts.length) return 0;
    while (tplan.ids.length < parts.length) tplan.ids.push(uid('t'));
    // Evyeler hangi parçanın içinde kaldıysa onunla gider (hiçbirinde değilse ilk parçada "sığmıyor" görünür).
    const sinks = tplan.base.tops.find(t => t.id === tplan!.id)?.sinks, home = (k: TopSink) => Math.max(0, parts.findIndex(p => { const O = topOutline(p).outer; return inPoly(k.p, O.map((a, i) => [a, O[(i + 1) % O.length]])); }));
    const { ids } = tplan, made = parts.map((sh, i): SpaceTop => ({ ...cur, id: ids[i], sh, ...(sinks ? { sinks: sinks.filter(k => home(k) === i) } : {}), ...(i ? { sk: undefined } : {}) }));
    set(s => ({ tops: s.tops.flatMap(t => (t.id === ids[0] ? made : ids.includes(t.id) ? [] : [t])) }));
    return parts.length;
  },
  has: () => !!tplan && get().tops.some(t => t.id === tplan!.id),
  info: () => { const l = planTops(); return { t: l[0]?.t ?? 0, top: l[0] ? l[0].z + l[0].t : 0, area: l.reduce((n, t) => n + topArea(t.sh), 0) }; },
  patch: p => {
    if (!tplan) return;
    const { ids } = tplan; tplan.patched = true;
    set(s => ({ tops: s.tops.map(t => (ids.includes(t.id) ? { ...t, t: p.t ?? t.t, z: p.top !== undefined ? p.top - t.t : t.z } : t)) }));
  },
  changed: () => !!tplan?.patched,
  close: save => {
    const T = tplan; tplan = null;
    if (!T) return;
    if (save) set(s => ({ undo: [...s.undo.slice(-79), T.base], redo: [] })); else set({ tops: T.base.tops });
  },
});
setNotchSource(() => {
  const s = get(), xz = (poly: P2[]): Array<[number, number]> => poly.map(p => [p.x, -p.y]);
  return [
    ...s.cols.filter(c => c.w > 0.5 && c.d > 0.5 && c.h > 0.5).map(c => ({ id: c.id, kind: 'col' as const, poly: xz(colPoly(c)), y0: 0, y1: c.h })),
    ...s.beams.filter(b => dist(b.a, b.b) > 0.5 && b.w > 0.5 && b.d > 0.5).map(b => ({ id: b.id, kind: 'beam' as const, poly: xz(beamPoly(b)), y0: Math.max(0, b.top - b.d), y1: b.top })),
  ];
});
useSpace.subscribe((a, b) => {
  if (a.grab || a.move) return;   // tutamakla taşınıyor (sürükleme ya da tıkla-taşı-tıkla): yerine konunca eşitlenir
  if (a.cols !== b.cols || a.beams !== b.beams || b.grab || b.move) requestNotchSync(60);
  if (a.tops !== b.tops || b.grab || b.move) pokeWells();
});
useAppStore.subscribe((a, b) => { if (a.shapes !== b.shapes && (wellNow.wells.length || wellSeen.size)) pokeWells(300); });
useAppStore.subscribe((a, b) => {
  if (a.orthoMode !== b.orthoMode || a.snapEnabled !== b.snapEnabled || a.snapSettings !== b.snapSettings) refreshCursor();
  if (a.drawerEdit && !b.drawerEdit && useDraft.getState().spaceOpen) setSpaceOpen(false);   // çekmece atölyesinde mekân paneli yok
});
useDraft.subscribe((a, b) => {
  if (a.aids.polar !== b.aids.polar || a.aids.polarStep !== b.aids.polarStep) refreshCursor();
  if (b.spaceOpen && !a.spaceOpen) { if (get().move) cancelMove(); if (get().grab) cancelGrab(); if (get().tool) exitSpaceTool(); set({ hover: null }); }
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
/** Plan taraması. col = kolon kesiti (betonarme): çapraz tarama, duvar taramasının ÜSTÜNDE; beam = kiriş: ters yönde seyrek tarama,
 *  hepsinin üstünde (Goker: "kiriş de taranmış olsun, üst görünüşten belli olmuyor"). */
function hatchMat(ink: string, fill: string, kind: 'wall' | 'col' | 'beam' = 'wall') {
  const cross = kind === 'col';
  return new THREE.ShaderMaterial({
    uniforms: { uInk: { value: new THREE.Color(ink) }, uFill: { value: new THREE.Color(fill) }, uGap: HATCH_U.uGap, uW: HATCH_U.uW },
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uInk; uniform vec3 uFill; uniform float uGap; uniform float uW;
      void main(){
        ${kind === 'beam' ? 'float g = uGap * 1.6; float d = mod(gl_FragCoord.x + gl_FragCoord.y, g), k = min(d, g - d);'
          : 'float d = mod(gl_FragCoord.x - gl_FragCoord.y, uGap), k = min(d, uGap - d);'}
        ${cross ? 'float e = mod(gl_FragCoord.x + gl_FragCoord.y, uGap); k = min(k, min(e, uGap - e));' : ''}
        gl_FragColor = vec4(mix(uFill, uInk, 1.0 - smoothstep(uW, uW + 1.0, k)), 1.0);
        #include <colorspace_fragment>
      }`,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: kind === 'beam' ? -10 : cross ? -7 : -4,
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
/** Seçim boyamaz (ortak kontur: Ui.useSelMark): seçili nesne temel malzemesiyle çizilir. */
type PaintLook = Exclude<WallLook, 'sel'>;
const paintOf = (l: WallLook): PaintLook => (l === 'sel' ? 'base' : l);
type Mats = {
  wall: Record<PaintLook, THREE.MeshStandardMaterial>; hatch: Record<PaintLook, THREE.ShaderMaterial>; floor: THREE.MeshPhysicalMaterial; swatch: { wall: string; floor: string };
  /** Kolon / kiriş: duvarla AYNI sıva (birleşik kütle), yalnız derinlikte biraz daha geride → duvarla aynı düzlemde bindiği yerde duvar kazanır
   *  (iki yüz titreşmez). colHatch: plandaki kolon kesiti. */
  col: Record<PaintLook, THREE.MeshStandardMaterial>; colHatch: Record<PaintLook, THREE.ShaderMaterial>; beamHatch: Record<PaintLook, THREE.ShaderMaterial>;
};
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
  const wall = (emissive: number, opacity = 1, back = 0) => spaceLit(new THREE.MeshStandardMaterial({
    color: '#e9e3d9', map: plMap, normalMap: plNor, normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: plRough, roughness: 1, metalness: 0,
    vertexColors: true, envMapIntensity: 0.75,
    // Yüzler derinlikte hafif geri itilir → 3B kontur çizgileri (edgeless) yüzle kavga etmeden üstte kalır (zemin daha da geride).
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 + back,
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
    kickFrames();   // yüksek çözünürlüklü dokular hazır: sahne bir kez yeniden çizilsin
    useSpace.setState(st => ({ show: { ...st.show } }));   // panelin örnek görselleri yenilensin
  };
  setTimeout(() => void upgrade(), 50);
  const wallBase = wall(0), wallHover = wall(0.12);
  // Realtime render: üzerine gelme görünümü izde temel duvar malzemesiyle çizilir (vurgu değişince sahne yeniden kurulmaz).
  // Render eşi: aynı dokular, kabartma çok hafif — güneş yalayınca iri pütür değil boyalı sıva görünsün; ortam ışığını render sahnesinden alır.
  const wallRt = wall(0); wallRt.normalScale.setScalar(0.16); wallRt.envMapIntensity = 1;
  wallBase.userData.rtBase = wallRt; wallHover.userData.rtBase = wallBase;
  const colBase = wall(0, 1, 3), colHover = wall(0.12, 1, 3);
  colBase.userData.rtBase = wallRt; colHover.userData.rtBase = wallRt;
  MATS = {
    col: { base: colBase, hover: colHover, temp: wall(0.12, 0.62, 3) },
    colHatch: { base: hatchMat('#57534e', '#e4dfd7', 'col'), hover: hatchMat('#c2410c', '#f6e6d8', 'col'), temp: hatchMat('#ea580c', '#fff1e4', 'col') },
    beamHatch: { base: hatchMat('#8f857b', '#eee8df', 'beam'), hover: hatchMat('#c2410c', '#f8ebdf', 'beam'), temp: hatchMat('#ea580c', '#fff3e8', 'beam') },
    wall: { base: wallBase, hover: wallHover, temp: wall(0.12, 0.62) },
    hatch: { base: hatchMat('#78716c', '#f1ede6'), hover: hatchMat('#c2410c', '#f8ece0'), temp: hatchMat('#ea580c', '#fff6ee') },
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
const shapeOf = (poly: P2[], holes?: P2[][]) => { const s = new THREE.Shape(poly.map(p => new THREE.Vector2(p.x, p.y))); for (const h of holes ?? []) s.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p.x, p.y)))); return s; };
function worldPerPixel(camera: THREE.Camera, h: number, at: THREE.Vector3) {
  const pc = camera as THREE.PerspectiveCamera;
  if (pc.isPerspectiveCamera) return (2 * Math.tan((pc.fov * RAD) / 2) * pc.position.distanceTo(at)) / Math.max(h, 1);
  const oc = camera as THREE.OrthographicCamera;
  return (oc.top - oc.bottom) / (oc.zoom || 1) / Math.max(h, 1);
}
/** z0: katının taban kotu (kiriş), H: gölgelenmenin ölçüldüğü tavan kotu (kirişte üst kotu) — duvar, kolon ve kiriş aynı kotta aynı tonu
 *  alır, bindikleri / yaslandıkları yerde ton farkı (dikiş) görünmez. kind: plan görünüşünde tarama (duvar / kolon kesiti; kiriş planda kesikli). */
type WallProps = { id: string; poly: P2[]; pk: string; h: number; look: WallLook; top: boolean; z0?: number; H?: number; kind?: MassKind;
  /** Eğimli duvar: kontur köşelerinin üst kotları. */ vz?: number[];
  /** false: vurgu konturu çizilmez (boşluklu duvarın dilimi — vurgu dilimlerin birleşik konturundan çizilir). */ ring?: boolean;
  /** Üzerine çizim yapılmış nesne: kesilmiş ağ (plan koordinatında) — `poly` / `h` katısının yerine. */ skin?: THREE.BufferGeometry | null };
/** Duvar katısı + yükseklik boyunca hafif gölgelenme (dipte zemine değen koyuluk, yukarı doğru açılır) — düz beyaz blok gibi durmasın. */
function wallGeometry(poly: P2[], h: number, z0 = 0, H = h + z0, vz?: number[], holes?: P2[][]) {
  const g = new THREE.ExtrudeGeometry(shapeOf(poly, holes), { depth: h, bevelEnabled: false, curveSegments: 1 });
  const pos = g.getAttribute('position'), col = new Float32Array(pos.count * 3);
  if (vz) {
    // Eğimli üst: üst kapağın ve yan yüzlerin üst köşeleri kendi kotuna iner; yan yüz dokusu (v = 1 − z) da kotu izler (doku esnemez).
    const uv = g.getAttribute('uv'), side = g.groups.find(x => x.materialIndex === 1);
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) < h - 0.01) continue;
      const x = pos.getX(i), y = pos.getY(i);
      let bi = 0, bd = Infinity;
      poly.forEach((p, k) => { const dd = Math.abs(p.x - x) + Math.abs(p.y - y); if (dd < bd) { bd = dd; bi = k; } });
      pos.setZ(i, vz[bi]);
      if (uv && side && i >= side.start && i < side.start + side.count) uv.setY(i, 1 - vz[bi]);
    }
    g.computeVertexNormals();
  }
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i) + z0, t = clamp(z / Math.max(H, 1), 0, 1);
    const c = 0.8 + 0.2 * Math.sqrt(t) - (z < 60 ? 0.06 * (1 - z / 60) : 0);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = c;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
/** TEL GÖRÜNÜŞ: duvar, kolon, kiriş, zemin, kapı ve pencere de dolaplar gibi yalnız kenarlarıyla çizilir (Goker, 22 Ara 2026). Ağlar gizlenir ama
 *  sahnede kalır → tıklama / üzerine gelme aynen çalışır (ışın görünürlüğe bakmaz). X-ray'de mekân dolu kalır. */
const useWire = (): boolean => useAppStore(s => s.viewMode === ViewMode.WIREFRAME);
const WIRE_INK = '#3f4650';
const WallMesh: React.FC<WallProps> = React.memo(({ id, poly, pk, h, look, top, z0 = 0, H, kind = 'wall', vz, ring: ringOn = true, skin }) => {
  const vk = vz ? vz.join(',') : '';
  const geo = useMemo(() => skin ?? wallGeometry(poly, h, z0, H, vz), [skin, pk, h, z0, H, vk]);   // eslint-disable-line react-hooks/exhaustive-deps
  const flat = useMemo(() => (top ? new THREE.ShapeGeometry(shapeOf(poly)) : null), [pk, top]);   // eslint-disable-line react-hooks/exhaustive-deps
  useAutoDispose(geo, flat);   // duvar sürüklenirken her değişimde yeni geometri: eskisi GPU'dan bırakılır
  // Üzerine gelinen duvar: ince turuncu kenarlar. Seçili: ortak kontur (useSelMark); tel görünüşte yüzey yok → kalın turuncu kenarlar.
  const wire = useWire(), mark = useSelMark(look === 'sel'), ring = (look === 'hover' || (look === 'sel' && wire)) && ringOn;
  const edges = useMemo(() => {
    if (!ring) return null;
    const e = new THREE.EdgesGeometry(geo, 25), a = e.getAttribute('position'), out: [number, number, number][] = [];
    for (let i = 0; i < a.count; i++) out.push([a.getX(i), a.getY(i), a.getZ(i)]);
    e.dispose();
    return out;
  }, [geo, ring]);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => flat?.dispose(), [flat]);
  const m = spaceMats(), wallish = kind === 'wall', fill = !wire || look === 'temp', paint = paintOf(look);
  // Malzeme yöneticisi: duvar / kolon / kirişe atanan malzeme (önizleme dahil) şablonun kopyasıyla — vurgu (hover / sel) aynı kalır.
  // Zincir: duvar / kolon / kiriş → odanın o katmanı → katman (Wall / Structure).
  const lay = useSpace(s => (wallish ? s.layers.wall : s.layers.struct));
  const chain = useMemo((): MatChain => [`wall:${id}`, lay ? `mod:room:${lay}` : null, lay ? `layer:${lay}` : null], [id, lay]);
  const ov = useMatChain(chain);
  useMats(s => (ov?.surface === 'image' ? s.texVer : 0));
  const matUd = useMemo(() => ({ spaceWall: id, matChain: chain, matLabel: wallish ? 'Wall' : kind === 'beam' ? 'Beam' : 'Column', matModule: 'Room' }), [id, chain, wallish, kind]);
  const tpl = (wallish ? m.wall : m.col)[paint];
  const solid = ov && look !== 'temp' ? skinMat(tpl, ov, paint, spaceLit) : tpl;
  if (ov && look !== 'temp' && paint !== 'base') solid.userData.rtBase = skinMat((wallish ? m.wall : m.col).base, ov, 'base', spaceLit);
  // Planda kiriş katısı yerine taranmış iz (kesikli dış hattıyla) — duvar / kolon taramasının üstünde, hangisinin üstünden geçerse geçsin görünür.
  if (top && kind === 'beam') return flat ? (
    <group ref={mark} rotation-x={-Math.PI / 2}>
      <mesh geometry={flat} position-z={z0 + h + 1.2} material={m.beamHatch[paint]} visible={fill} userData={{ spaceWall: id }} renderOrder={3} />
    </group>
  ) : null;
  return (
    // Plan (x, y) → dünya (x, z = −y); katı yerel +Z'ye (yukarı) çekilir.
    <group ref={mark} rotation-x={-Math.PI / 2}>
      <mesh geometry={geo} position-z={skin ? 0 : z0} material={solid} visible={fill} receiveShadow userData={matUd} renderOrder={look === 'temp' ? 3 : 0} />
      {flat && <mesh geometry={flat} position-z={z0 + h + 1} material={(wallish ? m.hatch : m.colHatch)[paint]} visible={fill} userData={{ spaceWall: id }} renderOrder={2} />}
      {edges && !top && (
        <group position-z={skin ? 0 : z0}>
          <Line points={edges} segments color={COL.accent} lineWidth={look === 'sel' ? 2.6 : 1.5} renderOrder={6} transparent opacity={look === 'sel' ? 1 : 0.7} />
          {look === 'sel' && <Line points={edges} segments color={COL.accent} lineWidth={1.2} depthTest={false} renderOrder={7} transparent opacity={0.3}
            dashed dashSize={60} gapSize={45} />}
        </group>
      )}
    </group>
  );
}, (a, b) => a.pk === b.pk && a.h === b.h && a.look === b.look && a.top === b.top && a.id === b.id && a.z0 === b.z0 && a.H === b.H && a.kind === b.kind
  && (a.vz ? a.vz.join(',') : '') === (b.vz ? b.vz.join(',') : '') && a.ring === b.ring && a.skin === b.skin);
// ── TEZGAH AĞI ──
/** Malzeme atanmamış tezgah: açık gri, hafif saten taş. Malzeme yöneticisinden boyanır (Countertop başlığı). */
let TOP_MATS: Record<PaintLook, THREE.MeshStandardMaterial> | null = null;
function topMats() {
  const mk = (emissive: number, opacity = 1) => spaceLit(new THREE.MeshStandardMaterial({
    color: '#968f86', roughness: 0.38, metalness: 0, vertexColors: true, envMapIntensity: 0.8, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    emissive: new THREE.Color('#ea580c'), emissiveIntensity: emissive, transparent: opacity < 1, opacity, depthWrite: opacity >= 1,
  }));
  if (!TOP_MATS) { TOP_MATS = { base: mk(0), hover: mk(0.12), temp: mk(0.14, 0.7) }; TOP_MATS.hover.userData.rtBase = TOP_MATS.base; }
  return TOP_MATS;
}
const TopMesh: React.FC<{ m: Mass; look: WallLook; skin?: THREE.BufferGeometry | null }> = React.memo(({ m, look, skin }) => {
  const z = skin ? 0 : m.z0, geo = useMemo(() => skin ?? wallGeometry(m.poly, m.z1 - m.z0, m.z0, m.z1, undefined, m.holes), [skin, m]);
  useAutoDispose(geo);
  const wire = useWire(), mark = useSelMark(look === 'sel'), paint = paintOf(look), lay = useSpace(s => s.layers.top ?? null), on = look === 'hover' || look === 'temp' || (look === 'sel' && wire);
  const edges = useMemo(() => { const e = new THREE.EdgesGeometry(geo, 20), a = e.getAttribute('position'), out: [number, number, number][] = []; for (let i = 0; i < a.count; i++) out.push([a.getX(i), a.getY(i), a.getZ(i)]); e.dispose(); return out; }, [geo]);
  useEffect(() => () => geo.dispose(), [geo]);
  const chain = useMemo((): MatChain => [`wall:${m.id}`, lay ? `mod:room:${lay}` : null, lay ? `layer:${lay}` : null], [m.id, lay]), ov = useMatChain(chain);
  useMats(s => (ov?.surface === 'image' ? s.texVer : 0));
  const ud = useMemo(() => ({ spaceWall: m.id, matChain: chain, matLabel: 'Worktop', matModule: 'Room' }), [m.id, chain]), tpl = topMats(), mat = ov && look !== 'temp' ? skinMat(tpl[paint], ov, paint, spaceLit) : tpl[paint];
  if (ov && paint === 'hover') mat.userData.rtBase = skinMat(tpl.base, ov, 'base', spaceLit);
  return (
    <group ref={mark} rotation-x={-Math.PI / 2}>
      <mesh geometry={geo} position-z={z} material={mat} visible={!wire || look === 'temp'} receiveShadow userData={ud} renderOrder={look === 'temp' ? 3 : 0} />
      {edges.length > 0 && <group position-z={z}><Line points={edges} segments color={on ? COL.accent : wire ? WIRE_INK : COL.edge} lineWidth={on ? 1.5 : wire ? 1.15 : 1} renderOrder={5} transparent opacity={on || wire ? 1 : 0.82} userData={RT_EDGE} /></group>}
    </group>
  );
});
/** Seramik: karolar gerçek ağdır (derz aralığı), rengi kayıttan ya da malzeme yöneticisinden. */
const _tileMats = new Map<string, THREE.MeshStandardMaterial>();
function tileMat(k: string, make: () => THREE.MeshStandardMaterialParameters, env: THREE.Texture): THREE.MeshStandardMaterial {
  let m = _tileMats.get(k);
  if (!m) { m = spaceLit(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...make() })); _tileMats.set(k, m); }
  if (m.envMap !== env) { m.envMap = env; m.needsUpdate = true; }
  return m;
}
const TileMesh: React.FC<{ s: SplashSolved; look: WallLook }> = React.memo(({ s, look }) => {
  const gl = useThree(x => x.gl), env = useMemo(() => spaceEnv(gl), [gl]), g = useMemo(() => splashMesh(s), [s]), id = s.tile.id, wire = useWire(), mark = useSelMark(look === 'sel'), paint = paintOf(look), lay = useSpace(x => x.layers.tile ?? null);
  useAutoDispose(g.tile, g.grout); useEffect(() => () => { g.tile.dispose(); g.grout?.dispose(); }, [g]);
  const chain = useMemo((): MatChain => [`wall:${id}`, lay ? `mod:room:${lay}` : null, lay ? `layer:${lay}` : null], [id, lay]), ov = useMatChain(chain); useMats(x => (ov?.surface === 'image' ? x.texVer : 0));
  const glow = paint === 'hover' ? { emissive: '#ea580c', emissiveIntensity: 0.12 } : paint === 'temp' ? { emissive: '#ea580c', emissiveIntensity: 0.12, transparent: true, opacity: 0.78 } : {}, tpl = tileMat(`${s.tile.col}|${paint}`, () => ({ color: s.tile.col, roughness: 0.16, metalness: 0, envMapIntensity: 0.9, ...glow }), env);
  const mat = ov && look !== 'temp' ? skinMat(tpl, ov, paint, spaceLit) : tpl, dark = new THREE.Color(s.tile.col).getHSL({ h: 0, s: 0, l: 0 }).l < 0.35, grout = tileMat(`grout|${dark}`, () => ({ color: dark ? '#4a4845' : '#a39d94', roughness: 0.9, metalness: 0, envMapIntensity: 0.4 }), env);
  const ud = useMemo(() => ({ spaceWall: id, matChain: chain, matLabel: 'Tiles', matModule: 'Room' }), [id, chain]), on = look === 'hover' || look === 'temp' || (look === 'sel' && wire);
  return (
    <group ref={mark} rotation-x={-Math.PI / 2}>
      <mesh geometry={g.tile} material={mat} visible={!wire || look === 'temp'} receiveShadow userData={ud} renderOrder={look === 'temp' ? 3 : 0} />
      {g.grout && <mesh geometry={g.grout} material={grout} visible={!wire || look === 'temp'} receiveShadow userData={ud} />}
      {g.edges.length > 0 && <Line points={g.edges} segments color={on ? COL.accent : wire ? WIRE_INK : COL.edge} lineWidth={on ? 1.5 : wire ? 1.15 : 1} renderOrder={5} transparent opacity={on || wire ? 1 : 0.6} userData={RT_EDGE} />}
    </group>
  );
});
/** Evye: kendi malzemesiyle (stüdyo yansımalı kopya). Tıklanınca evye seçilir; sığmıyorsa kırmızı çerçeve. */
const _sinkMats = new WeakMap<THREE.Material, THREE.Material>();
function sinkMat(m: THREE.Material, env: THREE.Texture): THREE.Material {
  let c = _sinkMats.get(m) as THREE.MeshStandardMaterial | undefined;
  if (!c) { c = m.clone() as THREE.MeshStandardMaterial; _sinkMats.set(m, c); }
  if (c.envMap !== env) { c.envMap = env; c.envMapIntensity = 1; c.needsUpdate = true; }
  return c;
}
const SINK_PLAIN = new THREE.MeshStandardMaterial({ color: '#b8bcc2', roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide });
const SinkMesh: React.FC<{ t: SpaceTop; s: TopSink; look: WallLook; bad: boolean }> = React.memo(({ t, s, look, bad }) => {
  const gl = useThree(x => x.gl), env = useMemo(() => spaceEnv(gl), [gl]), wire = useWire(), mark = useSelMark(look === 'sel'), [tick, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(n => n + 1)), []);
  const parts = useMemo(() => itemParts(s.def, s.def.size), [s.def, tick]), m = useMemo(() => sinkMatrix(t, s), [t, s]), on = look === 'hover' || (look === 'sel' && wire) || bad;   // eslint-disable-line react-hooks/exhaustive-deps
  const edges = useMemo(() => (wire ? (parts ?? []).flatMap(p => { const e = new THREE.EdgesGeometry(p.geo, 32), a = e.getAttribute('position'), M = new THREE.Matrix4().multiplyMatrices(m, p.m), v = new THREE.Vector3(), out: [number, number, number][] = []; for (let i = 0; i < a.count; i++) out.push(v.fromBufferAttribute(a, i).applyMatrix4(M).toArray() as [number, number, number]); e.dispose(); return out; }) : []), [wire, parts, m]);
  const y = t.z + t.t + 2, rim = useMemo(() => { const P = sinkRim(s); return [...P, P[0]].map(p => a3(p, y)); }, [s, y]);
  return (
    <group ref={mark} name={`sink-${s.id}`}>
      {parts?.map(p => <mesh key={p.key} geometry={p.geo} material={p.mats && !s.def.color ? p.mats.map(x => sinkMat(x, env)) : SINK_PLAIN} matrix={new THREE.Matrix4().multiplyMatrices(m, p.m)} matrixAutoUpdate={false} visible={!wire} castShadow receiveShadow dispose={null} userData={{ spaceWall: s.id }} />)}
      {edges.length > 0 && <Line points={edges} segments color={on ? COL.accent : WIRE_INK} lineWidth={1} renderOrder={5} userData={RT_EDGE} />}
      {on && !wire && <Line points={rim} color={bad ? '#dc2626' : COL.accent} lineWidth={1.8} depthTest={false} renderOrder={1100} transparent />}
    </group>
  );
});
/** Zemin: kendi AO haritalı malzeme kopyası (duvar diplerinde yumuşak gölgelenme). */
const FloorMesh: React.FC<{ poly: P2[]; walls: P2[][] }> = React.memo(({ poly, walls = [] }) => {
  const k = keyOf(poly), wk = walls.map(keyOf).join('|'), wire = useWire();
  const geo = useMemo(() => new THREE.ShapeGeometry(shapeOf(poly)), [k]);   // eslint-disable-line react-hooks/exhaustive-deps
  useAutoDispose(geo);
  const mat = useMemo(() => {
    const m = spaceLit(spaceMats().floor.clone());
    m.aoMap = floorAo(poly, walls); m.aoMapIntensity = 1;
    return m;
  }, [k, wk]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => { mat.aoMap?.dispose(); mat.dispose(); }, [mat]);
  // Malzeme yöneticisi: zemine atanan malzeme — kendi kopyası (AO haritası korunur), şablonun kabartma / pürüzlülük haritaları düşer.
  const flay = useSpace(s => s.layers.floor);
  const ov = useMatChain(useMemo((): MatChain => ['floor', flay ? `mod:room:${flay}` : null, flay ? `layer:${flay}` : null], [flay]));
  useMats(s => (ov?.surface === 'image' ? s.texVer : 0));
  const skin = useMemo(() => {
    if (!ov) return null;
    const x = spaceLit(mat.clone());
    x.normalMap = null; x.roughnessMap = null; x.userData = { baseOpacity: 1 };
    return x;
  }, [mat, !!ov]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => skin?.dispose(), [skin]);
  if (skin && ov) dressMat(skin, ov);
  return <mesh geometry={geo} material={skin ?? mat} visible={!wire} rotation-x={-Math.PI / 2} receiveShadow
    userData={{ spaceFloor: true, matChain: ['floor', flay ? `mod:room:${flay}` : null, flay ? `layer:${flay}` : null], matLabel: 'Floor', matModule: 'Room' }} />;
}, (a, b) => {
  // Eski sürümden kalan (walls'suz) props ile karşılaştırılırsa da çökmesin.
  const wa = a.walls ?? [], wb = b.walls ?? [];
  return keyOf(a.poly ?? []) === keyOf(b.poly ?? []) && wa.length === wb.length && wa.every((w, i) => keyOf(w) === keyOf(wb[i]));
});

/** Ölçü etiketi: tıklanınca yazılır (onCommit varsa), Enter onaylar, Esc vazgeçer. Html ayrı bir React kökünde çizilir → kontrollü
 *  input orada tuş kaçırır; giriş kontrolsüzdür, değer onayda okunur. */
/** Ölçü etiketi (tıkla → yaz). LED / ocak yerleşiminde de kullanılır (Items › FaceDims). */
export const DimLabel: React.FC<{ at: THREE.Vector3; text: string; tone: 'ink' | 'accent'; onCommit?: (v: number) => void; title?: string; zero?: boolean;
  /** Verilirse tıklama yazmayı açmaz, bunu çağırır (referans seçme). */ onPick?: () => void; /** Değerin önündeki işaret (yazarken görünmez). */ pre?: string;
  /** Etiketi ekranda bu kadar piksel yukarı alır (3B'de tutamağın üstünde dursun). */ up?: number }> =
  ({ at, text, tone, onCommit, title, zero, onPick, pre, up }) => {
  const [edit, setEdit] = useState(false);
  const closed = useRef(false);
  const done = (el: HTMLInputElement, ok: boolean) => {
    if (closed.current) return;
    closed.current = true;
    const v = parseTyped(el.value);
    if (ok && v !== null && (zero ? v >= 0 : v > 0)) onCommit?.(v);
    setEdit(false);
  };
  return (
    <Html position={at} center zIndexRange={[44, 0]}
      style={{ pointerEvents: onCommit || onPick ? 'auto' : 'none', ...(up ? { transform: `translate3d(-50%,calc(-50% - ${up}px),0)` } : null) }}>
      {edit ? (
        <input autoFocus className="sp-dim-in" defaultValue={text} onBlur={e => done(e.currentTarget, true)} onFocus={e => e.currentTarget.select()}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') done(e.currentTarget, true); if (e.key === 'Escape') done(e.currentTarget, false); }} />
      ) : (
        <button type="button" className={`sp-dim ${tone}${onPick ? ' pick' : onCommit ? ' edit' : ''}`} title={title}
          onPointerDown={e => e.stopPropagation()} onClick={() => { if (onPick) onPick(); else if (onCommit) { closed.current = false; setEdit(true); } }}>{pre && <i>{pre}</i>}{text}</button>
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
/** DİKEY ölçü (yükseklik / sarkma / üst kot): p'den `out` yönünde açılan düşey ölçü çizgisi, ortasında etiket. Planda (üstten) çizgi noktaya
 *  düşeceği için yalnız işaretli etiket kalır — değer iki görünüşte de sahneden yazılır. */
const DimVert: React.FC<{ p: P2; out: P2; z0: number; z1: number; wpp: number; plan: boolean; text: string; pre: string; title?: string; onCommit?: (v: number) => void; off?: number }> =
  ({ p, out, z0, z1, wpp, plan, text, pre, title, onCommit, off = 24 }) => {
    const n = unit(out), at = (d: number) => add(p, mul(n, d * wpp)), l = at(off), k = 4.5 * wpp;
    const tick = (z: number) => [a3(sub(l, mul(n, k)), z - k), a3(add(l, mul(n, k)), z + k)];
    return (
      <>
        {!plan && <Line points={[a3(at(3), z0), a3(at(off + 6), z0), a3(at(3), z1), a3(at(off + 6), z1), a3(l, z0), a3(l, z1), ...tick(z0), ...tick(z1)]} segments
          color={COL.accent} lineWidth={1} depthTest={false} renderOrder={1100} transparent />}
        <DimLabel at={w3(l, plan ? z1 + 3 : (z0 + z1) / 2)} pre={pre} text={text} tone="accent" title={title} onCommit={onCommit} />
      </>
    );
  };
/** Açıklık ölçüsü (oklu): a → b, iki ucunda ok, ortada etiket — tıklanıp yazılınca nesne o yönde açılır / yaklaşır (0 = yaslanır). */
const DimArrow: React.FC<{ a: P2; b: P2; y: number; wpp: number; color: string; text: string; tone: 'ink' | 'accent'; onCommit?: (v: number) => void; title?: string;
  onPick?: () => void; dashed?: boolean }> =
  ({ a, b, y, wpp, color, text, tone, onCommit, title, onPick, dashed }) => {
    const d = unit(sub(b, a)), n = leftN(d), ah = Math.min(8 * wpp, dist(a, b) / 3), aw = ah * 0.4;
    const head = (p: P2, dir: P2): [number, number, number][] => {
      const bk = sub(p, mul(dir, ah));
      return [a3(p, y), a3(add(bk, mul(n, aw)), y), a3(p, y), a3(sub(bk, mul(n, aw)), y)];
    };
    return (
      <>
        <Line points={[a3(a, y), a3(b, y), ...head(a, mul(d, -1)), ...head(b, d)]} segments color={color} lineWidth={dashed ? 1 : 1.1} depthTest={false} renderOrder={1100} transparent
          dashed={!!dashed} dashSize={5 * wpp} gapSize={4 * wpp} />
        <DimLabel at={w3(mul(add(a, b), 0.5), y)} text={text} tone={tone} onCommit={onCommit} title={title} zero onPick={onPick} />
      </>
    );
  };
/** Duvar kaydırma oku: iç yüzden odaya doğru çift başlı ok + ucunda tutamak (sürükle ya da tıkla-taşı-tıkla; yazılan değer kesin kayma). */
const WallArrow: React.FC<{ at: P2; n: P2; y: number; wpp: number; live: boolean; onDown: (e: React.PointerEvent) => void }> = ({ at, n, y, wpp, live, onDown }) => {
  const L = 46 * wpp, h = 8 * wpp, wd = 4.5 * wpp, t = leftN(n), tip = add(at, mul(n, L)), base = add(at, mul(n, 6 * wpp));
  const head = (p: P2, dir: P2) => { const b = sub(p, mul(dir, h)); return [a3(add(b, mul(t, wd)), y), a3(p, y), a3(p, y), a3(sub(b, mul(t, wd)), y)]; };
  return (
    <>
      <Line points={[a3(base, y), a3(tip, y), ...head(tip, n), ...head(base, mul(n, -1))]} segments color={COL.accent} lineWidth={2.2} depthTest={false} renderOrder={1102} transparent />
      <Html position={w3(add(tip, mul(n, 9 * wpp)), y)} center zIndexRange={[45, 0]} style={{ pointerEvents: live ? 'auto' : 'none' }}>
        <div className={`sp-grip round${live ? '' : ' moving'}`} onPointerDown={onDown} title="Move the wall — drag, or click then click; type a distance (− = outward). Joined walls, columns and beams follow" />
      </Html>
    </>
  );
};
const Grip: React.FC<{ at: THREE.Vector3; live: boolean; onDown: (e: React.PointerEvent) => void; title?: string; round?: boolean }> = ({ at, live, onDown, title, round }) => (
  <Html position={at} center zIndexRange={[45, 0]} style={{ pointerEvents: live ? 'auto' : 'none' }}>
    <div className={`sp-grip${live ? '' : ' moving'}${round ? ' round' : ''}`} onPointerDown={onDown}
      title={title ?? 'Move this node — drag, or click then click the new place (type a length for an exact size)'} />
  </Html>
);
const WallTip: React.FC = () => {
  const cursor = useSpace(s => s.cursor), dyn = useSpace(s => s.dyn), move = useSpace(s => !!s.move), started = useSpace(s => !!s.chain || s.tpts.length > 0);
  const corner = useSpace(s => s.cfg.angle === 'corner'), beam = useSpace(s => s.tool === 'beam' || s.grab?.kind === 'beam');
  if (!cursor) return null;
  const base = cursor.base, text = move ? 'Node' : beam ? (base ? 'Beam end' : 'Beam start') : started ? 'Next point' : 'Start point';
  if (!base) return <div style={TIP_BOX} className="yago-tip" onClick={openKeys}><span style={{ color: '#706b65' }}>{text}</span><span style={{ fontFamily: MONO_FONT, color: '#1c1917' }}>{fmtMm(cursor.p.x)}, {fmtMm(cursor.p.y)}</span></div>;
  const L = dist(base, cursor.p), a = Math.atan2(cursor.p.y - base.y, cursor.p.x - base.x), prev = corner ? prevAngle() : null;
  const shownAng = prev !== null ? cornerOf(prev, a) : normDeg(a / RAD);
  return (
    <div style={TIP_BOX} className="yago-tip" onClick={openKeys}>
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

// ── Kapı / pencere sahnesi ──
const OMATS = new Map<string, THREE.MeshStandardMaterial>();
/** Mekânın yansıma ortamı (SpaceLayer kurar): kapı / pencere malzemeleri de onunla gölgelenir — düz beyaz "kireç" görünmesin. */
let OENV: THREE.Texture | null = null;
function setOpenEnv(env: THREE.Texture) {
  OENV = env;
  for (const x of OMATS.values()) if (x.envMap !== env) { x.envMap = env; x.needsUpdate = true; }
}
/** Kapı / pencere malzemeleri (kanat / panel rengi modele göre). Tonlar bilerek ayrık: kasa / pervaz, kanat, PVC, çıta / oluk birbirinden
 *  ve duvardan ayrılsın. Kemer köşesi dolgusu duvar malzemesini kullanır.
 *  Goker (20 Ara 2026): "pencere ve kapılar renderlı görünümde duvarlar ve paneller kadar net çıkmıyor; plastik, cam ve kulplara güzel,
 *  kaliteli malzeme ata". Hepsi fiziksel malzeme (MeshPhysical): PVC = saten plastik + ince vernik tabakası (clearcoat) — ışığı yumuşak
 *  toplar, saf beyaz değil (render'da güneşte kireç gibi patlamasın, profil hatları okunsun); kanat / pervaz = saten boya; kollar = gerçek
 *  metal (krom ayna gibi, siyah saten eloksal, fırçalı pirinç). Cam: görünüşte saydam ince levha; RENDER EŞİ (`userData.rtBase`) gerçek
 *  cam — ışık geçirgen (transmission), kırılma indisi 1,52, kenarda hafif yeşil — ışın izlemede yansıma + kırılma, rasterde de geçirgen. */
function openMat(m: OMat, col?: string): THREE.Material {
  if (m === 'wall') return spaceMats().wall.base;
  const key = m + (col ?? '');
  const hit = OMATS.get(key);
  if (hit) return hit;
  // Yüzler derinlikte hafif geri itilir (duvar malzemesi gibi): kontur çizgileri yüzle aynı derinlikte kavga edip kaybolmasın.
  const phys = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial({
    side: THREE.DoubleSide, envMap: OENV, envMapIntensity: 0.9, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...p });
  const plastic = (color: string, roughness: number) => phys({ color, roughness, metalness: 0, specularIntensity: 0.7, clearcoat: 0.55, clearcoatRoughness: 0.3 });
  const paint = (color: string) => phys({ color, roughness: 0.5, metalness: 0, specularIntensity: 0.6, clearcoat: 0.28, clearcoatRoughness: 0.42 });
  const x = m === 'glass' ? phys({ color: '#b6ccd6', roughness: 0.02, metalness: 0, transparent: true, opacity: 0.34, depthWrite: false, envMapIntensity: 1.8,
      specularIntensity: 1, clearcoat: 1, clearcoatRoughness: 0.02 })
    : m === 'metal' ? phys({ color: '#232326', roughness: 0.34, metalness: 0.9, clearcoat: 0.35, clearcoatRoughness: 0.18 })   // siyah saten eloksal kol
    : m === 'chrome' ? phys({ color: '#e4e7ea', roughness: 0.08, metalness: 1, envMapIntensity: 1.25 })                       // parlak krom kol / menteşe
    : m === 'gold' ? phys({ color: '#c9a45e', roughness: 0.22, metalness: 1, envMapIntensity: 1.1 })                         // fırçalı pirinç
    : m === 'sill' ? phys({ color: '#ddd4c4', roughness: 0.3, specularIntensity: 0.8, clearcoat: 0.5, clearcoatRoughness: 0.14 })   // cilalı taş denizlik
    : m === 'groove' ? phys({ color: '#9f978b', roughness: 0.85 })
    : m === 'dark' ? phys({ color: '#3f464b', roughness: 0.4, metalness: 0.3, clearcoat: 0.3, clearcoatRoughness: 0.25 })
    : m === 'rubber' ? phys({ color: '#232325', roughness: 0.82, specularIntensity: 0.3 })                                  // conta
    : m === 'slat' ? phys({ color: '#aeb2b6', roughness: 0.42, metalness: 0.35, clearcoat: 0.3, clearcoatRoughness: 0.25 })
    : m === 'panel' ? plastic(col ?? '#e9e2d3', 0.48)
    : m === 'pvc' ? plastic('#f2f1ec', 0.36)
    : m === 'leaf' ? paint(col ?? '#ece7de')
    : paint(col ?? '#f4f1eb');
  if (m === 'glass') {
    x.userData.rtBase = new THREE.MeshPhysicalMaterial({
      color: '#ffffff', roughness: 0, metalness: 0, transmission: 1, thickness: 5, ior: 1.52, attenuationColor: new THREE.Color('#cfe6e0'), attenuationDistance: 240,
      specularIntensity: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
  }
  OMATS.set(key, x);
  return x;
}
/** Süpürme geometrisi (x, z, y düzeninde — çekme geometrisiyle aynı): profil her yol noktasında gönyeli halka; yumuşak profil köşelerinde
 *  (yuvarlatma) ortak normal, keskin köşede ayrı. Açık yolun uçları kapatılır. */
function sweepGeo({ path, closed, pr }: OSweep): THREE.BufferGeometry | null {
  const V = miterOf(path, closed), n = V.length, np = pr.length;
  if (n < 2 || np < 3) return null;
  const segs = closed ? n : n - 1;
  const at = (i: number, j: number) => { const v = V[i % n], q = pr[j % np]; return new THREE.Vector3(v.p[0] + v.m[0] * q[0] * v.k, v.p[1] + v.m[1] * q[0] * v.k, q[1]); };
  const smooth = pr.map((p, j) => {
    const a = pr[(j - 1 + np) % np], b = pr[(j + 1) % np], ux = p[0] - a[0], uy = p[1] - a[1], wx = b[0] - p[0], wy = b[1] - p[1];
    const l = Math.hypot(ux, uy) * Math.hypot(wx, wy);
    return l > 0 && (ux * wx + uy * wy) / l > Math.cos(0.62);
  });
  const pos: number[] = [], nor: number[] = [];
  const put = (v: THREE.Vector3, nn: THREE.Vector3) => { pos.push(v.x, v.y, v.z); nor.push(nn.x, nn.y, nn.z); };
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let R0 = pr.map((_, j) => at(0, j));
  for (let s = 0; s < segs; s++) {
    const R1 = pr.map((_, j) => at(s + 1, j));
    const F = pr.map((_, j) => { e1.subVectors(R1[j], R0[j]); e2.subVectors(R0[(j + 1) % np], R0[j]); const f = new THREE.Vector3().crossVectors(e1, e2); return f.lengthSq() > 1e-12 ? f.normalize() : f; });
    const nv = (j: number, own: number) => (smooth[j] ? new THREE.Vector3().addVectors(F[(j - 1 + np) % np], F[j]).normalize() : F[own]);
    for (let j = 0; j < np; j++) {
      const j2 = (j + 1) % np;
      if (F[j].lengthSq() < 0.5) continue;
      const na = nv(j, j), nb = smooth[j2] ? new THREE.Vector3().addVectors(F[j], F[j2]).normalize() : F[j];
      put(R0[j], na); put(R1[j], na); put(R1[j2], nb);
      put(R0[j], na); put(R1[j2], nb); put(R0[j2], nb);
    }
    R0 = R1;
  }
  if (!closed) {   // uç kapakları
    const tri = THREE.ShapeUtils.triangulateShape(pr.map(([x, y]) => new THREE.Vector2(x, y)), []);
    for (const i of [0, n - 1]) {
      const R = pr.map((_, j) => at(i, j));
      for (const [a, b, c] of tri) {
        const f = new THREE.Vector3().crossVectors(e1.subVectors(R[b], R[a]), e2.subVectors(R[c], R[a])).normalize();
        put(R[a], f); put(R[b], f); put(R[c], f);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
/** DWG ağı → geometri (x, z, y düzeninde). Normaller 40°'den keskin kenarda ayrılır (rozet kenarı keskin, kol gövdesi yumuşak). */
function meshGeo(r: OMeshRef): THREE.BufferGeometry {
  const { v, i } = omesh(r.id), cs = Math.cos(r.r ?? 0), sn = Math.sin(r.r ?? 0), nv = v.length / 3, nt = i.length / 3;
  const P = new Float32Array(nv * 3);
  for (let k = 0; k < nv; k++) {
    const a = v[3 * k] / 10, b = v[3 * k + 1] / 10, c = v[3 * k + 2] / 10;
    P[3 * k] = r.x + r.sx * (a * cs - c * sn); P[3 * k + 1] = r.z + a * sn + c * cs; P[3 * k + 2] = r.y + r.sy * b;
  }
  // (a, b, c) → (x, z, y) dönüşümü sx·sy > 0 iken yön çevirir: üçgen sırası düzeltilir (normaller dışa).
  const flip = r.sx * r.sy > 0, I = new Uint32Array(nt * 3);
  for (let t = 0; t < nt; t++) { I[3 * t] = i[3 * t]; I[3 * t + 1] = i[3 * t + (flip ? 2 : 1)]; I[3 * t + 2] = i[3 * t + (flip ? 1 : 2)]; }
  const FN = new Float32Array(nt * 3), adj: number[][] = Array.from({ length: nv }, () => []);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let t = 0; t < nt; t++) {
    A.fromArray(P, 3 * I[3 * t]); B.fromArray(P, 3 * I[3 * t + 1]); C.fromArray(P, 3 * I[3 * t + 2]);
    B.sub(A); C.sub(A); B.cross(C).normalize(); B.toArray(FN, 3 * t);
    for (let q = 0; q < 3; q++) adj[I[3 * t + q]].push(t);
  }
  const pos = new Float32Array(nt * 9), nor = new Float32Array(nt * 9), s = new THREE.Vector3(), f = new THREE.Vector3(), o = new THREE.Vector3();
  for (let t = 0; t < nt; t++) {
    f.fromArray(FN, 3 * t);
    for (let q = 0; q < 3; q++) {
      const vi = I[3 * t + q];
      s.set(0, 0, 0);
      for (const u of adj[vi]) { o.fromArray(FN, 3 * u); if (o.dot(f) > 0.76) s.add(o); }
      if (s.lengthSq() < 1e-9) s.copy(f);
      s.normalize();
      pos.set(P.subarray(3 * vi, 3 * vi + 3), 9 * t + 3 * q); nor.set([s.x, s.y, s.z], 9 * t + 3 * q);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}
/** Parçalar → malzeme başına tek geometri (çekme / süpürme / DWG ağı). ne (kontursuz) parçalar ayrı tutulur. */
function openGeometry(ps: OPiece[]): { mat: THREE.Material; geo: THREE.BufferGeometry; lay: OLayer | 'wall'; ne: boolean; m: OMat }[] {
  const by = new Map<string, { m: OMat; c?: string; ne: boolean; gs: THREE.BufferGeometry[] }>();
  for (const p of ps) {
    let g: THREE.BufferGeometry | null;
    if (p.sw) g = sweepGeo(p.sw);
    else if (p.ms) g = meshGeo(p.ms);
    else {
      if (p.y1 - p.y0 < 0.05 || p.o.length < 3) continue;
      const sh = new THREE.Shape(p.o.map(([x, z]) => new THREE.Vector2(x, z)));
      for (const h of p.h ?? []) sh.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, z))));
      g = new THREE.ExtrudeGeometry(sh, { depth: p.y1 - p.y0, bevelEnabled: false, curveSegments: 1 });
      g.translate(0, 0, p.y0);
      g.deleteAttribute('uv');
      g.clearGroups();
    }
    if (!g) continue;
    const c = p.m === 'leaf' || p.m === 'panel' || p.m === 'frame' ? p.c : undefined, ne = !!p.ne, k = p.m + (c ?? '') + (ne ? '|ne' : '');
    const e = by.get(k) ?? { m: p.m, c, ne, gs: [] };
    e.gs.push(g); by.set(k, e);
  }
  return [...by.values()].map(({ m, c, ne, gs }) => {
    const geo = (gs.length > 1 ? mergeGeometries(gs, false) : gs[0]) ?? gs[0];
    if (geo !== gs[0] || gs.length > 1) for (const g of gs) if (g !== geo) g.dispose();
    if (m === 'wall') {   // duvar malzemesi köşe rengi ister (yükseklik gölgelemesi)
      const n = geo.getAttribute('position').count;
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.96), 3));
    }
    return { mat: openMat(m, c), geo, lay: layerOfMat(m), ne, m };
  });
}
/** Model (x sağa, z yukarı, y duvar içine) → dünya: konum / dönüş / ölçek (aynalı taban da olabilir → çift yüzlü malzeme). */
function openPose(f: OFrame) {
  const O = oAt(f, 0, 0), M = new THREE.Matrix4().makeBasis(new THREE.Vector3(f.rgt.x, 0, -f.rgt.y), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-f.inN.x, 0, f.inN.y));
  M.setPosition(O.x, f.o.sill, -O.y);
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  M.decompose(p, q, s);
  return { p, q, s, M };
}
/** Çizgi noktaları dünyaya (aynalı tabanlı grubun içinde kalın çizgi arka yüz sayılıp ayıklanır — çizgiler grubun dışında çizilir). */
const toWorld = (pts: [number, number, number][], M: THREE.Matrix4): [number, number, number][] => {
  const v = new THREE.Vector3();
  return pts.map(([x, y, z]) => { v.set(x, y, z).applyMatrix4(M); return [v.x, v.y, v.z]; });
};
const OpeningMesh: React.FC<{ f: OFrame; look: WallLook; bad?: boolean; show: Record<OLayer, boolean> }> = ({ f, look, bad, show }) => {
  const { md, hw, hh, T } = f, sw = f.o.swing, hand = f.o.hand, wire = useWire(), mark = useSelMark(look === 'sel');
  useMatsTick();
  const spaceLayers = useSpace(st => st.layers);
  const parts = useMemo(() => openGeometry(md.build({ hw, hh, T, swing: sw, hand })), [md, hw, hh, T, sw, hand]);
  useEffect(() => () => parts.forEach(p => p.geo.dispose()), [parts]);
  const { p, q, s, M } = openPose(f), mk = M.elements.map(x => x.toFixed(2)).join(',');
  // Kontur (Goker, 18 Aralık 2026 — "kapının şekli şemali belli olmuyor, kireç gibi"): her parçanın kenarları belirgin koyu çizgi →
  // kasa, pervaz, kanat, panel çıtası, oluk, cam çıtası, kol seçilir. Duvar dolgusu hariç; cam kenarı daha soluk. Katmana göre süzülür.
  const shown = parts.filter(x => x.lay === 'wall' || show[x.lay]);
  const edges = useMemo(() => {
    const solid: [number, number, number][] = [], glass: [number, number, number][] = [];
    for (const x of parts) {
      if (x.lay === 'wall' || x.ne || !show[x.lay]) continue;
      const e = new THREE.EdgesGeometry(x.geo, 24), a = e.getAttribute('position'), out = x.lay === 'glass' ? glass : solid;
      for (let i = 0; i < a.count; i++) out.push([a.getX(i), a.getY(i), a.getZ(i)]);
      e.dispose();
    }
    return { solid: toWorld(solid, M), glass: toWorld(glass, M) };
  }, [parts, show, mk]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Üzerine gelinen / yeri uygun değil: modelin dış kutusu çizilir (seçili: ortak kontur; tel görünüşte yine kutu).
  const ring = look === 'hover' || bad || (look === 'sel' && wire);
  const box = useMemo(() => {
    if (!ring) return null;
    const x0 = -md.ov, x1 = hw + md.ov, z1 = hh + md.ovT, y0 = -16, y1 = T + 16, c: [number, number, number][] = [];
    const P = (x: number, y: number, z: number): [number, number, number] => [x, z, y];   // yerel: x, yukarı, derinlik
    for (const y of [y0, y1]) for (const z of [0, z1]) c.push(P(x0, y, z), P(x1, y, z));
    for (const x of [x0, x1]) for (const z of [0, z1]) c.push(P(x, y0, z), P(x, y1, z));
    for (const x of [x0, x1]) for (const y of [y0, y1]) c.push(P(x, y, 0), P(x, y, z1));
    return toWorld(c, M);
  }, [ring, md, hw, hh, T, mk]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <group ref={mark} position={p} quaternion={q} scale={s}>
        {shown.map((x, i) => {
          // Malzeme yöneticisi: kapı / pencere PARÇASI (kasa, kanat, cam, kol…) kendi malzemesini alır; dokuda kutu izdüşümlü UV (mm).
          // Zincir: parça → bu kapının / pencerenin o katmanı → katman (Glass, Plastic, Room door, Metal, Sill).
          const L = x.lay === 'wall' ? null : spaceLayers[x.lay] ?? null, what = f.o.kind === 'door' ? 'Door' : 'Window';
          const chain: MatChain | null = x.lay === 'wall' ? null : [`open:${f.o.id}:${x.m}`, L ? `mod:${f.o.id}:${L}` : null, L ? `layer:${L}` : null];
          const ov = chain ? matForChain(chain) : null;
          if (ov && ov.surface === 'image') ensureBoxUV(x.geo);
          const mat = ov && (x.mat as THREE.MeshStandardMaterial).isMeshStandardMaterial ? skinMat(x.mat as THREE.MeshStandardMaterial, ov, 'open') : x.mat;
          return <mesh key={i} geometry={x.geo} material={mat} visible={!wire} userData={!chain ? { spaceWall: f.o.id }
            : { spaceWall: f.o.id, matChain: chain, matLabel: `${what} · ${OPART_LABEL[x.m] ?? x.m}`, matModule: what }} renderOrder={mat.transparent ? 2 : 0} />;
        })}
      </group>
      {/* RT_EDGE: render kipinin kontur katmanı bu çizgileri de basar (duvar / panel gibi) — yoksa kapı / pencere render'da hatsız, silik kalır */}
      {edges.solid.length > 0 && <Line points={edges.solid} segments color={wire ? WIRE_INK : '#4a443d'} lineWidth={1.05} transparent opacity={wire ? 1 : 0.82} renderOrder={4} userData={RT_EDGE} />}
      {edges.glass.length > 0 && <Line points={edges.glass} segments color={wire ? WIRE_INK : '#5d7f95'} lineWidth={0.8} transparent opacity={wire ? 0.8 : 0.5} renderOrder={4} />}
      {box && <Line points={box} segments color={bad ? '#dc2626' : COL.accent} lineWidth={look === 'sel' || bad ? 2 : 1.2} transparent opacity={look === 'hover' ? 0.7 : 1}
        depthTest={false} renderOrder={1050} />}
    </>
  );
};
/** Planda kapı açılış yayı + açık kanat çizgisi (mimari sembol). */
function swingLines(f: OFrame): [number, number, number][] {
  const out: [number, number, number][] = [], mir = f.o.hand === 'r', X = (x: number) => (mir ? f.hw - x : x);
  const yH = f.o.swing === 'in' ? 0 : f.T, sy = f.o.swing === 'in' ? -1 : 1, z = f.o.sill + 14;
  for (const [h0, l0] of leavesOf(f.md, f.hw)) {
    const hx = X(h0), lx = X(l0), L = Math.abs(lx - hx), sx = Math.sign(lx - hx) || 1;
    const P = (t: number) => oAt(f, hx + sx * L * Math.cos(t), yH + sy * L * Math.sin(t));
    for (let i = 0; i < 24; i++) out.push(a3(P((i / 24) * (Math.PI / 2)), z), a3(P(((i + 1) / 24) * (Math.PI / 2)), z));
    out.push(a3(oAt(f, hx, yH), z), a3(P(Math.PI / 2), z));
  }
  return out;
}
export const SpaceLayer: React.FC = () => {
  const camera = useThree(s => s.camera), gl = useThree(s => s.gl), scene = useThree(s => s.scene), size = useThree(s => s.size);
  const controls = useThree(s => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  const nodes = useSpace(s => s.nodes), walls = useSpace(s => s.walls), tool = useSpace(s => s.tool), chain = useSpace(s => s.chain);
  const cursor = useSpace(s => s.cursor), cfg = useSpace(s => s.cfg), floor = useSpace(s => s.floor), show = useSpace(s => s.show);
  const sel = useSpace(s => s.sel), hover = useSpace(s => s.hover), move = useSpace(s => s.move);
  const cols = useSpace(s => s.cols), beams = useSpace(s => s.beams), ghost = useSpace(s => s.ghost), bghost = useSpace(s => s.bghost);
  const grab = useSpace(s => s.grab);
  const tops = useSpace(s => s.tops), tcfg = useSpace(s => s.tcfg), trun = useSpace(s => s.trun), tpts = useSpace(s => s.tpts), tguide = useSpace(s => s.tguide);
  const tiles = useSpace(s => s.tiles), lcfg = useSpace(s => s.lcfg), lrun = useSpace(s => s.lrun), shapesNow = useAppStore(s => s.shapes);
  const opens = useSpace(s => s.opens), oghost = useSpace(s => s.oghost), otyped = useSpace(s => s.otyped);
  const wire = useWire();
  const [wpp, setWpp] = useState(1);
  const [top, setTop] = useState(false);
  const group = useRef<THREE.Group>(null);
  const live = useRef({ camera, scene, wpp, group });
  live.current = { camera, scene, wpp, group };

  const dg = useMemo(() => previewGraph({ nodes, walls, chain, cursor, tool, cfg }), [nodes, walls, chain, cursor, tool, cfg]);
  const ol = useMemo(() => outlines(dg.g), [dg]);
  const vCols = useMemo(() => (show.struct ? cols : []), [show.struct, cols]);
  // Kiriş önizlemesi: imlecin altındaki iki destek arasına oturmuş kiriş.
  const tempBeam = tool === 'beam' && bghost ? bghost.beam : null;
  const vBeams = useMemo(() => (show.struct ? beams : []), [show.struct, beams]);
  /** Görünen kütleler (duvar + kolon + kiriş): kontur çizgileri bunların BİRLEŞİMİNDEN çıkar (dikiş yok). */
  const masses = useMemo(() => massesOf(show.wall ? dg.g : { nodes: {}, walls: [] }, vCols, vBeams), [dg, vCols, vBeams, show.wall]);
  /** Kapı / pencereler (araçtaki aday dahil) ve onların açtığı boşluklarla dilimlenmiş kütleler (görünen duvar, kontur, plan kesiti). */
  const ofr = useMemo(() => {
    if (!show.wall) return [];
    const list = [...opens, ...(oghost && isOpenTool(tool) ? [oghost.o] : [])];
    return list.map(o => openFrame(dg.g, o, ol)).filter((f): f is OFrame => !!f);
  }, [dg, ol, opens, oghost, tool, show.wall]);
  const vmasses = useMemo(() => cutMasses(masses, ofr), [masses, ofr]);
  // Üzerine çizim yapılmış duvar / kolon / kirişler: tek parça, kesilmiş ağla çizilir (planda olağan kesit çizimi kalır).
  const skHide = useSpace(s => s.skHide), skTick = useSpace(s => s.skTick), hasSk = walls.some(w => w.sk) || cols.some(c => c.sk) || beams.some(b => b.sk) || tops.some(t => t.sk);
  useEffect(() => { if (hasSk && !meshCutReady()) void initMeshCut().then(ok => { if (ok) set(s => ({ skTick: s.skTick + 1 })); }); }, [hasSk]);
  const stepped = useMemo(() => {
    const out = new Map<string, HostBuild>();
    if (hasSk) for (const m of masses) { const sk = stepsOf({ walls: dg.g.walls, cols: vCols, beams: vBeams }, m.id), h = sk ? buildHost(m, dg.g, vCols, vBeams, ofr, sk, skHide) : null; if (h?.skin) out.set(m.id, h); }
    return out;
  }, [hasSk, masses, dg, vCols, vBeams, ofr, skHide, skTick]);   // eslint-disable-line react-hooks/exhaustive-deps
  const vTops = useMemo(() => (show.top === false ? [] : tops.map(topMass)), [show.top, tops]);
  const topSkins = useMemo(() => {
    const out = new Map<string, THREE.BufferGeometry>();
    if (hasSk) for (const m of vTops) { const sk = stepsOf({ walls: [], cols: [], beams: [], tops }, m.id), h = sk ? buildHost(m, dg.g, [], [], [], sk, skHide) : null; if (h?.skin) out.set(m.id, h.skin); }
    return out;
  }, [hasSk, vTops, tops, dg, skHide, skTick]);   // eslint-disable-line react-hooks/exhaustive-deps
  /** Araçtaki tezgah: gösterme kipinde çözüm, serbest kipte noktalar + imleç (üç köşe olunca dolu görünür). */
  const tempTop = useMemo((): Mass | null => {
    if (tool !== 'top') return null;
    if (tcfg.mode === 'run') return trun.res ? topMass({ id: '__top', sh: polySh(trun.res.poly), z: trun.res.z, t: tcfg.t, rot: trun.res.rot }) : null;
    const P = cursor && tpts.length ? [...tpts, cursor.p] : tpts;
    return P.length >= 3 && Math.abs(areaOf(P)) > 100 ? topMass({ id: '__top', sh: polySh(P), z: freeZ(P), t: tcfg.t, rot: 0 }) : null;
  }, [tool, tcfg, trun, tpts, cursor]);
  /** Seramikler: tezgah / duvar / pencere / üst dolap değişince yeniden çözülür. */
  const vTiles = useMemo(() => (show.tile === false || (!tiles.length && tool !== 'tile') ? [] : splashNow().solved), [show.tile, tiles, tool, tops, nodes, walls, cols, opens, shapesNow]);   // eslint-disable-line react-hooks/exhaustive-deps
  const tempTile = useMemo((): SplashSolved | null => { const g = lrun.ghost; if (tool !== 'tile' || !g) return null; const now = splashNow(); return solveTiles([...(g.kind === 'over' ? get().tiles : []), g], now.env, now.lines).find(x => x.tile === g) ?? null; }, [tool, lrun.ghost]);
  const dots = useMemo(() => ((tool === 'tile' && lcfg.mode === 'run') || (grab?.kind === 'tile' && grab.end) ? tileDots() : []), [tool, lcfg.mode, grab, tops, nodes, walls, cols]);   // eslint-disable-line react-hooks/exhaustive-deps
  const cutIds = useMemo(() => new Set(ofr.map(f => f.w.id)), [ofr]);
  const colPolys = useMemo(() => vCols.map(colPoly), [vCols]);
  const floors = useMemo(() => (floor.on && (dg.g.walls.length || colPolys.length) ? floorsOf(dg.g, floor.over, colPolys) : []), [dg, floor, colPolys]);   // geçici duvar dahil: zemin çizerken büyür
  const wallPolys = useMemo(() => [...dg.g.walls.map(w => ol.get(w.id)?.poly).filter((p): p is P2[] => !!p), ...colPolys], [dg, ol, colPolys]);
  const any = dg.g.walls.length + cols.length + beams.length + tops.length > 0 || tool === 'top';
  // Mekân ortamı (yansıma + yumuşak ışık) bir kez üretilip duvar / kolon / zemin malzemelerine bağlanır.
  useMemo(() => {
    if (!any) return;
    const env = spaceEnv(gl), m = spaceMats();
    for (const x of [...Object.values(m.wall), ...Object.values(m.col), ...Object.values(topMats()), m.floor]) if (x.envMap !== env) { x.envMap = env; x.needsUpdate = true; }
    setOpenEnv(env);
  }, [gl, any]);

  // Üstten bakış (plan) algısı + piksel başına dünya ölçüsü; tarama sıklığı ekran pikseline bağlı.
  const tmp = useMemo(() => new THREE.Vector3(), []), wppRef = useRef(1), topRef = useRef(false);
  useFrame(() => {
    const isTop = camera.getWorldDirection(tmp).y < -0.985;
    if (isTop !== topRef.current) { topRef.current = isTop; setTop(isTop); }
    const w = worldPerPixel(camera, size.height, controls?.target ?? tmp.set(0, 0, 0));
    if (Math.abs(w - wppRef.current) / wppRef.current > 0.06) { wppRef.current = w; setWpp(w); }
    const dpr = gl.getPixelRatio();
    HATCH_U.uGap.value = 7 * dpr; HATCH_U.uW.value = 0.55 * dpr;
  });
  const busy = !!tool || !!move || !!grab;
  useEffect(() => {
    const el = gl.domElement;
    if (busy) { el.style.cursor = 'crosshair'; return () => { el.style.cursor = ''; }; }
    if (hover) { el.style.cursor = 'pointer'; return () => { el.style.cursor = ''; }; }
    return undefined;
  }, [gl, busy, hover]);

  // Fare (modül düzeyindeki yakalama dinleyicisi buraya düşer): çizim / yerleştirme, düğüm ve tutamak taşıma, boştayken seçim / vurgu.
  useEffect(() => {
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let rightDown: { x: number; y: number } | null = null, leftDown: { x: number; y: number; wall: string | null } | null = null;
    // swallow: ardından gelen click yutulur. pointerdown / pointerup YUTULMAZ: yörünge kontrolüne ulaşır (sol sürükleme = döndürme); basışın
    // tık mı sürükleme mi olduğu bırakınca belli olur (`press`).
    let swallow = false, raf = 0, press: PressAt | null = null;
    const ray = (e: MouseEvent) => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, live.current.camera);
      return rc.ray;
    };
    const ground = (e: MouseEvent, y = 0): P2 | null => {
      const r = ray(e);
      if (Math.abs(r.direction.y) < 1e-6) return null;
      const t = (y - r.origin.y) / r.direction.y;
      if (t <= 0) return null;
      const w = r.origin.clone().addScaledVector(r.direction, t);
      return v2(w.x, -w.z);
    };
    const tol = () => 10 * live.current.wpp;
    /** Kapı / pencere (araç ya da taşıma) perspektifteyken imleç DUVARDAN okunur (Goker, 18 Aralık 2026 — "perspektif kameradan da sağa sola
     *  kaydırabileyim, illa üstten kaydırmaya zorlama"): önce şu anki ev sahibi duvarın eksen düzlemi (imleç o duvarın boyunda / yüksekliğinde
     *  kaldıkça kapı onda kayar — boşluktan arkadaki duvara atlamaz), değilse imlecin altındaki duvar; planda zemin. */
    const dirTmp = new THREE.Vector3();
    const pick = (e: MouseEvent): P2 | null => {
      const s = get(), opening = isOpenTool(s.tool) || s.grab?.kind === 'open';
      if (s.tool === 'top') return ground(e, s.tcfg.top);
      if (s.grab?.kind === 'top') return ground(e, s.grab.orig.z + s.grab.orig.t);
      if (!opening || live.current.camera.getWorldDirection(dirTmp).y < -0.985) return ground(e);
      const r = ray(e), g = { nodes: s.nodes, walls: s.walls };
      const cur = s.grab?.kind === 'open' ? s.opens.find(o => o.id === s.grab!.id) : s.oghost?.o;
      const h = cur ? hostOf(g, cur) : null;
      if (h) {
        const n = leftN(h.d), N = new THREE.Vector3(n.x, 0, -n.y), O = new THREE.Vector3(h.A.x, 0, -h.A.y), den = r.direction.dot(N);
        if (Math.abs(den) > 1e-6) {
          const t = O.clone().sub(r.origin).dot(N) / den;
          if (t > 0) {
            const q = r.origin.clone().addScaledVector(r.direction, t), P = v2(q.x, -q.z), u = dot(sub(P, h.A), h.d);
            if (u > -300 && u < h.L + 300 && q.y > -200 && q.y < topAtU(h.w, u, h.L) + 300) return P;
          }
        }
      }
      const grp = live.current.group.current;
      if (grp) {
        rc.camera = live.current.camera;
        const hit = rc.intersectObject(grp, true).find(x => s.walls.some(w => w.id === x.object.userData.spaceWall));
        if (hit) return v2(hit.point.x, -hit.point.z);
      }
      return ground(e);
    };
    const inCube = (e: MouseEvent) => { const r = el.getBoundingClientRect(); return Math.hypot(e.clientX - (r.right - 125), e.clientY - (r.bottom - 155)) < 80; };
    const stop = (e: Event) => e.stopPropagation();
    const shown = (o: THREE.Object3D | null) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
    const solid = (o: THREE.Object3D) => {
      const a = o as THREE.Object3D & { isMesh?: boolean; isLine2?: boolean; isLineSegments2?: boolean; material?: THREE.Material | THREE.Material[] };
      if (!a.isMesh || a.isLine2 || a.isLineSegments2 || o.userData.spaceFloor || !shown(o)) return false;
      const m = a.material;
      if (!m || Array.isArray(m)) return true;
      return m.type !== 'ShadowMaterial' && !(m.transparent && m.opacity < 0.5);
    };
    /** İmlecin altındaki duvar / kolon / kiriş — önünde başka bir katı (gövde, panel) yoksa. */
    const wallAt = (e: MouseEvent): string | null => {
      const L = live.current, grp = L.group.current;
      if (!grp) return null;
      ray(e);
      rc.camera = L.camera;
      const free = isOpenTool(get().tool);   // kapı / pencere aracı seramiğin arkasındaki duvarı görür
      const h0 = rc.intersectObject(grp, true).find(h => h.object.userData.spaceWall && !(free && kindOf(get(), h.object.userData.spaceWall) === 'tile') && !String(h.object.userData.spaceWall).startsWith('__'));
      if (!h0) return null;
      const occ = rc.intersectObjects(L.scene.children.flatMap(o => (o.name === 'bg-space' ? o.children : [o])).filter(o => o !== grp), true).find(h => solid(h.object));
      return occ && occ.distance < h0.distance - 1 ? null : (h0.object.userData.spaceWall as string);
    };
    /** Tezgah aracı: imlecin altındaki dolap / duvar / kolon / tezgah. Başlangıçta üstü örtülü dolap da gösterilebilir (tezgahın içinden geçilir). */
    const runTarget = (e: MouseEvent): RunTarget | null => {
      const s = get(), grp = live.current.group.current, mods = modsNow();
      ray(e); rc.camera = live.current.camera;
      const at = (h: THREE.Intersection) => v2(h.point.x, -h.point.z), hm = rc.intersectObjects(mods.map(m => m.mesh), false)[0], mod = hm ? mods.find(m => m.mesh === hm.object) : null;
      const hs = (grp ? rc.intersectObject(grp, true) : []).find(h => { const k = kindOf(s, h.object.userData.spaceWall ?? null); return k === 'wall' || k === 'col' || (k === 'top' && (!!s.trun.from || !mod)); });
      if (hm && mod && (!hs || hm.distance <= hs.distance + 1)) return { kind: 'mod', id: mod.id, p: at(hm) };
      return hs ? { kind: kindOf(s, hs.object.userData.spaceWall) as 'wall' | 'col' | 'top', id: hs.object.userData.spaceWall as string, p: at(hs) } : null;
    };
    /** Seramik hattında imlecin EKRANDA en yakın olduğu yer (her görünüşte çalışır); tezgahın noktalarına, sonra üst dolapların kenarına yakalanır. */
    const tilePick = (e: PointerEvent | MouseEvent): TilePick | null => {
      const { lines, env } = splashNow(), r = el.getBoundingClientRect(), cam = live.current.camera, v = new THREE.Vector3(), mx = e.clientX - r.left, my = e.clientY - r.top, touch = (e as PointerEvent).pointerType === 'touch';
      const px = (p: P2, z: number) => { v.set(p.x, z, -p.y).project(cam); return v.z > 1 ? Infinity : Math.hypot(((v.x + 1) / 2) * r.width - mx, ((1 - v.y) / 2) * r.height - my); };
      const s = get(), nodes = splashNodes(s.tops, lines).map(n => ({ n, k: px(n.p, n.z) })).sort((a, b) => a.k - b.k)[0];
      if (nodes && nodes.k < (touch ? 26 : 16)) return { ...nodes.n, node: true };
      let best: { l: SplashLine; u: number; k: number } | null = null;
      for (const l of lines) { const N = Math.max(2, Math.ceil(l.L / 40)); for (let i = 0; i <= N; i++) { const u = (l.L * i) / N, k = px(add(l.a, mul(l.d, u)), l.z) + (l.bridge ? 2 : 0); if (!best || k < best.k) best = { l, u, k }; } }
      if (!best || best.k > (touch ? 90 : 70)) return null;
      const l = best.l; let a = Math.max(0, best.u - 45), b = Math.min(l.L, best.u + 45);
      for (let i = 0; i < 16; i++) { const p = a + (b - a) / 3, q = b - (b - a) / 3; if (px(add(l.a, mul(l.d, p)), l.z) < px(add(l.a, mul(l.d, q)), l.z)) b = q; else a = p; }
      let u = (a + b) / 2;
      const side = e.shiftKey ? null : env.units.flatMap(w => unitSpan(l, w) ?? []).filter(x => x > 0 && x < l.L).map(x => ({ x, k: Math.abs(px(add(l.a, mul(l.d, x)), l.z) - best!.k) + Math.abs(x - u) / live.current.wpp })).sort((p, q) => p.k - q.k)[0];
      u = side && side.k < 12 ? side.x : clamp(e.shiftKey ? Math.round(u) : Math.round(u / 10) * 10, 0, l.L);
      return { p: add(l.a, mul(l.d, u)), z: l.z, node: false };
    };
    const tiling = (s: SpaceState) => s.tool === 'tile' || s.grab?.kind === 'tile';
    const aimTile = (e: PointerEvent | MouseEvent) => { const s = get(), over = s.grab?.kind === 'tile' ? s.grab.orig.kind === 'over' : s.lcfg.mode === 'over'; if (over) { const q = ray(e); aimTileOver(q.origin.clone(), q.direction.clone(), tol(), e.shiftKey); } else aimTileRun(tilePick(e)); };
    const running = (s: SpaceState) => s.tool === 'top' && s.tcfg.mode === 'run';
    const anyItem = (s: SpaceState) => (s.show.wall && s.walls.length > 0) || (s.show.struct && s.cols.length + s.beams.length > 0) || (s.show.top !== false && s.tops.length > 0) || (s.show.tile !== false && s.tiles.length > 0);
    ptr = {
      move: e => {
        const s = get();
        if (s.tool || s.move || s.grab) {
          if (s.move && gripDown && !s.move.drag && Math.hypot(e.clientX - gripDown.x, e.clientY - gripDown.y) > slop()) set({ move: { ...s.move, drag: true } });
          if (s.grab && grabDown && !s.grab.drag && Math.hypot(e.clientX - grabDown.x, e.clientY - grabDown.y) > slop()) set({ grab: { ...s.grab, drag: true } });
          if (e.target !== el) return;
          if (e.buttons !== 0 && press && !pressStill(press, e)) return;   // görünüm döndürülüyor: imleç noktası yerinde kalır
          if (tiling(s)) { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (tiling(get())) aimTile(e); }); if (e.buttons === 0) stop(e); return; }
          if (running(s)) { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (running(get())) aimRun(runTarget(e)); }); if (e.buttons === 0) stop(e); return; }
          const g = pick(e);
          if (g) cursorAt(g, tol(), e.shiftKey);
          if (e.buttons === 0) stop(e);   // gövde / panel vurguları tetiklenmesin
          return;
        }
        if (e.buttons !== 0 || e.target !== el) return;
        if (!anyItem(s) || !(useDraft.getState().spaceOpen || s.sel) || otherBusy()) { if (s.hover) set({ hover: null }); return; }
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; const id = wallAt(e); if (id !== get().hover) set({ hover: id }); });
      },
      down: e => {
        press = null; swallow = false;
        if (e.target !== el || inCube(e)) return;
        const s = get();
        // TIK ≠ SÜRÜKLEME (Geometry): araç / taşıma sürerken sol tuş basılınca yalnız yer tutulur — nokta BIRAKINCA konur, sürükleme görünümü döndürür.
        if (s.move || s.grab || s.tool) {
          if (e.button === 2) { rightDown = { x: e.clientX, y: e.clientY }; return; }
          if (e.button === 0) press = pressStart(e);
          return;
        }
        if (e.button === 0 && !otherBusy()) leftDown = { x: e.clientX, y: e.clientY, wall: anyItem(s) ? wallAt(e) : null };
      },
      up: e => {
        const s = get();
        if (e.button === 2 && rightDown) {
          const still = Math.hypot(e.clientX - rightDown.x, e.clientY - rightDown.y) < 5;
          rightDown = null;
          // sağ tık (sürüklemeden) = Enter
          if (still) { if (s.move) commitMove(); else if (s.grab) commitGrab(); else if (s.tool === 'tile') { if (s.lrun.from) set({ lrun: { ...TILE0, over: s.lrun.over } }); else exitSpaceTool(); } else if (running(s)) { if (s.trun.from) set({ trun: { ...RUN0, over: s.trun.over } }); else exitSpaceTool(); } else if (s.tool === 'top') finishTop(); else if (s.tool && s.chain) exitSpaceTool(); }
        }
        if (e.button === 0 && press) {   // sahnede sürüklemeden bırakılan sol tık: taşımayı / tutmayı bitirir ya da aracın noktasını koyar
          const still = pressStill(press, e); press = null;
          if (still && e.target === el && tiling(s)) { aimTile(e); if (s.grab) commitGrab(); else clickTile(s.lcfg.mode === 'run' ? tilePick(e) : null); swallow = true; return; }
          if (still && e.target === el && running(s)) { clickRun(runTarget(e)); swallow = true; return; }
          if (still && e.target === el) {
            const g = pick(e);
            if (s.move || s.grab) { if (g) cursorAt(g, tol(), e.shiftKey); if (s.move) commitMove(); else commitGrab(); swallow = true; return; }
            if (s.tool) {
              // Parmak: uzunluk yazılıysa dokunulan yer yöndür, duvar yazılan boyda biter (farede: imleçle yön göster, Enter).
              if (g && e.pointerType === 'touch' && (s.chain || s.tpts.length) && s.dyn.typed) { cursorAt(g, tol(), e.shiftKey); enterKey(); swallow = true; return; }
              if (g) { cursorAt(g, tol(), e.shiftKey); const c = get().cursor; if (s.tool === 'column' || s.tool === 'beam' || s.tool === 'split' || isOpenTool(s.tool)) addPoint(v2(0, 0), null); else if (c) addPoint(c.p, c.snap); refreshCursor(); }
              swallow = true; return;
            }
          }
        }
        if (e.button === 0 && s.move?.drag) { commitMove(); swallow = true; }   // tutamak sürüklenip bırakıldı
        if (e.button === 0 && s.grab?.drag) { commitGrab(); swallow = true; }
        if (e.button === 0 && s.move) gripDown = null;
        if (e.button === 0 && s.grab) grabDown = null;
        if (e.button === 0 && leftDown && !s.tool && !s.move && !s.grab) {
          const still = Math.hypot(e.clientX - leftDown.x, e.clientY - leftDown.y) < slop(), w = leftDown.wall;
          if (still && w) { selectWall(w); swallow = true; }
          else if (still && s.sel) selectWall(null);
        }
        if (e.button === 0) leftDown = null;
      },
      click: e => { if (swallow) { stop(e); swallow = false; } },
    };
    return () => { ptr = null; cancelAnimationFrame(raf); };
  }, [gl]);

  // ── çizimler ──
  const lookOf = (id: string): WallLook => (id === dg.temp || id.startsWith('__') ? 'temp' : id === sel || id === move?.wallId || id === grab?.id ? 'sel' : id === hover ? 'hover' : 'base');
  // Plan: zemine basan kütlelerin (duvar + kolon) birleşik dış hattı — duvar–kolon, kolon–kolon arasında dikiş yok. Kiriş kesikli.
  const strokes = useMemo(() => {
    if (!top) return null;
    const plain = (id: string) => { const l = lookOf(id); return l === 'base' || (l === 'sel' && !wire); };   // seçili: ortak kontur
    const by: Record<'base' | 'accent' | 'beam' | 'beamSel', [number, number, number][]> = { base: [], accent: [], beam: [], beamSel: [] };
    for (const l of planLines(atCut(vmasses.filter(m => m.kind !== 'beam')))) by[plain(l.id) ? 'base' : 'accent'].push(a3(l.a, l.z + 1.5), a3(l.b, l.z + 1.5));
    for (const b of [...vBeams, ...(tempBeam ? [tempBeam] : [])]) {
      const P = beamPoly(b), k = plain(b.id) ? 'beam' : 'beamSel';
      P.forEach((p, i) => by[k].push(a3(p, b.top + 2), a3(P[(i + 1) % 4], b.top + 2)));
    }
    return by;
  }, [top, wire, vmasses, vBeams, tempBeam, sel, hover, move, grab]);   // eslint-disable-line react-hooks/exhaustive-deps
  // 3B kontur (edgeless): birleşik kütlenin gerçek kenarları — taban, üst, kiriş altı, basamaklar ve köşe dikmeleri. Aynı düzlemde devam
  // eden yüzlerdeki dikişler (duvar gönyesi, duvara yaslı / gömülü kolon, yan yana kolonlar, kolona oturan kiriş) çizilmez → tek kütle.
  const outline3d = useMemo(() => {
    if (top) return null;
    const pts: [number, number, number][] = [], LIFT = 0.6, lift = (z: number) => (z < LIFT ? LIFT : z);
    const fl = featureLines(vmasses);
    // Kemerli boşluk dikdörtgen açılır, köşeleri modelin duvar dolgusudur: kemer üstündeki kesim çizgileri (üst kenar + kemer başlangıcından
    // yukarı söve köşeleri) çizilmez — kemerin çizgisini modelin kasası verir.
    const arcs = ofr.filter(f => f.md.arch).map(f => {
      const z1 = f.o.sill + f.hh, zs = z1 - f.hw / 2, C = add(f.A, mul(f.d, f.u));
      const loc = (p: P2) => ({ u: dot(sub(p, C), f.d), v: Math.abs(dot(sub(p, C), leftN(f.d))) });
      return { z1, zs, half: f.hw / 2, T: f.T, loc };
    });
    const inArc = (p: P2, k: (typeof arcs)[number], edge: boolean) => {
      const { u, v } = k.loc(p);
      return v <= k.T / 2 + 1 && (edge ? Math.abs(Math.abs(u) - k.half) < 1 : Math.abs(u) <= k.half + 1);
    };
    for (const [a, b, za, zb] of fl.h) {
      if (arcs.some(k => Math.abs(za - k.z1) < 1 && Math.abs(zb - k.z1) < 1 && inArc(a, k, false) && inArc(b, k, false))) continue;
      pts.push(a3(a, lift(za)), a3(b, lift(zb)));
    }
    for (const [p, z0, z1] of fl.v) {
      const k = arcs.find(x => inArc(p, x, true) && z1 > x.zs + 1 && z0 < x.z1 - 1);
      if (k) { if (z0 < k.zs - 1) pts.push(a3(p, lift(z0)), a3(p, k.zs)); continue; }
      pts.push(a3(p, lift(z0)), a3(p, z1));
    }
    return stepped.size ? hostLines(pts, [...stepped.values()]) : pts;
  }, [top, vmasses, ofr, stepped]);

  const selWall = sel ? walls.find(w => w.id === sel) ?? null : null;
  const wref = useSpace(s => s.wref), sghost = useSpace(s => s.sghost), styped = useSpace(s => s.styped);
  const wGaps = useMemo(() => (selWall && show.wall ? wallGaps({ nodes, walls, cols, beams }, selWall) : null), [selWall, nodes, walls, cols, beams, show.wall]);
  const wRef = selWall ? refGap({ nodes, walls, cols, beams, wref }, selWall, wGaps) : null;
  const selCol = sel ? cols.find(c => c.id === sel) ?? null : null;
  const selBeam = sel ? beams.find(b => b.id === sel) ?? null : null;
  /** Ölçü duvarın dışına (odanın merkezinden uzağa) yazılır. */
  /** Ölçü İÇ YÜZDEN (mekânın net boyu), odanın içine yazılır. */
  const dimFor = (w: SpaceWall, tone: 'ink' | 'accent', editable: boolean) => {
    const g = { nodes, walls }, f = innerFace(g, w, outlines(g).get(w.id));
    if (!f) return null;
    return (
      <DimRun key={`d${w.id}`} a={f.p} b={f.q} side={innerSide(g, w) * 24 * wpp} gap={3 * wpp} y={w.h + 3} wpp={wpp} color={tone === 'accent' ? COL.accent : COL.dim}
        text={fmtMm(f.L)} tone={tone} title={editable ? 'Inside length — click to type a new length' : undefined}
        onCommit={editable ? v => setWallLength(w.id, v) : undefined} />
    );
  };
  const grips = (w: SpaceWall) => [w.a, w.b].map(id => nodes[id] && (
    <Grip key={`g${id}`} at={w3(nodes[id], endH(w, id === w.a ? 'a' : 'b') + 3)} live={!move} onDown={e => {
      e.stopPropagation(); e.preventDefault();
      if (get().move) { commitMove(); return; }
      beginMove(id, w.id, { x: e.clientX, y: e.clientY });
    }} />
  ));
  /** Açıklık okları (yüzden en yakın duvara / kolona). editable: etikete yazılan değer nesneyi kaydırır. */
  const gapDims = (id: string, st: Pick<SpaceState, 'nodes' | 'walls' | 'cols' | 'beams'>, y: number, editable: boolean, color: string) =>
    gapsOf(st, id).filter(g => g.t > 0.5).map(g => (
      <DimArrow key={`gp${id}${g.key}`} a={g.o} b={add(g.o, mul(g.u, g.t))} y={y} wpp={wpp} color={color} text={fmtMm(g.t)} tone={editable ? 'accent' : 'ink'}
        title={editable ? 'Clear distance — click and type a new distance (0 sits against it)' : undefined}
        onCommit={editable ? v => setGap(id, g.key, v) : undefined} />
    ));
  /** Kolon en / derinlik ölçüleri: açıklığı büyük (boş) yana yazılır; tıklanınca yazılır — duvara yaslı yüz yerinde kalır. */
  const colSizeDims = (c: SpaceColumn, editable: boolean) => {
    const gp = gapsOf({ nodes, walls, cols, beams }, c.id), room = (k: string) => gp.find(g => g.key === k)?.t ?? Infinity;
    const { ux, uy } = colAxes(c.rot), y = c.h + 3, X = mul(ux, c.w / 2), Y = mul(uy, c.d / 2);
    const sy = room('+y') >= room('-y') ? 1 : -1, sx = room('+x') >= room('-x') ? 1 : -1;
    return (
      <>
        <DimRun a={add(sub(c.c, X), mul(Y, sy))} b={add(add(c.c, X), mul(Y, sy))} side={sy * 22 * wpp} gap={3 * wpp} y={y} wpp={wpp} color={COL.accent}
          text={fmtMm(c.w)} tone="accent" title="Column width — click to type" onCommit={editable ? v => setColumnSize(c.id, 'w', v) : undefined} />
        <DimRun a={add(sub(c.c, Y), mul(X, sx))} b={add(add(c.c, Y), mul(X, sx))} side={-sx * 22 * wpp} gap={3 * wpp} y={y} wpp={wpp} color={COL.accent}
          text={fmtMm(c.d)} tone="accent" title="Column depth — click to type" onCommit={editable ? v => setColumnSize(c.id, 'd', v) : undefined} />
        <DimVert p={add(add(c.c, mul(X, sx)), mul(Y, sy))} out={add(mul(ux, sx), mul(uy, sy))} z0={0} z1={c.h} wpp={wpp} plan={top} pre="H" text={fmtMm(c.h)}
          title="Column height — click to type" onCommit={editable ? v => patchColumn(c.id, { h: v }) : undefined} off={34} />
      </>
    );
  };
  const beamLenDim = (b: SpaceBeam, editable: boolean) => {
    const gp = gapsOf({ nodes, walls, cols, beams }, b.id), room = (k: string) => gp.find(g => g.key === k)?.t ?? Infinity;
    const s = room('+n') >= room('-n') ? 1 : -1;
    return (
      <DimRun a={b.a} b={b.b} side={s * (b.w / 2 + 24 * wpp)} gap={b.w / 2 + 3 * wpp} y={b.top + 3} wpp={wpp} color={COL.accent} text={fmtMm(dist(b.a, b.b))} tone="accent"
        title={editable ? 'Beam length — click to type (the end resting on a wall or column stays)' : undefined} onCommit={editable ? v => setBeamLength(b.id, v) : undefined} />
    );
  };
  /** Seçili kirişin kesiti: genişlik (üstünde), sarkma ve üst kotu (açıklığı küçük yanda — boy ölçüsünün karşısı). Hepsi tıklanıp yazılır. */
  const beamSizeDims = (b: SpaceBeam, editable: boolean) => {
    const L = dist(b.a, b.b);
    if (L < 1) return null;
    const gp = gapsOf({ nodes, walls, cols, beams }, b.id), room = (k: string) => gp.find(g => g.key === k)?.t ?? Infinity;
    const d = unit(sub(b.b, b.a)), n = mul(leftN(d), room('+n') >= room('-n') ? -1 : 1), at = (t: number, k: number) => add(add(b.a, mul(d, L * t)), mul(n, (b.w / 2) * k));
    return (
      <>
        <DimRun a={at(0.14, -1)} b={at(0.14, 1)} side={0} gap={0} y={b.top + 3} wpp={wpp} color={COL.accent} text={fmtMm(b.w)} tone="accent"
          title="Beam width — click to type" onCommit={editable ? v => setBeamWidth(b.id, v) : undefined} />
        <DimVert p={at(0.34, 1)} out={n} z0={b.top - b.d} z1={b.top} wpp={wpp} plan={top} pre="D" text={fmtMm(b.d)}
          title="Beam depth (how far it hangs) — click to type" onCommit={editable ? v => patchBeam(b.id, { d: v }) : undefined} />
        <DimVert p={at(0.7, 1)} out={n} z0={0} z1={b.top} wpp={wpp} plan={top} pre="↑" text={fmtMm(b.top)}
          title="Top of the beam from the floor — click to type" onCommit={editable ? v => patchBeam(b.id, { top: v }) : undefined} />
      </>
    );
  };
  const grabbing = (e: React.PointerEvent) => { e.stopPropagation(); e.preventDefault(); if (get().grab) { commitGrab(); return true; } return false; };
  /** Kapı / pencere ölçüleri: en (model dış ölçüsü) + iki yanındaki mesafe zincir ölçü olarak iç yüzde; yükseklik ve (pencere) alt kot
   *  etiketleri. editable: yazılan değer uygulanır. live: araçtaki aday — yazılan mesafe ölçülen yanda görünür. */
  const openDims = (f: OFrame, editable: boolean, live?: { from: 'a' | 'b'; typed: string }) => {
    const st = { nodes: dg.g.nodes, walls: dg.g.walls, opens }, y = f.o.sill + f.hh + f.md.ovT + 4;
    const pt = (u: number) => add(add(f.A, mul(f.d, u)), mul(f.inN, f.T / 2));
    const side = (a: P2, b: P2) => (dot(leftN(unit(sub(b, a))), f.inN) > 0 ? 1 : -1) * 26 * wpp;
    const a = pt(f.u - f.o.w / 2), b = pt(f.u + f.o.w / 2), what = f.o.kind === 'door' ? 'Door' : 'Window';
    const els: React.ReactNode[] = [
      <DimRun key="w" a={a} b={b} side={side(a, b)} gap={3 * wpp} y={y} wpp={wpp} color={COL.accent} text={fmtMm(f.o.w)} tone="accent"
        title={editable ? `${what} width — click to type` : undefined} onCommit={editable ? v => { patchOpen(f.o.id, { w: v }); } : undefined} />,
    ];
    for (const gp of openGaps(st, f)) {
      if (gp.to - gp.from < 0.5) continue;
      const p = pt(gp.from), q = pt(gp.to), on = !!live && (live.from === 'a') === (gp.side < 0);
      els.push(<DimRun key={`g${gp.side}`} a={p} b={q} side={side(p, q)} gap={3 * wpp} y={y} wpp={wpp} color={on || editable ? COL.accent : COL.dim} tone={on || editable ? 'accent' : 'ink'}
        text={on && live?.typed ? live.typed : fmtMm(gp.to - gp.from)} title={editable ? 'Distance — click to type and the opening slides' : undefined}
        onCommit={editable ? v => setOpenGap(f.o.id, gp.side, v) : undefined} />);
    }
    els.push(<DimLabel key="h" at={w3(oAt(f, f.hw / 2, -50 * wpp), f.o.sill + f.hh * 0.55)} pre="H" text={fmtMm(f.o.h)} tone="ink"
      title={editable ? `${what} height — click to type` : undefined} onCommit={editable ? v => { patchOpen(f.o.id, { h: v }); } : undefined} />);
    if (f.o.kind === 'window') els.push(<DimLabel key="s" at={w3(oAt(f, f.hw / 2, -76 * wpp), Math.max(2, f.o.sill / 2))} pre="↑" text={fmtMm(f.o.sill)} tone="ink" zero
      title={editable ? 'Height from the floor — click to type' : undefined} onCommit={editable ? v => { patchOpen(f.o.id, { sill: v }); } : undefined} />);
    return els;
  };
  const selOF = sel ? ofr.find(f => f.o.id === sel) ?? null : null, ghostOF = oghost ? ofr.find(f => f.o.id === '__oghost') ?? null : null;
  const swings = useMemo(() => (top ? ofr.flatMap(swingLines) : []), [top, ofr]);
  /** Köşe kotu etiketi: düğümün DIŞ tarafında durur (duvar gövdesi ve tutamaklar tıklanabilir kalsın); yazılınca o köşe yükselir / alçalır. */
  const nodeTag = (id: string) => {
    const n = nodes[id], g = { nodes, walls };
    if (!n) return null;
    let o = v2(0, 0), t = 0;
    for (const w of walls) if (w.a === id || w.b === id) {
      const A = nodes[w.a], B = nodes[w.b];
      if (!A || !B || dist(A, B) < 1) continue;
      o = sub(o, mul(leftN(unit(sub(B, A))), innerSide(g, w))); t = Math.max(t, w.t);
    }
    if (!t) return null;
    const L = len(o), h = nodeH(walls, id);
    // Planda düğümün dışında; 3B'de köşenin tam üstünde (tutamağın bir satır yukarısında).
    const at = top ? add(n, mul(L > 0.2 ? mul(o, 1 / L) : v2(0, 1), t * 0.75 + 18 * wpp)) : n;
    return <DimLabel key={`nh${id}`} at={w3(at, h + 3)} up={top ? 0 : 24} text={fmtMm(h)} pre="↕" tone="ink"
      title="Top height at this corner — click and type. The walls slope up or down to it" onCommit={v => setNodeHeight(id, v)} />;
  };

  const grabBeam = grab?.kind === 'beam' || grab?.kind === 'beamMove' ? beams.find(b => b.id === grab.id) ?? null : null;
  const sketching = useDraft(s => s.activePlane !== 'ground' || s.planePick);   // yüzüne çizilirken ölçü ve tutamaklar çizimin üstünde durmasın
  const selTop = sel && !sketching && show.top !== false ? tops.find(t => t.id === sel) ?? null : null, freeTop = tool === 'top' && tcfg.mode === 'free', selSink = sel && !sketching && show.top !== false ? sinkOf({ tops }, sel) : null, selTile = sel && !sketching ? vTiles.find(t => t.tile.id === sel) ?? null : null;
  const yTop = (grab?.kind === 'beam' && grabBeam ? grabBeam.top : freeTop ? (tempTop?.z1 ?? tcfg.top) : cfg.h) + 3, base = cursor?.base ?? null;
  const drawing = tool === 'wall' && !!cursor;
  const beamDraw = grab?.kind === 'beam' && !!cursor;
  const pointing = (tool === 'wall' || freeTop) && !!cursor;
  const segLen = base && cursor ? dist(base, cursor.p) : 0;
  const curAng = base && cursor ? Math.atan2(cursor.p.y - base.y, cursor.p.x - base.x) : 0;
  const prevA = drawing && cfg.angle === 'corner' ? prevAngle() : null;
  const trackLen = wpp * 6000;
  const moveWalls = move ? walls.filter(w => w.a === move.nodeId || w.b === move.nodeId) : [];
  const grabCol = grab?.kind === 'col' ? cols.find(c => c.id === grab.id) ?? null : null;
  const ghostCol = tool === 'column' && ghost ? ghost.col : null;
  const guideCol = ghostCol ?? grabCol;
  /** Tezgah ölçüleri: dörtgende boy ve en (boşta olan yanda), özel şekilde bütün düz kenarlar; yazılınca boştaki komşu kenar kayar. */
  const topDims = (t: SpaceTop, editable: boolean) => {
    const E = topEdges(t.sh), y = t.z + t.t + 3, held = (e: TopEdge) => topGap({ nodes, walls, cols, tops }, t, e) === 0;
    const show4 = E.length === 4 && t.sh[0].v.length === 4 ? [E[0], E[1]].map((e, k) => (held(e) && !held(E[k + 2]) ? E[k + 2] : e)) : E.filter(e => e.L > 34 * wpp);
    return show4.map(e => (
      <DimRun key={`te${e.i}`} a={e.a} b={e.b} side={-26 * wpp} gap={3 * wpp} y={y} wpp={wpp} color={COL.accent} text={fmtMm(e.L)} tone="accent"
        title={editable ? 'Click to type — the free end moves, an end against a wall stays' : undefined} onCommit={editable ? v => setTopLen(t.id, e, v) : undefined} />
    ));
  };
  /** Dolabın plandaki izi, üst kotunda (gösterilen başlangıç / imlecin altındaki). */
  const modRing = (r: RunTarget | null, key: string, w: number) => {
    const m = r?.kind === 'mod' && tool === 'top' ? modsNow().find(x => x.id === r.id) : null;
    return m && <Line key={key} points={m.segs.flatMap(([a, b]) => [a3(a, m.y1 + 2), a3(b, m.y1 + 2)])} segments color={COL.accent} lineWidth={w} depthTest={false} renderOrder={1101} transparent />;
  };
  const massMesh = (m: Mass, H?: number) => (
    <WallMesh key={m.id} id={m.id} poly={m.poly} pk={keyOf(m.poly)} h={m.z1 - m.z0} z0={m.z0} H={H} kind={m.kind} look={lookOf(m.id)} top={top} skin={top ? null : stepped.get(m.id)?.skin} />
  );

  return (
    <>
      {show.floor && floors.map((f, i) => <FloorMesh key={i} poly={f} walls={wallPolys} />)}
      <group ref={group}>
        {/* Duvarlar (boşluklu olanlar dilim dilim). Planda kesit kotunun üstündeki dilim (lento) çizilmez, altındaki (pencere altı) taranmaz. */}
        {show.wall && vmasses.map((m, i) => (m.kind !== 'wall' || (top ? m.z0 >= PLAN_CUT : stepped.has(m.id)) ? null : (
          <WallMesh key={`${m.id}:${i}`} id={m.id} poly={m.poly} pk={keyOf(m.poly)} h={m.z1 - m.z0} z0={m.z0} H={dg.g.walls.find(w => w.id === m.id)?.h}
            look={lookOf(m.id)} top={top && m.z1 > PLAN_CUT} vz={m.vz?.map(v => v - m.z0)} ring={!cutIds.has(m.id)} />
        )))}
        {show.wall && !top && masses.map(m => { const h = m.kind === 'wall' ? stepped.get(m.id) : undefined; return h ? massMesh(m, h.H) : null; })}
        {ofr.map(f => <OpeningMesh key={f.o.id} f={f} look={lookOf(f.o.id)} bad={f.o.id === '__oghost' && !oghost?.ok} show={show} />)}
        {masses.filter(m => m.kind !== 'wall').map(m => massMesh(m, m.kind === 'beam' ? m.z1 : undefined))}
        {tempBeam && massMesh(mass(tempBeam.id, 'beam', beamPoly(tempBeam), Math.max(0, tempBeam.top - tempBeam.d), tempBeam.top), tempBeam.top)}
        {ghostCol && massMesh(mass('__ghost', 'col', colPoly(ghostCol), 0, ghostCol.h))}
        {vTops.map(m => <TopMesh key={m.id} m={m} look={tool === 'top' && trun.from && trun.over?.id === m.id ? 'hover' : lookOf(m.id)} skin={topSkins.get(m.id)} />)}
        {tempTop && <TopMesh m={tempTop} look="temp" />}
        {show.top !== false && tops.flatMap(t => (t.sinks ?? []).map(k => <SinkMesh key={k.id} t={t} s={k} look={lookOf(k.id)} bad={sinkHoles(t).bad.has(k.id)} />))}
        {vTiles.map(s => <TileMesh key={s.tile.id} s={s} look={lookOf(s.tile.id)} />)}
        {tempTile && <TileMesh s={tempTile} look="temp" />}
      </group>
      {/* Tezgah: gösterilen dolapların izi, sonucun ölçüsü ve nerede bittiği. */}
      {modRing(trun.from, 'tf', 2.6)}
      {trun.over?.id !== trun.from?.id && modRing(trun.over, 'to', 1.8)}
      {tool === 'top' && trun.res && tempTop && (() => {
        const E = topEdges(polySh(tempTop.poly)), a = E.reduce((p, q) => (q.L > p.L + 0.5 ? q : p)), b = E[(E.indexOf(a) + 1) % E.length];
        return <>{[a, b].map((e, k) => <DimRun key={`tt${k}`} a={e.a} b={e.b} side={-26 * wpp} gap={3 * wpp} y={tempTop.z1 + 3} wpp={wpp} color={COL.accent} text={fmtMm(e.L)} tone="accent" />)}</>;
      })()}
      {tool === 'top' && trun.over && (trun.from || trun.over.kind === 'mod') && (
        <Html position={w3(trun.over.p, trun.res ? trun.res.z + tcfg.t : tcfg.top)} center zIndexRange={[46, 0]} style={{ pointerEvents: 'none' }}>
          <span style={{ ...TIP_BOX, padding: '3px 8px', fontSize: 11, color: trun.err ? '#b91c1c' : COL.track, fontWeight: 600, transform: 'translateY(-34px)', display: 'block', whiteSpace: 'nowrap' }}>
            {trun.err ?? trun.res?.note ?? 'Start here'}</span>
        </Html>
      )}
      {selTop && !tool && !move && (!grab || grab.id === selTop.id) && (() => {
        const y = selTop.z + selTop.t + 3, st = { nodes, walls, cols, tops };
        return (
          <>
            {topDims(selTop, !grab)}
            {topEdges(selTop.sh).filter(e => e.free && e.L > 24 * wpp).map(e => {
              const o = mul(add(e.a, e.b), 0.5), g = topGap(st, selTop, e);
              return (
                <React.Fragment key={`tg${e.i}`}>
                  {(!grab || (grab.kind === 'top' && grab.i === e.i)) && <Grip at={w3(o, y)} live={!grab} title="Move this edge — drag, or click then click the new place"
                    onDown={ev => { if (!grabbing(ev)) beginGrab({ kind: 'top', id: selTop.id, i: e.i }, { x: ev.clientX, y: ev.clientY }); }} />}
                  {g !== null && g > 0.5 && <DimArrow a={add(o, mul(unit(sub(e.b, e.a)), 30 * wpp))} b={add(add(o, mul(unit(sub(e.b, e.a)), 30 * wpp)), mul(e.n, g))} y={y} wpp={wpp} color={COL.dim} text={fmtMm(g)} tone="ink"
                    title="Gap — click and type; 0 takes the worktop up to it" onCommit={!grab ? v => shiftTopEdge(selTop.id, e.i, g - v) : undefined} />}
                </React.Fragment>
              );
            })}
            {(!grab || (grab.kind === 'top' && grab.i === null)) && <Grip at={w3(topCenter(selTop), y)} live={!grab} round title="Move the worktop — drag, or click then click the new place"
              onDown={ev => { if (!grabbing(ev)) beginGrab({ kind: 'top', id: selTop.id, i: null }, { x: ev.clientX, y: ev.clientY }); }} />}
            {tguide.length > 0 && <Line points={tguide.flatMap(([p, q]) => { const d = unit(sub(q, p)); return [a3(sub(p, mul(d, 400)), y), a3(add(q, mul(d, 400)), y)]; })} segments color={COL.track} lineWidth={1.2} dashed
              dashSize={4 * wpp} gapSize={3 * wpp} depthTest={false} renderOrder={1100} transparent />}
          </>
        );
      })()}
      {/* Seramik aracı: tezgahın duvara değen noktaları, imleçteki uç, sonucun ölçüsü. */}
      {dots.length > 0 && <Line points={splashNow().lines.filter(l => !l.bridge).flatMap(l => [a3(l.a, l.z + 2), a3(l.b, l.z + 2)])} segments color={COL.accent} lineWidth={2} depthTest={false} renderOrder={1099} transparent opacity={0.75} />}
      {dots.map((d, i) => { const from = !!lrun.from && dist(lrun.from.p, d.p) < 2, on = !!lrun.over?.node && dist(lrun.over.p, d.p) < 2; return <Html key={`td${i}`} position={w3(d.p, d.z + 2)} center zIndexRange={[46, 0]} style={{ pointerEvents: 'none' }}><i data-tile-dot={i} className={`sp-dot${from ? ' from' : ''}${on ? ' on' : ''}`} /></Html>; })}
      {tool === 'tile' && lcfg.mode === 'run' && [lrun.from && !dots.some(d => dist(d.p, lrun.from!.p) < 2) ? { p: lrun.from.p, c: ' from' } : null, lrun.over && !lrun.over.node ? { p: lrun.over.p, c: ' on' } : null].map((x, i) => x && <Html key={`tx${i}`} position={w3(x.p, (lrun.over?.z ?? 0) + 2)} center zIndexRange={[46, 0]} style={{ pointerEvents: 'none' }}><i className={`sp-dot${x.c}`} /></Html>)}
      {tool === 'tile' && (lrun.err || lrun.over || tempTile) && (() => {
        const g = tempTile?.segs, at = lrun.over ? w3(lrun.over.p, lrun.over.z) : g ? w3(mul(add(g[0].a, g[0].b), 0.5), g[0].z + g[0].h) : null; if (!at) return null;
        const L = g?.reduce((n, x) => n + x.L, 0) ?? 0;
        return <Html position={at} center zIndexRange={[47, 0]} style={{ pointerEvents: 'none' }}><span style={{ ...TIP_BOX, padding: '3px 8px', fontSize: 11, color: lrun.err ? '#b91c1c' : COL.track, fontWeight: 600, transform: 'translateY(-34px)', display: 'block', whiteSpace: 'nowrap' }}>
          {lrun.err ?? (g ? `${fmtMm(L)} × ${fmtMm(g[0].h)}` : lrun.over?.node ? 'Start here' : 'Start here, or at a point')}</span></Html>;
      })()}
      {selTile && !tool && !move && (!grab || grab.id === selTile.tile.id) && (() => {
        const { tile: t, segs } = selTile, first = segs[0], last = segs[segs.length - 1], out = (g: SplashSeg, e: 0 | 1) => mul(g.d, e ? 1 : -1), front = (g: SplashSeg, p: P2) => add(p, mul(g.n, t.t + 2)), acc = COL.accent;
        if (t.kind === 'run') return (
          <>
            {(!grab || grab.kind !== 'tile') && <DimVert p={front(first, first.a)} out={out(first, 0)} z0={first.z} z1={first.z + first.h} wpp={wpp} plan={top} pre="↕" text={fmtMm(first.h)} title="Height of the tiles — click and type" onCommit={v => patchTile(t.id, { h: v, auto: false })} />}
            {([['a', first, first.a, 0], ['b', last, last.b, 1]] as const).map(([e, g, p, k]) => (!grab || (grab.kind === 'tile' && grab.end === e)) && <Grip key={e} at={w3(front(g, sub(p, mul(out(g, k), 12 * wpp))), g.z + 14 * wpp)} live={!grab} title="Move this end along the wall — drag, or click then click the new place"
              onDown={ev => { if (!grabbing(ev)) beginGrab({ kind: 'tile', id: t.id, end: e }, { x: ev.clientX, y: ev.clientY }); }} />)}
          </>
        );
        const pl = overPlace(t), y = first.z + first.h * 0.35, P = (u: number) => front(first, add(pl!.host.a, mul(pl!.host.d, u))), l = pl ? pl.u - t.w / 2 - pl.gap.l : 0, r = pl ? pl.gap.r - pl.u - t.w / 2 : 0;
        return (
          <>
            {!grab && <DimVert p={front(first, first.b)} out={first.d} z0={first.z} z1={first.z + first.h} wpp={wpp} plan={top} pre="↕" text={fmtMm(first.h)} title="Height of this piece — click and type" onCommit={v => patchTile(t.id, { h: v })} />}
            {!grab && <DimLabel at={w3(front(first, t.c), first.z + first.h - 26 * wpp)} pre="↔" text={fmtMm(t.w)} tone="accent" title="Width of this piece — click and type" onCommit={v => patchTile(t.id, { w: v })} />}
            {pl && l > 0.5 && <DimArrow a={P(pl.u - t.w / 2)} b={P(pl.gap.l)} y={y} wpp={wpp} color={acc} text={fmtMm(l)} tone="ink" title="Gap — click and type; 0 takes it up to there" onCommit={!grab ? v => setOverGap(t.id, 'l', v) : undefined} />}
            {pl && r > 0.5 && <DimArrow a={P(pl.u + t.w / 2)} b={P(pl.gap.r)} y={y} wpp={wpp} color={acc} text={fmtMm(r)} tone="ink" title="Gap — click and type; 0 takes it up to there" onCommit={!grab ? v => setOverGap(t.id, 'r', v) : undefined} />}
            <Grip at={w3(front(first, t.c), first.z + first.h / 2)} live={!grab} round title="Move it along the tiles — drag, or click then click the new place" onDown={ev => { if (!grabbing(ev)) beginGrab({ kind: 'tile', id: t.id, end: null }, { x: ev.clientX, y: ev.clientY }); }} />
          </>
        );
      })()}
      {/* Seçili evye: tezgahın kenarlarına uzaklıklar (tıkla → yaz) + taşıma tutamağı. */}
      {selSink && !tool && !move && (!grab || grab.id === selSink.sink.id) && (() => {
        const { top: t, sink: k } = selSink, y = t.z + t.t + 6, G = sinkGaps(t, k), { d, n } = sinkAxes(k.dir), [w, , h] = k.def.size, c = sinkInfo(k.def).bowls[0], sgn = k.flip ? -1 : 1;
        const NAME: Record<SinkSide, string> = { l: 'left', r: 'right', f: 'front', b: 'back' };
        return (
          <>
            {(['l', 'r', 'f', 'b'] as const).filter(e => Number.isFinite(G[e].g) && G[e].g > 0.5).map(e => {
              const o = add(G[e].o, e === 'l' || e === 'r' ? mul(n, h * 0.22) : mul(d, w * 0.3));
              return <DimArrow key={e} a={o} b={add(o, mul(G[e].n, G[e].g))} y={y} wpp={wpp} color={COL.accent} text={fmtMm(G[e].g)} tone="accent" title={`To the ${NAME[e]} edge of the worktop — click and type`} onCommit={!grab ? v => { setSinkGap(k.id, e, v); } : undefined} />;
            })}
            <Grip at={w3(add(k.p, add(mul(d, sgn * c.u), mul(n, c.v))), y)} live={!grab} round title="Move the sink on the worktop — drag, or click then click the new place" onDown={ev => { if (!grabbing(ev)) beginGrab({ kind: 'sink', id: k.id }, { x: ev.clientX, y: ev.clientY }); }} />
            {tguide.length > 0 && grab && <Line points={tguide.flatMap(([p, q]) => [a3(p, y), a3(q, y)])} segments color={COL.track} lineWidth={1.2} dashed dashSize={4 * wpp} gapSize={3 * wpp} depthTest={false} renderOrder={1100} transparent />}
          </>
        );
      })()}
      {freeTop && tpts.length > 0 && (
        <Line points={[...tpts, ...(cursor && segLen > 0.5 ? [cursor.p] : [])].concat(tpts.length === 1 && !(cursor && segLen > 0.5) ? [tpts[0]] : []).map(p => a3(p, yTop))} color={COL.accent} lineWidth={1.6} depthTest={false} renderOrder={1101} transparent />
      )}
      {freeTop && base && segLen > 40 * wpp && <DimRun a={base} b={cursor!.p} side={22 * wpp} gap={3 * wpp} y={yTop} wpp={wpp} color={COL.accent} text={fmtMm(segLen)} tone="accent" />}
      {outline3d && outline3d.length > 0 && <Line points={outline3d} segments color={wire ? WIRE_INK : COL.edge} lineWidth={wire ? 1.15 : 1} renderOrder={4} transparent opacity={wire ? 1 : 0.82} userData={RT_EDGE} />}
      {!top && [wire ? sel : null, hover === sel ? null : hover].filter((id, i, a): id is string => !!id && cutIds.has(id) && !stepped.has(id) && a.indexOf(id) === i).map(id => {
        const fl = featureLines(vmasses.filter(m => m.id === id)), pts: [number, number, number][] = [], on = id === sel || id === move?.wallId || id === grab?.id;
        for (const [a, b, za, zb] of fl.h) pts.push(a3(a, za), a3(b, zb));
        for (const [p, z0, z1] of fl.v) pts.push(a3(p, z0), a3(p, z1));
        return pts.length ? <Line key={`ring${id}`} points={pts} segments color={COL.accent} lineWidth={on ? 2.6 : 1.5} renderOrder={6} transparent opacity={on ? 1 : 0.7} /> : null;
      })}
      {strokes && strokes.base.length > 0 && <Line points={strokes.base} segments color={COL.ink} lineWidth={1.3} renderOrder={4} />}
      {strokes && strokes.accent.length > 0 && <Line points={strokes.accent} segments color={COL.accent} lineWidth={1.8} renderOrder={5} />}
      {strokes && strokes.beam.length > 0 && <Line points={strokes.beam} segments color={COL.ink} lineWidth={1.1} dashed dashSize={9 * wpp} gapSize={5 * wpp} renderOrder={5} />}
      {strokes && strokes.beamSel.length > 0 && <Line points={strokes.beamSel} segments color={COL.accent} lineWidth={1.6} dashed dashSize={9 * wpp} gapSize={5 * wpp} renderOrder={5} />}

      {/* Seçili duvar: uzunluk ölçüsü (tıklanınca yazılır) + uç tutamakları; taşınırken bağlı duvarların canlı ölçüleri. */}
      {show.wall && selWall && !move && dimFor(selWall, 'accent', true)}
      {show.wall && selWall && !tool && grips(selWall)}
      {/* Seçili duvarın iki ucundaki üst kot — yazılınca duvar o uca doğru eğilir. */}
      {show.wall && selWall && !tool && !move && !grab && [selWall.a, selWall.b].map(nodeTag)}
      {/* Bölücü modu: bölücüler (yalnız burada görünür), bütün köşe kotları, imleçteki bölme yeri + iki yanının iç ölçüsü. */}
      {tool === 'split' && show.wall && (() => {
        const g = { nodes, walls }, ids = Object.keys(nodes).filter(id => walls.some(w => w.a === id || w.b === id));
        const ticks: [number, number, number][] = [];
        const tick = (w: SpaceWall, at: P2, y: number, ext: number): [number, number, number][] => {
          const n = mul(leftN(unit(sub(nodes[w.b], nodes[w.a]))), w.t / 2 + ext * wpp);
          return [a3(sub(at, n), y), a3(add(at, n), y)];
        };
        for (const id of ids) { const dv = dividerOf(g, id); if (dv && id !== sghost?.rm) ticks.push(...tick(dv[0], nodes[id], nodeH(walls, id) + 3, 7)); }
        const gw = sghost ? walls.find(w => w.id === sghost.wall) ?? null : null, RED = '#dc2626';
        return (
          <>
            {ticks.length > 0 && <Line points={ticks} segments color={COL.track} lineWidth={2} dashed dashSize={4 * wpp} gapSize={3 * wpp} depthTest={false} renderOrder={1100} transparent />}
            {ids.map(nodeTag)}
            {sghost && gw && (
              <>
                <Line points={tick(gw, sghost.at, gw.h + 4, 11)} color={sghost.rm ? RED : sghost.ok ? COL.accent : COL.ref} lineWidth={2.4} depthTest={false} renderOrder={1102} transparent />
                {sghost.rm ? (
                  <Html position={w3(sghost.fp, gw.h + 4)} center zIndexRange={[46, 0]} style={{ pointerEvents: 'none' }}>
                    <span style={{ ...TIP_BOX, padding: '2px 7px', fontSize: 10.5, color: RED, fontWeight: 600, transform: 'translateY(-22px)', display: 'block', whiteSpace: 'nowrap' }}>Click to remove divider</span>
                  </Html>
                ) : (
                  <>
                    {dist(sghost.pa, sghost.fp) > 1 && <DimRun a={sghost.pa} b={sghost.fp} side={innerSide(g, gw) * 24 * wpp} gap={3 * wpp} y={gw.h + 3} wpp={wpp}
                      color={sghost.from === 'a' ? COL.accent : COL.dim} tone={sghost.from === 'a' ? 'accent' : 'ink'}
                      text={sghost.from === 'a' ? (styped || fmtMm(sghost.d)) : fmtMm(sghost.L - sghost.d)} />}
                    {dist(sghost.fp, sghost.pb) > 1 && <DimRun a={sghost.fp} b={sghost.pb} side={innerSide(g, gw) * 24 * wpp} gap={3 * wpp} y={gw.h + 3} wpp={wpp}
                      color={sghost.from === 'b' ? COL.accent : COL.dim} tone={sghost.from === 'b' ? 'accent' : 'ink'}
                      text={sghost.from === 'b' ? (styped || fmtMm(sghost.d)) : fmtMm(sghost.L - sghost.d)} />}
                  </>
                )}
              </>
            )}
          </>
        );
      })()}
      {/* Duvarın karşısı: her farklı mesafe için bir ölçü oku. Turuncu = referans (kayarken canlı güncellenir, tıklanıp yazılır); gri kesikli
          oklara tıklanınca referans o olur. Kaydırma oku referans ölçünün dibinde durur (ölçü kısaysa yanına kayar). */}
      {show.wall && selWall && !tool && !move && (!grab || (grab.kind === 'wall' && grab.id === selWall.id)) && (() => {
        const fr = shiftFrame({ nodes, walls }, selWall), y = selWall.h + 3, moving = grab?.kind === 'wall' ? grab : null;
        if (!fr) return null;
        const at = wRef ? (wRef.t < 150 * wpp ? add(wRef.o, mul(leftN(fr.n), 24 * wpp)) : wRef.o) : fr.mid;
        return (
          <>
            {wGaps?.gaps.filter(gp => gp.t > 0.5).map(gp => {
              const on = gp === wRef, to = add(gp.o, mul(fr.n, gp.t));
              return (
                <DimArrow key={`wg${Math.round(gp.t)}`} a={gp.o} b={to} y={y} wpp={wpp} color={on ? COL.accent : COL.dim} tone={on ? 'accent' : 'ink'} dashed={!on}
                  text={on && moving?.typed ? moving.typed : fmtMm(gp.t)}
                  title={moving ? undefined : on ? 'Inside distance to the opposite wall — click and type to move the wall' : 'Click to measure from this one'}
                  onPick={!moving && !on ? () => useSpace.setState({ wref: gp.ids[0] ?? null }) : undefined}
                  onCommit={!moving && on ? v => setWallGap(selWall.id, gp, v) : undefined} />
              );
            })}
            <WallArrow at={at} n={fr.n} y={y} wpp={wpp} live={!grab}
              onDown={e => { e.stopPropagation(); e.preventDefault(); if (get().grab) { commitGrab(); return; } beginGrab({ kind: 'wall', id: selWall.id }, { x: e.clientX, y: e.clientY }); }} />
          </>
        );
      })()}
      {/* Kapı / pencere: planda açılış yayı; seçiliyken ölçüler + taşıma tutamağı; araçta adayın ölçüleri (onay sol panelde). */}
      {swings.length > 0 && <Line points={swings} segments color={COL.ink} lineWidth={1} renderOrder={5} transparent opacity={0.85} />}
      {selOF && !tool && !move && (!grab || grab.id === selOF.o.id) && (
        <>
          {openDims(selOF, !grab)}
          <Grip key="go" at={w3(oAt(selOF, selOF.hw / 2, selOF.T / 2), selOF.o.sill + selOF.hh + selOF.md.ovT + 4)} live={!grab} round
            title={`Move the ${selOF.o.kind} — drag along the wall, or click then click the new place (another wall works too)`}
            onDown={e => { if (!grabbing(e)) beginGrab({ kind: 'open', id: selOF.o.id }, { x: e.clientX, y: e.clientY }); }} />
        </>
      )}
      {ghostOF && openDims(ghostOF, false, { from: oghost!.from, typed: otyped })}
      {/* Karşıda bir şey yoksa: eski yerden yeni yere kayma ölçüsü. */}
      {grab?.kind === 'wall' && grab.gap0 === null && Math.abs(grab.d) > 0.5 && (() => {
        const w = walls.find(x => x.id === grab.id), to = add(grab.from, mul(grab.n, grab.d));
        return w ? <DimArrow a={grab.from} b={to} y={w.h + 3} wpp={wpp} color={COL.accent} tone="accent"
          text={`${grab.d < 0 ? '−' : ''}${grab.typed ? grab.typed.replace('-', '') : fmtMm(Math.abs(grab.d))}`} /> : null;
      })()}
      {move && moveWalls.map(w => dimFor(w, 'accent', false))}
      {move && !selWall && moveWalls[0] && grips(moveWalls[0])}

      {/* Seçili kolon: en / derinlik ölçüleri + yüzlerinden duvarlara açıklık okları (yazılınca kayar) + orta tutamak (sürükle / tıkla-taşı).
          Araç sürerken (yeni kolon / kiriş yerleştirilirken) ölçüler yalnız gösterilir, tutamak yok — tıklamalar sahneye gitsin. */}
      {show.struct && selCol && !grab && colSizeDims(selCol, !tool)}
      {show.struct && selCol && !grab && gapDims(selCol.id, { nodes, walls, cols, beams }, selCol.h + 3, !tool, COL.accent)}
      {show.struct && selCol && !move && !tool && (
        <Grip key="gc" at={w3(selCol.c, selCol.h + 3)} live={!grab} round title="Move the column — drag, or click then click the new place"
          onDown={e => { if (!grabbing(e)) beginGrab({ kind: 'col', id: selCol.id }, { x: e.clientX, y: e.clientY }); }} />
      )}
      {/* Seçili kiriş: boy ölçüsü + iki yanından açıklık okları + uç tutamakları. */}
      {show.struct && selBeam && !grab && beamLenDim(selBeam, !tool)}
      {show.struct && selBeam && !grab && beamSizeDims(selBeam, !tool)}
      {show.struct && selBeam && !grab && gapDims(selBeam.id, { nodes, walls, cols, beams }, selBeam.top + 3, !tool, COL.accent)}
      {show.struct && selBeam && !move && !tool && (['a', 'b'] as const).map(k => (
        <Grip key={`gb${k}`} at={w3(selBeam[k], selBeam.top + 3)} live={!grab} title="Move this beam end to shorten / lengthen — drag, or click then click"
          onDown={e => { if (!grabbing(e)) beginGrab({ kind: 'beam', id: selBeam.id, end: k }, { x: e.clientX, y: e.clientY }); }} />
      ))}
      {show.struct && selBeam && !move && !tool && (
        <Grip key="gbm" at={w3(mul(add(selBeam.a, selBeam.b), 0.5), selBeam.top + 3)} live={!grab} round
          title="Move the beam — it spans between the supports where you drop it"
          onDown={e => { if (!grabbing(e)) beginGrab({ kind: 'beamMove', id: selBeam.id }, { x: e.clientX, y: e.clientY }); }} />
      )}
      {grabBeam && beamLenDim(grabBeam, false)}
      {grab?.kind === 'beamMove' && grabBeam && gapDims(grabBeam.id, { nodes, walls, cols, beams }, grabBeam.top + 3, false, COL.track)}
      {/* Kiriş aracı: imleçte iki destek arasına oturmuş kiriş — canlı boy ve yan açıklıklar. */}
      {tempBeam && beamLenDim(tempBeam, false)}
      {tempBeam && gapDims(tempBeam.id, { nodes, walls, cols, beams: [...beams, tempBeam] }, tempBeam.top + 3, false, COL.track)}
      {(tempBeam || grab?.kind === 'beamMove') && bghost && bghost.guides.length > 0 && (
        <Line points={bghost.guides.flatMap(([p, q]) => { const d = unit(sub(q, p)), e = 400; return [a3(sub(p, mul(d, e)), bghost.beam.top + 2), a3(add(q, mul(d, e)), bghost.beam.top + 2)]; })}
          segments color={COL.track} lineWidth={1.2} dashed dashSize={4 * wpp} gapSize={3 * wpp} depthTest={false} renderOrder={1100} transparent />
      )}

      {/* Kolon yerleştirme / taşıma: yaslandığı çizgiler (kılavuz) + duvarlara canlı açıklıklar. */}
      {guideCol && ghost && ghost.guides.length > 0 && (
        <Line points={ghost.guides.flatMap(([p, q]) => { const d = unit(sub(q, p)), e = 400; return [a3(sub(p, mul(d, e)), guideCol.h + 2), a3(add(q, mul(d, e)), guideCol.h + 2)]; })}
          segments color={COL.track} lineWidth={1.2} dashed dashSize={4 * wpp} gapSize={3 * wpp} depthTest={false} renderOrder={1100} transparent />
      )}
      {ghostCol && gapDims('__ghost', { nodes, walls, cols: [...cols, ghostCol], beams }, ghostCol.h + 3, false, COL.track)}
      {grabCol && gapDims(grabCol.id, { nodes, walls, cols, beams }, grabCol.h + 3, false, COL.track)}

      {/* Çizim: referans çizgisi (tıklanan noktalar), izleme çizgisi, açı yayı, canlı uzunluk, yakalama işareti, imleç yanındaki giriş. */}
      {drawing && chain && (
        <Line points={[...chain.pts, ...(cursor && segLen > 0.5 ? [cursor.p] : [])].map(p => a3(p, yTop))} color={COL.accent} lineWidth={1.2} dashed
          dashSize={6 * wpp} gapSize={4 * wpp} depthTest={false} renderOrder={1101} transparent />
      )}
      {beamDraw && base && segLen > 0.5 && (
        <Line points={[a3(base, yTop), a3(cursor!.p, yTop)]} color={COL.accent} lineWidth={1.2} dashed dashSize={6 * wpp} gapSize={4 * wpp} depthTest={false} renderOrder={1101} transparent />
      )}
      {(pointing || move || beamDraw) && cursor?.track && (
        <Line points={[a3(cursor.track.from, yTop), a3(add(cursor.track.from, mul(dirOf(cursor.track.ang), trackLen)), yTop)]} color={COL.track} lineWidth={1}
          dashed dashSize={3 * wpp} gapSize={3 * wpp} depthTest={false} renderOrder={1100} transparent opacity={0.75} />
      )}
      {drawing && base && segLen > 40 * wpp && (
        <>
          <AngleArc at={base} from={prevA !== null ? prevA + Math.PI : 0} to={curAng} y={yTop} wpp={wpp}
            label={fmtDeg(prevA !== null ? Math.abs(cornerOf(prevA, curAng)) : normDeg(curAng / RAD))} />
          {/* Ölçü, gövdenin OLMADIĞI yana (odanın içine) yazılır. */}
          <DimRun a={base} b={cursor!.p} side={(chain && chainD(nodes, chain, [...chain.pts, cursor!.p], cfg.t) > 0 ? -1 : 1) * 22 * wpp}
            gap={3 * wpp} y={yTop} wpp={wpp} color={COL.accent} text={fmtMm(segLen)} tone="accent" />
        </>
      )}
      {(pointing || move || beamDraw) && cursor?.snap && (
        <Html position={w3(cursor.snap.p, yTop)} center zIndexRange={[46, 0]} style={{ pointerEvents: 'none' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, transform: 'translateY(9px)' }}>
            {cursor.snap.join ? <span className="sp-join"><i /></span> : <SnapGlyph kind={cursor.snap.kind} />}
            <span style={{ ...TIP_BOX, padding: '1px 5px', fontSize: 9.5, color: cursor.snap.join ? '#c2410c' : COL.track, fontWeight: 600 }}>{cursor.snap.join ? 'Join' : SNAP_LABEL[cursor.snap.kind]}</span>
          </div>
        </Html>
      )}
      {/* Uç uca birleştirme: yakalanan duvar ucunun kesiği turuncu çizilir (tıklanınca iki duvar tek düğümde birleşir). */}
      {pointing && cursor?.snap?.join && nodes[cursor.snap.join.node] && (() => {
        const n = nodes[cursor.snap.join.node], P = cursor.snap.p, Q = add(n, sub(n, P));
        return <Line points={[a3(P, yTop + 1), a3(Q, yTop + 1)]} color={COL.accent} lineWidth={3.2} depthTest={false} renderOrder={1102} transparent />;
      })()}
      {(pointing || move || beamDraw) && cursor && (
        <Html position={w3(cursor.p, freeTop ? yTop : 0)} zIndexRange={[47, 0]} style={{ pointerEvents: 'none', transform: 'translate(20px, 18px)' }}><WallTip /></Html>
      )}
    </>
  );
};

// ═════════════════════════════════════════════════ 6. SPACE PANELİ ═════════════════════════════════════════════════
const SPACE_CSS = `
  .sp-grid{display:grid;gap:8px}
  .sp-rail{width:62px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 0;overflow-y:auto;overflow-x:hidden;
    background:#f3f0ea;border-right:1px solid rgba(60,50,40,0.10);box-shadow:inset -1px 0 0 rgba(255,255,255,0.7);scrollbar-width:none}
  .sp-rail::-webkit-scrollbar{display:none}
  .sp-rcap{width:54px;padding:6px 0 2px;margin-top:3px;border-top:1px solid rgba(60,50,40,0.10);text-align:center;font:600 8.5px/10px ${UI_FONT};
    letter-spacing:0.08em;text-transform:uppercase;color:#a39b91;flex-shrink:0;user-select:none}
  .sp-rcap.first{border-top:none;margin-top:0;padding-top:1px}
  .sp-rbtn{position:relative;width:54px;min-height:46px;flex-shrink:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;
    padding:4px 0 5px;border:none;border-radius:8px;outline:none;background:transparent;color:#292524;cursor:pointer;font:500 10px/1.15 ${UI_FONT};
    transition:background .12s,box-shadow .12s,color .12s}
  .sp-rbtn:hover{background:rgba(255,255,255,0.75);box-shadow:0 0 0 1px rgba(60,50,40,0.10),0 1px 2px rgba(40,30,20,0.06);color:#0c0a09}
  .sp-rbtn.on{background:#fff;color:#c2410c;font-weight:600;box-shadow:0 0 0 1px rgba(234,88,12,0.35),0 1px 3px rgba(40,30,20,0.10)}
  .sp-rbtn.on .yi{color:#ea580c}
  .sp-rbtn.on::before{content:'';position:absolute;left:-4px;top:9px;bottom:9px;width:2px;border-radius:0 2px 2px 0;background:#ea580c}
  .sp-rbtn.live::after{content:'';position:absolute;top:5px;right:6px;width:6px;height:6px;border-radius:50%;background:#ea580c;animation:sp-pulse 1.4s ease-in-out infinite}
  .sp-rbtn.soon{opacity:.34;cursor:default}
  .sp-rbtn.soon:hover{background:transparent;box-shadow:none}
  .sp-how{margin:10px 0 0;padding:0 0 0 18px;display:grid;gap:5px;font:400 11.5px/15px ${UI_FONT};color:#57534e}
  .sp-how b{font-weight:600;color:#1c1917}
  .sp-note{flex:1;font:400 11px/14px ${UI_FONT};color:#9c9590}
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
  .sp-grid .yd-cell.wide{grid-column:1 / -1}
  .sp-art{display:block;width:100%;border-radius:8px;background:#fbfaf7;box-shadow:0 0 0 1px #e9e4dc}
  .sp-art .zone{cursor:pointer}
  .sp-art .zone:hover rect{fill:rgba(234,88,12,0.06)}
  .sp-row{display:flex;align-items:center;gap:8px;min-height:30px}
  .sp-dot{display:block;width:13px;height:13px;border-radius:50%;background:#fff;border:3px solid #ea580c;box-shadow:0 1px 4px rgba(40,30,20,.4);transition:transform .12s}
  .sp-dot.on{transform:scale(1.45)} .sp-dot.from{background:#ea580c}
  .sp-tc{width:26px;height:26px;border-radius:7px;border:none;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(0,0,0,.14)} .sp-tc.on{box-shadow:0 0 0 2px #fff,0 0 0 4px #ea580c}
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
  .sp-grip.round{width:13px;height:13px;border-radius:50%;box-shadow:0 0 0 1.6px #ea580c,0 0 0 4px rgba(234,88,12,0.16),0 1px 3px rgba(40,30,20,0.35)}
  .sp-ocur{display:flex;align-items:center;gap:10px;padding:8px;border-radius:9px;background:#fff;box-shadow:0 0 0 1px #e6e1d9}
  .sp-ocur img{width:58px;height:74px;object-fit:contain;flex-shrink:0}
  .sp-ocur div{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0}
  .sp-ocur b{font:600 12.5px ${UI_FONT};color:#1c1917}
  .sp-ocur span{font:500 10.5px ${MONO_FONT};color:#78716c}
  .sp-ocur .dp-chip{height:24px;font-size:11px;margin-top:2px}
  .sp-ogc{margin:12px 0 5px;font:600 9.5px/12px ${UI_FONT};letter-spacing:0.08em;text-transform:uppercase;color:#a8a29e}
  .sp-og{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
  .sp-om{display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 2px 4px;border:none;border-radius:8px;background:#fff;cursor:pointer;
    box-shadow:0 0 0 1px #ebe6de;font:500 9.5px ${MONO_FONT};color:#78716c;transition:box-shadow .12s,background .12s}
  .sp-om img{height:60px;max-width:100%;object-fit:contain}
  .sp-om:hover{box-shadow:0 0 0 1px #cfc7bc;background:#fdfcfa}
  .sp-om.on{box-shadow:0 0 0 1.5px #ea580c,0 2px 8px -3px rgba(234,88,12,0.4);color:#c2410c;background:#fffaf5}
  .sp-dim{border:none;padding:1px 6px;border-radius:5px;font:600 11px ${MONO_FONT};white-space:nowrap;background:rgba(253,252,250,0.95);
    box-shadow:0 0 0 1px rgba(60,50,40,0.16),0 2px 6px -2px rgba(40,30,20,0.25);color:#44403c;outline:none}
  .sp-dim.accent{color:#c2410c;box-shadow:0 0 0 1px rgba(234,88,12,0.45),0 2px 6px -2px rgba(234,88,12,0.3)}
  .sp-dim.edit{cursor:text}
  .sp-dim i{font-style:normal;opacity:.55;margin-right:3px}
  .sp-join{width:16px;height:16px;border-radius:50%;border:2px solid #ea580c;background:rgba(255,247,237,0.9);display:flex;align-items:center;justify-content:center}
  .sp-join i{width:6px;height:6px;border-radius:50%;background:#ea580c}
  .sp-dim.pick{cursor:pointer;color:#78716c}
  .sp-dim.pick:hover{color:#c2410c;background:#fff7ed;box-shadow:0 0 0 1px rgba(234,88,12,0.45),0 2px 6px -2px rgba(234,88,12,0.3)}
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

/* Space paneli = Edit kenar çubuğu düzeni (Goker, 17 Aralık 2026 — "düğmeleri edit moddaki gibi ayrı tut, seçili düğmenin ayarları yanında
   gelsin; kullanıcılar ekrandakini okumaya üşenir, ilk bakışta anlaşılsın"): solda dikey ray (ikon + kısa ad, gruplu), sağda YALNIZ seçili
   düğmenin sayfası. Çizim araçları rayda seçilince hemen başlar (çalışan düğmede nabız atan nokta; yönerge durum çubuğunda), işlem bitince
   kendiliğinden kapanır; Floor / Layers / Aids yalnız sayfa açar. Sahnede bir duvar / kolon / kiriş seçilince ray o sayfaya geçer.
   GÖRÜNÜM (Goker, 22 Ara 2026: "duvar çizdiğini gösteren kocaman düğmeleri kaldır, hiç tarzım değil; başlıklar hızlı gövde / aksesuar
   arayüzleri gibi olsun"): büyük başlık + cümle + turuncu başlat / durdur düğmesi YOK. En üstte eylem çubuğu (seçili düğmenin simgesi +
   BÜYÜK HARF adı — DraftView.DockBar), altında başlık bantları (Section) ve etiket solda / değer sağda hücreler; cümle başlığın ipucunda. */
type Page = 'wall' | 'column' | 'beam' | 'split' | 'door' | 'window' | 'top' | 'tile' | 'floor' | 'layers' | 'aids';
type RailItem = { id: Page | 'door' | 'window' | 'ledge' | 'niche'; icon: IconName; label: string; desc: string; soon?: boolean };
const SP_RAIL: { cap: string; items: RailItem[] }[] = [
  { cap: 'Draw', items: [
    { id: 'wall', icon: 'space-wall', label: 'Wall', desc: 'Draw walls — click the inside corners of the room' },
    { id: 'column', icon: 'space-column', label: 'Column', desc: 'Place columns — they sit against walls by themselves' },
    { id: 'beam', icon: 'space-beam', label: 'Beam', desc: 'Place beams — the length is found by itself' },
    { id: 'split', icon: 'space-split', label: 'Split', desc: 'Split a wall at a distance, then raise or lower its corners (sloped walls)' }] },
  { cap: 'Kitchen', items: [
    { id: 'top', icon: 'space-top', label: 'Worktop', desc: 'Worktop — click the start cabinet, then a wall, a cabinet or another worktop. Or draw it freely' },
    { id: 'tile', icon: 'space-tile', label: 'Tiles', desc: 'Tiles on the wall behind the worktop — click two points of the worktop. Or a piece on top of them, for the hood' }] },
  { cap: 'Openings', items: [
    { id: 'door', icon: 'space-door', label: 'Door', desc: 'Doors — pick a model, click a wall, choose in / out' },
    { id: 'window', icon: 'space-window', label: 'Window', desc: 'Windows — pick a model, click a wall, give the height' }] },
  { cap: 'Recesses', items: [
    { id: 'ledge', icon: 'space-ledge', label: 'Ledge', desc: 'Ledge — coming soon', soon: true },
    { id: 'niche', icon: 'space-niche', label: 'Niche', desc: 'Niche — coming soon', soon: true }] },
  { cap: 'Room', items: [
    { id: 'floor', icon: 'grid', label: 'Floor', desc: 'Floor under the walls' },
    { id: 'layers', icon: 'layers', label: 'Layers', desc: 'Show / hide walls, columns, floor' },
    { id: 'aids', icon: 'snap', label: 'Aids', desc: 'Ortho, polar, snaps' }] },
];
const PAGE_INFO: Record<Page, { icon: IconName; title: string; line: string; tool?: Tool }> = {
  wall: { icon: 'space-wall', title: 'Wall', line: 'Click the inside corners of the room. The thickness goes outward.', tool: 'wall' },
  column: { icon: 'space-column', title: 'Column', line: 'Click to place. Near a wall it turns and sits against it.', tool: 'column' },
  beam: { icon: 'space-beam', title: 'Beam', line: 'Point between two walls or columns. The length is found by itself.', tool: 'beam' },
  split: { icon: 'space-split', title: 'Split & slope', line: 'Click a wall to split it. Then click a ↕ height and type — the wall slopes.', tool: 'split' },
  door: { icon: 'space-door', title: 'Door', line: 'Pick a model, click a wall. Choose inward or outward, then Place.', tool: 'door' },
  window: { icon: 'space-window', title: 'Window', line: 'Pick a model, click a wall. Give the height from the floor, then Place.', tool: 'window' },
  top: { icon: 'space-top', title: 'Worktop', line: 'Click the cabinet where it starts, then where it ends: a wall, a cabinet or another worktop.', tool: 'top' },
  tile: { icon: 'space-tile', title: 'Tiles', line: 'Click two points of the worktop: the wall between them is tiled. For the hood, put a piece on top of the tiles.', tool: 'tile' },
  floor: { icon: 'grid', title: 'Floor', line: 'Made by itself under the walls.' },
  layers: { icon: 'layers', title: 'Layers', line: 'Show or hide parts of the room.' },
  aids: { icon: 'snap', title: 'Drafting aids', line: 'Helpers while drawing.' },
};
type Hint = { title: string; key?: string } | null;
type TipFn = (title: string, key?: string) => { onMouseEnter: () => void; onMouseLeave: () => void };

/** Sayı hücresi (Edit kenar çubuğundaki hücrelerle aynı): etiket solda, değer + birim sağda; Enter / odak kaybı onaylar. */
const NumField: React.FC<{ cap: string; value: number; unit: string; onCommit: (v: number) => void; min?: number; tip?: ReturnType<TipFn>; deg?: boolean; wide?: boolean }> =
  ({ cap, value, unit, onCommit, min = 0, tip, deg, wide }) => {
    const shown = deg ? String(Math.round(value * 10) / 10) : fmtMm(value);
    const [txt, setTxt] = useState(shown);
    useEffect(() => setTxt(shown), [shown]);
    const commit = () => { const v = parseTyped(txt); if (v !== null && (deg || v > min) && v !== value) onCommit(v); else setTxt(shown); };
    return (
      <label className={`yd-cell${wide ? ' wide' : ''}`} {...tip}>
        <span className="yd-lab">{cap}</span>
        <input value={txt} onChange={e => setTxt(e.target.value)} onBlur={commit} onFocus={e => e.target.select()} inputMode="decimal" spellCheck={false}
          style={{ width: `${Math.max(3, txt.length) + 0.6}ch` }}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setTxt(shown); (e.target as HTMLInputElement).blur(); } }} />
        <span className="yd-unit">{unit}</span>
      </label>
    );
  };

/** Kayma hücresi: yazılan değer kadar uygular (+ içeri, − dışarı) ve boşalır — kalıcı bir değeri yoktur. */
const MoveField: React.FC<{ cap: string; onCommit: (v: number) => void; tip?: ReturnType<TipFn> }> = ({ cap, onCommit, tip }) => {
  const [txt, setTxt] = useState('');
  const commit = () => { const v = parseTyped(txt); if (v !== null && v !== 0) onCommit(v); setTxt(''); };
  return (
    <label className="yd-cell" {...tip}>
      <span className="yd-lab">{cap}</span>
      <input value={txt} placeholder="0" onChange={e => setTxt(e.target.value)} onBlur={commit} inputMode="decimal" spellCheck={false}
        style={{ width: `${Math.max(4, txt.length) + 0.6}ch` }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setTxt(''); (e.target as HTMLInputElement).blur(); } }} />
      <span className="yd-unit">mm</span>
    </label>
  );
};
/** Kiriş önizlemesi — plan: iki kolon arasında açıklığı kendiliğinden kaplayan kiriş (kesikli), oklu "auto" boy; R ile dik yön. */
const BeamArt: React.FC<{ turned: boolean }> = ({ turned }) => {
  const ease = { transition: 'all .25s cubic-bezier(.4,0,.2,1)' };
  return (
    <svg viewBox="0 0 236 82" className="sp-art" aria-hidden>
      <defs>
        <pattern id="sp-hatch-b" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="#78716c" strokeWidth="0.9" /><line x1="0" y1="0" x2="5" y2="0" stroke="#78716c" strokeWidth="0.9" />
        </pattern>
      </defs>
      {[[22, 10], [192, 10], [22, 52], [192, 52]].map(([x, y]) => (
        <g key={`${x}${y}`}><rect x={x} y={y} width="22" height="20" fill="#ebe6de" /><rect x={x} y={y} width="22" height="20" fill="url(#sp-hatch-b)" stroke="#44403c" strokeWidth="1" /></g>
      ))}
      <g style={{ ...ease, opacity: turned ? 0 : 1 }}>
        <rect x="44" y="14" width="148" height="12" fill="rgba(234,88,12,0.10)" stroke="#ea580c" strokeWidth="1.2" strokeDasharray="5 3" />
        <path d="M48 39H188M48 39l5-3v6zM188 39l-5-3v6z" stroke="#c2410c" strokeWidth="1" fill="#c2410c" />
        <text x="118" y="50" fontSize="8" fontFamily={MONO_FONT} fill="#c2410c" textAnchor="middle">AUTO</text>
      </g>
      <g style={{ ...ease, opacity: turned ? 1 : 0 }}>
        <rect x="27" y="30" width="12" height="22" fill="rgba(234,88,12,0.10)" stroke="#ea580c" strokeWidth="1.2" strokeDasharray="5 3" />
        <path d="M54 32V50M54 32l-3 5h6zM54 50l-3-5h6z" stroke="#c2410c" strokeWidth="1" fill="#c2410c" />
        <text x="62" y="44" fontSize="8" fontFamily={MONO_FONT} fill="#c2410c">AUTO</text>
      </g>
      <path d="M128 56l0 12 3-3 3 5 2-1-3-5h4z" fill="#fff" stroke="#292524" strokeWidth="0.9" style={{ ...ease, transform: turned ? 'translate(-80px,-30px)' : 'translate(0,-34px)' }} />
    </svg>
  );
};
/** Kolon önizlemesi — plan: duvar şeridi (taralı) ve ona yaslanan kolon (çapraz taralı), ölçüleri; 90° çevrilince en / derinlik yer değiştirir. */
const ColumnArt: React.FC<{ w: number; d: number; rot: number }> = ({ w, d, rot }) => {
  const along = rot ? d : w, out = rot ? w : d, k = Math.min(120 / Math.max(along, 1), 40 / Math.max(out, 1)), cw = along * k, ch = out * k, x = 118 - cw / 2, y = 24;
  const ease = { transition: 'all .25s cubic-bezier(.4,0,.2,1)' };
  return (
    <svg viewBox="0 0 236 82" className="sp-art" aria-hidden>
      <defs>
        <pattern id="sp-hatch-w" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#a8a29e" strokeWidth="1" /></pattern>
        <pattern id="sp-hatch-c" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="#78716c" strokeWidth="0.9" /><line x1="0" y1="0" x2="5" y2="0" stroke="#78716c" strokeWidth="0.9" />
        </pattern>
      </defs>
      <rect x="14" y="10" width="208" height="14" fill="#f3efe8" /><rect x="14" y="10" width="208" height="14" fill="url(#sp-hatch-w)" />
      {/* Birleşik dış hat: duvar + kolon tek kontur (aradaki dikiş çizilmez). */}
      <path d={`M14 10H222M14 24H${x}V${y + ch}H${x + cw}V24H222`} fill="none" stroke="#44403c" strokeWidth="1.3" style={ease} />
      <rect x={x} y={y} width={cw} height={ch} fill="#ebe6de" style={ease} />
      <rect x={x} y={y} width={cw} height={ch} fill="url(#sp-hatch-c)" style={ease} />
      <path d={`M${x} ${y + ch + 7}H${x + cw}M${x} ${y + ch + 4}v6M${x + cw} ${y + ch + 4}v6`} stroke="#ea580c" strokeWidth="1" style={ease} />
      <text x="118" y={y + ch + 17} fontSize="8.5" fontFamily={MONO_FONT} fill="#c2410c" textAnchor="middle" style={ease}>{fmtMm(along)}</text>
      <path d={`M${x + cw + 7} 24V${y + ch}M${x + cw + 4} 24h6M${x + cw + 4} ${y + ch}h6`} stroke="#ea580c" strokeWidth="1" style={ease} />
      <text x={x + cw + 13} y={24 + ch / 2 + 3} fontSize="8.5" fontFamily={MONO_FONT} fill="#c2410c" style={ease}>{fmtMm(out)}</text>
      <text x="20" y="7" fontSize="7.5" fontFamily={UI_FONT} fill="#9c9590" letterSpacing="0.06em">WALL</text>
    </svg>
  );
};
const AngleGlyph: React.FC<{ corner: boolean }> = ({ corner }) => (
  <svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden>
    {corner ? <><path d="M2 12h8l5-9" /><path d="M7 12a3 3 0 0 1 4.6-2.4" strokeWidth="1" /></> : <><path d="M2 12h14" strokeDasharray="2 2" strokeWidth="1" /><path d="M2 12l11-9" /><path d="M8 12a6 6 0 0 0-1.2-3.7" strokeWidth="1" /></>}
  </svg>
);

/* SOL SEKMELER: yandan açılan panellerin dikey sekmeleri — sol kenarda, ortada, alt alta AYRI düğmeler (Goker, 31 Ara 2026: "bitişik olması
   güzel olmamış, düğme gibi görünsün"); açık panelin sağ kenarında durur, onunla kayar. Aynı anda tek panel açık: biri açılınca öteki kapanır. Her sekme küçük bir simge + dik yazı; açık sekme araç çubuğundaki etkin düğme
   gibi: açık şeftali zemin, accent kenar. Önce araçlar (Edit · Space · Sketch), biraz boşlukla ayrılmış olarak kitaplıklar.
   KISA EKRAN (Goker, 31 Ara 2026: "ekran küçülünce düğmelerin yazıları çok küçülüyor, onun yerine slider ekle"): düğmeler yazılarına göre boy
   alır, sıkışmaz; sığmayınca şerit kendi içinde kayar (tekerlek · parmak · kenarındaki ince kaydırma çubuğu), devamı olan uç solar.
   Yazı yalnız ekran aşırı kısalınca (SIDE_TINY) bir kademe iner: 11.5 → 10.5 px, daha küçüğü yok. Bunlar EKRANDA görünen boylardır: küçük ekranda bütün arayüz küçültülür (Input.ts), --k ile geri çarpılır.
   Kenar çubuğunun yanına açılan paneller (çekmece · menteşe · kalkar · askı · iç çekmece sahnesi) açıkken sekmeler söner (o panellerin
   üstüne binmesin; yeri korunur — sahne kımıldamaz). Telefonda yuva ekranı kaplarsa sekmeler ekranın sağ kenarına yaslanır (aynada).
   İleride yeni yan panel eklemek = SIDE_TABS'a bir satır. Çekmece atölyesinde gizli (orada şerit atölyenin parçası). */
type SideKey = 'edit' | 'space' | 'sketch' | 'materials' | 'catalog' | 'accessories' | 'handles' | 'forms';
const SIDE_TABS: { key: SideKey; label: string; title: string; icon: React.ReactNode; /** yeni grup: üstünde biraz geniş boşluk */ group?: boolean }[] = [
  { key: 'edit', label: 'Edit', title: 'Parameters, assembly and accessories',
    icon: <><path d="M2.5 4h3.2M8.8 4h4.7M2.5 8h7M12.6 8h.9M2.5 12h1.6M7.2 12h6.3" /><circle cx="7.2" cy="4" r="1.5" /><circle cx="11" cy="8" r="1.5" /><circle cx="5.6" cy="12" r="1.5" /></> },
  { key: 'space', label: 'Space', title: 'Space tools — walls, floor',
    icon: <><path d="M2.5 13.5v-11h11v11H9" /><path d="M2.5 8.2h4.2M9 13.5v-3.2" /></> },
  { key: 'sketch', label: 'Sketch', title: 'Sketch tools',
    icon: <><path d="M10.6 2.4l3 3-8.2 8.2H2.4v-3z" /><path d="M9 4l3 3" /></> },
  { key: 'materials', label: 'Materials', group: true, title: 'Materials — pick one, then click parts, walls or the floor',
    icon: <><path d="M8 2.4l5.6 2.9L8 8.2 2.4 5.3z" /><path d="M2.4 8.1L8 11l5.6-2.9" /><path d="M2.4 10.8L8 13.7l5.6-2.9" /></> },
  { key: 'catalog', label: 'Catalog', title: 'Module catalog — double-click a module, then click in the scene to place it',
    icon: <><path d="M2.6 2.8h10.8v10.4H2.6z" /><path d="M8 2.8v10.4M2.6 8h5.4" /><path d="M10.2 6.6v2.2M5.8 5v.9M5.8 10.2v.9" /></> },
  { key: 'accessories', label: 'Accessories', title: 'Accessory catalog — hanging rails, appliances, lights, things on the wall and the worktop: double-click one, then click in the scene',
    icon: <><path d="M8 2v3.4" /><path d="M5.9 5.4h4.2l3.1 5H2.8z" /><path d="M6.2 10.4a1.8 1.8 0 0 0 3.6 0" /></> },
  { key: 'handles', label: 'Handles', title: 'Handle catalog — pick a handle, then put it on the scene, a module or the selected fronts',
    icon: <><rect x="2.2" y="4.6" width="11.6" height="2.8" rx="1.4" /><path d="M4.8 7.4v4M11.2 7.4v4M3.4 11.4h2.8M9.8 11.4h2.8" /></> },
  { key: 'forms', label: 'Door forms', title: 'Door form catalog — pick a form, then put it on the fronts; New / Edit opens the door form workshop',
    icon: <><path d="M3 2.4h10v11.2H3z" /><path d="M5.4 4.8h5.2v6.4H5.4z" /></> },
];
/** Sahne payı (ekranda görünen px): bunun altında boşluklar daralır · bunun altında yazı da bir kademe iner. */
const SIDE_ROOMY = 870, SIDE_TINY = 360;
const SIDE_CSS = `
  @keyframes sdIn{from{opacity:0;transform:translateX(-10px)}to{opacity:1;transform:none}}
  @keyframes sdInR{from{opacity:0;transform:translateX(10px)}to{opacity:1;transform:none}}
  .sd-tabs{--fs:calc(11.5px / var(--k,1));--ic:calc(15px / var(--k,1));--pad:12px;--gap:8px;--sep:7px;position:absolute;top:0;width:${SIDE_TAB_W}px;box-sizing:border-box;padding:8px 0;display:flex;flex-direction:column;justify-content:center;
    pointer-events:none;transition:left ${PANEL_SLIDE},opacity .25s ease}
  .sd-tabs.tight{--pad:7px;--gap:6px;--sep:5px;padding:6px 0}
  .sd-tabs.tiny{--fs:calc(10.5px / var(--k,1));--ic:calc(14px / var(--k,1));--pad:7px;--gap:5px;--sep:4px;padding:4px 0}
  .sd-tabs.off{opacity:0}
  .sd-strip{position:relative;flex:0 1 auto;min-height:0;display:flex;flex-direction:column;pointer-events:auto;animation:sdIn .42s cubic-bezier(0.22,1,0.36,1) backwards}
  .sd-tabs.off .sd-strip{pointer-events:none}
  .sd-scroll{flex:0 1 auto;min-height:0;display:flex;flex-direction:column;gap:var(--sep);box-sizing:border-box;padding:2px 5px 3px 3px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:none}
  .sd-scroll::-webkit-scrollbar{display:none}
  .sd-tab{position:relative;flex:none;width:100%;box-sizing:border-box;padding:var(--pad) 0;display:flex;flex-direction:column;align-items:center;gap:var(--gap);cursor:pointer;outline:none;
    border:1px solid rgba(60,50,40,0.16);border-radius:8px;background:#fffefc;box-shadow:0 1px 2.5px rgba(40,30,20,0.10);color:#57514a;transition:background .16s ease,color .16s ease,border-color .16s ease,box-shadow .16s ease}
  .sd-tab svg{width:var(--ic);height:var(--ic);flex-shrink:0;fill:none;stroke:currentColor;stroke-width:1.2;stroke-linecap:round;stroke-linejoin:round;opacity:.78;transition:opacity .16s ease,color .16s ease}
  .sd-tab span{writing-mode:vertical-rl;transform:rotate(180deg);white-space:nowrap;font:500 var(--fs)/1 ${UI_FONT};letter-spacing:0.015em}
  .sd-tab.group{margin-top:var(--sep)}
  .sd-tab:hover:not(:disabled){background:#fff;border-color:rgba(60,50,40,0.34);color:${P.ink};box-shadow:0 2px 6px -1px rgba(40,30,20,0.18)}
  .sd-tab:hover:not(:disabled) svg{opacity:1}
  .sd-tab:active:not(:disabled){background:#f1ede6;box-shadow:none}
  .sd-tab:disabled{opacity:.38;cursor:default}
  .sd-tab.open,.sd-tab.open:hover:not(:disabled){background:#fff1e7;border-color:rgba(234,88,12,0.42);color:#b93c0a;box-shadow:none}
  .sd-tab.open span{font-weight:600}
  .sd-tab.open svg{color:${P.accent};opacity:1}
  .sd-tab:focus-visible{box-shadow:0 0 0 2px rgba(234,88,12,0.4)}
  .sd-tab i{position:absolute;top:calc(var(--pad) - 3px);right:5px;width:5px;height:5px;border-radius:50%;background:${P.accent};box-shadow:0 0 0 1.5px #fffefc}
  /* Kaydırma çubuğu: düğmelerin sahneye bakan yanındaki boşlukta ince tutamak. */
  .sd-bar{position:absolute;right:-2px;top:4px;bottom:4px;width:7px;touch-action:none;cursor:default}
  .sd-bar b{position:absolute;right:2.5px;width:3px;border-radius:3px;background:rgba(60,50,40,0.28);transition:background .16s ease,width .16s ease}
  .sd-bar:hover b,.sd-bar.drag b{width:4px;background:rgba(60,50,40,0.5)}
  .sd-tabs.cover .sd-strip{animation-name:sdInR}
  .sd-tabs.cover .sd-scroll{padding:2px 3px 3px 5px}
  .sd-tabs.cover .sd-bar{right:auto;left:-2px}.sd-tabs.cover .sd-bar b{right:auto;left:2.5px}
  @media (prefers-reduced-motion:reduce){.sd-strip{animation:none}}
`;
/** Şeridin kayan gövdesi: sığmayınca kenarda sürüklenebilir çubuk, devamı olan uçta solma; açılan sekme görünür alana getirilir. */
const SideStrip: React.FC<{ open: SideKey | null; children: React.ReactNode }> = ({ open, children }) => {
  const ref = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null), grab = useRef(0);
  const [m, setM] = useState({ top: 0, view: 1, all: 1 }), [drag, setDrag] = useState(false);
  const read = useCallback(() => { const el = ref.current; if (el) setM({ top: el.scrollTop, view: el.clientHeight, all: el.scrollHeight }); }, []);
  const show = useCallback((smooth: boolean) => {
    const el = ref.current, on = el?.querySelector<HTMLElement>('.sd-tab.open'); if (!el || !on) return;
    const a = on.getBoundingClientRect().top - el.getBoundingClientRect().top, b = a + on.offsetHeight, edge = 26;
    if (a < edge || b > el.clientHeight - edge) el.scrollTo({ top: el.scrollTop + a - (el.clientHeight - on.offsetHeight) / 2, behavior: smooth ? 'smooth' : 'auto' });
  }, []);
  useEffect(() => { show(true); }, [open, show]);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => { show(false); read(); });
    ro.observe(el); for (const c of Array.from(el.children)) ro.observe(c);   // yazı tipi sonradan yüklenince düğmelerin boyu değişir
    return () => ro.disconnect();
  }, [read, show]);
  const max = m.all - m.view, over = max > 1, size = Math.max(0.16, m.view / m.all), at = over ? Math.min(1, m.top / max) * (1 - size) : 0;
  const mask = over ? `linear-gradient(to bottom,${m.top > 1 ? 'transparent 0,#000 22px' : '#000 0'},${m.top < max - 1 ? '#000 calc(100% - 22px),transparent 100%' : '#000 100%'})` : undefined;
  const slide = (y: number) => {
    const el = ref.current, r = track.current?.getBoundingClientRect(); if (!el || !r) return;
    el.scrollTop = ((y - r.top) / r.height - grab.current) / (1 - size) * max;
  };
  return (
    <div className="sd-strip">
      <div ref={ref} className="sd-scroll" onScroll={read} style={{ maskImage: mask, WebkitMaskImage: mask }}>{children}</div>
      {over && (
        <div ref={track} className={`sd-bar${drag ? ' drag' : ''}`} data-side-slider="" aria-hidden
          onPointerDown={e => {
            if (e.button !== 0) return;
            const r = e.currentTarget.getBoundingClientRect(), f = (e.clientY - r.top) / r.height;
            grab.current = f >= at && f <= at + size ? f - at : size / 2;   // tutamağın dışına basılınca oraya gelir
            e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); slide(e.clientY);
          }}
          onPointerMove={e => { if (drag) slide(e.clientY); }} onPointerUp={() => setDrag(false)} onPointerCancel={() => setDrag(false)}
          onWheel={e => { if (ref.current) ref.current.scrollTop += e.deltaY; }}>
          <b style={{ top: `${at * 100}%`, height: `${size * 100}%` }} />
        </div>
      )}
    </div>
  );
};
export const SideTabs: React.FC = () => {
  const sb = useAppStore(s => s.sidebarInset), win = useAppStore(s => !!s.drawerEdit), temp = useAppStore(s => !!s.tempBodyId);   // katalog modülü sahnede düzenleniyor: mekân aracı kapalı
  // yanında sahne / panel açan arayüzler (çekmece · menteşe · kalkar · askı · iç çekmece · hızlı gövde): sekmeler sahnenin üstüne binmesin
  const beside = useAppStore(s => !!s.drawerFit || !!s.hingeFit || !!s.liftFit || !!s.hangerFit || !!s.bayDraft || s.quickBodyMode
    || (typeof s.selectedPanelRow === 'string' && s.selectedPanelRow.startsWith('quick-')));
  const space = useDraft(s => s.spaceOpen), sketch = useDraft(s => s.panelOpen), mat = useDraft(s => s.matOpen), cat = useDraft(s => s.catOpen), hdl = useDraft(s => s.hdlOpen), frm = useDraft(s => s.frmOpen), acc = useDraft(s => s.accOpen);
  const formShop = useForms(s => !!s.edit);   // kapak formu atölyesi: sahne atölyenin, sekmeler gizli
  const sketchCmd = useDraft(s => !!s.cmd), spaceBusy = useSpace(s => !!s.tool || !!s.move), matBusy = useMats(s => !!s.tool), accBusy = useItems(s => !!s.placing), catBusy = useDraft(s => s.catPlacing) && !accBusy;
  const { bottom: chromeBottom, top: chromeTop, h: vh, w: vw } = useChrome(), k = appScale(), room = (vh - chromeTop - chromeBottom) * k;
  const open: SideKey | null = sb > 0 ? 'edit' : space ? 'space' : sketch ? 'sketch' : mat ? 'materials' : cat ? 'catalog' : acc ? 'accessories' : hdl ? 'handles' : frm ? 'forms' : null;
  // Tek yuva: Space / Sketch / Materials açılınca sola yaslı şerit kapanır; şerit açılınca (sekme, gövdeye çift tık) onlar kapanır.
  // Çekmece atölyesinde dokunulmaz (Sketch orada atölyenin içinde, şerit atölyenin ayar sütunu).
  const prev = useRef({ sb, space, sketch, mat, cat, hdl, frm, acc });
  useEffect(() => {
    const p = prev.current;
    prev.current = { sb, space, sketch, mat, cat, hdl, frm, acc };
    if (useAppStore.getState().drawerEdit) return;
    if ((space && !p.space) || (sketch && !p.sketch) || (mat && !p.mat) || (cat && !p.cat) || (hdl && !p.hdl) || (frm && !p.frm) || (acc && !p.acc)) { if (sb > 0) useAppStore.getState().requestSidebarClose(); return; }
    if (sb > 0 && !(p.sb > 0)) { if (space) setSpaceOpen(false); if (sketch) setPanelOpen(false); if (mat) setMatOpen(false); if (cat) setCatOpen(false); if (hdl) setHdlOpen(false); if (acc) setAccOpen(false); if (frm && !useForms.getState().edit) setFrmOpen(false); }
  }, [sb, space, sketch, mat, cat, hdl, frm, acc]);
  if (win || formShop) return null;
  const left = open === 'edit' ? sb : open === 'space' ? SPACE_W : open === 'materials' ? MAT_W : open === 'catalog' ? CAT_W : open === 'handles' ? HDL_W : open === 'accessories' ? ACC_W : open === 'forms' ? FRM_W : open ? PANEL_W : 0;
  const cover = left + SIDE_TAB_W > vw;
  const shut = (k: SideKey) => { if (k === 'space') setSpaceOpen(false); else if (k === 'sketch') setPanelOpen(false); else if (k === 'materials') setMatOpen(false); else if (k === 'catalog') setCatOpen(false); else if (k === 'handles') setHdlOpen(false); else if (k === 'accessories') setAccOpen(false); else if (k === 'forms') setFrmOpen(false); };
  const click = (k: SideKey) => {
    const st = useAppStore.getState();
    if (k === open) {
      if (k === 'edit') st.requestSidebarClose(); else shut(k);
      return;
    }
    if (k === 'edit') { setSpaceOpen(false); setPanelOpen(false); setMatOpen(false); setCatOpen(false); setHdlOpen(false); setAccOpen(false); setFrmOpen(false); st.requestSidebarOpen(); }
    else { if (sb > 0) st.requestSidebarClose(); if (k === 'space') setSpaceOpen(true); else if (k === 'sketch') setPanelOpen(true); else if (k === 'materials') setMatOpen(true); else if (k === 'catalog') setCatOpen(true); else if (k === 'handles') setHdlOpen(true); else if (k === 'accessories') setAccOpen(true); else setFrmOpen(true); }
  };
  return (
    <div data-side-tabs="" className={`sd-tabs${room < SIDE_TINY ? ' tiny' : room < SIDE_ROOMY ? ' tight' : ''}${cover ? ' cover' : ''}${beside && open === 'edit' ? ' off' : ''}`}
      style={{ left: cover ? `calc(100% - ${SIDE_TAB_W}px)` : left, bottom: chromeBottom, zIndex: 45, ['--k' as string]: k }}>
      <style>{SIDE_CSS}</style>
      <SideStrip open={open}>
      {SIDE_TABS.map(t => {
        const on = t.key === open, busy = t.key === 'sketch' ? sketchCmd : t.key === 'space' ? spaceBusy : t.key === 'materials' ? matBusy : t.key === 'catalog' ? catBusy : t.key === 'accessories' ? accBusy : false;
        return (
          <button key={t.key} type="button" className={`sd-tab ${on ? 'open' : 'shut'}${t.group ? ' group' : ''}`} onClick={() => click(t.key)} aria-expanded={on} disabled={temp && t.key === 'space'}
            title={temp && t.key === 'space' ? 'Save or cancel the module first' : on ? `Close — ${t.title}` : t.title}>
            <svg viewBox="0 0 16 16" aria-hidden>{t.icon}</svg>
            <span>{t.label}</span>
            {busy && <i />}
          </button>
        );
      })}
      </SideStrip>
    </div>
  );
};

/** Model önizlemesi (içeriden önden görünüş, sahnedeki modelle aynı üreticiden) — bir kez SVG veri adresi olarak üretilir. */
const OART = new Map<string, string>();
const OART_FILL: Record<OMat, string> = { frame: '#fbfaf7', pvc: '#fdfdfc', leaf: '#f5f2eb', glass: '#b7cddd', metal: '#26262a', chrome: '#9aa0a6', sill: '#ddd4c4', gold: '#a8893f',
  groove: '#b6aea2', wall: '#e2ddd4', panel: '#eee8da', dark: '#4a5258', slat: '#a3a8ad', rubber: '#2a2a2c' };
function openArt(md: OModel): string {
  const hit = OART.get(md.id);
  if (hit) return hit;
  const { hw, hh } = holeOf(md, md.W, md.H), ps = md.build({ hw, hh, T: 200, swing: 'in', hand: 'l' });
  const x0 = -md.ov - 20, x1 = hw + md.ov + 20, z1 = hh + md.ovT + 20, sw = Math.max(5, (x1 - x0) / 160);
  const path = (P: OP[]) => 'M' + P.map(([x, z]) => `${Math.round(x)} ${Math.round(-z)}`).join('L') + 'Z';
  const body = [...ps].sort((a, b) => b.y0 - a.y0).map(p => {
    const fill = p.c && (p.m === 'leaf' || p.m === 'panel') ? p.c : OART_FILL[p.m];
    return `<path d="${path(p.o)}${(p.h ?? []).map(path).join('')}" fill-rule="evenodd" fill="${fill}" stroke="#8a8279" stroke-width="${sw}"${p.m === 'glass' ? ' fill-opacity="0.9"' : ''}/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${-z1} ${x1 - x0} ${z1 + 20}">${body}</svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  OART.set(md.id, url);
  return url;
}
const OPEN_GROUPS = (kind: OpenKind) => {
  const g = new Map<string, OModel[]>();
  for (const m of OPEN_MODELS) if (m.kind === kind) g.set(m.group, [...(g.get(m.group) ?? []), m]);
  return [...g.entries()];
};
const cmOf = (md: OModel) => `${md.W / 10} × ${md.H / 10} × ${md.D / 10} cm`;
/** Onay bekleyen pencerenin yerden yüksekliği: odak hazır gelir; yazarken aday canlı kayar, Enter yerleştirir, Esc onaydan döner. */
const SillField: React.FC<{ value: number }> = ({ value }) => {
  const [txt, setTxt] = useState(fmtMm(value)), ref = useRef<HTMLInputElement>(null);
  // Odak, sahnedeki tıklama bittikten sonra verilir (tıklamanın kendisi odağı tuvale geri alıyor).
  useEffect(() => { const t = setTimeout(() => ref.current?.focus(), 60); return () => clearTimeout(t); }, []);
  const type = (t: string) => { setTxt(t); const v = parseTyped(t); if (v !== null && v >= 0) setPending({ sill: Math.round(v) }); };
  return (
    <label className="yd-cell" title="Height of the window bottom from the floor">
      <span className="yd-lab">From floor</span>
      <input ref={ref} value={txt} inputMode="decimal" spellCheck={false} data-open-sill="" style={{ width: `${Math.max(4, txt.length) + 0.6}ch` }}
        onChange={e => type(e.target.value)} onFocus={e => e.target.select()} onBlur={() => setTxt(fmtMm(get().oghost?.o.sill ?? value))}
        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') confirmOpen(); if (e.key === 'Escape') cancelOpenPending(); }} />
      <span className="yd-unit">mm</span>
    </label>
  );
};
/** Kapı / pencere sayfası: onay bekleyen aday ya da seçili olanın ayarları (yoksa yenilerin), model kartı ve model ızgarası. */
const OpenPage: React.FC<{ kind: OpenKind; tip: TipFn }> = ({ kind, tip }) => {
  const sel = useSpace(s => s.sel), opens = useSpace(s => s.opens), cfg = useSpace(s => s.ocfg[kind]), pend = useSpace(s => (s.opend ? s.oghost?.o ?? null : null));
  const fits = useSpace(s => !s.opend || pendingFits(s));
  const so = opens.find(o => o.id === sel && o.kind === kind) ?? null;
  const cur = so ?? cfg, md = openModel(cur.model), groups = useMemo(() => OPEN_GROUPS(kind), [kind]);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { setNote(null); }, [sel, kind]);
  const apply = (p: Partial<SpaceOpening>) => {
    if (so) { const ok = patchOpen(so.id, p); setNote(ok ? null : "That doesn't fit here — it would overlap or leave the wall."); }
    else setOpenCfg(kind, p);
  };
  const what = kind === 'door' ? 'door' : 'window';
  const seg = <T extends string>(val: T, opts: [T, string][], set: (v: T) => void) => (
    <div className="dp-steps">{opts.map(([v, l]) => <button key={v} className={`dp-step${val === v ? ' on' : ''}`} style={{ fontFamily: UI_FONT }} onClick={() => set(v)}>{l}</button>)}</div>
  );
  const sizeFields = (
    <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
      <NumField cap="Width" value={cur.w} unit="mm" min={2 * md.ov + 299} onCommit={v => apply({ w: v })} tip={tip('Outer width — handles and frames keep their size')} />
      <NumField cap="Height" value={cur.h} unit="mm" min={md.ovT + 299} onCommit={v => apply({ h: v })} />
      {kind === 'window' && <NumField wide cap="From floor" value={cur.sill} unit="mm" min={-1} onCommit={v => apply({ sill: v })} tip={tip('Height of the window bottom from the floor')} />}
    </div>
  );
  const swingOf = (o: { swing: SpaceOpening['swing']; hand: SpaceOpening['hand'] }, set: (p: Partial<SpaceOpening>) => void) => kind === 'door' && md.swing && (
    <div className="sp-grid" style={{ gridTemplateColumns: '1fr', marginTop: 8 }}>
      <div><span className="dp-cap">Opens</span>{seg(o.swing, [['in', 'Inward'], ['out', 'Outward']], v => set({ swing: v }))}</div>
      <div><span className="dp-cap">Hinge (from inside)</span>{seg(o.hand, [['l', 'Left'], ['r', 'Right']], v => set({ hand: v }))}</div>
    </div>
  );
  const swingFields = swingOf(cur, apply);
  return (
    <>
      {so && (
        <Section title={`Selected ${what}`} right={<button className="dp-x" onClick={() => selectWall(null)} aria-label="Deselect" {...tip('Deselect', 'Esc')}><Icon name="close" size={18} /></button>}>
          {sizeFields}
          {swingFields}
          {kind === 'window' && <div className="sp-grid" style={{ gridTemplateColumns: '1fr', marginTop: 8 }}>
            <div><span className="dp-cap">Hinge (from inside)</span>{seg(cur.hand, [['l', 'As drawn'], ['r', 'Mirrored']], v => apply({ hand: v }))}</div></div>}
          {note && <p className="sp-note" style={{ color: '#b91c1c', marginTop: 8 }}>{note}</p>}
          <div className="sp-row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
            <button className="sp-del" onClick={() => deleteItem(so.id)} {...tip(`Delete the ${what}`, 'Del')}><Icon name="delete" size={16} />Delete</button>
          </div>
        </Section>
      )}
      {pend && (
        <Section title={`Place the ${what}`}>
          {kind === 'window' && <div style={{ marginBottom: 7 }}><SillField value={pend.sill} /></div>}
          <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <NumField cap="Width" value={pend.w} unit="mm" min={2 * md.ov + 299} onCommit={v => apply({ w: v })} tip={tip('Outer width — handles and frames keep their size')} />
            <NumField cap="Height" value={pend.h} unit="mm" min={md.ovT + 299} onCommit={v => apply({ h: v })} />
          </div>
          {swingOf(pend, setPending)}
          {!fits && <p className="sp-note" style={{ color: '#b91c1c', marginTop: 8 }}>That doesn't fit here — it would overlap or leave the wall.</p>}
        </Section>
      )}
      {!so && !pend && (
        <Section title={`New ${what}s`}>
          {sizeFields}
          {swingFields}
        </Section>
      )}
      <Section title="Model">
        <div className="sp-ocur">
          <img src={openArt(md)} alt="" />
          <div><b>{md.name}</b><span>{cmOf(md)}</span>
            {(cur.w !== md.W || cur.h !== md.H) && <button className="dp-chip" onClick={() => apply({ w: md.W, h: md.H })} {...tip('Back to the size of the drawing')}>DWG size</button>}</div>
        </div>
        {groups.map(([g, list]) => (
          <React.Fragment key={g}>
            <div className="sp-ogc">{g}</div>
            <div className="sp-og">
              {list.map(m => (
                <button key={m.id} data-model={m.id} className={`sp-om${m.id === cur.model ? ' on' : ''}`} onClick={() => apply({ model: m.id })} {...tip(`${m.name} · ${cmOf(m)}`)}>
                  <img src={openArt(m)} alt="" loading="lazy" /><span>{m.W / 10}×{m.H / 10}</span>
                </button>
              ))}
            </div>
          </React.Fragment>
        ))}
      </Section>
    </>
  );
};
/** Seçili duvar / kolon / kirişe yazılmış çizim adımları: ada tık düzenler; "Sketch" yüz seçimini açar (kesim ve cep Sketch panelinde yapılır). */
const SketchRow: React.FC<{ id: string; tip: TipFn; children?: React.ReactNode }> = ({ id, tip, children }) => {
  const sk = useSpace(s => stepsOf(s, id));
  return (
    <div className="sp-row" style={{ marginTop: 10, flexWrap: 'wrap', gap: 5 }}>
      {children}
      <button className="dp-chip" onClick={() => beginFacePick()} {...tip('Draw on a face of it — cut a hole, sink a niche or give it a shape')}><Icon name="draw-drawing" size={16} />Sketch</button>
      {(sk ?? []).map(f => (
        <button key={f.id} className="dp-chip" onClick={() => { void editSpaceSketch(id, f.id); }} {...tip(`Edit ${f.name}`)}>{f.name}</button>
      ))}
    </div>
  );
};
/** Kip resmi — plan: duvar, dolaplar ve tezgah (gösterme) · serbest hat ve noktaları. */
const TopArt: React.FC<{ free: boolean }> = ({ free }) => (
  <svg viewBox="0 0 236 84" className="sp-art" aria-hidden>
    {free ? <>
      <path d="M40 14H196V44H120V70H40Z" fill="rgba(234,88,12,0.10)" stroke="#ea580c" strokeWidth="1.4" />
      {[[40, 14], [196, 14], [196, 44], [120, 44], [120, 70], [40, 70]].map(([x, y]) => <rect key={`${x}${y}`} x={x - 3} y={y - 3} width="6" height="6" fill="#fff" stroke="#c2410c" strokeWidth="1.2" />)}
    </> : <>
      <path d="M14 8H222V18H14Z" fill="#e4dfd7" stroke="#57534e" strokeWidth="1" /><path d="M212 18H222V78H212Z" fill="#e4dfd7" stroke="#57534e" strokeWidth="1" />
      {[34, 82, 130].map(x => <rect key={x} x={x} y="24" width="48" height="34" fill="none" stroke="#a8a29e" strokeWidth="1" strokeDasharray="3 2" />)}
      <path d="M34 18H212V62H34Z" fill="rgba(234,88,12,0.10)" stroke="#ea580c" strokeWidth="1.4" />
      {[[58, 41, '1'], [212, 41, '2']].map(([x, y, n]) => <g key={n}><circle cx={x} cy={y} r="7.5" fill="#ea580c" /><text x={x} y={Number(y) + 3} textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff" fontFamily={MONO_FONT}>{n}</text></g>)}
    </>}
  </svg>
);
/** Tezgah sayfası: seçili tezgah + yeni tezgahın kipi ve ölçüleri. */
/** Seçili evyenin kartı (Space panelinde ve aksesuar panelinin altında aynı). */
export const SinkCard: React.FC<{ id: string; tip?: TipFn }> = ({ id, tip }) => {
  const top = useSpace(s => sinkOf(s, id)?.top ?? null), k = top?.sinks?.find(x => x.id === id) ?? null, [no, setNo] = useState<string | null>(null);
  useEffect(() => { setNo(null); }, [k]);
  if (!top || !k) return null;
  const G = sinkGaps(top, k), hand = sinkInfo(k.def).hand, bad = sinkHoles(top).bad.has(id), T = (a: string) => (tip ? tip(a) : { title: a }), put = (e: SinkSide) => (v: number) => { if (!setSinkGap(id, e, v)) setNo('It does not fit there'); };
  const c = k.def.cuts.find(x => x.side[0] === 'y');
  return (
    <div data-sink-card={id}>
      {hand && <><span className="dp-cap">Drainer</span>
        <div className="dp-seg" role="radiogroup" aria-label="Drainer side" style={{ marginBottom: 8 }}>
          {([[true, 'Left'], [false, 'Right']] as const).map(([f, l]) => <button key={l} role="radio" aria-checked={!!k.flip === f} data-sink-side={l} className={!!k.flip === f ? 'on' : ''} onClick={() => { if (!!k.flip !== f && !flipSink(id)) setNo('It does not fit on that side'); }} {...T(`Drainer on the ${l.toLowerCase()} — the bowl stays where it is`)}>{l}</button>)}
        </div></>}
      <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        {([['l', 'Left'], ['r', 'Right'], ['f', 'Front'], ['b', 'Back']] as const).map(([e, l]) => <NumField key={e} cap={l} value={Math.round(G[e].g * 10) / 10} unit="mm" min={-1} onCommit={put(e)} tip={tip?.(`From the ${l.toLowerCase()} edge of the worktop`)} />)}
      </div>
      {c && <p className="sp-note" style={{ marginTop: 8 }}>Cut-out {c.shape === 'circle' ? `Ø${fmtMm(c.w)}` : `${fmtMm(c.w)} × ${fmtMm(c.h)}${c.r ? ` R${fmtMm(c.r)}` : ''}`} mm</p>}
      {(bad || no) && <p className="sp-note" role="alert" style={{ color: '#b91c1c', marginTop: 6 }}>{bad ? 'It no longer fits on this worktop — the worktop is not cut. Move it or make the worktop bigger.' : no}</p>}
    </div>
  );
};
const TopPage: React.FC<{ tip: TipFn; close: React.ReactNode }> = ({ tip, close }) => {
  const sk = useSpace(s => { const f = sinkOf(s, s.sel); return f ? f.sink : null; });
  const c = useSpace(s => s.tcfg), tops = useSpace(s => s.tops), sel = useSpace(s => s.sel), t = tops.find(x => x.id === sel) ?? null, free = c.mode === 'free';
  const E = t ? topEdges(t.sh) : [], size = t && topSize(t), rect = !!t && t.sh[0].v.length === 4 && E.length === 4;
  const along = size && rect ? [...E].sort((a, b) => Math.abs(dot(unit(sub(b.b, b.a)), size.d)) - Math.abs(dot(unit(sub(a.b, a.a)), size.d))) : [];
  return (
    <>
      {sk && (
        <Section title="Selected sink" right={close}>
          <p className="sp-note" style={{ margin: '0 0 8px', color: '#1c1917', fontWeight: 600 }}>{sk.def.name}</p>
          <SinkCard id={sk.id} tip={tip} />
          <div className="sp-row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
            <button className="sp-del" onClick={() => deleteItem(sk.id)} {...tip('Take the sink out — the worktop closes again', 'Del')}><Icon name="delete" size={16} />Delete</button>
          </div>
        </Section>
      )}
      {t && size && (
        <Section title="Selected worktop" right={close}>
          <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {rect && <NumField cap="Length" value={along[0].L} unit="mm" min={10} onCommit={v => setTopLen(t.id, along[0], v)} tip={tip('The free end moves — an end against a wall or a worktop stays')} />}
            {rect && <NumField cap="Depth" value={along[3].L} unit="mm" min={10} onCommit={v => setTopLen(t.id, along[3], v)} tip={tip('The front moves — the back stays against the wall')} />}
            <NumField cap="Thick" value={t.t} unit="mm" min={2} onCommit={v => patchTop(t.id, { t: v })} />
            <NumField cap="Top" value={t.z + t.t} unit="mm" min={10} onCommit={v => patchTop(t.id, { z: Math.max(0, v - t.t) })} tip={tip('Upper face from the floor')} />
          </div>
          <div className="sp-row" style={{ marginTop: 8 }}><span className="sp-note">{(topArea(t.sh) / 1e6).toFixed(2)} m²{t.sh.length > 1 ? ` · ${plural(t.sh.length - 1, 'opening')}` : ''}</span>
            {(t.sinks ?? []).map(k => <button key={k.id} className="dp-chip" onClick={() => selectWall(k.id)} {...tip(`Select the sink — ${k.def.name}`)}>Sink</button>)}</div>
          <SketchRow id={t.id} tip={tip}>
            <button className="dp-chip" data-top-outline="" onClick={() => editTopOutline(t.id)} {...tip('Open its outline in Sketch — move points, trim, round corners, draw openings')}><Icon name="draw-pline" size={16} />Edit shape</button>
          </SketchRow>
          <div className="sp-row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
            <button className="sp-del" onClick={() => deleteItem(t.id)} {...tip('Delete the worktop', 'Del')}><Icon name="delete" size={16} />Delete</button>
          </div>
        </Section>
      )}
      <Section title={t ? 'New worktops' : 'How to draw'}>
        <div className="dp-seg" role="radiogroup" aria-label="How to draw the worktop">
          <button role="radio" aria-checked={!free} data-top-mode="run" className={free ? '' : 'on'} onClick={() => setTopCfg({ mode: 'run' })} {...tip('Click the start cabinet, then where it ends: a wall, a cabinet or another worktop')}>From a cabinet</button>
          <button role="radio" aria-checked={free} data-top-mode="free" className={free ? 'on' : ''} onClick={() => setTopCfg({ mode: 'free' })} {...tip('Click the corners one by one — any shape')}>Free</button>
        </div>
        <TopArt free={free} />
        <div className="dp-steps" style={{ marginTop: 8 }}>
          {[12, 20, 30, 40, 60].map(v => <button key={v} className={`dp-step${c.t === v ? ' on' : ''}`} onClick={() => setTopCfg({ t: v })} {...tip(`${v} mm thick`)}>{v}</button>)}
        </div>
        <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 8 }}>
          <NumField cap="Thick" value={c.t} unit="mm" min={2} onCommit={v => setTopCfg({ t: v })} />
          {free ? <NumField cap="Top" value={c.top} unit="mm" min={10} onCommit={v => setTopCfg({ top: v })} tip={tip('Upper face from the floor — over cabinets it sits on them by itself')} /> : <>
            <NumField cap="Front" value={c.front} unit="mm" min={-1} onCommit={v => setTopCfg({ front: v })} tip={tip('How far it runs past the doors')} />
            <NumField cap="Side" value={c.side} unit="mm" min={-1} onCommit={v => setTopCfg({ side: v })} tip={tip('How far it runs past the last cabinet — not used where it ends at a wall')} />
          </>}
        </div>
        {!free && (
          <div className="sp-row" style={{ marginTop: 8 }}>
            <span style={{ flex: 1, fontSize: 12, fontWeight: 500 }}>Reach the wall behind</span>
            <button className={`dp-switch${c.back ? ' on' : ''}`} onClick={() => setTopCfg({ back: !c.back })} aria-pressed={c.back} aria-label="Reach the wall behind"
              {...tip('Cabinets stand away from the wall? The worktop still closes the gap (up to 300 mm)')} />
          </div>
        )}
      </Section>
    </>
  );
};
/** Kip resmi — önden: tezgahın üstünde seramik · seramiğin üstünde davlumbaz boşluğunun parçası. */
const TileArt: React.FC<{ over: boolean }> = ({ over }) => {
  const rows = (x0: number, y0: number, x1: number, y1: number, k: string) => { const d: string[] = []; for (let y = y1 - 8, r = 0; y > y0 + 1; y -= 8, r++) d.push(`M${x0} ${y}H${x1}`); for (let y = y1, r = 0; y > y0 + 1; y -= 8, r++) for (let x = x0 + (r % 2 ? 8 : 16); x < x1 - 1; x += 16) d.push(`M${x} ${y}V${Math.max(y0, y - 8)}`); return <path key={k} d={d.join('')} stroke="#ea580c" strokeWidth="0.6" opacity="0.6" fill="none" />; };
  return (
    <svg viewBox="0 0 236 92" className="sp-art" aria-hidden>
      <path d="M14 6H84V38H14ZM152 6H222V38H152Z" fill="#fff" stroke="#a8a29e" strokeWidth="1" />
      <path d="M10 70H226V76H10Z" fill="#e4dfd7" stroke="#57534e" strokeWidth="1" /><path d="M14 76V90M84 76V90M152 76V90M222 76V90" stroke="#a8a29e" strokeWidth="1" />
      <path d="M14 38H222V70H14Z" fill={over ? '#f4f1ec' : 'rgba(234,88,12,0.10)'} stroke={over ? '#a8a29e' : '#ea580c'} strokeWidth="1.2" />
      {over ? <><path d="M86 6H150V38H86Z" fill="rgba(234,88,12,0.10)" stroke="#ea580c" strokeWidth="1.4" />{rows(86, 6, 150, 38, 'o')}<path d="M104 24H132L138 32H98Z" fill="#fff" stroke="#57534e" strokeWidth="1" /></> : <>{rows(14, 38, 222, 70, 'r')}
        {[[14, '1'], [222, '2']].map(([x, n]) => <g key={n}><circle cx={x} cy="70" r="7.5" fill="#ea580c" /><text x={x} y="73" textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff" fontFamily={MONO_FONT}>{n}</text></g>)}</>}
    </svg>
  );
};
const TILE_SIZES: [number, number, string][] = [[0, 0, 'Slab'], [150, 75, '15×7.5'], [300, 100, '30×10'], [200, 200, '20×20'], [600, 300, '60×30'], [600, 600, '60×60']];
const TILE_COLS: [string, string][] = [['#e9e6df', 'White'], ['#d8cdb8', 'Cream'], ['#a9a7a2', 'Grey'], ['#3f4245', 'Anthracite'], ['#9aa892', 'Sage'], ['#5f7f8c', 'Blue'], ['#b06a4a', 'Terracotta']];
/** Seramiğin görünüşü: karo ölçüsü, diziliş, renk, kalınlık. */
const LookFields: React.FC<{ v: TileLook; put: (p: Partial<TileLook>) => void; tip: TipFn }> = ({ v, put, tip }) => (
  <>
    <span className="dp-cap" style={{ margin: '12px 0 5px', display: 'block' }}>Tile size (cm)</span>
    <div className="dp-steps" style={{ gridTemplateColumns: 'repeat(3,1fr)' }} data-tile-sizes="">{TILE_SIZES.map(([w, h, l]) => <button key={l} className={`dp-step${v.tw === w && v.th === h ? ' on' : ''}`} onClick={() => put({ tw: w, th: h })} {...tip(w ? `${w} × ${h} mm tiles with joints` : 'One piece, without joints — stone, glass or a panel')}>{l}</button>)}</div>
    <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 8 }}>
      {v.tw > 0 && <><NumField cap="Tile W" value={v.tw} unit="mm" min={9} onCommit={tw => put({ tw })} /><NumField cap="Tile H" value={v.th} unit="mm" min={9} onCommit={th => put({ th })} /></>}
      <NumField cap="Thick" value={v.t} unit="mm" min={1} onCommit={t => put({ t })} />
    </div>
    {v.tw > 0 && <div className="dp-seg" role="radiogroup" aria-label="Layout" style={{ marginTop: 8 }}>
      {([['grid', 'Straight'], ['brick', 'Brick']] as const).map(([b, l]) => <button key={b} role="radio" aria-checked={v.bond === b} className={v.bond === b ? 'on' : ''} data-tile-bond={b} onClick={() => put({ bond: b })}>{l}</button>)}</div>}
    <div className="sp-row" style={{ marginTop: 10, gap: 8, flexWrap: 'wrap' }}>{TILE_COLS.map(([c, l]) => <button key={c} className={`sp-tc${v.col === c ? ' on' : ''}`} style={{ background: c }} aria-label={l} data-tile-col={l} onClick={() => put({ col: c })} {...tip(`${l} — any other material can be put on from Materials`)} />)}</div>
  </>
);
/** Seramik sayfası: seçili seramik + yeni seramiğin kipi ve ölçüleri. */
const TilePage: React.FC<{ tip: TipFn; close: React.ReactNode }> = ({ tip, close }) => {
  const c = useSpace(s => s.lcfg), tiles = useSpace(s => s.tiles), sel = useSpace(s => s.sel), tops = useSpace(s => s.tops), tool0 = useSpace(s => s.tool), t = tiles.find(x => x.id === sel) ?? null, over = c.mode === 'over'; useAppStore(s => s.shapes);
  const now = t ? splashNow().solved.find(x => x.tile.id === t.id) ?? null : null, area = useMemo(() => { if (!now) return 0; const g = splashMesh(now); g.tile.dispose(); g.grout?.dispose(); return g.area; }, [now]), L = now?.segs.reduce((n, g) => n + g.L, 0) ?? 0;
  const pl = t?.kind === 'over' ? overPlace(t) : null, look = (p: Partial<TileLook>) => { if (t) patchTile(t.id, p); setTileCfg(p); };
  return (
    <>
      {t && (
        <Section title={t.kind === 'run' ? 'Selected tiles' : 'Selected piece'} right={close}>
          {!now && <p className="sp-note" role="alert" style={{ color: '#b91c1c', marginBottom: 8 }}>The worktop is no longer there — delete these tiles or bring the worktop back.</p>}
          <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {t.kind === 'over' && <NumField cap="Width" value={t.w} unit="mm" min={10} onCommit={w => patchTile(t.id, { w })} />}
            <NumField cap="Height" value={t.kind === 'run' ? now?.segs[0].h ?? t.h : t.h} unit="mm" min={10} onCommit={h => patchTile(t.id, t.kind === 'run' ? { h, auto: false } : { h })} tip={tip(t.kind === 'run' ? 'From the worktop up' : 'From the tiles below up')} />
          </div>
          {t.kind === 'run' && <div className="sp-row" style={{ marginTop: 8 }}><span style={{ flex: 1, fontSize: 12, fontWeight: 500 }}>Up to the wall cabinets</span>
            <button className={`dp-switch${t.auto ? ' on' : ''}`} onClick={() => patchTile(t.id, { auto: !t.auto, h: now?.segs[0].h ?? t.h })} aria-pressed={t.auto} aria-label="Up to the wall cabinets" {...tip('The tiles end under the lowest wall cabinet above them')} /></div>}
          {pl && !pl.gap.open && Math.abs(pl.gap.r - pl.gap.l - (t as SplashOver).w) > 0.5 && <button className="dp-chip" style={{ marginTop: 8 }} data-tile-fit="" onClick={() => fitOverGap(t.id)} {...tip('The width becomes the space between the cabinets')}>Fill the gap · {fmtMm(pl.gap.r - pl.gap.l)} mm</button>}
          <LookFields v={t} put={look} tip={tip} />
          <div className="sp-row" style={{ marginTop: 10 }}><span className="sp-note" style={{ flex: 1 }} data-tile-area="">{(area / 1e6).toFixed(2)} m²{t.kind === 'run' ? ` · ${fmtMm(L)} mm` : ''}</span>
            <button className="sp-del" onClick={() => deleteItem(t.id)} {...tip('Delete these tiles', 'Del')}><Icon name="delete" size={16} />Delete</button></div>
        </Section>
      )}
      <Section title={t ? 'New tiles' : 'How to put them'}>
        <div className="dp-seg" role="radiogroup" aria-label="How to put the tiles">
          <button role="radio" aria-checked={!over} data-tile-mode="run" className={over ? '' : 'on'} onClick={() => setTileCfg({ mode: 'run' })} {...tip('Click two points of the worktop — the wall between them is tiled, corners included')}>Between points</button>
          <button role="radio" aria-checked={over} data-tile-mode="over" className={over ? 'on' : ''} onClick={() => setTileCfg({ mode: 'over' })} {...tip('Give the width and height, then click the tiles — the piece sits on top of them')}>On top of tiles</button>
        </div>
        <TileArt over={over} />
        {!tops.length && <p className="sp-note" style={{ color: '#b45309', marginTop: 8 }}>Draw a worktop first — the tiles stand on it.</p>}
        <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 8 }}>
          {over ? <><NumField cap="Width" value={c.ow} unit="mm" min={10} onCommit={ow => setTileCfg({ ow })} tip={tip('Width of the piece — for example the space for the hood')} /><NumField cap="Height" value={c.oh} unit="mm" min={10} onCommit={oh => setTileCfg({ oh })} tip={tip('From the tiles below up')} /></>
            : <NumField cap="Height" value={c.h} unit="mm" min={10} onCommit={h => setTileCfg({ h, auto: false })} tip={tip('From the worktop up')} />}
        </div>
        {!over && <div className="sp-row" style={{ marginTop: 8 }}><span style={{ flex: 1, fontSize: 12, fontWeight: 500 }}>Up to the wall cabinets</span>
          <button className={`dp-switch${c.auto ? ' on' : ''}`} onClick={() => setTileCfg({ auto: !c.auto })} aria-pressed={c.auto} aria-label="Up to the wall cabinets" {...tip('Ends under the lowest wall cabinet above — the height is used where there is none')} /></div>}
        {!t && <LookFields v={c} put={look} tip={tip} />}
        {tool0 !== 'tile' && tops.length > 0 && <button className="dp-primary" style={{ marginTop: 10, width: '100%' }} data-tile-start="" onClick={() => startSpaceTool('tile')}>{over ? 'Place the piece' : 'Click the points'}</button>}
      </Section>
    </>
  );
};
export const SpacePanel: React.FC = () => {
  const open = useDraft(s => s.spaceOpen), other = useDraft(s => s.panelOpen), shown = useDraft(s => s.spaceOpen || (!s.panelOpen && s.dockLast === 'space'));
  const drawer = useAppStore(s => !!s.drawerEdit), chromeBottom = useChrome().bottom;
  const tool = useSpace(s => s.tool), cfg = useSpace(s => s.cfg), floor = useSpace(s => s.floor), show = useSpace(s => s.show), layers = useSpace(s => s.layers);
  const walls = useSpace(s => s.walls), nodes = useSpace(s => s.nodes), sel = useSpace(s => s.sel), chain = useSpace(s => !!s.chain), move = useSpace(s => !!s.move);
  const cols = useSpace(s => s.cols), beams = useSpace(s => s.beams), ccfg = useSpace(s => s.ccfg), bcfg = useSpace(s => s.bcfg);
  const grab = useSpace(s => s.grab), bghost = useSpace(s => !!s.bghost), wref = useSpace(s => s.wref);
  const splitRm = useSpace(s => !!s.sghost?.rm), splitOn = useSpace(s => !!s.sghost), styped = useSpace(s => s.styped);
  const tilesN = useSpace(s => s.tiles.length), tileOver = useSpace(s => s.lcfg.mode === 'over'), tileFrom = useSpace(s => !!s.lrun.from), tileErr = useSpace(s => s.lrun.err);
  const topsN = useSpace(s => s.tops.length), topFrom = useSpace(s => !!s.trun.from), topErr = useSpace(s => s.trun.err), topFree = useSpace(s => s.tcfg.mode === 'free'), topPts = useSpace(s => s.tpts.length);
  const opend = useSpace(s => s.opend), openFit = useSpace(s => s.opend && pendingFits(s)), ghostOn = useSpace(s => !!s.oghost), opensAll = useSpace(s => s.opens), opensN = opensAll.length;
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
  const selKind = useSpace(s => kindOf(s, s.sel));
  const [page, setPage] = useState<Page>('wall');
  useEffect(() => { if (tool) setPage(tool); }, [tool]);
  useEffect(() => { if (selKind) setPage(selKind === 'col' ? 'column' : selKind === 'sink' ? 'top' : selKind); }, [selKind]);
  // AÇILIŞ GÖSTERİSİ (store.playPanelEntrance): panel açılırken içerik rastgele bir gösteriyle gelir.
  const rootRef = useRef<HTMLDivElement>(null), wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current && !useAppStore.getState().drawerEdit) playPanelEntrance(rootRef.current);
    wasOpen.current = open;
  }, [open]);
  if (drawer) return null;

  const selWall = sel ? walls.find(w => w.id === sel) ?? null : null;
  const selLen = selWall ? wallLength({ nodes, walls }, selWall) : 0;
  const selGap = selWall && open ? refGap({ nodes, walls, cols, beams, wref }, selWall) : null;
  const selAng = selWall && nodes[selWall.a] && nodes[selWall.b] ? normDeg(Math.atan2(nodes[selWall.b].y - nodes[selWall.a].y, nodes[selWall.b].x - nodes[selWall.a].x) / RAD) : 0;
  const selCol = sel ? cols.find(c => c.id === sel) ?? null : null, selBeam = sel ? beams.find(b => b.id === sel) ?? null : null;
  const total = walls.reduce((n, w) => n + wallLength({ nodes, walls }, w), 0);
  const area = floor.on && (walls.length || cols.length) ? floorsOf({ nodes, walls }, floor.over, cols.map(colPoly)).reduce((n, f) => n + Math.abs(areaOf(f)), 0) : 0;
  const layerOf = (id: string | null) => accessoryLayers.find(l => l.id === id) ?? null;
  const pick = (it: RailItem) => {
    if (it.soon) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    const pg = it.id as Page, t = PAGE_INFO[pg].tool;
    setPage(pg);
    if (t) { if (tool === t) exitSpaceTool(); else startSpaceTool(t); }
  };
  const info = PAGE_INFO[page];
  const prompt = move ? 'Move the node — click to place · type a length, Tab for the angle'
    : grab?.kind === 'top' ? (grab.i !== null ? 'Move the edge — click to place · Shift: 1 mm' : 'Move the worktop — click to place · Shift: 1 mm')
    : grab?.kind === 'sink' ? 'Move the sink — click to place · Shift: 1 mm'
    : grab?.kind === 'tile' ? 'Move it along the wall — click to place · Shift: 1 mm'
    : grab?.kind === 'open' ? 'Move it along the wall — or onto another wall. Click to place'
    : grab ? (grab.kind === 'wall' ? (grab.gap0 !== null ? 'Move the wall — click to place · or type the distance to the opposite wall, Enter' : 'Move the wall — click to place · or type a distance (− outward), Enter')
      : grab.kind === 'col' ? 'Move the column — click to place · Shift: free' : grab.kind === 'beamMove' ? 'Move the beam — it spans between the supports · click to place'
      : 'Move the beam end — click to place · type a length')
    : tool === 'tile' ? tileErr ?? (tileOver ? 'Point at the tiles — the piece sits on top of them · click to place' : tileFrom ? 'Click the point where the tiles end' : 'Click the point of the worktop where the tiles start')
    : tool === 'top' ? (topFree ? (topPts ? 'Next point — type a length · Tab angle · Enter closes it' : 'Click the first corner of the worktop')
      : topErr ?? (topFrom ? 'Click where it ends — a wall, a cabinet or another worktop' : 'Click the cabinet where the worktop starts'))
    : tool === 'column' ? 'Click to place a column · R turns it 90° · Shift: free'
    : isOpenTool(tool) ? (opend ? (tool === 'door' ? 'Choose inward or outward, then Place' : 'Give the height from the floor, then Place')
      : ghostOn ? `Click to put the ${tool} here · or type the side distance` : 'Point at a wall')
    : tool === 'split' ? (splitRm ? 'Click to remove this divider' : styped ? `${styped} mm from the orange end — Enter splits · Tab other end`
      : splitOn ? 'Click to split here · or type the distance' : 'Point at a wall · or click a ↕ height to slope it')
    : tool === 'beam' ? (bghost ? 'Click to place — the length comes from the supports · R other way' : 'Point between two walls or columns')
    : tool ? (chain ? 'Next point — type a length · Tab angle · Enter finish · C close' : 'Click the start point of the wall') : null;
  const counts = [walls.length && plural(walls.length, 'wall'), cols.length && plural(cols.length, 'column'), beams.length && plural(beams.length, 'beam'), topsN && plural(topsN, 'worktop'), tilesN && `${tilesN} tiled`].filter(Boolean).join(' · ');
  const readout = hint
    ? <><span style={{ flex: 1, minWidth: 0, color: P.ink, fontWeight: 600, overflowWrap: 'anywhere' }}>{hint.title}</span>
      {hint.key && <kbd style={{ flexShrink: 0, font: `500 10px/16px ${MONO_FONT}`, color: '#c2410c', background: 'rgba(234,88,12,0.08)', padding: '0 5px', borderRadius: 4 }}>{hint.key}</kbd>}</>
    : prompt
      ? <><i style={{ width: 6, height: 6, margin: '5px 0', borderRadius: '50%', background: P.accent, flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, color: P.mute, overflowWrap: 'anywhere' }}>{prompt}</span></>
      : walls.length || cols.length || beams.length || topsN
        ? <span style={{ color: P.mute }}>{counts}{walls.length > 0 && <> · <b style={{ color: P.ink, fontWeight: 600 }}>{(total / 1000).toFixed(2)}</b> m</>}
          {area > 0 && <> · floor <b style={{ color: P.ink, fontWeight: 600 }}>{(area / 1e6).toFixed(2)}</b> m²</>}</span>
        : <span style={{ color: P.faint }}>Start with Wall — the view turns to plan.</span>;
  const snapKinds: [SnapKind, string][] = [['endpoint', 'Endpoint'], ['midpoint', 'Midpoint'], ['perpendicular', 'Perpendicular'], ['nearest', 'Nearest']];

  const close = <button className="dp-x" onClick={() => selectWall(null)} aria-label="Deselect" {...tip('Deselect', 'Esc')}><Icon name="close" size={18} /></button>;
  const wallH = (on: (v: number) => void, what: string) => (
    <button className="dp-chip" onClick={() => on(cfg.h)} {...tip(`Use the wall height for ${what} (${fmtMm(cfg.h)} mm)`)}>= Wall height</button>
  );

  return (
    <div ref={rootRef} className="dp-root" style={{
      position: 'absolute', top: 0, left: 0, bottom: chromeBottom, width: SPACE_W, zIndex: open ? 36 : 35, pointerEvents: 'none',
      transform: open || other ? 'translateX(0)' : `translateX(-${SPACE_W}px)`, transition: `transform ${PANEL_SLIDE}`,
    }}>
      <style>{PANEL_CSS}</style>
      {/* Açma sekmesi sol sekme şeridinde (SideTabs). */}
      <div style={{
        display: 'flex', flexDirection: 'column', height: '100%', background: P.bg, borderRight: `1px solid ${P.border}`, visibility: shown ? 'visible' : 'hidden',
        pointerEvents: 'auto', boxShadow: open ? '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)' : 'none',
      }}>
        {/* Eylem çubuğu: raydaki seçili düğmenin simgesi + adı (ne yapılacağı ipucunda; adımlar durum çubuğunda). */}
        <DockBar icon={<Icon name={info.icon} size={18} />} name={info.title} title={info.line} onClose={opend ? undefined : () => setSpaceOpen(false)}>
          {opend && <>
            <button className="yd-btn sec" onClick={cancelOpenPending} title="Pick another place (Esc)" data-open-back=""><Icon name="close" size={14} />Back</button>
            <button className="yd-btn pri" onClick={confirmOpen} disabled={!openFit} title="Place it here (Enter)" data-open-place=""><Icon name="check" size={14} />Place</button>
          </>}
        </DockBar>
        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
          {/* Ray: düğmeler ayrı; seçilenin ayarları yanda. */}
          <div className="sp-rail">
            {SP_RAIL.map((g, gi) => (
              <React.Fragment key={g.cap}>
                <div className={`sp-rcap${gi ? '' : ' first'}`}>{g.cap}</div>
                {g.items.map(it => {
                  const pg = it.soon ? null : (it.id as Page), on = pg === page, live = !!pg && PAGE_INFO[pg].tool === tool && !!tool;
                  return (
                    <button key={it.id} className={`sp-rbtn${on ? ' on' : ''}${live ? ' live' : ''}${it.soon ? ' soon' : ''}`} aria-pressed={on} aria-disabled={it.soon}
                      onClick={() => pick(it)} {...tip(it.desc)}>
                      <Icon name={it.icon} size={24} />{it.label}
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
          <div className="dp-scroll" style={{ flex: 1, minWidth: 0, overflowY: 'auto', overflowX: 'hidden' }}>
            {page === 'wall' && selWall && (
              <Section title="Selected wall" right={close}>
                <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <NumField cap="Length" value={selLen} unit="mm" onCommit={v => setWallLength(selWall.id, v)} tip={tip('Inside length (room side)')} />
                  <NumField cap="Angle" value={selAng} unit="°" deg onCommit={v => setWallAngle(selWall.id, v)} tip={tip('From the X axis, counter-clockwise')} />
                  <NumField cap="Height" value={selWall.h} unit="mm" onCommit={v => patchWall(selWall.id, { h: v })} />
                  <NumField cap="Thickness" value={selWall.t} unit="mm" min={10} onCommit={v => patchWall(selWall.id, { t: v })} />
                  <MoveField cap="Move in" onCommit={v => shiftWall(selWall.id, v)}
                    tip={tip('Move the whole wall: + into the room, − outward. Joined walls, columns and beams follow — or drag the orange arrow')} />
                  {selGap && <NumField cap="Opposite" value={selGap.t} unit="mm" min={-1} onCommit={v => setWallGap(selWall.id, selGap, v)}
                    tip={tip('Inside distance to the opposite wall (the orange measure) — type it and the wall moves')} />}
                </div>
                {selWall.ha !== undefined && selWall.hb !== undefined && (
                  <div className="sp-row" style={{ marginTop: 8 }}>
                    <span className="sp-note">Sloped: {fmtMm(selWall.ha)} → {fmtMm(selWall.hb)} mm — click a ↕ height on the wall to change it</span>
                    <button className="dp-chip" onClick={() => patchWall(selWall.id, { h: selWall.h })} {...tip(`Make the top level again (${fmtMm(selWall.h)} mm)`)}>Make flat</button>
                  </div>
                )}
                <SketchRow id={selWall.id} tip={tip} />
                <div className="sp-row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
                  <button className="sp-del" onClick={() => deleteWall(selWall.id)} {...tip('Delete the wall', 'Del')}><Icon name="delete" size={16} />Delete</button>
                </div>
              </Section>
            )}
            {page === 'wall' && (
              <Section title={selWall ? 'New walls' : 'Size'}>
                <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <NumField cap="Height" value={cfg.h} unit="mm" onCommit={v => setWallCfg({ h: v })} />
                  <NumField cap="Thickness" value={cfg.t} unit="mm" min={10} onCommit={v => setWallCfg({ t: v })} />
                </div>
                <div className="dp-steps" style={{ marginTop: 6 }}>
                  {[100, 150, 200, 250, 300].map(t => (
                    <button key={t} className={`dp-step${cfg.t === t ? ' on' : ''}`} onClick={() => setWallCfg({ t })} {...tip(`${t} mm thick`)}>{t}</button>
                  ))}
                </div>
              </Section>
            )}

            {(page === 'door' || page === 'window') && <OpenPage kind={page} tip={tip} />}
            {page === 'split' && (
              <Section title="How it works">
                {/* Duvarın önden görünüşü: bölücü (kesikli) + köşe kotları — bir bakışta anlaşılsın. */}
                <svg viewBox="0 0 220 96" style={{ display: 'block', width: '100%', height: 'auto' }} aria-hidden>
                  <path d="M26 84V30h84l84 26v28z" fill="rgba(120,113,108,0.10)" stroke="#57534e" strokeWidth="1.4" strokeLinejoin="round" />
                  <path d="M8 84h204" stroke="#a8a29e" strokeWidth="1" />
                  <path d="M110 18v66" stroke="#0f766e" strokeWidth="1.6" strokeDasharray="4 3" />
                  <path d="M26 90h84" stroke="#ea580c" strokeWidth="1.2" /><path d="M26 87v6M110 87v6" stroke="#ea580c" strokeWidth="1.2" />
                  <text x="68" y="80" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#c2410c" fontFamily={MONO_FONT}>1500</text>
                  {[[26, 20, '2700'], [110, 11, '2700'], [194, 46, '2000']].map(([x, y, t]) => (
                    <g key={x}><rect x={Number(x) - 19} y={Number(y) - 9} width="38" height="13" rx="4" fill="#fdfcfa" stroke={t === '2000' ? '#ea580c' : '#d6d3d1'} strokeWidth="1" />
                      <text x={Number(x)} y={Number(y) + 1} textAnchor="middle" fontSize="9" fontWeight="600" fill={t === '2000' ? '#c2410c' : '#44403c'} fontFamily={MONO_FONT}>↕ {t}</text></g>
                  ))}
                </svg>
                <ol className="sp-how">
                  <li><b>Split</b> — click a wall, or type the distance and press Enter</li>
                  <li><b>Slope</b> — click a ↕ height and type the new one</li>
                  <li><b>Undo a split</b> — click the divider again</li>
                </ol>
              </Section>
            )}

            {page === 'column' && selCol && (
              <Section title="Selected column" right={close}>
                <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <NumField cap="Width" value={selCol.w} unit="mm" min={10} onCommit={v => setColumnSize(selCol.id, 'w', v)} />
                  <NumField cap="Depth" value={selCol.d} unit="mm" min={10} onCommit={v => setColumnSize(selCol.id, 'd', v)} />
                  <NumField cap="Height" value={selCol.h} unit="mm" min={10} onCommit={v => patchColumn(selCol.id, { h: v })} />
                  <NumField cap="Angle" value={selCol.rot} unit="°" deg onCommit={v => patchColumn(selCol.id, { rot: normDeg(v) })} />
                </div>
                <SketchRow id={selCol.id} tip={tip} />
                <div className="sp-row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
                  <button className="sp-del" onClick={() => deleteItem(selCol.id)} {...tip('Delete the column', 'Del')}><Icon name="delete" size={16} />Delete</button>
                </div>
              </Section>
            )}
            {page === 'column' && (
              <Section title={selCol ? 'New columns' : 'Size'}>
                <ColumnArt w={ccfg.w} d={ccfg.d} rot={ccfg.rot} />
                <div className="dp-steps" style={{ marginTop: 8 }}>
                  {([[300, 300], [400, 400], [300, 500], [300, 600], [500, 500]] as [number, number][]).map(([w, d]) => (
                    <button key={`${w}x${d}`} className={`dp-step${ccfg.w === w && ccfg.d === d ? ' on' : ''}`} onClick={() => setColumnCfg({ w, d })} {...tip(`${w} × ${d} mm`)}>{w}×{d}</button>
                  ))}
                </div>
                <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 8 }}>
                  <NumField cap="Width" value={ccfg.w} unit="mm" min={10} onCommit={v => setColumnCfg({ w: v })} />
                  <NumField cap="Depth" value={ccfg.d} unit="mm" min={10} onCommit={v => setColumnCfg({ d: v })} />
                  <NumField wide cap="Height" value={ccfg.h} unit="mm" min={10} onCommit={v => setColumnCfg({ h: v })} />
                </div>
                <div className="sp-row" style={{ marginTop: 8 }}>
                  <button className="dp-chip" onClick={() => setColumnCfg({ rot: ccfg.rot ? 0 : 90 })} {...tip('Turn 90° — width and depth swap', 'R')}>
                    <Icon name="rotate" size={18} />Turn<kbd>R</kbd>
                  </button>
                  {ccfg.h !== cfg.h && wallH(v => setColumnCfg({ h: v }), 'columns')}
                </div>
              </Section>
            )}

            {page === 'beam' && selBeam && (
              <Section title="Selected beam" right={close}>
                <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <NumField cap="Length" value={dist(selBeam.a, selBeam.b)} unit="mm" onCommit={v => setBeamLength(selBeam.id, v)} />
                  <NumField cap="Width" value={selBeam.w} unit="mm" min={10} onCommit={v => setBeamWidth(selBeam.id, v)} />
                  <NumField cap="Depth" value={selBeam.d} unit="mm" min={10} onCommit={v => patchBeam(selBeam.id, { d: v })} tip={tip('How far it hangs down')} />
                  <NumField cap="Top" value={selBeam.top} unit="mm" min={10} onCommit={v => patchBeam(selBeam.id, { top: v })} tip={tip('Top of the beam from the floor')} />
                </div>
                <SketchRow id={selBeam.id} tip={tip} />
                <div className="sp-row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
                  <button className="sp-del" onClick={() => deleteItem(selBeam.id)} {...tip('Delete the beam', 'Del')}><Icon name="delete" size={16} />Delete</button>
                </div>
              </Section>
            )}
            {page === 'beam' && (
              <Section title={selBeam ? 'New beams' : 'Size'}>
                <BeamArt turned={!!bcfg.rot} />
                <div className="dp-steps" style={{ marginTop: 8 }}>
                  {([[250, 500], [300, 500], [300, 600], [200, 400]] as [number, number][]).map(([w, d]) => (
                    <button key={`${w}x${d}`} className={`dp-step${bcfg.w === w && bcfg.d === d ? ' on' : ''}`} onClick={() => setBeamCfg({ w, d })} {...tip(`${w} wide, ${d} deep`)}>{w}×{d}</button>
                  ))}
                </div>
                <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 8 }}>
                  <NumField cap="Width" value={bcfg.w} unit="mm" min={10} onCommit={v => setBeamCfg({ w: v })} />
                  <NumField cap="Depth" value={bcfg.d} unit="mm" min={10} onCommit={v => setBeamCfg({ d: v })} tip={tip('How far it hangs down')} />
                  <NumField wide cap="Top" value={bcfg.top} unit="mm" min={10} onCommit={v => setBeamCfg({ top: v })} tip={tip('Top of the beam from the floor')} />
                </div>
                <div className="sp-row" style={{ marginTop: 8 }}>
                  <button className={`dp-chip${bcfg.rot ? ' on' : ''}`} onClick={() => setBeamCfg({ rot: bcfg.rot ? 0 : 90 })} {...tip('Span the other way', 'R')}>
                    <Icon name="rotate" size={18} />Other way<kbd>R</kbd>
                  </button>
                  {bcfg.top !== cfg.h && wallH(v => setBeamCfg({ top: v }), 'the beam top')}
                </div>
              </Section>
            )}

            {page === 'top' && <TopPage tip={tip} close={close} />}
            {page === 'tile' && <TilePage tip={tip} close={close} />}

            {page === 'floor' && (
              <Section title="Settings">
                <div className="sp-row">
                  <span style={{ flex: 1, fontSize: 12, fontWeight: 500 }}>Automatic floor</span>
                  <button className={`dp-switch${floor.on ? ' on' : ''}`} onClick={() => useSpace.setState(s => ({ floor: { ...s.floor, on: !s.floor.on } }))}
                    aria-pressed={floor.on} aria-label="Automatic floor" {...tip(floor.on ? 'Turn the floor off' : 'Turn the floor on')} />
                </div>
                <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 8 }}>
                  <NumField cap="Overhang" value={floor.over} unit="mm" min={-1} onCommit={v => useSpace.setState(s => ({ floor: { ...s.floor, over: Math.max(0, v) } }))}
                    tip={tip('How far the floor runs past the walls')} />
                </div>
                <span className="dp-cap" style={{ display: 'block', margin: '12px 0 5px' }}>Materials</span>
                <div className="sp-row">
                  <div className="sp-swatch" {...tip('Wall material')}>{mats && <img src={mats.swatch.wall} alt="" />}<div><b>Plaster</b><small>Wall</small></div></div>
                  <div className="sp-swatch" {...tip('Floor material')}>{mats && <img src={mats.swatch.floor} alt="" />}<div><b>Light oak</b><small>Floor</small></div></div>
                </div>
              </Section>
            )}

            {page === 'layers' && (
              <Section title="Visibility">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {([['wall', layers.wall, 'Wall'], ['struct', layers.struct, 'Structure'], ['top', layers.top ?? null, 'Worktop'], ['tile', layers.tile ?? null, 'Tiles'], ['floor', layers.floor, 'Floor']] as ['wall' | 'floor' | 'struct' | 'top' | 'tile', string | null, string][]).map(([k, id, def]) => {
                    const l = layerOf(id), on = show[k] !== false;
                    const use = k === 'wall' ? plural(walls.length, 'wall') : k === 'top' ? (topsN ? plural(topsN, 'worktop') : 'empty') : k === 'tile' ? (tilesN ? `${tilesN} tiled` : 'empty') : k === 'struct' ? (cols.length + beams.length ? `${cols.length} col · ${beams.length} beam` : 'empty') : floor.on && (walls.length || cols.length) ? 'auto' : 'off';
                    return (
                      <div key={k} className="sp-layer" {...tip(l ? `Layer "${l.name}" in the layer manager` : 'Made with the first item')}>
                        <i style={{ background: l?.color ?? '#e7e2da' }} /><span>{l?.name ?? def}</span>
                        <em>{use}</em>
                        <button className={`sp-eye${on ? '' : ' off'}`} aria-pressed={on} aria-label={`${def} visibility`}
                          onClick={() => useSpace.setState(s => ({ show: { ...s.show, [k]: !on }, ...(k !== 'floor' && on ? { sel: null, hover: null } : {}) }))}>
                          <Icon name="eye" size={16} muted={!on} />
                        </button>
                      </div>
                    );
                  })}
                  {/* Kapı / pencere katmanları (ilk kapı / pencereyle oluşur). */}
                  {opensN > 0 && OPEN_LAYERS.map(L => {
                    const l = layerOf(layers[L.k] ?? null), on = show[L.k];
                    const n = (k: OpenKind) => opensAll.filter(o => o.kind === k && modelLayers(openModel(o.model)).has(L.k)).length;
                    const use = [n('door') && `${n('door')} door`, n('window') && `${n('window')} win`].filter(Boolean).join(' · ') || 'empty';
                    return (
                      <div key={L.k} className="sp-layer" {...tip(l ? `Layer "${l.name}" in the layer manager` : 'Made with the first door or window')}>
                        <i style={{ background: l?.color ?? L.color }} /><span>{l?.name ?? L.name}</span>
                        <em>{use}</em>
                        <button className={`sp-eye${on ? '' : ' off'}`} aria-pressed={on} aria-label={`${L.name} visibility`}
                          onClick={() => useSpace.setState(st => ({ show: { ...st.show, [L.k]: !st.show[L.k] } }))}>
                          <Icon name="eye" size={16} muted={!on} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </Section>
            )}

            {page === 'aids' && (
              <>
                <Section title="While drawing">
                  <div className="dp-chips">
                    <button className={`dp-chip${ortho ? ' on' : ''}`} onClick={toggleOrtho} aria-pressed={ortho} {...tip('Only horizontal / vertical (Shift flips it)', 'F8')}>
                      <Icon name="ortho" size={18} />Ortho<kbd>F8</kbd>
                    </button>
                    <button className={`dp-chip${polar ? ' on' : ''}`} onClick={() => setAids({ polar: !polar })} aria-pressed={polar} {...tip(`Angles lock every ${polarStep}°`, 'F10')}>
                      <Icon name="polar" size={18} />Polar<kbd>F10</kbd>
                    </button>
                    <button className={`dp-chip wide${snapOn ? ' on' : ''}`} onClick={() => setSnapOn(!snapOn)} aria-pressed={snapOn} {...tip('Snap to corners, faces, middles', 'F3')}>
                      <Icon name="snap" size={18} />Snap<kbd>F3</kbd>
                    </button>
                    {snapKinds.map(([k, l]) => {
                      const on = !!snapSettings[k as unknown as SnapType];
                      return (
                        <button key={k} className={`dp-chip${on ? ' on' : ''}${snapOn ? '' : ' dim'}`} onClick={() => toggleSnap(k as unknown as SnapType)} aria-pressed={on} {...tip(`${l} snap`)}>
                          <SnapGlyph kind={k} size={18} color="currentColor" />{l}
                        </button>
                      );
                    })}
                  </div>
                </Section>
                <Section title="Typed angle">
                  <div className="dp-seg">
                    <button className={cfg.angle === 'axis' ? 'on' : ''} onClick={() => setWallCfg({ angle: 'axis' })}
                      {...tip('From the X axis (0° right, 90° up)')}><AngleGlyph corner={false} />From X axis</button>
                    <button className={cfg.angle === 'corner' ? 'on' : ''} onClick={() => setWallCfg({ angle: 'corner' })}
                      {...tip('Between the last wall and the new one (90 = turn left)')}><AngleGlyph corner />Between walls</button>
                  </div>
                </Section>
              </>
            )}
          </div>
        </div>
        <div onMouseEnter={() => { if (hint) keepHint(); }} onMouseLeave={dropHint} style={{
          display: 'flex', alignItems: 'flex-start', gap: 7, minHeight: 34, padding: '9px 14px', boxSizing: 'border-box', borderTop: `1px solid ${P.soft}`,
          background: P.head, fontSize: 11.5, lineHeight: '16px', flexShrink: 0,
        }}>{readout}</div>
      </div>
    </div>
  );
};
