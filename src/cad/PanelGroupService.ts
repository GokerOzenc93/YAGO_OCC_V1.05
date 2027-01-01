import * as THREE from 'three';
import {
  type Point2D, type Vec3, panelHasRotation, largestFaceNormal, clipHalfPlane, frontHullOf, clipPolyToConvex, polyArea, genId, round1, localBboxOf,
  getFacesAndGroups, isFlatNormal, matchReferenceFace, getShapeMatrix, dominantAxisLabel, type FaceData, type CoplanarFaceGroup,
  computeFaceComponentContour, computeFreeRegionLocal, fromPlaneUV, vec3, outlineGeometry, createFaceDescriptor, createPanelFromVirtualFace, convertReplicadToThreeGeometry,
  axisDirToVec, panelBehindStackPlane, clipRegionToRailStrip, toUV, applyRailExt, applyQuickBand, applyQuickEdges, applyRegionClip, seedIntoBand,   panelFrontHull, isShapedBody, uniqueMeshPoints, projRange, type EdgeRole, type Pt, cleanPoly, edgeRoles, pointInPoly, sketchPocketsOf, vmid, vdot,
} from './Geometry';
import {
  type CavityBox, type Shape, type VirtualFace, panelOfVf, type GapSpec, useAppStore, type PanelGroup, type CavityPick, type CavityStep, shapeById,
  requestRebuild, type PinRow, DEFAULT_PIN_ROW, type ShelfClearance, DEFAULT_SHELF_CLEARANCE, type RefFacePick, type CornerKey, type QuickBodyConfig, type JoinPass, type BodyLegs, childPanelsOf, type QuickBodyPart, type QuickBodyPartBase,
  type QuickBodyRails, type RailSpec, type RailBackRel, railsOf, type PanelEdgeDir, PANEL_EDGE_DIRS, panelEdgeOf, type QuickBackRefKey, type BackGroup,
  type RailStripSpec, type RailExt, type RailExtTarget, type QuickBand, type QuickEdge, type PanelTypeId, cornerOf,
  BAY_DEFAULTS, bayLast, sceneCaches, type CornerEnd, vfOfPanel,
} from './store';
import {
  backObstacleFor, backMemberCutFor, isBackPanel, backPreviewStamp, backCandidatesAt, BACK_AXIS, BACK_SIDE, createBackGroupFromPick, slopedBackVf, slopedBackTool, setBackDefaults, setBackEdgeCover, makeBackLeaf,
  deleteBackGroupWithMembers,
} from './BackService';
import { doorJointForBond, moveDoorJointTo, isDoorPanel } from './DoorService';
import { clampLegHeight, resolveLeg } from './AccessoryService';
import { groupClearanceOf, groupPinDrop, isAdjustableShelfType, liveType, panelNameOf, panelTypeLabel, pinRowLevels, pinRowOf, refreshConnectorBodies, surfaceRuleOf, typeClearanceOf } from './ConnectorService';
import {
  type BodyFace, type PlinthLegs, axisDirOfNormal, bodyFaceAt, bodyFaces, bodyFacesByRole, bodyFacesByRoleAll, bodyFrontAxis, plinthLegBoxes, plinthLegsOf,
  plinthSetsOf, removeQuickBodyPlinth, syncQuickBodyPlinth, } from './PlinthService';

/* PANEL GRUP SERVİSİ — 1) kapak / arkalık / raf-dikme ortak bölme yardımcıları · 2) raf / dikme grupları · 3) hızlı gövde. */

// ════════════════════════════════════════════ 1. ORTAK BÖLME YARDIMCILARI ════════════════════════════════════════════
// Kapak / arkalık / raf-dikme ortak saf yardımcıları (geometri, ağaç gezintisi, ölçü dağıtımı, üye VF bakımı); iş kuralları servislerde.
// Yardımcılar fonksiyon bildirimi → döngüsel importta TDZ yok.

export type Pt2 = Point2D;
type Axis3 = 0 | 1 | 2;
export type EdgeKey = 'uMin' | 'uMax' | 'vMin' | 'vMax';
type SlabPlacement = 'inner' | 'outer';
type JointAlign = 'min' | 'center' | 'max';
export interface PlaneRect { u0: number; u1: number; v0: number; v1: number }
export const EDGE_KEYS: EdgeKey[] = ['uMin', 'uMax', 'vMin', 'vMax'];

// DÜZLEM / ÇOKGEN
/** Levha düzlemi: u = yatay (sütun), v = düşey (satır). */
export function planeAxes(axis: Axis3): { u: Axis3; v: Axis3 } {
  if (axis === 2) return { u: 0, v: 1 };
  if (axis === 0) return { u: 2, v: 1 };
  return { u: 0, v: 2 };
}
export function rectKey(r: PlaneRect): string { return [r.u0, r.u1, r.v0, r.v1].map(n => Math.round(n)).join('|'); }
export function rectPoly(r: PlaneRect): Pt2[] { return [{ x: r.u0, y: r.v0 }, { x: r.u1, y: r.v0 }, { x: r.u1, y: r.v1 }, { x: r.u0, y: r.v1 }]; }
/** Çokgenin dikdörtgen kutusu. */
export function polyRect(poly: Pt2[], front: number): PlaneRect & { front: number } {
  const xs = poly.map(q => q.x), ys = poly.map(q => q.y);
  return { u0: Math.min(...xs), u1: Math.max(...xs), v0: Math.min(...ys), v1: Math.max(...ys), front };
}
/** Kırpma çokgeni değiştirdi mi (köşe sayısı ya da 1e-6'dan büyük kayma). */
export function polyChanged(a: Pt2[], b: Pt2[]): boolean {
  return a.length !== b.length || a.some((q, i) => Math.abs(q.x - b[i].x) > 1e-6 || Math.abs(q.y - b[i].y) > 1e-6);
}
/** Işının kutuya girdiği yüz: eksen, ışının o eksende + yönde olup olmadığı ve giriş t'si; kamera kutunun içindeyse null. */
export function rayBoxEntry(o: Vec3, d: Vec3, b: CavityBox): { axis: Axis3; pos: boolean; t: number } | null {
  let best = -Infinity, axis: Axis3 = 0, pos = false;
  for (const a of [0, 1, 2] as const) {
    if (Math.abs(d[a]) < 1e-9) continue;
    const t = d[a] > 0 ? (b.min[a] - o[a]) / d[a] : (b.max[a] - o[a]) / d[a];
    if (t > best) { best = t; axis = a; pos = d[a] > 0; }
  }
  return best > 0 ? { axis, pos, t: best } : null;
}
/** Derz merkezi levha yüzlerinden (a0 < a1): 'center' → levha ortası, 'min' → max yüz + yarım derz, 'max' → min yüz − yarım derz. */
export function jointCenter(a0: number, a1: number, g: number, align: JointAlign): number {
  return align === 'center' ? (a0 + a1) / 2 : align === 'min' ? a1 + g / 2 : a0 - g / 2;
}
/** Derze (p0..p1) hizalı t kalınlıklı levhanın min yüzü. */
export function alignedMin(p0: number, p1: number, t: number, align: JointAlign): number {
  return align === 'min' ? p0 - t : align === 'max' ? p1 : (p0 + p1) / 2 - t / 2;
}

// SINIR PANELLERİ / AÇILI KESİCİLER
export interface BoundPanel { vfId: string; panelId: string; box: CavityBox; name: string }
/** Kabul edilen VF'lerin dönmemiş panelleri (gövde-yerel kutu). */
export function collectBoundPanels(parent: Shape, shapes: Shape[], vfs: VirtualFace[], accept: (vf: VirtualFace) => boolean): BoundPanel[] {
  const out: BoundPanel[] = [];
  for (const vf of vfs) {
    if (vf.shapeId !== parent.id || !accept(vf)) continue;
    const p = panelOfVf(vf.id, shapes);
    // Eğri panelin kutusu kemerin altını da kapatır → kapak / arkalık sınırı olamaz; levha onun katısıyla şekillenir (motor).
    if (!p || panelHasRotation(p) || (p.parameters as any)?.curved) continue;
    const box = panelLocalBox(p, parent);
    if (!box) continue;
    out.push({ vfId: vf.id, panelId: p.id, box, name: panelNameOf(vf) });
  }
  return out;
}
/** Gövde kenarına bağlı (vfId'siz) kenarlar: o kenarın dış yüzü gövde kenarında (± 1 mm) duran ve grubun çapraz açıklığıyla en çok
 *  örtüşen ince levha kenar olur (sonradan konan yan / üst / alt panel). Değişiklik yoksa `bounds` aynen döner. */
export function adoptEdgeSlabs<B extends Partial<Record<EdgeKey, { vfId?: string } | undefined>>>(
  bounds: B, body: CavityBox, bps: BoundPanel[], u: 0 | 1 | 2, v: 0 | 1 | 2, rect: PlaneRect, minSpan: number,
): B {
  const THIN_PANEL = 60, EDGE_ADOPT_TOL = 1;
  let out = bounds;
  for (const k of EDGE_KEYS) {
    if (bounds[k]?.vfId) continue;
    const isU = k === 'uMin' || k === 'uMax', minSide = k === 'uMin' || k === 'vMin';
    const ax = isU ? u : v, cx = isU ? v : u;
    const edge = minSide ? body.min[ax] : body.max[ax];
    const c0 = isU ? rect.v0 : rect.u0, c1 = isU ? rect.v1 : rect.u1;
    let best: BoundPanel | null = null, bestOv = minSpan;
    for (const bp of bps) {
      const b = bp.box, t = b.max[ax] - b.min[ax];
      if (t > THIN_PANEL || t > b.max[cx] - b.min[cx]) continue;
      if (Math.abs((minSide ? b.min[ax] : b.max[ax]) - edge) > EDGE_ADOPT_TOL) continue;
      const ov = Math.min(b.max[cx], c1) - Math.max(b.min[cx], c0);
      if (ov > bestOv) { bestOv = ov; best = bp; }
    }
    if (best) { if (out === bounds) out = { ...bounds }; (out as Record<EdgeKey, { vfId: string }>)[k] = { vfId: best.vfId }; }
  }
  return out;
}
/** Kapak / arkalık grubuna yaklaşan ince sınır levhaları (ortak gezinti): ekseni (kind), boyuna (a) / çapraz (c) aralığı, grubun
 *  gerisinde mi, raf grubu, kenarı ve derzi. Derz: kenar levhasında yok; `boundJoint` bağlı derz verirse o, yoksa aynı eksende çapraz
 *  örtüşen en yakın derz. Ön görünüşü dikdörtgen olmayan levhada `poly` gerçek izdüşüm. */
export function nearSlabsOf<E extends string, R>(o: {
  bps: BoundPanel[]; parent: Shape; shapes: Shape[]; vfs: VirtualFace[]; panelGroups: PanelGroup[];
  u: 0 | 1 | 2; v: 0 | 1 | 2; axis: 0 | 1 | 2; side: 1 | -1; front: number; cells: PlaneRect[]; joints: SplitJoint[]; near: number; jointNear: number;
  edgeOf: (vfId: string) => E | undefined;
  boundJoint: (vfId: string, kind: 'u' | 'v', pg: PanelGroup | undefined, memberIndex: number | undefined) => { ref: R; joint?: SplitJoint } | null;
}): Array<{
  vfId: string; panelId: string; name: string; kind: 'u' | 'v'; a0: number; a1: number; c0: number; c1: number; behind: boolean; edge?: E;
  groupId?: string; memberIndex?: number; joint?: SplitJoint; ref?: R; poly?: Pt2[];
}> {
  const { u, v } = o, THIN_PANEL = 60, TOL = 0.5;
  const out: ReturnType<typeof nearSlabsOf<E, R>> = [];
  for (const bp of o.bps) {
    const b = bp.box;
    const tu = b.max[u] - b.min[u], tv = b.max[v] - b.min[v];
    let kind: 'u' | 'v';
    if (tu <= THIN_PANEL && tu <= tv) kind = 'u'; else if (tv <= THIN_PANEL) kind = 'v'; else continue;
    const a0 = kind === 'u' ? b.min[u] : b.min[v], a1 = kind === 'u' ? b.max[u] : b.max[v];
    const c0 = kind === 'u' ? b.min[v] : b.min[u], c1 = kind === 'u' ? b.max[v] : b.max[u];
    const touching = o.cells.some(m => {
      const mc0 = kind === 'u' ? m.v0 : m.u0, mc1 = kind === 'u' ? m.v1 : m.u1;
      const ma0 = kind === 'u' ? m.u0 : m.v0, ma1 = kind === 'u' ? m.u1 : m.v1;
      if (Math.min(mc1, c1) - Math.max(mc0, c0) < TOL) return false;
      return Math.max(ma0, a0) - Math.min(ma1, a1) <= o.near;
    });
    if (!touching) continue;
    const behind = o.side > 0 ? b.max[o.axis] <= o.front + TOL : b.min[o.axis] >= o.front - TOL;
    const vf = o.vfs.find(f => f.id === bp.vfId);
    const pg = vf?.groupId ? o.panelGroups.find(g => g.id === vf.groupId) : undefined;
    const memberIndex = pg ? (vf!.groupIndex ?? pg.memberVfIds.indexOf(vf!.id)) : undefined;
    const edge = o.edgeOf(bp.vfId);
    let joint: SplitJoint | undefined, ref: R | undefined;
    if (!edge) {
      const bound = o.boundJoint(bp.vfId, kind, pg, memberIndex);
      if (bound) ({ ref, joint } = bound);
      else {
        const pc = (a0 + a1) / 2, t = a1 - a0;
        let best = Infinity;
        for (const j of o.joints) {
          if (j.axis !== kind || Math.min(j.c1, c1) - Math.max(j.c0, c0) < TOL) continue;
          const d = Math.abs((j.p0 + j.p1) / 2 - pc);
          if (d <= t / 2 + (j.p1 - j.p0) / 2 + o.jointNear && d < best) { best = d; joint = j; }
        }
      }
    }
    const ps = shapeById(bp.panelId, o.shapes);
    const hull = ps ? panelFrontHull(ps, o.parent, u, v) : null;
    const boxArea = (b.max[u] - b.min[u]) * (b.max[v] - b.min[v]);
    const poly = hull && hull.length >= 3 && boxArea - Math.abs(polyArea(hull)) > Math.max(1, boxArea * 1e-3) ? hull : undefined;
    out.push({ vfId: bp.vfId, panelId: bp.panelId, name: bp.name, kind, a0, a1, c0, c1, behind, edge, groupId: pg?.id, memberIndex, joint, ref, poly });
  }
  return out;
}

/** Dönmüş sınır paneli: büyük-yüz normali + o normaldeki [dMin,dMax] + kutu; pts = tekil köşeler (şema ön görünüşü). */
export interface SlabCut {
  vfId: string; name: string; n: Vec3; dMin: number; dMax: number; box: CavityBox; pts?: Vec3[];
  /** Panel levhanın KENAR sınırıysa: levhanın bu panele göre hangi yanda olduğunu gösteren nokta (u, v) — bkz. `cutsOfEdges`. */ at?: [number, number];
  /** Bağlı derzin levhası: levha parçası panele yüzünden bu kadar girer (mm). */ into?: number;
}
/** Grubu gerçekten kesen açılı paneller: kenar sınırları + yerleşirken arasına girdikleri (`cutBy`). */
export const cutsActing = (g: { bounds: Partial<Record<EdgeKey, { vfId?: string } | undefined>>; cutBy?: string[] }, cuts: SlabCut[]): SlabCut[] =>
  (!g.cutBy || !cuts.length ? cuts : cuts.filter(c => g.cutBy!.includes(c.vfId) || EDGE_KEYS.some(k => g.bounds[k]?.vfId === c.vfId)));
const _bodyPtsCache = new WeakMap<THREE.BufferGeometry, THREE.Vector3[]>();
const bodyPointsOf = (geo: THREE.BufferGeometry): THREE.Vector3[] => {
  let p = _bodyPtsCache.get(geo);
  if (!p) { p = uniqueMeshPoints(geo); _bodyPtsCache.set(geo, p); }
  return p;
};
export function collectRotatedCuts(parent: Shape, shapes: Shape[], vfs: VirtualFace[], accept: (vf: VirtualFace) => boolean): SlabCut[] {
  const out: SlabCut[] = [];
  // Biçimlenmiş gövdenin eğik YÜZÜNE oturan panel (adımsız): 2B kesici "büyük yüz düzleminin öte yanı atılır" der ve düzlem sonsuzdur.
  // Bu yalnız düzlem gövdenin DESTEK düzlemiyse doğrudur (gövdenin tamamı bir yanında). Değilse — panel bittikten sonra gövde düzlemin
  // öte yanına geçiyorsa (üstünde yay / pah başlayan eğik yan, V çentiğin yüzleri) — levhanın geçerli alanını da keserdi → kesici
  // sayılmaz; kapak / arkalık orada gövde çevresi ve panellerin katısıyla şekillenir (PanelEngine.fitSlabToBodyFace).
  const bodyPts = isShapedBody(parent) && parent.geometry ? bodyPointsOf(parent.geometry) : null;
  for (const vf of vfs) {
    if (vf.shapeId !== parent.id || !accept(vf)) continue;
    const p = panelOfVf(vf.id, shapes);
    if (!p || !panelHasRotation(p)) continue;
    const box = panelLocalBox(p, parent);
    const n = largestFaceNormal(p.geometry);
    const pos = p.geometry?.getAttribute?.('position') as THREE.BufferAttribute | undefined;
    if (!box || !n || !pos) continue;
    const off = [0, 1, 2].map(k => (p.position?.[k] ?? 0) - (parent.position?.[k] ?? 0));
    let dMin = Infinity, dMax = -Infinity;
    const pts: Vec3[] = [], seen = new Set<string>();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + off[0], y = pos.getY(i) + off[1], z = pos.getZ(i) + off[2];
      const d = x * n.x + y * n.y + z * n.z;
      if (d < dMin) dMin = d;
      if (d > dMax) dMax = d;
      const k = `${Math.round(x * 10)},${Math.round(y * 10)},${Math.round(z * 10)}`;
      if (!seen.has(k)) { seen.add(k); pts.push([x, y, z]); }
    }
    if (!(dMax - dMin > 0.5)) continue;
    if (bodyPts && !isFlatNormal(new THREE.Vector3(...vf.normal).normalize())
      && !((p.parameters as any)?.transformSteps ?? []).some((st: any) => st?.type === 'move' || st?.type === 'rotate')) {
      const r = projRange(bodyPts, n);
      if (!(r.max <= dMax + 0.5 || r.min >= dMin - 0.5)) continue;
    }
    out.push({ vfId: vf.id, name: panelNameOf(vf), n: [n.x, n.y, n.z], dMin, dMax, box, pts });
  }
  return out;
}

/** Dönmüş kesicinin kestiği KENAR = kaldırılan yönün baskın ekseni (eğik üst → vMax, eğik dikme → uMin/uMax). */
export function cutEdgeOf(c: SlabCut, cu: number, cv: number, axis: Axis3, front: number): { edge: EdgeKey; keepBelow: boolean } | null {
  const { u, v } = planeAxes(axis);
  const A = c.n[u], B = c.n[v], Na = c.n[axis];
  if (Math.abs(A) < 1e-6 && Math.abs(B) < 1e-6) return null;   // levha düzlemine paralel: kesim anlamsız
  const keepBelow = A * cu + B * cv + Na * front < (c.dMin + c.dMax) / 2;
  const ru = keepBelow ? A : -A, rv = keepBelow ? B : -B;
  const edge: EdgeKey = Math.abs(ru) >= Math.abs(rv) ? (ru > 0 ? 'uMax' : 'uMin') : (rv > 0 ? 'vMax' : 'vMin');
  return { edge, keepBelow };
}
/** Dış levha kesicinin gerisindeyse onu örter (uzak yüze kadar). */
export function cutCoverFar(c: SlabCut, axis: Axis3, side: 1 | -1, placement: SlabPlacement, front: number): boolean {
  return placement === 'outer' && (side > 0 ? c.box.max[axis] <= front + TOL : c.box.min[axis] >= front - TOL);
}

/** Kesici, çokgeni PANELİN KENDİ BOYUNDA kesiyor mu? Düzlem sonsuzdur: yalnız panelin bittiği yerin ötesinde değiyorsa (ayak payının altı)
 *  kenarda anlamsız bir kırık bırakır → kesilmez. Panelin boyunda kesiyorsa kenar tek doğru olarak boydan boya sürer. */
export function cutActsOnPanel(poly: Pt2[], c: SlabCut, edge: EdgeKey, u: Axis3, v: Axis3, A: number, B: number, C: number): boolean {
  const isU = edge === 'uMin' || edge === 'uMax', k = isU ? v : u, ex = isU ? 0 : 1, ey = isU ? 1 : 0;
  let own = clipHalfPlane(poly, ex, ey, c.box.max[k]);
  if (own.length >= 3) own = clipHalfPlane(own, -ex, -ey, -c.box.min[k]);
  return own.length >= 3 && own.some(p => A * p.x + B * p.y > C + 0.01);
}
/** Kenar sınırı olan açılı panellerin kesicilerine levhanın bulunduğu yanı yazar (panel dönmeden önceki kutu kuralıyla iç alanın ortası). */
export function cutsOfEdges(cuts: SlabCut[], l: EdgeInfo, r: EdgeInfo, b: EdgeInfo, t: EdgeInfo): SlabCut[] {
  const own = new Set([l, r, b, t].filter(e => e.near != null).map(e => e.ref.vfId));
  if (!own.size || !cuts.length) return cuts;
  const mid = (a: EdgeInfo, c: EdgeInfo) => ((a.near ?? a.inner) + (c.near ?? c.inner)) / 2, at: [number, number] = [mid(l, r), mid(b, t)];
  return cuts.map(c => (own.has(c.vfId) ? { ...c, at } : c));
}

// Şemada açılı sınır levhası: levha düzlemindeki kesit bir şerit (dMin ≤ A·u + B·v + Na·front ≤ dMax), en az minT mm.
interface CutBand { cut: SlabCut; poly: Pt2[]; edge: EdgeKey | null; covered: boolean; dir: Pt2 }
type BandGroup = { axis: Axis3; side: 1 | -1; placement: SlabPlacement; anchor?: [number, number] };
export function cutBands(group: BandGroup, rect: PlaneRect & { front: number }, cuts: SlabCut[], area: Pt2[], minT: number): CutBand[] {
  const { u, v } = planeAxes(group.axis);
  const out: CutBand[] = [];
  for (const c of cuts) {
    const A = c.n[u], B = c.n[v], Na = c.n[group.axis];
    const len = Math.hypot(A, B);
    if (len < 1e-6) continue;
    let lo = c.dMin - Na * rect.front, hi = c.dMax - Na * rect.front;
    if (hi - lo < minT * len) { const m = (lo + hi) / 2; lo = m - minT * len / 2; hi = m + minT * len / 2; }
    let poly = clipHalfPlane(area, A, B, hi);
    if (poly.length >= 3) poly = clipHalfPlane(poly, -A, -B, -lo);
    // Şerit sonsuzdur: panelin gerçek ön görünüşüyle kırpılır, yoksa yan panelin üstüne taşar.
    if (poly.length >= 3 && c.pts && c.pts.length >= 3) {
      const hull = frontHullOf(c.pts, u, v);
      if (hull.length >= 3) poly = clipPolyToConvex(poly, hull);
    }
    if (poly.length < 3 || Math.abs(polyArea(poly)) < 1) continue;
    const cu = group.anchor ? group.anchor[0] : (rect.u0 + rect.u1) / 2, cv = group.anchor ? group.anchor[1] : (rect.v0 + rect.v1) / 2;
    const ce = cutEdgeOf(c, cu, cv, group.axis, rect.front);
    const covered = cutCoverFar(c, group.axis, group.side, group.placement, rect.front);
    out.push({ cut: c, poly, edge: ce?.edge ?? null, covered, dir: { x: -B / len, y: A / len } });
  }
  return out;
}

// KENAR BİLGİSİ
type BoundRef = { vfId?: string; body?: boolean };
/** Kenar: iç / dış yüz (ax ekseninde) + panelin levha düzlemine bakan yüzü (gövde kenarında null). */
export type EdgeInfo = { ref: BoundRef; inner: number; outer: number; front: number | null; /** açılı panel: kutusunun levhaya bakan ucu */ near?: number };
/** Açılı panelin iç / dış yüz düzleminin `ax` ekseninde, gövdenin boyu içinde vardığı uç (gövde kutusuna kıstırılmış). */
function tiltedReach(p: Shape, parent: Shape, body: CavityBox, ax: Axis3, axis: Axis3, minSide: boolean): { inner: number; outer: number } | null {
  const nn = largestFaceNormal(p.geometry), pos = p.geometry?.getAttribute?.('position') as THREE.BufferAttribute | undefined;
  if (!nn || !pos) return null;
  const n = [nn.x, nn.y, nn.z], cx = ([0, 1, 2] as const).find(k => k !== ax && k !== axis)!, off = [0, 1, 2].map(k => (p.position?.[k] ?? 0) - (parent.position?.[k] ?? 0));
  if (Math.abs(n[ax]) < 0.05) return { inner: minSide ? body.min[ax] : body.max[ax], outer: minSide ? body.min[ax] : body.max[ax] };
  let d0 = Infinity, d1 = -Infinity;
  for (let i = 0; i < pos.count; i++) { const d = (pos.getX(i) + off[0]) * n[0] + (pos.getY(i) + off[1]) * n[1] + (pos.getZ(i) + off[2]) * n[2]; d0 = Math.min(d0, d); d1 = Math.max(d1, d); }
  const clamp = (x: number) => Math.max(body.min[ax], Math.min(body.max[ax], x)), ins: number[] = [], outs: number[] = [];
  for (const c of [body.min[cx], body.max[cx]]) for (const z of [body.min[axis], body.max[axis]]) {
    const x = [d0, d1].map(d => (d - n[cx] * c - n[axis] * z) / n[ax]).sort((a, b) => a - b);
    ins.push(clamp(minSide ? x[1] : x[0])); outs.push(clamp(minSide ? x[0] : x[1]));
  }
  const far = (a: number[]) => (minSide ? Math.min(...a) : Math.max(...a));
  return { inner: far(ins), outer: far(outs) };
}
export function boundEdgeInfo(
  ref: BoundRef, parent: Shape, shapes: Shape[], body: CavityBox, ax: Axis3, minSide: boolean, axis: Axis3, side: 1 | -1,
): EdgeInfo {
  if (ref.vfId) {
    const p = panelOfVf(ref.vfId, shapes);
    const box = p && (p.parameters as any)?.parentShapeId === parent.id ? panelLocalBox(p, parent) : null;
    if (box) {
      const inner = minSide ? box.max[ax] : box.min[ax], outer = minSide ? box.min[ax] : box.max[ax], front = side > 0 ? box.max[axis] : box.min[axis];
      // AÇILI panel: kutusu eğimin iki ucunu da kapsar — kenar kutudan okunursa levha eğimi izlemez, düz ve kısa kalır. Kenar, panel yüzlerinin
      // gövde boyunca vardığı EN UZAK yerdir; eğik kenarı kesici (`collectRotatedCuts`) çizer.
      const far = panelHasRotation(p) ? tiltedReach(p!, parent, body, ax, axis, minSide) : null;
      return far ? { ref, inner: far.inner, outer: far.outer, front, near: inner } : { ref, inner, outer, front };
    }
  }
  const e = minSide ? body.min[ax] : body.max[ax];
  return { ref: { body: true }, inner: e, outer: e, front: null };
}
/** Levha düzlemi = kenar panellerinin EN GERİDEKİ yüzü (tek seçenek); panel yoksa gövde yüzü. */
export function depthOptions(e: EdgeInfo[], side: 1 | -1, bodyFront: number): Array<{ ref: BoundRef; front: number }> {
  let best: { ref: BoundRef; front: number } | null = null;
  for (const x of e) {
    if (x.front == null) continue;
    if (!best || side * (x.front - best.front) < 0) best = { ref: x.ref, front: x.front };
  }
  return [best ?? { ref: { body: true }, front: bodyFront }];
}
export function sameBounds(a: Record<EdgeKey, BoundRef>, b: Record<EdgeKey, BoundRef>): boolean {
  return EDGE_KEYS.every(k => (a[k]?.vfId ?? '') === (b[k]?.vfId ?? '') && !!a[k]?.body === !!b[k]?.body);
}

/** Üye VF geometrisi: `plane` düzleminde dikdörtgen ya da kırpılmış çokgen; normal = side (createPanelFromVirtualFace −normal yönünde uzar). */
export function slabVfGeometry(axis: Axis3, side: 1 | -1, plane: number, m: PlaneRect & { poly?: Pt2[] }): { normal: Vec3; vertices: Vec3[]; center: Vec3 } {
  const { u, v } = planeAxes(axis);
  const mk = (uu: number, vv: number): Vec3 => { const p: Vec3 = [0, 0, 0]; p[axis] = plane; p[u] = uu; p[v] = vv; return p; };
  const normal: Vec3 = [0, 0, 0]; normal[axis] = side;
  const vertices = (m.poly || rectPoly(m)).map(q => mk(q.x, q.y));
  const n = m.poly?.length ?? 0;
  const c = m.poly ? m.poly.reduce((a, q) => ({ x: a.x + q.x / n, y: a.y + q.y / n }), { x: 0, y: 0 }) : { x: (m.u0 + m.u1) / 2, y: (m.v0 + m.v1) / 2 };
  return { normal, vertices, center: mk(c.x, c.y) };
}

// Bölme ağacı (kapak / arkalık): leaf = parça; split = u / v (üstten aşağı) eksende çocuklar; refs = levhaya bağlı derzler.
interface SplitFields<C> {
  id: string; kind: 'split'; axis: 'u' | 'v'; sizes: GapSpec[]; gaps: number[]; children: C[];
  targetSize?: number; refs?: Record<number, { vfId: string }>;
}
export type TreeNode = { id: string; kind: 'leaf' } | SplitFields<TreeNode>;
type Box2 = PlaneRect;
export type SolvedBox = Box2 & { depth: number };
export type SolvedNode = ({ id: string; kind: 'leaf' } & SolvedBox) | (SplitFields<SolvedNode> & SolvedBox);
export type LeafOf<N> = Extract<N, { kind: 'leaf' }>;
export type SplitOf<N> = Extract<N, { kind: 'split' }>;
type RefOf<N> = N extends { kind: 'split'; refs?: Record<number, infer R extends { vfId: string }> } ? R : never;

export function treeLeaves<N extends TreeNode>(n: N): Array<LeafOf<N>> {
  return n.kind === 'leaf' ? [n as LeafOf<N>] : (n.children as N[]).flatMap(c => treeLeaves(c));
}
export function findNode<N extends TreeNode>(n: N, id: string): N | null {
  if (n.id === id) return n;
  if (n.kind === 'split') for (const c of n.children as N[]) { const h = findNode(c, id); if (h) return h; }
  return null;
}
export function findParent<N extends TreeNode>(n: N, id: string): SplitOf<N> | null {
  if (n.kind !== 'split') return null;
  if (n.children.some(c => c.id === id)) return n as SplitOf<N>;
  for (const c of n.children as N[]) { const h = findParent(c, id); if (h) return h; }
  return null;
}
export function replaceNode<N extends TreeNode>(n: N, id: string, repl: (old: N) => N): N {
  if (n.id === id) return repl(n);
  if (n.kind === 'leaf') return n;
  const s = n as SplitOf<N>;
  return { ...s, children: (s.children as N[]).map(c => replaceNode(c, id, repl)) };
}
/** Alt ağacın yeni kimlikli kopyası (split kimliği çocuklardan önce üretilir); derz bağları da kopyalanır. */
export function cloneTree<N extends TreeNode>(n: N, splitPrefix: string, leaf: (l: LeafOf<N>) => N): N {
  if (n.kind === 'leaf') return leaf(n as LeafOf<N>);
  const s = n as SplitOf<N>;
  return {
    ...s, id: genId(splitPrefix), sizes: s.sizes.map(x => ({ ...x })), gaps: [...s.gaps],
    children: (s.children as N[]).map(c => cloneTree(c, splitPrefix, leaf)), ...(s.refs ? { refs: { ...s.refs } } : {}),
  };
}
/** Düğümün `axis` eksenindeki parça sayısını `n` yapar (kapak / arkalık ortak): yaprak → split; aynı eksende çocuk ekle / çıkar
 *  (son parça bölmeyse kopyası, değilse yeni yaprak); öbür eksende sarılır. Üst ölçüler değişmez; elle sayı girilince spacing hedefi
 *  kalkar, derz bağları kalan derzlerde korunur. `leaves(k, from, total, base)`: yeni yapraklar (base = bölünen yaprak, eklemede null).
 *  Döner: sonuç düğüm id'si + değiştiyse yeni düğüm ve üyeleri yenilenecek yapraklar. */
export function resplitNode<N extends TreeNode>(
  node: N, axis: 'u' | 'v', count: number, gap: number, keepTargetSize: boolean,
  kit: { prefix: string; clone: (x: N) => N; leaves: (k: number, from: number, total: number, base: LeafOf<N> | null) => N[] },
): { id: string; repl?: N; restructured?: Set<string> } {
  const gapsFor = (m: number, old: number[] = []) => Array.from({ length: m }, (_, i) => old[i] ?? old[0] ?? gap);
  const ids = (xs: N[]) => xs.flatMap(c => treeLeaves(c).map(l => l.id));
  const n = count;
  if (node.kind === 'leaf') {
    if (n <= 1) return { id: node.id };
    const split = { id: genId(kit.prefix), kind: 'split', axis, sizes: [], gaps: gapsFor(n - 1), children: kit.leaves(n, 0, n, node as LeafOf<N>) } as unknown as N;
    return { id: split.id, repl: split, restructured: new Set([node.id]) };
  }
  const s = node as SplitOf<N>, kids = s.children as N[];
  if (s.axis === axis) {
    if (n === kids.length) return { id: s.id };
    if (n <= 1) return { id: kids[0].id, repl: kids[0], restructured: new Set(ids(kids.slice(1))) };
    let children = kids.slice();
    const restructured = new Set<string>();
    if (n > children.length) {
      const last = children[children.length - 1], add = n - children.length;
      children = [...children, ...(last.kind === 'split' ? Array.from({ length: add }, () => kit.clone(last)) : kit.leaves(add, children.length, n, null))];
    } else {
      for (const id of ids(children.slice(n))) restructured.add(id);
      children = children.slice(0, n);
    }
    const refs = Object.fromEntries(Object.entries(s.refs ?? {}).filter(([k]) => +k < n - 1));
    const next = {
      ...s, children, gaps: gapsFor(n - 1, s.gaps), sizes: [],
      targetSize: keepTargetSize ? s.targetSize : undefined, refs: Object.keys(refs).length ? refs : undefined,
    } as unknown as N;
    return { id: s.id, repl: next, restructured };
  }
  if (n <= 1) return { id: s.id };
  const wrap = {
    id: genId(kit.prefix), kind: 'split', axis, sizes: [], gaps: gapsFor(n - 1), children: [node, ...Array.from({ length: n - 1 }, () => kit.clone(node))],
  } as unknown as N;
  return { id: wrap.id, repl: wrap, restructured: new Set() };
}
export function jointRefs<N extends TreeNode>(n: N): Array<{ splitId: string; k: number; ref: RefOf<N> }> {
  if (n.kind === 'leaf') return [];
  const own = Object.entries(n.refs ?? {}).map(([k, ref]) => ({ splitId: n.id, k: +k, ref: ref as RefOf<N> }));
  return [...own, ...(n.children as N[]).flatMap(c => jointRefs(c))];
}
function spacingNodes<N extends TreeNode>(n: N, axis: 'u' | 'v'): Array<SplitOf<N>> {
  if (n.kind !== 'split') return [];
  const own = n.axis === axis && n.targetSize ? [n as SplitOf<N>] : [];
  return [...own, ...(n.children as N[]).flatMap(c => spacingNodes(c, axis))];
}
/** Kapsamdaki spacing hedefleri; alt ağaçta yoksa seçili bölgeyi ÜRETEN en yakın üst bölmenin hedefi. */
export function spacingTargetsInScope<N extends TreeNode>(tree: N, scopeIds: string[], axis: 'u' | 'v'): Array<SplitOf<N>> {
  const roots = (scopeIds.length ? scopeIds : [tree.id]).map(id => findNode(tree, id)).filter((n): n is N => !!n);
  const out = new Map<string, SplitOf<N>>();
  for (const r of roots) {
    const under = spacingNodes(r, axis);
    if (under.length) { for (const n of under) out.set(n.id, n); continue; }
    for (let par = findParent(tree, r.id); par; par = findParent(tree, par.id)) {
      if (par.axis === axis && par.targetSize) { out.set(par.id, par); break; }
    }
  }
  return [...out.values()];
}
/** Çözümden ağaca: split ölçüleri çözümden; boş targetSize / refs yazılmaz. */
export function unsolveTree<S extends TreeNode, N>(n: S, leaf: (l: LeafOf<S>) => N): N {
  if (n.kind === 'leaf') return leaf(n as LeafOf<S>);
  const s = n as SplitOf<S>;
  return {
    id: s.id, kind: 'split', axis: s.axis, sizes: s.sizes, gaps: s.gaps, children: (s.children as S[]).map(c => unsolveTree(c, leaf)),
    ...(s.targetSize ? { targetSize: s.targetSize } : {}), ...(s.refs && Object.keys(s.refs).length ? { refs: s.refs } : {}),
  } as N;
}
function sameRefMaps<R>(a: Record<number, R> | undefined, b: Record<number, R> | undefined, eq: (x?: R, y?: R) => boolean): boolean {
  const ka = Object.keys(a ?? {}), kb = Object.keys(b ?? {});
  return ka.length === kb.length && ka.every(k => eq(a?.[+k], b?.[+k]));
}
/** Ağaç eşit mi (ölçü/boşluk 0.05 toleranslı); yaprak ve derz bağı karşılaştırması servisten. */
export function sameTree<N extends TreeNode>(
  a: N, b: N, leafEq: (a: LeafOf<N>, b: LeafOf<N>) => boolean, refEq: (x?: RefOf<N>, y?: RefOf<N>) => boolean,
): boolean {
  if (a.kind !== b.kind || a.id !== b.id) return false;
  if (a.kind === 'leaf' || b.kind === 'leaf') return leafEq(a as LeafOf<N>, b as LeafOf<N>);
  const x = a as SplitOf<N>, y = b as SplitOf<N>;
  const sameSize = (s: GapSpec, i: number) =>
    Math.abs(s.value - y.sizes[i].value) < 0.05 && s.locked === y.sizes[i].locked && !!s.edited === !!y.sizes[i].edited;
  return x.children.length === y.children.length && x.sizes.length === y.sizes.length && x.sizes.every(sameSize)
    && x.gaps.length === y.gaps.length && x.gaps.every((g, i) => Math.abs(g - y.gaps[i]) < 0.05)
    && sameRefMaps(x.refs as Record<number, RefOf<N>> | undefined, y.refs as Record<number, RefOf<N>> | undefined, refEq)
    && (x.children as N[]).every((c, i) => sameTree(c, y.children[i] as N, leafEq, refEq));
}
/** Bağlı levhası silinmiş derz bağları düşer (o bölmenin ölçüleri çözümden dondurulur); değişiklik yoksa null. */
export function pruneRefs<N extends TreeNode, S extends TreeNode>(tree: N, solved: S, vfs: VirtualFace[]): N | null {
  let out = tree, changed = false;
  for (const { splitId, k, ref } of jointRefs(tree)) {
    if (vfs.some(f => f.id === ref.vfId)) continue;
    const sn = findNode(solved, splitId);
    out = replaceNode(out, splitId, old => {
      const o = old as SplitOf<N>;
      const refs = { ...(o.refs ?? {}) }; delete refs[k];
      const sizes = sn && sn.kind === 'split' ? sn.sizes.map(s => ({ ...s, edited: true })) : o.sizes;
      return { ...o, sizes, refs: Object.keys(refs).length ? refs : undefined };
    });
    changed = true;
  }
  return changed ? out : null;
}

