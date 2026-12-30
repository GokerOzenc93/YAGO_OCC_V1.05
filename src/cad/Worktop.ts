/* TEZGAH (Goker, 30 Ara 2026: "en çok kullanılacak olan: başlangıç modülünü göstereyim; bitişini duvar, modül ya da diğer tezgah gösterebileyim ·
   dolap gösteriyorsam o dolapta bitsin · duvarı gösteriyorsam dolap duvardan boşluklu dursa bile duvara dayansın · L mutfakta bir tezgah diğerine
   dayanıyorsa diğer yönden tezgahı göstermem yeterli olsun · ölçüsünü sonradan revize edeyim, Sketch'te noktalarını değiştirip kırpayım · 2. kip serbest çizim").
   Bu dosya yalnız GEOMETRİDİR (React yok): dolapların plandaki izi, "başlangıç → bitiş" çözümü, tezgah hattı işlemleri. Araç, sahne ve panel Space.tsx'tedir.
   Plan koordinatı Space ile aynı: x = dünya X, y = dünya −Z.

   ÇÖZÜM  Tezgah, başlangıç dolabının ÖN yüzüne dik bir şerittir (yön `d` = dolabın eni boyunca, `n` = öne doğru):
     ön     sıradaki dolapların (kapak dahil) en öndeki yüzü + çıkıntı        arka   dolapların arkası; arkada yakın duvar varsa DUVAR YÜZÜ
     baş    başlangıç dolabının dış kenarı                                     bitiş  duvar / kolon yüzü · dolabın dış kenarı · tezgahın ön kenarı
   Köşedeki dolabın dış yanı kendi arkasıysa kenar oradaki duvara kadar gider (köşede boşluk kalmaz).
   Boy dolabı gösterilirse tezgah onun yan yüzünde biter; yolda boy dolabı ya da başka tezgah varsa orada durur (iki tezgah üst üste binmez).
   Köşeler hatların kesişimidir → eğik duvarda uç da eğik kesilir. */
import * as THREE from 'three';
import { type Shape, type SketchFeature, childPanelsOf, placementOf, useAppStore, vfOfPanel } from './store';
import { getShapeMatrix } from './Geometry';
import { type PV, type PlineS, type Shape2, moveShape, profileLoops } from './Draft';
import { bodyFaces, bodyFrontAxis } from './PlinthService';
import { isDoorVf } from './DoorService';
import { type SceneItem, sinkInfo } from './ItemService';

export type Pt = { x: number; y: number };
const v2 = (x: number, y: number): Pt => ({ x, y });
const add = (a: Pt, b: Pt) => v2(a.x + b.x, a.y + b.y), sub = (a: Pt, b: Pt) => v2(a.x - b.x, a.y - b.y), mul = (a: Pt, k: number) => v2(a.x * k, a.y * k);
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y, cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x, dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (a: Pt) => { const l = Math.hypot(a.x, a.y) || 1; return v2(a.x / l, a.y / l); };
const leftN = (d: Pt) => v2(-d.y, d.x);
type Seg = [Pt, Pt];
type Ln = { p: Pt; d: Pt };
const meet = (a: Ln, b: Ln): Pt | null => { const c = cross(a.d, b.d); return Math.abs(c) < 1e-6 ? null : add(a.p, mul(a.d, cross(sub(b.p, a.p), b.d) / c)); };
const edgesOf = (P: Pt[]): Seg[] => P.map((p, i) => [p, P[(i + 1) % P.length]]);
export const inPoly = (p: Pt, segs: Seg[]): boolean => {
  let c = false;
  for (const [a, b] of segs) if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  return c;
};

// ═════════════════════════════════════════ TEZGAHIN KENDİSİ ═════════════════════════════════════════
/** `sh`: plandaki hat — ilk çizgi dış hat (saat yönünün tersine), sonrakiler delikler (evye, ocak); yay parçaları `b` ile durur. z = alt yüz kotu, t = kalınlık,
 *  rot = boyunun yönü (derece). `sk`: yüzlerine çizilen adımlar (SketchHost). */
