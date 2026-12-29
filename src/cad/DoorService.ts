import {
  type CavityBox, type DoorAlign, type DoorBond, type DoorBoundRef, type DoorBounds, type DoorEdgeGaps, type DoorGroup, type DoorJointRef,
  type DoorCurve, type DoorLeafSplit, type DoorNode, type DoorPick, type DoorRect, type DoorType, type GapSpec, type PanelGroup, type Shape, type VirtualFace,
  panelOfVf, requestRebuild, shapeById, useAppStore,
} from './store';
import type { BufferAttribute, BufferGeometry } from 'three';
import { type BrepTriInfo, type Vec3, genId, round1 } from './Geometry';
import { clipHalfPlane, panelHasRotation, polyArea } from './Geometry';
// DİKKAT: DoorService ↔ PanelGroupService döngüsel import — üst düzeyde PanelGroupService bağlarını okuma (TDZ); yalnız fonksiyon içinde.
import {
  GROUP_PANEL_THICKNESS, liveFaceBox, resplitNode, nearSlabsOf, adoptEdgeSlabs, applyGapEdit, applyGapEditProportional, bodyLocalBox, boxSpan,
  collectObstacles, createPanelGroupFromCavity, cycleGapMode, editGroupGap, gridForObstacles, groupFacing, memberThicknessesOf, panelLocalBox,
  passiveGapIndex, rayCavityCandidates, redistributeForThickness,
} from './PanelGroupService';
import {
  type BoundPanel, type EdgeInfo, type JointTargets, type LeafOf, type PlaneRect, type Pt2, type SlabCut, type SolvedBox, type SplitJoint, EDGE_KEYS,
  alignedMin, boundEdgeInfo, cloneTree, collectBoundPanels, collectRotatedCuts, cutBands, cutActsOnPanel, cutCoverFar, cutsActing, cutEdgeOf, cutsOfEdges, depthOptions, jointCenter,
  jointKey, leavesSplittableAt, polyChanged, polyRect, pruneRefs, rayBoxEntry, rectKey, rectPoly, removeMemberVfs, renameMemberVfs, sameBounds,
  sameTree, setMemberPanelThickness, slabVfGeometry, solveTree, spacingResize, splitGapsOf, unsolveTree, findNode as findDoorNode,
  findNode as findSolvedNode, jointRefs as doorJointRefs, planeAxes as doorPlaneAxes, replaceNode as replaceDoorNode,
  spacingTargetsInScope as doorSpacingTargetsInScope, treeJoints as doorJoints, treeLeaves as doorLeaves,
} from './PanelGroupService';

// KAPAKLAR — arkalık BackService'te, ortak saf yardımcılar PanelGroupService'te.
//  • Sınır = doorBound paneller, yoksa gövde kenarı; iç kapak iç yüzler arasına, dış kapak dış yüzlere kadar.
//  • Bölme = ağaç (DoorGroup.tree), alan çocuklara katsayıyla dağılır. Kapak VF'leri her rebuild'de yazılır; damgalamaz, engel değildir.
//  • Dönmüş sınır paneli kenar olmaz, kapağı büyük-yüz düzlemiyle keser. Bağ tek yönlü: derz levhayı izler (refs) ya levha derzi (doorBond).

export {
  doorJointRefs, doorJoints, doorLeaves, doorPlaneAxes, doorSpacingTargetsInScope, findDoorNode, findSolvedNode, replaceDoorNode,
  cutBands as doorCutBands,
};
export { gapMode as doorSizeMode, passiveGapIndex as passiveSizeIndex } from './PanelGroupService';
export type { Pt2 };

export const DOOR_THICKNESS = 18;
export const DOOR_GAP = 3;
const TOL = 0.5;
const MIN_DOOR_SPAN = 40;
/** Yüz seçiminde sınır panelinin yüz düzlemine ulaşma payı (mm). */
const REACH_TOL = 60;
const MIN_DOOR_SIZE = 1;
const PREVIEW_ID = 'önizleme';
const MAX_DOOR_SPLIT = 12;
const NEAR_EXTRA = 3;        // kapak kenarı ile levha arasındaki "yaklaşma" payı (mm), boşluğun üstüne
const THIN_PANEL = 60;       // levha sayılacak en büyük kalınlık (mm); daha kalını (arkalık vb.) sayılmaz
export const JOINT_NEAR = 30;   // levha merkezi ile derz merkezi arası en büyük uzaklık (mm; + yarım kalınlık + yarım derz)

export const isDoorPanel = (p: any): boolean => !!p?.parameters?.doorGroupId;
export const isDoorVf = (vf: any): boolean => !!vf?.doorGroupId;
export const doorGroupName = (g: Pick<DoorGroup, 'name'>) => g.name ?? 'Door';
export const doorPlacementLabel = (p: DoorGroup['placement']) => (p === 'inner' ? 'Inner' : 'Outer');

/** Kartta iki sıra: açılan kapaklar (sol · sağ · çift · yukarı · aşağı) / öbürleri (katlanır · çekmece · yönsüz · sabit · boş). */
export const DOOR_TYPES: DoorType[] = ['left', 'right', 'double', 'up', 'down', 'fold', 'drawer', 'plain', 'fixed', 'empty'];
export const DOOR_TYPE_LABEL: Record<DoorType, string> = {
  left: 'Left', right: 'Right', up: 'Lift-up', down: 'Drop-down', double: 'Double', fold: 'Bi-fold', drawer: 'Drawer', fixed: 'Fixed', plain: 'Plain', empty: 'Empty',
};
export const DOOR_TYPE_TITLE: Record<DoorType, string> = {
  left: 'Left — hinged on the left, opens to the right (as seen from the front)',
  right: 'Right — hinged on the right, opens to the left',
  up: 'Up — lift-up flap, hinged at the top',
  down: 'Down — drop-down flap, hinged at the bottom',
  double: 'Double — two leaves side by side (left + right hinged); the door is split in two, each leaf sized within the door',
  fold: 'Fold — bi-fold lift-up, two leaves stacked; the door is split in two vertically, each leaf sized within the door',
  drawer: 'Drawer — drawer front (no hinges, pulls out)',
  fixed: 'Fixed — no hinges; fixed / false front panel',
  plain: 'Plain — a door with no opening direction: just the door panel, no hinge side marked',
  empty: 'Empty — this area is split and sized like a door, but nothing is placed here (open shelf, niche, appliance opening)',
};
export const doorLeafAxis = (t: DoorType | undefined): 'u' | 'v' | null => (t === 'double' ? 'u' : t === 'fold' ? 'v' : null);
/** Yaprağın ürettiği üye (VF / panel) sayısı: boş bölme 0, çift / katlanır 2, ötekiler 1. Üye sırası = bu sayılarla DFS yaprak sırası. */
export const doorLeafMembers = (t: DoorType | undefined): 0 | 1 | 2 => (t === 'empty' ? 0 : doorLeafAxis(t) ? 2 : 1);
/** Bölünen yaprağın tipi yeni parçalara geçer mi: menteşe yönü olmayan tipler (çekmece dışında) olduğu gibi çoğalır — boş bölme boş, yönsüz
 *  kapak yönsüz kalır. Menteşeli kapak yan yana bölününce parçalar sırasına göre sol / sağ menteşe alır (eski davranış). */
const keepsTypeOnSplit = (t: DoorType | undefined): t is 'plain' | 'empty' => t === 'plain' || t === 'empty';
/** Varsayılan tip: sol yarı left, sağ yarı right (çift kapağın doğal menteşeleri). */
export const defaultDoorType = (c: number, count: number): DoorType => (count >= 2 && c >= count / 2 ? 'right' : 'left');

/** ÖN yüz adayı (PlinthService.bodyFacesByRole(body, 'front')): eksen, yön, köşe kutusu (eksen boyunca = yüz düzlemi). */
export interface FrontFace { axis: 0 | 1 | 2; side: 1 | -1; bounds: { min: Vec3; max: Vec3 } }
/** Tıklama önce front rolündeki yüzlere gider (L köşe dolabı); hiçbirini kesmiyorsa gövde kutusuna girdiği yüz. Kamera içerideyse null. */
export function rayDoorEntry(o: Vec3, d: Vec3, b: CavityBox, fronts?: FrontFace[]): { axis: 0 | 1 | 2; side: 1 | -1; point: Vec3; faceBox?: CavityBox } | null {
  let best: { f: FrontFace; t: number } | null = null;
  for (const f of fronts ?? []) {
    if (Math.abs(d[f.axis]) < 1e-9) continue;
    const plane = f.bounds.min[f.axis];
    const t = (plane - o[f.axis]) / d[f.axis];
    if (!(t > 0)) continue;
    const p: Vec3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    const inside = ([0, 1, 2] as const).every(a => a === f.axis || (p[a] >= f.bounds.min[a] - 1 && p[a] <= f.bounds.max[a] + 1));
    if (inside && (!best || t < best.t)) best = { f, t };
  }
  if (best) {
    const { f, t } = best;
    const point: Vec3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]; point[f.axis] = f.bounds.min[f.axis];
    return { axis: f.axis, side: f.side, point, faceBox: { min: [...f.bounds.min] as Vec3, max: [...f.bounds.max] as Vec3 } };
  }
  const e = rayBoxEntry(o, d, b);
  if (!e) return null;
  const point: Vec3 = [o[0] + d[0] * e.t, o[1] + d[1] * e.t, o[2] + d[2] * e.t];
  return { axis: e.axis, side: e.pos ? -1 : 1, point };
}
/** Grubun gövde kutusu: seçildiği ön yüzün kutusu (`faceBox`; eksen boyunca = yüz düzlemi → kapak düzlemi orası), yoksa gövde kutusu. */
function doorBodyBox(group: Pick<DoorGroup, 'faceBox'> & Partial<Pick<DoorGroup, 'axis' | 'side'>>, parent: Shape): CavityBox | null {
  const all = bodyLocalBox(parent);
  if (!all || !group.faceBox) return all;
  // Kurulu grup: yüz CANLI eşlenir (gövde derinliği / çıkarma değişince kapak yüzle gider); seçim anında saklı kutu.
  if (group.axis != null && group.side != null) return liveFaceBox(parent, group.axis, group.side, group.faceBox);
  return { min: [...group.faceBox.min] as Vec3, max: [...group.faceBox.max] as Vec3 };
}

export type DoorBoundPanel = BoundPanel;
/** Kapak sınırı panelleri (gövde-yerel kutu); kapaklar ve dönmüş paneller hariç. onlyBound=false: işaretsizler de (derz parçalama). */
export function collectDoorBoundPanels(
  parent: Shape, shapes: Shape[] = useAppStore.getState().shapes, vfs: VirtualFace[] = useAppStore.getState().virtualFaces, onlyBound = true,
): DoorBoundPanel[] {
  return collectBoundPanels(parent, shapes, vfs, vf => (!onlyBound || !!vf.doorBound) && !isDoorVf(vf));
}

/** Dönmüş sınır paneli: büyük-yüz normali + o normaldeki [dMin,dMax] + kutu; pts = tekil köşeler (şema ön görünüşü). */
export type DoorCut = SlabCut;
export function collectDoorCuts(
  parent: Shape, shapes: Shape[] = useAppStore.getState().shapes, vfs: VirtualFace[] = useAppStore.getState().virtualFaces,
): DoorCut[] {
  return collectRotatedCuts(parent, shapes, vfs, vf => !!vf.doorBound && !isDoorVf(vf));
}

// Üyeyi dönmüş panellerin büyük-yüz düzlemleriyle kırpar; kapağın iki yüzeyinde ölçülür, kısıtlayıcı olan tutulur.
function clipMemberByCuts(
  m: PlaneRect, cuts: DoorCut[], axis: 0 | 1 | 2, side: 1 | -1, placement: DoorGroup['placement'], thickness: number, front: number,
  gapIn: number | DoorEdgeGaps, over?: Pick<DoorGroup, 'halfOverlay' | 'noOverlay'>, ref?: [number, number],
): Pt2[] | null {
  if (!cuts.length) return null;
  const { u, v } = doorPlaneAxes(axis);
  let poly = rectPoly(m);
  const planes = placement === 'outer' ? [front, front + side * thickness] : [front - side * thickness, front];
  // Tutulan taraf: çıpa (tıklanan nokta / anchor) varsa o, yoksa üyenin merkezi.
  const cu = ref ? ref[0] : (m.u0 + m.u1) / 2, cv = ref ? ref[1] : (m.v0 + m.v1) / 2;
  let any = false;
  for (const c of cuts) {
    const ovU = Math.min(c.box.max[u], m.u1) - Math.max(c.box.min[u], m.u0), ovV = Math.min(c.box.max[v], m.v1) - Math.max(c.box.min[v], m.v0);
    if (ovU < TOL || ovV < TOL) continue;
    const A = c.n[u], B = c.n[v], Na = c.n[axis];
    const ce = cutEdgeOf(c, c.at?.[0] ?? cu, c.at?.[1] ?? cv, axis, front);
    if (!ce) continue;
    const gap = typeof gapIn === 'number' ? gapIn : gapIn[ce.edge];
    // None: örtülebilir panelde de kapak iç yüzde biter (düz kenardaki kural).
    const coverFar = !over?.noOverlay?.[ce.edge] && cutCoverFar(c, axis, side, placement, front);
    // Yarım binme: uzak yüz yerine levhanın ortası (düz kenardaki (iç+dış)/2 kuralı).
    const halfHere = coverFar && !!over?.halfOverlay?.[ce.edge];
    const mid = (c.dMin + c.dMax) / 2;
    const before = poly, s = ce.keepBelow ? 1 : -1, near = ce.keepBelow ? c.dMin : c.dMax, far = ce.keepBelow ? c.dMax : c.dMin;
    const lim = (halfHere ? mid : coverFar ? far : near) - s * gap, C = Math.min(...planes.map(pa => s * (lim - Na * pa)));
    if (cutActsOnPanel(poly, c, ce.edge, u, v, s * A, s * B, C)) poly = clipHalfPlane(poly, s * A, s * B, C);
    // Kesim üyeyi yok ediyorsa atlanır.
    if (poly.length < 3 || polyArea(poly) < MIN_DOOR_SPAN * MIN_DOOR_SPAN) { poly = before; continue; }
    if (polyChanged(poly, before)) any = true;
  }
  return any ? poly : null;
}

export function setVfDoorBound(vfId: string, on: boolean): void {
  const st = useAppStore.getState();
  const vf = st.virtualFaces.find(f => f.id === vfId);
  if (!vf || !!vf.doorBound === on) return;
  st.updateVirtualFace(vfId, { doorBound: on });
  if (on) adoptBoundsAfterMark(vf.shapeId);
}
/** Sınır işaretinden sonra: gövde kenarına bağlı kenarı bu levhayı devralan gruplar hemen yeniden yazılır (rebuild). */
function adoptBoundsAfterMark(shapeId: string): void {
  const st = useAppStore.getState();
  const parent = shapeById(shapeId, st.shapes);
  if (!parent) return;
  for (const g of st.doorGroups) {
    if (g.shapeId !== shapeId) continue;
    const rb = resolveDoorBounds(g, parent, st.shapes, st.virtualFaces);
    if (!sameBounds(rb, g.bounds)) void writeDoorGroup(g, { bounds: rb });
  }
}

type SideOpt = EdgeInfo & { cross: [number, number]; name: string };

// Kenar kuralı: P = derinlik referansının ön yüzü; outer [P, P+t], inner [P−t, P]. Outer'da panel gerideyse dış yüz, öne taşıyorsa iç yüz.
// Yarım binme yalnız örtülen kenarda: (iç+dış)/2.
type DoorEdges = { l: EdgeInfo; r: EdgeInfo; b: EdgeInfo; t: EdgeInfo };
type HalfOverlay = DoorGroup['halfOverlay'];
const edgeCovered = (x: EdgeInfo, side: 1 | -1, placement: DoorGroup['placement'], P: number) =>
  x.front != null && placement === 'outer' && (side > 0 ? x.front <= P + TOL : x.front >= P - TOL);
function rectAtDepth(e: DoorEdges, side: 1 | -1, placement: DoorGroup['placement'], P: number, half?: HalfOverlay, none?: HalfOverlay): DoorRect {
  const pick = (x: EdgeInfo, h: boolean | undefined, n: boolean | undefined) => {
    if (!edgeCovered(x, side, placement, P) || n) return x.inner;   // None: örtülebilir kenarda da iç yüzde biter
    return h ? (x.inner + x.outer) / 2 : x.outer;
  };
  return {
    u0: pick(e.l, half?.uMin, none?.uMin), u1: pick(e.r, half?.uMax, none?.uMax),
    v0: pick(e.b, half?.vMin, none?.vMin), v1: pick(e.t, half?.vMax, none?.vMax), front: P,
  };
}