// ÖLÇÜ DAĞITIMI
/** `${splitId}:${k}` → bağlı derzin merkezi (bölmenin ekseninde). */
export type JointTargets = Map<string, number>;
export function jointKey(splitId: string, k: number): string { return `${splitId}:${k}`; }
/** Bölmenin n−1 boşluğu; eksik / geçersiz değer ilk boşluktan, o da yoksa varsayılandan. */
export function splitGapsOf(n: { children: unknown[]; gaps: number[] }, gap: number): number[] {
  const m = n.children.length - 1;
  if (n.gaps.length === m && n.gaps.every(x => Number.isFinite(x) && x >= 0)) return n.gaps.slice();
  return Array.from({ length: m }, (_, i) => (Number.isFinite(n.gaps[i]) && n.gaps[i] >= 0 ? n.gaps[i] : n.gaps.length ? n.gaps[0] : gap));
}
// Katsayı kuralı: kilitli ölçüler sabit, kalan alan kilitsizlere mevcut oranlarıyla dağılır.
function distributeSizes(specs: GapSpec[], L: number, gaps: number[]): GapSpec[] {
  const out = rescaleGaps(specs, L, gaps.length, gaps);
  const resid = round1(L - gaps.reduce((a, g) => a + g, 0) - out.reduce((a, g) => a + g.value, 0));
  if (Math.abs(resid) >= 0.05 && Math.abs(resid) < 1) {
    // Artık önce son AÇIK ölçüye (pinli değer kıpırdamasın), yoksa son kilitsize.
    let j = -1;
    for (let i = out.length - 1; i >= 0 && j < 0; i--) if (gapMode(out[i]) === 'open') j = i;
    for (let i = out.length - 1; i >= 0 && j < 0; i--) if (!out[i].locked) j = i;
    if (j >= 0) out[j] = { ...out[j], value: round1(out[j].value + resid) };
  }
  return out;
}
// along[k] = k. derz merkezinin bölme başından uzaklığı (u soldan, v üstten). Bağ kilitli ölçüye de baskın; parçalar sığmazsa yok sayılır.
function distributeSizesWithJoints(specs: GapSpec[], L: number, gaps: number[], along: Map<number, number>): GapSpec[] {
  const n = gaps.length + 1;
  const base = Array.from({ length: n }, (_, i) => specs[i] ?? { value: 0, locked: false });
  const ks = [...along.keys()].filter(k => k >= 0 && k < n - 1).sort((a, b) => a - b);
  if (!ks.length) return distributeSizes(specs, L, gaps);
  const bounds: Array<{ from: number; to: number; a: number; b: number }> = [];
  let from = 0, a = 0;
  for (const k of ks) {
    const c = along.get(k)!, g = gaps[k] ?? 0;
    bounds.push({ from, to: k, a, b: c - g / 2 });
    from = k + 1; a = c + g / 2;
  }
  bounds.push({ from, to: n - 1, a, b: L });
  for (const s of bounds) {
    const inner = gaps.slice(s.from, s.to).reduce((x, y) => x + y, 0);
    if (!(s.b - s.a - inner >= s.to - s.from + 1)) return distributeSizes(specs, L, gaps);
  }
  const out: GapSpec[] = [];
  for (const s of bounds) {
    const segL = s.b - s.a;
    if (s.to === s.from) { out.push({ ...base[s.from], value: round1(segL), edited: true }); continue; }
    for (const sz of distributeSizes(base.slice(s.from, s.to + 1), segL, gaps.slice(s.from, s.to))) out.push({ ...sz, edited: true });
  }
  return out;
}
/** Ağaç çözümü: split alanını çocuklarına dağıtır (u: soldan sağa, v: ÜSTTEN aşağı); toplam her zaman üst alan. Yaprak servisten. */
export function solveTree<N extends TreeNode, S>(
  n: N, r: Box2, gap: number, targets: JointTargets | undefined, leaf: (l: LeafOf<N>, at: SolvedBox) => S, depth = 0,
): S {
  const { u0, u1, v0, v1 } = r;
  if (n.kind === 'leaf') return leaf(n as LeafOf<N>, { u0, u1, v0, v1, depth });
  const s = n as SplitOf<N>;
  const gaps = splitGapsOf(s, gap);
  const L = s.axis === 'u' ? u1 - u0 : v1 - v0;
  const along = new Map<number, number>();
  if (targets && s.refs) for (const k of Object.keys(s.refs)) {
    const t = targets.get(jointKey(s.id, +k));
    if (t != null) along.set(+k, s.axis === 'u' ? t - u0 : v1 - t);
  }
  const sizes = along.size ? distributeSizesWithJoints(s.sizes, L, gaps, along) : distributeSizes(s.sizes, L, gaps);
  const children: S[] = [];
  let pos = s.axis === 'u' ? u0 : v1;
  (s.children as N[]).forEach((c, i) => {
    const w = Math.max(0, sizes[i]?.value ?? 0);
    if (s.axis === 'u') { children.push(solveTree(c, { u0: pos, u1: pos + w, v0, v1 }, gap, targets, leaf, depth + 1)); pos += w + (gaps[i] ?? 0); }
    else { children.push(solveTree(c, { u0, u1, v0: pos - w, v1: pos }, gap, targets, leaf, depth + 1)); pos -= w + (gaps[i] ?? 0); }
  });
  return { ...s, sizes, gaps, children, u0, u1, v0, v1, depth } as unknown as S;
}

/** Derz: iki parça arası boşluk [p0, p1], çapraz eksende [c0, c1]. */
export interface SplitJoint { splitId: string; k: number; axis: 'u' | 'v'; p0: number; p1: number; c0: number; c1: number }
export function treeJoints(solved: SolvedNode): SplitJoint[] {
  const out: SplitJoint[] = [];
  const walk = (n: SolvedNode) => {
    if (n.kind !== 'split') return;
    const last = n.children.length - 1;
    let p = n.axis === 'u' ? n.u0 : n.v1;
    n.children.forEach((c, i) => {
      const w = Math.max(0, n.sizes[i]?.value ?? 0), g = n.gaps[i] ?? 0;
      if (n.axis === 'u') {
        p += w;
        if (i < last) { out.push({ splitId: n.id, k: i, axis: 'u', p0: p, p1: p + g, c0: n.v0, c1: n.v1 }); p += g; }
      } else {
        p -= w;
        if (i < last) { out.push({ splitId: n.id, k: i, axis: 'v', p0: p - g, p1: p, c0: n.u0, c1: n.u1 }); p -= g; }
      }
      walk(c);
    });
  };
  walk(solved);
  return out;
}
/** Levhanın ortasından (kind ekseninde a0..a1, çaprazda c0..c1) bölünebilen yapraklar: iki yanda en az minSpan kalmalı. */
export function leavesSplittableAt<S extends SolvedNode>(
  solved: S, np: { kind: 'u' | 'v'; a0: number; a1: number; c0: number; c1: number }, gap: number, minSpan: number,
): S[] {
  const axis = np.kind, pc = (np.a0 + np.a1) / 2, hits: S[] = [];
  const walk = (n: S) => {
    if (n.kind === 'split') { (n.children as S[]).forEach(walk); return; }
    const a0 = axis === 'u' ? n.u0 : n.v0, a1 = axis === 'u' ? n.u1 : n.v1, c0 = axis === 'u' ? n.v0 : n.u0, c1 = axis === 'u' ? n.v1 : n.u1;
    if (Math.min(c1, np.c1) - Math.max(c0, np.c0) < TOL) return;
    if (pc - gap / 2 - a0 >= minSpan && a1 - (pc + gap / 2) >= minSpan) hits.push(n);
  };
  walk(solved);
  return hits;
}
/** Spacing: hedef ölçülü ilk (DFS) bölmenin alandan türeyen yeni parça sayısı (en az 2); sayı tutuyorsa null. */
export function spacingResize(solved: SolvedNode, count: (L: number, size: number) => number): { id: string; axis: 'u' | 'v'; n: number } | null {
  if (solved.kind !== 'split') return null;
  if (solved.targetSize) {
    const L = solved.axis === 'u' ? solved.u1 - solved.u0 : solved.v1 - solved.v0;
    const want = Math.max(2, count(L, solved.targetSize));
    if (want !== solved.children.length) return { id: solved.id, axis: solved.axis, n: want };
  }
  for (const c of solved.children) { const r = spacingResize(c, count); if (r) return r; }
  return null;
}

// ÜYE VF BAKIMI
/** Üye VF'leri ve panellerini siler; silinen satır seçiliyse seçim düşer. */
export function removeMemberVfs(vfIds: string[]): void {
  const st = useAppStore.getState();
  for (const vfId of vfIds) {
    const p = panelOfVf(vfId, st.shapes);
    if (p) st.deleteShape(p.id);
    st.deleteVirtualFace(vfId);
    if (useAppStore.getState().selectedPanelRow === `vf-${vfId}`) st.setSelectedPanelRow(null);
  }
}
/** Üye VF açıklamaları = grup adı. */
export function renameMemberVfs(vfIds: string[], name: string): void {
  const ids = new Set(vfIds);
  useAppStore.setState(s => ({ virtualFaces: s.virtualFaces.map(f => (ids.has(f.id) ? { ...f, description: name } : f)) }));
}
/** Üye panellerin kalınlığı (motor panelThickness, kutu depth okur). */
export function setMemberPanelThickness(vfIds: string[], t: number): void {
  const st = useAppStore.getState();
  for (const vfId of vfIds) {
    const panel = panelOfVf(vfId, st.shapes);
    if (panel) st.updateShape(panel.id, { parameters: { ...panel.parameters, panelThickness: t, depth: t } } as any);
  }
}

// ══════════════════════════════════════════════ 2. RAF / DİKME GRUPLARI ══════════════════════════════════════════════
// Grup = şekilli serbest hacim (CavityGrid bölgesi) + n panel + n+1 boşluk; Σgap + n·t = L. Her raf kendi dilimindeki kesiti alır.
// VF sırası: üyelerden önce gelen gövde paneli hacmi sınırlar, sonra geleni üyeler damgalar.

export const GROUP_PANEL_THICKNESS = 18;
const TOL = 0.5;
const MIN_GAP = 0;

export const isInteriorPanel = (p: any): boolean => !!p?.parameters?.panelGroupId;
export const isInteriorVf = (vf: any): boolean => !!vf?.interior;
const groupKindLabel = (k: PanelGroup['kind']) => (k === 'shelf' ? 'Shelf' : 'Divider');
type EntryFace = { axis: 0 | 1 | 2; facing: 1 | -1 };
/** Dizilim ekseni: raf daima Y; dikme oka paralel durur → boşluklar okun yatay diki boyunca (ok X → Z, ok Z → X). */
const groupAxisOf = (k: PanelGroup['kind'], arrow?: EntryFace | null, dir?: Vec3): 0 | 1 | 2 => {
  if (k === 'shelf') return 1;
  if (arrow && arrow.axis !== 1) return arrow.axis === 0 ? 2 : 0;
  if (!dir) return 0;
  const ax = Math.abs(dir[0]), az = Math.abs(dir[2]);
  if (ax < 1e-3 && az < 1e-3) return 0;
  return ax >= az ? 2 : 0;
};

function dominantDir(d: Vec3): EntryFace {
  const a = [Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2])];
  const axis = (a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2) as 0 | 1 | 2;
  return { axis, facing: d[axis] >= 0 ? 1 : -1 };
}

/** Işının gövde kutusuna girdiği yüz; facing tıklanan yüzden İÇERİ (min → +1). Kamera içerideyse null. */
function rayEntryFace(o: Vec3, d: Vec3, b: CavityBox): EntryFace | null {
  const e = rayBoxEntry(o, d, b);
  return e ? { axis: e.axis, facing: e.pos ? 1 : -1 } : null;
}

const r1 = round1;
const cloneBox = (b: CavityBox): CavityBox => ({ min: [...b.min] as Vec3, max: [...b.max] as Vec3 });
export const boxSpan = (b: CavityBox, a: number) => b.max[a] - b.min[a];
const fmtBox = (b: CavityBox) => `${b.min.map(n => n.toFixed(0)).join(',')}..${b.max.map(n => n.toFixed(0)).join(',')}`;
export const boxCenter = (b: { min: Vec3; max: Vec3 }): Vec3 => vmid(b.min, b.max);
const fracInCavity = (body: CavityBox, p: Vec3, clamp = false): Vec3 => [0, 1, 2].map(a => {
  const s = body.max[a] - body.min[a];
  if (s <= 1e-6) return clamp ? 0.5 : 0;
  const f = (p[a] - body.min[a]) / s;
  return clamp ? Math.max(0, Math.min(1, f)) : f;
}) as Vec3;
const pointFromFrac = (body: CavityBox, f: Vec3): Vec3 => [0, 1, 2].map(a => body.min[a] + f[a] * (body.max[a] - body.min[a])) as Vec3;

const toCavityBox = (bb: THREE.Box3): CavityBox => ({ min: [bb.min.x, bb.min.y, bb.min.z], max: [bb.max.x, bb.max.y, bb.max.z] });

export function bodyLocalBox(parent: Shape): CavityBox | null {
  const bb = localBboxOf(parent.geometry);
  return bb ? toCavityBox(bb) : null;
}

/** Canlı yüz kutusu: saklı `faceBox` güncel gövdede aynı yöne bakan, en çok örtüşen düz yüzle eşlenir (ölçü / çıkarma / vertex değişince
 *  kapak yüzle gider). Uygun yüz yoksa saklı kutu kalır. */
const _faceBoxCache = new Map<string, Array<{ box: CavityBox }>>();
export function liveFaceBox(parent: Shape, axis: 0 | 1 | 2, side: 1 | -1, stored: CavityBox): CavityBox {
  const geo = parent.geometry;
  if (!geo) return stored;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  const key = `${geo.uuid}|${pos?.version ?? 0}|${axis}${side}`;
  let faces = _faceBoxCache.get(key);
  if (!faces) {
    faces = [];
    try {
      const { faces: fd, groups } = getFacesAndGroups(geo);
      for (const g of groups) {
        if (g.isCurved) continue;
        const c = g.normal.getComponent(axis) * side;
        if (c < 0.999) continue;
        const box: CavityBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
        for (const fi of g.faceIndices) for (const v of fd[fi].vertices) for (let a = 0; a < 3; a++) {
          const x = v.getComponent(a); if (x < box.min[a]) box.min[a] = x; if (x > box.max[a]) box.max[a] = x;
        }
        faces.push({ box });
      }
    } catch { /* yüz çözülemedi → saklı kutu */ }
    if (_faceBoxCache.size > 64) _faceBoxCache.delete(_faceBoxCache.keys().next().value as string);
    _faceBoxCache.set(key, faces);
  }
  if (!faces.length) return stored;
  const [u, v] = ([0, 1, 2] as const).filter(a => a !== axis);
  const ov = (b: CavityBox, a: number) => Math.max(0, Math.min(b.max[a], stored.max[a]) - Math.max(b.min[a], stored.min[a]));
  const mid = (b: CavityBox, a: number) => (b.min[a] + b.max[a]) / 2;
  // Eşit örtüşmede (kertikli gövde: kolonun önü ile kirişin önü tek L yüz olur, kutusu asıl arka yüzü de kapsar) saklı düzleme yakın yüz kazanır.
  let best = faces[0], bestScore = -Infinity, bestOff = Infinity;
  for (const f of faces) {
    const area = ov(f.box, u) * ov(f.box, v);
    const dist = Math.hypot(mid(f.box, u) - mid(stored, u), mid(f.box, v) - mid(stored, v));
    const score = area > 1e-6 ? area : -dist, off = Math.abs(mid(f.box, axis) - mid(stored, axis));
    if (score > bestScore + 1e-6 || (Math.abs(score - bestScore) <= 1e-6 && off < bestOff - 1e-6)) { bestScore = score; best = f; bestOff = off; }
  }
  return { min: [...best.box.min] as Vec3, max: [...best.box.max] as Vec3 };
}

/** Panel geometrisi gövde çerçevesindedir; yalnız konum farkı eklenir. */
export function panelLocalBox(p: Shape, parent: Shape): CavityBox | null {
  // "Yüzeyin şeklini al" ile komşunun çizim boşluğundan geçmiş panel LEVHASIYLA sınırlar (motorun yazdığı uzantı öncesi kutu).
  // SONRADAN BÜKÜLMÜŞ panel (VF.bend) DÜZ kutusuyla sınırlar (`_bendBase`, motor yazar): komşu bölgeler panel düzken neyse odur, katıları
  // bükülmüş yüze sonra oturtulur (PanelEngine › fitToBentSibling / fitDoorToBent).
  const pp = p.parameters as { _fitBase?: CavityBox; _bendBase?: CavityBox } | undefined, fb = pp?._bendBase ?? pp?._fitBase;
  const bb = fb ? new THREE.Box3(new THREE.Vector3(...fb.min), new THREE.Vector3(...fb.max)) : localBboxOf(p.geometry);
  if (!bb || (p.geometry.getAttribute('position') as THREE.BufferAttribute).count === 0) return null;
  const d = [0, 1, 2].map(i => (p.position?.[i] ?? 0) - (parent.position?.[i] ?? 0));
  return toCavityBox(bb.translate(new THREE.Vector3(d[0], d[1], d[2])));
}

interface CavityGrid {
  body: CavityBox;
  xs: number[]; ys: number[]; zs: number[];
  nx: number; ny: number; nz: number;
  /** 1 = serbest (gövde içinde, panel dışında). */
  free: Uint8Array;
  /** Gövde katısının içi (düzenlenmiş gövdede); ışın örnekleri gövde dışındaki hücre kısmına aday vermesin. */
  inside?: (p: Vec3) => boolean;
  obstacles?: CavityBox[];
  /** Eğik panel yüzleri: kutu değil YARIM-UZAY olarak sınırlar. */
  tiltFaces?: TiltFace[];
  /** Eğri paneller: kutu değil KATI (mesh içi) olarak sınırlar. */
  solids?: SolidObstacle[];
  /** Çizim cepleri (çizimle panelden çıkarılan hacmin parça kutuları): hücreleri DEĞİŞTİRMEZ; adaylara "biçimi izleyen" eş seçenek ekler. */
  pockets?: SketchPocket[];
}
interface SketchPocket { id: string; box: CavityBox }

// Eğri panel ızgarada kutu engeli değil katıdır: hücre ancak tamamı katının içindeyse dolu; açıklık katının gerçek yüzeyini okur.
interface SolidObstacle { id: string; vfId?: string; key: string; bbox: CavityBox; inside: (p: Vec3) => boolean; /** mesh + gövde-yerel öteleme (sınır hücreleri için) */ geo?: THREE.BufferGeometry; d?: Vec3 }
const _solidTests = new WeakMap<THREE.BufferGeometry, (p: Vec3) => boolean>();
function solidObstacleOf(p: Shape, parent: Shape, bbox: CavityBox): SolidObstacle {
  let test = _solidTests.get(p.geometry);
  if (!test) { test = makeInsideMeshTest(p.geometry); _solidTests.set(p.geometry, test); }
  const d = [0, 1, 2].map(i => (p.position?.[i] ?? 0) - (parent.position?.[i] ?? 0));
  const t = test;
  const inside = (q: Vec3) => {
    for (let a = 0; a < 3; a++) if (q[a] < bbox.min[a] || q[a] > bbox.max[a]) return false;
    return t([q[0] - d[0], q[1] - d[1], q[2] - d[2]]);
  };
  return { id: p.id, vfId: (p.parameters as any)?.virtualFaceId, key: `${p.id}:${p.geometry.uuid}:${d.map(x => x.toFixed(1)).join(',')}`, bbox, inside, geo: p.geometry, d: d as Vec3 };
}
const isCurvedBodyPanel = (p: Shape): boolean => { const q = p.parameters as any; return !!q?.curved && !q?._bendBase; };   // sonradan bükülmüş panel düz levha gibi engeldir

// Eğik paneller: ızgarada engel değil, tohuma bakan yüzün yarım-uzayıyla kırpılır. Önce geliyorsa üye uzak yüze, sonraysa yakın yüze.
interface TiltFace {
  id: string; vfId?: string; n: Vec3; d: number; bbox: CavityBox;
  /** Panelin KENDİ düzlemindeki kapsamı (biçimlenmiş gövdenin eğik yüz paneli). Dünya eksenli kutu, normali iki eksene yayılan panelde
   *  (V çentiğin yüzü) tek eksene iner: yarım-uzay panelin hizasındaki HER hücreye uygulanıp çentiğin iki yanındaki hacmi siliyordu. */
  span?: { u: Vec3; v: Vec3; u0: number; u1: number; v0: number; v1: number };
}
interface TiltPlane extends TiltFace { bevel?: boolean }
const planeSpanAxes = (pl: TiltFace): [number, number] => {
  const a = [0, 1, 2].sort((x, y) => Math.abs(pl.n[x]) - Math.abs(pl.n[y]));
  return [a[0], a[1]];
};
const inPlaneRange = (pl: TiltFace, p: Vec3, tol = 2): boolean => {
  if (pl.span) {
    const pu = vdot(pl.span.u, p), pv = vdot(pl.span.v, p);
    return pu >= pl.span.u0 - tol && pu <= pl.span.u1 + tol && pv >= pl.span.v0 - tol && pv <= pl.span.v1 + tol;
  }
  const [a, b] = planeSpanAxes(pl);
  return p[a] >= pl.bbox.min[a] - tol && p[a] <= pl.bbox.max[a] + tol && p[b] >= pl.bbox.min[b] - tol && p[b] <= pl.bbox.max[b] + tol;
};
/** Kapsama dışındaki düzlem uygulanmaz. */
const insideTiltPlanes = (planes: TiltPlane[], p: Vec3): boolean =>
  planes.every(pl => !inPlaneRange(pl, p) || vdot(pl.n, p) >= pl.d - TOL);
/** Herhangi bir köşesi içerideyse hücre bölgeye alınır (merkez testi kamayı kaybeder); fazlası kesit/önizlemede kırpılır. */
const cellInsideTiltPlanes = (planes: TiltPlane[], b: CavityBox): boolean => planes.every(pl => {
  if (!inPlaneRange(pl, boxCenter(b))) return true;
  let best = -Infinity;
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) {
    best = Math.max(best, vdot(pl.n, [x, y, z]) - pl.d);
  }
  return best >= TOL;
});

function tiltedPanelFaces(parent: Shape, panels: Shape[]): TiltFace[] {
  const out: TiltFace[] = [];
  const shaped = isShapedBody(parent);
  for (const p of panels) {
    if (!panelHasRotation(p) || !p.geometry) continue;
    const bbox = panelLocalBox(p, parent);
    if (!bbox) continue;
    const dpos = [0, 1, 2].map(i => (p.position?.[i] ?? 0) - (parent.position?.[i] ?? 0));
    const groups = getFacesAndGroups(p.geometry).groups.slice().sort((a, b) => b.totalArea - a.totalArea).slice(0, 2);
    const steps = ((p.parameters as any)?.transformSteps ?? []) as Array<{ type?: string }>;
    const faceFollowing = shaped && !steps.some(st => st?.type === 'move' || st?.type === 'rotate');
    const pts = faceFollowing ? uniqueMeshPoints(p.geometry) : null;
    for (const gr of groups) {
      const n = gr.normal.clone().normalize();
      const c: Vec3 = [gr.center.x + dpos[0], gr.center.y + dpos[1], gr.center.z + dpos[2]];
      const nn: Vec3 = [n.x, n.y, n.z];
      const face: TiltFace = { id: p.id, vfId: (p.parameters as any)?.virtualFaceId, n: nn, d: vdot(nn, c), bbox };
      if (pts) {
        const { u, v } = planeBasis(n);
        const off = new THREE.Vector3(dpos[0], dpos[1], dpos[2]);
        const ru = projRange(pts, u), rv = projRange(pts, v), ou = off.dot(u), ov = off.dot(v);
        face.span = { u: [u.x, u.y, u.z], v: [v.x, v.y, v.z], u0: ru.min + ou, u1: ru.max + ou, v0: rv.min + ov, v1: rv.max + ov };
      }
      out.push(face);
    }
  }
  return out;
}
/** Düzlem içi dik taban (yalnız kapsam ölçümü için; yönü önemsiz). */
function planeBasis(n: THREE.Vector3): { u: THREE.Vector3; v: THREE.Vector3 } {
  const a = Math.abs(n.x) <= Math.abs(n.y) && Math.abs(n.x) <= Math.abs(n.z) ? new THREE.Vector3(1, 0, 0)
    : Math.abs(n.y) <= Math.abs(n.z) ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  const u = new THREE.Vector3().crossVectors(n, a).normalize();
  return { u, v: new THREE.Vector3().crossVectors(n, u).normalize() };
}

/** Tohuma bakan yüz → panel başına en fazla bir yarım-uzay (n·p ≥ d). */
function orientTiltPlanes(faces: TiltFace[] | undefined, seed: Vec3): TiltPlane[] {
  if (!faces?.length) return [];
  const best = new Map<string, TiltPlane>();
  for (const f of faces) {
    const side = vdot(f.n, seed) - f.d;
    if (side <= 0) continue;
    const cur = best.get(f.id);
    if (!cur || side < vdot(cur.n, seed) - cur.d) best.set(f.id, { ...f });
  }
  return Array.from(best.values());
}

type Pt3 = Vec3;
const boxFaces = (b: CavityBox): Pt3[][] => {
  const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
  return [
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]],
    [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
  ];
};

/** Bölgenin eğik düzlemlerle kırpılmış gerçek dış kutusu; dizilim açıklığı L bunu okur (tık noktasından bağımsız olmalı). */
function clippedRegionBBox(g: CavityGrid, cells: Set<number>, planes: TiltPlane[]): CavityBox {
  return refineRegionExtents(g, cells, planeClippedBBox(g, cells, planes), planes);
}

// Gerçek açıklık: eğri panelin / şekilli gövdenin kestiği hücre "kısmen serbest" ve kutusu taşar → her eksen yönünde gerçek serbest
// en uç nokta aranır.
const _extentCache = new WeakMap<CavityGrid, Map<string, CavityBox>>();
function refineRegionExtents(g: CavityGrid, cells: Set<number>, box: CavityBox, planes: TiltPlane[]): CavityBox {
  if (!cells.size) return box;
  const solids = (g.solids || []).filter(s => [0, 1, 2].every(a => s.bbox.min[a] < box.max[a] - TOL && s.bbox.max[a] > box.min[a] + TOL));
  if (!solids.length && !g.inside) return box;
  let cache = _extentCache.get(g);
  if (!cache) { cache = new Map(); _extentCache.set(g, cache); }
  const key = `${regionKey(cells)}|${planes.map(pl => `${pl.id}:${pl.d.toFixed(1)}`).join(',')}`;
  const hit = cache.get(key);
  if (hit) return cloneBox(hit);
  const free = (p: Vec3): boolean => {
    const c = cellOfPoint(g, p);
    if (c < 0 || !cells.has(c)) return false;
    if (g.inside && !g.inside(p)) return false;
    for (const s of solids) if (s.inside(p)) return false;
    return insideTiltPlanes(planes, p);
  };
  const N = 7, EPS = 0.05, out = cloneBox(box);
  for (let a = 0; a < 3; a++) {
    const [ua, va] = [0, 1, 2].filter(x => x !== a);
    const span = box.max[a] - box.min[a];
    if (span < 2) continue;
    const lat = (x: number) => { const lo = box.min[x], hi = box.max[x], r: number[] = [lo + EPS]; for (let i = 0; i < N; i++) r.push(lo + (hi - lo) * (i + 0.5) / N); r.push(hi - EPS); return r; };
    const us = lat(ua), vs = lat(va);
    for (const dir of [1, -1] as const) {
      const bound = dir > 0 ? box.max[a] : box.min[a];
      const pt = (u: number, v: number, h: number): Vec3 => { const q: Vec3 = [0, 0, 0]; q[a] = h; q[ua] = u; q[va] = v; return q; };
      // Sınırın hemen içinde serbest nokta varsa o yön zaten doğru.
      let reached = false;
      for (const u of us) { for (const v of vs) if (free(pt(u, v, bound - dir * EPS))) { reached = true; break; } if (reached) break; }
      if (reached) continue;
      // Sütunda sınırdan içeri doğru ilk serbest nokta (kaba adım + ikiye bölme); yoksa null.
      const column = (u: number, v: number): number | null => {
        const K = 16; let prev = bound;
        for (let i = 1; i <= K; i++) {
          const h = bound - dir * span * i / K;
          if (free(pt(u, v, h + dir * EPS * (i === K ? -1 : 0)))) {
            let lo = h, hi = prev;                 // lo serbest, hi dolu
            for (let it = 0; it < 12; it++) { const m = (lo + hi) / 2; if (free(pt(u, v, m))) lo = m; else hi = m; }
            return lo;
          }
          prev = h;
        }
        return null;
      };
      const better = (x: number, y: number) => (dir > 0 ? x > y : x < y);
      let best: { u: number; v: number; h: number } | null = null;
      for (const u of us) for (const v of vs) { const h = column(u, v); if (h != null && (!best || better(h, best.h))) best = { u, v, h }; }
      if (!best) continue;
      // En iyi sütunun çevresinde küçülen adımla arama (kemerin tepesi kafes sütununa denk gelmeyebilir).
      let su = (box.max[ua] - box.min[ua]) / N, sv = (box.max[va] - box.min[va]) / N;
      const clampTo = (x: number, ax: number) => Math.min(box.max[ax] - EPS, Math.max(box.min[ax] + EPS, x));
      for (let it = 0; it < 10 && (su > 0.5 || sv > 0.5); it++) {
        let moved = false;
        for (const [du, dv] of [[su, 0], [-su, 0], [0, sv], [0, -sv]]) {
          const u = clampTo(best.u + du, ua), v = clampTo(best.v + dv, va);
          const h = column(u, v);
          if (h != null && better(h, best.h + dir * 1e-3)) { best = { u, v, h }; moved = true; }
        }
        if (!moved) { su /= 2; sv /= 2; }
      }
      if (dir > 0) out.max[a] = Math.min(box.max[a], round1(best.h)); else out.min[a] = Math.max(box.min[a], round1(best.h));
    }
    if (out.max[a] - out.min[a] < 1) { out.min[a] = box.min[a]; out.max[a] = box.max[a]; }
  }
  if (cache.size > 64) cache.delete(cache.keys().next().value as string);
  cache.set(key, cloneBox(out));
  return out;
}

function planeClippedBBox(g: CavityGrid, cells: Set<number>, planes: TiltPlane[]): CavityBox {
  const raw = regionBBox(g, cells);
  if (!planes.length || !cells.size) return raw;
  const out: CavityBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const take = (p: Pt3) => { for (let a = 0; a < 3; a++) { if (p[a] < out.min[a]) out.min[a] = p[a]; if (p[a] > out.max[a]) out.max[a] = p[a]; } };
  for (const c of cells) {
    const b = cellBox(g, c);
    const active = planes.filter(pl => inPlaneRange(pl, boxCenter(b)));
    if (!active.length) { take(b.min); take(b.max); continue; }
    for (const face of boxFaces(b)) {
      let poly = face;
      for (const pl of active) { poly = clipPoly3D(poly, pl.n, pl.d); if (poly.length < 3) break; }
      if (poly.length >= 3) for (const p of poly) take(p);
    }
    for (const pl of active) {
      let poly = planeBoxSection(pl.n, pl.d, b);
      if (!poly) continue;
      for (const other of active) { if (other === pl) continue; poly = clipPoly3D(poly, other.n, other.d); if (poly.length < 3) break; }
      if (poly.length >= 3) for (const p of poly) take(p);
    }
  }
  if (!Number.isFinite(out.min[0]) || !Number.isFinite(out.max[0])) return raw;
  // Ham kutuya kırpılır; eksende 1 mm'den ince kalırsa ham aralık kullanılır.
  for (let a = 0; a < 3; a++) {
    out.min[a] = Math.max(out.min[a], raw.min[a]); out.max[a] = Math.min(out.max[a], raw.max[a]);
    if (out.max[a] - out.min[a] < 1) { out.min[a] = raw.min[a]; out.max[a] = raw.max[a]; }
  }
  return out;
}
function clipPoly3D(poly: Pt3[], n: Vec3, d: number): Pt3[] {
  const out: Pt3[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = vdot(n, a) - d, db = vdot(n, b) - d;
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
  }
  return out;
}
function clipPoly2D(poly: Pt2[], a: number, b: number, c: number): Pt2[] {
  const out: Pt2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const dp = a * p.x + b * p.y - c, dq = a * q.x + b * q.y - c;
    if (dp >= 0) out.push(p);
    if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
  }
  return out;
}
function planeBoxSection(n: Vec3, d: number, b: CavityBox): Pt3[] | null {
  const M = Math.max(boxSpan(b, 0), boxSpan(b, 1), boxSpan(b, 2)) * 4 + 10;
  const c = boxCenter(b);
  const k = vdot(n, c) - d;
  const o: Vec3 = [c[0] - n[0] * k, c[1] - n[1] * k, c[2] - n[2] * k];
  const ax = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u: Vec3 = [n[1] * ax[2] - n[2] * ax[1], n[2] * ax[0] - n[0] * ax[2], n[0] * ax[1] - n[1] * ax[0]];
  const lu = Math.hypot(u[0], u[1], u[2]) || 1; u[0] /= lu; u[1] /= lu; u[2] /= lu;
  const v: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const at = (a: number, bb: number): Vec3 => [o[0] + u[0] * a + v[0] * bb, o[1] + u[1] * a + v[1] * bb, o[2] + u[2] * a + v[2] * bb];
  let poly: Pt3[] = [at(-M, -M), at(M, -M), at(M, M), at(-M, M)];
  for (let a = 0; a < 3; a++) {
    const e: Vec3 = [0, 0, 0]; e[a] = 1;
    poly = clipPoly3D(poly, e, b.min[a]); if (poly.length < 3) return null;
    const e2: Vec3 = [0, 0, 0]; e2[a] = -1;
    poly = clipPoly3D(poly, e2, -b.max[a]); if (poly.length < 3) return null;
  }
  return poly;
}
function polyCentroid(poly: Pt3[]): Vec3 {
  const c: Vec3 = [0, 0, 0];
  for (const p of poly) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
  return [c[0] / poly.length, c[1] / poly.length, c[2] / poly.length];
}

