/* KAPAK FORMLARI (Goker, 28 Ara 2026: "kapak formlarını detaylı parametrik şekilde tasarlamak … bıçağı süpürme işlemi olabildiğince optimize
   ve hızlı olmalı, bir kere modeli oluşturunca model hızlı bir şekilde parametrik davranmalı").

   BIÇAK   Kesiti çizilir (temsili kutunun ön yüzünde; eksen = kutunun dikey ortası, uç = çizimin en alt noktası). Döndüğü için panelde bıraktığı iz
           yalnız eksene uzaklığa bağlıdır: h(r) = o yarıçapta bıçağın en alt noktası (dıştan içe en küçük → oyuk bıçak da doğru iz bırakır).
   İŞLEM   Çizim (Sketch adımı biçiminde: nokta bağları + kenar ölçüleri → her kapak ölçüsünde yeniden çözülür) + bıçak + derinlik + NASIL:
           çizgi üstü · içi · dışı · sivri köşe (içten, köşelerde bıçak yükselerek çıkar) · tarama (kapalı alanın içi, bıçak çapına göre adım).
   SÜPÜRME Katı gövde (B-Rep / ağ boolean) YOK. Panel bir YÜKSEKLİK ALANIDIR: takım yolunun her parçası için z = min(z, uç + h(uzaklık)).
           Tek parça birkaç bin düğüm, hepsi birkaç ms; kapak ölçüsü değişince yalnız bu yeniden hesaplanır. Simülasyon aynı işlemin yarıda kesilmişidir.
   AĞ      Düğümlerin çoğu düzdür: aynı satırlar birleşir, satır içinde doğrusal giden düğümler atılır, komşu satırlar fermuar gibi üçgenlenir →
           çatlaksız, hücre sayısının ~yüzde biri üçgen. Yan yüzler ön yüzün kenar yüksekliğini izler (kenar profili), boydan boya kesim deliktir.
   Bu dosya çizim / sahne katmanını tanımaz (DoorFormsView): motor + kütüphane + panele atama. */
import * as THREE from 'three';
import { create } from 'zustand';
import { type Shape, type SketchFeature, slowDevice, useAppStore, shapeById } from './store';
import { genId, localBboxOf, placeSketchShapes } from './Geometry';
import { type PtBind, type Shape2, type SketchBind, evalExpr, tessellate } from './Draft';
import { libraryPut } from './AccessoryService';
import { planeAxes } from './PanelGroupService';

// ═════════════════════════════════════════ 1. MODEL ═════════════════════════════════════════
/** Ad = değer (sayı ya da ifade: W, H, T ve önceki parametreler kullanılabilir). */
export interface FormParam { id: string; name: string; expr: string }
/** BIÇAK: `w` × `h` temsili kutu (çap × boy), kesit çizimi `sk` (kutunun ön yüzünde), parametreleri. */
export interface FormCutter { id: string; name: string; w: number; h: number; params: FormParam[]; sk: SketchFeature | null; createdAt: number; updatedAt: number }
export type FormMode = 'center' | 'in' | 'out' | 'sharp' | 'pocket';
export const FORM_MODES: FormMode[] = ['center', 'in', 'out', 'sharp', 'pocket'];
export const FORM_MODE_LABEL: Record<FormMode, string> = { center: 'On the line', in: 'Inside', out: 'Outside', sharp: 'Sharp corners', pocket: 'Clear inside' };
export const FORM_MODE_SUB: Record<FormMode, string> = {
  center: 'the knife runs with its centre on the line', in: 'the knife stays inside the line — its edge touches the line', out: 'the knife stays outside the line — its edge touches the line',
  sharp: 'inside the line, and the knife climbs out at every corner so the corner comes out sharp', pocket: 'the whole area inside the line is cleared, pass by pass',
};
/** İŞLEM: çizim + bıçak + derinlik (ifade olabilir) + nasıl. `step`: taramada geçişler arası adım (bıçak çapının yüzdesi). */
export interface FormOp { id: string; cutterId: string; mode: FormMode; depth: string; step?: number; sk: SketchFeature | null }
/** KAPAK FORMU: temsili ölçü (tasarlanırken görülen), parametreler, işlemler (sırayla). */
export interface DoorForm { id: string; name: string; cat: string; w: number; h: number; t: number; params: FormParam[]; ops: FormOp[]; createdAt: number; updatedAt: number }

const num = (v: unknown, d: number, lo: number, hi: number) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** Parametreler sırayla çözülür (bir parametre öncekileri kullanabilir); çözülemeyen 0 sayılır. */
export function paramVars(params: FormParam[], base: Record<string, number>): Record<string, number> {
  const v = { ...base };
  for (const p of params) { const n = p.name.trim(); if (n) v[n] = evalExpr(p.expr, v) ?? 0; }
  return v;
}
export const formVars = (f: Pick<DoorForm, 'params'>, W: number, H: number, T: number) => paramVars(f.params, { W, H, T });
export const cutterVars = (c: Pick<FormCutter, 'params' | 'w' | 'h'>) => paramVars(c.params, { W: c.w, H: c.h });

// ═════════════════════════════════════════ 2. BIÇAK İZİ ═════════════════════════════════════════
/** h[k] = k·dr yarıçapında bıçağın uçtan yüksekliği (dıştan içe en küçük). `prof`: torna kesiti (r, z) — sahnedeki bıçak modeli. */
export interface CutterLut { key: string; r: number; dr: number; h: Float32Array; top: number; prof: [number, number][] }
const LUT_DR = 0.05;
const _luts = new Map<string, CutterLut | string>();
const cutterKey = (c: FormCutter) => `${c.id}|${c.updatedAt}|${c.w}|${c.h}`;
/** Bıçağın izi; çizim yoksa / çözülemezse hata metni. */
export function cutterLut(c: FormCutter): CutterLut | string {
  const key = cutterKey(c), hit = _luts.get(key);
  if (hit) return hit;
  const out = buildLut(c, key);
  if (_luts.size > 64) _luts.clear();
  _luts.set(key, out);
  return out;
}
function buildLut(c: FormCutter, key: string): CutterLut | string {
  if (!c.sk?.shapes.length) return 'Draw the knife first';
  let shapes: Shape2[];
  try { shapes = placeSketchShapes(c.sk, c.w, c.h, cutterVars(c)); } catch (e) { return (e as Error)?.message || 'The knife drawing could not be solved'; }
  const ax = c.w / 2, segs: number[] = [];
  let tip = Infinity, top = -Infinity, R = 0;
  for (const s of shapes) {
    const pts = tessellate(s, Math.PI / 120);
    for (let i = 0; i + 1 < pts.length; i++) segs.push(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
    for (const p of pts) { tip = Math.min(tip, p.y); top = Math.max(top, p.y); R = Math.max(R, Math.abs(p.x - ax)); }
  }
  if (!segs.length || R < 0.2 || top - tip < 0.2) return 'The knife drawing is too small';
  const n = Math.ceil(R / LUT_DR) + 1, h = new Float32Array(n + 2).fill(Infinity);
  for (let i = 0; i < segs.length; i += 4) {
    const x0 = segs[i], y0 = segs[i + 1], x1 = segs[i + 2], y1 = segs[i + 3], m = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.02));
    for (let k = 0; k <= m; k++) { const t = k / m, r = Math.abs(x0 + (x1 - x0) * t - ax), y = y0 + (y1 - y0) * t - tip, b = Math.min(n, Math.round(r / LUT_DR)); if (y < h[b]) h[b] = y; }
  }
  for (let k = n - 1; k >= 0; k--) if (h[k + 1] < h[k]) h[k] = h[k + 1];   // dıştan içe en küçük: o yarıçapın dışındaki her nokta içini de keser
  h[0] = Math.min(h[0], h[1]);
  // Torna kesiti: iz + dik kenar + sap (sahnede bıçak modeli).
  let kMax = 0; for (let k = 0; k <= n; k++) if (Number.isFinite(h[k])) kMax = k;
  const prof: [number, number][] = [];
  let last = -1;
  for (let k = 0; k <= kMax; k++) { const z = h[k]; if (k === 0 || k === kMax || Math.abs(z - last) > 0.04 || k % 6 === 0) { prof.push([k * LUT_DR, z]); last = z; } }
  const rr = kMax * LUT_DR, hTop = Math.max(top - tip, h[kMax] + 1), shank = Math.max(2, Math.min(rr * 0.55, 6));
  prof.push([rr, hTop], [shank, hTop + 1], [shank, hTop + Math.max(18, rr * 1.6)], [0, hTop + Math.max(18, rr * 1.6)]);
  for (let k = kMax + 1; k < h.length; k++) h[k] = h[kMax];   // son aralıkta ara değer sonlu kalsın (kesim yarıçapı `r` ile sınırlanır)
  return { key, r: rr, dr: LUT_DR, h, top: hTop, prof };
}
/** Uç `depth` kadar gömülüyken bıçağın panel YÜZEYİNDEKİ yarıçapı (kesimin yüzeydeki yarı genişliği). */
export function surfaceRadius(l: CutterLut, depth: number): number {
  let k = 0;
  const n = Math.round(l.r / l.dr);
  while (k < n && l.h[k + 1] <= depth + 1e-6) k++;
  if (k >= n) return l.r;
  const a = l.h[k], b = l.h[k + 1];
  return Math.min(l.r, (k + (b > a ? Math.max(0, Math.min(1, (depth - a) / (b - a))) : 0)) * l.dr);
}
const lutAt = (l: CutterLut, r: number): number => { const f = Math.min(r, l.r) / l.dr, k = Math.min(f | 0, l.h.length - 2); return l.h[k] + (l.h[k + 1] - l.h[k]) * (f - k); };

