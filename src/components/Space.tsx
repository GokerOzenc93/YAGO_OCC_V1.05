import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { Line, Html } from '@react-three/drei';
import { useThree, useFrame } from '@react-three/fiber';
import { useAppStore, OrthoMode, SnapType, useChrome, PANEL_W, SPACE_W, PANEL_SLIDE, playPanelEntrance, type SceneToolStatus } from '../store';
import { useDraft, setSpaceOpen, setPanelOpen, setAids, cancelCommand, commandActive, SNAP_LABEL, type SnapKind } from './Draft';
import { dimActive } from './Dim';
import { SnapGlyph, PANEL_CSS, P, Section, TIP_BOX, tipField } from './DraftView';
import { Icon, type IconName } from './Ui';
import { newAccessoryLayer, saveAccessoryLayer } from './AccessoryService';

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
export interface SpaceColumn { id: string; c: P2; w: number; d: number; rot: number; h: number }
export interface SpaceBeam { id: string; a: P2; b: P2; w: number; d: number; top: number }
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

type MassKind = 'wall' | 'col' | 'beam';
/** Eğimli üst (yalnız duvar): vz = kontur köşelerinin üst kotu (a ucundaki köşeler ha, b ucundakiler hb — komşu duvarla ortak gönye kenarında
 *  iki duvar da düğüm kotunu kullanır, basamak olmaz). cut = iki uç kesiğinin eksen koordinatı (yanal konuma göre) → içerideki nokta için kot. */