function clipSurfaceByPlanes(g: CavityGrid, cells: Set<number>, surface: number[], planes: TiltPlane[]): number[] {
  if (!planes.length) return surface;
  const out: number[] = [];
  const fan = (poly: Pt3[]) => { for (let i = 1; i < poly.length - 1; i++) out.push(...poly[0], ...poly[i], ...poly[i + 1]); };
  for (let t = 0; t < surface.length; t += 9) {
    const vtx = (i: number): Vec3 => [surface[i], surface[i + 1], surface[i + 2]];
    let poly: Pt3[] = [vtx(t), vtx(t + 3), vtx(t + 6)];
    for (const pl of planes) {
      if (!inPlaneRange(pl, polyCentroid(poly))) continue;
      poly = clipPoly3D(poly, pl.n, pl.d);
      if (poly.length < 3) break;
    }
    if (poly.length >= 3) fan(poly);
  }
  for (const pl of planes) {
    for (const c of cells) {
      const b = cellBox(g, c);
      if (!inPlaneRange(pl, boxCenter(b))) continue;
      let poly = planeBoxSection(pl.n, pl.d, b);
      if (!poly) continue;
      for (const other of planes) {
        if (other === pl || !inPlaneRange(other, polyCentroid(poly))) continue;
        poly = clipPoly3D(poly, other.n, other.d);
        if (poly.length < 3) break;
      }
      if (poly.length >= 3) fan(poly);
    }
  }
  return out;
}

/** Dilim [a0,a1] boyunca: bevel yoksa en kısıtlayıcı doğru (iç içe geçmez), bevel ise en uzak (motor pahlar). */
function clipSectionByPlanes(poly: Pt2[], axis: number, a0: number, a1: number, planes: TiltPlane[]): Pt2[] {
  const [ua, va] = [0, 1, 2].filter(a => a !== axis);
  let out = poly;
  for (const pl of planes) {
    if (a1 < pl.bbox.min[axis] - TOL || a0 > pl.bbox.max[axis] + TOL) continue;
    const nu = pl.n[ua], nv = pl.n[va], ns = pl.n[axis];
    if (Math.abs(nu) < 1e-9 && Math.abs(nv) < 1e-9) continue;
    const r0 = pl.d - ns * a0, r1 = pl.d - ns * a1;
    const rhs = pl.bevel ? Math.min(r0, r1) : Math.max(r0, r1);
    // Eğik panel yalnız BULUNDUĞU yerde sınırlar: düzlemin atacağı kısmın hiçbir köşesi panelin kapsamında değilse düzlem uygulanmaz. Yoksa
    // alçak bir eğik panelin (eğimli arkadaki arka baza) UZATILMIŞ düzlemi üstündeki dikmeyi boydan boya kesiyor, dikme arkaya 60 mm kala bitiyordu.
    const gone = clipPoly2D(out, -nu, -nv, -rhs), mid = (a0 + a1) / 2;
    if (gone.length < 3 || !gone.some(q => { const p: Vec3 = [0, 0, 0]; p[ua] = q.x; p[va] = q.y; p[axis] = mid; return inPlaneRange(pl, p); })) continue;
    out = clipPoly2D(out, nu, nv, rhs);
    if (out.length < 3) return out;
  }
  return out;
}

const cellIndex = (g: CavityGrid, i: number, j: number, k: number) => (k * g.ny + j) * g.nx + i;
const cellIJK = (g: CavityGrid, c: number): [number, number, number] => [c % g.nx, Math.floor(c / g.nx) % g.ny, Math.floor(c / (g.nx * g.ny))];
const axisPlanes = (g: CavityGrid, a: number) => (a === 0 ? g.xs : a === 1 ? g.ys : g.zs);
const cellBox = (g: CavityGrid, c: number): CavityBox => {
  const [i, j, k] = cellIJK(g, c);
  return { min: [g.xs[i], g.ys[j], g.zs[k]], max: [g.xs[i + 1], g.ys[j + 1], g.zs[k + 1]] };
};

function uniqSorted(vals: number[], lo: number, hi: number): number[] {
  const v = vals.filter(x => x > lo + TOL && x < hi - TOL).sort((a, b) => a - b);
  const out: number[] = [lo];
  for (const x of v) if (x - out[out.length - 1] > TOL) out.push(x);
  if (hi - out[out.length - 1] > TOL) out.push(hi); else out[out.length - 1] = hi;
  return out;
}

/** Kapalı mesh içinde mi: ışın paritesi; eğik ışın kenar/köşe dejenerasyonlarını önler. */
export function makeInsideMeshTest(geo: THREE.BufferGeometry): (p: Vec3) => boolean {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const idx = geo.getIndex();
  const n = idx ? idx.count : pos.count;
  const tri = new Float64Array(n * 3);
  for (let t = 0; t < n; t++) {
    const vi = idx ? idx.getX(t) : t;
    tri[t * 3] = pos.getX(vi); tri[t * 3 + 1] = pos.getY(vi); tri[t * 3 + 2] = pos.getZ(vi);
  }
  const d = [0.8931, 0.3117, 0.3243];
  return (p: Vec3) => {
    let hits = 0;
    for (let t = 0; t < n; t += 3) {
      const ax = tri[t * 3], ay = tri[t * 3 + 1], az = tri[t * 3 + 2];
      const e1x = tri[t * 3 + 3] - ax, e1y = tri[t * 3 + 4] - ay, e1z = tri[t * 3 + 5] - az;
      const e2x = tri[t * 3 + 6] - ax, e2y = tri[t * 3 + 7] - ay, e2z = tri[t * 3 + 8] - az;
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det;
      const tx = p[0] - ax, ty = p[1] - ay, tz = p[2] - az;
      const u = (tx * px + ty * py + tz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
      if (v < 0 || u + v > 1) continue;
      const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (tt > 1e-9) hits++;
    }
    return (hits & 1) === 1;
  };
}

const _gridCache = new Map<string, CavityGrid>();
for (const c of [_gridCache]) sceneCaches.add(c);
const boxesKey = (bs: CavityBox[]) => bs.map(b => [...b.min, ...b.max].map(n => Math.round(n * 10)).join(',')).sort().join(';');

/** Hacim adımlarının hedef düzlemleri ızgaraya eklenir ki kesim tam hücre sınırına düşsün. */
interface StepPlane { axis: number; coord: number }
const hasPlane = (g: CavityGrid, pl: StepPlane) => axisPlanes(g, pl.axis).some(v => Math.abs(v - pl.coord) <= TOL);

function buildCavityGrid(
  parent: Shape, obstacles: CavityBox[], splitBoxes: CavityBox[] = [], tiltFaces: TiltFace[] = [], extraPlanes: StepPlane[] = [],
  solids: SolidObstacle[] = [], pockets: SketchPocket[] = [],
): CavityGrid | null {
  const geo = parent.geometry;
  const body = bodyLocalBox(parent);
  if (!geo || !body) return null;
  const tiltKey = tiltFaces.map(f => `${f.id}:${f.n.map(x => x.toFixed(3)).join(',')}:${f.d.toFixed(1)}`).join(';');
  const planesKey = extraPlanes.map(e => `${e.axis}:${e.coord.toFixed(1)}`).join(',');
  const solidKey = solids.map(x => x.key).join(';');
  const key = `${geo.uuid}|${boxesKey(obstacles)}|${boxesKey(splitBoxes)}|${tiltKey}|${planesKey}|${solidKey}|${pockets.map(x => x.id).join(',')}:${boxesKey(pockets.map(x => x.box))}`;
  const hit = _gridCache.get(key);
  if (hit) return hit;

  const { faces, groups } = getFacesAndGroups(geo);
  const px: number[] = [], py: number[] = [], pz: number[] = [];
  let axisFaces = 0;
  // BİÇİMLİ BAĞLAM: çizimle biçimlenmiş gövde (eğri / eğik yüz) ya da eğri panel — hücreler şekli örneklemeyle izler.
  const shaped = solids.length > 0 || isShapedBody(parent);
  for (const g of groups) {
    // Eğri yüzün ORTALAMA normali eksene denk gelebilir (simetrik kemer → +Y): düzlem değildir, ızgara düzlemi / kutu gövde sayımı dışı.
    if (g.isCurved || !isFlatNormal(g.normal)) {
      // Eğri / eğik gövde yüzünün KAPSAMI ızgara düzlemi olur (yüzün gövdeyi boydan boya geçmediği eksenlerde): yayın / eğimin başladığı
      // ve bittiği hiza hücre sınırıdır → hacmin düz kısmı ile eğrinin altı ayrı hücreler; boşluğun (çentiğin) iki yanı tek hücrede birleşmez.
      if (!shaped) continue;
      const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
      for (const fi of g.faceIndices) for (const v of faces[fi].vertices) {
        const q = [v.x, v.y, v.z];
        for (let k = 0; k < 3; k++) { if (q[k] < lo[k]) lo[k] = q[k]; if (q[k] > hi[k]) hi[k] = q[k]; }
      }
      for (let k = 0; k < 3; k++) {
        if (!(hi[k] - lo[k] > 1) || (lo[k] <= body.min[k] + 1 && hi[k] >= body.max[k] - 1)) continue;
        (k === 0 ? px : k === 1 ? py : pz).push(lo[k], hi[k]);
      }
      continue;
    }
    axisFaces++;
    const onX = Math.abs(g.normal.x) > 0.999, onY = Math.abs(g.normal.y) > 0.999;
    (onX ? px : onY ? py : pz).push(onX ? g.center.x : onY ? g.center.y : g.center.z);
  }
  for (const o of [...obstacles, ...splitBoxes]) { px.push(o.min[0], o.max[0]); py.push(o.min[1], o.max[1]); pz.push(o.min[2], o.max[2]); }
  for (const e of extraPlanes) (e.axis === 0 ? px : e.axis === 1 ? py : pz).push(e.coord);
  const xs = uniqSorted(px, body.min[0], body.max[0]);
  const ys = uniqSorted(py, body.min[1], body.max[1]);
  const zs = uniqSorted(pz, body.min[2], body.max[2]);
  const nx = xs.length - 1, ny = ys.length - 1, nz = zs.length - 1;
  const grid: CavityGrid = { body, xs, ys, zs, nx, ny, nz, free: new Uint8Array(nx * ny * nz), obstacles, tiltFaces, ...(solids.length ? { solids } : {}), ...(pockets.length ? { pockets } : {}) };
  // Düz kutu gövdede mesh içi testine gerek yok.
  const inside = groups.length === 6 && axisFaces === 6 ? null : makeInsideMeshTest(geo);
  if (inside) grid.inside = inside;
  // Hücre gövdenin içinde mi: merkez, değilse 8 iç örnek (eğik üstte büyük hücrenin merkezi dışarıda kalabilir). Kısmen içerideki serbest;
  // eğri panel katısı da aynı kuralla.
  // BİÇİMLİ BAĞLAMDA hücrenin HERHANGİ bir yerinde serbest nokta varsa hücre serbesttir (bölge gerçek boşluğu EKSİKSİZ örter; fazlasını
  // açıklık ölçümü, önizleme ve motor gerçek yüzeyle keser). 9 örnek, yayın kestiği büyük hücrenin köşesinde kalan boşluğu kaçırıyordu
  // (içbükey yay: raf yayın 20 mm gerisinde bitiyordu). Yoğun örnekleme (eksen başına kenarın 0,5 mm içi + çeyrekler + orta, 5³; ilk
  // serbestte çıkılır) yalnız SINIR hücrelerinde: gövde / eğri panel yüzeyinin içinden geçtiği hücreler. Yüzeyin geçmediği hücre tek
  // parçadır → merkezi yeter.
  const ptFree = (q: Vec3): boolean => (!inside || inside(q)) && !solids.some(x => x.inside(q));
  const boundary = shaped && (inside || solids.length) ? new Uint8Array(nx * ny * nz) : null;
  if (boundary) {
    const E = 0.01, axes = [xs, ys, zs], cnt = [nx, ny, nz];
    const mark = (g: THREE.BufferGeometry, d: Vec3) => {
      const pos = g.getAttribute('position') as THREE.BufferAttribute, idx = g.getIndex(), n = idx ? idx.count : pos.count;
      const lo: Vec3 = [0, 0, 0], hi: Vec3 = [0, 0, 0], r0 = [0, 0, 0], r1 = [0, 0, 0];
      for (let t = 0; t + 2 < n; t += 3) {
        lo[0] = lo[1] = lo[2] = Infinity; hi[0] = hi[1] = hi[2] = -Infinity;
        for (let v = 0; v < 3; v++) {
          const vi = idx ? idx.getX(t + v) : t + v, q = [pos.getX(vi) + d[0], pos.getY(vi) + d[1], pos.getZ(vi) + d[2]];
          for (let a = 0; a < 3; a++) { if (q[a] < lo[a]) lo[a] = q[a]; if (q[a] > hi[a]) hi[a] = q[a]; }
        }
        // Üçgen kutusunun İÇİNDEN geçtiği hücre aralığı (hücre yüzüne yalnız değen sayılmaz — eksen yüzleri ızgara düzlemindedir).
        let ok = true;
        for (let a = 0; a < 3 && ok; a++) {
          const pl = axes[a]; let i0 = 0, i1 = cnt[a] - 1;
          while (i0 <= i1 && !(pl[i0 + 1] > lo[a] + E)) i0++;
          while (i1 >= i0 && !(pl[i1] < hi[a] - E)) i1--;
          if (i0 > i1) ok = false;
          r0[a] = i0; r1[a] = i1;
        }
        if (!ok) continue;
        for (let k = r0[2]; k <= r1[2]; k++) for (let j = r0[1]; j <= r1[1]; j++) for (let i = r0[0]; i <= r1[0]; i++) boundary[(k * ny + j) * nx + i] = 1;
      }
    };
    if (inside) mark(geo, [0, 0, 0]);
    for (const x of solids) if (x.geo) mark(x.geo, x.d ?? [0, 0, 0]);
  }
  const fracs = (lo: number, hi: number): number[] => {
    const d = hi - lo, e = Math.min(0.5, d / 4);
    return boundary ? [lo + d / 2, lo + d / 4, hi - d / 4, lo + e, hi - e] : [lo + d / 4, hi - d / 4];
  };
  // PANEL KATMANI ARTIĞI: düz panelin ucuna bitişik, onun KALINLIK aralığında kalan sınır hücresi (yan panelin tepesi ile eğimli / eğri
  // gövde yüzü arasındaki üçgen) hacim sayılmaz — yoksa açıklık yan panelin iç yüzünde değil gövde yüzünde biter, dikme ortadan kayardı.
  // Yalnız merkezi dolu olup yoğun örneklemeyle serbest çıkan hücreye sorulur.
  const slabLeftover = (i: number, j: number, k: number): boolean => {
    const lo = [xs[i], ys[j], zs[k]], hi = [xs[i + 1], ys[j + 1], zs[k + 1]];
    for (const o of obstacles) {
      const dim = [0, 1, 2].map(a => o.max[a] - o.min[a]), a = dim.indexOf(Math.min(...dim));
      if (dim[a] > 60 || lo[a] < o.min[a] - TOL || hi[a] > o.max[a] + TOL) continue;
      const [b, c] = [0, 1, 2].filter(x => x !== a);
      for (const [u, v] of [[b, c], [c, b]]) {
        const abuts = Math.abs(lo[u] - o.max[u]) <= TOL || Math.abs(hi[u] - o.min[u]) <= TOL;
        if (abuts && Math.min(hi[v], o.max[v]) - Math.max(lo[v], o.min[v]) > TOL) return true;
      }
    }
    return false;
  };
  const cellInBody = (i: number, j: number, k: number, c: Vec3): boolean => {
    if (!inside && !solids.length) return true;
    if (ptFree(c)) return true;
    if (boundary && (!boundary[(k * ny + j) * nx + i] || slabLeftover(i, j, k))) return false;
    for (const x of fracs(xs[i], xs[i + 1])) for (const y of fracs(ys[j], ys[j + 1])) for (const z of fracs(zs[k], zs[k + 1])) if (ptFree([x, y, z])) return true;
    return false;
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c: Vec3 = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, (zs[k] + zs[k + 1]) / 2];
    if (obstacles.some(o => strictlyInside(c, o))) continue;
    if (!cellInBody(i, j, k, c)) continue;
    grid.free[cellIndex(grid, i, j, k)] = 1;
  }
  if (_gridCache.size > 12) _gridCache.delete(_gridCache.keys().next().value as string);
  _gridCache.set(key, grid);
  return grid;
}

function planeIndex(planes: number[], v: number): number {
  if (v < planes[0] - TOL || v > planes[planes.length - 1] + TOL) return -1;
  let lo = 0, hi = planes.length - 2;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (planes[m] <= v) lo = m; else hi = m - 1; }
  return lo;
}

function cellOfPoint(g: CavityGrid, p: Vec3): number {
  const i = planeIndex(g.xs, p[0]), j = planeIndex(g.ys, p[1]), k = planeIndex(g.zs, p[2]);
  if (i < 0 || j < 0 || k < 0) return -1;
  return cellIndex(g, i, j, k);
}

function nearestFreeCell(g: CavityGrid, p: Vec3): number {
  let best = -1, bestD = Infinity;
  for (let c = 0; c < g.free.length; c++) {
    if (!g.free[c]) continue;
    const b = cellBox(g, c);
    let d = 0;
    for (let a = 0; a < 3; a++) { const q = Math.max(b.min[a] - p[a], 0, p[a] - b.max[a]); d += q * q; }
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

function floodRegion(g: CavityGrid, seed: number, allow?: (c: number) => boolean): Set<number> {
  const out = new Set<number>();
  if (seed < 0 || !g.free[seed] || (allow && !allow(seed))) return out;
  const stack = [seed]; out.add(seed);
  while (stack.length) {
    const c = stack.pop()!;
    const [i, j, k] = cellIJK(g, c);
    const nb: Array<[number, number, number]> = [[i - 1, j, k], [i + 1, j, k], [i, j - 1, k], [i, j + 1, k], [i, j, k - 1], [i, j, k + 1]];
    for (const [a, b, d] of nb) {
      if (a < 0 || b < 0 || d < 0 || a >= g.nx || b >= g.ny || d >= g.nz) continue;
      const n = cellIndex(g, a, b, d);
      if (!g.free[n] || out.has(n) || (allow && !allow(n))) continue;
      out.add(n); stack.push(n);
    }
  }
  return out;
}

function regionBBox(g: CavityGrid, cells: Set<number>): CavityBox {
  const b: CavityBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const c of cells) {
    const cb = cellBox(g, c);
    for (let a = 0; a < 3; a++) { if (cb.min[a] < b.min[a]) b.min[a] = cb.min[a]; if (cb.max[a] > b.max[a]) b.max[a] = cb.max[a]; }
  }
  return b;
}

function regionBoxes(g: CavityGrid, cells: Set<number>): CavityBox[] {
  const out: CavityBox[] = [];
  for (let k = 0; k < g.nz; k++) for (let j = 0; j < g.ny; j++) {
    let run: CavityBox | null = null;
    for (let i = 0; i <= g.nx; i++) {
      const inR = i < g.nx && cells.has(cellIndex(g, i, j, k));
      if (inR) {
        if (!run) run = { min: [g.xs[i], g.ys[j], g.zs[k]], max: [g.xs[i + 1], g.ys[j + 1], g.zs[k + 1]] };
        else run.max[0] = g.xs[i + 1];
      } else if (run) { out.push(run); run = null; }
    }
  }
  return out;
}

const regionKey = (cells: Set<number>) => Array.from(cells).sort((a, b) => a - b).join(',');

function regionSurface(g: CavityGrid, cells: Set<number>): number[] {
  const pos: number[] = [];
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); };
  for (const c of cells) {
    const [i, j, k] = cellIJK(g, c);
    const b = cellBox(g, c);
    const has = (a: number, bb: number, d: number) => a >= 0 && bb >= 0 && d >= 0 && a < g.nx && bb < g.ny && d < g.nz && cells.has(cellIndex(g, a, bb, d));
    const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
    if (!has(i - 1, j, k)) quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    if (!has(i + 1, j, k)) quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
    if (!has(i, j - 1, k)) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    if (!has(i, j + 1, k)) quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
    if (!has(i, j, k - 1)) quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
    if (!has(i, j, k + 1)) quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
  }
  return pos;
}

/** Maske sınır döngüleri (dolu bölge SOLDA); sıkışma noktalarında sağa dönülür → döngüler kesişmez. */
export function traceMaskLoops(us: number[], vs: number[], filled: (i: number, k: number) => boolean): Pt2[][] {
  const nu = us.length - 1, nv = vs.length - 1;
  const f = (i: number, k: number) => i >= 0 && k >= 0 && i < nu && k < nv && filled(i, k);
  type E = { a: [number, number]; b: [number, number]; used: boolean };
  const edges: E[] = [];
  const byStart = new Map<string, E[]>();
  const add = (a: [number, number], b: [number, number]) => {
    const e: E = { a, b, used: false }; edges.push(e);
    const key = `${a[0]},${a[1]}`; if (!byStart.has(key)) byStart.set(key, []); byStart.get(key)!.push(e);
  };
  for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) {
    if (!f(i, k)) continue;
    if (!f(i, k - 1)) add([i, k], [i + 1, k]);
    if (!f(i + 1, k)) add([i + 1, k], [i + 1, k + 1]);
    if (!f(i, k + 1)) add([i + 1, k + 1], [i, k + 1]);
    if (!f(i - 1, k)) add([i, k + 1], [i, k]);
  }
  const loops: Pt2[][] = [];
  for (const start of edges) {
    if (start.used) continue;
    const loop: [number, number][] = [];
    let cur = start;
    let guard = 0;
    while (!cur.used && guard++ < edges.length + 2) {
      cur.used = true;
      loop.push(cur.a);
      const cands = (byStart.get(`${cur.b[0]},${cur.b[1]}`) || []).filter(e => !e.used);
      if (!cands.length) break;
      let next = cands[0];
      if (cands.length > 1) {
        const din = [cur.b[0] - cur.a[0], cur.b[1] - cur.a[1]];
        let best = Infinity;
        for (const e of cands) {
          const dout = [e.b[0] - e.a[0], e.b[1] - e.a[1]];
          const cross = din[0] * dout[1] - din[1] * dout[0];
          if (cross < best) { best = cross; next = e; }
        }
      }
      cur = next;
    }
    if (loop.length < 4) continue;
    const pts: Pt2[] = [];
    for (let n = 0; n < loop.length; n++) {
      const p = loop[(n - 1 + loop.length) % loop.length], q = loop[n], r = loop[(n + 1) % loop.length];
      const col = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
      if (Math.abs(col) < 1e-9) continue;
      pts.push({ x: us[q[0]], y: vs[q[1]] });
    }
    if (pts.length >= 3) loops.push(pts);
  }
  return loops;
}


/** Dilimi kesen TÜM katmanlarda bölgede olan (u,v) hücrelerinin dış sınırı; çok parçada tohumu içeren, yoksa en büyük. */
function sectionPolygon(g: CavityGrid, cells: Set<number>, axis: number, a0: number, a1: number, seed?: Vec3): Pt2[] | null {
  const [ua, va] = [0, 1, 2].filter(a => a !== axis);
  const planes = axisPlanes(g, axis);
  const layers: number[] = [];
  for (let j = 0; j < planes.length - 1; j++) if (planes[j] < a1 - TOL && planes[j + 1] > a0 + TOL) layers.push(j);
  if (!layers.length) return null;
  const us = axisPlanes(g, ua), vs = axisPlanes(g, va);
  const idx = (iu: number, iv: number, j: number) => {
    const ijk = [0, 0, 0]; ijk[ua] = iu; ijk[va] = iv; ijk[axis] = j;
    return cellIndex(g, ijk[0], ijk[1], ijk[2]);
  };
  const filled = (iu: number, iv: number) => layers.every(j => cells.has(idx(iu, iv, j)));
  const loops = traceMaskLoops(us, vs, filled).filter(l => polyArea(l) > 1);
  if (!loops.length) return null;
  if (seed) {
    const sp = { x: seed[ua], y: seed[va] };
    const hit = loops.find(l => pointInPoly(sp, l));
    if (hit) return hit;
  }
  return loops.reduce((b, l) => (polyArea(l) > polyArea(b) ? l : b));
}

function rayBoxInterval(o: Vec3, d: Vec3, b: CavityBox): [number, number] | null {
  let t0 = -Infinity, t1 = Infinity;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < b.min[a] || o[a] > b.max[a]) return null;
      continue;
    }
    let ta = (b.min[a] - o[a]) / d[a], tb = (b.max[a] - o[a]) / d[a];
    if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

/** Tık yönü: ışının dizilim bileşeninin işareti; ışın eksene dikse tıklanan yarıdan içeri. Ekseni asla değiştirmez. */
function facingOf(axis: number, dirAxis: number, at: Vec3, bbox: CavityBox): 1 | -1 {
  if (Math.abs(dirAxis) > 1e-3) return dirAxis > 0 ? 1 : -1;
  return at[axis] <= (bbox.min[axis] + bbox.max[axis]) / 2 ? 1 : -1;
}
type RayCtx = { axis: 0 | 1 | 2; dirAxis: number; at: Vec3; arrow: EntryFace };

function pickFromRegion(
  g: CavityGrid, cells: Set<number>, seed: Vec3, shape: CavityPick['shape'] = 'shaped', planes: TiltPlane[] = [], ray?: RayCtx,
): CavityPick {
  const bbox = clippedRegionBBox(g, cells, planes);
  const axis = ray?.axis ?? 0;
  const at: Vec3 = ray ? [...ray.at] as Vec3 : [...seed] as Vec3;
  const facing = ray ? facingOf(axis, ray.dirAxis, at, bbox) : 1;
  const arrow: EntryFace = ray ? { ...ray.arrow } : { axis, facing };
  const surface = clipSurfaceByPlanes(g, cells, regionSurface(g, cells), planes);
  // Açıklık inceltildiyse (kemerin altı) kaba yüzey de o kutuya kıstırılır; gerçek şekli önizleme sonradan çizer (Scene.useRefinedSoup).
  if (g.solids?.length || g.inside) for (let i = 0; i < surface.length; i++) surface[i] = Math.min(bbox.max[i % 3], Math.max(bbox.min[i % 3], surface[i]));
  return { key: `${shape}:${regionKey(cells)}`, bbox, boxes: regionBoxes(g, cells), surface, seed, shape, axis, facing, at, arrow };
}