// Kapak adayları: dört yandaki sınır seçeneklerinin her kombinasyonu; panel çapraz açıklıkla örtüşmeli. Alan büyükten küçüğe.
export function doorCandidatesAt(parent: Shape, axis: 0 | 1 | 2, side: 1 | -1, click: Vec3, shapes?: Shape[], vfs?: VirtualFace[], faceBox?: CavityBox): DoorPick[] {
  // `faceBox` = tıklanan ön yüzün kutusu: kapak düzlemi o yüz; çentik yüzünde derinlik yüz düzlemine kıstırılır.
  const body = doorBodyBox({ faceBox }, parent);
  if (!body) return [];
  const { u, v } = doorPlaneAxes(axis);
  const bodyFront = side > 0 ? body.max[axis] : body.min[axis];
  // Yüz seçiminde yalnız o yüzün önünde kalan ve yüz düzlemine ulaşan sınır panelleri.
  const inFace = (b: CavityBox) => !faceBox || ([u, v] as const).every(a => Math.min(b.max[a], faceBox.max[a]) - Math.max(b.min[a], faceBox.min[a]) > TOL);
  const reaches = (b: CavityBox) => !faceBox || (b.min[axis] <= bodyFront + REACH_TOL && b.max[axis] >= bodyFront - REACH_TOL);
  const bounds = collectDoorBoundPanels(parent, shapes, vfs, true).filter(bp => inFace(bp.box) && reaches(bp.box));
  const cu = click[u], cv = click[v];
  const frontOf = (b: CavityBox) => (faceBox ? bodyFront : (side > 0 ? b.max[axis] : b.min[axis]));
  // Gövde kenarı da seçenektir, o yanda gövde kenarına dayanan sınır paneli yoksa (yalnız iç dikme işaretliyken BÜTÜN kapak da aday).
  const optsFor = (ax: 0 | 1 | 2, cx: 0 | 1 | 2, c: number, minSide: boolean): SideOpt[] => {
    const out: SideOpt[] = [];
    const edge = minSide ? body.min[ax] : body.max[ax];
    for (const bp of bounds) {
      const b = bp.box;
      const onSide = minSide ? b.max[ax] <= c + TOL : b.min[ax] >= c - TOL;
      if (!onSide) continue;
      out.push({
        ref: { vfId: bp.vfId }, inner: minSide ? b.max[ax] : b.min[ax], outer: minSide ? b.min[ax] : b.max[ax],
        cross: [b.min[cx], b.max[cx]], front: frontOf(b), name: bp.name,
      });
    }
    if (!out.some(o => Math.abs(o.outer - edge) <= TOL)) {
      out.push({ ref: { body: true }, inner: edge, outer: edge, cross: [body.min[cx], body.max[cx]], front: null, name: 'Body' });
    }
    return out;
  };
  const L = optsFor(u, v, cu, true), R = optsFor(u, v, cu, false), B = optsFor(v, u, cv, true), T = optsFor(v, u, cv, false);
  const overlaps = (cross: [number, number], a0: number, a1: number) => Math.min(cross[1], a1) - Math.max(cross[0], a0) > TOL;
  // Açılı sınır panelleri: aday alanı tıklanan noktanın tarafına kırpılır (panelin iki yanına da kapak atılabilir).
  const cuts = collectDoorCuts(parent, shapes, vfs);
  const at: [number, number] = [cu, cv];
  const shrink = (placement: DoorGroup['placement'], r: DoorRect) =>
    rectByCuts({ axis, side, placement, thickness: DOOR_THICKNESS, gap: DOOR_GAP }, r, cuts, at);
  const seen = new Set<string>();
  const out: DoorPick[] = [];
  for (const l of L) for (const r of R) for (const b of B) for (const t of T) {
    const between: DoorRect = { u0: l.inner, u1: r.inner, v0: b.inner, v1: t.inner, front: 0 };
    if (between.u1 - between.u0 < MIN_DOOR_SPAN || between.v1 - between.v0 < MIN_DOOR_SPAN) continue;
    if (!overlaps(l.cross, between.v0, between.v1) || !overlaps(r.cross, between.v0, between.v1)) continue;
    if (!overlaps(b.cross, between.u0, between.u1) || !overlaps(t.cross, between.u0, between.u1)) continue;
    const key = rectKey(between);
    if (seen.has(key)) continue;
    seen.add(key);
    const edges = { l, r, b, t };
    const depths = depthOptions([l, r, b, t], side, bodyFront);
    const boundsRef: DoorBounds = { uMin: l.ref, uMax: r.ref, vMin: b.ref, vMax: t.ref };
    const panelN = [l, r, b, t].filter(o => o.front != null).length;
    depths.forEach((d, di) => {
      const inner = shrink('inner', rectAtDepth(edges, side, 'inner', d.front)), outer = shrink('outer', rectAtDepth(edges, side, 'outer', d.front));
      out.push({
        key: `${axis}${side > 0 ? '+' : '-'}:${key}@${Math.round(d.front)}`, axis, side, bounds: boundsRef,
        inner, outer, at, ...(faceBox ? { faceBox: { min: [...faceBox.min] as Vec3, max: [...faceBox.max] as Vec3 } } : {}),
        area: (inner.u1 - inner.u0) * (inner.v1 - inner.v0), boundPanelCount: panelN,
        depth: d.ref, depthIndex: di, depthCount: depths.length,
      });
    });
  }
  out.sort((a, b) => b.area - a.area || a.boundPanelCount - b.boundPanelCount || side * (b.inner.front - a.inner.front));
  return out;
}

export interface DoorMemberRect {
  u0: number; u1: number; v0: number; v1: number;
  leafId: string; type: DoorType; leaf: number; leafCount: number;
  poly?: Array<{ x: number; y: number }>;
}
type DoorLeaf = LeafOf<DoorNode>;
export type DoorNodeSolved =
  | { id: string; kind: 'leaf'; type: DoorType; leafSplit?: DoorLeafSplit; u0: number; u1: number; v0: number; v1: number; depth: number }
  | {
    id: string; kind: 'split'; axis: 'u' | 'v'; sizes: GapSpec[]; gaps: number[]; children: DoorNodeSolved[];
    targetSize?: number; refs?: Record<number, DoorJointRef>; u0: number; u1: number; v0: number; v1: number; depth: number;
  };
export interface DoorSolution { rect: DoorRect; tree: DoorNode; solved: DoorNodeSolved; members: DoorMemberRect[]; bounds?: DoorBounds; /** eğri yüzü izleyen grup: güncel kesit çizgisi */ run?: DoorRun }
/** `${splitId}:${k}` → bağlı derzin merkezi (bölmenin ekseninde). */
export type DoorJointTargets = JointTargets;
export type DoorLayout = Pick<DoorGroup, 'rect' | 'tree' | 'edgeGaps' | 'gap'>;

export const makeDoorLeaf = (type: DoorType, leafSplit?: DoorLeafSplit): DoorNode =>
  ({ id: genId('dl'), kind: 'leaf', type, ...(leafSplit ? { leafSplit } : {}) });
/** Kenar boşlukları; NEGATİF değer = kenar panelinin içine giriş (kanallı arkalık). Kapak girişleri ≥ 0 tutulur (setDoorEdgeGap). */
export function edgeGapsOf(g: Pick<DoorGroup, 'gap'> & { edgeGaps?: DoorEdgeGaps }): DoorEdgeGaps {
  const e = g.edgeGaps;
  const of = (x: number | undefined) => (Number.isFinite(x) ? x as number : g.gap);
  return { uMin: of(e?.uMin), uMax: of(e?.uMax), vMin: of(e?.vMin), vMax: of(e?.vMax) };
}
export const doorMemberCount = (g: Pick<DoorGroup, 'tree'>) => doorLeaves(g.tree).reduce((a, l) => a + doorLeafMembers(l.type), 0);
/** Alt ağacın yeni kimlikli kopyası; derz bağları da kopyalanır (levha parçayı kesmiyorsa doorJointTargets bağı yok sayar). */
export function cloneDoorNode(n: DoorNode): DoorNode {
  return cloneTree(n, 'ds', l => {
    const ls = l.leafSplit;
    return { ...l, id: genId('dl'), ...(ls ? { leafSplit: { gap: ls.gap, leaves: ls.leaves.map(x => ({ ...x })) } } : {}) };
  });
}

/** Yaprak çözümü: double/fold kanatları hücreye dağıtılır (kanat arası boşluk yoksa kapak boşluğu). */
function solveDoorLeaf(n: DoorLeaf, at: SolvedBox, gap: number): DoorNodeSolved {
  const ax = doorLeafAxis(n.type);
  if (!ax) return { ...n, leafSplit: undefined, ...at };
  const lg = Number.isFinite(n.leafSplit?.gap) && n.leafSplit!.gap >= 0 ? n.leafSplit!.gap : gap;
  const leaves = redistributeForThickness(n.leafSplit?.leaves ?? [], ax === 'u' ? at.u1 - at.u0 : at.v1 - at.v0, 1, [lg]);
  return { ...n, leafSplit: { gap: lg, leaves }, ...at };
}
/** Ağaç çözümü (kök alanı = dikdörtgen − kenar boşlukları); u: soldan sağa, v: ÜSTTEN aşağı. */
export function solveDoorTree(g: DoorLayout, rect: DoorRect = g.rect, targets?: DoorJointTargets): DoorNodeSolved {
  const e = edgeGapsOf(g);
  const r = { u0: rect.u0 + e.uMin, u1: rect.u1 - e.uMax, v0: rect.v0 + e.vMin, v1: rect.v1 - e.vMax };
  return solveTree(g.tree, r, g.gap, targets, (l, at) => solveDoorLeaf(l, at, g.gap));
}
export function solvedToTree(n: DoorNodeSolved): DoorNode {
  return unsolveTree(n, (l): DoorNode => ({ id: l.id, kind: 'leaf', type: l.type, ...(l.leafSplit ? { leafSplit: l.leafSplit } : {}) }));
}
// Bağlı derz merkezi levhanın güncel kutusundan ('center' / 'min' / 'max' + yarım derz). Levha yok / dönmüş / kalın → hedefsiz.
export function doorJointTargets(group: DoorLayout & Pick<DoorGroup, 'axis'>, parent: Shape, shapes: Shape[]): DoorJointTargets {
  const out: DoorJointTargets = new Map();
  const refs = doorJointRefs(group.tree);
  if (!refs.length) return out;
  const { u, v } = doorPlaneAxes(group.axis);
  // İki yönlü bağ yasak: levhası derzi izleyen (doorBond) bağ yok sayılır.
  const bonded = new Set(useAppStore.getState().panelGroups.filter(pg => pg.doorBond).flatMap(pg => pg.memberVfIds));
  for (const { splitId, k, ref } of refs) {
    const node = findDoorNode(group.tree, splitId);
    if (!node || node.kind !== 'split' || k < 0 || k >= node.children.length - 1) continue;
    if (bonded.has(ref.vfId)) continue;
    const p = panelOfVf(ref.vfId, shapes);
    if (!p || (p.parameters as any)?.parentShapeId !== parent.id || panelHasRotation(p)) continue;
    const box = panelLocalBox(p, parent);
    if (!box) continue;
    const ax = node.axis === 'u' ? u : v;
    const a0 = box.min[ax], a1 = box.max[ax];
    if (!(a1 - a0 > 0) || a1 - a0 > THIN_PANEL) continue;
    const g = splitGapsOf(node, group.gap)[k] ?? group.gap;
    out.set(jointKey(splitId, k), jointCenter(a0, a1, g, ref.align));
  }
  return out;
}
/** Üye dikdörtgenleri (DFS yaprak sırası = VF.doorIndex); double/fold yaprak iki ardışık kanat. BOŞ bölme üye vermez (yerinde panel yok) —
 *  yeri ağaçta durur: ölçü zinciri, derzler ve komşu kapaklar onu bir kapak gibi görür (`doorEmptyRects` şemada çizer). */
export function doorMemberRects(solved: DoorNodeSolved): DoorMemberRect[] {
  const out: DoorMemberRect[] = [];
  const walk = (n: DoorNodeSolved) => {
    if (n.kind === 'split') { n.children.forEach(walk); return; }
    if (n.type === 'empty') return;
    const ax = doorLeafAxis(n.type), split = n.leafSplit;
    const base = { leafId: n.id, type: n.type };
    if (ax && split && split.leaves.length === 2) {
      const [a, b] = split.leaves.map(l => Math.max(0, l.value));
      if (ax === 'u') {
        out.push({ ...base, leaf: 0, leafCount: 2, u0: n.u0, u1: n.u0 + a, v0: n.v0, v1: n.v1 });
        out.push({ ...base, leaf: 1, leafCount: 2, u0: n.u0 + a + split.gap, u1: n.u0 + a + split.gap + b, v0: n.v0, v1: n.v1 });
      } else {
        out.push({ ...base, leaf: 0, leafCount: 2, u0: n.u0, u1: n.u1, v0: n.v1 - a, v1: n.v1 });
        out.push({ ...base, leaf: 1, leafCount: 2, u0: n.u0, u1: n.u1, v0: n.v1 - a - split.gap - b, v1: n.v1 - a - split.gap });
      }
    } else out.push({ ...base, leaf: 0, leafCount: 1, u0: n.u0, u1: n.u1, v0: n.v0, v1: n.v1 });
  };
  walk(solved);
  return out;
}
export const doorMembersOf = (g: DoorLayout) => doorMemberRects(solveDoorTree(g));
/** Boş bölmelerin dikdörtgenleri (şema: kesik çizgili, tıklanır — tipi oradan geri değiştirilir). */
export function doorEmptyRects(solved: DoorNodeSolved): Array<{ leafId: string; u0: number; u1: number; v0: number; v1: number }> {
  const out: Array<{ leafId: string; u0: number; u1: number; v0: number; v1: number }> = [];
  const walk = (n: DoorNodeSolved) => {
    if (n.kind === 'split') n.children.forEach(walk);
    else if (n.type === 'empty') out.push({ leafId: n.id, u0: n.u0, u1: n.u1, v0: n.v0, v1: n.v1 });
  };
  walk(solved);
  return out;
}

// Sonradan konan sınır levhası: gövde kenarına bağlı kapağın o kenarı levhaya geçer (yalnız gövde kenarları devralınır).
export function resolveDoorBounds(
  group: DoorGroup, parent: Shape, shapes: Shape[] = useAppStore.getState().shapes, vfs: VirtualFace[] = useAppStore.getState().virtualFaces,
): DoorBounds {
  if (group.curve || EDGE_KEYS.every(k => group.bounds[k]?.vfId)) return group.bounds;
  const body = doorBodyBox(group, parent);
  if (!body) return group.bounds;
  const bps = collectDoorBoundPanels(parent, shapes, vfs, true);
  if (!bps.length) return group.bounds;
  const { u, v } = doorPlaneAxes(group.axis);
  return adoptEdgeSlabs(group.bounds, body, bps, u, v, group.rect, MIN_DOOR_SPAN);
}

function solveDoorEdges(group: DoorGroup, parent: Shape, shapes: Shape[]): { edges: DoorEdges; P: number; bounds: DoorBounds } | null {
  const body = doorBodyBox(group, parent);
  if (!body) return null;
  const { u, v } = doorPlaneAxes(group.axis);
  const bounds = resolveDoorBounds(group, parent, shapes);
  const ei = (ref: DoorBoundRef, ax: 0 | 1 | 2, minSide: boolean) => boundEdgeInfo(ref, parent, shapes, body, ax, minSide, group.axis, group.side);
  const edges: DoorEdges = { l: ei(bounds.uMin, u, true), r: ei(bounds.uMax, u, false), b: ei(bounds.vMin, v, true), t: ei(bounds.vMax, v, false) };
  const bodyFront = group.side > 0 ? body.max[group.axis] : body.min[group.axis];
  // Derinlik: kayıtlı referans panelin ön yüzü (panel taşınınca izler); yoksa (ya da bulunamazsa) en gerideki sınır panelinin önü.
  const all = [edges.l, edges.r, edges.b, edges.t];
  const fronts = all.map(x => x.front).filter((x): x is number => x != null);
  let P = !fronts.length ? bodyFront : (group.side > 0 ? Math.min(...fronts) : Math.max(...fronts));
  if (group.depthRef?.body) P = bodyFront;
  else if (group.depthRef?.vfId) {
    const hit = all.find(x => x.ref.vfId === group.depthRef!.vfId && x.front != null);
    if (hit) P = hit.front!;
  }
  if (group.faceBox) {
    // Ön yüz seçimi: yüzü aşan sınır panellerinin önü de kapak düzlemidir — yoksa Full bindirme örtülmez, kapak kısa kalır (L).
    P = bodyFront;
    for (const k of ['l', 'r', 'b', 't'] as const) if (edges[k].front != null) edges[k] = { ...edges[k], front: P };
  }
  if (group.setback) P -= group.side * group.setback;
  return { edges, P, bounds };
}
/** Seçme önizlemesi: adayın yerleşime göre dikdörtgeni. */
export const pickRectFor = (pick: DoorPick, placement: DoorGroup['placement']): DoorRect => (placement === 'inner' ? { ...pick.inner } : { ...pick.outer });

export type DoorEdgeKey = keyof DoorBounds;

