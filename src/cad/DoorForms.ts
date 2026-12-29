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
           Yan yüzler ön ve arka yüzün kenar yüksekliğini izler (kenar profili). Ağla birlikte DETAY ÇİZGİLERİ çıkar (kırıklar, duvar kenarları):
           sahne bunları çok ince, belli belirsiz çizer.
   İKİ YÜZ Her işlem bir YÜZE aittir (FormOp.face): arka yüzün işlemleri aynı ızgarada ikinci bir alandır (Field.back), yolları arkadan bakarak
           çözülüp ön yüzün eksenine aynalanır (mirrorPass). Kesim kalınlıkta DURMAZ (ham derinlik saklanır): bir yüzün TABANI öbür yüzün yüzeyidir
           (sideMesh) — iki yüzün derinlikleri toplamı kalınlığa vardığı yerde panel DELİKTİR, arkası boş görünür. Boydan boya kesimle çevresinden
           kopan parça düşer (looseParts). Ön + arka + yan yüzler assemble'da birleşir.
   BİÇİM   Kapak dikdörtgen değilse (FormShape: gövdeye uydurulmuş, eğik / kemerli / çentikli) ağ o biçime kırpılır, yan yüzler biçimin kenarlarını
           izler; kapağın çerçevesine bağlı çizimler (kenardan eşit içeride kapalı çizgi) dikdörtgeni değil BİÇİMİ izler (followOutline).
   BÜKÜM   Panel bükülmüşse (eğri yüz paneli, bombeli / iç bükey / köşesi radüslü kapak — PanelEngine.bendDoorToBody) yüzü AÇINIMIYLA işlenir:
           kesit zinciri yay boyuyla açılır (buildPanelFace), form düz açınımda çözülür, ağ zincir boyunca dilimlenip (sliceX) yüzeye sarılır.
   Bu dosya çizim / sahne katmanını tanımaz (DoorFormsView): motor + kütüphane + panele atama. */
import * as THREE from 'three';
import { create } from 'zustand';
import { type Shape, type SketchFeature, slowDevice, useAppStore, shapeById } from './store';
import { genId, getFacesAndGroups, localBboxOf, placeSketchShapes } from './Geometry';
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
  /** HANGİ YÜZ (Goker, 29 Ara 2026: "bir kapağın her yüzüne işlem yapabileyim, ön tarafına bir model arka tarafına başka bir model"): yoksa ön yüz.
   *  Arka yüzün çizimi kapağa ARKADAN bakarak çizilir (x sağa: önden bakınca sola); derinlik arka yüzden içeri ölçülür. */
  face?: 'back';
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
// ───────── KAPAĞIN BİÇİMİ ─────────
/** KAPAĞIN BİÇİMİ (Goker, 29 Ara 2026: "kapak şekilli olsa bile modeli parametrik yaptıysam her türlü şekle uyum sağlamalı"): dikdörtgen olmayan
 *  kapağın / panelin ön yüzü, form çerçevesinde (0…W × 0…H kutusunun içinde). Form kutuda çözülür; kapağın kenarına paralel çerçeve çizimleri
 *  kutunun değil BİÇİMİN kenarından ötelenir (followOutline); ağ biçime kırpılır, yan yüzler biçimin kenarına kurulur (assemble). */
export interface FormShape {
  /** aynı biçim = aynı anahtar (ağ deposu) */ key: string;
  /** dışbükey parçalar (saat yönünün tersine): köşeler x0,y0,… · kenar başına dış sınır kenarının sırası (−1: iç kenar) · kutusu */
  pieces: { p: number[]; e: number[]; x0: number; y0: number; x1: number; y1: number }[];
  /** dış sınır kenarları, kenar başına 5 sayı: başı (ax, ay) · birim yönü (dx, dy) · boyu — bölge solda, dışa normal (dy, −dx) */
  edges: number[];
  /** kapalı çevreler (x0,y0,…; dış çevre saat yönünün tersine, delik saat yönünde), en büyüğü başta */
  loops: number[][];
}
/** Ön yüzün üçgenlerinden (üçgen başına x0,y0,x1,y1,x2,y2 — form çerçevesinde) biçim. Yüz kutuyu dolduruyorsa (dikdörtgen; kulp deliği gibi küçük
 *  eksikler sayılmaz) null. */
export function shapeOf(tris: ArrayLike<number>, W: number, H: number): FormShape | null {
  const pieces: FormShape['pieces'] = [], Q = (v: number) => Math.round(v * 500), key = (ax: number, ay: number, bx: number, by: number) => `${Q(ax)},${Q(ay)},${Q(bx)},${Q(by)}`, have = new Set<string>();
  let area = 0;
  for (let i = 0; i + 5 < tris.length; i += 6) {
    const x0 = tris[i], y0 = tris[i + 1];
    let x1 = tris[i + 2], y1 = tris[i + 3], x2 = tris[i + 4], y2 = tris[i + 5], a2 = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(a2) < 1e-6) continue;
    if (a2 < 0) { const tx = x1, ty = y1; x1 = x2; y1 = y2; x2 = tx; y2 = ty; a2 = -a2; }
    area += a2 / 2;
    pieces.push({ p: [x0, y0, x1, y1, x2, y2], e: [-1, -1, -1], x0: Math.min(x0, x1, x2), y0: Math.min(y0, y1, y2), x1: Math.max(x0, x1, x2), y1: Math.max(y0, y1, y2) });
    have.add(key(x0, y0, x1, y1)); have.add(key(x1, y1, x2, y2)); have.add(key(x2, y2, x0, y0));
  }
  if (!pieces.length || area > W * H - Math.max(80, W * H * 2e-4)) return null;
  const edges: number[] = [], ends: number[] = [], from = new Map<string, number[]>();
  for (const pc of pieces) for (let e = 0; e < 3; e++) {
    const ax = pc.p[e * 2], ay = pc.p[e * 2 + 1], bx = pc.p[((e + 1) % 3) * 2], by = pc.p[((e + 1) % 3) * 2 + 1];
    if (have.has(key(bx, by, ax, ay))) continue;   // karşı yönlüsü var: iç kenar
    const l = Math.hypot(bx - ax, by - ay); if (l < 1e-6) continue;
    const k = edges.length / 5, sk = `${Q(ax)},${Q(ay)}`;
    pc.e[e] = k; edges.push(ax, ay, (bx - ax) / l, (by - ay) / l, l); ends.push(bx, by);
    const at = from.get(sk); if (at) at.push(k); else from.set(sk, [k]);
  }
  // çevreler: sınır kenarları uç uca
  const used = new Uint8Array(edges.length / 5), loops: number[][] = [];
  for (let k0 = 0; k0 < used.length; k0++) {
    if (used[k0]) continue;
    const lp: number[] = [];
    for (let k = k0, guard = 0; k >= 0 && !used[k] && guard <= used.length; guard++) {
      used[k] = 1; lp.push(edges[k * 5], edges[k * 5 + 1]);
      const nx = from.get(`${Q(ends[k * 2])},${Q(ends[k * 2 + 1])}`); k = nx ? nx.find(q => !used[q]) ?? -1 : -1;
    }
    if (lp.length >= 6) loops.push(lp);
  }
  loops.sort((a, b) => area2(b) - area2(a));
  let h = 2166136261;
  for (const lp of loops) for (const v of lp) { h ^= Math.round(v * 10) & 0xffff; h = Math.imul(h, 16777619); h ^= (Math.round(v * 10) >> 16) & 0xffff; h = Math.imul(h, 16777619); }
  return { key: `${loops.length}.${edges.length / 5}.${(h >>> 0).toString(36)}.${Math.round(area)}`, pieces, edges, loops };
}
/** Çevrenin sadeleşmiş hâli: üst üste / aynı doğru üstündeki ara noktalar atılır. */
function tidyLoop(lp: number[]): number[] {
  let p = lp;
  for (let pass = 0; pass < 3; pass++) {
    const n = p.length / 2, o: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n, ux = p[i * 2] - p[a * 2], uy = p[i * 2 + 1] - p[a * 2 + 1], vx = p[b * 2] - p[i * 2], vy = p[b * 2 + 1] - p[i * 2 + 1], lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (lu < 1e-3) continue;
      if (lv > 1e-3 && Math.abs(ux * vy - uy * vx) < 1e-5 * lu * lv && ux * vx + uy * vy > 0) continue;
      o.push(p[i * 2], p[i * 2 + 1]);
    }
    if (o.length === p.length || o.length < 6) break;
    p = o;
  }
  return p;
}
/** KENARI İZLEYEN ÇİZİM: kapalı çizim, kapağın kutusuna paralel bir dikdörtgense (köşeleri yuvarlak da olabilir) kapağın kenarından sabit uzaklıkta
 *  giden bir çerçevedir → biçimli kapakta kutunun değil BİÇİMİN kenarından aynı uzaklıkta gider. Uzaklık yana göre farklıysa (alt ray daha geniş) biçimin
 *  her kenarı baktığı yöne göre pay alır. Dikdörtgen olmayan çizim olduğu gibi kalır (kutuya göre yerleşir, kapağın dışında kalan yeri kırpılır).
 *  `loop`: kapağın dış çevresi (saat yönünün tersine). Döner: yeni çizgi, ya da null (izlemez / dar yerde kurulamaz). */
function followOutline(pl: Poly, W: number, H: number, loop: number[]): Poly | null {
  if (!pl.closed || pl.p.length < 8) return null;
  const q = pl.p, n = q.length / 2;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, q[i * 2]); x1 = Math.max(x1, q[i * 2]); y0 = Math.min(y0, q[i * 2 + 1]); y1 = Math.max(y1, q[i * 2 + 1]); }
  const L = x0, R = W - x1, B = y0, Tp = H - y1, tol = 0.02;
  if (L < -tol || R < -tol || B < -tol || Tp < -tol || x1 - x0 < 1 || y1 - y0 < 1) return null;
  // köşe yarıçapı: düz kenarların köşelere uzaklığı (sekizi de aynı olmalı)
  let rc = -1, okr = true;
  const seen = (v: number) => { if (rc < 0) rc = v; else if (Math.abs(rc - v) > 0.06) okr = false; };
  for (const [ax, lo, hi, at] of [[0, y0, y1, x0], [0, y0, y1, x1], [1, x0, x1, y0], [1, x0, x1, y1]] as const) {
    let a = Infinity, b = -Infinity;
    for (let i = 0; i < n; i++) if (Math.abs(q[i * 2 + ax] - at) < tol) { const c = q[i * 2 + 1 - ax]; if (c < a) a = c; if (c > b) b = c; }
    if (!(b > a)) return null;
    seen(a - lo); seen(hi - b);
  }
  if (!okr || rc < 0 || rc * 2 > Math.min(x1 - x0, y1 - y0) + 0.1) return null;
  for (let i = 0; i < n; i++) {
    const x = q[i * 2], y = q[i * 2 + 1], cx = x < x0 + rc ? x0 + rc : x > x1 - rc ? x1 - rc : NaN, cy = y < y0 + rc ? y0 + rc : y > y1 - rc ? y1 - rc : NaN;
    if (cx === cx && cy === cy) { if (Math.abs(Math.hypot(x - cx, y - cy) - rc) > 0.06) return null; }
    else if (Math.abs(x - x0) > tol && Math.abs(x - x1) > tol && Math.abs(y - y0) > tol && Math.abs(y - y1) > tol) return null;
  }
  // çevrenin kenarları: başı, yönü, dışa normali, payı
  const lp = tidyLoop(loop), m = lp.length / 2; if (m < 3) return null;
  type Ln = { ax: number; ay: number; dx: number; dy: number; d: number };
  let lines: Ln[] = [];
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m, ex = lp[j * 2] - lp[i * 2], ey = lp[j * 2 + 1] - lp[i * 2 + 1], l = Math.hypot(ex, ey); if (l < 1e-6) continue;
    const dx = ex / l, dy = ey / l, nx = dy, ny = -dx, wl = Math.max(0, -nx), wr = Math.max(0, nx), wb = Math.max(0, -ny), wt = Math.max(0, ny);
    lines.push({ ax: lp[i * 2], ay: lp[i * 2 + 1], dx, dy, d: L * wl * wl + R * wr * wr + B * wb * wb + Tp * wt * wt });
  }
  // içe öteleme: ardışık iki kenarın öteleme doğrularının kesişimi; ters dönen (yok olan) kenar atılır, komşuları buluşur
  let pts: number[] = [];
  for (let round = 0; round < 64; round++) {
    const k = lines.length; if (k < 3) return null;
    pts = [];
    for (let i = 0; i < k; i++) {
      const a = lines[(i + k - 1) % k], b = lines[i], cr = a.dx * b.dy - a.dy * b.dx;
      // öteleme doğruları: P = A + n_in·d + t·D, n_in = (−dy, dx)
      const pax = a.ax - a.dy * a.d, pay = a.ay + a.dx * a.d, pbx = b.ax - b.dy * b.d, pby = b.ay + b.dx * b.d;
      if (Math.abs(cr) < 1e-7) { pts.push(pbx, pby); continue; }
      const t = ((pbx - pax) * b.dy - (pby - pay) * b.dx) / cr;
      pts.push(pax + a.dx * t, pay + a.dy * t);
    }
    const dead: number[] = [];
    for (let i = 0; i < k; i++) { const j = (i + 1) % k, b = lines[i]; if ((pts[j * 2] - pts[i * 2]) * b.dx + (pts[j * 2 + 1] - pts[i * 2 + 1]) * b.dy < 1e-6) dead.push(i); }
    if (!dead.length) break;
    if (round === 63) return null;
    // dar çıkıntı (dil): yok olan kenarın iki komşusu karşılıklı duvarlarsa (ters yönlü) ötelemeleri birbirini geçmiştir — çıkıntı tümüyle kalkar
    for (const i of [...dead]) { const a = (i + k - 1) % k, b = (i + 1) % k; if (lines[a].dx * lines[b].dx + lines[a].dy * lines[b].dy < -0.999) dead.push(a, b); }
    lines = lines.filter((_, i) => !dead.includes(i));
  }
  if (area2(pts) <= 1) return null;
  // köşe yuvarlama: çizimin köşe yarıçapı, biçimin belirgin (≥ ~15°) dışbükey köşelerine
  if (rc > 0.05) {
    const k = pts.length / 2, o: number[] = [], step = Math.max(0.03, 2 * Math.acos(Math.max(0, 1 - 0.02 / rc)));
    for (let i = 0; i < k; i++) {
      const a = (i + k - 1) % k, b = (i + 1) % k, x = pts[i * 2], y = pts[i * 2 + 1], ux = x - pts[a * 2], uy = y - pts[a * 2 + 1], vx = pts[b * 2] - x, vy = pts[b * 2 + 1] - y, lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      const cr = (ux * vy - uy * vx) / (lu * lv || 1), dt = (ux * vx + uy * vy) / (lu * lv || 1), turn = Math.atan2(cr, dt), cut = rc * Math.tan(turn / 2);
      if (turn < 0.26 || cut > Math.min(lu, lv) * 0.49) { o.push(x, y); continue; }
      const sx = x - ux / lu * cut, sy = y - uy / lu * cut, cx = sx - uy / lu * rc, cy = sy + ux / lu * rc, a0 = Math.atan2(sy - cy, sx - cx), steps = Math.max(1, Math.ceil(turn / step));
      for (let s = 0; s <= steps; s++) { const an = a0 + turn * s / steps; o.push(cx + Math.cos(an) * rc, cy + Math.sin(an) * rc); }
    }
    pts = o;
  }
  return { p: pts, closed: true };
}
/** ARKA YÜZ geçişi: çizim kapağa arkadan bakılarak çözülmüştür → ön yüzün çerçevesine aynalanır (x → W − x). Köşe gönyesinde iki kenar yer değiştirir. */
function mirrorPass(p: ToolPass, W: number): void {
  for (let i = 0; i < p.pts.length; i += 3) p.pts[i] = W - p.pts[i];
  if (p.corner) { const c = p.corner; p.corner = [W - c[0], c[1], c[2], -c[5], c[6], -c[3], c[4]]; }
  p.back = true;
}
/** Derinlik kapağın kalınlığını bu kadar aşabilir (bıçak tablaya girer): boydan boya kesimde uç yüzeyin altına iner, arkadaki delik gerçek genişliğinde açılır. */
const OVERCUT = 40;
/** Takım yolu geçişi: uç noktaları (x, y, z ≤ 0) — z değişiyorsa bıçak yükselerek / alçalarak gider (sivri köşe çıkışı). Arka yüzün geçişinde
 *  (`back`) noktalar yine ön yüzün çerçevesindedir, z arka yüzden içeri ölçülür. */
