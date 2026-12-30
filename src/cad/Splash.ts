/* TEZGAH ARASI SERAMİK (Goker, 30 Ara 2026: "tezgah atandıysa tezgahın duvarla ilişkili olan kenarlarına, kullanıcı tezgahın noktalarına tıklayarak seramik atasın ·
   davlumbaz gelen yere de seramik atamak için seramik üzerine seramik yerleştiren bir tip olsun; genişliğini ve yüksekliğini verdikten sonra seramiğin üstüne yerleştirsin,
   çünkü davlumbaz boşluğu gibi boşluklar olabiliyor").
   Bu dosya yalnız GEOMETRİDİR (React yok). Araç, sahne ve panel Space.tsx'tedir. Plan koordinatı Space ile aynı: x = dünya X, y = dünya −Z.

   DUVAR HATTI (`splashLines`)  Duvar / kolon yüzlerinin tezgahın üstünde kalan parçaları (tezgahla duvar arasında 45 mm'ye kadar boşluk olabilir; kolonun yanları ve önü de
                                hattır). Aynı duvarda iki tezgahın arası (solo ocak, buzdolabı) KÖPRÜDÜR: yalnız iki yanı seçilirse kaplanır.
   SIRA (`kind: 'run'`)         İki nokta arasındaki en kısa hat; köşeleri döner. Noktalar tezgahın köşesiyse ona bağlıdır: tezgah uzayınca seramik de uzar. Alt kotu tezgahın
                                üstü, yüksekliği yazılan ya da üst dolapların altına kadar (`auto`).
   ÜST PARÇA (`kind: 'over'`)   Var olan seramiğin üstüne oturan en × boy parça; alttaki seramik yükselince onunla kalkar. Üst üste de konur.
   Kapı / pencere boşluğu seramikten düşülür. Karo deseni sıranın başından ve tezgahtan başlar; üst parça alttakinin derzini sürdürür. */
import * as THREE from 'three';
import { type Shape, placementOf, useAppStore } from './store';
import { getShapeMatrix } from './Geometry';
import { type Pt, type SpaceTop, inPoly, topOutline } from './Worktop';

const v2 = (x: number, y: number): Pt => ({ x, y });
const add = (a: Pt, b: Pt) => v2(a.x + b.x, a.y + b.y), sub = (a: Pt, b: Pt) => v2(a.x - b.x, a.y - b.y), mul = (a: Pt, k: number) => v2(a.x * k, a.y * k);
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y, cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x, dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (a: Pt) => { const l = Math.hypot(a.x, a.y) || 1; return v2(a.x / l, a.y / l); };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ring = (P: Pt[]): [Pt, Pt][] => P.map((p, i) => [p, P[(i + 1) % P.length]]);

/** Karonun görünüşü: ölçüsü (0 = tek parça plaka) · dizilişi · rengi · derz genişliği. */
export interface TileLook { t: number; tw: number; th: number; bond: 'grid' | 'brick'; col: string }
/** Sıranın ucu: planda nokta; tezgahın köşesiyse o köşeye bağlı (n = hattaki köşe sayısı: hat değiştiyse bağ düşer). */
export interface SplashEnd { p: Pt; top?: string; i?: number; n?: number }
export interface SplashRun extends TileLook { id: string; kind: 'run'; a: SplashEnd; b: SplashEnd; h: number; /** üst dolapların altına kadar */ auto: boolean }
/** c = duvar yüzündeki orta nokta · n = odaya bakan yön · z = alttaki seramik kalkarsa kalacağı kot. */
export interface SplashOver extends TileLook { id: string; kind: 'over'; c: Pt; n: Pt; w: number; h: number; z: number }
export type SpaceTile = SplashRun | SplashOver;
/** Boşluk: planda merkez, duvar yönü, en; alt / üst kot. */
export interface SplashHole { c: Pt; d: Pt; w: number; z0: number; z1: number }
/** Duvarda duran eşya (üst dolap, davlumbaz …): plan köşeleri ve kotları. */
export interface WallUnit { id: string; pts: Pt[]; y0: number; y1: number; item: boolean }
export interface SplashEnv { tops: SpaceTop[]; masses: { poly: Pt[]; z1: number }[]; units: WallUnit[]; holes: SplashHole[] }