// ═════════════════════════════════════════ 3. TAKIM YOLU ═════════════════════════════════════════
/** Kırık çizgi: x0,y0,x1,y1,… */
interface Poly { p: number[]; closed: boolean }
const area2 = (p: number[]) => { let a = 0; for (let i = 0, n = p.length / 2; i < n; i++) { const j = (i + 1) % n; a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; } return a; };
const reversed = (p: number[]) => { const o: number[] = []; for (let i = p.length - 2; i >= 0; i -= 2) o.push(p[i], p[i + 1]); return o; };
/** Çizim → kırık çizgiler: yaylar kiriş hatası ~0,02 mm olacak adımla açılır, uç uca değenler zincirlenir, kapalılar saat yönünün tersine döner. */
function polysOf(shapes: Shape2[]): Poly[] {
  const raw: number[][] = [];
  for (const s of shapes) {
    let ext = 1;
    if (s.t === 'circle' || s.t === 'arc') ext = s.r;
    else if (s.t === 'pline') { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const v of s.v) { x0 = Math.min(x0, v.x); y0 = Math.min(y0, v.y); x1 = Math.max(x1, v.x); y1 = Math.max(y1, v.y); } ext = Math.hypot(x1 - x0, y1 - y0) / 2; }
    else if (s.t === 'ellipse') ext = Math.hypot(s.mx.x, s.mx.y);
    const step = Math.max(Math.PI / 240, Math.min(Math.PI / 24, 2 * Math.acos(Math.max(0, 1 - 0.02 / Math.max(ext, 0.5)))));
    const pts = tessellate(s, step), p: number[] = [];
    for (const q of pts) { const n = p.length; if (n && Math.abs(p[n - 2] - q.x) < 1e-6 && Math.abs(p[n - 1] - q.y) < 1e-6) continue; p.push(q.x, q.y); }
    if (p.length >= 4) raw.push(p);
  }
  // Zincirleme: bir ucun 0,05 mm yakınında başka bir uç varsa birleşir.
  const near = (ax: number, ay: number, bx: number, by: number) => Math.abs(ax - bx) < 0.05 && Math.abs(ay - by) < 0.05;
  for (let again = true; again;) {
    again = false;
    outer: for (let i = 0; i < raw.length; i++) {
      const a = raw[i], an = a.length;
      if (near(a[0], a[1], a[an - 2], a[an - 1])) continue;
      for (let j = 0; j < raw.length; j++) {
        if (i === j) continue;
        const b = raw[j], bn = b.length;
        if (near(b[0], b[1], b[bn - 2], b[bn - 1])) continue;
        let add: number[] | null = null, front = false;
        if (near(a[an - 2], a[an - 1], b[0], b[1])) add = b;
        else if (near(a[an - 2], a[an - 1], b[bn - 2], b[bn - 1])) add = reversed(b);
        else if (near(a[0], a[1], b[bn - 2], b[bn - 1])) { add = b; front = true; }
        else if (near(a[0], a[1], b[0], b[1])) { add = reversed(b); front = true; }
        if (!add) continue;
        raw[i] = front ? [...add.slice(0, -2), ...a] : [...a, ...add.slice(2)];
        raw.splice(j, 1); again = true;
        break outer;
      }
    }
  }
  return raw.map(p => {
    const n = p.length, closed = n >= 8 && near(p[0], p[1], p[n - 2], p[n - 1]) || (n >= 6 && near(p[0], p[1], p[n - 2], p[n - 1]));
    let q = closed ? p.slice(0, -2) : p;
    if (closed && area2(q) < 0) q = reversed(q);
    return { p: q, closed: closed && q.length >= 6 };
  });
}
/** Noktanın parçalara (x0,y0,x1,y1 dörtlüleri) en küçük uzaklığının karesi. */
function dist2Segs(x: number, y: number, s: Float64Array, stop = 0): number {
  let best = Infinity;
  for (let i = 0; i < s.length; i += 4) {
    const ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay, l2 = dx * dx + dy * dy;
    let t = l2 > 1e-12 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0; if (t < 0) t = 0; else if (t > 1) t = 1;
    const ex = x - ax - dx * t, ey = y - ay - dy * t, d = ex * ex + ey * ey;
    if (d < best) { best = d; if (d < stop) return d; }
  }
  return best;
}
const segsOfPolys = (polys: Poly[]): Float64Array => {
  const o: number[] = [];
  for (const { p, closed } of polys) { const n = p.length / 2, m = closed ? n : n - 1; for (let i = 0; i < m; i++) { const j = (i + 1) % n; o.push(p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1]); } }
  return new Float64Array(o);
};
/** Kırık çizgiyi `d` kadar öteler (d > 0: gidiş yönünün SOLU = saat yönünün tersine dönen kapalı çizginin İÇİ). İçbükey köşe: iki öteleme
 *  doğrusunun kesişimi; dışbükey köşe: köşenin çevresinde yay. Kaynağa |d|'den yakın düşen parçalar (dar yer, kendini kesen öteleme) atılır →
 *  geriye birden çok parça kalabilir. `all`: geçerlilik denetiminin baktığı bütün çizgiler (adalar dahil). */