export interface ToolPass { opId: string; lut: CutterLut; pts: Float32Array; len: number; back?: boolean; /** taramanın iç satırı (kenarı kenar geçişi çizer — ızgara bunun için sıklaşmaz) */ fill?: boolean;
  /** SİVRİ KÖŞE çıkışı: bıçak bu yolda yükselerek köşeye gider (simülasyon); kesimi yol bitince GÖNYE olarak işlenir — Cx,Cy,z, iki kenarın dış normali (carveCorner) */ corner?: number[] }
const passOf = (opId: string, lut: CutterLut, xyz: number[]): ToolPass => {
  let len = 0;
  for (let i = 3; i < xyz.length; i += 3) len += Math.hypot(xyz[i] - xyz[i - 3], xyz[i + 1] - xyz[i - 2], xyz[i + 2] - xyz[i - 1]);
  return { opId, lut, pts: new Float32Array(xyz), len };
};
const flat = (pl: Poly, z: number): number[] => { const o: number[] = [], n = pl.p.length / 2; for (let i = 0; i < n; i++) o.push(pl.p[i * 2], pl.p[i * 2 + 1], z); if (pl.closed) o.push(pl.p[0], pl.p[1], z); return o; };
export interface FormSolve { passes: ToolPass[]; /** işlemlerin çözülmüş çizgileri (sahnede gösterim) */ lines: Record<string, Float32Array[]>; errors: Record<string, string>; length: number }
/** Formun bütün takım yolu, verilen kapak ölçüsünde. İşlem çözülemezse atlanır, nedeni `errors`a yazılır. */
export function solveForm(form: DoorForm, W: number, H: number, T: number, cutters: FormCutter[], shape: FormShape | null = null): FormSolve {
  const vars = formVars(form, W, H, T), passes: ToolPass[] = [], errors: Record<string, string> = {}, lines: FormSolve['lines'] = {}, placed = new Map<SketchFeature, Shape2[]>();
  // biçimli kapak: dış çevre (arka yüzün çizimi için aynası)
  const loopF = shape?.loops[0] ?? null, loopB = loopF ? (() => { const o: number[] = []; for (let i = loopF.length - 2; i >= 0; i -= 2) o.push(W - loopF[i], loopF[i + 1]); return o; })() : null;
  const backIds = new Set(form.ops.filter(o => o.face === 'back').map(o => o.id));
  for (const op of form.ops) {
    const sk = opSketch(form.ops, op);
    if (!sk?.shapes.length) { errors[op.id] = 'Nothing drawn yet'; continue; }
    const cutter = cutters.find(c => c.id === op.cutterId), lut = cutter ? cutterLut(cutter) : 'Pick a knife';
    let shapes: Shape2[];
    // Çizim BÜTÜN olarak çözülür (ölçüler / sabit nokta öbür çizgilere dayanabilir), işlem kendi çizgilerini ondan alır. Aynı çizimin işlemleri çözümü paylaşır.
    try { const hit = placed.get(sk); shapes = hit ?? placeSketchShapes(sk, W, H, vars); if (!hit) placed.set(sk, shapes); } catch (e) { errors[op.id] = (e as Error)?.message || 'The drawing could not be solved'; continue; }
    if (op.lines) { const ids = sketchLineIds(sk), on = new Set(op.lines); shapes = shapes.filter((_, i) => on.has(ids[i])); if (!shapes.length) { errors[op.id] = 'Its line is gone — pick a line for it'; continue; } }
    let polys = polysOf(shapes);
    if (loopF) polys = polys.map(pl => followOutline(pl, W, H, op.face === 'back' ? loopB! : loopF) ?? pl);
    lines[op.id] = polys.map(pl => new Float32Array(pl.closed ? [...pl.p, pl.p[0], pl.p[1]] : pl.p));
    if (typeof lut === 'string') { errors[op.id] = lut; continue; }
    const dv = evalExpr(op.depth, vars), depth = Math.min(T + OVERCUT, dv ?? 0);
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
  for (const p of passes) if (backIds.has(p.opId)) mirrorPass(p, W);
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
  /** ARKA YÜZÜN alanı (aynı ızgara, aynı x–y çerçevesi; z arka yüzden içeri) — arka yüzde işlem varsa. Kapak, ikisinin arasında kalan malzemedir:
   *  bir yerde iki derinliğin toplamı kalınlığa ulaşıyorsa orası deliktir. */
  back?: Field;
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
function clearField(f: Field): void { if (f.back) clearField(f.back); f.z.fill(0); f.gx.fill(0); f.gy.fill(0); f.wx.fill(NO_WALL); f.wy.fill(0); f.id.fill(-1); f.st.length = 0; f.sl.length = 0; }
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
  const R2 = R * R, { nx, xs, ys, z, gx, gy, wx, wy, id } = f, { hv, hs, wr, hv2, hs2, nw } = l, dr = l.dr, inv = 1 / dr;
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
      z[q] = v; gx[q] = s * ux; gy[q] = s * uy;   // kalınlığın altına inen kesim olduğu gibi kalır: delik, karşı yüzle birlikte ağda çözülür (sideMesh)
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
  const { nx, xs, ys, z, gx, gy, wx, wy, id } = f, { hv, hs, wr, hv2, hs2, nw } = l, dr = l.dr, inv = 1 / dr, reach = R / Math.sqrt(Math.max(0.03, (1 + ax * bx + ay * by) / 2));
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
      z[q] = v; gx[q] = s * ux; gy[q] = s * uy;   // kalınlığın altına inen kesim olduğu gibi kalır: delik, karşı yüzle birlikte ağda çözülür (sideMesh)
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
    _ev[0] = v; _ev[1] = s * (first ? ax : bx); _ev[2] = s * (first ? ay : by);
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
  _ev[0] = v; _ev[1] = s * ux; _ev[2] = s * uy;
}
/** Alanın HERHANGİ bir noktadaki gerçek yüksekliği (bütün damgaların en alçağı) — sınama / ölçüm için; ağ kurulurken kullanılmaz. */
export function fieldAt(f: Field, x: number, y: number): number {
  let z = 0;
  for (let s = 0; s < f.sl.length; s++) { stampAt(f, s, x, y); if (_ev[0] < z) z = _ev[0]; }
  return Math.max(z, -f.T);
}
/** Geçişin `from`–`to` (mm, geçiş boyunca) arasını keser. */
function carvePass(f0: Field, p: ToolPass, from = 0, to = Infinity): void {
  const f = p.back ? (f0.back ??= gridField(f0.W, f0.H, f0.T, f0.xs, f0.ys)) : f0;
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
export function advanceField(f: Field, s: FormSolve, done: number, upto: number): { x: number; y: number; z: number; lut: CutterLut; back?: boolean } | null {
  if (upto < done) { clearField(f); done = 0; }
  let at = 0, tool: ReturnType<typeof advanceField> = null;
  for (const p of s.passes) {
    const end = at + p.len;
    if (end > done && at < upto) carvePass(f, p, Math.max(0, done - at), upto - at);
    if (upto >= at && (upto <= end || p === s.passes[s.passes.length - 1])) {
      const a = p.pts; let d = Math.min(p.len, Math.max(0, upto - at)), i = 3;
      for (; i < a.length; i += 3) { const l = Math.hypot(a[i] - a[i - 3], a[i + 1] - a[i - 2], a[i + 2] - a[i - 1]); if (d <= l || i + 3 >= a.length) { const t = l > 1e-9 ? Math.min(1, d / l) : 0; tool = { x: a[i - 3] + (a[i] - a[i - 3]) * t, y: a[i - 2] + (a[i + 1] - a[i - 2]) * t, z: a[i - 1] + (a[i + 2] - a[i - 1]) * t, lut: p.lut, back: p.back }; break; } d -= l; }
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
/** BİR YÜZÜN AĞI (ön ya da arka), o yüzün kendi çerçevesinde (z: yüzden içeri ≤ 0): yüzey üçgenleri + iç duvarlar (`cls`: 0 yüzey · 1 duvar), detay
 *  çizgileri ve panelin dikdörtgen kenarındaki sınır parçaları (`rim`: x0,y0,z0,x1,y1,z1,kenar — 0 alt · 1 üst · 2 sol · 3 sağ). Yan yüzleri ve
 *  karşı yüzü `assemble` kurar.
 *  TABAN (Goker, 29 Ara 2026: "operasyon kapak kalınlığı kadar veya daha fazlaysa panel oradan kopacağı için o bölümlerin arkasını boş göster"):
 *  kesim, karşı yüzün yüzeyine (`other`; yoksa düz arka yüz) ulaştığı yerde biter — orası deliktir. Taban sabit bir düzlem değil karşı yüzün
 *  KENDİ YÜZEYİDİR: iki yüzden açılan oyuklar birbirine kavuşunca delik, ikisinin arakesitinde tam yerinde açılır (kırık çizgi / duvar olarak
 *  çözülür — basamaksız). Tabanda kalan üçgenler yazılmaz; karşı yüzün dik kenarı (taban oradan sıçrar) yüzeyin sınırını tam çizer. */
interface Part { pos: Float32Array; nrm: Float32Array; cls: Uint8Array; lines: Float32Array; rim: number[]; through: boolean }
function sideMesh(f: Field, tol: number, other: Field | null, dead: Uint8Array | null): Part {
  const { nx, ny, xs, ys, wx, wy, T } = f, N = nx + 1, M = nx + 2, RD = ny + 2;
  // TABAN düğümleri (FL): kesim karşı yüzün yüzeyine ulaşmış. Oralarda yükseklik / eğim tabanınkidir (z, gx, gy bu ağ için kopyalanır).
  let z = f.z, gx = f.gx, gy = f.gy, through = false;
  const FL = new Uint8Array(z.length), oz = other ? other.z : null;
  for (let n = 0; n < z.length; n++) if ((dead && dead[n]) || z[n] <= -T - (oz ? oz[n] : 0) + 1e-4) { FL[n] = 1; through = true; }   // kopup düşen parça (dead) da tabandır: yazılmaz
  // karşı yüzün dik kenarı taban düğümünün yakınından geçiyor mu (wf): taban orada sıçrar
  const owx = other ? other.wx : wx, owy = other ? other.wy : wy, wf = new Uint8Array(other && through ? z.length : 0);
  if (through) {
    z = z.slice(); gx = gx.slice(); gy = gy.slice();
    for (let n = 0; n < z.length; n++) if (FL[n]) { z[n] = -T - (oz ? oz[n] : 0); gx[n] = other ? -other.gx[n] : 0; gy[n] = other ? -other.gy[n] : 0; }
    if (wf.length) for (let j = 0; j <= ny; j++) for (let i = 0, n = j * N; i <= nx; i++, n++) {
      if (!FL[n] || owx[n] > 1e8) continue;
      const wl2 = owx[n] * owx[n] + owy[n] * owy[n], rx = Math.max(i > 0 ? xs[i] - xs[i - 1] : 0, i < nx ? xs[i + 1] - xs[i] : 0), ry = Math.max(j > 0 ? ys[j] - ys[j - 1] : 0, j < ny ? ys[j + 1] - ys[j] : 0);
      if (wl2 <= (rx * rx + ry * ry) * 1.0002 && wl2 > 1e-18) wf[n] = 1;
    }
  }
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
    for (let i = 0; i < N; i++) if (Math.abs(z[a + i] - z[b + i]) > 1e-5 || Math.abs(gx[a + i] - gx[b + i]) > 1e-5 || Math.abs(gy[a + i] - gy[b + i]) > 1e-5 || FL[a + i] !== FL[b + i] || (wf.length > 0 && (wf[a + i] !== wf[b + i] || (wf[a + i] === 1 && (Math.abs(owx[a + i] - owx[b + i]) > 1e-4 || Math.abs(owy[a + i] - owy[b + i]) > 1e-4)))) || wm[a + i] !== wm[b + i] || (wm[a + i] && (Math.abs(wx[a + i] - wx[b + i]) > 1e-4 || Math.abs(wy[a + i] - wy[b + i]) > 1e-4))) { same = 0; break; }
    eq[j] = same;
  }
  // köşe satırı dj ↔ hücre satırı cj = dj − 1 (−1 ve ny: panelin alt / üst kenarı — kenar "hücresi" kenar çizgisinin kendisidir)
  const sameD = (dj: number): boolean => { const cj = dj - 1; return dj > 0 && (cj < 1 || !!eq[cj]) && (cj + 1 > ny || !!eq[cj + 1]) && (cj >= 1 || cj + 1 <= ny); };
  const rows: number[] = [];
  for (let dj = 0; dj < RD; dj++) { if (dj > 0 && dj < RD - 1 && sameD(dj) && sameD(dj + 1)) continue; rows.push(dj); }
  const nk = rows.length, VX = new Float32Array(nk * M), VY = new Float32Array(nk * M), VZ = new Float32Array(nk * M), VB = new Float32Array(nk * M), VF = new Uint8Array(nk * M), VK = new Uint8Array(nk * M);   // VK: köşe TABANDA mı (bit 1: üst / tek kopya · bit 2: ayrık köşenin alt kopyası)
  // ── 2. hücre köşeleri ──
  const sx = [0, 0, 0, 0], sy = [0, 0, 0, 0], sn = [0, 0, 0, 0], pr = [0, 0, 0, 0], sids = new Int32Array(16), id = f.id;
  const cnx = [0, 0, 0, 0, 0, 0], cny = [0, 0, 0, 0, 0, 0], cnz = [0, 0, 0, 0, 0, 0], crs = [0, 0, 0, 0, 0, 0], ccn = [0, 0, 0, 0, 0, 0];
  let ns = -1, ns2 = 0;
  const sids2 = new Int32Array(16), id2 = other ? other.id : null;
  /** Hücrenin çevresindeki (bir düğüm ötesine kadar) düğümlerin damgaları → sids[0…ns) (karşı yüzünkiler sids2): yüzey hücrenin içinde bunlardan okunur. */
  const gather = (i0: number, i1: number, j0: number, j1: number) => {
    ns = 0; ns2 = 0;
    for (let jj = Math.max(0, j0 - 1); jj <= Math.min(ny, j1 + 1); jj++) for (let ii = Math.max(0, i0 - 1); ii <= Math.min(nx, i1 + 1); ii++) {
      const s = id[jj * N + ii];
      if (s >= 0) { let had = false; for (let k = 0; k < ns; k++) if (sids[k] === s) { had = true; break; } if (!had && ns < sids.length) sids[ns++] = s; }
      const s2 = id2 ? id2[jj * N + ii] : -1;
      if (s2 >= 0) { let had = false; for (let k = 0; k < ns2; k++) if (sids2[k] === s2) { had = true; break; } if (!had && ns2 < sids2.length) sids2[ns2++] = s2; }
    }
  };
  /** Yüzeyin (px, py)'deki GERÇEK yüksekliği ve eğimi → sf (toplanan damgaların en alçağı; hiçbiri kesmiyorsa yüzün kendisi). Kesim tabana (karşı yüzün
   *  yüzeyine) ulaşmışsa yükseklik / eğim tabanınkidir ve sf[7] = 1; o zaman sf[8…10] tabanı veren (karşı yüz) kesimin dik kenarıdır — taban oradan
   *  sıçrar ve bu noktada YÜKSEK yandadır. */
  const sf = [0, 0, 0, 0, 0, NO_WALL, 0, 0, 0, 0, NO_WALL];   // z · eğim (2) · kazanan damganın dışa yönü (2), dik kenarına uzaklığı, o kenar yumuşak mı · taban mı · tabanın dik kenarı (yön 2, uzaklık)
  const surf = (px: number, py: number) => {
    sf[0] = 0; sf[1] = 0; sf[2] = 0; sf[5] = NO_WALL; sf[6] = 0; sf[7] = 0; sf[10] = NO_WALL;
    for (let k = 0; k < ns; k++) { stampAt(f, sids[k], px, py); if (_ev[0] < sf[0]) { sf[0] = _ev[0]; sf[1] = _ev[1]; sf[2] = _ev[2]; sf[3] = _ev[3]; sf[4] = _ev[4]; sf[5] = _ev[5]; sf[6] = _ev[6]; } }
    let F = -T, fgx = 0, fgy = 0;
    if (other) {
      let zb = 0;
      for (let k = 0; k < ns2; k++) { stampAt(other, sids2[k], px, py); if (_ev[0] < zb) { zb = _ev[0]; fgx = -_ev[1]; fgy = -_ev[2]; sf[8] = _ev[3]; sf[9] = _ev[4]; sf[10] = _ev[5]; } }
      F = -T - zb;
    }
    if (sf[0] <= F + 1e-4) { sf[0] = F; sf[1] = fgx; sf[2] = fgy; sf[7] = 1; } else sf[10] = NO_WALL;
  };
  // duvar çizgileri, yönlerine göre toplanır (≤ 3 yön): her duvar çözüme bir kez girer
  const lux = [0, 0, 0], luy = [0, 0, 0], lc = [0, 0, 0], ln = [0, 0, 0];
  let nl = 0, cellX = 0, cellY = 0, hardWall = false;
  /** Q'dan geçen, (ux, uy) normalli çizgi gerçekten duvar mı (iki yanında yüzey sıçrıyor mu)? Öyleyse toplanır. */
  const wallLine = (ux: number, uy: number, Qx: number, Qy: number) => {
    const ex = ux * 0.02, ey = uy * 0.02;
    surf(Qx + ex, Qy + ey); const up = sf[0] - sf[1] * ex - sf[2] * ey, ku = sf[7];
    surf(Qx - ex, Qy - ey); if (up - (sf[0] + sf[1] * ex + sf[2] * ey) < JUMP && ku === sf[7]) return;   // sıçrama yok, ama bir yanı taban öbürü değilse yine sınırdır (iki derinliğin toplamı tam kalınlık)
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
      for (let di = 0; di < M; di++) { VX[o + di] = VX[p + di]; VY[o + di] = yc; VZ[o + di] = VZ[p + di]; VB[o + di] = VB[p + di]; VF[o + di] = VF[p + di]; VK[o + di] = VK[p + di]; }
      continue;
    }
    for (let di = 0; di < M; di++) {
      const ci = di - 1, i0 = Math.max(0, ci), i1 = Math.min(nx, ci + 1), X0 = xs[i0], X1 = xs[i1], xc = (X0 + X1) / 2, q = o + di;
      const n0 = j0 * N + i0, n1 = j0 * N + i1, n2 = j1 * N + i0, n3 = j1 * N + i1, z0 = z[n0], z1 = z[n1], z2 = z[n2], z3 = z[n3];
      VX[q] = xc; VY[q] = yc; VF[q] = 0;
      const fl4 = FL[n0] | FL[n1] | FL[n2] | FL[n3], mixed = fl4 === 1 && (FL[n0] & FL[n1] & FL[n2] & FL[n3]) === 0;   // hücrenin bir kısmı tabanda
      VK[q] = fl4 ? 3 : 0;
      // dümdüz hücre (olağan durum)
      if (!mixed && z0 === z1 && z0 === z2 && z0 === z3 && gx[n0] === 0 && gy[n0] === 0 && gx[n1] === 0 && gy[n1] === 0 && gx[n2] === 0 && gy[n2] === 0 && gx[n3] === 0 && gy[n3] === 0) { VZ[q] = z0; continue; }
      sn[0] = n0; sn[1] = n1; sn[2] = n2; sn[3] = n3; sx[0] = X0; sx[1] = X1; sx[2] = X0; sx[3] = X1; sy[0] = Y0; sy[1] = Y0; sy[2] = Y1; sy[3] = Y1;
      let pmin = Infinity, pmax = -Infinity, psum = 0;
      for (let k = 0; k < 4; k++) { const n = sn[k], p = z[n] + gx[n] * (xc - sx[k]) + gy[n] * (yc - sy[k]); pr[k] = p; psum += p; if (p < pmin) pmin = p; if (p > pmax) pmax = p; }
      if (!mixed && pmax - pmin < 1e-4) { VZ[q] = psum / 4; continue; }   // tek düzlem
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
      // KARŞI YÜZÜN DİK KENARI: taban düğümü kenarın yüksek yanındadır → çizginin yüksek yönü düğüme doğrudur
      if (wf.length) for (let B = 0; B < 4; B++) {
        const nB = sn[B]; if (!wf[nB] || (B > 0 && sn[B - 1] === nB) || (B > 1 && sn[B - 2] === nB)) continue;
        const wbx = owx[nB], wby = owy[nB], wl = Math.sqrt(wbx * wbx + wby * wby), ux = wbx / wl, uy = wby / wl;
        let cross = false;
        for (let A = 0; A < 4 && !cross; A++) cross = sn[A] !== nB && (sx[A] - sx[B]) * ux + (sy[A] - sy[B]) * uy >= wl - 1e-6;
        if (!cross) continue;
        if (!got) { ns = -1; gather(i0, i1, j0, j1); got = true; }
        wallLine(-ux, -uy, sx[B] + wbx, sy[B] + wby);
      }
      if (nl) {
        // hücrenin içinde (3 × 3 nokta) başka bir duvar da var mı: duvarın KÖŞESİ hücrenin düğümlerinden görünmeyebilir (iki duvara eşit uzak düğüm birini taşır)
        const hw = X1 - X0, hh = Y1 - Y0, mx = hw > 0 ? 3 : 1, my = hh > 0 ? 3 : 1;
        for (let b = 0; b < my; b++) for (let a = 0; a < mx; a++) {
          const px = mx > 1 ? X0 + hw * (a * 2 + 1) / 6 : X0, py = my > 1 ? Y0 + hh * (b * 2 + 1) / 6 : Y0;
          surf(px, py);
          const ux = sf[3], uy = sf[4], wn = sf[5], Qx = px + ux * wn, Qy = py + uy * wn, vx = sf[8], vy = sf[9], vn = sf[10], Rx = px + vx * vn, Ry = py + vy * vn;
          if (!(wn > 1e8 || Qx < X0 - hw * 0.2 || Qx > X1 + hw * 0.2 || Qy < Y0 - hh * 0.2 || Qy > Y1 + hh * 0.2)) wallLine(ux, uy, Qx, Qy);
          if (!(vn > 1e8 || Rx < X0 - hw * 0.2 || Rx > X1 + hw * 0.2 || Ry < Y0 - hh * 0.2 || Ry > Y1 + hh * 0.2)) wallLine(-vx, -vy, Rx, Ry);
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
          surf(px + ex, py + ey); const zt = sf[0] - sf[1] * ex - sf[2] * ey, kt = sf[7];
          surf(px - ex, py - ey); const zb = sf[0] + sf[1] * ex + sf[2] * ey, kb = sf[7];
          if (zt - zb >= JUMP || kt !== kb) {
            // hangi köşe hangi yanda: köşenin teğet düzlemi duvar noktasında dibe mi yakın, üste mi (yalnız bir yanı tabansa: düğüm tabanda mı)
            let low = 0;
            for (let k = 0; k < 4; k++) { const n = sn[k], v = z[n] + gx[n] * (px - sx[k]) + gy[n] * (py - sy[k]); if (kt !== kb ? FL[n] === kb : Math.abs(v - zb) < Math.abs(v - zt)) low |= 1 << k; }
            if (low !== 0 && low !== 15) { VX[q] = px; VY[q] = py; VZ[q] = zt; VB[q] = zb; VF[q] = 16 | low | (hardWall ? 0 : 64); VK[q] = kt | (kb << 1); continue; }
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
      VX[q] = fx; VY[q] = fy; VZ[q] = fz;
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
  let est = 64; for (let r = 0; r + 1 < nk; r++) est += keys[r].length + keys[r + 1].length;
  let pos = new Float32Array(est * 12 + 4096), nrm = new Float32Array(pos.length), cls = new Uint8Array(Math.ceil(pos.length / 9)), o = 0;
  let lin = new Float32Array(4096), lo = 0;
  const room = (n: number) => { if (o + n <= pos.length) return; const np = new Float32Array(Math.max(pos.length * 2, o + n)), nn = new Float32Array(np.length); np.set(pos.subarray(0, o)); nn.set(nrm.subarray(0, o)); pos = np; nrm = nn; const nc = new Uint8Array(Math.ceil(np.length / 9)); nc.set(cls.subarray(0, Math.ceil(o / 9))); cls = nc; };
  const line = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    if (lo + 6 > lin.length) { const nl = new Float32Array(lin.length * 2); nl.set(lin.subarray(0, lo)); lin = nl; }
    lin[lo] = x0; lin[lo + 1] = y0; lin[lo + 2] = z0; lin[lo + 3] = x1; lin[lo + 4] = y1; lin[lo + 5] = z1; lo += 6;
  };
  /** Köşe (satır r, sütun di) bir üçgende: ayrık köşede üçgenin durduğu yanın (bit: sol-alt 1 · sağ-alt 2 · sol-üst 4 · sağ-üst 8) kopyası. */
  const tx = [0, 0, 0], ty = [0, 0, 0], tz = [0, 0, 0], tq = [0, 0, 0], tl = [0, 0, 0], tk = [0, 0, 0];
  const put = (k: number, r: number, di: number, bit: number) => { const q = r * M + di, f = VF[q], lowSide = (f & bit) !== 0; tx[k] = VX[q]; ty[k] = VY[q]; tz[k] = lowSide ? VB[q] : VZ[q]; tq[k] = q; tl[k] = f & 16 ? (lowSide ? 1 : 2) : 0; tk[k] = lowSide ? (VK[q] >> 1) & 1 : VK[q] & 1; };
  /** tx/ty/tz'deki üçgeni yazar (+z'den bakınca saat yönünün tersine). Köşe normali: köşenin hücresindeki düğümlerin teğet düzlemlerinden, yüzün
   *  normaline yakın olanların ortalaması (eğri yüzey pürüzsüz, kırığın öbür yanı karışmaz); hiçbiri yakın değilse yüzün kendi normali. */
  const flush = () => {
    // KATLANMIŞ üçgen (uzak bir köşeye bağlanan, y'si az farklı iki komşu köşe): üç köşesi de yüzeyin üstündedir, yalnız sarımı terstir → çevrilir
    if ((tx[1] - tx[0]) * (ty[2] - ty[0]) - (ty[1] - ty[0]) * (tx[2] - tx[0]) < 0) {
      let v = tx[1]; tx[1] = tx[2]; tx[2] = v; v = ty[1]; ty[1] = ty[2]; ty[2] = v; v = tz[1]; tz[1] = tz[2]; tz[2] = v; v = tq[1]; tq[1] = tq[2]; tq[2] = v; v = tl[1]; tl[1] = tl[2]; tl[2] = v; v = tk[1]; tk[1] = tk[2]; tk[2] = v;
    }
    const x0 = tx[0], y0 = ty[0], z0 = tz[0], x1 = tx[1], y1 = ty[1], z1 = tz[1], x2 = tx[2], y2 = ty[2], z2 = tz[2];
    if (tk[0] && tk[1] && tk[2]) return;   // tabanda: delik (kesim karşı yüze ulaşmış)
    let fx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), fy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), fz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    const fl = Math.hypot(fx, fy, fz); if (fl < 1e-10) return;
    fx /= fl; fy /= fl; fz /= fl;
    room(9);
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
  };
  /** Verilen normalle düz üçgen (yan yüz, duvar): sarım normale göre düzeltilir. */
  const face = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, ax: number, ay: number, az: number) => {
    const fx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), fy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), fz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    if (fx * fx + fy * fy + fz * fz < 1e-20) return;
    room(9); cls[o / 9] = 1;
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
    if ((!vs || (VK[qv] & 1)) && (!ws || (VK[qw] & 1))) return true;   // üstü tabanda: bu duvar karşı yüzündür (orada yazılır) ya da deliğin içindedir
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
      if (!softBot && !((VK[qv] & 2) && (VK[qw] & 2))) line(xv, yv, vb, xw, yw, wb);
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
      if ((fv & 48) && (fw & 48) && kink(di >= 2 ? jn + di - 2 : -1, jn + di - 1, jn + di, di + 1 <= nx ? jn + di + 1 : -1) && along(jn + di - 1, jn + di, qv, qw) && !(VK[qv] & VK[qw] & 1)) line(VX[qv], VY[qv], VZ[qv], VX[qw], VY[qw], VZ[qw]);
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
      if (all && along(cj * N + d0, cj * N + d0 + N, qv, qw) && !(VK[qv] & VK[qw] & 1)) line(VX[qv], VY[qv], VZ[qv], VX[qw], VY[qw], VZ[qw]);
    }
  }
  // ── 5. panelin dikdörtgen kenarı: yüzeyin kenar parçaları (yan yüzleri `assemble` iki yüzün kenarları arasına kurar) ──
  const rim: number[] = [];
  const side = (qv: number, bv: number, qw: number, bw: number, sd: number) => {
    const fv = VF[qv] & bv, fw = VF[qw] & bw, kv = fv ? (VK[qv] >> 1) & 1 : VK[qv] & 1, kw = fw ? (VK[qw] >> 1) & 1 : VK[qw] & 1;
    if (kv && kw) return;
    rim.push(VX[qv], VY[qv], fv ? VB[qv] : VZ[qv], VX[qw], VY[qw], fw ? VB[qw] : VZ[qw], sd);
  };
  const K0 = keys[0], K1 = keys[nk - 1], top = (nk - 1) * M;
  for (let c = 0; c + 1 < K0.length; c++) side(K0[c], 8, K0[c + 1], 4, 0);
  for (let c = 0; c + 1 < K1.length; c++) side(top + K1[c], 2, top + K1[c + 1], 1, 1);
  for (let r = 0; r + 1 < nk; r++) { const qa = r * M, qb = qa + M; side(qa, 8, qb, 2, 2); side(qa + M - 1, 4, qb + M - 1, 1, 3); }
  return { pos: pos.slice(0, o), nrm: nrm.slice(0, o), cls: cls.slice(0, o / 9), lines: lin.slice(0, lo), rim, through };
}
// ───────── İKİ YÜZ + BİÇİM → KAPAĞIN AĞI ─────────
interface Soup { p: Float32Array; n: Float32Array; o: number }
const soupRoom = (s: Soup, k: number): void => { if (s.o + k <= s.p.length) return; const np = new Float32Array(Math.max(s.p.length * 2, s.o + k)), nn = new Float32Array(np.length); np.set(s.p.subarray(0, s.o)); nn.set(s.n.subarray(0, s.o)); s.p = np; s.n = nn; };
const soupAdd = (s: Soup, p: Float32Array, n: Float32Array): void => { soupRoom(s, p.length); s.p.set(p, s.o); s.n.set(n, s.o); s.o += p.length; };
/** Verilen normalle düz üçgen: sarım normale göre düzeltilir. */
function soupFace(s: Soup, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, ax: number, ay: number, az: number): void {
  const fx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), fy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), fz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (fx * fx + fy * fy + fz * fz < 1e-20) return;
  soupRoom(s, 9);
  const sw = fx * ax + fy * ay + fz * az < 0, P = s.p, o = s.o;
  P[o] = x0; P[o + 1] = y0; P[o + 2] = z0; P[o + 3] = sw ? x2 : x1; P[o + 4] = sw ? y2 : y1; P[o + 5] = sw ? z2 : z1; P[o + 6] = sw ? x1 : x2; P[o + 7] = sw ? y1 : y2; P[o + 8] = sw ? z1 : z2;
  for (let k = 0; k < 3; k++) { s.n[o + k * 3] = ax; s.n[o + k * 3 + 1] = ay; s.n[o + k * 3 + 2] = az; }
  s.o += 9;
}
/** Biçimin parçalarını kutuya göre bulan ızgara (parça çoksa). */
const _shapeIdx = new WeakMap<FormShape, { g: number; x0: number; y0: number; kx: number; ky: number; cells: number[][] } | null>();
function shapeIndex(sh: FormShape): { g: number; x0: number; y0: number; kx: number; ky: number; cells: number[][] } | null {
  let ix = _shapeIdx.get(sh);
  if (ix !== undefined) return ix;
  if (sh.pieces.length <= 10) ix = null;
  else {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const pc of sh.pieces) { x0 = Math.min(x0, pc.x0); y0 = Math.min(y0, pc.y0); x1 = Math.max(x1, pc.x1); y1 = Math.max(y1, pc.y1); }
    const g = 20, kx = g / Math.max(1e-6, x1 - x0), ky = g / Math.max(1e-6, y1 - y0), cells: number[][] = Array.from({ length: g * g }, () => []);
    sh.pieces.forEach((pc, k) => {
      const a0 = Math.max(0, Math.min(g - 1, Math.floor((pc.x0 - x0) * kx))), a1 = Math.max(0, Math.min(g - 1, Math.floor((pc.x1 - x0) * kx))), b0 = Math.max(0, Math.min(g - 1, Math.floor((pc.y0 - y0) * ky))), b1 = Math.max(0, Math.min(g - 1, Math.floor((pc.y1 - y0) * ky)));
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) cells[b * g + a].push(k);
    });
    ix = { g, x0, y0, kx, ky, cells };
  }
  _shapeIdx.set(sh, ix);
  return ix;
}
/** (x0…x1, y0…y1) kutusuna değebilecek parçalar → `hit` (sıra numaraları). */
const _hit: number[] = [];
let _mark = new Int32Array(0), _markNo = 0;
function shapeHits(sh: FormShape, x0: number, y0: number, x1: number, y1: number): number[] {
  const ix = shapeIndex(sh), P = sh.pieces;
  _hit.length = 0;
  if (!ix) { for (let k = 0; k < P.length; k++) { const pc = P[k]; if (pc.x0 <= x1 && pc.x1 >= x0 && pc.y0 <= y1 && pc.y1 >= y0) _hit.push(k); } return _hit; }
  if (_mark.length < P.length) _mark = new Int32Array(P.length);
  if (++_markNo > 2e9) { _mark.fill(0); _markNo = 1; }
  const g = ix.g, a0 = Math.max(0, Math.min(g - 1, Math.floor((x0 - ix.x0) * ix.kx))), a1 = Math.max(0, Math.min(g - 1, Math.floor((x1 - ix.x0) * ix.kx))), b0 = Math.max(0, Math.min(g - 1, Math.floor((y0 - ix.y0) * ix.ky))), b1 = Math.max(0, Math.min(g - 1, Math.floor((y1 - ix.y0) * ix.ky)));
  for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) for (const k of ix.cells[b * g + a]) {
    if (_mark[k] === _markNo) continue;
    _mark[k] = _markNo;
    const pc = P[k]; if (pc.x0 <= x1 && pc.x1 >= x0 && pc.y0 <= y1 && pc.y1 >= y0) _hit.push(k);
  }
  return _hit;
}
/** Üçgenleri biçime KIRPAR (her üçgen, değdiği her dışbükey parçayla kesiştirilir — köşe z'si ve normali kenar boyunca taşınır; dik duvar üçgenleri de).
 *  `rim` verilirse yüzey üçgenlerinin (cls 0) biçimin dış sınırına oturan kenarları toplanır: kenar, t0, z0, t1, z1 (yan yüzler oradan kurulur). */
