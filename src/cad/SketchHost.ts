/* DUVAR · KOLON · KİRİŞ ÜZERİNE ÇİZİM (Goker, 26 Ara 2026: "sketch sadece referans küpe değil duvar, kolon, kirişe de yapılabilsin").
   Adım, gövde / paneldekiyle AYNI biçimdedir (`SketchFeature`: yüz yönü + yüz çerçevesinde nesneler + bağlar) ve nesnenin kendisinde durur
   (`SpaceWall.sk` …) → geri alma, kayıt ve kopyalama ayrıca iş istemez. Yüz çerçevesi her üretimde nesnenin KESİLMEMİŞ ağından okunur: duvar
   uzayınca / taşınınca çizim bağlı olduğu kenara göre yerini korur. Katı burada ağ çekirdeğiyle kesilir (CutWorker.cutMeshByPrisms, birkaç ms).
   Bu dosya Space'i tanımaz; Space nesnelerini `setSpaceHosts` ile verir (NotchService'teki kaynak düzeni) → çizim katmanı Space'e bağlanmaz. */
import * as THREE from 'three';
import { useSyncExternalStore } from 'react';
import type { SketchFeature } from './store';
import { placeSketchShapes, sketchFrameOf, type SketchFrame, type Vec3 } from './Geometry';
import { type Entity, type P2, type Shape2, bindsOf, moveShape, prefsOf, profileLoops, tessellate } from './Draft';
import { type PrismCut, cutMeshByPrisms } from './CutWorker';

export type SpaceHostKind = 'wall' | 'col' | 'beam' | 'top';
/** Üzerine çizilebilen mekân nesnesi. Yerel eksenler: X nesne boyunca, Y yukarı, Z yana; `m` yerel → dünya. */
export interface SpaceHost {
  id: string; kind: SpaceHostKind; m: THREE.Matrix4;
  /** boşluksuz, kesilmemiş ağ (yüz çerçevesi bundan) */ whole: THREE.BufferGeometry;
  /** sahnede görünen ağ: boşluklar + adımlar uygulanmış */ geo: THREE.BufferGeometry;
  feats: SketchFeature[]; errors: Record<string, string>;
  /** formül değişkenleri: L boy · H yükseklik · T kalınlık */ vars: Record<string, number>;
}
interface Source { list: () => SpaceHost[]; one: (id: string) => SpaceHost | null; write: (id: string, next: (old: SketchFeature[]) => SketchFeature[]) => void; hide: (featureId: string | null) => void }
let source: Source | null = null;
export function setSpaceHosts(s: Source): void { source = s; }
export function spaceHosts(): SpaceHost[] { return source?.list() ?? []; }
export function spaceHost(id: string | undefined | null): SpaceHost | null { return id ? source?.one(id) ?? null : null; }
/** Nesnenin adımlarını yazar (geri alınabilir). */
export function writeSpaceSteps(id: string, next: (old: SketchFeature[]) => SketchFeature[]): void { source?.write(id, next); }
/** Düzenlenen adım çizilmez (nesne o adım olmadan görünür). */
export function hideSpaceStep(featureId: string | null): void { source?.hide(featureId); }
/** Mekânın çizimi ilgilendiren sürümü: duvar / kolon / kiriş / boşluk ya da adım değişince artar (Space bildirir). */
let rev = 0;
const listeners = new Set<() => void>();
export function spaceChanged(): void { rev++; listeners.forEach(f => f()); }
export function useSpaceRev(): number { return useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f); }; }, () => rev); }
export function hostName(k: SpaceHostKind): string { return k === 'wall' ? 'Wall' : k === 'col' ? 'Column' : k === 'top' ? 'Worktop' : 'Beam'; }