function offsetPoly(src: Poly, d: number, all: Float64Array): Poly[] {
  const p = src.p, n = p.length / 2, s = Math.sign(d) || 1, D = Math.abs(d);
  if (D < 1e-6) return [src];
  const m = src.closed ? n : n - 1, tx: number[] = [], ty: number[] = [];
  for (let i = 0; i < m; i++) { const j = (i + 1) % n, dx = p[j * 2] - p[i * 2], dy = p[j * 2 + 1] - p[i * 2 + 1], l = Math.hypot(dx, dy) || 1; tx.push(dx / l); ty.push(dy / l); }
  const out: number[] = [], put = (x: number, y: number) => { const k = out.length; if (k && Math.abs(out[k - 2] - x) < 1e-7 && Math.abs(out[k - 1] - y) < 1e-7) return; out.push(x, y); };
  const arcStep = Math.max(0.03, 2 * Math.acos(Math.max(0, 1 - 0.02 / D)));
  const corner = (i: number, e0: number, e1: number) => {   // i: köşe · e0 gelen, e1 giden kenar
    const x = p[i * 2], y = p[i * 2 + 1], n0x = -ty[e0] * d, n0y = tx[e0] * d, n1x = -ty[e1] * d, n1y = tx[e1] * d, cr = tx[e0] * ty[e1] - ty[e0] * tx[e1], dt = tx[e0] * tx[e1] + ty[e0] * ty[e1];
    if (Math.abs(cr) < 1e-9 && dt > 0) { put(x + n0x, y + n0y); return; }
    if (cr * s > 0 && dt > -0.999) { const k = 1 / (1 + dt); put(x + (n0x + n1x) * k, y + (n0y + n1y) * k); return; }   // içbükey: kesişim
    const a0 = Math.atan2(n0y, n0x); let sw = Math.atan2(n1y, n1x) - a0;
    if (s > 0) { while (sw > 0) sw -= Math.PI * 2; } else { while (sw < 0) sw += Math.PI * 2; }
    const k = Math.max(1, Math.ceil(Math.abs(sw) / arcStep));
    for (let q = 0; q <= k; q++) { const a = a0 + sw * q / k; put(x + Math.cos(a) * D, y + Math.sin(a) * D); }
  };
  if (src.closed) for (let i = 0; i < n; i++) corner(i, (i + n - 1) % n, i);
  else { put(p[0] - ty[0] * d, p[1] + tx[0] * d); for (let i = 1; i < n - 1; i++) corner(i, i - 1, i); put(p[(n - 1) * 2] - ty[m - 1] * d, p[(n - 1) * 2 + 1] + tx[m - 1] * d); }
  // Geçerlilik: ~0,75 mm'lik parçaların ortası kaynağa en az |d| uzakta olmalı. Hepsi geçerliyse çizgi olduğu gibi döner (olağan durum).
  const k = out.length / 2, mm = src.closed ? k : k - 1, lim = (D - 0.03) * (D - 0.03), runs: Poly[] = [];
  let cur: number[] = [], allOk = true;
  const flush = () => { if (cur.length >= 4) runs.push({ p: cur, closed: false }); cur = []; };
  for (let i = 0; i < mm; i++) {
    const j = (i + 1) % k, ax = out[i * 2], ay = out[i * 2 + 1], bx = out[j * 2], by = out[j * 2 + 1], len = Math.hypot(bx - ax, by - ay), parts = Math.max(1, Math.ceil(len / 0.75));
    for (let q = 0; q < parts; q++) {
      const t0 = q / parts, t1 = (q + 1) / parts, mx = ax + (bx - ax) * (t0 + t1) / 2, my = ay + (by - ay) * (t0 + t1) / 2;
      if (dist2Segs(mx, my, all, lim) >= lim) {
        if (!cur.length) cur.push(ax + (bx - ax) * t0, ay + (by - ay) * t0);
        // aynı kenarın ardışık parçaları tek parçadır
        if (q > 0 && cur.length >= 4 && (cur as number[] & { _e?: number })._e === i) { cur[cur.length - 2] = ax + (bx - ax) * t1; cur[cur.length - 1] = ay + (by - ay) * t1; }
        else { cur.push(ax + (bx - ax) * t1, ay + (by - ay) * t1); (cur as number[] & { _e?: number })._e = i; }
      } else { allOk = false; flush(); }
    }
  }
  if (allOk) return [{ p: out, closed: src.closed }];
  // Kapalı çizgide ilk ve son parça uç uca gelir.
  const first = runs[0];
  if (src.closed && cur.length >= 4 && first && Math.abs(cur[cur.length - 2] - first.p[0]) < 1e-6 && Math.abs(cur[cur.length - 1] - first.p[1]) < 1e-6) { first.p = [...cur.slice(0, -2), ...first.p]; cur = []; }
  flush();
  return runs;
}
/** Takım yolu geçişi: uç noktaları (x, y, z ≤ 0) — z değişiyorsa bıçak yükselerek / alçalarak gider (sivri köşe çıkışı). */
export interface ToolPass { opId: string; lut: CutterLut; pts: Float32Array; len: number }
const passOf = (opId: string, lut: CutterLut, xyz: number[]): ToolPass => {
  let len = 0;
  for (let i = 3; i < xyz.length; i += 3) len += Math.hypot(xyz[i] - xyz[i - 3], xyz[i + 1] - xyz[i - 2], xyz[i + 2] - xyz[i - 1]);
  return { opId, lut, pts: new Float32Array(xyz), len };
};
const flat = (pl: Poly, z: number): number[] => { const o: number[] = [], n = pl.p.length / 2; for (let i = 0; i < n; i++) o.push(pl.p[i * 2], pl.p[i * 2 + 1], z); if (pl.closed) o.push(pl.p[0], pl.p[1], z); return o; };
export interface FormSolve { passes: ToolPass[]; /** işlemlerin çözülmüş çizgileri (sahnede gösterim) */ lines: Record<string, Float32Array[]>; errors: Record<string, string>; length: number }
/** Formun bütün takım yolu, verilen kapak ölçüsünde. İşlem çözülemezse atlanır, nedeni `errors`a yazılır. */
export function solveForm(form: DoorForm, W: number, H: number, T: number, cutters: FormCutter[]): FormSolve {
  const vars = formVars(form, W, H, T), passes: ToolPass[] = [], errors: Record<string, string> = {}, lines: FormSolve['lines'] = {};
  for (const op of form.ops) {
    if (!op.sk?.shapes.length) { errors[op.id] = 'Nothing drawn yet'; continue; }
    const cutter = cutters.find(c => c.id === op.cutterId), lut = cutter ? cutterLut(cutter) : 'Pick a knife';
    let shapes: Shape2[];
    try { shapes = placeSketchShapes(op.sk, W, H, vars); } catch (e) { errors[op.id] = (e as Error)?.message || 'The drawing could not be solved'; continue; }
    const polys = polysOf(shapes);
    lines[op.id] = polys.map(pl => new Float32Array(pl.closed ? [...pl.p, pl.p[0], pl.p[1]] : pl.p));
    if (typeof lut === 'string') { errors[op.id] = lut; continue; }
    const dv = evalExpr(op.depth, vars), depth = Math.min(T, dv ?? 0);
    if (!(depth > 0.01)) { errors[op.id] = dv === null ? 'The depth could not be read' : 'Give a depth'; continue; }
    const z = -depth, rs = Math.max(0.05, surfaceRadius(lut, depth)), all = segsOfPolys(polys), add = (xyz: number[]) => { if (xyz.length >= 6) passes.push(passOf(op.id, lut, xyz)); };
    if (op.mode === 'center') { for (const pl of polys) add(flat(pl, z)); continue; }
    if (op.mode === 'in' || op.mode === 'out') { for (const pl of polys) for (const o of offsetPoly(pl, op.mode === 'in' ? rs : -rs, all)) add(flat(o, z)); continue; }
    const closed = polys.filter(pl => pl.closed);
    if (!closed.length) { errors[op.id] = 'This needs a closed outline'; continue; }
    if (op.mode === 'sharp') {
      for (const pl of closed) {
        for (const o of offsetPoly(pl, rs, all)) add(flat(o, z));
        // KÖŞE ÇIKIŞI: içbükey (iç) köşede bıçak, öteleme köşesinden çizimin köşesine giderken yüzeydeki yarıçapı kenara uzaklığa eşit kalacak
        // kadar yükselir → köşe yuvarlak kalmaz, sivri çıkar. Düz uçlu bıçakta h = 0 olduğundan çıkış bir şey kesmez (gerçekte de öyle).
        const p = pl.p, n = p.length / 2, lim = (rs - 0.05) * (rs - 0.05);
        for (let i = 0; i < n; i++) {
          const a = (i + n - 1) % n, b = (i + 1) % n, ux = p[i * 2] - p[a * 2], uy = p[i * 2 + 1] - p[a * 2 + 1], vx = p[b * 2] - p[i * 2], vy = p[b * 2 + 1] - p[i * 2 + 1], lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
          if (lu < 1e-6 || lv < 1e-6) continue;
          const cr = (ux * vy - uy * vx) / (lu * lv), dt = (ux * vx + uy * vy) / (lu * lv);
          if (cr < 0.34 || dt < -0.985) continue;   // ~20°'den keskin dönüşler köşedir (açılmış yayın kırıkları değil)
          const k = rs / (1 + dt), mx = p[i * 2] + (-uy / lu - vy / lv) * k, my = p[i * 2 + 1] + (ux / lu + vx / lv) * k;
          if (dist2Segs(mx, my, all) < lim) continue;   // dar yer: öteleme köşesi geçersiz
          const steps = Math.max(4, Math.ceil(Math.hypot(mx - p[i * 2], my - p[i * 2 + 1]) / 0.6)), xyz: number[] = [];
          for (let q = 0; q <= steps; q++) { const t = q / steps, hz = lutAt(lut, rs * (1 - t)); xyz.push(mx + (p[i * 2] - mx) * t, my + (p[i * 2 + 1] - my) * t, -Math.min(depth, Number.isFinite(hz) ? hz : depth)); }
          add(xyz);
        }
      }
      continue;
    }
    // TARAMA: kenar geçişi (içten, yüzeydeki yarıçap kadar içeride) + yatay gidiş-geliş çizgileri. Bölge çift-tek kuralıyla (iç içe çizgide ada).
    const inside = (x: number, y: number) => { let c = false; for (const pl of closed) { const q = pl.p, n = q.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) { const yi = q[i * 2 + 1], yj = q[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (q[j * 2] - q[i * 2]) * (y - yi) / (yj - yi) + q[i * 2]) c = !c; } } return c; };
    const cs = segsOfPolys(closed);
    for (const pl of closed) {
      // çizginin dolu tarafı: hemen solundaki nokta bölgenin içindeyse içe, değilse (ada) dışa ötelenir
      const q = pl.p, ex = q[2] - q[0], ey = q[3] - q[1], el = Math.hypot(ex, ey) || 1, sideIn = inside((q[0] + q[2]) / 2 - ey / el * 0.05, (q[1] + q[3]) / 2 + ex / el * 0.05);
      for (const o of offsetPoly(pl, sideIn ? rs : -rs, cs)) add(flat(o, z));
    }
    let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity;
    for (const pl of closed) for (let i = 0; i < pl.p.length; i += 2) { x0 = Math.min(x0, pl.p[i]); x1 = Math.max(x1, pl.p[i]); y0 = Math.min(y0, pl.p[i + 1]); y1 = Math.max(y1, pl.p[i + 1]); }
    const pitch = Math.max(0.4, 2 * rs * num(op.step, 45, 5, 100) / 100), rows = Math.max(0, Math.floor((y1 - y0 - 2 * rs) / pitch)), lim = (rs - 0.02) * (rs - 0.02);
    const span = y1 - y0 - 2 * rs, dy = rows > 0 ? span / (rows + 1) : 0;
    let flip = false;
    for (let r = 0; r <= rows + 1 && span > 0; r++) {
      const y = y0 + rs + dy * r, near: number[] = [];
      for (let i = 0; i < cs.length; i += 4) if (Math.min(cs[i + 1], cs[i + 3]) <= y + rs && Math.max(cs[i + 1], cs[i + 3]) >= y - rs) near.push(cs[i], cs[i + 1], cs[i + 2], cs[i + 3]);
      const ns = new Float64Array(near), ok = (x: number) => inside(x, y) && dist2Segs(x, y, ns, lim) >= lim, runs: [number, number][] = [];
      let from: number | null = null;
      const edge = (a: number, b: number) => { for (let k = 0; k < 7; k++) { const m = (a + b) / 2; if (ok(m)) a = m; else b = m; } return a; };   // a geçerli, b geçersiz
      for (let x = x0; x <= x1 + 0.5; x += 0.5) {
        const g = ok(x);
        if (g && from === null) from = x > x0 ? edge(x, x - 0.5) : x;
        else if (!g && from !== null) { runs.push([from, edge(x - 0.5, x)]); from = null; }
      }
      if (from !== null) runs.push([from, x1]);
      for (const [a, b] of flip ? runs.reverse() : runs) if (b - a > 0.05) add(flip ? [b, y, z, a, y, z] : [a, y, z, b, y, z]);
      flip = !flip;
    }
  }
  return { passes, lines, errors, length: passes.reduce((a, p) => a + p.len, 0) };
}

// ═════════════════════════════════════════ 4. YÜKSEKLİK ALANI ═════════════════════════════════════════
/** Düğümler (nx+1) × (ny+1); z ≤ 0 (0 = panelin ön yüzü). */
export interface Field { W: number; H: number; T: number; nx: number; ny: number; cx: number; cy: number; z: Float32Array }
export function newField(W: number, H: number, T: number, cell: number): Field {
  const nx = Math.max(2, Math.round(W / cell)), ny = Math.max(2, Math.round(H / cell));
  return { W, H, T, nx, ny, cx: W / nx, cy: H / ny, z: new Float32Array((nx + 1) * (ny + 1)) };
}
/** Bıçağı (x0,y0,z)'den (x1,y1,z)'ye sürükler: parçanın R yakınındaki her düğüm için z = min(z, uç + h(uzaklık)). Satır başına yalnız parçanın
 *  kapsadığı aralık gezilir (çapraz parçada sınırlayan kutunun tamamı değil). */