const _ca = new Float64Array(6 * 24), _cb = new Float64Array(6 * 24);
function clipTris(out: Soup, pos: Float32Array, nrm: Float32Array, cls: Uint8Array | null, sh: FormShape, rim: number[] | null): void {
  const E = sh.edges;
  for (let t = 0; t < pos.length; t += 9) {
    const x0 = pos[t], y0 = pos[t + 1], x1 = pos[t + 3], y1 = pos[t + 4], x2 = pos[t + 6], y2 = pos[t + 7];
    const hits = shapeHits(sh, Math.min(x0, x1, x2) - 1e-6, Math.min(y0, y1, y2) - 1e-6, Math.max(x0, x1, x2) + 1e-6, Math.max(y0, y1, y2) + 1e-6), surface = !cls || cls[t / 9] === 0;
    for (let h = 0; h < hits.length; h++) {
      const pc = sh.pieces[hits[h]], q = pc.p, m = q.length / 2;
      let A = _ca, B = _cb, n = 3;
      for (let k = 0; k < 3; k++) { A[k * 6] = pos[t + k * 3]; A[k * 6 + 1] = pos[t + k * 3 + 1]; A[k * 6 + 2] = pos[t + k * 3 + 2]; A[k * 6 + 3] = nrm[t + k * 3]; A[k * 6 + 4] = nrm[t + k * 3 + 1]; A[k * 6 + 5] = nrm[t + k * 3 + 2]; }
      for (let e = 0; e < m && n; e++) {
        const ax = q[e * 2], ay = q[e * 2 + 1], f = (e + 1) % m, ex = q[f * 2] - ax, ey = q[f * 2 + 1] - ay, el = Math.hypot(ex, ey) || 1, ux = ex / el, uy = ey / el;
        let k = 0, pd = ux * (A[(n - 1) * 6 + 1] - ay) - uy * (A[(n - 1) * 6] - ax);
        for (let i = 0; i < n && k < 22; i++) {
          const o = i * 6, d = ux * (A[o + 1] - ay) - uy * (A[o] - ax), po = ((i + n - 1) % n) * 6;
          if ((d >= -1e-7) !== (pd >= -1e-7)) { const w = pd / (pd - d); for (let c = 0; c < 6; c++) B[k * 6 + c] = A[po + c] + (A[o + c] - A[po + c]) * w; k++; }
          if (d >= -1e-7) { for (let c = 0; c < 6; c++) B[k * 6 + c] = A[o + c]; k++; }
          pd = d;
        }
        n = k; const sw = A; A = B; B = sw;
      }
      if (n < 3) continue;
      soupRoom(out, (n - 2) * 9);
      for (let i = 1; i + 1 < n; i++) {
        const P = out.p, Nn = out.n, o = out.o;
        for (let c = 0; c < 3; c++) { const v = (c === 0 ? 0 : c === 1 ? i : i + 1) * 6; P[o + c * 3] = A[v]; P[o + c * 3 + 1] = A[v + 1]; P[o + c * 3 + 2] = A[v + 2]; Nn[o + c * 3] = A[v + 3]; Nn[o + c * 3 + 1] = A[v + 4]; Nn[o + c * 3 + 2] = A[v + 5]; }
        out.o += 9;
      }
      if (!rim || !surface) continue;
      for (let e = 0; e < m; e++) {
        const be = pc.e[e]; if (be < 0) continue;
        const ax = E[be * 5], ay = E[be * 5 + 1], ux = E[be * 5 + 2], uy = E[be * 5 + 3];
        for (let i = 0; i < n; i++) {
          const a = i * 6, b = ((i + 1) % n) * 6;
          if (Math.abs(ux * (A[a + 1] - ay) - uy * (A[a] - ax)) > 2e-5 || Math.abs(ux * (A[b + 1] - ay) - uy * (A[b] - ax)) > 2e-5) continue;
          const ta = (A[a] - ax) * ux + (A[a + 1] - ay) * uy, tb = (A[b] - ax) * ux + (A[b + 1] - ay) * uy;
          if (Math.abs(tb - ta) > 1e-6) rim.push(be, ta, A[a + 2], tb, A[b + 2]);
        }
      }
    }
  }
}
/** Detay çizgilerini biçime kırpar. */
function clipLines(lines: Float32Array, sh: FormShape): Float32Array {
  const out: number[] = [];
  for (let s = 0; s < lines.length; s += 6) {
    const x0 = lines[s], y0 = lines[s + 1], z0 = lines[s + 2], dx = lines[s + 3] - x0, dy = lines[s + 4] - y0, dz = lines[s + 5] - z0;
    const hits = shapeHits(sh, Math.min(x0, x0 + dx), Math.min(y0, y0 + dy), Math.max(x0, x0 + dx), Math.max(y0, y0 + dy));
    for (let h = 0; h < hits.length; h++) {
      const q = sh.pieces[hits[h]].p, m = q.length / 2;
      let t0 = 0, t1 = 1;
      for (let e = 0; e < m && t0 < t1; e++) {
        const ax = q[e * 2], ay = q[e * 2 + 1], f = (e + 1) % m, ex = q[f * 2] - ax, ey = q[f * 2 + 1] - ay, d0 = ex * (y0 - ay) - ey * (x0 - ax), dd = ex * dy - ey * dx;
        if (Math.abs(dd) < 1e-12) { if (d0 < -1e-9) t1 = -1; continue; }
        const tt = -d0 / dd; if (dd > 0) { if (tt > t0) t0 = tt; } else if (tt < t1) t1 = tt;
      }
      if (t1 - t0 > 1e-6) out.push(x0 + dx * t0, y0 + dy * t0, z0 + dz * t0, x0 + dx * t1, y0 + dy * t1, z0 + dz * t1);
    }
  }
  return new Float32Array(out);
}
/** YAN YÜZLER: her dış sınır kenarında ön yüzün kenar parçalarından (rimF: kenar, t0, z0, t1, z1) arkaya. Arka yüz düzse (rimB yok) −T'ye iner; arka
 *  yüzde de işlem varsa iki yüzün kenar parçaları kenar boyunca ortak aralıklara bölünür, aradaki şerit oralarda kurulur. */