// ═════════════════════════════════════════ DUVAR HATTI ═════════════════════════════════════════
/** Duvar yüzünde a → b (n = odaya bakan yön), alt kotu z. bridge = altında tezgah yok (iki tezgahın arası). */
export interface SplashLine { a: Pt; b: Pt; d: Pt; n: Pt; L: number; z: number; bridge?: boolean }
const GAP = 45, BRIDGE_MAX = 1300;
export function splashLines(env: Pick<SplashEnv, 'tops' | 'masses'>): SplashLine[] {
  const out: SplashLine[] = [], outs = env.tops.map(t => ({ t, y: t.z + t.t, e: ring(topOutline(t.sh).outer) })).filter(o => o.e.length > 2), M = env.masses.map(m => ({ z1: m.z1, e: ring(m.poly) }));
  if (!outs.length) return out;
  for (const m of M) for (const [p, q] of m.e) {
    const L = dist(p, q); if (L < 5) continue;
    const d = unit(sub(q, p)), l = v2(-d.y, d.x), mid = mul(add(p, q), 0.5), n = inPoly(add(mid, mul(l, 0.5)), m.e) ? mul(l, -1) : l, on: { u0: number; u1: number; z: number }[] = [];
    for (const o of outs) {
      if (m.z1 < o.y + 50) continue;
      for (const g of [2, GAP]) {   // önce dayalı tezgah; değilse aradaki boşluk kadar içeriden bakılır
        const at = (u: number, k: number) => add(add(p, mul(d, u)), mul(n, k)), us = [0, L];
        const hit = (e: [Pt, Pt][], k: number) => { const s0 = at(0, k); for (const [a, b] of e) { const r = sub(b, a), c = cross(d, r); if (Math.abs(c) < 1e-9) continue; const u = cross(sub(a, s0), r) / c, w = cross(sub(a, s0), d) / c; if (w >= -1e-6 && w <= 1 + 1e-6 && u > 0 && u < L) us.push(u); } };
        hit(o.e, g); for (const x of M) hit(x.e, 1);
        us.sort((a, b) => a - b);
        let any = false;
        for (let i = 0; i + 1 < us.length; i++) {
          if (us[i + 1] - us[i] < 0.5) continue;
          const u = (us[i] + us[i + 1]) / 2;
          if (!inPoly(at(u, g), o.e) || M.some(x => x.z1 > o.y + 50 && inPoly(at(u, 1), x.e))) continue;
          any = true;
          const last = on[on.length - 1]; if (last && last.z === o.y && Math.abs(last.u1 - us[i]) < 1.5) last.u1 = us[i + 1]; else on.push({ u0: us[i], u1: us[i + 1], z: o.y });
        }
        if (any) break;
      }
    }
    on.sort((a, b) => a.u0 - b.u0);
    const line = (u0: number, u1: number, z: number, bridge?: boolean) => { if (u1 - u0 > 1) out.push({ a: add(p, mul(d, u0)), b: add(p, mul(d, u1)), d, n, L: u1 - u0, z, ...(bridge ? { bridge } : {}) }); };
    // Arada kolon varsa köprü kurulmaz: hat kolonun çevresinden dolaşır.
    const clear = (u0: number, u1: number, z: number) => [0.02, 0.25, 0.5, 0.75, 0.98].every(f => { const o = add(add(p, mul(d, u0 + (u1 - u0) * f)), mul(n, 1)); return !M.some(x => x.z1 > z + 50 && inPoly(o, x.e)); });
    on.forEach((s, i) => { line(s.u0, s.u1, s.z); const x = on[i + 1]; if (x && x.u0 - s.u1 > 1 && x.u0 - s.u1 <= BRIDGE_MAX && clear(s.u1, x.u0, Math.min(s.z, x.z))) line(s.u1, x.u0, Math.min(s.z, x.z), true); });
  }
  return out;
}
/** Noktaya en yakın hat ve oradaki yeri. */
export function nearLine(lines: SplashLine[], p: Pt, max = Infinity): { i: number; u: number; p: Pt; k: number } | null {
  let best: { i: number; u: number; p: Pt; k: number } | null = null;
  lines.forEach((l, i) => { const u = clamp(dot(sub(p, l.a), l.d), 0, l.L), q = add(l.a, mul(l.d, u)), k = dist(p, q) + (l.bridge ? 0.01 : 0); if (k <= max && (!best || k < best.k)) best = { i, u, p: q, k }; });
  return best;
}
/** Tıklanacak noktalar: tezgahların duvara değen köşeleri ve hattın dönüş yerleri. */
export function splashNodes(tops: SpaceTop[], lines: SplashLine[]): (SplashEnd & { z: number })[] {
  const out: (SplashEnd & { z: number })[] = [], real = lines.filter(l => !l.bridge), put = (e: SplashEnd, z: number) => { if (!out.some(o => dist(o.p, e.p) < 3)) out.push({ ...e, z }); };
  for (const t of tops) { const v = t.sh[0]?.v ?? []; v.forEach((p, i) => { const q = nearLine(real, p, 60); if (q) put({ p: q.p, top: t.id, i, n: v.length }, real[q.i].z); }); }
  for (const l of real) for (const p of [l.a, l.b]) put({ p }, l.z);
  return out;
}
/** Ucun şimdiki yeri (bağlı olduğu tezgah köşesi oynadıysa onunla). */
export function endPoint(e: SplashEnd, tops: SpaceTop[]): Pt {
  const v = e.top ? tops.find(t => t.id === e.top)?.sh[0]?.v : null;
  return v && e.i !== undefined && v.length === e.n && v[e.i] ? v2(v[e.i].x, v[e.i].y) : e.p;
}