// ── DUVAR BLOĞU PLANI ──
/** Birbirine bağlı duvarların tümü, üstten tek seçim: üst yüzleri ve dış hattı (dünya koordinatında). */
export interface WallBlock { id: string; ids: string[]; top: THREE.BufferGeometry; wire: THREE.BufferGeometry; center: THREE.Vector3; size: number }
/** Bloğun plan çizimi (Space verir): çizgiler duvarların İÇ YÜZÜDÜR, düzlem koordinatı = plan. `live` her değişiklikte duvarları çizime göre yeniden
 *  kurar (döner: duvar sayısı + başka duvara dayandığı için yeri düzelen çizgi uçları); `close(false)` başlangıca döner. */
export interface WallPlan {
  block: (wallId: string) => WallBlock | null; open: (ids: string[]) => Shape2[];
  live: (ents: Entity[]) => { n: number; fix: { id: string; i: number; p: P2 }[] };
  /** Mekânın içi çizginin solunda mı (+1) sağında mı (−1). */ side: (seg: string) => 1 | -1;
  /** kenar anahtarı verilirse yalnız o duvar */ info: (seg: string | null) => { n: number; t: number | null; h: number | null };
  patch: (seg: string | null, p: { t?: number; h?: number }) => void; changed: () => boolean; close: (save: boolean) => void;
}
let planSource: WallPlan | null = null;
export function setWallPlan(p: WallPlan): void { planSource = p; }
export function wallPlan(): WallPlan { return planSource!; }
// ── TEZGAHIN HATTI ──
/** Tezgahın dış hattı ve delikleri çizim olarak açılır (Worktop.topParts), her değişiklikte tezgah sahnede yeniden kurulur; Update tek geri alma adımıdır. */
export interface TopPlan {
  /** üst yüzü (seçim adayı) */ face: (id: string) => { y: number; center: THREE.Vector3; size: number; geo: THREE.BufferGeometry; wire: THREE.BufferGeometry } | null;
  open: (id: string) => Shape2[];
  /** parça sayısı (0: kapalı hat yok, tezgah son hâlinde kalır) */ live: (shapes: Shape2[]) => number; has: () => boolean;
  info: () => { t: number; top: number; area: number }; patch: (p: { t?: number; top?: number }) => void; changed: () => boolean; close: (save: boolean) => void;
}
let topSource: TopPlan | null = null;
export function setTopPlan(p: TopPlan): void { topSource = p; }
export function topPlan(): TopPlan { return topSource!; }

/** Yüzde çözülmüş adım: düzlem (x, y, dışa normal) → nesne yereli, kapalı döngüler, kesim derinliği. */
export interface SolvedStep { f: SketchFeature; fr: SketchFrame; cut: PrismCut }
const frameMatrix = (fr: SketchFrame) => new THREE.Matrix4().makeBasis(fr.u, fr.v, fr.n).setPosition(fr.o);
export function solveStep(f: SketchFeature, whole: THREE.BufferGeometry, vars: Record<string, number>): SolvedStep | string {
  try {
    const fr = sketchFrameOf(whole, f.n, f.u, f.inset);
    if (!fr) return 'Face not found';
    const { loops } = profileLoops(placeSketchShapes(f, fr.w, fr.h, vars), 0.05, Math.PI / 36);
    if (!loops.length) return 'No closed profile';
    const through = f.op === 'shape' || f.depth == null || !(f.depth > 0);
    return { f, fr, cut: { op: f.op, loops: loops.map(l => ({ pts: l.pts, depth: l.depth })), m: frameMatrix(fr), depth: through ? fr.through + 1 : Math.min(f.depth as number, fr.through + 1) } };
  } catch (e) { return (e as Error)?.message || 'The drawing could not be solved'; }
}
/** Boşlukları ve adımları uygular. Çekirdek hazır değilse null. */
export function cutHost(whole: THREE.BufferGeometry, boxes: { min: Vec3; max: Vec3 }[], feats: SketchFeature[], vars: Record<string, number>):
  { geo: THREE.BufferGeometry; steps: SolvedStep[]; errors: Record<string, string> } | null {
  const errors: Record<string, string> = {}, steps: SolvedStep[] = [];
  for (const f of feats) { const s = solveStep(f, whole, vars); if (typeof s === 'string') errors[f.id] = s; else steps.push(s); }
  const r = cutMeshByPrisms(whole, boxes, steps.map(s => s.cut));
  if (!r) return null;
  for (const i of r.bad) errors[steps[i].f.id] = steps[i].f.op === 'shape' ? 'Profile does not overlap the face' : 'Nothing left after the cut';
  return { geo: r.geo, steps: steps.filter((_, i) => !r.bad.includes(i)), errors };
}