function sideFaces(out: Soup, E: number[], rimF: number[], rimB: number[] | null, T: number): void {
  const quad = (e: number, ta: number, za: number, tb: number, zb: number, ba: number, bb: number) => {
    if (za - ba < 1e-6 && zb - bb < 1e-6) return;
    const ax = E[e * 5], ay = E[e * 5 + 1], ux = E[e * 5 + 2], uy = E[e * 5 + 3], xa = ax + ux * ta, ya = ay + uy * ta, xb = ax + ux * tb, yb = ay + uy * tb;
    soupFace(out, xa, ya, za, xb, yb, zb, xb, yb, bb, uy, -ux, 0); soupFace(out, xa, ya, za, xb, yb, bb, xa, ya, ba, uy, -ux, 0);
  };
  if (!rimB) { for (let i = 0; i < rimF.length; i += 5) quad(rimF[i], rimF[i + 1], rimF[i + 2], rimF[i + 3], rimF[i + 4], -T, -T); return; }
  const ne = E.length / 5, F: number[][] = Array.from({ length: ne }, () => []), Bk: number[][] = Array.from({ length: ne }, () => []);
  const put = (dst: number[][], r: number[]) => { for (let i = 0; i < r.length; i += 5) { const d = dst[r[i]]; if (r[i + 1] <= r[i + 3]) d.push(r[i + 1], r[i + 2], r[i + 3], r[i + 4]); else d.push(r[i + 3], r[i + 4], r[i + 1], r[i + 2]); } };
  put(F, rimF); put(Bk, rimB);
  const at = (sg: number[], m: number): number => { for (let i = 0; i < sg.length; i += 4) if (sg[i] <= m && sg[i + 2] >= m) return i; return -1; };
  const zAt = (sg: number[], i: number, t: number) => { const w = sg[i + 2] - sg[i]; return w > 1e-9 ? sg[i + 1] + (sg[i + 3] - sg[i + 1]) * (t - sg[i]) / w : sg[i + 1]; };
  for (let e = 0; e < ne; e++) {
    const f = F[e], b = Bk[e]; if (!f.length || !b.length) continue;
    const cuts: number[] = [];
    for (let i = 0; i < f.length; i += 4) cuts.push(f[i], f[i + 2]);
    for (let i = 0; i < b.length; i += 4) cuts.push(b[i], b[i + 2]);
    cuts.sort((u, v) => u - v);
    for (let c = 0; c + 1 < cuts.length; c++) {
      const a = cuts[c], d = cuts[c + 1]; if (d - a < 1e-6) continue;
      const m = (a + d) / 2, fi = at(f, m), bi = at(b, m); if (fi < 0 || bi < 0) continue;
      quad(e, a, zAt(f, fi, a), d, zAt(f, fi, d), zAt(b, bi, a), zAt(b, bi, d));
    }
  }
}
/** İki yüzün ağından (arka yoksa düz arka yüz) ve biçimden kapağın ağı. */
function assemble(f: Field, top: Part, bot: Part | null, sh: FormShape | null, t0: number): FormMesh {
  const { W, H, T } = f, out: Soup = { p: new Float32Array(top.pos.length * 2 + (bot ? bot.pos.length : 0) + 2048), n: new Float32Array(0), o: 0 };
  out.n = new Float32Array(out.p.length);
  // dış sınır kenarları: biçimin kenarları ya da dikdörtgenin dört kenarı (bölge solda) — sideMesh'in kenar sırası (alt · üst · sol · sağ) buna çevrilir
  const E = sh ? sh.edges : [0, 0, 1, 0, W, W, 0, 0, 1, H, W, H, -1, 0, W, 0, H, 0, -1, H], SD = [0, 2, 3, 1];
  const rimF: number[] = [], rimB: number[] | null = bot ? [] : null;
  const rectRim = (dst: number[], r: number[], flip: boolean) => {
    for (let i = 0; i < r.length; i += 7) { const e = SD[r[i + 6]], ax = E[e * 5], ay = E[e * 5 + 1], ux = E[e * 5 + 2], uy = E[e * 5 + 3]; dst.push(e, (r[i] - ax) * ux + (r[i + 1] - ay) * uy, flip ? -T - r[i + 2] : r[i + 2], (r[i + 3] - ax) * ux + (r[i + 4] - ay) * uy, flip ? -T - r[i + 5] : r[i + 5]); }
  };
  if (sh) clipTris(out, top.pos, top.nrm, top.cls, sh, rimF); else { soupAdd(out, top.pos, top.nrm); rectRim(rimF, top.rim, false); }
  let lines = top.lines;
  if (bot) {
    // arka yüzün ağı kendi çerçevesindedir (z: arka yüzden içeri) → ön yüzün çerçevesine: z = −T − z, sarım ve normalin z'si ters
    const n = bot.pos.length, bp = new Float32Array(n), bn = new Float32Array(n), map = [0, 2, 1];
    for (let t = 0; t < n; t += 9) for (let k = 0; k < 3; k++) { const s = t + map[k] * 3, d = t + k * 3; bp[d] = bot.pos[s]; bp[d + 1] = bot.pos[s + 1]; bp[d + 2] = -T - bot.pos[s + 2]; bn[d] = bot.nrm[s]; bn[d + 1] = bot.nrm[s + 1]; bn[d + 2] = -bot.nrm[s + 2]; }
    if (sh) clipTris(out, bp, bn, bot.cls, sh, rimB); else { soupAdd(out, bp, bn); rectRim(rimB!, bot.rim, true); }
    const bl = new Float32Array(bot.lines); for (let i = 2; i < bl.length; i += 3) bl[i] = -T - bl[i];
    const all = new Float32Array(lines.length + bl.length); all.set(lines); all.set(bl, lines.length); lines = all;
  } else if (top.through) {
    // düz arka yüz, ön yüzün üçgenlemesiyle (deliğin karşılığı açık kalır)
    let n = 0; for (let t = 0; t < top.cls.length; t++) if (!top.cls[t]) n++;
    const bp = new Float32Array(n * 9), bn = new Float32Array(n * 9);
    for (let t = 0, d = 0; t < top.cls.length; t++) {
      if (top.cls[t]) continue;
      const s = t * 9;
      bp[d] = top.pos[s]; bp[d + 1] = top.pos[s + 1]; bp[d + 2] = -T; bp[d + 3] = top.pos[s + 6]; bp[d + 4] = top.pos[s + 7]; bp[d + 5] = -T; bp[d + 6] = top.pos[s + 3]; bp[d + 7] = top.pos[s + 4]; bp[d + 8] = -T;
      bn[d + 2] = -1; bn[d + 5] = -1; bn[d + 8] = -1; d += 9;
    }
    if (sh) clipTris(out, bp, bn, null, sh, null); else soupAdd(out, bp, bn);
  } else if (sh) {
    for (const pc of sh.pieces) for (let i = 1; i + 1 < pc.p.length / 2; i++) soupFace(out, pc.p[0], pc.p[1], -T, pc.p[i * 2], pc.p[i * 2 + 1], -T, pc.p[i * 2 + 2], pc.p[i * 2 + 3], -T, 0, 0, -1);
  } else { soupFace(out, 0, 0, -T, 0, H, -T, W, H, -T, 0, 0, -1); soupFace(out, 0, 0, -T, W, H, -T, W, 0, -T, 0, 0, -1); }
  sideFaces(out, E, rimF, rimB, T);
  if (sh && lines.length) lines = clipLines(lines, sh);
  return { pos: out.p.slice(0, out.o), nrm: out.n.slice(0, out.o), tris: out.o / 9, ms: performance.now() - t0, lines };
}
/** Alanın ağı: ön yüz (+ arka yüzde işlem varsa arka yüz), yan yüzler; `shape` verilirse kapağın biçimine kırpılmış. */
export function fieldMesh(f: Field, tol = 0.02, shape: FormShape | null = null): FormMesh {
  const t0 = performance.now(), b = f.back && f.back.sl.length ? f.back : null, dead = looseParts(f, b);
  return assemble(f, sideMesh(f, tol, b, dead), b ? sideMesh(b, tol, f, dead) : null, shape, t0);
}
/** KOPAN PARÇALAR (Goker, 29 Ara 2026: "operasyon kapak kalınlığı kadar ya da fazlaysa panel oradan kopar"): boydan boya kesim kapağı parçalara
 *  ayırmışsa kapağın kenarına bağlı kalan parça(lar) kapaktır; ortada kalıp düşen parça (çerçevenin içinden kesilen cam yeri gibi) gösterilmez.
 *  Hiçbir parça kenara değmiyorsa (kapak çepeçevre kesilip küçültülmüş) en büyük parça kalır. Döner: düşen düğümler (yoksa null). */