export function solveDoorGroup(group: DoorGroup, parent: Shape, shapes: Shape[]): DoorSolution | null {
  if (group.curve) return solveCurveGroup(group, parent, shapes);
  const s = solveDoorEdges(group, parent, shapes);
  if (!s) return null;
  const { edges, P, bounds } = s;
  const cutsAll = cutsOfEdges(cutsActing({ bounds, cutBy: group.cutBy }, collectDoorCuts(parent, shapes, undefined)), edges.l, edges.r, edges.b, edges.t);
  const base = rectAtDepth(edges, group.side, group.placement, P, group.halfOverlay, group.noOverlay);
  let rect: DoorRect = rectByCuts(group, base, cutsAll, group.anchor);
  // Dikdörtgen bozuk / çok küçükse önceki korunur.
  if (rect.u1 - rect.u0 < MIN_DOOR_SPAN || rect.v1 - rect.v0 < MIN_DOOR_SPAN) rect = { ...group.rect };
  const solved = solveDoorTree(group, rect, doorJointTargets(group, parent, shapes));
  const members = applyDoorCuts(group, rect, doorMemberRects(solved), cutsAll);
  return { rect, tree: solvedToTree(solved), solved, members, bounds };
}

type DoorCutGroup = Pick<DoorGroup, 'axis' | 'side' | 'placement' | 'thickness' | 'gap' | 'halfOverlay' | 'noOverlay' | 'anchor'> & { edgeGaps?: DoorEdgeGaps };
export function applyDoorCuts(group: DoorCutGroup & Pick<DoorGroup, 'id'>, rect: DoorRect, members: DoorMemberRect[], cuts: DoorCut[]): DoorMemberRect[] {
  if (!cuts.length) return members;
  const eg = edgeGapsOf(group);
  return members.map(m => {
    const poly = clipMemberByCuts(m, cuts, group.axis, group.side, group.placement, group.thickness, rect.front, eg, group, group.anchor);
    return poly ? { ...m, poly } : m;
  });
}

// Açılı sınır panelinde kapak alanı çıpanın (tıklanan nokta) tarafına kırpılıp kutusuna daraltılır; eğik kenar applyDoorCuts'ta çokgen kalır.
export function rectByCuts(
  group: Pick<DoorGroup, 'axis' | 'side' | 'placement' | 'thickness' | 'gap' | 'halfOverlay' | 'noOverlay'>, rect: DoorRect, cuts: DoorCut[], anchor?: [number, number],
): DoorRect {
  if (!anchor) cuts = cuts.filter(c => c.at);
  if (!cuts.length) return rect;
  // Boşluksuz kırpılır: kenar boşluğu kökte (solveDoorTree) düşülür; burada da düşülse eğik köşede boşluk iki kez düşer (basamak).
  const poly = clipMemberByCuts(rect, cuts, group.axis, group.side, group.placement, group.thickness, rect.front, 0, group, anchor);
  if (!poly || poly.length < 3) return rect;
  const out = polyRect(poly, rect.front);
  return out.u1 - out.u0 < MIN_DOOR_SPAN || out.v1 - out.v0 < MIN_DOOR_SPAN ? rect : out;
}

/** Bölge dikdörtgeninin açılı panellerle kırpılmış şekli; withGap=false → kesici yüzünde (şema boşluk şeritlerinin kırpma alanı). */
export function doorCutOutline(group: DoorCutGroup, rect: DoorRect, r: PlaneRect, cuts: DoorCut[], withGap = true): Pt2[] {
  const base = rectPoly(r);
  if (!cuts.length) return base;
  const gaps = withGap ? edgeGapsOf(group) : 0;
  return clipMemberByCuts(r, cuts, group.axis, group.side, group.placement, group.thickness, rect.front, gaps, group, group.anchor) ?? base;
}

// createPanelFromVirtualFace −normal yönünde t uzar → VF düzlemi kapağın DIŞ yüzü: dış kapak ön + side·t, iç kapak ön.
function doorMemberVfGeometry(group: DoorGroup, m: DoorMemberRect, rect: DoorRect, run?: DoorRun): { normal: Vec3; vertices: Vec3[]; center: Vec3; doorSpan?: VirtualFace['doorSpan'] } {
  if (run) return curveMemberVfGeometry(group, m, run);
  const plane = group.placement === 'outer' ? rect.front + group.side * group.thickness : rect.front;
  return slabVfGeometry(group.axis, group.side, plane, m);
}

function doorVfPatch(vf: VirtualFace, group: DoorGroup, sol: DoorSolution): Partial<VirtualFace> | null {
  const i = vf.doorIndex ?? group.memberVfIds.indexOf(vf.id);
  const m = sol.members[i];
  if (!m) return null;
  const g = doorMemberVfGeometry(group, m, sol.rect, sol.run);
  return { normal: g.normal, vertices: g.vertices, center: g.center, regionAnchor: g.center, doorSpan: g.doorSpan } as any;
}

/** Regen kancası (PanelEngine): gövdenin kapak VF'lerini grup çözümüyle yeniden yazar. */
export function recalculateDoorVfs(parent: Shape, vfs: VirtualFace[], shapes: Shape[], groups: DoorGroup[]): Map<string, VirtualFace> {
  const out = new Map<string, VirtualFace>();
  for (const g of groups) {
    if (g.shapeId !== parent.id) continue;
    const sol = solveDoorGroup(g, parent, shapes);
    if (!sol) continue;
    for (const vf of vfs) {
      if (vf.shapeId !== parent.id || vf.doorGroupId !== g.id) continue;
      const patch = doorVfPatch(vf, g, sol);
      if (patch) out.set(vf.id, { ...vf, ...patch });
    }
  }
  return out;
}

/** Derz: iki kapak arası boşluk [p0, p1], çapraz eksende [c0, c1]. */
export type DoorJoint = SplitJoint;

export interface DoorNearPanel {
  vfId: string; panelId: string; name: string;
  kind: 'u' | 'v';
  a0: number; a1: number; c0: number; c1: number;
  behind: boolean;
  /** Grup kenarı levhası: yarım binme geçerli, hizalama yok. */
  edge?: DoorEdgeKey;
  groupId?: string; memberIndex?: number;
  joint?: DoorJoint;
  /** master 'panel' = DoorNode.refs (derz levhayı izler); 'door' = PanelGroup.doorBond (levha derzi izler). */
  ref?: { splitId: string; k: number; align: DoorAlign; master: 'panel' | 'door' };
  poly?: Pt2[];
}

// Dış kapakta şemada gösterilecek sınır levhaları (iç kapak → boş). allPanels=true → işaretsizler de (işaretsiz dikme de derzi keser).
export function doorNearPanels(
  group: DoorGroup, parent: Shape, shapes: Shape[], vfs: VirtualFace[], panelGroups: PanelGroup[], members?: DoorMemberRect[], allPanels = false,
): DoorNearPanel[] {
  if (group.placement !== 'outer' || group.curve) return [];   // iç kapakta şerit yok · eğri yüzde ölçü açınımdır, levhanın gerçek yeriyle karşılaştırılmaz
  const { u, v } = doorPlaneAxes(group.axis);
  const solved = solveDoorTree(group);
  const ms = members ?? doorMemberRects(solved);
  const joints = doorJoints(solved);
  const near = Math.max(group.gap, 0) + NEAR_EXTRA;
  const front = group.rect.front;
  const rb = resolveDoorBounds(group, parent, shapes, vfs);
  const edgeOf = (vfId: string): DoorEdgeKey | undefined => EDGE_KEYS.find(k => rb[k]?.vfId === vfId);
  const jointAt = (splitId: string, k: number) => joints.find(j => j.splitId === splitId && j.k === k);
  const refs = doorJointRefs(group.tree);
  // Bağlı derz: levhayı izleyen derz (refs, master 'panel') ya da derzi izleyen levha (doorBond, master 'door').
  const boundJoint = (vfId: string, kind: 'u' | 'v', pg: PanelGroup | undefined, memberIndex: number | undefined):
    { ref: NonNullable<DoorNearPanel['ref']>; joint?: SplitJoint } | null => {
    const onAxis = (splitId: string, k: number) => joints.some(j => j.splitId === splitId && j.k === k && j.axis === kind);
    const bound = refs.find(r => r.ref.vfId === vfId && onAxis(r.splitId, r.k));
    if (bound) return { ref: { splitId: bound.splitId, k: bound.k, align: bound.ref.align, master: 'panel' }, joint: jointAt(bound.splitId, bound.k) };
    const db = pg?.doorBond;
    if (db && db.doorGroupId === group.id && (db.member ?? 0) === memberIndex && onAxis(db.splitId, db.k)) {
      return { ref: { splitId: db.splitId, k: db.k, align: db.align, master: 'door' }, joint: jointAt(db.splitId, db.k) };
    }
    return null;
  };
  return nearSlabsOf({
    bps: collectDoorBoundPanels(parent, shapes, vfs, !allPanels), parent, shapes, vfs, panelGroups,
    u, v, axis: group.axis, side: group.side, front, cells: ms, joints, near, jointNear: JOINT_NEAR, edgeOf, boundJoint,
  });
}

/** Derz parçaları: derz onu kesen çapraz levhalarla bölünür; free = aynı türde levhası olmayan parçalar. */
export function doorJointParts(
  joints: DoorJoint[], obstacles: DoorNearPanel[], axis: 'u' | 'v', minSeg = 40,
): Array<{ joint: DoorJoint; all: Array<[number, number]>; free: Array<[number, number]> }> {
  return joints.filter(j => j.axis === axis).map(j => {
    const crosses = (np: DoorNearPanel) => Math.min(np.c1, j.p1) - Math.max(np.c0, j.p0) > -TOL && np.a1 > j.c0 + TOL && np.a0 < j.c1 - TOL;
    const cutters = obstacles.filter(np => np.kind !== j.axis && crosses(np)).map(np => [np.a0, np.a1] as [number, number]).sort((a, b) => a[0] - b[0]);
    const all: Array<[number, number]> = [];
    let s0 = j.c0;
    for (const [a0, a1] of cutters) { if (a0 - s0 >= minSeg) all.push([s0, a0]); s0 = Math.max(s0, a1); }
    if (j.c1 - s0 >= minSeg) all.push([s0, j.c1]);
    // Parça ortası aynı türde (derz boyunca uzanan) bir levhanın içindeyse serbest değil.
    const covers = (np: DoorNearPanel, mid: number) =>
      np.kind === j.axis && Math.min(np.a1, j.p1) - Math.max(np.a0, j.p0) > -TOL && np.c0 - TOL <= mid && mid <= np.c1 + TOL;
    const free = all.filter(([c0, c1]) => !obstacles.some(np => covers(np, (c0 + c1) / 2)));
    return { joint: j, all, free };
  });
}

export function alignedPanelMin(np: Pick<DoorNearPanel, 'a0' | 'a1' | 'joint'>, align: DoorAlign): number | null {
  return np.joint ? alignedMin(np.joint.p0, np.joint.p1, np.a1 - np.a0, align) : null;
}

/** doorBond'un derzi gövde ekseninde (PanelGroupService.solveGroup için); derz yoksa null (bağ bayat). */
export function doorJointForBond(bond: DoorBond, parent: Shape, shapes: Shape[], doorGroups: DoorGroup[] = useAppStore.getState().doorGroups):
  { axis: 0 | 1 | 2; cross: 0 | 1 | 2; p0: number; p1: number; c0: number; c1: number; panelMin: (t: number) => number } | null {
  const dg = doorGroups.find(g => g.id === bond.doorGroupId);
  if (!dg || dg.shapeId !== parent.id) return null;
  const sol = solveDoorGroup(dg, parent, shapes);
  if (!sol) return null;
  const j = doorJoints(sol.solved).find(x => x.splitId === bond.splitId && x.k === bond.k);
  if (!j) return null;
  const { u, v } = doorPlaneAxes(dg.axis);
  const axis = j.axis === 'u' ? u : v, cross = j.axis === 'u' ? v : u;
  const panelMin = (t: number) => alignedMin(j.p0, j.p1, t, bond.align);
  return { axis, cross, p0: j.p0, p1: j.p1, c0: j.c0, c1: j.c1, panelMin };
}

// Levhayı derze göre bir kez taşır (kapak yerinde). false → levha taşınamıyor, çağıran derzi levhaya götürür.
function movePanelToAlign(group: Pick<DoorGroup, 'id' | 'axis'>, np: DoorNearPanel, align: DoorAlign, panelGroups: PanelGroup[]): boolean {
  const want = alignedPanelMin(np, align);
  if (want == null) return false;
  const delta = want - np.a0;
  if (Math.abs(delta) < 0.05) return true;
  const pg = np.groupId ? panelGroups.find(g => g.id === np.groupId) : undefined;
  if (!pg || np.memberIndex == null || np.memberIndex < 0) return false;
  const { u, v } = doorPlaneAxes(group.axis);
  if (pg.axis !== (np.kind === 'u' ? u : v)) return false;
  const k = np.memberIndex;
  const cur = pg.gaps[k]?.value;
  if (cur == null) return false;
  const next = round1(cur + groupFacing(pg) * delta);
  if (next < 0) return false;
  const sim = applyGapEditProportional(pg.gaps, k, next, boxSpan(pg.cavity, pg.axis), pg.count, memberThicknessesOf(pg));   // editGroupGap ile aynı kural
  if (Math.abs((sim[k]?.value ?? NaN) - next) > 0.05) return false;   // kilitli komşular
  void editGroupGap(pg.id, k, next);
  return true;
}

const groupById = (id: string) => useAppStore.getState().doorGroups.find(g => g.id === id);

function solveFromStore(group: DoorGroup): DoorSolution | null {
  const st = useAppStore.getState();
  const parent = shapeById(group.shapeId, st.shapes);
  return parent ? solveDoorGroup(group, parent, st.shapes) : null;
}

/** Canlı önizlemede oran tabanı = düzenleme başındaki ağaç; önizleme ağacından oranlansa MIN kırpması oranları kalıcı bozar. */
let sizeEditBase: { groupId: string; tree: DoorNode } | null = null;

const fallbackSolution = (group: DoorGroup): DoorSolution => {
  const solved = solveDoorTree(group);
  return { rect: group.rect, tree: solvedToTree(solved), solved, members: doorMemberRects(solved) };
};

function makeMemberVf(group: DoorGroup, i: number, sol: DoorSolution): VirtualFace {
  const g = doorMemberVfGeometry(group, sol.members[i], sol.rect, sol.run);
  return {
    id: genId('vf-door'), shapeId: group.shapeId,
    normal: g.normal, center: g.center, vertices: g.vertices, ...(g.doorSpan ? { doorSpan: g.doorSpan } : {}),
    description: doorGroupName(group), hasPanel: false,
    parentFaceShape: false, interior: true, doorGroupId: group.id, doorIndex: i,
    ...({ regionAnchor: g.center } as any),
  };
}

export function createDoorGroupFromPick(shapeId: string, pick: DoorPick, placement: DoorGroup['placement'], name?: string): DoorGroup | null {
  const st = useAppStore.getState();
  const parent = shapeById(shapeId, st.shapes);
  if (!parent) return null;
  const rect = placement === 'inner' ? { ...pick.inner } : { ...pick.outer };
  const group: DoorGroup = {
    id: genId('door'), shapeId, axis: pick.axis, side: pick.side, placement, bounds: pick.bounds, depthRef: pick.depth, rect,
    anchor: pick.at, tree: makeDoorLeaf('left'), ...(pick.faceBox ? { faceBox: pick.faceBox } : {}), ...(pick.curve ? { curve: pick.curve } : {}),
    edgeGaps: { uMin: DOOR_GAP, uMax: DOOR_GAP, vMin: DOOR_GAP, vMax: DOOR_GAP },
    gap: DOOR_GAP, thickness: DOOR_THICKNESS,
    memberVfIds: [], name: name?.trim() || 'Door', createdAt: Date.now(),
  };
  // Kapalı çevre (yuvarlak ada): iki uç dikişte karşılaşır → uç boşlukları yarım, dikiş bir kapak boşluğu kadar.
  if (pick.curve && doorRunOf(parent, pick.curve)?.closed) {
    const h = DOOR_GAP / 2;
    group.edgeGaps = pick.curve.ca === 'u' ? { ...group.edgeGaps, uMin: h, uMax: h } : { ...group.edgeGaps, vMin: h, vMax: h };
  }
  const sol = solveFromStore(group) || fallbackSolution(group);
  const vfs = sol.members.map((_, i) => makeMemberVf(group, i, sol));
  group.memberVfIds = vfs.map(v => v.id);
  group.rect = sol.rect;
  st.addDoorGroup(group);
  st.insertVirtualFacesAfter(null, vfs);
  st.setSelectedDoorGroupId(group.id);
  return group;
}

export function confirmDoorPick(shapeId: string, pick: DoorPick | undefined): void {
  const st = useAppStore.getState();
  if (!pick) return;
  createDoorGroupFromPick(shapeId, pick, st.doorPickPlacement, st.placementName);
  st.setDoorPickMode(false);
}

