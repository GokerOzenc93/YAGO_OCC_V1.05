/* KAPAK FORMLARI (Goker, 28 Ara 2026: "kapak formlarını detaylı parametrik şekilde tasarlamak … bıçağı süpürme işlemi olabildiğince optimize
   ve hızlı olmalı, bir kere modeli oluşturunca model hızlı bir şekilde parametrik davranmalı").

   BIÇAK   Kesiti çizilir (temsili kutunun ön yüzünde; eksen = kutunun dikey ortası, uç = çizimin en alt noktası). Döndüğü için panelde bıraktığı iz
           yalnız eksene uzaklığa bağlıdır: h(r) = o yarıçapta bıçağın en alt noktası (dıştan içe en küçük → oyuk bıçak da doğru iz bırakır).
   İŞLEM   Çizim (Sketch adımı biçiminde: nokta bağları + kenar ölçüleri → her kapak ölçüsünde yeniden çözülür) + bıçak + derinlik + NASIL:
           çizgi üstü · içi · dışı · sivri köşe (içten, köşelerde bıçak yükselerek çıkar) · tarama (kapalı alanın içi, bıçak çapına göre adım).
           Bir ÇİZİME birden çok işlem bağlanır (FormOp.from) ve her işlem çizimin istediği ÇİZGİLERİNDE gider (FormOp.lines): aynı ofset çizgisi bir
           bıçakla taranıp başka bir bıçakla başka derinlikte ortasından gidilebilir.
   SÜPÜRME Katı gövde (B-Rep / ağ boolean) YOK. Panel bir YÜKSEKLİK ALANIDIR: takım yolunun her parçası için z = min(z, uç + h(uzaklık)).
           Her düğüm yüksekliğinin yanında o kesimin EĞİMİNİ, en yakın DİK KENARINA uzaklığını ve DAMGASINI (hangi parça kesti) taşır. Düğümler eşit
           aralıklı değildir: bıçağın geçtiği kuşaklarda sık, düz yerde seyrek (gridFor). Kapak ölçüsü değişince yalnız bu yeniden hesaplanır.
           Simülasyon aynı işlemin yarıda kesilmişidir. Sivri köşe gönye olarak işlenir (carveCorner), yükselen geçiş damga damga değil süpürülerek.
   AĞ      Köşeler ızgara düğümlerinde değil HÜCRELERİN İÇİNDEDİR (dual contouring): kırık çizginin geçtiği hücrede köşe tam çizginin üstüne, üç yüzeyin
           buluştuğu hücrede köşe noktasına oturur; dik kenarda ikiye ayrılır (üst + alt → gerçek dik duvar). Çaprazda / yayda basamak YOKTUR.
           Sadeleştirme: aynı satırlar birleşir, satır içinde doğrusal giden köşeler atılır, komşu satırlar fermuar gibi üçgenlenir → çatlaksız.
           Yan yüzler ön yüzün kenar yüksekliğini izler (kenar profili), boydan boya kesim deliktir. Ağla birlikte DETAY ÇİZGİLERİ çıkar (kırıklar,
           duvar kenarları): sahne bunları çok ince, belli belirsiz çizer.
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
export interface FormOp {
  id: string; cutterId: string; mode: FormMode; depth: string; step?: number; sk: SketchFeature | null;
  /** ORTAK ÇİZİM (Goker, 28 Ara 2026: "bir çizgiye birden fazla işlem atayabileyim … ayrı bıçakla ayrı derinliklerde"): çizimi taşıyan işlemin kimliği —
   *  bu işlemin kendi `sk`si yoktur (null), o işlemin çizimiyle çalışır. Çizimin sahibinde alan yoktur. */
  from?: string;
  /** Çizimin hangi çizgilerinde gider (çizgi kimlikleri — sketchLineIds). Yoksa: hepsinde, sonradan çizilenler dahil. */
  lines?: string[];
}
/** KAPAK FORMU: temsili ölçü (tasarlanırken görülen), parametreler, işlemler (sırayla). */
export interface DoorForm { id: string; name: string; cat: string; w: number; h: number; t: number; params: FormParam[]; ops: FormOp[]; createdAt: number; updatedAt: number }

/** Çizimin çizgi kimlikleri (sıra = shapes). Kimliksiz eski çizimde sıra numarası. */
export const sketchLineIds = (sk: SketchFeature): string[] => sk.shapes.map((_, i) => sk.ids?.[i] ?? `l${i}`);
/** İşlemin çizimini taşıyan işlem (çoğu zaman kendisi). */
export const drawOwner = (ops: FormOp[], op: FormOp): FormOp => (op.from ? ops.find(o => o.id === op.from) ?? op : op);
export const opSketch = (ops: FormOp[], op: FormOp): SketchFeature | null => drawOwner(ops, op).sk;
/** Aynı çizimi kullanan işlemler (kendisi dahil, sırayla). */
export const sameDrawing = (ops: FormOp[], op: FormOp): FormOp[] => { const id = drawOwner(ops, op).id; return ops.filter(o => o.id === id || o.from === id); };
/** Aynı çizime bir işlem daha: yeni işlem o çizimin son işleminin arkasına girer. */
export function addToDrawing(ops: FormOp[], op: FormOp, add: FormOp): FormOp[] {
  const g = sameDrawing(ops, op), at = ops.indexOf(g[g.length - 1]) + 1;
  return [...ops.slice(0, at), { ...add, sk: null, from: drawOwner(ops, op).id }, ...ops.slice(at)];
}
/** İşlemi siler. Çizimin sahibi silinirse çizim, onu kullanan ilk işleme geçer (öbürleri artık ona bakar). */
export function removeOp(ops: FormOp[], id: string): FormOp[] {
  const gone = ops.find(o => o.id === id), heir = gone ? ops.find(o => o.from === id) : undefined, rest = ops.filter(o => o.id !== id);
  if (!gone || !heir) return rest;
  return rest.map(o => { if (o.from !== id) return o; if (o.id !== heir.id) return { ...o, from: heir.id }; const n = { ...o, sk: gone.sk }; delete n.from; return n; });
}
/** Sırayı değiştirir: önce aynı çizimin işlemleri arasında; ucundaysa çizimin bütün işlemleri birlikte komşu çizimin öbür yanına geçer. */
export function moveOp(ops: FormOp[], id: string, d: -1 | 1): FormOp[] {
  const op = ops.find(o => o.id === id); if (!op) return ops;
  const groups: FormOp[][] = [];
  for (const o of ops) if (!groups.some(g => g.includes(o))) groups.push(sameDrawing(ops, o));
  const gi = groups.findIndex(g => g.includes(op)), g = groups[gi], i = g.indexOf(op), j = i + d;
  if (j >= 0 && j < g.length) [g[i], g[j]] = [g[j], g[i]];
  else if (gi + d >= 0 && gi + d < groups.length) [groups[gi], groups[gi + d]] = [groups[gi + d], groups[gi]];
  return groups.flat();
}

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
/** h[k] = k·dr yarıçapında bıçağın uçtan yüksekliği (dıştan içe en küçük). `prof`: torna kesiti (r, z) — sahnedeki bıçak modeli.
 *  KESİM İÇİN iz parça parça doğrusaldır ve DİK KENARI sıçrama olarak taşır (yokuş olarak değil): k. aralıkta ([k·dr, (k+1)·dr)) yükseklik
 *  hv[k] + hs[k]·(d − k·dr); aralıkta dik kenar varsa (wr[k] = yarıçapı) ondan sonrası hv2[k] + hs2[k]·(d − wr[k]). nw[k] = k·dr'den sonraki ilk dik
 *  kenarın yarıçapı (en dışta bıçağın yarıçapı) → her düğüm "duvarıma şu kadar var" bilgisini alır, ağ duvarı tam yerinde ve dimdik kurar. */