function looseParts(f: Field, b: Field | null): Uint8Array | null {
  const { nx, ny, z, T } = f, N = nx + 1, n = z.length, bz = b ? b.z : null;
  let any = false;
  for (let i = 0; i < n && !any; i++) any = z[i] <= -T - (bz ? bz[i] : 0) + 1e-4;
  if (!any) return null;
  const comp = new Int32Array(n), stack = new Int32Array(n), size: number[] = [0], edge: boolean[] = [false];   // comp: 0 bakılmadı · −1 delik · k parça
  for (let s = 0; s < n; s++) {
    if (comp[s]) continue;
    if (z[s] <= -T - (bz ? bz[s] : 0) + 1e-4) { comp[s] = -1; continue; }
    const k = size.length; let sp = 0, cnt = 0, touch = false;
    comp[s] = k; stack[sp++] = s;
    while (sp) {
      const q = stack[--sp], i = q % N, j = (q - i) / N;
      cnt += (f.xs[Math.min(nx, i + 1)] - f.xs[Math.max(0, i - 1)]) * (f.ys[Math.min(ny, j + 1)] - f.ys[Math.max(0, j - 1)]);
      if (i === 0 || i === nx || j === 0 || j === ny) touch = true;
      for (let d = 0; d < 4; d++) {
        const a = d === 0 ? (i > 0 ? q - 1 : -1) : d === 1 ? (i < nx ? q + 1 : -1) : d === 2 ? (j > 0 ? q - N : -1) : j < ny ? q + N : -1;
        if (a < 0 || comp[a]) continue;
        if (z[a] <= -T - (bz ? bz[a] : 0) + 1e-4) { comp[a] = -1; continue; }
        comp[a] = k; stack[sp++] = a;
      }
    }
    size.push(cnt); edge.push(touch);
  }
  if (size.length <= 2) return null;
  let best = 1; for (let k = 2; k < size.length; k++) if (size[k] > size[best]) best = k;
  const keepEdge = edge.some(Boolean);
  let dropped = false;
  const dead = new Uint8Array(n);
  for (let i = 0; i < n; i++) { const k = comp[i]; if (k > 0 && !(keepEdge ? edge[k] : k === best)) { dead[i] = 1; dropped = true; } }
  return dropped ? dead : null;
}
/* ATÖLYE GÖRÜNÜŞÜ: ışık ağın köşe renklerine işlenir (sahnenin ışığı düz ve parlak — oyuklar seçilmez). Kesilmemiş ön yüz açık (kaplama), bıçağın
   değdiği her yer ham MDF rengi → "nereden ne alındı" ilk bakışta görünür. Aynı dil küçük resimlerde (shadeField). */