function carveFlat(f: Field, l: CutterLut, x0: number, y0: number, x1: number, y1: number, zt: number): void {
  const R = l.r, R2 = R * R, { nx, ny, cx, cy, z } = f, floor = -f.T, h = l.h, inv = 1 / l.dr, dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy, il2 = l2 > 1e-12 ? 1 / l2 : 0;
  const j0 = Math.max(0, Math.ceil((Math.min(y0, y1) - R) / cy)), j1 = Math.min(ny, Math.floor((Math.max(y0, y1) + R) / cy));
  // parçanın iki yanındaki R genişliğindeki şeridin köşeleri (uçlardaki yarım daireler ayrıca)
  const len = Math.sqrt(l2), nxn = len > 1e-9 ? -dy / len * R : 0, nyn = len > 1e-9 ? dx / len * R : 0;
  const qx = [x0 + nxn, x1 + nxn, x1 - nxn, x0 - nxn], qy = [y0 + nyn, y1 + nyn, y1 - nyn, y0 - nyn];
  for (let j = j0; j <= j1; j++) {
    const py = j * cy;
    let lo = Infinity, hi = -Infinity;
    const a = py - y0, b = py - y1;
    if (a * a <= R2) { const w = Math.sqrt(R2 - a * a); lo = Math.min(lo, x0 - w); hi = Math.max(hi, x0 + w); }
    if (b * b <= R2) { const w = Math.sqrt(R2 - b * b); lo = Math.min(lo, x1 - w); hi = Math.max(hi, x1 + w); }
    if (len > 1e-9) for (let k = 0; k < 4; k++) {
      const m = (k + 1) & 3, ya = qy[k], yb = qy[m];
      if ((ya <= py && yb >= py) || (yb <= py && ya >= py)) { const x = Math.abs(yb - ya) < 1e-12 ? Math.min(qx[k], qx[m]) : qx[k] + (qx[m] - qx[k]) * (py - ya) / (yb - ya); lo = Math.min(lo, x); hi = Math.max(hi, Math.abs(yb - ya) < 1e-12 ? Math.max(qx[k], qx[m]) : x); }
    }
    if (lo > hi) continue;
    const i0 = Math.max(0, Math.ceil(lo / cx)), i1 = Math.min(nx, Math.floor(hi / cx)), row = j * (nx + 1), ey0 = py - y0;
    for (let i = i0; i <= i1; i++) {
      const ex0 = i * cx - x0;
      let t = (ex0 * dx + ey0 * dy) * il2; if (t < 0) t = 0; else if (t > 1) t = 1;
      const ex = ex0 - dx * t, ey = ey0 - dy * t, d2 = ex * ex + ey * ey;
      if (d2 >= R2) continue;
      const fk = Math.sqrt(d2) * inv, k = fk | 0, v = zt + h[k] + (h[k + 1] - h[k]) * (fk - k);
      if (v < z[row + i]) z[row + i] = v < floor ? floor : v;
    }
  }
}
/** Geçişin `from`–`to` (mm, geçiş boyunca) arasını keser. Yükselen / alçalan parça kısa adımlarla damgalanır. */
function carvePass(f: Field, p: ToolPass, from = 0, to = Infinity): void {
  const a = p.pts, step = Math.min(f.cx, f.cy) * 0.8;
  let at = 0;
  for (let i = 3; i < a.length && at < to; i += 3) {
    const x0 = a[i - 3], y0 = a[i - 2], z0 = a[i - 1], x1 = a[i], y1 = a[i + 1], z1 = a[i + 2], len = Math.hypot(x1 - x0, y1 - y0, z1 - z0), end = at + len;
    if (end > from && len > 1e-9) {
      const t0 = Math.max(0, (from - at) / len), t1 = Math.min(1, (to - at) / len), ax = x0 + (x1 - x0) * t0, ay = y0 + (y1 - y0) * t0, bx = x0 + (x1 - x0) * t1, by = y0 + (y1 - y0) * t1;
      if (Math.abs(z1 - z0) < 1e-5) carveFlat(f, p.lut, ax, ay, bx, by, z0);
      else { const n = Math.max(1, Math.ceil(len * (t1 - t0) / step)); for (let k = 0; k <= n; k++) { const t = t0 + (t1 - t0) * k / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; carveFlat(f, p.lut, x, y, x, y, z0 + (z1 - z0) * t); } }
    }
    at = end;
  }
}
/** Takım yolunun ilk `upto` mm'si kesilmiş alan (varsayılan: tamamı). */
export function carveField(f: Field, s: FormSolve, upto = Infinity): Field {
  let at = 0;
  for (const p of s.passes) { if (at >= upto) break; carvePass(f, p, 0, upto - at); at += p.len; }
  return f;
}
/** SİMÜLASYON: alan `done` mm'ye kadar kesilmişken `upto`ya ilerletir (geri gidilirse baştan). Döner: bıçağın o anki yeri. */
export function advanceField(f: Field, s: FormSolve, done: number, upto: number): { x: number; y: number; z: number; lut: CutterLut } | null {
  if (upto < done) { f.z.fill(0); done = 0; }
  let at = 0, tool: ReturnType<typeof advanceField> = null;
  for (const p of s.passes) {
    const end = at + p.len;
    if (end > done && at < upto) carvePass(f, p, Math.max(0, done - at), upto - at);
    if (upto >= at && (upto <= end || p === s.passes[s.passes.length - 1])) {
      const a = p.pts; let d = Math.min(p.len, Math.max(0, upto - at)), i = 3;
      for (; i < a.length; i += 3) { const l = Math.hypot(a[i] - a[i - 3], a[i + 1] - a[i - 2], a[i + 2] - a[i - 1]); if (d <= l || i + 3 >= a.length) { const t = l > 1e-9 ? Math.min(1, d / l) : 0; tool = { x: a[i - 3] + (a[i] - a[i - 3]) * t, y: a[i - 2] + (a[i + 1] - a[i - 2]) * t, z: a[i - 1] + (a[i + 2] - a[i - 1]) * t, lut: p.lut }; break; } d -= l; }
      if (upto <= end) break;
    }
    at = end;
  }
  return tool;
}