/** Çözümü üye VF'lere yazar + tam rebuild. preview: yalnız grup (ağaç) store'a yazılır, VF ve rebuild yok. */
async function writeDoorGroup(group: DoorGroup, patch: Partial<DoorGroup>, preview = false): Promise<void> {
  if (!preview) sizeEditBase = null;
  const st = useAppStore.getState();
  const next: DoorGroup = { ...group, ...patch };
  const sol = solveFromStore(next) || fallbackSolution(next);
  if (preview) { st.updateDoorGroup(group.id, { ...patch, rect: sol.rect, tree: sol.tree }); return; }
  for (const vfId of next.memberVfIds) {
    const vf = useAppStore.getState().virtualFaces.find(f => f.id === vfId);
    if (!vf) continue;
    const p = doorVfPatch(vf, next, sol);
    if (p) st.updateVirtualFace(vf.id, p);
  }
  st.updateDoorGroup(group.id, { ...patch, rect: sol.rect, tree: sol.tree });
  await requestRebuild(group.shapeId);
}

// Yapı değişince eşleşen yaprakların VF / panelleri (adımlarıyla) korunur, yalnız doorIndex yazılır; eksikler yeni VF.
function rebuildMembers(group: DoorGroup, nextGroup: DoorGroup, restructured: Set<string>): void {
  const st = useAppStore.getState();
  const sol = solveFromStore(nextGroup) || fallbackSolution(nextGroup);
  const oldMembers = fallbackSolution(group).members;
  const oldIds = new Map<string, string>();
  if (oldMembers.length === group.memberVfIds.length) {
    oldMembers.forEach((m, i) => { if (group.memberVfIds[i]) oldIds.set(`${m.leafId}/${m.leaf}`, group.memberVfIds[i]); });
  }
  const ids: string[] = [], kept: string[] = [], fresh: VirtualFace[] = [];
  sol.members.forEach((m, i) => {
    const prev = restructured.has(m.leafId) ? undefined : oldIds.get(`${m.leafId}/${m.leaf}`);
    if (prev) { ids.push(prev); kept.push(prev); }
    else { const vf = makeMemberVf(nextGroup, i, sol); ids.push(vf.id); fresh.push(vf); }
  });
  removeMemberVfs(group.memberVfIds.filter(id => !kept.includes(id)));
  for (const id of kept) st.updateVirtualFace(id, { doorIndex: ids.indexOf(id) });
  st.updateDoorGroup(group.id, { ...nextGroup, rect: sol.rect, tree: sol.tree, memberVfIds: ids });
  // Yeni kapaklar korunan son üyeden sonra eklenir: grup listede bir arada kalır.
  const order = useAppStore.getState().virtualFaces.map(f => f.id);
  const lastKept = kept.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b)).pop() ?? null;
  st.insertVirtualFacesAfter(lastKept, fresh);
  const now = useAppStore.getState();
  if (now.selectedDoorGroupId !== group.id && !now.selectedPanelRow) st.setSelectedDoorGroupId(group.id);
}


// Yaprak → split; aynı eksende çocuk ekle / çıkar, öbür eksende sarılır. Üst ölçüler değişmez. Döner: sonuç düğüm id'si ya da null.
export function setDoorNodeSplit(groupId: string, nodeId: string, axis: 'u' | 'v', count: number, opts: { keepTargetSize?: boolean } = {}): string | null {
  const group = groupById(groupId);
  const node = group ? findDoorNode(group.tree, nodeId) : null;
  if (!group || !node || !Number.isFinite(count)) return null;
  const n = Math.max(1, Math.min(MAX_DOOR_SPLIT, Math.round(count)));
  // Yan yana yeni kapaklar sırasına göre menteşe alır; üst üste olanlar bölünen kapağın tipini (yoksa 'left').
  const leaves = (k: number, from: number, total: number, base: LeafOf<DoorNode> | null): DoorNode[] => {
    const baseType: DoorType = base && !doorLeafAxis(base.type) ? base.type : 'left';
    return Array.from({ length: k }, (_, i) => makeDoorLeaf(axis === 'u' && !keepsTypeOnSplit(base?.type) ? defaultDoorType(from + i, total) : baseType));
  };
  const r = resplitNode(node, axis, n, group.gap, !!opts.keepTargetSize, { prefix: 'ds', clone: cloneDoorNode, leaves });
  if (r.repl) rebuildMembers(group, { ...group, tree: replaceDoorNode(group.tree, node.id, () => r.repl!) }, r.restructured!);
  return r.id;
}

/** Panel ref: levhanın merkezinden geçen yapraklar bölünür, derz levhaya 'center' bağlanır. Levha kapağa değmeli, grup sınırı olmamalı. */
export function splitDoorAtPanel(groupId: string, vfId: string): string[] {
  const group = groupById(groupId);
  if (!group) return [];
  const st = useAppStore.getState();
  const parent = shapeById(group.shapeId, st.shapes);
  if (!parent) return [];
  const np = doorNearPanels(group, parent, st.shapes, st.virtualFaces, st.panelGroups).find(p => p.vfId === vfId);
  if (!np || np.edge) return [];
  const axis = np.kind, g = group.gap;
  const hits = leavesSplittableAt(solveDoorTree(group), np, g, MIN_DOOR_SPAN);
  if (!hits.length) return [];
  let tree = group.tree;
  const ids: string[] = [], restructured = new Set<string>();
  for (const leaf of hits) {
    const lt: DoorType = leaf.kind === 'leaf' ? leaf.type : 'left';
    const baseType: DoorType = doorLeafAxis(lt) ? 'left' : lt;
    const split: DoorNode = {
      id: genId('ds'), kind: 'split', axis, sizes: [], gaps: [g], refs: { 0: { vfId, align: 'center' } },
      children: axis === 'u' && !keepsTypeOnSplit(lt) ? [makeDoorLeaf('left'), makeDoorLeaf('right')] : [makeDoorLeaf(baseType), makeDoorLeaf(baseType)],
    };
    tree = replaceDoorNode(tree, leaf.id, () => split);
    ids.push(split.id); restructured.add(leaf.id);
  }
  rebuildMembers(group, { ...group, tree }, restructured);
  return ids;
}

export const countForTargetSize = (L: number, size: number, g: number) =>
  Math.max(1, Math.min(MAX_DOOR_SPLIT, Math.round((L + g) / (Math.max(1, size) + g))));
const withTargetSize = (tree: DoorNode, id: string, targetSize: number | undefined) =>
  replaceDoorNode(tree, id, old => ({ ...(old as any), targetSize }));
/** Spacing: hedef parça ölçüsü split'e targetSize olarak yazılır, gövde boyutlanınca syncDoorGroups yeniden sayar; null → hedef kalkar. */
export function setDoorNodeSpacing(groupId: string, nodeId: string, axis: 'u' | 'v', size: number | null): string | null {
  const group = groupById(groupId);
  const node = group ? findDoorNode(group.tree, nodeId) : null;
  if (!group || !node) return null;
  const sn = findSolvedNode(solveDoorTree(group), nodeId);
  if (!sn) return null;
  if (size == null) {
    if (node.kind !== 'split' || !node.targetSize) return node.id;
    useAppStore.getState().updateDoorGroup(groupId, { tree: withTargetSize(group.tree, nodeId, undefined) });
    return node.id;
  }
  if (!Number.isFinite(size) || size < MIN_DOOR_SPAN) return null;
  const L = axis === 'u' ? sn.u1 - sn.u0 : sn.v1 - sn.v0;
  const n = countForTargetSize(L, size, group.gap);
  const sameAxisSplit = node.kind === 'split' && node.axis === axis;
  const id = sameAxisSplit && n === node.children.length ? node.id : setDoorNodeSplit(groupId, nodeId, axis, Math.max(2, n), { keepTargetSize: true });
  if (!id) return null;
  const g2 = groupById(groupId);
  if (!g2) return null;
  const target = findDoorNode(g2.tree, id);
  if (!target || target.kind !== 'split') return id;
  useAppStore.getState().updateDoorGroup(groupId, { tree: withTargetSize(g2.tree, id, round1(size)) });
  return id;
}

export function clearDoorSpacing(groupId: string, scopeIds: string[], axis: 'u' | 'v'): number {
  const group = groupById(groupId);
  if (!group) return 0;
  const ids = new Set(doorSpacingTargetsInScope(group.tree, scopeIds, axis).map(n => n.id));
  if (!ids.size) return 0;
  let tree = group.tree;
  for (const id of ids) tree = withTargetSize(tree, id, undefined);
  useAppStore.getState().updateDoorGroup(groupId, { tree });
  return ids.size;
}

/** Bu yapraklar BOŞ yapılırsa grupta kapak / çekmece kalır mı: kalmıyorsa boş tipi verilmez — üyesiz grubun listede satırı olmaz (satırlar
 *  VF'lerden kurulur), bir daha seçilip geri alınamaz. Hepsini kaldırmak isteyen grubu siler. */
export const doorCanEmpty = (g: Pick<DoorGroup, 'tree'>, leafIds: string[]): boolean =>
  doorLeaves(g.tree).some(l => l.type !== 'empty' && !leafIds.includes(l.id));
/** Seçilen yapraklara tek tip. Yalnız menteşe yönü değişiyorsa rebuild yok; kanat yapısı (üye sayısı) değişen yapraklar yeniden kurulur. */
export async function setDoorLeafTypes(groupId: string, leafIds: string[], type: DoorType): Promise<void> {
  const group = groupById(groupId);
  if (!group || !DOOR_TYPES.includes(type)) return;
  if (type === 'empty' && !doorCanEmpty(group, leafIds)) return;
  let tree = group.tree;
  const restructured = new Set<string>();
  let changed = false;
  for (const id of leafIds) {
    const node = findDoorNode(tree, id);
    if (!node || node.kind !== 'leaf' || node.type === type) continue;
    changed = true;
    const structural = doorLeafMembers(node.type) !== doorLeafMembers(type) || doorLeafAxis(node.type) !== doorLeafAxis(type);
    if (structural) restructured.add(id);
    const leafSplit = (old: DoorNode) => (doorLeafAxis(type)
      ? (structural ? { leafSplit: { leaves: [], gap: (old as any).leafSplit?.gap ?? group.gap } } : {})
      : { leafSplit: undefined });
    tree = replaceDoorNode(tree, id, old => ({ ...old, type, ...leafSplit(old) } as DoorNode));
  }
  if (!changed) return;
  if (!restructured.size) {
    useAppStore.getState().updateDoorGroup(groupId, { tree });
    return;
  }
  rebuildMembers(group, { ...group, tree }, restructured);
}

export type DoorEditOpts = { preview?: boolean };
const spanOf = (n: { axis: 'u' | 'v'; u0: number; u1: number; v0: number; v1: number }) => (n.axis === 'u' ? n.u1 - n.u0 : n.v1 - n.v0);
/** Bölmenin ölçü / boşluk / bağ alanlarını yamalar. */
const patchSplit = (tree: DoorNode, splitId: string, patch: object) => replaceDoorNode(tree, splitId, old => ({ ...(old as any), ...patch }));
export async function editDoorLeafSize(groupId: string, leafId: string, k: number, value: number, opts: DoorEditOpts = {}): Promise<void> {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(value) || value <= 0) return;
  const sn = findSolvedNode(solveDoorTree(group), leafId);
  if (!sn || sn.kind !== 'leaf' || !sn.leafSplit) return;
  const ax = doorLeafAxis(sn.type)!;
  const leaves = applyGapEdit(sn.leafSplit.leaves, k, value, ax === 'u' ? sn.u1 - sn.u0 : sn.v1 - sn.v0, 1, [sn.leafSplit.gap]);
  const tree = replaceDoorNode(group.tree, leafId, old => ({ ...old, leafSplit: { leaves, gap: sn.leafSplit!.gap } } as DoorNode));
  await writeDoorGroup(group, { tree }, !!opts.preview);
}
export async function setDoorLeafGap(groupId: string, leafId: string, gap: number, opts: DoorEditOpts = {}): Promise<void> {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(gap) || gap < 0) return;
  const sn = findSolvedNode(solveDoorTree(group), leafId);
  // Onayda değer aynı olsa da yazılır: önizleme değeri zaten store'a yazdı, atlanırsa VF / rebuild hiç gelmez.
  if (!sn || sn.kind !== 'leaf' || !sn.leafSplit || (opts.preview && Math.abs(sn.leafSplit.gap - gap) < 0.05)) return;
  const tree = replaceDoorNode(group.tree, leafId, old => ({ ...old, leafSplit: { leaves: sn.leafSplit!.leaves, gap: round1(gap) } } as DoorNode));
  await writeDoorGroup(group, { tree }, !!opts.preview);
}

// Bitişik derz levhaya bağlıysa ölçü levhayı taşıyarak girilir; taşınamazsa değişmez. Pasif ölçü girilemez.
export async function editDoorSize(groupId: string, splitId: string, k: number, value: number, opts: DoorEditOpts = {}): Promise<void> {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(value) || value <= 0) return;
  const sn = findSolvedNode(solveDoorTree(group), splitId);
  if (!sn || sn.kind !== 'split' || k < 0 || k >= sn.children.length) return;
  if (passiveGapIndex(sn.sizes, sn.children.length) === k) return;
  const refs = sn.refs ?? {};
  const j = refs[k] ? k : refs[k - 1] ? k - 1 : -1;
  // Önizlemede levha taşınmaz; onayda bağlı derz levhayı taşır.
  if (j >= 0 && !opts.preview) {
    const st = useAppStore.getState();
    const parent = shapeById(group.shapeId, st.shapes);
    const ref = refs[j], g = sn.gaps[j] ?? group.gap, c = sn.children[k];
    const center = sn.axis === 'u'
      ? (j === k ? c.u0 + value + g / 2 : c.u1 - value - g / 2)
      : (j === k ? c.v1 - value - g / 2 : c.v0 + value + g / 2);
    const nps = parent ? doorNearPanels(group, parent, st.shapes, st.virtualFaces, st.panelGroups) : [];
    const np = nps.find(p => p.vfId === ref.vfId);
    const joint: DoorJoint = { splitId, k: j, axis: sn.axis, p0: center - g / 2, p1: center + g / 2, c0: 0, c1: 0 };
    if (np && movePanelToAlign(group, { ...np, joint }, ref.align, st.panelGroups)) return;
  }
  // Oran tabanı düzenleme başındaki ölçüler (bkz. sizeEditBase); mod bayrakları güncelden.
  const bn = sizeEditBase?.groupId === groupId ? findDoorNode(sizeEditBase.tree, splitId) : null;
  const base = bn?.kind === 'split' && bn.sizes.length === sn.sizes.length ? bn.sizes : undefined;
  const sizes = applyGapEditProportional(sn.sizes, k, value, spanOf(sn), sn.gaps.length, sn.gaps, { base, min: MIN_DOOR_SIZE });
  await writeDoorGroup(group, { tree: patchSplit(group.tree, splitId, { sizes }) }, !!opts.preview);
}
/** Kilit rozeti: açık → pin → kilitli → açık; rebuild yok. Son açık ölçü (pasif) pinlenemez / kilitlenemez. */
export function toggleDoorSizeLock(groupId: string, splitId: string, k: number): void {
  const group = groupById(groupId);
  const sn = group ? findSolvedNode(solveDoorTree(group), splitId) : null;
  if (!group || !sn || sn.kind !== 'split' || k < 0 || k >= sn.sizes.length) return;
  const sizes = cycleGapMode(sn.sizes, k, sn.children.length);
  if (!sizes) return;
  useAppStore.getState().updateDoorGroup(groupId, { tree: patchSplit(group.tree, splitId, { sizes }) });
}
export async function setDoorSplitGap(groupId: string, splitId: string, k: number, value: number, opts: DoorEditOpts = {}): Promise<void> {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(value) || value < 0) return;
  const sn = findSolvedNode(solveDoorTree(group), splitId);
  if (!sn || sn.kind !== 'split' || k < 0 || k >= sn.gaps.length) return;
  if (opts.preview && Math.abs(sn.gaps[k] - value) < 0.05) return;   // onay hep yazar (bkz. setDoorLeafGap)
  const gaps = sn.gaps.slice(); gaps[k] = round1(value);
  await writeDoorGroup(group, { tree: patchSplit(group.tree, splitId, { gaps }) }, !!opts.preview);
}
export async function setDoorEdgeGap(groupId: string, edge: DoorEdgeKey, value: number, opts: DoorEditOpts = {}): Promise<void> {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(value) || value < 0) return;
  const e = edgeGapsOf(group);
  if (opts.preview && Math.abs(e[edge] - value) < 0.05) return;   // onay hep yazar (bkz. setDoorLeafGap)
  await writeDoorGroup(group, { edgeGaps: { ...e, [edge]: round1(value) } }, !!opts.preview);
}
export interface DoorLayoutSnap { tree: DoorNode; edgeGaps?: DoorEdgeGaps; gap: number; rect: DoorRect }
export function doorLayoutSnapshot(groupId: string): DoorLayoutSnap | null {
  const g = groupById(groupId);
  sizeEditBase = g ? { groupId, tree: g.tree } : null;
  return g ? { tree: g.tree, edgeGaps: g.edgeGaps ? { ...g.edgeGaps } : undefined, gap: g.gap, rect: { ...g.rect } } : null;
}
export function restoreDoorLayout(groupId: string, snap: DoorLayoutSnap | null | undefined): void {
  sizeEditBase = null;
  if (!snap || !groupById(groupId)) return;
  useAppStore.getState().updateDoorGroup(groupId, { tree: snap.tree, edgeGaps: snap.edgeGaps, gap: snap.gap, rect: snap.rect });
}
function equalizeTree(n: DoorNode): DoorNode {
  if (n.kind === 'leaf') return n.leafSplit ? { ...n, leafSplit: { ...n.leafSplit, leaves: [] } } : n;
  return { ...n, sizes: [], children: n.children.map(equalizeTree) };
}
export async function equalizeDoorGroup(groupId: string): Promise<void> {
  const group = groupById(groupId);
  if (!group) return;
  await writeDoorGroup(group, { tree: equalizeTree(group.tree) });
}
export async function setDoorPlacement(groupId: string, placement: DoorGroup['placement']): Promise<void> {
  const group = groupById(groupId);
  if (!group || group.placement === placement) return;
  // İç kapakta bini yok: Half / None işaretleri silinir.
  const anyOn = (o?: Record<string, boolean | undefined>) => !!o && Object.values(o).some(Boolean);
  const clear = placement === 'inner' && (anyOn(group.halfOverlay) || anyOn(group.noOverlay));
  await writeDoorGroup(group, clear ? { placement, halfOverlay: {}, noOverlay: {} } : { placement });
}
export type EdgeOverlayMode = 'full' | 'half' | 'none';
export const edgeOverlayMode = (g: Pick<DoorGroup, 'halfOverlay' | 'noOverlay'>, edge: DoorEdgeKey): EdgeOverlayMode =>
  (g.noOverlay?.[edge] ? 'none' : g.halfOverlay?.[edge] ? 'half' : 'full');