export interface CutterLut {
  key: string; r: number; dr: number; h: Float32Array; top: number; prof: [number, number][];
  hv: Float32Array; hs: Float32Array; wr: Float32Array; hv2: Float32Array; hs2: Float32Array; nw: Float32Array;
  /** nws[k] = 1: nw[k]'deki dik kenar çok dik bir YOKUŞUN ortasındaki duvardır (iki yanı da dik yüzey — kenarı pürüzsüz görünür, detay çizgisi almaz) */ nws: Uint8Array;
}
const LUT_DR = 0.05, STEEP = 3;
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
  const ax = c.w / 2, lines: { x: number; y: number }[][] = [];
  let tip = Infinity, top = -Infinity, R = 0;
  for (const s of shapes) {
    const pts = tessellate(s, Math.PI / 120);
    lines.push(pts);
    for (const p of pts) { tip = Math.min(tip, p.y); top = Math.max(top, p.y); R = Math.max(R, Math.abs(p.x - ax)); }
  }
  if (!lines.some(l => l.length > 1) || R < 0.2 || top - tip < 0.2) return 'The knife drawing is too small';
  // Kesit → (eksene uzaklık, uçtan yükseklik) parçaları, r0 ≤ r1; ekseni geçen parça eksende bölünür.
  const segs: number[] = [], put = (r0: number, y0: number, r1: number, y1: number) => { if (r0 <= r1) segs.push(r0, y0, r1, y1); else segs.push(r1, y1, r0, y0); };
  for (const pts of lines) for (let i = 0; i + 1 < pts.length; i++) {
    const ra = pts[i].x - ax, rb = pts[i + 1].x - ax, ya = pts[i].y - tip, yb = pts[i + 1].y - tip;
    if (ra * rb < 0) { const ym = ya + (yb - ya) * ra / (ra - rb); put(Math.abs(ra), ya, 0, ym); put(0, ym, Math.abs(rb), yb); } else put(Math.abs(ra), ya, Math.abs(rb), yb);
  }
  const dr = LUT_DR, K = Math.floor(R / dr + 1e-7), h = new Float32Array(K + 4).fill(Infinity);
  // İz, aralık noktalarında TAM okunur (en yakın aralığa yuvarlama yok → eğim gürültüsüz, yüzey normalleri pürüzsüz).
  for (let i = 0; i < segs.length; i += 4) {
    const r0 = segs[i], y0 = segs[i + 1], r1 = segs[i + 2], y1 = segs[i + 3], w = r1 - r0;
    for (let k = Math.max(0, Math.ceil(r0 / dr - 1e-7)); k <= K && k * dr <= r1 + 1e-7; k++) { const y = w > 1e-9 ? y0 + (y1 - y0) * Math.max(0, Math.min(1, (k * dr - r0) / w)) : Math.min(y0, y1); if (y < h[k]) h[k] = y; }
    for (let e = 0; e < 2; e++) { const b = Math.min(K, Math.floor(segs[i + e * 2] / dr + 1e-7)), y = segs[i + e * 2 + 1]; if (y < h[b]) h[b] = y; }   // köşeler: aralık noktaları arasındaki dip
  }
  for (let k = K - 1; k >= 0; k--) if (h[k + 1] < h[k]) h[k] = h[k + 1];   // dıştan içe en küçük: o yarıçapın dışındaki her nokta içini de keser
  /** İzin herhangi bir yarıçaptaki değeri (o yarıçaptan dışarıdaki en alçak nokta). */
  const env = (r: number): number => {
    let m = Infinity;
    for (let i = 0; i < segs.length; i += 4) {
      const r0 = segs[i], y0 = segs[i + 1], r1 = segs[i + 2], y1 = segs[i + 3];
      if (r1 < r) continue;
      if (y1 < m) m = y1;
      if (r0 >= r) { if (y0 < m) m = y0; } else { const y = y0 + (y1 - y0) * (r - r0) / (r1 - r0); if (y < m) m = y; }
    }
    return m;
  };
  // DİK KENARLAR: kesitin düşey parçaları, izde gerçekten sıçrama bırakıyorsa (içi alçak, dışı yüksek).
  // Düşey parça duvardır: uzunsa (≥ 0,6 mm) ya da iki ucu da köşeyse. Yayın düşey teğetinden geçen kısa kirişler duvar DEĞİLDİR (yüzey orada pürüzsüz döner).
  const cand: number[] = [];
  for (const pts of lines) for (let i = 0; i + 1 < pts.length; i++) {
    const ex = pts[i + 1].x - pts[i].x, ey = pts[i + 1].y - pts[i].y;
    if (Math.abs(ex) >= 0.004 || Math.abs(ey) <= 0.04) continue;
    const sharp = (a: number, b: number, c: number): boolean => { if (a < 0 || c >= pts.length) return true; const ux = pts[b].x - pts[a].x, uy = pts[b].y - pts[a].y, vx = pts[c].x - pts[b].x, vy = pts[c].y - pts[b].y, lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy); return lu < 1e-9 || lv < 1e-9 || (ux * vx + uy * vy) / (lu * lv) < 0.985; };
    if (Math.abs(ey) >= 0.6 || (sharp(i - 1, i, i + 1) && sharp(i, i + 1, i + 2))) cand.push(Math.abs((pts[i].x + pts[i + 1].x) / 2 - ax));
  }
  cand.sort((a, b) => a - b);
  const walls: { r: number; lo: number; hi: number }[] = [];
  for (const r of cand) {
    if (r < 0.03 || r > R - 0.01 || (walls.length && r - walls[walls.length - 1].r < 0.02)) continue;
    const lo = env(r - 0.002), hi = env(r + 0.002);
    if (hi - lo > 0.03) walls.push({ r, lo, hi });
  }
  const yR = env(R - 1e-6), hv = new Float32Array(K + 1), hs = new Float32Array(K + 1), wr = new Float32Array(K + 1).fill(Infinity), hv2 = new Float32Array(K + 1), hs2 = new Float32Array(K + 1), nw = new Float32Array(K + 2), nws = new Uint8Array(K + 2), soft = new Uint8Array(K + 1);
  for (let k = K + 1; k < h.length; k++) h[k] = yR;   // bıçağın yarıçapından sonrası: ara değer sonlu kalsın (kesim yarıçapı `r` ile sınırlanır)
  let wi = 0;
  for (let k = 0; k <= K; k++) {
    const a = k * dr, b = a + dr;
    while (wi < walls.length && walls[wi].r < a) wi++;
    const w = wi < walls.length && walls[wi].r < b && k < K ? walls[wi] : null;
    hv[k] = h[k];
    if (k === K) hs[k] = R - a > 1e-6 ? Math.max(0, (yR - h[k]) / (R - a)) : 0;
    else if (w) { hs[k] = w.r - a > 1e-6 ? Math.max(0, (w.lo - h[k]) / (w.r - a)) : 0; wr[k] = w.r; hv2[k] = w.hi; hs2[k] = b - w.r > 1e-6 ? Math.max(0, (h[k + 1] - w.hi) / (b - w.r)) : 0; }
    else hs[k] = Math.max(0, (h[k + 1] - h[k]) / dr);
  }
  // ÇOK DİK YOKUŞ (yayın düşey teğeti, köşe yuvarlağının kenarı …): hücreler bunu çözemez — yokuş bir hücreye yayılır, çaprazda basamaklanırdı. Dar
  // (≤ 0,6 mm) ve eğimi STEEP'i aşan kuşak, iki yanı STEEP eğimli yokuş + ortasında dik duvar olarak taşınır: yüzey en çok kuşağın yarısı kadar
  // (≤ 0,3 mm) yana kayar, kenarı her çözünürlükte düz ve keskin çıkar. Kuşak eksende başlıyorsa / bıçağın kenarında bitiyorsa duvar o uçtadır.
  const lastA = K * dr, sl = (k: number) => (k < K ? (h[k + 1] - h[k]) / dr : R - lastA > 1e-6 ? (yR - h[K]) / (R - lastA) : 0), at = (k: number) => (k > K ? yR : h[k]), rad = (k: number) => (k > K ? R : k * dr);
  for (let k = 0; k <= K;) {
    if (!(sl(k) > STEEP) || Number.isFinite(wr[k])) { k++; continue; }
    let e = k; while (e <= K && sl(e) > STEEP && !Number.isFinite(wr[e])) e++;   // kuşak: [k, e) aralıkları, yarıçap ra … rb
    const ka = k, ra = rad(ka), rb = rad(e), ya = at(ka), yb = at(e);
    k = e;
    if (rb - ra > 0.6 || yb - ya - STEEP * (rb - ra) < 0.03) continue;
    const rw = ka === 0 ? 0 : e > K ? R : (ra + rb) / 2;
    for (let c = ka; c < e; c++) {
      const a = c * dr, b = Math.min(R, a + dr);
      hs[c] = STEEP;
      if (b <= rw + 1e-9) hv[c] = ya + STEEP * (a - ra);                    // duvarın solu
      else if (a >= rw - 1e-9 && !(rw > 0 && Math.abs(a - rw) < 1e-9)) hv[c] = yb - STEEP * (rb - a);   // duvarın sağı
      else { hv[c] = ya + STEEP * (a - ra); wr[c] = rw; hv2[c] = yb - STEEP * (rb - rw); hs2[c] = STEEP; soft[c] = 1; }   // duvar bu aralıkta
    }
  }
  nw[K + 1] = R;
  for (let k = K; k >= 0; k--) { const own = Number.isFinite(wr[k]); nw[k] = own ? wr[k] : nw[k + 1]; nws[k] = own ? soft[k] : nws[k + 1]; }
  // Torna kesiti: iz + dik kenar + sap (sahnede bıçak modeli).
  const prof: [number, number][] = [];
  let last = -1;
  for (let k = 0; k <= K; k++) { const z = h[k]; if (k === 0 || k === K || Math.abs(z - last) > 0.04 || k % 6 === 0) { prof.push([k * dr, z]); last = z; } }
  const hTop = Math.max(top - tip, yR + 1), shank = Math.max(2, Math.min(R * 0.55, 6));
  if (R - K * dr > 1e-4) prof.push([R, yR]);
  prof.push([R, hTop], [shank, hTop + 1], [shank, hTop + Math.max(18, R * 1.6)], [0, hTop + Math.max(18, R * 1.6)]);
  return { key, r: R, dr, h, top: hTop, prof, hv, hs, wr, hv2, hs2, nw, nws };
}
/** Uç `depth` kadar gömülüyken bıçağın panel YÜZEYİNDEKİ yarıçapı (kesimin yüzeydeki yarı genişliği). */
export function surfaceRadius(l: CutterLut, depth: number): number {
  let k = 0;
  const n = Math.floor(l.r / l.dr + 1e-7) + 1;
  while (k < n && l.h[k + 1] <= depth + 1e-6) k++;
  if (k >= n) return l.r;
  const a = l.h[k], b = l.h[k + 1];
  return Math.min(l.r, (k + (b > a ? Math.max(0, Math.min(1, (depth - a) / (b - a))) : 0)) * l.dr);
}
const lutAt = (l: CutterLut, r: number): number => { const f = Math.min(r, l.r) / l.dr, k = Math.min(f | 0, l.h.length - 2); return l.h[k] + (l.h[k + 1] - l.h[k]) * (f - k); };
/** Uç `depth` kadar gömülüyken bıçağın malzemeye DEĞEBİLDİĞİ en büyük yarıçap (bundan uzaktaki düğümlere bakılmaz). */
const cutRadius = (l: CutterLut, depth: number): number => (depth >= l.h[l.h.length - 1] ? l.r : Math.min(l.r, surfaceRadius(l, depth) + 2 * l.dr));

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
export interface ToolPass { opId: string; lut: CutterLut; pts: Float32Array; len: number; /** taramanın iç satırı (kenarı kenar geçişi çizer — ızgara bunun için sıklaşmaz) */ fill?: boolean;
  /** SİVRİ KÖŞE çıkışı: bıçak bu yolda yükselerek köşeye gider (simülasyon); kesimi yol bitince GÖNYE olarak işlenir — Cx,Cy,z, iki kenarın dış normali (carveCorner) */ corner?: number[] }
const passOf = (opId: string, lut: CutterLut, xyz: number[]): ToolPass => {
  let len = 0;
  for (let i = 3; i < xyz.length; i += 3) len += Math.hypot(xyz[i] - xyz[i - 3], xyz[i + 1] - xyz[i - 2], xyz[i + 2] - xyz[i - 1]);
  return { opId, lut, pts: new Float32Array(xyz), len };
};
const flat = (pl: Poly, z: number): number[] => { const o: number[] = [], n = pl.p.length / 2; for (let i = 0; i < n; i++) o.push(pl.p[i * 2], pl.p[i * 2 + 1], z); if (pl.closed) o.push(pl.p[0], pl.p[1], z); return o; };
export interface FormSolve { passes: ToolPass[]; /** işlemlerin çözülmüş çizgileri (sahnede gösterim) */ lines: Record<string, Float32Array[]>; errors: Record<string, string>; length: number }
/** Formun bütün takım yolu, verilen kapak ölçüsünde. İşlem çözülemezse atlanır, nedeni `errors`a yazılır. */
export function solveForm(form: DoorForm, W: number, H: number, T: number, cutters: FormCutter[]): FormSolve {
  const vars = formVars(form, W, H, T), passes: ToolPass[] = [], errors: Record<string, string> = {}, lines: FormSolve['lines'] = {}, placed = new Map<SketchFeature, Shape2[]>();
  for (const op of form.ops) {
    const sk = opSketch(form.ops, op);
    if (!sk?.shapes.length) { errors[op.id] = 'Nothing drawn yet'; continue; }
    const cutter = cutters.find(c => c.id === op.cutterId), lut = cutter ? cutterLut(cutter) : 'Pick a knife';
    let shapes: Shape2[];
    // Çizim BÜTÜN olarak çözülür (ölçüler / sabit nokta öbür çizgilere dayanabilir), işlem kendi çizgilerini ondan alır. Aynı çizimin işlemleri çözümü paylaşır.
    try { const hit = placed.get(sk); shapes = hit ?? placeSketchShapes(sk, W, H, vars); if (!hit) placed.set(sk, shapes); } catch (e) { errors[op.id] = (e as Error)?.message || 'The drawing could not be solved'; continue; }
    if (op.lines) { const ids = sketchLineIds(sk), on = new Set(op.lines); shapes = shapes.filter((_, i) => on.has(ids[i])); if (!shapes.length) { errors[op.id] = 'Its line is gone — pick a line for it'; continue; } }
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
        // kadar yükselir → köşe yuvarlak kalmaz, sivri çıkar. Yol simülasyonda bıçağın gittiği yoldur; kesimi GÖNYE olarak işlenir (carveCorner):
        // iki kenarın profili köşegende buluşur. V bıçakta ikisi aynı şeydir; profilli bıçakta yükselen bıçağın duvarları oyması yerine temiz gönye çıkar.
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
          passes[passes.length - 1].corner = [mx, my, z, uy / lu, -ux / lu, vy / lv, -vx / lv];   // kenarların dış normalleri: gidiş yönünün sağı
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
    const pitch = Math.max(0.4, 2 * rs * num(op.step, 45, 5, 100) / 100), rows = Math.max(0, Math.floor((y1 - y0 - 2 * rs) / pitch)), lim = (rs + 0.01) * (rs + 0.01);   // satır uçları kenar geçişinin 0,01 mm gerisinde biter: duvarı kenar geçişi çizer (satır uçları duvarda diş bırakmaz)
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
      for (const [a, b] of flip ? runs.reverse() : runs) if (b - a > 0.05) { add(flip ? [b, y, z, a, y, z] : [a, y, z, b, y, z]); passes[passes.length - 1].fill = true; }
      flip = !flip;
    }
  }
  return { passes, lines, errors, length: passes.reduce((a, p) => a + p.len, 0) };
}

// ═════════════════════════════════════════ 4. YÜKSEKLİK ALANI ═════════════════════════════════════════
/** Düğümler (nx+1) × (ny+1); z ≤ 0 (0 = panelin ön yüzü). Her düğüm yüksekliğinin yanında, o yüksekliği veren kesimin EĞİMİNİ (gx, gy = ∂z/∂x, ∂z/∂y:
 *  düğümdeki teğet düzlem) ve o kesimin en yakın DİK KENARINA giden vektörü (wx, wy; yoksa wx = NO_WALL) taşır — ağ, kırık çizgileri ve duvarları
 *  hücre çözünürlüğünden bağımsız, tam yerinde bunlardan kurar (fieldMesh). */