// ═════════════════════════════════════════ YOL + ÇÖZÜM ═════════════════════════════════════════
/** Seramiğin bir duvardaki parçası: a → b duvar yüzünde, d soldan sağa değil YOL yönü; u0 = sıranın başından (desen için), f0 / f1 = ön yüzün uçları (köşede kısalır / uzar),
 *  c0 / c1 = o uç köşede birleşiyor (yan yüzü çizilmez). */
export interface SplashSeg { a: Pt; b: Pt; d: Pt; n: Pt; L: number; z: number; h: number; u0: number; f0: number; f1: number; c0: boolean; c1: boolean; holes: [number, number, number, number][] }
export interface SplashSolved { tile: SpaceTile; segs: SplashSeg[]; /** desenin başlangıcı: kot */ base: number }
type PathBit = { a: Pt; b: Pt; n: Pt; z: number };
function pathOf(lines: SplashLine[], p0: Pt, p1: Pt): PathBit[] | null {
  const A = nearLine(lines, p0, 120), B = nearLine(lines, p1, 120); if (!A || !B) return null;
  const bit = (l: SplashLine, u: number, w: number): PathBit => ({ a: add(l.a, mul(l.d, u)), b: add(l.a, mul(l.d, w)), n: l.n, z: l.z });
  if (A.i === B.i) return Math.abs(A.u - B.u) < 1 ? null : [bit(lines[A.i], A.u, B.u)];
  const nodes: Pt[] = [], id = (p: Pt) => { let i = nodes.findIndex(q => dist(p, q) < 4); if (i < 0) { nodes.push(p); i = nodes.length - 1; } return i; };
  const ends = lines.map(l => [id(l.a), id(l.b)] as [number, number]), S = nodes.push(A.p) - 1, T = nodes.push(B.p) - 1;
  const adj: { to: number; w: number; bit: PathBit }[][] = nodes.map(() => []), link = (x: number, y: number, l: SplashLine, u: number, w: number) => { adj[x].push({ to: y, w: Math.abs(u - w), bit: bit(l, u, w) }); adj[y].push({ to: x, w: Math.abs(u - w), bit: bit(l, w, u) }); };
  lines.forEach((l, i) => link(ends[i][0], ends[i][1], l, 0, l.L));
  for (const [N, q] of [[S, A], [T, B]] as const) { const l = lines[q.i]; link(N, ends[q.i][0], l, q.u, 0); link(N, ends[q.i][1], l, q.u, l.L); }
  const D = nodes.map(() => Infinity), via: ({ from: number; bit: PathBit } | null)[] = nodes.map(() => null), done = new Set<number>(); D[S] = 0;
  for (;;) {
    let c = -1; for (let i = 0; i < nodes.length; i++) if (!done.has(i) && D[i] < Infinity && (c < 0 || D[i] < D[c])) c = i;
    if (c < 0) return null;
    if (c === T) break;
    done.add(c); for (const e of adj[c]) if (D[c] + e.w < D[e.to] - 1e-6) { D[e.to] = D[c] + e.w; via[e.to] = { from: c, bit: e.bit }; }
  }
  const out: PathBit[] = []; for (let i = T; i !== S;) { const x = via[i]; if (!x) return null; if (dist(x.bit.a, x.bit.b) > 0.5) out.unshift(x.bit); i = x.from; }
  return out;
}
/** Birimin duvar hattındaki izi (hatta değmiyorsa null). */
export function unitSpan(s: Pick<SplashLine, 'a' | 'd' | 'n'>, w: WallUnit): [number, number] | null {
  const k = w.pts.map(p => dot(sub(p, s.a), s.n)); if (Math.min(...k) > 140 || Math.max(...k) < 20) return null;
  const u = w.pts.map(p => dot(sub(p, s.a), s.d)); return [Math.min(...u), Math.max(...u)];
}
/** Üst dolapların alt kotu (parçaların üstündeki en alçak dolap); dolap yoksa null. */
function autoTop(bits: PathBit[], units: WallUnit[]): number | null {
  let h = Infinity;
  for (const b of bits) { const L = dist(b.a, b.b), s = { a: b.a, d: unit(sub(b.b, b.a)), n: b.n }; for (const w of units) { if (w.item || w.y0 - b.z < 150) continue; const u = unitSpan(s, w); if (u && Math.min(u[1], L) - Math.max(u[0], 0) > 20) h = Math.min(h, w.y0); } }
  return h < Infinity ? h : null;
}
function holesFor(a: Pt, d: Pt, n: Pt, L: number, z: number, h: number, holes: SplashHole[]): [number, number, number, number][] {
  return holes.flatMap(o => {
    if (Math.abs(cross(o.d, d)) > 0.02 || Math.abs(dot(sub(o.c, a), n)) > 30) return [];
    const u = dot(sub(o.c, a), d), r: [number, number, number, number] = [u - o.w / 2, u + o.w / 2, o.z0 - z, o.z1 - z];
    return r[1] < 0 || r[0] > L || r[3] <= 0 || r[2] >= h ? [] : [r];
  });
}
export function solveRunTile(t: Omit<SplashRun, 'id' | 'kind'>, env: SplashEnv, lines: SplashLine[]): { segs: SplashSeg[] } | null {
  const bits0 = pathOf(lines, endPoint(t.a, env.tops), endPoint(t.b, env.tops)); if (!bits0?.length) return null;
  const bits: PathBit[] = []; for (const b of bits0) { const l = bits[bits.length - 1]; if (l && Math.abs(cross(unit(sub(l.b, l.a)), unit(sub(b.b, b.a)))) < 1e-4 && dot(l.n, b.n) > 0.99 && Math.abs(l.z - b.z) < 0.5) l.b = b.b; else bits.push({ ...b }); }
  const top = t.auto ? autoTop(bits, env.units) : null; let u = 0;   // tezgah kotları farklıysa da üst kenar tek hatta kalır
  const segs = bits.map((b): SplashSeg => { const L = dist(b.a, b.b), d = unit(sub(b.b, b.a)), h = top !== null && top - b.z > 20 ? top - b.z : t.h, s = { a: b.a, b: b.b, d, n: b.n, L, z: b.z, h, u0: u, f0: 0, f1: L, c0: false, c1: false, holes: holesFor(b.a, d, b.n, L, b.z, h, env.holes) }; u += L; return s; });
  for (let i = 0; i + 1 < segs.length; i++) {
    const s = segs[i], x = segs[i + 1], c = cross(s.d, x.d); if (Math.abs(c) < 0.05) continue;
    const p = add(s.a, mul(s.n, t.t)), q = add(x.a, mul(x.n, t.t)), X = add(p, mul(s.d, cross(sub(q, p), x.d) / c));
    s.f1 = dot(sub(X, s.a), s.d); x.f0 = dot(sub(X, x.a), x.d); if (Math.abs(s.z - x.z) < 0.5) s.c1 = x.c0 = true;
  }
  return { segs };
}
/** Duvar yüzünde c'nin altındaki seramiklerin en üst kotu (w eninde). */
export function overBase(done: SplashSolved[], c: Pt, n: Pt, w: number): { z: number; seg: SplashSeg; base: number } | null {
  let best: { z: number; seg: SplashSeg; base: number } | null = null;
  for (const s of done) for (const g of s.segs) {
    if (dot(g.n, n) < 0.99 || Math.abs(dot(sub(c, g.a), n)) > 60) continue;
    const u = dot(sub(c, g.a), g.d), lap = Math.min(u + w / 2, g.L) - Math.max(u - w / 2, 0);
    if (lap > Math.min(20, w / 2) && (!best || g.z + g.h > best.z)) best = { z: g.z + g.h, seg: g, base: s.base };
  }
  return best;
}
/** Bütün seramikler: önce sıralar, sonra üst parçalar (konuş sırasıyla üst üste). Yeri kalmayan (tezgahı silinen) sıra dönmez. */
export function solveTiles(tiles: SpaceTile[], env: SplashEnv, lines = splashLines(env)): SplashSolved[] {
  const out: SplashSolved[] = [];
  for (const t of tiles) if (t.kind === 'run') { const r = solveRunTile(t, env, lines); if (r) out.push({ tile: t, segs: r.segs, base: r.segs[0].z }); }
  for (const t of tiles) if (t.kind === 'over') {
    const u = overBase(out, t.c, t.n, t.w), z = u?.z ?? t.z, n = t.n, d = u ? u.seg.d : v2(-n.y, n.x), a = add(t.c, mul(d, -t.w / 2)), b = add(t.c, mul(d, t.w / 2));
    out.push({ tile: t, base: u?.base ?? z, segs: [{ a, b, d, n, L: t.w, z, h: t.h, u0: u ? u.seg.u0 + dot(sub(a, u.seg.a), u.seg.d) : 0, f0: 0, f1: t.w, c0: false, c1: false, holes: holesFor(a, d, n, t.w, z, t.h, env.holes) }] });
  }
  return out;
}
/** Üst parçanın durduğu boşluk: duvardaki iki eşya (üst dolap …) ya da seramiğin iki ucu arası; `mid` = boşluktaki davlumbazın ortası. Ölçüler parçanın hattında (s.a'dan). */
export function gapAround(s: Pick<SplashSeg, 'a' | 'd' | 'n' | 'L'>, u: number, z0: number, z1: number, units: WallUnit[]): { l: number; r: number; mid: number | null; open: boolean } {
  let l = 0, r = s.L, mid: number | null = null, open = true;
  for (const w of units) {
    const k = unitSpan(s, w); if (!k || w.y1 < z0 + 5 || w.y0 > z1) continue;
    if (w.item) { if (u > k[0] && u < k[1]) mid = (k[0] + k[1]) / 2; continue; }   // davlumbaz boşluğun içindedir: kenarı değil ortası tutulur
    if (k[1] <= u + 1) { if (k[1] > l) { l = k[1]; open = false; } } else if (k[0] >= u - 1) { if (k[0] < r) { r = k[0]; open = false; } } else return { l: 0, r: s.L, mid: null, open: true };   // dolabın arkası: boşluk yok
  }
  return { l, r, mid, open };
}