// ── KENAR ÇİZGİLERİ ──
/* Mekânın dış hattı birleşik kütleden çıkar (Space.featureLines: duvar–kolon dikişi yok). Kesilen nesnede o hattın kesilip GİDEN parçaları silinir,
   kesimin kendi kenarları eklenir. */
type Seg = [THREE.Vector3, THREE.Vector3];
const loopHit = (p: P2, a: P2, b: P2): number => {   // p'nin a–b parçasına uzaklığı
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};
const insidePoly = (p: P2, poly: P2[]): boolean => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; }
  return c;
};
/** Nokta profilin dolu bölgesinde mi (içindeki en derin döngünün derinliği çift). */
const inRegion = (p: P2, loops: PrismCut['loops']): boolean => { let d = -1; for (const l of loops) if (l.depth > d && insidePoly(p, l.pts)) d = l.depth; return d >= 0 && d % 2 === 0; };
/** Parçaların (nesne yerelinde) kesimden sonra KALAN kısımları. `core`: nesnenin iç noktası — çizgi malzemenin kenarında olduğundan yoklama
 *  noktası içeriye doğru kıl payı kaydırılır (profil yüzün kenarına yaslandığında çizgi tam sınırda kalırdı). */
export function trimSegs(segs: Seg[], steps: SolvedStep[], core: THREE.Vector3): Seg[] {
  let cur = segs;
  for (const { cut } of steps) {
    const inv = cut.m.clone().invert(), c = core.clone().applyMatrix4(inv), next: Seg[] = [];
    for (const [a, b] of cur) {
      const A = a.clone().applyMatrix4(inv), B = b.clone().applyMatrix4(inv), D = B.clone().sub(A), ts = [0, 1];
      for (const l of cut.loops) for (let i = 0; i < l.pts.length; i++) {
        const p = l.pts[i], q = l.pts[(i + 1) % l.pts.length], ex = q.x - p.x, ey = q.y - p.y, k = D.x * ey - D.y * ex;
        if (Math.abs(k) < 1e-9) { for (const v of [p, q]) { const l2 = D.x * D.x + D.y * D.y; if (l2 > 1e-9 && loopHit(v, A, B) < 0.05) ts.push(((v.x - A.x) * D.x + (v.y - A.y) * D.y) / l2); } continue; }
        const t = ((p.x - A.x) * ey - (p.y - A.y) * ex) / k, u = ((p.x - A.x) * D.y - (p.y - A.y) * D.x) / k;
        if (t > 0 && t < 1 && u >= -1e-6 && u <= 1 + 1e-6) ts.push(t);
      }
      if (Math.abs(D.z) > 1e-6) ts.push((-cut.depth - A.z) / D.z);
      const cutAt = [...new Set(ts.filter(t => t >= 0 && t <= 1))].sort((x, y) => x - y);
      let from: number | null = null;
      const put = (t0: number, t1: number) => { if (t1 - t0 > 1e-6) next.push([a.clone().lerp(b, t0), a.clone().lerp(b, t1)]); };
      for (let i = 0; i + 1 < cutAt.length; i++) {
        if (cutAt[i + 1] - cutAt[i] < 1e-7) continue;
        const m = A.clone().addScaledVector(D, (cutAt[i] + cutAt[i + 1]) / 2);
        for (const k of ['x', 'y', 'z'] as const) m[k] += Math.sign(c[k] - m[k]) * Math.min(0.3, Math.abs(c[k] - m[k]));
        const hit = m.z > -cut.depth && inRegion(m, cut.loops), gone = cut.op === 'shape' ? !hit : hit;
        if (gone) { if (from !== null) { put(from, cutAt[i]); from = null; } } else if (from === null) from = cutAt[i];
      }
      if (from !== null) put(from, cutAt[cutAt.length - 1]);
    }
    cur = next;
  }
  return cur;
}
/** Kesimin açtığı yeni kenarlar: sonuç ağının kenarlarından, bir adımın sınırında olanlar (nesne yerelinde). */
export function cutEdges(geo: THREE.BufferGeometry, steps: SolvedStep[]): Seg[] {
  if (!steps.length) return [];
  const eg = new THREE.EdgesGeometry(geo, 15), pos = eg.getAttribute('position'), out: Seg[] = [], invs = steps.map(s => s.cut.m.clone().invert()), q = new THREE.Vector3();
  for (let i = 0; i + 1 < pos.count; i += 2) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, i), b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
    if (a.distanceToSquared(b) < 1e-6) continue;
    const on = steps.some((s, k) => {
      q.copy(a).lerp(b, 0.5).applyMatrix4(invs[k]);
      return q.z < 0.3 && q.z > -s.cut.depth - 0.3 && s.cut.loops.some(l => l.pts.some((p, j) => loopHit(q, p, l.pts[(j + 1) % l.pts.length]) < 0.2));
    });
    if (on) out.push([a, b]);
  }
  eg.dispose();
  return out;
}