export interface Field {
  W: number; H: number; T: number; nx: number; ny: number;
  /** düğümlerin yerleri (artan; xs[0] = 0 … xs[nx] = W) — ızgara eşit aralıklı olmak zorunda değildir: bıçağın geçtiği kuşaklarda sık, düz yerde seyrek (gridFor) */
  xs: Float64Array; ys: Float64Array;
  /** ortalama hücre boyu (eşit aralıklı ızgarada hücrenin kendisi) */ cx: number; cy: number;
  z: Float32Array; gx: Float32Array; gy: Float32Array; wx: Float32Array; wy: Float32Array;
  /** düğümün yüksekliğini veren DAMGA (kesim parçası; −1: kesilmemiş) · damgalar: parça başına x0,y0,z0,x1,y1,z1 (`st`) ve bıçağı (`sl`) — ağ, kırık çizginin
   *  geçtiği hücrede yüzeyi düğümlerin ARASINDA da bunlardan okur (köşe noktaları tam yerine oturur). */
  id: Int32Array; st: number[]; sl: CutterLut[];
}
const NO_WALL = 1e9;
/** Eşit aralıklı alan (simülasyon, küçük resim, bıçak örneği). */
export function newField(W: number, H: number, T: number, cell: number): Field {
  const nx = Math.max(2, Math.round(W / cell)), ny = Math.max(2, Math.round(H / cell)), xs = new Float64Array(nx + 1), ys = new Float64Array(ny + 1);
  for (let i = 0; i <= nx; i++) xs[i] = i === nx ? W : W * i / nx;
  for (let j = 0; j <= ny; j++) ys[j] = j === ny ? H : H * j / ny;
  return gridField(W, H, T, xs, ys);
}
function gridField(W: number, H: number, T: number, xs: Float64Array, ys: Float64Array): Field {
  const nx = xs.length - 1, ny = ys.length - 1, n = (nx + 1) * (ny + 1);
  return { W, H, T, nx, ny, xs, ys, cx: W / nx, cy: H / ny, z: new Float32Array(n), gx: new Float32Array(n), gy: new Float32Array(n), wx: new Float32Array(n).fill(NO_WALL), wy: new Float32Array(n), id: new Int32Array(n).fill(-1), st: [], sl: [] };
}
/** Artan dizide v'den küçük olmayan ilk eleman (yoksa uzunluk) · v'den büyük olmayan son eleman (yoksa −1). */
const firstGE = (a: Float64Array, v: number): number => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; } return lo; };
const lastLE = (a: Float64Array, v: number): number => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= v) lo = m + 1; else hi = m; } return lo - 1; };
function clearField(f: Field): void { f.z.fill(0); f.gx.fill(0); f.gy.fill(0); f.wx.fill(NO_WALL); f.wy.fill(0); f.id.fill(-1); f.st.length = 0; f.sl.length = 0; }
const GOLD = 0.6180339887498949;
/** Bıçağın (uzaklık d) yüksekliği — parça parça doğrusal iz, dik kenarı sıçrama. */
const lutCut = (l: CutterLut, d: number): number => { const k = (d / l.dr) | 0; return d >= l.wr[k] ? l.hv2[k] + l.hs2[k] * (d - l.wr[k]) : l.hv[k] + l.hs[k] * (d - k * l.dr); };
/** YÜKSELEN / ALÇALAN parçada bir noktayı EN ÇOK KESEN bıçak yeri (0…1): z0 + dz·t + h(|nokta − P(t)|) en küçük. Kaba örnek + altın oran. */
function deepestT(l: CutterLut, ex0: number, ey0: number, dx: number, dy: number, z0: number, dz: number, coarse: number): number {
  const R = l.r, at = (t: number): number => { const fx = ex0 - dx * t, fy = ey0 - dy * t, e = Math.sqrt(fx * fx + fy * fy); return e >= R ? Infinity : z0 + dz * t + lutCut(l, e); };
  let bi = 0, bv = Infinity;
  for (let c = 0; c <= coarse; c++) { const v = at(c / coarse); if (v < bv) { bv = v; bi = c; } }
  if (!(bv < Infinity)) return -1;
  let ta = Math.max(0, (bi - 1) / coarse), tb = Math.min(1, (bi + 1) / coarse), tc = tb - (tb - ta) * GOLD, td = ta + (tb - ta) * GOLD, vc = at(tc), vd = at(td);
  for (let it = 0; it < 18; it++) {
    if (vc <= vd) { tb = td; td = tc; vd = vc; tc = tb - (tb - ta) * GOLD; vc = at(tc); } else { ta = tc; tc = td; vc = vd; td = ta + (tb - ta) * GOLD; vd = at(td); }
  }
  const t = (ta + tb) / 2;
  return at(t) <= bv ? t : bi / coarse;
}
const slopeSteps = (len: number): number => Math.max(2, Math.ceil(len / 0.5));
/** Bıçağı (x0,y0)'dan (x1,y1)'e sürükler; uç z0'dan z1'e gider (eşitse düz geçiş). Parçanın kesebildiği yarıçaptaki her düğüm için
 *  z = min(z, uç + h(uzaklık)). Satır başına yalnız parçanın kapsadığı aralık gezilir (çapraz parçada sınırlayan kutunun tamamı değil).
 *  YÜKSELEN / ALÇALAN parça (sivri köşe çıkışı) damga damga basılmaz: her düğüm için bıçağın parça üzerindeki EN ÇOK KESEN yeri aranır
 *  (kaba örnek + altın oran) → damgaların bıraktığı basamaklar yoktur, yüzey gerçek süpürmenin kendisidir. */
function carveSeg(f: Field, l: CutterLut, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
  const zlo = Math.min(z0, z1), R = cutRadius(l, -zlo);
  if (!(R > 0)) return;
  const R2 = R * R, { nx, xs, ys, z, gx, gy, wx, wy, id } = f, floor = -f.T, { hv, hs, wr, hv2, hs2, nw } = l, dr = l.dr, inv = 1 / dr;
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, l2 = dx * dx + dy * dy, il2 = l2 > 1e-12 ? 1 / l2 : 0, len = Math.sqrt(l2), flat = Math.abs(dz) < 1e-5 || len < 1e-9;
  const sid = f.sl.length;
  f.sl.push(l); f.st.push(x0, y0, z0, x1, y1, flat ? z0 : z1, 0, 0);
  const j0 = firstGE(ys, Math.min(y0, y1) - R), j1 = lastLE(ys, Math.max(y0, y1) + R);
  // parçanın iki yanındaki R genişliğindeki şeridin köşeleri (uçlardaki yarım daireler ayrıca)
  const sux = len > 1e-9 ? -dy / len : 1, suy = len > 1e-9 ? dx / len : 0, nxn = len > 1e-9 ? sux * R : 0, nyn = len > 1e-9 ? suy * R : 0;
  const qx = [x0 + nxn, x1 + nxn, x1 - nxn, x0 - nxn], qy = [y0 + nyn, y1 + nyn, y1 - nyn, y0 - nyn], coarse = slopeSteps(len);
  for (let j = j0; j <= j1; j++) {
    const py = ys[j];
    let lo = Infinity, hi = -Infinity;
    const a = py - y0, b = py - y1;
    if (a * a <= R2) { const w = Math.sqrt(R2 - a * a); lo = Math.min(lo, x0 - w); hi = Math.max(hi, x0 + w); }
    if (b * b <= R2) { const w = Math.sqrt(R2 - b * b); lo = Math.min(lo, x1 - w); hi = Math.max(hi, x1 + w); }
    if (len > 1e-9) for (let k = 0; k < 4; k++) {
      const m = (k + 1) & 3, ya = qy[k], yb = qy[m];
      if ((ya <= py && yb >= py) || (yb <= py && ya >= py)) { const x = Math.abs(yb - ya) < 1e-12 ? Math.min(qx[k], qx[m]) : qx[k] + (qx[m] - qx[k]) * (py - ya) / (yb - ya); lo = Math.min(lo, x); hi = Math.max(hi, Math.abs(yb - ya) < 1e-12 ? Math.max(qx[k], qx[m]) : x); }
    }
    if (lo > hi) continue;
    const i0 = firstGE(xs, lo), i1 = lastLE(xs, hi), row = j * (nx + 1), ey0 = py - y0;
    for (let i = i0; i <= i1; i++) {
      const ex0 = xs[i] - x0, q = row + i;
      let t = (ex0 * dx + ey0 * dy) * il2; if (t < 0) t = 0; else if (t > 1) t = 1;
      let ex = ex0 - dx * t, ey = ey0 - dy * t, d2 = ex * ex + ey * ey;
      if (d2 >= R2) continue;
      let d = Math.sqrt(d2), k = (d * inv) | 0, zt = z0;
      if (!flat) {
        // alt sınır: en alçak uç + en yakın uzaklık — bunu bile geçemeyen düğüme bakılmaz
        if (zlo + (d >= wr[k] ? hv2[k] + hs2[k] * (d - wr[k]) : hv[k] + hs[k] * (d - k * dr)) >= z[q]) continue;
        t = deepestT(l, ex0, ey0, dx, dy, z0, dz, coarse);
        if (t < 0) continue;
        ex = ex0 - dx * t; ey = ey0 - dy * t; d2 = ex * ex + ey * ey;
        if (d2 >= R2) continue;
        d = Math.sqrt(d2); k = (d * inv) | 0; zt = z0 + dz * t;
      }
      const up = d >= wr[k], s = up ? hs2[k] : hs[k], v = zt + (up ? hv2[k] + s * (d - wr[k]) : hv[k] + s * (d - k * dr));
      if (v > z[q] + 1e-6) continue;
      const wn = (up ? nw[k + 1] : nw[k]) - d;
      // aynı yükseklik (üst üste binen düz geçişler): düğüm, dik kenarından DAHA İÇERİDE kaldığı kesime aittir — birleşimin gerçek kenarı odur
      if (v > z[q] - 1e-6 && (wx[q] > 1e8 || wn * wn <= wx[q] * wx[q] + wy[q] * wy[q])) continue;
      const ux = d > 1e-7 ? ex / d : sux, uy = d > 1e-7 ? ey / d : suy;
      if (v <= floor) { z[q] = floor; gx[q] = 0; gy[q] = 0; } else { z[q] = v; gx[q] = s * ux; gy[q] = s * uy; }
      wx[q] = ux * wn; wy[q] = uy * wn; id[q] = sid;
    }
  }
}
/** GÖNYE KÖŞESİ (sivri köşe): öteleme yolunun köşesi C'nin dışındaki dilimde (en yakın yol noktası C olan yer — düz geçişin yuvarlak bıraktığı köşe)
 *  bıçağın izi C'ye uzaklıkla değil, iki kenarın öteleme doğrularına uzaklığın BÜYÜĞÜYLE okunur: max(n0·w, n1·w). Her kenarın profili köşeye kadar düz
 *  sürer, ikisi köşegende buluşur — çerçevenin gönyeli birleşimi. `c`: Cx, Cy, uç z'si, n0, n1 (kenarların çizime bakan birim normalleri). */
function carveCorner(f: Field, l: CutterLut, c: number[]): void {
  const Cx = c[0], Cy = c[1], zt = c[2], ax = c[3], ay = c[4], bx = c[5], by = c[6], R = cutRadius(l, -zt);
  if (!(R > 0)) return;
  const { nx, xs, ys, z, gx, gy, wx, wy, id } = f, floor = -f.T, { hv, hs, wr, hv2, hs2, nw } = l, dr = l.dr, inv = 1 / dr, reach = R / Math.sqrt(Math.max(0.03, (1 + ax * bx + ay * by) / 2));
  const sid = f.sl.length;
  f.sl.push(l); f.st.push(Cx, Cy, zt, ax, ay, bx, 1, by);
  for (let j = firstGE(ys, Cy - reach), j1 = lastLE(ys, Cy + reach); j <= j1; j++) {
    const py = ys[j] - Cy, row = j * (nx + 1);
    for (let i = firstGE(xs, Cx - reach), i1 = lastLE(xs, Cx + reach); i <= i1; i++) {
      const px = xs[i] - Cx;
      if (-ay * px + ax * py < -1e-9 || -by * px + bx * py > 1e-9) continue;   // dilimin dışı: orayı düz geçişler keser
      const da = ax * px + ay * py, db = bx * px + by * py, first = da >= db, d = first ? da : db;
      if (d >= R || d < 0) continue;
      const q = row + i, k = (d * inv) | 0, up = d >= wr[k], s = up ? hs2[k] : hs[k], v = zt + (up ? hv2[k] + s * (d - wr[k]) : hv[k] + s * (d - k * dr));
      if (v > z[q] + 1e-6) continue;
      const wn = (up ? nw[k + 1] : nw[k]) - d;
      if (v > z[q] - 1e-6 && (wx[q] > 1e8 || wn * wn <= wx[q] * wx[q] + wy[q] * wy[q])) continue;
      const ux = first ? ax : bx, uy = first ? ay : by;
      if (v <= floor) { z[q] = floor; gx[q] = 0; gy[q] = 0; } else { z[q] = v; gx[q] = s * ux; gy[q] = s * uy; }
      wx[q] = ux * wn; wy[q] = uy * wn; id[q] = sid;
    }
  }
}
const _ev = new Float64Array(7);
/** Bir damganın (x, y)'deki yüksekliği ve eğimi → _ev[0…2] (orada kesmiyorsa yükseklik +∞) · dışa yönü, bir sonraki dik kenarına uzaklığı ve o kenar
 *  yumuşak mı (dik yokuşun duvarı) → _ev[3…6]. */