// ═════════════════════════════════════════ 5. AĞ ═════════════════════════════════════════
/** Satırın doğrusal olmayan düğümleri (kırıklar) içinden, sapması `tol`u aşanlar tutulur (Douglas–Peucker; sapmanın en büyüğü hep bir kırıktadır). */
function rowKeep(z: Float32Array, row: number, nx: number, tol: number, scratch: Int32Array, stack: Int32Array): Int32Array {
  let m = 0;
  scratch[m++] = 0;
  for (let i = 1; i < nx; i++) { const a = z[row + i - 1], b = z[row + i], c = z[row + i + 1]; if (Math.abs(a - 2 * b + c) > 1e-6) scratch[m++] = i; }
  scratch[m++] = nx;
  if (m === 2) return new Int32Array([0, nx]);
  const keep = new Uint8Array(m); keep[0] = keep[m - 1] = 1;
  let sp = 0; stack[sp++] = 0; stack[sp++] = m - 1;
  while (sp) {
    const e = stack[--sp], s = stack[--sp];
    if (e - s < 2) continue;
    const i0 = scratch[s], i1 = scratch[e], z0 = z[row + i0], k = (z[row + i1] - z0) / (i1 - i0);
    let worst = tol, at = -1;
    for (let q = s + 1; q < e; q++) { const d = Math.abs(z[row + scratch[q]] - (z0 + k * (scratch[q] - i0))); if (d > worst) { worst = d; at = q; } }
    if (at >= 0) { keep[at] = 1; stack[sp++] = s; stack[sp++] = at; stack[sp++] = at; stack[sp++] = e; }
  }
  let c = 0; for (let q = 0; q < m; q++) c += keep[q];
  const out = new Int32Array(c); c = 0;
  for (let q = 0; q < m; q++) if (keep[q]) out[c++] = scratch[q];
  return out;
}
/** Ağ dizileri, formun kendi çerçevesinde: x sağa (0…W), y yukarı (0…H), z dışa (ön yüz 0, arka −T). İndekssiz üçgenler. */
export interface FormMesh { pos: Float32Array; nrm: Float32Array; tris: number; ms: number }
export function fieldMesh(f: Field, tol = 0.02): FormMesh {
  const t0 = performance.now(), { nx, ny, cx, cy, z, T } = f, N = nx + 1, floor = -T + 1e-4;
  // 1. satırlar: bir öncekiyle aynı olan satırların yalnız ilki ve sonuncusu tutulur (arası düzdür)
  const same = new Uint8Array(ny + 2);
  for (let j = 1; j <= ny; j++) { const a = j * N, b = a - N; let eq = 1; for (let i = 0; i < N; i++) if (Math.abs(z[a + i] - z[b + i]) > 1e-5) { eq = 0; break; } same[j] = eq; }
  const rows: number[] = [], keys: Int32Array[] = [], scratch = new Int32Array(N + 1), stack = new Int32Array(4 * N + 8);
  for (let j = 0; j <= ny; j++) {
    if (j > 0 && j < ny && same[j] && same[j + 1]) continue;
    rows.push(j);
    keys.push(j > 0 && same[j] && keys.length ? keys[keys.length - 1] : rowKeep(z, j * N, nx, tol, scratch, stack));
  }
  // Her satır komşu satırların düğümlerini de taşır: iki satır arasındaki şerit aynı x'lerde bölünür → yüksekliği farklı iki satırı tek bir uçtan
  // yelpazeyle bağlayan eğik ince üçgenler (oyuğun kenarından panelin kenarına uzanan çizgi) çıkmaz.
  const merge = (a: Int32Array, b: Int32Array): Int32Array => {
    if (a === b) return a;
    const o = new Int32Array(a.length + b.length); let i = 0, j = 0, n = 0;
    while (i < a.length || j < b.length) { const v = j >= b.length || (i < a.length && a[i] <= b[j]) ? a[i++] : b[j++]; if (!n || o[n - 1] !== v) o[n++] = v; }
    return n === a.length ? a : n === b.length && b.length > a.length ? b : o.subarray(0, n);
  };
  const own = keys.slice();
  for (let r = 0; r < rows.length; r++) { let k = own[r]; if (r > 0) k = merge(k, own[r - 1]); if (r + 1 < rows.length) k = merge(k, own[r + 1]); keys[r] = k; }
  let cap = 0, through = false;
  for (let r = 0; r + 1 < rows.length; r++) cap += keys[r].length + keys[r + 1].length - 2;
  for (let i = 0; i < z.length; i++) if (z[i] <= floor) { through = true; break; }
  let side = 0; for (const k of [keys[0], keys[keys.length - 1]]) side += (k.length - 1) * 2; side += (rows.length - 1) * 4;
  const total = cap * (through ? 2 : 1) + side + (through ? 0 : 2), pos = new Float32Array(total * 9), nrm = new Float32Array(total * 9);
  let o = 0;
  const gx = (i: number, j: number) => (z[j * N + Math.min(nx, i + 1)] - z[j * N + Math.max(0, i - 1)]) / ((Math.min(nx, i + 1) - Math.max(0, i - 1)) * cx);
  const gy = (i: number, j: number) => (z[Math.min(ny, j + 1) * N + i] - z[Math.max(0, j - 1) * N + i]) / ((Math.min(ny, j + 1) - Math.max(0, j - 1)) * cy);
  const COS = Math.cos(15 * Math.PI / 180);
  /** Ön yüz üçgeni (saat yönünün tersine, +z'den bakınca). Düz üçgen düz kalır; eğri yüzeyde düğümün eğim normali (yumuşak), kırıkta yüzün kendi normali. */
  const tri = (i0: number, j0: number, i1: number, j1: number, i2: number, j2: number) => {
    const z0 = z[j0 * N + i0], z1 = z[j1 * N + i1], z2 = z[j2 * N + i2];
    if (z0 <= floor && z1 <= floor && z2 <= floor) return;   // boydan boya kesim: delik
    const x0 = i0 * cx, y0 = j0 * cy, x1 = i1 * cx, y1 = j1 * cy, x2 = i2 * cx, y2 = j2 * cy;
    let fx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), fy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), fz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    const fl = Math.hypot(fx, fy, fz) || 1; fx /= fl; fy /= fl; fz /= fl;
    pos[o] = x0; pos[o + 1] = y0; pos[o + 2] = z0; pos[o + 3] = x1; pos[o + 4] = y1; pos[o + 5] = z1; pos[o + 6] = x2; pos[o + 7] = y2; pos[o + 8] = z2;
    const flatTri = fz > 0.999995;
    for (let k = 0; k < 3; k++) {
      const i = k === 0 ? i0 : k === 1 ? i1 : i2, j = k === 0 ? j0 : k === 1 ? j1 : j2;
      let ax = fx, ay = fy, az = fz;
      if (!flatTri) { const sx = -gx(i, j), sy = -gy(i, j), sl = Math.hypot(sx, sy, 1), ux = sx / sl, uy = sy / sl, uz = 1 / sl; if (ux * fx + uy * fy + uz * fz > COS) { ax = ux; ay = uy; az = uz; } }
      nrm[o + k * 3] = ax; nrm[o + k * 3 + 1] = ay; nrm[o + k * 3 + 2] = az;
    }
    o += 9;
    if (through) {   // arka yüz aynı üçgenlemeyle (deliğin karşılığı açık kalır)
      pos[o] = x0; pos[o + 1] = y0; pos[o + 2] = -T; pos[o + 3] = x2; pos[o + 4] = y2; pos[o + 5] = -T; pos[o + 6] = x1; pos[o + 7] = y1; pos[o + 8] = -T;
      for (let k = 0; k < 3; k++) nrm[o + k * 3 + 2] = -1;
      o += 9;
    }
  };
  // 2. komşu iki satır fermuar gibi üçgenlenir: iki sıralı düğüm listesi, hangisinin sıradaki düğümü yakınsa oradan ilerlenir
  for (let r = 0; r + 1 < rows.length; r++) {
    const ja = rows[r], jb = rows[r + 1], A = keys[r], B = keys[r + 1];
    let a = 0, b = 0;
    while (a < A.length - 1 || b < B.length - 1) {
      if (b >= B.length - 1 || (a < A.length - 1 && A[a + 1] <= B[b + 1])) { tri(A[a], ja, A[a + 1], ja, B[b], jb); a++; }
      else { tri(A[a], ja, B[b + 1], jb, B[b], jb); b++; }
    }
  }
  // 3. yan yüzler: ön yüzün kenar yüksekliğinden arkaya
  const quad = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, nxn: number, nyn: number) => {
    if (z0 <= floor && z1 <= floor) return;
    const p = [x0, y0, z0, x1, y1, z1, x1, y1, -T, x0, y0, z0, x1, y1, -T, x0, y0, -T];
    for (let k = 0; k < 6; k++) { pos[o + k * 3] = p[k * 3]; pos[o + k * 3 + 1] = p[k * 3 + 1]; pos[o + k * 3 + 2] = p[k * 3 + 2]; nrm[o + k * 3] = nxn; nrm[o + k * 3 + 1] = nyn; }
    o += 18;
  };
  const K0 = keys[0], K1 = keys[keys.length - 1];
  for (let q = 0; q + 1 < K0.length; q++) quad(K0[q + 1] * cx, 0, z[K0[q + 1]], K0[q] * cx, 0, z[K0[q]], 0, -1);
  for (let q = 0; q + 1 < K1.length; q++) quad(K1[q] * cx, f.H, z[ny * N + K1[q]], K1[q + 1] * cx, f.H, z[ny * N + K1[q + 1]], 0, 1);
  for (let r = 0; r + 1 < rows.length; r++) {
    const ja = rows[r], jb = rows[r + 1];
    quad(0, ja * cy, z[ja * N], 0, jb * cy, z[jb * N], -1, 0);
    quad(f.W, jb * cy, z[jb * N + nx], f.W, ja * cy, z[ja * N + nx], 1, 0);
  }
  if (!through) {
    const p = [0, 0, -T, 0, f.H, -T, f.W, f.H, -T, 0, 0, -T, f.W, f.H, -T, f.W, 0, -T];
    for (let k = 0; k < 6; k++) { pos[o + k * 3] = p[k * 3]; pos[o + k * 3 + 1] = p[k * 3 + 1]; pos[o + k * 3 + 2] = p[k * 3 + 2]; nrm[o + k * 3 + 2] = -1; }
    o += 18;
  }
  return { pos: pos.subarray(0, o), nrm: nrm.subarray(0, o), tris: o / 9, ms: performance.now() - t0 };
}
/* ATÖLYE GÖRÜNÜŞÜ: ışık ağın köşe renklerine işlenir (sahnenin ışığı düz ve parlak — oyuklar seçilmez). Kesilmemiş ön yüz açık (kaplama), bıçağın
   değdiği her yer ham MDF rengi → "nereden ne alındı" ilk bakışta görünür. Aynı dil küçük resimlerde (shadeField). */