// ── DUVAR BÖLÜNÜNCE / BİRLEŞİNCE ──
const boxOf = (ss: Shape2[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const s of ss) for (const p of tessellate(s)) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); } return { x0, y0, x1, y1 }; };
type Rest = Pick<SpaceHost, 'm' | 'whole' | 'vars'>;
/** Adımları eski nesneden yenisine taşır: çizim dünyada yerinde kalır; yeni nesnenin yüzüne hiç değmeyen adım ona geçmez. `grow`: birleşme — yalnız
 *  bir parçaya verilmiş "Shape", öteki parçayı silmesin diye o yüz dikdörtgeninde bir kesime çevrilir. */
export function carrySteps(feats: SketchFeature[], from: Rest, to: Rest, newId: () => string, grow = false): SketchFeature[] {
  const out: SketchFeature[] = [];
  for (const f of feats) {
    const a = sketchFrameOf(from.whole, f.n, f.u, f.inset), b = sketchFrameOf(to.whole, f.n, f.u, f.inset);
    if (!a || !b) continue;
    let shapes: Shape2[];
    try { shapes = placeSketchShapes(f, a.w, a.h, from.vars); } catch { shapes = f.shapes; }
    const d = a.o.clone().applyMatrix4(from.m).applyMatrix4(to.m.clone().invert()).sub(b.o), by = { x: Math.round(d.dot(b.u) * 1000) / 1000, y: Math.round(d.dot(b.v) * 1000) / 1000 };
    const moved = shapes.map(s => moveShape(s, by)), bb = boxOf(moved);
    if (bb.x1 < 0.5 || bb.x0 > b.w - 0.5 || bb.y1 < 0.5 || bb.y0 > b.h - 0.5) continue;
    const all = grow && f.op === 'shape' ? [{ t: 'pline', closed: true, v: [[by.x, by.y], [by.x + a.w, by.y], [by.x + a.w, by.y + a.h], [by.x, by.y + a.h]].map(([x, y]) => ({ x, y })) } as Shape2, ...moved] : moved;
    const { guides, gpts: _g, fit: _f, ...rest } = f; void _g; void _f;
    const same = all.length === f.shapes.length;
    out.push({
      ...rest, id: newId(), op: same ? f.op : 'cut', shapes: all, mode: 'points', baseSize: [b.w, b.h],
      pts: all.map((s, i) => bindsOf(s, same ? prefsOf(f.pts?.[i]) : undefined, b.w, b.h, ['A', 'A'], to.vars)),
      ...(same ? {} : { dims: undefined, angs: undefined, radii: undefined, pin: undefined }), ...(guides?.length ? { guides: guides.map(s => moveShape(s, by)) } : {}),
    });
  }
  return out;
}