export interface SpaceTop { id: string; sh: PlineS[]; z: number; t: number; rot: number; sk?: SketchFeature[]; /** tezgaha oturan evyeler */ sinks?: TopSink[] }
const partCache = new WeakMap<PlineS[], { outer: Pt[]; holes: Pt[][] }>();
/** Hattın kırık çizgisi (yaylar 5° adımla). */
export function topOutline(sh: PlineS[]): { outer: Pt[]; holes: Pt[][] } {
  let r = partCache.get(sh);
  if (!r) { const { loops } = profileLoops(sh, 0.05, Math.PI / 36); r = { outer: loops[0]?.pts ?? [], holes: loops.filter(l => l.depth === 1).map(l => l.pts) }; partCache.set(sh, r); }
  return r;
}
const areaOf = (P: Pt[]) => P.reduce((s, a, i) => s + cross(a, P[(i + 1) % P.length]), 0) / 2;
/** Net üst yüz alanı (mm²). */
export const topArea = (sh: PlineS[]): number => { const o = topOutline(sh); return Math.abs(areaOf(o.outer)) - o.holes.reduce((s, h) => s + Math.abs(areaOf(h)), 0); };
export const polySh = (P: Pt[]): PlineS[] => [{ t: 'pline', closed: true, v: (areaOf(P) < 0 ? [...P].reverse() : P).map(p => ({ x: p.x, y: p.y })) }];
/** Boyu ve eni: `rot` yönünde ve ona dik. */
export function topSize(t: Pick<SpaceTop, 'sh' | 'rot'>): { L: number; W: number; o: Pt; d: Pt } {
  const d = v2(Math.cos((t.rot * Math.PI) / 180), Math.sin((t.rot * Math.PI) / 180)), n = leftN(d), P = topOutline(t.sh).outer;
  if (!P.length) return { L: 0, W: 0, o: v2(0, 0), d };
  const us = P.map(p => dot(p, d)), vs = P.map(p => dot(p, n)), u0 = Math.min(...us), v0 = Math.min(...vs);
  return { L: Math.max(...us) - u0, W: Math.max(...vs) - v0, o: add(mul(d, u0), mul(n, v0)), d };
}
/** Çizimdeki kapalı hatlar → tezgah parçaları (iç hat = delik). Kırpma hattı ikiye böldüyse iki parça döner. Yay yay kalır, elips kırık çizgi olur. */
export function topParts(shapes: Shape2[]): PlineS[][] {
  const { loops } = profileLoops(shapes, 0.05, Math.PI / 36);
  const lines = loops.map((l): PlineS => {
    const v: PV[] = [];
    let a = l.start;
    for (const s of l.segs) {
      if (s.mid) { const L = dist(a, s.to) || 1; v.push({ ...a, b: (-2 * cross(sub(s.to, a), sub(s.mid, a))) / (L * L) }); }
      else if (s.bez) { const [p, q] = s.bez, A = a; for (let i = 0; i < 6; i++) { const t = i / 6, k = 1 - t; v.push(add(add(mul(A, k * k * k), mul(p, 3 * k * k * t)), add(mul(q, 3 * k * t * t), mul(s.to, t * t * t)))); } }
      else v.push({ ...a });
      a = s.to;
    }
    // aynı doğrultudaki ara köşeler atılır (bölünmüş kenar tek kenar olur)
    const keep = v.filter((p, i) => { const q = v[(i - 1 + v.length) % v.length], r = v[(i + 1) % v.length]; return p.b || q.b || Math.abs(cross(unit(sub(p, q)), unit(sub(r, p)))) > 1e-5; });
    return { t: 'pline', closed: true, v: keep.length > 2 ? keep : v };
  });
  return loops.flatMap((l, i) => (l.depth % 2 ? [] : [[lines[i], ...loops.flatMap((h, k) => (h.depth === l.depth + 1 && inPoly(h.pts[0], edgesOf(l.pts)) ? [lines[k]] : []))]]));
}
export const shiftTop = (sh: PlineS[], by: Pt): PlineS[] => sh.map(s => moveShape(s, by));

/** Dış hattın düz kenarları: `free` = iki komşusu da düz → kenar kendine paralel kaydırılabilir. n = dışa normal. */
export interface TopEdge { i: number; a: Pt; b: Pt; n: Pt; L: number; free: boolean }
export function topEdges(sh: PlineS[]): TopEdge[] {
  const v = sh[0]?.v ?? [], m = v.length;
  return v.flatMap((a, i) => {
    const b = v[(i + 1) % m], L = dist(a, b);
    return a.b || L < 0.5 ? [] : [{ i, a, b, n: mul(leftN(unit(sub(b, a))), -1), L, free: !v[(i - 1 + m) % m].b && !b.b }];
  });
}
/** Kenarı kendine paralel `off` kadar dışa kaydırır; komşu kenarlar doğrultusunu koruyup uzar / kısalır. Kenar kaybolacaksa null. */
export function moveTopEdge(sh: PlineS[], i: number, off: number): PlineS[] | null {
  const v = sh[0].v, m = v.length, a = v[i], b = v[(i + 1) % m], p = v[(i - 1 + m) % m], q = v[(i + 2) % m], d = unit(sub(b, a)), n = mul(leftN(d), -1);
  const ln: Ln = { p: add(a, mul(n, off)), d }, side = (o: Pt, at: Pt) => { const e = unit(sub(at, o)); return (Math.abs(cross(e, d)) > 0.02 ? meet(ln, { p: o, d: e }) : null) ?? add(at, mul(n, off)); };
  const A = side(p, a), B = side(q, b);
  if (dot(sub(B, A), d) < 1 || dot(sub(A, p), sub(a, p)) <= 0 || dot(sub(B, q), sub(b, q)) <= 0) return null;
  return [{ ...sh[0], v: v.map((x, k) => (k === i ? { ...x, ...A } : k === (i + 1) % m ? { ...x, ...B } : x)) }, ...sh.slice(1)];
}