const LOOK = { face: [0.957, 0.937, 0.898], raw: [0.80, 0.655, 0.47], light: [-0.47, 0.57, 0.67] } as const;
const lookAt = (nx: number, ny: number, nz: number, z: number, out: Float32Array | number[], o: number, T = 0): void => {
  // ARKA YÜZ (kalınlık verilmişse): kapağa arkadan bakılıyormuş gibi ışıklanır — arka yüzün işlemleri de ön yüzdeki gibi okunur; derinlik arkadan ölçülür
  const back = T > 0 && nz < -0.3, dep = back ? z + T : -z;
  if (back) { nx = -nx; nz = -nz; }
  // kesilmiş: yüzün altında ya da eğimli (kırık çizginin tam üstündeki köşe z = 0'dadır — rengi, ait olduğu üçgenin normali belirler)
  const lam = Math.max(0, nx * LOOK.light[0] + ny * LOOK.light[1] + nz * LOOK.light[2]), cut = dep > 0.02 || nz < 0.9995;
  const k = (0.54 + 0.52 * lam) * (cut ? 1 - Math.min(0.22, Math.max(0, dep) / 45) : 1) * (nz < -0.5 ? 0.86 : back ? 0.94 : 1), c = cut && nz > -0.5 ? LOOK.raw : LOOK.face;
  out[o] = c[0] * k; out[o + 1] = c[1] * k; out[o + 2] = c[2] * k;
};
/** Form çerçevesindeki ağdan çizilebilir geometri (atölye sahnesi): köşe renkleri = ışıklandırılmış görünüş (MeshBasicMaterial + vertexColors). */
export function meshGeometry(m: FormMesh, T = 0): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = m.pos.length / 3, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) lookAt(m.nrm[i * 3], m.nrm[i * 3 + 1], m.nrm[i * 3 + 2], m.pos[i * 3 + 2], col, i * 3, T);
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
export function buildForm(form: DoorForm, W: number, H: number, T: number, cutters: FormCutter[], q: FormQuality, slow = false, shape: FormShape | null = null): FormBuild {
  const t0 = performance.now(), solve = solveForm(form, W, H, T, cutters, shape);
  const field = carveField(q === 'fine' || q === 'scene' ? gridFor(solve, W, H, T, q, slow) : newField(W, H, T, cellOf(W, H, q, slow)), solve);
  const mesh = fieldMesh(field, q === 'fine' ? 0.008 : 0.02, shape);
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
    if (z <= -f.T - (f.back ? f.back.z[Math.max(0, Math.min(f.ny, j)) * N + Math.max(0, Math.min(f.nx, i))] : 0) + 1e-3) { img.data[q] = 120; img.data[q + 1] = 113; img.data[q + 2] = 104; img.data[q + 3] = 255; continue; }   // boydan boya kesim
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
  /** atölyede kapağın ARKA yüzü öne dönük (arka yüzün işlemi seçilince / çizilirken kendiliğinden; "Turn over" ile elle) */ back?: boolean;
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
/* Formlu panel sahnede kendi levhası yerine bu ağla çizilir (Scene.PanelDrawing): ön yüz form (arka yüzde işlem varsa arka da), yanlar kenarı izler.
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
/** PANELİN FORM ALAN YÜZÜ, form çerçevesine açılmış (Goker, 29 Ara 2026: "kapak şekilli olsa bile … her türlü şekle uyum sağlamalı; panel büküldüyse
 *  de o şekli sağlamalı; panel radüslü, eğimli dolap kapağı falansa her türlü model uygulanmalı"):
 *  · DÜZ yüz (eksene hizalı ya da eğik duran levha): P = O + x·u + y·v + z·n — n dışa, v yukarı (yatay panelde arkaya), u = v × n (önden bakınca sağa).
 *    Yüz dikdörtgen değilse (gövdenin biçimine kesilmiş kapak, çentikli / eğik kenarlı panel) biçimi `shape`tir; form kutusu yüzün dış kutusudur.
 *  · BÜKÜMLÜ yüz (eğri gövde yüzünün paneli, bombeli kapak): yüz bir doğrultuda (v) düz, ona dik kesitte eğridir → kesit eğrisi yay boyunca AÇILIR:
 *    x = yay boyu, y = v boyunca. Form açınımda (düz levha gibi) kurulur, ağ eğrinin üstüne geri sarılır: P = C(x) + y·v + z·N(x). */
interface PanelFace {
  W: number; H: number; T: number; shape: FormShape | null; /** yüzün yeri (panel taşınınca / dönünce ağ yeniden yerleşir) */ sig: string; na: 0 | 1 | 2;
  O: number[]; u: number[]; v: number[]; n: number[];
  /** açınım zinciri: s[k] yay boyu · c nokta (3, y = 0 hizasında) · m dışa birim normal (3) · b: aynı orandaki ARKA yüz noktası (3; yoksa normal
   *  boyunca T) — kalınlık ön ile arka kesit arasında gerilir: panelin uçları (yan panele dayanan / kapak eksenine paralel kesilmiş) tam oturur */
  chain: { s: Float64Array; c: Float64Array; m: Float64Array; b: Float64Array | null } | null;
}
const _faces = new WeakMap<THREE.BufferGeometry, { key: string; face: PanelFace | null }>();
const r1 = (x: number) => Math.round(x * 10) / 10;
const snap3 = (a: number[]) => a.map(x => (Math.abs(x) < 1e-6 ? 0 : Math.abs(Math.abs(x) - 1) < 1e-6 ? Math.sign(x) : x));
function panelFace(panel: Shape, st: St): PanelFace | null {
  const src = panel.geometry as THREE.BufferGeometry | undefined, bb = src ? localBboxOf(src) : null;
  if (!src || !bb) return null;
  const vfId = String(panel.parameters?.virtualFaceId ?? ''), g = st.doorGroups.find(x => !x.bay && x.memberVfIds.includes(vfId)), parent = shapeById(String(panel.parameters?.parentShapeId ?? ''), st.shapes);
  const mid = [(bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2], pb = parent ? localBboxOf(parent.geometry) : null, pc = pb ? [(pb.min.x + pb.max.x) / 2, (pb.min.y + pb.max.y) / 2, (pb.min.z + pb.max.z) / 2] : mid;
  const tp = parseFloat(String(panel.parameters?.panelThickness ?? '')) || 0, vf = panel.parameters?.curved || g?.curve ? st.virtualFaces.find(x => x.id === vfId) : undefined;
  const key = `${g ? `${g.axis}${g.side}` : ''}|${pc.map(x => x.toFixed(1)).join(',')}|${tp}|${vf ? vf.normal.map(x => x.toFixed(2)).join(',') : ''}`, hit = _faces.get(src);
  if (hit?.key === key) return hit.face;
  let face: PanelFace | null = null;
  // Eğri yüzü izleyen kapak grubunda (DoorGroup.curve) üyenin dış yönü kendi VF normalidir: yuvarlak adanın yan / arka kapakları grubun yönüne bakmaz.
  try { face = buildPanelFace(src, g && !g.curve ? { axis: g.axis, side: g.side } : null, vf ? vf.normal : null, mid, pc, tp); } catch (e) { console.warn('[YAGO][FORM] panelin yüzü okunamadı:', e); }
  _faces.set(src, { key, face });
  return face;
}
function buildPanelFace(src: THREE.BufferGeometry, door: { axis: number; side: number } | null, vfN: number[] | null, mid: number[], pc: number[], tp: number): PanelFace | null {
  const { faces, groups } = getFacesAndGroups(src);
  if (!groups.length) return null;
  let amax = 0; for (const gr of groups) if (gr.totalArea > amax) amax = gr.totalArea;
  const big = groups.filter(gr => gr.totalArea >= amax * 0.35), unit = (gr: { normal: THREE.Vector3 }) => gr.normal.clone().normalize();
  // DIŞ yön: kapak grubunun yönü · eğri yüz panelinde yüzün normali · öbür panellerde gövdenin ortasından dışarı
  const out = new THREE.Vector3();
  if (door) out.setComponent(door.axis, door.side > 0 ? 1 : -1);
  else if (vfN) out.set(vfN[0], vfN[1], vfN[2]).normalize();
  else {
    const n0 = unit(big.reduce((a, b) => (b.totalArea > a.totalArea ? b : a))), ax = Math.abs(n0.x) >= Math.abs(n0.y) && Math.abs(n0.x) >= Math.abs(n0.z) ? 0 : Math.abs(n0.y) >= Math.abs(n0.z) ? 1 : 2;
    if (Math.abs(n0.getComponent(ax)) > 0.9999) out.setComponent(ax, mid[ax] >= pc[ax] ? 1 : -1);
    else out.copy(n0).multiplyScalar((mid[0] - pc[0]) * n0.x + (mid[1] - pc[1]) * n0.y + (mid[2] - pc[2]) * n0.z >= 0 ? 1 : -1);
  }
  let front = big[0], best = -2;
  for (const gr of big) { const d = unit(gr).dot(out); if (d > best) { best = d; front = gr; } }
  const dom = (a: number[]): 0 | 1 | 2 => (Math.abs(a[0]) >= Math.abs(a[1]) && Math.abs(a[0]) >= Math.abs(a[2]) ? 0 : Math.abs(a[1]) >= Math.abs(a[2]) ? 1 : 2);
  const k3 = (p: THREE.Vector3) => `${Math.round(p.x * 20)},${Math.round(p.y * 20)},${Math.round(p.z * 20)}`;
  // Düz ön yüz bir eğri yüze TEĞET sürüyorsa (köşesi radüslü kapak: düz + yay) yüz bükümlüdür: eğri yüzden başlanır, düz kısım ona eklenir
  let seed = front;
  if (!front.isCurved) {
    const at = new Map<string, THREE.Vector3>();
    for (const fi of front.faceIndices) for (const p of faces[fi].vertices) at.set(k3(p), faces[fi].normal);
    const gc = groups.filter(gr => gr.isCurved && gr.totalArea >= amax * 0.05 && unit(gr).dot(out) > 0.15 && gr.faceIndices.some(fi => faces[fi].vertices.some(p => { const m = at.get(k3(p)); return !!m && m.dot(faces[fi].normal) > 0.94; })))
      .sort((a, b) => b.totalArea - a.totalArea)[0];
    if (gc) seed = gc;
  }
  if (!seed.isCurved) {
    const nV = unit(front), n = snap3(nV.toArray());
    let T = tp, ba = 0;
    for (const gr of groups) { if (gr === front || gr.isCurved || unit(gr).dot(nV) > -0.99 || gr.totalArea <= ba) continue; ba = gr.totalArea; T = Math.abs(gr.center.clone().sub(front.center).dot(nV)); }
    const v0 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : n[1] > 0 ? [0, 0, -1] : [0, 0, 1], dn = v0[0] * n[0] + v0[1] * n[1] + v0[2] * n[2];
    let v = [v0[0] - n[0] * dn, v0[1] - n[1] * dn, v0[2] - n[2] * dn]; const vl = Math.hypot(v[0], v[1], v[2]); v = snap3(v.map(x => x / vl));
    const u = snap3([v[1] * n[2] - v[2] * n[1], v[2] * n[0] - v[0] * n[2], v[0] * n[1] - v[1] * n[0]]);
    const tr: number[] = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const fi of front.faceIndices) for (const p of faces[fi].vertices) { const x = p.x * u[0] + p.y * u[1] + p.z * u[2], y = p.x * v[0] + p.y * v[1] + p.z * v[2]; tr.push(x, y); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    for (let i = 0; i < tr.length; i += 2) { tr[i] -= x0; tr[i + 1] -= y0; }
    const W = r1(x1 - x0), H = r1(y1 - y0), d = front.center.x * n[0] + front.center.y * n[1] + front.center.z * n[2], O = [n[0] * d + u[0] * x0 + v[0] * y0, n[1] * d + u[1] * x0 + v[1] * y0, n[2] * d + u[2] * x0 + v[2] * y0];
    return { W, H, T: r1(T || 18), shape: shapeOf(tr, W, H), sig: [...O, ...u, ...v].map(x => x.toFixed(2)).join(','), na: dom(n), O, u, v, n, chain: null };
  }
  // ── BÜKÜMLÜ YÜZ ──
  // cetvel yönü: bütün normallere dik doğrultu
  const n0 = faces[seed.faceIndices[0]].normal, ax = new THREE.Vector3(), c = new THREE.Vector3();
  for (const fi of seed.faceIndices) { c.crossVectors(n0, faces[fi].normal); if (c.dot(ax) < 0) c.negate(); ax.add(c); }
  if (ax.lengthSq() < 1e-9) return null;
  ax.normalize();
  const ad = dom(ax.toArray());
  if (Math.abs(ax.y) >= 0.3 ? ax.y < 0 : ax.getComponent(ad) < 0) ax.negate();
  const w = Math.abs(ax.x) < 0.6 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1), e1 = w.addScaledVector(ax, -w.dot(ax)).normalize(), e2 = new THREE.Vector3().crossVectors(ax, e1);
  /** Bir yüz grubu + ona teğet süren komşu gruplar (bombenin düz devamı) — hepsi cetvel yönünde düz. */
  const ruled = (g0: typeof front): Set<number> => {
    const set = new Set<number>(g0.faceIndices), at = new Map<string, THREE.Vector3>();
    for (const fi of g0.faceIndices) for (const p of faces[fi].vertices) at.set(k3(p), faces[fi].normal);
    for (let grew = true, it = 0; grew && it < 8; it++) {
      grew = false;
      for (const gr of groups) {
        if (set.has(gr.faceIndices[0]) || gr.totalArea < amax * 0.004 || Math.abs(unit(gr).dot(ax)) > 0.05) continue;
        if (!gr.faceIndices.some(fi => faces[fi].vertices.some(p => { const m = at.get(k3(p)); return !!m && m.dot(faces[fi].normal) > 0.94; }))) continue;
        for (const fi of gr.faceIndices) { set.add(fi); for (const p of faces[fi].vertices) at.set(k3(p), faces[fi].normal); }
        grew = true;
      }
    }
    return set;
  };
  /** Yüzlerin kesit eğrisi: kesit düzlemindeki noktalar (a, b), normalleri, uçtan uca sırası. Kapalı kesitte (boru) null. */
  const section = (set: Set<number>) => {
    const idx = new Map<string, number>(), pa: number[] = [], pb: number[] = [], pn: number[] = [], tv: number[] = [], ty: number[] = [];
    let ymin = Infinity, ymax = -Infinity;
    for (const fi of set) {
      const f = faces[fi];
      for (const p of f.vertices) {
        const a = p.dot(e1), b = p.dot(e2), y = p.dot(ax), k = `${Math.round(a * 50)},${Math.round(b * 50)}`;
        let i = idx.get(k);
        if (i === undefined) { i = pa.length; idx.set(k, i); pa.push(a); pb.push(b); pn.push(0, 0, 0); }
        pn[i * 3] += f.normal.x * f.area; pn[i * 3 + 1] += f.normal.y * f.area; pn[i * 3 + 2] += f.normal.z * f.area;
        tv.push(i); ty.push(y); if (y < ymin) ymin = y; if (y > ymax) ymax = y;
      }
    }
    const np = pa.length; if (np < 2 || np > 4000) return null;
    const d2 = (i: number, j: number) => (pa[i] - pa[j]) * (pa[i] - pa[j]) + (pb[i] - pb[j]) * (pb[i] - pb[j]);
    // herhangi bir noktadan başlanır, zincir İKİ UCUNDAN büyür: kullanılmamış noktalardan iki uçtan birine en yakın olan o uca eklenir (aralıklar
    // düzensiz de olsa — üst ve alt kenarın noktaları ayrı bölünmüştür — sıra bozulmaz)
    const used = new Uint8Array(np), left: number[] = [], right: number[] = [0]; used[0] = 1;
    for (let k = 1; k < np; k++) {
      const h = left.length ? left[left.length - 1] : right[0], t = right[right.length - 1];
      let bj = -1, bd = Infinity, atHead = false;
      for (let j = 0; j < np; j++) { if (used[j]) continue; const dh = d2(h, j), dt = d2(t, j); if (dh < bd) { bd = dh; bj = j; atHead = true; } if (dt < bd) { bd = dt; bj = j; atHead = false; } }
      used[bj] = 1; if (atHead) left.push(bj); else right.push(bj);
    }
    const order = [...left.reverse(), ...right];
    let total = 0, longest = 0;
    for (let k = 1; k < np; k++) { const st = Math.sqrt(d2(order[k], order[k - 1])); total += st; if (st > longest) longest = st; }
    if (!(total > 1) || (np > 3 && longest > total * 0.6)) return null;
    if (np > 8 && Math.sqrt(d2(order[0], order[np - 1])) < 2.5 * total / (np - 1)) return null;   // uçlar bitişik: kapalı kesit (boru) — açınıma oturmaz
    return { pa, pb, pn, tv, ty, ymin, ymax, order, total, d2 };
  };
  const S = section(ruled(seed)); if (!S) return null;
  const { pa, pb, pn, order } = S, np = pa.length;
  const P3 = (a: number, b: number) => new THREE.Vector3().addScaledVector(e1, a).addScaledVector(e2, b), N3 = (i: number) => new THREE.Vector3(pn[i * 3], pn[i * 3 + 1], pn[i * 3 + 2]).normalize();
  // yön: u = v × n (önden bakınca sağa)
  if (P3(pa[order[1]] - pa[order[0]], pb[order[1]] - pb[order[0]]).dot(new THREE.Vector3().crossVectors(ax, N3(order[0]))) < 0) order.reverse();
  const sAll = new Float64Array(np), pos = new Int32Array(np);
  order.forEach((i, k) => { sAll[k] = k ? sAll[k - 1] + Math.sqrt(S.d2(i, order[k - 1])) : 0; pos[i] = k; });
  const tr: number[] = [];
  for (let i = 0; i < S.tv.length; i++) tr.push(sAll[pos[S.tv[i]]], S.ty[i] - S.ymin);
  // zincir sadeleşir (kiriş sapması ≤ 0,15 mm): ağ her zincir parçasında dilimlenir — gereğinden sık zincir üçgen sayısını katlar
  const keep = new Uint8Array(np), stack = [0, np - 1]; keep[0] = 1; keep[np - 1] = 1;
  while (stack.length) {
    const e = stack.pop()!, b0 = stack.pop()!; if (e - b0 < 2) continue;
    const ia = order[b0], ib = order[e], ex = pa[ib] - pa[ia], ey = pb[ib] - pb[ia], el = Math.hypot(ex, ey) || 1;
    let worst = 0.15, at = -1;
    for (let k = b0 + 1; k < e; k++) { const i = order[k], d = Math.abs((pa[i] - pa[ia]) * ey - (pb[i] - pb[ia]) * ex) / el; if (d > worst) { worst = d; at = k; } }
    if (at >= 0) { keep[at] = 1; stack.push(b0, at, at, e); }
  }
  const ks: number[] = []; for (let k = 0; k < np; k++) if (keep[k]) ks.push(k);
  const nk = ks.length, s = new Float64Array(nk), cc = new Float64Array(nk * 3), mm = new Float64Array(nk * 3), total = sAll[np - 1];
  ks.forEach((k, q) => {
    const i = order[k], p = P3(pa[i], pb[i]).addScaledVector(ax, S.ymin), m = N3(i);
    s[q] = sAll[k]; cc[q * 3] = p.x; cc[q * 3 + 1] = p.y; cc[q * 3 + 2] = p.z; mm[q * 3] = m.x; mm[q * 3 + 1] = m.y; mm[q * 3 + 2] = m.z;
  });
  // ARKA KESİT: en çok içe bakan büyük yüz grubu (+ teğet komşuları); zincirin her noktasına aynı orandaki arka nokta
  let bb: Float64Array | null = null, back = seed, worstD = 2;
  for (const gr of groups) { const d = unit(gr).dot(out); if (gr !== seed && gr.isCurved && gr.totalArea >= seed.totalArea * 0.4 && d < worstD) { worstD = d; back = gr; } }
  const Bs = back !== seed && worstD < -0.15 ? section(ruled(back)) : null;
  if (Bs) {
    const bo = Bs.order, f0 = order[0];
    if ((Bs.pa[bo[0]] - pa[f0]) ** 2 + (Bs.pb[bo[0]] - pb[f0]) ** 2 > (Bs.pa[bo[bo.length - 1]] - pa[f0]) ** 2 + (Bs.pb[bo[bo.length - 1]] - pb[f0]) ** 2) bo.reverse();
    const bl = new Float64Array(bo.length); for (let k = 1; k < bo.length; k++) bl[k] = bl[k - 1] + Math.sqrt(Bs.d2(bo[k], bo[k - 1]));
    bb = new Float64Array(nk * 3);
    for (let q = 0, k = 0; q < nk; q++) {
      const want = s[q] / total * Bs.total;
      while (k + 2 < bo.length && bl[k + 1] < want) k++;
      const t = bl[k + 1] > bl[k] ? Math.max(0, Math.min(1, (want - bl[k]) / (bl[k + 1] - bl[k]))) : 0, i0 = bo[k], i1 = bo[k + 1];
      const p = P3(Bs.pa[i0] + (Bs.pa[i1] - Bs.pa[i0]) * t, Bs.pb[i0] + (Bs.pb[i1] - Bs.pb[i0]) * t).addScaledVector(ax, S.ymin);
      bb[q * 3] = p.x; bb[q * 3 + 1] = p.y; bb[q * 3 + 2] = p.z;
    }
  }
  const W = r1(total), H = r1(S.ymax - S.ymin);
  let h = 2166136261;
  for (let i = 0; i < cc.length; i++) { h ^= Math.round(cc[i] * 20) & 0xffff; h = Math.imul(h, 16777619); h ^= Math.round(mm[i] * 500) & 0xffff; h = Math.imul(h, 16777619); if (bb) { h ^= Math.round(bb[i] * 20) & 0xffff; h = Math.imul(h, 16777619); } }
  return { W, H, T: r1(tp || 18), shape: shapeOf(tr, W, H), sig: `c${nk}.${(h >>> 0).toString(36)}.${ax.toArray().map(x => x.toFixed(3)).join(',')}`, na: dom(out.toArray()), O: [0, 0, 0], u: [0, 0, 0], v: ax.toArray(), n: out.toArray(), chain: { s, c: cc, m: mm, b: bb } };
}
/** Çokgeni (köşe başına 6 sayı: x,y,z,nx,ny,nz) x ≥ c (keep > 0) ya da x ≤ c (keep < 0) yarı düzlemine kırpar. Döner: köşe sayısı. */
function clipX(A: Float64Array, n: number, B: Float64Array, c: number, keep: number): number {
  let k = 0, pd = (A[(n - 1) * 6] - c) * keep;
  for (let i = 0; i < n && k < 22; i++) {
    const o = i * 6, d = (A[o] - c) * keep, po = ((i + n - 1) % n) * 6;
    if ((d >= 0) !== (pd >= 0)) { const w = pd / (pd - d); for (let q = 0; q < 6; q++) B[k * 6 + q] = A[po + q] + (A[o + q] - A[po + q]) * w; B[k * 6] = c; k++; }
    if (d >= 0) { for (let q = 0; q < 6; q++) B[k * 6 + q] = A[o + q]; k++; }
    pd = d;
  }
  return k;
}
/** Üçgenleri x = cuts[k] doğrularında dilimler (bükümlü yüz: her dilim açınım zincirinin bir parçasına sarılır). */
function sliceX(pos: Float32Array, nrm: Float32Array, cuts: Float64Array): { pos: Float32Array; nrm: Float32Array } {
  const out: Soup = { p: new Float32Array(pos.length * 2 + 1024), n: new Float32Array(pos.length * 2 + 1024), o: 0 }, nc = cuts.length;
  for (let t = 0; t < pos.length; t += 9) {
    const xa = Math.min(pos[t], pos[t + 3], pos[t + 6]), xb = Math.max(pos[t], pos[t + 3], pos[t + 6]);
    let k0 = 0, hi = nc; while (k0 < hi) { const m = (k0 + hi) >> 1; if (cuts[m] <= xa + 1e-6) k0 = m + 1; else hi = m; }   // xa'dan büyük ilk kesim
    let k1 = k0; while (k1 < nc && cuts[k1] < xb - 1e-6) k1++;                                                              // [k0, k1): üçgenin içinden geçen kesimler
    if (k1 === k0) { soupRoom(out, 9); for (let q = 0; q < 9; q++) { out.p[out.o + q] = pos[t + q]; out.n[out.o + q] = nrm[t + q]; } out.o += 9; continue; }
    for (let j = k0 - 1; j < k1; j++) {
      let A = _ca, B = _cb, n = 3;
      for (let k = 0; k < 3; k++) for (let q = 0; q < 3; q++) { A[k * 6 + q] = pos[t + k * 3 + q]; A[k * 6 + 3 + q] = nrm[t + k * 3 + q]; }
      if (j >= k0) { n = clipX(A, n, B, cuts[j], 1); const sw = A; A = B; B = sw; }
      if (n && j + 1 < k1) { n = clipX(A, n, B, cuts[j + 1], -1); const sw = A; A = B; B = sw; }
      if (n < 3) continue;
      soupRoom(out, (n - 2) * 9);
      for (let i = 1; i + 1 < n; i++) {
        for (let cq = 0; cq < 3; cq++) { const v = (cq === 0 ? 0 : cq === 1 ? i : i + 1) * 6; for (let q = 0; q < 3; q++) { out.p[out.o + cq * 3 + q] = A[v + q]; out.n[out.o + cq * 3 + q] = A[v + 3 + q]; } }
        out.o += 9;
      }
    }
  }
  return { pos: out.p.slice(0, out.o), nrm: out.n.slice(0, out.o) };
}
function sliceLinesX(lines: Float32Array, cuts: Float64Array): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < lines.length; i += 6) {
    const x0 = lines[i], x1 = lines[i + 3], ts = [0, 1];
    if (Math.abs(x1 - x0) > 1e-6) for (let k = 0; k < cuts.length; k++) { const t = (cuts[k] - x0) / (x1 - x0); if (t > 1e-6 && t < 1 - 1e-6) ts.push(t); }
    ts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < ts.length; k++) for (const t of [ts[k], ts[k + 1]]) out.push(x0 + (x1 - x0) * t, lines[i + 1] + (lines[i + 4] - lines[i + 1]) * t, lines[i + 2] + (lines[i + 5] - lines[i + 2]) * t);
  }
  return new Float32Array(out);
}
/** Panelin form ağı; form yoksa / panel form almıyorsa / yüzü okunamıyorsa / henüz hazır değilse null (levha çizilir). */
export function panelFormGeometry(panel: Shape, st: St = useAppStore.getState()): THREE.BufferGeometry | null {
  const F = fget(), form = formById(panelFormId(panel), F), src = panel.geometry as THREE.BufferGeometry | undefined;
  if (!form || !form.ops.length || !src || !takesForm(panel, st)) return null;
  const bb = localBboxOf(src), face = panelFace(panel, st); if (!bb || !face) return null;
  const { W, H, T, na } = face, { u: ua, v: va } = planeAxes(na);
  if (W < 30 || H < 30 || T < 3 || T > 80) return null;
  const used = [...new Set(form.ops.map(o => o.cutterId))].map(id => F.cutters.find(c => c.id === id)).filter((c): c is FormCutter => !!c);
  const key = `${form.id}|${form.updatedAt}|${used.map(c => `${c.id}:${c.updatedAt}`).join(',')}|${W}|${H}|${T}|${face.shape?.key ?? ''}`;
  const pkey = `${key}|${face.sig}|${panel.parameters?.arrowRotated ? 1 : 0}`;
  const hit = _panelGeo.get(src);
  if (hit?.key === pkey) return hit.geo;
  const base = _base.get(key);
  if (base === undefined) {
    _base.set(key, null);
    if (_base.size > 160) for (const k of [..._base.keys()].slice(0, 40)) _base.delete(k);
    const cutters = F.cutters, slow = slowDevice(), shape = face.shape;
    _queue.push({ key, run: () => buildForm(form, W, H, T, cutters, 'scene', slow, shape).mesh });
    pump();
    return hit?.geo ?? null;   // ölçü değişirken eski ağ bir an daha durur
  }
  if (!base) return hit?.geo ?? null;
  // bükümlü yüz: üçgenler açınım zincirinin kırıklarında dilimlenir (her dilim zincirin bir parçasına sarılır)
  const ch = face.chain, sl = ch ? sliceX(base.pos, base.nrm, ch.s) : base, bpos = sl.pos, bnrm = sl.nrm;
  const lo = [bb.min.x, bb.min.y, bb.min.z], { O, u, v, n: nf } = face;
  const n = bpos.length / 3, P = new Float32Array(n * 3), Nn = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3).fill(1), relief = new Float32Array(n * 4);
  const grain = panel.parameters?.arrowRotated ? Math.max(ua, va) : Math.min(ua, va), other = grain === ua ? va : ua;   // desen ekseni (MaterialService.ensurePanelUV ile aynı kural)
  const p = [0, 0, 0], q = [0, 0, 0];
  /** form çerçevesindeki nokta / yön → panel koordinatı (bükümlü yüzde `k`: zincir parçası) */
  let cK = 0;
  const place = (x: number, y: number, z: number, dx: number, dy: number, dz: number, dir: boolean) => {
    if (!ch) {
      if (dir) { q[0] = dx * u[0] + dy * v[0] + dz * nf[0]; q[1] = dx * u[1] + dy * v[1] + dz * nf[1]; q[2] = dx * u[2] + dy * v[2] + dz * nf[2]; }
      p[0] = O[0] + x * u[0] + y * v[0] + z * nf[0]; p[1] = O[1] + x * u[1] + y * v[1] + z * nf[1]; p[2] = O[2] + x * u[2] + y * v[2] + z * nf[2];
      return;
    }
    const k = cK, s0 = ch.s[k], s1 = ch.s[k + 1], t = s1 > s0 ? Math.max(0, Math.min(1, (x - s0) / (s1 - s0))) : 0, a = k * 3, b = a + 3, C = ch.c, Mn = ch.m;
    let mx = Mn[a] + (Mn[b] - Mn[a]) * t, my = Mn[a + 1] + (Mn[b + 1] - Mn[a + 1]) * t, mz = Mn[a + 2] + (Mn[b + 2] - Mn[a + 2]) * t; const ml = Math.hypot(mx, my, mz) || 1; mx /= ml; my /= ml; mz /= ml;
    p[0] = C[a] + (C[b] - C[a]) * t + y * v[0]; p[1] = C[a + 1] + (C[b + 1] - C[a + 1]) * t + y * v[1]; p[2] = C[a + 2] + (C[b + 2] - C[a + 2]) * t + y * v[2];
    const Bk = ch.b;
    if (Bk) { const w = -z / T; p[0] += (Bk[a] + (Bk[b] - Bk[a]) * t + y * v[0] - p[0]) * w; p[1] += (Bk[a + 1] + (Bk[b + 1] - Bk[a + 1]) * t + y * v[1] - p[1]) * w; p[2] += (Bk[a + 2] + (Bk[b + 2] - Bk[a + 2]) * t + y * v[2] - p[2]) * w; }
    else { p[0] += z * mx; p[1] += z * my; p[2] += z * mz; }
    if (dir) { const tx = v[1] * mz - v[2] * my, ty = v[2] * mx - v[0] * mz, tz = v[0] * my - v[1] * mx; q[0] = dx * tx + dy * v[0] + dz * mx; q[1] = dx * ty + dy * v[1] + dz * my; q[2] = dx * tz + dy * v[2] + dz * mz; }
  };
  const segOf = (x: number) => { if (!ch) return 0; let a = 0, b = ch.s.length - 2; while (a < b) { const m = (a + b + 1) >> 1; if (ch.s[m] <= x) a = m; else b = m - 1; } return a; };
  for (let i = 0; i < n; i++) {
    if (ch && i % 3 === 0) cK = segOf((bpos[i * 3] + bpos[i * 3 + 3] + bpos[i * 3 + 6]) / 3);
    const x = bpos[i * 3], y = bpos[i * 3 + 1], z = bpos[i * 3 + 2];
    place(x, y, z, bnrm[i * 3], bnrm[i * 3 + 1], bnrm[i * 3 + 2], true);
    P[i * 3] = p[0]; P[i * 3 + 1] = p[1]; P[i * 3 + 2] = p[2]; Nn[i * 3] = q[0]; Nn[i * 3 + 1] = q[1]; Nn[i * 3 + 2] = q[2];
    const a0 = Math.abs(q[0]), a1 = Math.abs(q[1]), a2 = Math.abs(q[2]), dom = a0 >= a1 && a0 >= a2 ? 0 : a1 >= a2 ? 1 : 2, r = [p[0] - lo[0], p[1] - lo[1], p[2] - lo[2]];
    if (ch) { uv[i * 2] = grain === Math.min(ua, va) ? x : y; uv[i * 2 + 1] = grain === Math.min(ua, va) ? (Math.abs(bnrm[i * 3 + 2]) > 0.5 ? y : z) : Math.abs(bnrm[i * 3 + 2]) > 0.5 ? x : z; }   // bükümlü yüz: desen açınımda akar
    else if (dom === na) { uv[i * 2] = r[grain]; uv[i * 2 + 1] = r[other]; } else if (dom === other) { uv[i * 2] = r[grain]; uv[i * 2 + 1] = r[na]; } else { uv[i * 2] = r[other]; uv[i * 2 + 1] = r[na]; }
    // KABARTMA: ön yüzün eğimli yerleri koyulaşır (eğim arttıkça), kapağın kendi çerçevesinde sol üstten gelen ışığa sırtını dönenler daha çok, ışığa
    // bakanlar açılır; oyuk tabanı hafif koyudur. Sonuç tek değerdir: artı = saydam siyah, eksi = saydam beyaz (koyu renkli kapakta parlak kenar).
    // Arka yüzün işlemleri de aynı kuralla (arkadan bakınca sol üstten ışık): derinlik arka yüzden ölçülür.
    const fzr = bnrm[i * 3 + 2], back = fzr < -0.3 && z > -T + 0.02, fz = back ? -fzr : fzr;
    if (fz > 0.3 && (back || fzr > 0)) {
      const d = Math.max(0, (back ? -bnrm[i * 3] : bnrm[i * 3]) * LOOK.light[0] + bnrm[i * 3 + 1] * LOOK.light[1] + fz * LOOK.light[2]) - LOOK.light[2], dep = back ? z + T : -z;
      const net = (1 - fz) * 0.55 + (dep > 0.02 ? Math.min(0.09, dep / 80) : 0) - d * (d > 0 ? 0.55 : 0.5);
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
  const BL = ch ? sliceLinesX(base.lines, ch.s) : base.lines, LP = new Float32Array(BL.length);
  for (let i = 0; i < BL.length; i += 3) {
    if (ch && i % 6 === 0) cK = segOf((BL[i] + BL[i + 3]) / 2);
    place(BL[i], BL[i + 1], BL[i + 2], 0, 0, 0, false); LP[i] = p[0]; LP[i + 1] = p[1]; LP[i + 2] = p[2];
  }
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