function stampAt(f: Field, sid: number, x: number, y: number): void {
  const st = f.st, o = sid * 8, l = f.sl[sid], x0 = st[o], y0 = st[o + 1], z0 = st[o + 2];
  if (st[o + 6] === 1) {   // gönye köşesi
    const ax = st[o + 3], ay = st[o + 4], bx = st[o + 5], by = st[o + 7], wx = x - x0, wy = y - y0;
    if (-ay * wx + ax * wy < -1e-9 || -by * wx + bx * wy > 1e-9) { _ev[0] = Infinity; return; }
    const da = ax * wx + ay * wy, db = bx * wx + by * wy, first = da >= db, d = first ? da : db;
    if (d >= l.r || d < 0) { _ev[0] = Infinity; return; }
    const k = (d / l.dr) | 0, up = d >= l.wr[k], s = up ? l.hs2[k] : l.hs[k], v = z0 + (up ? l.hv2[k] + s * (d - l.wr[k]) : l.hv[k] + s * (d - k * l.dr));
    if (v <= -f.T) { _ev[0] = -f.T; _ev[1] = 0; _ev[2] = 0; } else { _ev[0] = v; _ev[1] = s * (first ? ax : bx); _ev[2] = s * (first ? ay : by); }
    _ev[3] = first ? ax : bx; _ev[4] = first ? ay : by; _ev[5] = (up ? l.nw[k + 1] : l.nw[k]) - d; _ev[6] = up ? l.nws[k + 1] : l.nws[k];
    return;
  }
  const dx = st[o + 3] - x0, dy = st[o + 4] - y0, dz = st[o + 5] - z0, ex0 = x - x0, ey0 = y - y0, l2 = dx * dx + dy * dy;
  let t = l2 > 1e-12 ? (ex0 * dx + ey0 * dy) / l2 : 0; if (t < 0) t = 0; else if (t > 1) t = 1;
  if (dz !== 0) { t = deepestT(l, ex0, ey0, dx, dy, z0, dz, slopeSteps(Math.sqrt(l2))); if (t < 0) { _ev[0] = Infinity; return; } }
  const ex = ex0 - dx * t, ey = ey0 - dy * t, d = Math.sqrt(ex * ex + ey * ey);
  if (d >= l.r) { _ev[0] = Infinity; return; }
  const k = (d / l.dr) | 0, up = d >= l.wr[k], s = up ? l.hs2[k] : l.hs[k], v = z0 + dz * t + (up ? l.hv2[k] + s * (d - l.wr[k]) : l.hv[k] + s * (d - k * l.dr));
  const len = Math.sqrt(l2), ux = d > 1e-7 ? ex / d : len > 1e-9 ? -dy / len : 1, uy = d > 1e-7 ? ey / d : len > 1e-9 ? dx / len : 0;
  _ev[3] = ux; _ev[4] = uy; _ev[5] = (up ? l.nw[k + 1] : l.nw[k]) - d; _ev[6] = up ? l.nws[k + 1] : l.nws[k];
  if (v <= -f.T) { _ev[0] = -f.T; _ev[1] = 0; _ev[2] = 0; return; }
  _ev[0] = v; _ev[1] = s * ux; _ev[2] = s * uy;
}
/** Alanın HERHANGİ bir noktadaki gerçek yüksekliği (bütün damgaların en alçağı) — sınama / ölçüm için; ağ kurulurken kullanılmaz. */
export function fieldAt(f: Field, x: number, y: number): number {
  let z = 0;
  for (let s = 0; s < f.sl.length; s++) { stampAt(f, s, x, y); if (_ev[0] < z) z = _ev[0]; }
  return z;
}
/** Geçişin `from`–`to` (mm, geçiş boyunca) arasını keser. */
function carvePass(f: Field, p: ToolPass, from = 0, to = Infinity): void {
  if (p.corner) { if (to >= p.len - 1e-9) carveCorner(f, p.lut, p.corner); return; }   // köşe çıkışı: yol bitince gönye
  const a = p.pts;
  let at = 0;
  for (let i = 3; i < a.length && at < to; i += 3) {
    const x0 = a[i - 3], y0 = a[i - 2], z0 = a[i - 1], x1 = a[i], y1 = a[i + 1], z1 = a[i + 2], len = Math.hypot(x1 - x0, y1 - y0, z1 - z0), end = at + len;
    if (end > from && len > 1e-9) {
      const t0 = Math.max(0, (from - at) / len), t1 = Math.min(1, (to - at) / len);
      carveSeg(f, p.lut, x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0, z0 + (z1 - z0) * t0, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1, z0 + (z1 - z0) * t1);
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
  if (upto < done) { clearField(f); done = 0; }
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
/* KESKİN AĞ (Goker, 28 Ara 2026: "yaklaşınca piramit gibi kademe kademe görüyorum … daha kaliteli, net bir sonuç").
   Eski ağın köşeleri ızgara düğümleriydi: eksene paralel olmayan her kırık çizgi (gönye birleşimi, yay, çapraz) hücre hücre basamak yapıyordu.
   Şimdi köşeler HÜCRELERİN İÇİNDEDİR (dual contouring): her hücrede bir köşe, hücrenin dört düğümündeki teğet düzlemlerin kesiştiği yere konur →
   · düz / tek düzlemli hücrede köşe ortadadır;
   · içinden kırık çizgi geçen hücrede köşe TAM çizginin üstüne, üç yüzeyin buluştuğu hücrede tam köşe noktasına oturur — komşu hücrelerin köşeleri
     birleşince kırık çizgi düz ve kesintisiz çıkar (hücre boyu ne olursa olsun);
   · içinden DİK KENAR geçen hücrede köşe duvarın izdüşümüne oturur ve İKİYE ayrılır (üst + alt): duvar gerçekten diktir, üst ve alt kenarı düz çizgidir.
   Normaller düğümlerdeki teğet düzlemlerden gelir (eğri profil pürüzsüz, kırık keskin). Sadeleştirme eskisi gibi: aynı satırlar birleşir, satır içinde
   doğrusal giden köşeler atılır, komşu satırlar fermuar gibi üçgenlenir — çatlaksız.
   DETAY ÇİZGİLERİ: kırık çizgiler ve duvar kenarları ağla birlikte çıkar (`lines`) — sahne bunları çok ince, belli belirsiz çizer. */
const _A = new Float64Array(9), _V = new Float64Array(9);
/** Simetrik 3×3'ün özdeğerleri (_A'nın köşegeni) ve özvektörleri (_V'nin sütunları) — Jacobi. */
function eig3(a00: number, a01: number, a02: number, a11: number, a12: number, a22: number): void {
  const A = _A, V = _V;
  A[0] = a00; A[1] = a01; A[2] = a02; A[3] = a01; A[4] = a11; A[5] = a12; A[6] = a02; A[7] = a12; A[8] = a22;
  V[0] = 1; V[1] = 0; V[2] = 0; V[3] = 0; V[4] = 1; V[5] = 0; V[6] = 0; V[7] = 0; V[8] = 1;
  for (let sweep = 0; sweep < 8; sweep++) {
    if (Math.abs(A[1]) + Math.abs(A[2]) + Math.abs(A[5]) < 1e-13) break;
    for (let p = 0; p < 2; p++) for (let q = p + 1; q < 3; q++) {
      const apq = A[p * 3 + q]; if (Math.abs(apq) < 1e-16) continue;
      const th = (A[q * 3 + q] - A[p * 3 + p]) / (2 * apq), t = (th < 0 ? -1 : 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const kp = A[k * 3 + p], kq = A[k * 3 + q]; A[k * 3 + p] = c * kp - s * kq; A[k * 3 + q] = s * kp + c * kq; }
      for (let k = 0; k < 3; k++) { const pk = A[p * 3 + k], qk = A[q * 3 + k]; A[p * 3 + k] = c * pk - s * qk; A[q * 3 + k] = s * pk + c * qk; }
      for (let k = 0; k < 3; k++) { const kp = V[k * 3 + p], kq = V[k * 3 + q]; V[k * 3 + p] = c * kp - s * kq; V[k * 3 + q] = s * kp + c * kq; }
    }
  }
}
/** Ağ dizileri, formun kendi çerçevesinde: x sağa (0…W), y yukarı (0…H), z dışa (ön yüz 0, arka −T). İndekssiz üçgenler.
 *  `lines`: detay çizgileri — parça başına 6 sayı (x,y,z · x,y,z). */
export interface FormMesh { pos: Float32Array; nrm: Float32Array; tris: number; ms: number; lines: Float32Array }
const JUMP = 0.02;                                   // bundan yüksek sıçrama duvardır
const KINK = 0.008;                                  // hücrenin düğümlerinde teğet düzlemler bundan çok ayrışıyorsa (1 − cos; ~7°) kırık aranır — azı eğri yüzeyin kendi dönüşüdür
const SMOOTH_COS = Math.cos(13 * Math.PI / 180);     // köşe normali: yüzün normaline bundan yakın teğet düzlemlerin ortalaması
export function fieldMesh(f: Field, tol = 0.02): FormMesh {
  const t0 = performance.now(), { nx, ny, xs, ys, z, gx, gy, wx, wy, T, W, H } = f, N = nx + 1, M = nx + 2, RD = ny + 2, floor = -T + 1e-4;
  // ── 1. satırlar: bir öncekiyle aynı olan köşe satırlarının yalnız ilki ve sonuncusu tutulur (arası düzdür) ──
  // GERÇEK DUVAR: düğümün kesiminin dik kenarı komşusuyla arasından geçiyor VE öbür yanı yüksekte kalmış (başka bir geçişin örttüğü kenar duvar değildir —
  // tarama geçişlerinin iç kenarları gibi). Yalnız bu düğümlerin duvar vektörü kullanılır.
  const wm = new Uint8Array(z.length);
  for (let j = 0; j <= ny; j++) for (let i = 0, n = j * N; i <= nx; i++, n++) {
    const wbx = wx[n]; if (wbx > 1e8) continue;
    const wby = wy[n], wl2 = wbx * wbx + wby * wby, rx = Math.max(i > 0 ? xs[i] - xs[i - 1] : 0, i < nx ? xs[i + 1] - xs[i] : 0), ry = Math.max(j > 0 ? ys[j] - ys[j - 1] : 0, j < ny ? ys[j + 1] - ys[j] : 0);
    if (wl2 > (rx * rx + ry * ry) * 1.0002 || wl2 < 1e-18) continue;
    const wl = Math.sqrt(wl2), zwb = z[n] + gx[n] * wbx + gy[n] * wby;
    for (let c = 0; c < 8 && !wm[n]; c++) {
      const di = c < 3 ? c - 1 : c < 5 ? (c === 3 ? -1 : 1) : c - 6, dj = c < 3 ? -1 : c < 5 ? 0 : 1, ia = i + di, ja = j + dj;
      if (ia < 0 || ia > nx || ja < 0 || ja > ny) continue;
      const a = ja * N + ia; if (z[a] - zwb < JUMP * 0.5 && gx[a] === 0 && gy[a] === 0) continue;
      const ex = xs[ia] - xs[i], ey = ys[ja] - ys[j]; if ((ex * wbx + ey * wby) / wl < wl - 1e-6) continue;
      if (z[a] + gx[a] * (wbx - ex) + gy[a] * (wby - ey) - zwb >= JUMP) wm[n] = 1;
    }
  }
  const eq = new Uint8Array(ny + 2);   // eq[j]: düğüm satırı j, j−1 ile aynı
  for (let j = 1; j <= ny; j++) {
    const a = j * N, b = a - N; let same = 1;
    for (let i = 0; i < N; i++) if (Math.abs(z[a + i] - z[b + i]) > 1e-5 || Math.abs(gx[a + i] - gx[b + i]) > 1e-5 || Math.abs(gy[a + i] - gy[b + i]) > 1e-5 || wm[a + i] !== wm[b + i] || (wm[a + i] && (Math.abs(wx[a + i] - wx[b + i]) > 1e-4 || Math.abs(wy[a + i] - wy[b + i]) > 1e-4))) { same = 0; break; }
    eq[j] = same;
  }
  // köşe satırı dj ↔ hücre satırı cj = dj − 1 (−1 ve ny: panelin alt / üst kenarı — kenar "hücresi" kenar çizgisinin kendisidir)
  const sameD = (dj: number): boolean => { const cj = dj - 1; return dj > 0 && (cj < 1 || !!eq[cj]) && (cj + 1 > ny || !!eq[cj + 1]) && (cj >= 1 || cj + 1 <= ny); };
  const rows: number[] = [];
  for (let dj = 0; dj < RD; dj++) { if (dj > 0 && dj < RD - 1 && sameD(dj) && sameD(dj + 1)) continue; rows.push(dj); }
  const nk = rows.length, VX = new Float32Array(nk * M), VY = new Float32Array(nk * M), VZ = new Float32Array(nk * M), VB = new Float32Array(nk * M), VF = new Uint8Array(nk * M);
  // ── 2. hücre köşeleri ──
  const sx = [0, 0, 0, 0], sy = [0, 0, 0, 0], sn = [0, 0, 0, 0], pr = [0, 0, 0, 0], sids = new Int32Array(16), id = f.id;
  const cnx = [0, 0, 0, 0, 0, 0], cny = [0, 0, 0, 0, 0, 0], cnz = [0, 0, 0, 0, 0, 0], crs = [0, 0, 0, 0, 0, 0], ccn = [0, 0, 0, 0, 0, 0];
  let ns = -1;
  /** Hücrenin çevresindeki (bir düğüm ötesine kadar) düğümlerin damgaları → sids[0…ns): yüzey hücrenin içinde bunlardan okunur. */
  const gather = (i0: number, i1: number, j0: number, j1: number) => {
    ns = 0;
    for (let jj = Math.max(0, j0 - 1); jj <= Math.min(ny, j1 + 1); jj++) for (let ii = Math.max(0, i0 - 1); ii <= Math.min(nx, i1 + 1); ii++) {
      const s = id[jj * N + ii]; if (s < 0) continue;
      let had = false; for (let k = 0; k < ns; k++) if (sids[k] === s) { had = true; break; }
      if (!had && ns < sids.length) sids[ns++] = s;
    }
  };
  /** Yüzeyin (px, py)'deki GERÇEK yüksekliği ve eğimi → sf (toplanan damgaların en alçağı; hiçbiri kesmiyorsa ön yüz). */
  const sf = [0, 0, 0, 0, 0, NO_WALL, 0];   // z · eğim (2) · kazanan damganın dışa yönü (2), dik kenarına uzaklığı, o kenar yumuşak mı
  const surf = (px: number, py: number) => {
    sf[0] = 0; sf[1] = 0; sf[2] = 0; sf[5] = NO_WALL; sf[6] = 0;
    for (let k = 0; k < ns; k++) { stampAt(f, sids[k], px, py); if (_ev[0] < sf[0]) { sf[0] = _ev[0]; sf[1] = _ev[1]; sf[2] = _ev[2]; sf[3] = _ev[3]; sf[4] = _ev[4]; sf[5] = _ev[5]; sf[6] = _ev[6]; } }
  };
  // duvar çizgileri, yönlerine göre toplanır (≤ 3 yön): her duvar çözüme bir kez girer
  const lux = [0, 0, 0], luy = [0, 0, 0], lc = [0, 0, 0], ln = [0, 0, 0];
  let nl = 0, cellX = 0, cellY = 0, hardWall = false;
  /** Q'dan geçen, (ux, uy) normalli çizgi gerçekten duvar mı (iki yanında yüzey sıçrıyor mu)? Öyleyse toplanır. */
  const wallLine = (ux: number, uy: number, Qx: number, Qy: number) => {
    const ex = ux * 0.02, ey = uy * 0.02;
    surf(Qx + ex, Qy + ey); const up = sf[0] - sf[1] * ex - sf[2] * ey;
    surf(Qx - ex, Qy - ey); if (up - (sf[0] + sf[1] * ex + sf[2] * ey) < JUMP) return;
    if (!sf[6]) hardWall = true;   // alçak yandaki kesimin bu kenarı gerçek dik kenar (yumuşak duvar değil)
    let c = -1;
    for (let k = 0; k < nl && c < 0; k++) if ((ux * lux[k] + uy * luy[k]) / ln[k] > 0.95) c = k;
    if (c < 0) { if (nl >= 3) return; c = nl++; lux[c] = 0; luy[c] = 0; lc[c] = 0; ln[c] = 0; }
    lux[c] += ux; luy[c] += uy; lc[c] += ux * (Qx - cellX) + uy * (Qy - cellY); ln[c]++;
  };
  for (let r = 0; r < nk; r++) {
    const dj = rows[r], cj = dj - 1, o = r * M, j0 = Math.max(0, cj), j1 = Math.min(ny, cj + 1), Y0 = ys[j0], Y1 = ys[j1], yc = (Y0 + Y1) / 2;
    if (r > 0 && sameD(dj)) {   // bir önceki tutulan satırın aynısı (y'den bağımsız kesit)
      const p = o - M;
      for (let di = 0; di < M; di++) { VX[o + di] = VX[p + di]; VY[o + di] = yc; VZ[o + di] = VZ[p + di]; VB[o + di] = VB[p + di]; VF[o + di] = VF[p + di]; }
      continue;
    }
    for (let di = 0; di < M; di++) {
      const ci = di - 1, i0 = Math.max(0, ci), i1 = Math.min(nx, ci + 1), X0 = xs[i0], X1 = xs[i1], xc = (X0 + X1) / 2, q = o + di;
      const n0 = j0 * N + i0, n1 = j0 * N + i1, n2 = j1 * N + i0, n3 = j1 * N + i1, z0 = z[n0], z1 = z[n1], z2 = z[n2], z3 = z[n3];
      VX[q] = xc; VY[q] = yc; VF[q] = 0;
      // dümdüz hücre (olağan durum)
      if (z0 === z1 && z0 === z2 && z0 === z3 && gx[n0] === 0 && gy[n0] === 0 && gx[n1] === 0 && gy[n1] === 0 && gx[n2] === 0 && gy[n2] === 0 && gx[n3] === 0 && gy[n3] === 0) { VZ[q] = z0; continue; }
      sn[0] = n0; sn[1] = n1; sn[2] = n2; sn[3] = n3; sx[0] = X0; sx[1] = X1; sx[2] = X0; sx[3] = X1; sy[0] = Y0; sy[1] = Y0; sy[2] = Y1; sy[3] = Y1;
      let pmin = Infinity, pmax = -Infinity, psum = 0;
      for (let k = 0; k < 4; k++) { const n = sn[k], p = z[n] + gx[n] * (xc - sx[k]) + gy[n] * (yc - sy[k]); pr[k] = p; psum += p; if (p < pmin) pmin = p; if (p > pmax) pmax = p; }
      if (pmax - pmin < 1e-4) { VZ[q] = psum / 4; continue; }   // tek düzlem
      // DUVAR: bir düğümün (B) kesiminin dik kenarı hücrenin içinden geçiyor mu (başka bir köşe kenarın ötesinde) ve orada yüzey GERÇEKTEN sıçrıyor mu?
      // Sıçrama, kenarın iki yanında (0,02 mm) yüzeyin gerçek değeriyle sınanır — komşu düğümün düzlemini kenarın ötesine uzatmak duvar köşesinde yanıltır.
      nl = 0; cellX = xc; cellY = yc; hardWall = false;
      let got = false;
      for (let B = 0; B < 4; B++) {
        const nB = sn[B]; if (!wm[nB] || (B > 0 && sn[B - 1] === nB) || (B > 1 && sn[B - 2] === nB)) continue;
        const wbx = wx[nB], wby = wy[nB], wl = Math.sqrt(wbx * wbx + wby * wby), ux = wbx / wl, uy = wby / wl;
        let cross = false;
        for (let A = 0; A < 4 && !cross; A++) cross = sn[A] !== nB && (sx[A] - sx[B]) * ux + (sy[A] - sy[B]) * uy >= wl - 1e-6;
        if (!cross) continue;
        if (!got) { ns = -1; gather(i0, i1, j0, j1); got = true; }
        wallLine(ux, uy, sx[B] + wbx, sy[B] + wby);
      }
      if (nl) {
        // hücrenin içinde (3 × 3 nokta) başka bir duvar da var mı: duvarın KÖŞESİ hücrenin düğümlerinden görünmeyebilir (iki duvara eşit uzak düğüm birini taşır)
        const hw = X1 - X0, hh = Y1 - Y0, mx = hw > 0 ? 3 : 1, my = hh > 0 ? 3 : 1;
        for (let b = 0; b < my; b++) for (let a = 0; a < mx; a++) {
          const px = mx > 1 ? X0 + hw * (a * 2 + 1) / 6 : X0, py = my > 1 ? Y0 + hh * (b * 2 + 1) / 6 : Y0;
          surf(px, py);
          const ux = sf[3], uy = sf[4], wn = sf[5], Qx = px + ux * wn, Qy = py + uy * wn;
          if (wn > 1e8 || Qx < X0 - hw * 0.2 || Qx > X1 + hw * 0.2 || Qy < Y0 - hh * 0.2 || Qy > Y1 + hh * 0.2) continue;
          wallLine(ux, uy, Qx, Qy);
        }
        // duvar çizgisi (tek duvar: hücre ortasının çizgiye izdüşümü · iki duvar: kesişimleri = duvarın köşesi)
        let k0 = 0, k1 = -1;   // k1 = −2: iki duvarın kesişimi bulundu
        for (let k = 1; k < nl; k++) if (ln[k] > ln[k0]) k0 = k;
        for (let k = 0; k < nl; k++) if (k !== k0 && (k1 < 0 || ln[k] > ln[k1])) k1 = k;
        const n0 = Math.hypot(lux[k0], luy[k0]), u0x = lux[k0] / n0, u0y = luy[k0] / n0, c0 = lc[k0] / ln[k0];
        let px = u0x * c0, py = u0y * c0, dsx = u0x, dsy = u0y;
        if (k1 >= 0) {
          const n1 = Math.hypot(lux[k1], luy[k1]), u1x = lux[k1] / n1, u1y = luy[k1] / n1, c1 = lc[k1] / ln[k1], det = u0x * u1y - u0y * u1x;
          if (Math.abs(det) > 0.45) { px = (c0 * u1y - c1 * u0y) / det; py = (u0x * c1 - u1x * c0) / det; dsx += u1x; dsy += u1y; k1 = -2; }
        }
        px += xc; py += yc;
        if (k1 !== -2 && (px < X0 || px > X1 || py < Y0 || py > Y1)) {
          // tek duvar, izdüşüm hücrenin dışında (duvar hücrenin yalnız bir köşesini kesiyor): köşe, duvar çizgisinin HÜCRE İÇİNDE kalan parçasının en yakın
          // noktasına oturur — kutuya kıstırmak köşeyi duvarın dışına düşürür, duvar orada yokuşa dönerdi
          const tx = -u0y, ty = u0x;
          let t0 = -Infinity, t1 = Infinity;
          if (Math.abs(tx) > 1e-12) { const a = (X0 - px) / tx, b = (X1 - px) / tx; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); } else if (px < X0 - 1e-9 || px > X1 + 1e-9) t1 = -Infinity;
          if (Math.abs(ty) > 1e-12) { const a = (Y0 - py) / ty, b = (Y1 - py) / ty; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); } else if (py < Y0 - 1e-9 || py > Y1 + 1e-9) t1 = -Infinity;
          if (t0 <= t1) { const t = t0 > 0 ? t0 : t1; px += tx * t; py += ty * t; }
        }
        px = Math.max(X0, Math.min(X1, px)); py = Math.max(Y0, Math.min(Y1, py));
        // duvarın üstü ve dibi: yüzey, duvarın iki yanında gerçek değeriyle okunur, eğimle duvara geri taşınır → duvarın hemen üstünde başka bir kırık /
        // dudak olsa da yükseklikler doğrudur. Yön: kenarların dışa (yükseğe) bakan normallerinin toplamı (köşede köşegen).
        const dl = Math.hypot(dsx, dsy);
        if (dl > 1e-6) {
          const ex = dsx / dl * 0.02, ey = dsy / dl * 0.02;
          surf(px + ex, py + ey); const zt = Math.max(-T, Math.min(0, sf[0] - sf[1] * ex - sf[2] * ey));
          surf(px - ex, py - ey); const zb = Math.max(-T, Math.min(0, sf[0] + sf[1] * ex + sf[2] * ey));
          if (zt - zb >= JUMP) {
            // hangi köşe hangi yanda: köşenin teğet düzlemi duvar noktasında dibe mi yakın, üste mi
            let low = 0;
            for (let k = 0; k < 4; k++) { const n = sn[k], v = z[n] + gx[n] * (px - sx[k]) + gy[n] * (py - sy[k]); if (Math.abs(v - zb) < Math.abs(v - zt)) low |= 1 << k; }
            if (low !== 0 && low !== 15) { VX[q] = px; VY[q] = py; VZ[q] = zt; VB[q] = zb; VF[q] = 16 | low | (hardWall ? 0 : 64); continue; }
          }
        }
      }
      // KIRIK: dört teğet düzleme en yakın nokta (hücre ortasından en az sapan çözüm; belirsiz yönde köşe ortada kalır)
      const zm = psum / 4;
      let m00 = 0, m01 = 0, m02 = 0, m11 = 0, m12 = 0, m22 = 0, r0 = 0, r1 = 0, r2 = 0;
      for (let k = 0; k < 4; k++) {
        const n = sn[k], ax = -gx[n], ay = -gy[n], il = 1 / Math.sqrt(ax * ax + ay * ay + 1), px = ax * il, py = ay * il, pz = il, res = px * (sx[k] - xc) + py * (sy[k] - yc) + pz * (z[n] - zm);
        m00 += px * px; m01 += px * py; m02 += px * pz; m11 += py * py; m12 += py * pz; m22 += pz * pz; r0 += px * res; r1 += py * res; r2 += pz * res;
      }
      // Belirgin kırık (düğümlerin teğet düzlemleri ≥ ~7° ayrışıyor): yüzey hücrenin İÇİNDE de okunur (3 × 3 nokta; çevredeki düğümlerin damgalarından
      // en alçağı — gather / surf) → hücrenin hiçbir düğümüne düşmeyen üçüncü yüzey de hesaba girer, üç kırığın buluştuğu köşe noktası tam yerine oturur.
      let spread = 0;
      for (let a = 0; a < 3 && spread < KINK; a++) for (let b = a + 1; b < 4; b++) { const na = sn[a], nb = sn[b], t = 1 - (gx[na] * gx[nb] + gy[na] * gy[nb] + 1) / Math.sqrt((gx[na] * gx[na] + gy[na] * gy[na] + 1) * (gx[nb] * gx[nb] + gy[nb] * gy[nb] + 1)); if (t > spread) spread = t; }
      const kinked = spread >= KINK;
      let kept = 0, qx = 0, qy = 0, qz = 0;
      if (kinked) {
        // Örnek düzlemler YÜZEYLERE toplanır (normali ~4°'den yakın olanlar tek yüzey): her yüzey çözüme bir kez girer → kırığın yeri, hücrenin ne
        // kadarının hangi yüzeyde kaldığına bağlı olmaz (kırık hücrenin köşesinden geçse de köşe tam üstüne oturur).
        ns = -1; gather(i0, i1, j0, j1);
        let nc = 0;
        const add = (ux: number, uy: number, uz: number, res: number) => {
          let c = -1, best = 0.9976;
          for (let k = 0; k < nc; k++) { const d = (ux * cnx[k] + uy * cny[k] + uz * cnz[k]) / Math.sqrt(cnx[k] * cnx[k] + cny[k] * cny[k] + cnz[k] * cnz[k]); if (d > best) { best = d; c = k; } }
          if (c < 0) { if (nc < 6) { c = nc++; cnx[c] = 0; cny[c] = 0; cnz[c] = 0; crs[c] = 0; ccn[c] = 0; } else return; }
          cnx[c] += ux; cny[c] += uy; cnz[c] += uz; crs[c] += res; ccn[c]++;
        };
        for (let k = 0; k < 4; k++) { const n = sn[k], ax = -gx[n], ay = -gy[n], il = 1 / Math.sqrt(ax * ax + ay * ay + 1); add(ax * il, ay * il, il, ax * il * (sx[k] - xc) + ay * il * (sy[k] - yc) + il * (z[n] - zm)); }
        const mx = X1 > X0 ? 3 : 1, my = Y1 > Y0 ? 3 : 1;
        for (let b = 0; b < my; b++) for (let a = 0; a < mx; a++) {
          const px = mx > 1 ? X0 + (X1 - X0) * (a * 2 + 1) / 6 : X0, py = my > 1 ? Y0 + (Y1 - Y0) * (b * 2 + 1) / 6 : Y0;
          surf(px, py);
          const ax = -sf[1], ay = -sf[2], il = 1 / Math.sqrt(ax * ax + ay * ay + 1);
          add(ax * il, ay * il, il, ax * il * (px - xc) + ay * il * (py - yc) + il * (sf[0] - zm));
        }
        m00 = 0; m01 = 0; m02 = 0; m11 = 0; m12 = 0; m22 = 0; r0 = 0; r1 = 0; r2 = 0;
        for (let k = 0; k < nc; k++) {
          const il = 1 / Math.sqrt(cnx[k] * cnx[k] + cny[k] * cny[k] + cnz[k] * cnz[k]), ux = cnx[k] * il, uy = cny[k] * il, uz = cnz[k] * il, res = crs[k] / ccn[k];
          m00 += ux * ux; m01 += ux * uy; m02 += ux * uz; m11 += uy * uy; m12 += uy * uz; m22 += uz * uz; r0 += ux * res; r1 += uy * res; r2 += uz * res;
        }
      }
      eig3(m00, m01, m02, m11, m12, m22);
      const lmax = Math.max(_A[0], _A[4], _A[8]), cut = kinked ? 0.003 : 0.006;
      for (let e = 0; e < 3; e++) { const lam = _A[e * 4]; if (lam < cut * lmax || lam < 1e-12) continue; const vx = _V[e], vy = _V[3 + e], vz = _V[6 + e], k = (vx * r0 + vy * r1 + vz * r2) / lam; qx += vx * k; qy += vy * k; qz += vz * k; kept++; }
      const fx = Math.max(X0, Math.min(X1, xc + qx)), fy = Math.max(Y0, Math.min(Y1, yc + qy));
      let fz = zm + qz;
      if (kinked) { surf(fx, fy); fz = sf[0]; if (kept >= 2) VF[q] = 32; }   // köşe, bulunduğu yerde yüzeyin TAM üstüne oturtulur (kırığı az kaçırsa da havada / içeride kalmaz)
      else if (pmax - pmin > 2 * JUMP) { ns = -1; gather(i0, i1, j0, j1); surf(fx, fy); fz = sf[0]; }   // düzlemler ayrı yükseklikte (kurulamayan duvar): ortalama değil, oradaki gerçek yüzey
      else if (fx !== xc + qx || fy !== yc + qy) { fz = 0; for (let k = 0; k < 4; k++) { const n = sn[k]; fz += z[n] + gx[n] * (fx - sx[k]) + gy[n] * (fy - sy[k]); } fz /= 4; }   // hücreye sığmadı: o noktadaki düzlemlerin ortalaması
      VX[q] = fx; VY[q] = fy; VZ[q] = Math.max(-T, Math.min(0, fz));
    }
  }
  for (let q = 0; q < nk * M; q++) if (!(VF[q] & 16)) VB[q] = VZ[q];
  // ── 3. satır içi sadeleştirme: doğrusal giden köşeler atılır (sapması `tol`u aşanlar ve ayrık köşelerle komşuları kalır) ──
  const cand = new Int32Array(M), forced = new Uint8Array(M), keep = new Uint8Array(M), stack = new Int32Array(4 * M + 8), own: Int32Array[] = [];
  for (let r = 0; r < nk; r++) {
    const o = r * M;
    if (r > 0 && sameD(rows[r])) { own.push(own[r - 1]); continue; }
    let m = 0;
    for (let di = 0; di < M; di++) {
      // uçlar ve ayrıklığın (duvarın) başladığı / bittiği / yan değiştirdiği köşeler hep kalır; düz giden duvarın ara köşeleri sadeleşir
      const fo = di === 0 || di === M - 1 || (((VF[o + di] | VF[o + di - 1] | VF[o + di + 1]) & 16) !== 0 && (VF[o + di] !== VF[o + di - 1] || VF[o + di] !== VF[o + di + 1]));
      let bend = fo;
      if (!bend) {
        const q = o + di, xa = VX[q - 1], xb = VX[q + 1], w = xb - xa, t = w > 1e-9 ? (VX[q] - xa) / w : 0.5;
        bend = Math.abs(VZ[q] - (VZ[q - 1] + (VZ[q + 1] - VZ[q - 1]) * t)) > 2e-5 || Math.abs(VY[q] - (VY[q - 1] + (VY[q + 1] - VY[q - 1]) * t)) > 2e-5 || Math.abs(VB[q] - (VB[q - 1] + (VB[q + 1] - VB[q - 1]) * t)) > 2e-5;
      }
      if (bend) { forced[m] = fo ? 1 : 0; cand[m++] = di; }
    }
    keep.fill(0, 0, m);
    let sp = 0, lastF = 0;
    keep[0] = 1;
    for (let c = 1; c < m; c++) if (forced[c]) { keep[c] = 1; if (c - lastF > 1) { stack[sp++] = lastF; stack[sp++] = c; } lastF = c; }
    while (sp) {
      const e = stack[--sp], s = stack[--sp];
      if (e - s < 2) continue;
      const qa = o + cand[s], qb = o + cand[e], w = VX[qb] - VX[qa];
      let worst = tol, at = -1;
      for (let c = s + 1; c < e; c++) { const qc = o + cand[c], t = w > 1e-9 ? (VX[qc] - VX[qa]) / w : 0.5, d = Math.max(Math.abs(VZ[qc] - (VZ[qa] + (VZ[qb] - VZ[qa]) * t)), Math.abs(VY[qc] - (VY[qa] + (VY[qb] - VY[qa]) * t)), Math.abs(VB[qc] - (VB[qa] + (VB[qb] - VB[qa]) * t))); if (d > worst) { worst = d; at = c; } }
      if (at >= 0) { keep[at] = 1; stack[sp++] = s; stack[sp++] = at; stack[sp++] = at; stack[sp++] = e; }
    }
    let n = 0; for (let c = 0; c < m; c++) n += keep[c];
    const out = new Int32Array(n); n = 0;
    for (let c = 0; c < m; c++) if (keep[c]) out[n++] = cand[c];
    own.push(out);
  }
  // Her satır komşu satırların köşelerini de taşır: iki satır arasındaki şerit aynı x'lerde bölünür → yüksekliği farklı iki satırı tek bir uçtan
  // yelpazeyle bağlayan eğik ince üçgenler çıkmaz; ayrık (duvar) köşenin tam karşısında her zaman bir köşe bulunur.
  const merge = (a: Int32Array, b: Int32Array): Int32Array => {
    if (a === b) return a;
    const out = new Int32Array(a.length + b.length); let i = 0, j = 0, n = 0;
    while (i < a.length || j < b.length) { const v = j >= b.length || (i < a.length && a[i] <= b[j]) ? a[i++] : b[j++]; if (!n || out[n - 1] !== v) out[n++] = v; }
    return n === a.length ? a : n === b.length && b.length > a.length ? b : out.subarray(0, n);
  };
  const keys: Int32Array[] = [];
  for (let r = 0; r < nk; r++) { let k = own[r]; if (r > 0) k = merge(k, own[r - 1]); if (r + 1 < nk) k = merge(k, own[r + 1]); keys.push(k); }
  // ── 4. üçgenler ──
  let through = false;
  for (let i = 0; i < z.length; i++) if (z[i] <= floor) { through = true; break; }
  let est = 64; for (let r = 0; r + 1 < nk; r++) est += keys[r].length + keys[r + 1].length;
  let pos = new Float32Array(est * (through ? 2 : 1) * 12 + 4096), nrm = new Float32Array(pos.length), o = 0;
  let lin = new Float32Array(4096), lo = 0;
  const room = (n: number) => { if (o + n <= pos.length) return; const np = new Float32Array(Math.max(pos.length * 2, o + n)), nn = new Float32Array(np.length); np.set(pos.subarray(0, o)); nn.set(nrm.subarray(0, o)); pos = np; nrm = nn; };
  const line = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    if (z0 <= floor && z1 <= floor) return;
    if (lo + 6 > lin.length) { const nl = new Float32Array(lin.length * 2); nl.set(lin.subarray(0, lo)); lin = nl; }
    lin[lo] = x0; lin[lo + 1] = y0; lin[lo + 2] = z0; lin[lo + 3] = x1; lin[lo + 4] = y1; lin[lo + 5] = z1; lo += 6;
  };
  /** Köşe (satır r, sütun di) bir üçgende: ayrık köşede üçgenin durduğu yanın (bit: sol-alt 1 · sağ-alt 2 · sol-üst 4 · sağ-üst 8) kopyası. */
  const tx = [0, 0, 0], ty = [0, 0, 0], tz = [0, 0, 0], tq = [0, 0, 0], tl = [0, 0, 0];
  const put = (k: number, r: number, di: number, bit: number) => { const q = r * M + di, f = VF[q], lowSide = (f & bit) !== 0; tx[k] = VX[q]; ty[k] = VY[q]; tz[k] = lowSide ? VB[q] : VZ[q]; tq[k] = q; tl[k] = f & 16 ? (lowSide ? 1 : 2) : 0; };
  /** tx/ty/tz'deki üçgeni yazar (+z'den bakınca saat yönünün tersine). Köşe normali: köşenin hücresindeki düğümlerin teğet düzlemlerinden, yüzün
   *  normaline yakın olanların ortalaması (eğri yüzey pürüzsüz, kırığın öbür yanı karışmaz); hiçbiri yakın değilse yüzün kendi normali. */
  const flush = () => {
    const x0 = tx[0], y0 = ty[0], z0 = tz[0], x1 = tx[1], y1 = ty[1], z1 = tz[1], x2 = tx[2], y2 = ty[2], z2 = tz[2];
    if (z0 <= floor && z1 <= floor && z2 <= floor) return;   // boydan boya kesim: delik
    let fx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), fy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), fz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    const fl = Math.hypot(fx, fy, fz); if (fl < 1e-10) return;
    fx /= fl; fy /= fl; fz /= fl;
    room(through ? 18 : 9);
    pos[o] = x0; pos[o + 1] = y0; pos[o + 2] = z0; pos[o + 3] = x1; pos[o + 4] = y1; pos[o + 5] = z1; pos[o + 6] = x2; pos[o + 7] = y2; pos[o + 8] = z2;
    if (fz > 0.999995) { nrm[o] = 0; nrm[o + 1] = 0; nrm[o + 2] = 1; nrm[o + 3] = 0; nrm[o + 4] = 0; nrm[o + 5] = 1; nrm[o + 6] = 0; nrm[o + 7] = 0; nrm[o + 8] = 1; }
    else for (let k = 0; k < 3; k++) {
      const q = tq[k], r = (q / M) | 0, di = q - r * M, cj = rows[r] - 1, ci = di - 1, i0 = Math.max(0, ci), i1 = Math.min(nx, ci + 1), j0 = Math.max(0, cj), j1 = Math.min(ny, cj + 1), f = VF[q], side = tl[k];
      let ax = 0, ay = 0, az = 0;
      for (let c = 0; c < 4; c++) {
        if (side && ((f >> c & 1) !== 0) !== (side === 1)) continue;   // ayrık köşe: yalnız üçgenin durduğu yanın düğümleri
        const n = (c & 2 ? j1 : j0) * N + (c & 1 ? i1 : i0), ux = -gx[n], uy = -gy[n], il = 1 / Math.sqrt(ux * ux + uy * uy + 1);
        if ((ux * fx + uy * fy + fz) * il > SMOOTH_COS) { ax += ux * il; ay += uy * il; az += il; }
      }
      const al = Math.hypot(ax, ay, az);
      if (al > 1e-6) { nrm[o + k * 3] = ax / al; nrm[o + k * 3 + 1] = ay / al; nrm[o + k * 3 + 2] = az / al; } else { nrm[o + k * 3] = fx; nrm[o + k * 3 + 1] = fy; nrm[o + k * 3 + 2] = fz; }
    }
    o += 9;
    if (through) {   // arka yüz aynı üçgenlemeyle (deliğin karşılığı açık kalır)
      pos[o] = x0; pos[o + 1] = y0; pos[o + 2] = -T; pos[o + 3] = x2; pos[o + 4] = y2; pos[o + 5] = -T; pos[o + 6] = x1; pos[o + 7] = y1; pos[o + 8] = -T;
      for (let k = 0; k < 3; k++) { nrm[o + k * 3] = 0; nrm[o + k * 3 + 1] = 0; nrm[o + k * 3 + 2] = -1; }
      o += 9;
    }
  };
  /** Verilen normalle düz üçgen (yan yüz, duvar): sarım normale göre düzeltilir. */
  const face = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, ax: number, ay: number, az: number) => {
    const fx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), fy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), fz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    if (fx * fx + fy * fy + fz * fz < 1e-20) return;
    room(9);
    const sw = fx * ax + fy * ay + fz * az < 0;
    pos[o] = x0; pos[o + 1] = y0; pos[o + 2] = z0; pos[o + 3] = sw ? x2 : x1; pos[o + 4] = sw ? y2 : y1; pos[o + 5] = sw ? z2 : z1; pos[o + 6] = sw ? x1 : x2; pos[o + 7] = sw ? y1 : y2; pos[o + 8] = sw ? z1 : z2;
    for (let k = 0; k < 3; k++) { nrm[o + k * 3] = ax; nrm[o + k * 3 + 1] = ay; nrm[o + k * 3 + 2] = az; }
    o += 9;
  };
  /** Ayrık köşenin bir yanındaki (alçak / yüksek) düğümlerin teğet düzlemlerinden, duvarın (ax, ay) normaline EN YAKIN olanı → sn3 (duvarın komşu yüzeyi;
   *  gönyede öbür kenarın yüzeyi karışmaz). */
  const sn3 = [0, 0, 1];
  const sideNormal = (q: number, lowSide: boolean, ax: number, ay: number) => {
    const r = (q / M) | 0, di = q - r * M, cj = rows[r] - 1, ci = di - 1, i0 = Math.max(0, ci), i1 = Math.min(nx, ci + 1), j0 = Math.max(0, cj), j1 = Math.min(ny, cj + 1), fl = VF[q];
    let best = -2; sn3[0] = 0; sn3[1] = 0; sn3[2] = 1;
    for (let c = 0; c < 4; c++) { if (((fl >> c & 1) !== 0) !== lowSide) continue; const n = (c & 2 ? j1 : j0) * N + (c & 1 ? i1 : i0), ux = -gx[n], uy = -gy[n], il = 1 / Math.sqrt(ux * ux + uy * uy + 1), d = (ux * ax + uy * ay) * il; if (d > best) { best = d; sn3[0] = ux * il; sn3[1] = uy * il; sn3[2] = il; } }
  };
  /** V–W kenarının iki yanındaki üçgenler ayrık köşenin farklı kopyalarını (üst / alt) kullanıyorsa aradaki açıklığı duvarla kapatır (iki köşe de
   *  ayrıksa dörtgen, biri ayrıksa üçgen). 1. yan = V→W'nin SOLU. Duvar alçak (oyuk) yana bakar. Duvarın üst / alt kenarı komşu yüzeyle köşe yapıyorsa
   *  keskin kalır ve detay çizgisi alır; komşu yüzey zaten dikse (dik yokuşun ortasındaki duvar) kenarda normal onunkidir → geçiş pürüzsüz, çizgisiz.
   *  Döner: bir şey kapatıldı mı. */
  const wall = (qv: number, qw: number, v1low: boolean, v2low: boolean, w1low: boolean, w2low: boolean): boolean => {
    const vs = v1low !== v2low, ws = w1low !== w2low;
    if (!vs && !ws) return false;
    const xv = VX[qv], yv = VY[qv], xw = VX[qw], yw = VY[qw], dl = Math.hypot(xw - xv, yw - yv);
    if (dl < 1e-9) return true;
    const lx = -(yw - yv) / dl, ly = (xw - xv) / dl, vt = VZ[qv], vb = VB[qv], wt = VZ[qw], wb = VB[qw];
    if (vs && ws && v1low === w1low) {
      const s = v1low ? 1 : -1, ax = lx * s, ay = ly * s, o0 = o;
      face(xv, yv, vt, xw, yw, wt, xw, yw, wb, ax, ay, 0); face(xv, yv, vt, xw, yw, wb, xv, yv, vb, ax, ay, 0);
      const nv = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], ok = [false, false, false, false];   // V üst · W üst · V alt · W alt
      for (let c = 0; c < 4; c++) { sideNormal(c & 1 ? qw : qv, c >= 2, ax, ay); nv[c * 3] = sn3[0]; nv[c * 3 + 1] = sn3[1]; nv[c * 3 + 2] = sn3[2]; ok[c] = sn3[0] * ax + sn3[1] * ay >= 0.848; }
      // kenarın bir ucunda komşu yüzey dikse kenar boyunca pürüzsüzdür (duvarın köşesindeki uçta öbür duvarın yüzeyi görünür — o uç komşusunun normalini alır)
      // yumuşak duvar (dik yokuşun ortası — bıçak izinden bilinir): iki kenarı da pürüzsüzdür, çizgi almaz; komşu yüzeyi okunamayan uçta duvarın kendi normali
      const softWall = (VF[qv] & 64) !== 0 && (VF[qw] & 64) !== 0, softTop = softWall || ok[0] || ok[1], softBot = softWall || ok[2] || ok[3];
      for (let c = 0; c < 4; c++) if (!ok[c]) { const m = c ^ 1; if (ok[m]) { nv[c * 3] = nv[m * 3]; nv[c * 3 + 1] = nv[m * 3 + 1]; nv[c * 3 + 2] = nv[m * 3 + 2]; } else if (softWall) { nv[c * 3] = ax; nv[c * 3 + 1] = ay; nv[c * 3 + 2] = 0; } }
      if (softTop || softBot) for (let p = o0; p < o; p += 3) {
        const top = Math.abs(pos[p + 2] - (pos[p] === xv && pos[p + 1] === yv ? vt : wt)) < 1e-9, atW = !(pos[p] === xv && pos[p + 1] === yv) ? 1 : 0;
        if (top ? softTop : softBot) { const c = (top ? 0 : 2) + atW; nrm[p] = nv[c * 3]; nrm[p + 1] = nv[c * 3 + 1]; nrm[p + 2] = nv[c * 3 + 2]; }
      }
      if (!softTop) line(xv, yv, vt, xw, yw, wt);
      if (!softBot) line(xv, yv, vb, xw, yw, wb);
      return true;
    }
    if (vs) { const s = v1low ? 1 : -1; face(xv, yv, vt, xv, yv, vb, xw, yw, w1low ? wb : wt, lx * s, ly * s, 0); }
    if (ws) { const s = w1low ? 1 : -1; face(xw, yw, wt, xw, yw, wb, xv, yv, v2low ? vb : vt, lx * s, ly * s, 0); }
    return true;
  };
  /** KIRIK MI? İki düğümün teğet düzlemleri arasındaki açı belirginse VE komşu aralıklardakinden büyükse (eğri yüzeyin kendi dönüşü kırık sayılmaz;
   *  yayın başladığı teğet geçiş de). n0 / n3: aynı doğrultuda bir önceki / sonraki düğüm (yoksa −1). 1 − cos ≈ açı² / 2 ile karşılaştırılır. */
  const turn = (a: number, b: number): number => { const ax = gx[a], ay = gy[a], bx = gx[b], by = gy[b]; return 1 - (ax * bx + ay * by + 1) / Math.sqrt((ax * ax + ay * ay + 1) * (bx * bx + by * by + 1)); };
  const kink = (n0: number, n1: number, n2: number, n3: number): boolean => {
    if (Math.abs(z[n1] - z[n2]) < 1e-7 && gx[n1] === gx[n2] && gy[n1] === gy[n2]) return false;
    const t12 = turn(n1, n2); if (t12 < 0.0075) return false;   // ~7°
    const t01 = n0 >= 0 ? turn(n0, n1) : 0, t23 = n3 >= 0 ? turn(n2, n3) : 0;
    return t12 >= t01 * 0.98 && t12 >= t23 * 0.98 && t12 > 4.8 * Math.min(t01, t23) + 0.0015;
  };
  /** Çizgi parçası kırığın DOĞRULTUSUNDA mı (kırık = iki teğet düzlemin arakesiti)? Dar yerde üst üste binen kırıklarda komşu hücrelere atlayan, kırığa
   *  dik zikzak parçalar çizilmez — çizgi ya düzgün akar ya hiç çıkmaz. */
  const along = (n1: number, n2: number, qv: number, qw: number): boolean => {
    const cx = gy[n2] - gy[n1], cy = gx[n1] - gx[n2], dx = VX[qw] - VX[qv], dy = VY[qw] - VY[qv], cl = Math.hypot(cx, cy), dl = Math.hypot(dx, dy);
    return cl < 1e-9 || dl < 1e-9 || Math.abs(cx * dx + cy * dy) > 0.64 * cl * dl;
  };
  for (let r = 0; r + 1 < nk; r++) {
    const A = keys[r], B = keys[r + 1], ra = r, rb = r + 1, dja = rows[r], unitRows = rows[r + 1] === dja + 1;
    let a = 0, b = 0;
    while (a < A.length - 1 || b < B.length - 1) {
      // aynı aralık iki satırda da var: dörtgen — köşegeni, ortasındaki düğümün gerçek yüksekliğine uyan seçilir (çapraz geçen kırık düz çıkar)
      if (a < A.length - 1 && b < B.length - 1 && A[a] === B[b] && A[a + 1] === B[b + 1]) {
        const d0 = A[a], d1 = A[a + 1];
        let alt = false;
        if (unitRows && d1 === d0 + 1) {
          put(0, ra, d0, 8); put(1, ra, d1, 4); const xa = tx[0], ya = ty[0], za = tz[0], xb = tx[1], yb = ty[1], zb = tz[1];
          put(0, rb, d1, 1); put(1, rb, d0, 2); const xc = tx[0], yc = ty[0], zc = tz[0], xd = tx[1], yd = ty[1], zd = tz[1];
          const Nx = xs[d0], Ny = ys[dja], zN = z[dja * N + d0];
          // köşegen 1: b–d · köşegen 2: a–c — düğümün izdüşümündeki yükseklikleri
          const on = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => { const ex = x1 - x0, ey = y1 - y0, l2 = ex * ex + ey * ey, t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((Nx - x0) * ex + (Ny - y0) * ey) / l2)) : 0.5; return z0 + (z1 - z0) * t; };
          const e1 = on(xb, yb, zb, xd, yd, zd), e2 = on(xa, ya, za, xc, yc, zc);
          alt = Math.abs(e1 - e2) > 1e-4 && Math.abs(e2 - zN) < Math.abs(e1 - zN);
        }
        if (alt) { put(0, ra, d0, 8); put(1, ra, d1, 4); put(2, rb, d1, 1); flush(); put(0, ra, d0, 8); put(1, rb, d1, 1); put(2, rb, d0, 2); flush(); }
        else { put(0, ra, d0, 8); put(1, ra, d1, 4); put(2, rb, d0, 2); flush(); put(0, ra, d1, 4); put(1, rb, d1, 1); put(2, rb, d0, 2); flush(); }
        a++; b++;
        continue;
      }
      if (b >= B.length - 1 || (a < A.length - 1 && A[a + 1] <= B[b + 1])) { put(0, ra, A[a], 8); put(1, ra, A[a + 1], 4); put(2, rb, B[b], B[b] >= A[a + 1] ? 1 : B[b] <= A[a] ? 2 : 1); flush(); a++; }
      else { put(0, ra, A[a], A[a] <= B[b] ? 8 : 4); put(1, rb, B[b + 1], 1); put(2, rb, B[b], 2); flush(); b++; }
    }
    // basamaklar (aynı sütun, iki satır): duvar kapatması + kırık çizgi
    for (let ia = 1, ib = 1; ia < A.length - 1 && ib < B.length - 1;) {
      if (A[ia] < B[ib]) { ia++; continue; }
      if (A[ia] > B[ib]) { ib++; continue; }
      const di = A[ia], qv = ra * M + di, qw = rb * M + di, fv = VF[qv], fw = VF[qw];
      ia++; ib++;
      if (((fv | fw) & 16) && wall(qv, qw, (fv & 4) !== 0, (fv & 8) !== 0, (fw & 1) !== 0, (fw & 2) !== 0)) continue;
      const jn = dja * N;   // düğüm satırı dja, sütunlar di−1 ve di
      if ((fv & 48) && (fw & 48) && kink(di >= 2 ? jn + di - 2 : -1, jn + di - 1, jn + di, di + 1 <= nx ? jn + di + 1 : -1) && along(jn + di - 1, jn + di, qv, qw)) line(VX[qv], VY[qv], VZ[qv], VX[qw], VY[qw], VZ[qw]);
    }
  }
  // satır kenarları (aynı satır, komşu iki köşe): duvar kapatması + kırık çizgi
  for (let r = 1; r < nk - 1; r++) {
    const K = keys[r], cj = rows[r] - 1, ro = r * M;
    for (let c = 0; c + 1 < K.length; c++) {
      const d0 = K[c], d1 = K[c + 1], qv = ro + d0, qw = ro + d1, fv = VF[qv], fw = VF[qw];
      if (((fv | fw) & 16) && wall(qv, qw, (fv & 8) !== 0, (fv & 2) !== 0, (fw & 4) !== 0, (fw & 1) !== 0)) continue;
      let all = (fv & 48) !== 0 && (fw & 48) !== 0;
      for (let di = d0; di < d1 && all; di++) { const n1 = cj * N + di, n2 = n1 + N; all = kink(cj >= 1 ? n1 - N : -1, n1, n2, cj + 2 <= ny ? n2 + N : -1); }   // düğüm sütunu di, satırlar cj ve cj+1
      if (all && along(cj * N + d0, cj * N + d0 + N, qv, qw)) line(VX[qv], VY[qv], VZ[qv], VX[qw], VY[qw], VZ[qw]);
    }
  }
  // ── 5. yan yüzler: ön yüzün kenarından arkaya ──
  const side = (qv: number, zv: number, qw: number, zw: number, ax: number, ay: number) => {
    if (zv <= floor && zw <= floor) return;
    const xv = VX[qv], yv = VY[qv], xw = VX[qw], yw = VY[qw];
    face(xv, yv, zv, xw, yw, zw, xw, yw, -T, ax, ay, 0); face(xv, yv, zv, xw, yw, -T, xv, yv, -T, ax, ay, 0);
  };
  const zOf = (q: number, bit: number) => (VF[q] & bit ? VB[q] : VZ[q]);
  const K0 = keys[0], K1 = keys[nk - 1], top = (nk - 1) * M;
  for (let c = 0; c + 1 < K0.length; c++) side(K0[c], zOf(K0[c], 8), K0[c + 1], zOf(K0[c + 1], 4), 0, -1);
  for (let c = 0; c + 1 < K1.length; c++) side(top + K1[c], zOf(top + K1[c], 2), top + K1[c + 1], zOf(top + K1[c + 1], 1), 0, 1);
  for (let r = 0; r + 1 < nk; r++) {
    const qa = r * M, qb = qa + M;
    side(qa, zOf(qa, 8), qb, zOf(qb, 2), -1, 0);
    side(qa + M - 1, zOf(qa + M - 1, 4), qb + M - 1, zOf(qb + M - 1, 1), 1, 0);
  }
  if (!through) { face(0, 0, -T, 0, H, -T, W, H, -T, 0, 0, -1); face(0, 0, -T, W, H, -T, W, 0, -T, 0, 0, -1); }
  return { pos: pos.slice(0, o), nrm: nrm.slice(0, o), tris: o / 9, ms: performance.now() - t0, lines: lin.slice(0, lo) };
}
/* ATÖLYE GÖRÜNÜŞÜ: ışık ağın köşe renklerine işlenir (sahnenin ışığı düz ve parlak — oyuklar seçilmez). Kesilmemiş ön yüz açık (kaplama), bıçağın
   değdiği her yer ham MDF rengi → "nereden ne alındı" ilk bakışta görünür. Aynı dil küçük resimlerde (shadeField). */