/** Kenar binisi değişince o eksendeki KÖK bölme yeniden eşit bölünür. */
function resetRootSizesFor(tree: DoorNode, edge: DoorEdgeKey): DoorNode {
  const isU = edge === 'uMin' || edge === 'uMax';
  return tree.kind === 'split' && tree.axis === (isU ? 'u' : 'v') ? { ...tree, sizes: [] } : tree;
}
/** Kenar binisi: full = panel kalınlığını örter, half = ortasına, none = iç yüzünde biter. */
export async function setDoorEdgeOverlay(groupId: string, edge: DoorEdgeKey, mode: EdgeOverlayMode): Promise<void> {
  const group = groupById(groupId);
  if (!group || edgeOverlayMode(group, edge) === mode) return;
  const halfOverlay = { ...(group.halfOverlay ?? {}), [edge]: mode === 'half' };
  const noOverlay = { ...(group.noOverlay ?? {}), [edge]: mode === 'none' };
  await writeDoorGroup(group, { halfOverlay, noOverlay, tree: resetRootSizesFor(group.tree, edge) });
}
/** Panel ref ile bölünebilir mi: levhanın ortası bir kapağın içinden, iki yanda en az MIN_DOOR_SPAN kalarak geçmeli (splitDoorAtPanel kuralı). */
export function canSplitDoorAtPanel(group: DoorGroup, np: Pick<DoorNearPanel, 'kind' | 'a0' | 'a1' | 'c0' | 'c1' | 'edge'>): boolean {
  return !np.edge && leavesSplittableAt(solveDoorTree(group), np, group.gap, MIN_DOOR_SPAN).length > 0;
}
/** Yarım binme: kenar panel kalınlığının ortasına çekilir. */
export async function setDoorHalfOverlay(groupId: string, edge: DoorEdgeKey, on: boolean): Promise<void> {
  const group = groupById(groupId);
  if (!group || !!group.halfOverlay?.[edge] === on) return;
  const halfOverlay = { ...(group.halfOverlay ?? {}), [edge]: on };
  const noOverlay = on && group.noOverlay?.[edge] ? { ...group.noOverlay, [edge]: false } : group.noOverlay;
  await writeDoorGroup(group, { halfOverlay, noOverlay, tree: resetRootSizesFor(group.tree, edge) });
}
// Derz levhaya bağlanır, levha bir kez taşınır; taşınamazsa derz levhaya gider. null → bağ çözülür, kapaklar donar.
export async function setDoorJointRef(groupId: string, splitId: string, k: number, vfId: string, align: DoorAlign | null): Promise<void> {
  const group = groupById(groupId);
  const node = group ? findDoorNode(group.tree, splitId) : null;
  if (!group || !node || node.kind !== 'split' || k < 0 || k >= node.children.length - 1) return;
  const st = useAppStore.getState();
  const sn = findSolvedNode(solveDoorTree(group), splitId);
  if (!sn || sn.kind !== 'split') return;
  // Levha kapağı izliyorsa (doorBond): hiza bağda değişir, levha rebuild'de yeniden konumlanır.
  const bondPg = st.panelGroups.find(pg => pg.doorBond && pg.memberVfIds.includes(vfId));
  if (bondPg) {
    const bond = bondPg.doorBond!;
    if (bond.doorGroupId !== groupId || bond.splitId !== splitId || bond.k !== k) return;
    if (!align) { st.updatePanelGroup(bondPg.id, { doorBond: undefined }); return; }
    if (bond.align === align) return;
    st.updatePanelGroup(bondPg.id, { doorBond: { ...bond, align } });
    await requestRebuild(group.shapeId);
    return;
  }
  if (!align) {
    if (!node.refs?.[k]) return;
    const refs = { ...node.refs }; delete refs[k];
    const sizes = sn.sizes.map(s => ({ ...s, edited: true }));
    st.updateDoorGroup(groupId, { tree: patchSplit(group.tree, splitId, { sizes, refs: Object.keys(refs).length ? refs : undefined }) });
    return;
  }
  const parent = shapeById(group.shapeId, st.shapes);
  if (!parent) return;
  const np = doorNearPanels(group, parent, st.shapes, st.virtualFaces, st.panelGroups).find(p => p.vfId === vfId);
  const joint = doorJoints(solveDoorTree(group)).find(j => j.splitId === splitId && j.k === k);
  if (!np || !joint || joint.axis !== np.kind || np.edge) return;
  const refs: Record<number, DoorJointRef> = { ...(node.refs ?? {}), [k]: { vfId, align } };
  const tree = patchSplit(group.tree, splitId, { refs });
  // Sıra önemli: önce bağ yazılır (rebuild içindeki çözüm bağı görsün), sonra levha taşınır.
  st.updateDoorGroup(groupId, { tree });
  const moved = movePanelToAlign(group, { ...np, joint }, align, st.panelGroups);
  if (!moved) await writeDoorGroup({ ...group, tree }, {});
}
/** Derzin levhaya göre durumu (geometriden): hizalardan biri değilse null (serbest). */
export function jointOverlayState(j: Pick<DoorJoint, 'p0' | 'p1'>, a0: number, a1: number, tol = 0.6): DoorAlign | null {
  const c = (j.p0 + j.p1) / 2, g = j.p1 - j.p0;
  return (['center', 'min', 'max'] as DoorAlign[]).find(a => Math.abs(jointCenter(a0, a1, g, a) - c) <= tol) ?? null;
}
// Derzi `center`a kaydırır: yalnız iki komşu parça değişir (k büyür/küçülür, k+1 tersi). v ekseninde çocuklar ÜSTTEN dizilir.
function shiftJointSizes(sn: Extract<DoorNodeSolved, { kind: 'split' }>, k: number, center: number): GapSpec[] | null {
  const j = doorJoints(sn).find(x => x.splitId === sn.id && x.k === k);
  if (!j || k + 1 >= sn.sizes.length) return null;
  const d = center - (j.p0 + j.p1) / 2;
  const dk = sn.axis === 'u' ? d : -d;
  const total = sn.sizes[k].value + sn.sizes[k + 1].value;
  const a = round1(sn.sizes[k].value + dk), b = round1(total - a);
  if (a < MIN_DOOR_SPAN || b < MIN_DOOR_SPAN) return null;
  const sizes = sn.sizes.map(s => ({ ...s }));
  sizes[k] = { ...sizes[k], value: a, edited: true };
  sizes[k + 1] = { ...sizes[k + 1], value: b, edited: true };
  return sizes;
}
// Derz binisi (Full / Half): levha yerinde, kapaklar uzar / kısalır. doorBond varsa bağın hizası değişir, yoksa derz levhaya bağlanır.
// Kapak MIN_DOOR_SPAN'a sığmıyorsa işlem yok.
export async function setDoorJointOverlay(groupId: string, splitId: string, k: number, vfId: string, align: DoorAlign): Promise<void> {
  const group = groupById(groupId);
  const node = group ? findDoorNode(group.tree, splitId) : null;
  if (!group || !node || node.kind !== 'split' || k < 0 || k >= node.children.length - 1) return;
  const st = useAppStore.getState();
  const parent = shapeById(group.shapeId, st.shapes);
  const sn = findSolvedNode(solveDoorTree(group), splitId);
  if (!parent || !sn || sn.kind !== 'split') return;
  const joint = doorJoints(sn).find(j => j.splitId === splitId && j.k === k);
  const np = doorNearPanels(group, parent, st.shapes, st.virtualFaces, st.panelGroups).find(p => p.vfId === vfId);
  if (!np || !joint || joint.axis !== np.kind || np.edge) return;
  const center = jointCenter(np.a0, np.a1, joint.p1 - joint.p0, align);
  // Yalnız iki komşu kapak değişir; bağlı derzde de kaydırılmış ölçüler yazılır (Σ alanı tutar → çözücü diğerlerine dokunmaz).
  const sizes = shiftJointSizes(sn, k, center);
  if (!sizes) return;
  const bondPg = st.panelGroups.find(pg => pg.doorBond && pg.memberVfIds.includes(vfId));
  if (bondPg) {
    // Levha başka bir derze bağlıysa bağ değişmez; derz yine bir kez kaydırılır (bağsız).
    const bond = bondPg.doorBond!;
    if (bond.doorGroupId === groupId && bond.splitId === splitId && bond.k === k) st.updatePanelGroup(bondPg.id, { doorBond: { ...bond, align } });
    await writeDoorGroup(group, { tree: patchSplit(group.tree, splitId, { sizes }) });
    return;
  }
  const refs: Record<number, DoorJointRef> = { ...(node.refs ?? {}), [k]: { vfId, align } };
  await writeDoorGroup(group, { tree: patchSplit(group.tree, splitId, { sizes, refs }) });
}
/** Derzi `center`a taşır. Panel-ref bağında levha kazanır; bölme dışına çıkıyorsa / kilitli kapaklar izin vermiyorsa false. */
export async function moveDoorJointTo(groupId: string, splitId: string, k: number, center: number): Promise<boolean> {
  const group = groupById(groupId);
  const sn = group ? findSolvedNode(solveDoorTree(group), splitId) : null;
  if (!group || !sn || sn.kind !== 'split' || k < 0 || k >= sn.children.length - 1 || !Number.isFinite(center)) return false;
  if (sn.refs?.[k]) return false;
  const g = sn.gaps[k] ?? group.gap, c = sn.children[k];
  const size = round1(sn.axis === 'u' ? (center - g / 2) - c.u0 : c.v1 - (center + g / 2));
  if (size < 1) return false;
  const sizes = applyGapEdit(sn.sizes, k, size, spanOf(sn), sn.gaps.length, sn.gaps);
  if (Math.abs((sizes[k]?.value ?? NaN) - size) > 0.05) return false;
  await writeDoorGroup(group, { tree: patchSplit(group.tree, splitId, { sizes }) });
  return true;
}

// Kapaklar arasına raf / dikme: derzden hacim ışını → 1 üyeli grup, doorBond 'center'. `at` = tıklanan derz parçası (yinelenme parça bazlı).
export function addPanelAtDoorJoint(groupId: string, splitId: string, k: number, at?: number): PanelGroup | null {
  const group = groupById(groupId);
  if (!group || group.curve) return null;
  const st = useAppStore.getState();
  const parent = shapeById(group.shapeId, st.shapes);
  if (!parent) return null;
  const sol = solveDoorGroup(group, parent, st.shapes);
  const j = sol ? doorJoints(sol.solved).find(x => x.splitId === splitId && x.k === k) : undefined;
  if (!sol || !j) return null;
  const node = findDoorNode(group.tree, splitId);
  if (node?.kind === 'split' && node.refs?.[k]) return null;
  const { u, v } = doorPlaneAxes(group.axis);
  const axis: 0 | 1 | 2 = j.axis === 'u' ? u : v, cross: 0 | 1 | 2 = j.axis === 'u' ? v : u;
  const kind: PanelGroup['kind'] = axis === 1 ? 'shelf' : 'divider';
  const atC = typeof at === 'number' && Number.isFinite(at) ? Math.min(Math.max(at, j.c0), j.c1) : (j.c0 + j.c1) / 2;
  const dup = st.panelGroups.find(pg => {
    const b = pg.doorBond;
    return b && b.doorGroupId === groupId && b.splitId === splitId && b.k === k && pg.cavity.min[cross] - TOL <= atC && atC <= pg.cavity.max[cross] + TOL;
  });
  if (dup) return null;
  const body = bodyLocalBox(parent);
  if (!body) return null;
  const origin: Vec3 = [0, 0, 0], dir: Vec3 = [0, 0, 0];
  origin[axis] = (j.p0 + j.p1) / 2; origin[cross] = atC;
  const ga = group.axis;
  origin[ga] = group.side > 0 ? Math.max(sol.rect.front, body.max[ga]) + 50 : Math.min(sol.rect.front, body.min[ga]) - 50;
  dir[ga] = -group.side;
  const grid = gridForObstacles(parent, collectObstacles(parent, st.shapes));
  if (!grid) return null;
  // Tıklanan yükseklikte ışın gövdeye girmiyorsa (eğik üstte derz gövdeden taşar) derz boyunca en yakın yükseklik denenir.
  const tries = [atC];
  for (let i = 1; i <= 8; i++) tries.push(j.c0 + ((j.c1 - j.c0) * i) / 9);
  tries.sort((a, b) => Math.abs(a - atC) - Math.abs(b - atC));
  let pick: ReturnType<typeof rayCavityCandidates>[number] | undefined;
  for (const c of tries) {
    const o: Vec3 = [...origin] as Vec3; o[cross] = c;
    const cands = rayCavityCandidates(o, dir, grid, GROUP_PANEL_THICKNESS * 2, kind);
    pick = cands.find(x => x.shape === 'shaped') ?? cands[0];
    if (pick) break;
  }
  if (!pick) return null;
  // Dizilim ekseni = derzin kalınlık ekseni (ışın yönünden bağımsız); sayım MİN'den.
  const bond: DoorBond = { doorGroupId: groupId, splitId, k, align: 'center', member: 0 };
  const pg = createPanelGroupFromCavity(group.shapeId, kind, { ...pick, axis, facing: 1 }, undefined, { doorBond: bond });
  if (!pg) return null;
  // Kapaklar arasındaki levha kapak sınırıdır (şema bandı + aday sınırı).
  for (const vfId of pg.memberVfIds) setVfDoorBound(vfId, true);
  return pg;
}

export async function setDoorThickness(groupId: string, t: number): Promise<void> {
  const group = groupById(groupId);
  if (!group || !Number.isFinite(t) || t < 1) return;
  const v = round1(t);
  if (Math.abs(v - group.thickness) < 0.05) return;
  setMemberPanelThickness(group.memberVfIds, v);
  await writeDoorGroup(group, { thickness: v });
}
export function renameDoorGroup(groupId: string, name: string): void {
  const group = groupById(groupId);
  if (!group) return;
  useAppStore.getState().updateDoorGroup(groupId, { name });
  renameMemberVfs(group.memberVfIds, name);
}
export function deleteDoorGroupWithMembers(groupId: string): void {
  const group = groupById(groupId);
  if (!group) return;
  removeMemberVfs(group.memberVfIds);
  useAppStore.getState().deleteDoorGroup(groupId);
}

const sameDoorLeaf = (a: DoorLeaf, b: DoorLeaf): boolean => {
  const la = a.leafSplit, lb = b.leafSplit;
  if (!la && !lb) return true;
  return !!la && !!lb && Math.abs(la.gap - lb.gap) < 0.05 && la.leaves.length === lb.leaves.length
    && la.leaves.every((x, i) => Math.abs(x.value - lb.leaves[i].value) < 0.05);
};
const sameDoorRef = (x?: DoorJointRef, y?: DoorJointRef) => y?.vfId === x?.vfId && y?.align === x?.align;