// ═════════════════════════════════════════ DOLAPLARIN PLANDAKİ İZİ ═════════════════════════════════════════
/** segs: düşey yüzlerin izi (dünya planı) · fronts: ön yüz yönleri (L köşe dolabında iki) · doors: kapakların plan köşeleri · mesh: tıklama. */
export interface RunMod { id: string; segs: Seg[]; y0: number; y1: number; c: Pt; fronts: Pt[]; doors: Pt[][]; mesh: THREE.Mesh }
const BASE_MAX = 1300;   // üstü bundan alçak dolabın üstüne tezgah gelir (daha yükseği boy dolabıdır)
const plan = (p: THREE.Vector3): Pt => v2(p.x, -p.z);
export function runMods(): RunMod[] {
  const st = useAppStore.getState(), out: RunMod[] = [];
  for (const s of st.shapes) {
    const p = (s.parameters ?? {}) as Record<string, unknown>;
    if (s.type === 'panel' || p.drawerUnitId || p.drawerHost || placementOf(s) === 'wall' || !s.geometry?.getAttribute?.('position')) continue;
    let geo: THREE.BufferGeometry = s.geometry;
    if (p.itemBody) {   // hazır cihaz (bulaşık makinesi …): kutusu; süs, masa, halı sayılmaz
      const def = (p.items as Array<{ def?: { mode?: string; free?: boolean } }> | undefined)?.[0]?.def, [w, h, d] = [p.width, p.height, p.depth].map(Number);
      if (def?.mode !== 'module' || def.free || !(h > 600) || !(w > 1) || !(d > 1)) continue;
      geo = new THREE.BoxGeometry(w, h, d).translate(w / 2, h / 2, d / 2);
    }
    const m = modOf(s, geo, st.shapes);
    if (m) out.push(m);
  }
  return out;
}
function modOf(s: Shape, geo: THREE.BufferGeometry, shapes: Shape[]): RunMod | null {
  const M = getShapeMatrix(s) as THREE.Matrix4, pos = geo.getAttribute('position'), ix = geo.getIndex(), n3 = ix ? ix.count : pos.count;
  const at = (k: number) => new THREE.Vector3().fromBufferAttribute(pos as THREE.BufferAttribute, ix ? ix.getX(k) : k).applyMatrix4(M);
  const segs = new Map<string, Seg>(), nor = new THREE.Vector3(), key = (p: Pt) => `${Math.round(p.x * 10)},${Math.round(p.y * 10)}`;
  const norms: { n: Pt; f: number; L: number }[] = [];
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i + 2 < n3; i += 3) {
    const a = at(i), b = at(i + 1), c = at(i + 2);
    for (const q of [a, b, c]) { y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
    nor.subVectors(b, a).cross(c.clone().sub(a));
    if (nor.lengthSq() < 1e-9 || Math.abs(nor.normalize().y) > 0.2) continue;
    const P = [plan(a), plan(b), plan(c)], [p, q] = ([[P[0], P[1]], [P[1], P[2]], [P[2], P[0]]] as Seg[]).reduce((m, e) => (dist(...e) > dist(...m) ? e : m));
    if (dist(p, q) < 0.5) continue;
    segs.set([key(p), key(q)].sort().join('|'), [p, q]);
    norms.push({ n: unit(v2(nor.x, -nor.z)), f: 0, L: dist(p, q) }); norms[norms.length - 1].f = dot(p, norms[norms.length - 1].n);
  }
  const S = [...segs.values()], all = S.flat();
  if (!all.length || !(y1 - y0 > 1)) return null;
  const toPlan = (v: readonly number[]) => { const w = new THREE.Vector3(v[0], v[1], v[2]).transformDirection(M); return unit(v2(w.x, -w.z)); }, level = (v: readonly number[]) => Math.abs(new THREE.Vector3(v[0], v[1], v[2]).transformDirection(M).y) < 0.2;
  const fronts: Pt[] = [], put = (n: Pt) => { if (!fronts.some(x => dot(x, n) > 0.98)) fronts.push(n); };
  const f = bodyFrontAxis(s).facing, ax = [0, 0, 0]; ax['xyz'.indexOf(f[0])] = f[1] === '-' ? -1 : 1;
  if (level(ax)) put(toPlan(ax));
  if (geo === s.geometry) {
    for (const x of bodyFaces(s)) if (x.role === 'front' && level(x.normal)) put(toPlan(x.normal));
    // L köşe dolabı: rolü verilmemiş ikinci ön yüz — öne bakan İÇ yüzle aynı girintideki öteki iç yüz
    const inner = norms.filter(k => k.L > 150 && k.f < Math.max(...all.map(p => dot(p, k.n))) - 50);
    if (fronts[0] && inner.some(k => dot(k.n, fronts[0]) > 0.98)) for (const k of inner) if (Math.abs(dot(k.n, fronts[0])) < 0.2) put(k.n);
  }
  const doors = childPanelsOf(s.id, shapes).filter(q => isDoorVf(vfOfPanel(q)) && q.geometry?.getAttribute?.('position')).map(q => {
    if (!q.geometry.boundingBox) q.geometry.computeBoundingBox();
    const b = q.geometry.boundingBox as THREE.Box3;
    return [b.min.x, b.max.x].flatMap(x => [b.min.z, b.max.z].map(z => plan(new THREE.Vector3(x, b.min.y, z).applyMatrix4(M))));
  });
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.matrixAutoUpdate = false; mesh.matrixWorld.copy(M);
  const xs = all.map(p => p.x), ys = all.map(p => p.y);
  return { id: s.id, segs: S, y0, y1, c: v2((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2), fronts, doors, mesh };
}
const span = (ps: Pt[], d: Pt): [number, number] => ps.reduce(([a, b], p) => { const k = dot(p, d); return [Math.min(a, k), Math.max(b, k)]; }, [Infinity, -Infinity] as [number, number]);
const ptsOf = (m: RunMod) => m.segs.flat();
/** İzin `u` kesitindeki eni (n boyunca). */
function sliceAt(m: RunMod, d: Pt, n: Pt, u: number): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const [a, b] of m.segs) {
    const ua = dot(a, d), ub = dot(b, d);
    if (Math.min(ua, ub) > u || Math.max(ua, ub) < u) continue;
    const v = Math.abs(ub - ua) < 1e-6 ? [dot(a, n), dot(b, n)] : [dot(a, n) + ((dot(b, n) - dot(a, n)) * (u - ua)) / (ub - ua)];
    lo = Math.min(lo, ...v); hi = Math.max(hi, ...v);
  }
  return lo <= hi ? [lo, hi] : span(ptsOf(m), n);
}
/** Serbest çizilen hattın içinde kalan dolapların üst kotu (yoksa null). */
export function restOn(outer: Pt[], mods = runMods()): number | null {
  const E = edgesOf(outer), ys = mods.filter(m => m.y1 <= BASE_MAX && inPoly(m.c, E)).map(m => m.y1);
  return ys.length ? Math.max(...ys) : null;
}