const LOOK = { face: [0.957, 0.937, 0.898], raw: [0.80, 0.655, 0.47], light: [-0.47, 0.57, 0.67] } as const;
const lookAt = (nx: number, ny: number, nz: number, z: number, out: Float32Array | number[], o: number): void => {
  const lam = Math.max(0, nx * LOOK.light[0] + ny * LOOK.light[1] + nz * LOOK.light[2]), cut = z < -0.02 || nz < 0.5;
  const k = (0.54 + 0.52 * lam) * (cut ? 1 - Math.min(0.22, -z / 45) : 1) * (nz < -0.5 ? 0.86 : 1), c = cut && nz > -0.5 ? LOOK.raw : LOOK.face;
  out[o] = c[0] * k; out[o + 1] = c[1] * k; out[o + 2] = c[2] * k;
};
/** Form çerçevesindeki ağdan çizilebilir geometri (atölye sahnesi): köşe renkleri = ışıklandırılmış görünüş (MeshBasicMaterial + vertexColors). */
export function meshGeometry(m: FormMesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = m.pos.length / 3, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) lookAt(m.nrm[i * 3], m.nrm[i * 3 + 1], m.nrm[i * 3 + 2], m.pos[i * 3 + 2], col, i * 3);
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}
/** Hücre boyu: `fine` atölyedeki sonuç · `scene` sahnedeki kapaklar · `sim` simülasyon (her karede yeniden) · `thumb` küçük resim. */
export type FormQuality = 'fine' | 'scene' | 'sim' | 'thumb';
export function cellOf(W: number, H: number, q: FormQuality, slow = false): number {
  const m = Math.max(W, H);
  if (q === 'thumb') return Math.max(1.2, m / 190);
  if (q === 'sim') return Math.max(0.9, Math.min(2, m / 520)) * (slow ? 1.4 : 1);
  if (q === 'fine') return Math.max(0.3, Math.min(0.75, m / 1700)) * (slow ? 1.6 : 1);
  return Math.max(0.5, Math.min(1.1, m / 1000)) * (slow ? 1.5 : 1);
}
export interface FormBuild { mesh: FormMesh; solve: FormSolve; field: Field; ms: number }
/** Form → ağ, verilen kapak ölçüsünde (tek çağrı: çöz + kes + ağ). */
export function buildForm(form: DoorForm, W: number, H: number, T: number, cutters: FormCutter[], q: FormQuality, slow = false): FormBuild {
  const t0 = performance.now(), solve = solveForm(form, W, H, T, cutters), field = carveField(newField(W, H, T, cellOf(W, H, q, slow)), solve);
  const mesh = fieldMesh(field, q === 'fine' ? 0.012 : 0.03);
  return { mesh, solve, field, ms: performance.now() - t0 };
}
/** KÜÇÜK RESİM: alanın üstten ışıklandırılmış görüntüsü (veri adresi). Tarayıcı dışında null. */
export function shadeField(f: Field, px = 132): string | null {
  if (typeof document === 'undefined') return null;
  const k = px / Math.max(f.W, f.H), w = Math.max(8, Math.round(f.W * k)), h = Math.max(8, Math.round(f.H * k)), cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'); if (!ctx) return null;
  const img = ctx.createImageData(w, h), N = f.nx + 1, at = (i: number, j: number) => f.z[Math.max(0, Math.min(f.ny, j)) * N + Math.max(0, Math.min(f.nx, i))];
  const c = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = Math.round((x + 0.5) / w * f.nx), j = Math.round((1 - (y + 0.5) / h) * f.ny), z = at(i, j), q = (y * w + x) * 4;
    const sx = -(at(i + 1, j) - at(i - 1, j)) / (2 * f.cx), sy = -(at(i, j + 1) - at(i, j - 1)) / (2 * f.cy), sl = Math.hypot(sx, sy, 1);
    if (z <= -f.T + 1e-3) { img.data[q] = 120; img.data[q + 1] = 113; img.data[q + 2] = 104; img.data[q + 3] = 255; continue; }   // boydan boya kesim
    lookAt(sx / sl, sy / sl, 1 / sl, z, c, 0);
    img.data[q] = Math.min(255, c[0] * 262); img.data[q + 1] = Math.min(255, c[1] * 262); img.data[q + 2] = Math.min(255, c[2] * 262); img.data[q + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}

// ═════════════════════════════════════════ 6. KÜTÜPHANE ═════════════════════════════════════════
export const DOOR_FORMS_ID = 'doorForms';
export const FORM_CUTTERS_ID = 'formCutters';
/** NEREYE: tıklanan kapaklar · modül · alt dolaplar · üst dolaplar · bütün sahne (Goker: "materialdeki gibi seçileni, alt dolapları, üst dolapları"). */
export type FormScope = 'click' | 'module' | 'base' | 'wall' | 'scene';
export const FORM_SCOPES: FormScope[] = ['click', 'module', 'base', 'wall', 'scene'];
export const FORM_SCOPE_LABEL: Record<FormScope, string> = { click: 'Click', module: 'Module', base: 'Base', wall: 'Wall', scene: 'All' };
export const FORM_SCOPE_SUB: Record<FormScope, string> = {
  click: 'the fronts you click in the scene, one by one', module: 'every front of the selected module — with none selected, of the module you click',
  base: 'every front of the cabinets standing on the floor', wall: 'every front of the cabinets hung on the wall', scene: 'every front in the scene',
};
/** ATÖLYE (kapak formu düzenleniyor — ana sahne atölyenin): taslak form · seçili işlem · aşama (sonuç / işlem çizimi / bıçak kesiti) · düzenlenen bıçak
 *  · çizim düzlemi · simülasyon (0…1; null = kapalı). */
export interface FormEdit {
  form: DoorForm; fresh: boolean; opId: string | null; stage: 'view' | 'draw' | 'knife';
  knife: FormCutter | null; knifeFresh: boolean; planeId: string | null; sim: number | null; playing: boolean; dirty: boolean;
}
interface FormsState {
  loaded: boolean; forms: DoorForm[]; cutters: FormCutter[];
  edit: FormEdit | null;
  /** elde tutulan form: sahnede tıklanan kapağa / modüle yerleşir (`id` null = formu kaldır) */ paint: { id: string | null; scope: 'click' | 'module' } | null;
  /** sahnedeki formlu kapakların ağı hazır oldu (yeniden çizim) */ geoVer: number; thumbVer: number;
}
export const useForms = create<FormsState>(() => ({ loaded: false, forms: [], cutters: [], edit: null, paint: null, geoVer: 0, thumbVer: 0 }));
/** Atölyeyi kaydetmeden kapatır (DoorFormsView kurar): çizim kapanırken / başka çizime geçilirken ProjectFile çağırır. */
export const formShopHooks: { close: (() => Promise<void>) | null } = { close: null };
export function formShopOpen(): boolean { return !!useForms.getState().edit; }
const fget = useForms.getState, fset = useForms.setState;
export const formById = (id: string | null | undefined, st = fget()): DoorForm | undefined => (id ? st.forms.find(f => f.id === id) : undefined);
export const setFormPaint = (p: FormsState['paint']) => fset({ paint: p });
export function saveForms(list: DoorForm[]): Promise<void> { fset({ forms: list }); return libraryPut('settings', { id: DOOR_FORMS_ID, list }); }
export function saveCutters(list: FormCutter[]): Promise<void> { fset({ cutters: list }); return libraryPut('settings', { id: FORM_CUTTERS_ID, list }); }
export function saveForm(f: DoorForm): Promise<void> {
  const list = fget().forms, next = { ...f, updatedAt: Date.now() };
  return saveForms(list.some(x => x.id === f.id) ? list.map(x => (x.id === f.id ? next : x)) : [...list, next]);
}
export function saveCutter(c: FormCutter): Promise<void> {
  const list = fget().cutters, next = { ...c, updatedAt: Date.now() };
  return saveCutters(list.some(x => x.id === c.id) ? list.map(x => (x.id === c.id ? next : x)) : [...list, next]);
}
export const deleteForm = (id: string): Promise<void> => saveForms(fget().forms.filter(f => f.id !== id));
export const deleteCutter = (id: string): Promise<void> => saveCutters(fget().cutters.filter(c => c.id !== id));
const freeName = (base: string, names: string[]) => { if (!names.includes(base)) return base; let n = 2; while (names.includes(`${base} ${n}`)) n++; return `${base} ${n}`; };
export function duplicateForm(id: string): Promise<void> {
  const st = fget(), src = st.forms.find(f => f.id === id); if (!src) return Promise.resolve();
  const c = clone(src), now = Date.now();
  return saveForms([...st.forms, { ...c, id: genId('dform'), name: freeName(src.name, st.forms.map(f => f.name)), ops: c.ops.map(o => ({ ...o, id: genId('fop') })), createdAt: now, updatedAt: now }]);
}
export const formCats = (forms: DoorForm[] = fget().forms): string[] => [...new Set(forms.map(f => f.cat.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
export const formsUsingCutter = (id: string, forms: DoorForm[] = fget().forms): DoorForm[] => forms.filter(f => f.ops.some(o => o.cutterId === id));
export function newCutter(): FormCutter { const now = Date.now(); return { id: genId('knife'), name: freeName('Knife', fget().cutters.map(c => c.name)), w: 30, h: 30, params: [], sk: null, createdAt: now, updatedAt: now }; }
export function newForm(cat = ''): DoorForm { const now = Date.now(); return { id: genId('dform'), name: freeName('Door form', fget().forms.map(f => f.name)), cat, w: 450, h: 720, t: 18, params: [], ops: [], createdAt: now, updatedAt: now }; }
export const newOp = (cutterId: string, mode: FormMode = 'sharp'): FormOp => ({ id: genId('fop'), cutterId, mode, depth: '5', sk: null });

// ───────── HAZIR KAYITLAR (ilk açılışta bir kez): beş bıçak + dört form — hepsi parametrik, düzenlenebilir ─────────
const bL = (v: number): SketchBind => ({ k: 'L', v }), bR = (v: number): SketchBind => ({ k: 'R', v }), bC = (v: number): SketchBind => ({ k: 'C', v }), bF = (e: string): SketchBind => ({ k: 'F', e });
/** Kapalı kırık çizgiden çizim adımı: köşe başına [x bağı, y bağı, bulge?]; koordinatlar bağlardan `w` × `h` ölçüsünde çözülür. */
function seedSketch(w: number, h: number, vars: Record<string, number>, v: Array<[SketchBind, SketchBind, number?]>): SketchFeature {
  const at = (b: SketchBind, size: number) => (b.k === 'F' ? evalExpr(b.e, vars) ?? 0 : b.k === 'L' ? b.v : b.k === 'R' ? size - b.v : b.k === 'C' ? size / 2 + b.v : size * b.v);
  const pts: PtBind[] = v.map(([x, y]) => ({ x, y }));
  return {
    id: genId('sk'), name: 'Drawing', timestamp: Date.now(), op: 'cut', depth: null, n: [0, 0, 1], u: [1, 0, 0], inset: 0, anchor: [0, 0], stretch: [false, false], baseSize: [w, h],
    shapes: [{ t: 'pline', closed: true, v: v.map(([x, y, b]) => ({ x: at(x, w), y: at(y, h), ...(b ? { b } : {}) })) }], mode: 'points', pts: [pts],
  };
}
const param = (name: string, expr: string): FormParam => ({ id: genId('fp'), name, expr });
function seedCutters(): FormCutter[] {
  const now = Date.now(), mk = (id: string, name: string, w: number, h: number, params: FormParam[], v: Array<[SketchBind, SketchBind, number?]>, i: number): FormCutter =>
    ({ id, name, w, h, params, sk: seedSketch(w, h, paramVars(params, { W: w, H: h }), v), createdAt: now + i, updatedAt: now + i });
  const K = Math.tan(Math.PI / 8);   // çeyrek yayın bulge değeri
  return [
    // V: uç ortada altta; koni boyu = yarıçap → 90°
    mk('knife-std-v90', 'V 90°', 32, 26, [param('CONE', 'W/2')], [[bC(0), bL(0)], [bR(0), bF('CONE')], [bR(0), bR(0)], [bL(0), bR(0)], [bL(0), bF('CONE')]], 0),
    mk('knife-std-flat', 'Flat Ø8', 8, 22, [], [[bL(0), bL(0)], [bR(0), bL(0)], [bR(0), bR(0)], [bL(0), bR(0)]], 1),
    // Top uç: alt yarım daire (yarıçap = W/2)
    mk('knife-std-ball', 'Ball R6', 12, 24, [], [[bL(0), bF('W/2'), 1], [bR(0), bF('W/2')], [bR(0), bR(0)], [bL(0), bR(0)]], 2),
    // Radüs: uçtan dışa içbükey çeyrek yay → kenarı / kanalın ağzını yuvarlar
    mk('knife-std-round', 'Round R6', 16, 22, [param('R', '6')], [[bC(0), bL(0), -K], [bF('W/2+R'), bF('R')], [bR(0), bF('R')], [bR(0), bR(0)], [bL(0), bR(0)], [bL(0), bF('R')], [bF('W/2-R'), bF('R'), -K]], 3),
    // Klasik (S profil): dışbükey + içbükey iki çeyrek yay, altta küçük düzlük
    mk('knife-std-ogee', 'Ogee', 28, 24, [param('FLAT', '2'), param('R', '5')],
      [[bF('W/2-FLAT'), bL(0)], [bF('W/2+FLAT'), bL(0), K], [bF('W/2+FLAT+R'), bF('R'), -K], [bF('W/2+FLAT+2*R'), bF('2*R')], [bR(0), bF('2*R')], [bR(0), bR(0)], [bL(0), bR(0)], [bL(0), bF('2*R')],
        [bF('W/2-FLAT-2*R'), bF('2*R'), -K], [bF('W/2-FLAT-R'), bF('R'), K]], 4),
  ];
}
function seedForms(): DoorForm[] {
  const now = Date.now(), W = 450, H = 720, T = 18;
  const frame = (m: string): Array<[SketchBind, SketchBind]> => [[bF(m), bF(m)], [bF(`W-${m}`), bF(m)], [bF(`W-${m}`), bF(`H-${m}`)], [bF(m), bF(`H-${m}`)]];
  const edge: Array<[SketchBind, SketchBind]> = [[bL(0), bL(0)], [bR(0), bL(0)], [bR(0), bR(0)], [bL(0), bR(0)]];
  const mk = (id: string, name: string, cat: string, params: FormParam[], ops: Array<[string, FormMode, string, Array<[SketchBind, SketchBind]>]>, i: number): DoorForm => {
    const vars = paramVars(params, { W, H, T });
    return { id, name, cat, w: W, h: H, t: T, params, ops: ops.map(([cutterId, mode, depth, v]) => ({ id: genId('fop'), cutterId, mode, depth, sk: seedSketch(W, H, vars, v) })), createdAt: now + i, updatedAt: now + i };
  };
  return [
    mk('dform-std-vframe', 'V frame', 'Modern', [param('M', 'min(60, W/4, H/4)')], [['knife-std-v90', 'sharp', '5', frame('M')]], 0),
    mk('dform-std-shaker', 'Shaker', 'Modern', [param('M', 'min(70, W/4, H/4)')], [['knife-std-flat', 'pocket', '4', frame('M')]], 1),
    mk('dform-std-classic', 'Classic frame', 'Classic', [param('M', 'min(55, W/4, H/4)')], [['knife-std-ogee', 'sharp', '7', frame('M')], ['knife-std-round', 'center', '4', edge]], 2),
    mk('dform-std-soft', 'Soft edge', 'Classic', [param('M', 'min(80, W/4, H/4)')], [['knife-std-round', 'center', '6', edge], ['knife-std-ball', 'center', '3', frame('M')]], 3),
  ];
}
/** KATALOG AÇILIŞI: kayıt hiç yoksa hazır bıçaklar ve formlar gelir. */
export async function loadFormLibrary(formsRec: { list?: DoorForm[] } | undefined, cuttersRec: { list?: FormCutter[] } | undefined): Promise<void> {
  if (Array.isArray(cuttersRec?.list)) fset({ cutters: cuttersRec!.list!.filter(c => c && c.id) }); else await saveCutters(seedCutters());
  if (Array.isArray(formsRec?.list)) fset({ forms: formsRec!.list!.filter(f => f && f.id) }); else await saveForms(seedForms());
  fset({ loaded: true });
}

// ═════════════════════════════════════════ 7. PANELE ATAMA ═════════════════════════════════════════
type St = ReturnType<typeof useAppStore.getState>;
let _doorMemo: { groups: unknown; vfs: Set<string> } | null = null;
/** Kapak grubu üyesi panellerin VF'leri (kapak + çekmece önü). */
function doorVfs(st: St): Set<string> {
  if (_doorMemo?.groups !== st.doorGroups) _doorMemo = { groups: st.doorGroups, vfs: new Set(st.doorGroups.filter(g => !g.bay).flatMap(g => g.memberVfIds)) };
  return _doorMemo.vfs;
}
export const isDoorPanel = (p: Shape, st: St = useAppStore.getState()): boolean => p.type === 'panel' && doorVfs(st).has(String(p.parameters?.virtualFaceId ?? ''));
/** FORM ALABİLİR (Goker: "bütün panellerde form alabilir seçeneği olsun, door panel tipinde default seçili gelmeli"): panelin kendi seçimi;
 *  seçilmemişse kapak / çekmece önünde açık, öbür panellerde kapalı. */
export const takesForm = (p: Shape, st: St = useAppStore.getState()): boolean => (typeof p.parameters?.takesForm === 'boolean' ? p.parameters.takesForm : isDoorPanel(p, st));
export const panelFormId = (p: Shape | undefined | null): string | null => (typeof p?.parameters?.formId === 'string' ? p.parameters.formId : null);
export function setTakesForm(panelId: string, on: boolean): void {
  const st = useAppStore.getState(), p = shapeById(panelId, st.shapes); if (!p) return;
  st.updateShape(panelId, { parameters: { ...p.parameters, takesForm: on } });
}
const isWallBody = (b: Shape): boolean => { const bb = localBboxOf(b.geometry); return (b.position?.[1] ?? 0) + (bb?.min.y ?? 0) >= 900; };
/** Modül: çekmece kasası ev sahibi dolaba çıkar. */
const hostOf = (s: Shape, st: St): Shape | undefined => (s.type === 'panel' ? bodyOfPanel(s, st) : shapeById(String(s.parameters?.drawerHost ?? s.id), st.shapes) ?? s);
const bodyOfPanel = (p: Shape, st: St): Shape | undefined => { const own = shapeById(String(p.parameters?.parentShapeId ?? ''), st.shapes); return own ? shapeById(String(own.parameters?.drawerHost ?? own.id), st.shapes) ?? own : undefined; };
/** Kapsamdaki form alabilen paneller. `bodyId`: "module"de seçili modül yerine bu gövde (sahnede tıklanan). */
export function formTargets(scope: FormScope, st: St = useAppStore.getState(), bodyId?: string): Shape[] {
  if (scope === 'click') return [];
  const all = st.shapes.filter(p => p.type === 'panel' && takesForm(p, st));
  if (scope === 'scene') return all;
  if (scope === 'base' || scope === 'wall') return all.filter(p => { const b = bodyOfPanel(p, st); return !!b && isWallBody(b) === (scope === 'wall'); });
  const sel = bodyId ? undefined : st.selectedShapeId ? shapeById(st.selectedShapeId, st.shapes) : undefined, id = bodyId ?? (sel ? hostOf(sel, st)?.id ?? '' : '');
  return id ? all.filter(p => bodyOfPanel(p, st)?.id === id) : [];
}
/** Formu panellere yazar (`formId` null = kaldır). Yalnız kayıt: geometri değişmez, üretim yok — sahne ağı kendisi yeniler. */
export function putForm(panelIds: string[], formId: string | null): number {
  const ids = new Set(panelIds); if (!ids.size) return 0;
  let n = 0;
  useAppStore.setState(s => ({ shapes: s.shapes.map(p => {
    if (!ids.has(p.id) || panelFormId(p) === formId) return p;
    n++;
    const parameters = { ...p.parameters }; if (formId) parameters.formId = formId; else delete parameters.formId;
    return { ...p, parameters };
  }) }));
  return n;
}
export const applyForm = (scope: FormScope, formId: string | null, bodyId?: string): number => putForm(formTargets(scope, useAppStore.getState(), bodyId).map(p => p.id), formId);
/** Sahnede vurulan şekil → form hedefi: form alabilen panelse o panel; değilse modülü. */
export function formTargetOfShape(shapeId: string, st: St = useAppStore.getState()): { panel: Shape | null; bodyId: string } | null {
  const sh = shapeById(shapeId, st.shapes); if (!sh) return null;
  const body = hostOf(sh, st);
  if (!body) return null;
  return { panel: sh.type === 'panel' && takesForm(sh, st) ? sh : null, bodyId: body.id };
}
export const formUseCount = (id: string, shapes: Shape[] = useAppStore.getState().shapes): number => shapes.reduce((n, p) => n + (p.type === 'panel' && p.parameters?.formId === id ? 1 : 0), 0);

// ═════════════════════════════════════════ 8. SAHNEDEKİ KAPAĞIN AĞI ═════════════════════════════════════════
/* Formlu panel sahnede kendi levhası yerine bu ağla çizilir (Scene.PanelDrawing): ön yüz form, yanlar ön yüzün kenarını izler, arka düz.
   Panelin motordaki geometrisine DOKUNULMAZ (komşuluk, menteşe / kulp delikleri, ölçüler levhadan okunur). Ağ panelin kendi koordinatındadır.
   Aynı form + aynı ölçü tek kez hesaplanır; hesap sahneyi bekletmez (boşta, sırayla) — hazır olana dek kapak düz görünür. */
const _base = new Map<string, FormMesh | null>();          // form | ölçü → form çerçevesinde ağ (null: hesaplanıyor)
const _queue: Array<{ key: string; run: () => FormMesh }> = [];
let _pump = false;
function pump(): void {
  if (_pump) return;
  _pump = true;
  const tick = () => {
    const t0 = performance.now();
    while (_queue.length && performance.now() - t0 < 24) { const job = _queue.shift()!; try { _base.set(job.key, job.run()); } catch (e) { console.warn('[YAGO][FORM] kapak ağı kurulamadı:', e); _base.delete(job.key); } }
    fset(s => ({ geoVer: s.geoVer + 1 }));
    if (_queue.length) setTimeout(tick, 0); else _pump = false;
  };
  setTimeout(tick, 0);
}
const _panelGeo = new WeakMap<THREE.BufferGeometry, { key: string; geo: THREE.BufferGeometry }>();
const _fill = new WeakMap<THREE.BufferGeometry, number>();
/** Ağın hacmi / sınırlayan kutunun hacmi (üçgenlerin orijine göre işaretli dörtyüzlü toplamı). */
function slabFill(g: THREE.BufferGeometry, boxVol: number): number {
  let f = _fill.get(g);
  if (f === undefined) {
    const p = g.getAttribute('position') as THREE.BufferAttribute | undefined, ix = g.getIndex(), n = ix ? ix.count : p?.count ?? 0;
    let v = 0;
    if (p) for (let i = 0; i + 2 < n; i += 3) {
      const a = ix ? ix.getX(i) : i, b = ix ? ix.getX(i + 1) : i + 1, c = ix ? ix.getX(i + 2) : i + 2;
      v += p.getX(a) * (p.getY(b) * p.getZ(c) - p.getZ(b) * p.getY(c)) - p.getY(a) * (p.getX(b) * p.getZ(c) - p.getZ(b) * p.getX(c)) + p.getZ(a) * (p.getX(b) * p.getY(c) - p.getY(b) * p.getX(c));
    }
    f = boxVol > 1e-6 ? Math.abs(v) / 6 / boxVol : 0;
    _fill.set(g, f);
  }
  return f;
}
/** Panelin form ağı; form yoksa / panel form almıyorsa / dikdörtgen değilse / henüz hazır değilse null (levha çizilir). */
export function panelFormGeometry(panel: Shape, st: St = useAppStore.getState()): THREE.BufferGeometry | null {
  const F = fget(), form = formById(panelFormId(panel), F), src = panel.geometry as THREE.BufferGeometry | undefined;
  if (!form || !form.ops.length || !src || !takesForm(panel, st)) return null;
  const bb = localBboxOf(src); if (!bb) return null;
  const size = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z], na = size[0] <= size[1] && size[0] <= size[2] ? 0 : size[1] <= size[2] ? 1 : 2;
  const { u: ua, v: va } = planeAxes(na as 0 | 1 | 2), W = Math.round(size[ua] * 10) / 10, H = Math.round(size[va] * 10) / 10, T = Math.round(size[na] * 10) / 10;
  if (W < 30 || H < 30 || T < 3 || T > 80) return null;
  // Biçim verilmiş (dikdörtgen olmayan / eğik duran) panel: levhanın hacmi kutusunu doldurmuyorsa form uygulanmaz (delikler birkaç yüzde eksiltir).
  if (slabFill(src, size[0] * size[1] * size[2]) < 0.9) return null;
  const used = [...new Set(form.ops.map(o => o.cutterId))].map(id => F.cutters.find(c => c.id === id)).filter((c): c is FormCutter => !!c);
  const key = `${form.id}|${form.updatedAt}|${used.map(c => `${c.id}:${c.updatedAt}`).join(',')}|${W}|${H}|${T}`;
  // DIŞ yön: kapak grubunun yönü; öbür panellerde gövdenin ortasından dışarı.
  const vfId = String(panel.parameters?.virtualFaceId ?? ''), g = st.doorGroups.find(x => !x.bay && x.memberVfIds.includes(vfId)), parent = shapeById(String(panel.parameters?.parentShapeId ?? ''), st.shapes);
  const mid = [(bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2], pb = parent ? localBboxOf(parent.geometry) : null, pc = pb ? [(pb.min.x + pb.max.x) / 2, (pb.min.y + pb.max.y) / 2, (pb.min.z + pb.max.z) / 2] : mid;
  const ns = g && g.axis === na ? (g.side > 0 ? 1 : -1) : mid[na] >= pc[na] ? 1 : -1;
  // ekranda SAĞA (us) ve YUKARI (vs): kapak kartının / kulpların sözleşmesi (HingeService.solveHandles)
  const L = (na === 2 && ns < 0) || (na === 0 && ns > 0) ? 1 : -1, us = -L, vs = na === 1 && ns > 0 ? -1 : 1, pkey = `${key}|${na}${ns}${us}${vs}|${bb.min.x},${bb.min.y},${bb.min.z}`;
  const hit = _panelGeo.get(src);
  if (hit?.key === pkey) return hit.geo;
  const base = _base.get(key);
  if (base === undefined) {
    _base.set(key, null);
    if (_base.size > 160) for (const k of [..._base.keys()].slice(0, 40)) _base.delete(k);
    const cutters = F.cutters, slow = slowDevice();
    _queue.push({ key, run: () => buildForm(form, W, H, T, cutters, 'scene', slow).mesh });
    pump();
    return hit?.geo ?? null;   // ölçü değişirken eski ağ bir an daha durur
  }
  if (!base) return hit?.geo ?? null;
  // form çerçevesi → panel koordinatı: P = O + x·us·e_ua + y·vs·e_va + z·ns·e_na
  const lo = [bb.min.x, bb.min.y, bb.min.z], hi = [bb.max.x, bb.max.y, bb.max.z], O = [0, 0, 0];
  O[ua] = us > 0 ? lo[ua] : hi[ua]; O[va] = vs > 0 ? lo[va] : hi[va]; O[na] = ns > 0 ? hi[na] : lo[na];
  const n = base.pos.length / 3, P = new Float32Array(n * 3), Nn = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3).fill(1), relief = new Float32Array(n * 4);
  // el yönü: (us·e_ua) × (vs·e_va) = ±ns·e_na → eksi ise üçgenler ters çevrilir
  const eu = [0, 0, 0], ev = [0, 0, 0]; eu[ua] = us; ev[va] = vs;
  const cz = [eu[1] * ev[2] - eu[2] * ev[1], eu[2] * ev[0] - eu[0] * ev[2], eu[0] * ev[1] - eu[1] * ev[0]], swap = cz[na] * ns < 0;
  const grain = panel.parameters?.arrowRotated ? Math.max(ua, va) : Math.min(ua, va), other = grain === ua ? va : ua;   // desen ekseni (MaterialService.ensurePanelUV ile aynı kural)
  for (let i = 0; i < n; i++) {
    const s = swap ? i - (i % 3) + [0, 2, 1][i % 3] : i, x = base.pos[s * 3], y = base.pos[s * 3 + 1], z = base.pos[s * 3 + 2], p = [0, 0, 0], q = [0, 0, 0];
    p[ua] = O[ua] + x * us; p[va] = O[va] + y * vs; p[na] = O[na] + z * ns;
    q[ua] = base.nrm[s * 3] * us; q[va] = base.nrm[s * 3 + 1] * vs; q[na] = base.nrm[s * 3 + 2] * ns;
    P[i * 3] = p[0]; P[i * 3 + 1] = p[1]; P[i * 3 + 2] = p[2]; Nn[i * 3] = q[0]; Nn[i * 3 + 1] = q[1]; Nn[i * 3 + 2] = q[2];
    const a0 = Math.abs(q[0]), a1 = Math.abs(q[1]), a2 = Math.abs(q[2]), dom = a0 >= a1 && a0 >= a2 ? 0 : a1 >= a2 ? 1 : 2, r = [p[0] - lo[0], p[1] - lo[1], p[2] - lo[2]];
    if (dom === na) { uv[i * 2] = r[grain]; uv[i * 2 + 1] = r[other]; } else if (dom === other) { uv[i * 2] = r[grain]; uv[i * 2 + 1] = r[na]; } else { uv[i * 2] = r[other]; uv[i * 2 + 1] = r[na]; }
    // KABARTMA: ön yüzün eğimli yerleri koyulaşır (eğim arttıkça), kapağın kendi çerçevesinde sol üstten gelen ışığa sırtını dönenler daha çok, ışığa
    // bakanlar açılır; oyuk tabanı hafif koyudur. Sonuç tek değerdir: artı = saydam siyah, eksi = saydam beyaz (koyu renkli kapakta parlak kenar).
    const fz = base.nrm[s * 3 + 2];
    if (fz > 0.3) {
      const d = Math.max(0, base.nrm[s * 3] * LOOK.light[0] + base.nrm[s * 3 + 1] * LOOK.light[1] + fz * LOOK.light[2]) - LOOK.light[2];
      const net = (1 - fz) * 0.55 + (z < -0.02 ? Math.min(0.09, -z / 80) : 0) - d * (d > 0 ? 0.55 : 0.5);
      if (net < 0) { relief[i * 4] = relief[i * 4 + 1] = relief[i * 4 + 2] = 1; relief[i * 4 + 3] = Math.min(0.45, -net); } else relief[i * 4 + 3] = Math.min(0.42, net);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  // Kabartma katmanı: aynı köşeler, saydam siyah / beyaz (sahnenin ışığı düz ve parlaktır — form yalnız normallerle seçilmez; doku / renk altta aynen kalır).
  const shade = new THREE.BufferGeometry();
  shade.setAttribute('position', geo.getAttribute('position')); shade.setAttribute('color', new THREE.BufferAttribute(relief, 4));
  shade.boundingBox = geo.boundingBox; shade.boundingSphere = geo.boundingSphere;
  geo.userData.relief = shade;
  (hit?.geo.userData.relief as THREE.BufferGeometry | undefined)?.dispose();
  hit?.geo.dispose();
  _panelGeo.set(src, { key: pkey, geo });
  return geo;
}
/** Küçük resimler (katalog kutucukları): form başına bir kez, boşta. */
const _thumbs = new Map<string, string | null>();
export function formThumb(form: DoorForm): string | null {
  const F = fget(), key = `${form.id}|${form.updatedAt}|${F.cutters.map(c => c.updatedAt).join(',')}`, hit = _thumbs.get(key);
  if (hit !== undefined) return hit;
  _thumbs.set(key, null);
  setTimeout(() => {
    try { const s = solveForm(form, form.w, form.h, form.t, fget().cutters); _thumbs.set(key, shadeField(carveField(newField(form.w, form.h, form.t, cellOf(form.w, form.h, 'thumb')), s))); }
    catch (e) { console.warn('[YAGO][FORM] küçük resim kurulamadı:', e); }
    fset(s => ({ thumbVer: s.thumbVer + 1 }));
  }, 0);
  return null;
}
/** Sahnedeki panel bileşeni için: formu olan panelde ağ (hazır olunca / kütüphane değişince yeniden çizilir), formsuz panelde hiçbir şeye abone olmaz. */
export function usePanelFormGeometry(panel: Shape): THREE.BufferGeometry | null {
  const fid = panelFormId(panel);
  useForms(s => (fid ? s.geoVer : 0));
  useForms(s => (fid ? s.forms : null));
  useForms(s => (fid ? s.cutters : null));
  useAppStore(s => (fid ? s.doorGroups : null));
  return fid ? panelFormGeometry(panel) : null;
}