const LOOK = { face: [0.957, 0.937, 0.898], raw: [0.80, 0.655, 0.47], light: [-0.47, 0.57, 0.67] } as const;
const lookAt = (nx: number, ny: number, nz: number, z: number, out: Float32Array | number[], o: number): void => {
  // kesilmiş: yüzün altında ya da eğimli (kırık çizginin tam üstündeki köşe z = 0'dadır — rengi, ait olduğu üçgenin normali belirler)
  const lam = Math.max(0, nx * LOOK.light[0] + ny * LOOK.light[1] + nz * LOOK.light[2]), cut = z < -0.02 || nz < 0.9995;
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
  g.userData.lines = lineGeometry(m.lines);
  return g;
}
/** DETAY ÇİZGİLERİ (Goker, 28 Ara 2026: "çıkan şeklin detayına göre çok ama çok ince bir çizgi at ki model kendini hafifçe belli etsin … ultra ince,
 *  belli belirsiz"): ağın kırık çizgileri ve duvar kenarları, çizgi geometrisi olarak. Sahne bunları tek piksel, çok düşük yoğunlukta çizer (FORM_LINE). */
function lineGeometry(lines: Float32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(lines, 3));
  if (lines.length) g.computeBoundingSphere();
  return g;
}
/** Detay çizgisinin görünüşü: koyu yüzeyde açık, açık yüzeyde koyu olsun diye renk yüzeyin tonuna göre seçilir (Scene / DoorFormsView). */
export const FORM_LINE = { dark: '#2e261f', light: '#fff8ee', opacity: 0.2 } as const;
/** Eşit aralıklı alanın hücre boyu: `sim` simülasyon (her karede yeniden) · `thumb` küçük resim. `fine` (atölyedeki sonuç) ve `scene` (sahnedeki
 *  kapaklar) uyarlanır ızgarayla kurulur (gridFor) — buradaki değerleri yalnız eşit aralıklı bir alan isteyenler içindir. */