/** Rebuild sonrası store'daki dikdörtgen / ağaç güncel çözümle eşitlenir; levhası silinmiş derz bağı düşer. */
export function syncDoorGroups(parentShapeId: string): void {
  const st = useAppStore.getState();
  const parent = shapeById(parentShapeId, st.shapes);
  if (!parent) return;
  for (const g of st.doorGroups) {
    if (g.shapeId !== parentShapeId) continue;
    // Seçilen yüz gövdeyle birlikte değiştiyse (derinlik / çıkarma / vertex) saklı yüz kutusu güncellenir — sonraki eşleme yeni yerden.
    if (g.faceBox) {
      const live = liveFaceBox(parent, g.axis, g.side, g.faceBox);
      if ([0, 1, 2].some(a => Math.abs(live.min[a] - g.faceBox!.min[a]) > 0.05 || Math.abs(live.max[a] - g.faceBox!.max[a]) > 0.05)) st.updateDoorGroup(g.id, { faceBox: live });
    }
    const sol = solveDoorGroup(g, parent, st.shapes);
    if (!sol) continue;
    if (g.panelAlign) st.updateDoorGroup(g.id, { panelAlign: undefined });   // eski kayıt
    const pruned = pruneRefs(g.tree, sol.solved, st.virtualFaces);
    const boundsChanged = !!sol.bounds && !sameBounds(sol.bounds, g.bounds);
    if (pruned) { st.updateDoorGroup(g.id, { rect: sol.rect, tree: pruned, ...(boundsChanged ? { bounds: sol.bounds } : {}) }); continue; }
    // Devralınan kenar (sonradan konan sınır levhası) kalıcı yazılır: şema ve sonraki çözümler aynı kenarı görsün.
    if (boundsChanged) { st.updateDoorGroup(g.id, { bounds: sol.bounds, rect: sol.rect, tree: sol.tree }); continue; }
    // Spacing: alan değiştiyse parça sayısı yeniden türetilir; sonraki rebuild aynı n'i bulup durur (döngü yok).
    try {
      const r = spacingResize(sol.solved, (L, size) => countForTargetSize(L, size, g.gap));
      // Üyeler yeniden kuruluyor; bu grubun senkronu bir sonraki rebuild'de.
      if (r) { setDoorNodeSplit(g.id, r.id, r.axis, r.n, { keepTargetSize: true }); continue; }
    } catch { /* spacing hatası senkronu durdurmaz */ }
    const sameRect = rectKey(sol.rect) === rectKey(g.rect) && Math.abs(sol.rect.front - g.rect.front) < 0.05;
    if (sameRect && sameTree(sol.tree, g.tree, sameDoorLeaf, sameDoorRef)) continue;
    st.updateDoorGroup(g.id, { rect: sol.rect, tree: sol.tree });
  }
}

export function doorSlabPolygon(
  group: Pick<DoorGroup, 'axis' | 'side' | 'placement' | 'thickness' | 'gap' | 'anchor'>, rect: DoorRect, cuts: DoorCut[],
): { normal: Vec3; vertices: Vec3[] } {
  const m: DoorMemberRect = { leafId: PREVIEW_ID, type: 'left', leaf: 0, leafCount: 1, u0: rect.u0, u1: rect.u1, v0: rect.v0, v1: rect.v1 };
  const [mm] = applyDoorCuts({ ...group, id: PREVIEW_ID }, rect, [m], cuts);
  const g = doorMemberVfGeometry({ ...group } as DoorGroup, mm, rect);
  return { normal: g.normal, vertices: g.vertices };
}

// ───────── EĞRİ YÜZDE KAPAK ─────────
/* (Goker, 29 Ara 2026: "böyle yüzeylere kapak yerleştirirken doğru yeri highlight etmiyor, yerleşirse de hatalı yerleşiyor" — S önlü dolap,
   yuvarlak ada, iç bükey köşe dolabı.) Tık gövdenin EĞRİ bir yüzüne geldiyse kapak grubu gövde kutusunun ön düzleminde değil o yüzün AÇINIMINDA
   yaşar (DoorGroup.curve):
     · KESİT ÇİZGİSİ (DoorRun)  Eğri yüz bir profilin süpürülmüşüdür (çizim adımı). Ağda yüzün alt kenarındaki kenarlar tıklanan yerden iki yana
       yürünür; komşu yüze yalnız TEĞET geçişte geçilir (yay + yay S'yi verir; yan yüzün köşesinde durur). Kapalı çevrede (yuvarlak ada) dikiş
       tıklanan yerin karşısındadır. Yayın ucundaki teğet DÜZ parça (eğriden kısa) yüzün parçasıdır: zincire girer, ona tıklamak da aynı adayı
       verir — yüz tek parça seçilir. Eğriden uzun düz yüz (köşesi radüslü dolabın önü) ayrı yüzdür: düz kapak yolu.
     · ÖLÇÜ  Eğri eksende (`ca`) dikdörtgen ve bölme ağacı YAY BOYUYLA ölçülür (0 … L): kapak enleri açınım (kesim) ölçüsüdür, derzler yüzeye
       DİKtir. Öbür eksen süpürme ekseninde gerçek koordinattır; o eksende sınır panelleri (üst / alt panel) düz kapaktaki gibi çalışır.
       Eğri eksenin ucundaki yan panel: dış kapak onu örter, iç kapak çizginin panelden çıktığı yerde başlar (runExit).
     · ÜYE  VF = kiriş dörtgeni + `doorSpan` (açınımdaki yeri); katıyı motor yüzeyin kabuğundan keser (PanelEngine.curveDoorSolid).
     · DÜZ yüze tık eskisi gibidir (kapak o yüzün düzleminde); bu yol yalnız tık eğri yüze gelince çalışır.
   Yapılmayanlar: derz–levha bağı, derzin arkasına dikme / raf, şemada binme düğmeleri (levhanın gerçek yeri açınımla karşılaştırılmaz); menteşe,
   kalkar mekanizma ve kulp (HingeService düz levha okur — nedeni kartta yazar); çekmece kutusu. */
export interface DoorRun {
  /** süpürme ekseni · kapağın baktığı baskın eksen + yön (tıklanan yerdeki dış normal) · açınımda yay boyuyla ölçülen eksen */
  e: Axis3; axis: Axis3; side: 1 | -1; ca: 'u' | 'v';
  /** kesit çizgisi, süpürme eksenine dik düzlemde (eksenler A = (e+1)%3, B = (e+2)%3): köşe · birim DIŞ normal · yay boyu */
  pts: Pt2[]; nrm: Pt2[]; s: number[]; L: number;
  closed: boolean; flats: boolean; hand: 1 | -1;
  /** zincirdeki yüzey kimlikleri (BrepTriInfo.tri) · KIRIKLAR: komşu iki yüzün teğet olmadığı köşeler (nokta + iki yanın dış normali) — motor
   *  kabukta oradaki kama boşluğu doldurur */
  sids: number[]; kinks: Array<{ p: Pt2; a: Pt2; b: Pt2 }>;
  /** yüzün süpürme eksenindeki aralığı · çıpanın yay boyu · çıpa (gövde-yerel; kapalı çevrede dikişin tam karşısına oturtulmuş) */
  w0: number; w1: number; sAt: number; anchor: Vec3;
}
type Axis3 = 0 | 1 | 2;
/* RUN_SMOOTH: komşu yüze geçiş eşiği = sahnenin kenar çizgisi eşiği (15°, Scene.EDGE_ANGLE_THRESHOLD). Arasına çizgi çizilmeyen iki yüz kullanıcı
   için TEK yüzdür (gövde kutusunun kırptığı daire: yay + dar düz + yay, kırıklar birkaç derece) → kapak / panel de tek parça. */