/** Tohum hücresini içeren, hiçbir yönde büyütülemeyen kutular (3B toplam tablosuyla O(1) doluluk); hacme göre azalan. */
function maximalBoxesContaining(g: CavityGrid, cells: Set<number>, seedCell: number): Array<{ cells: Set<number>; bbox: CavityBox; volume: number }> {
  const { nx, ny, nz } = g;
  const [si, sj, sk] = cellIJK(g, seedCell);
  const X = nx + 1, Y = ny + 1, Z = nz + 1;
  const S = new Int32Array(X * Y * Z);
  const at = (i: number, j: number, k: number) => S[(i * Y + j) * Z + k];
  for (let i = 1; i <= nx; i++) for (let j = 1; j <= ny; j++) for (let k = 1; k <= nz; k++) {
    const v = cells.has(cellIndex(g, i - 1, j - 1, k - 1)) ? 1 : 0;
    S[(i * Y + j) * Z + k] = v + at(i - 1, j, k) + at(i, j - 1, k) + at(i, j, k - 1)
      - at(i - 1, j - 1, k) - at(i - 1, j, k - 1) - at(i, j - 1, k - 1) + at(i - 1, j - 1, k - 1);
  }
  const count = (i0: number, i1: number, j0: number, j1: number, k0: number, k1: number) =>
    at(i1 + 1, j1 + 1, k1 + 1) - at(i0, j1 + 1, k1 + 1) - at(i1 + 1, j0, k1 + 1) - at(i1 + 1, j1 + 1, k0)
    + at(i0, j0, k1 + 1) + at(i0, j1 + 1, k0) + at(i1 + 1, j0, k0) - at(i0, j0, k0);
  const full = (i0: number, i1: number, j0: number, j1: number, k0: number, k1: number) =>
    count(i0, i1, j0, j1, k0, k1) === (i1 - i0 + 1) * (j1 - j0 + 1) * (k1 - k0 + 1);
  const out: Array<{ cells: Set<number>; bbox: CavityBox; volume: number }> = [];
  const seen = new Set<string>();
  let budget = 3_000_000;
  for (let i0 = si; i0 >= 0; i0--) for (let i1 = si; i1 < nx; i1++) {
    if (!full(i0, i1, sj, sj, sk, sk)) break;
    for (let j0 = sj; j0 >= 0; j0--) for (let j1 = sj; j1 < ny; j1++) {
      if (!full(i0, i1, j0, j1, sk, sk)) break;
      for (let k0 = sk; k0 >= 0; k0--) for (let k1 = sk; k1 < nz; k1++) {
        if (--budget < 0) break;
        if (!full(i0, i1, j0, j1, k0, k1)) break;
        if (i0 > 0 && full(i0 - 1, i1, j0, j1, k0, k1)) continue;
        if (i1 < nx - 1 && full(i0, i1 + 1, j0, j1, k0, k1)) continue;
        if (j0 > 0 && full(i0, i1, j0 - 1, j1, k0, k1)) continue;
        if (j1 < ny - 1 && full(i0, i1, j0, j1 + 1, k0, k1)) continue;
        if (k0 > 0 && full(i0, i1, j0, j1, k0 - 1, k1)) continue;
        if (k1 < nz - 1 && full(i0, i1, j0, j1, k0, k1 + 1)) continue;
        const key = `${i0},${i1},${j0},${j1},${k0},${k1}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const sub = new Set<number>();
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) sub.add(cellIndex(g, i, j, k));
        const bbox: CavityBox = { min: [g.xs[i0], g.ys[j0], g.zs[k0]], max: [g.xs[i1 + 1], g.ys[j1 + 1], g.zs[k1 + 1]] };
        out.push({ cells: sub, bbox, volume: boxSpan(bbox, 0) * boxSpan(bbox, 1) * boxSpan(bbox, 2) });
      }
    }
  }
  out.sort((a, b) => b.volume - a.volume);
  return out;
}

type BoxAlt = { cells: Set<number>; bbox: CavityBox; volume: number; derived?: boolean };

/** Panel-derinliği alternatifleri: maksimal olmadıkları için maximalBoxesContaining vermez; sınırlar engel düzlemi → hücrelerle örtüşür. */
function panelBoundedBoxes(g: CavityGrid, B: BoxAlt): BoxAlt[] {
  const obs = g.obstacles || [];
  const out: BoxAlt[] = [];
  const seen = new Set<string>([fmtBox(B.bbox)]);
  for (const O of obs) {
    for (let a = 0; a < 3; a++) {
      const touches = Math.abs(O.max[a] - B.bbox.min[a]) < TOL || Math.abs(O.min[a] - B.bbox.max[a]) < TOL;
      if (!touches) continue;
      const others = [0, 1, 2].filter(x => x !== a);
      if (!others.every(b => Math.min(O.max[b], B.bbox.max[b]) - Math.max(O.min[b], B.bbox.min[b]) > TOL)) continue;
      const clipSets: number[][] = [[others[0]], [others[1]], others];
      for (const axes of clipSets) {
        const bb: CavityBox = { min: [...B.bbox.min] as Vec3, max: [...B.bbox.max] as Vec3 };
        let changed = false;
        for (const b of axes) {
          const lo = Math.max(B.bbox.min[b], O.min[b]), hi = Math.min(B.bbox.max[b], O.max[b]);
          if (lo > bb.min[b] + TOL || hi < bb.max[b] - TOL) changed = true;
          bb.min[b] = lo; bb.max[b] = hi;
        }
        if (!changed) continue;
        const k = fmtBox(bb);
        if (seen.has(k)) continue;
        seen.add(k);
        const cells = new Set<number>();
        for (const c of B.cells) {
          const cb = cellBox(g, c);
          if ([0, 1, 2].every(x => cb.min[x] >= bb.min[x] - TOL && cb.max[x] <= bb.max[x] + TOL)) cells.add(c);
        }
        if (!cells.size) continue;
        out.push({ cells, bbox: regionBBox(g, cells), volume: boxSpan(bb, 0) * boxSpan(bb, 1) * boxSpan(bb, 2), derived: true });
      }
    }
  }
  return out;
}

/** Düz alternatifler; seçim ailesi ve düz-mod resize çözümü AYNI listeyi kullanmalı. */
const spansAtLeast = (b: CavityBox, minSpan: number) => boxSpan(b, 0) >= minSpan && boxSpan(b, 1) >= minSpan && boxSpan(b, 2) >= minSpan;
function boxAlternatives(g: CavityGrid, cells: Set<number>, seedCells: number[], minSpan = 0): BoxAlt[] {
  const okSpan = (b: CavityBox) => spansAtLeast(b, minSpan);
  const seen = new Set<string>();
  const out: BoxAlt[] = [];
  const push = (b: BoxAlt) => { const k = fmtBox(b.bbox); if (seen.has(k) || !okSpan(b.bbox)) return; seen.add(k); out.push(b); };
  const maximal: BoxAlt[] = [];
  for (const sc of seedCells) for (const b of maximalBoxesContaining(g, cells, sc)) {
    if (!seen.has(fmtBox(b.bbox)) && okSpan(b.bbox)) maximal.push(b);
    push(b);
  }
  for (const b of maximal) for (const d of panelBoundedBoxes(g, b)) push(d);
  out.sort((a, b) => b.volume - a.volume);
  return out;
}

/** Aday ailesi: şekilli bölge (tek kutu değilse) → düz kutular, büyükten küçüğe. */
function candidateFamily(
  g: CavityGrid, cells: Set<number>, rayCells: number[], seed: Vec3, minSpan: number, planes: TiltPlane[] = [], ray?: RayCtx,
): CavityPick[] {
  const out: CavityPick[] = [];
  const boxes = boxAlternatives(g, cells, rayCells, minSpan);
  const regionIsBox = boxes.some(b => !b.derived && b.cells.size === cells.size);
  const shaped = pickFromRegion(g, cells, seed, 'shaped', planes, ray);
  if (!regionIsBox && spansAtLeast(shaped.bbox, minSpan)) out.push(shaped);
  // Biçimli bağlamda açıklık gerçek yüzeyden okunur: hücreleri farklı ama açıklığı aynı adaylar (yayın kestiği hücrenin ince artığı)
  // kullanıcıya aynı hacimdir → tıklama döngüsünde bir kez sunulur.
  const fine = !!(g.solids?.length || g.inside);
  const same = (a: CavityBox, b: CavityBox) => [0, 1, 2].every(k => Math.abs(a.min[k] - b.min[k]) <= 0.5 && Math.abs(a.max[k] - b.max[k]) <= 0.5);
  for (const b of boxes) {
    const pick = pickFromRegion(g, b.cells, seed, 'box', planes, ray);
    if (fine && out.some(o => same(o.bbox, pick.bbox))) continue;
    out.push(pick);
  }
  // BİÇİMİ İZLEYEN EŞ SEÇENEK: hacme değen çizim cebi varsa (komşu panelde çizimle açılmış boşluk) her adayın hemen ardından aynı hacmin
  // "üyeler o boşluğa uzar" hâli sunulur. Hacim / açıklık aynıdır (dizilim değişmez); fark üyelerin kenarındadır (VF.fitFaceShape).
  if (!g.pockets?.length) return out;
  return out.flatMap(pick => { const fit = pocketsTouching(g.pockets!, pick); return fit ? [pick, { ...pick, key: `${pick.key}+fit`, fit }] : [pick]; });
}
/** Adayın kutularına değen ya da giren cepler (kardeş döndürülmüşse cebin kutusu hacme girer); cep, hacme en az girdiği eksen dışında kutunun
 *  kapsamına kırpılır (komşu gözün üstü katılmaz). */
function pocketsTouching(pockets: SketchPocket[], pick: CavityPick): CavityPick['fit'] | null {
  const ids = new Set<string>(), boxes: CavityBox[] = [], seen = new Set<string>();
  for (const pk of pockets) for (const b of pick.boxes) {
    const ov = [0, 1, 2].map(a => Math.min(pk.box.max[a], b.max[a]) - Math.max(pk.box.min[a], b.min[a]));
    if (ov.some(x => x < -1)) continue;
    const through = ov.indexOf(Math.min(...ov)), c = cloneBox(pk.box);
    let ok = true;
    for (const o of [0, 1, 2]) if (o !== through) { c.min[o] = Math.max(c.min[o], b.min[o]); c.max[o] = Math.min(c.max[o], b.max[o]); if (c.max[o] - c.min[o] < 1) ok = false; }
    if (!ok) continue;
    const k = fmtBox(c);
    if (!seen.has(k)) { seen.add(k); boxes.push(c); }
    ids.add(pk.id);
  }
  return boxes.length ? { ids: [...ids], boxes } : null;
}

/** Işın boyunca bölgeler (derinlik sırasıyla) × aday ailesi; sol tık bu listede döner. */
export function rayCavityCandidates(originLocal: Vec3, dirLocal: Vec3, g: CavityGrid, minSpan: number, kind: PanelGroup['kind'] = 'divider'): CavityPick[] {
  // Ok = tıklanan gövde yüzünden içeri (kameradan bağımsız). Sayım tarafı: ok dizilim eksenindeyse oktan, değilse tıklanan yarıdan.
  let arrow = rayEntryFace(originLocal, dirLocal, g.body) ?? dominantDir(dirLocal);
  // Üst/alt yüzden tık: ok sabit önden arkaya (gövde-yerel ön = +Z → Z−).
  if (arrow.axis === 1) arrow = { axis: 2, facing: -1 };
  const axis = groupAxisOf(kind, arrow, dirLocal);
  const dirAxis = arrow.axis === axis ? arrow.facing : 0;
  const bodyIv = rayBoxInterval(originLocal, dirLocal, g.body);
  if (!bodyIv) return [];
  const t0 = Math.max(bodyIv[0], 0), t1 = bodyIv[1];
  if (t1 <= t0) return [];
  const ts: number[] = [t0, t1];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(dirLocal[a]) < 1e-9) continue;
    for (const p of axisPlanes(g, a)) { const t = (p - originLocal[a]) / dirLocal[a]; if (t > t0 && t < t1) ts.push(t); }
  }
  ts.sort((a, b) => a - b);
  const regions: Array<{ key: string; cells: Set<number>; rayCells: number[]; seed: Vec3; planes: TiltPlane[] }> = [];
  const byKey = new Map<string, number>();
  for (let n = 0; n < ts.length - 1; n++) {
    if (ts[n + 1] - ts[n] < 1e-6) continue;
    const tm = (ts[n] + ts[n + 1]) / 2;
    const p: Vec3 = [originLocal[0] + dirLocal[0] * tm, originLocal[1] + dirLocal[1] * tm, originLocal[2] + dirLocal[2] * tm];
    const c = cellOfPoint(g, p);
    if (c < 0 || !g.free[c]) continue;
    // Gövdenin dışından geçen örnek (eğik üstün üstü, çentik boşluğu) aday açmaz — hücre merkezi içeride olsa da.
    if (g.inside && !g.inside(p)) continue;
    if (g.solids?.some(x => x.inside(p))) continue;
    const planes = orientTiltPlanes(g.tiltFaces, p);
    if (!insideTiltPlanes(planes, p)) continue;
    let ri = -1;
    for (let r = 0; r < regions.length; r++) if (regions[r].cells.has(c) && insideTiltPlanes(regions[r].planes, p)) { ri = r; break; }
    if (ri < 0) {
      const cells = floodRegion(g, c, planes.length ? (cc => cellInsideTiltPlanes(planes, cellBox(g, cc))) : undefined);
      if (!cells.size) continue;
      const key = regionKey(cells) + '|' + planes.map(pl => `${pl.id}:${pl.d.toFixed(0)}`).join(',');
      if (byKey.has(key)) ri = byKey.get(key)!;
      else { byKey.set(key, regions.length); regions.push({ key, cells, rayCells: [], seed: p, planes }); ri = regions.length - 1; }
    }
    if (!regions[ri].rayCells.includes(c)) regions[ri].rayCells.push(c);
  }
  const out: CavityPick[] = [];
  for (const r of regions) out.push(...candidateFamily(g, r.cells, r.rayCells, r.seed, minSpan, r.planes, { axis, dirAxis, at: r.seed, arrow }));
  return out;
}

/** Üye başına kalınlık (eksik/kısa dizi grup kalınlığıyla dolar); boşluklar Σkalınlık düşülerek dağıtılır. */
export function memberThicknessesOf(group: Pick<PanelGroup, 'count' | 'thickness' | 'memberThicknesses'>, count = group.count): number[] {
  const src = Array.isArray(group.memberThicknesses) ? group.memberThicknesses : [];
  return Array.from({ length: Math.max(0, count) }, (_, i) => (src[i] > 0 ? src[i] : group.thickness));
}
const sumT = (ts: number[]) => ts.reduce((s, t) => s + t, 0);

function equalGaps(L: number, count: number, ts: number[]): GapSpec[] {
  const n = Math.max(0, count);
  const g = Math.max(MIN_GAP, (L - sumT(ts)) / (n + 1));
  return Array.from({ length: n + 1 }, () => ({ value: r1(g), locked: false }));
}

/** Kalınlık değişince: kilitli/girilmiş sabit, fark girilmemişlere EŞİT; yoksa rescaleGaps. */
export function redistributeForThickness(gaps: GapSpec[], L: number, count: number, ts: number[]): GapSpec[] {
  if (!Array.isArray(gaps) || gaps.length !== count + 1) return equalGaps(L, count, ts);
  const out = gaps.map(g => ({ ...g }));
  const avail = L - sumT(ts);
  const fresh = out.filter(g => !g.locked && !g.edited);
  if (fresh.length > 0) {
    const fixedSum = out.filter(g => g.locked || g.edited).reduce((s, g) => s + g.value, 0);
    let free = avail - fixedSum;
    if (free < 0) free = 0;   // kilitli/girilmiş boşluklar açıklığa sığmıyor
    for (const g of fresh) g.value = r1(Math.max(MIN_GAP, free / fresh.length));
    return out;
  }
  return rescaleGaps(out, L, count, ts);
}

/** Hacim değişince: kilitliler sabit (sığmazsa oransal küçülür), kalan kilitsizlere oranla; hepsi kilitliyse artık son boşluğa. */
export function rescaleGaps(gaps: GapSpec[], L: number, count: number, ts: number[]): GapSpec[] {
  if (!Array.isArray(gaps) || gaps.length !== count + 1) return equalGaps(L, count, ts);
  const avail = L - sumT(ts);
  const out = gaps.map(g => ({ ...g }));
  const lockedSum = out.filter(g => g.locked).reduce((s, g) => s + g.value, 0);
  let free = avail - lockedSum;
  if (free < -1e-6) {
    // Kilitliler açıklığa sığmıyor: oransal küçültülür.
    const k = lockedSum > 0 ? Math.max(0, avail) / lockedSum : 0;
    for (const g of out) if (g.locked) g.value = r1(g.value * k);
    free = 0;
  }
  const unlocked = out.filter(g => !g.locked);
  if (unlocked.length === 0) {
    const last = out[out.length - 1];
    if (Math.abs(free) > 0.05) last.value = r1(last.value + free);   // tüm boşluklar kilitli: artık son boşluğa
    return out;
  }
  const uSum = unlocked.reduce((s, g) => s + g.value, 0);
  if (uSum > 1e-6) for (const g of unlocked) g.value = r1(g.value * free / uSum);
  else for (const g of unlocked) g.value = r1(free / unlocked.length);
  const total = out.reduce((s, g) => s + g.value, 0);
  const resid = avail - total;
  if (Math.abs(resid) > 0.05) {
    // Artık son AÇIK ölçüye (pinli değer kıpırdamasın), yoksa son kilitsize.
    const tgt = [...unlocked].reverse().find(g => !g.edited) ?? unlocked[unlocked.length - 1];
    tgt.value = r1(tgt.value + resid);
  }
  return out;
}

/** Ölçü modu: 'open' oranla, 'hold' alanla ölçeklenir, 'locked' sabit. n ölçüde en fazla n−1 kilitli (passiveGapIndex). */
type GapMode = 'open' | 'hold' | 'locked';
export const gapMode = (g: GapSpec | undefined): GapMode => (g?.locked ? 'locked' : g?.edited ? 'hold' : 'open');
const nextGapMode = (m: GapMode): GapMode => (m === 'open' ? 'hold' : m === 'hold' ? 'locked' : 'open');
/** Pasif ölçü: ≥2 ölçüde tek açık kalan (yoksa tek kilitsiz) farkı toplar; girilemez/pinlenemez/kilitlenemez. Yoksa −1. */
export function passiveGapIndex(gaps: ReadonlyArray<GapSpec | undefined>, count = gaps.length): number {
  if (count < 2) return -1;
  const sole = (pred: (g: GapSpec | undefined) => boolean): number => {
    let idx = -1;
    for (let i = 0; i < count; i++) {
      if (!pred(gaps[i])) continue;
      if (idx >= 0) return -2;
      idx = i;
    }
    return idx;
  };
  const open = sole(g => gapMode(g) === 'open');
  if (open >= 0) return open;
  if (open === -2) return -1;
  const unlocked = sole(g => !g?.locked);
  return unlocked >= 0 ? unlocked : -1;
}
/** Pasif ölçü pinlenemez/kilitlenemez (null = değişiklik yok; pasif kilitliyse → açık). */
export function cycleGapMode(gaps: GapSpec[], k: number, count = gaps.length): GapSpec[] | null {
  if (k < 0 || k >= gaps.length) return null;
  const cur = gapMode(gaps[k]);
  let next = nextGapMode(cur);
  if (next !== 'open' && passiveGapIndex(gaps, count) === k) {
    if (cur === 'open') return null;
    next = 'open';
  }
  return gaps.map((g, i) => (i === k ? { ...g, locked: next === 'locked', edited: next === 'hold' } : g));
}
/** Ölçü girişi: fark açık ölçülere oranla (yoksa pinlilere); `base` = düzenleme başındaki dizi. `force` (derz bağı) kilitleri yok sayar. */
export function applyGapEditProportional(gaps: GapSpec[], k: number, value: number, L: number, count: number, ts: number[],
  opts: { base?: GapSpec[]; min?: number; force?: boolean } = {}): GapSpec[] {
  const n = count + 1, MIN = opts.min ?? MIN_GAP;
  const cur = gaps.length === n ? gaps : equalGaps(L, count, ts);
  const out = (opts.base && opts.base.length === n
    ? rescaleGaps(opts.base.map((b, i) => ({ ...b, locked: !!cur[i].locked, edited: !!cur[i].edited })), L, count, ts)
    : cur).map(g => ({ ...g }));
  if (k < 0 || k >= n) return out;
  if (!opts.force && passiveGapIndex(out, n) === k) return out;
  const avail = L - sumT(ts);
  const others = out.map((_, i) => i).filter(i => i !== k);
  const unlocked = others.filter(i => !out[i].locked);
  if (!unlocked.length) {
    if (!opts.force) return out;
    const lockedSum = others.reduce((a, i) => a + out[i].value, 0);
    out[k] = { ...out[k], value: r1(Math.max(MIN, avail - lockedSum)), edited: true };
    return out;
  }
  const open = unlocked.filter(i => gapMode(out[i]) === 'open');
  const soft = open.length ? open : unlocked;
  const fixedSum = others.filter(i => !soft.includes(i)).reduce((a, i) => a + out[i].value, 0);
  const maxV = avail - fixedSum - soft.length * MIN;
  const v = r1(Math.max(MIN, Math.min(value, maxV)));
  out[k] = { ...out[k], value: v, edited: true };
  let pool = soft.slice(), budget = Math.max(0, avail - fixedSum - v);
  const w = new Map(soft.map(i => [i, Math.max(0, out[i].value)] as [number, number]));
  for (let guard = 0; guard <= soft.length && pool.length; guard++) {
    const wSum = pool.reduce((a, i) => a + w.get(i)!, 0);
    const share = (i: number) => (wSum > 1e-6 ? (w.get(i)! * budget) / wSum : budget / pool.length);
    const low = pool.filter(i => share(i) < MIN);
    if (!low.length) { for (const i of pool) out[i] = { ...out[i], value: r1(share(i)) }; pool = []; break; }
    for (const i of low) { out[i] = { ...out[i], value: MIN }; budget -= MIN; }
    pool = pool.filter(i => !low.includes(i));
  }
  const resid = r1(avail - out.reduce((a, g) => a + g.value, 0));
  if (Math.abs(resid) >= 0.05) { const j = soft[soft.length - 1]; out[j] = { ...out[j], value: r1(out[j].value + resid) }; }
  return out;
}

/** Boşluk girişi: fark girilmemiş kilitsizlere EŞİT, yoksa girilmiş kilitsizlere oransal, yoksa değer kırpılır. */
export function applyGapEdit(gaps: GapSpec[], k: number, value: number, L: number, count: number, ts: number[]): GapSpec[] {
  const out = (gaps.length === count + 1 ? gaps : equalGaps(L, count, ts)).map(g => ({ ...g }));
  if (k < 0 || k >= out.length) return out;
  const avail = L - sumT(ts);
  const v = Math.max(MIN_GAP, value);
  out[k] = { ...out[k], value: r1(v), edited: true };
  const others = out.filter((_, i) => i !== k);
  const fixedSum = others.filter(g => g.locked || g.edited).reduce((s, g) => s + g.value, 0);
  let free = avail - out[k].value - fixedSum;
  const fresh = others.filter(g => !g.locked && !g.edited);
  if (fresh.length > 0) {
    if (free < 0) free = 0;   // girilen değer açıklığı aşıyor
    for (const g of fresh) g.value = r1(free / fresh.length);
    return out;
  }
  const soft = others.filter(g => !g.locked);
  if (soft.length > 0) {
    if (free < 0) free = 0;
    const sSum = soft.reduce((s, g) => s + g.value, 0);
    if (sSum > 1e-6) for (const g of soft) g.value = r1(g.value * free / sSum);
    else for (const g of soft) g.value = r1(free / soft.length);
    return out;
  }
  // Diğer boşluklar kilitli: değer kırpılır.
  const lockedSum = others.reduce((s, g) => s + g.value, 0);
  out[k].value = r1(Math.max(MIN_GAP, avail - lockedSum));
  return out;
}

export const groupFacing = (g: Pick<PanelGroup, 'facing'>): 1 | -1 => (g.facing === -1 ? -1 : 1);

/** Levha başlangıçları ([start, start+t]); sayım tıklanan taraftan: gap[0] ve üye 0 daima tıklanan tarafa en yakın. */
export function panelStarts(cavity: CavityBox, axis: number, facing: 1 | -1, gaps: GapSpec[], ts: number[]): number[] {
  const starts: number[] = [];
  if (facing > 0) {
    let p = cavity.min[axis];
    for (let i = 0; i < gaps.length - 1; i++) {
      p += gaps[i].value;
      starts.push(p);
      p += ts[i] ?? ts[ts.length - 1] ?? 0;
    }
  } else {
    let p = cavity.max[axis];
    for (let i = 0; i < gaps.length - 1; i++) {
      p -= gaps[i].value + (ts[i] ?? ts[ts.length - 1] ?? 0);
      starts.push(p);
    }
  }
  return starts;
}

/** Düzlem facing>0 ? start+t : start; createPanelFromVirtualFace −normal yönünde t uzar → levha daima [start, start+t]. */
function memberVfGeometry(
  axis: number, cavity: CavityBox, start: number, t: number, section?: Pt2[] | null, facing: 1 | -1 = 1,
): { normal: Vec3; vertices: Vec3[]; center: Vec3 } {
  const [b, c] = [0, 1, 2].filter(a => a !== axis);
  const plane = facing > 0 ? start + t : start;
  const mk = (vb: number, vc: number): Vec3 => { const p: Vec3 = [0, 0, 0]; p[axis] = plane; p[b] = vb; p[c] = vc; return p; };
  const [b0, b1, c0, c1] = [cavity.min[b], cavity.max[b], cavity.min[c], cavity.max[c]];
  const poly: Pt2[] = section && section.length >= 3 ? section : [{ x: b0, y: c0 }, { x: b1, y: c0 }, { x: b1, y: c1 }, { x: b0, y: c1 }];
  const vertices = poly.map(q => mk(q.x, q.y));
  const normal: Vec3 = [0, 0, 0]; normal[axis] = facing;
  let cb = 0, cc = 0; for (const q of poly) { cb += q.x; cc += q.y; }
  const center = mk(cb / poly.length, cc / poly.length);
  return { normal, vertices, center };
}

interface GroupSolution {
  cavity: CavityBox; region: CavityBox[]; gaps: GapSpec[]; starts: number[]; sections: Array<Pt2[] | null>; seed: Vec3;
  cavityResolved?: Array<{ id: string; value: number }>;
}

/** Normalin baskın ekseni (eşitlikte küçük indeks). */
const maxAbsAxis = (n: Vec3) => { const a = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])]; return a.indexOf(Math.max(...a)); };
const stepFace = (st: CavityStep): { axis: number; side: 1 | -1 } => {
  const n = st.faceNormal, axis = maxAbsAxis(n);
  return { axis, side: n[axis] >= 0 ? 1 : -1 };
};

function refPlaneInParent(st: CavityStep, parent: Shape, shapes: Shape[]): { center: Vec3; normal: Vec3 } | null {
  if (!st.refShapeId) return null;
  const m = matchReferenceFace(shapeById(st.refShapeId, shapes), st.refFaceGroupIndex ?? -1, st.refNormalWorld, st.refPointWorld);
  if (!m) return null;
  const toParent = getShapeMatrix(parent).invert();
  const c = m.group.center.clone().applyMatrix4(m.matrix).applyMatrix4(toParent);
  const n = m.group.normal.clone().normalize().transformDirection(m.matrix).transformDirection(toParent).normalize();
  return { center: [c.x, c.y, c.z], normal: [n.x, n.y, n.z] };
}

/** Hacim adımları hücre düzeyinde: yalnız çıpanın düştüğü bağlantılı sınır yüzü hareket eder; büyüme ham hacmi aşamaz. */
interface StepFace { coord: number; cols: Set<string>; anchorCell: number }
function findStepFace(g: CavityGrid, cells: Set<number>, axis: number, side: 1 | -1, anchor: Vec3): StepFace | null {
  const [ua, va] = [0, 1, 2].filter(a => a !== axis);
  const pa = axisPlanes(g, axis), pu = axisPlanes(g, ua), pv = axisPlanes(g, va);
  type BF = { c: number; iu: number; iv: number; coord: number };
  const bfs: BF[] = [];
  for (const c of cells) {
    const ijk = cellIJK(g, c);
    const nb = [...ijk] as [number, number, number]; nb[axis] += side;
    const inside = nb[axis] >= 0 && nb[axis] < (axis === 0 ? g.nx : axis === 1 ? g.ny : g.nz) && cells.has(cellIndex(g, nb[0], nb[1], nb[2]));
    if (inside) continue;
    bfs.push({ c, iu: ijk[ua], iv: ijk[va], coord: side > 0 ? pa[ijk[axis] + 1] : pa[ijk[axis]] });
  }
  if (!bfs.length) return null;
  const dist = (f: BF) => {
    const du = Math.max(pu[f.iu] - anchor[ua], 0, anchor[ua] - pu[f.iu + 1]);
    const dv = Math.max(pv[f.iv] - anchor[va], 0, anchor[va] - pv[f.iv + 1]);
    return Math.hypot(du, dv) * 4 + Math.abs(f.coord - anchor[axis]);
  };
  const best = bfs.reduce((b, f) => (dist(f) < dist(b) ? f : b));
  const onPlane = new Map<string, BF>();
  for (const f of bfs) if (Math.abs(f.coord - best.coord) <= TOL) onPlane.set(`${f.iu},${f.iv}`, f);
  const cols = new Set<string>();
  const stack = [`${best.iu},${best.iv}`]; cols.add(stack[0]);
  while (stack.length) {
    const [iu, iv] = stack.pop()!.split(',').map(Number);
    for (const [a, b] of [[iu - 1, iv], [iu + 1, iv], [iu, iv - 1], [iu, iv + 1]]) {
      const k = `${a},${b}`;
      if (onPlane.has(k) && !cols.has(k)) { cols.add(k); stack.push(k); }
    }
  }
  return { coord: best.coord, cols, anchorCell: best.c };
}

function depthBehind(g: CavityGrid, cells: Set<number>, axis: number, side: 1 | -1, startCell: number): number {
  const pa = axisPlanes(g, axis);
  let depth = 0;
  const ijk = cellIJK(g, startCell);
  let c = startCell;
  while (cells.has(c)) {
    const i = cellIJK(g, c)[axis];
    depth += pa[i + 1] - pa[i];
    ijk[axis] -= side;
    if (ijk[axis] < 0 || ijk[axis] >= (axis === 0 ? g.nx : axis === 1 ? g.ny : g.nz)) break;
    c = cellIndex(g, ijk[0], ijk[1], ijk[2]);
  }
  return depth;
}

function applyCavityStepsToCells(
  g: CavityGrid, cellsIn: Set<number>, group: PanelGroup, parent: Shape, shapes: Shape[], body: CavityBox,
): { cells: Set<number>; planes: StepPlane[]; resolved: Array<{ id: string; value: number }> } {
  const steps = Array.isArray(group.cavitySteps) ? group.cavitySteps : [];
  const cells = new Set(cellsIn);
  const planes: StepPlane[] = [];
  const resolved: Array<{ id: string; value: number }> = [];
  for (const st of steps) {
    if (!cells.size) break;
    const { axis, side } = stepFace(st);
    const rb = regionBBox(g, cells);
    // Çıpa yoksa bölge kutusunun o yüzünün ortası.
    let anchor: Vec3;
    if (st.anchorFrac) anchor = pointFromFrac(body, st.anchorFrac);
    else { anchor = boxCenter(rb); anchor[axis] = side > 0 ? rb.max[axis] : rb.min[axis]; }
    // Yüz bulunamayan / referans düzlemi çözülemeyen ya da adım eksenine paralel olmayan adım atlanır.
    const face = findStepFace(g, cells, axis, side, anchor);
    if (!face) continue;
    const depth = depthBehind(g, cells, axis, side, face.anchorCell);
    let amount: number;
    if (st.refShapeId) {
      const pl = refPlaneInParent(st, parent, shapes);
      if (!pl || Math.abs(pl.normal[axis]) < 0.7) continue;
      amount = (pl.center[axis] - face.coord) * side;
    } else if (st.isFixed) amount = st.value - depth;
    else amount = st.value;
    if (amount > 1e-6) amount = 0;   // büyüme ham hacmi aşamaz
    if (depth + amount < 1) amount = 1 - depth;   // küçülme 1 mm derinlik bırakır
    if (st.refShapeId) resolved.push({ id: st.id, value: r1(amount) });
    if (Math.abs(amount) < 0.01) continue;
    const target = r1(face.coord + side * amount);
    planes.push({ axis, coord: target });
    // Dilimi kesen hücre 2. geçişte tam bölünür; burada yalnız tam düşenler çıkar.
    const lo = Math.min(target, face.coord), hi = Math.max(target, face.coord);
    const [ua, va] = [0, 1, 2].filter(a => a !== axis);
    for (const c of Array.from(cells)) {
      const ijk = cellIJK(g, c);
      if (!face.cols.has(`${ijk[ua]},${ijk[va]}`)) continue;
      const cb = cellBox(g, c);
      if (cb.min[axis] >= lo - TOL && cb.max[axis] <= hi + TOL) cells.delete(c);
    }
  }
  return { cells, planes, resolved };
}

interface ObstacleSet { obstacles: CavityBox[]; splitBoxes: CavityBox[]; tiltFaces: TiltFace[]; solids?: SolidObstacle[]; pockets?: SketchPocket[] }

/** Düz paneller kutu engeli; eğikler bölme düzlemi + yarım-uzay; eğriler katı. Kapak engel değil; arkalık yalnız `backBox` verirse. */
export function collectObstacles(
  parent: Shape, panels: Shape[], include: (p: Shape) => boolean = () => true, backBox: (p: Shape) => CavityBox | null = () => null,
): ObstacleSet {
  const obstacles: CavityBox[] = [], splitBoxes: CavityBox[] = [], solids: SolidObstacle[] = [], pockets: SketchPocket[] = [];
  const tilted: Shape[] = [];
  for (const p of panels) {
    if (p.type !== 'panel' || (p.parameters as any)?.parentShapeId !== parent.id) continue;
    if ((p.parameters as any)?.doorGroupId) continue;
    if ((p.parameters as any)?.backGroupId) { const bb = backBox(p); if (bb) obstacles.push(bb); continue; }
    if (!include(p)) continue;
    const b = panelLocalBox(p, parent);
    if (!b) continue;
    // Çizim cepleri (motorun kaydı): parça kutuları gövde çerçevesinde.
    for (const pg of sketchPocketsOf(p)) {
      const pb = localBboxOf(pg);
      if (pb) pockets.push({ id: p.id, box: toCavityBox(pb.translate(new THREE.Vector3(...[0, 1, 2].map(i => (p.position?.[i] ?? 0) - (parent.position?.[i] ?? 0))))) });
    }
    if (isCurvedBodyPanel(p)) {
      splitBoxes.push(b); solids.push(solidObstacleOf(p, parent, b));
      // Yayın İÇ sınırı da ızgara düzlemi olur (kutu − kalınlık): yoksa yayın tepesi ile bir alttaki düzlem (düz üst panelin yüzü)
      // arasındaki ince serbest bant hücre örneklerine denk gelmez, dikme / raf yayın altında birkaç mm kısa kalırdı.
      // Yalnız panelin gövdeyi boydan boya geçmediği eksenlerde (derinlik gibi doğrultman ekseninde iç sınır yoktur).
      const pt = parseFloat((p.parameters as any)?.panelThickness) || GROUP_PANEL_THICKNESS, bodyBox = bodyLocalBox(parent);
      const inner: CavityBox = { min: [...b.min] as Vec3, max: [...b.max] as Vec3 };
      let any = false;
      for (const k of [0, 1, 2]) {
        if (bodyBox && b.min[k] <= bodyBox.min[k] + 1 && b.max[k] >= bodyBox.max[k] - 1) continue;
        if (!(b.max[k] - b.min[k] > 2 * pt + 1)) continue;
        inner.min[k] = b.min[k] + pt; inner.max[k] = b.max[k] - pt; any = true;
      }
      if (any) splitBoxes.push(inner);
    }
    else if (panelHasRotation(p)) { splitBoxes.push(b); tilted.push(p); } else obstacles.push(b);
  }
  // BAZA AYAĞI SETLERİ: yalnız AYAKLAR engeldir, set hacmi değil.
  for (const ps of plinthSetsOf(parent.id)) obstacles.push(...plinthLegBoxes(ps));
  return { obstacles, splitBoxes, tiltFaces: tiltedPanelFaces(parent, tilted), ...(solids.length ? { solids } : {}), ...(pockets.length ? { pockets } : {}) };
}

/** Grubun VF sırası = en küçük üye indeksi (üye yoksa ∞: mevcut her panel önce). */
const groupVfIndex = (group: PanelGroup, vfIdx: Map<string, number>): number => {
  let best = Infinity;
  for (const id of group.memberVfIds) { const i = vfIdx.get(id); if (i != null && i < best) best = i; }
  return best;
};

/** Hacmi sınırlayan panel: sırada üyelerden önce gelen gövde paneli; başka grup yalnız önce oluşturulmuşsa; VF'siz panel sınırlar. */
export function groupBoundsPanelPredicate(
  group: PanelGroup, groups: PanelGroup[], vfs: VirtualFace[] = useAppStore.getState().virtualFaces,
): (p: Shape) => boolean {
  const byId = new Map(groups.map(g => [g.id, g] as const));
  const vfIdx = new Map(vfs.map((f, i) => [f.id, i] as const));
  const myIdx = groupVfIndex(group, vfIdx);
  return (p: Shape) => {
    const gid = (p.parameters as any)?.panelGroupId as string | undefined;
    if (!gid) {
      const pi = vfIdx.get((p.parameters as any)?.virtualFaceId);
      return pi == null || pi < myIdx;
    }
    if (gid === group.id) return false;
    const g = byId.get(gid);
    return !!g && g.createdAt < group.createdAt;
  };
}

function groupObstacles(group: PanelGroup, parent: Shape, panels: Shape[], groups: PanelGroup[]): ObstacleSet {
  const bounds = groupBoundsPanelPredicate(group, groups, useAppStore.getState().virtualFaces);
  // Arkalık VF sırasından bağımsız kısaltır: kural anlamsaldır (çakma kenar / geçilen arkalık-sınırı üye), bkz. BackService.
  return collectObstacles(parent, panels, p => bounds(p), p => backObstacleFor(group, p));
}

/** Üye başına arkalık kesimi (backMemberCutFor): ilişkisiz üyeler parçanın levhasından geçmesin; grup hacmi değişmez. */
type MemberCut = { box: CavityBox; vfIds: string[] };
function groupMemberBackCuts(group: PanelGroup, parent: Shape, panels: Shape[]): MemberCut[] {
  const out: MemberCut[] = [];
  for (const p of panels) {
    if (p.type !== 'panel' || p.parameters?.parentShapeId !== parent.id || !isBackPanel(p)) continue;
    const c = backMemberCutFor(group, p);
    if (c) out.push(c);
  }
  return out;
}
const boxPlanes = (b: CavityBox): StepPlane[] => [0, 1, 2].flatMap(a => [{ axis: a, coord: b.min[a] }, { axis: a, coord: b.max[a] }]);
/** Hücre merkezi kutulardan birinin içinde olan hücreler düşer (kutu düzlemleri ızgarada olmalı). */
const cellsOutsideBoxes = (g: CavityGrid, cells: Set<number>, boxes: CavityBox[]): Set<number> =>
  new Set([...cells].filter(c => !boxes.some(b => strictlyInside(boxCenter(cellBox(g, c)), b))));
/** Kesme düzlemleri bölgeyi gereksiz böler: iki eksende eş, üçüncüde bitişik kutular birleştirilir (bölge kutu sayısı kesimsiz halle aynı kalsın). */
export function mergeRegionBoxes(boxes: CavityBox[]): CavityBox[] {
  const out = boxes.map(cloneBox);
  const eq = (a: number, b: number) => Math.abs(a - b) <= TOL;
  for (let changed = true; changed;) {
    changed = false;
    outer: for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j];
      for (let ax = 0; ax < 3; ax++) {
        const others = [0, 1, 2].filter(x => x !== ax);
        if (!others.every(x => eq(a.min[x], b.min[x]) && eq(a.max[x], b.max[x]))) continue;
        if (eq(a.max[ax], b.min[ax])) a.max[ax] = b.max[ax];
        else if (eq(b.max[ax], a.min[ax])) a.min[ax] = b.min[ax];
        else continue;
        out.splice(j, 1); changed = true; break outer;
      }
    }
  }
  return out;
}
/** i. üyenin VF kimliği (groupIndex öncelikli, yoksa dizi sırası). */
function memberVfIdAt(group: PanelGroup, i: number, vfs: VirtualFace[]): string | undefined {
  for (const id of group.memberVfIds) { const vf = vfs.find(f => f.id === id); if (vf && vf.groupIndex === i) return id; }
  return group.memberVfIds[i];
}

/** Yeniden seçim ızgarası çözümle AYNI engel kümesiyle kurulur → grubun şu anki yeri de aday olur. */
export function repickObstacles(group: PanelGroup, parent: Shape, panels: Shape[]): ObstacleSet {
  return groupObstacles(group, parent, panels, useAppStore.getState().panelGroups);
}
export const gridForObstacles = (parent: Shape, o: ObstacleSet, extraPlanes: StepPlane[] = []) =>
  buildCavityGrid(parent, o.obstacles, o.splitBoxes, o.tiltFaces, extraPlanes, o.solids, o.pockets);
/** Nokta kutunun içinde mi (sınırlar hariç). */
const strictlyInside = (c: Vec3, b: CavityBox) =>
  c[0] > b.min[0] && c[0] < b.max[0] && c[1] > b.min[1] && c[1] < b.max[1] && c[2] > b.min[2] && c[2] < b.max[2];

export function boxesSurface(boxes: CavityBox[]): number[] {
  if (!boxes.length) return [];
  const px: number[] = [], py: number[] = [], pz: number[] = [];
  const body: CavityBox = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const b of boxes) for (let a = 0; a < 3; a++) { body.min[a] = Math.min(body.min[a], b.min[a]); body.max[a] = Math.max(body.max[a], b.max[a]); }
  for (const b of boxes) { px.push(b.min[0], b.max[0]); py.push(b.min[1], b.max[1]); pz.push(b.min[2], b.max[2]); }
  const xs = uniqSorted(px, body.min[0], body.max[0]), ys = uniqSorted(py, body.min[1], body.max[1]), zs = uniqSorted(pz, body.min[2], body.max[2]);
  const nx = xs.length - 1, ny = ys.length - 1, nz = zs.length - 1;
  const g: CavityGrid = { body, xs, ys, zs, nx, ny, nz, free: new Uint8Array(nx * ny * nz) };
  const cells = new Set<number>();
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c: Vec3 = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, (zs[k] + zs[k + 1]) / 2];
    if (boxes.some(b => strictlyInside(c, b))) cells.add(cellIndex(g, i, j, k));
  }
  return regionSurface(g, cells);
}

/** Kutu içi serbest bölge (baza seti): gövdenin içi, engellerin dışı hücreler `box` ile kırpılıp `seed`den taşırılır.
 *  Döner: kutular + bbox + taban çokgeni. Tohum serbest değilse en yakın serbest hücre. */
export interface FreeRegion { boxes: CavityBox[]; bbox: CavityBox; poly: Pt2[] }
export function freeRegionInBox(parent: Shape, obstacles: CavityBox[], box: CavityBox, seed: Vec3): FreeRegion | null {
  const g = buildCavityGrid(parent, obstacles, [], [], boxPlanes(box));
  if (!g) return null;
  const inBox = (c: number) => {
    const cb = cellBox(g, c);
    return [0, 1, 2].every(a => cb.min[a] >= box.min[a] - TOL && cb.max[a] <= box.max[a] + TOL);
  };
  let s = cellOfPoint(g, seed);
  if (s < 0 || !g.free[s] || !inBox(s)) {
    s = -1; let bestD = Infinity;
    for (let c = 0; c < g.free.length; c++) {
      if (!g.free[c] || !inBox(c)) continue;
      const b = cellBox(g, c);
      let d = 0;
      for (let a = 0; a < 3; a++) { const q = Math.max(b.min[a] - seed[a], 0, seed[a] - b.max[a]); d += q * q; }
      if (d < bestD) { bestD = d; s = c; }
    }
  }
  if (s < 0) return null;
  const cells = floodRegion(g, s, inBox);
  if (!cells.size) return null;
  const bbox = regionBBox(g, cells);
  const poly = sectionPolygon(g, cells, 1, bbox.min[1], bbox.max[1], seed)
    ?? [{ x: bbox.min[0], y: bbox.min[2] }, { x: bbox.max[0], y: bbox.min[2] }, { x: bbox.max[0], y: bbox.max[2] }, { x: bbox.min[0], y: bbox.max[2] }];
  return { boxes: mergeRegionBoxes(regionBoxes(g, cells)), bbox, poly };
}

const anchorPoint = (group: PanelGroup, body: CavityBox): Vec3 => pointFromFrac(body, group.anchorFrac);

function solveGroup(group: PanelGroup, parent: Shape, panels: Shape[], groups: PanelGroup[]): GroupSolution | null {
  const oset = groupObstacles(group, parent, panels, groups);
  const ts = memberThicknessesOf(group);
  const tMax = ts.length ? Math.max(...ts) : group.thickness;
  const hasSteps = !!group.cavitySteps?.length;
  // Üye başına arkalık kesimleri: kutu düzlemleri ızgaraya girer (hücreler kutu sınırında bölünsün); hacim/bölge etkilenmez.
  const memberCuts = groupMemberBackCuts(group, parent, panels);
  const cutPlanes = memberCuts.flatMap(c => boxPlanes(c.box));

  const solveCells = (extra: StepPlane[]) => {
    const grid = gridForObstacles(parent, oset, cutPlanes.length ? [...cutPlanes, ...extra] : extra);
    if (!grid) return null;
    let seed = anchorPoint(group, grid.body);
    let c = cellOfPoint(grid, seed);
    if (c < 0 || !grid.free[c]) {
      c = nearestFreeCell(grid, seed);
      if (c >= 0) { const b = cellBox(grid, c); seed = boxCenter(b); }
    }
    // Eğik panel VF sırasında üyelerden ÖNCE ise (basan) uç uzak yüze uzatılır (motor pahlar), sonra ise yakın yüze.
    const planes = orientTiltPlanes(grid.tiltFaces, seed);
    if (planes.length) {
      const vfIdx = new Map(useAppStore.getState().virtualFaces.map((f, i) => [f.id, i] as const));
      const memberIdx = group.memberVfIds.length ? (vfIdx.get(group.memberVfIds[0]) ?? Infinity) : Infinity;
      for (const pl of planes) { const pi = pl.vfId ? vfIdx.get(pl.vfId) : undefined; pl.bevel = pi != null && pi < memberIdx; }
    }
    const allow = planes.length ? (cc: number) => cellInsideTiltPlanes(planes, cellBox(grid, cc)) : undefined;
    let cells = c >= 0 ? floodRegion(grid, c, allow) : new Set<number>();
    if (group.boxMode && cells.size && c >= 0) {
      const bf = group.boxFrac;
      const want = bf ? { min: pointFromFrac(grid.body, bf.min), max: pointFromFrac(grid.body, bf.max) } : cloneBox(group.cavity);
      const iou = (a: CavityBox, b: CavityBox) => {
        let inter = 1, va = 1, vb = 1;
        for (let x = 0; x < 3; x++) {
          inter *= Math.max(0, Math.min(a.max[x], b.max[x]) - Math.max(a.min[x], b.min[x]));
          va *= boxSpan(a, x); vb *= boxSpan(b, x);
        }
        return inter / Math.max(va + vb - inter, 1e-6);
      };
      // Kayıtlı kutu çıpayı içermeyebilir → tohum onun merkez hücresi (bölge dışındaysa çıpa hücresi).
      const wc = cellOfPoint(grid, boxCenter(want));
      const boxes = boxAlternatives(grid, cells, [wc >= 0 && cells.has(wc) ? wc : c]);
      if (boxes.length) {
        const best = boxes.reduce((b, x) => (iou(x.bbox, want) > iou(b.bbox, want) ? x : b));
        cells = best.cells;
      }
    }
    return { grid, seed, planes, cells };
  };
  let R = solveCells([]);
  if (!R) return null;
  let cavityResolved: Array<{ id: string; value: number }> | undefined;
  if (hasSteps && R.cells.size) {
    let st = applyCavityStepsToCells(R.grid, R.cells, group, parent, panels, R.grid.body);
    const missing = st.planes.filter(pl => !hasPlane(R!.grid, pl));
    if (missing.length) {
      const R2 = solveCells(st.planes);
      if (R2) { R = R2; st = applyCavityStepsToCells(R.grid, R.cells, group, parent, panels, R.grid.body); }
    }
    R = { ...R, cells: st.cells };
    cavityResolved = st.resolved;
  }
  const { grid, seed, planes, cells } = R;
  let cavity = cells.size ? clippedRegionBBox(grid, cells, planes) : cloneBox(group.cavity);
  let region = cells.size ? regionBoxes(grid, cells) : (group.region || [cloneBox(group.cavity)]);
  if (cutPlanes.length && cells.size) region = mergeRegionBoxes(region);
  const minOk = cells.size > 0 && [0, 1, 2].every(a => boxSpan(cavity, a) >= (a === group.axis ? sumT(ts) : tMax));
  if (!minOk) {
    // Hacim bozuk / çok küçük: önceki hacim korunur.
    cavity = cloneBox(group.cavity);
    region = group.region || [cloneBox(cavity)];
  }
  const L = boxSpan(cavity, group.axis);
  let gaps = rescaleGaps(group.gaps, L, group.count, ts);
  // Kapak derzine bağ: bağlı üyenin boşluğu derzden yazılır; derz yoksa / hacim dışındaysa bu çözümde yok sayılır.
  if (group.doorBond) {
    const bj = doorJointForBond(group.doorBond, parent, panels);
    const m = Math.min(Math.max(0, group.doorBond.member ?? 0), group.count - 1);
    if (bj && bj.axis === group.axis && m >= 0) {
      const want = bj.panelMin(ts[m]);
      const prefix = gaps.slice(0, m).reduce((a, g, i) => a + g.value + ts[i], 0);
      const gm = groupFacing(group) > 0 ? want - cavity.min[group.axis] - prefix : cavity.max[group.axis] - want - ts[m] - prefix;
      if (gm >= -0.05) gaps = applyGapEditProportional(gaps, m, Math.max(0, gm), L, group.count, ts, { force: true });
    }
  }
  let starts = panelStarts(cavity, group.axis, groupFacing(group), gaps, ts);
  // HAREKETLİ RAF · tam sıra: raflar yalnız sıradaki deliklere oturur (rafın altı = delik merkezi + pimin düşüşü); boşluklar oturan yerden yazılır.
  const row = pinRowOf(group);
  if (row?.mode === 'span' && group.axis === 1 && minOk) {
    const snap = snapStartsToPinRow(starts, ts, cavity, pinRowLevels(row, cavity), groupPinDrop(group));
    if (snap) { starts = snap; gaps = gapsFromStarts(starts, ts, cavity, group.axis, groupFacing(group), gaps); }
  }
  const vfsNow = memberCuts.length ? useAppStore.getState().virtualFaces : [];
  const sections = starts.map((s, i) => {
    if (!minOk) return null;
    const t = ts[i];
    // İlişkisiz üye: kesiti arkalık kesme kutularının dışında (parçanın ön yüzünde biter); diğer üyeler tam bölge.
    const vfId = memberCuts.length ? memberVfIdAt(group, i, vfsNow) : undefined;
    const cutBoxes = vfId ? memberCuts.filter(c => c.vfIds.includes(vfId)).map(c => c.box) : [];
    const cellsI = cutBoxes.length ? cellsOutsideBoxes(grid, cells, cutBoxes) : cells;
    const poly = sectionPolygon(grid, cellsI, group.axis, s, s + t, seed);
    if (!poly || !planes.length) return poly;
    const clipped = clipSectionByPlanes(poly, group.axis, s, s + t, planes);
    return clipped.length >= 3 ? clipped : poly;
  });
  // HAREKETLİ RAF BOŞLUĞU: kesit önden `front`, iki yandan `side` kısalır (hacim / boşluklar değişmez; birleşim yan boşlukla bulunur).
  const cl = group.axis === 1 ? groupClearanceOf(group) : null;
  const clearedSections = cl && (cl.front > 0 || cl.side > 0) ? sections.map(poly => (poly ? clearSection(poly, group.axis, bodyFrontAxis(parent).facing, cl) : poly)) : sections;
  return { cavity, region, gaps, starts, sections: clearedSections, seed, cavityResolved };
}

/** Raf kesitini ön yönden `front`, yan eksende iki uçtan `side` kırpar (kesit düzlemi: dizilim ekseni dışındaki iki eksen, x = küçük eksen).
 *  Ön yön dizilim eksenindeyse (dik raf değil) yalnız yanlar. Kırpma kesiti yok edecekse o kırpma yapılmaz. */
function clearSection(poly: Pt2[], axis: number, facing: string, cl: { front: number; side: number }): Pt2[] {
  const [ua, va] = [0, 1, 2].filter(a => a !== axis);
  const fAx = 'xyz'.indexOf(facing[0]), fSign = facing[1] === '-' ? -1 : 1;
  const key = (a: number): 'x' | 'y' | null => (a === ua ? 'x' : a === va ? 'y' : null);
  const fk = key(fAx), sk = fk === 'x' ? 'y' : fk === 'y' ? 'x' : null;
  // Eksene dik doğruyla yarım düzlem kırpması: k·sign ≤ lim tarafı kalır.
  const clip = (pts: Pt2[], k: 'x' | 'y', sign: number, lim: number): Pt2[] => {
    const out: Pt2[] = [], inside = (q: Pt2) => q[k] * sign <= lim + 1e-6;
    for (let n = 0; n < pts.length; n++) {
      const a = pts[n], b = pts[(n + 1) % pts.length], ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) {
        const t = (lim - a[k] * sign) / ((b[k] - a[k]) * sign);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    return out.length >= 3 ? out : pts;
  };
  let out = poly;
  if (fk && cl.front > 0) {
    const mx = Math.max(...out.map(q => q[fk] * fSign)), mn = Math.min(...out.map(q => q[fk] * fSign));
    if (mx - cl.front > mn + 1) out = clip(out, fk, fSign, mx - cl.front);
  }
  if (sk && cl.side > 0) {
    const mx = Math.max(...out.map(q => q[sk])), mn = Math.min(...out.map(q => q[sk]));
    if (mx - mn > 2 * cl.side + 1) { out = clip(out, sk, 1, mx - cl.side); out = clip(out, sk, -1, -(mn + cl.side)); }
  }
  return out;
}

/** Raf başlangıçlarını (alt yüz) pim sırasına oturtur: alttan yukarı sırayla, her raf bir öncekinin üstünden aşağı inmeden en yakın deliğe.
 *  Hiçbir delik sığmıyorsa o raf olduğu yerde kalır. Değişen yoksa null. */
function snapStartsToPinRow(starts: number[], ts: number[], cav: CavityBox, levels: number[], drop: number): number[] | null {
  if (!levels.length) return null;
  const order = starts.map((_, i) => i).sort((a, b) => starts[a] - starts[b]), out = starts.slice();
  let floor = cav.min[1], moved = false;
  for (const i of order) {
    const t = ts[i] ?? ts[ts.length - 1] ?? 0;
    const ok = levels.map(y => y + drop).filter(b => b >= floor - 0.05 && b + t <= cav.max[1] + 0.05);
    if (ok.length) {
      const b = ok.reduce((x, y) => (Math.abs(y - starts[i]) < Math.abs(x - starts[i]) ? y : x));
      if (Math.abs(b - starts[i]) > 0.05) moved = true;
      out[i] = r1(b);
    }
    floor = out[i] + t;
  }
  return moved ? out : null;
}
/** Başlangıçlardan boşluklar (sayım tıklanan taraftan, bkz. panelStarts); kilit / girilmiş işaretleri korunur. */
function gapsFromStarts(starts: number[], ts: number[], cav: CavityBox, axis: number, facing: 1 | -1, prev: GapSpec[]): GapSpec[] {
  const n = starts.length, t = (i: number) => ts[i] ?? ts[ts.length - 1] ?? 0, vals: number[] = [];
  if (facing > 0) {
    vals.push(starts[0] - cav.min[axis]);
    for (let i = 1; i < n; i++) vals.push(starts[i] - (starts[i - 1] + t(i - 1)));
    vals.push(cav.max[axis] - (starts[n - 1] + t(n - 1)));
  } else {
    vals.push(cav.max[axis] - (starts[0] + t(0)));
    for (let i = 1; i < n; i++) vals.push(starts[i - 1] - (starts[i] + t(i)));
    vals.push(starts[n - 1] - cav.min[axis]);
  }
  return vals.map((v, i) => ({ ...(prev[i] ?? { locked: false }), value: r1(v) }));
}

/** Yalnız geometri alanları yazılır; kullanıcı alanlarına dokunulmaz. */
function interiorVfPatch(vf: VirtualFace, group: PanelGroup, sol: GroupSolution): Partial<VirtualFace> | null {
  const i = vf.groupIndex ?? group.memberVfIds.indexOf(vf.id);
  if (i < 0 || i >= sol.starts.length) return null;
  const g = memberGeometry(group, sol, i);
  return { normal: g.normal, vertices: g.vertices, center: g.center, regionAnchor: g.center } as any;
}
const memberGeometry = (group: PanelGroup, sol: GroupSolution, i: number) =>
  memberVfGeometry(group.axis, sol.cavity, sol.starts[i], memberThicknessesOf(group)[i], sol.sections[i], groupFacing(group));
/** Üye VF'lerinin geometrisi çözümden (st = çağıranın store anlık görüntüsü). */
function patchMemberVfs(st: ReturnType<typeof useAppStore.getState>, group: PanelGroup, next: PanelGroup, sol: GroupSolution): void {
  for (const vfId of group.memberVfIds) {
    const vf = st.virtualFaces.find(f => f.id === vfId);
    if (!vf) continue;
    const p = interiorVfPatch(vf, next, sol);
    if (p) st.updateVirtualFace(vf.id, p);
  }
}

/** Regen kancası (VirtualFaceUpdateService): iç VF'ler yüz eşlemesi olmadan grup çözümüyle yeniden yazılır. */
export function recalculateInteriorVfs(parent: Shape, vfs: VirtualFace[], panels: Shape[], groups: PanelGroup[]): Map<string, VirtualFace> {
  const out = new Map<string, VirtualFace>();
  const mine = groups.filter(g => g.shapeId === parent.id);
  for (const g of mine) {
    const sol = solveGroup(g, parent, panels, groups);
    if (!sol) continue;
    for (const vf of vfs) {
      if (vf.shapeId !== parent.id || vf.groupId !== g.id) continue;
      const patch = interiorVfPatch(vf, g, sol);
      if (patch) out.set(vf.id, { ...vf, ...patch });
    }
  }
  return out;
}

const groupById = (id: string) => useAppStore.getState().panelGroups.find(g => g.id === id);

const fallbackSolution = (group: PanelGroup, gaps: GapSpec[], count: number, seed: Vec3): GroupSolution => ({
  cavity: group.cavity, region: group.region || [group.cavity], gaps,
  starts: panelStarts(group.cavity, group.axis, groupFacing(group), gaps, memberThicknessesOf(group, count)), sections: Array(count).fill(null), seed,
});


function makeMemberVf(group: PanelGroup, i: number, sol: GroupSolution): VirtualFace {
  const g = memberGeometry(group, sol, i);
  return {
    id: genId('vf-int'), shapeId: group.shapeId,
    normal: g.normal, center: g.center, vertices: g.vertices,
    description: groupName(group), hasPanel: false,
    parentFaceShape: false, interior: true, groupId: group.id, groupIndex: i,
    ...(group.fitShape ? { fitFaceShape: true } : {}),
    ...({ regionAnchor: g.center } as any),
  };
}

function solveFromStore(group: PanelGroup): GroupSolution | null {
  const st = useAppStore.getState();
  const parent = shapeById(group.shapeId, st.shapes);
  if (!parent) return null;
  return solveGroup(group, parent, st.shapes, st.panelGroups.some(g => g.id === group.id) ? st.panelGroups : [...st.panelGroups, group]);
}

/** Düz-mod kutusu gövde kesri olarak (gövde boyutlanınca izler). */
const boxFracOf = (body: CavityBox, bbox: CavityBox) => ({ min: fracInCavity(body, bbox.min), max: fracInCavity(body, bbox.max) });

/** Grup + ilk üye VF; grup bilerek SEÇİLMEZ / kartı açılmaz. `extra` (ör. doorBond) çözümden önce eklenir. */
export function createPanelGroupFromCavity(
  shapeId: string, kind: PanelGroup['kind'], pick: CavityPick, name?: string, extra: Partial<PanelGroup> = {},
): PanelGroup | null {
  const st = useAppStore.getState();
  const parent = shapeById(shapeId, st.shapes);
  if (!parent) return null;
  const body = bodyLocalBox(parent);
  if (!body) return null;
  const axisOk = kind === 'shelf' ? pick.axis === 1 : (pick.axis === 0 || pick.axis === 2);
  const axis: 0 | 1 | 2 = axisOk ? pick.axis : groupAxisOf(kind);
  const t = GROUP_PANEL_THICKNESS;
  const count = 1;
  const L = boxSpan(pick.bbox, axis);
  const facing: 1 | -1 = axisOk && pick.facing === -1 ? -1 : 1;
  const arrow = pick.arrow ? { ...pick.arrow } : { axis, facing };
  const group: PanelGroup = {
    id: genId(kind === 'shelf' ? 'shelf' : 'divider'), shapeId, kind, axis, facing, arrow, anchorFrac: fracInCavity(body, pick.seed, true),
    name: name?.trim() || groupKindLabel(kind), cavity: cloneBox(pick.bbox), region: pick.boxes.map(cloneBox), count,
    gaps: equalGaps(L, count, [t]), thickness: t, memberThicknesses: [t], memberVfIds: [], createdAt: Date.now(),
    ...(pick.shape === 'box' ? { boxMode: true, boxFrac: boxFracOf(body, pick.bbox) } : {}),
    ...(pick.fit ? { fitShape: true } : {}),
    ...extra,
  };
  const sol = solveFromStore(group) || fallbackSolution(group, group.gaps, count, pick.seed);
  group.gaps = sol.gaps;
  const vfs = Array.from({ length: count }, (_, i) => makeMemberVf(group, i, sol));
  group.memberVfIds = vfs.map(v => v.id);
  st.addPanelGroup(group);
  st.insertVirtualFacesAfter(null, vfs);
  return group;
}

// Yeniden hacim seçimi: ızgara yalnız gruptan önceki panellerle. Adet, kalınlık, ad, VF sırası korunur; hacim adımları düşer.

export function startGroupRepick(groupId: string): void {
  const st = useAppStore.getState();
  const group = groupById(groupId);
  if (!group) return;
  if (st.faceExtrudeMode) { st.setFaceExtrudeSelectedFace(null); st.setFaceExtrudeRefCandidate(null); st.setFaceExtrudeMode(false); }
  if (st.panelMoveMode) st.setPanelMoveMode(false);
  if (st.panelRotateMode) st.setPanelRotateMode(false);
  if (st.selectedShapeId !== group.shapeId) st.selectShape(group.shapeId);
  st.setSelectedPanelGroupId(groupId);
  st.setVolumePickMode(group.kind, groupId);
}

async function relocatePanelGroup(groupId: string, pick: CavityPick): Promise<boolean> {
  const st = useAppStore.getState();
  const group = groupById(groupId);
  const parent = group ? shapeById(group.shapeId, st.shapes) : null;
  const body = parent ? bodyLocalBox(parent) : null;
  if (!group || !parent || !body) return false;
  const axisOk = group.kind === 'shelf' ? pick.axis === 1 : (pick.axis === 0 || pick.axis === 2);
  const axis: 0 | 1 | 2 = axisOk ? pick.axis : group.axis;
  const facing: 1 | -1 = axisOk ? pick.facing : groupFacing(group);
  const arrow = pick.arrow ? { ...pick.arrow } : { axis, facing };
  const ts = memberThicknessesOf(group);
  const L = boxSpan(pick.bbox, axis);
  const gaps = axis === group.axis ? rescaleGaps(group.gaps, L, group.count, ts) : equalGaps(L, group.count, ts);
  const patch: Partial<PanelGroup> = {
    axis, facing, arrow, anchorFrac: fracInCavity(body, pick.seed, true), cavity: cloneBox(pick.bbox), region: pick.boxes.map(cloneBox),
    gaps, cavitySteps: undefined, boxMode: pick.shape === 'box', boxFrac: pick.shape === 'box' ? boxFracOf(body, pick.bbox) : undefined,
    doorBond: undefined, fitShape: pick.fit ? true : undefined,
  };
  const next: PanelGroup = { ...group, ...patch };
  const sol = solveFromStore(next) || fallbackSolution(next, gaps, group.count, pick.seed);
  patchMemberVfs(st, group, next, sol);
  for (const id of group.memberVfIds) st.updateVirtualFace(id, { fitFaceShape: pick.fit ? true : undefined });
  st.updatePanelGroup(groupId, { ...patch, gaps: sol.gaps });
  await requestRebuild(group.shapeId);
  return true;
}
/** Grubu YERİNDE yeni hacme ve ayara taşır — ad, sıra, üye VF / panel kimlikleri korunur; üretimi çağıran ister (toplu revizyon: birkaç grup
 *  değişir, TEK üretim). `patch` boşlukları / hacim adımlarını / kalınlığı verir; boşluklar verildiği gibi yazılır (çözüm o an eski komşularla
 *  yapılmış olabilir — üretim sırasında yeniden çözülür). */
export function retargetPanelGroup(groupId: string, pick: CavityPick, patch: Partial<PanelGroup>): boolean {
  const st = useAppStore.getState(), group = groupById(groupId), parent = group ? shapeById(group.shapeId, st.shapes) : null, body = parent ? bodyLocalBox(parent) : null;
  if (!group || !parent || !body) return false;
  const full: Partial<PanelGroup> = {
    axis: pick.axis, facing: pick.facing, arrow: pick.arrow ? { ...pick.arrow } : { axis: pick.axis, facing: pick.facing }, anchorFrac: fracInCavity(body, pick.seed, true),
    cavity: cloneBox(pick.bbox), region: pick.boxes.map(cloneBox), boxMode: true, boxFrac: boxFracOf(body, pick.bbox), doorBond: undefined, ...patch,
  };
  const next: PanelGroup = { ...group, ...full };
  const sol = solveFromStore(next) || fallbackSolution(next, next.gaps, group.count, pick.seed);
  patchMemberVfs(st, group, next, sol);
  st.updatePanelGroup(groupId, full);
  return true;
}
/** Grubun "yüzeyin şeklini al" anahtarı: bütün üyeler komşu panellerin çizimle açılan boşluklarına uzar / uzamaz (yeni üyeler de). */
export async function setGroupFitShape(groupId: string, on: boolean): Promise<void> {
  const st = useAppStore.getState(), group = groupById(groupId);
  if (!group) return;
  for (const id of group.memberVfIds) st.updateVirtualFace(id, { fitFaceShape: on ? true : undefined });
  st.updatePanelGroup(groupId, { fitShape: on ? true : undefined });
  await requestRebuild(group.shapeId);
}

export function confirmVolumePick(shapeId: string, kind: PanelGroup['kind'], pick: CavityPick): void {
  const st = useAppStore.getState();
  // İç çekmece bölmesi: hacim seçilince dikme atılmaz — sihirbaz açılır (ayarlar + önizleme; "Place" DrawerService.placeDrawerBay ile kurar).
  if (st.volumePickBay) { st.setBayDraft({ shapeId, pick, config: { ...BAY_DEFAULTS, ...bayLast() } }); return; }
  const gid = st.volumePickGroupId;
  const adjType: PanelTypeId = st.placementPanelType && isAdjustableShelfType(st.placementPanelType) ? st.placementPanelType : 'adjustableShelf';
  let made: PanelGroup | null = null;
  if (gid) void relocatePanelGroup(gid, pick);
  // Şeritte seçilen tip (yalnız varsayılandan farklıysa dolu; araç değişince sıfırlanır) gruba yazılır.
  // Hareketli raf aracı: rol hareketli raf (şeritte seçilen kopya ya da kendisi) + şeritteki pim sırası ve boşluklar (girilmeyen rolün varsayılanı);
  // düz raf aracı hareketli rol vermez.
  else if (kind === 'shelf' && st.volumePickAdjustable) made = createPanelGroupFromCavity(shapeId, kind, pick, st.placementName, {
    panelType: adjType, pinRow: { ...st.placementPinRow }, clearance: { ...typeClearanceOf(adjType), ...st.placementClearance },
    ...(Object.keys(st.placementConnectorSets).length ? { connectorSets: { ...st.placementConnectorSets } } : {}),
  });
  else made = createPanelGroupFromCavity(shapeId, kind, pick, st.placementName, {
    ...(st.placementPanelType ? { panelType: st.placementPanelType } : kind === 'shelf' && isAdjustableShelfType(surfaceRuleOf('shelf').def) ? { panelType: 'fixedShelf' } : {}),
    ...(Object.keys(st.placementConnectorSets).length ? { connectorSets: { ...st.placementConnectorSets } } : {}),
  });
  st.setVolumePickMode(null);
  // Raf / dikme atılınca kartı (raf araları çizimiyle) kendiliğinden açılır.
  if (made) useAppStore.getState().setSelectedPanelGroupId(made.id);
}

// HEDEF ARALIK → ADET: her rebuild sonrası (syncPanelGroups) yeniden türetilir; gövde büyüyünce üye eklenir, küçülünce silinir.
const MAX_GROUP_COUNT = 40;

/** Eşit boşluğu `target`a en yakın yapan adet; eşitlikte az üye tercih edilir. */
function countForTargetGap(group: Pick<PanelGroup, 'count' | 'thickness' | 'memberThicknesses'>, L: number, target: number): number {
  let best = 1, bestErr = Infinity;
  for (let n = 1; n <= MAX_GROUP_COUNT; n++) {
    const ts = memberThicknessesOf(group, n);
    const gap = (L - sumT(ts)) / (n + 1);
    if (gap < MIN_GAP && n > 1) break;
    const err = Math.abs(gap - target);
    if (err < bestErr - 1e-9) { best = n; bestErr = err; }
  }
  return best;
}

/** null/0 = kapat; kapatınca mevcut adet/boşluklar kalır, yalnız otomatik güncelleme durur. */
export async function setGroupTargetGap(groupId: string, target: number | null): Promise<void> {
  const group = groupById(groupId);
  if (!group) return;
  const v = target != null && Number.isFinite(target) && target > 0 ? r1(target) : undefined;
  useAppStore.getState().updatePanelGroup(groupId, { targetGap: v });
  if (v == null) return;
  const n = countForTargetGap(group, boxSpan(group.cavity, group.axis), v);
  if (n !== group.count) await setGroupCount(groupId, n, { keepTargetGap: true });
  else await equalizeGroupGaps(groupId, { keepTargetGap: true });
}

/** Elle adet girişi hedef aralığı KAPATIR; otomatik çağrılar keepTargetGap ile korur. Rebuild'i App izleyicisi tetikler. */
export async function setGroupCount(groupId: string, count: number, opts: { keepTargetGap?: boolean } = {}): Promise<void> {
  const st = useAppStore.getState();
  const group = groupById(groupId);
  if (!group) return;
  // En az 1: grup üyesiz kalmamalı.
  const n = Math.max(1, Math.min(MAX_GROUP_COUNT, Math.round(count)));
  if (!opts.keepTargetGap && group.targetGap != null) st.updatePanelGroup(groupId, { targetGap: undefined });
  if (n === group.count) return;
  const memberThicknesses = memberThicknessesOf(group, n);
  const gaps = equalGaps(boxSpan(group.cavity, group.axis), n, memberThicknesses);
  let memberVfIds = group.memberVfIds.slice();
  if (n < group.count) { removeMemberVfs(memberVfIds.slice(n)); memberVfIds = memberVfIds.slice(0, n); }
  const next: PanelGroup = { ...group, count: n, gaps, memberVfIds, memberThicknesses };
  const sol = solveFromStore(next) || fallbackSolution(group, gaps, n, anchorPoint(group, group.cavity));
  for (let i = 0; i < Math.min(n, group.count); i++) {
    const vf = useAppStore.getState().virtualFaces.find(f => f.id === memberVfIds[i]);
    if (!vf) continue;
    const patch = interiorVfPatch({ ...vf, groupIndex: i }, next, sol);
    if (patch) st.updateVirtualFace(vf.id, { ...patch, groupIndex: i });
  }
  if (n > group.count) {
    const added = Array.from({ length: n - group.count }, (_, k) => makeMemberVf(next, group.count + k, sol));
    next.memberVfIds = [...memberVfIds, ...added.map(v => v.id)];
    st.insertVirtualFacesAfter(memberVfIds[memberVfIds.length - 1] || null, added);
  }
  st.updatePanelGroup(groupId, { count: n, gaps: sol.gaps, memberVfIds: next.memberVfIds, memberThicknesses });
}

function writeGroupGaps(group: PanelGroup, gaps: GapSpec[], extra: Partial<PanelGroup> = {}): void {
  groupEditBase = null;   // onaylı yazım: oran tabanı düşer
  const st = useAppStore.getState();
  const next = { ...group, ...extra, gaps };
  const sol = solveFromStore(next) || fallbackSolution(next, gaps, group.count, anchorPoint(group, group.cavity));
  patchMemberVfs(st, group, next, sol);
  st.updatePanelGroup(group.id, { ...extra, gaps: sol.gaps });
}

/** HAREKETLİ RAF boşlukları (grup kartı): kayıt yazılır, raflar yeniden çözülür, birleşimler / delikler tazelenir. */
export async function setGroupClearance(groupId: string, patch: Partial<ShelfClearance>): Promise<void> {
  const group = groupById(groupId);
  if (!group) return;
  const base = groupClearanceOf(group) ?? DEFAULT_SHELF_CLEARANCE;
  const clearance: ShelfClearance = { front: Math.max(0, patch.front ?? base.front), side: Math.max(0, patch.side ?? base.side) };
  writeGroupGaps(group, group.gaps, { clearance });
  refreshConnectorBodies(group.shapeId);
  await requestRebuild(group.shapeId);
}

/** HAREKETLİ RAF pim sırası (grup kartı): kayıt yazılır, raflar yeniden çözülür (tam sırada deliklere oturur), delikler yeniden kesilir. */
export async function setGroupPinRow(groupId: string, patch: Partial<PinRow>): Promise<void> {
  const group = groupById(groupId);
  if (!group) return;
  const pinRow: PinRow = { ...(group.pinRow ?? DEFAULT_PIN_ROW), ...patch };
  writeGroupGaps(group, group.gaps, { pinRow });
  refreshConnectorBodies(group.shapeId);
  await requestRebuild(group.shapeId);
}

/** Üye kalınlığı sınırı: en az 1 mm, diğer üyeler ve her boşluğa 1 mm kalacak kadar. */
const clampMemberThickness = (group: PanelGroup, ts: number[], i: number, value: number, L: number) =>
  r1(Math.max(1, Math.min(value, Math.max(1, L - (sumT(ts) - ts[i]) - group.count - 1))));

/** Üye kalınlığı; panelin `panelThickness`ı da yazılmalı (motor ve damga/şerit sınıfı onu okur). */
export async function setGroupMemberThickness(groupId: string, i: number, value: number): Promise<void> {
  const group = groupById(groupId);
  if (!group || i < 0 || i >= group.count || !Number.isFinite(value)) return;
  const L = boxSpan(group.cavity, group.axis);
  const ts = memberThicknessesOf(group);
  const v = clampMemberThickness(group, ts, i, value, L);
  // Önizleme kalınlığı gruba zaten yazdı: onay yalnız panel parametresi de aynıysa atlanır.
  const panelNow = panelOfVf(group.memberVfIds[i], useAppStore.getState().shapes);
  const panelT = parseFloat(panelNow?.parameters?.panelThickness) || ts[i];
  if (Math.abs(v - ts[i]) < 0.05 && Math.abs(panelT - v) < 0.05) { groupEditBase = null; return; }
  ts[i] = v;
  const gaps = rescaleGaps(group.gaps, L, group.count, ts);
  writeGroupGaps(group, gaps, { memberThicknesses: ts });
  setMemberPanelThickness([group.memberVfIds[i]], v);
  await requestRebuild(group.shapeId);
}

/** Canlı önizleme: her tuşta yalnız STORE'a yazılır (VF / rebuild yok); Esc → groupLayoutSnapshot kaydı geri yüklenir. */
export interface GroupLayoutSnap { gaps: GapSpec[]; memberThicknesses?: number[]; targetGap?: number }
/** Oran tabanı: düzenleme başındaki boşluklar (önizleme oranları kaymasın). */
let groupEditBase: { groupId: string; count: number; gaps: GapSpec[] } | null = null;
const editBaseOf = (group: PanelGroup) =>
  (groupEditBase?.groupId === group.id && groupEditBase.count === group.count ? groupEditBase.gaps : undefined);
/** k. boşluk girilince yeni boşluklar (oran tabanı = düzenleme başı). */
const editedGaps = (group: PanelGroup, k: number, value: number) =>
  applyGapEditProportional(group.gaps, k, value, boxSpan(group.cavity, group.axis), group.count, memberThicknessesOf(group), { base: editBaseOf(group) });
export function groupLayoutSnapshot(groupId: string): GroupLayoutSnap | null {
  const g = groupById(groupId);
  groupEditBase = g ? { groupId, count: g.count, gaps: g.gaps.map(x => ({ ...x })) } : null;
  return g ? { gaps: g.gaps.map(x => ({ ...x })), memberThicknesses: g.memberThicknesses?.slice(), targetGap: g.targetGap } : null;
}
export function restoreGroupLayout(groupId: string, snap: GroupLayoutSnap | null | undefined): void {
  groupEditBase = null;
  if (!snap || !groupById(groupId)) return;
  const gaps = snap.gaps.map(x => ({ ...x }));
  useAppStore.getState().updatePanelGroup(groupId, { gaps, memberThicknesses: snap.memberThicknesses?.slice(), targetGap: snap.targetGap });
}
export function previewGroupGap(groupId: string, k: number, value: number): void {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(value) || value < 0) return;
  if (passiveGapIndex(group.gaps, group.count + 1) === k) return;
  useAppStore.getState().updatePanelGroup(groupId, { gaps: editedGaps(group, k, value) });
}
export function previewGroupMemberThickness(groupId: string, i: number, value: number): void {
  const group = groupById(groupId);
  if (!group || i < 0 || i >= group.count || !Number.isFinite(value) || value <= 0) return;
  const L = boxSpan(group.cavity, group.axis);
  const ts = memberThicknessesOf(group);
  ts[i] = clampMemberThickness(group, ts, i, value, L);
  useAppStore.getState().updatePanelGroup(groupId, { memberThicknesses: ts, gaps: rescaleGaps(group.gaps, L, group.count, ts) });
}

/** Elle boşluk girişi hedef aralığı kapatır; pasif boşluk (kalanı toplar) girilemez. */
export async function editGroupGap(groupId: string, k: number, value: number): Promise<void> {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(value)) return;
  if (passiveGapIndex(group.gaps, group.count + 1) === k) { groupEditBase = null; return; }
  const gaps = editedGaps(group, k, value);
  // Derze bağlı üyenin yan boşluğu girilince kapak derzi taşınır; taşınamazsa bağ çözülür.
  let extra: Partial<PanelGroup> = group.targetGap != null ? { targetGap: undefined } : {};
  if (group.doorBond) {
    const m = Math.min(Math.max(0, group.doorBond.member ?? 0), group.count - 1);
    if (k === m || k === m + 1) {
      const st = useAppStore.getState();
      const parent = shapeById(group.shapeId, st.shapes);
      const bj = parent ? doorJointForBond(group.doorBond, parent, st.shapes) : null;
      if (bj && bj.axis === group.axis) {
        const ts = memberThicknessesOf(group);
        const s = panelStarts(group.cavity, group.axis, groupFacing(group), gaps, ts)[m];
        const center = jointCenter(s, s + ts[m], bj.p1 - bj.p0, group.doorBond.align);
        if (await moveDoorJointTo(group.doorBond.doorGroupId, group.doorBond.splitId, group.doorBond.k, center)) return;
        extra = { ...extra, doorBond: undefined };
      }
    }
  }
  writeGroupGaps(group, gaps, extra);
  await requestRebuild(group.shapeId);
}

// HACİM DÜZENLEME: panel yüz extrude akışıyla birebir; adım gruba yazılır, çözücü ham hacme uygular.

export function startCavityEdit(groupId: string): void {
  const st = useAppStore.getState();
  if (st.panelMoveMode) st.setPanelMoveMode(false);
  if (st.panelRotateMode) st.setPanelRotateMode(false);
  st.setFaceExtrudeMode(true);
  st.setFaceExtrudeCavityGroupId(groupId);
}

async function commitCavitySteps(group: PanelGroup, steps: CavityStep[]): Promise<void> {
  useAppStore.getState().updatePanelGroup(group.id, { cavitySteps: steps });
  await requestRebuild(group.shapeId);
}

/** Baskın eksene yuvarlanmış birim normal. */
function axisNormal(n: Vec3): Vec3 {
  const i = maxAbsAxis(n), o: Vec3 = [0, 0, 0];
  o[i] = n[i] >= 0 ? 1 : -1;
  return o;
}
const axisLabelOf = (n: Vec3) => dominantAxisLabel({ x: n[0], y: n[1], z: n[2] });

function stepAnchorFrac(group: PanelGroup, anchor?: Vec3 | null): Vec3 | undefined {
  if (!anchor) return undefined;
  const parent = shapeById(group.shapeId);
  const body = parent ? bodyLocalBox(parent) : null;
  return body ? fracInCavity(body, anchor, true) : undefined;
}

/** Aynı yüzün adımı: eksen + taraf aynı, çıpalar YÜZ DÜZLEMİNDE yakın. Eksen bileşenine bakılmaz — yüz adımla yer değiştirir, sahnede tıklanan
 *  çıpa da onunla kayar (eski karşılaştırma %15'ten büyük adımdan sonra aynı yüzü tanımıyor, ikinci adım ham hacme takılıp etkisiz kalıyordu).
 *  Aynı sütunda birden çok adım varsa SON uygulanan alınır (görünen yüz onun sonucudur). `loose`: çıpasız adım her çıpayla eşleşir. */
function sameFaceStepIndex(steps: CavityStep[], f: { axis: number; side: 1 | -1 }, af: Vec3 | undefined, loose: boolean): number {
  const [ua, va] = [0, 1, 2].filter(a => a !== f.axis);
  const near = (a?: Vec3) => (!a || !af ? loose : Math.hypot(a[ua] - af[ua], a[va] - af[va]) < 0.15);
  for (let i = steps.length - 1; i >= 0; i--) {
    const g = stepFace(steps[i]);
    if (g.axis === f.axis && g.side === f.side && near(steps[i].anchorFrac)) return i;
  }
  return -1;
}

/** Aynı yüzün adımı varsa YERİNE yazılır; çıpası eskisinden kalır (adımlar ham hacimden sırayla uygulanır, yüzü ham konumunda bulmalı). */
function upsertCavityStepAt(steps: CavityStep[], step: CavityStep): CavityStep[] {
  const idx = sameFaceStepIndex(steps, stepFace(step), step.anchorFrac, true);
  if (idx < 0) return [...steps, step];
  const kept: CavityStep = { ...step, anchorFrac: steps[idx].anchorFrac ?? step.anchorFrac };
  return steps.map((s, i) => (i === idx ? kept : s));
}

async function executeCavityExtrude(groupId: string, faceNormal: Vec3, value: number, isFixed: boolean, anchor?: Vec3 | null): Promise<boolean> {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(value)) return false;
  const n = axisNormal(faceNormal);
  const step: CavityStep = {
    id: genId('cav'), faceNormal: n, axisLabel: axisLabelOf(n), value, isFixed, timestamp: Date.now(), anchorFrac: stepAnchorFrac(group, anchor),
  };
  const existing = group.cavitySteps || [];
  const next = upsertCavityStepAt(existing, step);
  if (!isFixed && Math.abs(value) < 0.01 && next.length === existing.length + 1) return false;
  await commitCavitySteps(group, next);
  return true;
}

/** Sahne oku (VolumeSceneExtrude): yüz ÇIPASIYLA adım. Fixed = o yüzün arkasındaki derinlik değer olur. Dyn = yüz ŞİMDİKİ yerinden değer kadar
 *  oynar: aynı yüzün önceki adımı varsa onunla birleşir (dyn toplanır, fixed ölçüsü değer kadar değişir, ref'in çözülmüş değerine eklenir);
 *  yoksa yeni adım yazılır (adımlar sırayla uygulandığından o da şimdiki yüzden başlar). */
export async function executeCavityExtrudeAt(groupId: string, faceNormal: Vec3, value: number, mode: 'dyn' | 'fixed', anchor?: Vec3 | null): Promise<boolean> {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(value)) return false;
  if (mode === 'fixed') return executeCavityExtrude(groupId, faceNormal, value, true, anchor);
  const n = axisNormal(faceNormal), f = stepFace({ faceNormal: n } as CavityStep), af = stepAnchorFrac(group, anchor);
  const steps = group.cavitySteps || [];
  const old = steps[sameFaceStepIndex(steps, f, af, false)];
  if (!old) return executeCavityExtrude(groupId, faceNormal, value, false, anchor);
  const isFixed = !old.refShapeId && old.isFixed;
  const v = r1((old.refShapeId ? old.resolvedValue ?? 0 : old.value) + value);
  const step: CavityStep = { id: old.id, faceNormal: n, axisLabel: axisLabelOf(n), value: v, isFixed, timestamp: Date.now(), anchorFrac: old.anchorFrac };
  await commitCavitySteps(group, !isFixed && Math.abs(v) < 0.01 ? steps.filter(s => s !== old) : steps.map(s => (s === old ? step : s)));
  return true;
}

export async function executeCavityExtrudeToReference(groupId: string, faceNormal: Vec3, ref: RefFacePick, anchor?: Vec3 | null): Promise<boolean> {
  const group = groupById(groupId);
  if (!group) return false;
  const n = axisNormal(faceNormal);
  const step: CavityStep = {
    id: genId('cav'), faceNormal: n, axisLabel: axisLabelOf(n), value: 0, isFixed: true, timestamp: Date.now(),
    refShapeId: ref.panelId, refFaceGroupIndex: ref.faceGroupIndex, refNormalWorld: ref.normalWorld, refPointWorld: ref.pointWorld,
    anchorFrac: stepAnchorFrac(group, anchor),
  };
  await commitCavitySteps(group, upsertCavityStepAt(group.cavitySteps || [], step));
  return true;
}

export function updateCavityStep(groupId: string, stepId: string, value: number): Promise<void> {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(value)) return Promise.resolve();
  return commitCavitySteps(group, (group.cavitySteps || []).map(s => (s.id === stepId ? { ...s, value } : s)));
}

export function deleteCavityStep(groupId: string, stepId: string): Promise<void> {
  const group = groupById(groupId);
  if (!group) return Promise.resolve();
  return commitCavitySteps(group, (group.cavitySteps || []).filter(s => s.id !== stepId));
}

/** Rozet: açık → pin → kilitli (GapMode); değer değişmez → rebuild yok. Son açık boşluk (pasif) pinlenemez / kilitlenemez. */
export function toggleGroupGapLock(groupId: string, k: number): void {
  const group = groupById(groupId);
  if (!group || k < 0 || k >= group.gaps.length) return;
  const gaps = cycleGapMode(group.gaps, k, group.count + 1);
  if (!gaps) return;
  useAppStore.getState().updatePanelGroup(groupId, { gaps });
}

export async function equalizeGroupGaps(groupId: string, _opts: { keepTargetGap?: boolean } = {}): Promise<void> {
  const group = groupById(groupId);
  if (!group) return;
  writeGroupGaps(group, equalGaps(boxSpan(group.cavity, group.axis), group.count, memberThicknessesOf(group)));
  await requestRebuild(group.shapeId);
}

/** Gruba ELLE yazılmış ad (boş / eski varsayılan "Shelf" · "Divider" sayılmaz). */
export const customGroupName = (g: Pick<PanelGroup, 'name' | 'kind'>): string => {
  const n = (g.name ?? '').trim();
  return n && n !== groupKindLabel(g.kind) ? n : '';
};
/** Grubun rolü (panel tipi): elle seçim, yoksa aracın varsayılanı (Accessories › Connector rules). */
export const groupPanelType = (g: Pick<PanelGroup, 'kind' | 'panelType'>): PanelTypeId => liveType(g.panelType) ?? surfaceRuleOf(g.kind === 'divider' ? 'divider' : 'shelf').def;
/** Grubun adı: elle ad yoksa ROLÜN adı ("Fixed shelf" · "Adjustable shelf" · "Divider") — rol değişince ad da değişir. */
export const groupName = (g: Pick<PanelGroup, 'name' | 'kind' | 'panelType'>): string => customGroupName(g) || panelTypeLabel(groupPanelType(g));

export function renamePanelGroup(groupId: string, name: string): void {
  const group = groupById(groupId);
  if (!group) return;
  useAppStore.getState().updatePanelGroup(groupId, { name });
  renameMemberVfs(group.memberVfIds, groupName({ ...group, name }));
}

export function deletePanelGroupWithMembers(groupId: string): void {
  const group = groupById(groupId);
  if (!group) return;
  removeMemberVfs(group.memberVfIds);
  useAppStore.getState().deletePanelGroup(groupId);
}

const boxKey = (b: CavityBox) => [...b.min, ...b.max].map(n => Math.round(n)).join('|');

export function syncPanelGroups(parentShapeId: string): void {
  const st = useAppStore.getState();
  const parent = shapeById(parentShapeId, st.shapes);
  if (!parent) return;
  const mine = st.panelGroups.filter(g => g.shapeId === parentShapeId);
  for (const g of mine) {
    // Kapak derzi kalmadıysa bağ düşer.
    if (g.doorBond && !doorJointForBond(g.doorBond, parent, st.shapes)) st.updatePanelGroup(g.id, { doorBond: undefined });
    const sol = solveGroup(g, parent, st.shapes, st.panelGroups);
    if (!sol) continue;
    const sameBox = boxKey(sol.cavity) === boxKey(g.cavity);
    const sameRegion = boxesKey(sol.region) === boxesKey(g.region || []);
    const sameGap = (x: GapSpec, i: number) => Math.abs(x.value - g.gaps[i].value) < 0.05 && x.locked === g.gaps[i].locked;
    const sameGaps = sol.gaps.length === g.gaps.length && sol.gaps.every(sameGap);
    // Referanslı hacim adımlarının çözülen değeri adıma yazılır.
    const rv = sol.cavityResolved || [];
    const withResolved = (cs: CavityStep) => {
      const r = rv.find(x => x.id === cs.id);
      return r && Math.abs((cs.resolvedValue ?? NaN) - r.value) > 0.05 ? { ...cs, resolvedValue: r.value } : cs;
    };
    const stepsPatch = rv.length && g.cavitySteps ? g.cavitySteps.map(withResolved) : null;
    const stepsChanged = !!stepsPatch && stepsPatch.some((cs, i) => cs !== g.cavitySteps![i]);
    if (!(sameBox && sameRegion && sameGaps && !stepsChanged)) {
      st.updatePanelGroup(g.id, { cavity: sol.cavity, region: sol.region, gaps: sol.gaps, ...(stepsChanged ? { cavitySteps: stepsPatch! } : {}) });
    }
    // Adet farkı yeni rebuild tetikler; o rebuild aynı n'i verir → döngü durur.
    if (g.targetGap != null && g.targetGap > 0) {
      const n = countForTargetGap(g, boxSpan(sol.cavity, g.axis), g.targetGap);
      if (n !== g.count) void setGroupCount(g.id, n, { keepTargetGap: true });
    }
  }
}

// ═══════════════════════════════════════════════════ 3. HIZLI GÖVDE ═══════════════════════════════════════════════════
/* HIZLI GÖVDE: gövde panelleri + taban + kayıtlar + arkalık tek seferde, tek tek yerleştirilmiş gibi; sonuç sıradan VF-panelleridir.
   Köşe birleşimi = VF sırası (önce yerleşen geçer); dört köşenin kısıtlarından topolojik sıra, çevrimde tercih sırası.
   Ayarlar gövdede (`parameters.quickBody`), parçalar VF.quickBody; yeniden uygulamada VF / panel id'leri korunur, gövde VF'leri öne yazılır.
   Kayıtlar (QuickBodyRails): panel var / yok ile ön / arka kayıt bağımsız. Panelliyken dikey kayıt panele dayanır, yatay kayıt panelin
   iç yüzüne istiflenir; `join` 'rail' ise kayıt panelden önce kurulur, panel kayıtta kısalır. Panelsiz yatay kayıt = yüzde şerit, dikey =
   ön / arka yüzde dik şerit. İki kayıt da yatayken köşe birleşimi seçilebilir. Arka kayıt ↔ kanallı arkalık (`backRel`): 'groove' kayıt
   arkalık sınırı, 'infront' kayıt arkalığın önünde. Çakma arkalıkta panel sınırdır.
   ADIM YOK: parçalara taşıma / extrude adımı yazılmaz. Konum = VF düzlemi (`stackDepth`: alt panel ayak / baza payı kadar yukarıda, çektirmeli
   kayıt / baza çektirme kadar içeride); boy = bölge kuralı (`quickBand`: ayak payı, baza ve dikey kayıt yüksekliği · `quickEdges`: panel uçları).
   Kurallar bölgeyle birlikte her regen'de çözülür → listede sıra değişince parça yeni bölgesine göre kurulur (sıra = birleşim). */
type QuickPanelKey = 'top' | 'left' | 'right' | 'bottom';
export const QUICK_PANEL_NAME: Record<QuickPanelKey, string> = { top: 'Top', left: 'Left', right: 'Right', bottom: 'Bottom' };
/** Kayıt parçası adları (liste). */
export const QUICK_RAIL_NAME = { topFront: 'Top front traverse', topRear: 'Top rear traverse', bottomFront: 'Bottom front traverse', bottomRear: 'Bottom rear traverse' } as const;
/** Köşe → (yatay panel, yan panel). */
const CORNER_PANELS: Record<CornerKey, [QuickPanelKey, QuickPanelKey]> = {
  tl: ['top', 'left'], tr: ['top', 'right'], bl: ['bottom', 'left'], br: ['bottom', 'right'],
};
/** Çevrimde ve eşitlikte tercih: yanlar önce (yanlar geçer). */
const PREFERRED: QuickPanelKey[] = ['left', 'right', 'top', 'bottom'];

/** Yüzde tam panel var mı. */
const facePanelOn = (cfg: QuickBodyConfig, face: 'top' | 'bottom'): boolean => railsOf(cfg, face).panel;
/** Etkin arka kayıt ↔ arkalık ilişkisi: yalnız KANALLI arkalıkta seçilir; çakma / arkalıksız → kayıt arka yüzde, sınır (groove). */
export const railBackRelOf = (cfg: QuickBodyConfig, face: 'top' | 'bottom'): RailBackRel =>
  cfg.back.enabled && cfg.back.placement === 'inner' ? railsOf(cfg, face).backRel : 'groove';
/** Yüzdeki kayıt sayısı (ön + arka; 'none' sayılmaz; panel sayılmaz). */
export const railCountOf = (r: QuickBodyRails): number => (r.front.kind !== 'none' ? 1 : 0) + (r.rear.kind !== 'none' ? 1 : 0);
/** Yüzün parça sayısı: panel + kayıtlar. */
export const facePartCountOf = (r: QuickBodyRails): number => (r.panel ? 1 : 0) + railCountOf(r);
/** Panel + arka kayıt + kanallı arkalık + kanal ilişkisi → arkalık kayıta girer, panel arkalık sınırı DEĞİL. */
const panelYieldsBackTo = (cfg: QuickBodyConfig, face: 'top' | 'bottom'): boolean => {
  const r = railsOf(cfg, face);
  // Arka dikey kayıt paneli geçiyorsa panel arka kenarda değildir → sınır değil (arkalık kayıta ya da gövde kenarına).
  return r.panel && r.rear.kind !== 'none'
    && (railPassesPanel(r, 'rear') || (cfg.back.enabled && cfg.back.placement === 'inner' && r.backRel === 'groove'));
};
/** Dikey kayıt aynı yüzdeki tam paneli GEÇİYOR mu (RailSpec.join 'rail'): kayıt yüz kenarına kadar, panel kayıtın yüzünde kısalır. */
export const railPassesPanel = (r: QuickBodyRails, pos: 'front' | 'rear'): boolean => r.panel && r[pos].kind === 'vertical' && r[pos].join === 'rail';

/** Panelsiz yüzde iki kayıt da yatay → köşe birleşimi seçilebilir; panel varsa köşeyi panel belirler. */
const railsBothHorizontal = (cfg: QuickBodyConfig, face: 'top' | 'bottom'): boolean => {
  const r = railsOf(cfg, face);
  return !r.panel && r.front.kind === 'horizontal' && r.rear.kind === 'horizontal';
};
/** Panelsiz yüzün köşeleri kilitli mi (kayıt yok / dikey kayıt var → yanlar geçer). */
const railsLockCorners = (cfg: QuickBodyConfig, face: 'top' | 'bottom') => !facePanelOn(cfg, face) && !railsBothHorizontal(cfg, face);

/** Panel ucunun izinli aralığı (cfg.ext): köşede geçen parça yalnız uzar, duran yalnız kısalır; boş köşede ve ön / arka uçta serbest. */
export function panelEdgeLimits(cfg: QuickBodyConfig, key: QuickPanelKey, dir: PanelEdgeDir): [number, number] {
  const j = effectiveJoins(cfg), isSide = key === 'left' || key === 'right';
  if (isSide && (dir === 'top' || dir === 'bottom')) {
    if (!facePartCountOf(railsOf(cfg, dir))) return [-Infinity, Infinity];
    const c = `${dir === 'top' ? 't' : 'b'}${key === 'left' ? 'l' : 'r'}` as CornerKey;
    return j[c] === 'side' ? [0, Infinity] : [-Infinity, 0];
  }
  if (!isSide && (dir === 'left' || dir === 'right')) {
    const c = `${key === 'top' ? 't' : 'b'}${dir === 'left' ? 'l' : 'r'}` as CornerKey;
    return j[c] === 'horiz' ? [0, Infinity] : [-Infinity, 0];
  }
  return [-Infinity, Infinity];
}
/** Panel ucunun ETKİN değeri: kayıtlı değer izinli aralığa kırpılır (köşe birleşimi sonradan değişse de parçalar iç içe girmez). */
export function panelEdgeValue(cfg: QuickBodyConfig, key: QuickPanelKey, dir: PanelEdgeDir): number {
  const [lo, hi] = panelEdgeLimits(cfg, key, dir);
  return Math.min(hi, Math.max(lo, panelEdgeOf(cfg, key, dir)));
}

/** Etkin arkalık referansı: seçilen parça (geçerliyse); yoksa kanallı arkalıkta arkalık sınırı olan arka kayıt; o da yoksa null. */
export function backRefOf(cfg: QuickBodyConfig): QuickBackRefKey | null {
  const rearRailOk = (face: 'top' | 'bottom') => railsOf(cfg, face).rear.kind !== 'none' && railBackRelOf(cfg, face) !== 'infront';
  const valid = (k: QuickBackRefKey) => (k === 'left' || k === 'right' ? true : k === 'top' || k === 'bottom' ? railsOf(cfg, k).panel
    : rearRailOk(k === 'topRear' ? 'top' : 'bottom'));
  if (!cfg.back.enabled || cfg.backRef === 'body') return null;
  if (cfg.backRef && valid(cfg.backRef)) return cfg.backRef;
  if (cfg.back.placement !== 'inner') return null;
  for (const face of ['top', 'bottom'] as const) {
    const r = railsOf(cfg, face);
    // Kayıt arkalık sınırı mı (pushRails rearBound ile aynı): panel yoksa, kanallı arkalıkta ya da kayıt paneli geçiyorsa.
    if (rearRailOk(face) && (!r.panel || railPassesPanel(r, 'rear') || r.backRel === 'groove')) return face === 'top' ? 'topRear' : 'bottomRear';
  }
  return null;
}

/** Etkin köşe birleşimleri: bazalıda alt köşeler ve kayıtlı yüz köşeleri 'side'; yalnız iki kayıt yatayken kullanıcı seçimi. */
export function effectiveJoins(cfg: QuickBodyConfig): Record<CornerKey, JoinPass> {
  const j = { ...cfg.joins };
  if (cfg.base === 'plinth' || railsLockCorners(cfg, 'bottom')) { j.bl = 'side'; j.br = 'side'; }
  if (railsLockCorners(cfg, 'top')) { j.tl = 'side'; j.tr = 'side'; }
  return j;
}
const RAIL_LOCK_WHY = 'no panel: the traverses sit between the sides — set both traverses to horizontal to change';
/** Kilitli köşeler ve nedeni (arayüz: köşe kareleri "fixed"). */
export function lockedCorners(cfg: QuickBodyConfig): Partial<Record<CornerKey, string>> {
  const out: Partial<Record<CornerKey, string>> = {};
  if (railsLockCorners(cfg, 'top')) out.tl = out.tr = RAIL_LOCK_WHY;
  if (cfg.base === 'plinth') out.bl = out.br = 'fixed in plinth mode (sides reach the floor)';
  else if (railsLockCorners(cfg, 'bottom')) out.bl = out.br = RAIL_LOCK_WHY;
  return out;
}

/** Köşe kısıtlarından panel sırası (Kahn; eşitlikte PREFERRED). Çevrim (fırıldak: her panel
 *  bir köşede geçer) → kalanlar tercih sırasıyla eklenir; sıranın veremediği köşeyi köşe ucu kaydı verir (bkz. KÖŞE DEĞİŞTİRME). */
function panelOrderFor(joins: Record<CornerKey, JoinPass>): QuickPanelKey[] {
  const before = new Map<QuickPanelKey, Set<QuickPanelKey>>(PREFERRED.map(k => [k, new Set<QuickPanelKey>()]));
  for (const c of Object.keys(CORNER_PANELS) as CornerKey[]) {
    const [h, s] = CORNER_PANELS[c];
    const [first, second] = joins[c] === 'side' ? [s, h] : [h, s];
    before.get(second)!.add(first);
  }
  const order: QuickPanelKey[] = []; const done = new Set<QuickPanelKey>();
  while (order.length < PREFERRED.length) {
    const next = PREFERRED.find(k => !done.has(k) && [...before.get(k)!].every(b => done.has(b)));
    if (next) { order.push(next); done.add(next); continue; }
    const k = PREFERRED.find(x => !done.has(x))!; order.push(k); done.add(k);
  }
  return order;
}

/** Tabanın alt panelin altında bıraktığı yükseklik (ayak / baza); düzde 0. AYAK VARSA (ayaklı taban ya da bazanın altında ayak) yükseklik
 *  ayağın AYAR ARALIĞINA kıstırılır — kütüphanede aralık sonradan değişse de Rebuild aralığın dışına çıkmaz. */
export function baseLiftOf(cfg: QuickBodyConfig): number {
  const h = cfg.base === 'plinth' ? cfg.plinth.height : cfg.base === 'legs' ? cfg.legs.height : 0;
  const legs = cfg.base === 'legs' || (cfg.base === 'plinth' && cfg.legs.count > 0);
  return legs ? clampLegHeight(resolveLeg(cfg.legs.legModelId), h) : h;
}
/** Hızlı gövde ayakları (plinthLegsOf ile aynı kural): kayıtlı set (yoksa ilk set); `ownLayout`'ta cfg değerleri. null = ayak yok. */
export function quickLegsOf(cfg: QuickBodyConfig, st = useAppStore.getState()): PlinthLegs | null {
  const on = cfg.base === 'legs' || (cfg.base === 'plinth' && cfg.legs.count > 0);
  if (!on) return null;
  const own: PlinthLegs = {
    count: (cfg.legs.count || 4) as 4 | 5 | 6, diameter: cfg.legs.diameter, side: cfg.legs.side, front: cfg.legs.front, rear: cfg.legs.rear, fifth: cfg.legs.fifth,
    legModelId: cfg.legs.legModelId ?? null, presetId: cfg.legs.presetId ?? null, ownLayout: cfg.legs.ownLayout ?? !!cfg.legs.custom,
  };
  return plinthLegsOf(own, st);
}

/* ───────── Ayak yerleşimi (gövde-yerel; ön = +Z) ───────── */
interface LegSpot { x: number; z: number }
/** 4 = köşeler; 5 = + merkez; 6 = + ön/arka ortası. `side/front/rear` = ayak MERKEZİNİN kenara mesafesi. */
export function legSpots(legs: Pick<BodyLegs, 'count' | 'side' | 'front' | 'rear' | 'fifth'>, W: number, D: number): LegSpot[] {
  const xl = legs.side, xr = W - legs.side, zf = D - legs.front, zb = legs.rear;
  const pts: LegSpot[] = [{ x: xl, z: zf }, { x: xr, z: zf }, { x: xl, z: zb }, { x: xr, z: zb }];
  if (legs.count === 5) pts.push({ x: W / 2, z: legs.fifth === 'front' ? zf : (zf + zb) / 2 });
  if (legs.count === 6) pts.push({ x: W / 2, z: zf }, { x: W / 2, z: zb });
  return pts;
}

/* ───────── Yerel bölge → VF ───────── */
export interface FaceCtx { body: Shape; eff: THREE.BufferGeometry; faces: FaceData[]; groups: CoplanarFaceGroup[]; W2L: THREE.Matrix4; box: THREE.Box3 }

/** Normali `n` olan (dot > 0.999) yüz grupları. */
const groupsFacing = (groups: CoplanarFaceGroup[], n: Vec3) => {
  const nv = new THREE.Vector3(...n);
  return groups.filter(g => g.normal.clone().normalize().dot(nv) > 0.999);
};

function faceGroupFor(ctx: FaceCtx, n: Vec3, seed: THREE.Vector3): CoplanarFaceGroup | null {
  const cands = groupsFacing(ctx.groups, n);
  if (!cands.length) return null;
  // Çentikli gövdede aynı normalli birden çok yüz: tohuma en yakın merkezli ve en büyük alanlı
  return cands.sort((a, b) => a.center.distanceTo(seed) - b.center.distanceTo(seed) || b.totalArea - a.totalArea)[0];
}

/** `buildFacePreview` ile aynı VF kurulumu (önizlemesiz). `stack` = üst üste VF: kontur ve tohum `depth` içeri, gerideki paneller kardeş değil. */
export function vfOnFace(
  ctx: FaceCtx, n: Vec3, seedLocal: THREE.Vector3, siblings: Shape[], name: string, stack?: { depth: number; baseVfId?: string }, strip?: RailStripSpec,
  railExt?: VirtualFace['railExt'], rules?: { band?: QuickBand; edges?: QuickEdge[]; /** bölge kutusu (kertik paneli — VirtualFace.regionClip) */ clip?: VirtualFace['regionClip'] },
): VirtualFace | null {
  const group = faceGroupFor(ctx, n, seedLocal); if (!group) return null;
  const contour = computeFaceComponentContour(ctx.faces, group.faceIndices, seedLocal, group.normal); if (!contour) return null;
  let corners = contour.corners, seedAt = seedLocal, sibs = siblings;
  if (stack) {
    const nOut = group.normal.clone().normalize(), sh = nOut.clone().multiplyScalar(-stack.depth);
    corners = corners.map(c => c.clone().add(sh)); seedAt = seedLocal.clone().add(sh);
    const plane = seedAt.dot(nOut.clone().multiplyScalar(-1));
    sibs = siblings.filter(p => !panelBehindStackPlane(p, nOut, plane)).map(p => ({ ...p, __pierceObstacle: true } as Shape));
  }
  // Uç kuralıyla bu yüzün düzlemini aşan kardeş (hızlı gövde: `__quickOut` yönleri) yüzü yalnız deler → gerçek engel.
  const nFace = group.normal.clone().normalize();
  sibs = sibs.map(p => { const o = (p as { __quickOut?: Vec3[] }).__quickOut; return o?.some(d => new THREE.Vector3(...d).normalize().dot(nFace) > 0.7) ? { ...p, __pierceObstacle: true } as Shape : p; });
  // Kayıt şeridi bölgenin TAM şeklinden kırpılır (motor regen'i de railStrip'i fit sayar).
  const region = computeFreeRegionLocal(corners, group.normal, seedAt, sibs, ctx.W2L, ctx.body.id, undefined, undefined, !!strip);
  // Yüzde serbest yer yok (orada zaten bir panel var — ör. elle konmuş yan): parça KURULMAZ (üstüne ikinci panel gelmez).
  if (!region || region.polygon.length < 3) return null;
  const nrm = group.normal.clone().normalize();
  const to3D = (px: number, py: number) => fromPlaneUV(region.u, region.v, nrm, px, py, region.planeN);
  const anchor = to3D(region.anchor.x, region.anchor.y);
  let polygon = region.polygon, center = seedAt;
  if (strip) {
    // KAYIT ŞERİDİ: konturun bağlı kenarından şerit (Geometry.clipRegionToRailStrip); şeride yer kalmadıysa parça kurulmaz.
    const clip = clipRegionToRailStrip(region.polygon, corners.map(c => toUV(c, region.u, region.v)), strip, region.u, region.v, toUV(seedAt, region.u, region.v));
    if (!clip) return null;
    polygon = clip.polygon; center = to3D(clip.center.x, clip.center.y);
  }
  // DİKEY KAYIT UÇ AYARI (VirtualFace.railExt): yüz konturunun ucuna göre uzar / kısalır — motor regen'i hedefe yeniden ölçer.
  let verts3 = applyRailExt(polygon.map(p => to3D(p.x, p.y)), corners, nrm, railExt);
  // DOĞAL KURALLAR (hızlı gövde): bant + uç ayarı — motor regen'i de aynı sırayla uygular (regenerateParentFaceShapeVF).
  if (rules?.band) { verts3 = applyQuickBand(verts3, corners, rules.band); center = seedIntoBand(center, verts3, rules.band); }
  if (rules?.clip) verts3 = applyRegionClip(verts3, rules.clip);
  if (rules?.edges?.length) verts3 = applyQuickEdges(verts3, rules.edges);
  return {
    id: genId('vf'), shapeId: ctx.body.id,
    normal: vec3(nrm), center: vec3(center),
    vertices: verts3.map(p => vec3(p)),
    description: name, hasPanel: true, parentFaceShape: true, touchingSiblingIds: region.touchingSiblingIds, sideRelations: region.sideRelations,
    faceGroupDescriptor: createFaceDescriptor(ctx.faces[contour.seedFi], ctx.eff),
    doorBound: true, backBound: true,
    ...(stack ? { stackDepth: stack.depth, ...(stack.baseVfId ? { stackBaseVfId: stack.baseVfId } : {}) } : {}),
    ...(strip ? { railStrip: strip } : {}),
    ...(railExt?.length ? { railExt } : {}),
    ...(rules?.band ? { quickBand: rules.band } : {}),
    ...(rules?.clip ? { regionClip: rules.clip } : {}),
    ...(rules?.edges?.length ? { quickEdges: rules.edges } : {}),
    // Dikdörtgen olmayan yüz (L gövdenin üstü / altı): panel yüzün şeklini alır — yoksa kutu çentiğin üstünde boşlukta kalır.
    ...(contour.corners.length > 4 && !strip ? { fitFaceShape: true } : {}),
    ...({ regionAnchor: vec3(anchor) } as Record<string, unknown>),
  };
}

/* ───────── KAYIT KENARLARI ─────────
   Üst / alt yüz konturunun kenarları rol alır (Geometry.edgeRoles). Her ön kenara ön kayıt, her arka kenara arka kayıt.
   Dışbükey köşede komşu damgasıyla keser; içbükey köşede önce yerleşen kayıt sonra gelenin altına kadar uzar (t×t boşluk kalmaz). */
interface RailEdge extends EdgeRole {
  /** Kenarın üstüne oturduğu düşey gövde yüzü (eksen-hizalı ise dikey kayıt buraya); yoksa null. */
  face: BodyFace | null;
  /** Kenar orta noktasının yüksekliği (yüz düzlemi). */
  y: number;
  prev: EdgeRole; next: EdgeRole;
  /** Kenarın başındaki / sonundaki köşe içbükey mi (iç köşe). */
  startConcave: boolean; endConcave: boolean;
}
function railEdgesOf(ctx: FaceCtx, n: Vec3, seed: THREE.Vector3): RailEdge[] {
  const group = faceGroupFor(ctx, n, seed); if (!group) return [];
  const contour = computeFaceComponentContour(ctx.faces, group.faceIndices, seed, group.normal); if (!contour) return [];
  const poly = cleanPoly(contour.corners.map(c => ({ x: c.x, y: c.z })));
  if (poly.length < 3) return [];
  const yOf = (p: Pt) => { const c = contour.corners.reduce((b, q) => (Math.hypot(q.x - p.x, q.z - p.y) < Math.hypot(b.x - p.x, b.z - p.y) ? q : b)); return c.y; };
  const facing = bodyFrontAxis(ctx.body).facing;
  // Rol: kenar ortasından 1 mm gövdenin içine (yüz düzleminden) inilerek eş-normalli düşey gövde yüzü aranır.
  const edges = edgeRoles(poly, facing, (mid, en) => bodyFaceAt(ctx.body, [mid.x, yOf(mid) - n[1], mid.y], en)?.role ?? null);
  const m = edges.length; if (m < 3) return [];
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a.x * b.y - b.x * a.y; }
  const ccw = area > 0;
  const concaveAt = (e0: EdgeRole, e1: EdgeRole) => { const cr = e0.d.x * e1.d.y - e0.d.y * e1.d.x; return Math.abs(cr) > 1e-6 && (cr > 0) !== ccw; };
  return edges.map((e, i) => {
    const prev = edges[(i - 1 + m) % m], next = edges[(i + 1) % m];
    const y = yOf(e.mid);
    return { ...e, face: bodyFaceAt(ctx.body, [e.mid.x, y - n[1], e.mid.y], e.n), y, prev, next, startConcave: concaveAt(prev, e), endConcave: concaveAt(e, next) };
  });
}

export async function slabOf(verts: Vec3[], normal: Vec3, t: number): Promise<{ rp: unknown; geo: THREE.BufferGeometry } | null> {
  const rp = await createPanelFromVirtualFace(verts, normal, t);
  if (!rp) return null;
  return { rp, geo: convertReplicadToThreeGeometry(rp) };
}

/** Panel şekli; `prev` verilirse aynı id ve ok yönü korunur (yeniden uygulama). */
export function panelShape(body: Shape, vf: VirtualFace, vfIndex: number, geo: THREE.BufferGeometry, rp: unknown, t: number, extra: Record<string, unknown>, prev?: Shape): Shape {
  const size = localBboxOf(geo)!.getSize(new THREE.Vector3());
  const s = [size.x, size.y, size.z]; const [def, alt] = [0, 1, 2].sort((a, b) => s[a] - s[b]).slice(1).sort((a, b) => a - b);
  return {
    id: prev?.id ?? genId('panel-vf'), type: 'panel', position: [...body.position] as Vec3, rotation: body.rotation, scale: [...body.scale] as Vec3,
    color: '#ffffff', geometry: geo, replicadShape: rp,
    parameters: {
      width: s[def], height: s[alt], depth: t, parentShapeId: body.id, faceIndex: -(vfIndex + 1), virtualFaceId: vf.id,
      arrowRotated: !!prev?.parameters?.arrowRotated, panelThickness: t, ...extra,
      // Çizim adımları (Drawing › yüze uygula) parça yeniden kurulurken korunur: yüz çapasına bağlıdırlar, yeni ölçüde yeniden çözülürler.
      ...(prev?.parameters?.sketchFeatures?.length ? { sketchFeatures: prev.parameters.sketchFeatures } : {}),
    },
  } as Shape;
}

/** Gövdede saklı hızlı gövde ayarları (yoksa null). */
export const quickBodyOf = (body: Shape | undefined | null): QuickBodyConfig | null => (body?.parameters?.quickBody as QuickBodyConfig | undefined) ?? null;
/** Gövdenin hızlı gövde parçası olan VF'leri (liste sırasıyla). */
export const quickBodyVfsOf = (bodyId: string | null | undefined, vfs = useAppStore.getState().virtualFaces): VirtualFace[] =>
  bodyId ? vfs.filter(f => f.shapeId === bodyId && !!f.quickBody) : [];
const quickBackGroupsOf = (bodyId: string) => useAppStore.getState().backGroups.filter(g => g.shapeId === bodyId && g.quickBody);

/** Hızlı gövdenin kurduğu her şeyi kaldırır: parça panelleri + VF'leri, ayaklar, kurduğu arkalık. Ayarlar gövdede kalır. */
/** `roots` içindeki bölünmüş hızlı gövde parçalarının anahtarsız öteki parçaları. */
function splitTwinsOf(roots: VirtualFace[], all: VirtualFace[]): VirtualFace[] {
  const keys = new Set(roots.filter(v => v.split).map(v => `${v.shapeId}|${v.split!.root}`));
  return keys.size ? all.filter(f => !f.quickBody && !!f.split && keys.has(`${f.shapeId}|${f.split.root}`)) : [];
}
export function removeQuickBody(shapeId: string): void {
  const st = useAppStore.getState();
  const vfs = quickBodyVfsOf(shapeId, st.virtualFaces);
  for (const back of quickBackGroupsOf(shapeId)) deleteBackGroupWithMembers(back.id);
  removeQuickBodyPlinth(shapeId);
  if (!vfs.length) return;
  // Sonradan bölünmüş parçanın öteki parçaları (ModuleTools › Panel bölme; hızlı gövde anahtarı taşımazlar) gövdeyle birlikte gider.
  const vfIds = new Set([...vfs, ...splitTwinsOf(vfs, st.virtualFaces)].map(v => v.id));
  const panelIds = new Set([...vfIds].map(id => panelOfVf(id, st.shapes)?.id).filter((id): id is string => !!id));
  useAppStore.setState(s => ({
    virtualFaces: s.virtualFaces.filter(f => !vfIds.has(f.id)),
    shapes: s.shapes.filter(x => !panelIds.has(x.id)),
    selectedPanelRow: typeof s.selectedPanelRow === 'string' && vfIds.has(s.selectedPanelRow.replace(/^vf-/, '')) ? null : s.selectedPanelRow,
  }));
}

const neg = (n: Vec3): Vec3 => [-n[0], -n[1], -n[2]];

/* ───────── SIRA = BİRLEŞİM ─────────
   Köşede hangi parça geçer sorusunun tek kaynağı VF sırasıdır (önce yerleşen geçer). Listede sıra elle değişince kayıtlı köşe ayarı sıradan
   okunup güncellenir (syncQuickBodyJoins); revizyonda (yeniden uygulama) kullanıcının sırası korunur, yalnız ayarın gerektirdiği
   ilişkiler zorlanır (orderQuickParts). */
const partBase = (k: QuickBodyPart): QuickBodyPartBase => String(k).split('#')[0] as QuickBodyPartBase;
/** Köşenin yatay tarafını temsil eden parçalar: tam panelli yüzde panel + paneli geçen kayıtlar; panelsiz yüzde bütün kayıtlar. */
function faceGroupBases(cfg: QuickBodyConfig, face: 'top' | 'bottom'): QuickBodyPartBase[] {
  const r = railsOf(cfg, face), rails = (['Front', 'Rear'] as const).map(p => `${face}${p}` as QuickBodyPartBase);
  if (!r.panel) return rails;
  return [face, ...(['front', 'rear'] as const).filter(p => railPassesPanel(r, p)).map(p => `${face}${p === 'front' ? 'Front' : 'Rear'}` as QuickBodyPartBase)];
}
/** Köşe birleşimleri LİSTEDEKİ sıradan: köşenin iki tarafı da kuruluysa önce gelen geçer. Kilitli köşe ve tarafı eksik köşe kayıtlı kalır. */
function joinsFromOrder(bodyId: string, cfg: QuickBodyConfig, vfs = useAppStore.getState().virtualFaces): Record<CornerKey, JoinPass> {
  const out = { ...cfg.joins }, locked = lockedCorners(cfg);
  const list = quickBodyVfsOf(bodyId, vfs);
  const firstOf = (bases: QuickBodyPartBase[]) => { const i = list.findIndex(v => bases.includes(partBase(v.quickBody!))); return i < 0 ? null : i; };
  for (const c of Object.keys(CORNER_PANELS) as CornerKey[]) {
    if (locked[c]) continue;
    const [h, sd] = CORNER_PANELS[c];
    // Yüzün temsilcisi: panel varsa panelin kendisi (paneli geçen kayıt panelden önce durur ama köşeyi panel belirler).
    const hi = firstOf(railsOf(cfg, h as 'top' | 'bottom').panel ? [h] : faceGroupBases(cfg, h as 'top' | 'bottom')), si = firstOf([sd]);
    if (hi == null || si == null) continue;
    const over = list[hi].cornerEnds?.find(e => e.at === list[si].id);   // köşe ucu kaydı sıradan önce gelir
    out[c] = (over ? over.pass : hi < si) ? 'horiz' : 'side';
  }
  return out;
}
/** Listede sıra elle değişti: köşe ayarı sıradan okunur, değiştiyse gövdeye yazılır (köşe kareleri ve sonraki revizyon gerçek sırayı görsün). */
export function syncQuickBodyJoins(bodyId: string): boolean {
  const st = useAppStore.getState(), body = shapeById(bodyId, st.shapes), cfg = quickBodyOf(body);
  if (!body || !cfg) return false;
  const j = joinsFromOrder(bodyId, cfg, st.virtualFaces);
  if ((Object.keys(j) as CornerKey[]).every(c => j[c] === cfg.joins[c])) return false;
  st.updateShape(bodyId, { parameters: { ...body.parameters, quickBody: { ...cfg, joins: j } } } as Partial<Shape>);
  return true;
}
/** Kurulum sırası: öncelik = kullanıcının önceki sırası (yeni parça şablondaki öncülünün ardına); `mustPrecede` (ayarın gerektirdiği: köşe
 *  kareleri, paneli geçen kayıt panelden önce, panele dayanan kayıt panelden ve yanlardan sonra, baza en sonda) Kahn ile zorlanır. */
function orderQuickParts(tmpl: QuickBodyPart[], prevOrder: QuickBodyPart[], mustPrecede: Array<[QuickBodyPart, QuickBodyPart]>): QuickBodyPart[] {
  const rank = new Map<QuickBodyPart, number>(); let last = -1, k = 0;
  for (const key of tmpl) {
    const i = prevOrder.indexOf(key);
    if (i >= 0) { rank.set(key, i); last = i; k = 0; } else rank.set(key, last + (++k) * 1e-3);
  }
  const before = new Map<QuickBodyPart, Set<QuickBodyPart>>(tmpl.map(x => [x, new Set<QuickBodyPart>()]));
  for (const [a, b] of mustPrecede) if (a !== b && before.has(a) && before.has(b)) before.get(b)!.add(a);
  const out: QuickBodyPart[] = [], done = new Set<QuickBodyPart>();
  const byRank = (list: QuickBodyPart[]) => [...list].sort((a, b) => rank.get(a)! - rank.get(b)! || tmpl.indexOf(a) - tmpl.indexOf(b))[0];
  while (out.length < tmpl.length) {
    const left = tmpl.filter(x => !done.has(x));
    const free = left.filter(x => [...before.get(x)!].every(b => done.has(b)));
    const next = byRank(free.length ? free : left);     // çevrim: kalanlardan öncelik sırasıyla
    out.push(next); done.add(next);
  }
  return out;
}

/* ───────── KÖŞE DEĞİŞTİRME ─────────
   İki panel L köşede buluşuyorsa (hiçbiri ötekinin dış yüzünü aşmıyor) hangisinin GEÇTİĞİ sonradan değişebilir: sahnedeki köşe düğmesi
   (ModuleTools › CornerSwapLayer). Panelin nasıl yerleştiği önemsizdir: hızlı gövde, elle panel, raf, dikme. Biri ötekinin yüzünü aşıyorsa
   (T birleşim: dikme rafın üstüne de çıkıyor) köşe değildir.
   YOL: 1) listedeki sıra değişir — birbirine değen öteki çiftlerin sırası korunur, yalnız bu köşe döner; 2) sonuç ölçülür: köşe istenen gibi
   çıkmadıysa (panelin doğal ucu daha uzakta; dört köşe fırıldak gibi döndüğü için tek sıraya sığmıyor) iki uca `cornerEnds` yazılır;
   3) o da olmadıysa her şey eski haline döner. */
const withCornerEnd = (vf: VirtualFace, e: CornerEnd): VirtualFace => ({ ...vf, cornerEnds: [...(vf.cornerEnds ?? []).filter(x => x.at !== e.at), e] });
export interface CornerJoint {
  key: string;
  /** köşeden geçen · ona dayanan parça (VF kimlikleri; panelsiz üst / altta ön + arka kayıt birlikte) */ pass: string[]; butt: string[];
  /** geçenin · dayananın köşedeki uç yönü (gövde-yerel birim yön) */ passDir: Vec3; buttDir: Vec3;
  /** köşe bloğu: iki kalınlığın kesişimi, birleşim boyunca */ box: CavityBox;
}
interface SlabEnd { axis: number; side: 1 | -1; at: number; lo: Vec3; hi: Vec3 }
const _slabEnds = new WeakMap<THREE.BufferGeometry, SlabEnd[]>();
/** Levhanın eksene dik düz yüzleri (uçları ve iki geniş yüzü), köşe kapsamlarıyla. */
function slabEndsOf(geo: THREE.BufferGeometry): SlabEnd[] {
  let out = _slabEnds.get(geo);
  if (out) return out;
  const { faces, groups } = getFacesAndGroups(geo);
  out = groups.flatMap(g => {
    const axis = g.isCurved || !isFlatNormal(g.normal) ? -1 : maxAbsAxis(vec3(g.normal)), b = new THREE.Box3();
    if (axis < 0) return [];
    for (const i of g.faceIndices) for (const v of faces[i].vertices) b.expandByPoint(v);
    return [{ axis, side: g.normal.getComponent(axis) > 0 ? 1 : -1, at: g.center.getComponent(axis), lo: vec3(b.min), hi: vec3(b.max) } as SlabEnd];
  });
  _slabEnds.set(geo, out);
  return out;
}
/** Köşesi değiştirilebilen panel: düz duran gövde paneli ya da raf / dikme. Kendi kuralıyla biçimlenenler (kertik, baza, kayıt, çekmece) girmez. */
const swappable = (p: Shape, vf: VirtualFace | undefined, rails: boolean): vf is VirtualFace => !!vf && !isDoorPanel(p) && !isBackPanel(p) && !p.parameters?.curved
  && !panelHasRotation(p) && !vf.notch && !vf.slopedBack && !vf.drawerPart && (!vf.quickBody || vf.quickBody.split('#')[0] in QUICK_PANEL_NAME || (rails && !!vf.railStrip));
/** Gövdenin değiştirilebilir köşeleri. */
export function cornerJointsOf(bodyId: string, st: Pick<ReturnType<typeof useAppStore.getState>, 'shapes' | 'virtualFaces'> = useAppStore.getState()): CornerJoint[] {
  const cfg = quickBodyOf(shapeById(bodyId, st.shapes)), locked = cfg ? lockedCorners(cfg) : {}, tol = 0.6;
  const slabs = childPanelsOf(bodyId, st.shapes).flatMap(p => {
    const vf = vfOfPanel(p, st.virtualFaces), geo = outlineGeometry(p);
    if (!geo || !swappable(p, vf, true)) return [];
    const ends = slabEndsOf(geo), thin = maxAbsAxis(vf.normal), of = (s: 1 | -1) => ends.filter(e => e.axis === thin && e.side === s).map(e => e.at);
    return ends.length ? [{ vf, thin, t0: Math.min(...of(-1)), t1: Math.max(...of(1)), ends: ends.filter(e => e.axis !== thin), rail: !!vf.railStrip }] : [];
  });
  const out: CornerJoint[] = [];
  for (const P of slabs) for (const e of P.ends) for (const Q of slabs) {
    if (Q === P || Q.thin !== e.axis || Q.thin === P.thin || Math.abs(e.at - (e.side > 0 ? Q.t1 : Q.t0)) > tol) continue;
    for (const q of Q.ends) {
      if (q.axis !== P.thin || Math.abs(q.at - (q.side > 0 ? P.t0 : P.t1)) > tol) continue;
      const a = 3 - e.axis - q.axis, lo = Math.max(e.lo[a], q.lo[a]), hi = Math.min(e.hi[a], q.hi[a]), long = Math.max(e.hi[a] - e.lo[a], q.hi[a] - q.lo[a]);
      const rails = P.rail || Q.rail;
      if (hi - lo < 10 || (!rails && hi - lo < 0.6 * long)) continue;   // kısa bir kenar boyunca değiyor: köşe değil, çentik
      const box: CavityBox = { min: [0, 0, 0], max: [0, 0, 0] };
      box.min[a] = lo; box.max[a] = hi;
      box.min[P.thin] = P.t0; box.max[P.thin] = P.t1; box.min[Q.thin] = Q.t0; box.max[Q.thin] = Q.t1;
      const dir = (x: SlabEnd): Vec3 => { const v: Vec3 = [0, 0, 0]; v[x.axis] = x.side; return v; };
      out.push({ key: `${[P.vf.id, Q.vf.id].sort().join('|')}|${dir(e).map((v, k) => v + dir(q)[k]).join()}`, pass: [P.vf.id], butt: [Q.vf.id], passDir: dir(e), buttDir: dir(q), box });
    }
  }
  if (!cfg) return out.filter(j => ![...j.pass, ...j.butt].some(id => slabs.find(s => s.vf.id === id)!.rail));
  // KAYITLI YÜZ (panelsiz): ön ve arka kayıt köşeyi birlikte tutar, tek düğme; kilitli köşede (ayar izin vermiyor) düğme yok.
  const railOf = (ids: string[]) => slabs.find(s => s.vf.id === ids[0] && s.rail), merged = new Map<string, CornerJoint>();
  return out.filter(j => {
    const r = railOf(j.pass) ?? railOf(j.butt); if (!r) return true;
    const face = String(r.vf.quickBody).startsWith('top') ? 'top' : 'bottom', side = railOf(j.pass) ? 'butt' : 'pass', rail = side === 'butt' ? 'pass' : 'butt';
    const sideKey = slabs.find(s => s.vf.id === j[side][0])!.vf.quickBody?.split('#')[0];
    if ((sideKey !== 'left' && sideKey !== 'right') || !railsBothHorizontal(cfg, face) || locked[`${face[0]}${sideKey[0]}` as CornerKey]) return false;
    const key = `${face}|${j[side][0]}`, had = merged.get(key);
    if (!had) { j.key = `rails|${key}`; merged.set(key, j); return true; }
    had[rail].push(...j[rail]);
    for (const k of [0, 1, 2]) { had.box.min[k] = Math.min(had.box.min[k], j.box.min[k]); had.box.max[k] = Math.max(had.box.max[k], j.box.max[k]); }
    return false;
  });
}
/** Köşede `first` geçsin diye yeni liste sırası (VF kimlikleri); öteki değen çiftler bozulmadan olmuyorsa null. Satır = grup ya da panel. */
function orderForCorner(bodyId: string, first: string[], second: string[], st = useAppStore.getState()): string[] | null {
  const body = shapeById(bodyId, st.shapes)!, vfs = st.virtualFaces.filter(f => f.shapeId === bodyId);
  const unitOf = (f: VirtualFace) => f.groupId ?? f.doorGroupId ?? f.backGroupId ?? f.id, units = [...new Set(vfs.map(unitOf))], rank = new Map(units.map((u, i) => [u, i]));
  const unitOfId = new Map(vfs.map(f => [f.id, unitOf(f)])), A = new Set(first.map(id => unitOfId.get(id)!)), B = new Set(second.map(id => unitOfId.get(id)!));
  if ([...A].some(u => B.has(u))) return null;
  const boxes = vfs.flatMap(f => { const p = f.doorGroupId ? undefined : panelOfVf(f.id, st.shapes), b = p && panelLocalBox(p, body); return b ? [{ f, u: unitOf(f), b }] : []; });
  /** [önce, sonra]: istenen köşe + değen çiftlerin bugünkü sırası. `turned` = sırası köşe ucu kaydıyla ters çevrilmiş çiftler: yeni sıra onları da
   *  karşılayabiliyorsa karşılar, yoksa kayıtları yeter. */
  const pairs: Array<[string, string]> = [...A].flatMap(a => [...B].map((b): [string, string] => [a, b])), turned: Array<[string, string]> = [];
  // Hızlı gövdenin köşe çifti (yan ↔ üst / alt) uç payı yüzünden değmese de çifttir: sırası dönerse kayıtlı köşe ayarı da dönerdi.
  const side = (f: VirtualFace) => /^(left|right)/.test(f.quickBody!), quickPair = (a: VirtualFace, b: VirtualFace) => !!a.quickBody && !!b.quickBody && side(a) !== side(b);
  for (const x of boxes) for (const y of boxes) {
    if (rank.get(x.u)! >= rank.get(y.u)!) continue;
    if (!quickPair(x.f, y.f) && ![0, 1, 2].every(k => Math.min(x.b.max[k], y.b.max[k]) - Math.max(x.b.min[k], y.b.min[k]) > -0.6)) continue;
    if ((A.has(x.u) && B.has(y.u)) || (B.has(x.u) && A.has(y.u))) {
      // Gruptaki ÖTEKİ raf / dikme de bu panele değiyor: satır yer değiştirse o da bozulurdu → yalnız bu köşenin uçları yazılır.
      if (![x.f.id, y.f.id].every(id => first.includes(id) || second.includes(id))) return null;
      continue;
    }
    if (x.f.cornerEnds?.find(e => e.at === y.f.id)?.pass === false) turned.push([y.u, x.u]); else pairs.push([x.u, y.u]);
  }
  const without = (s: Set<string>) => units.filter(u => !s.has(u)), put = (rest: string[], at: number, s: Set<string>) => [...rest.slice(0, at), ...units.filter(u => s.has(u)), ...rest.slice(at)];
  // Önce tek hareket: geçen, dayananın hemen önüne · ya da dayanan, geçenin hemen ardına. Olmuyorsa ilişkilerden yeni sıra (Kahn).
  const ra = without(A), rb = without(B);
  const moves = [put(ra, Math.min(...[...B].map(u => ra.indexOf(u))), A), put(rb, Math.max(...[...A].map(u => rb.indexOf(u))) + 1, B)];
  const solve = (rules: Array<[string, string]>): string[] | null => {
    const easy = moves.find(o => rules.every(([a, b]) => o.indexOf(a) < o.indexOf(b))); if (easy) return easy;
    const left = [...units], got: string[] = [];
    while (left.length) {
      const i = left.findIndex(u => !rules.some(([a, b]) => b === u && left.includes(a)));
      if (i < 0) return null;
      got.push(...left.splice(i, 1));
    }
    return got;
  };
  const order = solve([...pairs, ...turned]) ?? solve(pairs); if (!order) return null;
  return order.flatMap(u => vfs.filter(f => unitOf(f) === u).map(f => f.id));
}
/** Köşeyi değiştirir: dayanan parça geçer. `onOrder` = yeni sıra yazıldı (üretim sürüyor). Olmadıysa dolap eski halindedir → false. */
export async function swapCornerJoint(bodyId: string, j: CornerJoint, onOrder?: () => Promise<void>): Promise<boolean> {
  const { withEngineSession, whenBodySettled } = await import('./PanelEngine');   // PanelEngine bu dosyayı içe aktarır → dinamik (döngü yok)
  return withEngineSession('Changing the corner', async () => {
    const { virtualFaces: vfs0, panelGroups: groups0, shapes: shapes0 } = useAppStore.getState(), first = j.butt, second = j.pass;
    const build = async () => { await requestRebuild(bodyId); await whenBodySettled(bodyId); };
    const done = () => cornerJointsOf(bodyId).some(x => first.every(id => x.pass.includes(id)) && second.every(id => x.butt.includes(id)) && vdot(x.passDir, j.buttDir) > 0.9 && vdot(x.buttDir, j.passDir) > 0.9);
    const dirOf = (id: unknown): Vec3 | null => (first.includes(id as string) ? j.buttDir : second.includes(id as string) ? j.passDir : null);
    /** Köşenin iki ucunun kaydı: `on` → yazılır, değilse silinir. Ucu artık köşe belirler: o uca verilmiş uzatma / kısaltma adımı düşer. */
    const writeEnds = (on: boolean) => useAppStore.setState(s => ({
      virtualFaces: s.virtualFaces.map(f => {
        const dir = dirOf(f.id), pass = first.includes(f.id), others = pass ? second : first;
        if (dir && on) return others.reduce((v: VirtualFace, at) => withCornerEnd(v, { dir: [...dir], at, pass }), f);
        return dir && f.cornerEnds?.some(e => others.includes(e.at)) ? { ...f, cornerEnds: f.cornerEnds.filter(e => !others.includes(e.at)) } : f;
      }),
      ...(on ? { shapes: s.shapes.map(p => {
        const dir = dirOf(p.parameters?.virtualFaceId), steps = p.parameters?.extrudeSteps as Array<{ faceNormal: Vec3 }> | undefined;
        const keep = dir && steps?.filter(x => vdot(x.faceNormal, dir) < 0.9);
        return keep && keep.length < steps!.length ? { ...p, parameters: { ...p.parameters, extrudeSteps: keep } } : p;
      }) } : {}),
    }));
    const order = orderForCorner(bodyId, first, second);
    writeEnds(!order);
    if (order) useAppStore.getState().setVirtualFaceOrder(bodyId, order);
    await onOrder?.();
    await build();
    if (order && !done()) { writeEnds(true); await build(); }
    const ok = done();
    if (ok) syncQuickBodyJoins(bodyId);
    else {
      const old = new Map(vfs0.map(f => [f.id, f])), ids = vfs0.filter(f => f.shapeId === bodyId).map(f => f.id);
      useAppStore.getState().setVirtualFaceOrder(bodyId, ids);
      useAppStore.setState(s => ({
        virtualFaces: s.virtualFaces.map(f => (f.shapeId === bodyId ? { ...f, cornerEnds: old.get(f.id)?.cornerEnds } : f)),
        panelGroups: s.panelGroups.map(g => ({ ...g, createdAt: groups0.find(x => x.id === g.id)?.createdAt ?? g.createdAt })),
        shapes: s.shapes.map(p => (dirOf(p.parameters?.virtualFaceId) ? { ...p, parameters: shapeById(p.id, shapes0)?.parameters ?? p.parameters } : p)),
      }));
      await build();
    }
    return ok;
  });
}

/* ───────── Ana akış ───────── */
/** Gövdedeki kurulum işareti (`parameters.quickBodyRules`): 2 = adımsız şablon (kurallar VF'de). Yoksa eski, adımlı kurulum. */
const QUICK_BODY_RULES = 2;
interface QuickBodyResult { panelCount: number; backCreated: boolean; warnings: string[] }

/** `keepParts` (kertik eşitlemesi — NotchService): yalnız ZATEN KURULU parçalar yeni gövde şekline oturtulur; kullanıcının sildiği parça / arkalık
 *  geri gelmez. */
interface QuickBodyApplyOpts { keepParts?: boolean }
export async function applyQuickBody(shapeId: string, cfg: QuickBodyConfig, opts: QuickBodyApplyOpts = {}): Promise<QuickBodyResult | null> {
  // Hızlı gövde birkaç zincirleme üretimden oluşur (paneller → arkalık → baza …): tek motor oturumu → durum çubuğu tek parça ilerler.
  const { withEngineSession, whenBodySettled } = await import('./PanelEngine');   // PanelEngine bu dosyayı içe aktarır → dinamik (döngü yok)
  return withEngineSession('Building cabinet', async () => {
    const res = await applyQuickBodyInner(shapeId, cfg, opts);
    // Arkalık gibi yeni VF'lerin panelleri Assembly'de React efektiyle, bu işlem döndükten SONRA üretilir (addShape → tam üretim): onlar da
    // aynı oturumda kalsın — gövde oturana dek (motor sessiz + panelsiz VF yok) beklenir.
    await whenBodySettled(shapeId);
    return res;
  });
}
/** KÖŞE DOLABI mı: eksen-hizalı iki ARKA yüz dış (dışbükey) köşede birleşiyor mu. `a` = büyük yüz, `b` = öteki, `at` = köşe çizgisinin gövde
 *  ortası yüksekliğindeki noktası. Yoksa null (düz dolap, arka çentikli gövde …). */
export function rearCornerOf(body: Shape | undefined | null): { a: RearWall; b: RearWall; at: Vec3 } | null {
  const rears = bodyFacesByRole(body, 'rear').filter(f => f.axis !== 1).sort((x, y) => y.area - x.area);
  for (const a of rears) for (const b of rears) {
    if (a === b || a.axis === b.axis || a.area < b.area) continue;
    const ca = a.center[a.axis], cb = b.center[b.axis], tol = 2;
    // Dışbükey: her yüz, ötekinin düzleminde ve ötekinin dışa baktığı uçta biter.
    const endsAt = (f: RearWall, o: RearWall, c: number) => Math.abs((o.side > 0 ? f.bounds.max[o.axis] : f.bounds.min[o.axis]) - c) < tol;
    if (!endsAt(a, b, cb) || !endsAt(b, a, ca)) continue;
    const at: Vec3 = [0, (Math.max(a.bounds.min[1], b.bounds.min[1]) + Math.min(a.bounds.max[1], b.bounds.max[1])) / 2, 0];
    at[a.axis] = ca; at[b.axis] = cb;
    return { a, b, at };
  }
  return null;
}
type RearWall = ReturnType<typeof bodyFacesByRole>[number];
async function applyQuickBodyInner(shapeId: string, cfg: QuickBodyConfig, opts: QuickBodyApplyOpts = {}): Promise<QuickBodyResult | null> {
  const st = useAppStore.getState();
  const body = shapeById(shapeId, st.shapes); if (!body) return null;
  // KERTİK (kolon / kiriş): kertik yüzleri yön rolü taşır ama gövde parçası / arkalık almaz — oraya kertik paneli gelir (NotchService, aşağıda
  // arkalıktan önce yerleşir). Kertik panelleri bu kurulumda kardeş sayılmaz (parçalar onlarsız çözülür, sıra ilişkisini motor kurar).
  const Notch = await import('./NotchService');   // NotchService bu dosyayı içe aktarır → dinamik (döngü yok)
  const onNotch = Notch.notchFaceTest(body), onNotchPanel = Notch.notchFaceTest(body, true), notchSig = Notch.notchSignature(body);
  const isNotchPanel = (p: Shape) => !!st.virtualFaces.find(f => f.id === p.parameters?.virtualFaceId)?.notch
    || st.backGroups.some(g => !!g.notchKey && g.memberVfIds.includes(p.parameters?.virtualFaceId));
  const eff = body.geometry;
  const { faces, groups } = getFacesAndGroups(eff);
  const box = localBboxOf(eff); if (!box) return null;
  const ctx: FaceCtx = { body, eff, faces, groups, W2L: getShapeMatrix(body).clone().invert(), box };
  const H = box.max.y - box.min.y;
  const x0 = box.min.x, y0 = box.min.y, z0 = box.min.z, x1 = box.max.x, y1 = box.max.y, z1 = box.max.z;
  const t = Math.max(1, cfg.thickness);
  const warnings: string[] = [];
  const joins = effectiveJoins(cfg);
  const order = panelOrderFor(joins);
  const lift = Math.min(Math.max(0, baseLiftOf(cfg)), Math.max(0, H - 3 * t));

  // YENİDEN UYGULAMA: önceki parçalar (anahtar → VF + panel) yerinde güncellenir; kurulu arkalık yerinde güncellenir.
  const prevCfg = quickBodyOf(body);
  const prevVfs = quickBodyVfsOf(body.id, st.virtualFaces);
  const prev = new Map<QuickBodyPart, { vf: VirtualFace; panel: Shape | undefined }>(
    prevVfs.map(v => [v.quickBody!, { vf: v, panel: panelOfVf(v.id, st.shapes) }]),
  ), prevIds = new Set(prevVfs.map(v => v.id));
  const prevPanelIds = new Set([...prev.values()].map(p => p.panel?.id).filter((id): id is string => !!id));
  const prevBackVfIds = new Set(quickBackGroupsOf(body.id).flatMap(g => g.memberVfIds));
  const isPrevBackPanel = (p: Shape) => prevBackVfIds.has(p.parameters?.virtualFaceId);

  // Mevcut kardeşler (kapak/arkalık ve önceki hızlı gövde parçaları hariç; öteki arkalık parçaları damga olarak)
  const existing = childPanelsOf(body.id, st.shapes).filter(p => !prevPanelIds.has(p.id) && !isPrevBackPanel(p) && !isNotchPanel(p));
  const siblings: Shape[] = [
    ...existing.filter(p => !isDoorPanel(p) && !isBackPanel(p)),
    ...existing.filter(isBackPanel).map(backPreviewStamp).filter((p): p is Shape => !!p),
  ];

  // Yüz rollerine göre: her rolün eksen-hizalı yüzleri (L'de "Right", "Right 2"); rolde yüz yoksa eski kutu yüzü.
  const fallback: Record<QuickPanelKey, { n: Vec3; seed: THREE.Vector3 }> = {
    top: { n: [0, 1, 0], seed: new THREE.Vector3((x0 + x1) / 2, y1, (z0 + z1) / 2) },
    bottom: { n: [0, -1, 0], seed: new THREE.Vector3((x0 + x1) / 2, y0, (z0 + z1) / 2) },
    left: { n: [-1, 0, 0], seed: new THREE.Vector3(x0, (y0 + y1) / 2, (z0 + z1) / 2) },
    right: { n: [1, 0, 0], seed: new THREE.Vector3(x1, (y0 + y1) / 2, (z0 + z1) / 2) },
  };
  const roleFaces = (role: 'top' | 'bottom' | 'left' | 'right' | 'front' | 'rear') => bodyFacesByRole(body, role).filter(f => !onNotch(f)).sort((a, b) => b.area - a.area);
  // Yan / üst / alt: EĞİK yüzler de (vertex düzenlemeli gövde) — panel yüzün gerçek normaliyle kurulur, motor eğik levha olarak çözer.
  const roleFacesAll = (role: 'top' | 'bottom' | 'left' | 'right') => bodyFacesByRoleAll(body, role).filter(f => !onNotch(f)).sort((a, b) => b.area - a.area);
  // Roller çözülemediyse eski kutu yüzleri; roller varsa rolü boş kalan parça kurulmaz (+X Rear ise sağ yan gelmez).
  const noRoles = !bodyFaces(body).length;
  const FACE: Record<QuickPanelKey, Array<{ n: Vec3; seed: THREE.Vector3 }>> = { top: [], bottom: [], left: [], right: [] };
  for (const key of ['top', 'bottom', 'left', 'right'] as QuickPanelKey[]) {
    const list = roleFacesAll(key).map(f => ({ n: f.normal, seed: new THREE.Vector3(...f.center) }));
    FACE[key] = list.length ? list : noRoles ? [fallback[key]] : [];
  }
  const partKey = (key: QuickBodyPartBase, i: number): QuickBodyPart => (i ? `${key}#${i}` : key);
  const partName = (base: string, i: number) => (i ? `${base} ${i + 1}` : base);
  const newVfs: VirtualFace[] = []; const newShapes: Shape[] = [];
  let bottomVfId: string | undefined;

  // Önceki kurulum da adımsızsa parçadaki adımlar KULLANICININDIR (revizyonda korunur); eski (adımlı şablon) kayıtta bir kez temizlenir.
  const natural = body.parameters?.quickBodyRules === QUICK_BODY_RULES;
  type PartOpts = {
    bound?: boolean;
    /** Kapak / arkalık sınırı ayrı ayrı (kayıtlar: ön kayıt kapak sınırı, arka kayıt arkalık sınırı). */ doorBound?: boolean; backBound?: boolean;
    /** VF düzlemi yüzden `depth` içeride: alt panel / panelsiz alt kayıt ayak-baza payı kadar yukarıda, çektirmeli kayıt / baza çektirme kadar
     *  içeride; `baseVfId` verilirse o panelin iç yüzüne istif (yatay kayıt + panel). Taşıma adımı yerine. */
    stack?: { depth: number; baseVfId?: string };
    /** yatay kayıt: kontur kenarına bağlı şerit (VirtualFace.railStrip) */ strip?: RailStripSpec;
    /** dikey kayıt: iç köşe uzatmaları (VirtualFace.railExt) */ railExt?: VirtualFace['railExt'];
    /** bölge bandı (ayak payı · baza / dikey kayıt yüksekliği) ve uç ayarları — extrude adımı yerine (VirtualFace.quickBand / quickEdges) */
    band?: QuickBand; edges?: QuickEdge[];
  };
  const push = async (key: QuickBodyPart, n: Vec3, seed: THREE.Vector3, name: string, opts: PartOpts): Promise<boolean> => {
    const old = prev.get(key);
    const stack = opts.stack && opts.stack.depth > 0.001 ? opts.stack : undefined;
    const edges = (opts.edges ?? []).filter(e => Math.abs(e.amount) > 0.001);
    // YAN ↔ bantlı parça (baza, dikey kayıt) sırada yandan önceyse: yan boydan boya kesilmez, parçanın izi kadar çentiklenir (motorla aynı kural).
    const isSide = /^(left|right)(#\d+)?$/.test(key);
    const sibs = isSide ? siblings.map(p => ((p as { __quickBanded?: boolean }).__quickBanded ? { ...p, __notch: true } as Shape : p)) : siblings;
    const fresh = vfOnFace(ctx, n, seed, sibs, old?.vf.description || name, stack, opts.strip, opts.railExt, { band: opts.band, edges });
    if (!fresh) { warnings.push(`${name}: no free region on that face`); return false; }
    // Aynı parça: VF ve panel id'si korunur (raf / kapak / arkalık referansları bozulmaz); yüz şekli tercihi de korunur.
    const vf: VirtualFace = { ...fresh, id: old?.vf.id ?? fresh.id, quickBody: key, ...(old?.vf.fitFaceShape ? { fitFaceShape: true } : {}),
      ...(old?.vf.panelType ? { panelType: old.vf.panelType } : {}), ...(old?.vf.connectorSets ? { connectorSets: old.vf.connectorSets } : {}),
      ...(old?.vf.connectorFlip !== undefined ? { connectorFlip: old.vf.connectorFlip } : {}), ...(old?.vf.connectorEdges ? { connectorEdges: old.vf.connectorEdges } : {}),
      ...(old?.vf.edgeBands ? { edgeBands: old.vf.edgeBands } : {}),
      // Sonradan bölünmüş parça (ModuleTools › Panel bölme): revizyonda bölünmüş kalır — öteki parçalar ayrı panellerdir, motor payı yeniden kırpar.
      ...(old?.vf.split ? { split: old.vf.split, splitRegen: old.vf.splitRegen } : {}),
      // Sonradan bükülmüş panel (ModuleTools › Panel bükme): revizyonda bükülmüş kalır.
      ...(old?.vf.bend ? { bend: old.vf.bend } : {}),
      // Hızlı gövde köşelerinin uçları aşağıda ayardan yeniden yazılır; öteki panellerle olan köşeler korunur.
      ...(old?.vf.cornerEnds?.some(e => !prevIds.has(e.at)) ? { cornerEnds: old.vf.cornerEnds.filter(e => !prevIds.has(e.at)) } : {}) };
    if (opts.bound === false) { vf.doorBound = false; vf.backBound = false; }
    if (opts.doorBound !== undefined) vf.doorBound = opts.doorBound;
    if (opts.backBound !== undefined) vf.backBound = opts.backBound;
    const slab = await slabOf(vf.vertices, vf.normal, t);
    if (!slab) { warnings.push(`${name}: panel solid failed`); return false; }
    // Şablon parçaya ADIM YAZMAZ. Parçada adım varsa kullanıcı eklemiştir → revizyonda yerinde kalır (motor yeni ölçüde yeniden çözer).
    const extra: Record<string, unknown> = {};
    if (natural && old?.panel) {
      const op = old.panel.parameters as { transformSteps?: unknown[]; extrudeSteps?: unknown[] };
      if (op.transformSteps?.length) extra.transformSteps = op.transformSteps;
      if (op.extrudeSteps?.length) extra.extrudeSteps = op.extrudeSteps;
    }
    const shape = panelShape(body, vf, newVfs.length, slab.geo, slab.rp, t, extra, old?.panel);
    newVfs.push(vf); newShapes.push(shape);
    // Ayak setinin bağlandığı alt panel (alt kayıtlarda ilk kayıt: alt yüzü yine zemin + lift).
    if (key === 'bottom' || (!bottomVfId && String(key).startsWith('bottom'))) bottomVfId = vf.id;
    // Sonraki bölgeler için kardeş: parçanın KENDİ levhası (kurallar VF köşelerine işlenmiş → vekil gerekmez).
    // Uçtan TAŞAN parça (uç kuralı +): taştığı yöndeki komşu yüzü yalnız deler → o yüzde gerçek engel sayılsın diye yönleri işaretlenir.
    const out = edges.filter(e => e.amount > 0.01).map(e => e.dir);
    siblings.push({ ...shape, ...(out.length ? { __quickOut: out } : {}), ...(opts.band && !isSide ? { __quickBanded: true } : {}) } as Shape);
    return true;
  };
  /* KURULUM PLANI: parçalar önce şablon sırasıyla PLANLANIR, sonra kullanıcının sırası korunarak kurulur (orderQuickParts). `opts` fonksiyonsa
     kurulum anında çözülür (yatay kayıt üstüne oturacağı paneli o an arar). */
  const jobs: Array<{ key: QuickBodyPart; run: () => Promise<boolean> }> = [];
  const mustPrecede: Array<[QuickBodyPart, QuickBodyPart]> = [];
  const plan = (key: QuickBodyPart, n: Vec3, seed: THREE.Vector3, name: string, opts: PartOpts | (() => PartOpts | string)) => {
    jobs.push({ key, run: async () => {
      const o = typeof opts === 'function' ? opts() : opts;
      if (typeof o === 'string') { warnings.push(o); return false; }
      return push(key, n, seed, name, o);
    } });
  };

  // Kayıtlar: ön / arka yön gövdenin ön ekseni (yalnız uç kesimleri için); kayıtlar kontur kenar rolleriyle yerleşir.
  const fwd: Vec3 = vec3(axisDirToVec(bodyFrontAxis(body).facing));
  const inward = (n: Vec3) => axisDirOfNormal(neg(n));
  /** Panel uç değerleri (cfg.ext) → uç kuralları: ön / arka = ön eksen, üst / alt = ±Y, sol / sağ = yan yüz normali. */
  const edgeRulesFor = (key: QuickPanelKey): QuickEdge[] => {
    const ext = cfg.ext?.[key]; if (!ext) return [];
    const nOf: Record<PanelEdgeDir, Vec3> = {
      front: fwd, rear: neg(fwd), top: [0, 1, 0], bottom: [0, -1, 0],
      left: FACE.left[0]?.n ?? [-1, 0, 0], right: FACE.right[0]?.n ?? [1, 0, 0],
    };
    // Paneli GEÇEN dikey traverse'in ucunda panel ucu traverse'e devredilir (traverse o kadar içeri gelir, panel onda biter) → atlanır.
    const passEnd = (d: PanelEdgeDir) => (key === 'top' || key === 'bottom') && (d === 'front' || d === 'rear') && railPassesPanel(railsOf(cfg, key), d);
    return PANEL_EDGE_DIRS[key].filter(d => !passEnd(d)).map(d => [d, panelEdgeValue(cfg, key, d)] as const).filter(([, v]) => Math.abs(v) > 0.001)
      .map(([d, v]) => ({ dir: nOf[d], amount: v }));
  };
  /** Yüzün kayıtları, kenar kenar: `which` üst / alt, `withPanel` yüzde tam panel var; `phase` 'before' = paneli geçen dikey kayıtlar.
   *  İç köşe: hedefe daha kısa yoldan değen kayıt geçer (kendi bandı boyunca ilk dolu banda kadar uzar), öteki ona dayanır.
   *  Hedef saklanır, motor her regen'de yeniden ölçer. */
  const pushRails = async (which: 'top' | 'bottom', faceList: Array<{ n: Vec3; seed: THREE.Vector3 }>, withPanel: boolean, phase: 'all' | 'before' | 'after' = 'all') => {
    const r = railsOf(cfg, which), top = which === 'top', rel = railBackRelOf(cfg, which);
    const b = cfg.back, grooved = b.enabled && b.placement === 'inner';
    const backT = b.enabled ? Math.max(1, b.thickness) : 0, backS = grooved ? Math.max(0, b.setback) : 0;
    const stackD = top ? t : lift + t;                        // panelin iç yüzü: yüzden içeri (altta panel lift kadar yukarıda)
    const sideOf = (role: EdgeRole['role']): 'front' | 'rear' | null => (role === 'front' || role === 'rear' ? role : null);
    /** Kenarın etkin çektirmesi: kendi + paneli izleme (panel o uçtan kısaldıysa) + arkalığın önü ('infront'). */
    const setbackOf = (side: 'front' | 'rear') => {
      const follow = withPanel ? Math.max(0, -panelEdgeValue(cfg, which, side)) : 0;
      return Math.max(0, r[side].setback) + follow + (side === 'rear' && rel === 'infront' ? backS + backT : 0);
    };
    // Yerleşim sırası: önce ön kayıtlar, sonra arka; aynı tarafta kontur sırası. Çok kısa kenar kayıt almaz.
    const perFace = faceList.map(f => railEdgesOf(ctx, f.n, f.seed));
    // KERTİK KENARI kayıt almaz: kolonun / kirişin önündeki kenarda zaten kertik
    // paneli durur — arka kayıt kertiğin iki yanında kalır, önüne dolanmaz.
    const onNotchEdge = (e: EdgeRole): boolean => { const f = (e as Partial<RailEdge>).face; return !!f && onNotch(f); };
    /** Komşu kenarda kertik PANELİ mi duruyor (arkalığa çevrilmiş yüz kaydı kısaltmaz). */
    const onNotchSide = (e: RailEdge): boolean => !!e.face && onNotchPanel(e.face);
    type Placed = { e: RailEdge; faceIdx: number; side: 'front' | 'rear' };
    const seq: Placed[] = [];
    for (const side of ['front', 'rear'] as const) {
      const spec: RailSpec = r[side]; if (spec.kind === 'none') continue;
      const passes = railPassesPanel(r, side);
      if ((phase === 'before' && !passes) || (phase === 'after' && passes)) continue;
      const minLen = Math.max(2 * t, Math.max(1, spec.size) / 2);
      perFace.forEach((edges, faceIdx) => { for (const e of edges) if (e.role === side && e.len >= minLen && !onNotchEdge(e)) seq.push({ e, faceIdx, side }); });
      if (!seq.some(p => p.side === side)) warnings.push(`${QUICK_RAIL_NAME[`${which}${side === 'front' ? 'Front' : 'Rear'}` as keyof typeof QUICK_RAIL_NAME]}: no edge with the ${side} role`);
    }
    const minLenOf = (side: 'front' | 'rear') => Math.max(2 * t, Math.max(1, r[side].size) / 2);
    /** Kenarın taşıdığı kayıt tarafı (kayıt yoksa / kenar kısaysa null) — faza bakmaz. */
    const railSideOf = (e: EdgeRole): 'front' | 'rear' | null => {
      const s0 = sideOf(e.role);
      return s0 && r[s0].kind !== 'none' && e.len >= minLenOf(s0) && !onNotchEdge(e) ? s0 : null;
    };
    /** Kenarın plan bandı (kenar çizgisinden içeri [lo, hi]): kayıtın çektirme..çektirme+genişlik (yatay) / +kalınlık (dikey). */
    const bandOf = (s0: 'front' | 'rear'): [number, number] => { const lo = setbackOf(s0); return [lo, lo + (r[s0].kind === 'horizontal' ? Math.max(1, r[s0].size) : t)]; };
    /** Kenarın DOLU bandı (hedef olarak): kayıt → bandın iç kıyısı, yan (sol / sağ) → panel kalınlığı, diğer → 0 (yüz sınırı). */
    const fillOf = (e: EdgeRole): number => { const s0 = railSideOf(e); return s0 ? bandOf(s0)[1] : e.role === 'left' || e.role === 'right' ? t : 0; };
    /** İç köşeden uzama: `atStart` ucundan kendi bandı boyunca ilk çıkılan kenarın dolu bandına mesafe ve hedef kenar. */
    const landingOf = (edges: RailEdge[], e: RailEdge, atStart: boolean): { amount: number; to: RailExtTarget } | null => {
      const s0 = sideOf(e.role); if (!s0) return null;
      const [lo, hi] = bandOf(s0);
      const c = atStart ? e.a : e.b, dx = atStart ? -e.d.x : e.d.x, dy = atStart ? -e.d.y : e.d.y;
      const nbI = (atStart ? e.prev : e.next).i;
      let best: { amount: number; to: RailExtTarget } | null = null;
      for (const off of [lo + 0.5, (lo + hi) / 2, hi - 0.5]) {
        const ox = c.x - e.n.x * off, oy = c.y - e.n.y * off;
        for (const f of edges) {
          if (f.i === e.i || f.i === nbI) continue;
          const dn = dx * f.n.x + dy * f.n.y;
          if (dn < 0.2) continue;                                  // yalnız çıkılan kenarlar
          const ex = f.b.x - f.a.x, ey = f.b.y - f.a.y, den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const wx = f.a.x - ox, wy = f.a.y - oy;
          const sRay = (wx * ey - wy * ex) / den, tSeg = (wx * dy - wy * dx) / den;
          if (sRay < 0.5 || tSeg < -1e-6 || tSeg > 1 + 1e-6) continue;
          const fill = fillOf(f), amount = sRay - fill / dn;
          if (!best || amount < best.amount) best = { amount, to: { n: [f.n.x, 0, f.n.y], depth: fill } };
        }
      }
      return best && best.amount > 0.5 ? best : null;
    };
    type ExtSpec = { amount: number; to?: RailExtTarget };
    /** Komşunun çektirmesi: kayıtlı kenar → bandın dış kıyısı; kayıtsız arka kenar + kanallı arkalık önünde → arkalığın iç yüzü; diğer 0. */
    const reachOf = (nb: EdgeRole): number => {
      const s0 = railSideOf(nb);
      if (s0) return bandOf(s0)[0];
      return nb.role === 'rear' && rel === 'infront' ? backS + backT : 0;
    };
    /** Kenar ucundaki ayar (+ uzat, − kısalt). Dışbükey köşe: komşunun çektirmesi kadar kısalır (komşu yüzün arkalığına girmesin).
     *  İçbükey: yan panel → t; komşuda kayıt → kısa yoldan değen geçer, öteki onun dış yüzüne uzar; kayıt yoksa ilk desteğe. Karar simetrik. */
    const extAt = (edges: RailEdge[], e: RailEdge, atStart: boolean): ExtSpec | null => {
      const nb = edges.find(f => f.i === (atStart ? e.prev.i : e.next.i));
      if (!nb) return null;
      if (!(atStart ? e.startConcave : e.endConcave)) {
        // KERTİK YANI: kayıt hep ARADA durur — kertik paneli dolabın yanı gibi arkaya kadar geçer, kayıt onun iç yüzünde biter
        // ve arkalık da kertik paneline (yan panele açtığı gibi) kanal açar. Kural kayıttadır; sıra (baskınlık) değişmez.
        if (onNotchSide(nb)) return { amount: -t };
        const back = reachOf(nb);
        return back > 0.01 ? { amount: -back } : null;
      }
      if (nb.role === 'left' || nb.role === 'right') return { amount: t };
      const nbSide = railSideOf(nb), meSide = sideOf(e.role);
      const butt = (): ExtSpec | null => (nbSide && bandOf(nbSide)[0] > 0.01 ? { amount: bandOf(nbSide)[0] } : null);
      // Paneli geçen dikey kayıt hedefe uzarsa paneli böler → panel varken iç köşe eski kuralla kapanır.
      if (withPanel && nbSide && meSide && (railPassesPanel(r, meSide) || railPassesPanel(r, nbSide))) {
        const mp = railPassesPanel(r, meSide), np = railPassesPanel(r, nbSide);
        const iFirst = mp !== np ? mp : e.i < nb.i;
        return iFirst ? { amount: bandOf(nbSide)[1] } : butt();
      }
      const mine = landingOf(edges, e, atStart);
      if (nbSide) {
        const theirs = landingOf(edges, nb, !atStart);
        if (!mine && !theirs) return e.i < nb.i ? { amount: bandOf(nbSide)[1] } : butt();   // ölçülemedi: eski kural (komşunun altına)
        const iPass = !!mine && (!theirs || mine.amount < theirs.amount - 0.5 || (Math.abs(mine.amount - theirs.amount) <= 0.5 && e.i < nb.i));
        return iPass ? mine : butt();
      }
      return mine;
    };
    const counters = { front: 0, rear: 0 };
    for (const placed of seq) {
      const { e, faceIdx, side } = placed;
      const spec: RailSpec = r[side], passes = railPassesPanel(r, side);
      const key: QuickBodyPartBase = `${which}${side === 'front' ? 'Front' : 'Rear'}` as QuickBodyPartBase;
      const nm = QUICK_RAIL_NAME[key as keyof typeof QUICK_RAIL_NAME];
      const idx = counters[side]++;
      const size = Math.max(1, spec.size), setback = setbackOf(side);
      const infront = side === 'rear' && rel === 'infront';
      // Arka kayıt arkalık sınırı: kanal ilişkisinde; panel + çakma arkalıkta panel sınırdır (kayıt paneli geçiyorsa yine kayıt).
      const rearBound = !infront && (!withPanel || grooved || passes);
      const bound = side === 'front' ? { doorBound: true, backBound: false } : { doorBound: false, backBound: rearBound };
      const dirStart: Vec3 = [-e.d.x, 0, -e.d.y], dirEnd: Vec3 = [e.d.x, 0, e.d.y];   // kenar boyunca uçlara doğru (gövde-yerel)
      const exts: RailExt[] = ([[extAt(perFace[faceIdx], e, true), dirStart], [extAt(perFace[faceIdx], e, false), dirEnd]] as Array<[ExtSpec | null, Vec3]>)
        .filter((x): x is [ExtSpec, Vec3] => !!x[0] && Math.abs(x[0].amount) > 0.01)
        .map(([x, dir]) => ({ dir, amount: x.amount, ...(x.to ? { to: x.to } : {}) }));
      if (spec.kind === 'horizontal') {
        // Yatay şerit kenara bağlı (railStrip); panelsiz yüzde (altta lift kadar yukarı), panelliyken panelin iç yüzüne istif.
        const f = faceList[faceIdx];
        const strip: RailStripSpec = { n: [e.n.x, 0, e.n.y], setback, size, ...(exts.length ? { ext: exts } : {}) };
        const inset = setback + size / 2;
        const seed = new THREE.Vector3(e.mid.x - e.n.x * inset, f.seed.y, e.mid.y - e.n.y * inset);
        const pk = partKey(key, idx), baseKey = partKey(which, faceIdx), nmi = partName(nm, idx);
        if (withPanel) mustPrecede.push([baseKey, pk]);
        // Panelliyken panelin iç yüzüne istif (panel kurulum anında aranır); panelsiz altta ayak / baza payı kadar yukarıdaki düzlemde.
        plan(pk, f.n, seed, nmi, () => {
          const base = withPanel ? newVfs.find(v => v.quickBody === baseKey) : undefined;
          if (withPanel && !base) return `${nmi}: no ${which} panel to sit on`;
          return { stack: base ? { depth: stackD, baseVfId: base.id } : { depth: top ? 0 : lift }, strip, ...bound };
        });
      } else {
        const fn: Vec3 = e.face ? e.face.normal : [e.n.x, 0, e.n.y];
        if (Math.abs(fn[1]) > 0.5 || !inward(fn)) { warnings.push(`${partName(nm, idx)}: edge is not axis-aligned`); continue; }
        const fromEdge = !withPanel || passes;
        // YÜKSEKLİK = bölge bandı: panele dayanan kayıt çözülen bölgenin panel ucundan; panelsiz / paneli geçen kayıt yüz kenarından
        // (altta ayak / baza payı atlanır) `size` boyunda.
        const band: QuickBand = { n: top ? [0, 1, 0] : [0, -1, 0], from: fromEdge ? 'contour' : 'region', skip: fromEdge && !top ? lift : 0, size };
        // Paneli geçen kayıt, panel yanların üstünden geçen köşede yanlardan önce kurulur → o uçtan kalınlık kadar kısalır.
        const edges: QuickEdge[] = [];
        if (passes) {
          for (const [nb, dir] of [[e.prev, dirStart], [e.next, dirEnd]] as Array<[EdgeRole, Vec3]>) {
            if (nb.role !== 'left' && nb.role !== 'right') continue;
            const c = `${top ? 't' : 'b'}${nb.role === 'left' ? 'l' : 'r'}` as CornerKey;
            if (joins[c] === 'horiz') edges.push({ dir, amount: -t });
          }
        }
        // İç köşe uzatması: VF bölgesi kenar yönünde uzar (railExt); hedef her regen'de ölçülür, bant ortasından.
        const railExt = exts.length ? exts.map(x => ({ ...x, band: bandOf(side) })) : undefined;
        const off = fromEdge ? 0 : t;
        const seed = new THREE.Vector3(e.mid.x, top ? y1 - off - size / 2 : y0 + lift + off + size / 2, e.mid.y);
        // Çektirme = VF düzlemi yüzden `setback` içeride (taşıma adımı yok).
        plan(partKey(key, idx), fn, seed, partName(nm, idx), { stack: { depth: setback }, band, edges, railExt, ...bound });
      }
    }
  };

  // ŞABLON SIRASI: panelsiz yüzün kayıtları köşe sırasında panelin yerini alır; panelli yüzün kayıtları YANLARDAN SONRA (hep yanların arasında).
  const railsAfter: Array<'top' | 'bottom'> = [];
  for (const key of order) {
    if (key === 'top' || key === 'bottom') {
      const r = railsOf(cfg, key);
      if (!r.panel) { await pushRails(key, FACE[key], false); continue; }
      // Paneli geçen dikey kayıtlar panelden ÖNCE (panel onların yüzünde kısalır); kalanlar yanlardan sonra.
      await pushRails(key, FACE[key], true, 'before');
      if (railCountOf(r) > (['front', 'rear'] as const).filter(p => railPassesPanel(r, p)).length) railsAfter.push(key);
    }
    // Panel + arka kayıt + kanal: arkalık kayıta girer → panel arkalık sınırı değil.
    const pb = (key === 'top' || key === 'bottom') && panelYieldsBackTo(cfg, key) ? { backBound: false } : {};
    for (let i = 0; i < FACE[key].length; i++) {
      const f = FACE[key][i], pk = partKey(key, i), nm = partName(QUICK_PANEL_NAME[key], i);
      // AYAKLIDA YAN zeminden ayak payı kadar yukarıda biter: bant yüz kenarından ölçülür → alt panel sırada önce gelip yanı zaten kısalttıysa
      // bant etkisizdir (kısaltma üst üste binmez). Kullanıcı uç değerleri çözülen uca eklenir.
      const band: QuickBand | undefined = (key === 'left' || key === 'right') && cfg.base === 'legs' && lift > 0
        ? { n: [0, -1, 0], from: 'contour', skip: lift } : undefined;
      // Alt panel ayak / baza payı kadar yukarıdaki düzlemde çözülür (taşıma adımı yok); yanlar o düzlemi keser → panel aralarında kalır.
      plan(pk, f.n, f.seed, nm, { ...(key === 'bottom' ? { stack: { depth: lift } } : {}), band, edges: edgeRulesFor(key), ...pb });
    }
  }
  for (const key of railsAfter) await pushRails(key, FACE[key], true, 'after');

  // KÖŞE DOLABI — arka köşe dikmeleri: iki arka duvarın dış köşesinde, içeride, arkalıkların ÖNÜNDE (kanallı arkalıkta çektirme + kalınlık
  // kadar içeride), alt ↔ üst panel arasında dik kayıt. Arkalık sınırı değil (arkalık arkasından geçer). Duvar a = büyük arka yüz.
  const corner = cornerOf(cfg), cornerWalls = rearCornerOf(body);
  if (corner.post !== 'none' && !cornerWalls) warnings.push('Corner post: the body has no corner between two Rear faces.');
  if (corner.post !== 'none' && cornerWalls) {
    const off = cfg.back.enabled && cfg.back.placement === 'inner' ? Math.max(0, cfg.back.setback) + Math.max(1, cfg.back.thickness) : 0;
    const width = Math.max(2 * t, corner.width), cy = (y0 + lift + t + (y1 - t)) / 2;
    const list = (corner.post === 'ab' ? ['a', 'b'] : corner.post === 'ba' ? ['b', 'a'] : [corner.post]) as Array<'a' | 'b'>;
    for (const [i, w] of list.entries()) {
      const wall = cornerWalls[w], other = cornerWalls[w === 'a' ? 'b' : 'a'];
      const away = neg(other.normal); if (!inward(wall.normal)) continue;
      // GEÇEN (ilk) dikme köşeden öteki arkalığın önü kadar içeride başlar (bant payı). İkincisinde pay yok: sırada sonra geldiği için
      // motor onu ilk dikmenin ön yüzüne dayar (VF sırası = basma kuralı). Genişlik = bant boyu; arkalığın önü = VF düzlemi `off` içeride.
      const seed = new THREE.Vector3(...cornerWalls.at);
      seed.y = cy; seed.addScaledVector(new THREE.Vector3(...away), off + (i ? t : 0) + width / 2);
      plan(partKey('cornerPost', i), wall.normal, seed, partName('Corner post', i), {
        stack: { depth: off }, band: { n: other.normal, from: 'region', skip: i === 0 ? off : 0, size: width }, bound: false,
      });
    }
  }

  if (cfg.base === 'plinth' && lift > 0) {
    // Bazalar: her front yüzün alt şeridine ön baza (setback), her rear yüze arka baza (inset); sınır değil. Kayıtlı altta fixed yükseklik.
    const ym = y0 + lift / 2;
    const fronts = roleFaces('front'), rears = roleFaces('rear');
    // Baza yüksekliği = yüzün alt kenarından `lift` boyunda bant (alt panel yoksa / kısaldıysa bölge yukarı açılır, bant yine keser);
    // ön çektirme / arka bazanın içeri alınması = VF düzlemi o kadar içeride. Adım yok.
    const plinthBand: QuickBand = { n: [0, -1, 0], from: 'contour', skip: 0, size: lift };
    const frontList = fronts.length ? fronts.map(f => ({ n: f.normal, c: f.center })) : noRoles ? [{ n: [0, 0, 1] as Vec3, c: [(x0 + x1) / 2, ym, z1] as Vec3 }] : [];
    for (let i = 0; i < frontList.length; i++) {
      const f = frontList[i]; if (Math.abs(f.n[1]) > 0.5 || !inward(f.n)) continue;
      plan(partKey('plinth', i), f.n, new THREE.Vector3(f.c[0], ym, f.c[2]), partName('Plinth', i), { stack: { depth: Math.max(0, cfg.plinth.front) }, band: plinthBand, bound: false });
    }
    if (cfg.plinth.rearPlinth) {
      const rearList = rears.length ? rears.map(f => ({ n: f.normal, c: f.center })) : noRoles ? [{ n: [0, 0, -1] as Vec3, c: [(x0 + x1) / 2, ym, z0] as Vec3 }] : [];
      for (let i = 0; i < rearList.length; i++) {
        const f = rearList[i]; if (Math.abs(f.n[1]) > 0.5 || !inward(f.n)) continue;
        plan(partKey('rearPlinth', i), f.n, new THREE.Vector3(f.c[0], ym, f.c[2]), partName('Rear plinth', i), { stack: { depth: Math.max(0, cfg.plinth.rear) }, band: plinthBand, bound: false });
      }
    }
  }

  /* KURULUM: kullanıcının sırası korunur; yalnız ayarın gerektirdiği ilişkiler zorlanır.
     · köşe karesi: geçen taraf önce (yatay taraf = panel + paneli geçen kayıtlar; panelsiz yüzde kayıtlar)
     · paneli geçen kayıt panelinden önce; panele dayanan kayıt panelinden ve yanlardan sonra
     · köşe dikmeleri gövde parçalarından sonra (ilk dikme ikinciden önce)
     Baza ↔ yan / alt panel SERBEST: baza yüksekliği bandıyla her sırada yerindedir; yandan önceyse yan onun izi kadar çentiklenir. */
  {
    const keys = jobs.map(j => j.key), ofBase = (...bases: QuickBodyPartBase[]) => keys.filter(k => bases.includes(partBase(k)));
    const all = (a: QuickBodyPart[], b: QuickBodyPart[]) => { for (const x of a) for (const y of b) mustPrecede.push([x, y]); };
    for (const c of Object.keys(CORNER_PANELS) as CornerKey[]) {
      const [h, sd] = CORNER_PANELS[c], hs = ofBase(...faceGroupBases(cfg, h as 'top' | 'bottom')), ss = ofBase(sd);
      if (joins[c] === 'side') all(ss, hs); else all(hs, ss);
    }
    for (const face of ['top', 'bottom'] as const) {
      const r = railsOf(cfg, face); if (!r.panel) continue;
      for (const pos of ['front', 'rear'] as const) {
        const rk = ofBase(`${face}${pos === 'front' ? 'Front' : 'Rear'}` as QuickBodyPartBase);
        if (railPassesPanel(r, pos)) all(rk, ofBase(face)); else { all(ofBase(face), rk); all(ofBase('left', 'right'), rk); }
      }
    }
    const bodyParts = keys.filter(k => !['cornerPost', 'plinth', 'rearPlinth'].includes(partBase(k)));
    all(bodyParts, ofBase('cornerPost'));
    mustPrecede.push(['cornerPost', 'cornerPost#1' as QuickBodyPart]);
    const byKey = new Map(jobs.map(j => [j.key, j]));
    for (const key of orderQuickParts(keys, prevVfs.map(v => v.quickBody!), mustPrecede)) {
      // Kertik eşitlemesi: kurulu olmayan parça kurulmaz; kurulu parçanın yeni yüze düşen eşi (kolon arka yüzü ikiye böldü → "Rear plinth 2") kurulur.
      if (opts.keepParts && !prev.has(key) && ![...prev.keys()].some(k => partBase(k) === partBase(key))) continue;
      await byKey.get(key)!.run();
    }
  }

  // FIRILDAK köşeler: dört köşe tek bir sıraya sığmıyorsa sıranın ters kaldığı köşe uç kaydıyla kurulur.
  for (const c of Object.keys(CORNER_PANELS) as CornerKey[]) {
    const [h, sd] = CORNER_PANELS[c], hi = newVfs.findIndex(v => v.quickBody === h), si = newVfs.findIndex(v => v.quickBody === sd);
    if (hi < 0 || si < 0 || (joins[c] === 'horiz') === (hi < si) || ![hi, si].every(i => axisDirOfNormal(newVfs[i].normal))) continue;
    const over = joins[c] === 'horiz';
    newVfs[hi] = withCornerEnd(newVfs[hi], { dir: [...newVfs[si].normal], at: newVfs[si].id, pass: over });
    newVfs[si] = withCornerEnd(newVfs[si], { dir: [...newVfs[hi].normal], at: newVfs[hi].id, pass: !over });
  }

  if (!newVfs.length) return { panelCount: 0, backCreated: false, warnings };

  // Tek seferde yaz: yeni VF'ler sırayla gövdenin öteki VF'lerinin önüne; korunan paneller yerinde güncellenir. Ayarlar gövdeye.
  const dropVf = new Set(prevVfs.map(v => v.id)), keepPanel = new Map(newShapes.map(p => [p.id, p]));
  const dropPanel = new Set([...prevPanelIds].filter(id => !keepPanel.has(id)));
  // Bu kurulumda artık olmayan parça sonradan bölünmüşse öteki parçaları da gider (sahipsiz parça kalmasın).
  for (const tw of splitTwinsOf(prevVfs.filter(v => !newVfs.some(n => n.id === v.id)), st.virtualFaces)) {
    dropVf.add(tw.id);
    const tp = panelOfVf(tw.id, st.shapes); if (tp) dropPanel.add(tp.id);
  }
  useAppStore.setState(s => {
    const rest = s.virtualFaces.filter(f => !dropVf.has(f.id));
    const at = rest.findIndex(f => f.shapeId === body.id);
    const virtualFaces = at < 0 ? [...rest, ...newVfs] : [...rest.slice(0, at), ...newVfs, ...rest.slice(at)];
    const shapes = s.shapes.filter(x => !dropPanel.has(x.id)).map(x => keepPanel.get(x.id) ?? (x.id === body.id
      ? { ...x, parameters: { ...x.parameters, quickBody: JSON.parse(JSON.stringify(cfg)) as QuickBodyConfig, quickBodyRules: QUICK_BODY_RULES, quickBodyNotch: notchSig } } : x));
    const added = newShapes.filter(p => !s.shapes.some(x => x.id === p.id));
    return { virtualFaces, shapes: [...shapes, ...added] };
  });
  // Ayaklar: ayaklıda zorunlu, bazalıda isteğe bağlı — baza ayağı seti (alt panele bağlı); yeniden uygulamada güncellenir.
  const L = quickLegsOf(cfg);
  syncQuickBodyPlinth(body.id, L ? {
    count: L.count, diameter: L.diameter, side: L.side, front: L.front, rear: L.rear, legModelId: L.legModelId ?? null, presetId: L.presetId ?? null,
    ownLayout: !!L.ownLayout,
  } : null, bottomVfId, lift);

  await requestRebuild(body.id);
  const { whenRebuildIdle } = await import('./PanelEngine');
  await whenRebuildIdle(body.id);
  // Kertik panelleri: gövde parçaları oturduktan sonra, arkalıktan ÖNCE (arkalık onları sınır alır).
  await Notch.placeNotchPanels(body.id);

  // Arkalık: paneller üretildikten sonra her rear yüze bir arkalık; varsa yerinde güncellenir, kapatıldıysa silinir. Rol yoksa −Z.
  let backCreated = false;
  const b = cfg.back;
  // Arkalık referansı (backRefOf): parçanın VF'si canlı derinlik referansı. Arka kayıt referansında her arkalık kendi yüzündeki kaydı alır
  // (tek kayıt tüm arkalıklara referans olunca öteki yüzün arkalığı boşluğa gidiyordu).
  const refKey = backRefOf(cfg);
  const refIsRail = refKey === 'topRear' || refKey === 'bottomRear';
  const railVfOnFace = (axis: 0 | 1 | 2, side: 1 | -1, box: CavityBox | undefined): VirtualFace | undefined => {
    const n: Vec3 = [0, 0, 0]; n[axis] = side;
    const cands = newVfs.filter(v => v.quickBody === refKey || String(v.quickBody).startsWith(`${refKey}#`));
    return cands.find(v => {
      const vn = v.railStrip ? v.railStrip.n : v.normal;
      if (vn[0] * n[0] + vn[1] * n[1] + vn[2] * n[2] < 0.9) return false;
      if (!box || !v.vertices?.length) return true;
      // Düzlem içi örtüşme: kayıtın köşe kutusu yüz kutusuyla eksen dışındaki iki eksende kesişsin
      return [0, 1, 2].filter(a => a !== axis).every(a => {
        const lo = Math.min(...v.vertices.map(q => q[a])), hi = Math.max(...v.vertices.map(q => q[a]));
        return Math.min(hi, box.max[a]) - Math.max(lo, box.min[a]) > 1;
      });
    });
  };
  const refVfFor = (axis: 0 | 1 | 2, side: 1 | -1, box: CavityBox | undefined): VirtualFace | undefined =>
    !refKey ? undefined : refIsRail ? railVfOnFace(axis, side, box) : newVfs.find(v => v.quickBody === refKey);
  const depthInit = (refVf: VirtualFace | undefined, fallback?: BackGroup['depthRef']): Pick<BackGroup, 'depthRef' | 'depthRefLive'> =>
    (refVf ? { depthRef: { vfId: refVf.id }, depthRefLive: true } : { depthRef: fallback, depthRefLive: false });
  let live = quickBackGroupsOf(body.id);
  // EĞİMLİ ARKA YÜZ (BackService › EĞİMLİ ARKA YÜZ): arkalık orada grup değil, yüzün kendi düzleminde çözülen ince paneldir (VF.slopedBack). Hızlı
  // gövdenin kurduğu (`quick`) yerinde kalır: ayar kapandıysa silinir, kalınlık değiştiyse güncellenir, yoksa kurulur (kertik eşitlemesi kurmaz).
  const slopedRears = bodyFaces(body).filter(f => f.role === 'rear' && !isFlatNormal(new THREE.Vector3(...f.normal), 0.999 - Number.EPSILON));
  const slopedQuickBack = (): boolean => {
    const st = useAppStore.getState(), mine = st.virtualFaces.filter(f => f.shapeId === body.id && f.slopedBack?.quick);
    if (!b.enabled || !slopedRears.length) { if (mine.length) removeMemberVfs(mine.map(f => f.id)); return false; }
    const th = Math.max(1, b.thickness);
    if (mine.length) {
      for (const f of mine) if (f.slopedBack!.thickness !== th) { st.updateVirtualFace(f.id, { slopedBack: { ...f.slopedBack!, thickness: th } }); setMemberPanelThickness([f.id], th); }
      return true;
    }
    if (opts.keepParts) return false;
    const fresh = shapeById(body.id); if (!fresh) return false;
    let made = false;
    for (const f of slopedRears) {
      // Yüzün dışından, merkezine dik bakan ışın.
      const pick = slopedBackTool.pick?.(fresh, f.center.map((c, k) => c + f.normal[k] * 1000) as Vec3, f.normal.map(c => -c) as Vec3);
      if (pick?.sloped) { useAppStore.getState().addVirtualFace(slopedBackVf(pick.sloped, 'Back', th, true)); made = true; }
      else warnings.push('Back: no free area on the sloped rear face.');
    }
    return made;
  };
  if (slopedQuickBack()) backCreated = true;
  // Arka yüzün TAMAMI eğimliyse eski sürümün oraya kurduğu dik arkalık grubu (gövdeyle kesişince tepede şerit kalan) kaldırılır.
  const flatRear = (f: { axis: number; normal: Vec3 }) => f.axis !== 1 && isFlatNormal(new THREE.Vector3(...f.normal), 0.999 - Number.EPSILON);
  if (slopedRears.length && live.length && !opts.keepParts && !roleFaces('rear').some(flatRear)) { for (const g of live) deleteBackGroupWithMembers(g.id); live = []; }
  // ÇAKMA ARKALIĞIN YAN BOŞLUĞU: yan panele binme = panel kalınlığı − boşluk (arkalık düzleminde u ekseni = dolabın eni). 0 → binme yazılmaz (tam örter).
  const sideGapOf = (c: QuickBodyConfig | null) => (c?.back.placement === 'outer' ? Math.max(0, c.back.sideGap ?? 0) : 0);
  const sideGap = sideGapOf(cfg), sideCover = Math.max(0, cfg.thickness - sideGap);
  // Arkalığın sınırlarını değiştiren kayıt ayarı değiştiyse arkalık silinip yeniden kurulur; yoksa yerinde güncellenir.
  const backKeyOf = (c: QuickBodyConfig | null) => (['top', 'bottom'] as const).map(f => {
    if (!c) return 'none';
    const r = railsOf(c, f);
    return `${r.panel ? 'P' : '-'}:${r.rear.kind}:${r.rear.join ?? 'panel'}:${c.back.enabled && c.back.placement === 'inner' ? r.backRel : 'groove'}:${r.rear.setback}`;
  }).join('|');
  // Silinip yeniden kurulan arkalık askı ayarını (aparat + köşeler + kaydırma) kaybetmesin: sırayla yeni arkalığa taşınır.
  const carryHanger = live.map(g => g.hanger);
  // KERTİK yüzünden yeniden kurulan arkalık DOLABIN ARKALIK AYARINI korur:
  // tip, kalınlık, kanal ölçüleri, kenar ilişkileri, ad; arkalık sayısı aynıysa bölmeleri de. Ayar kullanıcının
  // arkalık kartında değiştirdiği haliyle gruptadır — hızlı gövde ayarındaki (cfg.back) ilk değerlere dönülmez.
  const carryBack = opts.keepParts ? live.map(g => ({
    placement: g.placement, thickness: g.thickness, setback: g.setback, inset: g.inset, gap: g.gap, name: g.name,
    ...(g.grooveClear ? { grooveClear: { ...g.grooveClear } } : {}), ...(g.grooveClearBy ? { grooveClearBy: JSON.parse(JSON.stringify(g.grooveClearBy)) as BackGroup['grooveClearBy'] } : {}),
    ...(g.edgeRel ? { edgeRel: { ...g.edgeRel } } : {}), tree: JSON.parse(JSON.stringify(g.tree)) as BackGroup['tree'],
  })) : [];
  // Kertik değiştiyse de (arka yüz daraldı / bölündü, sınır artık kertik paneli) arkalık yeni sınırlarıyla yeniden kurulur.
  const hadBack = live.length > 0;
  // Yeniden kurulan arkalık SIRADAKİ YERİNİ korur (yeni üyeler listenin sonuna eklenir → raf / dikme arkalıktan önce sayılıp içinden geçerdi):
  // eski üyelerden sonra gelen ilk VF çapa alınır, yeni üyeler onun önüne taşınır.
  let backAnchor: string | null = null;
  if (live.length && (backKeyOf(prevCfg) !== backKeyOf(cfg) || (body.parameters?.quickBodyNotch ?? '') !== notchSig)) {
    const all = useAppStore.getState().virtualFaces, old = new Set(live.flatMap(g => g.memberVfIds));
    const last = all.reduce((k, f, i) => (old.has(f.id) ? i : k), -1);
    backAnchor = last < 0 ? null : all.slice(last + 1).find(f => f.shapeId === body.id && !old.has(f.id))?.id ?? null;
    for (const g of live) deleteBackGroupWithMembers(g.id);
    live = [];
  }
  if (opts.keepParts && !hadBack) return { panelCount: newVfs.length, backCreated, warnings };   // kullanıcı arkalığı kaldırmış: geri gelmez
  if (!b.enabled) {
    for (const g of live) deleteBackGroupWithMembers(g.id);
  } else if (live.length) {
    for (const g of live) {
      useAppStore.getState().updateBackGroup(g.id, depthInit(refVfFor(g.axis, g.side, g.faceBox)));
      // Kertik eşitlemesi (keepParts) arkalığın ayarına dokunmaz: kullanıcının arkalık kartında verdiği tip / ölçü yerinde kalır.
      if (opts.keepParts) continue;
      await setBackDefaults(g.id, {
        placement: b.placement, thickness: b.thickness, setback: b.setback, inset: b.inset,
        grooveClear: { front: b.clear.front, back: b.clear.back, depth: b.clear.depth },
      });
      // Boşluk hiç verilmediyse dokunulmaz (arkalık kartında elle verilmiş binme korunur).
      if (b.placement === 'outer' && (sideGap > 0 || sideGapOf(prevCfg) > 0)) for (const e of ['uMin', 'uMax'] as const) await setBackEdgeCover(g.id, e, sideCover);
    }
    backCreated = true;
  } else {
    const fresh = shapeById(body.id); if (!fresh) return { panelCount: newVfs.length, backCreated, warnings };
    const cy = (y0 + lift + t + (y1 - t)) / 2;
    // Eğimli arka yüz buraya girmez: orada arkalık yüzün kendi panelidir (aşağıda `slopedQuickBack`); dik levha eğimli yüzde durmaz.
    const rears = roleFaces('rear').filter(flatRear);
    const targets = rears.length ? rears.map(f => ({ axis: f.axis, side: f.side, click: [f.center[0], cy, f.center[2]] as Vec3, box: f.bounds as CavityBox | undefined }))
      : noRoles ? [{ axis: BACK_AXIS as 0 | 1 | 2, side: BACK_SIDE as 1 | -1, click: [(x0 + x1) / 2, cy, z0] as Vec3, box: undefined }] : [];
    if (!targets.length && !slopedRears.length) warnings.push('Back: no face with the Rear role.');
    const seenKeys = new Set<string>();
    targets.forEach((tg, i) => {
      const picks = backCandidatesAt(fresh, tg.axis, tg.side, tg.click, undefined, undefined, tg.box);
      if (!picks.length) { warnings.push(`Back${i ? ` ${i + 1}` : ''}: no candidate between the panels.`); return; }
      // Aday = yeni panellerin arası; puan = sınır panellerinin kenarı kaplama oranı toplamı (eşitlikte büyük alan) — salt sayı L köşede
      // komşu yüzün kısa kaydını yan sınır sayıp arkalığı yukarı taşıyordu.
      const ours = new Set(newVfs.filter(v => v.backBound !== false).map(v => v.id));
      const { u: pu, v: pv } = planeAxes(tg.axis);
      const cover = (r: { vfId?: string }, cx: 0 | 1 | 2, c0: number, c1: number) => {
        if (!r.vfId || !ours.has(r.vfId)) return 0;
        const pnl = panelOfVf(r.vfId); const bx = pnl ? panelLocalBox(pnl, fresh) : null;
        return bx && c1 - c0 > 1 ? Math.max(0, Math.min(bx.max[cx], c1) - Math.max(bx.min[cx], c0)) / (c1 - c0) : 0;
      };
      const score = (p: typeof picks[number]) => cover(p.bounds.uMin, pv, p.inner.v0, p.inner.v1) + cover(p.bounds.uMax, pv, p.inner.v0, p.inner.v1)
        + cover(p.bounds.vMin, pu, p.inner.u0, p.inner.u1) + cover(p.bounds.vMax, pu, p.inner.u0, p.inner.u1);
      const pick = [...picks].sort((a, b) => score(b) - score(a) || b.area - a.area)[0];
      if (seenKeys.has(pick.key)) return;
      seenKeys.add(pick.key);
      // Eski arkalığın ayarı: aynı sıradaki (arka yüz bölündüyse ilk) arkalıktan. Bölmeler yalnız arkalık sayısı değişmediyse taşınır (bölünen
      // yüzde her parçaya aynı bölme kopyalanmasın); yoksa kökteki parçanın kendi değerleri.
      const old = carryBack.length ? carryBack[Math.min(i, carryBack.length - 1)] : null;
      const { tree: oldTree, name: oldName, ...oldRest } = old ?? { tree: null, name: undefined };
      const keepTree = !!oldTree && (carryBack.length === targets.length || oldTree.kind === 'leaf');
      const g = createBackGroupFromPick(fresh.id, pick, old?.placement ?? b.placement, (carryBack.length === targets.length && oldName) || (i ? `Back ${i + 1}` : 'Back'), {
        thickness: Math.max(1, b.thickness), setback: Math.max(0, b.setback), inset: Math.max(0, b.inset),
        grooveClear: { front: Math.max(0, b.clear.front), back: Math.max(0, b.clear.back), depth: Math.max(0, b.clear.depth) }, quickBody: true,
        ...(old ? oldRest : {}), ...(keepTree && oldTree ? { tree: oldTree } : sideGap > 0 ? { tree: { ...makeBackLeaf(), cover: { uMin: sideCover, uMax: sideCover } } as BackGroup['tree'] } : {}),
        ...depthInit(refVfFor(tg.axis, tg.side, tg.box), pick.depth),
      }, !opts.keepParts);
      if (g && carryHanger[i]) useAppStore.getState().updateBackGroup(g.id, { hanger: carryHanger[i] });
      backCreated = backCreated || !!g;
    });
    if (!opts.keepParts) useAppStore.getState().setSelectedBackGroupId(null);
    if (backAnchor) {
      const fresh = new Set(quickBackGroupsOf(body.id).flatMap(g => g.memberVfIds));
      useAppStore.setState(s => {
        const rest = s.virtualFaces.filter(f => !fresh.has(f.id)), at = rest.findIndex(f => f.id === backAnchor);
        return at < 0 || !fresh.size ? {} : { virtualFaces: [...rest.slice(0, at), ...s.virtualFaces.filter(f => fresh.has(f.id)), ...rest.slice(at)] };
      });
    }
  }
  return { panelCount: newVfs.length, backCreated, warnings };
}