export type FormQuality = 'fine' | 'scene' | 'sim' | 'thumb';
export function cellOf(W: number, H: number, q: FormQuality, slow = false): number {
  const m = Math.max(W, H);
  if (q === 'thumb') return Math.max(1.2, m / 190);
  if (q === 'sim') return Math.max(0.9, Math.min(2, m / 520)) * (slow ? 1.4 : 1);
  if (q === 'fine') return Math.max(0.3, Math.min(0.75, m / 1700)) * (slow ? 1.6 : 1);
  return Math.max(0.5, Math.min(1.1, m / 1000)) * (slow ? 1.5 : 1);
}
/* UYARLANIR IZGARA: düğümler bıçağın geçtiği KUŞAKLARDA sık (`fine` mm), düz yerde seyrek (`coarse` mm) dizilir. Kapağın çoğu düzdür → eşit aralıklı
   ızgaranın üçte biri kadar düğümle kanalın içinde 3–4 kat ince çözünürlük (profilin dar kademeleri, dudakları, dik kenarın dibi ayrı ayrı çıkar).
   Kuşak, geçişin her parçasından okunur: düşey parça yalnız x'i, yatay parça yalnız y'yi sıklaştırır (uçlarında öbür ekseni de — köşe / uç); eğik ya da
   yükselen parça sınırlayan kutusunun iki eksenini de. Tarama satırları sıklaştırmaz (kenarı kenar geçişi çizer). Toplam düğüm `cap`i aşarsa ince
   adım büyütülür (bütün yüzeyi çapraz çizgilerle dolu bir kapak da sınırlı bellekle kurulur). */