// ═════════════════════════════════════════ DUVARDAKİ EŞYA ═════════════════════════════════════════
export function wallUnits(): WallUnit[] {
  const out: WallUnit[] = [];
  for (const s of useAppStore.getState().shapes as Shape[]) {
    const p = (s.parameters ?? {}) as Record<string, unknown>;
    if (s.type === 'panel' || p.drawerUnitId || p.drawerHost) continue;
    const def = p.itemBody ? (p.items as Array<{ def?: { mode?: string; dress?: unknown } }> | undefined)?.[0]?.def : null; let bb: THREE.Box3 | null = null;
    if (p.itemBody) { if (def?.mode !== 'wall' || def.dress || !(Number(p.width) >= 300)) continue; bb = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(Number(p.width), Number(p.height), Number(p.depth))); }
    else { if (placementOf(s) !== 'wall' || !s.geometry?.getAttribute?.('position')) continue; if (!s.geometry.boundingBox) s.geometry.computeBoundingBox(); bb = s.geometry.boundingBox; }
    if (!bb) continue;
    const M = getShapeMatrix(s) as THREE.Matrix4, P = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(i & 1 ? bb!.max.x : bb!.min.x, i & 2 ? bb!.max.y : bb!.min.y, i & 4 ? bb!.max.z : bb!.min.z).applyMatrix4(M)), ys = P.map(q => q.y);
    out.push({ id: s.id, pts: P.map(q => v2(q.x, -q.z)), y0: Math.min(...ys), y1: Math.max(...ys), item: !!p.itemBody });
  }
  return out;
}