const RUN_TOL = 0.02, RUN_SMOOTH = 0.9659 /* cos 15° */, RUN_SMOOTH_CHORD = 0.94 /* cos 20° */, RUN_SEAM_STEPS = 48, RUN_KINK = 0.99996 /* cos 0,5° */;
type RunEdge = { a: number; b: number; na: Pt2; nb: Pt2; n: Pt2; sid: number };
const p2len = (x: number, y: number) => Math.hypot(x, y) || 1;
const lerp2 = (p: Pt2, q: Pt2, k: number): Pt2 => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
const unit2 = (p: Pt2): Pt2 => { const l = p2len(p.x, p.y); return { x: p.x / l, y: p.y / l }; };
/** Noktanın üçgene en yakın noktasına uzaklığının karesi (Ericson). */
function triDist2(p: Vec3, a: Vec3, b: Vec3, c: Vec3): number {
  const sub = (x: Vec3, y: Vec3): Vec3 => [x[0] - y[0], x[1] - y[1], x[2] - y[2]], dot = (x: Vec3, y: Vec3) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  const at = (q: Vec3) => { const d = sub(p, q); return dot(d, d); };
  if (d1 <= 0 && d2 <= 0) return at(a);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return at(b);
  const vc = d1 * d4 - d3 * d2, mix = (x: Vec3, y: Vec3, k: number): Vec3 => [x[0] + y[0] * k, x[1] + y[1] * k, x[2] + y[2] * k];
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(mix(a, ab, d1 / (d1 - d3)));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return at(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(mix(a, ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return at(mix(b, sub(c, b), (d4 - d3) / (d4 - d3 + d5 - d6)));
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return at([a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]);
}
type RunMesh = { P: ArrayLike<number>; I: ArrayLike<number>; brep: BrepTriInfo; nT: number };
function runMeshOf(parent: Shape | undefined | null): RunMesh | null {
  const geo = parent?.geometry as BufferGeometry | undefined;
  const pos = geo?.getAttribute('position') as BufferAttribute | undefined, index = geo?.getIndex(), brep = geo?.userData?.brep as BrepTriInfo | undefined;
  if (!pos || !index || !brep || brep.tri.length * 3 !== index.count) return null;
  return { P: pos.array as ArrayLike<number>, I: index.array as ArrayLike<number>, brep, nT: brep.tri.length };
}
const runVert = (m: RunMesh, t: number, k: number): Vec3 => { const v = m.I[t * 3 + k] * 3; return [m.P[v], m.P[v + 1], m.P[v + 2]]; };
function runTriNormal(m: RunMesh, t: number): Vec3 {
  const a = runVert(m, t, 0), b = runVert(m, t, 1), c = runVert(m, t, 2);
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const n: Vec3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}
/** Işının gövde ağına İLK değdiği üçgen ve nokta (gövde-yerel) + üçgen eğri yüzde mi. Gövdede eğri yüz yoksa ya da ışın boşa gittiyse null. */
export function doorCurveHit(parent: Shape, o: Vec3, d: Vec3): { tri: number; point: Vec3; curved: boolean } | null {
  const m = runMeshOf(parent);
  if (!m || !m.brep.curved.some(Boolean)) return null;
  let best = Infinity, tri = -1;
  for (let t = 0; t < m.nT; t++) {
    const a = runVert(m, t, 0), b = runVert(m, t, 1), c = runVert(m, t, 2);
    const e1: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const px = d[1] * e2[2] - d[2] * e2[1], py = d[2] * e2[0] - d[0] * e2[2], pz = d[0] * e2[1] - d[1] * e2[0];
    const det = e1[0] * px + e1[1] * py + e1[2] * pz;
    if (det < 1e-9) continue;   // arkadan / yandan: yalnız kameraya bakan yüz
    const tx = o[0] - a[0], ty = o[1] - a[1], tz = o[2] - a[2], u = (tx * px + ty * py + tz * pz) / det;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const qx = ty * e1[2] - tz * e1[1], qy = tz * e1[0] - tx * e1[2], qz = tx * e1[1] - ty * e1[0], v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const k = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det;
    if (k > 1e-6 && k < best) { best = k; tri = t; }
  }
  if (tri < 0) return null;
  return { tri, point: [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best], curved: !!m.brep.curved[m.brep.tri[tri]] };
}
const _runCache = new WeakMap<object, Map<string, DoorRun | null>>();
/** Tıklanan noktadaki eğri yüzün kesit çizgisi. `flats`: teğet süren DÜZ yüzler de zincire girer. `tri`: tıklanan üçgen (yoksa noktaya en yakın eğri yüz). */
export type RunFlats = boolean | 'between';
/** `flats`: true = eğrinin teğet düz devamı da (kapak) · 'between' = yalnız iki eğri yüzün ARASINDA kalan düz parçalar (gövde paneli: uçtaki düz yüz
 *  ayrı paneldir) · false = yalnız eğri yüzler. */
export function doorRunAt(parent: Shape, at: Vec3, flats: RunFlats, tri?: number, hand?: 1 | -1): DoorRun | null {
  const geo = parent.geometry as BufferGeometry | undefined;
  if (!geo) return null;
  let bucket = _runCache.get(geo);
  if (!bucket) { bucket = new Map(); _runCache.set(geo, bucket); }
  const key = `${flats}|${hand ?? 0}|${tri ?? ''}|${at.map(x => x.toFixed(2)).join(',')}`;
  if (bucket.has(key)) return bucket.get(key)!;
  let run: DoorRun | null = null;
  try { run = buildDoorRun(parent, at, flats, tri, hand); } catch (e) { console.warn('[YAGO][KAPAK] eğri yüzün kesit çizgisi okunamadı:', e); }
  if (bucket.size > 200) bucket.clear();
  bucket.set(key, run);
  return run;
}
function buildDoorRun(parent: Shape, at: Vec3, flatsIn: RunFlats, triHint?: number, handIn?: 1 | -1): DoorRun | null {
  const m = runMeshOf(parent);
  if (!m) return null;
  const { brep, nT } = m;
  // 1) tohum: tıklanan üçgen ya da çıpaya en yakın eğri yüz üçgeni
  let seed = triHint !== undefined && triHint >= 0 && triHint < nT && brep.curved[brep.tri[triHint]] ? triHint : -1;
  if (seed < 0) {
    let best = Infinity;
    for (let t = 0; t < nT; t++) {
      if (!brep.curved[brep.tri[t]]) continue;
      const d = triDist2(at, runVert(m, t, 0), runVert(m, t, 1), runVert(m, t, 2));
      if (d < best) { best = d; seed = t; }
    }
    if (seed < 0) return null;
  }
  const sid = brep.tri[seed];
  // 2) süpürme ekseni: yüzün bütün üçgen normalleri ona dik · yüzün o eksendeki aralığı
  const lean = [0, 0, 0], normals: Vec3[] = new Array(nT);
  let w0 = Infinity, w1 = -Infinity;
  for (let t = 0; t < nT; t++) {
    const n = normals[t] = runTriNormal(m, t);
    if (brep.tri[t] === sid) for (let a = 0; a < 3; a++) lean[a] = Math.max(lean[a], Math.abs(n[a]));
  }
  const e = ([0, 1, 2] as const).find(a => lean[a] < 0.02);
  if (e === undefined) return null;
  const A = ((e + 1) % 3) as Axis3, B = ((e + 2) % 3) as Axis3;
  for (let t = 0; t < nT; t++) if (brep.tri[t] === sid) for (let k = 0; k < 3; k++) { const w = runVert(m, t, k)[e]; if (w < w0) w0 = w; if (w > w1) w1 = w; }
  if (!(w1 - w0 > MIN_DOOR_SPAN)) return null;
  // 3) seviye kenarları: süpürme eksenine dik duran yüzlerin o seviyede biten (tek üçgene ait) kenarları = kesitin dış çizgisi
  const N = brep.normals && brep.normals.length === m.P.length ? brep.normals : null;
  const nodes: Pt2[] = [];
  const nodeOf = (x: number, y: number): number => {
    for (let i = 0; i < nodes.length; i++) if (Math.abs(nodes[i].x - x) < RUN_TOL && Math.abs(nodes[i].y - y) < RUN_TOL) return i;
    nodes.push({ x, y }); return nodes.length - 1;
  };
  const edgesAt = (lvl: number): RunEdge[] => {
    nodes.length = 0;
    const seen = new Map<string, { n: number; edge: RunEdge }>();
    for (let t = 0; t < nT; t++) {
      const tn = normals[t];
      if (Math.abs(tn[e]) > 0.02) continue;
      const n2 = unit2({ x: tn[A], y: tn[B] });
      for (let k = 0; k < 3; k++) {
        const i = m.I[t * 3 + k], j = m.I[t * 3 + (k + 1) % 3];
        if (Math.abs(m.P[i * 3 + e] - lvl) > RUN_TOL || Math.abs(m.P[j * 3 + e] - lvl) > RUN_TOL) continue;
        const a = nodeOf(m.P[i * 3 + A], m.P[i * 3 + B]), b = nodeOf(m.P[j * 3 + A], m.P[j * 3 + B]);
        if (a === b) continue;
        // köşenin GERÇEK yüzey normali (faseta değil); yönü üçgenin dış yönüne çevrilir
        const real = (v: number): Pt2 => {
          if (!N) return n2;
          const q = unit2({ x: N[v * 3 + A], y: N[v * 3 + B] });
          return q.x * n2.x + q.y * n2.y < 0 ? { x: -q.x, y: -q.y } : q;
        };
        const key = a < b ? `${a}|${b}` : `${b}|${a}`, had = seen.get(key);
        if (had) had.n++; else seen.set(key, { n: 1, edge: { a, b, na: real(i), nb: real(j), n: n2, sid: brep.tri[t] } });
      }
    }
    return [...seen.values()].filter(x => x.n === 1).map(x => x.edge);
  };
  let edges = edgesAt(w0);
  if (!edges.some(x => x.sid === sid)) edges = edgesAt(w1);
  const own = edges.map((_, i) => i).filter(i => edges[i].sid === sid);
  if (!own.length) return null;
  const at2: Pt2 = { x: at[A], y: at[B] };
  const segDist = (p: Pt2, a: Pt2, b: Pt2): { d: number; k: number } => {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1, k = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    return { d: Math.hypot(p.x - a.x - dx * k, p.y - a.y - dy * k), k };
  };
  let seedEdge = own[0], seedD = Infinity;
  for (const i of own) { const d = segDist(at2, nodes[edges[i].a], nodes[edges[i].b]).d; if (d < seedD) { seedD = d; seedEdge = i; } }
  // 4) zincir: tohumdan iki yana; başka yüze yalnız teğet geçişte (ortak köşede normaller aynı). Teğet süren DÜZ yüz (`flats`) zincire ancak
  //    eğrinin DEVAMIYSA girer — boyu zincirin eğri boyunu geçmiyorsa (yayın ucundaki düz parça ön yüzün parçasıdır: tek yüz, tek kapak);
  //    eğriden uzun düz yüz ayrı bir yüzdür (köşesi radüslü dolabın önü / yanı), orada durulur.
  const at_ = new Map<number, number[]>();
  edges.forEach((x, i) => { for (const n of [x.a, x.b]) { const l = at_.get(n); if (l) l.push(i); else at_.set(n, [i]); } });
  const nAt = (i: number, node: number): Pt2 => (edges[i].a === node ? edges[i].na : edges[i].nb);
  const lenOf = (i: number) => Math.hypot(nodes[edges[i].b].x - nodes[edges[i].a].x, nodes[edges[i].b].y - nodes[edges[i].a].y);
  const flatLen = new Map<number, number>();
  edges.forEach((x, i) => { if (!brep.curved[x.sid]) flatLen.set(x.sid, (flatLen.get(x.sid) ?? 0) + lenOf(i)); });
  type Step = { i: number; from: number; to: number };
  const first: Step = { i: seedEdge, from: edges[seedEdge].a, to: edges[seedEdge].b };
  const chain = (flatMax: number): { steps: Step[]; closed: boolean } => {
    const joins = (cur: number, node: number, next: number): boolean => {
      const c = edges[cur], x = edges[next];
      if (!brep.curved[x.sid] && !((flatLen.get(x.sid) ?? Infinity) <= flatMax)) return false;
      if (c.sid === x.sid) return true;
      const p = nAt(cur, node), q = nAt(next, node);
      return p.x * q.x + p.y * q.y > (N ? RUN_SMOOTH : RUN_SMOOTH_CHORD);
    };
    const used = new Set<number>([seedEdge]);
    let closed = false;
    const walk = (forward: boolean): Step[] => {
      const out: Step[] = [];
      let cur = first;
      for (;;) {
        const node = forward ? cur.to : cur.from, cands = (at_.get(node) ?? []).filter(i => i !== cur.i);
        if (cands.length !== 1) break;
        const ni = cands[0];
        if (ni === seedEdge) { closed = true; break; }
        if (used.has(ni) || !joins(cur.i, node, ni)) break;
        used.add(ni);
        const other = edges[ni].a === node ? edges[ni].b : edges[ni].a;
        cur = forward ? { i: ni, from: node, to: other } : { i: ni, from: other, to: node };
        out.push(cur);
      }
      return out;
    };
    const fwd = walk(true), back = closed ? [] : walk(false);
    return { steps: [...back.reverse(), first, ...fwd], closed };
  };
  let built = chain(-1);
  if (flatsIn) {
    // Düz yüz eşiği TOHUMA bağlı olmamalı: eşik = teğet süren bütün zincirdeki (düzler dahil) EN UZUN kesintisiz eğri parçanın boyu. Eskiden
    // tohumun kendi eğri boyuydu — kırpılmış dairede kısa yaydan başlanınca yanındaki düz parça "eğriden uzun" sayılıp zincir orada bitiyor,
    // uzun yaydan başlanınca aynı düz parça zincire giriyordu (aynı yüz, tıklanan yere göre farklı kapak / panel).
    const smooth = chain(Infinity);
    let longest = 0, cur = 0, total = 0;
    for (const x of smooth.closed ? [...smooth.steps, ...smooth.steps] : smooth.steps) {
      if (brep.curved[edges[x.i].sid]) { cur += lenOf(x.i); if (cur > longest) longest = cur; } else cur = 0;
    }
    for (const x of smooth.steps) if (brep.curved[edges[x.i].sid]) total += lenOf(x.i);
    const wide = chain(Math.min(longest, total));
    if (wide.steps.length > built.steps.length) built = wide;
    // Gövde paneli: zincirin UCUNDAKİ düz yüz ayrı paneldir; yalnız iki eğri yüzün arasında kalan düz parça zincirde kalır.
    if (flatsIn === 'between' && !built.closed) {
      const st = built.steps.slice();
      while (st.length > 1 && !brep.curved[edges[st[0].i].sid]) st.shift();
      while (st.length > 1 && !brep.curved[edges[st[st.length - 1].i].sid]) st.pop();
      built = { steps: st, closed: false };
    }
  }
  let steps = built.steps;
  const closed = built.closed, flats = steps.some(x => !brep.curved[edges[x.i].sid]);
  // 5) yön: tohumdaki dış normalin baskın ekseni kapağın baktığı yön; yay boyu öbür (gerçek) eksenin ARTTIĞI yöne doğru ölçülür.
  //    Kurulu grupta yön saklıdır (`hand` = ilerleme × dış normal işareti): çıpa kaysa / gövde değişse de açınım aynalanmaz.
  const sn = edges[seedEdge].n, axis = Math.abs(sn.x) >= Math.abs(sn.y) ? A : B, side: 1 | -1 = (axis === A ? sn.x : sn.y) >= 0 ? 1 : -1;
  const ca: 'u' | 'v' = doorPlaneAxes(axis).v === e ? 'u' : 'v';
  const sp = nodes[first.from], sq = nodes[first.to], tx = sq.x - sp.x, ty = sq.y - sp.y;
  let hand: 1 | -1 = tx * sn.y - ty * sn.x >= 0 ? 1 : -1;
  if (handIn ? hand !== handIn : (axis === A ? ty : tx) < 0) { steps = steps.reverse().map(x => ({ i: x.i, from: x.to, to: x.from })); hand = -hand as 1 | -1; }
  let pts: Pt2[] = [nodes[steps[0].from], ...steps.map(x => nodes[x.to])];
  const kinks: DoorRun['kinks'] = [];
  for (let k = closed ? 0 : 1; k < steps.length; k++) {
    const prev = steps[(k + steps.length - 1) % steps.length], a = nAt(prev.i, prev.to), b = nAt(steps[k].i, steps[k].from);
    if (a.x * b.x + a.y * b.y < RUN_KINK) kinks.push({ p: nodes[steps[k].from], a, b });
  }
  // köşe normali: değen iki kenarın o köşedeki normallerinin ortalaması (teğet geçişte aynıdır)
  let nrm: Pt2[] = pts.map((_, k) => {
    const l = k > 0 ? nAt(steps[k - 1].i, steps[k - 1].to) : closed ? nAt(steps[steps.length - 1].i, steps[steps.length - 1].to) : null;
    const r = k < steps.length ? nAt(steps[k].i, steps[k].from) : closed ? nAt(steps[0].i, steps[0].from) : null;
    return unit2({ x: (l?.x ?? 0) + (r?.x ?? 0), y: (l?.y ?? 0) + (r?.y ?? 0) });
  });
  // Yay boyu: kirişin gerçek yayı (uç normalleri arasındaki açıdan) — ağın kirişleri toplanırsa kapak eni yayda ‰ 0,5 kısa kalır.
  const cum = (p: Pt2[], nn: Pt2[]) => {
    const s = [0];
    for (let k = 1; k < p.length; k++) {
      const c = Math.hypot(p[k].x - p[k - 1].x, p[k].y - p[k - 1].y), h = N ? Math.acos(Math.min(1, Math.max(-1, nn[k].x * nn[k - 1].x + nn[k].y * nn[k - 1].y))) / 2 : 0;
      s.push(s[k - 1] + (h > 1e-6 && h < 0.5 ? c * h / Math.sin(h) : c));
    }
    return s;
  };
  let s = cum(pts, nrm), L = s[s.length - 1];
  if (!(L > MIN_DOOR_SPAN)) return null;
  const k0 = steps.findIndex(x => x.i === seedEdge), hit = segDist(at2, pts[k0], pts[k0 + 1]);
  let sAt = s[k0] + (s[k0 + 1] - s[k0]) * hit.k;
  const anchor: Vec3 = [...at];
  if (closed) {
    // 6) kapalı çevre: dikiş çıpanın KARŞISINDA. Dikiş çevrenin sabit bir noktasından adımlarla ölçülür (aynı yere yakın tıklar aynı adayı
    //    versin, saklı çıpa küçük kaymalarda başka dikişe sıçramasın); çıpa dikişin tam karşısına oturtulur.
    const ring = pts.slice(0, -1), rn = nrm.slice(0, -1), n = ring.length;
    let o = 0;
    for (let k = 1; k < n; k++) if (ring[k].x < ring[o].x - 1e-6 || (Math.abs(ring[k].x - ring[o].x) <= 1e-6 && ring[k].y < ring[o].y)) o = k;
    const rs = (k: number) => (s[k] - s[o] + L) % L;   // sabit noktadan ölçülen yay boyu
    const step = L / RUN_SEAM_STEPS, seamAbs = (Math.round((((sAt - s[o] + L) % L) + L / 2) / step) * step) % L;
    // dikişin düştüğü kenar
    let ks = 0, kk = 0;
    for (let k = 0; k < n; k++) {
      const a = rs(k), len = s[k + 1] - s[k], rel = (seamAbs - a + L) % L;
      if (rel <= len + 1e-9) { ks = k; kk = len > 1e-9 ? rel / len : 0; break; }
    }
    const next = (k: number) => (k + 1) % n;
    const seamP = lerp2(ring[ks], ring[next(ks)], kk), seamN = unit2(lerp2(rn[ks], rn[next(ks)], kk));
    const np: Pt2[] = [seamP], nn: Pt2[] = [seamN];
    for (let c = 0, k = next(ks); c < n; c++, k = next(k)) {
      if (Math.hypot(ring[k].x - np[np.length - 1].x, ring[k].y - np[np.length - 1].y) > 1e-6) { np.push(ring[k]); nn.push(rn[k]); }
    }
    if (Math.hypot(seamP.x - np[np.length - 1].x, seamP.y - np[np.length - 1].y) > 1e-6) { np.push(seamP); nn.push(seamN); }
    else { np[np.length - 1] = seamP; nn[nn.length - 1] = seamN; }
    pts = np; nrm = nn; s = cum(pts, nrm); L = s[s.length - 1]; sAt = L / 2;
  }
  const run: DoorRun = { e, axis, side, ca, pts, nrm, s, L, closed, flats, hand, w0, w1, sAt, anchor, sids: [...new Set(steps.map(x => edges[x.i].sid))], kinks };
  if (closed) { const c = runAt(run, sAt); anchor[A] = c.p.x; anchor[B] = c.p.y; }
  return run;
}
/** Yay boyu s'deki nokta ve dış normal (köşeler arası doğrusal; s uçlara kıstırılır). */
export function runAt(run: DoorRun, s: number): { p: Pt2; n: Pt2 } {
  const { s: S, pts, nrm } = run, x = Math.min(run.L, Math.max(0, s));
  let lo = 0, hi = S.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (S[mid] <= x) lo = mid; else hi = mid; }
  const len = S[hi] - S[lo], k = len > 1e-9 ? (x - S[lo]) / len : 0;
  return { p: lerp2(pts[lo], pts[hi], k), n: unit2(lerp2(nrm[lo], nrm[hi], k)) };
}
/** s0 … s1 arasındaki kesit çizgisi, yüzeyden `d` kadar ötelenmiş (+ dışa). Uçlar tam s0 / s1'de, yüzeye dik. */
export function runOffset(run: DoorRun, s0: number, s1: number, d: number): Pt2[] {
  const out: Pt2[] = [], put = (q: { p: Pt2; n: Pt2 }) => out.push({ x: q.p.x + q.n.x * d, y: q.p.y + q.n.y * d });
  put(runAt(run, s0));
  for (let k = 0; k < run.s.length; k++) if (run.s[k] > s0 + 1e-6 && run.s[k] < s1 - 1e-6) put({ p: run.pts[k], n: run.nrm[k] });
  put(runAt(run, s1));
  return out;
}
/** Üyenin ŞERİT ÇOKGENİ (motor: kabuk bununla kesilir): kesit çizgisinin s0 … s1 parçası, yüzeyden d0 … d1 aralığını `pad` kadar aşacak biçimde
 *  ötelenmiş; uçları tam s0 / s1'de ve yüzeye dik. Uzun kenarlar seyreltilir (kabuğa değmezler — az kenar, hızlı kesim): seyreltme payı en küçük
 *  eğrilik yarıçapına göre seçilir, kenar kabuğa en çok `pad` kadar yaklaşır. */
export function runBand(run: DoorRun, s0: number, s1: number, d0: number, d1: number, pad = 2): Pt2[] {
  let rMin = Infinity;
  for (let k = 1; k < run.s.length; k++) {
    if (run.s[k] < s0 || run.s[k - 1] > s1) continue;
    const a = Math.acos(Math.min(1, Math.max(-1, run.nrm[k].x * run.nrm[k - 1].x + run.nrm[k].y * run.nrm[k - 1].y)));
    if (a > 1e-4) rMin = Math.min(rMin, (run.s[k] - run.s[k - 1]) / a);
  }
  const eps = Math.min(4, Math.max(0.3, rMin * 0.08));
  // Douglas–Peucker (uçlar korunur)
  const thin = (pts: Pt2[]): Pt2[] => {
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack: Array<[number, number]> = [[0, pts.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop()!, a = pts[i], b = pts[j], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      let far = -1, fd = eps;
      for (let k = i + 1; k < j; k++) { const d = Math.abs((pts[k].x - a.x) * dy - (pts[k].y - a.y) * dx) / l; if (d > fd) { fd = d; far = k; } }
      if (far > 0) { keep[far] = 1; stack.push([i, far], [far, j]); }
    }
    return pts.filter((_, k) => keep[k]);
  };
  return [...thin(runOffset(run, s0, s1, d1 + pad + eps)), ...thin(runOffset(run, s0, s1, d0 - pad - eps)).reverse()];
}
/** Kesit noktası → gövde-yerel nokta (süpürme ekseninde w). */
export function runTo3(run: DoorRun, p: Pt2, w: number): Vec3 {
  const out: Vec3 = [0, 0, 0];
  out[(run.e + 1) % 3] = p.x; out[(run.e + 2) % 3] = p.y; out[run.e] = w;
  return out;
}
/** Kesit çizgisine uzaklık (kesit düzleminde). */
export function runDistance(run: DoorRun, p: Vec3): number {
  const x = p[(run.e + 1) % 3], y = p[(run.e + 2) % 3];
  let best = Infinity;
  for (let k = 1; k < run.pts.length; k++) {
    const a = run.pts[k - 1], b = run.pts[k], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(x - a.x - dx * t, y - a.y - dy * t));
  }
  return best;
}
/** Noktanın kesit çizgisindeki en yakın yeri: yay boyu + oradaki dış normal yönünde işaretli uzaklık (+ dışarıda). */
export function runNearest(run: DoorRun, p: Vec3): { s: number; off: number } {
  const x = p[(run.e + 1) % 3], y = p[(run.e + 2) % 3];
  let best = Infinity, s = 0, off = 0;
  for (let k = 1; k < run.pts.length; k++) {
    const a = run.pts[k - 1], b = run.pts[k], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / l2)), qx = a.x + dx * t, qy = a.y + dy * t, d = Math.hypot(x - qx, y - qy);
    if (d < best) { best = d; s = run.s[k - 1] + (run.s[k] - run.s[k - 1]) * t; const n = unit2(lerp2(run.nrm[k - 1], run.nrm[k], t)); off = (x - qx) * n.x + (y - qy) * n.y; }
  }
  return { s, off };
}
/* ── EĞRİ GÖVDE PANELİ: YÜZ ZİNCİRİ ─────────────────────────────────────────────────────────────────────────────────────────────────
   Goker, 29 Ara 2026: "tam yuvarlağa yakın fazla radüslü şeylerde ... panelde de aynı durum söz konusu, radüsü fazla olan panelleri tek panel
   yerleştirebileyim". Eğri gövde paneli yalnız TIKLANAN yüzeyi kaplıyordu; büyük radüslü bir ön çoğu zaman tek yüzey değildir (iki yay uç uca,
   gövde kutusunun kırptığı daire: yay + dar düz + yay …) → her parçaya ayrı panel gerekiyordu. Zincir = tıklanan eğri yüz + ona teğet süren
   (arasına kenar çizgisi çizilmeyen) eğri komşuları + iki eğrinin ARASINDA kalan düz parçalar; kapağın kesit çizgisiyle aynı yürüyüş
   (doorRunAt, 'between'). Tek yüzeyde null → eski davranış (yüzün kendisi). */