// ═════════════════════════════════════════ BAŞLANGIÇ → BİTİŞ ═════════════════════════════════════════
export type RunTarget = { kind: 'mod' | 'wall' | 'col' | 'top'; id: string; /** tıklanan nokta (plan) */ p: Pt };
export interface RunCfg { t: number; front: number; side: number; back: boolean }
/** walls: duvar ve kolon izleri · tops: var olan tezgahlar. */
export interface RunEnv { mods: RunMod[]; walls: { id: string; kind: 'wall' | 'col'; poly: Pt[] }[]; tops: SpaceTop[] }
export interface RunResult { poly: Pt[]; z: number; rot: number; L: number; W: number; note: string; onWall: boolean }
const BACK_REACH = 300, SAME_TOP = 30;
type Hit = { u: number; ln: Ln };
/** Şeridin üç çizgisi (arka · orta · ön) kenarlara çarpınca en yakını; `u0`dan ileriye. */
function hitEdges(segs: Seg[], d: Pt, n: Pt, vs: number[], u0: number): Hit | null {
  let best: Hit | null = null;
  for (const v of vs) for (const [a, b] of segs) {
    const va = dot(a, n), vb = dot(b, n), e = unit(sub(b, a));
    if (Math.abs(cross(e, d)) < 0.17 || Math.min(va, vb) > v || Math.max(va, vb) < v) continue;
    const u = dot(a, d) + ((dot(b, d) - dot(a, d)) * (v - va)) / (vb - va);
    if (u > u0 && (!best || u < best.u - 0.5)) best = { u, ln: { p: a, d: e } };
  }
  return best;
}
export function solveRun(a: RunTarget, b: RunTarget, cfg: RunCfg, env: RunEnv): RunResult | string {
  const modOfT = (t: RunTarget) => (t.kind === 'mod' ? env.mods.find(m => m.id === t.id) ?? null : null);
  let R = modOfT(a), E = modOfT(b), to = b;
  // Sıra önemli değil: önce duvar / tezgah / boy dolabı gösterildiyse dolap başlangıç sayılır.
  if (!R || (E && R.y1 > BASE_MAX && E.y1 <= BASE_MAX)) { [R, E] = [E, R]; to = a; }
  if (!R) return 'One of the two must be a cabinet';
  if (R.y1 > BASE_MAX) return 'Too tall for a worktop — pick a base cabinet';
  const M = R, z = M.y1, tall = (m: RunMod) => m.y1 > z + SAME_TOP && m.y0 < z + cfg.t;
  const tops = env.tops.filter(t => t.z < z + cfg.t - 0.5 && t.z + t.t > z + 0.5).map(t => ({ id: t.id, segs: edgesOf(topOutline(t.sh).outer) }));
  const target = to.kind === 'wall' || to.kind === 'col' ? env.walls.find(w => w.id === to.id) : null;
  const ext = (m: RunMod, d: Pt) => span(ptsOf(m), d);
  const wallSegs = env.walls.filter(w => w.kind === 'wall').flatMap(w => edgesOf(w.poly));
  /** Köşe: dolabın o yanı kendi ARKASIYSA (önü öteki kola bakıyor) kenar arkadaki duvara kadar gider. */
  const corner = (m: RunMod, o: Pt, n: Pt, vs: number[]): Hit | null => {
    if (!cfg.back || !m.fronts.some(f => dot(f, o) < -0.98)) return null;
    const u = ext(m, o)[1], h = hitEdges(wallSegs, o, n, vs, u - 60);
    return h && h.u - u < BACK_REACH ? h : null;
  };

  type Try = { res: RunResult; score: number };
  let best: Try | null = null, why = 'This cannot be reached in a straight line from the cabinet';
  for (const n of M.fronts) for (const s of [1, -1]) {
    const d = mul(leftN(n), s), [r0, r1] = ext(M, d), out = r1 - 1, [v0, v1] = sliceAt(M, d, n, out), vs = [v0 + 5, (v0 + v1) / 2, v1 - 5], mid = (r0 + r1) / 2;
    if (E && E !== M && dot(sub(E.c, M.c), d) <= 0) continue;
    if (E === M && s < 0) continue;
    const exit = add(mul(d, out), mul(n, vs[1]));
    if (tops.some(t => inPoly(exit, t.segs))) { why = 'There is already a worktop on this cabinet'; continue; }
    let end: Hit | null = null, note = '', backLn: Ln | null = null, score = 1;
    const flat = (u: number): Hit => ({ u, ln: { p: mul(d, u), d: n } });
    // ── bitiş ──
    if (E) {
      const [e0, e1] = ext(E, d);
      score = E === M ? 1 : Math.abs(dot(unit(sub(E.c, M.c)), d));
      if (E !== M && tall(E)) { end = hitEdges(E.segs, d, n, vs, mid) ?? flat(e0); note = 'Stops at the side of the tall cabinet'; }
      else { end = corner(E, d, n, vs) ?? flat(Math.max(e1, r1) + cfg.side); note = 'Ends with the cabinet'; }
    } else if (to.kind === 'top') {
      const t = tops.find(x => x.id === to.id);
      if (!t) { why = 'That worktop is at another height'; continue; }
      end = hitEdges(t.segs, d, n, vs, out);
      if (!end) { why = 'That worktop is not in line with this cabinet'; continue; }
      note = 'Rests against the worktop';
    } else if (target) {
      const E0 = edgesOf(target.poly), long = [...E0].sort((p, q) => dist(...q) - dist(...p)).slice(0, 2);
      end = hitEdges(E0, d, n, vs, mid);
      if (!end) for (const [p, q] of long) {   // şerit duvarın boyunu ıskalıyor: yüzünün doğrultusunda biter
        const e = unit(sub(q, p)), X = Math.abs(cross(e, d)) > 0.17 ? meet({ p: mul(n, vs[1]), d }, { p, d: e }) : null;
        if (X && dot(X, d) > mid && (!end || dot(X, d) < end.u)) { end = { u: dot(X, d), ln: { p, d: e } }; score = 0.6; }
      }
      note = `Goes up to the ${target.kind === 'col' ? 'column' : 'wall'}`;
      if (!end) {
        // Dolabın ARKASINDAKİ duvar gösterildi: arka kenar ona dayanır, boy tıklanan yere kadarki dolaplarla biter.
        const face = long.filter(([p, q]) => Math.abs(cross(unit(sub(q, p)), d)) < 0.17 && dot(p, n) < v0 + 60).sort((p, q) => dot(q[0], n) - dot(p[0], n))[0];
        const uc = dot(to.p, d);
        if (!face || uc < mid) continue;
        backLn = { p: face[0], d: unit(sub(face[1], face[0])) };
        const row = env.mods.filter(m => m !== M && !tall(m) && Math.abs(m.y1 - z) <= SAME_TOP && m.fronts.some(f => dot(f, n) > 0.98) && ext(m, d)[0] > mid && ext(m, d)[0] < uc);
        end = flat(Math.max(r1, ...row.map(m => ext(m, d)[1])) + cfg.side); note = 'Rests against the wall behind'; score = 0.5;
      }
    }
    if (!end) continue;
    // ── yolda duran: başka tezgah ya da boy dolabı ──
    for (const t of tops) { const h = hitEdges(t.segs, d, n, vs, out); if (h && h.u < end.u - 0.5) { end = h; note = 'Rests against the worktop'; } }
    for (const m of env.mods) if (m !== M && m !== E && tall(m)) { const h = hitEdges(m.segs, d, n, vs, r1 - 5); if (h && h.u < end.u - 0.5) { end = h; note = 'Stops at the side of the tall cabinet'; } }
    // ── baş: dolabın dış kenarı; köşe dolabının bir kolu zaten örtülüyse o tezgahın kenarı ──
    const back = corner(M, mul(d, -1), n, vs);
    let start: Hit = back ? { u: -back.u, ln: back.ln } : flat(r0 - cfg.side);
    for (const t of tops) { const h = hitEdges(t.segs, mul(d, -1), n, vs, -out); if (h && -h.u > start.u) start = { u: -h.u, ln: h.ln }; }
    if (end.u - start.u < 10) continue;
    // ── ön / arka: aradaki aynı hizalı dolaplarla birlikte ──
    let rear = v0, front = v1;
    const row = env.mods.filter(m => {
      if (m === M || tall(m) || Math.abs(m.y1 - z) > SAME_TOP || !m.fronts.some(f => dot(f, n) > 0.98)) return false;
      const [u0, u1] = ext(m, d), [w0, w1] = sliceAt(m, d, n, u0 + 1);
      return u0 > r0 - 1 && u0 < end!.u - 1 && u1 > r1 && Math.min(w1, v1) - Math.max(w0, v0) > 0.5 * (v1 - v0);
    });
    for (const m of row) { const [w0, w1] = sliceAt(m, d, n, ext(m, d)[0] + 1); rear = Math.min(rear, w0); front = Math.max(front, w1); }
    const body = front;
    for (const m of [M, ...row]) for (const q of m.doors) { const [w0, w1] = span(q, n), [u0] = span(q, d); if (w0 > body - 30 && w1 < body + 80 && u0 < end.u) front = Math.max(front, w1); }
    let onWall = !!backLn;
    if (!backLn && cfg.back) {
      let bg = BACK_REACH;
      for (const [p, q] of wallSegs) {
        const e = unit(sub(q, p)), [u0, u1] = span([p, q], d);
        if (dot(mul(leftN(e), -1), n) < 0.97) continue;   // duvarın dış normali öne bakan yüzü (iz saat yönünün tersine)
        const over = Math.min(u1, end.u) - Math.max(u0, start.u), X = meet({ p: mul(d, (start.u + end.u) / 2), d: n }, { p, d: e }), g = X ? rear - dot(X, n) : Infinity;
        if (over < 0.3 * (end.u - start.u) || g < -60 || g >= bg) continue;
        bg = g; backLn = { p, d: e }; onWall = true;
      }
    }
    const F: Ln = { p: mul(n, front + cfg.front), d }, B: Ln = backLn ?? { p: mul(n, rear), d };
    const P = [meet(B, start.ln), meet(F, start.ln), meet(F, end.ln), meet(B, end.ln)];
    if (P.some(p => !p)) continue;
    const poly = P as Pt[], L = end.u - start.u;
    if (L > 30000 || Math.abs(areaOf(poly)) < 100) { why = 'Too far away'; continue; }
    const res: RunResult = { poly: areaOf(poly) < 0 ? [...poly].reverse() : poly, z, rot: Math.round((((Math.atan2(d.y, d.x) * 180) / Math.PI + 360) % 180) * 1e4) / 1e4 % 180, L, W: Math.abs(areaOf(poly)) / L, note, onWall };
    // L köşe dolabında iki kol da hedefe varabilir: hedefe daha dik giden, eşitse daha kısa olan
    if (target) score *= Math.abs(cross(end.ln.d, d));
    score -= L * 1e-6;
    if (!best || score > best.score) best = { res, score };
  }
  return best ? best.res : why;
}