// ═════════════════════════════════════════ AĞ (plan koordinatında: x, y, kot) ═════════════════════════════════════════
const JOINT = 2.5, SUNK = 1.2, MAX_TILES = 24000;
/** Karolar + kenarlar (`tile`), derz tabanı (`grout`) ve kenar çizgileri. UV mm'dir: u sıranın başından, v tezgahtan. */
export function splashMesh(s: SplashSolved): { tile: THREE.BufferGeometry; grout: THREE.BufferGeometry | null; edges: [number, number, number][]; area: number } {
  const T: { p: number[]; n: number[]; uv: number[] } = { p: [], n: [], uv: [] }, G: typeof T = { p: [], n: [], uv: [] }, edges: [number, number, number][] = [], { t, tw, th, bond } = s.tile, plain = !(tw > 0 && th > 0);
  let area = 0;
  /** Dörtgen; köşe sırası dışa yöne uymuyorsa çevrilir. */
  const quad = (B: typeof T, P: number[][], n: number[], uv: number[][]) => {
    const [a, b, c] = P, e = b.map((v, i) => v - a[i]), f = c.map((v, i) => v - a[i]); if ((e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2] < 0) { P = [...P].reverse(); uv = [...uv].reverse(); }
    for (const i of [0, 1, 2, 0, 2, 3]) { B.p.push(...P[i]); B.n.push(...n); B.uv.push(...uv[i]); }
  };
  const cells = s.segs.reduce((k, g) => k + (plain ? 0 : ((g.f1 - g.f0) / tw + 2) * (g.h / th + 2)), 0), flat = plain || cells > MAX_TILES;
  for (const g of s.segs) {
    const at = (u: number, z: number, k: number): number[] => { const p = add(add(g.a, mul(g.d, u)), mul(g.n, k)); return [p.x, p.y, g.z + z]; }, uv = (u: number, z: number) => [g.u0 + u, g.z + z - s.base];
    const face = (B: typeof T, u0: number, u1: number, z0: number, z1: number, k: number) => { const P = [at(u0, z0, k), at(u1, z0, k), at(u1, z1, k), at(u0, z1, k)], w = [uv(u0, z0), uv(u1, z0), uv(u1, z1), uv(u0, z1)]; quad(B, P, [g.n.x, g.n.y, 0], w); };
    // Kenar şeridi: ön kenar (u, z) → duvara doğru `k0…k1`; `nu`, `nz` dışa yön.
    const side = (B: typeof T, a: [number, number], b: [number, number], ka: number, kb: number, nu: number, nz: number, back?: [number, number]) => {
      const N = [g.d.x * nu, g.d.y * nu, nz], bu = back ?? [a[0], b[0]]; quad(B, [at(a[0], a[1], ka), at(b[0], b[1], ka), at(bu[1], b[1], kb), at(bu[0], a[1], kb)], N, [uv(...a), uv(...b), [uv(...b)[0] + (ka - kb), uv(...b)[1]], [uv(...a)[0] + (ka - kb), uv(...a)[1]]]);
    };
    // Bölge: dikdörtgen − boşluklar → ızgara
    const cut = (l: number[], a: number, b: number) => [...new Set([a, b, ...l.filter(x => x > a + 0.5 && x < b - 0.5)])].sort((x, y) => x - y);
    const U = cut(g.holes.flatMap(h => [h[0], h[1]]), g.f0, g.f1), Z = cut(g.holes.flatMap(h => [h[2], h[3]]), 0, g.h), nu = U.length - 1, nz = Z.length - 1;
    const full = (i: number, j: number) => { if (i < 0 || j < 0 || i >= nu || j >= nz) return false; const u = (U[i] + U[i + 1]) / 2, z = (Z[j] + Z[j + 1]) / 2; return !g.holes.some(h => u > h[0] && u < h[1] && z > h[2] && z < h[3]); };
    const line = (u0: number, z0: number, u1: number, z1: number) => { edges.push(at(u0, z0, t + 0.3) as [number, number, number], at(u1, z1, t + 0.3) as [number, number, number]); };
    const wall = (u: number) => (u === g.f0 ? 0 : u === g.f1 ? g.L : u);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nz; j++) {
      if (!full(i, j)) continue;
      const [u0, u1, z0, z1] = [U[i], U[i + 1], Z[j], Z[j + 1]]; area += (u1 - u0) * (z1 - z0);
      face(flat ? T : G, u0, u1, z0, z1, flat ? t : Math.max(0.2, t - SUNK));
      if (!full(i - 1, j)) { if (!(i === 0 && g.c0)) side(T, [u0, z0], [u0, z1], t, 0, -1, 0, [wall(u0), wall(u0)]); line(u0, z0, u0, z1); }
      if (!full(i + 1, j)) { if (!(i === nu - 1 && g.c1)) side(T, [u1, z0], [u1, z1], t, 0, 1, 0, [wall(u1), wall(u1)]); line(u1, z0, u1, z1); }
      if (!full(i, j - 1)) { side(T, [u0, z0], [u1, z0], t, 0, 0, -1, [wall(u0), wall(u1)]); line(u0, z0, u1, z0); }
      if (!full(i, j + 1)) { side(T, [u0, z1], [u1, z1], t, 0, 0, 1, [wall(u0), wall(u1)]); line(u0, z1, u1, z1); }
      if (flat) continue;
      const v0 = g.z - s.base, J = JOINT / 2, k0 = Math.max(0.2, t - SUNK);
      for (let r = Math.floor((v0 + z0) / th); r * th < v0 + z1 - 0.01; r++) {
        const off = bond === 'brick' && ((r % 2) + 2) % 2 ? tw / 2 : 0, a1 = Math.max(z0, r * th - v0 + J), b1 = Math.min(z1, (r + 1) * th - v0 - J); if (b1 - a1 < 0.5) continue;
        for (let c = Math.floor((g.u0 + u0 - off) / tw); c * tw + off < g.u0 + u1 - 0.01; c++) {
          const a0 = Math.max(u0, c * tw + off - g.u0 + J), b0 = Math.min(u1, (c + 1) * tw + off - g.u0 - J); if (b0 - a0 < 0.5) continue;
          face(T, a0, b0, a1, b1, t); side(T, [a0, a1], [a0, b1], t, k0, -1, 0); side(T, [b0, a1], [b0, b1], t, k0, 1, 0); side(T, [a0, a1], [b0, a1], t, k0, 0, -1); side(T, [a0, b1], [b0, b1], t, k0, 0, 1);
        }
      }
    }
  }
  const geo = (B: typeof T) => { const x = new THREE.BufferGeometry(); x.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); x.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3)); x.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2)); return x; };
  return { tile: geo(T), grout: G.p.length ? geo(G) : null, edges, area };
}