export interface CurvedChain { run: DoorRun; /** zincirdeki yüzey kimlikleri */ sids: Set<number>; /** zincirin üçgenleri (ağ sırası) */ tris: number[]; /** tohum: eğri bir üçgen */ seed: number; key: string }
const _chainOfRun = new WeakMap<DoorRun, CurvedChain | null>();
export function curvedChainAt(parent: Pick<Shape, 'geometry'>, at: Vec3, tri?: number): CurvedChain | null {
  const run = doorRunAt(parent as Shape, at, 'between', tri);
  if (!run || run.sids.length < 2) return null;
  const had = _chainOfRun.get(run);
  if (had !== undefined) return had;
  const m = runMeshOf(parent as Shape);
  let out: CurvedChain | null = null;
  if (m) {
    const sids = new Set(run.sids), tris: number[] = [];
    let seed = -1, best = Infinity;
    for (let t = 0; t < m.nT; t++) {
      if (!sids.has(m.brep.tri[t]) || Math.abs(runTriNormal(m, t)[run.e]) > 0.02) continue;
      const v = [runVert(m, t, 0), runVert(m, t, 1), runVert(m, t, 2)];
      if (!v.every(q => q[run.e] > run.w0 - 0.5 && q[run.e] < run.w1 + 0.5 && runDistance(run, q) < 0.5)) continue;   // aynı yüzeyin başka yaması değil
      tris.push(t);
      if (m.brep.curved[m.brep.tri[t]]) { const d = triDist2(at, v[0], v[1], v[2]); if (d < best) { best = d; seed = t; } }
    }
    if (seed >= 0 && tris.length) out = { run, sids, tris, seed, key: `${run.sids.slice().sort((a, b) => a - b).join('.')}@${run.pts[0].x.toFixed(1)},${run.pts[0].y.toFixed(1)}|${run.L.toFixed(1)}` };
  }
  _chainOfRun.set(run, out);
  return out;
}
/** Açınımdaki dikdörtgenin yay boyu (s) ve süpürme ekseni (w) aralıkları. */
export const curveSpanOf = (ca: 'u' | 'v', r: PlaneRect): { s0: number; s1: number; w0: number; w1: number } =>
  (ca === 'u' ? { s0: r.u0, s1: r.u1, w0: r.v0, w1: r.v1 } : { s0: r.v0, s1: r.v1, w0: r.u0, w1: r.u1 });
/** Grubun saklı çıpasından güncel kesit çizgisi (gövde ölçüsü / çizimi değişmişse yeni yerinde). */
export function doorRunOf(parent: Shape, curve: DoorCurve): DoorRun | null {
  const body = bodyLocalBox(parent);
  if (!body) return null;
  const run = doorRunAt(parent, [0, 1, 2].map(a => body.min[a] + curve.at[a] * (body.max[a] - body.min[a])) as Vec3, !!curve.flats, undefined, curve.hand);
  return run && run.e === curve.e ? (run.ca === curve.ca ? run : { ...run, ca: curve.ca }) : null;
}
/** Kesit çizgisinin ucundaki levhanın (yan panel) kapladığı yay boyu: uçtan yürünür, çizginin levha kutusundan ÇIKTIĞI yer (iç yüzü). Uç
 *  kutunun içinde değilse ya da çizgi yarısına dek çıkmıyorsa null (o uçta levha yok). */
function runExit(run: DoorRun, box: CavityBox, min: boolean): number | null {
  const A = (run.e + 1) % 3, B = (run.e + 2) % 3, n = run.pts.length;
  const inside = (p: Pt2, tol: number) => p.x > box.min[A] - tol && p.x < box.max[A] + tol && p.y > box.min[B] - tol && p.y < box.max[B] + tol;
  if (!inside(run.pts[min ? 0 : n - 1], 1)) return null;
  for (let i = 1; i < n; i++) {
    const k = min ? i : n - 1 - i, prev = min ? k - 1 : k + 1;
    if (Math.abs(run.s[k] - run.s[min ? 0 : n - 1]) > run.L / 2) return null;
    if (inside(run.pts[k], 0)) continue;
    let lo = run.s[prev], hi = run.s[k];   // lo içeride, hi dışarıda
    for (let it = 0; it < 24; it++) { const mid = (lo + hi) / 2; if (inside(runAt(run, mid).p, 0)) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }
  return null;
}
/** Kenarlar: eğri eksende yüzün iki ucu (yay boyu 0 / L) — uçta sınır levhası (yan panel) varsa iç yüzü levhadan çıkılan yerdir (iç kapak oradan
 *  başlar, dış kapak levhayı örter); süpürme ekseninde sınır paneli ya da yüzün kenarı. Panel kenarı dış kapakta örtülür. */
function curveEdges(run: DoorRun, bounds: DoorBounds, parent: Shape, shapes: Shape[]): DoorEdges {
  const box: CavityBox = { min: [0, 0, 0], max: [0, 0, 0] };
  box.min[run.e] = run.w0; box.max[run.e] = run.w1;
  const clamp = (q: number) => Math.min(run.w1, Math.max(run.w0, q));
  const end = (ref: DoorBoundRef, min: boolean): EdgeInfo => {
    const edge = min ? 0 : run.L, p = ref.vfId && !run.closed ? panelOfVf(ref.vfId, shapes) : undefined;
    const pb = p && p.parameters?.parentShapeId === parent.id ? panelLocalBox(p, parent) : null, exit = pb ? runExit(run, pb, min) : null;
    return exit == null ? { ref: { body: true }, inner: edge, outer: edge, front: null } : { ref, inner: exit, outer: edge, front: 0 };
  };
  const slab = (ref: DoorBoundRef, min: boolean): EdgeInfo => {
    const x = boundEdgeInfo(ref, parent, shapes, box, run.e, min, run.axis, run.side);
    return x.front == null ? x : { ref: x.ref, inner: clamp(x.inner), outer: clamp(x.outer), front: 0 };
  };
  return run.ca === 'u' ? { l: end(bounds.uMin, true), r: end(bounds.uMax, false), b: slab(bounds.vMin, true), t: slab(bounds.vMax, false) }
    : { l: slab(bounds.uMin, true), r: slab(bounds.uMax, false), b: end(bounds.vMin, true), t: end(bounds.vMax, false) };
}
/** Eğri yüz adayları: süpürme ekseninde sınır seçeneklerinin her çifti (üst / alt panel ya da yüzün kenarı); alan büyükten küçüğe. */
export function doorCurveCandidates(parent: Shape, run: DoorRun, click: Vec3, shapes?: Shape[], vfs?: VirtualFace[]): DoorPick[] {
  const body = bodyLocalBox(parent);
  if (!body) return [];
  const { e } = run, A = ((e + 1) % 3) as Axis3, B = ((e + 2) % 3) as Axis3, c = click[e];
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const p of run.pts) { if (p.x < a0) a0 = p.x; if (p.x > a1) a1 = p.x; if (p.y < b0) b0 = p.y; if (p.y > b1) b1 = p.y; }
  // Sınır: süpürme eksenine dik duran ince levhalar (üst / alt panel, raf), kesit çizgisinin kutusuna değenler.
  const all = collectDoorBoundPanels(parent, shapes, vfs, true);
  // Eğri eksenin uçları: kesit çizgisinin ucunu içine alan levha (yan panel), en çok yay kaplayanı.
  const endRef = (min: boolean): DoorBoundRef => {
    let best: { vfId: string; d: number } | null = null;
    if (!run.closed) for (const bp of all) {
      if (bp.box.max[e] < run.w0 + TOL || bp.box.min[e] > run.w1 - TOL) continue;
      const x = runExit(run, bp.box, min), d = x == null ? -1 : min ? x : run.L - x;
      if (d > TOL && d <= THIN_PANEL * 2 && (!best || d > best.d)) best = { vfId: bp.vfId, d };
    }
    return best ? { vfId: best.vfId } : { body: true };
  };
  const sLo = endRef(true), sHi = endRef(false);
  const slabs = all.filter(bp => bp.box.max[e] - bp.box.min[e] <= THIN_PANEL
    && Math.min(bp.box.max[A], a1 + 5) - Math.max(bp.box.min[A], a0 - 5) > TOL && Math.min(bp.box.max[B], b1 + 5) - Math.max(bp.box.min[B], b0 - 5) > TOL
    && bp.box.max[e] > run.w0 - TOL && bp.box.min[e] < run.w1 + TOL);
  const optsFor = (min: boolean): DoorBoundRef[] => {
    const edge = min ? run.w0 : run.w1, out: Array<{ ref: DoorBoundRef; outer: number }> = [];
    for (const bp of slabs) if (min ? bp.box.max[e] <= c + TOL : bp.box.min[e] >= c - TOL) out.push({ ref: { vfId: bp.vfId }, outer: min ? bp.box.min[e] : bp.box.max[e] });
    if (!out.some(o => Math.abs(o.outer - edge) <= TOL)) out.push({ ref: { body: true }, outer: edge });
    return out.map(o => o.ref);
  };
  const at: [number, number] = run.ca === 'u' ? [run.sAt, c] : [c, run.sAt];
  const curve: DoorCurve = { e, ca: run.ca, hand: run.hand, at: [0, 1, 2].map(a => { const d = body.max[a] - body.min[a]; return d > 1e-9 ? (run.anchor[a] - body.min[a]) / d : 0; }) as Vec3, ...(run.flats ? { flats: true } : {}) };
  const seen = new Set<string>(), out: DoorPick[] = [];
  for (const lo of optsFor(true)) for (const hi of optsFor(false)) {
    const bounds: DoorBounds = run.ca === 'u' ? { uMin: sLo, uMax: sHi, vMin: lo, vMax: hi } : { uMin: lo, uMax: hi, vMin: sLo, vMax: sHi };
    const edges = curveEdges(run, bounds, parent, shapes ?? useAppStore.getState().shapes);
    const inner = rectAtDepth(edges, run.side, 'inner', 0), outer = rectAtDepth(edges, run.side, 'outer', 0);
    if (inner.u1 - inner.u0 < MIN_DOOR_SPAN || inner.v1 - inner.v0 < MIN_DOOR_SPAN) continue;
    const key = rectKey(inner);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key: `c${run.flats ? 'f' : ''}${run.axis}${run.side > 0 ? '+' : '-'}:${key}@${run.closed ? curve.at.map(x => x.toFixed(3)).join(',') : Math.round(run.L)}`,
      axis: run.axis, side: run.side, bounds, inner, outer, at, curve,
      area: (inner.u1 - inner.u0) * (inner.v1 - inner.v0), boundPanelCount: [lo, hi, sLo, sHi].filter(r => r.vfId).length,
      depth: { body: true }, depthIndex: 0, depthCount: 1,
    });
  }
  return out;
}
/** Işının değdiği yüz bir eğri ön yüzse (eğri yüzün kendisi ya da onun teğet süren düz devamı) o yüzün adayları — yüz TEK parçadır: neresine
 *  gelinirse gelinsin aynı aday (Goker, 29 Ara 2026: "kavisli yüzey tek olmasına rağmen parça parça seçiliyor"). Değilse boş (düz kapak yolu). */
export function doorCurveCandidatesAt(parent: Shape, o: Vec3, d: Vec3, shapes?: Shape[], vfs?: VirtualFace[]): DoorPick[] {
  const hit = doorCurveHit(parent, o, d);
  if (!hit) return [];
  const run = doorRunAt(parent, hit.point, true, hit.curved ? hit.tri : undefined);
  if (!run) return [];
  // Düz yüze gelindi: yalnız o yüz en yakın eğri yüzün zincirindeyse (nokta kesit çizgisinin üstünde).
  if (!hit.curved && !(runDistance(run, hit.point) < 0.5 && hit.point[run.e] > run.w0 - 0.5 && hit.point[run.e] < run.w1 + 0.5)) return [];
  return doorCurveCandidates(parent, run, hit.point, shapes, vfs).sort((a, b) => b.area - a.area || a.boundPanelCount - b.boundPanelCount);
}
function solveCurveGroup(group: DoorGroup, parent: Shape, shapes: Shape[]): DoorSolution | null {
  const run = doorRunOf(parent, group.curve!);
  if (!run) return null;
  let rect: DoorRect = rectAtDepth(curveEdges(run, group.bounds, parent, shapes), run.side, group.placement, 0, group.halfOverlay, group.noOverlay);
  if (rect.u1 - rect.u0 < MIN_DOOR_SPAN || rect.v1 - rect.v0 < MIN_DOOR_SPAN) rect = { ...group.rect };
  const solved = solveDoorTree(group, rect);
  return { rect, tree: solvedToTree(solved), solved, members: doorMemberRects(solved), bounds: group.bounds, run };
}
/** Eğri yüz üyesinin VF'si: kapağın DIŞ yüzündeki kiriş dörtgeni (normal kirişe dik, dışa) + açınımdaki yeri. */
function curveMemberVfGeometry(group: Pick<DoorGroup, 'placement' | 'thickness'>, m: PlaneRect, run: DoorRun): { normal: Vec3; vertices: Vec3[]; center: Vec3; doorSpan: NonNullable<VirtualFace['doorSpan']> } {
  const sp = curveSpanOf(run.ca, m), off = group.placement === 'outer' ? group.thickness : 0;
  const at = (s: number): Pt2 => { const q = runAt(run, s); return { x: q.p.x + q.n.x * off, y: q.p.y + q.n.y * off }; };
  const p0 = at(sp.s0), p1 = at(sp.s1), mid = runAt(run, (sp.s0 + sp.s1) / 2), pm = at((sp.s0 + sp.s1) / 2);
  // kirişe dik, dışa bakan normal; kiriş kısaysa (çevrenin neredeyse tamamını saran kapak) ortadaki yüzey normali
  let n2: Pt2 = { x: -(p1.y - p0.y), y: p1.x - p0.x };
  n2 = Math.hypot(n2.x, n2.y) < 1 ? mid.n : unit2(n2);
  if (n2.x * mid.n.x + n2.y * mid.n.y < 0) n2 = { x: -n2.x, y: -n2.y };
  const vertices = run.ca === 'u' ? [runTo3(run, p0, sp.w0), runTo3(run, p1, sp.w0), runTo3(run, p1, sp.w1), runTo3(run, p0, sp.w1)]
    : [runTo3(run, p0, sp.w0), runTo3(run, p0, sp.w1), runTo3(run, p1, sp.w1), runTo3(run, p1, sp.w0)];
  return { normal: runTo3(run, n2, 0), vertices, center: runTo3(run, pm, (sp.w0 + sp.w1) / 2), doorSpan: sp };
}
/** Önizleme / işaret ağı: açınımdaki dikdörtgenin yüzeye sarılmış levhası (yüzeyden d0 … d1), üçgen çorbası. */
export function doorCurveSoup(run: DoorRun, r: PlaneRect, d0: number, d1: number): Float32Array {
  const sp = curveSpanOf(run.ca, r), inn = runOffset(run, sp.s0, sp.s1, d0), out = runOffset(run, sp.s0, sp.s1, d1), n = inn.length, tri: number[] = [];
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3) => tri.push(...a, ...b, ...c, ...a, ...c, ...d);
  const P = (p: Pt2, w: number) => runTo3(run, p, w);
  for (let k = 0; k + 1 < n; k++) {
    quad(P(out[k], sp.w0), P(out[k + 1], sp.w0), P(out[k + 1], sp.w1), P(out[k], sp.w1));
    quad(P(inn[k + 1], sp.w0), P(inn[k], sp.w0), P(inn[k], sp.w1), P(inn[k + 1], sp.w1));
    quad(P(inn[k], sp.w1), P(out[k], sp.w1), P(out[k + 1], sp.w1), P(inn[k + 1], sp.w1));
    quad(P(out[k], sp.w0), P(inn[k], sp.w0), P(inn[k + 1], sp.w0), P(out[k + 1], sp.w0));
  }
  quad(P(inn[0], sp.w0), P(out[0], sp.w0), P(out[0], sp.w1), P(inn[0], sp.w1));
  quad(P(out[n - 1], sp.w0), P(inn[n - 1], sp.w0), P(inn[n - 1], sp.w1), P(out[n - 1], sp.w1));
  return Float32Array.from(tri);
}
/** Seçme önizlemesi: eğri yüz adayının yerleşime göre levhası (yoksa null → aday düz levha çizilir). */
export function doorCurvePreview(parent: Shape, pick: DoorPick, placement: DoorGroup['placement'], t: number): { key: string; soup: Float32Array } | null {
  const run = pick.curve ? doorRunOf(parent, pick.curve) : null;
  if (!run) return null;
  const r = pickRectFor(pick, placement), g = DOOR_GAP;
  const shown = { u0: r.u0 + g, u1: r.u1 - g, v0: r.v0 + g, v1: r.v1 - g };
  return { key: `${pick.key}|${placement}|${t}`, soup: doorCurveSoup(run, shown, placement === 'outer' ? 0 : -t, placement === 'outer' ? t : 0) };
}
/** Açınımdaki (u, v) noktası → kapağın dış yüzünde gövde-yerel nokta (`lift` = yüzeyden dışa pay). */
export function doorCurvePoint(run: DoorRun, group: Pick<DoorGroup, 'placement' | 'thickness'>, u: number, v: number, lift = 0): Vec3 {
  const s = run.ca === 'u' ? u : v, w = run.ca === 'u' ? v : u, q = runAt(run, s), d = (group.placement === 'outer' ? group.thickness : 0) + lift;
  return runTo3(run, { x: q.p.x + q.n.x * d, y: q.p.y + q.n.y * d }, w);
}