const GRID = { fine: { fine: 0.16, coarse: 1.6, cap: 2e6 }, scene: { fine: 0.3, coarse: 2, cap: 0.8e6 } } as const;
function gridFor(s: FormSolve, W: number, H: number, T: number, q: 'fine' | 'scene', slow: boolean): Field {
  const G = GRID[q], hc = G.coarse, cap = G.cap * (slow ? 0.6 : 1), bx: number[] = [], by: number[] = [];
  for (const p of s.passes) {
    if (p.fill) continue;
    const a = p.pts;
    for (let i = 3; i < a.length; i += 3) {
      const x0 = a[i - 3], y0 = a[i - 2], z0 = a[i - 1], x1 = a[i], y1 = a[i + 1], z1 = a[i + 2], zl = Math.min(z0, z1);
      if (!(zl < 0)) continue;
      const R = cutRadius(p.lut, -zl), ax = Math.abs(x1 - x0), ay = Math.abs(y1 - y0), level = Math.abs(z1 - z0) < 1e-5;
      if (level && ax <= 1e-6 + 0.002 * ay) { bx.push(x0 - R, x0 + R); by.push(y0 - R, y0 + R, y1 - R, y1 + R); }
      else if (level && ay <= 1e-6 + 0.002 * ax) { by.push(y0 - R, y0 + R); bx.push(x0 - R, x0 + R, x1 - R, x1 + R); }
      else { bx.push(Math.min(x0, x1) - R, Math.max(x0, x1) + R); by.push(Math.min(y0, y1) - R, Math.max(y0, y1) + R); }
    }
  }
  const axis = (L: number, bands: number[], hf: number): Float64Array => {
    const iv: [number, number][] = [], m = 3 * hf;
    for (let i = 0; i < bands.length; i += 2) { const a = Math.max(0, bands[i] - m), b = Math.min(L, bands[i + 1] + m); if (b > a) iv.push([a, b]); }
    iv.sort((u, v) => u[0] - v[0]);
    const out = [0];
    let at = 0, ia = -1, ib = -1;
    const span = (to: number, h: number) => { if (to <= at + 1e-6) return; const n = Math.max(1, Math.round((to - at) / h)); for (let k = 1; k <= n; k++) out.push(k === n ? to : at + (to - at) * k / n); at = to; };
    const flush = () => { if (ia < 0) return; span(ia, hc); span(ib, hf); };
    for (const [a, b] of iv) { if (ia >= 0 && a <= ib + hc * 0.5) { if (b > ib) ib = b; } else { flush(); ia = a; ib = b; } }
    flush(); span(L, hc);
    if (out.length < 3) return Float64Array.from([0, L / 2, L]);
    return Float64Array.from(out);
  };
  let hf = Math.min(hc, G.fine * (slow ? 1.5 : 1)), xs = axis(W, bx, hf), ys = axis(H, by, hf);
  for (let it = 0; it < 4 && xs.length * ys.length > cap && hf < hc; it++) { hf = Math.min(hc, hf * Math.sqrt(xs.length * ys.length / cap) * 1.03); xs = axis(W, bx, hf); ys = axis(H, by, hf); }
  return gridField(W, H, T, xs, ys);
}
export interface FormBuild { mesh: FormMesh; solve: FormSolve; field: Field; ms: number }
/** Form → ağ, verilen kapak ölçüsünde (tek çağrı: çöz + kes + ağ). */
export function buildForm(form: DoorForm, W: number, H: number, T: number, cutters: FormCutter[], q: FormQuality, slow = false): FormBuild {
  const t0 = performance.now(), solve = solveForm(form, W, H, T, cutters);
  const field = carveField(q === 'fine' || q === 'scene' ? gridFor(solve, W, H, T, q, slow) : newField(W, H, T, cellOf(W, H, q, slow)), solve);
  const mesh = fieldMesh(field, q === 'fine' ? 0.008 : 0.02);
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
  const c = clone(src), now = Date.now(), nid = new Map(c.ops.map(o => [o.id, genId('fop')]));
  return saveForms([...st.forms, { ...c, id: genId('dform'), name: freeName(src.name, st.forms.map(f => f.name)), ops: c.ops.map(o => ({ ...o, id: nid.get(o.id)!, ...(o.from ? { from: nid.get(o.from) ?? o.from } : {}) })), createdAt: now, updatedAt: now }]);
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
  // Detay çizgileri (kırıklar, duvar kenarları): aynı dönüşümle panelin koordinatına.
  const BL = base.lines, LP = new Float32Array(BL.length), p3 = [0, 0, 0];
  for (let i = 0; i < BL.length; i += 3) { p3[ua] = O[ua] + BL[i] * us; p3[va] = O[va] + BL[i + 1] * vs; p3[na] = O[na] + BL[i + 2] * ns; LP[i] = p3[0]; LP[i + 1] = p3[1]; LP[i + 2] = p3[2]; }
  geo.userData.lines = lineGeometry(LP);
  (hit?.geo.userData.relief as THREE.BufferGeometry | undefined)?.dispose();
  (hit?.geo.userData.lines as THREE.BufferGeometry | undefined)?.dispose();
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