// ═════════════════════════════════════════ EVYE ═════════════════════════════════════════
/* Goker, 30 Ara 2026: "tezgah üzerine mutfak evyesi: dolabı göstereyim, dolabın üzerindeki tezgah yerini kert, evye oyulacak boşluğa girsin · evyeyi eklerken de oyulacak
   yeri belirleyeyim · yerleştikten sonra yön sorsun, sağ mı sol mu". Evye TEZGAHIN parçasıdır: tezgahla taşınır, geri alınır, kaydedilir; kesimi (kayıttaki alt yüz
   şekilleri) tezgahın deliği olur, dolabın üst panelinde / kayıtında teknenin yeri açılır (ItemService.wellCuts). Kesim tezgahın dışına taşarsa delik açılmaz, evye
   "sığmıyor" görünür.
   YER   tekne dolaba ortalanır, damlalık seçilen yana (komşu dolabın üstüne) uzar; bütünü dolaba sığıyorsa evye ortalanır. Önden 60 (dar tezgahta ortada). Tezgahın
         ucuna taşarsa tekne dolabın içinde kaldığı sürece kayar. */
/** p = parçanın ortası (plan) · dir = eninin yönü, derece (önden bakınca soldan sağa) · flip = aynalı (damlalık solda). `def` yerleştiği andaki kayıttır. */
export interface TopSink { id: string; def: SceneItem; p: Pt; dir: number; flip?: boolean }
type SinkAt = Pick<TopSink, 'def' | 'p' | 'dir' | 'flip'>;
/** En yönü (sağ) ve öne bakan yön. */
export const sinkAxes = (dir: number): { d: Pt; n: Pt } => { const a = (dir * Math.PI) / 180, d = v2(Math.cos(a), Math.sin(a)); return { d, n: mul(leftN(d), -1) }; };
const sinkPt = (s: SinkAt, u: number, v: number): Pt => { const { d, n } = sinkAxes(s.dir); return add(s.p, add(mul(d, s.flip ? -u : u), mul(n, v))); };
const rectAt = (s: SinkAt, u: number, v: number, w: number, h: number): Pt[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => sinkPt(s, u + (a * w) / 2, v + (b * h) / 2));
const ccwPts = (P: Pt[]) => (areaOf(P) < 0 ? [...P].reverse() : P);
/** Evyenin dış hattı. */
export const sinkRim = (s: SinkAt): Pt[] => ccwPts(rectAt(s, 0, 0, s.def.size[0], s.def.size[2]));
/** Tezgahta açılan yer(ler): kayıttaki alt yüz şekilleri. */
export function sinkCuts(s: SinkAt): Pt[][] {
  const all = s.def.cuts.filter(c => c.side[0] === 'y').map(c => {
    if (c.shape === 'circle') return ccwPts(Array.from({ length: 64 }, (_, i) => sinkPt(s, c.u + Math.cos((i / 32) * Math.PI) * c.w / 2, c.v + Math.sin((i / 32) * Math.PI) * c.w / 2)));
    const r = Math.min(c.r ?? 0, c.w / 2, c.h / 2), W = c.w / 2, H = c.h / 2;
    if (r < 0.5) return ccwPts(rectAt(s, c.u, c.v, c.w, c.h));
    return ccwPts([[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].flatMap(([a, b, q]) => Array.from({ length: 7 }, (_, i) => { const t = ((q + i / 6) * Math.PI) / 2; return sinkPt(s, c.u + a * (W - r) + Math.cos(t) * r, c.v + b * (H - r) + Math.sin(t) * r); })));
  });
  if (all.length < 2) return all;
  // Birbirine değen iki kesimden büyüğü kalır (iç içe delik olmaz).
  const out: Pt[][] = []; for (const P of [...all].sort((a, b) => areaOf(b) - areaOf(a))) if (out.every(q => apart(P, q, 0.5))) out.push(P);
  return out;
}
/** Teknelerin plandaki yeri (dolapta açılacak yer), `pad` payla. */
export const sinkBowls = (s: SinkAt, pad = 0): Pt[][] => sinkInfo(s.def).bowls.map(b => ccwPts(rectAt(s, b.u, b.v, b.w + 2 * pad, b.h + 2 * pad)));
const segGap = ([a, b]: Seg, [p, q]: Seg): number => {
  const r = sub(b, a), k = sub(q, p), c = cross(r, k);
  if (Math.abs(c) > 1e-9) { const t = cross(sub(p, a), k) / c, u = cross(sub(p, a), r) / c; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0; }
  const at = (x: Pt, m: Pt, n: Pt) => { const e = sub(n, m), l = dot(e, e) || 1, t = Math.min(1, Math.max(0, dot(sub(x, m), e) / l)); return dist(x, add(m, mul(e, t))); };
  return Math.min(at(a, p, q), at(b, p, q), at(p, a, b), at(q, a, b));
};
const ringGap = (A: Pt[], B: Pt[]): number => { const eb = edgesOf(B); return Math.min(...edgesOf(A).flatMap(x => eb.map(y => segGap(x, y)))); };
const inside = (P: Pt[], outer: Pt[], m: number): boolean => { const e = edgesOf(outer); return P.every(p => inPoly(p, e)) && ringGap(P, outer) >= m; };
const apart = (A: Pt[], B: Pt[], m: number): boolean => !inPoly(A[0], edgesOf(B)) && !inPoly(B[0], edgesOf(A)) && ringGap(A, B) >= m;
/** Kesimin tezgahın kenarına ve öteki deliklere bırakacağı en az et. */
const CUT_EDGE = 10;
/** Evye bu tezgaha bu yerde sığıyor mu (dış hattı tezgahta, kesimi kenara / deliklere / öteki evyelere değmiyor)? */
export function sinkFits(t: Pick<SpaceTop, 'sh' | 'sinks'>, s: SinkAt, exId: string | null = null): boolean {
  const o = topOutline(t.sh), rim = sinkRim(s), cuts = sinkCuts(s), under = sinkInfo(s.def).under;
  if (!cuts.length || !cuts.every(c => inside(c, o.outer, CUT_EDGE) && o.holes.every(h => apart(c, h, CUT_EDGE)))) return false;
  if (!under && !(rim.every(p => inPoly(p, edgesOf(o.outer)) || ringGap([p, p], o.outer) < 0.6) && o.holes.every(h => apart(rim, h, 0)))) return false;
  return (t.sinks ?? []).every(x => x.id === exId || apart(rim, sinkRim(x), 0));
}
const sinkHoleCache = new WeakMap<SpaceTop, { holes: Pt[][]; bad: Set<string> }>();
/** Tezgahın evye delikleri; sığmayan (tezgah sonradan kısaldı …) evyeninki açılmaz, kimliği `bad`dedir. */
export function sinkHoles(t: SpaceTop): { holes: Pt[][]; bad: Set<string> } {
  let r = sinkHoleCache.get(t);
  if (!r) {
    r = { holes: [], bad: new Set() };
    const ok: TopSink[] = [];
    for (const s of t.sinks ?? []) if (sinkFits({ sh: t.sh, sinks: ok }, s)) { ok.push(s); r.holes.push(...sinkCuts(s)); } else r.bad.add(s.id);
    sinkHoleCache.set(t, r);
  }
  return r;
}
/** p'den d yönünde dış hatta uzaklık. */
function outDist(p: Pt, d: Pt, outer: Pt[]): number {
  let m = Infinity;
  for (const [a, b] of edgesOf(outer)) { const e = sub(b, a), c = cross(d, e); if (Math.abs(c) < 1e-9) continue; const k = cross(sub(a, p), e) / c, u = cross(sub(a, p), d) / c; if (k > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9 && k < m) m = k; }
  return m;
}
export type SinkSide = 'l' | 'r' | 'f' | 'b';
/** Evyenin dış hattından tezgahın kenarlarına: sol · sağ · ön · arka. `o` = ölçünün başladığı nokta. */
export function sinkGaps(t: Pick<SpaceTop, 'sh'>, s: SinkAt): Record<SinkSide, { o: Pt; n: Pt; g: number }> {
  const { d, n } = sinkAxes(s.dir), outer = topOutline(t.sh).outer, [w, , h] = s.def.size;
  const of = (e: Pt, half: number) => ({ o: add(s.p, mul(e, half)), n: e, g: outDist(s.p, e, outer) - half });
  return { l: of(mul(d, -1), w / 2), r: of(d, w / 2), f: of(n, h / 2), b: of(mul(n, -1), h / 2) };
}
/** Dolabın (yoksa gösterilen noktanın) üstündeki yer. `face` = öne bakan yön. Sığmazsa nedeni. */
export function solveSink(t: SpaceTop, def: SceneItem, face: Pt, at: { mod?: Pick<RunMod, 'segs'>; p: Pt }, flip: boolean): { p: Pt; dir: number; flip: boolean } | string {
  const n = unit(face), d = leftN(n), dir = (Math.atan2(d.y, d.x) * 180) / Math.PI, outer = topOutline(t.sh).outer, [W, , D] = def.size, info = sinkInfo(def), k = flip ? -1 : 1;
  const us = at.mod ? at.mod.segs.flat().map(p => dot(p, d)) : [], u0 = at.mod ? Math.min(...us) : dot(at.p, d), u1 = at.mod ? Math.max(...us) : u0, mid = (u0 + u1) / 2, room = u1 - u0 - 36;
  const b0 = Math.min(...info.bowls.map(b => b.u - b.w / 2)), b1 = Math.max(...info.bowls.map(b => b.u + b.w / 2)), cutW = Math.max(...def.cuts.map(c => c.w), 1), whole = !at.mod || cutW <= room;
  const U = whole ? mid : mid - (k * (b0 + b1)) / 2, inner = room / 2 - 8 - (b1 - b0) / 2,
    // Tekne dolabın yanlarına girmeden kayabileceği kadar (tekne dolaptan genişse yanlar zaten kesilir: biraz oynar).
    off0 = whole ? (k * (b0 + b1)) / 2 : 0, slack = !at.mod ? 300 : inner < 0 ? 100 : inner + Math.abs(off0), v0 = at.mod ? at.mod.segs.flat().reduce((m, p, _i, l) => m + dot(p, n) / l.length, 0) : dot(at.p, n);
  let why = info.hand ? 'No room for the drainer on this side' : 'The sink does not fit on the worktop here';
  const tryAt = (u: number): { p: Pt; dir: number; flip: boolean } | null => {
    if (at.mod && inner >= 0 && Math.abs(u + (k * (b0 + b1)) / 2 - mid) > inner + 0.5) return null;
    let f = Infinity, b = Infinity;
    for (const q of [-0.49, 0, 0.49]) { const p = add(mul(d, u + q * W), mul(n, v0)); if (!inPoly(p, edgesOf(outer))) return null; f = Math.min(f, outDist(p, n, outer)); b = Math.min(b, outDist(p, mul(n, -1), outer)); }
    const free = f + b - D;
    if (free < 0) { why = `The worktop is ${Math.round(f + b)} mm deep here — this sink needs ${Math.round(D)}`; return null; }
    const s = { def, p: add(mul(d, u), mul(n, v0 + f - (free >= 120 ? 60 : free / 2) - D / 2)), dir, flip };
    return sinkFits(t, s) ? { p: s.p, dir, flip } : null;
  };
  for (let e = 0; e <= slack; e += 5) for (const q of e ? [e, -e] : [0]) { const r = tryAt(U + q); if (r) return r; }
  return why;
}
/** Tekne dolabın iç eninden geniş mi (yanları da kesilir)? */
export function bowlWider(def: SceneItem, face: Pt, mod: Pick<RunMod, 'segs'>): boolean {
  const d = leftN(unit(face)), us = mod.segs.flat().map(p => dot(p, d)), B = sinkInfo(def).bowls;
  return Math.max(...B.map(b => b.u + b.w / 2)) - Math.min(...B.map(b => b.u - b.w / 2)) + 16 > Math.max(...us) - Math.min(...us) - 36;
}