type Slope = { o: P2; d: P2; n: P2; ha: number; hb: number; a: [number, number, number, number]; b: [number, number, number, number] };
type Mass = { id: string; kind: MassKind; poly: P2[]; z0: number; z1: number; bb: [number, number, number, number]; vz?: number[]; slope?: Slope };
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
type Snapshot = { nodes: Record<string, P2>; walls: SpaceWall[]; cols: SpaceColumn[]; beams: SpaceBeam[]; opens: SpaceOpening[]; chain: Chain | null };
type Dyn = { field: 'len' | 'ang'; len: number | null; ang: number | null; typed: string };
type Tool = 'wall' | 'column' | 'beam' | 'split' | 'door' | 'window';
/** Kolon taşıma (orta tutamak) ya da kiriş ucu taşıma (uç tutamağı). */
type Grab = { kind: 'col'; id: string; orig: SpaceColumn; drag: boolean } | { kind: 'beam'; id: string; end: 'a' | 'b'; orig: SpaceBeam; drag: boolean }
  | { kind: 'beamMove'; id: string; orig: SpaceBeam; drag: boolean }
  /** Kapı / pencere taşıma: imlecin altındaki duvara oturur (başka duvara da geçebilir). */
  | { kind: 'open'; id: string; orig: SpaceOpening; drag: boolean }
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
  show: { wall: boolean; floor: boolean; struct: boolean } & Record<OLayer, boolean>;
  /** Katman yöneticisindeki "Wall" / "Floor" / "Structure" katmanları (ilk duvar / kolon / kirişle oluşur). */
  layers: { wall: string | null; floor: string | null; struct: string | null } & Partial<Record<OLayer, string | null>>;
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
  undo: Snapshot[]; redo: Snapshot[];
}
const DYN0: Dyn = { field: 'len', len: null, ang: null, typed: '' };
export const useSpace = create<SpaceState>(() => ({
  nodes: {}, walls: [], cols: [], beams: [], tool: null,
  cfg: { h: 2700, t: 200, angle: 'axis' },
  ccfg: { w: 400, d: 400, h: 2700, rot: 0 },
  bcfg: { w: 250, d: 500, top: 2700, rot: 0 },
  floor: { on: true, over: 100 }, show: { wall: true, floor: true, struct: true, glass: true, pvc: true, door: true, hw: true, sill: true }, layers: { wall: null, floor: null, struct: null },
  chain: null, cursor: null, dyn: DYN0, sel: null, hover: null, move: null, ghost: null, bghost: null, grab: null, sghost: null, styped: '', sflip: false, wref: null, undo: [], redo: [],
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
  nodes[id] = { ...p };
  walls[i] = normH({ ...w, b: id, ha: endH(w, 'a'), hb: hm });
  walls.push(normH({ ...w, id: uid('w'), a: id, ha: hm, hb: endH(w, 'b') }));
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
const snapshot = (): Snapshot => { const s = get(); return { nodes: s.nodes, walls: s.walls, cols: s.cols, beams: s.beams, opens: s.opens, chain: s.chain }; };
const pushUndo = () => set(s => ({ undo: [...s.undo.slice(-79), snapshot()], redo: [] }));
/** Kimliğin türü: duvar / kolon / kiriş / kapı / pencere (yoksa null). */
function kindOf(s: Pick<SpaceState, 'walls' | 'cols' | 'beams' | 'opens'>, id: string | null): MassKind | OpenKind | null {
  if (!id) return null;
  return s.walls.some(w => w.id === id) ? 'wall' : s.cols.some(c => c.id === id) ? 'col' : s.beams.some(b => b.id === id) ? 'beam'
    : s.opens.find(o => o.id === id)?.kind ?? null;
}
function restore(u: Snapshot, undo: Snapshot[], redo: Snapshot[]) {
  const s = get();
  set({
    nodes: u.nodes, walls: u.walls, cols: u.cols, beams: u.beams, opens: u.opens, chain: s.tool === 'wall' ? u.chain : null, undo, redo, move: null, grab: null, dyn: DYN0,
    oghost: null, opend: false,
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
  if (wall !== s.layers.wall || floor !== s.layers.floor || st !== s.layers.struct) set({ layers: { wall, floor, struct: st } });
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
type OMat = 'frame' | 'pvc' | 'leaf' | 'glass' | 'metal' | 'chrome' | 'sill' | 'gold' | 'groove' | 'wall' | 'panel' | 'dark' | 'slat';
interface OPiece { o: OP[]; h?: OP[][]; y0: number; y1: number; m: OMat; c?: string }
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

// ── Kol ve menteşe (SABİT ölçü — DWG: kol 130 × 25, rozet ø50, yerden 1050, kanat kenarından 63) ──
const circ = (cx: number, cz: number, r: number, n = 18): OP[] => arcPts(cx, cz, r, 0, Math.PI * 2, n).slice(0, -1);
/** Kapı kolu (iki yüze): lockX = kilit kenarının x'i, toHinge = kilit kenarından menteşeye yön (±1), zc = kol kotu, yIn / yOut = kanat yüzleri.
 *  Rozet kenardan 63 mm içeride; kol menteşe tarafına uzanır (DWG). */
function doorHandle(out: OPiece[], lockX: number, toHinge: number, zc: number, yIn: number, yOut: number, m: OMat = 'metal') {
  const rx = lockX + toHinge * 63;
  for (const [face, s] of [[yIn, -1], [yOut, 1]] as const) {
    const a = s < 0 ? face - 8 : face, b = s < 0 ? face : face + 8;
    out.push({ o: circ(rx, zc, 25), y0: a, y1: b, m });                                  // rozet
    out.push({ o: circ(rx, zc - 100, 22), y0: a, y1: b, m });                            // anahtar rozeti
    out.push({ o: Rq(rx - 2.5, zc - 112, rx + 2.5, zc - 92), y0: s < 0 ? face - 9 : face + 8, y1: s < 0 ? face - 8 : face + 9, m: 'dark' });
    const n0 = s < 0 ? face - 38 : face + 8, n1 = s < 0 ? face - 8 : face + 38;
    out.push({ o: circ(rx, zc, 9, 12), y0: n0, y1: n1, m });                             // boyun
    const l0 = s < 0 ? face - 48 : face + 22, l1 = s < 0 ? face - 22 : face + 48;
    const xa = rx - toHinge * 15, xb = rx + toHinge * 115;
    out.push({ o: Rq(Math.min(xa, xb), zc - 12.5, Math.max(xa, xb), zc + 12.5), y0: l0, y1: l1, m });   // kol
  }
}
/** Pencere kolu (iç yüz): x, z = pivot; dir: 'down' (kanat), 'side' (vasistas — üstte yatay). */
function winHandle(out: OPiece[], x: number, z: number, y: number, dir: 'down' | 'side' = 'down', m: OMat = 'chrome') {
  if (dir === 'down') {
    out.push({ o: Rq(x - 15, z - 30, x + 15, z + 30), y0: y - 8, y1: y, m });
    out.push({ o: Rq(x - 10.5, z - 95, x + 10.5, z + 7), y0: y - 34, y1: y - 8, m });
  } else {
    out.push({ o: Rq(x - 30, z - 15, x + 30, z + 15), y0: y - 8, y1: y, m });
    out.push({ o: Rq(x - 7, z - 10.5, x + 95, z + 10.5), y0: y - 34, y1: y - 8, m });
  }
}
const hingeBox = (out: OPiece[], x: number, z: number, y: number, m: OMat = 'chrome') => out.push({ o: Rq(x - 7, z - 50, x + 7, z + 50), y0: y - 14, y1: y, m });

// ── Kanatlı kapı ──
type Fam = { kj: number; aw: number; ov: number; gap: number; lt: number };
const F01: Fam = { kj: 53, aw: 100, ov: 70, gap: 13, lt: 40 };   // 01 iç kapı: pervaz 100, kasa görünen 53 (DWG 111 × 218)
const F02: Fam = { kj: 65, aw: 60, ov: 0, gap: 10, lt: 40 };     // 02 kapı: kasa 65–70, pervaz kasanın üstünde
interface DoorSpec { leaf?: string; deco?: Deco[]; arch?: boolean; side?: { w: number; deco?: Deco[] }; double?: boolean; frame?: string; trim?: 'gold' }
function swingDoor(c: OCtx, f: Fam, sp: DoorSpec): OPiece[] {
  const out: OPiece[] = [], { hw, hh, T } = c, AT = 15, kj = f.kj;
  const mir = c.hand === 'r';
  const X = (x: number) => (mir ? hw - x : x);   // tasarım menteşe solda çizilir; sağ menteşede aynalanır
  const box = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, m: OMat, col?: string) =>
    out.push({ o: Rq(Math.min(X(x0), X(x1)), z0, Math.max(X(x0), X(x1)), z1), y0, y1, m, c: col });
  const poly = (P: OP[], y0: number, y1: number, m: OMat, holes?: OP[][], col?: string) =>
    out.push({ o: P.map(([x, z]) => [X(x), z] as OP), h: holes?.map(H => H.map(([x, z]) => [X(x), z] as OP)), y0, y1, m, c: col });
  const fr = sp.frame;
  // Yan sabit (kilit tarafında) ve kanat alanı.
  const sw = sp.side ? Math.min(sp.side.w, hw * 0.4) : 0, mull = sp.side ? kj : 0;
  const lx0 = kj, lx1 = hw - kj - sw - mull;
  const R = hw / 2, zs = sp.arch ? hh - R : hh;
  // Kasa (boşluğu doldurur, duvar kalınlığında) + pervaz (iki yüzde).
  if (sp.arch) {
    box(0, 0, kj, zs, 0, T, 'frame', fr); box(hw - kj, 0, hw, zs, 0, T, 'frame', fr);
    poly([...arcPts(R, zs, R, 0, Math.PI), ...arcPts(R, zs, R - kj, Math.PI, 0)], 0, T, 'frame', undefined, fr);
    // Kemer köşeleri: duvar dolgusu (boşluk dikdörtgen açılır).
    out.push(...spandrels(hw, hh, zs, T));
    for (const [y0, y1] of [[-AT, 0], [T, T + AT]]) {
      box(-f.ov, 0, -f.ov + f.aw, zs, y0, y1, 'frame', fr); box(hw + f.ov - f.aw, 0, hw + f.ov, zs, y0, y1, 'frame', fr);
      poly([...arcPts(R, zs, R + f.ov, 0, Math.PI), ...arcPts(R, zs, R + f.ov - f.aw, Math.PI, 0)], y0, y1, 'frame', undefined, fr);
    }
  } else {
    box(0, 0, kj, hh, 0, T, 'frame', fr); box(hw - kj, 0, hw, hh, 0, T, 'frame', fr); box(kj, hh - kj, hw - kj, hh, 0, T, 'frame', fr);
    if (sw) box(lx1, 0, lx1 + mull, hh - kj, 0, T, 'frame', fr);
    for (const [y0, y1] of [[-AT, 0], [T, T + AT]]) {
      box(-f.ov, 0, -f.ov + f.aw, hh + f.ov, y0, y1, 'frame', fr); box(hw + f.ov - f.aw, 0, hw + f.ov, hh + f.ov, y0, y1, 'frame', fr);
      box(-f.ov + f.aw, hh + f.ov - f.aw, hw + f.ov - f.aw, hh + f.ov, y0, y1, 'frame', fr);
    }
  }
  // Kanat(lar): açılış tarafındaki yüze yakın.
  const lt = Math.min(f.lt, T - 4), ly0 = c.swing === 'in' ? 2 : T - 2 - lt, ly1 = ly0 + lt;
  const leaves: [number, number, boolean][] = sp.double ? [[lx0, (lx0 + lx1) / 2 - 2, false], [(lx0 + lx1) / 2 + 2, lx1, true]] : [[lx0, lx1, false]];
  for (const [a, b, second] of leaves) {
    const LW = b - a, LH = (sp.arch ? hh : hh - kj) - f.gap, lz0 = f.gap;
    const L = (x: number) => (second ? b - x : a + x);   // ikinci kanat aynalı
    const outline: OP[] = sp.arch
      ? [[a, lz0], [b, lz0], [b, zs], ...arcPts(R, zs, R - kj, 0, Math.PI).slice(1, -1), [a, zs]]
      : Rq(a, lz0, b, lz0 + LH);
    const holes: OP[][] = [];
    const deco = sp.deco ?? [];
    const lp = (x: Q, z: Q): OP => [L(qv(x, LW)), lz0 + qv(z, LH)];
    for (const d of deco) {
      if (d.k === 'g') {
        const x0 = qv(d.x[0], LW), x1 = qv(d.x[1], LW), z0 = lz0 + qv(d.z[0], LH), z1 = lz0 + qv(d.z[1], LH);
        const P = shapeOfQ(d.sh, Math.min(L(x0), L(x1)), z0, Math.max(L(x0), L(x1)), z1);
        holes.push(P);
        const gm = (lt - 6) / 2;
        poly(P, ly0 + gm, ly1 - gm, 'glass');
        const bm: OMat = d.bead === 'dark' ? 'dark' : d.bead === 'gold' ? 'gold' : 'leaf';
        if (d.bead !== 'none') for (const [y0, y1] of [[ly0 - 6, ly0 + gm], [ly1 - gm, ly1 + 6]]) out.push({ ...ringPiece(P.map(([x, z]) => [X(x), z] as OP), 16, y0, y1, bm, sp.leaf) });
        const bx0 = Math.min(L(x0), L(x1)), bx1 = Math.max(L(x0), L(x1));
        for (let i = 1; i <= (d.bars ?? 0); i++) {
          const z = z0 + ((z1 - z0) * i) / ((d.bars ?? 0) + 1), sp0 = spanAt(P, z) ?? [bx0, bx1];
          out.push({ o: Rq(Math.min(X(sp0[0]), X(sp0[1])), z - 7, Math.max(X(sp0[0]), X(sp0[1])), z + 7), y0: ly0 - 2, y1: ly1 + 2, m: d.bead === 'dark' ? 'dark' : 'leaf', c: sp.leaf });
        }
        if (d.grid) {
          const [gc, gr] = d.grid;
          for (let i = 1; i < gc; i++) { const x = bx0 + ((bx1 - bx0) * i) / gc; box(x - 10, z0, x + 10, z1, ly0 - 3, ly1 + 3, 'leaf', sp.leaf); }
          for (let i = 1; i < gr; i++) { const z = z0 + ((z1 - z0) * i) / gr; box(bx0, z - 10, bx1, z + 10, ly0 - 3, ly1 + 3, 'leaf', sp.leaf); }
        }
      } else if (d.k === 'p') {
        const x0 = qv(d.x[0], LW), x1 = qv(d.x[1], LW), z0 = lz0 + qv(d.z[0], LH), z1 = lz0 + qv(d.z[1], LH);
        const P = shapeOfQ(d.sh, Math.min(L(x0), L(x1)), z0, Math.max(L(x0), L(x1)), z1);
        const st = d.st ?? 'mold', m: OMat = st === 'gold' ? 'gold' : 'leaf';
        for (const [y0, y1, s] of [[ly0 - 6, ly0, -1], [ly1, ly1 + 6, 1]] as const) {
          if (st === 'flat') { out.push({ ...ringPiece(P.map(([x, z]) => [X(x), z] as OP), 4, s < 0 ? ly0 - 0.6 : ly1, s < 0 ? ly0 : ly1 + 0.6, 'groove') }); continue; }
          out.push({ ...ringPiece(P.map(([x, z]) => [X(x), z] as OP), 18, y0, y1, m, sp.leaf) });
          if (st === 'double') out.push({ ...ringPiece(offsetPoly(P, -34).map(([x, z]) => [X(x), z] as OP), 6, s < 0 ? ly0 - 3 : ly1, s < 0 ? ly0 : ly1 + 3, 'leaf', sp.leaf) });
          if (st === 'raised') poly(offsetPoly(P, -24), s < 0 ? ly0 - 3 : ly1, s < 0 ? ly0 : ly1 + 3, 'leaf', undefined, sp.leaf);
          if (st === 'gold') out.push({ ...ringPiece(offsetPoly(P, -30).map(([x, z]) => [X(x), z] as OP), 5, s < 0 ? ly0 - 3 : ly1, s < 0 ? ly0 : ly1 + 3, 'leaf', sp.leaf) });
        }
      } else if (d.k === 'l') {
        const w = d.w ?? 4;
        for (let i = 0; i + 1 < d.pts.length; i++) {
          const P = segPoly(lp(...d.pts[i]), lp(...d.pts[i + 1]), w);
          poly(P, ly0 - 0.6, ly0, 'groove'); poly(P, ly1, ly1 + 0.6, 'groove');
        }
      } else if (d.k === 's') {
        const x0 = L(qv(d.x[0], LW)), x1 = L(qv(d.x[1], LW)), z0 = lz0 + qv(d.z[0], LH), z1 = lz0 + qv(d.z[1], LH);
        box(Math.min(x0, x1), z0, Math.max(x0, x1), z1, ly0 - 0.8, ly1 + 0.8, 'leaf', d.c);
      }
    }
    poly(outline, ly0, ly1, 'leaf', holes, sp.leaf);
    // Kol: kilit kenarında; çift kanatta yalnız ikinci (aktif) kanatta.
    if (!sp.double || second) {
      const lock = second ? a : b, toH = second ? 1 : -1;
      const zc = Math.min(1050, lz0 + LH - 300);
      // Aynalama: X() kol geometrisine de uygulanır (kol yönü kanadın menteşesine bakar).
      const tmp: OPiece[] = [];
      doorHandle(tmp, lock, toH, zc, ly0, ly1);
      for (const p of tmp) out.push({ ...p, o: p.o.map(([x, z]) => [X(x), z] as OP) });
    }
    // Menteşeler (açılış yüzünde, menteşe kenarında).
    const hx = second ? b : a, hy = c.swing === 'in' ? ly0 : ly1 + 14;
    for (const z of [lz0 + 220, lz0 + LH / 2 + 80, lz0 + LH - 220]) { const tmp: OPiece[] = []; hingeBox(tmp, hx, z, hy); out.push({ ...tmp[0], o: tmp[0].o.map(([x, zz]) => [X(x), zz] as OP) }); }
  }
  // Yan sabit panel (kilit tarafı).
  if (sw) {
    const a = lx1 + mull, b = hw - kj, z0 = 0, z1 = hh - kj, SW = b - a, SH = z1 - z0, sy0 = T / 2 - 20, sy1 = T / 2 + 20;
    const holes: OP[][] = [];
    for (const d of sp.side?.deco ?? []) if (d.k === 'g') {
      const P = shapeOfQ(d.sh, a + qv(d.x[0], SW), z0 + qv(d.z[0], SH), a + qv(d.x[1], SW), z0 + qv(d.z[1], SH));
      holes.push(P); poly(P, sy0 + 17, sy1 - 17, 'glass');
      for (const [y0, y1] of [[sy0 - 6, sy0 + 17], [sy1 - 17, sy1 + 6]]) out.push({ ...ringPiece(P.map(([x, z]) => [X(x), z] as OP), 14, y0, y1, 'leaf', sp.leaf) });
    } else if (d.k === 'p') {
      const P = shapeOfQ(d.sh, a + qv(d.x[0], SW), z0 + qv(d.z[0], SH), a + qv(d.x[1], SW), z0 + qv(d.z[1], SH));
      for (const [y0, y1] of [[sy0 - 0.6, sy0], [sy1, sy1 + 0.6]]) out.push({ ...ringPiece(P.map(([x, z]) => [X(x), z] as OP), 4, y0, y1, 'groove') });
    }
    poly(Rq(a, z0, b, z1), sy0, sy1, 'leaf', holes, sp.leaf);
  }
  return out;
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
const FW = 70, MW = 84, SASH = 55, BEAD = 22;
function pvc(c: OCtx, sp: WinSpec): OPiece[] {
  const out: OPiece[] = [], { hw, hh, T } = c;
  const sillH = sp.door ? 0 : sp.sill === false ? 0 : 20;
  const fd = Math.min(76, T - 4), fy0 = Math.max(2, T / 2 - fd / 2), fy1 = fy0 + fd;   // kasa derinliği (DWG 76), duvarın ortasında
  const box = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, m: OMat, col?: string) => {
    if (x1 - x0 > 0.1 && z1 - z0 > 0.1) out.push({ o: Rq(x0, z0, x1, z1), y0, y1, m, c: col });
  };
  // Denizlik (iç tarafta 20 mm taşar) / eşik.
  if (sillH) box(0, 0, hw, sillH, -22, fy0 + 10, 'sill');
  const bot = sp.door ? 0 : sillH, bfw = sp.door ? 50 : FW;
  const top = sp.arch ? hh - hw / 2 : hh, R = hw / 2;
  // Kasa.
  box(0, bot, FW, top, fy0, fy1, 'frame'); box(hw - FW, bot, hw, top, fy0, fy1, 'frame');
  box(FW, bot, hw - FW, bot + bfw, fy0, fy1, 'frame');
  if (sp.arch) {
    out.push({ o: [...arcPts(R, top, R, 0, Math.PI), ...arcPts(R, top, R - FW, Math.PI, 0)], y0: fy0, y1: fy1, m: 'frame' });
    out.push(...spandrels(hw, hh, top, T));
    box(FW, top - MW / 2, hw - FW, top + MW / 2, fy0, fy1, 'frame');   // kemer altı kayıt
    const ri = R - FW, gm = 26;
    const arcIn: OP[] = [...arcPts(R, top + MW / 2, ri, 0, Math.PI, 28)];
    const blind = sp.lay === 'P';   // kör panel: kemer de dolu
    out.push(blind ? { o: arcIn, y0: fy0 + 10, y1: fy1 - 10, m: 'panel', c: sp.panel } : { o: arcIn, y0: fy0 + gm, y1: fy0 + gm + 24, m: 'glass' });
    out.push({ o: offsetPoly(arcIn, 0), h: [offsetPoly(arcIn, -BEAD)], y0: fy0 - 4, y1: fy0 + gm, m: 'frame' });
    if (sp.arch === 'fan') {
      for (const a of [Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4]) {
        const p: OP = [R + Math.cos(a) * ri * 0.36, top + MW / 2 + Math.sin(a) * ri * 0.36], q: OP = [R + Math.cos(a) * ri, top + MW / 2 + Math.sin(a) * ri];
        out.push({ o: segPoly(p, q, 22), y0: fy0 - 6, y1: fy0 + gm, m: 'frame' });
      }
      out.push({ o: [...arcPts(R, top + MW / 2, ri * 0.36 + 11, 0, Math.PI, 16), ...arcPts(R, top + MW / 2, ri * 0.36 - 11, Math.PI, 0, 16)], y0: fy0 - 6, y1: fy0 + gm, m: 'frame' });
    } else if (sp.arch === 'split') out.push({ o: Rq(R - 11, top + MW / 2, R + 11, top + ri), y0: fy0 - 6, y1: fy0 + gm, m: 'frame' });
  } else box(FW, top - FW, hw - FW, top, fy0, fy1, 'frame');
  const x0 = FW, x1 = hw - FW, z0 = bot + bfw, z1 = sp.arch ? top - MW / 2 : top - FW;
  // Yerleşim.
  const cell = (cl: WCell, a: number, b: number, za: number, zb: number) => {
    const t = cl.t, gm = 26, gy0 = fy0 + gm, gy1 = gy0 + 24;
    if (t === 'O') return;
    const grid = (ga: number, gb: number, gza: number, gzb: number, y0: number, y1: number) => {
      if (!cl.g) return;
      const [gc, gr] = cl.g;
      for (let i = 1; i < gc; i++) { const x = ga + ((gb - ga) * i) / gc; box(x - 11, gza, x + 11, gzb, y0, y1, 'frame'); }
      for (let i = 1; i < gr; i++) { const z = gza + ((gzb - gza) * i) / gr; box(ga, z - 11, gb, z + 11, y0, y1, 'frame'); }
    };
    if (t === 'P' || t === 'V') {
      box(a, za, b, zb, fy0 + 10, fy1 - 10, t === 'P' ? 'panel' : 'slat', sp.panel);
      if (t === 'V') for (let z = za + 40; z < zb - 20; z += 60) box(a + 6, z - 10, b - 6, z + 10, fy0 - 6, fy0 + 20, 'slat');
      return;
    }
    if (t === 'F') {   // sabit: cam kasaya, çıta ile
      box(a, za, b, zb, gy0, gy1, 'glass');
      for (const [y0, y1] of [[fy0 - 4, gy0]]) {
        box(a, za, a + BEAD, zb, y0, y1, 'frame'); box(b - BEAD, za, b, zb, y0, y1, 'frame');
        box(a + BEAD, za, b - BEAD, za + BEAD, y0, y1, 'frame'); box(a + BEAD, zb - BEAD, b - BEAD, zb, y0, y1, 'frame');
      }
      grid(a + BEAD, b - BEAD, za + BEAD, zb - BEAD, fy0 - 8, gy1 + 6);
      return;
    }
    // Açılır kanat: kasa iç kenarını 12 mm bindirir, kanat yüzü SASH.
    const sa = a - 12, sb = b + 12, sza = za - 12, szb = zb + 12, sy0 = fy0 - 6, sy1 = fy0 + 56;
    box(sa, sza, sa + SASH, szb, sy0, sy1, 'frame'); box(sb - SASH, sza, sb, szb, sy0, sy1, 'frame');
    box(sa + SASH, sza, sb - SASH, sza + SASH, sy0, sy1, 'frame'); box(sa + SASH, szb - SASH, sb - SASH, szb, sy0, sy1, 'frame');
    box(sa + SASH, sza + SASH, sb - SASH, szb - SASH, gy0, gy1, 'glass');
    grid(sa + SASH, sb - SASH, sza + SASH, szb - SASH, sy0 - 2, gy1 + 6);
    const hz = t === 'D' ? Math.min(1050 - (c.hh > 1800 ? 0 : 0), szb - 200) : (sza + szb) / 2;
    if (t === 'L' || t === 'D' || t === 'R') {
      const lockR = t !== 'R';
      winHandle(out, lockR ? sb - SASH / 2 : sa + SASH / 2, Math.max(sza + 150, Math.min(hz, szb - 150)), sy0);
      const hx = lockR ? sa - 2 : sb + 2;
      for (const z of [sza + 140, szb - 140]) hingeBox(out, hx, z, fy0 - 2);
      if (t === 'D') {   // balkon kapısı: dışta da kol (aynı ölçü, dış yüzde)
        const tmp: OPiece[] = [];
        winHandle(tmp, lockR ? sb - SASH / 2 : sa + SASH / 2, hz, sy0);
        out.push(...tmp.map(p => ({ ...p, y0: sy0 + fd + 20 - (p.y1 - sy0), y1: sy0 + fd + 20 - (p.y0 - sy0) })));
      }
    } else if (t === 'T') {
      winHandle(out, (sa + sb) / 2 - 40, szb - SASH / 2, sy0, 'side');
      for (const x of [sa + 140, sb - 140]) out.push({ o: Rq(x - 50, sza - 7, x + 50, sza + 7), y0: fy0 - 16, y1: fy0 - 2, m: 'chrome' });
    }
  };
  const lay = (n: WNode, a: number, b: number, za: number, zb: number) => {
    if (n.d === 's') {   // sürme: kanatlar iki rayda, 60 mm bindirmeli
      const k = n.c.length, ov = 60, wv = (b - a + ov * (k - 1)) / k, sy = [fy0 + 4, fy0 + fd / 2 + 2];
      n.c.forEach((it, i) => {
        const sa = a + i * (wv - ov), sb = sa + wv, y0 = sy[i % 2], y1 = y0 + Math.min(34, fd / 2 - 6), cl = it as WCell;
        box(sa, za, sa + 60, zb, y0, y1, 'frame'); box(sb - 60, za, sb, zb, y0, y1, 'frame');
        box(sa + 60, za, sb - 60, za + 60, y0, y1, 'frame'); box(sa + 60, zb - 60, sb - 60, zb, y0, y1, 'frame');
        box(sa + 60, za + 60, sb - 60, zb - 60, y0 + 6, y1 - 6, 'glass');
        if (cl.g) {
          const [gc, gr] = cl.g;
          for (let j = 1; j < gc; j++) { const x = sa + 60 + ((wv - 120) * j) / gc; box(x - 11, za + 60, x + 11, zb - 60, y0 - 2, y1 + 2, 'frame'); }
          for (let j = 1; j < gr; j++) { const z = za + 60 + ((zb - za - 120) * j) / gr; box(sa + 60, z - 11, sb - 60, z + 11, y0 - 2, y1 + 2, 'frame'); }
        }
        // Çekme kolu: kanadın dış (bindirmesiz) kenarında.
        const hx = i === 0 ? sa + 30 : i === k - 1 ? sb - 30 : sb - 30, hz = sp.door ? Math.min(1050 - z0 + za, (za + zb) / 2) : (za + zb) / 2;
        box(hx - 10, hz - 70, hx + 10, hz + 70, Math.min(y0, fy0) - 22, Math.min(y0, fy0) - 4, 'chrome');
      });
      return;
    }
    const sizes = n.c.map(x => x.s);
    if (n.d === 'h') {
      const ws = split(b - a, sizes, MW);
      let x = a;
      n.c.forEach((it, i) => {
        if (i) { box(x, za, x + MW, zb, fy0, fy1, 'frame'); x += MW; }
        if ('d' in it) lay(it, x, x + ws[i], za, zb); else cell(it, x, x + ws[i], za, zb);
        x += ws[i];
      });
    } else {
      // v: yukarıdan aşağı yazılır (üstteki ilk).
      const hs = split(zb - za, sizes, MW);
      let z = zb;
      n.c.forEach((it, i) => {
        if (i) { box(a, z - MW, b, z, fy0, fy1, 'frame'); z -= MW; }
        if ('d' in it) lay(it, a, b, z - hs[i], z); else cell(it, a, b, z - hs[i], z);
        z -= hs[i];
      });
    }
  };
  lay(parseLay(sp.lay), x0, x1, z0, z1);
  return out.map(p => (p.m === 'frame' ? { ...p, m: 'pvc' } : p));   // doğrama plastik: PVC katmanı / malzemesi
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
const OPEN_LAYERS: { k: OLayer; name: string; color: string }[] = [
  { k: 'glass', name: 'Glass', color: '#7fb3d5' }, { k: 'pvc', name: 'Plastic', color: '#c9c4bb' }, { k: 'door', name: 'Door', color: '#b08a5f' },
  { k: 'hw', name: 'Metal', color: '#55595e' }, { k: 'sill', name: 'Sill', color: '#d9cdb8' },
];
const layerOfMat = (m: OMat): OLayer | 'wall' =>
  m === 'glass' ? 'glass' : m === 'pvc' || m === 'slat' || m === 'panel' ? 'pvc' : m === 'metal' || m === 'chrome' || m === 'dark' ? 'hw'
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
  if (md.id.startsWith('01')) return [[F01.kj, hw - F01.kj]];
  if (md.group === 'Balcony & sliding' || md.id === '02D5C') return [[FW - 12, hw - FW + 12]];
  if (md.id === '02PVC3') { const mid = hw / 2; return [[F02.kj, mid - 2], [hw - F02.kj, mid + 2]]; }
  const side = md.id === '02D92' || md.id === '02D92C' ? 320 : md.id === '02D93' || md.id === '02D93C' ? 360 : 0;
  const sw = side ? Math.min(side, hw * 0.4) + F02.kj : 0;
  return [[F02.kj, hw - F02.kj - sw]];
}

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
  // Uzun pencere duvara sığmıyorsa alt kot sığacak kadar iner (onay kartında görünür, değiştirilebilir).
  if (o.kind === 'window' && !mv) {
    const room = Math.min(topAtU(w, fr.u - fr.hw / 2, fr.L), topAtU(w, fr.u + fr.hw / 2, fr.L)) - 20 - fr.hh;
    if (o.sill > room) o.sill = Math.max(0, Math.floor(room / 10) * 10);
  }
  const ok = openFits(s, { ...fr, o });
  if (mv) { if (ok) set({ opens: s.opens.map(x => (x.id === mv.id ? o : x)) }); return; }
  set({ oghost: { o, ok, from } });
}
/** Tıklama: yer uygunsa aday donar ve onay kartı açılır (kapı: içeri / dışarı + menteşe, pencere: alttan yükseklik). */
function placeOpen() {
  const s = get();
  if (!isOpenTool(s.tool) || !s.oghost?.ok) return;
  if (s.opend) { confirmOpen(); return; }
  set({ opend: true });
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
    opens: [...s.opens, o], oghost: null, opend: false, otyped: '', oflip: false,
    ocfg: { ...s.ocfg, [o.kind]: { ...s.ocfg[o.kind], swing: o.swing, hand: o.hand, sill: o.sill } },
  });
  refreshCursor();
}
function cancelOpenPending() { set({ opend: false }); refreshCursor(); }
/** Onay kartındaki seçimler adayı canlı değiştirir. */
function setPending(p: Partial<SpaceOpening>) { const g = get().oghost; if (g) set({ oghost: { ...g, o: { ...g.o, ...p } } }); }
/** Yeni kapı / pencere ayarı (model seçilince DWG ölçüleri gelir). */
function setOpenCfg(kind: OpenKind, p: Partial<OCfg>) {
  const s = get(), cur = s.ocfg[kind], md = p.model && p.model !== cur.model ? openModel(p.model) : null;
  const next = { ...cur, ...p, ...(md ? { w: md.W, h: md.H } : {}) };
  set({ ocfg: { ...s.ocfg, [kind]: next }, ...(s.oghost && s.oghost.o.kind === kind ? { oghost: { ...s.oghost, o: { ...s.oghost.o, ...next } } } : {}) });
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
/** Mekân aracını başlatır (duvar / kolon / kiriş): çizim komutu ve taşımalar biter, görünüş plana (üstten) döner. */
export function startSpaceTool(t: Tool) {
  if (commandActive()) cancelCommand();
  if (get().move) cancelMove();
  if (get().grab) cancelGrab();
  if (get().tool) exitSpaceTool();
  (document.activeElement as HTMLElement | null)?.blur?.();
  set({ tool: t, sel: null, hover: null, dyn: DYN0, cursor: null, chain: null, ghost: null, bghost: null, sghost: null, styped: '', sflip: false,
    oghost: null, opend: false, otyped: '', oflip: false });
  if (t !== 'split' && !isOpenTool(t)) ensureLayers(t !== 'wall');
  // Plan görünüşü: üstten (ekranın yukarısı = dünya −Z), ortografik — Scene.CameraController geçişi yumuşak yapar.
  // Kapı / pencere perspektifte de yerleşir / kayar (imleç duvar yüzünden okunur) — plana zorlanmaz.
  if (!isOpenTool(t)) (window as unknown as { __snapView?: (d: THREE.Vector3, u: THREE.Vector3) => void }).__snapView?.(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1));
}
export const startWallTool = () => startSpaceTool('wall');
export function exitSpaceTool() {
  finishChain();
  set({ tool: null, cursor: null, dyn: DYN0, ghost: null, bghost: null, sghost: null, styped: '', sflip: false, oghost: null, opend: false, otyped: '', oflip: false });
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
  if (jn && !next.ids.includes(jn.node) && mergeEnds(nodes, marked, jn.node, id)) { set({ nodes, walls: marked, chain: null, dyn: DYN0 }); return; }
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
/** Bölücüyü kaldırır: iki parça tek duvar olur (uç kotları korunur, aradaki kırılma düzleşir). */
function removeDivider(id: string) {
  const s = get(), dv = dividerOf(s, id);
  if (!dv) return;
  const [w1, w2] = dv, e1 = w1.a === id ? 'b' : 'a', e2 = w2.a === id ? 'b' : 'a';
  pushUndo();
  // w1 yönünü korur: öteki ucu yerinde, bölücüdeki ucu w2'nin uzak ucuna gider.
  const merged = normH({ ...w1, ...(e1 === 'a' ? { b: w2[e2], ha: endH(w1, 'a'), hb: endH(w2, e2) } : { a: w2[e2], ha: endH(w2, e2), hb: endH(w1, 'b') }) });
  const walls = s.walls.filter(w => w.id !== w2.id).map(w => (w.id === w1.id ? merged : w));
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
}
export function patchBeam(id: string, p: Partial<Omit<SpaceBeam, 'id'>>) {
  const s = get();
  if (!s.beams.some(b => b.id === id)) return;
  pushUndo();
  set({ beams: s.beams.map(b => (b.id === id ? { ...b, ...p } : b)) });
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
  | { kind: 'open'; id: string },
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
  else if (g.kind === 'col') { const c = s.cols.find(x => x.id === g.id); if (c) set({ grab: { kind: 'col', id: c.id, orig: c, drag: false }, hover: null, dyn: DYN0, cursor: null }); }
  else if (g.kind === 'beam') { const b = s.beams.find(x => x.id === g.id); if (b) set({ grab: { kind: 'beam', id: b.id, end: g.end, orig: b, drag: false }, hover: null, dyn: DYN0, cursor: null }); }
  else { const b = s.beams.find(x => x.id === g.id); if (b) set({ grab: { kind: 'beamMove', id: b.id, orig: b, drag: false }, hover: null, dyn: DYN0, cursor: null }); }
  if (!get().grab) set({ undo: get().undo.slice(0, -1) });
}
export function commitGrab() {
  grabDown = null;
  const g0 = get().grab;
  if (g0?.kind === 'open' && get().opens.find(o => o.id === g0.id) === g0.orig) set(st => ({ undo: st.undo.slice(0, -1) }));
  set({ grab: null, ghost: null, bghost: null, cursor: null, dyn: DYN0 });
}
export function cancelGrab() {
  const s = get(), g = s.grab;
  if (!g) return;
  grabDown = null;
  if (g.kind === 'wall') { set({ ...g.orig, grab: null, cursor: null, dyn: DYN0, undo: s.undo.slice(0, -1) }); return; }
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

// ── Yakalama + imleç ──
function findSnap(raw: P2, tol: number, base: P2 | null, exW: Set<string>, exN: Set<string>, g: Graph, extra: P2[], pts: Snap[] = []): Snap | null {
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
  if (!s.tool && !s.move && !s.grab) return;
  const bg = s.grab?.kind === 'beam' ? s.grab : null;
  const base = s.move ? s.move.anchor : bg ? (bg.end === 'a' ? bg.orig.b : bg.orig.a) : s.chain ? s.chain.pts[s.chain.pts.length - 1] : null;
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
  const snap = join ?? (locked ? null : findSnap(raw, tol, base, exW, exN, { nodes: s.nodes, walls: s.walls }, s.chain ? s.chain.pts : [], pts));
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
  if (s.grab) { cancelGrab(); return; }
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
  if (!s.tool && !s.move && !s.grab) {
    if (inField || e.altKey) return;
    const open = useDraft.getState().spaceOpen;
    if (s.sel && k === 'Delete') { eat(); deleteItem(s.sel); return; }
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
    if (l === 'z') { eat(); if (s.move) cancelMove(); else if (s.grab) cancelGrab(); else spaceUndo(); }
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
  if (s.grab?.kind === 'open') {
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
      keys: [gk('R', 'turn 90°'), gk('Shift', 'free'), gk('F3', 'snap'), gk('Esc', 'exit')] }
    : s.grab?.kind === 'beamMove' ? { label: 'Beam', type: null, steps: ['Grip', 'Place'], step: 1, text: 'Move the beam — it spans between the supports under the cursor',
      keys: [gk('Click', 'place'), gk('Shift', 'free'), gk('Esc', 'cancel')] }
    : s.tool === 'beam' ? { label: 'Beam', type: null, steps: ['Place'], step: 0,
      text: 'Point between two walls / columns — the beam finds its length; click to place',
      keys: [gk('R', 'other direction'), gk('Shift', 'free'), gk('F3', 'snap'), gk('Esc', 'exit')] }
    : s.grab?.kind === 'open' ? { label: s.grab.orig.kind === 'door' ? 'Door' : 'Window', type: null, steps: ['Grip', 'Place'], step: 1,
      text: 'Move it along the wall — or onto another wall. Click to place', keys: [gk('Click', 'place'), gk('Shift', '1 mm'), gk('Esc', 'cancel')] }
    : isOpenTool(s.tool) ? { label: s.tool === 'door' ? 'Door' : 'Window', type: null, steps: ['Wall', 'Confirm'], step: s.opend ? 1 : 0,
      text: s.opend ? (s.tool === 'door' ? 'Opens inward or outward? Then Place' : 'Height from the floor? Then Place')
        : `Point at a wall — click to put the ${s.tool} there, or type the side distance`,
      keys: s.opend ? [gk('Enter', 'place'), ...(s.tool === 'door' ? [gk('I / O', 'in / out'), gk('L / R', 'hinge')] : []), gk('Esc', 'back')]
        : [gk('Tab', 'measure from other end'), gk('Enter', 'place'), gk('Shift', '1 mm'), gk('Esc', 'exit')] }
    : s.tool === 'split' ? { label: 'Split', type: null, steps: ['Point', 'Split'], step: 0,
      text: 'Click a wall to split it — or type the distance, Enter. Click a ↕ height to slope the wall',
      keys: [gk('Tab', 'measure from other end'), gk('Enter', 'split'), gk('Shift', '1 mm'), gk('Esc', 'exit')] }
    : s.move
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
useSpace.subscribe((a, b) => {
  if (a.tool !== b.tool || a.move !== b.move || !a.grab !== !b.grab || a.chain?.pts.length !== b.chain?.pts.length || a.opend !== b.opend) syncGuide();
});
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
type Mats = {
  wall: Record<WallLook, THREE.MeshStandardMaterial>; hatch: Record<WallLook, THREE.ShaderMaterial>; floor: THREE.MeshPhysicalMaterial; swatch: { wall: string; floor: string };
  /** Kolon / kiriş: duvarla AYNI sıva (birleşik kütle), yalnız derinlikte biraz daha geride → duvarla aynı düzlemde bindiği yerde duvar kazanır
   *  (iki yüz titreşmez). colHatch: plandaki kolon kesiti. */
  col: Record<WallLook, THREE.MeshStandardMaterial>; colHatch: Record<WallLook, THREE.ShaderMaterial>; beamHatch: Record<WallLook, THREE.ShaderMaterial>;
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
    useSpace.setState(st => ({ show: { ...st.show } }));   // panelin örnek görselleri yenilensin
  };
  setTimeout(() => void upgrade(), 50);
  const wallBase = wall(0), wallHover = wall(0.12), wallSel = wall(0.3);
  // Realtime render: üzerine gelme / seçim görünümleri izde temel duvar malzemesiyle çizilir (vurgu değişince sahne yeniden kurulmaz).
  // Render eşi: aynı dokular, kabartma çok hafif — güneş yalayınca iri pütür değil boyalı sıva görünsün; ortam ışığını render sahnesinden alır.
  const wallRt = wall(0); wallRt.normalScale.setScalar(0.16); wallRt.envMapIntensity = 1;
  wallBase.userData.rtBase = wallRt; wallHover.userData.rtBase = wallBase; wallSel.userData.rtBase = wallBase;
  const colBase = wall(0, 1, 3), colHover = wall(0.12, 1, 3), colSel = wall(0.3, 1, 3);
  colBase.userData.rtBase = wallRt; colHover.userData.rtBase = wallRt; colSel.userData.rtBase = wallRt;
  MATS = {
    col: { base: colBase, hover: colHover, sel: colSel, temp: wall(0.12, 0.62, 3) },
    colHatch: { base: hatchMat('#57534e', '#e4dfd7', 'col'), hover: hatchMat('#c2410c', '#f6e6d8', 'col'), sel: hatchMat('#ea580c', '#fbd5b8', 'col'), temp: hatchMat('#ea580c', '#fff1e4', 'col') },
    beamHatch: { base: hatchMat('#8f857b', '#eee8df', 'beam'), hover: hatchMat('#c2410c', '#f8ebdf', 'beam'), sel: hatchMat('#ea580c', '#fcdcc4', 'beam'), temp: hatchMat('#ea580c', '#fff3e8', 'beam') },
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
/** z0: katının taban kotu (kiriş), H: gölgelenmenin ölçüldüğü tavan kotu (kirişte üst kotu) — duvar, kolon ve kiriş aynı kotta aynı tonu
 *  alır, bindikleri / yaslandıkları yerde ton farkı (dikiş) görünmez. kind: plan görünüşünde tarama (duvar / kolon kesiti; kiriş planda kesikli). */
type WallProps = { id: string; poly: P2[]; pk: string; h: number; look: WallLook; top: boolean; z0?: number; H?: number; kind?: MassKind;
  /** Eğimli duvar: kontur köşelerinin üst kotları. */ vz?: number[];
  /** false: vurgu konturu çizilmez (boşluklu duvarın dilimi — vurgu dilimlerin birleşik konturundan çizilir). */ ring?: boolean };
/** Duvar katısı + yükseklik boyunca hafif gölgelenme (dipte zemine değen koyuluk, yukarı doğru açılır) — düz beyaz blok gibi durmasın. */
function wallGeometry(poly: P2[], h: number, z0 = 0, H = h + z0, vz?: number[]) {
  const g = new THREE.ExtrudeGeometry(shapeOf(poly), { depth: h, bevelEnabled: false, curveSegments: 1 });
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
const WallMesh: React.FC<WallProps> = React.memo(({ id, poly, pk, h, look, top, z0 = 0, H, kind = 'wall', vz, ring: ringOn = true }) => {
  const vk = vz ? vz.join(',') : '';
  const geo = useMemo(() => wallGeometry(poly, h, z0, H, vz), [pk, h, z0, H, vk]);   // eslint-disable-line react-hooks/exhaustive-deps
  const flat = useMemo(() => (top ? new THREE.ShapeGeometry(shapeOf(poly)) : null), [pk, top]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Seçili / üzerine gelinen duvarın konturu (katının kenarları): seçili = kalın turuncu + arkada kalan kenarlar soluk (duvar başka bir
  // şeyin arkasında kalsa da seçili olduğu anlaşılır); üzerine gelinen = ince açık turuncu.
  const ring = (look === 'sel' || look === 'hover') && ringOn;
  const edges = useMemo(() => {
    if (!ring) return null;
    const e = new THREE.EdgesGeometry(geo, 25), a = e.getAttribute('position'), out: [number, number, number][] = [];
    for (let i = 0; i < a.count; i++) out.push([a.getX(i), a.getY(i), a.getZ(i)]);
    e.dispose();
    return out;
  }, [geo, ring]);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => flat?.dispose(), [flat]);
  const m = spaceMats(), wallish = kind === 'wall';
  // Planda kiriş katısı yerine taranmış iz (kesikli dış hattıyla) — duvar / kolon taramasının üstünde, hangisinin üstünden geçerse geçsin görünür.
  if (top && kind === 'beam') return flat ? (
    <group rotation-x={-Math.PI / 2}>
      <mesh geometry={flat} position-z={z0 + h + 1.2} material={m.beamHatch[look]} userData={{ spaceWall: id }} renderOrder={3} />
    </group>
  ) : null;
  return (
    // Plan (x, y) → dünya (x, z = −y); katı yerel +Z'ye (yukarı) çekilir.
    <group rotation-x={-Math.PI / 2}>
      <mesh geometry={geo} position-z={z0} material={(wallish ? m.wall : m.col)[look]} receiveShadow userData={{ spaceWall: id }} renderOrder={look === 'temp' ? 3 : 0} />
      {flat && <mesh geometry={flat} position-z={z0 + h + 1} material={(wallish ? m.hatch : m.colHatch)[look]} userData={{ spaceWall: id }} renderOrder={2} />}
      {edges && !top && (
        <group position-z={z0}>
          <Line points={edges} segments color={COL.accent} lineWidth={look === 'sel' ? 2.6 : 1.5} renderOrder={6} transparent opacity={look === 'sel' ? 1 : 0.7} />
          {look === 'sel' && <Line points={edges} segments color={COL.accent} lineWidth={1.2} depthTest={false} renderOrder={7} transparent opacity={0.3}
            dashed dashSize={60} gapSize={45} />}
        </group>
      )}
    </group>
  );
}, (a, b) => a.pk === b.pk && a.h === b.h && a.look === b.look && a.top === b.top && a.id === b.id && a.z0 === b.z0 && a.H === b.H && a.kind === b.kind
  && (a.vz ? a.vz.join(',') : '') === (b.vz ? b.vz.join(',') : '') && a.ring === b.ring);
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
const DimLabel: React.FC<{ at: THREE.Vector3; text: string; tone: 'ink' | 'accent'; onCommit?: (v: number) => void; title?: string; zero?: boolean;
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
  const cursor = useSpace(s => s.cursor), dyn = useSpace(s => s.dyn), move = useSpace(s => !!s.move), started = useSpace(s => !!s.chain);
  const corner = useSpace(s => s.cfg.angle === 'corner'), beam = useSpace(s => s.tool === 'beam' || s.grab?.kind === 'beam');
  if (!cursor) return null;
  const base = cursor.base, text = move ? 'Node' : beam ? (base ? 'Beam end' : 'Beam start') : started ? 'Next point' : 'Start point';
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

// ── Kapı / pencere sahnesi ──
const OMATS = new Map<string, THREE.MeshStandardMaterial>();
/** Mekânın yansıma ortamı (SpaceLayer kurar): kapı / pencere malzemeleri de onunla gölgelenir — düz beyaz "kireç" görünmesin. */
let OENV: THREE.Texture | null = null;
function setOpenEnv(env: THREE.Texture) {
  OENV = env;
  for (const x of OMATS.values()) if (x.envMap !== env) { x.envMap = env; x.needsUpdate = true; }
}
/** Kapı / pencere malzemeleri (kanat / panel rengi modele göre). Tonlar bilerek ayrık: kasa / pervaz, kanat, PVC, çıta / oluk birbirinden
 *  ve duvardan ayrılsın. Kemer köşesi dolgusu duvar malzemesini kullanır. */
function openMat(m: OMat, col?: string): THREE.Material {
  if (m === 'wall') return spaceMats().wall.base;
  const key = m + (col ?? '');
  const hit = OMATS.get(key);
  if (hit) return hit;
  // Yüzler derinlikte hafif geri itilir (duvar malzemesi gibi): kontur çizgileri yüzle aynı derinlikte kavga edip kaybolmasın.
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide, envMap: OENV, envMapIntensity: 0.9, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...p });
  const x = m === 'glass' ? std({ color: '#a9c6d8', roughness: 0.03, metalness: 0.2, transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 1.6 })
    : m === 'metal' ? std({ color: '#1b1b1d', roughness: 0.3, metalness: 0.7 })
    : m === 'chrome' ? std({ color: '#c9ccd1', roughness: 0.2, metalness: 0.9 })
    : m === 'gold' ? std({ color: '#b48f45', roughness: 0.3, metalness: 0.85 })
    : m === 'sill' ? std({ color: '#ddd3c2', roughness: 0.28 })
    : m === 'groove' ? std({ color: '#9f978b', roughness: 0.85 })
    : m === 'dark' ? std({ color: '#3f464b', roughness: 0.4, metalness: 0.3 })
    : m === 'slat' ? std({ color: '#a9aeb3', roughness: 0.5, metalness: 0.2 })
    : m === 'panel' ? std({ color: col ?? '#e9e2d3', roughness: 0.6 })
    : m === 'pvc' ? std({ color: '#fbfbf9', roughness: 0.32 })
    : m === 'leaf' ? std({ color: col ?? '#ece7de', roughness: 0.55 })
    : std({ color: col ?? '#f4f1eb', roughness: 0.45 });
  OMATS.set(key, x);
  return x;
}
/** Parçalar → malzeme başına tek geometri (x-z dış hattı y boyunca çekilir). */
function openGeometry(ps: OPiece[]): { mat: THREE.Material; geo: THREE.BufferGeometry; lay: OLayer | 'wall' }[] {
  const by = new Map<string, { m: OMat; c?: string; gs: THREE.BufferGeometry[] }>();
  for (const p of ps) {
    if (p.y1 - p.y0 < 0.05 || p.o.length < 3) continue;
    const sh = new THREE.Shape(p.o.map(([x, z]) => new THREE.Vector2(x, z)));
    for (const h of p.h ?? []) sh.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, z))));
    const g = new THREE.ExtrudeGeometry(sh, { depth: p.y1 - p.y0, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0, p.y0);
    const c = p.m === 'leaf' || p.m === 'panel' || p.m === 'frame' ? p.c : undefined, k = p.m + (c ?? '');
    const e = by.get(k) ?? { m: p.m, c, gs: [] };
    e.gs.push(g); by.set(k, e);
  }
  return [...by.values()].map(({ m, c, gs }) => {
    const geo = (gs.length > 1 ? mergeGeometries(gs, false) : gs[0]) ?? gs[0];
    if (geo !== gs[0] || gs.length > 1) for (const g of gs) if (g !== geo) g.dispose();
    if (m === 'wall') {   // duvar malzemesi köşe rengi ister (yükseklik gölgelemesi)
      const n = geo.getAttribute('position').count;
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.96), 3));
    }
    return { mat: openMat(m, c), geo, lay: layerOfMat(m) };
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
  const { md, hw, hh, T } = f, sw = f.o.swing, hand = f.o.hand;
  const parts = useMemo(() => openGeometry(md.build({ hw, hh, T, swing: sw, hand })), [md, hw, hh, T, sw, hand]);
  useEffect(() => () => parts.forEach(p => p.geo.dispose()), [parts]);
  const { p, q, s, M } = openPose(f), mk = M.elements.map(x => x.toFixed(2)).join(',');
  // Kontur (Goker, 18 Aralık 2026 — "kapının şekli şemali belli olmuyor, kireç gibi"): her parçanın kenarları belirgin koyu çizgi →
  // kasa, pervaz, kanat, panel çıtası, oluk, cam çıtası, kol seçilir. Duvar dolgusu hariç; cam kenarı daha soluk. Katmana göre süzülür.
  const shown = parts.filter(x => x.lay === 'wall' || show[x.lay]);
  const edges = useMemo(() => {
    const solid: [number, number, number][] = [], glass: [number, number, number][] = [];
    for (const x of parts) {
      if (x.lay === 'wall' || !show[x.lay]) continue;
      const e = new THREE.EdgesGeometry(x.geo, 24), a = e.getAttribute('position'), out = x.lay === 'glass' ? glass : solid;
      for (let i = 0; i < a.count; i++) out.push([a.getX(i), a.getY(i), a.getZ(i)]);
      e.dispose();
    }
    return { solid: toWorld(solid, M), glass: toWorld(glass, M) };
  }, [parts, show, mk]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Seçili / üzerine gelinen / yeri uygun değil: modelin dış kutusu çizilir.
  const ring = look === 'sel' || look === 'hover' || bad;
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
      <group position={p} quaternion={q} scale={s}>
        {shown.map((x, i) => <mesh key={i} geometry={x.geo} material={x.mat} userData={{ spaceWall: f.o.id }} renderOrder={x.mat.transparent ? 2 : 0} />)}
      </group>
      {edges.solid.length > 0 && <Line points={edges.solid} segments color="#4a443d" lineWidth={1.05} transparent opacity={0.82} renderOrder={4} />}
      {edges.glass.length > 0 && <Line points={edges.glass} segments color="#5d7f95" lineWidth={0.8} transparent opacity={0.5} renderOrder={4} />}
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
/** Onay kartı: kapı → içeri / dışarı + menteşe; pencere → alttan yükseklik. Sonra "Place". */
const OpenConfirm: React.FC<{ o: SpaceOpening; md: OModel }> = ({ o, md }) => {
  const [sill, setSill] = useState(String(o.sill));
  useEffect(() => setSill(String(o.sill)), [o.sill]);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const seg = (on: boolean, label: string, act: () => void, icon?: React.ReactNode) => (
    <button type="button" className={`sp-oc-seg${on ? ' on' : ''}`} onClick={act}>{icon}{label}</button>
  );
  const commitSill = () => { const v = parseTyped(sill); if (v !== null && v >= 0) setPending({ sill: Math.round(v) }); };
  return (
    <div className="sp-oc" onPointerDown={stop} onPointerUp={stop} onClick={stop} onWheel={stop}>
      <div className="sp-oc-t">{o.kind === 'door' ? 'Place the door' : 'Place the window'}<span>{md.name}</span></div>
      {o.kind === 'door' && md.swing && (
        <>
          <div className="sp-oc-cap">Opens</div>
          <div className="sp-oc-row">
            {seg(o.swing === 'in', 'Inward', () => setPending({ swing: 'in' }), <svg viewBox="0 0 24 24"><path d="M3 18h7M14 18h7M10 18a9 9 0 0 1 9-9" /><path d="M10 18V9" /></svg>)}
            {seg(o.swing === 'out', 'Outward', () => setPending({ swing: 'out' }), <svg viewBox="0 0 24 24"><path d="M3 6h7M14 6h7M10 6a9 9 0 0 0 9 9" /><path d="M10 6v9" /></svg>)}
          </div>
          <div className="sp-oc-cap">Hinge side (from inside)</div>
          <div className="sp-oc-row">
            {seg(o.hand === 'l', 'Left', () => setPending({ hand: 'l' }))}
            {seg(o.hand === 'r', 'Right', () => setPending({ hand: 'r' }))}
          </div>
        </>
      )}
      {o.kind === 'door' && !md.swing && <div className="sp-oc-note">{/^0?2(PVC|D7|D9C)/.test(md.id) ? 'Sliding — nothing to choose' : 'No leaf — nothing to choose'}</div>}
      {o.kind === 'window' && (
        <>
          <div className="sp-oc-cap">Height from the floor</div>
          <label className="sp-oc-num">
            <input autoFocus value={sill} onChange={e => setSill(e.target.value)} onFocus={e => e.currentTarget.select()} onBlur={commitSill}
              onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { commitSill(); setTimeout(confirmOpen, 0); } if (e.key === 'Escape') cancelOpenPending(); }} />
            <span>mm</span>
          </label>
        </>
      )}
      <div className="sp-oc-row" style={{ marginTop: 10 }}>
        <button type="button" className="sp-oc-back" onClick={cancelOpenPending}>Back</button>
        <button type="button" className="sp-oc-go" onClick={() => { if (o.kind === 'window') commitSill(); setTimeout(confirmOpen, 0); }}>Place<kbd>Enter</kbd></button>
      </div>
    </div>
  );
};

export const SpaceLayer: React.FC = () => {
  const camera = useThree(s => s.camera), gl = useThree(s => s.gl), scene = useThree(s => s.scene), size = useThree(s => s.size);
  const controls = useThree(s => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  const nodes = useSpace(s => s.nodes), walls = useSpace(s => s.walls), tool = useSpace(s => s.tool), chain = useSpace(s => s.chain);
  const cursor = useSpace(s => s.cursor), cfg = useSpace(s => s.cfg), floor = useSpace(s => s.floor), show = useSpace(s => s.show);
  const sel = useSpace(s => s.sel), hover = useSpace(s => s.hover), move = useSpace(s => s.move);
  const cols = useSpace(s => s.cols), beams = useSpace(s => s.beams), ghost = useSpace(s => s.ghost), bghost = useSpace(s => s.bghost);
  const grab = useSpace(s => s.grab);
  const opens = useSpace(s => s.opens), oghost = useSpace(s => s.oghost), opend = useSpace(s => s.opend), otyped = useSpace(s => s.otyped);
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
  const cutIds = useMemo(() => new Set(ofr.map(f => f.w.id)), [ofr]);
  const colPolys = useMemo(() => vCols.map(colPoly), [vCols]);
  const floors = useMemo(() => (floor.on && (dg.g.walls.length || colPolys.length) ? floorsOf(dg.g, floor.over, colPolys) : []), [dg, floor, colPolys]);   // geçici duvar dahil: zemin çizerken büyür
  const wallPolys = useMemo(() => [...dg.g.walls.map(w => ol.get(w.id)?.poly).filter((p): p is P2[] => !!p), ...colPolys], [dg, ol, colPolys]);
  const any = dg.g.walls.length + cols.length + beams.length > 0;
  // Mekân ortamı (yansıma + yumuşak ışık) bir kez üretilip duvar / kolon / zemin malzemelerine bağlanır.
  useMemo(() => {
    if (!any) return;
    const env = spaceEnv(gl), m = spaceMats();
    for (const x of [...Object.values(m.wall), ...Object.values(m.col), m.floor]) if (x.envMap !== env) { x.envMap = env; x.needsUpdate = true; }
    setOpenEnv(env);
  }, [gl, any]);

  // Üstten bakış (plan) algısı + piksel başına dünya ölçüsü; tarama sıklığı ekran pikseline bağlı.
  const tmp = useMemo(() => new THREE.Vector3(), []), wppRef = useRef(1), topRef = useRef(false);
  useFrame(({ clock }) => {
    const isTop = camera.getWorldDirection(tmp).y < -0.985;
    if (isTop !== topRef.current) { topRef.current = isTop; setTop(isTop); }
    const w = worldPerPixel(camera, size.height, controls?.target ?? tmp.set(0, 0, 0));
    if (Math.abs(w - wppRef.current) / wppRef.current > 0.06) { wppRef.current = w; setWpp(w); }
    const dpr = gl.getPixelRatio();
    HATCH_U.uGap.value = 7 * dpr; HATCH_U.uW.value = 0.55 * dpr;
    if (sel) { const k = 0.26 + 0.09 * Math.sin(clock.elapsedTime * 3.2), m = spaceMats(); m.wall.sel.emissiveIntensity = k; m.col.sel.emissiveIntensity = k; }   // seçili nesne hafifçe "nefes alır"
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
    // swallow: ardından gelen click yutulur. downEaten: pointerdown yutulduysa pointerup da yutulur — yutulmadıysa (seçim)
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
    /** Kapı / pencere (araç ya da taşıma) perspektifteyken imleç DUVARDAN okunur (Goker, 18 Aralık 2026 — "perspektif kameradan da sağa sola
     *  kaydırabileyim, illa üstten kaydırmaya zorlama"): önce şu anki ev sahibi duvarın eksen düzlemi (imleç o duvarın boyunda / yüksekliğinde
     *  kaldıkça kapı onda kayar — boşluktan arkadaki duvara atlamaz), değilse imlecin altındaki duvar; planda zemin. */
    const dirTmp = new THREE.Vector3();
    const pick = (e: MouseEvent): P2 | null => {
      const s = get(), opening = isOpenTool(s.tool) || s.grab?.kind === 'open';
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
      const h0 = rc.intersectObject(grp, true).find(h => h.object.userData.spaceWall && !String(h.object.userData.spaceWall).startsWith('__'));
      if (!h0) return null;
      const occ = rc.intersectObjects(L.scene.children.filter(o => o !== grp), true).find(h => solid(h.object));
      return occ && occ.distance < h0.distance - 1 ? null : (h0.object.userData.spaceWall as string);
    };
    const anyItem = (s: SpaceState) => (s.show.wall && s.walls.length > 0) || (s.show.struct && s.cols.length + s.beams.length > 0);
    ptr = {
      move: e => {
        const s = get();
        if (s.tool || s.move || s.grab) {
          if (s.move && gripDown && !s.move.drag && Math.hypot(e.clientX - gripDown.x, e.clientY - gripDown.y) > 5) set({ move: { ...s.move, drag: true } });
          if (s.grab && grabDown && !s.grab.drag && Math.hypot(e.clientX - grabDown.x, e.clientY - grabDown.y) > 5) set({ grab: { ...s.grab, drag: true } });
          if (e.target !== el) return;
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
        if (e.target !== el || inCube(e)) return;
        const s = get();
        if (s.move || s.grab) {
          if (e.button === 2) { rightDown = { x: e.clientX, y: e.clientY }; return; }
          if (e.button !== 0) return;
          const g = pick(e);
          if (g) cursorAt(g, tol(), e.shiftKey);
          if (s.move) commitMove(); else commitGrab();
          swallow = true; downEaten = true; stop(e);
          return;
        }
        if (s.tool) {
          if (e.button === 2) { rightDown = { x: e.clientX, y: e.clientY }; return; }
          if (e.button !== 0) return;
          const g = pick(e);
          if (g) { cursorAt(g, tol(), e.shiftKey); const c = get().cursor; if (s.tool === 'column' || s.tool === 'beam' || s.tool === 'split' || isOpenTool(s.tool)) addPoint(v2(0, 0), null); else if (c) addPoint(c.p, c.snap); refreshCursor(); }
          swallow = true; downEaten = true; stop(e);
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
          if (still) { if (s.move) commitMove(); else if (s.grab) commitGrab(); else if (s.tool && s.chain) finishChain(); }
        }
        if (e.button === 0 && s.move?.drag) { commitMove(); swallow = true; }   // tutamak sürüklenip bırakıldı
        if (e.button === 0 && s.grab?.drag) { commitGrab(); swallow = true; }
        if (e.button === 0 && s.move) gripDown = null;
        if (e.button === 0 && s.grab) grabDown = null;
        if (e.button === 0 && leftDown && !s.tool && !s.move && !s.grab) {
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
  const lookOf = (id: string): WallLook => (id === dg.temp || id.startsWith('__') ? 'temp' : id === sel || id === move?.wallId || id === grab?.id ? 'sel' : id === hover ? 'hover' : 'base');
  // Plan: zemine basan kütlelerin (duvar + kolon) birleşik dış hattı — duvar–kolon, kolon–kolon arasında dikiş yok. Kiriş kesikli.
  const strokes = useMemo(() => {
    if (!top) return null;
    const by: Record<'base' | 'accent' | 'beam' | 'beamSel', [number, number, number][]> = { base: [], accent: [], beam: [], beamSel: [] };
    for (const l of planLines(atCut(vmasses.filter(m => m.kind !== 'beam')))) by[lookOf(l.id) === 'base' ? 'base' : 'accent'].push(a3(l.a, l.z + 1.5), a3(l.b, l.z + 1.5));
    for (const b of [...vBeams, ...(tempBeam ? [tempBeam] : [])]) {
      const P = beamPoly(b), k = lookOf(b.id) === 'base' ? 'beam' : 'beamSel';
      P.forEach((p, i) => by[k].push(a3(p, b.top + 2), a3(P[(i + 1) % 4], b.top + 2)));
    }
    return by;
  }, [top, vmasses, vBeams, tempBeam, sel, hover, move, grab]);   // eslint-disable-line react-hooks/exhaustive-deps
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
    return pts;
  }, [top, vmasses, ofr]);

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
  const yTop = (grab?.kind === 'beam' && grabBeam ? grabBeam.top : cfg.h) + 3, base = cursor?.base ?? null;
  const drawing = tool === 'wall' && !!cursor;
  const beamDraw = grab?.kind === 'beam' && !!cursor;
  const pointing = tool === 'wall' && !!cursor;
  const segLen = base && cursor ? dist(base, cursor.p) : 0;
  const curAng = base && cursor ? Math.atan2(cursor.p.y - base.y, cursor.p.x - base.x) : 0;
  const prevA = drawing && cfg.angle === 'corner' ? prevAngle() : null;
  const trackLen = wpp * 6000;
  const moveWalls = move ? walls.filter(w => w.a === move.nodeId || w.b === move.nodeId) : [];
  const grabCol = grab?.kind === 'col' ? cols.find(c => c.id === grab.id) ?? null : null;
  const ghostCol = tool === 'column' && ghost ? ghost.col : null;
  const guideCol = ghostCol ?? grabCol;
  const massMesh = (m: Mass, H?: number) => (
    <WallMesh key={m.id} id={m.id} poly={m.poly} pk={keyOf(m.poly)} h={m.z1 - m.z0} z0={m.z0} H={H} kind={m.kind} look={lookOf(m.id)} top={top} />
  );

  return (
    <>
      {show.floor && floors.map((f, i) => <FloorMesh key={i} poly={f} walls={wallPolys} />)}
      <group ref={group}>
        {/* Duvarlar (boşluklu olanlar dilim dilim). Planda kesit kotunun üstündeki dilim (lento) çizilmez, altındaki (pencere altı) taranmaz. */}
        {show.wall && vmasses.map((m, i) => (m.kind !== 'wall' || (top && m.z0 >= PLAN_CUT) ? null : (
          <WallMesh key={`${m.id}:${i}`} id={m.id} poly={m.poly} pk={keyOf(m.poly)} h={m.z1 - m.z0} z0={m.z0} H={dg.g.walls.find(w => w.id === m.id)?.h}
            look={lookOf(m.id)} top={top && m.z1 > PLAN_CUT} vz={m.vz?.map(v => v - m.z0)} ring={!cutIds.has(m.id)} />
        )))}
        {ofr.map(f => <OpeningMesh key={f.o.id} f={f} look={lookOf(f.o.id)} bad={f.o.id === '__oghost' && !oghost?.ok} show={show} />)}
        {masses.filter(m => m.kind !== 'wall').map(m => massMesh(m, m.kind === 'beam' ? m.z1 : undefined))}
        {tempBeam && massMesh(mass(tempBeam.id, 'beam', beamPoly(tempBeam), Math.max(0, tempBeam.top - tempBeam.d), tempBeam.top), tempBeam.top)}
        {ghostCol && massMesh(mass('__ghost', 'col', colPoly(ghostCol), 0, ghostCol.h))}
      </group>
      {outline3d && outline3d.length > 0 && <Line points={outline3d} segments color={COL.edge} lineWidth={1} renderOrder={4} transparent opacity={0.82} />}
      {!top && [sel, hover].filter((id, i, a): id is string => !!id && cutIds.has(id) && a.indexOf(id) === i).map(id => {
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
      {/* Kapı / pencere: planda açılış yayı; seçiliyken ölçüler + taşıma tutamağı; araçta adayın ölçüleri ve onay kartı. */}
      {swings.length > 0 && <Line points={swings} segments color={COL.ink} lineWidth={1} renderOrder={5} transparent opacity={0.85} />}
      {selOF && !tool && !move && (!grab || grab.id === selOF.o.id) && (
        <>
          {openDims(selOF, !grab)}
          <Grip key="go" at={w3(oAt(selOF, selOF.hw / 2, selOF.T / 2), selOF.o.sill + selOF.hh + selOF.md.ovT + 4)} live={!grab} round
            title={`Move the ${selOF.o.kind} — drag along the wall, or click then click the new place (another wall works too)`}
            onDown={e => { if (!grabbing(e)) beginGrab({ kind: 'open', id: selOF.o.id }, { x: e.clientX, y: e.clientY }); }} />
        </>
      )}
      {ghostOF && !opend && openDims(ghostOF, false, { from: oghost!.from, typed: otyped })}
      {ghostOF && opend && (
        <Html position={w3(oAt(ghostOF, ghostOF.hw / 2, -Math.max(420, 140 * wpp)), ghostOF.o.sill + ghostOF.hh / 2)} center zIndexRange={[60, 0]}>
          <OpenConfirm o={oghost!.o} md={ghostOF.md} />
        </Html>
      )}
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
        <Html position={w3(cursor.p, 0)} zIndexRange={[47, 0]} style={{ pointerEvents: 'none', transform: 'translate(20px, 18px)' }}><WallTip /></Html>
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
  .sp-page{padding:14px 14px 12px;border-bottom:1px solid #ece7df}
  .sp-ptitle{display:flex;align-items:center;gap:8px;font:600 15px ${UI_FONT};color:#1c1917;letter-spacing:0.005em}
  .sp-ptitle .yi{color:#ea580c}
  .sp-pline{margin:6px 0 0;font:400 12px/17px ${UI_FONT};color:#57534e}
  .sp-go{margin-top:12px;width:100%;height:40px;display:flex;align-items:center;justify-content:center;gap:8px;border:none;border-radius:9px;outline:none;
    background:#ea580c;color:#fff;font:600 13px ${UI_FONT};cursor:pointer;box-shadow:0 1px 2px rgba(120,40,0,0.25),0 4px 12px -4px rgba(234,88,12,0.55);
    transition:background .12s,transform .1s,box-shadow .12s}
  .sp-go:hover{background:#dc5208}
  .sp-go:active{transform:scale(0.98)}
  .sp-go.on{background:#fff7ed;color:#c2410c;box-shadow:0 0 0 1px rgba(234,88,12,0.45);justify-content:flex-start;padding:0 12px}
  .sp-go.on i{width:8px;height:8px;border-radius:50%;background:#ea580c;animation:sp-pulse 1.4s ease-in-out infinite}
  .sp-go.on span{margin-left:auto;font:500 11px ${UI_FONT};color:#9a3412;padding:3px 8px;border-radius:6px;background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,0.3)}
  .sp-go.on:hover span{background:#ea580c;color:#fff}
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
  .sp-oc{width:224px;padding:12px;border-radius:12px;background:rgba(253,252,250,0.98);box-shadow:0 0 0 1px rgba(60,50,40,0.12),0 12px 32px -10px rgba(40,30,20,0.35);
    font:400 12px ${UI_FONT};color:#292524;user-select:none}
  .sp-oc-t{display:flex;flex-direction:column;gap:1px;font:600 13.5px ${UI_FONT};color:#1c1917}
  .sp-oc-t span{font:500 11px ${UI_FONT};color:#78716c}
  .sp-oc-cap{margin:10px 0 5px;font:600 9.5px ${UI_FONT};letter-spacing:0.08em;text-transform:uppercase;color:#a8a29e}
  .sp-oc-row{display:flex;gap:6px}
  .sp-oc-seg{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;height:34px;border:none;border-radius:8px;background:#f3f0ea;cursor:pointer;
    box-shadow:0 0 0 1px #e6e1d9;font:600 12px ${UI_FONT};color:#57534e}
  .sp-oc-seg svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round}
  .sp-oc-seg:hover{box-shadow:0 0 0 1px #cfc7bc;color:#1c1917}
  .sp-oc-seg.on{background:#fff7ed;color:#c2410c;box-shadow:0 0 0 1.5px #ea580c}
  .sp-oc-note{margin-top:8px;font:400 11.5px/15px ${UI_FONT};color:#78716c}
  .sp-oc-num{display:flex;align-items:center;gap:6px;height:36px;padding:0 10px;border-radius:8px;background:#fff;box-shadow:0 0 0 1.5px #ea580c}
  .sp-oc-num input{flex:1;min-width:0;border:none;outline:none;background:transparent;font:600 15px ${MONO_FONT};color:#1c1917;text-align:right}
  .sp-oc-num span{font:500 11px ${UI_FONT};color:#a8a29e}
  .sp-oc-back{height:34px;padding:0 12px;border:none;border-radius:8px;background:transparent;color:#78716c;font:500 12px ${UI_FONT};cursor:pointer}
  .sp-oc-back:hover{background:#f3f0ea;color:#1c1917}
  .sp-oc-go{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;height:34px;border:none;border-radius:8px;background:#ea580c;color:#fff;
    font:600 13px ${UI_FONT};cursor:pointer;box-shadow:0 1px 2px rgba(120,40,0,0.25),0 4px 12px -4px rgba(234,88,12,0.55)}
  .sp-oc-go:hover{background:#dc4f08}
  .sp-oc-go kbd{font:500 10px ${MONO_FONT};padding:1px 5px;border-radius:4px;background:rgba(255,255,255,0.22)}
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
   düğmenin sayfası — büyük başlık, tek cümle ne yapılacağı, büyük başlat / durdur düğmesi, sonra birkaç alan. Çizim araçları rayda seçilince
   hemen başlar; Floor / Layers / Aids yalnız sayfa açar. Sahnede bir duvar / kolon / kiriş seçilince ray o sayfaya geçer. */
type Page = 'wall' | 'column' | 'beam' | 'split' | 'door' | 'window' | 'floor' | 'layers' | 'aids';
type RailItem = { id: Page | 'door' | 'window' | 'ledge' | 'niche'; icon: IconName; label: string; desc: string; soon?: boolean };
const SP_RAIL: { cap: string; items: RailItem[] }[] = [
  { cap: 'Draw', items: [
    { id: 'wall', icon: 'space-wall', label: 'Wall', desc: 'Draw walls — click the inside corners of the room' },
    { id: 'column', icon: 'space-column', label: 'Column', desc: 'Place columns — they sit against walls by themselves' },
    { id: 'beam', icon: 'space-beam', label: 'Beam', desc: 'Place beams — the length is found by itself' },
    { id: 'split', icon: 'space-split', label: 'Split', desc: 'Split a wall at a distance, then raise or lower its corners (sloped walls)' }] },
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
const PAGE_INFO: Record<Page, { icon: IconName; title: string; line: string; tool?: Tool; go?: string; busy?: string }> = {
  wall: { icon: 'space-wall', title: 'Wall', line: 'Click the inside corners of the room. The thickness goes outward.', tool: 'wall', go: 'Draw walls', busy: 'Drawing walls' },
  column: { icon: 'space-column', title: 'Column', line: 'Click to place. Near a wall it turns and sits against it.', tool: 'column', go: 'Place columns', busy: 'Placing columns' },
  beam: { icon: 'space-beam', title: 'Beam', line: 'Point between two walls or columns. The length is found by itself.', tool: 'beam', go: 'Place beams', busy: 'Placing beams' },
  split: { icon: 'space-split', title: 'Split & slope', line: 'Click a wall to split it. Then click a ↕ height and type — the wall slopes.', tool: 'split', go: 'Split walls', busy: 'Splitting walls' },
  door: { icon: 'space-door', title: 'Door', line: 'Pick a model, click a wall. Choose inward or outward, then Place.', tool: 'door', go: 'Place doors', busy: 'Placing doors' },
  window: { icon: 'space-window', title: 'Window', line: 'Pick a model, click a wall. Give the height from the floor, then Place.', tool: 'window', go: 'Place windows', busy: 'Placing windows' },
  floor: { icon: 'grid', title: 'Floor', line: 'Made by itself under the walls.' },
  layers: { icon: 'layers', title: 'Layers', line: 'Show or hide parts of the room.' },
  aids: { icon: 'snap', title: 'Drafting aids', line: 'Helpers while drawing.' },
};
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

/** Kayma alanı: yazılan değer kadar uygular (+ içeri, − dışarı) ve boşalır — kalıcı bir değeri yoktur. */
const MoveField: React.FC<{ cap: string; onCommit: (v: number) => void; tip?: ReturnType<TipFn> }> = ({ cap, onCommit, tip }) => {
  const [txt, setTxt] = useState('');
  const commit = () => { const v = parseTyped(txt); if (v !== null && v !== 0) onCommit(v); setTxt(''); };
  return (
    <div className="sp-field" {...tip}>
      <span className="dp-cap">{cap}</span>
      <label className="dp-num">
        <input value={txt} placeholder="0" onChange={e => setTxt(e.target.value)} onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setTxt(''); (e.target as HTMLInputElement).blur(); } }} />
        <span>mm</span>
      </label>
    </div>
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

/* SOL SEKMELER: yandan açılan panellerin dikey sekmeleri, sol kenarda ortada alt alta — açık panelin sağ kenarına yapışır, onunla kayar.
   Aynı anda tek panel açık: biri açılınca öteki kapanır. Her sekmede küçük bir simge + dik yazı; açık sekme beyaz, panele bakan kenarında
   parlayan accent çizgi. İlk açılışta sekmeler sırayla süzülerek gelir; üstüne gelince yaylanarak dışarı çıkar.
   Kenar çubuğunun yanına açılan paneller (çekmece · menteşe · kalkar · askı · iç çekmece sahnesi) açıkken sekmeler söner (o panellerin
   üstüne binmesin; yeri korunur — sahne kımıldamaz). Telefonda yuva ekranı kaplarsa sekmeler ekranın sağ kenarına yaslanır (aynada).
   İleride yeni yan panel eklemek = SIDE_TABS'a bir satır. Çekmece atölyesinde gizli (orada şerit atölyenin parçası). */
type SideKey = 'edit' | 'space' | 'sketch';
const SIDE_TAB_W = 26;
const SIDE_TABS: { key: SideKey; label: string; title: string; icon: React.ReactNode }[] = [
  { key: 'edit', label: 'Edit', title: 'Parameters, assembly and accessories',
    icon: <><path d="M2.5 4h3.2M8.8 4h4.7M2.5 8h7M12.6 8h.9M2.5 12h1.6M7.2 12h6.3" /><circle cx="7.2" cy="4" r="1.5" /><circle cx="11" cy="8" r="1.5" /><circle cx="5.6" cy="12" r="1.5" /></> },
  { key: 'space', label: 'Space', title: 'Space tools — walls, floor',
    icon: <><path d="M2.5 13.5v-11h11v11H9" /><path d="M2.5 8.2h4.2M9 13.5v-3.2" /></> },
  { key: 'sketch', label: 'Sketch', title: 'Sketch tools',
    icon: <><path d="M10.6 2.4l3 3-8.2 8.2H2.4v-3z" /><path d="M9 4l3 3" /></> },
];
const SIDE_CSS = `
  @keyframes sdTabIn{0%{opacity:0;transform:translateX(-22px) scale(.92)}60%{opacity:1}100%{opacity:1;transform:none}}
  @keyframes sdTabInR{0%{opacity:0;transform:translateX(22px) scale(.92)}60%{opacity:1}100%{opacity:1;transform:none}}
  @keyframes sdDot{0%,100%{transform:scale(.75);opacity:.55}50%{transform:scale(1);opacity:1}}
  .sd-tabs{position:absolute;top:0;width:${SIDE_TAB_W + 6}px;display:flex;flex-direction:column;justify-content:center;gap:10px;pointer-events:none;
    transition:left ${PANEL_SLIDE},opacity .25s ease}
  .sd-tabs.off{opacity:0}
  .sd-tabs.off .sd-tab{pointer-events:none}
  .sd-tab{position:relative;width:${SIDE_TAB_W}px;flex:0 1 104px;min-height:62px;padding:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:9px;
    pointer-events:auto;cursor:pointer;outline:none;border:1px solid rgba(60,50,40,0.13);border-left:none;border-radius:0 12px 12px 0;
    background:linear-gradient(180deg,rgba(255,254,251,0.95) 0%,rgba(245,242,236,0.95) 100%);backdrop-filter:blur(10px) saturate(1.3);-webkit-backdrop-filter:blur(10px) saturate(1.3);
    box-shadow:inset 0 1px 0 #fff,inset -1px 0 0 rgba(255,255,255,0.7),3px 6px 16px -8px rgba(40,30,20,0.32),1px 1px 3px rgba(40,30,20,0.07);
    animation:sdTabIn .7s cubic-bezier(0.22,1,0.36,1) backwards;
    transition:transform .5s cubic-bezier(0.34,1.56,0.64,1),box-shadow .3s ease,background .3s ease,border-color .3s ease}
  .sd-tab:nth-child(3){animation-delay:.08s}.sd-tab:nth-child(4){animation-delay:.16s}.sd-tab:nth-child(5){animation-delay:.24s}
  .sd-tab svg{width:13px;height:13px;flex-shrink:0;fill:none;stroke:currentColor;stroke-width:1.35;stroke-linecap:round;stroke-linejoin:round;color:#a39b91;
    transition:color .25s ease,transform .5s cubic-bezier(0.34,1.56,0.64,1)}
  .sd-tab span{writing-mode:vertical-rl;transform:rotate(180deg);font:620 9.5px ${UI_FONT};letter-spacing:0.24em;text-transform:uppercase;color:#6f675f;
    transition:color .25s ease}
  .sd-tab i{position:absolute;bottom:9px;width:5px;height:5px;border-radius:50%;background:${P.accent};box-shadow:0 0 0 3px rgba(234,88,12,0.16),0 0 8px rgba(249,115,22,0.6);
    animation:sdDot 1.3s ease-in-out infinite}
  .sd-tab:hover{transform:translateX(4px);box-shadow:inset 0 1px 0 #fff,inset -1px 0 0 rgba(255,255,255,0.7),6px 10px 22px -10px rgba(40,30,20,0.38),2px 2px 5px rgba(40,30,20,0.08)}
  .sd-tab:hover span,.sd-tab:hover svg{color:${P.accent}}
  .sd-tab:hover svg{transform:rotate(-8deg) scale(1.12)}
  .sd-tab:active{transform:translateX(2px) scale(.97);transition-duration:.12s}
  .sd-tab.open{background:#fffefc;border-color:rgba(234,88,12,0.26);
    box-shadow:inset 0 1px 0 #fff,4px 8px 22px -10px rgba(194,65,12,0.38),1px 1px 3px rgba(40,30,20,0.07)}
  .sd-tab.open span{color:#c2410c}
  .sd-tab.open svg{color:${P.accent}}
  .sd-tab.open::before{content:'';position:absolute;left:0;top:24px;bottom:24px;width:2.5px;border-radius:0 3px 3px 0;
    background:linear-gradient(180deg,#fdba74,#f97316 40%,#ea580c);box-shadow:0 0 10px rgba(249,115,22,0.55)}
  .sd-tab:focus-visible{box-shadow:0 0 0 2px rgba(234,88,12,0.35),3px 6px 16px -8px rgba(40,30,20,0.32)}
  @media (max-height:560px){.sd-tabs{gap:6px;padding:6px 0;box-sizing:border-box}.sd-tab svg{display:none}}
  .sd-tabs.cover .sd-tab{border-left:1px solid rgba(60,50,40,0.13);border-right:none;border-radius:12px 0 0 12px;animation-name:sdTabInR}
  .sd-tabs.cover .sd-tab:hover{transform:translateX(-4px)}
  .sd-tabs.cover .sd-tab.open::before{left:auto;right:0;border-radius:3px 0 0 3px}
`;
export const SideTabs: React.FC = () => {
  const sb = useAppStore(s => s.sidebarInset), win = useAppStore(s => !!s.drawerEdit);
  const beside = useAppStore(s => !!s.drawerFit || !!s.hingeFit || !!s.liftFit || !!s.hangerFit || !!s.bayDraft);
  const space = useDraft(s => s.spaceOpen), sketch = useDraft(s => s.panelOpen);
  const sketchCmd = useDraft(s => !!s.cmd), spaceBusy = useSpace(s => !!s.tool || !!s.move);
  const { bottom: chromeBottom, w: vw } = useChrome();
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
  const left = open === 'edit' ? sb : open === 'space' ? SPACE_W : open ? PANEL_W : 0;
  const cover = left + SIDE_TAB_W > vw;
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
    <div data-side-tabs="" className={`sd-tabs${cover ? ' cover' : ''}${beside && open === 'edit' ? ' off' : ''}`}
      style={{ left: cover ? `calc(100% - ${SIDE_TAB_W}px)` : left, bottom: chromeBottom, zIndex: 45 }}>
      <style>{SIDE_CSS}</style>
      {SIDE_TABS.map(t => {
        const on = t.key === open, busy = t.key === 'sketch' ? sketchCmd : t.key === 'space' ? spaceBusy : false;
        return (
          <button key={t.key} type="button" className={`sd-tab ${on ? 'open' : 'shut'}`} onClick={() => click(t.key)} aria-expanded={on}
            title={on ? `Close — ${t.title}` : t.title}>
            <svg viewBox="0 0 16 16" aria-hidden>{t.icon}</svg>
            <span>{t.label}</span>
            {busy && <i />}
          </button>
        );
      })}
    </div>
  );
};

/** Model önizlemesi (içeriden önden görünüş, sahnedeki modelle aynı üreticiden) — bir kez SVG veri adresi olarak üretilir. */
const OART = new Map<string, string>();
const OART_FILL: Record<OMat, string> = { frame: '#fbfaf7', pvc: '#fdfdfc', leaf: '#f5f2eb', glass: '#b7cddd', metal: '#26262a', chrome: '#9aa0a6', sill: '#ddd4c4', gold: '#a8893f',
  groove: '#b6aea2', wall: '#e2ddd4', panel: '#eee8da', dark: '#4a5258', slat: '#a3a8ad' };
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
/** Kapı / pencere sayfası: seçili olanın ayarları (yoksa yenilerin), model kartı ve model ızgarası. */
const OpenPage: React.FC<{ kind: OpenKind; tip: TipFn }> = ({ kind, tip }) => {
  const sel = useSpace(s => s.sel), opens = useSpace(s => s.opens), cfg = useSpace(s => s.ocfg[kind]), pend = useSpace(s => (s.opend ? s.oghost?.o ?? null : null));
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
      {kind === 'window' && <NumField cap="From floor" value={cur.sill} unit="mm" min={-1} onCommit={v => apply({ sill: v })} tip={tip('Height of the window bottom from the floor')} />}
    </div>
  );
  const swingFields = kind === 'door' && md.swing && (
    <div className="sp-grid" style={{ gridTemplateColumns: '1fr', marginTop: 8 }}>
      <div><span className="dp-cap">Opens</span>{seg(cur.swing, [['in', 'Inward'], ['out', 'Outward']], v => apply({ swing: v }))}</div>
      <div><span className="dp-cap">Hinge (from inside)</span>{seg(cur.hand, [['l', 'Left'], ['r', 'Right']], v => apply({ hand: v }))}</div>
    </div>
  );
  return (
    <>
      {so && (
        <Section title={`Selected ${what}`} right={<button className="dp-x" onClick={() => selectWall(null)} aria-label="Deselect" {...tip('Deselect', 'Esc')}><Icon name="close" size={18} /></button>}>
          {sizeFields}
          {swingFields}
          {kind === 'window' && <div className="sp-grid" style={{ gridTemplateColumns: '1fr', marginTop: 8 }}>
            <div><span className="dp-cap">Hinge (from inside)</span>{seg(cur.hand, [['l', 'As drawn'], ['r', 'Mirrored']], v => apply({ hand: v }))}</div></div>}
          {note && <p className="sp-note" style={{ color: '#b91c1c', marginTop: 8 }}>{note}</p>}
          <div className="sp-row" style={{ marginTop: 10 }}>
            <span className="sp-note">Drag the orange dot to move it · click a measure to type</span>
            <button className="sp-del" onClick={() => deleteItem(so.id)} {...tip(`Delete the ${what}`, 'Del')}><Icon name="delete" size={16} />Delete</button>
          </div>
        </Section>
      )}
      {!so && !pend && (
        <Section title={`New ${what}s`}>
          {sizeFields}
          {swingFields}
          {kind === 'door' && md.swing && <p className="sp-note" style={{ marginTop: 8 }}>You can still change it when you place the door.</p>}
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
export const SpacePanel: React.FC = () => {
  const open = useDraft(s => s.spaceOpen), other = useDraft(s => s.panelOpen), shown = useDraft(s => s.spaceOpen || (!s.panelOpen && s.dockLast === 'space'));
  const drawer = useAppStore(s => !!s.drawerEdit), chromeBottom = useChrome().bottom;
  const tool = useSpace(s => s.tool), cfg = useSpace(s => s.cfg), floor = useSpace(s => s.floor), show = useSpace(s => s.show), layers = useSpace(s => s.layers);
  const walls = useSpace(s => s.walls), nodes = useSpace(s => s.nodes), sel = useSpace(s => s.sel), chain = useSpace(s => !!s.chain), move = useSpace(s => !!s.move);
  const cols = useSpace(s => s.cols), beams = useSpace(s => s.beams), ccfg = useSpace(s => s.ccfg), bcfg = useSpace(s => s.bcfg);
  const grab = useSpace(s => s.grab), bghost = useSpace(s => !!s.bghost), wref = useSpace(s => s.wref);
  const splitRm = useSpace(s => !!s.sghost?.rm), splitOn = useSpace(s => !!s.sghost), styped = useSpace(s => s.styped);
  const opend = useSpace(s => s.opend), ghostOn = useSpace(s => !!s.oghost), opensAll = useSpace(s => s.opens), opensN = opensAll.length;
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
  useEffect(() => { if (selKind) setPage(selKind === 'col' ? 'column' : selKind); }, [selKind]);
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
  const info = PAGE_INFO[page], running = !!info.tool && tool === info.tool;
  const prompt = move ? 'Move the node — click to place · type a length, Tab for the angle'
    : grab?.kind === 'open' ? 'Move it along the wall — or onto another wall. Click to place'
    : grab ? (grab.kind === 'wall' ? (grab.gap0 !== null ? 'Move the wall — click to place · or type the distance to the opposite wall, Enter' : 'Move the wall — click to place · or type a distance (− outward), Enter')
      : grab.kind === 'col' ? 'Move the column — click to place · Shift: free' : grab.kind === 'beamMove' ? 'Move the beam — it spans between the supports · click to place'
      : 'Move the beam end — click to place · type a length')
    : tool === 'column' ? 'Click to place a column · R turns it 90° · Shift: free'
    : isOpenTool(tool) ? (opend ? (tool === 'door' ? 'Choose inward or outward, then Place' : 'Give the height from the floor, then Place')
      : ghostOn ? `Click to put the ${tool} here · or type the side distance` : 'Point at a wall')
    : tool === 'split' ? (splitRm ? 'Click to remove this divider' : styped ? `${styped} mm from the orange end — Enter splits · Tab other end`
      : splitOn ? 'Click to split here · or type the distance' : 'Point at a wall · or click a ↕ height to slope it')
    : tool === 'beam' ? (bghost ? 'Click to place — the length comes from the supports · R other way' : 'Point between two walls or columns')
    : tool ? (chain ? 'Next point — type a length · Tab angle · Enter finish · C close' : 'Click the start point of the wall') : null;
  const counts = [walls.length && plural(walls.length, 'wall'), cols.length && plural(cols.length, 'column'), beams.length && plural(beams.length, 'beam')].filter(Boolean).join(' · ');
  const readout = hint
    ? <><span style={{ flex: 1, minWidth: 0, color: P.ink, fontWeight: 600, overflowWrap: 'anywhere' }}>{hint.title}</span>
      {hint.key && <kbd style={{ flexShrink: 0, font: `500 10px/16px ${MONO_FONT}`, color: '#c2410c', background: 'rgba(234,88,12,0.08)', padding: '0 5px', borderRadius: 4 }}>{hint.key}</kbd>}</>
    : prompt
      ? <><i style={{ width: 6, height: 6, margin: '5px 0', borderRadius: '50%', background: P.accent, flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, color: P.mute, overflowWrap: 'anywhere' }}>{prompt}</span></>
      : walls.length || cols.length || beams.length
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 40, padding: '0 6px 0 14px', background: P.head, borderBottom: `1px solid ${P.soft}`, flexShrink: 0 }}>
          <span style={{ color: P.accent, display: 'flex' }}><Icon name="space" size={20} /></span>
          <span style={{ fontSize: 12.5, fontWeight: 600, letterSpacing: '0.01em' }}>Space</span>
          <span style={{ fontSize: 10.5, fontWeight: 500, color: P.mute, background: 'rgba(60,50,40,0.06)', padding: '2px 7px', borderRadius: 99, whiteSpace: 'nowrap' }}>
            {walls.length + cols.length + beams.length ? `${walls.length + cols.length + beams.length} item${walls.length + cols.length + beams.length === 1 ? '' : 's'}` : 'Empty'}
          </span>
          <button className="dp-x" style={{ marginLeft: 'auto' }} onClick={() => setSpaceOpen(false)} aria-label="Close" {...tip('Close the panel')}><Icon name="close" size={20} /></button>
        </div>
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
            {/* Sayfa başlığı: ne · tek cümle ne yapılır · (araçsa) büyük başlat / durdur. */}
            <div className="sp-page">
              <div className="sp-ptitle"><Icon name={info.icon} size={22} />{info.title}</div>
              <p className="sp-pline">{info.line}</p>
              {info.tool && (
                <button className={`sp-go${running ? ' on' : ''}`} onClick={() => (running ? exitSpaceTool() : startSpaceTool(info.tool!))}
                  {...tip(running ? 'Stop' : info.go!, running ? 'Esc' : undefined)}>
                  {running ? <><i />{info.busy}<span>Stop · Esc</span></> : <><Icon name={info.icon} size={20} />{info.go}</>}
                </button>
              )}
            </div>

            {page === 'wall' && selWall && (
              <Section title="Selected wall" right={close}>
                <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <NumField cap="Length" value={selLen} unit="mm" onCommit={v => setWallLength(selWall.id, v)} tip={tip('Inside length (room side)')} />
                  <NumField cap="Angle" value={selAng} unit="°" deg onCommit={v => setWallAngle(selWall.id, v)} tip={tip('From the X axis, counter-clockwise')} />
                  <NumField cap="Height" value={selWall.h} unit="mm" onCommit={v => patchWall(selWall.id, { h: v })} />
                  <NumField cap="Thickness" value={selWall.t} unit="mm" min={10} onCommit={v => patchWall(selWall.id, { t: v })} />
                  <MoveField cap="Move in / out" onCommit={v => shiftWall(selWall.id, v)}
                    tip={tip('Move the whole wall: + into the room, − outward. Joined walls, columns and beams follow — or drag the orange arrow')} />
                  {selGap && <NumField cap="To opposite" value={selGap.t} unit="mm" min={-1} onCommit={v => setWallGap(selWall.id, selGap, v)}
                    tip={tip('Inside distance to the opposite wall (the orange measure) — type it and the wall moves')} />}
                </div>
                {selWall.ha !== undefined && selWall.hb !== undefined && (
                  <div className="sp-row" style={{ marginTop: 8 }}>
                    <span className="sp-note">Sloped: {fmtMm(selWall.ha)} → {fmtMm(selWall.hb)} mm — click a ↕ height on the wall to change it</span>
                    <button className="dp-chip" onClick={() => patchWall(selWall.id, { h: selWall.h })} {...tip(`Make the top level again (${fmtMm(selWall.h)} mm)`)}>Make flat</button>
                  </div>
                )}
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
                <p className="sp-note" style={{ marginTop: 8 }}>Dividers show only here. The parts still move as one wall.</p>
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
                <div className="sp-row" style={{ marginTop: 10 }}>
                  <span className="sp-note">Click an orange distance to move it</span>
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
                <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr 1fr', marginTop: 8 }}>
                  <NumField cap="Width" value={ccfg.w} unit="mm" min={10} onCommit={v => setColumnCfg({ w: v })} />
                  <NumField cap="Depth" value={ccfg.d} unit="mm" min={10} onCommit={v => setColumnCfg({ d: v })} />
                  <NumField cap="Height" value={ccfg.h} unit="mm" min={10} onCommit={v => setColumnCfg({ h: v })} />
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
                  <NumField cap="Width" value={selBeam.w} unit="mm" min={10} onCommit={v => patchBeam(selBeam.id, { w: v })} />
                  <NumField cap="Depth" value={selBeam.d} unit="mm" min={10} onCommit={v => patchBeam(selBeam.id, { d: v })} tip={tip('How far it hangs down')} />
                  <NumField cap="Top level" value={selBeam.top} unit="mm" min={10} onCommit={v => patchBeam(selBeam.id, { top: v })} tip={tip('Top of the beam from the floor')} />
                </div>
                <div className="sp-row" style={{ marginTop: 10 }}>
                  <span className="sp-note">Click an orange distance to move it</span>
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
                <div className="sp-grid" style={{ gridTemplateColumns: '1fr 1fr 1fr', marginTop: 8 }}>
                  <NumField cap="Width" value={bcfg.w} unit="mm" min={10} onCommit={v => setBeamCfg({ w: v })} />
                  <NumField cap="Depth" value={bcfg.d} unit="mm" min={10} onCommit={v => setBeamCfg({ d: v })} tip={tip('How far it hangs down')} />
                  <NumField cap="Top" value={bcfg.top} unit="mm" min={10} onCommit={v => setBeamCfg({ top: v })} tip={tip('Top of the beam from the floor')} />
                </div>
                <div className="sp-row" style={{ marginTop: 8 }}>
                  <button className={`dp-chip${bcfg.rot ? ' on' : ''}`} onClick={() => setBeamCfg({ rot: bcfg.rot ? 0 : 90 })} {...tip('Span the other way', 'R')}>
                    <Icon name="rotate" size={18} />Other way<kbd>R</kbd>
                  </button>
                  {bcfg.top !== cfg.h && wallH(v => setBeamCfg({ top: v }), 'the beam top')}
                </div>
              </Section>
            )}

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
                  {([['wall', layers.wall, 'Wall'], ['struct', layers.struct, 'Structure'], ['floor', layers.floor, 'Floor']] as ['wall' | 'floor' | 'struct', string | null, string][]).map(([k, id, def]) => {
                    const l = layerOf(id), on = show[k];
                    const use = k === 'wall' ? plural(walls.length, 'wall') : k === 'struct' ? (cols.length + beams.length ? `${cols.length} col · ${beams.length} beam` : 'empty') : floor.on && (walls.length || cols.length) ? 'auto' : 'off';
                    return (
                      <div key={k} className="sp-layer" {...tip(l ? `Layer "${l.name}" in the layer manager` : 'Made with the first item')}>
                        <i style={{ background: l?.color ?? '#e7e2da' }} /><span>{l?.name ?? def}</span>
                        <em>{use}</em>
                        <button className={`sp-eye${on ? '' : ' off'}`} aria-pressed={on} aria-label={`${def} visibility`}
                          onClick={() => useSpace.setState(s => ({ show: { ...s.show, [k]: !s.show[k] }, ...(k !== 'floor' && on ? { sel: null, hover: null } : {}) }))}>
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
