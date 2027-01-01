import * as THREE from 'three';
import type { Shape3D, Face } from 'replicad';
import {
  type CavityBox, type DoorGroup, type BendPoint, type PanelBend, type PanelGroup, type PanelHole, type RailExt, type RailExtTarget, type Shape, type VirtualFace, childPanelsOf, panelOfVf,
  camNav, engineLoad, engineIdleNotify, entryGate, kickFrames, onSceneRest, sceneAtRest, sceneCaches, sceneRestCheck, shapeById, uiGate, useAppStore, vfOfPanel,
} from './store';
import {
  type AxisLetter, type ExtrudeStep, type RotateTransformStep, type TransformStep, applyExtrudeSteps, mapAxisToVfLocal, applyTransformSteps, getUnifiedSteps, matchReferenceFace, resolveReferenceFacePlane, stepRefTargets,
  applySketchFeatures, liveSketchFeatures, postExtrudeStepsOf, sketchFeaturesKey, sketchVarsOf, maxAxis, shapeMaxTolerance,
} from './Geometry';
import {
  type RotOp, applyRailExt, applyQuickBand, applyQuickEdges, applyRegionClip, applySplitSpans, seedIntoBand, clipRegionToRailStrip, railLandingOnBody, computeFaceComponentContour, computeFreeRegionLocal, convexHull2D,
  footprintGeometry, panelBehindStackPlane, largestFaceNormal, panelHasRotation, panelInnerBigFace, panelIsTiltedSlab, toUV,
} from './Geometry';
import {
  type BrepTriInfo, type CoplanarFaceGroup, type FaceData, type Vec3, initReplicad, isShapedBody, matchCurvedFaceGroup, closestPointOnFaces, slabFrameOf, slabCrosses, SLAB_REACH, overlapVolumeByCut, surfaceKeyOf,
  angleToTouchPlane, assertBounds, axisDirToVec, axisIndexOf, boundsOverlapBox, convertReplicadToThreeGeometry,
  createPanelFromVirtualFace, createReplicadBox, createReplicadBoxAt, cutWithTools, deepCopyShape, dot3, errMsg, findFaceByDescriptor, genId,
  fromPlaneUV, getFacePlaneAxes, getFacesAndGroups, getShapeMatrix, halfSpaceSlab, isFlatNormal, localBboxOf, normDeg, panelThickness,
  pointFromFracBox, projRange, resolveVfFracPoint, rotateAboutAxis, round1, round3, spanAlong, toVector3, uniqueMeshPoints, uniquePoints, vec3,
  vfRawMinAlong, worldBboxOf, keepMainSolid, setSketchPockets, solidsOf, shadowPieces, outlineGeometry, setSketchFrameGeometry, solidFingerprint, SolidMemo,
} from './Geometry';
import { type P2, isClosedShape, primsOf, tessellate } from './Draft';
import { isInteriorPanel, isInteriorVf, makeInsideMeshTest, memberThicknessesOf, mergeRegionBoxes, recalculateInteriorVfs, syncPanelGroups } from './PanelGroupService';
import { type CurvedChain, type DoorRun, curvedChainAt, doorRunAt, doorRunOf, edgeGapsOf, isDoorPanel, isDoorVf, recalculateDoorVfs, runBand, runDistance, runNearest, runOffset, runTo3, syncDoorGroups } from './DoorService';
import { backGrooveCuttersFor, backTiltedGroovesFor, backNailStampFor, backStackAt, isBackPanel, isBackVf, recalculateBackVfs, syncBackGroups } from './BackService';
import { isPlinthVf, plinthBoxOf, plinthHoleCuttersFor, plinthLegBoxes, plinthSetsOf } from './PlinthService';
import { drawerHoleCuttersFor, drawerThinCuttersFor, syncDrawerUnits } from './DrawerService';
import { handleHoleCuttersFor, hingeHoleCuttersFor, liftHoleCuttersFor } from './HingeService';
import { itemCutSig, itemHoleCuttersFor, itemSolidCutsFor } from './ItemService';
import { hangerBoxCuttersFor, hangerBoxSig, hangerHoleCuttersFor } from './HangerService';
import { type HoleCutter, holeCutterBox, panelHoleRecord } from './AccessoryService';
import { type ConnSolidCut, type ConnUnitCut, connectorCutSig, connectorCutsFor, holeSpec, panelNameOf, unitSpec } from './ConnectorService';
import {
  type CutBox, type CutReply, type OccShape, type ToolSpec, type UnitCache, cutBySpecs, cutInWorker, cutMeshBySpecs, cutWorkerReady, geometryFromMeshData, meshCutReady, meshRelation, shapeFromBytes, shapeToBytes, startCutWorker,
} from './CutWorker';

// Kapak / arkalık levhaları köşe birleşimine girmez, gövdeyle kesilmez, damgalamaz — istisna: arkalığın iç parçası çakma kenarındaki
// ve sırada sonra gelen gövde panelini basar (backNailStampFor).
const isSheetPanel = (p: any): boolean => isDoorPanel(p) || isBackPanel(p);
const isSheetVf = (vf: any): boolean => isDoorVf(vf) || isBackVf(vf) || isPlinthVf(vf);

// PANEL MOTORU: (A) rebuildPanelsForParent — paneller her rebuild'de spec'ten (VF + adımlar) sıfırdan; (B) VF bölge yeniden hesabı.
// Basan / basılan = virtualFaces sırası. Hat: VF çokgeni → adımlar → dönmüş: büyüt & sığdır → extrude → basan kesimi → ref-dönüş pahı.

type UpdateShape = (id: string, u: Partial<Shape>) => void;
export type RefContact = 'arm' | 'rest';

const vfNormal = (vf: VirtualFace) => new THREE.Vector3(...(vf.normal as Vec3)).normalize();

function resolvePivot(step: any, vf: VirtualFace): THREE.Vector3 {
  if (step.pivotVfFrac && vf) return resolveVfFracPoint(step.pivotVfFrac as Vec3, vf);
  return new THREE.Vector3(...(step.pivot || [0, 0, 0]));
}

/** DYN taşıma, yüz açıklığı oranında ölçeklenir; FIXED asla ölçeklenmez (mm sabit). */
function resolveScaledMoveValue(step: any, vf: VirtualFace): number {
  const original = step.value as number;
  if (step.isFixed) return original;
  const span0 = step.anchor?.faceSpanAlongAxis;
  if (!span0 || span0 < 1 || !vf?.vertices || vf.vertices.length < 3) return original;
  const currentSpan = spanAlong(vf.vertices, axisIndexOf(step.axis));
  if (currentSpan < 1) return original;
  const ratio = currentSpan / span0;
  return Math.abs(ratio - 1) < 0.001 ? original : original * ratio;
}

function resolveReferenceFacePolygon(
  targetId: string, faceGroupIndex: number, normalWorld?: Vec3, pointWorld?: Vec3
): { normal: THREE.Vector3; center: THREE.Vector3; vertices: THREE.Vector3[] } | null {
  const m = matchReferenceFace(shapeById(targetId), faceGroupIndex, normalWorld, pointWorld);
  if (!m) return null;
  const world = m.group.faceIndices.flatMap(fi => m.faces[fi]?.vertices.map(v => v.clone().applyMatrix4(m.matrix)) ?? []);
  return {
    normal: m.group.normal.clone().normalize().transformDirection(m.matrix).normalize(),
    center: m.group.center.clone().applyMatrix4(m.matrix),
    vertices: uniquePoints(world),
  };
}

function pointInFacePolygon(pt: THREE.Vector3, normal: THREE.Vector3, verts: THREE.Vector3[], tol = 0.5): boolean {
  const { u, v } = getFacePlaneAxes(normal);
  const hull = convexHull2D(verts.map(q => toUV(q, u, v)));
  if (hull.length < 3) return false;
  const p = toUV(pt, u, v);
  let sign = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const d = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
    if (Math.abs(d) <= tol) continue;
    const sg = d > 0 ? 1 : -1;
    if (sign === 0) sign = sg; else if (sg !== sign) return false;
  }
  return true;
}

// YÜZE OTURMA: dönen panel yüzeyinin ref çokgen köşesine değdiği açı; PİVOTA EN YAKIN köşe (eşitlikte en küçük |θ|).
function angleToRestOnPolygon(
  pivot: THREE.Vector3, axis: THREE.Vector3, n1: THREE.Vector3, k: number, verts: THREE.Vector3[], sign: number
): { deg: number; vertex: THREE.Vector3 } | null {
  const u = axis.clone().normalize();
  const nPar = u.clone().multiplyScalar(u.dot(n1));
  const nPerp = n1.clone().sub(nPar);
  if (nPerp.length() < 1e-6) return null;
  const w = new THREE.Vector3().crossVectors(u, nPerp);
  let best: { deg: number; vertex: THREE.Vector3; dist: number } | null = null;
  for (const V of verts) {
    const r = V.clone().sub(pivot);
    const A = nPerp.dot(r), B = w.dot(r), c = k - nPar.dot(r);
    const R = Math.hypot(A, B);
    if (R < 1e-9 || Math.abs(c) > R) continue;
    const phi = Math.atan2(B, A), delta = Math.acos(Math.max(-1, Math.min(1, c / R)));
    let vBest: number | null = null;
    for (const rad of [phi - delta, phi + delta]) {
      const d = normDeg(rad);
      if (Math.abs(d) < 1e-6) continue;
      if (sign !== 0 && Math.sign(d) !== sign) continue;
      if (vBest === null || Math.abs(d) < Math.abs(vBest)) vBest = d;
    }
    if (vBest === null) continue;
    const dist = r.length();
    if (!best || dist < best.dist - 0.5 || (Math.abs(dist - best.dist) <= 0.5 && Math.abs(vBest) < Math.abs(best.deg))) {
      best = { deg: vBest, vertex: V, dist };
    }
  }
  return best ? { deg: best.deg, vertex: best.vertex } : null;
}

// REF dönüş açısı: nişan ref yüz ÇOKGENİNE değiyorsa 'arm'; değilse büyük yüzey çokgen köşesine OTURUR ('rest'). Hata → donmuş açı.
function resolveRefRotateDeg(
  st: any, vf: VirtualFace, pivot: THREE.Vector3, axisWorld: THREE.Vector3, frame: THREE.Quaternion
): { deg: number; contact?: RefContact } {
  const frozen = typeof st.resolvedValue === 'number' ? st.resolvedValue : (st.value || 0);
  try {
    const armPoint = st.refArmVfFrac
      ? resolveVfFracPoint(st.refArmVfFrac as Vec3, vf)
      : (st.refArmVertex ? new THREE.Vector3(...(st.refArmVertex as Vec3)) : null);
    const target = shapeById(st.refTargetPanelId);
    if (!armPoint || !st.refTargetFaceNormal || !target) return { deg: frozen };
    const faceGi = st.refTargetFaceGroupIndex ?? -1;
    const plane = resolveReferenceFacePlane(st.refTargetPanelId, faceGi, useAppStore.getState().shapes, st.refTargetFaceNormal, st.refTargetFacePoint);
    if (!plane) return { deg: frozen };
    const planePointWorld = plane.center.clone().add(toVector3(target.position));
    const armWorld = armPoint.clone().sub(pivot).applyQuaternion(frame).add(pivot);
    const sol = angleToTouchPlane(pivot, armWorld, axisWorld, plane.normal, planePointWorld, frozen);
    if (!sol) return { deg: frozen };

    // (a) Nişan ref çokgeninde → 'arm'; çokgen yoksa düzlem açısı (ulaşılamıyorsa en yakın yaklaşma).
    const poly = resolveReferenceFacePolygon(st.refTargetPanelId, faceGi, st.refTargetFaceNormal, st.refTargetFacePoint);
    const armAt = rotateAboutAxis(armWorld, pivot, axisWorld, sol.deg);
    const armInside = !!poly && sol.touched && pointInFacePolygon(armAt, poly.normal, poly.vertices, 0.5);
    if (armInside || !poly) return { deg: round3(sol.deg), contact: 'arm' };

    // (b) Dış ya da iç (−kalınlık) yüzeyden (a) açısında ref normaline ZIT bakan seçilir; ofset pivotun VF konumuyla düzeltilir.
    const n0 = vfNormal(vf);
    const n1 = n0.clone().applyQuaternion(frame).normalize();
    const nOff = vf.vertices.length ? dot3(vf.vertices[0], n0) : 0;
    const dP = n0.dot(pivot) - nOff;
    const thick = panelThickness(panelOfVf(vf.id));
    const mOuterAtA = rotateAboutAxis(n1.clone().add(pivot), pivot, axisWorld, sol.deg).sub(pivot).normalize();
    const useInner = mOuterAtA.dot(poly.normal) > 0;
    const k = (useInner ? -thick : 0) - dP;
    const sign = Math.sign(sol.deg) || (frozen ? Math.sign(frozen) : 0);
    const rest = angleToRestOnPolygon(pivot, axisWorld, n1, k, poly.vertices, sign);
    // Oturma çözülemezse düzlem açısı.
    return rest ? { deg: round3(rest.deg), contact: 'rest' } : { deg: round3(sol.deg) };
  } catch { return { deg: frozen }; }
}

export type StepOp =
  | { kind: 'translate'; d: THREE.Vector3 }
  | { kind: 'refTranslate'; targetPanelId: string; sourceFrac?: Vec3; targetFrac?: Vec3; fallback: THREE.Vector3; stepId?: string; sourcePoint?: Vec3 }
  | { kind: 'rotate'; deg: number; pivot: THREE.Vector3; axis: THREE.Vector3 };

/** BÖLÜNMÜŞ PANELİN PARÇASI: adımlar (oranlı taşıma, VF'ye oranlı pivot, sabit konum) parçanın kırpılmış çokgenine değil BÖLÜNMEMİŞ bölgeye göre
 *  çözülür — bölünmeden önce verilen taşıma / dönüş iki parçada da aynı kalır. */
const stepVfOf = (vf: VirtualFace): VirtualFace => (vf?.split && vf.splitRegen && vf.splitRegen.whole.length >= 3 ? { ...vf, vertices: vf.splitRegen.whole } : vf);
/** Aynı panelden bölünmüş iki parça mı (birbirini damgalamaz / kesmez; uç uca değerler). */
const splitTwins = (a: VirtualFace | undefined | null, b: VirtualFace | undefined | null): boolean => !!a?.split && !!b?.split && a.id !== b.id && a.shapeId === b.shapeId && a.split.root === b.split.root;
// move o ANKİ dönüş çerçevesinde ilerler; REF taşıma katı mevcutken çözülsün diye 'refTranslate' döner.
export function composeSteps(steps: TransformStep[], vf: VirtualFace): {
  quat: THREE.Quaternion;
  ops: StepOp[];
  resolvedRotations: Array<{ id: string; value: number; contact?: RefContact; targetId?: string }>;
} {
  const ops: StepOp[] = [];
  const resolvedRotations: Array<{ id: string; value: number; contact?: RefContact; targetId?: string }> = [];
  const frame = new THREE.Quaternion();
  vf = stepVfOf(vf);
  for (const s of steps) {
    const st: any = s;
    if (s.type === 'move') {
      const hasFrozen = !!(st._refAxisVec && st._refDist);
      const frozenD = () => toVector3(st._refAxisVec).multiplyScalar(st._refDist);
      if (st.refTargetPanelId && (st.refSourceFrac || st.refTargetFrac || hasFrozen)) {
        ops.push({ kind: 'refTranslate', targetPanelId: st.refTargetPanelId, sourceFrac: st.refSourceFrac, targetFrac: st.refTargetFrac,
          fallback: hasFrozen ? frozenD() : new THREE.Vector3(0, 0, 0), stepId: st.id, sourcePoint: st.refSourcePoint });
      } else if (hasFrozen) {
        ops.push({ kind: 'translate', d: frozenD() });
      } else {
        const base = axisDirToVec(st.axis);
        const value = resolveScaledMoveValue(st, vf);
        const d = base.clone().applyQuaternion(frame).multiplyScalar(value);
        // FIXED MUTLAK KONUM: yalnız dönüşsüz çerçevede yüz kayması telafi edilir.
        if (st.isFixed && typeof st.fixedRef === 'number' && Math.abs(frame.w) > 0.999999) {
          const cur = vfRawMinAlong(vf, st.axis);
          const shift = cur !== null ? st.fixedRef - cur : 0;
          if (Math.abs(shift) > 0.01) d.addScaledVector(new THREE.Vector3(Math.abs(base.x), Math.abs(base.y), Math.abs(base.z)), shift);
        }
        ops.push({ kind: 'translate', d });
      }
    } else if (s.type === 'rotate') {
      const axis = st.axisVec ? new THREE.Vector3(...st.axisVec).normalize() : axisDirToVec(st.axis + '+');
      const worldAxis = axis.clone().applyQuaternion(frame).normalize();
      const pivot = resolvePivot(st, vf);
      let deg = st.value;
      if (st.refTargetPanelId) {
        const r = resolveRefRotateDeg(st, vf, pivot, worldAxis, frame);
        deg = r.deg;
        resolvedRotations.push({ id: st.id, value: deg, contact: r.contact, targetId: st.refTargetPanelId });
      }
      ops.push({ kind: 'rotate', deg, pivot, axis: worldAxis });
      frame.premultiply(new THREE.Quaternion().setFromAxisAngle(worldAxis, (deg * Math.PI) / 180));
    }
  }
  return { quat: frame, ops, resolvedRotations };
}

/** Panelin döndürme adımlarının bileşik dönüşü — çizim adımının yüz yönleri bu dönüş GERİ ALINARAK saklanır (Geometry.sketchFrameOf q). */
export function panelStepRotation(panel: Shape, vfs: VirtualFace[] = useAppStore.getState().virtualFaces): THREE.Quaternion {
  const vf = vfOfPanel(panel, vfs);
  if (!vf) return new THREE.Quaternion();
  try { return composeSteps(getUnifiedSteps(panel), vf).quat.clone(); } catch { return new THREE.Quaternion(); }
}

export function resolveRefTranslateDelta(op: any, rpWorldBox: THREE.Box3): THREE.Vector3 {
  if (!op.sourceFrac || !op.targetFrac) return op.fallback.clone();
  const target = shapeById(op.targetPanelId);
  const tgtBox = target?.geometry ? worldBboxOf(target, target.geometry) : null;
  if (!tgtBox) return op.fallback.clone();   // hedef geometri yok → donmuş delta
  return pointFromFracBox(tgtBox, op.targetFrac).sub(pointFromFracBox(rpWorldBox, op.sourceFrac));
}

// İÇ KÖŞE: dik iki adımsız panelin köşesindeki t1×t2 boşluğu, SIRADA ÖNCE olan sonrakinin kalınlığı kadar uzayıp kapatır.
const CORNER_TOL = 1.0;

const hasExtrudeSteps = (p: any) => Array.isArray(p?.parameters?.extrudeSteps) && p.parameters.extrudeSteps.length > 0;
const hasMoveSteps = (p: any) => Array.isArray(p?.parameters?.transformSteps) && p.parameters.transformSteps.some((st: any) => st?.type === 'move');
const hasAnySteps = (p: any) => (Array.isArray(p?.parameters?.transformSteps) && p.parameters.transformSteps.length > 0) || hasExtrudeSteps(p);

const vRange = (verts: Vec3[], dir: THREE.Vector3) => projRange(verts.map(toVector3), dir);

function concaveCornerJoin(vfP: VirtualFace, vfQ: VirtualFace, tQ: number): { nQ: THREE.Vector3; dQ: number; tQ: number } | null {
  if (!vfP?.vertices || vfP.vertices.length < 3 || !vfQ?.vertices || vfQ.vertices.length < 3) return null;
  const nP = vfNormal(vfP), nQ = vfNormal(vfQ);
  if (Math.abs(nP.dot(nQ)) > 0.02) return null;
  const pP = vRange(vfP.vertices, nP), pQ = vRange(vfQ.vertices, nQ);
  if (pP.max - pP.min > CORNER_TOL || pQ.max - pQ.min > CORNER_TOL) return null;
  const dP = (pP.min + pP.max) / 2, dQ = (pQ.min + pQ.max) / 2;
  if (Math.abs(vRange(vfP.vertices, nQ).min - dQ) > CORNER_TOL) return null;   // P, Q düzleminde başlamıyor
  if (Math.abs(vRange(vfQ.vertices, nP).min - dP) > CORNER_TOL) return null;   // Q, P düzleminde başlamıyor
  const e = new THREE.Vector3().crossVectors(nP, nQ).normalize();
  const pEdge = vfP.vertices.filter(c => Math.abs(dot3(c, nQ) - dQ) <= CORNER_TOL);
  const qEdge = vfQ.vertices.filter(c => Math.abs(dot3(c, nP) - dP) <= CORNER_TOL);
  if (pEdge.length < 2 || qEdge.length < 2) return null;
  const pe = vRange(pEdge, e), qe = vRange(qEdge, e);
  if (pe.max - pe.min < 1) return null;
  if (qe.min > pe.min + 2 || qe.max < pe.max - 2) return null;
  return { nQ, dQ, tQ };
}

function cornerJoinedVertices(panel: Shape, vf: VirtualFace, vfs: VirtualFace[], siblings: Shape[], orderOf: (s: Shape) => number): Vec3[] {
  let verts = vf.vertices.map(c => [c[0], c[1], c[2]] as Vec3);
  // İç panel (raf/dikme) ve kapak/arkalık köşe birleşimine girmez.
  if (hasAnySteps(panel) || isInteriorPanel(panel) || isSheetPanel(panel) || vf.curved) return verts;
  const myOrder = orderOf(panel);
  for (const q of siblings) {
    if (q.id === panel.id || orderOf(q) <= myOrder || hasAnySteps(q) || isInteriorPanel(q) || isSheetPanel(q)) continue;
    const vfQ = vfOfPanel(q, vfs);
    if (!vfQ || vfQ.curved) continue;
    const j = concaveCornerJoin(vf, vfQ, panelThickness(q));
    if (!j) continue;
    verts = verts.map(c => (Math.abs(dot3(c, j.nQ) - j.dQ) > CORNER_TOL ? c
      : [c[0] - j.nQ.x * j.tQ, c[1] - j.nQ.y * j.tQ, c[2] - j.nQ.z * j.tQ] as Vec3));
  }
  return verts;
}

// Geometrik iç içe geçme koruması: son katı sırada önce üretilen kardeşlerle gerçekten çakışıyorsa (> 1 mm³) çıkarılır.
// Yalnız düz, adımsız gövde / iç panellerde; kesim paneli yok ederse özgün katı kalır.
const _overlapBox = (shape: any): { min: number[]; max: number[] } | null => {
  try { const b = shape.boundingBox.bounds; return { min: [b[0][0], b[0][1], b[0][2]], max: [b[1][0], b[1][1], b[1][2]] }; } catch { return null; }
};
// Sağlam boolean: OCC eş-yüzeyli çiftte Cut / Common'u sessizce boş çevirebiliyor (hata yok, katı aynen). Biçimlenmiş gövdede sıra
// yalnız katı kesimine dayandığından bu iç içe / dışarı taşan panel demek → sonuç mesh'ten sınanır, bulanık Cut ve Common ile yeniden denenir.
const _insideTests = new WeakMap<THREE.BufferGeometry, (p: Vec3) => boolean>();
const insideTestOf = (geo: THREE.BufferGeometry) => {
  let t = _insideTests.get(geo);
  if (!t) { t = makeInsideMeshTest(geo); _insideTests.set(geo, t); }
  return t;
};
/** Katının İÇ örnekleri: her üçgenin merkezinden `depth` mm içeride (yüzeyde paylaşılan / faset payındaki nokta örnek olmaz). */
function interiorProbes(geo: THREE.BufferGeometry, depth = 1): Vec3[] {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute, idx = geo.getIndex();
  const n = idx ? idx.count : pos.count, self = insideTestOf(geo), out: Vec3[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nn = new THREE.Vector3(), cen = new THREE.Vector3();
  for (let t = 0; t + 2 < n; t += 3) {
    a.fromBufferAttribute(pos, idx ? idx.getX(t) : t); b.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1); c.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2);
    nn.crossVectors(b.clone().sub(a), c.clone().sub(a));
    const area2 = nn.length();
    if (area2 < 8) continue;
    nn.divideScalar(area2); cen.copy(a).add(b).add(c).divideScalar(3);
    for (const sgn of [-1, 1]) {
      const q: Vec3 = [cen.x + nn.x * depth * sgn, cen.y + nn.y * depth * sgn, cen.z + nn.z * depth * sgn];
      if (self(q)) { out.push(q); break; }
    }
  }
  return out;
}
/** `a` katısının iç örneklerinden kaçı `bGeo` katısının içinde (mesh; boolean'sız). */
function probesInside(aGeo: THREE.BufferGeometry, bGeo: THREE.BufferGeometry): { inside: number; total: number } {
  const bb = localBboxOf(bGeo), test = insideTestOf(bGeo), probes = interiorProbes(aGeo);
  let inside = 0;
  if (bb) for (const q of probes) if (q[0] > bb.min.x && q[0] < bb.max.x && q[1] > bb.min.y && q[1] < bb.max.y && q[2] > bb.min.z && q[2] < bb.max.z && test(q)) inside++;
  return { inside, total: probes.length };
}
const volOf = (measureVolume: (s: any) => number, x: any): number => { try { return measureVolume(x); } catch { return NaN; } };
/** Katının "kiri": en büyük köşe / kenar / yüz toleransı (mm); sıfır alanlı (dejenere) yüzü varsa 1000 eklenir. ≤ CLEAN_TOL → temiz. */
const CLEAN_TOL = 0.05;
function shapeDirt(x: any, measureArea: (f: any) => number): number {
  const tol = shapeMaxTolerance(x);
  let degenerate = false;
  try { for (const f of x.faces as any[]) if (!(measureArea(f) > 0.01)) { degenerate = true; break; } } catch { degenerate = true; }
  return tol + (degenerate ? 1000 : 0);
}
/** out − tool, doğrulamalı: hacim azaldıysa kabul; azalmadıysa ve katılar mesh'ten örtüşüyorsa bulanık Cut (1e-3, 1e-2) ve
 *  out − (out ∩ tool) denenir. */
/* KESİM DEPOLARI — üretim her rebuild'de (iki geçişte) aynı panelleri aynı kardeşlerle / aynı gövdeyle yeniden kesiyordu. Girdi katıların
   parmak izi aynıysa (Geometry.solidFingerprint) sonuç depodan gelir; depodaki katıya boolean dokunmaz (derin kopya verilir).
   İz, uzun ömürlü katı nesnesi (kardeş panelin / gövdenin katısı) başına bir kez hesaplanır. */
const _fpOf = new WeakMap<object, string | null>();
function fpOf(shape: unknown): string | null {
  if (!shape || typeof shape !== 'object') return null;
  let f = _fpOf.get(shape);
  if (f === undefined) { f = solidFingerprint(shape); _fpOf.set(shape, f); }
  return f;
}
const pairKey = (a: unknown, b: unknown): string | null => { const x = fpOf(a); if (x === null) return null; const y = fpOf(b); return y === null ? null : `${x}#${y}`; };
const _cutMemo = new SolidMemo<{ rp: Shape3D; removed: number } | 'same'>(128);
async function robustCut(out: Shape3D, tool: Shape3D, toolGeo: THREE.BufferGeometry | null, label: string): Promise<{ rp: Shape3D; removed: number }> {
  const key = pairKey(out, tool), hit = _cutMemo.get(key);
  if (hit) return hit === 'same' ? { rp: out, removed: 0 } : { rp: deepCopyShape(hit.rp), removed: hit.removed };
  const r = await robustCutRaw(out, tool, toolGeo, label);
  _cutMemo.set(key, r.rp === out ? 'same' : { rp: deepCopyShape(r.rp), removed: r.removed });
  return r;
}
async function robustCutRaw(out: any, tool: any, toolGeo: THREE.BufferGeometry | null, label: string): Promise<{ rp: any; removed: number }> {
  const { measureVolume } = await import('replicad');
  const v0 = volOf(measureVolume, out);
  // Kabul: hacim azalmış VE sonuç `out`un kutusunu aşmıyor (bozuk girdide Cut, aracın yüzlerini sonuca çöp olarak katabiliyor).
  // Pay 10 mm: OCC kutusu eğri yüzde sıkı değildir (kesilmiş silindirde ~1 mm taşar); çöp sonuç aracın tüm kutusu kadar taşar.
  const b0 = _overlapBox(out);
  const spills = (b: ReturnType<typeof _overlapBox>) => !!b0 && !!b && [0, 1, 2].some(k => b.min[k] < b0.min[k] - 10 || b.max[k] > b0.max[k] + 10);
  const accept = (x: any): number => {
    try { assertBounds(x); } catch { return NaN; }
    let b = _overlapBox(x);
    // AĞSIZ katının OCC kutusu, B-spline / ötelenmiş yüzeyde küçük bir yamanın değil YÜZEYİN TAMAMININ kutusudur: eğimli arkaya dayanan bombe
    // panelin uç yüzü böyledir → ondan kesilen dikmenin kutusu bombenin boyuna şişiyor, doğru kesim "çöp" sayılıp atılıyor, dikme bombenin
    // içinde kalıyordu. Taşma görünürse katı ağlanır (birkaç ms) ve kutu ağdan yeniden okunur; gerçek çöp ağda da taşar.
    if (spills(b)) { try { x.mesh({ tolerance: 0.5, angularTolerance: 30 }); b = _overlapBox(x); } catch { /* ağlanamadı → ilk kutu geçerli */ } }
    if (spills(b)) return NaN;
    const v = volOf(measureVolume, x);
    return v > 1 && v < v0 - 1 ? v : NaN;
  };
  // Her deneme derin kopyalarla (başarısız boolean girdilerin toleransını kirletir; saklanan kardeş katısı da bozulmasın).
  const O = () => deepCopyShape(out), T = () => deepCopyShape(tool);
  let cut: any = null, v = NaN;
  try { cut = O().cut(T()); v = accept(cut); } catch { cut = null; }
  if (Number.isFinite(v)) return { rp: cut, removed: v0 - v };
  // Değişmedi: gerçekten örtüşmüyorsa yapılacak iş yok.
  let overlap = false;
  try { const og = convertReplicadToThreeGeometry(out); overlap = probesInside(og, toolGeo ?? convertReplicadToThreeGeometry(tool)).inside >= 2; og.dispose(); } catch { overlap = false; }
  if (!overlap) return { rp: out, removed: 0 };
  for (const fuzzy of [1e-3, 1e-2]) {
    try { cut = await cutWithTools(O(), [T()], false, fuzzy); v = accept(cut); } catch { v = NaN; }
    if (Number.isFinite(v)) return { rp: cut, removed: v0 - v };
  }
  try { const o = O(), common = o.clone().intersect(T()); assertBounds(common); cut = o.clone().cut(common); v = accept(cut); } catch { v = NaN; }
  if (Number.isFinite(v)) return { rp: cut, removed: v0 - v };
  // Ters yönden: örtüşme ARACIN tarafından kurulur (tool − (tool − out)). Gövde kesişimi `out`ta sıfır alanlı yüz bırakmışsa (kenarı
  // gövdenin eğri yüzeyine değen panel) out − tool ve out ∩ tool sessizce boş kalır; aynı örtüşme aracın tarafından doğru çıkar.
  try { const t = T(), ov = t.clone().cut(t.clone().cut(O())); assertBounds(ov); cut = O().cut(ov); v = accept(cut); } catch { v = NaN; }
  if (Number.isFinite(v)) return { rp: cut, removed: v0 - v };
  console.warn('[YAGO][MOTOR] kesim kurulamadı (paneller iç içe kalabilir):', label);
  return { rp: out, removed: 0 };
}
const _curvedCutCache = new Map<string, any>();
/** Katıda sıfır alanlı (yozlaşmış) yüz var mı — eş-düzlemli yüzlerin mikron farkla kesilmesinden kalan yaprağın izi. */
function hasSliverFace(x: Shape3D, measureArea: (f: Face) => number): boolean {
  try { return x.faces.some(f => { try { return !(measureArea(f) > 1e-3); } catch { return false; } }); } catch { return false; }
}
const _bodyClipCache = new WeakMap<THREE.BufferGeometry, Map<string, any>>();

/* TAŞINMIŞ DÜZ PANEL, BİÇİMLİ GÖVDE — yeni yerinde eğri / eğik sınıra yeniden oturma.
   Panelin bölgesi (VF çokgeni) yerleştiği hizadan gelir; eğri panel bölge damgalamaz, yayın açıldığı yöne taşınan panel yayın gerisinde
   kalıyordu (düz kardeşte sorun yok: bölge kardeş damgalarıyla gerçek yerinde çözülür). YUMUŞAK kenar = eğri / eğik gövde yüzüne ya da
   onun paneline dayanan kenar; çokgen o kenarlardan gövde kutusuna kadar uzatılır, taşınır ve uzantı gerçek sınırlarla kesilir. */
/** Çokgenin yumuşak kenarlarından uzatılmışı; yumuşak kenar yoksa null. Düzlem: köşeler (dış yüz), levha −normal yönünde `t` kalınlığında. */
function softGrownVerts(parent: Shape, normal: Vec3, verts: Vec3[], t: number): Vec3[] | null {
  const geo = parent.geometry, bb = geo ? localBboxOf(geo) : null;
  if (!geo || !bb || verts.length < 3) return null;
  const n = new THREE.Vector3(...normal).normalize();
  const { u, v } = getFacePlaneAxes(n);
  const d0 = n.dot(new THREE.Vector3(...verts[0]));
  const P = verts.map(q => { const p = new THREE.Vector3(...q); return { x: p.dot(u), y: p.dot(v) }; });
  let area = 0;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; area += a.x * b.y - b.x * a.y; }
  if (Math.abs(area) < 1) return null;
  const ccw = area > 0, to3 = (x: number, y: number, off = 0) => new THREE.Vector3().addScaledVector(u, x).addScaledVector(v, y).addScaledVector(n, d0 + off);
  const { faces, groups } = getFacesAndGroups(geo);
  const inBody = insideTestOf(geo), tri = new THREE.Triangle(), cp = new THREE.Vector3();
  const distTo = (g: CoplanarFaceGroup, p: THREE.Vector3): number => {
    let best = Infinity;
    for (const fi of g.faceIndices) { const vs = faces[fi]?.vertices; if (!vs || vs.length < 3) continue; tri.set(vs[0], vs[1], vs[2]); tri.closestPointToPoint(p, cp); const d = cp.distanceTo(p); if (d < best) best = d; }
    return best;
  };
  // Panel düzlemine paralel olmayan gövde yüzleri: eksen duvarı (sert) / eğri ya da eğik yüz (yumuşak).
  const side = groups.filter(g => g.isCurved || Math.abs(g.normal.clone().normalize().dot(n)) < 0.999);
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z));
  const grow: number[] = [], out2: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (len < 0.5) { grow.push(0); out2.push({ x: 0, y: 0 }); continue; }
    const ox = (ccw ? dy : -dy) / len, oy = (ccw ? -dx : dx) / len;
    out2.push({ x: ox, y: oy });
    const mid = to3((a.x + b.x) / 2, (a.y + b.y) / 2, -t / 2), o3 = new THREE.Vector3().addScaledVector(u, ox).addScaledVector(v, oy);
    const wall = side.some(g => !g.isCurved && isFlatNormal(g.normal.clone().normalize()) && g.normal.clone().normalize().dot(o3) > 0.99 && distTo(g, mid) < 2);
    let soft = false;
    if (!wall) {
      const probe = mid.clone().addScaledVector(o3, 1.5);
      soft = !inBody([probe.x, probe.y, probe.z])
        || side.some(g => (g.isCurved || !isFlatNormal(g.normal.clone().normalize())) && distTo(g, mid) <= t + 6);
    }
    grow.push(soft ? Math.max(0, ...corners.map(c => c.clone().sub(mid).dot(o3))) + 5 : 0);
  }
  if (!grow.some(g => g > 0)) return null;
  // Her kenar kendi doğrusunda dışa ötelenir; köşe = komşu iki doğrunun kesişimi (sert kenar kendi doğrusunda uzar).
  const res: Vec3[] = [];
  for (let k = 0; k < P.length; k++) {
    const i0 = (k - 1 + P.length) % P.length, a0 = P[i0], a1 = P[k], b1 = P[(k + 1) % P.length];
    const p0 = { x: a0.x + out2[i0].x * grow[i0], y: a0.y + out2[i0].y * grow[i0] }, d0v = { x: a1.x - a0.x, y: a1.y - a0.y };
    const p1 = { x: a1.x + out2[k].x * grow[k], y: a1.y + out2[k].y * grow[k] }, d1v = { x: b1.x - a1.x, y: b1.y - a1.y };
    const den = d0v.x * d1v.y - d0v.y * d1v.x;
    let x: number, y: number;
    if (Math.abs(den) < 1e-6 * (Math.hypot(d0v.x, d0v.y) * Math.hypot(d1v.x, d1v.y) || 1)) { const g = Math.max(grow[i0], grow[k]); x = a1.x + out2[k].x * g; y = a1.y + out2[k].y * g; }
    else { const s0 = ((p1.x - p0.x) * d1v.y - (p1.y - p0.y) * d1v.x) / den; x = p0.x + d0v.x * s0; y = p0.y + d0v.y * s0; }
    const q = to3(x, y);
    res.push([q.x, q.y, q.z]);
  }
  return res;
}
/* ÇİZİM CEBİ — "YÜZEYİN ŞEKLİNİ AL" açık panel, sırada ÖNCE gelen kardeşin çizimle (Drawing › Cut / Shape) açılan boşluğundan GEÇER ve
   gidebildiği yere kadar uzar.
   Damga sözleşmesi değişmez: bölge çözümü kardeşi çizim ÖNCESİ iziyle görür (kapalıyken panel kardeşin eski kenarında düz kalır). Açıkken
   uzantı katı düzeyinde eklenir:
   · CEP = kardeşin çizimle yitirdiği hacim (çizim öncesi katı − biçim katısı; kanal / delik katılmaz), kardeş döndürülmüş / taşınmışsa
     onunla birlikte.
   · GÖLGE = cebin, kardeşin bağlı olduğu gövde yüzünün normali boyunca panelden UZAĞA süpürülmüşü: panel boşluktan geçtikten sonra aynı
     doğrultuda sürer (kardeş döndürülünce boşluk kardeşin kalınlığıyla sınırlı kalmaz — panel gövdeye / öteki panele kadar gider).
   · Gölgenin panelin KENDİ katmanında kalan kısmı; kardeşin biçim katısı, önce gelen öteki kardeşler ve gövdeyle kesilip panele kaynatılır
     → kenar kardeşin gerçek (eğik / yay) kesim yüzünü izler. Panele değmeyen parça düşer. */
interface SketchPocket { sig: string; uuid: string; rp: Shape3D; shaped: Shape3D; n: Vec3; pieces: THREE.BufferGeometry[] }
const _sketchPockets = new Map<string, SketchPocket>();
/** Kardeşi kesen araç: düz dikdörtgen levhada KUTUSU (deliklerine / kanalına tıkaç dolmasın), biçimlide katısı. */
async function plainCutterOf(c: Shape): Promise<Shape3D | null> {
  const g = outlineGeometry(c) as THREE.BufferGeometry | undefined, bb = localBboxOf(g);
  const pos = g?.getAttribute('position') as THREE.BufferAttribute | undefined;
  // Eksene hizalı kutu: 12 üçgen ve her köşe kutunun bir köşesinde (döndürülmüş levhanın kutusu levha değildir).
  let box = !!bb && !!pos && (g!.getIndex() ? g!.getIndex()!.count : pos.count) === 36;
  for (let i = 0; box && i < pos!.count; i++) for (let k = 0; k < 3; k++) {
    const x = pos!.getComponent(i, k);
    if (Math.abs(x - bb!.min.getComponent(k)) > 0.01 && Math.abs(x - bb!.max.getComponent(k)) > 0.01) { box = false; break; }
  }
  if (box) return createReplicadBoxAt(bb!.min.toArray(), bb!.max.toArray());
  return c.replicadShape ? deepCopyShape(c.replicadShape) : null;
}
/** Cebin panele göre gölgesi, parça parça (süpürme yönü: kardeşin yüz normali, panelin merkezinden cebe doğru); yön panelin kalınlık
 *  eksenindeyse (aynı yüzdeki kardeş) cebin kendisi. */
function pocketShadow(pk: SketchPocket, axis: number, center: THREE.Vector3, reach: number): { pieces: Shape3D[]; swept: boolean; /** dik cep: parçalar arka yüz prizmaları */ right: boolean } {
  const n = new THREE.Vector3(...pk.n);
  if (Math.abs(n.getComponent(axis)) > 0.5 || n.lengthSq() < 0.5) return { pieces: [pk.rp], swept: false, right: false };
  const [plo, phi] = pk.rp.boundingBox.bounds as number[][];
  const pc = new THREE.Vector3((plo[0] + phi[0]) / 2, (plo[1] + phi[1]) / 2, (plo[2] + phi[2]) / 2);
  // Panele doğru 0,05 mm bindirilir: döndürülmüş kardeşte panelin kesim düzlemi (ağdan) ile cebin tabanı (katıdan) arasında mikron düzeyinde
  // aralık kalabiliyor, kaynak iki ayrı katı veriyordu.
  const d = n.normalize().multiplyScalar(pc.sub(center).dot(n) >= 0 ? 1 : -1), LAP = 0.05;
  const src = deepCopyShape(pk.rp).translate(-d.x * LAP, -d.y * LAP, -d.z * LAP) as Shape3D;
  const pieces = shadowPieces(src, d.clone().multiplyScalar(reach));
  return { pieces, swept: true, right: pieces[0] !== src };
}
const _fillMemo = new SolidMemo<Shape3D | 'same'>(96);
/** Hacim önizlemesi: cebin gölge parçaları (kardeşin malzemesi düşülmüş), cep kaydı + yön başına. */
const _fitShadow = new WeakMap<SketchPocket, Map<string, Shape3D[]>>();
async function fillSketchPockets(rp: Shape3D, panel: Shape, parent: Shape, earlier: Shape[], axis: number, near: THREE.Vector3): Promise<Shape3D> {
  const live = earlier.filter(t => _sketchPockets.get(t.id)?.uuid === t.geometry?.uuid);
  if (!live.length) return rp;
  const { measureVolume } = await import('replicad');
  const [lo, hi] = rp.boundingBox.bounds as number[][];
  const bodyBox = localBboxOf(parent.geometry);
  if (!bodyBox) return rp;
  // Cebi panelin katmanına giren ve kutusuna değen kardeşler; yoksa iş yok.
  const targets = live.filter(t => {
    const [plo, phi] = _sketchPockets.get(t.id)!.rp.boundingBox.bounds as number[][];
    return Math.min(hi[axis], phi[axis]) - Math.max(lo[axis], plo[axis]) >= 0.5 && ![0, 1, 2].some(k => k !== axis && (plo[k] > hi[k] + 0.5 || phi[k] < lo[k] - 0.5));
  });
  if (!targets.length) return rp;
  // SONUÇ DEPOSU: panel (uzantı öncesi) + cepler + önce gelen kardeşler aynıysa uzantı da aynıdır.
  const fps = [fpOf(rp), ...targets.flatMap(t => { const pk = _sketchPockets.get(t.id)!; return [fpOf(pk.rp), fpOf(pk.shaped), pk.n.join(',')]; }), ...earlier.map(c => fpOf(c.replicadShape))];
  const key = fps.some(f => f === null) || (bodyIsShaped(parent) && !parent.geometry) ? null : `${axis}|${parent.geometry.uuid}|${near.toArray().map(x => x.toFixed(2)).join(',')}|${fps.join('|')}`;
  const hit = _fillMemo.get(key);
  if (hit) return hit === 'same' ? rp : deepCopyShape(hit);
  const bmin = bodyBox.min.toArray(), bmax = bodyBox.max.toArray(), reach = bodyBox.getSize(new THREE.Vector3()).length() + 50;
  const center = new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
  let out = rp;
  for (const t of targets) {
    const pk = _sketchPockets.get(t.id)!;
    const shadow = pocketShadow(pk, axis, center, reach);
    // Kardeşin kalan malzemesi gölgeye girebilir mi? Girmez: süpürülmemiş cep · kardeşi BOYDAN BOYA geçen dik cebin prizması (kardeşin
    // kalınlığı boyunca yalnız cep var, ötesi kardeşin dışı). Girer: kör cep (tavanı kardeş) · eğik cep ve ondan çıkan sütunlar.
    const k = maxAxis(pk.n);
    const [plo, phi] = pk.rp.boundingBox.bounds as number[][], [tlo, thi] = pk.shaped.boundingBox.bounds as number[][];
    const through = shadow.right && Math.abs(pk.n[k]) > 0.9999 && Math.abs((phi[k] - plo[k]) - (thi[k] - tlo[k])) < 0.05;
    const cutSibling = shadow.swept && !through;
    // Parçalar sırayla eklenir (eğik cepte önce cep, sonra ondan çıkan sütunlar); panele bağlanmayan parça sonda düşer.
    let grown = out, any = false;
    for (const piece of shadow.pieces) {
      try {
        const [slo, shi] = piece.boundingBox.bounds as number[][];
        const mn = [0, 1, 2].map(q => Math.max(slo[q] - 1, bmin[q])), mx = [0, 1, 2].map(q => Math.min(shi[q] + 1, bmax[q]));
        mn[axis] = lo[axis]; mx[axis] = hi[axis];
        if ([0, 1, 2].some(q => mx[q] - mn[q] < 0.5)) continue;
        // Parçanın kutusu panelin katmanına girmiyorsa kesişim de boştur (boolean'a gerek yok).
        if (shi[axis] < lo[axis] + 0.01 || slo[axis] > hi[axis] - 0.01) continue;
        await jobBreath();
        let add = piece.intersect(await createReplicadBoxAt(mn, mx)) as Shape3D;
        const alive = () => volOf(measureVolume, add) > 1;
        if (!alive()) continue;
        if (cutSibling) {
          add = (await robustCut(add, deepCopyShape(pk.shaped), outlineGeometry(t) ?? null, `${panel.id} gölge − ${t.id}`)).rp;
          if (alive() && parent.replicadShape && bodyIsShaped(parent)) { const st = { ok: true }; const x = await intersectWithBody(add, parent, false, st); if (st.ok) add = x; }
        }
        for (const c of alive() ? earlier : []) {
          if (c.id === t.id || !c.replicadShape || !c.geometry) continue;
          // Kutular her eksende 0,5 mm'den fazla örtüşmüyorsa kesişim yok (cutByEarlierOverlaps ile aynı kural).
          const ab = add.boundingBox.bounds as number[][], cb = localBboxOf(c.geometry)!;
          if ([0, 1, 2].some(q => Math.min(ab[1][q], cb.max.getComponent(q)) - Math.max(ab[0][q], cb.min.getComponent(q)) < 0.5)) continue;
          const tool = await plainCutterOf(c);
          if (tool) { await jobBreath(); add = (await robustCut(add, tool, null, `${panel.id} cep − ${c.id}`)).rp; }
          if (!alive()) break;
        }
        if (!alive()) continue;
        grown = deepCopyShape(grown).fuse(add) as Shape3D; any = true;
      } catch (err) { console.warn('[YAGO][MOTOR] çizim cebi panele eklenemedi:', panel.id, '←', t.id, errMsg(err)); }
    }
    if (!any) continue;
    try {
      grown = keepMainSolid(grown, near);
      assertBounds(grown);
      if (measureVolume(grown) > measureVolume(out) + 0.5) out = grown;
    } catch (err) { console.warn('[YAGO][MOTOR] çizim cebi panele eklenemedi:', panel.id, '←', t.id, errMsg(err)); }
  }
  _fillMemo.set(key, out === rp ? 'same' : deepCopyShape(out));
  return out;
}
const _overlapMemo = new SolidMemo<Shape3D | 'none'>(192);
/** Ağla elemede "yok" eşiği (mm³): OCC yolundaki 1 mm³ eşiğinin altında, ağın yuvarlama payının üstünde. */
const MESH_NONE = 0.2;
export async function cutByEarlierOverlaps(rp: any, panel: Shape, earlier: Shape[], /** bükülmüş komşuya oturtulmadan ÖNCEKİ (düz haldeki) ağ buraya yazılır */ meta?: { flat?: THREE.BufferGeometry }): Promise<any> {
  if (!earlier.length) return rp;
  const mine = _overlapBox(rp);
  if (!mine) return rp;
  let measureVolume: ((s: any) => number) | null = null;
  let out = rp;
  const bentFits: { bc: BendCut; id: string }[] = [];
  for (const e of earlier) {
    const es0 = (e as any).replicadShape;
    if (!es0) continue;
    // Bükülmüş panel (VF.bend): bu panel onun düz yüzüne dayanır, bükülünce oraya kadar uzar / kesilir → kutu olarak izdüşüm prizması okunur.
    const bent = isCurvedPanel(e) ? _bendCut.get(e.id) : undefined;
    const eb = _overlapBox(bent ? bent.tall : es0);
    if (!eb) continue;
    // Kutu kesişimi her eksende > 0.5 mm değilse çakışma yok (temas / kenar paylaşımı)
    if ([0, 1, 2].some(k => Math.min(mine.max[k], eb.max[k]) - Math.max(mine.min[k], eb.min[k]) < 0.5)) continue;
    const es = deepCopyShape(es0);   // saklanan kardeş katısı kesimde kirlenmesin
    try {
      if (!measureVolume) measureVolume = (await import('replicad')).measureVolume;
      const { measureShapeVolumeProperties } = await import('replicad');
      if (bent) { bentFits.push({ bc: bent, id: e.id }); continue; }   // bükülmüş komşuya oturtma en sonda (düz haldeki katı ayrı kalsın)
      if (isCurvedPanel(e)) {
        // Eğri panelle tek kesim, hacim azaldıysa kabul. Sonuç iki katının imzasıyla saklanır (elips panelde kesim ≈ 2,5 s).
        const v0 = measureVolume(out);
        // İmza: hacim + kutu + AĞIRLIK MERKEZİ (ayna simetriği katıların hacmi ve kutusu aynıdır — merkezsiz imza yanlış katıyı döndürüyordu).
        const sig = (x: any) => {
          const pr = measureShapeVolumeProperties(x), c = pr.centerOfMass;
          return `${pr.volume.toFixed(2)}|${c.map((n: number) => n.toFixed(3)).join(',')}|${(x.boundingBox.bounds as number[][]).flat().map(n => n.toFixed(2)).join(',')}`;
        };
        const key = `${sig(out)}#${sig(es)}`;
        let cut: any = null;
        const hit = _curvedCutCache.get(key);
        if (hit) { try { cut = deepCopyShape(hit); } catch { _curvedCutCache.delete(key); } }
        if (!cut) {
          cut = (await robustCut(out, es, (e as any).geometry ?? null, `${panel.id} − ${e.id}`)).rp;
          // KANATÇIK: iki katının yüzü aynı düzlemde ama mikron farkla duruyorsa (ikisi de aynı eğimli arkalığa dayanır; biri onun ağından,
          // öbürü bölge çözümünden kesilmiştir) kesim araya SIFIR KALINLIKTA bir yaprak bırakır → panelin kutusu (ölçüsü) eski boyunda kalır.
          // Sıfır alanlı yüz onun izidir; görülürse kesim toleranslı yinelenir, yapraksız ve aynı hacimli sonuç alınır.
          const { measureArea } = await import('replicad');
          if (cut !== out && hasSliverFace(cut, measureArea)) {
            try {
              const again = await cutWithTools(deepCopyShape(out), [deepCopyShape(es)], false, 1e-2);
              assertBounds(again);
              if (Math.abs(measureVolume(again) - measureVolume(cut)) < 50 && !hasSliverFace(again, measureArea)) cut = again;
            } catch { /* toleranslı kesim kurulamadı → ilk sonuç */ }
          }
          if (_curvedCutCache.size > 24) _curvedCutCache.delete(_curvedCutCache.keys().next().value as string);
          _curvedCutCache.set(key, deepCopyShape(cut));
        }
        const cv = measureVolume(cut);
        if (cv < 1) console.warn('[YAGO][MOTOR] panel tamamen önceki panelin içinde — kesilmedi:', panel.id, '⊂', e.id);
        else if (v0 - cv >= 1) out = cut;
        continue;
      }
      // Aynı çift (aynı katılar) daha önce çözüldüyse sonuç depodan: kutuları örtüşüp katıları örtüşmeyen çiftte her üretimde bir Common +
      // bir doğrulama kesimi yapılıyordu (döndürülmüş kardeşin kutusu çoğu paneli örter).
      const pk = pairKey(out, es0), seen = _overlapMemo.get(pk);
      if (seen === 'none') continue;
      if (seen) { out = deepCopyShape(seen); continue; }
      // AĞLA ELEME (CutWorker.meshRelation, 1–3 ms): kutuları örtüşüp katıları örtüşmeyen çift (L dolabın çentik paneli ↔ üst / alt / raf)
      // OCC'ye hiç gitmez. Kardeşin DELİKSİZ ağı okunur (`ungroovedGeometry`; birleşim yerinde bağlayıcı deliklerinin eğri duvarları olur):
      // deliksiz katıyla örtüşmeyen, deliklisiyle de örtüşmez. Kesin sayılmayan durumda (eğri yüz, ağ kurulamadı) aşağıdaki OCC yolu aynen işler.
      const eGeo = (e.ungroovedGeometry ?? e.geometry) as THREE.BufferGeometry | undefined;
      if (eGeo) {
        const reach = new THREE.Box3(new THREE.Vector3(...[0, 1, 2].map(k => Math.max(mine.min[k], eb.min[k]) - 1)), new THREE.Vector3(...[0, 1, 2].map(k => Math.min(mine.max[k], eb.max[k]) + 1)));
        const rel = meshRelation(meshOf(out), eGeo, reach);
        if (rel && rel.common < MESH_NONE) { _overlapMemo.set(pk, 'none'); continue; }
      }
      await jobBreath();   // gerçek boolean'dan önce kare (depodan gelen çiftte beklenmez)
      let vol = 0; try { vol = measureVolume(out.intersect(es)); } catch { vol = 0; }
      // Kutular gerçekten örtüşüyorken "kesişim boş" sonucu Common'un yanılgısı olabilir → kesmeyle doğrulanır (Geometry.overlapVolumeByCut).
      if (vol < 1) vol = await overlapVolumeByCut(out, es);
      if (vol < 1) { _overlapMemo.set(pk, 'none'); continue; }
      const cut = out.cut(es);
      const cv = measureVolume(cut);
      if (cv < 1) { console.warn('[YAGO][MOTOR] panel tamamen önceki panelin içinde — kesilmedi:', panel.id, '⊂', e.id); _overlapMemo.set(pk, 'none'); continue; }
      _overlapMemo.set(pk, deepCopyShape(cut));
      out = cut;
    } catch (err) {
      console.warn('[YAGO][MOTOR] iç içe geçme kesimi başarısız:', panel.id, e.id, errMsg(err));
    }
  }
  if (bentFits.length) {
    if (meta && !meta.flat) meta.flat = meshOf(out);
    for (const f of bentFits) out = await fitToBentSibling(out, f.bc, `${panel.id} ↔ ${f.id}`);
  }
  return out;
}

// DÖNÜŞ-KESİMİ: dönmüş/eğik BASAN, basılanı kendine bakan yüzünün yarım-uzayıyla keser (siluet prizmasıyla sınırlı).

/** Eğri gövde yüzüne oturan panel (VF.curved; motor panele `parameters.curved` yazar — damga / ayak izi tarafı onu okur). */
const isCurvedPanel = (p: any): boolean => !!p?.parameters?.curved;

function vfIsTilted(vf: VirtualFace | undefined | null): boolean {
  if (!vf?.normal) return false;
  return !isFlatNormal(vfNormal(vf));
}

/** Gövde yüzünü izleyen panel komşunun bölgesini damgalar mı? Eğri panel ve biçimlenmiş gövdenin eğik yüzündeki taşınmamış panel
 *  damgalamaz: sonsuz yarım-düzlem komşuyu izin ötesinde de kırpıyordu. Komşu yüz kenarına kadar çözülür, ikisi katı düzeyinde kesişir. */
export function panelStampsRegions(p: any, parent: Shape | undefined | null, vfs: VirtualFace[] = useAppStore.getState().virtualFaces): boolean {
  // Sonradan bükülmüş düz panel (VF.bend) DÜZ haliyle damgalar: komşularının bölgesi panel düzken neyse odur (ayak izi = düz ağ), katıları
  // sonra bükülmüş yüzeye oturur (fitToBentSibling).
  // (bükülmüş panelin üstüne yaslanıp onu izleyen panel de öyle: kendi VF'sinde büküm yok, motor `_bendBase` yazar)
  if (isCurvedPanel(p)) return !!p?.parameters?._bendBase || !!vfs.find(f => f.id === p?.parameters?.virtualFaceId)?.bend;
  if (!parent || !bodyIsShaped(parent) || hasAnySteps(p) || isInteriorPanel(p) || isSheetPanel(p)) return true;
  return !vfIsTilted(vfs.find(f => f.id === p?.parameters?.virtualFaceId));
}

function rotatedNormalOf(panel: Shape, vf: VirtualFace): THREE.Vector3 | null {
  try {
    return vfNormal(vf).applyQuaternion(composeSteps(getUnifiedSteps(panel), vf).quat).normalize();
  } catch { return null; }
}

async function cutByRotatedPressers(
  rp: any, panel: Shape, vfS: VirtualFace, siblings: Shape[], vfs: VirtualFace[], orderOf: (s: Shape) => number,
): Promise<any> {
  const myOrder = orderOf(panel);
  const nS = vfNormal(vfS);
  const dS = vfS.vertices.length ? dot3(vfS.vertices[0], nS) : 0;
  // TARAF: bölge çapası (serbest hücre) — dik açılarda merkez/seed yanlış tarafa düşebilir.
  const anchor = (vfS as any).regionAnchor as Vec3 | undefined;
  const ref = anchor ? new THREE.Vector3(...anchor) : (() => {
    const c = new THREE.Vector3();
    for (const q of vfS.vertices) c.add(toVector3(q));
    return c.divideScalar(Math.max(vfS.vertices.length, 1));
  })();
  const thS = panelThickness(panel);
  // Basılan katının kendi normali boyunca kapladığı aralık: basan bu aralığa hiç girmiyorsa (rafın çok altında biten eğik yan) kesemez —
  // yoksa basanın SONSUZ yüz düzlemi, siluetinin hizasındaki her paneli (panelin bittiği yerin ötesinde de) kırpıyordu.
  let sMin = -Infinity, sMax = Infinity;
  try {
    const bb = rp.boundingBox.bounds as number[][];
    const r = projRange([0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(bb[i & 1][0], bb[(i >> 1) & 1][1], bb[(i >> 2) & 1][2])), nS);
    sMin = r.min; sMax = r.max;
  } catch { /* kutu okunamadı → aralık sınanmaz */ }
  let out = rp;
  for (const r of siblings) {
    // Sıra tek yetkidir — dönmüş raf/dikme de sırada sonraki gövde panelini biçer.
    if (r.id === panel.id || orderOf(r) >= myOrder) continue;
    // Kapak/arkalık hiçbir gövde panelini kesmez; eğik VF'li levha dönmüş basan sayılmaz.
    if (isSheetPanel(r)) continue;
    if (!panelHasRotation(shapeById(r.id) ?? r) && !vfIsTilted(vfOfPanel(r, vfs))) continue;
    // Eğri yüz paneli düzlemsel basan değildir: yarım-uzayı yoktur, sırada sonraki panel onun KATISIYLA kesilir.
    if (isCurvedPanel(r)) continue;
    if (stepRefTargets(r).rotate.has(panel.id)) continue;
    const rGeo = shapeById(r.id)?.geometry;
    const vfR = vfOfPanel(r, vfs);
    if (!rGeo || !vfR) continue;
    const nR = rotatedNormalOf(r, vfR);
    if (!nR || Math.abs(nR.dot(nS)) > 0.98) continue;
    if (!rGeo.getAttribute('position')) continue;
    const pts = uniqueMeshPoints(rGeo);
    const { min: dMin, max: dMax } = projRange(pts, nR);
    if (!(dMax - dMin > 1)) continue;
    const refD = ref.dot(nR);
    const keepPlus = refD > (dMin + dMax) / 2;           // panel çapanın tarafında kalır
    const dNear = keepPlus ? dMax : dMin;
    const toward = keepPlus ? nR.clone() : nR.clone().negate();
    const slabPts: Vec3[] = [
      ...vfS.vertices,
      ...vfS.vertices.map(c => [c[0] - nS.x * thS, c[1] - nS.y * thS, c[2] - nS.z * thS] as Vec3),
    ];
    if (!slabPts.some(c => (dot3(c, nR) - dNear) * (keepPlus ? 1 : -1) < -0.5)) continue;
    try {
      const cR = new THREE.Vector3(); for (const q of pts) cR.add(q); cR.divideScalar(pts.length);
      const onPlane = cR.clone().addScaledVector(nR, dNear - cR.dot(nR));
      const H = 100000;
      const half = await halfSpaceSlab(onPlane, nR, toward, H);
      const { u: us, v: vs } = getFacePlaneAxes(nS);
      // Üst üste panel basan: siluet yığının (taban dahil) siluetidir (basılan tabanın düzleminde diş çıkmasın); kesim düzlemi basanın yüzü.
      const silPts = [...pts];
      if (vfR.stackBaseVfId) {
        const baseGeo = shapeById(siblings.find(b => b.parameters?.virtualFaceId === vfR.stackBaseVfId)?.id ?? '')?.geometry;
        if (baseGeo?.getAttribute('position')) {
          // Taban silueti basanın düzlem seviyesine kaydırılır (yoksa hull'un çapraz kenarı yanda burulmuş kesim bırakır).
          const basePts = uniqueMeshPoints(baseGeo);
          const delta = projRange(basePts, nR).min - dMin;
          silPts.push(...basePts.map(q => q.clone().addScaledVector(nR, -delta)));
        }
      }
      const reach = projRange(silPts, nS);
      if (reach.max < sMin + 0.5 || reach.min > sMax - 0.5) continue;   // basan (yığınıyla), basılanın düzlem aralığına ulaşmıyor
      const hull = convexHull2D(silPts.map(q => toUV(q, us, vs)));
      if (hull.length < 3) continue;
      const silVerts = hull.map(q => vec3(fromPlaneUV(us, vs, nS, q.x, q.y, dS + 1000)));
      const sil = await createPanelFromVirtualFace(silVerts, vec3(nS), H, 0);
      if (!half || !sil) continue;
      out = out.cut(sil.intersect(half));
    } catch { /* kesilemezse basılan olduğu gibi kalır */ }
  }
  return out;
}

// Ref-dönüş pahı: R'nin yüz çokgeni nişan yönünde uzatılıp prizma yapılır, T'den çıkarılır. T basan → R'nin dış yüzeyi, değilse iç.
async function shapeRefRotateTargets(
  rp: any, panel: Shape, vf: VirtualFace, children: Shape[], orderOf: (s: Shape) => number,
  refContacts: Map<string, RefContact>, updateShape: UpdateShape,
): Promise<void> {
  const targets = stepRefTargets(panel).rotate;
  if (targets.size === 0) return;
  const steps = getUnifiedSteps(panel);
  const { quat } = composeSteps(steps, vf);
  const nR = vfNormal(vf).applyQuaternion(quat).normalize();
  const myOrder = orderOf(panel);

  let outerHull: { x: number; y: number }[] = [];
  let innerHull: { x: number; y: number }[] = [];
  let dOuter = -Infinity, dInner = Infinity;
  const { u: ur, v: vr } = getFacePlaneAxes(nR);
  try {
    const pts = uniqueMeshPoints(convertReplicadToThreeGeometry(rp));
    ({ max: dOuter, min: dInner } = projRange(pts, nR));
    outerHull = convexHull2D(pts.filter(p => p.dot(nR) > dOuter - 0.5).map(p => toUV(p, ur, vr)));
    innerHull = convexHull2D(pts.filter(p => p.dot(nR) < dInner + 0.5).map(p => toUV(p, ur, vr)));
  } catch { return; }   // yüz çokgeni çıkarılamadı
  if (!Number.isFinite(dOuter) || !Number.isFinite(dInner)) return;

  for (const tid of targets) {
    const t = shapeById(tid);
    if (!t?.replicadShape || !t.geometry) continue;
    const st: any = steps.find((x: any) => x.type === 'rotate' && x.refTargetPanelId === tid);
    const tChild = children.find(c => c.id === tid);
    const tIsBasan = !!tChild && orderOf(tChild) < myOrder;
    const isRest = refContacts.get(tid) === 'rest';
    const useOuterPlane = tIsBasan && !isRest;
    const baseHull = useOuterPlane ? outerHull : innerHull;
    const dPlane = useOuterPlane ? dOuter : dInner;
    if (baseHull.length < 3) continue;
    try {
      const ext = 3 * panelThickness(t) + 2;
      let hull = baseHull;
      if (st?.refArmVfFrac) {
        const d = resolveVfFracPoint(st.refArmVfFrac as Vec3, vf).sub(resolvePivot(st, vf)).applyQuaternion(quat);
        d.addScaledVector(nR, -d.dot(nR));
        if (st.axisVec) {
          const axisW = new THREE.Vector3(...(st.axisVec as Vec3)).applyQuaternion(quat).normalize();
          d.addScaledVector(axisW, -d.dot(axisW));
        }
        if (d.length() > 1e-6) {
          d.normalize();
          const d2 = toUV(d, ur, vr);
          hull = convexHull2D([...baseHull, ...baseHull.map(q => ({ x: q.x + d2.x * ext, y: q.y + d2.y * ext }))]);
        }
      }
      if (hull.length < 3) continue;
      const poly = hull.map(q => vec3(fromPlaneUV(ur, vr, nR, q.x, q.y, dPlane)));
      // Normal −nR: slab +nR yönünde uzar → seçilen yüzeyin ÖTESİ.
      const cutter = await createPanelFromVirtualFace(poly, [-nR.x, -nR.y, -nR.z], 100000, 0);
      if (!cutter || !boundsOverlapBox(cutter.boundingBox.bounds, localBboxOf(t.geometry)!)) continue;
      assertBounds(t.replicadShape);
      const shaped = t.replicadShape.clone().cut(cutter);
      assertBounds(shaped);   // bozuk sonuç yazılmaz → referans korunur
      updateShape(tid, { geometry: convertReplicadToThreeGeometry(shaped), replicadShape: shaped } as any);
    } catch { /* pah atlanır */ }
  }
}

// Gövde katısı (panel kesişimleri için): gövdenin kendi katısının kopyası (kutu + çizim adımları).
const bodySolidOf = (parent: Shape): any | null => (parent.replicadShape ? deepCopyShape(parent.replicadShape) : null);

// ── BİÇİMLENMİŞ GÖVDE (çizimle Shape / Cut) — panel gövde yüzüne oturur ──
// Komşuluk mesh'in kıvrım kenarlarından okunur: VF kenarının öbür yanındaki yüz normali (m) → kenar gerektiği kadar dışarı alınır,
// katı gövdeyle kesişir; içbükey eğik kenarda komşunun panel katmanına (m·p ≥ d − t) uzar. 
interface Crease { a: THREE.Vector3; b: THREE.Vector3; n: [THREE.Vector3, THREE.Vector3]; curved: [boolean, boolean]; /** iki yanın yüzey kimliği (BrepTriInfo.tri) */ s: [number, number]; /** iki yandaki üçgenin merkezi */ c: [THREE.Vector3, THREE.Vector3] }
const _creaseCache = new WeakMap<THREE.BufferGeometry, Crease[]>();
/** Gövde mesh'inin kıvrım kenarları: iki yanı FARKLI gerçek yüzeye (B-Rep) ait üçgen kenarları. B-Rep bilgisi yoksa boş. */
function bodyCreases(geo: THREE.BufferGeometry): Crease[] {
  const hit = _creaseCache.get(geo);
  if (hit) return hit;
  const out: Crease[] = [];
  const { faces } = getFacesAndGroups(geo);
  const brep = geo.userData?.brep as BrepTriInfo | undefined;
  if (brep && brep.tri.length === faces.length) {
    const key = (v: THREE.Vector3) => `${Math.round(v.x * 100)},${Math.round(v.y * 100)},${Math.round(v.z * 100)}`;
    const idx = geo.getIndex()?.array, vn = brep.normals;
    const vi = (f: number, k: number) => (idx ? idx[f * 3 + k] : f * 3 + k);
    const edges = new Map<string, { a: THREE.Vector3; b: THREE.Vector3; f: number[]; k: number[] }>();
    for (const f of faces) for (let i = 0; i < 3; i++) {
      const a = f.vertices[i], b = f.vertices[(i + 1) % 3], ka = key(a), kb = key(b);
      const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const e = edges.get(k);
      if (e) { e.f.push(f.faceIndex); e.k.push(i); } else edges.set(k, { a, b, f: [f.faceIndex], k: [i] });
    }
    /** Kenarın o yanındaki yüzey normali: düzde üçgen normali, eğride kenar uçlarındaki gerçek normallerin ortalaması (faset sapmasın). */
    const sideNormal = (f: number, k: number, isCurved: boolean): THREE.Vector3 => {
      const tn = faces[f].normal;
      if (!isCurved || !vn) return tn;
      const i0 = vi(f, k) * 3, i1 = vi(f, (k + 1) % 3) * 3;
      const n = new THREE.Vector3(vn[i0] + vn[i1], vn[i0 + 1] + vn[i1 + 1], vn[i0 + 2] + vn[i1 + 2]);
      if (n.lengthSq() < 1e-9) return tn;
      n.normalize();
      return n.dot(tn) < 0 ? n.negate() : n;
    };
    for (const e of edges.values()) {
      if (e.f.length !== 2) continue;
      const s0 = brep.tri[e.f[0]], s1 = brep.tri[e.f[1]];
      if (s0 === s1) continue;
      const c0 = !!brep.curved[s0], c1 = !!brep.curved[s1];
      out.push({ a: e.a, b: e.b, n: [sideNormal(e.f[0], e.k[0], c0), sideNormal(e.f[1], e.k[1], c1)], curved: [c0, c1], s: [s0, s1], c: [faces[e.f[0]].center, faces[e.f[1]].center] });
    }
  }
  _creaseCache.set(geo, out);
  return out;
}
/** Gövdede eksen-dışı (eğik) ya da eğri yüz var mı — düz kutu / L gövdede hiçbir ek işlem yapılmaz. */
const bodyIsShaped = (parent: Shape): boolean => isShapedBody(parent);

/** İÇBÜKEY kıvrımda EĞRİ komşunun iç yüzeyi (yüzey − t) düzlem değildir. Sınır teğet düzlemde (m·p ≥ d − t) kalırsa, dışbükey yayda
 *  teğet ile iç yüzey arasında incecik bir hilal kalır: önce gelen panel onu örtmez, sonra gelen eğri panel o kıymıkla kalırdı.
 *  Çözüm: sınır, iç yüzey çizgisinden (Q) panelin dış yüzünün iç yüzeyi kestiği yere (T′) giden KİRİŞ düzlemine eğilir (b ≥ 0 yanında);
 *  panelin ucu iç yüzeyin en çok s²/8R ötesinde kalır. Koordinat: b = teğet boyunca (uzama yönü), a = komşu normali boyunca, Q'ya göre. */
interface CurvedDip { sid: number; q: THREE.Vector3; d3: THREE.Vector3; m: THREE.Vector3; w: THREE.Vector3; tan: number; reach: number }
interface EdgeLimit { m: THREE.Vector3; d: number; dip?: CurvedDip | null }
function curvedLimitDip(
  geo: THREE.BufferGeometry, sid: number, a3: THREE.Vector3, d3: THREE.Vector3, m: THREE.Vector3, o3: THREE.Vector3, t: number,
): CurvedDip | null {
  const brep = geo.userData?.brep as BrepTriInfo | undefined;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined, vn = brep?.normals;
  if (!brep || !pos || !vn) return null;
  const mo = o3.dot(m);
  const w = o3.clone().addScaledVector(m, -mo);
  const k = w.length();
  if (!(mo < -0.02) || k < 0.05) return null;
  w.divideScalar(k);
  const q = a3.clone().addScaledVector(m, -t);
  const idx = geo.getIndex()?.array;
  const bScan = (t / -mo) * k * 3 + t * 3;
  // İç yüzeyin örnekleri: yüzey köşesi − t · gerçek normal (tam yüzey üstünde). En sıkı eğrilik: ρ = (b² + a²) / (−2a) (Q'da teğet daire).
  let rho = Infinity;
  const v = new THREE.Vector3(), nv = new THREE.Vector3(), tn = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const at = (f: number, c: number, out: THREE.Vector3) => out.fromBufferAttribute(pos, idx ? idx[f * 3 + c] : f * 3 + c);
  for (let f = 0; f < brep.tri.length; f++) {
    if (brep.tri[f] !== sid) continue;
    at(f, 0, v); tn.crossVectors(at(f, 1, e1).sub(v), at(f, 2, e2).sub(v));
    for (let c = 0; c < 3; c++) {
      const vi = idx ? idx[f * 3 + c] : f * 3 + c;
      nv.set(vn[vi * 3], vn[vi * 3 + 1], vn[vi * 3 + 2]);
      if (nv.lengthSq() < 1e-9) continue;
      nv.normalize();
      if (nv.dot(tn) < 0) nv.negate();   // gerçek normal üçgenin (dışa bakan) normaline göre yönlendirilir
      v.fromBufferAttribute(pos, vi).addScaledVector(nv, -t).sub(q);
      const b = v.dot(w), a = v.dot(m);
      if (b < 0.5 || b > bScan || a > -1e-3) continue;
      rho = Math.min(rho, (b * b + a * a) / (-2 * a));
    }
  }
  if (!Number.isFinite(rho) || rho < t * 0.5) return null;   // iç yüzey teğetin kavite yanına düşmüyor (içbükey yay / düz) ya da aşırı sıkı
  // Panelin dış yüzü kesitte a = t − b·s (s = |m·o| / k) doğrusudur; iç daireyle (merkez (0, −ρ)) ilk kesişim T′.
  const sl = -mo / k, A = 1 + sl * sl, B = sl * (rho + t), C = 2 * rho * t + t * t;
  const disc = B * B - A * C;
  if (disc < 0) return null;
  const bT = (B - Math.sqrt(disc)) / A, aT = t - sl * bT;
  if (!(bT > 0.5) || aT > -1e-3) return null;
  return { sid, q, d3: d3.clone().normalize(), m: m.clone(), w, tan: (-aT + 0.05) / bT, reach: bT / k };
}
/** Eğilmiş sınırın kesicisi: teğet düzlemin altı ∧ kiriş düzleminin altı (iki yarım-uzayın kesişimi; d3 boyunca sonsuz prizma).
 *  Pivot Q'nun 0,2 mm gerisinde: kiriş düzlemi komşunun uç kenarıyla tam çakışmasın. */
async function dipLimitTool(l: EdgeLimit): Promise<any | null> {
  const dp = l.dip!;
  const H = 100000, ca = 1 / Math.hypot(1, dp.tan), sa = dp.tan * ca;
  const q0 = dp.q.clone().addScaledVector(dp.w, -0.2).addScaledVector(dp.d3, H);
  const dir = dp.w.clone().multiplyScalar(ca).addScaledVector(dp.m, -sa);
  const v1 = q0.clone().addScaledVector(dp.w, -H), v4 = q0.clone().addScaledVector(dir, H);
  const poly = [q0, v1, v1.clone().addScaledVector(dp.m, -H), v4.clone().addScaledVector(dp.m, -H), v4];
  return createPanelFromVirtualFace(poly.map(vec3), vec3(dp.d3), 2 * H, 0);
}
/** Sınır kesimi: düz komşuda (ya da eğri komşu panel sırada önceyse) teğet yarım-uzay, yoksa eğilmiş sınır. */
async function applyEdgeLimit(rp: any, l: EdgeLimit, dip: boolean): Promise<any> {
  const tool = dip && l.dip ? await dipLimitTool(l) : await halfSpaceSlab(l.m.clone().multiplyScalar(l.d), l.m, l.m, 100000);
  if (!tool) return rp;
  const cut = rp.cut(tool);
  assertBounds(cut);
  return cut;
}
/** GÖNYE birleşim (Goker, Kas 2026 — "panel diğerinin içine girmiş", "ucu hatalı"): iki gövde yüzü arasındaki kırık 75°'den azsa
 *  (normaller arası açı; m·n > cos 75°) iki panel de kırık çizgisinden geçen AÇIORTAY düzleminde biter — sıradan bağımsız, iç ve dış
 *  yüzeyler tek çizgide buluşur. "Önce gelen geçer" kuralı bu açılarda geçen panele kırık açısı kadar sivri bir uç veriyor (dışbükeyde
 *  ucu öbür panelin yüzeyinde şerit olarak görünüyor, içbükeyde öbür panelin katmanına giriyor), öbürünü de onun altına pahlıyordu.
 *  75° ve üstü (dik köşe ve dike yakın eğik yan) eski kuralda kalır: önce gelen geçer, sonra gelen dayanır.
 *  Yarım-uzay: nb·(p − a) ≥ 0 tutulur. İçbükeyde uç önce t·tan(açı/2) + 1 uzar (katmanlar ayrışır); dışbükeyde uzamaz (katmanlar örtüşür). */
const MITER_COS = Math.cos((75 * Math.PI) / 180);
function miterOf(a: THREE.Vector3, n: THREE.Vector3, m: THREE.Vector3, mo: number, c: number, t: number): { ext: number; limit: EdgeLimit } {
  const nb = (mo < 0 ? m.clone().sub(n) : n.clone().sub(m)).normalize();
  return { ext: mo < 0 ? (t * (1 - c)) / -mo + 1 : 0, limit: { m: nb, d: nb.dot(a) } };
}
/** Panelin oturduğu gövde yüzeylerinin kimlikleri (eğri yüz: tek yüzey; düz yüz: VF düzlemindeki grup(lar)ın yüzeyleri). */
function panelSurfaceIds(parent: Shape, vf: VirtualFace | undefined): Set<number> {
  const out = new Set<number>(), geo = parent.geometry, brep = geo?.userData?.brep as BrepTriInfo | undefined;
  if (!vf || !geo || !brep || !vf.vertices?.length) return out;
  if (vf.curved) return curvedSurfaceIdsOf(parent, vf);
  const n = vfNormal(vf), d = dot3(vf.vertices[0], n);
  const { faces, groups } = getFacesAndGroups(geo);
  for (const g of groups) {
    if (g.isCurved || g.normal.clone().normalize().dot(n) < 0.9995 || Math.abs(g.center.dot(n) - d) > 0.6) continue;
    for (const fi of g.faceIndices) if (faces[fi]) out.add(brep.tri[fi]);
  }
  return out;
}
/** Gövde yüzünü izleyen (taşınmamış / dönmemiş, üst üste olmayan) gövde paneli — gönye yalnız bunlara uygulanır. */
const followsBodyFace = (p: Shape, vf: VirtualFace | undefined): boolean =>
  !!vf && !isInteriorPanel(p) && !isSheetPanel(p) && !vf.stackBaseVfId && !(vf.stackDepth && vf.stackDepth > 0)
  && !(((p.parameters as any)?.transformSteps ?? []) as Array<{ type?: string }>).some(st => st?.type === 'move' || st?.type === 'rotate');
/** İki panel GÖNYEYLE birleşen komşu yüzlerde mi? Öyleyse ikisi de açıortayda biter ve birbirine yalnız değer: sıraya göre kesimler
 *  (kardeşin kutusu / yüz düzlemi / siluet prizması) atlanır — yoksa sonra gelen panelin gönye ucunu geri kesip üçgen boşluk bırakırlar. */
function miterJoined(parent: Shape, a: Shape, b: Shape, vfs?: VirtualFace[], /** `a` yüzünü izlemese de (yeni taşınmış / döndürülmüş) komşuluk sayılır. */ looseA = false): boolean {
  if (!bodyIsShaped(parent) || !parent.geometry) return false;
  const va = vfOfPanel(a, vfs), vb = vfOfPanel(b, vfs);
  if (!(looseA ? !!va : followsBodyFace(a, va)) || !followsBodyFace(b, vb)) return false;
  const sa = panelSurfaceIds(parent, va), sb = panelSurfaceIds(parent, vb);
  if (!sa.size || !sb.size) return false;
  for (const c of bodyCreases(parent.geometry)) {
    const ab = sa.has(c.s[0]) && sb.has(c.s[1]), ba = sa.has(c.s[1]) && sb.has(c.s[0]);
    if (!ab && !ba) continue;
    const i: 0 | 1 = ab ? 0 : 1, n = c.n[i], m = c.n[i === 0 ? 1 : 0];
    const o = new THREE.Vector3().crossVectors(c.b.clone().sub(c.a), n);
    if (o.lengthSq() < 1e-9) continue;
    if (m.dot(n) > MITER_COS && Math.abs(m.dot(o.normalize())) >= 0.05) return true;
  }
  return false;
}
/** Kırık çizgisi (a → b) çevresinde YEREL yarım-uzay kesicisi: düzlemin atılan yanında, kırıktan `r` uzağa kadar bir kutu.
 *  Eğri panelde sonsuz yarım-uzay kullanılamaz — yay dönüp düzlemin öte yanına geçebilir. */
async function localLimitTool(a: THREE.Vector3, b: THREE.Vector3, nb: THREE.Vector3, r: number): Promise<any | null> {
  const d3 = b.clone().sub(a), len = d3.length();
  if (len < 1e-6) return null;
  d3.divideScalar(len);
  const q = new THREE.Vector3().crossVectors(d3, nb).normalize();
  const o = a.clone().addScaledVector(d3, -1);
  const poly = [o.clone().addScaledVector(q, -r), o.clone().addScaledVector(q, r), o.clone().addScaledVector(q, r).addScaledVector(nb, -r), o.clone().addScaledVector(q, -r).addScaledVector(nb, -r)];
  return createPanelFromVirtualFace(poly.map(vec3), vec3(d3.clone().negate()), len + 2, 0);
}
/** VF köşelerinin, VF düzlemindeki sınır dikdörtgeni (köşelerin ağırlık merkezinden geçen düzlemde). Köşeler tek doğruya düşüyorsa (çevreyi saran
 *  yüzün konturu = yalnız üst çember) o yönde gövde kutusunun aralığı alınır. */
function standInQuad(vf: VirtualFace, body: Shape): Vec3[] {
  const n = vfNormal(vf), { u, v } = getFacePlaneAxes(n), pts = vf.vertices.map(toVector3);
  const c = pts.reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / (pts.length || 1));
  const bb = localBboxOf(body.geometry), box = bb ? [0, 1, 2, 3, 4, 5, 6, 7].map(k => new THREE.Vector3(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z)) : pts;
  const range = (d: THREE.Vector3) => { const r = projRange(pts, d); return r.max - r.min > 1 ? r : projRange(box, d); };
  const ru = range(u), rv = range(v), cu = c.dot(u), cv = c.dot(v);
  const at = (a: number, b: number) => vec3(c.clone().addScaledVector(u, a - cu).addScaledVector(v, b - cv));
  return [at(ru.min, rv.min), at(ru.max, rv.min), at(ru.max, rv.max), at(ru.min, rv.max)];
}
/** Zincir paneli (VF.chain) → kapladığı yüz zinciri; tek yüzeyli panelde / zincir artık yoksa null. */
const chainOfVf = (parent: Shape, vf: VirtualFace | undefined): CurvedChain | null => (vf?.curved && vf.chain ? curvedChainAt(parent, vf.center as Vec3) : null);
/** Eğri yüz panelinin oturduğu gövde yüzeyleri: tıklanan yüzey + zincir paneliyse zincirin öteki yüzeyleri. */
function curvedSurfaceIdsOf(parent: Shape, vf: VirtualFace | undefined): Set<number> {
  const out = new Set<number>(), sid = curvedSurfaceIdOf(parent, vf);
  if (sid !== null) { out.add(sid); const ch = chainOfVf(parent, vf); if (ch?.sids.has(sid)) for (const x of ch.sids) out.add(x); }
  return out;
}
/** Eğri yüz panelinin TIKLANAN gövde yüzeyinin kimliği (BrepTriInfo.tri). */
function curvedSurfaceIdOf(parent: Shape, vf: VirtualFace | undefined): number | null {
  const geo = parent.geometry, brep = geo?.userData?.brep as BrepTriInfo | undefined;
  if (!vf?.curved || !geo || !brep) return null;
  const { faces, groups } = getFacesAndGroups(geo);
  const hit = matchCurvedFaceGroup(toVector3(vf.center), vfNormal(vf), faces, groups);
  return hit ? brep.tri[hit.group.faceIndices[0]] : null;
}

/** Dik dışbükey köşede eğri komşu yüzey, panelin kalınlığı boyunca uç düzleminden ne kadar DIŞARI taşıyor (dışbükey yay: ρ − √(ρ² − t²)).
 *  Panelin ucu en az bu kadar büyütülüp gövdeyle kesilmeli; yoksa uç düzlemi ile yüzey arasında, sonra gelen eğri panelde hilal kalır. */
function curvedExcursion(geo: THREE.BufferGeometry, sid: number, a3: THREE.Vector3, n: THREE.Vector3, o3: THREE.Vector3, t: number): number {
  const brep = geo.userData?.brep as BrepTriInfo | undefined, pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!brep || !pos) return 0;
  const idx = geo.getIndex()?.array, v = new THREE.Vector3();
  let rho = Infinity;
  for (let f = 0; f < brep.tri.length; f++) {
    if (brep.tri[f] !== sid) continue;
    for (let c = 0; c < 3; c++) {
      v.fromBufferAttribute(pos, idx ? idx[f * 3 + c] : f * 3 + c).sub(a3);
      const b = -v.dot(n), a = v.dot(o3);            // b: yüzün altına derinlik, a: uç düzleminden dışarı
      if (b < 0.5 || b > t * 6 || a < 1e-3) continue;
      rho = Math.min(rho, (b * b + a * a) / (2 * a));
    }
  }
  if (!Number.isFinite(rho)) return 0;
  return rho > t ? rho - Math.sqrt(rho * rho - t * t) : rho;
}

interface BodyEdgeFit { verts: Vec3[]; clip: boolean; limits: EdgeLimit[] }
/** VF çokgenini gövde yüzünün kenarlarına oturtur (m = komşu yüz normali, o = kenarın dış yönü, n = yüz normali):
 *   - dışbükey (m·o > 0): dışa yatıksa t·(m·n)/(m·o) uzar ve gövdeyle kesilir; içe yatıksa yalnız kesilir; dik komşuda bir şey yapılmaz.
 *   - içbükey eğik: komşunun panel katmanının dibine uzar (köşede boşluk kalmaz). Teğet eğri komşuya dokunulmaz.
 *   - `tilted`: kardeşle sınırlı kenarlar 3t + 2 uzar. İşlem yoksa null. */
/** Eğri yüz ↔ düz yüz birleşiminde uzatma üst oranı (m·n / m·o = tan açı ≈ 50°); ötesi "dik birleşim". */
const STEEP_JOIN = 1.2;
function fitVertsToBodyEdges(
  geo: THREE.BufferGeometry, normal: Vec3, verts: Vec3[], t: number, tilted: boolean,
  /** Eğri komşuya DİK kenarlar (ön / arka yüzün yay kenarı) bu kadar dışa taşırılıp gövdeyle kesilir. */ curvedGrow = 0,
  /** Komşu yüzeyde (kimlik) panel var mı? Gönye yalnız KARŞISINDA panel olan kırığa uygulanır; verilmezse her kırığa (eski davranış). */
  miterWith?: (sid: number) => boolean,
  /** Yalnız yay kenarı kuralı (gönye / uzatma / sınır yok): yüz düzleminden İÇERİDE duran panel (üst üste, kaldırılmış alt) — çokgeni yüzün
   *  hizasına taşınıp verilir, sonuç geri taşınır. */
  arcOnly = false,
): BodyEdgeFit | null {
  const creases = bodyCreases(geo);
  if (!creases.length) return null;
  const n = new THREE.Vector3(...normal).normalize();
  // Ardışık çakışık köşeler ayıklanır (kenar yönü tanımsız kalmasın).
  const P: THREE.Vector3[] = [];
  for (const c of verts) { const q = toVector3(c); if (!P.length || P[P.length - 1].distanceTo(q) > 0.05) P.push(q); }
  if (P.length > 1 && P[0].distanceTo(P[P.length - 1]) <= 0.05) P.pop();
  const N = P.length;
  if (N < 3) return null;
  const planeD = P[0].dot(n);
  const mine: Array<{ a: THREE.Vector3; b: THREE.Vector3; m: THREE.Vector3; curved: boolean; s: number }> = [];
  for (const c of creases) {
    if (Math.abs(c.a.dot(n) - planeD) > 0.5 || Math.abs(c.b.dot(n) - planeD) > 0.5) continue;
    const s0 = !c.curved[0] && c.n[0].dot(n) > 0.9995, s1 = !c.curved[1] && c.n[1].dot(n) > 0.9995;
    if (s0 === s1) continue;   // iki yanı da bu düzlem (eş-düzlem ek) ya da bu yüzün kenarı değil
    mine.push({ a: c.a, b: c.b, m: s0 ? c.n[1] : c.n[0], curved: s0 ? c.curved[1] : c.curved[0], s: s0 ? c.s[1] : c.s[0] });
  }
  if (!mine.length && !tilted) return null;
  const { u, v } = getFacePlaneAxes(n);
  const p2 = P.map(p => toUV(p, u, v));
  let area = 0;
  for (let i = 0; i < N; i++) { const a = p2[i], b = p2[(i + 1) % N]; area += a.x * b.y - b.x * a.y; }
  const ccw = area > 0;
  const off = new Array<number>(N).fill(0);
  const growEdge = new Array<boolean>(N).fill(false);
  let growBy = curvedGrow;
  const dir2: Array<{ x: number; y: number }> = [], out2: Array<{ x: number; y: number }> = [];
  const limits: BodyEdgeFit['limits'] = [];
  // Yüzün içindeki kıvrım (delik / cep ağzı): panel gövdeyle kesilir, delik panele de açılır.
  let clip = mine.some(c => {
    const q = toUV(c.a.clone().add(c.b).multiplyScalar(0.5), u, v);
    let inside = false;
    for (let i = 0, j = N - 1; i < N; j = i++) {
      const a = p2[i], b = p2[j];
      const ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey || 1;
      const tt = Math.max(0, Math.min(1, ((q.x - a.x) * ex + (q.y - a.y) * ey) / L2));
      if (Math.hypot(q.x - (a.x + ex * tt), q.y - (a.y + ey * tt)) < 1) return false;   // çokgenin kenarında (dış kontur)
      if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  });
  const MAX = t * 6 + 2;
  for (let i = 0; i < N; i++) {
    const a3 = P[i], b3 = P[(i + 1) % N];
    const d3 = b3.clone().sub(a3), len = d3.length();
    d3.divideScalar(len || 1);
    const a2 = p2[i], b2 = p2[(i + 1) % N], l2 = Math.hypot(b2.x - a2.x, b2.y - a2.y) || 1;
    const dx = (b2.x - a2.x) / l2, dy = (b2.y - a2.y) / l2;
    dir2.push({ x: dx, y: dy });
    out2.push(ccw ? { x: dy, y: -dx } : { x: -dy, y: dx });
    const o3 = new THREE.Vector3().addScaledVector(u, out2[i].x).addScaledVector(v, out2[i].y);
    let found: (typeof mine)[number] | null = null;
    for (const s of [0.5, 0.25, 0.75]) {
      const q = a3.clone().addScaledVector(d3, len * s);
      for (const c of mine) {
        const ab = c.b.clone().sub(c.a), L = ab.length();
        if (L < 1e-6 || Math.abs(ab.dot(d3)) / L < 0.9995) continue;
        const tt = Math.max(0, Math.min(1, q.clone().sub(c.a).dot(ab) / (L * L)));
        if (c.a.clone().addScaledVector(ab, tt).distanceTo(q) < 0.6) { found = c; break; }
      }
      if (found) break;
    }
    if (!found) { if (tilted) off[i] = t * 3 + 2; continue; }
    const m = found.m, mo = m.dot(o3), c = m.dot(n);
    if (arcOnly) { if (found.curved && curvedGrow > 0 && Math.abs(c) < 0.02 && mo > 0.05) { growEdge[i] = true; growBy = Math.max(growBy, curvedExcursion(geo, found.s, a3, n, o3, t) + 1); } continue; }
    // Gönye: kırık 75°'den azsa (teğet değilse) panel açıortayda biter; içbükeyde önce oraya kadar uzar. Gövde kesimi gerekmez.
    // Yalnız komşu yüzde panel VARSA: yoksa açıortayda biten uç köşede boş kama bırakıyordu (panel tek başına, karşısında gönyelenecek
    // panel yok) → komşusuz kırıkta aşağıdaki kurallar geçerli (uç komşu yüze kadar uzar, gövdeyle kesilir). Komşu panel yerleşince
    // iki panel birlikte yeniden üretilir ve gönyeye döner.
    if (c > MITER_COS && Math.abs(mo) >= 0.05 && (!miterWith || miterWith(found.s))) {
      const mt = miterOf(a3, n, m, mo, c, t);
      if (mt.ext > 0) off[i] = Math.min(mt.ext, MAX);
      limits.push(mt.limit);
      continue;
    }
    if (found.curved && c > 0.94) continue;   // eğri komşuya teğet geçiş
    // Yayvan birleşim (m·n > STEEP_JOIN·m·o, kırık ≈ 40°'den az): t·(m·n)/(m·o) patlar, panel komşu yüzün altına kama olarak taşıyordu.
    // (Gönye kuralından önce yayvan dışbükey kırığın kuralıydı; 75° altı artık gönyede, bu satır yalnız güvenlik.)
    if (mo > 0 && c > mo * STEEP_JOIN) continue;
    // Önce gelen eğri panelin katısı aynı yayın gerçek yüzeyidir; neredeyse çakışan faset / eğri yüzeylerle Cut yavaş ve kırılgan →
    // kenar dışa taşırılıp gövdeyle kesilir (kenar gerçek yay olur, temiz boolean).
    if (found.curved && curvedGrow > 0 && Math.abs(c) < 0.02 && mo > 0.05) {
      growEdge[i] = true;
      growBy = Math.max(growBy, curvedExcursion(geo, found.s, a3, n, o3, t) + 1);
      continue;
    }
    if (Math.abs(mo) < 0.05 || Math.abs(c) < 0.02) continue;   // (neredeyse) eş-düzlem ya da dik komşu
    clip = true;
    if (mo > 0) { if (c > 0) off[i] = Math.min((t * c) / mo + 1, MAX); }
    else {
      // Eğri komşu: sınır iç yüzeyin kavite yanına eğilebilsin diye kenar T′'ye kadar uzar (curvedLimitDip).
      const dip = found.curved ? curvedLimitDip(geo, found.s, a3, d3, m, o3, t) : null;
      off[i] = Math.min(Math.max((t * (1 + Math.max(0, -c))) / -mo, dip ? dip.reach : 0) + 1, MAX);
      limits.push({ m: m.clone(), d: m.dot(a3) - t, dip });
    }
  }
  // Yay kenarı (curvedGrow): yay kirişleri yayı dıştan saran kaba kırık çizgiyle (≤ 8 parça) değiştirilir; gövde kesimi gerçek yayı bırakır
  // (her kirişi ötelemek 60+ yüzlü prizma: elipste 5 s → 0,5 s).
  if (growEdge.some(Boolean) && !growEdge.every(Boolean)) {
    let s0 = 0;
    while (growEdge[s0]) s0++;
    const outV: Array<{ x: number; y: number }> = [];
    for (let k = 0; k < N;) {
      const i = (s0 + k) % N;
      if (!growEdge[i]) { outV.push(p2[i]); k++; continue; }
      let n = 0;
      while (n < N && growEdge[(i + n) % N]) n++;
      const run = Array.from({ length: n + 1 }, (_, q) => (i + q) % N);        // köşe indisleri (n kenar)
      const step = Math.max(1, Math.ceil(n / 8));
      const kept = run.filter((_, q) => q % step === 0 || q === n);
      let dev = 0;
      for (let q = 0; q + 1 < kept.length; q++) {
        const A = p2[kept[q]], B = p2[kept[q + 1]], ex = B.x - A.x, ey = B.y - A.y, L = Math.hypot(ex, ey) || 1;
        for (let r = run.indexOf(kept[q]) + 1; r < run.indexOf(kept[q + 1]); r++) dev = Math.max(dev, Math.abs((p2[run[r]].x - A.x) * ey - (p2[run[r]].y - A.y) * ex) / L);
      }
      const Dg = dev * 1.05 + growBy;
      kept.forEach((vi, q) => {
        const eIn = run[Math.max(0, run.indexOf(vi) - 1)], eOut = run[Math.min(n - 1, run.indexOf(vi))];   // köşenin iki yanındaki yay kirişi
        let ox = out2[eIn].x + out2[eOut].x, oy = out2[eIn].y + out2[eOut].y; const ol = Math.hypot(ox, oy) || 1; ox /= ol; oy /= ol;
        if (q === 0) outV.push(p2[vi]);
        outV.push({ x: p2[vi].x + ox * Dg, y: p2[vi].y + oy * Dg });
      });
      k += n;   // yayın son köşesi sıradaki (yay olmayan) kenarın başıdır → döngü onu ekler
    }
    const grown = arcOnly ? null : fitVertsToBodyEdges(geo, normal, outV.map(q => vec3(fromPlaneUV(u, v, n, q.x, q.y, planeD))), t, tilted, 0, miterWith);
    return grown ? { ...grown, clip: true } : { verts: outV.map(q => vec3(fromPlaneUV(u, v, n, q.x, q.y, planeD))), clip: true, limits: [] };
  }
  if (arcOnly) return null;
  if (!off.some(x => x > 0)) return clip || limits.length ? { verts, clip, limits } : null;
  // Kenar doğruları dışa ötelenir, komşu doğrular yeniden kesiştirilir (paralel komşuda / aşırı sivri köşede basamak).
  const line = (i: number) => ({ x: p2[i].x + out2[i].x * off[i], y: p2[i].y + out2[i].y * off[i] });
  const res: Array<{ x: number; y: number }> = [];
  for (let k = 0; k < N; k++) {
    const j = (k - 1 + N) % N;
    const A = { x: p2[k].x + out2[j].x * off[j], y: p2[k].y + out2[j].y * off[j] }, B = { x: p2[k].x + out2[k].x * off[k], y: p2[k].y + out2[k].y * off[k] };
    const cr = dir2[j].x * dir2[k].y - dir2[j].y * dir2[k].x;
    let pt: { x: number; y: number } | null = null;
    if (Math.abs(cr) > 1e-6) {
      const pj = line(j), pk = line(k);
      const sj = ((pk.x - pj.x) * dir2[k].y - (pk.y - pj.y) * dir2[k].x) / cr;
      pt = { x: pj.x + dir2[j].x * sj, y: pj.y + dir2[j].y * sj };
      if (Math.hypot(pt.x - p2[k].x, pt.y - p2[k].y) > 4 * Math.max(off[j], off[k]) + 1) pt = null;
    }
    if (pt) res.push(pt);
    else { res.push(A); if (Math.hypot(A.x - B.x, A.y - B.y) > 1e-4) res.push(B); }
  }
  return { verts: res.map(q => vec3(fromPlaneUV(u, v, n, q.x, q.y, planeD))), clip: true, limits };
}

/** Eğri yüz paneli katısı: VF'nin oturduğu eğri gövde yüzü içe `t` kalınlaştırılır; yüz, yüzey kimliğiyle gövde katısında bulunur. */
const _curvedSolidCache = new WeakMap<THREE.BufferGeometry, Map<string, any>>();
async function curvedPanelSolid(
  parent: Shape, vf: VirtualFace, t: number,
  /** Sırada ÖNCE gelen eğri panellerin yüzeyleri: verilirse içbükey eğri komşuda sınır iç yüzeye eğilir (o komşu önce değilse). */ earlierSids?: Set<number>,
  /** Paneli olan komşu yüzeyler: verilirse gönye yalnız karşısında panel olan kırığa uygulanır (fitVertsToBodyEdges ile aynı kural). */ panelSids?: Set<number>,
): Promise<any | null> {
  const solid = parent.replicadShape, geo = parent.geometry;
  const brep = geo?.userData?.brep as BrepTriInfo | undefined;
  if (!solid || !geo || !brep?.keys) return null;
  const { faces, groups } = getFacesAndGroups(geo);
  const hit = matchCurvedFaceGroup(toVector3(vf.center), vfNormal(vf), faces, groups);
  if (!hit) return null;
  // Kalınlaştırma + gövde kesişimi yalnız gövdeye bağlı → gövde mesh'i başına saklanır (elipste ≈ 3 s).
  // Gönye komşuları: bu yüzeye kırıkla bitişik olup paneli bulunan yüzeyler (anahtara yalnız onlar girer — başka yüze panel eklenince saklanan katı düşmesin).
  const sid0 = brep.tri[hit.group.faceIndices[0]];
  // ZİNCİR PANELİ (VF.chain): tıklanan yüz + teğet süren komşuları tek paneldir → sınır kırıkları zincirin DIŞ kenarlarıdır, katı kesitten kurulur.
  const chain0 = chainOfVf(parent, vf), chain = chain0?.sids.has(sid0) ? chain0 : null;
  const own = (s: number) => (chain ? chain.sids.has(s) : s === sid0);
  const mitered = panelSids ? [...new Set(bodyCreases(geo).filter(c => own(c.s[0]) !== own(c.s[1])).map(c => (own(c.s[0]) ? c.s[1] : c.s[0])).filter(s => panelSids.has(s)))].sort() : null;
  const cacheKey = `${groups.indexOf(hit.group)}|${chain ? chain.key : ''}|${t}|${earlierSids ? [...earlierSids].sort().join(',') : '-'}|${mitered ? mitered.join(',') : '*'}`;
  let bucket = _curvedSolidCache.get(geo);
  if (!bucket) { bucket = new Map(); _curvedSolidCache.set(geo, bucket); }
  const cached = bucket.get(cacheKey);
  if (cached) { try { return deepCopyShape(cached); } catch { bucket.delete(cacheKey); } }
  // Teğet sürekli serbest eğri yüzler tek gruptur: anahtar "fA+fB" (Geometry.brepTriInfo).
  const keySet = new Set((brep.keys[brep.tri[hit.group.faceIndices[0]]] ?? '').split('+'));
  const gb = new THREE.Box3();
  for (const fi of hit.group.faceIndices) for (const p of faces[fi]?.vertices ?? []) gb.expandByPoint(p);
  gb.expandByScalar(1);
  const oc = await initReplicad();
  const { cast, measureVolume } = await import('replicad');
  // Uçlar: kalınlaştırılmış yüzün ucu yüzeye diktir; teğet olmayan komşuyla kama boşluk kalır → komşu normali okunur
  // (fitVertsToBodyEdges ile aynı kural): dışbükey + dışa yatıkta uç t·(m·n)/(m·o) uzar, içbükey eğikte komşu katmanın dibine.
  // Sınır yalnız o ucun UZANTISINA uygulanır (prizma eklenmeden önce). Eskiden bütün katıya sonsuz yarım-uzay olarak uygulanıyordu:
  // büyük yayda (yarım daire) panelin uzaktaki kısmı da "komşu katmanın dibinin altında" kalıp kesiliyor, panel yarım çıkıyordu.
  const ends: Array<{ mid: THREE.Vector3; o: THREE.Vector3; ext: number; limit?: EdgeLimit }> = [];
  const trims = new Map<string, { a: THREE.Vector3; b: THREE.Vector3; nb: THREE.Vector3 }>();
  /** EĞİK UÇ: yay kenarı eğik komşuya (eğimli arka yüz) dayanır → kalınlaştırılmış yüzün o ucu düz değildir (aşağıda `stretched`). */
  const tilts: Array<{ o: THREE.Vector3; ext: number }> = [];
  /** Yüzün içbükey sınırı var mı (gövde o kenarın ötesinde sürüyor)? Varsa yüz uzatılmaz: uzantı gövde malzemesinin içinde kalırdı. */
  let concaveEdge = false;
  for (const c of bodyCreases(geo)) {
    if (own(c.s[0]) === own(c.s[1])) continue;   // bu yüzün (zincirin) sınırı değil
    const i: 0 | 1 = own(c.s[0]) ? 0 : 1, j: 0 | 1 = i === 0 ? 1 : 0;
    const n = c.n[i], m = c.n[j];
    const mid = c.a.clone().add(c.b).multiplyScalar(0.5);
    const o = new THREE.Vector3().crossVectors(c.b.clone().sub(c.a), n);
    if (o.lengthSq() < 1e-9) continue;
    o.normalize();
    if (o.dot(mid.clone().sub(c.c[i])) < 0) o.negate();   // yüzün dışına doğru
    const mo = m.dot(o), cn = m.dot(n);
    if (Math.abs(mo) < 0.05) continue;   // teğet / eş-düzlem komşu
    if (mo < 0) concaveEdge = true;
    else if (cn > 0.02 && mo < 0.9995) tilts.push({ o, ext: Math.min((t * cn) / mo + 1, t * 6 + 2) });
    // Dışbükey dik komşuda uç zaten komşu yüzde; içbükey dik komşuda uç t uzar. Dik birleşimde (m·n > STEEP_JOIN·m·o) uzatma
    // incecik kama verirdi → uzatılmaz, iki panel sıraya göre birleşir.
    if (cn > MITER_COS && (!mitered || mitered.includes(c.s[j]))) {
      // Gönye (yalnız komşu yüzde panel varsa): içbükeyde uç açıortaya kadar uzar (sınır yalnız uzantıya); dışbükeyde ucun açıortayın ötesindeki kısmı YEREL kesilir.
      const mt = miterOf(c.a, n, m, mo, cn, t);
      if (mo < 0) ends.push({ mid, o, ext: mt.ext, limit: mt.limit });
      else {
        const d3 = c.b.clone().sub(c.a).normalize(), k = `${mt.limit.m.x.toFixed(4)},${mt.limit.m.y.toFixed(4)},${mt.limit.m.z.toFixed(4)}|${mt.limit.d.toFixed(2)}|${d3.x.toFixed(3)},${d3.y.toFixed(3)},${d3.z.toFixed(3)}`;
        const tr = trims.get(k);
        if (!tr) trims.set(k, { a: c.a.clone(), b: c.b.clone(), nb: mt.limit.m });
        else for (const p of [c.a, c.b]) {   // aynı kırığın mesh parçaları tek kesicide toplanır
          const ab = tr.b.clone().sub(tr.a), L2 = ab.lengthSq() || 1, s = p.clone().sub(tr.a).dot(ab) / L2;
          if (s < 0) tr.a.copy(p); else if (s > 1) tr.b.copy(p);
        }
      }
    } else if (mo > 0) { if (cn > 0.02 && cn <= mo * STEEP_JOIN) ends.push({ mid, o, ext: Math.min((t * cn) / mo + 1, t * 6 + 2) }); }
    else {
      const dip = earlierSids && c.curved[j] && !earlierSids.has(c.s[j]) ? curvedLimitDip(geo, c.s[j], c.a, c.b.clone().sub(c.a).normalize(), m, o, t) : null;
      ends.push({ mid, o, ext: Math.min(Math.max((t * (1 + Math.max(0, -cn))) / -mo, dip ? dip.reach : 0) + 1, t * 6 + 2), limit: { m: m.clone(), d: m.dot(c.a) - t, dip } });
    }
  }
  /** Parçanın düz uç yüzlerinden, uzatılması gereken sınır kenarına oturanlar teğet yönde prizmalanıp parçaya eklenir. */
  const extendEnds = async (piece: any): Promise<any> => {
    if (!ends.length) return piece;
    let res = piece;
    for (const face of piece.faces as any[]) {
      try {
        // Yalnız DÜZ uç yüz uzatılır. Düz olmayan ucu (eğik komşu) prizmalayıp eklemek denendi ve geri alındı: panel 2 sn → 10 sn, ondan
        // kesilen her komşu da birkaç kat yavaş kuruluyordu ("sayfa yanıt vermiyor"). O uç kalınlaştırmadan ÖNCE çözülür (`stretched`).
        if (String(face.geomType) !== 'PLANE') continue;
        const nv = face.normalAt(), fn = new THREE.Vector3(nv.x, nv.y, nv.z).normalize();
        const cv = face.center, fc = new THREE.Vector3(cv.x, cv.y, cv.z);
        const bb = face.boundingBox.bounds as number[][];
        const box = new THREE.Box3(new THREE.Vector3(...bb[0]), new THREE.Vector3(...bb[1])).expandByScalar(1);
        let best: (typeof ends)[number] | null = null;
        for (const e of ends) {
          if (Math.abs(fn.dot(e.o)) < 0.99 || Math.abs(e.mid.clone().sub(fc).dot(e.o)) > 0.5 || !box.containsPoint(e.mid)) continue;
          if (!best || e.ext > best.ext) best = e;
        }
        if (!best) continue;
        const pb = new oc.BRepPrimAPI_MakePrism_1(face.wrapped, new oc.gp_Vec_4(best.o.x * best.ext, best.o.y * best.ext, best.o.z * best.ext), false, true);
        pb.Build(new oc.Message_ProgressRange_1());
        let prism: any = cast(pb.Shape());
        if (best.limit) { try { prism = await applyEdgeLimit(prism, best.limit, !!best.limit.dip); } catch { /* sınır kesilemedi → uzantı gövdeyle kesilir */ } }
        const grown = res.fuse(prism);
        if (measureVolume(grown) > measureVolume(res)) res = grown;
      } catch { /* bu uç uzatılamadı */ }
    }
    return res;
  };
  /** EĞİK UCU OLAN YÜZ, kalınlaştırılmadan önce o yönde UZATILIR: aynı yüzeyin parametre dikdörtgeni (uç yönünde `ext` taşırılmış) yüz
   *  olarak kurulur, kalınlaşan katının fazlası sondaki gövde kesişiminde eğik yüzde DÜZ kesilir. Uzatılmayan yüzde uç, yüzeye dik inen
   *  cetvelli yüzeydi: iç yüzeyde komşuyla arada kama boşluk kalıyor, sonradan gelen dikme o boşluğa diş olarak uzanıyordu (boyu bombe
   *  panelin altı yerine gövde yüzüne kadar ölçülüyordu). Yalnız bütün sınırları dışbükey olan yüzde: dikdörtgenin fazlası gövdenin DIŞINDA
   *  kalır, kesişim onu atar. null = uzatılmaz (eğik uç yok / yüzey o yönde düz ilerlemiyor / yüz kurulamadı) → yüzün kendisi kalınlaşır. */
  const stretched = (face: Face): unknown => {
    if (!tilts.length || concaveEdge) return null;
    try {
      const { uMin, uMax, vMin, vMax } = face.UVBounds;
      if (![uMin, uMax, vMin, vMax].every(Number.isFinite) || !(uMax - uMin > 1e-9) || !(vMax - vMin > 1e-9)) return null;
      const at = (a: number, b: number) => { const q = face.pointOnSurface(a, b); return new THREE.Vector3(q.x, q.y, q.z); };
      const lo = [uMin, vMin], hi = [uMax, vMax];
      let grew = false;
      for (const k of [0, 1] as const) {
        // Parametre yönü uzayda DÜZ ilerliyor mu (öteleme yüzeyinin doğrultusu / silindirin ekseni)? Yay yönünde uzatma yapılmaz.
        const p0 = k ? at(0.5, 0) : at(0, 0.5), p1 = k ? at(0.5, 1) : at(1, 0.5), pm = at(0.5, 0.5), d = p1.clone().sub(p0), L = d.length();
        if (!(L > 1) || pm.distanceTo(p0.clone().add(p1).multiplyScalar(0.5)) > 1e-3 * L) continue;
        d.multiplyScalar(1 / L);
        const perMm = (hi[k] - lo[k]) / L;
        for (const e of tilts) {
          const c = e.o.dot(d);
          if (Math.abs(c) < 0.9) continue;
          if (c > 0) hi[k] = Math.max(hi[k], (k ? vMax : uMax) + e.ext * perMm); else lo[k] = Math.min(lo[k], (k ? vMin : uMin) - e.ext * perMm);
          grew = true;
        }
      }
      if (!grew) return null;
      const mf = new oc.BRepBuilderAPI_MakeFace_14(oc.BRep_Tool.Surface_2(face.wrapped), lo[0], hi[0], lo[1], hi[1], 1e-6);
      try {
        if (!mf.IsDone()) return null;
        const f = mf.Face();
        f.Orientation_2(face.wrapped.Orientation_1());   // içe doğru yön yüzünkiyle aynı kalsın
        return f;
      } finally { mf.delete(); }
    } catch { return null; }
  };
  let out: any = null, fi = 0;
  if (chain) {
    // Zincir tek katıdır: kesit çizgisi içe `t` ötelenir (runShell). Yüz yüz kalınlaştırıp kaynatmak kırıkta kama boşluk bırakırdı.
    // Eğik uç (eğimli üst / alt komşu): kabuk süpürme ekseninde taşırılır, fazlasını sondaki gövde kesişimi eğik yüzde düz keser.
    try {
      const pad = tilts.length && !concaveEdge ? Math.max(...tilts.map(x => x.ext)) : 0;
      const shell = await runShell(parent, chain.run, -t, pad);
      if (shell) out = await extendEnds(shell);
    } catch (e) { console.warn('[YAGO][MOTOR] eğri yüz zinciri tek katı kurulamadı, tıklanan yüz kalınlaştırılıyor:', errMsg(e)); }
  }
  if (!out) for (const face of solid.faces as any[]) {
    fi++;
    const type = String(face.geomType);
    if (type === 'PLANE' || !keySet.has(surfaceKeyOf(oc, face, type, fi))) continue;
    try {
      const b = face.boundingBox.bounds as number[][];
      if (!gb.intersectsBox(new THREE.Box3(new THREE.Vector3(...b[0]), new THREE.Vector3(...b[1])))) continue;   // aynı silindirin başka yaması
      const wide = stretched(face);
      let piece: Shape3D | null = null;
      for (const src of wide ? [wide, face.wrapped] : [face.wrapped]) {
        for (const off of [-t, t]) {   // içe doğru = yüz normalinin tersi; ters dönen yüzde hacim negatif çıkar → öbür işaret
          const mk = new oc.BRepOffsetAPI_MakeThickSolid();
          try {
            mk.MakeThickSolidBySimple(src, off);
            const made = deepCopyShape(cast(mk.Shape())) as Shape3D;   // gövde yüzünün TShape'ini paylaşmasın (panelin kesimleri gövdeyi kirletirdi)
            if (measureVolume(made) > 1) { piece = made; break; }
          } catch { /* bu işaretle kalınlaşmadı */ } finally { mk.delete(); }
        }
        if (piece) break;   // uzatılmış yüz kalınlaşmadıysa yüzün kendisi denenir
      }
      if (!piece) continue;
      const grown = await extendEnds(piece);
      out = out ? out.fuse(grown) : grown;
    } catch { /* yüz okunamadı */ }
  }
  if (!out) return null;
  for (const tr of trims.values()) {
    try {
      const tool = await localLimitTool(tr.a, tr.b, tr.nb, t * 2 + 4);
      if (tool) { const cut = out.cut(tool); assertBounds(cut); out = cut; }
    } catch { /* gönye kesilemedi → uç sıraya göre kesilir */ }
  }
  out = await intersectWithBody(out, parent, false);
  bucket.set(cacheKey, out);
  return deepCopyShape(out);
}

/* ───────── SONRADAN BÖLÜNMÜŞ PANEL (VirtualFace.split · ModuleTools › Panel bölme) ─────────
   Goker, 31 Ara 2026: "bir paneli sonradan bölmeye ihtiyacım var … asıl oval bükülmüş panellerde lazım; bükülmüş panelin mesafesinden sanal bir
   çizgi götürerek bölünecek yeri seçeyim." Parça sıradan bir paneldir (kendi VF'si, satırı, sırası, adımları).
     · DÜZ panel  bölge düzeyinde: bölünmemiş bölge çözülür, parçanın payına kırpılır (Geometry.applySplitSpans). Levha büyütülüyor / kenarları
       uzatılıyorsa aynı çizgide yarım-uzayla da kesilir (cutBySplitLines).
     · EĞRİ panel katı düzeyinde: bütün katı (curvedPanelSolid, gövdeye ve önce gelen kardeşlere sığdırılmış) kesit çizgisinin YAY BOYUNA göre
       şerit prizmasıyla kesilir — kesim yüzeye diktir, ölçü açınım (kesim) ölçüsüdür. Süpürme ekseninde kesim düz düzlemdir. */
async function cutBySplitLines(rp: OccShape, vf: VirtualFace): Promise<OccShape> {
  let out = rp;
  for (const l of vf.splitRegen?.lines ?? []) {
    try {
      const n = toVector3(l.n).normalize(), half = await halfSpaceSlab(toVector3(l.p), n, n, 100000);
      const cut = half ? out.cut(half) : out;
      assertBounds(cut); out = cut;
    } catch (e) { console.warn('[YAGO][BÖLME] levha bölme çizgisinde kesilemedi:', vf.id, errMsg(e)); }
  }
  return out;
}
/** Eğri panelin (zincir ya da tek yüzey) kesit çizgisi; çift eğrilikli yüzde yok. */
export function curvedRunOfVf(parent: Shape, vf: VirtualFace): DoorRun | null {
  return chainOfVf(parent, vf)?.run ?? doorRunAt(parent, vf.center as Vec3, false);
}
/** Katının kesit çizgisindeki payı: yay boyu, süpürme ekseni ve yüzeyden uzaklık (− içeri) aralıkları — ağ köşelerinden. */
export function runExtentOf(run: DoorRun, geo: THREE.BufferGeometry): { s: [number, number]; w: [number, number]; off: [number, number] } | null {
  const pts = uniqueMeshPoints(geo);
  if (!pts.length) return null;
  const r = { s: [Infinity, -Infinity], w: [Infinity, -Infinity], off: [Infinity, -Infinity] } as { s: [number, number]; w: [number, number]; off: [number, number] };
  const put = (k: [number, number], x: number) => { if (x < k[0]) k[0] = x; if (x > k[1]) k[1] = x; };
  for (const q of pts) { const p = vec3(q), near = runNearest(run, p); put(r.s, near.s); put(r.w, p[run.e]); put(r.off, near.off); }
  // Çevreyi saran (halka) panel: dikişteki köşeler tek uca düşer (s = L), öbür uç bir ağ adımı içeride görünür → pay tam çevredir.
  if (run.closed && r.s[0] < run.L * 0.02 && r.s[1] > run.L * 0.98) r.s = [0, run.L];
  return r;
}
/** Parçanın şerit çokgeni (kesit düzleminde): s0 … s1 arası, yüzeyden d0 … d1; açık uç (`open`) kesit çizgisinin ucundan teğet yönde uzatılır
 *  (panelin komşu yüze uzatılmış / gönyeli ucu parçada kalsın). Kesilen uçlar tam s'de, yüzeye dik. */
export function splitBandOf(run: DoorRun, s0: number, s1: number, d0: number, d1: number, open0: boolean, open1: boolean, reach: number): Array<{ x: number; y: number }> {
  const outer = runOffset(run, s0, s1, d1), inner = runOffset(run, s0, s1, d0), n = run.pts.length;
  const ext = (list: Array<{ x: number; y: number }>, at: 'head' | 'tail', a: { x: number; y: number }, b: { x: number; y: number }) => {
    const dx = a.x - b.x, dy = a.y - b.y, l = Math.hypot(dx, dy) || 1, q = at === 'head' ? list[0] : list[list.length - 1];
    const p = { x: q.x + (dx / l) * reach, y: q.y + (dy / l) * reach };
    if (at === 'head') list.unshift(p); else list.push(p);
  };
  if (!run.closed && n >= 2) {
    if (open0) { ext(outer, 'head', run.pts[0], run.pts[1]); ext(inner, 'head', run.pts[0], run.pts[1]); }
    if (open1) { ext(outer, 'tail', run.pts[n - 1], run.pts[n - 2]); ext(inner, 'tail', run.pts[n - 1], run.pts[n - 2]); }
  }
  return [...outer, ...inner.reverse()];
}
const _curvedSplitCache = new Map<string, { sig: string; rp: OccShape }>();
sceneCaches.add(_curvedSplitCache);
async function curvedSplitPiece(rp: OccShape, parent: Shape, vf: VirtualFace, t: number): Promise<OccShape> {
  const spans = vf.split?.spans ?? [];
  try {
    const run = curvedRunOfVf(parent, vf), whole = run ? meshOf(rp) : null, ex = run && whole ? runExtentOf(run, whole) : null;
    if (!run || !ex) return rp;
    // Kesim yeri kesit çizgisinin KENDİ ucundan ölçülür (yay: 0 … L · süpürme: yüzün iki ucu) — parçaların sırası farklı olsa da (biri yan
    // panele dayanır, öteki geçer) kesim aynı yerdedir. Parçada en az 1 mm kalır (`mine` = bu katının payı).
    const pick = (kind: 'arc' | 'sweep', r: [number, number], mine: [number, number]): { lo?: number; hi?: number } => {
      const sp = spans.find(x => x.dir === kind);
      if (!sp || mine[1] - mine[0] < 2.5) return {};
      const pos = (a: { from: 'min' | 'max'; at: number }) => Math.min(mine[1] - 1, Math.max(mine[0] + 1, a.from === 'min' ? r[0] + a.at : r[1] - a.at));
      return { ...(sp.lo ? { lo: pos(sp.lo) } : {}), ...(sp.hi ? { hi: pos(sp.hi) } : {}) };
    };
    const a = pick('arc', [0, run.L], ex.s), w = pick('sweep', [run.w0, run.w1], ex.w);
    if (a.lo === undefined && a.hi === undefined && w.lo === undefined && w.hi === undefined) return rp;
    const sig = `${meshSignature(whole!)}|${[a.lo, a.hi, w.lo, w.hi].map(x => (x === undefined ? '-' : x.toFixed(3))).join(',')}|${t}`;
    const hit = _curvedSplitCache.get(vf.id);
    if (hit && hit.sig === sig) { try { return deepCopyShape(hit.rp); } catch { _curvedSplitCache.delete(vf.id); } }
    const { measureVolume } = await import('replicad');
    const reach = t * 6 + 20, pad = 3, W0 = w.lo ?? ex.w[0] - 50, W1 = w.hi ?? ex.w[1] + 50;
    const n: Vec3 = [0, 0, 0]; n[run.e] = 1;
    const prism = (s0: number, s1: number, open0: boolean, open1: boolean) =>
      createPanelFromVirtualFace(splitBandOf(run, s0, s1, ex.off[0] - pad, ex.off[1] + pad, open0, open1, reach).map(p => runTo3(run, p, W1)), n, W1 - W0, 0);
    // ÇEVREYİ SARAN yüz (yuvarlak / oval ada): alt kesim üst kesimden ilerideyse parça DİKİŞİ aşar → dikişin iki yanındaki paylar kaynatılır
    // (tek katı; dikişte çizgi kalmaz). Halkada iki kesim iki parça verir — dikiş üçüncü bir ek olmaz.
    const wrap = run.closed && a.lo !== undefined && a.hi !== undefined && a.lo > a.hi + 0.5;
    const piece: OccShape = wrap
      ? deepCopyShape(rp).intersect(await prism(a.lo!, run.L, false, false)).fuse(deepCopyShape(rp).intersect(await prism(0, a.hi!, false, false)))
      : rp.intersect(await prism(a.lo ?? 0, a.hi ?? run.L, a.lo === undefined, a.hi === undefined));
    if (!(measureVolume(piece) > 1)) { console.warn('[YAGO][BÖLME] eğri panel parçası boş çıktı, panel bütün bırakıldı:', vf.id); return rp; }
    assertBounds(piece);
    if (_curvedSplitCache.size > 200) _curvedSplitCache.clear();
    _curvedSplitCache.set(vf.id, { sig, rp: deepCopyShape(piece) });
    return piece;
  } catch (e) { console.warn('[YAGO][BÖLME] eğri panel bölünemedi, panel bütün bırakıldı:', vf.id, errMsg(e)); return rp; }
}

/* ───────── SONRADAN BÜKÜLEN DÜZ PANEL (VirtualFace.bend · ModuleTools › Panel bükme) ─────────
   Goker, 31 Ara 2026: "düz bir paneli sonradan bükebileyim … büküm noktasını seçeyim ve bir ölçüde çekiştireyim; ölçü ile ya da bir noktaya
   tıklayarak snap ile bükebileyim. 2. mod bükümün çizerek olsun, sketch ile." Kararları: panel YAY (bombe) olur — seçilen nokta çekilir, panel iki
   ucundan ve o noktadan geçer · UÇLAR YERİNDE KALIR (komşularına dayalı kalır; kesim boyu = açınım uzar).
     · Panel DÜZ çözülür: bölgesi, bölünmesi, taşıma / döndürme / extrude adımları düz paneldeki gibidir. Katı en son bükülür:
         bükülmüş katı = ŞERİT (kesit çizgisi + panelin kalınlığı, büküm yönüne dik eksende süpürülmüş) ∩ düz panelin geniş yüzünün uzun prizması.
       Panelin düz düzlemdeki izdüşümü değişmez → uç yüzleri eski yerinde ve eski düzleminde kalır, dış hattı (çentik, pah, bölme) korunur.
     · KESİT ÇİZGİSİ panelin DIŞ yüzüdür (gövde yüzündeki yüz); malzeme çizginin içe bakan yanındadır, kalınlık sabittir (yay yay kalır: silindir
       yüz → kesim ölçüsü açınımdan okunur, PanelSchematics.curvedPanelDims). Çizgi iki ucunda teğet yönde uzatılır, fazlasını prizma atar.
     · Panele `parameters.curved` yazılır: uygulamanın geri kalanı onu eğri yüz paneli gibi görür (bölge damgalamaz; düz levha sayan her yer atlar).
     · KOMŞULAR: sırada SONRA gelen panel bükülmüş panelin İÇ yüzünde biter — dışa bombede oraya kadar uzar, içe bombede kesilir
       (`fitToBentSibling`: kesici = şerit + şeridin dışında kalan her şey). Sırada ÖNCE gelen panel yerinde kalır, bükülen panel ondan kesilir. */
export type BendSeg = { a: P2; b: P2; /** yay: merkez + dönüş yönü (saat yönünün tersi) */ c?: P2; ccw?: boolean };
/** Çözülmüş kesit çizgisi: x = panelin alt ucundan büküm yönünde mm (0 … len), y = dış yüzden dışa mm. `r` = yay kipinde dış yüzün yarıçapı. */
export interface BendPath { segs: BendSeg[]; yMin: number; yMax: number; arc: number; r?: number }
const TAU2 = Math.PI * 2, ccwSweep = (a0: number, a1: number): number => { const d = (((a1 - a0) % TAU2) + TAU2) % TAU2; return d < 1e-9 ? TAU2 : d; };
const segR = (s: BendSeg): number => (s.c ? Math.hypot(s.a.x - s.c.x, s.a.y - s.c.y) : 0);
/** Yay parçasının başlangıç açısı ve işaretli süpürmesi. */
const segSweep = (s: BendSeg): { a0: number; sw: number } => {
  const a0 = Math.atan2(s.a.y - s.c!.y, s.a.x - s.c!.x), a1 = Math.atan2(s.b.y - s.c!.y, s.b.x - s.c!.x);
  return { a0, sw: s.ccw ? ccwSweep(a0, a1) : -ccwSweep(a1, a0) };
};
const segLen = (s: BendSeg): number => (s.c ? segR(s) * Math.abs(segSweep(s).sw) : Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y));
/** Parçanın k (0 … 1) yerindeki noktası, `off` kadar İÇE (malzeme yanına = gidiş yönünün sağına) ötelenmiş; `n` = o yerdeki iç normal, `t` = teğet. */
export function bendSegAt(s: BendSeg, k: number, off = 0): { p: P2; n: P2; t: P2 } {
  if (!s.c) {
    const l = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) || 1, t = { x: (s.b.x - s.a.x) / l, y: (s.b.y - s.a.y) / l }, n = { x: t.y, y: -t.x };
    return { p: { x: s.a.x + (s.b.x - s.a.x) * k + n.x * off, y: s.a.y + (s.b.y - s.a.y) * k + n.y * off }, n, t };
  }
  const { a0, sw } = segSweep(s), th = a0 + sw * k, r = segR(s), cs = Math.cos(th), sn = Math.sin(th), sg = s.ccw ? 1 : -1;
  const rr = r + sg * off;
  return { p: { x: s.c.x + cs * rr, y: s.c.y + sn * rr }, n: { x: cs * sg, y: sn * sg }, t: { x: -sn * sg, y: cs * sg } };
}
/** Büküm noktasının panelin alt ucundan yeri (mm). */
export const bendAtOf = (bend: Pick<PanelBend, 'at'>, len: number): number => {
  const a = bend.at, x = !a || a.from === 'mid' ? len / 2 : a.from === 'min' ? a.at : len - a.at;
  return Math.min(len - 1, Math.max(1, x));
};
/** REFERANS NOKTALARI (büküm adımları): panelin alt ucundan `x` mm, düz panelden `y` mm; x sırasıyla. `i` = `pts`'teki sıra (eski tek noktalı
 *  kayıtta 0). Aynı yere (0,5 mm) düşen iki noktadan sonra yazılan geçerlidir. */
export function bendPointsOf(bend: Pick<PanelBend, 'at' | 'pull' | 'pts'>, len: number): Array<{ x: number; y: number; i: number }> {
  const list: BendPoint[] = bend.pts ?? (bend.pull !== undefined || bend.at ? [{ from: bend.at?.from ?? 'mid', at: bend.at?.at ?? 0, pull: bend.pull ?? 0 }] : []);
  const out: Array<{ x: number; y: number; i: number }> = [];
  list.forEach((p, i) => {
    const x = bendAtOf({ at: p }, len), j = out.findIndex(o => Math.abs(o.x - x) < 0.5);
    if (j >= 0) out[j] = { x, y: p.pull, i }; else out.push({ x, y: p.pull, i });
  });
  return out.sort((a, b) => a.x - b.x);
}
/** A'dan `T` teğetiyle çıkıp B'ye varan yay (teğet kirişe paralelse doğru). */
function arcFrom(A: P2, T: P2, B: P2): BendSeg {
  const vx = B.x - A.x, vy = B.y - A.y, k = vx * -T.y + vy * T.x, l2 = vx * vx + vy * vy;
  if (Math.abs(k) < 1e-7 * Math.sqrt(l2)) return { a: A, b: B };
  const rho = l2 / (2 * k);
  return { a: A, b: B, c: { x: A.x - T.y * rho, y: A.y + T.x * rho }, ccw: rho > 0 };
}
/** İKİ YAYLI GEÇİŞ (biarc): P'den T0 teğetiyle çıkar, Q'ya T1 teğetiyle varır; iki yay birleşim noktasında teğettir. Dört uç aynı çemberdeyse
 *  iki yay da o çemberdir (tek noktalı büküm = tek yay sonucu değişmez). */
function biarc(P: P2, T0: P2, Q: P2, T1: P2): BendSeg[] {
  const vx = Q.x - P.x, vy = Q.y - P.y, vv = vx * vx + vy * vy, vt = vx * (T0.x + T1.x) + vy * (T0.y + T1.y), den = 2 * (1 - (T0.x * T1.x + T0.y * T1.y));
  let d: number;
  if (den < 1e-9) { const q = 4 * (vx * T1.x + vy * T1.y); d = Math.abs(q) < 1e-9 ? NaN : vv / q; }
  else d = (-vt + Math.sqrt(vt * vt + den * vv)) / den;
  if (!(d > 1e-6) || !isFinite(d)) return [{ a: P, b: Q }];
  const J: P2 = { x: (P.x + d * T0.x + Q.x - d * T1.x) / 2, y: (P.y + d * T0.y + Q.y - d * T1.y) / 2 };
  const s1 = arcFrom(P, T0, J), back = arcFrom(Q, { x: -T1.x, y: -T1.y }, J);
  return [s1, { a: J, b: Q, ...(back.c ? { c: back.c, ccw: !back.ccw } : {}) }];
}
/** Çizginin `off` kadar İÇE ötelenmiş paraleli = bükülmüş panelin üstüne yaslanan panelin dış yüzü, o panelin KENDİ dış yüzüne göre (y + off).
 *  Yay aynı merkezle daralır / genişler; sola dönen köşede iç yan açılır → köşe çevresinde `off` yarıçaplı yay; sağa dönen köşede iki doğru
 *  kesişim yerinde budanır. */
function offsetBendSegs(segs: BendSeg[], off: number): BendSeg[] | string {
  const up = (p: P2): P2 => ({ x: p.x, y: p.y + off }), out: BendSeg[] = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s.c && !s.ccw && segR(s) - off < 2) return 'The bend is too tight for the panel lying on this one';
    const seg: BendSeg = { a: up(bendSegAt(s, 0, off).p), b: up(bendSegAt(s, 1, off).p), ...(s.c ? { c: up(s.c), ccw: s.ccw } : {}) };
    const prev = out[out.length - 1], ps = segs[i - 1];
    if (prev && ps) {
      const e = bendSegAt(ps, 1), f = bendSegAt(s, 0), turn = e.t.x * f.t.y - e.t.y * f.t.x;
      if (turn > 0.009) out.push({ a: prev.b, b: seg.a, c: up(s.a), ccw: true });
      else if (turn < -0.009 && !prev.c && !seg.c) {
        const dx = prev.b.x - prev.a.x, dy = prev.b.y - prev.a.y, ex = seg.b.x - seg.a.x, ey = seg.b.y - seg.a.y, den = dx * ey - dy * ex;
        if (Math.abs(den) > 1e-9) {
          const k = ((seg.a.x - prev.a.x) * ey - (seg.a.y - prev.a.y) * ex) / den, X = { x: prev.a.x + dx * k, y: prev.a.y + dy * k };
          prev.b = X; seg.a = X;
        }
      } else if (Math.abs(turn) <= 0.009) seg.a = prev.b;
    }
    out.push(seg);
  }
  return out.filter(g => segLen(g) > 0.02);
}
/** Kesit çizgisi (`len` = panelin büküm yönündeki boyu, `t` = kalınlık). Metin = neden bükülemediği (kullanıcıya gösterilir); null = panel düz.
 *  `off` > 0: çizginin o kadar içe ötelenmişi (bükülmüş panelin üstüne yaslanan panel; `len` o panelin boyudur, bkz. `bentVfOf`). */
export function bendPath(bend: PanelBend, len: number, t: number, off = 0): BendPath | string | null {
  if (!(len > 4)) return 'This panel is too short to bend';
  let segs: BendSeg[] = [], r: number | undefined;
  if (bend.shapes?.length) {
    const k = bend.len && bend.len > 1 ? len / bend.len : 1, sc = (p: P2): P2 => ({ x: p.x * k, y: p.y * k }), pool: BendSeg[] = [];
    for (const sh of bend.shapes) {
      if (isClosedShape(sh)) continue;
      const prims = primsOf(sh);
      if (prims.some(p => p.k === 'e')) { const pts = tessellate(sh, Math.PI / 90); for (let i = 0; i + 1 < pts.length; i++) pool.push({ a: sc(pts[i]), b: sc(pts[i + 1]) }); continue; }
      for (const p of prims) {
        if (p.k === 's') pool.push({ a: sc(p.a), b: sc(p.b) });
        else if (p.k === 'a') {
          const at = (th: number): P2 => sc({ x: p.c.x + Math.cos(th) * p.r, y: p.c.y + Math.sin(th) * p.r });
          pool.push({ a: at(p.a0), b: at(p.a0 + p.sw), c: sc(p.c), ccw: p.sw > 0 });
        }
      }
    }
    const live = pool.filter(s => segLen(s) > 0.05);
    if (!live.length) return 'Draw the bend line first';
    // Zincir: panelin alt ucuna en yakın uçtan başlar, uç uca değen parçalarla sürer.
    const d2 = (p: P2, q: P2) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2, flip = (s: BendSeg): BendSeg => ({ a: s.b, b: s.a, ...(s.c ? { c: s.c, ccw: !s.ccw } : {}) });
    let bi = 0, bd = Infinity, bf = false;
    live.forEach((s, i) => { for (const f of [false, true]) { const d = d2(f ? s.b : s.a, { x: 0, y: 0 }); if (d < bd) { bd = d; bi = i; bf = f; } } });
    let cur = live.splice(bi, 1)[0]; if (bf) cur = flip(cur);
    segs.push(cur);
    for (;;) {
      const end = segs[segs.length - 1].b, j = live.findIndex(s => d2(s.a, end) < 0.25 || d2(s.b, end) < 0.25);
      if (j < 0) break;
      const s = live.splice(j, 1)[0], nx = d2(s.a, end) <= d2(s.b, end) ? s : flip(s);
      segs.push({ ...nx, a: end });
    }
    if (live.length) return 'The bend line must be one continuous line from one end of the panel to the other';
    if (!(segs[segs.length - 1].b.x > segs[0].a.x + 1)) return 'Draw the bend line along the panel, from one end to the other';
  } else {
    const pts = bendPointsOf(bend, len);
    if (!pts.some(q => Math.abs(q.y) >= 0.05)) return null;
    /* Goker, 1 Oca 2027: "seçilen yerden ittirerek bükmüyor, panelin her zaman ortasından büküyor … alttan 200 de alsam 400 de desem büküm aynı
       oluyor." (Üç noktadan geçen tek çember hep ortaya göre simetriktir: tepe ortada kalıyordu.) Artık büküm SEÇİLEN YERDEN itilir:
         · Referans noktası komşularına göre tepe / çukur ise (iki yanındaki eğimler ters işaretli ya da biri sıfır) oradaki teğet panele
           PARALELdir → bombe tam o yerde en yüksektir, ötesine taşmaz. Tek noktada: uçtan noktaya bir yay, noktadan öbür uca bir yay
           (nokta ortadaysa ikisi aynı çember = eski sonuç).
         · İki komşusunun arasında kalan (yükselişin / inişin ortasındaki) noktada eğim, iki yandaki eğimin ağırlıklı harmonik ortalamasıdır
           (biçim koruyan kural: çizgi noktaların dışına taşmaz).
         · Uç aralıkları tek yay (uçta teğet serbest), ara aralıklar iki yaylı geçiş → çizgi her yerde teğet süreklidir. */
    const P: P2[] = [{ x: 0, y: 0 }, ...pts.map(q => ({ x: q.x, y: q.y })), { x: len, y: 0 }], n = P.length, T: P2[] = [];
    for (let i = 1; i < n - 1; i++) {
      const h0 = P[i].x - P[i - 1].x, h1 = P[i + 1].x - P[i].x, d0 = (P[i].y - P[i - 1].y) / h0, d1 = (P[i + 1].y - P[i].y) / h1;
      const m = d0 * d1 <= 1e-12 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1), l = Math.hypot(1, m);
      T[i] = { x: 1 / l, y: m / l };
    }
    const head = arcFrom(P[1], { x: -T[1].x, y: -T[1].y }, P[0]);
    segs.push({ a: P[0], b: P[1], ...(head.c ? { c: head.c, ccw: !head.ccw } : {}) });
    for (let i = 1; i + 2 < n; i++) segs.push(...biarc(P[i], T[i], P[i + 1], T[i + 1]));
    segs.push(arcFrom(P[n - 2], T[n - 2], P[n - 1]));
    segs = segs.filter(sg => segLen(sg) > 0.05);
    // Art arda gelen AYNI çemberin yayları tek yaydır (nokta ortadayken iki yarım = eski tek yay): yüzey ek yersiz kalır, katı kesimleri sağlam.
    for (let i = segs.length - 1; i > 0; i--) {
      const p0 = segs[i - 1], p1 = segs[i];
      if (p0.c && p1.c && p0.ccw === p1.ccw && Math.hypot(p0.c.x - p1.c.x, p0.c.y - p1.c.y) < 1e-4 * Math.max(1, segR(p0)) && Math.abs(segSweep(p0).sw) + Math.abs(segSweep(p1).sw) < Math.PI * 0.95) segs.splice(i - 1, 2, { a: p0.a, b: p1.b, c: p0.c, ccw: p0.ccw });
    }
    // Çizgi panel boyunca hep ileri gitmeli: geri dönen (katlanan) çizgiden panel çıkmaz.
    let lastX = -1e-3;
    for (const sg of segs) for (let i = 0; i <= 8; i++) {
      const x = bendSegAt(sg, i / 8).p.x;
      if (x < lastX - 0.02) return pts.length === 1 ? 'The pull is too deep for this place — the panel would fold back. Pull less, or pick a place further from the end'
        : 'These bend points are too close or too deep together — the panel would fold back. Move one, or pull less';
      lastX = Math.max(lastX, x);
    }
    if (segs.length === 1 && segs[0].c) r = segR(segs[0]);
  }
  if (off > 0.01) {
    const o = offsetBendSegs(segs, off);
    if (typeof o === 'string') return o;
    segs = o; r = segs.length === 1 && segs[0].c ? segR(segs[0]) : undefined;
  }
  let yMin = 0, yMax = 0, arc = 0;
  for (const s of segs) {
    if (s.c && !s.ccw && segR(s) - t < 2) return 'The bend is tighter than the panel is thick';
    arc += segLen(s);
    for (let i = 0; i <= 24; i++) { const y = bendSegAt(s, i / 24).p.y; if (y < yMin) yMin = y; if (y > yMax) yMax = y; }
  }
  return { segs, yMin, yMax, arc, r };
}
/** Önizleme / ölçüm için kesit çizgisinin örnek noktaları (`off` kadar içe ötelenmiş). */
export function bendPolyline(path: BendPath, off = 0, step = 8): P2[] {
  const out: P2[] = [];
  for (const s of path.segs) {
    const n = s.c ? Math.max(4, Math.min(96, Math.ceil(segLen(s) / step))) : 1;
    for (let i = out.length ? 1 : 0; i <= n; i++) out.push(bendSegAt(s, i / n, off).p);
  }
  return out;
}
/** Panelin büküm çerçevesi (gövde-yerel, adımlar uygulanmış): N = dış normal, L = büküm yönü, W = süpürme; kapsam düz ağdan. */
export interface BendFrame { N: THREE.Vector3; L: THREE.Vector3; W: THREE.Vector3; x0: number; x1: number; w0: number; w1: number; h0: number; h1: number;
  /** kesit çizgisinin aralığı: panelin kendi boyu; bölünmüş bükülmüş parçada (`bend.of`) BÖLÜNMEMİŞ panelin boyu; bükülmüş panelin üstüne
   *  yaslanan panelde (`bend.ride`) O panelin boyu */ X0: number; X1: number;
  /** yaslanılan bükülmüş panelin düz dış yüzünden bu panelin düz dış yüzüne (mm, içe); kendi bükümünde 0 → `bendPath(…, off)` */ off: number }
export function bendFrameOf(vf: Pick<VirtualFace, 'normal'> & Partial<Pick<VirtualFace, 'bend' | 'split' | 'splitRegen' | 'vertices'>>, dir: Vec3, flat: THREE.BufferGeometry, M: THREE.Matrix4 | null): BendFrame | null {
  const n0 = new THREE.Vector3(...vf.normal).normalize(), l0 = new THREE.Vector3(...dir);
  l0.addScaledVector(n0, -l0.dot(n0));
  if (l0.lengthSq() < 1e-6) return null;
  const N = M ? n0.clone().transformDirection(M) : n0, L = (M ? l0.transformDirection(M) : l0).normalize(), W = new THREE.Vector3().crossVectors(N, L).normalize();
  const pts = uniqueMeshPoints(flat);
  if (pts.length < 4) return null;
  const rx = projRange(pts, L), rw = projRange(pts, W), rh = projRange(pts, N);
  let X0 = rx.min, X1 = rx.max;
  const of = vf.bend?.of, whole = of && vf.split ? (vf.splitRegen?.whole?.length ? vf.splitRegen.whole : vf.vertices) : null;
  if (of && whole?.length) {
    const pr = whole.map(q => { const v = new THREE.Vector3(...q); return (M ? v.applyMatrix4(M) : v).dot(L); });
    X0 = Math.min(...pr) - of.lo; X1 = Math.max(...pr) + of.hi;
  }
  const ride = vf.bend?.ride;
  if (ride) { X0 = ride.x0; X1 = ride.x1; }
  return { N, L, W, x0: rx.min, x1: rx.max, w0: rw.min, w1: rw.max, h0: rh.min, h1: rh.max, X0, X1, off: ride ? Math.max(0, ride.h - rh.max) : 0 };
}
/* ÜSTÜNE YASLANAN PANEL BÜKÜMÜ İZLER — Goker, 1 Oca 2027: "panel bükülünce, bükülmeden önceki yüzüne panel atılınca yeniden bükülmeden önceki
   hali gibi görünüyor." (Bükülmüş panelin yüzüne atılan ikinci panel düz çıkıyor, eski düz panelin yerinde duruyordu: bombeyle arasında boşluk
   kalıyor ya da içe bombede panelin içinden geçiyordu.) Üst üste panel (`stackBaseVfId`; eğimli taban `stackOnPanel` değil) tabanı bükülmüşse
   tabanın çizgisini izler: çizgi aynı çizgidir, iki panelin düz dış yüzleri arasındaki mesafe kadar İÇE ötelenmiştir (yay aynı merkezli) →
   panel tabanın iç yüzüne boşluksuz yaslanır, uçları kendi düz yerinde kalır. Kendi bükümü olan panel kendi bükümünü kullanır.
   Çözülmüş VF döner (`bend.ride` dolu); VF'ye yazılmaz: tabanın bükümü değişince / düzleşince panel kendiliğinden izler. */
const _rideCache = new WeakMap<VirtualFace, { key: string; out: VirtualFace }>();
export function bentVfOf<T extends VirtualFace>(vf: T | undefined | null, vfs: VirtualFace[] = useAppStore.getState().virtualFaces, shapes: Shape[] = useAppStore.getState().shapes, hop = 0): T | undefined {
  if (!vf) return undefined;
  if (vf.bend || !vf.stackBaseVfId || vf.stackOnPanel || hop > 8) return vf;
  const base0 = vfs.find(f => f.id === vf.stackBaseVfId), base = base0 ? bentVfOf(base0, vfs, shapes, hop + 1) : undefined;
  if (!base?.bend || vfNormal(base).dot(vfNormal(vf)) < 0.999) return vf;
  let ride = base.bend.ride;
  if (!ride) {
    const bp = shapes.find(p => p.type === 'panel' && p.parameters?.virtualFaceId === base.id), flat = bp ? footprintGeometry(bp) as THREE.BufferGeometry | undefined : undefined;
    if (!bp?.parameters?._bendBase || !flat?.getAttribute('position')) return vf;   // taban (henüz) bükülmedi / bükülemedi
    const fr = bendFrameOf(base, base.bend.dir, flat, panelStepMatrix(bp));
    if (!fr) return vf;
    ride = { x0: Math.round(fr.X0 * 100) / 100, x1: Math.round(fr.X1 * 100) / 100, h: Math.round(fr.h1 * 100) / 100 };
  }
  const line: PanelBend = { ...base.bend, of: undefined }, key = JSON.stringify(line) + JSON.stringify(ride), hit = _rideCache.get(vf);
  if (hit && hit.key === key) return hit.out as T;
  const out = { ...vf, bend: { ...line, ride } } as T;
  _rideCache.set(vf, { key, out });
  return out;
}
/** Bükülmüş panelin BÜKÜM NOKTALARINDAKİ köşeleri (gövde-yerel): her referans noktasında panelin iki kenarında, dış ve iç yüzde birer nokta.
 *  Taşıma / döndürme referans noktalarına eklenir (Scene.computeRealCorners): yayın ara noktaları köşe sayılmadığından bombenin tepesi
 *  tutulamıyordu. Çizimle bükülmüş panelde çizginin en dış ve en iç yeri. */
export function bendRefPoints(panel: Shape, vfs: VirtualFace[] = useAppStore.getState().virtualFaces): Vec3[] {
  const vf = bentVfOf(vfs.find(f => f.id === panel.parameters?.virtualFaceId), vfs), bend = vf?.bend, flat = footprintGeometry(panel) as THREE.BufferGeometry | undefined;
  if (!vf || !bend || !panel.parameters?._bendBase || !flat?.getAttribute('position')) return [];
  const fr = bendFrameOf(vf, bend.dir, flat, panelStepMatrix(panel));
  if (!fr) return [];
  const len = fr.X1 - fr.X0, t = fr.h1 - fr.h0, path = bendPath(bend, len, t, fr.off);
  if (!path || typeof path === 'string') return [];
  const outer = bendPolyline(path, 0, 2), inner = bendPolyline(path, t, 2);
  let xs = bend.shapes?.length ? [] : bendPointsOf(bend, len).map(q => q.x);
  if (!xs.length) { let hi = 0, lo = 0; outer.forEach((q, i) => { if (q.y > outer[hi].y) hi = i; if (q.y < outer[lo].y) lo = i; }); xs = [...new Set([outer[hi].x, outer[lo].x])]; }
  const out: Vec3[] = [];
  for (const x of xs) {
    if (x + fr.X0 < fr.x0 - 0.5 || x + fr.X0 > fr.x1 + 0.5) continue;   // bölünmüş parçada: nokta bu parçanın dışında
    let i = 0; for (let k = 1; k < outer.length; k++) if (Math.abs(outer[k].x - x) < Math.abs(outer[i].x - x)) i = k;
    for (const q of [outer[i], inner[Math.min(i, inner.length - 1)]]) for (const w of [fr.w0, fr.w1])
      out.push(vec3(new THREE.Vector3().addScaledVector(fr.L, fr.X0 + q.x).addScaledVector(fr.N, fr.h1 + q.y).addScaledVector(fr.W, w)));
  }
  return out;
}
/** Bükülmüş panelin sonra gelen komşular için kesicisi: şerit + şeridin DIŞINDA kalan her şey (panelin düz izdüşümünün içinde). */
interface BendCut {
  cutter: OccShape; tall: OccShape; N: Vec3; h1: number; /** bükülmüş katının N'deki en derin yeri */ lo: number; yMax: number;
  /** çerçeve ve çizgi (kanal / delik / komşu hesapları) */ L: Vec3; W: Vec3; X0: number; len: number; t: number; path: BendPath;
  /** iç yüzden `enter` kadar İÇERİ giren komşunun (kanallı arkalık) kesicisi */ cutterAt: (enter: number) => OccShape;
  /** dış yüzden `a` … `b` derinlikleri arasındaki kabuk (kanalın bükülmüş hali), bütün genişlikte */ ring: (a: number, b: number) => OccShape;
  /** panele kanal açıldı (kanallı arkalık iç yüzde bitmez, kanala girer) */ grooved?: boolean;
  /** Dış çizginin `drop` kadar içeri kaydırılmışının DIŞINDA kalan bölge, genişlik yönünde [wa, wb] aralığında (panelin kendi eninin dışında da:
   *  bükülmüş panelin önündeki kapak o çizgiyi izler). */
  outsideAt: (wa: number, wb: number, drop: number) => OccShape;
}
const _bendCut = new Map<string, BendCut>(), _bendCache = new Map<string, { sig: string; rp: OccShape; cut: BendCut }>();
/** Bükülmüş komşuya oturtulan panelin OTURTULMADAN önceki (düz haldeki) ağı — birleşimler düz halde bulunur, bağlayıcı noktaları bombeyle kayar. */
const _flatFit = new Map<string, THREE.BufferGeometry>();
sceneCaches.add(_bendCut); sceneCaches.add(_bendCache); sceneCaches.add(_flatFit);
/** Panel bükülmüş bir komşuya oturtulduysa oturtulmadan önceki ağı (yoksa undefined). Ağ panelin şimdiki ayak izine bağlı: eskiyse sayılmaz. */
export function flatFitGeometry(panel: Shape | undefined | null): THREE.BufferGeometry | undefined {
  const g = panel?.id ? _flatFit.get(panel.id) : undefined, geo = panel?.geometry as THREE.BufferGeometry | undefined, cur = (panel?.ungroovedGeometry ?? geo) as THREE.BufferGeometry | undefined;
  return g && cur && (g.userData.fitFor === cur.uuid || g.userData.fitFor === geo?.uuid) ? g : undefined;
}
/** BÖLGE DAMGASI için panel: bükülmüş komşusuna oturtulmuş panel OTURTULMADAN önceki (düz) ağıyla damgalar — bölgeler panel düzken neyse odur.
 *  (İçe bombede alt / üst panel bombeye kadar KISALIR: bükülmüş yanın yüzüne atılan panelin düzlemine artık ulaşmadığından o panelin bölgesi
 *  alt panelin ötesine, zemine kadar taşıyordu.) */
export function flatStampPanel<T extends { geometry?: unknown }>(p: T): T {
  const ff = flatFitGeometry(p as unknown as Shape);
  return ff ? ({ ...p, geometry: ff, ungroovedGeometry: undefined, shapedGeometry: undefined } as T) : p;
}
async function bendPanel(panelId: string, rp: OccShape, flat: THREE.BufferGeometry, vf: VirtualFace, opM: THREE.Matrix4, door = false): Promise<OccShape | null> {
  const bend = vf.bend!;
  try {
    const fr = bendFrameOf(vf, bend.dir, flat, opM);
    if (!fr) return null;
    const len = fr.X1 - fr.X0, wid = fr.w1 - fr.w0, t = fr.h1 - fr.h0, path = bendPath(bend, len, t, fr.off);
    if (!path || typeof path === 'string') { if (path) console.warn('[YAGO][BÜKME] panel bükülemedi, düz bırakıldı:', panelId, path); return null; }
    const sig = `${meshSignature(flat)}|${JSON.stringify(bend)}|${[fr.N, fr.L].map(v => v.toArray().map(x => x.toFixed(5)).join(',')).join('|')}|${fr.X0.toFixed(2)},${fr.X1.toFixed(2)}|${door}`;
    const hit = _bendCache.get(panelId);
    if (hit && hit.sig === sig) { try { const out = deepCopyShape(hit.rp); _bendCut.set(panelId, hit.cut); return out; } catch { _bendCache.delete(panelId); } }
    await initReplicad();
    const { assembleWire, makeFace, makeLine, makeThreePointArc, basicFaceExtrusion, Vector, measureVolume } = await import('replicad');
    const pad = 4, O = new THREE.Vector3().addScaledVector(fr.L, fr.X0).addScaledVector(fr.N, fr.h1).addScaledVector(fr.W, fr.w0 - pad);
    const to3 = (p: P2): Vec3 => vec3(O.clone().addScaledVector(fr.L, p.x).addScaledVector(fr.N, p.y));
    const sweep = () => new Vector(vec3(fr.W.clone().multiplyScalar(wid + 2 * pad)));
    // Çizgi iki ucunda teğet yönde uzatılır (uç yüzleri eski düzleminde kalsın diye; fazlasını uzun prizma atar).
    const first = path.segs[0], last = path.segs[path.segs.length - 1], t0 = bendSegAt(first, 0).t, t1 = bendSegAt(last, 1).t;
    // (parçanın ucu çizginin aralığını aşıyorsa — bölünmüş parça sonradan uzatıldı — o kadar daha)
    const reach0 = (Math.max(0, first.a.x) + Math.max(0, fr.X0 - fr.x0)) * 1.5 + t * 2 + 12, reach1 = (Math.max(0, len - last.b.x) + Math.max(0, fr.x1 - fr.X1)) * 1.5 + t * 2 + 12;
    const segs: BendSeg[] = [{ a: { x: first.a.x - t0.x * reach0, y: first.a.y - t0.y * reach0 }, b: first.a }, ...path.segs, { a: last.b, b: { x: last.b.x + t1.x * reach1, y: last.b.y + t1.y * reach1 } }];
    const edgeOf = (s: BendSeg, off: number): OccShape => {
      const a = to3(bendSegAt(s, 0, off).p), b = to3(bendSegAt(s, 1, off).p);
      return s.c ? makeThreePointArc(a, to3(bendSegAt(s, 0.5, off).p), b) : makeLine(a, b);
    };
    const prismOf = (edges: OccShape[]): OccShape => basicFaceExtrusion(makeFace(assembleWire(edges)), sweep());
    // ŞERİT: her parçanın kalın hali + sola dönen köşede iç yandaki kama (yuvarlak dolgu).
    let band: OccShape = null;
    const add = (x: OccShape) => { band = band ? band.fuse(x) : x; };
    segs.forEach((s, i) => {
      add(prismOf([edgeOf(s, 0), makeLine(to3(s.b), to3(bendSegAt(s, 1, t).p)), edgeOf(s, t), makeLine(to3(bendSegAt(s, 0, t).p), to3(s.a))]));
      const nx = segs[i + 1];
      if (!nx) return;
      const e = bendSegAt(s, 1), f = bendSegAt(nx, 0);
      if (e.t.x * f.t.y - e.t.y * f.t.x < 0.009) return;   // teğet süren ya da sağa dönen köşe: parçalar değer / örtüşür
      const m = { x: e.n.x + f.n.x, y: e.n.y + f.n.y }, ml = Math.hypot(m.x, m.y) || 1, J = s.b, at = (n: P2): Vec3 => to3({ x: J.x + n.x * t, y: J.y + n.y * t });
      add(prismOf([makeLine(to3(J), at(e.n)), makeThreePointArc(at(e.n), at({ x: m.x / ml, y: m.y / ml }), at(f.n)), makeLine(at(f.n), to3(J))]));
    });
    // UZUN PRİZMA: düz panelin dış yüzü, kesit çizgisinin bütün gezinme aralığını aşacak kadar iki yana uzatılmış.
    let yTop = path.yMax, yBot = path.yMin;
    for (const s of segs) for (const q of [s.a, s.b]) { if (q.y > yTop) yTop = q.y; if (q.y < yBot) yBot = q.y; }
    const far = yTop + 40, deep = t - yBot + 8;
    let tall: OccShape = null;
    for (const f of rp.faces as OccShape[]) {
      if (String(f.geomType) !== 'PLANE') continue;
      const nv = f.normalAt(), cv = f.center;
      if (new THREE.Vector3(nv.x, nv.y, nv.z).normalize().dot(fr.N) < 0.999 || Math.abs(new THREE.Vector3(cv.x, cv.y, cv.z).dot(fr.N) - fr.h1) > 0.05) continue;
      const pr = basicFaceExtrusion(f.clone().translate(vec3(fr.N.clone().multiplyScalar(far))), new Vector(vec3(fr.N.clone().multiplyScalar(-(far + deep)))));
      tall = tall ? tall.fuse(pr) : pr;
    }
    if (!tall) { console.warn('[YAGO][BÜKME] panelin düz dış yüzü bulunamadı, panel düz bırakıldı:', panelId); return null; }
    let out: OccShape = deepCopyShape(band).intersect(deepCopyShape(tall));
    // KAPAK, dışa bombe: uçlarda kesit eğik olduğundan iç köşe düz iç yüzün gerisine sarkar (t ÷ cos − t) ve gövdenin ön kenarına girer →
    // kapak düz iç yüzünün gerisine geçmez (yalnız o ince kama alınır; içe dönen çizimde dokunulmaz).
    if (door && path.yMin > -0.05) {
      try {
        let front: OccShape = null;
        for (const f of rp.faces as OccShape[]) {
          if (String(f.geomType) !== 'PLANE') continue;
          const nv = f.normalAt(), cv = f.center;
          if (new THREE.Vector3(nv.x, nv.y, nv.z).normalize().dot(fr.N) < 0.999 || Math.abs(new THREE.Vector3(cv.x, cv.y, cv.z).dot(fr.N) - fr.h1) > 0.05) continue;
          const pr = basicFaceExtrusion(f.clone().translate(vec3(fr.N.clone().multiplyScalar(far))), new Vector(vec3(fr.N.clone().multiplyScalar(-(far + t)))));
          front = front ? front.fuse(pr) : pr;
        }
        const clipped = front ? deepCopyShape(out).intersect(front) : null;
        if (clipped && measureVolume(clipped) > measureVolume(out) * 0.9) out = clipped;
      } catch (e) { console.warn('[YAGO][BÜKME] kapağın iç köşesi düzlenemedi:', panelId, errMsg(e)); }
    }
    const want = path.arc * t * wid;
    if (!(measureVolume(out) > Math.min(1, want * 0.2))) { console.warn('[YAGO][BÜKME] bükülmüş katı boş çıktı, panel düz bırakıldı:', panelId); return null; }
    assertBounds(out);
    // KESİCİ: şerit + çizginin dışında kalan bölge (çizgi → uzak kenar), uzun prizmanın içinde.
    const S = segs[0].a, E = segs[segs.length - 1].b, top = far - 2;
    const outside = prismOf([...segs.map(s => edgeOf(s, 0)), makeLine(to3(E), to3({ x: E.x, y: top })), makeLine(to3({ x: E.x, y: top }), to3({ x: S.x, y: top })), makeLine(to3({ x: S.x, y: top }), to3(S))]);
    const cutter: OccShape = deepCopyShape(band).fuse(deepCopyShape(outside)).intersect(deepCopyShape(tall));
    // dıştan a … b derinlikleri arasındaki kabuk (parça parça: köşeli çizimde de kurulur)
    const ring = (a: number, b: number): OccShape => {
      let r: OccShape = null;
      for (const s of segs) { const x = prismOf([edgeOf(s, a), makeLine(to3(bendSegAt(s, 1, a).p), to3(bendSegAt(s, 1, b).p)), edgeOf(s, b), makeLine(to3(bendSegAt(s, 0, b).p), to3(bendSegAt(s, 0, a).p))]); r = r ? r.fuse(x) : x; }
      return r;
    };
    const atCache = new Map<number, OccShape>();
    const cutterAt = (enter: number): OccShape => {
      // enter > 0: komşu panele o kadar girer (kanallı arkalık) · enter < 0: iç yüzden o kadar AÇIKTA kalır (hareketli rafın yan boşluğu)
      const e = Math.round(Math.min(t - 2, Math.max(-6, enter)) * 10) / 10;
      if (Math.abs(e) < 0.05) return cutter;
      let c = atCache.get(e);
      if (!c) { c = ring(0, t - e).fuse(deepCopyShape(outside)).intersect(deepCopyShape(tall)); atCache.set(e, c); }
      return c;
    };
    const outsideAt = (wa: number, wb: number, drop: number): OccShape => {
      const O2 = new THREE.Vector3().addScaledVector(fr.L, fr.X0).addScaledVector(fr.N, fr.h1 - drop).addScaledVector(fr.W, wa - 1);
      const p3 = (p: P2): Vec3 => vec3(O2.clone().addScaledVector(fr.L, p.x).addScaledVector(fr.N, p.y));
      const eo = (g: BendSeg): OccShape => (g.c ? makeThreePointArc(p3(g.a), p3(bendSegAt(g, 0.5, 0).p), p3(g.b)) : makeLine(p3(g.a), p3(g.b)));
      const wire = assembleWire([...segs.map(eo), makeLine(p3(E), p3({ x: E.x, y: top })), makeLine(p3({ x: E.x, y: top }), p3({ x: S.x, y: top })), makeLine(p3({ x: S.x, y: top }), p3(S))]);
      return basicFaceExtrusion(makeFace(wire), new Vector(vec3(fr.W.clone().multiplyScalar(wb - wa + 2))));
    };
    const ob = out.boundingBox.bounds as number[][];
    const lo = Math.min(...[0, 1, 2, 3, 4, 5, 6, 7].map(i => ob[i & 1][0] * fr.N.x + ob[(i >> 1) & 1][1] * fr.N.y + ob[(i >> 2) & 1][2] * fr.N.z));
    const cut: BendCut = { cutter, tall, N: vec3(fr.N), h1: fr.h1, lo: Math.min(lo, fr.h1 - t), yMax: path.yMax, L: vec3(fr.L), W: vec3(fr.W), X0: fr.X0, len, t, path, cutterAt, ring, outsideAt };
    if (_bendCache.size > 120) _bendCache.clear();
    _bendCache.set(panelId, { sig, rp: deepCopyShape(out), cut });
    _bendCut.set(panelId, cut);
    return out;
  } catch (e) { console.warn('[YAGO][BÜKME] panel bükülemedi, düz bırakıldı:', panelId, errMsg(e)); return null; }
}
/** KAPAK, önünde durduğu BÜKÜLMÜŞ panelin dış çizgisini izler (yan panel boyu yönünde büküldüyse ön kenarı da bombelidir): kapağın o panele
 *  paralel kenarı, panelin düz dış yüzüne olan payını (kapak boşluğu / bindirme) koruyarak çizgiye taşınır — dışa bombede uzar, içe bombede kesilir.
 *  Kapak panelin ÖNÜNDE / ARKASINDA olmalı (kapağın yüzü panelin en yönüne bakar); büküm çizgisinin ucundaki kapakta (bombe orada sıfır) iş yok. */
async function fitDoorToBent(rp: OccShape, panel: Shape, vf: VirtualFace, children: Shape[]): Promise<OccShape> {
  let out = rp;
  for (const c of children) {
    const bc = c.id === panel.id ? undefined : _bendCut.get(c.id);
    if (!bc || isSheetPanel(c)) continue;
    try {
      const N = toVector3(bc.N), W = toVector3(bc.W), dn = vfNormal(vf);
      const atEnd = Math.abs(dn.dot(toVector3(bc.L))) > 0.99;   // kapak büküm çizgisinin UCUNDA: orada bombe sıfır, panelin kenarı düz
      if (!atEnd && Math.abs(dn.dot(W)) < 0.99) continue;
      const pb = out.boundingBox.bounds as number[][], zb = bc.tall.boundingBox.bounds as number[][];
      const span = (b: number[][], D: THREE.Vector3): [number, number] => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < 8; i++) { const v = b[i & 1][0] * D.x + b[(i >> 1) & 1][1] * D.y + b[(i >> 2) & 1][2] * D.z; if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };
      const L = toVector3(bc.L), [dl0, dl1] = span(pb, L), [bl0, bl1] = span(zb, L), [dw0, dw1] = span(pb, W), [bw0, bw1] = span(zb, W);
      // Kapak panelin önünde / arkasında (ya da içinde) olmalı: yüzünün baktığı yönde 60 mm'den uzak değil, öteki yönde panelle örtüşüyor.
      const [da0, da1, ba0, ba1, db0, db1, bb0, bb1] = atEnd ? [dl0, dl1, bl0, bl1, dw0, dw1, bw0, bw1] : [dw0, dw1, bw0, bw1, dl0, dl1, bl0, bl1];
      if (da0 > ba1 + 60 || da1 < ba0 - 60 || db1 < bb0 + 1 || db0 > bb1 - 1) continue;
      const { basicFaceExtrusion, Vector, measureVolume } = await import('replicad');
      // Kapağın panele paralel, DIŞA bakan kenar yüzü: panelin düz dış yüzüyle iç yüzünün biraz gerisi arasında (tam / yarım bindirme, içe gömme).
      let edge: OccShape = null, drop = 0, at = 0;
      for (const f of out.faces as OccShape[]) {
        if (String(f.geomType) !== 'PLANE') continue;
        const nv = f.normalAt(), cv = f.center, d = new THREE.Vector3(cv.x, cv.y, cv.z).dot(N);
        if (new THREE.Vector3(nv.x, nv.y, nv.z).normalize().dot(N) < 0.999 || d > bc.h1 + bc.yMax + 0.1 || d < bc.h1 - bc.t - 6) continue;
        edge = f; at = d; break;
      }
      if (!edge) continue;
      // Kapak bölgesi bükülmüş panelin KUTUSUNA göre kurulur: dışa bombede kenarı bombenin tepesindedir (tepe − boşluk) → pay tepeden ölçülür,
      // uzatmaya gerek kalmaz. Düz dış yüzün gerisindeki kenarda (içe bombe / içe gömme kapak) pay düz yüzden ölçülür.
      const fromTop = at > bc.h1 + 0.1;
      drop = Math.max(0, (fromTop ? bc.h1 + bc.yMax : bc.h1) - at);
      let fit: OccShape;
      if (atEnd) {
        // Çizginin ucunda panelin kenarı düz dış yüzündedir: kapağın onu aşan kısmı alınır.
        const over = at - (bc.h1 - drop);
        if (!(over > 0.05)) continue;
        fit = deepCopyShape(out).cut(basicFaceExtrusion(edge.clone().translate(vec3(N.clone().multiplyScalar(-over))), new Vector(vec3(N.clone().multiplyScalar(over + 1)))));
      } else {
        let base: OccShape = deepCopyShape(out);
        if (!fromTop && bc.yMax > 0.05) base = base.fuse(basicFaceExtrusion(edge.clone(), new Vector(vec3(N.clone().multiplyScalar(bc.yMax + 1)))));
        fit = base.cut(bc.outsideAt(dw0, dw1, drop));
      }
      const v0 = measureVolume(out), v1 = measureVolume(fit);
      if (!(v1 > v0 * 0.5)) { console.warn('[YAGO][BÜKME] kapak bükülmüş panelin çizgisine oturtulamadı, düz bırakıldı:', panel.id, c.id); continue; }
      assertBounds(fit);
      out = fit;
    } catch (e) { console.warn('[YAGO][BÜKME] kapak bükülmüş panelin çizgisine oturtulamadı, düz bırakıldı:', panel.id, c.id, errMsg(e)); }
  }
  return out;
}
/** Sırada SONRA gelen panel, bükülmüş komşusunun iç yüzünde biter: dışa bombede komşunun düz yüzüne dayanan yüzü oraya kadar uzatılır
 *  (yalnız komşunun izdüşümü içinde), sonra komşunun kesicisi çıkarılır. Sonuç boşsa / kurulamadıysa panel olduğu gibi kalır. */
async function fitToBentSibling(out: OccShape, bc: BendCut, label: string, enter = 0): Promise<OccShape> {
  try {
    const { basicFaceExtrusion, Vector, measureVolume } = await import('replicad');
    const N = toVector3(bc.N), flatIn = bc.h1 - bc.t, grow = bc.yMax > 0.05 || enter > 0.05;
    let base: OccShape = out, gap = 0;
    const zone = bc.tall.boundingBox.bounds as number[][];
    for (const f of out.faces as OccShape[]) {
      try {
        if (String(f.geomType) !== 'PLANE' || !boundsOverlapBox(f.boundingBox.bounds, new THREE.Box3(new THREE.Vector3(...zone[0]), new THREE.Vector3(...zone[1])))) continue;
        const nv = f.normalAt(), cv = f.center, d = new THREE.Vector3(cv.x, cv.y, cv.z).dot(N);
        // komşunun bükülen panele bakan yüzü: panelin düz iç yüzünde (bölge oraya kadar çözülür), kanalındaysa ya da içe bombenin dibindeyse,
        // ya da iç yüzden birkaç mm AÇIKTA (hareketli rafın yan boşluğu) — hepsi düz dış yüz ile bükülmüş katının en derin yeri arasındadır
        if (new THREE.Vector3(nv.x, nv.y, nv.z).normalize().dot(N) < 0.999 || d > bc.h1 + 0.1 || d < Math.min(bc.lo, flatIn - 6) - 0.1) continue;
        // YAN BOŞLUK: yüz düz iç yüzün 6 mm'ye kadar gerisindeyse (hareketli raf yana 1 mm boşlukla durur) boşluk bombe boyunca korunur —
        // yoksa raf içe bombede yana yapışıyor, dışa bombede bombeyi hiç izlemiyordu (yüzü bükülmüş katının kutusunun dışında kalıyordu).
        if (d < flatIn - 0.05 && d >= flatIn - 6.05) gap = Math.max(gap, flatIn - d);
        if (!grow) continue;
        const ext: OccShape = basicFaceExtrusion(f.clone(), new Vector(vec3(N.clone().multiplyScalar(bc.h1 + Math.max(bc.yMax, 0) + 2 - d)))).intersect(deepCopyShape(bc.tall));
        if (measureVolume(ext) > 0.5) base = base.fuse(ext);
      } catch { /* bu yüz uzatılamadı */ }
    }
    const cut: OccShape = base.cut(deepCopyShape(bc.cutterAt(enter > 0.05 ? enter : -gap)));
    assertBounds(cut);
    return measureVolume(cut) > 1 ? cut : out;
  } catch (e) { console.warn('[YAGO][BÜKME] panel bükülmüş komşusuna oturtulamadı:', label, errMsg(e)); return out; }
}

/** Düz paneldeki kanal kutusunun BÜKÜLMÜŞ paneldeki hali: aynı derinlik aralığındaki kabuk ∩ kutunun (boy, en) sütunu → kanal bükümü izler,
 *  uçları düz paneldeki yerinde biter. Kesilemeyen kutu atlanır (panel kanalsız kalır, arkalık yüzünde biter). */
async function cutBentGrooves(rp: OccShape, bc: BendCut, boxes: CavityBox[], label: string, own = true): Promise<OccShape> {
  if (!boxes.length) return rp;
  let out: OccShape = rp, done = 0;
  try {
    const { assembleWire, makeFace, makeLine, basicFaceExtrusion, Vector, measureVolume } = await import('replicad');
    const N = toVector3(bc.N), L = toVector3(bc.L), W = toVector3(bc.W), far = Math.max(bc.yMax, 0) + 60, drop = far + (bc.h1 - bc.lo) + 60;
    for (const b of boxes) {
      try {
        const cs = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3((i & 1 ? b.max : b.min)[0], (i & 2 ? b.max : b.min)[1], (i & 4 ? b.max : b.min)[2]));
        const rx = projRange(cs, L), rw = projRange(cs, W), rh = projRange(cs, N);
        const a = Math.max(-6, bc.h1 - rh.max), z = Math.min(bc.t + 6, bc.h1 - rh.min);   // dış yüzden derinlik aralığı
        if (z - a < 0.2) continue;
        const P = (x: number, w: number): Vec3 => vec3(new THREE.Vector3().addScaledVector(L, x).addScaledVector(W, w).addScaledVector(N, bc.h1 + far));
        const q = [P(rx.min, rw.min), P(rx.max, rw.min), P(rx.max, rw.max), P(rx.min, rw.max)];
        const col: OccShape = basicFaceExtrusion(makeFace(assembleWire(q.map((pt, i) => makeLine(pt, q[(i + 1) % 4])))), new Vector(vec3(N.clone().multiplyScalar(-drop))));
        const tool: OccShape = bc.ring(a, z).intersect(col);
        if (!(measureVolume(tool) > 0.5)) continue;
        const cut: OccShape = out.cut(tool);
        if (measureVolume(cut) > 1) { out = cut; done++; }
      } catch (e) { console.warn('[YAGO][BÜKME] bükülmüş panelde kanal açılamadı:', label, errMsg(e)); }
    }
  } catch (e) { console.warn('[YAGO][BÜKME] bükülmüş panelde kanal açılamadı:', label, errMsg(e)); }
  if (own) bc.grooved = done > 0;
  return out;
}
/** Bükülmüş komşusuna doğru UZAYAN panelin kanal kutuları da oraya kadar uzar (uzayan kısımda arkalık kanalsız kalmasın); fazlası komşunun
 *  kesicisiyle zaten atılır. Yalnız eksene hizalı komşuda. */
function stretchBoxesToBent(boxes: CavityBox[], panelId: string, children: Shape[]): CavityBox[] {
  if (!boxes.length) return boxes;
  for (const c of children) {
    const bc = c.id === panelId ? undefined : _bendCut.get(c.id);
    if (!bc || bc.yMax <= 0.05) continue;
    const k = bc.N.findIndex(v => Math.abs(v) > 0.999);
    if (k < 0) continue;
    const sg = bc.N[k] > 0 ? 1 : -1, zb = bc.tall.boundingBox.bounds as number[][], o1 = (k + 1) % 3, o2 = (k + 2) % 3;
    for (const b of boxes) {
      if (b.max[o1] < zb[0][o1] - 1 || b.min[o1] > zb[1][o1] + 1 || b.max[o2] < zb[0][o2] - 1 || b.min[o2] > zb[1][o2] + 1) continue;
      const far = sg > 0 ? b.max[k] : -b.min[k];
      if (far < bc.lo - 6 || far > bc.h1 + 6) continue;
      if (sg > 0) b.max[k] = bc.h1 + bc.yMax + 3; else b.min[k] = -(bc.h1 + bc.yMax + 3);
    }
  }
  return boxes;
}
// Dönmüş raf/dikme grubunun hacim KUTUSUYLA kesişir (L hacmin şekli kalınlığa geçmez).
async function clipToGroupCavity(rp: any, panel: Shape): Promise<any> {
  const gid = (panel.parameters as any)?.panelGroupId as string | undefined;
  if (!gid) return rp;
  const group = useAppStore.getState().panelGroups.find(g => g.id === gid);
  const c = group?.cavity;
  if (!c) return rp;
  const size = [0, 1, 2].map(a => c.max[a] - c.min[a]);
  if (size.some(v => !(v > 0.5))) return rp;
  try {
    const box = await createReplicadBoxAt(c.min, c.max);
    assertBounds(rp);
    return rp.intersect(box);
  } catch { return rp; }
}

const _bodyMemo = new WeakMap<THREE.BufferGeometry, SolidMemo<{ rp: Shape3D; ok: boolean } | 'same'>>();
async function intersectWithBody(rp: Shape3D, parent: Shape, fallbackBox: boolean, /** Doğrulama sonucu (yalnız biçimlenmiş gövde). */ status?: { ok: boolean }): Promise<Shape3D> {
  // Aynı levha ∩ aynı gövde: sonuç depodan (gövde mesh'i başına; gövde değişince depo kendiliğinden düşer).
  const geo = parent.geometry as THREE.BufferGeometry | undefined, fp = geo && parent.replicadShape ? fpOf(rp) : null;
  let memo = geo ? _bodyMemo.get(geo) : undefined;
  if (geo && !memo) { memo = new SolidMemo(96); _bodyMemo.set(geo, memo); }
  const key = fp === null ? null : `${fp}|${fallbackBox ? 1 : 0}`, hit = memo?.get(key);
  if (hit) { const ok = hit === 'same' ? true : hit.ok; if (status) status.ok = ok; return hit === 'same' ? rp : deepCopyShape(hit.rp); }
  // AĞLA ELEME: levha gövdenin tümüyle içindeyse (dışarıda kalan hacim yok) kesişim levhanın kendisidir — Common hiç kurulmaz. Yalnız biçimlenmiş
  // gövdede (kutu gövdede kesişim zaten ucuzdur ve sonucu saklanır) ve levhanın çevresinde gövdenin eğri yüzü yokken kesin sayılır.
  if (geo && parent.replicadShape && bodyIsShaped(parent)) {
    const mine = _overlapBox(rp);
    if (mine) {
      const reach = new THREE.Box3(new THREE.Vector3(mine.min[0] - 1, mine.min[1] - 1, mine.min[2] - 1), new THREE.Vector3(mine.max[0] + 1, mine.max[1] + 1, mine.max[2] + 1));
      const rel = meshRelation(meshOf(rp), geo, reach);
      if (rel && rel.outside < MESH_NONE) { if (status) status.ok = true; memo?.set(key, 'same'); return rp; }
    }
  }
  const st = { ok: true };
  const res = await intersectWithBodyRaw(rp, parent, fallbackBox, st);
  if (status) status.ok = st.ok;
  // Doğrulanamayan sonuç (st.ok false) da saklanır: aynı girdiyle yeniden denemek aynı yere varır.
  memo?.set(key, res === rp && st.ok ? 'same' : { rp: deepCopyShape(res), ok: st.ok });
  return res;
}
async function intersectWithBodyRaw(rp: any, parent: Shape, fallbackBox: boolean, /** Doğrulama sonucu (yalnız biçimlenmiş gövde). */ status?: { ok: boolean }): Promise<any> {
  try {
    let body = bodySolidOf(parent);
    if (!body && fallbackBox) {
      const pp: any = parent.parameters || {};
      body = await createReplicadBox({ width: parseFloat(pp.width) || 1, height: parseFloat(pp.height) || 1, depth: parseFloat(pp.depth) || 1 });
    }
    if (!body) return rp;
    assertBounds(rp);
    // Biçimlenmiş gövde: sonuç boolean'dan bağımsız doğrulanır (hacim artmamış, iç örnekler gövdede); Common paneli aynen döndürebilir.
    if (parent.geometry && bodyIsShaped(parent)) {
      const { measureVolume } = await import('replicad');
      const v0 = volOf(measureVolume, rp), bodyGeo = parent.geometry;
      const valid = (x: any): boolean => {
        try {
          assertBounds(x);
          const v = volOf(measureVolume, x);
          if (!(v > 1) || v > v0 + 0.5) return false;
          const g = convertReplicadToThreeGeometry(x), r = probesInside(g, bodyGeo);
          g.dispose();
          return r.total - r.inside < 2;
        } catch { return false; }
      };
      const tries: Array<() => Promise<any> | any> = [
        // Her deneme kendi derin kopyalarıyla: boolean girdilerinin toleransını yerinde büyütebilir, kirlenen girdi sonraki denemeyi de bozar.
        // A − (A − B) kuruluşunda iki adım AYNI kopyayı paylaşır (ortak alt şekiller kesimi sağlam kılar).
        () => deepCopyShape(rp).intersect(deepCopyShape(body)),
        () => { const r = deepCopyShape(rp), outside = r.clone().cut(deepCopyShape(body)); return volOf(measureVolume, outside) > 0.5 ? r.clone().cut(outside) : rp; },
        async () => { const r = deepCopyShape(rp), outside = await cutWithTools(r.clone(), [deepCopyShape(body)], false, 1e-3); return cutWithTools(r.clone(), [outside], false, 1e-3); },
        () => deepCopyShape(body).intersect(deepCopyShape(rp)),
      ];
      // Geçerli sonuçlardan TEMİZ olan seçilir. Common, kenarı gövdenin eğri yüzeyine değen panelde sıfır alanlı yüz bırakabiliyor, teğete
      // yakın kesişimde de köşe toleransını mm'lere çıkarabiliyor (7,4 mm ölçüldü): katı geometrik olarak doğru ama sonraki kesimler onunla
      // sessizce boş dönüyor / çöp yüz üretiyor (sonra gelen panel iç içe kalıyordu). Öbür kuruluşlar aynı katıyı temiz üretir.
      const { measureArea } = await import('replicad');
      let best: any = null, bestDirt = Infinity;
      for (let i = 0; i < tries.length; i++) {
        let x: any = null;
        await jobBreath();   // her deneme tek boolean: arada oynayan animasyona kare
        try { x = await tries[i](); } catch { x = null; }
        if (!x || !valid(x)) continue;
        const dirt = shapeDirt(x, measureArea);
        if (dirt <= CLEAN_TOL) { if (status) status.ok = true; return x; }
        if (dirt < bestDirt) { best = x; bestDirt = dirt; }
      }
      if (best) { if (status) status.ok = true; return best; }
      console.warn('[YAGO][MOTOR] gövde kesişimi doğrulanamadı (panel gövdeye sığdırılamadı)');
      if (status) status.ok = false;
      return rp;
    }
    try {
      const out = rp.intersect(body);
      assertBounds(out);   // boş kesişim = panel sessizce yok olur (ölçü 0) → kırpma atlanır
      return out;
    } catch {
      // Common boş / fırlattı: kesişim kesmeyle kurulur (rp − (rp − gövde)); tümüyle içerideyse aynen, tümüyle dışarıdaysa kırpma atlanır.
      const { measureVolume } = await import('replicad');
      const outside = rp.clone().cut(body.clone());
      let vo = 0; try { vo = measureVolume(outside); } catch { vo = 0; }
      if (!(vo > 1)) return rp;
      const inside = rp.clone().cut(outside);
      assertBounds(inside);
      return measureVolume(inside) > 1 ? inside : rp;
    }
  } catch { return rp; }
}

/** rp ∩ araç, kesmeyle (rp − (rp − araç)); dışarıda parça yoksa rp, kesişim boşsa null.
 *  Doğrulamalı: eş-yüzeyli çiftte (eğik sınır paneliyle 2B kırpılmış kapak ↔ gövde maskesi) Cut, "dışarıda kalan"ı yanlış kurabiliyor
 *  (neredeyse bütün levha ya da hiç) → kapak maskeyle kırpılmadan kalıyordu. Sonuç boolean'dan bağımsız sınanır: iç örnekleri aracın
 *  içinde olmalı; olmuyorsa bulanık toleransla (1e-3, 1e-2) yeniden kurulur. Hiçbiri doğrulanamazsa ilk kuruluş (eski davranış). */
async function intersectByCut(rp: any, tool: any): Promise<any | null> {
  const { measureVolume } = await import('replicad');
  const v0 = volOf(measureVolume, rp);
  let toolGeo: THREE.BufferGeometry | null = null;
  /** Katının iç örneklerinden kaçı aracın içinde. */
  const probe = (x: any): { inside: number; total: number } => {
    try {
      toolGeo ??= convertReplicadToThreeGeometry(tool);
      const g = convertReplicadToThreeGeometry(x), r = probesInside(g, toolGeo);
      g.dispose();
      return r;
    } catch { return { inside: 0, total: 0 }; }
  };
  /** İçeride kalan aracın içinde, dışarıda kalan aracın dışında (en çok bir aykırı örnek) ve ikisi levhayı tamamlıyor. */
  const verified = (inside: any | null, outside: any | null, vi: number, vo: number): boolean => {
    if (Math.abs(vi + vo - v0) > Math.max(1, v0 * 0.002)) return false;
    if (inside) { const r = probe(inside); if (!(r.total > 0) || r.total - r.inside >= 2) return false; }
    if (outside) { const r = probe(outside); if (r.inside >= 2) return false; }
    return true;
  };
  let first: { res: any | null } | null = null;
  try {
    for (const fuzzy of [0, 1e-3, 1e-2]) {
      let res: any | null = null, ok = false;
      try {
        const r = deepCopyShape(rp);
        const outside = fuzzy ? await cutWithTools(r.clone(), [deepCopyShape(tool)], false, fuzzy) : r.clone().cut(deepCopyShape(tool));
        const vo = volOf(measureVolume, outside);
        if (!(vo > 0.5)) { res = rp; ok = verified(rp, null, v0, 0); }
        else {
          const inside = fuzzy ? await cutWithTools(r.clone(), [outside], false, fuzzy) : r.clone().cut(outside);
          const vi = volOf(measureVolume, inside);
          res = vi > 1 ? inside : null;
          ok = res ? verified(inside, outside, vi, vo) : verified(null, outside, 0, vo);
        }
      } catch { if (!first) throw new Error('intersectByCut'); continue; }
      if (!first) first = { res };
      if (ok) return res;
    }
    return first ? first.res : null;
  } finally { (toolGeo as THREE.BufferGeometry | null)?.dispose(); }
}

// Kapak ↔ biçimlenmiş gövde: kapak, ön yüz dış çevresinin boşluk kadar içe ötelenmiş prizmasıyla kesişir (MakeOffset: yay yay kalır).
// İç kapak ayrıca eğri / eğimli panellerin (kalınlık + boşluk) katısından çıkarılır.
const _faceMaskCache = new WeakMap<THREE.BufferGeometry, Map<string, any>>();
async function bodyFaceMask(parent: Shape, axis: 0 | 1 | 2, side: 1 | -1, box: THREE.Box3, inset: number, from: number, to: number): Promise<any | null> {
  const geo = parent.geometry, solid = parent.replicadShape;
  if (!geo || !solid) return null;
  const [ua, va] = [0, 1, 2].filter(a => a !== axis);
  const lo = box.min.toArray(), hi = box.max.toArray();
  const key = `${axis}|${side}|${inset.toFixed(2)}|${from.toFixed(1)}|${to.toFixed(1)}|${[lo[ua], hi[ua], lo[va], hi[va]].map(x => Math.round(x)).join(',')}`;
  let bucket = _faceMaskCache.get(geo);
  if (!bucket) { bucket = new Map(); _faceMaskCache.set(geo, bucket); }
  const cached = bucket.get(key);
  if (cached) { try { return deepCopyShape(cached); } catch { bucket.delete(key); } }
  const { makeFace, basicFaceExtrusion, measureArea, Vector } = await import('replicad');
  // Kapağın baktığı düzlemsel gövde yüzleri (normal = eksen·yön, izdüşümü kapakla örtüşen); birden çok derinlik varsa kapağa en yakını.
  const front = side > 0 ? lo[axis] : hi[axis];
  const cands: Array<{ f: any; at: number }> = [];
  for (const f of solid.faces as any[]) {
    try {
      if (f.geomType !== 'PLANE') continue;
      const n = f.normalAt();
      if ([n.x, n.y, n.z][axis] * side < 0.999) continue;
      const b = f.boundingBox.bounds as [number[], number[]];
      if (Math.min(b[1][ua], hi[ua]) - Math.max(b[0][ua], lo[ua]) < 1 || Math.min(b[1][va], hi[va]) - Math.max(b[0][va], lo[va]) < 1) continue;
      cands.push({ f, at: (b[0][axis] + b[1][axis]) / 2 });
    } catch { /* okunamayan yüz atlanır */ }
  }
  if (!cands.length) return null;
  const near = cands.reduce((m, c) => Math.min(m, Math.abs(c.at - front)), Infinity);
  let mask: any = null;
  for (const c of cands) {
    if (Math.abs(c.at - front) > near + 1) continue;
    try {
      // replicad: outerWire() ve offset2D() üzerinde çağrıldığı nesneyi SİLER → her seferinde yüzün kopyasından alınır.
      let face = makeFace(c.f.clone().outerWire());
      if (Math.abs(inset) > 1e-3) {
        // Öteleme yönü tel yönüne bağlıdır: alanı küçülten (inset > 0) / büyüten işaret seçilir.
        const a0 = measureArea(face);
        for (const sgn of [-1, 1]) {
          try {
            const f2 = makeFace(c.f.clone().outerWire().offset2D(sgn * inset, 'arc'));
            const a2 = measureArea(f2);
            if (inset > 0 ? a2 < a0 - 1e-3 : a2 > a0 + 1e-3) { face = f2; break; }
          } catch { /* bu işaretle öteleme kurulamadı */ }
        }
        if (Math.abs(measureArea(face) - a0) < 1e-3) console.warn('[YAGO][MOTOR] kapak maskesi ötelenemedi (boşluksuz çevre kullanıldı)');
      }
      const d: [number, number, number] = [0, 0, 0]; d[axis] = from - c.at;
      const ev: [number, number, number] = [0, 0, 0]; ev[axis] = to - from;
      const prism = basicFaceExtrusion(face.translate(d[0], d[1], d[2]), new Vector(ev));
      mask = mask ? mask.fuse(prism) : prism;
    } catch (e) { console.warn('[YAGO][MOTOR] kapak maskesi kurulamadı:', errMsg(e)); }
  }
  // Saklanan maske derin kopyadır: kesimler paylaşılan TShape'in toleransını büyütüp sonraki rebuild'e taşımasın.
  if (mask) { if (bucket.size > 16) bucket.delete(bucket.keys().next().value as string); bucket.set(key, deepCopyShape(mask)); }
  return mask;
}

/** BÜKÜMLÜ KAPAK (Goker, 29 Ara 2026: "panel radüslü, eğimli dolap kapağı falansa … şu anda kapak bile yerleşmiyor öyle yerlere, bükümlü kapak
 *  oluşmuyor"): kapağın oturduğu gövde yüzü EĞRİYSE (bombeli / radüslü ön) kapak düz levha değil o yüzün kabuğudur — dış kapakta yüzün DIŞA,
 *  iç kapakta İÇE kalınlaştırılmışı, kapağın kendi dikdörtgeniyle (kapak ekseni boyunca uzatılmış prizması) kesişimi. Bölme ve derzler düz
 *  kapaktaki gibi kapak düzleminde ölçülür. Eğri yüz yoksa null (kapak düz kalır).
 *  Kalınlaştırma: MakeThickSolidBySimple yüz normalinin tersine (içe) düzgün katı, normal yönünde (dışa) ters dönmüş katı verir → o çevrilir. */
const _bentShell = new WeakMap<THREE.BufferGeometry, Map<string, OccShape>>();
const bentBucket = (geo: THREE.BufferGeometry): Map<string, OccShape> => {
  let bucket = _bentShell.get(geo);
  if (!bucket) { bucket = new Map(); _bentShell.set(geo, bucket); }
  return bucket;
};
/** Gövde yüzünün t kalınlığında kabuğu: iç kapakta malzemenin içine, dış kapakta dışına. */
function thickenFace(oc: OccShape, kit: { cast: OccShape; measureVolume: OccShape }, face: OccShape, t: number, inner: boolean): OccShape | null {
  // Olağan işaret önce denenir (içe −t, dışa +t): serbest eğri yüzde her deneme saniyeler sürer.
  for (const off of inner ? [-t, t] : [t, -t]) {
    const mk = new oc.BRepOffsetAPI_MakeThickSolid();
    try {
      mk.MakeThickSolidBySimple(face.wrapped, off);
      const made = deepCopyShape(kit.cast(mk.Shape())) as OccShape, vol = kit.measureVolume(made);
      // içe: hacim artı · dışa: hacim eksi (ters dönmüş katı)
      if (inner ? vol > 1 : vol < -1) { const piece = inner ? made : kit.cast(made.wrapped.Reversed()); if (inner || kit.measureVolume(piece) > 1) return piece; }
    } catch { /* bu işaretle kalınlaşmadı */ } finally { mk.delete(); }
  }
  return null;
}
async function bendDoorToBody(panel: Shape, parent: Shape, vf: VirtualFace, t: number): Promise<OccShape | null> {
  const group = useAppStore.getState().doorGroups.find(g => g.id === panel.parameters?.doorGroupId);
  if (!group || !vf.vertices?.length || !(t > 0)) return null;
  return group.curve ? curveDoorSolid(parent, group, vf.doorSpan, t) : bentSlabSolid(parent, group, vf.vertices, t);
}
/** Düz kapak düzleminde ölçülen kapağın (tık düz yüze geldi) bükümlüsü: kapağa bakan eğri yüzlerin kabuğu ∩ kapağın dikdörtgen prizması. */
async function bentSlabSolid(parent: Shape, group: Pick<DoorGroup, 'axis' | 'side' | 'placement'>, vertices: Vec3[], t: number): Promise<OccShape | null> {
  const solid = parent.replicadShape, geo = parent.geometry;
  if (!solid || !geo) return null;
  const a = group.axis, sgn = group.side > 0 ? 1 : -1, ua = ((a + 1) % 3) as 0 | 1 | 2, va = ((a + 2) % 3) as 0 | 1 | 2;
  // kapağın kapak düzlemindeki kutusu
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const q of vertices) for (let k = 0; k < 3; k++) { if (q[k] < lo[k]) lo[k] = q[k]; if (q[k] > hi[k]) hi[k] = q[k]; }
  const over = (b: number[][], pad: number) => Math.min(b[1][ua], hi[ua]) - Math.max(b[0][ua], lo[ua]) > pad && Math.min(b[1][va], hi[va]) - Math.max(b[0][va], lo[va]) > pad;
  // ağdan hızlı eleme: kapağa bakan eğri yüz yoksa hiç uğraşılmaz
  const { faces, groups } = getFacesAndGroups(geo);
  const facing = groups.filter(g => g.isCurved && g.normal.clone().normalize().getComponent(a) * sgn > 0.2 && (() => {
    const b = new THREE.Box3(); for (const fi of g.faceIndices) for (const q of faces[fi]?.vertices ?? []) b.expandByPoint(q);
    return over([b.min.toArray(), b.max.toArray()], 5);
  })());
  if (!facing.length) return null;
  const oc = await initReplicad(), kit = await import('replicad'), { measureVolume } = kit;
  const inner = group.placement === 'inner', key = `${a}${sgn}|${inner ? 'i' : 'o'}|${t}|${[lo[ua], hi[ua], lo[va], hi[va]].map(x => x.toFixed(1)).join(',')}`;
  const bucket = bentBucket(geo), cached = bucket.get(key);
  if (cached) { try { return deepCopyShape(cached); } catch { bucket.delete(key); } }
  // gövdenin kapağa bakan yüzleri: eğri olanlar + onlara değen düz olanlar (bombenin düz devamı)
  const cand: Array<{ face: OccShape; box: THREE.Box3; curved: boolean }> = [];
  for (const face of solid.faces as OccShape[]) {
    try {
      const b = face.boundingBox.bounds as number[][], nv = face.normalAt(), nl = Math.hypot(nv.x, nv.y, nv.z) || 1;
      if ([nv.x, nv.y, nv.z][a] / nl * sgn <= 0.2 || !over(b, 1)) continue;
      cand.push({ face, box: new THREE.Box3(new THREE.Vector3(...b[0]), new THREE.Vector3(...b[1])), curved: String(face.geomType) !== 'PLANE' });
    } catch { /* yüz okunamadı */ }
  }
  const use = cand.filter(c => c.curved);
  if (!use.length) return null;
  for (const c of cand) if (!c.curved && use.some(k => k.curved && k.box.clone().expandByScalar(1).intersectsBox(c.box))) use.push(c);
  let shell: OccShape = null, zlo = Infinity, zhi = -Infinity;
  for (const c of use) {
    const piece = thickenFace(oc, kit, c.face, t, inner);
    if (!piece) continue;
    zlo = Math.min(zlo, c.box.min.getComponent(a)); zhi = Math.max(zhi, c.box.max.getComponent(a));
    try { shell = shell ? shell.fuse(piece) : piece; } catch { /* parça eklenemedi */ }
  }
  if (!shell) return null;
  // kapağın dikdörtgeni, kapak ekseni boyunca kabuğun bütün derinliğini aşan prizma
  const n = [0, 0, 0] as Vec3; n[a] = sgn;
  const front = (sgn > 0 ? zhi : zlo) + sgn * (t + 5), depth = zhi - zlo + 2 * t + 10;
  const verts = vertices.map(q => { const w = [...q] as Vec3; w[a] = front; return w; });
  try {
    const prism = await createPanelFromVirtualFace(verts, n, depth, 0), out = shell.intersect(prism);
    if (!(measureVolume(out) > 1)) return null;
    if (bucket.size > 24) bucket.delete(bucket.keys().next().value as string);
    bucket.set(key, deepCopyShape(out));
    return out;
  } catch (e) { console.warn('[YAGO][MOTOR] bükümlü kapak kurulamadı:', errMsg(e)); return null; }
}
/** EĞRİ YÜZÜ İZLEYEN KAPAK (DoorGroup.curve — tık eğri yüze geldi; bkz. DoorService › EĞRİ YÜZDE KAPAK): üye yüzeyin açınımında s0 … s1 (yay boyu)
 *  × w0 … w1 (süpürme ekseni) dikdörtgenidir. Katı = kesit çizgisindeki gövde yüzlerinin kabuğu ∩ üyenin ŞERİT PRİZMASI (kesit çizgisinin s0 … s1
 *  parçası, kabuğu iki yandan 2 mm aşacak kadar ötelenmiş, uçları yüzeye dik; süpürme ekseninde w0 … w1). Ön / arka yüz gövdenin gerçek
 *  yüzeyidir (yay yay kalır), derzler yüzeye diktir, çevrenin tamamını saran kapak da (yuvarlak ada) tek prizmayla çıkar. Kabuk kurulamazsa
 *  şeridin kendisi (kalınlığı kadar ötelenmiş, fasetli) döner.
 *  Süre (2 çekirdekli deneme ortamı): yay (silindir) yüzde kabuk ≈ 0,05–0,2 sn + kapak başına ≈ 0,1 sn; elips yüzde kabuk ≈ 2 sn + kapak başına
 *  ≈ 1,2 sn (öteleme yüzeyi serbest eğridir) — şeridin uzun kenarları bu yüzden seyreltilir (DoorService.runBand). */
const _curveShell = new WeakMap<THREE.BufferGeometry, Map<string, OccShape>>();
/** Gövde yüzü kesit çizgisinin üzerinde mi (üç örnek noktası da çizgide ve yüzün süpürme aralığında). */
function faceOnRun(face: OccShape, run: DoorRun): boolean {
  const on = (pts: number[][]) => pts.every(([u, v]) => {
    const q = face.pointOnSurface(u, v), p: Vec3 = [q.x, q.y, q.z];
    return runDistance(run, p) < 0.4 && p[run.e] > run.w0 - 0.5 && p[run.e] < run.w1 + 0.5;
  });
  try { return on([[0.5, 0.5], [0.12, 0.5], [0.88, 0.5]]) || on([[0.5, 0.5], [0.5, 0.12], [0.5, 0.88]]); } catch { return false; }
}
/** KESİT ÇİZGİSİNİN KABUĞU: zincirdeki gövde yüzlerinin `d` kalınlığında (+ dışa, − içe) tek katısı.
 *  Önce KESİTTEN: yüzlerin alt (yoksa üst) kenarları tek tel yapılır, tel kesit düzleminde `d` ötelenir (yay yay kalır; teğet olmayan köşede dışa
 *  yay, içe kesişim), iki telin arası yüz olur ve süpürme ekseninde uzatılır. Tek katı çıkar: yüz başına kalınlaştırıp kaynatmak teğet olmayan
 *  komşuda kama boşluk / üst üste binen uç bırakıyor, kaynak onları tek katı yapamıyordu — kapakta kırık yerlerinde çizgi (Goker, 29 Ara 2026:
 *  "kapak tek panel ancak üzerinde çizgi var"; gövde kutusunun kırptığı daire = yay + dar düz + yay). Kesitten kurulamazsa eski yol.
 *  `pad`: süpürme ekseninde iki uçtan taşma (eğri gövde paneli: eğik komşuya dayanan uç — fazlasını gövde kesişimi atar). */
async function runShell(parent: Shape, run: DoorRun, d: number, pad = 0): Promise<OccShape | null> {
  const solid = parent.replicadShape as OccShape;
  const oc = await initReplicad(), kit = await import('replicad'), { assembleWire, makeFace, makeLine, basicFaceExtrusion, Vector, cast, measureVolume } = kit;
  const faces: OccShape[] = (solid.faces as OccShape[]).filter(f => faceOnRun(f, run));
  if (!faces.length) return null;
  const v3 = (q: OccShape): Vec3 => [q.x, q.y, q.z];
  for (const [lvl, h] of [[run.w0, run.w1 - run.w0], [run.w1, run.w0 - run.w1]]) {
    try {
      const at = (q: Vec3) => Math.abs(q[run.e] - lvl) < 1e-3;
      const edges: Array<{ e: OccShape; s: number }> = [];
      for (const f of faces) for (const ed of f.clone().outerWire().edges as OccShape[]) {   // kopyada: outerWire() yüz sarmalayıcısını SİLER
        const m = v3(ed.pointAt(0.5));
        if (at(v3(ed.startPoint)) && at(v3(ed.endPoint)) && at(m) && runDistance(run, m) < 0.4) edges.push({ e: ed, s: runNearest(run, m).s });
      }
      if (!edges.length) continue;
      const wire = assembleWire(edges.sort((a, b) => a.s - b.s).map(x => x.e));
      // öteleme: işaret telin yönüne bağlıdır → sonucun ortası kesit çizgisinin istenen yanında mı diye bakılır
      let off: OccShape = null;
      for (const dist of [d, -d]) {
        const mk = new oc.BRepOffsetAPI_MakeOffset_3(wire.wrapped, oc.GeomAbs_JoinType.GeomAbs_Arc, !run.closed);
        try {
          mk.Perform(dist, 0);
          const w = deepCopyShape(cast(mk.Shape())) as OccShape, near = runNearest(run, v3(w.pointAt(0.37)));   // kopya: kurucu silinince sonucu da gider
          if (Math.abs(near.off - d) < Math.abs(d) * 0.2 + 0.5) { off = w; break; }
        } catch { /* bu işaretle ötelenmedi */ } finally { mk.delete(); }
      }
      if (!off) continue;
      const ev: Vec3 = [0, 0, 0], back: Vec3 = [0, 0, 0]; ev[run.e] = h + Math.sign(h) * 2 * pad; back[run.e] = -Math.sign(h) * pad;
      let out: OccShape;
      if (run.closed) {
        const a = basicFaceExtrusion(makeFace(wire), new Vector(ev)), b = basicFaceExtrusion(makeFace(off), new Vector(ev));
        out = d > 0 ? b.cut(a) : a.cut(b);
      } else {
        // Halka: tel → uç çizgisi → ötelenmiş telin kenarları (o uçtan başlayıp SIRAYLA) → öbür uç çizgisi. Tel kurucu bir kenarı ancak o anki
        // tele değiyorsa ekler; ötelenmiş tel bütün olarak verilince kenar sırası / yönü tutmadığında sessizce atlanıyor, halka kapanmıyordu
        // (S yüzde kapak gövdenin İÇİNDE ince bir dilim çıkıyordu).
        const dist = (p: Vec3, q: Vec3) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
        const ws = v3(wire.startPoint), we = v3(wire.endPoint);
        const rest = (off.edges as OccShape[]).map(e => ({ e, a: v3(e.startPoint), b: v3(e.endPoint) }));
        // ötelenmiş telin serbest uçları: yalnız bir kenara değen köşeler
        const tips = rest.flatMap(x => [x.a, x.b]).filter(q => rest.filter(x => dist(x.a, q) < 1e-3 || dist(x.b, q) < 1e-3).length === 1);
        if (tips.length !== 2) continue;
        const near = dist(tips[0], we) <= dist(tips[1], we) ? tips[0] : tips[1], far = near === tips[0] ? tips[1] : tips[0];
        const ordered: OccShape[] = [];
        for (let at = near; rest.length;) {
          const k = rest.findIndex(x => dist(x.a, at) < 1e-3 || dist(x.b, at) < 1e-3);
          if (k < 0) break;
          const [x] = rest.splice(k, 1);
          ordered.push(x.e); at = dist(x.a, at) < 1e-3 ? x.b : x.a;
        }
        if (rest.length) continue;
        const loop = assembleWire([wire, makeLine(we, near), ...ordered, makeLine(far, ws)]);
        if (!loop.isClosed) continue;
        out = basicFaceExtrusion(makeFace(loop), new Vector(ev));
      }
      const vol = measureVolume(out), want = run.L * Math.abs(d) * (Math.abs(h) + 2 * pad);
      // kopya: tel gövdenin kendi kenarlarından kuruldu — katı gövdeyle kenar paylaşmasın (panelin kesimleri gövdeyi kirletirdi)
      if (vol > want * 0.5 && vol < want * 1.6) { const own = deepCopyShape(out) as OccShape; return pad ? own.translate(back) : own; }
    } catch (e) { console.warn('[YAGO][MOTOR] eğri yüz kabuğu kesitten kurulamadı:', errMsg(e)); }
  }
  // eski yol: yüz yüz kalınlaştır, kaynat, kırıkları doldur
  let shell: OccShape = null;
  for (const f of faces) {
    try { const piece = thickenFace(oc, kit, f, Math.abs(d), d < 0); if (piece) shell = shell ? shell.fuse(piece) : piece; } catch { /* kalınlaşmadı */ }
  }
  return shell ? fillRunKinks(shell, run, d) : null;
}
/** KIRIK DOLGUSU (kabuk kesitten kurulamadığında): teğet olmayan iki komşu yüzün kabukları (her biri kendi yüzeyine dik biter) kırıkta kama boşlukla ayrılır — kapak tek katı
 *  olmaz, sahnede derz gibi çizgi çıkar (Goker, 29 Ara 2026: "kapak tek panel ancak üzerinde çizgi var" — gövde kutusunun kırptığı daire).
 *  Her kırığa, köşe + iki yanın `d` ötelenmiş ucundan oluşan üçgen prizma kaynatılır (kabuklar örtüşüyorsa üçgen zaten içlerindedir). */
async function fillRunKinks(shell: OccShape, run: DoorRun, d: number): Promise<OccShape> {
  let out = shell;
  for (const k of run.kinks) {
    try {
      const n: Vec3 = [0, 0, 0]; n[run.e] = 1;
      const tri = [k.p, { x: k.p.x + k.a.x * d, y: k.p.y + k.a.y * d }, { x: k.p.x + k.b.x * d, y: k.p.y + k.b.y * d }];
      out = out.fuse(await createPanelFromVirtualFace(tri.map(q => runTo3(run, q, run.w1)), n, run.w1 - run.w0, 0));
    } catch { /* bu kırık doldurulamadı */ }
  }
  return out;
}
async function curveDoorSolid(parent: Shape, group: Pick<DoorGroup, 'curve' | 'placement'>, span: VirtualFace['doorSpan'], t: number): Promise<OccShape | null> {
  const solid = parent.replicadShape, geo = parent.geometry, run = group.curve ? doorRunOf(parent, group.curve) : null;
  if (!solid || !geo || !run || !span || !(span.s1 - span.s0 > 0.5) || !(span.w1 - span.w0 > 0.5)) return null;
  const inner = group.placement === 'inner', sig = `${run.e}|${run.L.toFixed(2)}|${run.pts[0].x.toFixed(2)},${run.pts[0].y.toFixed(2)}|${run.hand}|${inner ? 'i' : 'o'}|${t}`;
  const key = `curve|${sig}|${[span.s0, span.s1, span.w0, span.w1].map(x => x.toFixed(2)).join(',')}`;
  const bucket = bentBucket(geo), cached = bucket.get(key);
  if (cached) { try { return deepCopyShape(cached); } catch { bucket.delete(key); } }
  const { measureVolume } = await import('replicad');
  // 1) kabuk — kesit başına bir kez
  let shells = _curveShell.get(geo);
  if (!shells) { shells = new Map(); _curveShell.set(geo, shells); }
  let shell: OccShape = shells.get(sig) ?? null;
  if (shell === null && !shells.has(sig)) {
    shell = await runShell(parent, run, inner ? -t : t);
    if (shells.size > 8) shells.delete(shells.keys().next().value as string);
    shells.set(sig, shell ? deepCopyShape(shell) : null);
  } else if (shell) shell = deepCopyShape(shell);
  // 2) üyenin şerit prizması
  const prism = (poly: Array<{ x: number; y: number }>): Promise<OccShape> => {
    const n: Vec3 = [0, 0, 0]; n[run.e] = 1;
    return createPanelFromVirtualFace(poly.map(p => runTo3(run, p, span.w1)), n, span.w1 - span.w0, 0);
  };
  let out: OccShape = null;
  try {
    if (shell) { const cut = shell.intersect(await prism(runBand(run, span.s0, span.s1, inner ? -t : 0, inner ? 0 : t))); if (measureVolume(cut) > 1) out = cut; }
  } catch (e) { console.warn('[YAGO][MOTOR] eğri yüz kapağı kabuktan kesilemedi:', errMsg(e)); }
  try { if (!out) out = await prism([...runOffset(run, span.s0, span.s1, inner ? 0 : t), ...runOffset(run, span.s0, span.s1, inner ? -t : 0).reverse()]); } catch (e) { console.warn('[YAGO][MOTOR] eğri yüz kapağı kurulamadı:', errMsg(e)); return null; }
  if (!out) return null;
  if (bucket.size > 48) bucket.delete(bucket.keys().next().value as string);
  bucket.set(key, deepCopyShape(out));
  return out;
}
async function fitDoorToBody(rp: any, panel: Shape, parent: Shape, children: Shape[], vfs: VirtualFace[], /** bükümlü kapak: gövde yüzünün kabuğudur — yüz çevresiyle kesilmez */ bent = false): Promise<any> {
  const group = useAppStore.getState().doorGroups.find(g => g.id === (panel.parameters as any)?.doorGroupId);
  if (!group) return rp;
  // Bükümlü DIŞ kapak gövde yüzünün DIŞ kabuğudur: gövdenin içindeki panellere değmez. Panel kutusuyla kesilirse (düz kapak varsayımı) kapağın
  // kutusu panelleri kapsadığı için üst / alt panelin KUTUSUNA düşen kısmı oyuluyor, kapak basamaklı — iki parça gibi — çıkıyordu.
  if ((bent || group.curve) && group.placement === 'outer') return rp;
  const eg = edgeGapsOf(group);
  return fitSlabToBodyFace(rp, panel.id, parent, children, vfs, group.axis, group.side, Math.min(eg.uMin, eg.uMax, eg.vMin, eg.vMax),
    sheetPointsOf(vfOfPanel(panel, vfs), panelThickness(panel)), bent || !!group.curve);
}
/** Gövdenin DUVAR paneli: gövde yüzünün kendi düzleminde duran düz panel (iç üye / üst üste / taşınmış / dönmüş değil).
 *  İç kapak ve arkalık duvarın içinden geçemez. */
const isWallPanel = (p: Shape, vf: VirtualFace | undefined): boolean =>
  !!vf && !isInteriorPanel(p) && !isSheetPanel(p) && !panelHasRotation(p) && !vf.stackBaseVfId && !(vf.stackDepth && vf.stackDepth > 0) && !hasMoveSteps(p);
/** Levha gövde kutusunun DIŞINDA mı (çakma arkalık gövdenin arkasında durur → gövdeyle kesişimi boştur)? */
function slabOutsideBody(rp: any, parent: Shape, axis: 0 | 1 | 2): boolean {
  const bb = parent.geometry ? localBboxOf(parent.geometry) : null;
  if (!bb) return false;
  const b = rp.boundingBox.bounds as [number[], number[]], mid = (b[0][axis] + b[1][axis]) / 2;
  return mid < bb.min.getComponent(axis) || mid > bb.max.getComponent(axis);
}
/** Levhanın (kapak / arkalık) köşe noktaları: VF çokgeni + kalınlık. */
const sheetPointsOf = (vf: VirtualFace | undefined, t: number): THREE.Vector3[] | null => {
  if (!vf?.vertices?.length) return null;
  const n = vfNormal(vf);
  return vf.vertices.flatMap(v => { const p = toVector3(v); return [p, p.clone().addScaledVector(n, -t)]; });
};
/** Levha düz (eğik) panelin katmanına gerçekten giriyor mu? Girmiyorsa — kenarı panelin yüzüne tam oturuyorsa (2B kesici oraya kesmiştir) —
 *  kesim eş-düzlemli bir boolean olur: hiçbir şey çıkarmaz ama o kenarın yüzünü bozabilir (alanı 0 yüz, eksik mesh, yanlış hacim). */
function sheetMissesSlab(pts: THREE.Vector3[] | null | undefined, slab: Shape, pad: number): boolean {
  if (!pts?.length || !slab.geometry) return false;
  const n = largestFaceNormal(slab.geometry);
  if (!n) return false;
  const r = projRange(uniqueMeshPoints(slab.geometry), n), s = projRange(pts, n);
  return s.max <= r.min - pad + 0.3 || s.min >= r.max + pad - 0.3;
}
async function fitSlabToBodyFace(
  rp: any, selfId: string | null, parent: Shape, children: Shape[], vfs: VirtualFace[], axis: 0 | 1 | 2, side: 1 | -1, gap: number,
  /** Levhanın köşe noktaları (verilirse eğik panelle eş-düzlemli boş kesim atlanır). */ sheetPts?: THREE.Vector3[] | null,
  /** Yüz çevresi maskesi uygulanmaz (bükümlü kapak). */ noMask = false,
): Promise<any> {
  const panel = { id: selfId }, group = { axis, side };
  try {
    const bb = rp.boundingBox.bounds as [number[], number[]];
    const box = new THREE.Box3(new THREE.Vector3(...bb[0]), new THREE.Vector3(...bb[1]));
    const a = group.axis;
    const mask = noMask ? null : await bodyFaceMask(parent, a, group.side, box, gap, bb[0][a] - 20, bb[1][a] + 20);
    if (mask) { const cut = await intersectByCut(rp, mask); if (cut) { assertBounds(cut); rp = cut; } }
    // İç kapak: eğri / eğimli gövde panellerinin iç yüzünde (boşlukla) biter.
    for (const c of children) {
      if (c.id === panel.id || isSheetPanel(c) || isInteriorPanel(c)) continue;
      const fresh = shapeById(c.id);
      const vfc = vfs.find(f => f.id === (c.parameters as any)?.virtualFaceId);
      if (!fresh?.replicadShape || !fresh.geometry || !vfc) continue;
      const curved = isCurvedPanel(fresh), tilted = !curved && vfIsTilted(vfc);
      const cb = localBboxOf(fresh.geometry);
      if (!curved && !tilted) {
        // DÜZ gövde paneli, levhanın dikdörtgeninin İÇİNDE kaldıysa (sınır seçilmemiş: bombeli / basamaklı üstte dikdörtgen gövde
        // kenarına kadar uzanır): iç kapak onun içinden geçmesin → panelin kutusu, levha düzleminde boşluk kadar büyütülüp çıkarılır.
        // Sınır paneli kapağa zaten boşluk kadar uzaktır (kutular örtüşmez) → dokunulmaz. Dış kapak panelin önündedir → örtüşmez.
        if (!cb || !isWallPanel(fresh, vfc)) continue;
        const g = Math.max(gap, 0), sb = rp.boundingBox.bounds as number[][];
        const lo = cb.min.toArray(), hi = cb.max.toArray();
        for (const k of [0, 1, 2]) if (k !== a) { lo[k] -= g; hi[k] += g; }
        if ([0, 1, 2].some(k => Math.min(hi[k], sb[1][k]) - Math.max(lo[k], sb[0][k]) < 0.5)) continue;
        try { const cut = rp.cut(await createReplicadBoxAt(lo, hi)); assertBounds(cut); rp = cut; } catch { /* kesilemeyen panel atlanır */ }
        continue;
      }
      if (!cb || !boundsOverlapBox(rp.boundingBox.bounds, cb.clone().expandByScalar(Math.max(gap, 0) + 0.5))) continue;
      if (tilted && sheetMissesSlab(sheetPts, fresh, Math.max(gap, 0))) continue;
      try {
        const tools: any[] = [];
        if (curved && !hasAnySteps(fresh)) { const big = await curvedPanelSolid(parent, vfc, panelThickness(fresh) + Math.max(gap, 0)); if (big) tools.push(big); }
        if (!tools.length) {
          tools.push(deepCopyShape(fresh.replicadShape));
          if (tilted && gap > 0) tools.push(deepCopyShape(fresh.replicadShape).translate(-vfc.normal[0] * gap, -vfc.normal[1] * gap, -vfc.normal[2] * gap));
        }
        for (const t of tools) { const cut = rp.cut(t); assertBounds(cut); rp = cut; }
      } catch { /* kesilemeyen panel atlanır */ }
    }
  } catch (e) { console.warn('[YAGO][MOTOR] kapak gövde şekline sığdırılamadı:', errMsg(e)); }
  return rp;
}

// Önizlemenin gerçek şekli (Scene): kutu önizleme hemen çizilir, OCC ile kesilmişi hazır olunca yerini alır. Düz kutu gövdede null.
const soupOf = (rp: any): Float32Array => {
  const g = convertReplicadToThreeGeometry(rp), pos = g.getAttribute('position') as THREE.BufferAttribute, idx = g.getIndex();
  const n = idx ? idx.count : pos.count, out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const v = idx ? idx.getX(i) : i; out[i * 3] = pos.getX(v); out[i * 3 + 1] = pos.getY(v); out[i * 3 + 2] = pos.getZ(v); }
  g.dispose();
  return out;
};
/** Birden çok parçaya bölünmüş üçgen çorbasından tohuma en yakın bağlı parça (eğik panelin öte yanındaki artık atılır). */
function soupComponentAt(soup: Float32Array, seed: Vec3): Float32Array {
  const nt = soup.length / 9, parent = new Int32Array(nt * 3), ids = new Map<string, number>();
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let i = 0; i < nt * 3; i++) {
    const k = `${Math.round(soup[i * 3] * 20)},${Math.round(soup[i * 3 + 1] * 20)},${Math.round(soup[i * 3 + 2] * 20)}`;
    const j = ids.get(k);
    if (j == null) { ids.set(k, i); parent[i] = i; } else parent[i] = j;
  }
  for (let t = 0; t < nt; t++) { const a = find(t * 3), b = find(t * 3 + 1), c = find(t * 3 + 2); parent[b] = a; parent[c] = a; }
  const boxes = new Map<number, { min: number[]; max: number[]; tris: number[] }>();
  for (let t = 0; t < nt; t++) {
    const r = find(t * 3);
    let b = boxes.get(r);
    if (!b) { b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], tris: [] }; boxes.set(r, b); }
    b.tris.push(t);
    for (let i = t * 9; i < t * 9 + 9; i++) { const a = i % 3; if (soup[i] < b.min[a]) b.min[a] = soup[i]; if (soup[i] > b.max[a]) b.max[a] = soup[i]; }
  }
  if (boxes.size <= 1) return soup;
  let best: { tris: number[] } | null = null, bestD = Infinity;
  for (const b of boxes.values()) {
    let d = 0;
    for (let a = 0; a < 3; a++) { const q = Math.max(b.min[a] - seed[a], 0, seed[a] - b.max[a]); d += q * q; }
    if (d < bestD) { bestD = d; best = b; }
  }
  const out = new Float32Array(best!.tris.length * 9);
  best!.tris.forEach((t, i) => out.set(soup.subarray(t * 9, t * 9 + 9), i * 9));
  return out;
}
const previewNeedsRefine = (parent: Shape, cutters: Shape[]) => bodyIsShaped(parent) || cutters.some(isCurvedPanel);
const shapingPanels = (parent: Shape, ids?: string[]): Shape[] => {
  const st = useAppStore.getState();
  return childPanelsOf(parent.id, st.shapes).filter(p => !!p.replicadShape && !!p.geometry && !isSheetPanel(p) && (!ids || ids.includes(p.id))
    && (isCurvedPanel(p) || panelHasRotation(p) || vfIsTilted(vfOfPanel(p, st.virtualFaces))));
};
/** Önizleme katısını panellerin katısıyla keser; kutusu değmeyen / kesilemeyen panel atlanır. */
function cutByPanels(rp: any, panels: Shape[]): any {
  for (const p of panels) {
    try {
      if (!boundsOverlapBox(rp.boundingBox.bounds, localBboxOf(p.geometry)!)) continue;
      const cut = rp.cut(deepCopyShape(p.replicadShape)); assertBounds(cut); rp = cut;
    } catch { /* kesilemeyen panel atlanır */ }
  }
  return rp;
}
/** Hacim adayı: bölge kutuları ∩ gövde − (eğri / eğik sınır panelleri). `cutPanelIds` = ızgaradaki katı + eğik panel kimlikleri. */
export async function refinedVolumeSurface(
  parent: Shape, boxes: CavityBox[], seed: Vec3, cutPanelIds: string[],
  /** "Biçimi izleyen" seçenek: bu panellerin çizim ceplerinin verilen kutulardaki kısmı hacme eklenir (gerçek kesim yüzüyle). */
  fit?: { ids: string[]; boxes: CavityBox[] },
): Promise<Float32Array | null> {
  const cutters = shapingPanels(parent, cutPanelIds);
  const st = useAppStore.getState();
  const pockets = (fit?.ids ?? []).map(id => ({ pk: _sketchPockets.get(id), p: shapeById(id, st.shapes) })).filter(x => !!x.pk && x.pk.uuid === x.p?.geometry?.uuid).map(x => x.pk!);
  if (!boxes.length || !parent.replicadShape || !(previewNeedsRefine(parent, cutters) || pockets.length)) return null;
  try {
    // Önizleme ana iş parçacığında kesilir: her boolean'dan sonra (≈ 25 ms'yi geçtiyse) olay döngüsüne dönülür → imleç / ok animasyonu
    // donmaz. Hücre kutuları önce birleştirilir (11 hücrelik bölgede 10 kaynak yerine 1–3).
    let last = performance.now();
    const tick = async () => { if (performance.now() - last > 24) { await new Promise<void>(r => setTimeout(r, 0)); last = performance.now(); } };
    let rp: any = null;
    for (const b of mergeRegionBoxes(boxes)) { const x = await createReplicadBoxAt(b.min, b.max); rp = rp ? rp.fuse(x) : x; await tick(); }
    if (bodyIsShaped(parent)) { const c = await intersectByCut(rp, deepCopyShape(parent.replicadShape)); if (!c) return null; rp = c; await tick(); }
    for (const p of cutters) { rp = cutByPanels(rp, [p]); await tick(); }
    // Cepler ve gölgeleri (boşluktan geçip gidilebilen yere kadar): kutu, süpürme ekseninde gövdeye kadar uzatılır; öteki paneller keser.
    const bodyBox = localBboxOf(parent.geometry), others = childPanelsOf(parent.id, st.shapes).filter(p => !!p.replicadShape && !!p.geometry && !isSheetPanel(p));
    for (const pk of bodyBox ? pockets : []) {
      const n = new THREE.Vector3(...pk.n), k = maxAxis(n);
      const [plo, phi] = pk.rp.boundingBox.bounds as number[][], [tlo, thi] = pk.shaped.boundingBox.bounds as number[][];
      const s = (plo[k] + phi[k]) / 2 >= seed[k] ? 1 : -1;
      const d = n.normalize().multiplyScalar(n.getComponent(k) * s >= 0 ? 1 : -1);
      // GÖLGE PARÇALARI aday kutusundan bağımsızdır: cep + yön başına BİR KEZ kurulur ve kardeşin kalan malzemesi o anda düşülür
      // ((parça ∩ kutu) − kardeş = (parça − kardeş) ∩ kutu). Eskiden her aday kutusunda parçalar yeniden süpürülüyor, en pahalı kesim
      // (eğik prizma − yaylı kardeş) her kutuda yineleniyordu. Cep kaydı yenilenince (kardeş değişti) depo onunla birlikte düşer.
      const reach = bodyBox!.getSize(new THREE.Vector3()).length() + 50, dk = `${s}|${reach.toFixed(1)}`;
      let byDir = _fitShadow.get(pk);
      if (!byDir) { byDir = new Map(); _fitShadow.set(pk, byDir); }
      let pieces = byDir.get(dk);
      if (!pieces) {
        const src = deepCopyShape(pk.rp).translate(-d.x * 0.05, -d.y * 0.05, -d.z * 0.05) as Shape3D;
        const raw = shadowPieces(src, d.multiplyScalar(reach));
        await tick();
        // Kardeşi boydan boya geçen dik cebin prizması kardeşin malzemesine girmez (fillSketchPockets ile aynı kural).
        const through = raw[0] !== src && Math.abs(pk.n[k]) > 0.9999 && Math.abs((phi[k] - plo[k]) - (thi[k] - tlo[k])) < 0.05;
        pieces = [];
        for (const piece of raw) {
          let x = piece;
          if (!through) { try { const c = x.cut(deepCopyShape(pk.shaped)) as Shape3D; assertBounds(c); x = c; } catch { /* kardeşin malzemesiyle kesişmiyor */ } await tick(); }
          pieces.push(x);
        }
        byDir.set(dk, pieces);
      }
      const owner = [...fit!.ids].find(id => _sketchPockets.get(id) === pk);
      // Aday kutuları da birleştirilir (7 hücre yerine 1–3 kutu): her kutu süpürme ekseninde gövdeye kadar uzatıldığından birleşim aynıdır.
      for (const b of mergeRegionBoxes(fit!.boxes)) {
        const mn = [...b.min], mx = [...b.max];
        if (s > 0) mx[k] = bodyBox!.max.getComponent(k); else mn[k] = bodyBox!.min.getComponent(k);
        for (const piece of pieces) {
          try {
            const [slo, shi] = piece.boundingBox.bounds as number[][];
            if ([0, 1, 2].some(q => shi[q] < mn[q] + 0.01 || slo[q] > mx[q] - 0.01)) continue;   // kutuya girmiyor
            let add = deepCopyShape(piece).intersect(await createReplicadBoxAt(mn, mx)) as Shape3D;   // depodaki parçaya boolean dokunmaz
            assertBounds(add);
            await tick();
            for (const p of others) {
              if (p.id === owner) continue;
              const ab = add.boundingBox.bounds as number[][], cb = localBboxOf(p.geometry)!;
              if ([0, 1, 2].some(q => Math.min(ab[1][q], cb.max.getComponent(q)) - Math.max(ab[0][q], cb.min.getComponent(q)) < 0.5)) continue;
              const tool = await plainCutterOf(p);
              if (!tool) continue;
              try { const c = add.cut(tool) as Shape3D; assertBounds(c); add = c; } catch { /* kesilemeyen panel atlanır */ }
              await tick();
            }
            assertBounds(add);
            rp = rp.fuse(add);
            await tick();
          } catch { /* bu kutuda parça yok */ }
        }
      }
    }
    return soupComponentAt(soupOf(rp), seed);
  } catch (e) { console.warn('[YAGO][MOTOR] hacim önizlemesi inceltilemedi:', errMsg(e)); return null; }
}
/** Kapak / arkalık adayı: motorun o levhaya uyguladığı şekillendirmeyle (kapak: ön yüz çevresi − boşluk; arkalık: gövde ∩, panel iç yüzü). */
export async function refinedSlabSurface(
  parent: Shape, kind: 'door' | 'back', poly: { normal: Vec3; vertices: Vec3[] }, thickness: number, axis: 0 | 1 | 2, side: 1 | -1, gap: number,
  /** kapak: yerleşim (bükümlü kapak önizlemesi motorla aynı kabuktan kesilir) */ placement?: 'inner' | 'outer',
): Promise<Float32Array | null> {
  const st = useAppStore.getState();
  const kids = childPanelsOf(parent.id, st.shapes);
  if (!parent.replicadShape || !bodyIsShaped(parent)) return null;
  try {
    let rp = await createPanelFromVirtualFace(poly.vertices, poly.normal, thickness);
    if (!rp) return null;
    // Vurgu = kapak: kapağa bakan eğri yüz varsa önizleme de motorun kuracağı bükümlü kapaktır (düz levha değil).
    const bent = kind === 'door' && placement ? await bentSlabSolid(parent, { axis, side, placement }, poly.vertices, thickness) : null;
    if (bent) rp = placement === 'outer' ? bent : await fitSlabToBodyFace(bent, null, parent, kids, st.virtualFaces, axis, side, gap, null, true);
    else if (kind === 'door' || slabOutsideBody(rp, parent, axis)) rp = await fitSlabToBodyFace(rp, null, parent, kids, st.virtualFaces, axis, side, gap);
    else {
      rp = cutByPanels(await intersectWithBody(rp, parent, false), shapingPanels(parent).filter(p => !panelHasRotation(p)));
    }
    return soupOf(rp);
  } catch (e) { console.warn('[YAGO][MOTOR] levha önizlemesi inceltilemedi:', errMsg(e)); return null; }
}

// BÜYÜT & SIĞDIR: gövdeyle kesişim + SIRADA ÖNCE gelen kardeşlerle kesim; referansa OTURAN ('rest') panel onu kesmez.
async function fitRotatedPanel(
  rp: any, panel: Shape, parent: Shape, siblings: Shape[], orderOf: (s: Shape) => number, refContacts: Map<string, RefContact>,
  /** Katı zaten gövdeyle kesişmiş (taşınmamış eğri yüz paneli — curvedPanelSolid). */ bodyFitted = false,
): Promise<any> {
  let out = bodyFitted ? rp : await intersectWithBody(rp, parent, true);
  const myOrder = orderOf(panel);
  const myRefTargets = stepRefTargets(panel).rotate;
  const solidCut = !panelStampsRegions(panel, parent);
  for (const b of siblings) {
    if (b.id === panel.id || orderOf(b) >= myOrder) continue;
    if (isSheetPanel(b)) continue;   // kapak/arkalık gövde panelini kesmez
    if (myRefTargets.has(b.id) && refContacts.get(b.id) === 'rest') continue;
    const fresh = shapeById(b.id);
    if (!fresh?.replicadShape || !fresh.geometry) continue;
    if (miterJoined(parent, panel, fresh)) continue;   // gönye: iki panel açıortayda değer, kesilecek bir şey yok
    try {
      if (!boundsOverlapBox(out.boundingBox.bounds, localBboxOf(fresh.geometry)!)) continue;
      if (isCurvedPanel(panel) && !isCurvedPanel(fresh)) {
        // Eğri panel: yarım-uzay yok (bombe kardeşin düzlemlerinin iki yanında da durur) — kardeşin kutusuyla, doğrulamalı kesim.
        const tool = await curvedSiblingTool(parent, panel, fresh);
        out = (await robustCut(out, tool ?? fresh.replicadShape, tool ? null : fresh.geometry, `${panel.id} − ${fresh.id}`)).rp;
        continue;
      }
      // Düz basan kardeş: dönmüş basılan, kardeşin büyük yüz düzlemiyle (yarım-uzay) kesilir — katı çıkarması kıymık bırakıyordu.
      // Gövde yüzünü izleyen panelde yarım-uzay kardeşin kapsamıyla sınırlanır (yoksa ulaşmadığı yerden de malzeme alırdı).
      const half = !panelHasRotation(fresh) && !isCurvedPanel(fresh) ? await flatSiblingHalfSpace(out, fresh, panel, solidCut) : null;
      if (half === 'skip') continue;
      if (half && solidCut) {
        // Kapsamla sınırlı araç gerçek kesişimi almalı; Cut eş-düzlemde sessizce boş kalırsa sonsuz yarım-uzaya dönülür.
        const { measureVolume } = await import('replicad');
        const v0 = measureVolume(out);
        let cut: any = null;
        try { cut = out.clone().cut(half); assertBounds(cut); if (!(measureVolume(cut) < v0 - 1)) cut = null; } catch { cut = null; }
        if (!cut) {
          const inf = await flatSiblingHalfSpace(out, fresh, panel);
          if (inf === 'skip') continue;
          cut = inf ? out.cut(inf) : (await robustCut(out, fresh.replicadShape, fresh.geometry, `${panel.id} − ${fresh.id}`)).rp;
        }
        out = cut;
        continue;
      }
      out = half ? out.cut(half) : solidCut || isCurvedPanel(fresh) ? (await robustCut(out, fresh.replicadShape, fresh.geometry, `${panel.id} − ${fresh.id}`)).rp : out.cut(deepCopyShape(fresh.replicadShape));
    } catch { /* kardeş kesimi atlanır */ }
  }
  // EĞRİ YÜZ PANELİ, BÖLÜNMÜŞ YÜZ: sırada önce gelen levha (dikme / raf / panel) yüzü boydan boya kestiyse katı parçalara ayrılmıştır — yalnız
  // TIKLANAN parça paneldir (çıpa = VF.center; düz yüzdeki "tıklanan bölmede kal" kuralı). Öteki parçaya ayrı panel yerleştirilir.
  if (bodyFitted && isCurvedPanel(panel)) { const c = vfOfPanel(panel)?.center; if (c) out = keepMainSolid(out, toVector3(c)); }
  return out;
}

/** Döndürülen panel gövdeye sığsın diye büyütülür; hızlı gövde KURALIYLA kısalmış ucu (ayak payı, baza / kayıt bandı, kısaltılmış uç) yerinde kalır —
 *  yoksa yan panel 2° dönünce zemine kadar uzuyordu. */
async function clipToOwnEnds(rp: any, vf: VirtualFace): Promise<any> {
  const dirs: Vec3[] = [];
  if (vf.quickBand) { if (vf.quickBand.skip > 0.01 || vf.quickBand.from === 'region') dirs.push(vf.quickBand.n); if (vf.quickBand.size != null) dirs.push(vf.quickBand.n.map(x => -x) as Vec3); }
  for (const q of vf.quickEdges ?? []) if (q.amount < -0.01) dirs.push(q.dir);
  let out = rp;
  for (const dir of dirs) {
    const n = toVector3(dir).normalize(), end = Math.max(...vf.vertices.map(p => dot3(p, n)));
    try { const half = await halfSpaceSlab(n.clone().multiplyScalar(end), n, n.clone().negate(), 100000); const cut = half ? out.cut(half) : out; assertBounds(cut); out = cut; } catch { /* uç kesilemezse panel uzun kalır */ }
  }
  return out;
}

/** Hızlı kesişim sınaması (boolean'sız): `out`un bir mesh kenarı kardeşin levhasının içinden geçiyor mu? Evet kesin, hayır değil.
 *  Common sınaması 0,5–15 s sürüyordu. Adımlı kardeşte kullanılmaz. */
function slabPenetratedBy(out: any, sib: Shape, vfB: VirtualFace | undefined): boolean {
  if (!vfB?.vertices || vfB.vertices.length < 3 || vfB.curved || hasAnySteps(sib) || !sib.geometry) return false;
  try {
    const n = vfNormal(vfB);
    const { min: dMin, max: dMax } = projRange(uniqueMeshPoints(sib.geometry), n);
    const lo = dMin + 0.3, hi = dMax - 0.3;
    if (!(hi - lo > 0.5)) return false;
    const { u, v } = getFacePlaneAxes(n);
    const poly = vfB.vertices.map(c => toUV(toVector3(c), u, v)), N = poly.length;
    const insideBy = (q: { x: number; y: number }, margin: number): boolean => {
      let inside = false;
      for (let i = 0, j = N - 1; i < N; j = i++) {
        const a = poly[i], b = poly[j];
        const ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey || 1;
        const tt = Math.max(0, Math.min(1, ((q.x - a.x) * ex + (q.y - a.y) * ey) / L2));
        if (Math.hypot(q.x - (a.x + ex * tt), q.y - (a.y + ey * tt)) < margin) return false;
        if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
      }
      return inside;
    };
    const m = out.mesh({ tolerance: 0.5, angularTolerance: 30 });
    const V = m.vertices as ArrayLike<number>, T = m.triangles as ArrayLike<number>;
    const d = new Float64Array(V.length / 3);
    for (let i = 0; i < d.length; i++) d[i] = V[i * 3] * n.x + V[i * 3 + 1] * n.y + V[i * 3 + 2] * n.z;
    const p = new THREE.Vector3();
    for (let t = 0; t + 2 < T.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = T[t + e], b = T[t + (e + 1) % 3];
      if (a > b) continue;   // her kenar bir kez (üçgen çiftinde ters yönlü ikizi atlanır; sınır kenarında fark etmez)
      const da = d[a], db = d[b];
      if ((da < lo && db < lo) || (da > hi && db > hi)) continue;
      const den = db - da;
      const t0 = Math.abs(den) < 1e-9 ? 0 : Math.max(0, Math.min(1, ((da < db ? lo : hi) - da) / den));
      const t1 = Math.abs(den) < 1e-9 ? 1 : Math.max(0, Math.min(1, ((da < db ? hi : lo) - da) / den));
      const tm = (t0 + t1) / 2;
      p.set(V[a * 3] + (V[b * 3] - V[a * 3]) * tm, V[a * 3 + 1] + (V[b * 3 + 1] - V[a * 3 + 1]) * tm, V[a * 3 + 2] + (V[b * 3 + 2] - V[a * 3 + 2]) * tm);
      const dp = p.dot(n);
      if (dp < lo || dp > hi) continue;
      if (insideBy(toUV(p, u, v), 0.5)) return true;
    }
  } catch { /* mesh alınamadı → boolean sınaması */ }
  return false;
}

/** Eğri yüz paneli, düz kardeşin yüzüne hangi yandan dayanıyor (ortak kıvrımdan): +1 dışbükey (panel kardeşin kavite yanında),
 *  −1 içbükey (panel kardeşin yüz düzleminin dış yanında — bombe yüzün ötesine sarkar), 0 komşu değil / teğet. */
function curvedJointSide(parent: Shape, vfCurved: VirtualFace, vfFlat: VirtualFace | undefined): number {
  const geo = parent.geometry, own = curvedSurfaceIdsOf(parent, vfCurved);
  if (!geo || !own.size || !vfFlat) return 0;
  const sf = panelSurfaceIds(parent, vfFlat);
  let sum = 0;
  for (const c of bodyCreases(geo)) {
    const i: 0 | 1 | null = sf.has(c.s[0]) && own.has(c.s[1]) ? 0 : sf.has(c.s[1]) && own.has(c.s[0]) ? 1 : null;
    if (i === null) continue;
    const ab = c.b.clone().sub(c.a), o = new THREE.Vector3().crossVectors(ab, c.n[i]);
    if (o.lengthSq() < 1e-9) continue;
    o.normalize();
    if (o.dot(c.a.clone().add(c.b).multiplyScalar(0.5).sub(c.c[i])) < 0) o.negate();   // düz yüzün dışına doğru
    const mo = c.n[i === 0 ? 1 : 0].dot(o);
    if (Math.abs(mo) >= 0.05) sum += Math.sign(mo) * ab.length();
  }
  return Math.sign(sum);
}
/** EĞRİ panel ↔ sırada önce gelen DÜZ kardeş: kesici kardeşin kendi çerçevesindeki KUTUSUDUR (eğik kardeşte de).
 *  Eskiden taraf panelin tık noktasından okunup kutu o yana sonsuza açılıyordu; bombe kardeşin düzlemlerinin iki yanında da durduğundan
 *  tık kardeşin öbür yanına düşünce bombenin uzaktaki kısmı da kesiliyordu. Kutu kalınlık ekseninde yalnız panelin BULUNMADIĞI yana
 *  (birleşim kıvrımından: dışbükey → gövdenin dışı, içbükey → kavite) sınırlı kadar taşar: araç yüzü panelin uç yüzüyle eş-düzlem
 *  kalmaz. Dönmüş kardeşte (çerçevesi VF'den okunamaz) null → gerçek katı. */
async function curvedSiblingTool(parent: Shape, panel: Shape, sib: Shape): Promise<any | null> {
  const vfP = vfOfPanel(panel), vfB = vfOfPanel(sib);
  if (!vfP?.curved || !vfB || !sib.geometry?.getAttribute('position')) return null;
  if ((((sib.parameters as any)?.transformSteps ?? []) as Array<{ type?: string }>).some(st => st?.type === 'rotate')) return null;
  const n = vfNormal(vfB), { u, v } = getFacePlaneAxes(n), pts = uniqueMeshPoints(sib.geometry);
  const rn = projRange(pts, n), ru = projRange(pts, u), rv = projRange(pts, v);
  if (!(rn.max - rn.min > 0.5) || !(ru.max - ru.min > 0.5) || !(rv.max - rv.min > 0.5)) return null;
  const side = curvedJointSide(parent, vfP, vfB), E = panelThickness(panel) * 3;
  if (side > 0) rn.max += E; else if (side < 0) rn.min -= E;
  // Yüzü GEÇEN kardeş (dikme / raf, bombeyi boydan boya keser): kutu düzlem içinde panelin kalınlığı kadar taşırılır → eğri panel kardeşin
  // katmanında TAMAMEN kesilir, iki yanı ayrı parça olur (önizlemeyle aynı kural — Geometry.curvedFacePart). Taşırılmazsa kardeşin ulaşmadığı
  // dar şerit (omuz panelinin yanındaki 18 mm) iki yanı köprüler, panel dikmenin içinden geçen tek parça kalırdı.
  const slab = slabFrameOf(sib), geo = parent.geometry;
  if (slab && geo) {
    const { faces, groups } = getFacesAndGroups(geo), hit = matchCurvedFaceGroup(toVector3(vfP.center), vfNormal(vfP), faces, groups);
    if (hit && slabCrosses(slab, (chainOfVf(parent, vfP)?.tris ?? hit.group.faceIndices).flatMap(fi => faces[fi]?.vertices ?? []))) {
      const pad = panelThickness(panel) + SLAB_REACH;
      ru.min -= pad; ru.max += pad; rv.min -= pad; rv.max += pad;
    }
  }
  // Kardeş gövde sınırına dayanıyorsa kutunun o yanı açılır (eş-düzlem yüzde Cut sessizce başarısız oluyordu) — yalnız eksene hizalı yönde.
  const bb = localBboxOf(parent.geometry);
  if (bb) for (const [w, r] of [[u, ru], [v, rv]] as const) {
    const a = Math.abs(w.x) > 0.999 ? 0 : Math.abs(w.y) > 0.999 ? 1 : Math.abs(w.z) > 0.999 ? 2 : -1;
    if (a < 0) continue;
    const pos = w.getComponent(a) > 0, lo = bb.min.getComponent(a), hi = bb.max.getComponent(a);
    if (Math.abs((pos ? r.min : -r.max) - lo) < 0.5) { if (pos) r.min = -100000; else r.max = 100000; }
    if (Math.abs((pos ? r.max : -r.min) - hi) < 0.5) { if (pos) r.max = 100000; else r.min = -100000; }
  }
  const at = (a: number, b: number) => vec3(new THREE.Vector3().addScaledVector(u, a).addScaledVector(v, b).addScaledVector(n, rn.max));
  return createPanelFromVirtualFace([at(ru.min, rv.min), at(ru.max, rv.min), at(ru.max, rv.max), at(ru.min, rv.max)], vec3(n), rn.max - rn.min, 0);
}
/** Düz kardeşin dönmüş paneli kesecek yarım-uzayı. 'skip' = kesişim yok; null = çapa kalınlık içinde (katı kesimine dön). */
async function flatSiblingHalfSpace(out: any, sib: Shape, panel: Shape, /** Yarım-uzay kardeşin düzlem-içi kutusuyla sınırlanır. */ limitToSibling = false): Promise<any | 'skip' | null> {
  /** Kesişim gerçek mi (en ince ekseni ≥ 0.2 mm)? null = Common boş döndü / fırlattı. */
  const probe = (): boolean | null => {
    try {
      const inter = out.clone().intersect(deepCopyShape(sib.replicadShape));
      assertBounds(inter);
      const bb = inter.boundingBox.bounds as number[][];
      return !!bb && Math.min(bb[1][0] - bb[0][0], bb[1][1] - bb[0][1], bb[1][2] - bb[0][2]) >= 0.2;
    } catch { return null; }
  };
  let real = slabPenetratedBy(out, sib, vfOfPanel(sib)) ? true : probe();
  if (!real) {
    // "Kesişmiyor" kararı kesmeyle doğrulanır (Common boş dönebiliyor); Cut'tan sonra incelik sınaması yinelenir.
    const dv = await overlapVolumeByCut(out, deepCopyShape(sib.replicadShape));
    if (!(dv > 1)) return 'skip';
    real = probe() ?? dv >= 500;
    if (!real) return 'skip';
  }
  const vfB = vfOfPanel(sib);
  const n = vfB ? vfNormal(vfB) : largestFaceNormal(sib.geometry);
  if (!n) return null;
  const pts = uniqueMeshPoints(sib.geometry);
  const { min: dMin, max: dMax } = projRange(pts, n);
  const vfP = vfOfPanel(panel);
  const anchorArr = (vfP as any)?.regionAnchor as Vec3 | undefined;
  const anchor = anchorArr ? new THREE.Vector3(...anchorArr) : vfP ? new THREE.Vector3(...vfP.center) : null;
  if (!anchor) return null;
  const aD = anchor.dot(n);
  if (aD > dMin - 0.5 && aD < dMax + 0.5) return null;
  // Çapa dMax tarafındaysa d < dMax kesilir (yarım-uzay dMax düzleminden −n yönüne); dMin tarafındaysa d > dMin kesilir.
  const keepPlus = aD >= dMax;
  const toward = keepPlus ? n.clone() : n.clone().negate();   // kalan taraf
  // Kapsamla sınırlı araç: kardeşin kutusu, kesilen yana sonsuza uzatılmış (gerçek çok köşeli katıyla kesmek bozuk katı üretiyordu).
  const sb = limitToSibling && isFlatNormal(n) ? localBboxOf(sib.geometry) : null;
  if (sb) {
    const ax = Math.abs(n.x) > 0.9 ? 0 : Math.abs(n.y) > 0.9 ? 1 : 2, sgn = [n.x, n.y, n.z][ax] > 0 ? 1 : -1;
    const lo = sb.min.toArray(), hi = sb.max.toArray();
    // d = sgn·koordinat: keepPlus → d < dMax kesilir.
    if ((keepPlus ? 1 : -1) * sgn > 0) lo[ax] = -100000; else hi[ax] = 100000;
    // Kardeş gövde sınırına dayanıyorsa o yan da sonsuza açılır (eş-düzlem yüzde Cut sessizce başarısız oluyordu).
    const bb = localBboxOf(shapeById((panel.parameters as any)?.parentShapeId)?.geometry as THREE.BufferGeometry);
    if (bb) for (let a = 0; a < 3; a++) {
      if (a === ax) continue;
      if (Math.abs(lo[a] - bb.min.getComponent(a)) < 0.5) lo[a] = -100000;
      if (Math.abs(hi[a] - bb.max.getComponent(a)) < 0.5) hi[a] = 100000;
    }
    return createReplicadBoxAt(lo, hi);
  }
  return halfSpaceSlab(n.clone().multiplyScalar(keepPlus ? dMax : dMin), n, toward, 100000);
}

export interface RebuildOpts {
  /** Yalnız bu panel işlem gördü ve sıralama DEĞİŞMEDİ → mümkünse tek-panel modu. */
  changedPanelId?: string;
  orderChanged?: boolean;
  /** Yalnız KESİCİSİ değişen paneller yeniden üretilir — bağlayıcı (kural / bağlayıcı / tip değişimi) ya da aksesuar deliği (ayak · çekmece
   *  rayı: çekmece yerleşince yalnız iki yan panel); geri kalan hiçbir şeye dokunulmaz. */
  connectorsOnly?: boolean;
}
const inFlight = new Set<string>();
const pending = new Map<string, RebuildOpts | undefined>();

/* ───────── İŞ TAKİBİ: durum çubuğundaki ilerleme + animasyonla iç içe üretim ─────────
   Motor ana iş parçacığında çalışır (OCC eşzamanlı). İki şey yapılır:
   1) KARE PAYI — giriş animasyonları motorun işi bitince başlar (entryGate.busy); uzun işte önceden başlamış animasyon oynuyorsa motor adım aralarında tarayıcıya bir kare çizdirir: üretim
      sürerken animasyon akar. Kare payı varken giriş kilitlenir (adım aralarında tıklama sahneyi değiştirmesin; bırakma olayları geçer).
   2) İLERLEME — iş 280 ms'yi geçer ya da kalan tahmin 450 ms'den uzunsa durum çubuğu ilerleme çubuğuna döner (store.engineBusy).
      Süreye göre: her adımın (panel × geçiş) ve işçideki her delik işinin süresi önceki üretimden hatırlanır.
   Motor oturumu (`engineLoad.active`) zincirleme üretimleri kapsar (160 ms ara); ilerleme işçideki delik işleri de bitince kapanır.
   DÜŞÜK ÖZELLİKLİ CİHAZ (27 Ara 2026):
   · Üretim sürerken arayüze haber toplu gider (store.uiGate): bileşenler ara geçişleri değil, kare verildiğindeki durumu çizer.
   · Kare payı aralığı karenin maliyetine uyar (`paintGap`): kare pahalıysa motor arada daha uzun çalışır.
   · İlerleme, üretilen dolabın üstünde de görünür (`engineBusy.bodies` → Scene.BuildBars); kilitliyken bakış serbesttir (`lockedNav`). */
const BUSY = { SHOW_AFTER: 280, SHOW_IF_LEFT: 450, PAINT_ANIM: 12, PAINT_BAR: 100, GRACE: 160, MIN_VISIBLE: 450 } as const;
interface BusyJob {
  t0: number; shown: boolean; shownAt: number; lastPaint: number; title: string; label: string;
  /** Tahmini toplam / biten süre (ms) ve adım sayacı (motor adımları + işçideki delik işleri). */
  totalMs: number; doneMs: number; n: number; i: number;
  /** Gösterilen oran GERİ GİTMEZ: iş büyüyünce (zincirleme üretim) o anki oran taban olur, kalan yol yeni toplama göre dolar. */
  shownFrac: number; floor: number; floorDone: number; seenTotal: number;
  /** Açık tutulan oturumda (hızlı gövde) zincirdeki sonraki üretimler baştan bilinmez: ilerleme DUVAR SAATİYLE, aynı türden önceki
   *  oturumun gerçek süresine (`wallExpect`) göre. Öğrenilmiş süre yoksa (ilk kez) beklenen iş = ilk planın 5 katı (`expect`). */
  expect: number; wallExpect: number; kind: string;
  /** Planlanan adımların tahminleri (sırayla): biten işe adımın PLANDAKİ tahmini eklenir — o arada öğrenilen yeni tahmin değil (aynı panel
   *  bir üretimde iki kez işlenince biten iş toplamı aşıp çubuğu %99'a fırlatıyordu). */
  planQ: number[];
  cur: { key: string; pred: number; t: number } | null;
  /** İşçide bekleyen delik işleri: panel → tahmin. */
  decor: Map<string, number>;
  /** Bu işte üretilen gövdeler (ilerleme dolabın üstünde de gösterilir). */
  bodies: Set<string>;
  engineEnd: ReturnType<typeof setTimeout> | null; endTimer: ReturnType<typeof setTimeout> | null;
}
let _job: BusyJob | null = null;
/** Açık tutulan oturum sayısı (`withEngineSession`): zincirleme üretimden oluşan bir işlem (hızlı gövde) boyunca motor oturumu ve
 *  ilerleme kapanmaz. */
let _holds = 0;
/** Adımın son ölçülen süresi (panel id + geçiş; işçi işi `id|decor`): sonraki üretimin tahmini. */
const _stepMs = new Map<string, number>();
const stepKey = (panel: Shape, final: boolean) => `${panel.id}|${final ? 1 : 0}`;
/** Tür başına ölçülen ortalama süre (ara geçiş / son geçiş / işçideki kesim): ilk kez üretilen panelin tahmini — sabit varsayılan değil
 *  (yeni panel varsayılanla, aynı panelin sonraki adımı ölçümle sayılınca tahminler farklı birimde kalıyordu). */
const _avgMs = { pass: 18, final: 45, decor: 180 };
const avgKey = (key: string): keyof typeof _avgMs => (key.endsWith('|decor') ? 'decor' : key.endsWith('|1') ? 'final' : 'pass');
/** Tahmin: panelin son ölçümü; yoksa türün ortalaması (bombeli panel ağırdır). */
const stepPred = (panel: Shape, final: boolean) =>
  _stepMs.get(stepKey(panel, final)) ?? (isCurvedPanel(panel) || vfOfPanel(panel)?.curved ? Math.max(500, _avgMs.final * 4) : final ? _avgMs.final : _avgMs.pass);
const remember = (key: string, ms: number) => {
  if (_stepMs.size > 4000) _stepMs.clear();
  const old = _stepMs.get(key);
  _stepMs.set(key, old == null ? ms : old * 0.35 + ms * 0.65);
  const k = avgKey(key);
  _avgMs[k] = _avgMs[k] * 0.85 + ms * 0.15;
};
/** Bir karenin maliyeti (ms, yumuşatılmış): arayüzün güncellenmesi + çizim + ekran yenilemesinin beklenmesi. */
let _paintMs = 16;
/** KARE PAYI ARALIĞI (ms): hızlı cihazda sabit (animasyon oynarken 12, yalnız çubuk açıkken 100). Karenin maliyeti 24 ms'yi geçince aralık
 *  maliyetin 1,6 katına uzar: motor sürenin en az ~%60'ını alır. Eskiden kare 80 ms süren tablette motor 12 ms çalışıp 80 ms kare bekliyor,
 *  aynı üretim 5–6 kat uzuyordu. */
const paintGap = (anim: boolean): number => Math.max(anim ? BUSY.PAINT_ANIM : BUSY.PAINT_BAR, _paintMs > 24 ? Math.min(360, _paintMs * 1.6) : 0);
/** Bir kare çizilene kadar bekler (çizimden hemen sonra sürer). Sekme gizliyse / kare gelmezse beklemez. Kareden önce arayüz güncel duruma
 *  getirilir (store.uiGate): üretim sırasında bileşenler yalnız burada ve iş bitince yeniden çizilir. */
const nextPaint = (): Promise<void> => new Promise(res => {
  let done = false;
  const t0 = performance.now();
  const fin = () => { if (!done) { done = true; _paintMs += (Math.min(400, performance.now() - t0) - _paintMs) * 0.3; res(); } };
  if (typeof document === 'undefined' || document.hidden || typeof requestAnimationFrame !== 'function') { setTimeout(() => { if (!done) { done = true; res(); } }, 0); return; }
  uiGate.flush();
  requestAnimationFrame(() => { const ch = new MessageChannel(); ch.port1.onmessage = fin; ch.port2.postMessage(0); });
  setTimeout(fin, 200);
});
/** GİRİŞ KİLİDİ: kare payı verilirken basma / tıklama / tekerlek / tuş olayları yutulur (bırakma olayları geçer — süren sürükleme
 *  takılmasın). Dinleyiciler pencerede, yakalama aşamasında. İmleç "progress". */
let _locked = false, _lockInstalled = false;
const LOCK_EVENTS = ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'wheel', 'keydown', 'keypress', 'touchstart', 'pointermove', 'mousemove', 'dragstart'];
/** KİLİTLİYKEN BAKIŞ (Goker, 27 Ara 2026: "dolap yüklenirken başka işlem yapabileyim"): olay yine yutulur (araçlara ulaşmaz, sahne değişmez),
 *  ama tuvaldeki sürükleme görünümü döndürür, tekerlek / iki parmak yakınlaştırır (store.camNav — depoya dokunmaz). */
let _navDrag: { id: number; x: number; y: number } | null = null;
function lockedNav(type: string, e: Event): void {
  const cv = camNav.canvas;
  if (!cv || e.target !== cv) { if (type === 'pointerdown') _navDrag = null; return; }
  if (type === 'wheel') { const dy = (e as WheelEvent).deltaY; if (dy) camNav.zoom?.(dy < 0 ? 1 : -1); return; }
  const p = e as PointerEvent;
  if (type === 'pointerdown') { _navDrag = p.button === 0 ? { id: p.pointerId, x: p.clientX, y: p.clientY } : null; return; }
  if (type !== 'pointermove' || !_navDrag || p.pointerId !== _navDrag.id) return;
  if (!(p.buttons & 1)) { _navDrag = null; return; }
  camNav.orbit?.(p.clientX - _navDrag.x, p.clientY - _navDrag.y);
  _navDrag.x = p.clientX; _navDrag.y = p.clientY;
}
function lockInput(on: boolean): void {
  if (_locked === on) return;
  _locked = on;
  if (!on) _navDrag = null;
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('yago-busy-lock', on);
  if (!on || _lockInstalled || typeof window === 'undefined') return;
  _lockInstalled = true;
  for (const type of LOCK_EVENTS) window.addEventListener(type, e => {
    if (!_locked) return;
    lockedNav(type, e);
    e.stopImmediatePropagation();
    if (e.cancelable && type !== 'pointermove' && type !== 'mousemove') e.preventDefault();
  }, { capture: true, passive: false });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { _navDrag = null; }, { capture: true, passive: true });
}
function publishBusy(): void {
  const j = _job; if (!j || !j.shown) return;
  const now = performance.now(), total = Math.max(1, j.totalMs, j.expect), elapsed = now - j.t0;
  // İş büyüdüyse yeniden tabanla: gösterilen oran olduğu yerden devam eder, geri düşmez; kalan yol yeni toplamla ölçülür.
  if (total > j.seenTotal) { j.floor = j.shownFrac; j.floorDone = j.doneMs; j.seenTotal = total; }
  const span = Math.max(1, total - j.floorDone);
  const toFrac = (done: number) => Math.min(1, j.floor + (1 - j.floor) * Math.max(0, done - j.floorDone) / span);
  // Açık oturumda öğrenilmiş süre varsa: geçen süre / beklenen süre (bitene dek en çok %97).
  const byWall = _holds && j.wallExpect > 0 ? Math.min(0.97, elapsed / j.wallExpect) : 0;
  const frac = Math.max(j.shownFrac, byWall || toFrac(j.doneMs));
  j.shownFrac = frac;
  const rate = j.doneMs > 60 ? Math.min(6, Math.max(0.3, elapsed / j.doneMs)) : 1;
  // Çubuğun bir sonraki durağı: süren motor adımı ya da (motor boştaysa) işçideki sıradaki delik işi.
  const pred = j.cur?.pred ?? (j.decor.size ? j.decor.values().next().value as number : 0);
  useAppStore.setState({ engineBusy: {
    title: j.title, detail: j.label, frac,
    fracTo: byWall ? Math.min(0.97, (elapsed + Math.max(120, pred * rate)) / j.wallExpect) : Math.max(frac, toFrac(j.doneMs + pred)), stepMs: Math.max(120, pred * rate),
    step: Math.min(j.i, j.n), steps: j.n, startedAt: Date.now() - elapsed, bodies: [...j.bodies],
    etaMs: byWall ? Math.max(0, j.wallExpect - elapsed) : j.doneMs > 60 ? Math.max(0, (total - j.doneMs) * rate) : null,
  } });
}
function closeStep(): void {
  const j = _job; if (!j?.cur) return;
  remember(j.cur.key, performance.now() - j.cur.t);
  j.doneMs += j.cur.pred; j.cur = null;
}
function maybeShow(j: BusyJob, now: number): void {
  if (!j.shown && (now - j.t0 > BUSY.SHOW_AFTER || j.totalMs - j.doneMs > BUSY.SHOW_IF_LEFT)) { j.shown = true; j.shownAt = now; publishBusy(); }
}
function jobEnter(): void {
  engineLoad.active = true; entryGate.busy = true;
  if (_job) {
    if (_job.engineEnd) { clearTimeout(_job.engineEnd); _job.engineEnd = null; }
    if (_job.endTimer) { clearTimeout(_job.endTimer); _job.endTimer = null; }
    return;
  }
  _job = { t0: performance.now(), shown: false, shownAt: 0, lastPaint: 0, title: 'Building panels', label: '', totalMs: 0, doneMs: 0, n: 0, i: 0,
    shownFrac: 0, floor: 0, floorDone: 0, seenTotal: 0, expect: 0, wallExpect: 0, kind: '', planQ: [],
    cur: null, decor: new Map(), bodies: new Set(), engineEnd: null, endTimer: null };
}
/** Oturum türü başına öğrenilmiş GERÇEK süre (ms) — tarayıcıda saklanır (bir sonraki hızlı gövdenin çubuğu toplam süreye göre dolar). */
const SESSION_WALL_KEY = 'yago.engine.sessionMs';
const _sessionWall = new Map<string, number>((() => {
  try { return Object.entries(JSON.parse(localStorage.getItem(SESSION_WALL_KEY) ?? '{}') as Record<string, number>).filter(([, v]) => v > 50 && v < 600000); }
  catch { return []; }
})());
/** Üretilecek adımlar işe eklenir (toplam süre tahmini büyür). */
function jobPlan(steps: Array<{ panel: Shape; final: boolean }>, title?: string): void {
  const j = _job; if (!j) return;
  let ms = 0;
  for (const s of steps) { const p = stepPred(s.panel, s.final); j.planQ.push(p); ms += p; }
  j.totalMs += ms;
  j.n += steps.length;
  if (_holds && j.kind && !j.expect && !j.wallExpect && ms > 0) j.expect = ms * 5;   // ilk kez: öğrenilmiş süre yok
  if (title && !j.shown) j.title = title;
}
/** Adım başı: önceki adım kapanır; animasyon oynuyorsa ya da çubuk açıksa tarayıcıya bir kare çizdirilir. */
async function jobStep(panel: Shape, final: boolean, name: string): Promise<void> {
  const j = _job; if (!j) return;
  closeStep();
  const now = performance.now();
  // Plansız adım (kuyruk boş) toplama da eklenir: biten iş toplamı aşmasın.
  let pred = j.planQ.shift();
  if (pred == null) { pred = stepPred(panel, final); j.totalMs += pred; j.n++; }
  j.cur = { key: stepKey(panel, final), pred, t: now }; j.i++;
  j.label = `${name} · ${Math.min(j.i, j.n)} of ${j.n}`;
  maybeShow(j, now);
  // Animasyon oynuyorsa kısa aralıkla, yalnız çubuk açıksa seyrek kare. Başlamayı bekleyen panel için kare verilmez: motor önce bitsin.
  const anim = entryGate.playing > 0;
  if ((anim || j.shown) && (!j.lastPaint || now - j.lastPaint > paintGap(anim))) {
    lockInput(true);
    publishBusy();
    await nextPaint();
    j.lastPaint = performance.now();
    if (j.cur) j.cur.t = j.lastPaint;   // çizim beklemesi adımın süresine sayılmaz
  }
}
/** Birden çok üretimden oluşan işlemi (hızlı gövde) TEK oturum sayar: aradaki boşluklarda durum çubuğu kapanıp %0'dan yeniden başlamaz,
 *  giriş kilidi ve animasyon kapısı işlem boyunca sürer. */
export async function withEngineSession<T>(title: string, fn: () => Promise<T>): Promise<T> {
  jobEnter();
  const j = _job!, t0 = performance.now();
  if (!j.shown) j.title = title;
  if (!j.kind) { j.kind = title; j.wallExpect = _sessionWall.get(title) ?? 0; }
  _holds++;
  try { return await fn(); }
  finally {
    _holds--;
    // Öğren: bu tür oturumun gerçek süresi (sonraki oturumun çubuğu toplam süreye göre dolsun).
    if (!_holds && _job === j && j.kind === title) {
      const ms = performance.now() - t0, old = _sessionWall.get(title);
      _sessionWall.set(title, old == null ? ms : old * 0.4 + ms * 0.6);
      try { localStorage.setItem(SESSION_WALL_KEY, JSON.stringify(Object.fromEntries(_sessionWall))); } catch { /* depolama kapalı */ }
      j.expect = 0; j.wallExpect = 0;
    }
    jobLeave();
  }
}
/** Motor bir oturumun içinde ya da kuyruğunda iş var mı (kertik eşitlemesi araya girmez, bitmesini bekler). */
export const engineSessionOpen = (): boolean => _holds > 0 || inFlight.size > 0 || pending.size > 0;
/** Adım içi nefes: animasyon oynuyorsa ve son kareden beri 12 ms'den uzun çalışıldıysa bir kare çizdirilir (panel üretimiyle VF yeniden
 *  hesabı arasında — ikisi birlikte tek dilimde animasyonu takıyordu). */
async function jobBreath(): Promise<void> {
  const j = _job; if (!j || !(entryGate.playing > 0)) return;
  const now = performance.now();
  if (j.lastPaint && now - j.lastPaint <= paintGap(true)) return;
  lockInput(true);
  const t = performance.now();
  await nextPaint();
  j.lastPaint = performance.now();
  if (j.cur) j.cur.t += j.lastPaint - t;   // çizim beklemesi adımın süresine sayılmaz
}
/** Delik işi işçiye gitti: ilerlemeye eklenir. */
function jobDecorAdd(panelId: string): void {
  if (!_job) jobEnter();
  const j = _job!, pred = _stepMs.get(`${panelId}|decor`) ?? _avgMs.decor;
  if (j.decor.has(panelId)) return;
  j.decor.set(panelId, pred); j.totalMs += pred; j.n++;
}
/** Delik işi bitti (`ms` null = başarısız / düşürüldü). */
function jobDecorDone(panelId: string, ms: number | null): void {
  if (ms != null) remember(`${panelId}|decor`, ms);
  const j = _job; if (!j) return;
  const pred = j.decor.get(panelId);
  if (pred != null) { j.decor.delete(panelId); j.doneMs += pred; j.i++; }
  if (!j.cur) j.label = j.decor.size ? `Cutting grooves and holes · ${j.decor.size} left` : 'Finishing';
  maybeShow(j, performance.now());
  publishBusy();
  jobLeave();
}
/** Kuyruk boşaldı: motor oturumu kısa bir aradan sonra kapanır (zincirleme üretim aynı oturuma eklenir); ilerleme, işçideki delik işleri
 *  de bitince kapanır. */
function jobLeave(): void {
  const j = _job; if (!j || inFlight.size || pending.size) return;
  closeStep();
  engineIdleNotify();   // kuyruk boş (oturum açık olsa da): gövdelerin birleşimleri kesin → bağlayıcı modelleri okunabilir
  // Motor adımı yok, işçide kesim sürüyor: etiket onu söylesin.
  if (j.decor.size) { j.label = `Cutting grooves and holes · ${j.decor.size} left`; publishBusy(); }
  if (_holds) return;
  // Ana iş parçacığındaki iş bitti: bekleyen giriş animasyonları başlar (zincirleme üretime çok kısa pay).
  if (entryGate.busy) setTimeout(() => { if (!inFlight.size && !pending.size && !_holds) { entryGate.busy = false; engineIdleNotify(); sceneRestCheck(); kickFrames(400); } }, 30);
  if (engineLoad.active && !j.engineEnd) {
    j.engineEnd = setTimeout(() => {
      j.engineEnd = null;
      if (_job !== j || inFlight.size || pending.size || _holds) return;
      engineLoad.active = false;
      lockInput(false);
      if (j.decor.size) { j.label = `Cutting grooves and holes · ${j.decor.size} left`; publishBusy(); }
      jobLeave();
    }, BUSY.GRACE);
    return;
  }
  if (engineLoad.active || j.decor.size) return;
  if (j.shown) { j.label = 'Finishing'; publishBusy(); }
  if (j.endTimer) clearTimeout(j.endTimer);
  j.endTimer = setTimeout(() => {
    if (_job !== j || inFlight.size || pending.size || _holds || j.decor.size) return;
    _job = null;
    if (j.shown) useAppStore.setState({ engineBusy: null });
  }, j.shown ? Math.max(120, BUSY.MIN_VISIBLE - (performance.now() - j.shownAt)) : 0);
}

export async function rebuildPanelsForParent(parentShapeId: string, opts?: RebuildOpts): Promise<void> {
  if (inFlight.has(parentShapeId)) {
    const prevFull = pending.has(parentShapeId) && pending.get(parentShapeId) === undefined;
    if (opts === undefined || !prevFull) pending.set(parentShapeId, opts);
    return;
  }
  inFlight.add(parentShapeId);
  jobEnter();
  _job?.bodies.add(parentShapeId);
  uiGate.hold();   // üretim boyunca arayüze haber toplu gider (kare verilince + bitince)
  const at = (): string => { const b = shapeById(parentShapeId); return b ? JSON.stringify([b.position, b.rotation, b.scale]) : ''; }, from = at();
  try {
    await rebuildOnce(parentShapeId, opts);
    // Üretim sürerken dolap taşındı / döndü: hesapların bir kısmı eski, bir kısmı yeni yerle yapıldı → yeni yerde bir kez daha, tam üretilir.
    const now = at();
    if (now && now !== from) pending.set(parentShapeId, undefined);
  } finally {
    uiGate.release();
    inFlight.delete(parentShapeId);
    if (pending.has(parentShapeId)) {
      const nextOpts = pending.get(parentShapeId);
      pending.delete(parentShapeId);
      await rebuildPanelsForParent(parentShapeId, nextOpts);
    }
    jobLeave();
  }
}

/** Gövdenin rebuild kuyruğu boşalana kadar bekler (rebuildPanelsForParent kuyruğa alınınca erken döner). */
export async function whenRebuildIdle(parentShapeId: string, timeoutMs = 60000): Promise<void> {
  const t0 = Date.now();
  while ((inFlight.has(parentShapeId) || pending.has(parentShapeId)) && Date.now() - t0 < timeoutMs) await new Promise(r => setTimeout(r, 40));
}

/** Gövde "oturdu" mu: motor `quietMs` boyunca hiç üretim yapmadı VE gövdede paneli henüz üretilmemiş VF yok (`createPendingPanels`).
 *  Panelsiz VF ilerlemeden 1 sn kalırsa beklenmez. En çok `timeoutMs`. */
export async function whenBodySettled(parentShapeId: string, quietMs = 60, timeoutMs = 30000): Promise<void> {
  const t0 = Date.now();
  // Sessizlik hem SÜREYLE hem ART ARDA GÖZLEMLE ölçülür: ana iş parçacığı uzun bir görevle bloke kalınca gecikmiş zamanlayıcı, kuyruktaki
  // üretim isteğinden önce çalışıp "sessiz" diyordu; blok tek gözlem sayılır, bekleyen işlere sıra gelir.
  let quietSince = Date.now(), quietPolls = 0, lastMissing = -1, missingSince = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (inFlight.has(parentShapeId) || pending.has(parentShapeId)) { await whenRebuildIdle(parentShapeId, timeoutMs); quietSince = Date.now(); quietPolls = 0; continue; }
    const missing = useAppStore.getState().virtualFaces.filter(f => f.shapeId === parentShapeId && !f.hasPanel && !f.plinthId && !_noPanelVf.has(f)).length;
    if (missing !== lastMissing) { lastMissing = missing; missingSince = Date.now(); }
    if (missing && Date.now() - missingSince < 1000) { quietSince = Date.now(); quietPolls = 0; await new Promise(r => setTimeout(r, 8)); continue; }
    if (++quietPolls >= 4 && Date.now() - quietSince >= quietMs) return;
    await new Promise(r => setTimeout(r, 12));
  }
}

/* ───────── PANELİ OLMAYAN VF'LER ─────────
   Arkalık, raf / dikme, kapak … yalnız VF yazar; paneli burada kurulur (hepsi TEK yazımda → tek üretim). Eskiden Assembly bileşeninin React
   efektiydi: kenar çubuğu kapalıyken hiç çalışmıyordu (açılan çizimde / hızlı gövdede arkalık gelmiyor, motor gövde başına 3 sn boşuna bekliyordu). */
const PANEL_THICKNESS = 18;
/** Paneli kurulmakta olan · kurulamayan (köşeleri bozuk) VF'ler. */
const _makingPanel = new Set<string>(), _noPanelVf = new WeakSet<VirtualFace>();   // kayıt değişince (yeni köşeler) yeniden denenir
let _pendingT: ReturnType<typeof setTimeout> | 0 = 0;
async function createPendingPanels(): Promise<void> {
  const st0 = useAppStore.getState(), have = new Set(st0.shapes.filter(s => s.type === 'panel').map(s => s.parameters?.virtualFaceId as string));
  const todo = st0.virtualFaces.filter(vf => !vf.hasPanel && !vf.plinthId && !_makingPanel.has(vf.id) && !_noPanelVf.has(vf) && !have.has(vf.id));
  if (!todo.length) return;
  for (const vf of todo) _makingPanel.add(vf.id);
  const made: Shape[] = [];
  try {
    for (const vf of todo) {
      const st = useAppStore.getState(), body = shapeById(vf.shapeId, st.shapes);
      if (!body) continue;
      try {
        const grp = vf.groupId ? st.panelGroups.find(g => g.id === vf.groupId) : undefined;
        const dgrp = vf.doorGroupId ? st.doorGroups.find(g => g.id === vf.doorGroupId) : undefined;
        const bgrp = vf.backGroupId ? st.backGroups.find(g => g.id === vf.backGroupId) : undefined;
        const th = grp ? memberThicknessesOf(grp)[vf.groupIndex ?? grp.memberVfIds.indexOf(vf.id)] || grp.thickness : dgrp?.thickness ?? bgrp?.thickness ?? vf.slopedBack?.thickness ?? PANEL_THICKNESS;
        let rp: OccShape = null;
        try { rp = await createPanelFromVirtualFace(vf.vertices, vf.normal, th); } catch (e) { if (!vf.curved) throw e; }
        // Eğri yüz panelinin ilk ağı yalnız GEÇİCİ levhadır (motor katıyı gövde yüzünden kurar). Çevreyi saran yüzün (tam yuvarlak, zincir)
        // konturu düzleme katlanmış düşer, levha kurulamaz ve panel HİÇ oluşmazdı → köşelerin o düzlemdeki sınır dikdörtgeni kullanılır.
        if (!rp && vf.curved) rp = await createPanelFromVirtualFace(standInQuad(vf, body), vf.normal, th);
        if (!rp) { _noPanelVf.add(vf); continue; }
        const geometry = convertReplicadToThreeGeometry(rp), size = localBboxOf(geometry)?.getSize(new THREE.Vector3()).toArray();
        if (!size) { _noPanelVf.add(vf); continue; }
        // Kayıtlı en / boy: en ince eksen dışındaki iki eksen, dünya sırasıyla.
        const thin = size.indexOf(Math.min(...size)), [a, b] = [0, 1, 2].filter(k => k !== thin);
        const nth = st.virtualFaces.filter(f => f.shapeId === vf.shapeId).findIndex(f => f.id === vf.id);
        made.push({
          id: genId('panel-vf'), type: 'panel', position: [...body.position], rotation: body.rotation, scale: [...body.scale], color: '#ffffff', geometry, replicadShape: rp,
          parameters: {
            width: size[a], height: size[b], depth: th, parentShapeId: body.id, faceIndex: -(nth + 1), virtualFaceId: vf.id, arrowRotated: false,
            // Grup kimliği + kalınlık panele de yazılır: motor (damga / engel / kesim sınıfı) bunu okur.
            ...(vf.groupId ? { panelGroupId: vf.groupId, panelThickness: th } : {}), ...(vf.doorGroupId ? { doorGroupId: vf.doorGroupId, panelThickness: th } : {}),
            ...(vf.backGroupId ? { backGroupId: vf.backGroupId, panelThickness: th } : {}), ...(vf.slopedBack ? { panelThickness: th } : {}),
            // Eğri yüz paneli: motor katıyı gövdenin eğri yüzünden kurar (ilk ağ köşe dörtgeninden geçici levhadır).
            ...(vf.curved ? { curved: true } : {}),
          },
        });
      } catch (e) { _noPanelVf.add(vf); console.error('[YAGO][MOTOR] panel kurulamadı:', vf.id, errMsg(e)); }
    }
    // Üretimi CadApp'taki panel kümesi izleyicisi ister. O arada silinen VF / gövde ya da paneli başka yoldan gelen VF atlanır.
    if (made.length) useAppStore.setState(s => {
      const now = new Set(s.shapes.filter(x => x.type === 'panel').map(x => x.parameters?.virtualFaceId as string));
      const add = made.filter(p => s.virtualFaces.some(f => f.id === p.parameters.virtualFaceId) && s.shapes.some(b => b.id === p.parameters.parentShapeId) && !now.has(p.parameters.virtualFaceId));
      const got = new Set(add.map(p => p.parameters.virtualFaceId as string));
      return add.length ? { shapes: [...s.shapes, ...add], virtualFaces: s.virtualFaces.map(f => (got.has(f.id) ? { ...f, hasPanel: true } : f)) } : {};
    });
  } finally { for (const vf of todo) _makingPanel.delete(vf.id); }
}
useAppStore.subscribe((s, p) => {
  if (_decorHeld.size && s.shapes !== p.shapes) sceneRestCheck(60);   // kenardaki sahne geri geldi
  // Yerleştirme aracı açıldı: kesim işçisi önden yüklensin (ilk paneller yerleşirken hazır olur).
  if ((s.raycastMode && !p.raycastMode) || (s.quickBodyMode && !p.quickBodyMode) || (s.volumePickMode && !p.volumePickMode) || (s.doorPickMode && !p.doorPickMode)
    || (s.backPickMode && !p.backPickMode) || (s.drawerFit && !p.drawerFit)) startCutWorker();
  if (s.virtualFaces === p.virtualFaces || _pendingT || !s.virtualFaces.some(f => !f.hasPanel && !f.plinthId && !_noPanelVf.has(f))) return;
  _pendingT = setTimeout(() => { _pendingT = 0; void createPendingPanels(); }, 0);
});
function mergeResolved<T extends { id: string; resolvedValue?: number }>(steps: T[], resolved: Array<{ id: string; value: number }>): T[] | null {
  if (!resolved.length) return null;
  const byId = new Map(resolved.map(r => [r.id, r.value]));
  let changed = false;
  const merged = steps.map(s => {
    const rv = byId.get(s.id);
    if (rv != null && s.resolvedValue !== rv) { changed = true; return { ...s, resolvedValue: rv }; }
    return s;
  });
  return changed ? merged : null;
}

function panelTs(s: Shape): number {
  const m = /(\d{10,})/.exec(s.id);
  return m ? parseInt(m[1], 10) : 0;
}

async function rebuildOnce(parentShapeId: string, opts?: RebuildOpts): Promise<void> {
  const parent = shapeById(parentShapeId);
  if (!parent) return;

  // TAZE STATE: dinamik import'lar sırasında store güncellenmiş olabilir.
  const fresh = useAppStore.getState();
  const parentFresh = shapeById(parentShapeId, fresh.shapes) || parent;
  const updateShape = fresh.updateShape;
  const vfOrder = new Map<string, number>();
  fresh.virtualFaces.forEach((f, i) => vfOrder.set(f.id, i));
  const orderOf = (s: Shape): number => {
    const idx = vfOrder.get((s.parameters as any)?.virtualFaceId);
    return idx != null ? idx : 1e9 + panelTs(s) / 1e13;
  };

  // SIRA: referans verilen panel ÖNCE üretilir; bağsız çiftlerde VF sırası (basan/basılan) geçerlidir.
  const unsorted = childPanelsOf(parentShapeId, fresh.shapes);
  const refIds = new Map<string, Set<string>>();
  for (const s of unsorted) {
    const r = stepRefTargets(s);
    refIds.set(s.id, new Set([...r.extrude, ...r.move, ...r.rotate, ...r.post]));
  }
  const children = unsorted.sort((a, b) => {
    const aRefsB = refIds.get(a.id)!.has(b.id), bRefsA = refIds.get(b.id)!.has(a.id);
    if (aRefsB && !bRefsA) return 1;
    if (bRefsA && !aRefsB) return -1;
    return orderOf(a) - orderOf(b);
  });
  if (children.length === 0) return;

  // Tek-panel modu: yalnız değişen panel üretilir, VF'ler yeniden hesaplanmaz. Tam rebuild şart: basılan kardeş, iç köşe ortağı,
  // referans bağımlısı / pahı ya da gövdede raf / dikme / kapak / arkalık grubu varsa.
  const changedChild = opts?.changedPanelId ? children.find(c => c.id === opts.changedPanelId) : undefined;
  let singleMode = false;
  if (changedChild && !opts?.orderChanged) {
    const changedOrder = orderOf(changedChild);
    const pressesSibling = children.some(c => c.id !== changedChild.id && orderOf(c) > changedOrder);
    const vq = vfOfPanel(changedChild, fresh.virtualFaces);
    const cornerPartner = !!vq && children.some(c => {
      if (c.id === changedChild.id || orderOf(c) >= changedOrder) return false;
      const vp = vfOfPanel(c, fresh.virtualFaces);
      return !!vp && !!concaveCornerJoin(vp, vq, panelThickness(changedChild));
    });
    const hasRefDependents = children.some(c => c.id !== changedChild.id && refIds.get(c.id)!.has(changedChild.id));
    const onBody = (g: { shapeId: string }) => g.shapeId === parentShapeId;
    const boundsGroups = !isInteriorPanel(changedChild) && !isSheetPanel(changedChild)
      && (fresh.panelGroups.some(onBody) || fresh.doorGroups.some(onBody) || fresh.backGroups.some(onBody));
    // Gönye ortağı: ortağın ucu bu panelin yüzünü izleyip izlemediğine bağlıdır (izliyorsa açıortay, izlemiyorsa komşu yüze kadar) → birlikte üretilir.
    const miterPartner = children.some(c => c.id !== changedChild.id && miterJoined(parentFresh, changedChild, c, fresh.virtualFaces, true));
    singleMode = !(pressesSibling || cornerPartner || hasRefDependents || stepRefTargets(changedChild).rotate.size > 0 || boundsGroups || miterPartner);
  }

  const parentPos = [...parentFresh.position] as Vec3;
  const pp: any = parentFresh.parameters || {};
  const growForRotated = Math.max(parseFloat(pp.width) || 0, parseFloat(pp.height) || 0, parseFloat(pp.depth) || 0, 600) * 1.5;

  const buildPanel = async (panel: Shape, vfsIn: VirtualFace[], groove = true): Promise<void> => {
    try {
      const vf = vfOfPanel(panel, vfsIn);
      if (!vf || !vf.vertices || vf.vertices.length < 3 || !(panel.parameters as any)?.parentShapeId) return;
      const thickness = panelThickness(panel);
      let steps = getUnifiedSteps(panel);
      let stepsChanged = false;
      // fixedRef'siz FIXED move: bu rebuild'deki ham yüz konumu fixedRef olarak kaydedilir.
      {
        let sawRotate = false;
        steps = steps.map((st: any) => {
          if (st.type === 'rotate') { sawRotate = true; return st; }
          if (st.type === 'move' && st.isFixed && typeof st.fixedRef !== 'number' && !sawRotate && !st.refTargetPanelId && !st._refAxisVec) {
            const ref = vfRawMinAlong(stepVfOf(vf), st.axis);
            if (ref !== null) { stepsChanged = true; return { ...st, fixedRef: ref }; }
          }
          return st;
        });
      }
      // BÖLÜNMÜŞ PANELİN PARÇASI: kardeş kesimlerine öteki parçalar girmez (uç uca değerler; eğri parçada bütün katı ikisi için aynı kurulur).
      const sibs = vf.split ? children.filter(c => c.id === panel.id || !splitTwins(vfOfPanel(c, vfsIn), vf)) : children;
      const buildVerts = cornerJoinedVertices(panel, vf, vfsIn, sibs, orderOf);
      const vfTilted = vfIsTilted(vf);
      /** Sırada bu panelden ÖNCE gelen eğri yüz panellerinin oturduğu gövde yüzeyleri. */
      let _earlierSids: Set<number> | null = null;
      const earlierCurvedSids = (): Set<number> => {
        if (!_earlierSids) {
          _earlierSids = new Set();
          for (const c of sibs) {
            if (c.id === panel.id || orderOf(c) >= orderOf(panel)) continue;
            for (const sid of curvedSurfaceIdsOf(parentFresh, vfOfPanel(c, vfsIn))) _earlierSids.add(sid);
          }
        }
        return _earlierSids;
      };
      /** Gövde yüzünü izleyen ÖTEKİ panellerin oturduğu yüzeyler: gönye yalnız karşısında panel olan kırığa uygulanır. */
      let _panelSids: Set<number> | null = null;
      const neighbourSids = (): Set<number> => {
        if (!_panelSids) {
          _panelSids = new Set();
          for (const c of sibs) {
            const vc = c.id === panel.id ? undefined : vfOfPanel(c, vfsIn);
            if (vc && followsBodyFace(c, vc)) for (const s of panelSurfaceIds(parentFresh, vc)) _panelSids.add(s);
          }
        }
        return _panelSids;
      };
      // Eğri yüz paneli: dönmüş panel gibi gövdeye sığdırılır ve önce gelen kardeşlerle kesilir; `curved` yazılır.
      const isCurved = !!vf.curved && !isSheetPanel(panel);
      // Kapak/arkalık gövdeyle sığdırılmaz/kesilmez (gövdenin önünde/arkasında durur); adımları yine uygulanır.
      // Adımlardan okunur: elde tutulan ağ bir önceki üretimindir (açı 0'a çekilen / adımı silinen panel hâlâ dönük sayılıyordu — kanalı açılmıyordu).
      const turned = vfTilted || panelHasRotation({ parameters: panel.parameters });
      const isRotated = !isSheetPanel(panel) && (turned || isCurved);
      let genVerts = buildVerts;
      const hasXform = steps.some((st: any) => st?.type === 'move' || st?.type === 'rotate');
      // BİÇİMLENMİŞ GÖVDE (çizimle eğim / radüs): iç panel ve taşınmış düz panel de gövde katısıyla kesilir (eğik yüzden taşmasın).
      const shaped = !isSheetPanel(panel) && bodyIsShaped(parentFresh);
      // Üst üste panel (başka panelin önünde) de: bölgesi gövde yüzünün konturundan gelir, içerideki düzlemde gövde daha dar olabilir (yay).
      const stacked = !!vf.stackBaseVfId || !!(vf.stackDepth && vf.stackDepth > 0);
      let needsBodyClip = !isRotated && (isInteriorPanel(panel) ? shaped : shaped && (hasXform || stacked));
      // Arkalık parçası biçimlenmiş gövdede eğimli / radüslü köşeden taşmasın diye gövdeyle kesilir (kapak kesilmez).
      if (isBackPanel(panel) && bodyIsShaped(parentFresh)) needsBodyClip = true;
      // Gövde yüzüne oturma (fitVertsToBodyEdges): taşınmamış / dönmemiş gövde paneli, gövde yüzünün kendi düzleminde.
      const edgeFit = shaped && !isCurved && !hasXform && !isInteriorPanel(panel) && !vf.stackBaseVfId && !(vf.stackDepth && vf.stackDepth > 0)
        // Eğri komşuya dik kenar HER ZAMAN büyütülüp gövdeyle kesilir (kenar gerçek yüzey olur): eğri panel sonra gelse de önce gelse de
        // düz panelin ucu ile eğri yüzey arasında hilal kalmaz.
        ? fitVertsToBodyEdges(parentFresh.geometry, vf.normal, buildVerts, thickness, vfTilted, 2, s => neighbourSids().has(s)) : null;
      if (edgeFit) { genVerts = edgeFit.verts; if (!isRotated && edgeFit.clip) needsBodyClip = true; }
      // ÜST ÜSTE / KALDIRILMIŞ panel (düzlemi yüzün `stackDepth` içinde — hızlı gövdenin alt paneli): bölgesi yüzün konturunu köşe köşe izler;
      // dışbükey yayda kirişler gövdenin içinde kalır, gövde kesimi onlara dokunmaz ve kenar onlarca düz faset olurdu. Yay kenarı yüz
      // hizasında okunup dışa taşırılır; aşağıdaki gövde kesimi gerçek yayı bırakır (taşınmamış panelin `curvedGrow` kuralı).
      if (!edgeFit && shaped && !isCurved && !hasXform && !isRotated && !isInteriorPanel(panel) && !vf.stackOnPanel && vf.stackDepth && vf.stackDepth > 0 && needsBodyClip) {
        const dn = vfNormal(vf).multiplyScalar(vf.stackDepth), lift = (q: Vec3, k: number): Vec3 => [q[0] + dn.x * k, q[1] + dn.y * k, q[2] + dn.z * k];
        const arc = fitVertsToBodyEdges(parentFresh.geometry, vf.normal, buildVerts.map(q => lift(q, 1)), thickness, false, 2, undefined, true);
        if (arc) genVerts = arc.verts.map(q => lift(q, -1));
      }
      // Üst üste panel ve gövde yüzüne oturan eğik panel büyütülmez (içbükeyde levha gövdenin öbür ucuna uzanıyordu).
      // Kendi düzleminde dönen panel de büyütülmez: büyütülüp gövdeyle kesilen döndürülmüş dikdörtgen yine aynı levhayı veriyor, dönüş
      // görünmüyordu (üst / alt panel, raf Y'de dönmüyordu). Levha kendi ölçüsünde döner; taşan köşeleri gövde ve önceki kardeşler keser.
      const grow = isRotated && !isCurved && !vf.stackBaseVfId && !edgeFit && !rotatesInPlaneOnly(steps, vf) ? growForRotated : 0;
      let rp = isCurved ? await curvedPanelSolid(parentFresh, vf, thickness, earlierCurvedSids(), neighbourSids()) : null;
      const curvedFitted = !!rp && !hasXform;
      // SADE LEVHA (adımı, dönüşü, gövde kesimi olmayan panel — panellerin çoğu): iki geçişte ve değişmeyen üretimlerde aynı katı nesnesi kullanılır;
      // ağı da saklı olduğundan (`meshOf`) değişmeyen panel yeniden kurulmaz / ağlanmaz, geometri nesnesi de aynı kalır.
      const plainKey = !rp && !grow && !isRotated && !needsBodyClip && !edgeFit && !hasXform && !steps.length && !bodyIsShaped(parentFresh) && !(panel.parameters as { extrudeSteps?: unknown[] }).extrudeSteps?.length ? `${thickness}|${vf.normal.join(',')}|${genVerts.map(q => q.join(',')).join(';')}` : null;
      const kept = plainKey ? _plainSlab.get(panel.id) : undefined;
      if (kept && kept.key === plainKey) rp = kept.rp;
      if (!rp) {
        try { rp = await createPanelFromVirtualFace(genVerts, vf.normal, thickness, grow); } catch { rp = null; }
        if (rp && plainKey) { if (_plainSlab.size > 600) _plainSlab.clear(); _plainSlab.set(panel.id, { key: plainKey, rp }); }
        // Uzatılmış çokgen kurulamadıysa (kendini kesen dar çentik) özgün köşeler.
        if (!rp && edgeFit) rp = await createPanelFromVirtualFace(buildVerts, vf.normal, thickness, 0);
      }
      if (!rp) return;
      // İçbükey eğik kenar: panel komşu yüzün panel katmanının dibinde biter.
      // Eğri komşuda sınır iç yüzeye eğilir — o yüzün paneli sırada ÖNCEYSE teğet kalır (uzatma zaten onun içinde, kesilip gider).
      for (const l of edgeFit?.limits ?? []) {
        try { rp = await applyEdgeLimit(rp, l, !!l.dip && !earlierCurvedSids().has(l.dip.sid)); }
        catch { /* sınır kesilemedi → panel uzatılmış haliyle gövdeyle kesilir */ }
      }
      // BÖLÜNMÜŞ DÜZ PANEL: bölge zaten parçanın payıdır; büyütülen (dönmüş / eğik) ya da kenarları uzatılan levha bölme çizgisini aşar →
      // aynı çizgide yarım-uzayla kesilir (adımlardan önce: çizgi panelin adımsız çerçevesindedir).
      if (vf.split && !isCurved && (grow || genVerts !== buildVerts)) rp = await cutBySplitLines(rp, vf);
      // BÖLÜNMÜŞ EĞRİ PANEL, taşınmış / döndürülmüş: pay adımlardan önce kesilir (kesit çizgisi gövdenin yüzündedir).
      const curvedSplitLate = isCurved && !!vf.split && curvedFitted;
      if (isCurved && vf.split && !curvedSplitLate) rp = await curvedSplitPiece(rp, parentFresh, vf, thickness);

      // Taşınmış düz panel: yumuşak kenarlardan uzatılmış çokgen (yeni yerinde eğri / eğik sınıra oturmak için; aşağıda `fitMovedToSoftEdges`).
      const softVerts = shaped && !isRotated && !isCurved && hasXform && !steps.some(st => st?.type === 'rotate')
        ? softGrownVerts(parentFresh, vf.normal, buildVerts, thickness) : null;
      const movedBy = new THREE.Vector3();
      /** Adımların bileşik dönüşümü (bölünmüş panelin çizim çerçevesi bununla yerine taşınır). */
      const opM = new THREE.Matrix4();
      const { ops, resolvedRotations, quat: stepRot } = composeSteps(steps, vf);
      const mergedRot = mergeResolved(steps, resolvedRotations);
      if (mergedRot) { steps = mergedRot as TransformStep[]; stepsChanged = true; }
      let refDeltaApplied: Vec3 | null = null;
      for (const op of ops) {
        if (op.kind === 'translate') {
          rp = rp.translate(op.d.x, op.d.y, op.d.z);
          movedBy.add(op.d);
          opM.premultiply(new THREE.Matrix4().makeTranslation(op.d.x, op.d.y, op.d.z));
        } else if (op.kind === 'refTranslate') {
          let rpWorldBox: THREE.Box3;
          try { rpWorldBox = localBboxOf(meshOf(rp))!.translate(new THREE.Vector3(...parentPos)); }
          catch { rpWorldBox = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3()); }
          // KAYNAK NOKTA İLK ÇÖZÜMDE burada orana çevrilir: çözümün kullandığı kutunun (bu adımdan önceki levha) kendisine. Nokta levhanın
          // içinde de olabilir (çizimle kısalmış köşe) → oran kırpılmaz. Adıma yazılır; sonraki üretimler oranı okur.
          if (!op.sourceFrac && op.sourcePoint && op.targetFrac && !rpWorldBox.isEmpty()) {
            const sp = op.sourcePoint, lo = rpWorldBox.min.toArray(), hi = rpWorldBox.max.toArray();
            const fr = [0, 1, 2].map(k => (hi[k] - lo[k] < 1e-6 ? 0 : (sp[k] - lo[k]) / (hi[k] - lo[k]))) as Vec3;
            op.sourceFrac = fr;
            steps = steps.map((s: any) => { if (s.id !== op.stepId) return s; const { refSourcePoint: _drop, ...rest } = s; return { ...rest, refSourceFrac: fr }; }) as TransformStep[];
            stepsChanged = true;
          }
          const d = resolveRefTranslateDelta(op, rpWorldBox);
          // TEK KAYNAK: uygulanan delta panele yazılır; damgalama bunu okur (yeniden çözmez).
          refDeltaApplied = vec3(d);
          rp = rp.translate(d.x, d.y, d.z);
          movedBy.add(d);
          opM.premultiply(new THREE.Matrix4().makeTranslation(d.x, d.y, d.z));
        } else {
          rp = rp.rotate(op.deg, vec3(op.pivot), vec3(op.axis));
          opM.premultiply(new THREE.Matrix4().makeTranslation(op.pivot.x, op.pivot.y, op.pivot.z)
            .multiply(new THREE.Matrix4().makeRotationAxis(op.axis.clone().normalize(), (op.deg * Math.PI) / 180))
            .multiply(new THREE.Matrix4().makeTranslation(-op.pivot.x, -op.pivot.y, -op.pivot.z)));
        }
      }
      const refContacts = new Map<string, RefContact>();
      for (const r of resolvedRotations) if (r.targetId && r.contact) refContacts.set(r.targetId, r.contact);
      if (isRotated) {
        rp = await fitRotatedPanel(rp, panel, parentFresh, sibs, orderOf, refContacts, curvedFitted);
        // BÖLÜNMÜŞ EĞRİ PANEL: pay, gövdeye ve önce gelen kardeşlere sığdırılmış BÜTÜN katıdan kesilir — ölçü panelin görünen ucundan.
        if (curvedSplitLate) rp = await curvedSplitPiece(rp, parentFresh, vf, thickness);
        if (isInteriorPanel(panel)) rp = await clipToGroupCavity(rp, panel);
        else if (grow) rp = await clipToOwnEnds(rp, vf);
        // GÖVDENİN EĞİK YÜZÜNE oturan panel tek parçadır (bölgesi tek çokgen). Büyütülmüş / kenarları uzatılmış levha kesilirken önce gelen
        // kardeşin ÖTESİNDE kopuk bir kıymık kalabiliyordu (dikmenin ucunun üstünde, bombe panelin arkasında; yükseltilmiş alt panelin altında
        // boydan boya 8 mm'lik şerit) → çıpanın olduğu parça tutulur.
        if (vfTilted && !hasXform && !isInteriorPanel(panel) && (grow || genVerts !== buildVerts)) rp = keepMainSolid(rp, toVector3(vf.center));
      }
      else if (needsBodyClip) {
        // Oturtulmuş taşınmamış levhanın gövde kesişimi yalnız çokgene + gövdeye bağlı → gövde mesh'i başına saklanır.
        const clipKey = edgeFit && !hasXform && genVerts !== buildVerts && parentFresh.geometry
          ? `${thickness}|${vf.normal.join(',')}|${genVerts.map(q => q.map(x => x.toFixed(2)).join(',')).join(';')}` : null;
        const bucket = clipKey ? (_bodyClipCache.get(parentFresh.geometry) ?? _bodyClipCache.set(parentFresh.geometry, new Map()).get(parentFresh.geometry)!) : null;
        const hit = bucket?.get(clipKey!);
        let done = false;
        if (hit && edgeFit && !(edgeFit.limits.length)) { try { rp = deepCopyShape(hit); done = true; } catch { bucket!.delete(clipKey!); } }
        if (!done) {
          const status = { ok: true };
          rp = await intersectWithBody(rp, parentFresh, false, status);
          if (!status.ok && edgeFit && genVerts !== buildVerts) {
            // Uzatılmış levha gövdeye sığdırılamadı: uzatılmamış köşelerle (gövde yüzünün kendi bölgesi) yeniden — dışarı taşmaz.
            const plain = await createPanelFromVirtualFace(buildVerts, vf.normal, thickness, 0).catch(() => null);
            if (plain) rp = await intersectWithBody(plain, parentFresh, false, status);
          }
          if (status.ok && bucket && !(edgeFit!.limits.length)) { if (bucket.size > 16) bucket.delete(bucket.keys().next().value as string); bucket.set(clipKey!, deepCopyShape(rp)); }
        }
      }
      // TAŞINMIŞ panel yeni yerinde eğri / eğik sınıra oturur: uzatılmış levhanın panelin DIŞINDA kalan kısmı gövdeyle, bölge damgalayan
      // (düz) bütün kardeşlerle ve sırada önce gelen eğri / eğik yüz panelleriyle kesilip panele eklenir. Panelin kendi kısmına dokunulmaz.
      if (softVerts && movedBy.lengthSq() > 1e-6) {
        try {
          let ext = await createPanelFromVirtualFace(softVerts, vf.normal, thickness, 0);
          if (ext && vf.split) ext = await cutBySplitLines(ext, vf);
          if (ext) {
            ext = ext.translate(movedBy.x, movedBy.y, movedBy.z);
            const { measureVolume } = await import('replicad');
            const status = { ok: true };
            let extra = ext.cut(deepCopyShape(rp));
            // Uzantının gövde içinde kalan kısmı yoksa (panel yeni yerinde de gövde sınırında) gövde kesişimi hiç denenmez.
            if (parentFresh.geometry && probesInside(convertReplicadToThreeGeometry(extra), parentFresh.geometry).inside < 2) status.ok = false;
            else extra = await intersectWithBody(extra, parentFresh, false, status);
            // Uzantı yoksa (panel yeni yerinde de sınıra varıyor) kardeşlerle uğraşılmaz — incecik artıkta kesim boşuna denenirdi.
            const live = () => status.ok && measureVolume(extra) > 1;
            const myOrder = orderOf(panel);
            for (const c of live() ? children : []) {
              if (c.id === panel.id || isSheetPanel(c)) continue;
              const fresh = shapeById(c.id);
              if (!fresh?.replicadShape || !fresh.geometry) continue;
              if (!panelStampsRegions(fresh, parentFresh, vfsIn) && orderOf(c) >= myOrder) continue;   // sonra gelen eğri panel bu paneli kendisi keser
              if (!boundsOverlapBox(extra.boundingBox.bounds, localBboxOf(fresh.geometry)!)) continue;
              // Önce düz kesim: uzantının TAMAMI kardeşin içindeyse (yan panelin kalınlığına denk gelen parça) sonuç boştur → uzantı düşer
              // (doğrulamalı kesim boş sonucu "kurulamadı" sayıp uzantıyı aynen bırakıyor, panel yan panelin içinden geçiyordu).
              const v0 = measureVolume(extra);
              let rest: Shape3D | null = null, v1 = NaN;
              try { const r: Shape3D = extra.clone().cut(deepCopyShape(fresh.replicadShape)); rest = r; try { v1 = measureVolume(r); } catch { v1 = 0; } } catch { rest = null; }
              if (rest && v1 < 1) { status.ok = false; break; }
              if (rest && v0 - v1 >= 1) { try { assertBounds(rest); extra = rest; continue; } catch { /* doğrulamalı kesime düşer */ } }
              extra = (await robustCut(extra, deepCopyShape(fresh.replicadShape), fresh.geometry, `${panel.id} uzantı − ${fresh.id}`)).rp;
              if (!live()) break;
            }
            if (live()) {
              const c0 = toVector3(vf.center).add(movedBy).addScaledVector(vfNormal(vf), -thickness / 2);
              const grown = keepMainSolid(rp.fuse(extra), c0);
              assertBounds(grown);
              if (measureVolume(grown) > measureVolume(rp) + 0.5) rp = grown;
            }
          }
        } catch (err) { console.warn('[YAGO][MOTOR] taşınan panel eğri sınıra uzatılamadı:', panel.id, errMsg(err)); }
      }
      // Biçimlenmiş gövdede arkalık eğimli / eğri panellerin iç yüzünde biter (içlerinden geçip görünmesin).
      if (needsBodyClip && isBackPanel(panel)) {
        for (const c of children) {
          const fresh = c.id === panel.id || isSheetPanel(c) ? undefined : shapeById(c.id);
          if (!fresh?.replicadShape || !fresh.geometry) continue;
          const vfc = vfOfPanel(c, vfsIn);
          if (!(isCurvedPanel(fresh) || vfIsTilted(vfc))) {
            // DÜZ gövde paneli: arkalık onu KALINLIĞI BOYUNCA boydan boya geçiyorsa (sınırı değil — sınıra yalnız kanal payı kadar girer;
            // bombeli / basamaklı üstte dikdörtgen gövde kenarına kadar uzanır) panelin iç yüzünde biter.
            if (!isWallPanel(fresh, vfc)) continue;
            const cb = localBboxOf(fresh.geometry), sb = rp.boundingBox.bounds as number[][];
            if (!cb) continue;
            const lo = cb.min.toArray(), hi = cb.max.toArray();
            if ([0, 1, 2].some(k => Math.min(hi[k], sb[1][k]) - Math.max(lo[k], sb[0][k]) < 0.5)) continue;
            const tk = [0, 1, 2].reduce((m, k) => (hi[k] - lo[k] < hi[m] - lo[m] ? k : m), 0);
            if (!(sb[0][tk] < lo[tk] - 0.5 && sb[1][tk] > hi[tk] + 0.5)) continue;
          }
          try {
            if (!boundsOverlapBox(rp.boundingBox.bounds, localBboxOf(fresh.geometry)!)) continue;
            if (!isCurvedPanel(fresh) && sheetMissesSlab(sheetPointsOf(vf, thickness), fresh, 0)) continue;
            // Doğrulamalı kesim: Cut sessizce boş dönebiliyor (bombede arkalık eğri panelin içinden gövde yüzeyine kadar geçiyordu).
            rp = (await robustCut(rp, fresh.replicadShape, fresh.geometry, `${panel.id} − ${fresh.id}`)).rp;
          } catch { /* kesilemeyen panel atlanır */ }
        }
      }

      let flatFit: THREE.BufferGeometry | undefined;   // bükülmüş komşuya oturtulmadan önceki ağ (bağlayıcı birleşimleri bunu okur)
      // Arkalık parçası BÜKÜLMÜŞ panelin iç yüzünü izler: dışa bombede oraya kadar uzar, içe bombede kesilir; panel kanallıysa kanala girer.
      if (isBackPanel(panel)) {
        for (const c of children) {
          const bc = c.id === panel.id ? undefined : _bendCut.get(c.id);
          if (!bc) continue;
          const zb = bc.tall.boundingBox.bounds as number[][];
          if (!boundsOverlapBox(rp.boundingBox.bounds, new THREE.Box3(new THREE.Vector3(...zb[0]), new THREE.Vector3(...zb[1])))) continue;
          // Kanallı panelde arkalık kanala GİRER: giriş = arkalığın o yöndeki ucunun panelin düz iç yüzünü (kutusuna göre yerleştiyse dibini) geçtiği kadar.
          const rb = rp.boundingBox.bounds as number[][], far = Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map(i => rb[i & 1][0] * bc.N[0] + rb[(i >> 1) & 1][1] * bc.N[1] + rb[(i >> 2) & 1][2] * bc.N[2]));
          const flatIn = bc.h1 - bc.t, enter = !bc.grooved || far > bc.h1 + 0.1 ? 0 : far > flatIn + 0.05 ? far - flatIn : far >= bc.lo - 0.1 ? Math.min(far - bc.lo, bc.t - 2) : 0;
          if (!flatFit) flatFit = meshOf(rp);
          rp = await fitToBentSibling(rp, bc, `${panel.id} ↔ ${c.id}`, enter);
        }
      }

      let bentDoor = false;
      if (isDoorPanel(panel) && bodyIsShaped(parentFresh)) { const bent = await bendDoorToBody(panel, parentFresh, vf, thickness); if (bent) { rp = bent; bentDoor = true; } }
      if (isDoorPanel(panel) && bodyIsShaped(parentFresh)) rp = await fitDoorToBody(rp, panel, parentFresh, children, vfsIn, bentDoor);
      if (isDoorPanel(panel) && !bentDoor) rp = await fitDoorToBent(rp, panel, vf, children);
      // Çakma (dış) arkalık gövdenin arkasındadır: gövdeyle kesişemez → baktığı arka yüzün çevresiyle (boşluksuz) kesişir, kemeri izler.
      if (isBackPanel(panel) && bodyIsShaped(parentFresh)) {
        const bg = useAppStore.getState().backGroups.find(g => g.id === (panel.parameters as any)?.backGroupId);
        if (bg && slabOutsideBody(rp, parentFresh, bg.axis)) rp = await fitSlabToBodyFace(rp, panel.id, parentFresh, children, vfsIn, bg.axis, bg.side, 0);
      }

      let meshed: { shape: any; geometry: THREE.BufferGeometry } | null = null;
      let fitBase: CavityBox | null = null;
      let fitFrameGeo: THREE.BufferGeometry | null = null;
      let dimsUpdate: { width: number; height: number; depth: number } | null = null;
      let resolvedStepsUpdate: ExtrudeStep[] | null = null;
      const extrudeSteps: ExtrudeStep[] | undefined = (panel.parameters as any)?.extrudeSteps;
      if (Array.isArray(extrudeSteps) && extrudeSteps.length > 0) {
        try {
          const ext = await applyExtrudeSteps(rp, extrudeSteps, useAppStore.getState().shapes);
          if (ext) {
            // Katı değişmediyse (yalnız 0 mm'e çözülen ref adımı) mesh/ölçü dokunulmaz; çözülen değer yine yazılır.
            if (ext.shape !== rp) {
              rp = ext.shape;
              meshed = { shape: ext.shape, geometry: ext.geometry };
              const es = localBboxOf(ext.geometry)!.getSize(new THREE.Vector3());
              const dsz = [es.x, es.y, es.z].sort((a, b) => b - a);
              dimsUpdate = { width: round1(dsz[0]), height: round1(dsz[1]), depth: round1(dsz[2]) };
            }
            resolvedStepsUpdate = mergeResolved(extrudeSteps, ext.resolved) as ExtrudeStep[] | null;
          }
        } catch (err) {
          console.error('[YAGO][MOTOR] extrude adımı hatası:', panel.id, errMsg(err));
        }
      }

      // SONRADAN BÜKÜLEN PANEL: düz katı (adımları ve extrude'ları uygulanmış) kesit çizgisine göre bükülür; kardeş kesimleri bükülmüş katıya.
      let isBent = false, flatGeo: THREE.BufferGeometry | null = null, bendBase: CavityBox | null = null, bentOutline: THREE.BufferGeometry | null = null;
      // (kendi bükümü ya da üstüne yaslandığı bükülmüş panelinki — bkz. bentVfOf)
      const bvf = isCurved ? vf : bentVfOf(vf, vfsIn) ?? vf;
      if (bvf.bend && !isCurved) {
        flatGeo = meshed && meshed.shape === rp ? meshed.geometry : meshOf(rp);
        const fb0 = rp.boundingBox.bounds as number[][];
        const bentRp = await bendPanel(panel.id, rp, flatGeo, bvf, opM, isDoorPanel(panel));
        if (bentRp) bendBase = { min: fb0[0].map(round1) as Vec3, max: fb0[1].map(round1) as Vec3 };
        if (bentRp) { rp = bentRp; meshed = null; isBent = true; }
        // DÖNMÜŞ raf / dikme: uçları grubun hacim kutusuyla kesiktir (panele dik değil) → bükülmüş katı o kesimi yitirir, yeniden kesilir.
        if (isBent && isRotated && isInteriorPanel(panel)) rp = await clipToGroupCavity(rp, panel);
        if (isBent) bentOutline = meshOf(rp);   // kanalsız, deliksiz bükülmüş ağ → biçim ağı (aşağıda)
        // Arkalık kanalı (çekmece inceltmesi, askı kertiği) bükümü izler: düz kutular bükülmüş kabuğa çevrilip burada kesilir.
        const bcMe = isBent ? _bendCut.get(panel.id) : undefined;
        if (bcMe && groove && !isSheetPanel(panel)) rp = await cutBentGrooves(rp, bcMe, mergeGrooveCutters([...backGrooveCuttersFor(shapeById(panel.id) ?? panel), ...drawerThinCuttersFor(panel), ...hangerBoxCuttersFor(panel)]), panel.id);
      }
      if (!isBent) _bendCut.delete(panel.id);
      if (!turned && !isSheetPanel(panel) && !isCurved) rp = await cutByRotatedPressers(rp, panel, vf, sibs.filter(c => !miterJoined(parentFresh, panel, c, vfsIn)), vfsIn, orderOf);
      await shapeRefRotateTargets(rp, panel, vf, children, orderOf, refContacts, updateShape);
      // İÇ İÇE GEÇME KORUMASI: son geçişte, sırada önce üretilen kardeşlerin katısı bu katıdan çıkarılır (gerçek çakışma varsa).
      // Üst üste panel yalnız biçimlenmiş gövdede ve yalnız BÖLGE DAMGALAMAYAN önceki kardeşlerle (eğri panel, eğik yüz paneli) kesilir:
      // bölge çözümü onları görmez, tek kesişim yeri burası (yoksa yığındaki panel eğri panelin içinden geçiyordu). Tabanı ve öteki
      // düz kardeşler bölge çözümünde zaten hesaba katılır.
      // Sink çekmece kasasının parçaları (köşeleri hesaplanmış iç paneller) bu kesime girmez: U taban panellerin KANALINA bilerek girer —
      // komşunun kanalı o an açılmamışsa taban panelin iç yüzünde kesiliyordu (kanal açılınca geri geliyordu: iki üretimde iki ayrı sonuç).
      if (groove && !isRotated && !isSheetPanel(panel) && (!vf.stackBaseVfId || shaped) && !(vf.interior && vf.drawerPart)) {
        const myIdx = sibs.findIndex(c => c.id === panel.id);
        const now = useAppStore.getState().shapes;
        // Adımlı panel kendi kurallarıyla; yalnız önce gelen eğri panelle kesilir (eğri panel damgalamadığından tek kesişim yeri).
        const stepped = hasAnySteps(panel);
        const earlier = sibs.slice(0, Math.max(0, myIdx)).map(c => shapeById(c.id, now))
          .filter((c): c is Shape => !!c && !isSheetPanel(c) && (!stepped || isCurvedPanel(c)) && !miterJoined(parentFresh, panel, c, vfsIn)
            && (!vf.stackBaseVfId || !panelStampsRegions(c, parentFresh, vfsIn)));
        await jobBreath();   // levha kuruldu; kardeş kesimlerinden önce oynayan animasyona kare
        const meta: { flat?: THREE.BufferGeometry } = { flat: flatFit };
        rp = await cutByEarlierOverlaps(rp, panel, earlier, meta);
        flatFit = meta.flat;
      }
      // BÜKÜLMÜŞ ARKALIK: raf / dikme onun ön yüzünde biter (düz arkalıkta olduğu gibi sıradan bağımsız) — içe bombede kesilir, dışa bombede uzar.
      if (groove && !isRotated && !isSheetPanel(panel) && isInteriorPanel(panel)) {
        for (const c of children) {
          const bc = isBackPanel(c) ? _bendCut.get(c.id) : undefined;
          if (!bc) continue;
          const zb = bc.tall.boundingBox.bounds as number[][];
          if (!boundsOverlapBox(rp.boundingBox.bounds, new THREE.Box3(new THREE.Vector3(...zb[0]), new THREE.Vector3(...zb[1])))) continue;
          if (!flatFit) flatFit = meshOf(rp);
          rp = await fitToBentSibling(rp, bc, `${panel.id} ↔ ${c.id}`);
        }
      }
      // "Yüzeyin şeklini al": önce gelen kardeşlerin çizimle açılan boşluklarına uzanır (bkz. fillSketchPockets). Gövde paneli de iç panel de.
      if (groove && vf.fitFaceShape && !isRotated && !isBent && !isSheetPanel(panel) && isFlatNormal(vfNormal(vf))) {
        const myIdx = children.findIndex(c => c.id === panel.id), now = useAppStore.getState().shapes;
        const earlier = children.slice(0, Math.max(0, myIdx)).map(c => shapeById(c.id, now)).filter((c): c is Shape => !!c && !isSheetPanel(c));
        const n = vfNormal(vf), k = maxAxis(n);
        const b0 = rp.boundingBox.bounds as number[][];
        const grown = await fillSketchPockets(rp, panel, parentFresh, earlier, k, toVector3(vf.center).add(movedBy).addScaledVector(n, -thickness / 2));
        // Uzantı öncesi kutu panele yazılır: hacim / kapak / arkalık çözümü paneli LEVHASIYLA görür (dil ve sütun engel kutusunu büyütmesin).
        if (grown !== rp) {
          fitBase = { min: b0[0].map(round1) as Vec3, max: b0[1].map(round1) as Vec3 };
          // Panelin kendi çizim adımları uzantı ÖNCESİ levhanın çerçevesine bağlı kalır (dil / sütun çapa kutusunu büyütmesin).
          if (liveSketchFeatures(panel).length) fitFrameGeo = meshed && meshed.shape === rp ? meshed.geometry : meshOf(rp);
          rp = grown;
        }
      }

      await jobBreath();   // katı hazır; çizim / kesici / ağ aşamasından önce kare
      // Son geçiş kesicileri — arkalık kanalı + aksesuar delikleri: yalnız görünüm / katı (kesilmemiş mesh `ungroovedGeometry`).
      // Tek boolean (cutWithTools); aynı mesh + kesiciler için sonuç yeniden kullanılır (_grooveCache). Delik kaydı (Shape.holes) yazılır.
      let ungrooved: THREE.BufferGeometry | null = null;
      let grooved: { rp: any; geometry: THREE.BufferGeometry; holes: PanelHole[] } | null = null;
      // Delikleri işçiye verilecekse: plan + kesilecek katının baytları (yazımdan sonra kuyruğa girer). Panel delikli GÖRÜNTÜ ağıyla yazıldıysa
      // baytlar yok: kesin katının işi sessizdir, sahne durulunca başlar (bkz. scheduleDecor).
      let decor: { plan: DecorPlan; bytes: Uint8Array | null } | null = null;
      const feats = groove ? liveSketchFeatures(panel) : [];
      const postSteps = groove ? postExtrudeStepsOf(panel) : [];
      // BÖLÜNMÜŞ PANELİN PARÇASI: çizim adımları bölünmeden önceki panelin çerçevesine bağlı kalır (parçanın kutusuna göre kaymaz / küçülmez) —
      // çerçeve ağı = bölünmemiş bölgenin levhası, panelin adımlarıyla yerine taşınmış.
      if (feats.length && vf.split && !isCurved && !fitFrameGeo && vf.splitRegen && vf.splitRegen.whole.length >= 3) {
        const g = buildPrismFromVertices(vf.splitRegen.whole, vf.normal, thickness);
        if (g) fitFrameGeo = g.applyMatrix4(opM);
      }
      // Çizim adımları: yalnız son geçişte katının üstüne; ayak izi / damga / sıralama çizimden etkilenmez. Sonuç _sketchCache'te.
      let preGeo: THREE.BufferGeometry | null = null;
      let sketched: { rp: any; geometry: THREE.BufferGeometry } | null = null;
      let sketchErrors: Record<string, string> = {};
      let sketchArgs: { baseGeo: THREE.BufferGeometry; vars: Record<string, number> } | null = null;
      /* ÇİZİM ÖNCE, DELİK SONRA (çizim sonrası extrude'u olmayan çizimli panel): eskiden kanal / delikler önce kesilip çizim delikli katıya
         uygulanıyordu → (1) bağlayıcı / delik her değiştiğinde çizim de yeniden uygulanıyordu (imza delikli ağa bağlıydı), (2) delikler
         işçiye verilemiyordu (kesimden sonra katıya çizim uygulanacaktı) — çizimli panelde her bağlayıcı değişimi ana iş parçacığında
         0,3–0,8 sn'lik blok demekti. Kesme / kesişim sıradan bağımsızdır: (levha − delikler) ∘ çizim = (levha ∘ çizim) − delikler.
         Artık çizim kesilmemiş katıya bir kez uygulanır (imza yalnız levha + adımlar), delikler çizimli katıdan — işçide — kesilir.
         Biçim katısı / ağı (çizimli, deliksiz) ayrıca kurulmaz: çizimli katının kendisidir. */
      const sketchFirst = feats.length > 0 && !postSteps.length;
      let bareGeo: THREE.BufferGeometry | null = null, bareRp: Shape3D | null = null;
      if (sketchFirst) {
        bareGeo = meshed && meshed.shape === rp ? meshed.geometry : meshOf(rp);
        bareRp = rp;
        // Çerçeve ağı: kesilmemiş mesh; komşunun boşluğundan geçmiş panelde uzantı öncesi levha.
        const baseGeo = fitFrameGeo ?? bareGeo;
        const vars = feats.some(f => f.mode === 'points') ? sketchVarsOf((shapeById(parentShapeId) ?? parentFresh)?.parameters) : {};
        sketchArgs = { baseGeo, vars };
        const sig = `S|${meshSignature(bareGeo)}|${meshSignature(baseGeo)}|${stepRot.toArray().map(x => x.toFixed(5)).join(',')}|${sketchFeaturesKey(feats)}|${JSON.stringify(vars)}`;
        const hit = _sketchCache.get(panel.id);
        if (hit && hit.sig === sig) { sketched = hit.rp ? { rp: hit.rp, geometry: hit.geometry! } : null; sketchErrors = hit.errors; }
        else {
          const res = await applySketchFeatures(rp, baseGeo, feats, stepRot, vars);
          sketched = res.applied ? { rp: res.shape, geometry: convertReplicadToThreeGeometry(res.shape) } : null;
          sketchErrors = res.errors;
          if (_sketchCache.size > 200) _sketchCache.clear();
          _sketchCache.set(panel.id, { sig, rp: sketched?.rp ?? null, geometry: sketched?.geometry ?? null, errors: sketchErrors });
        }
        if (sketched) rp = sketched.rp;   // delikler çizimli katıdan kesilir
      }
      // Arkalık da: kalın arkalığın düz birleşiminde bağlayıcı delikleri (kanalı yok — `backGrooveCuttersFor` arkalığa boş döner). Kapak hariç.
      // KAPAK: kanal / bağlayıcı almaz; yalnız çekmece kapağının VİDA DELİKLERİ (DrawerService) ve MENTEŞE delikleri (tas + vida — HingeService) kesilir.
      const doorOnly = isDoorPanel(panel), doorHoles = groove && doorOnly ? [...drawerHoleCuttersFor(panel), ...hingeHoleCuttersFor(panel), ...liftHoleCuttersFor(panel), ...handleHoleCuttersFor(panel)] : [];
      if (groove && doorOnly && !doorHoles.length) _accSig.set(panel.id, { sig: '', pb: null });
      if (groove && (doorOnly ? doorHoles.length > 0 : !isSheetPanel(panel) || isBackPanel(panel))) {
        // + çekmece tabanının inceltme kademesi (metal yanaklı ray, taban yanağın kabul ettiğinden kalın)
        // + askı aparatının arkalıktaki kertiği / oval deliği (HangerService; yalnız arkalık parçasına döner)
        if (!doorOnly) _grooveSig.set(panel.id, grooveSigOf(shapeById(panel.id) ?? panel));
        const allBoxes = isRotated || doorOnly || isBent ? [] : stretchBoxesToBent(mergeGrooveCutters([...backGrooveCuttersFor(shapeById(panel.id) ?? panel), ...drawerThinCuttersFor(panel), ...hangerBoxCuttersFor(panel)]), panel.id, children);
        // BÜKÜLMÜŞ ARKALIĞIN kanalı bükümü izler: o kutular düz kesilmez, arkalığın kesit çizgisine göre kabuk olarak burada kesilir.
        const boxes: CavityBox[] = [];
        for (const b of allBoxes) {
          const bcBack = children.map(c => (c.id !== panel.id && isBackPanel(c) ? _bendCut.get(c.id) : undefined)).find(bc => {
            if (!bc) return false;
            const cs = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3((i & 1 ? b.max : b.min)[0], (i & 2 ? b.max : b.min)[1], (i & 4 ? b.max : b.min)[2])), rh = projRange(cs, toVector3(bc.N)), zb = bc.tall.boundingBox.bounds as number[][];
            return rh.min > bc.h1 - bc.t - 4 && rh.max < bc.h1 + 4 && boundsOverlapBox([b.min, b.max], new THREE.Box3(new THREE.Vector3(...zb[0]), new THREE.Vector3(...zb[1])));
          });
          if (bcBack) rp = await cutBentGrooves(rp, bcBack, [b], panel.id, false); else boxes.push(b);
        }
        // Bağlayıcılar: bu panelin B (uç + yüz) ya da A (temas yüzü) olduğu birleşimlerin delikleri + pocket / line katıları.
        const conn: ReturnType<typeof connectorCutsFor> = doorOnly ? { holes: [], solids: [], units: [], loose: { holes: [], solids: [] } } : connectorCutsFor(panel);   // bükülmüş panelde noktalar yüzeyle birlikte kaymış gelir (ConnectorService.bentShift)
        _connSig.set(panel.id, conn.holes.length || conn.solids.length ? `${conn.holes.map(h => h.key).join(';')}~${conn.solids.map(c => c.key).join(';')}` : '');
        const tilted = isRotated && !doorOnly ? backTiltedGroovesFor(panel) : [];   // açılı panelin arkalık kanalı eğimi izler
        // Aksesuar delikleri: ayak modelleri + çekmece raylarının gövde delikleri + menteşe tabanı delikleri (aynı yol: tek boolean, kesilmemiş ağ korunur).
        // + sahne aksesuarlarının (ItemService: askı borusu, LED, spot …) delikleri; cepleri `itemSolids` (bağlayıcı katıları gibi kesilir).
        const plinthHoles = doorOnly ? doorHoles : [...plinthHoleCuttersFor(panel), ...drawerHoleCuttersFor(panel), ...hingeHoleCuttersFor(panel), ...liftHoleCuttersFor(panel), ...hangerHoleCuttersFor(panel), ...itemHoleCuttersFor(panel)], holes = [...plinthHoles, ...conn.holes];
        const itemSolids = doorOnly ? [] : itemSolidCutsFor(panel);
        const boxSig = doorOnly ? '' : hangerBoxSig(panel) + itemCutSig(panel);   // askı kertiği · aksesuar cebi: delik gibi izlenir (değişince yalnız o panel yeniden kesilir)
        if (!plinthHoles.length) _accSig.set(panel.id, { sig: boxSig, pb: null });
        if (boxes.length || holes.length || conn.solids.length || tilted.length || itemSolids.length) {
          // Kesici seçimi ve delik kayıtları ÇİZİM ÖNCESİ levhanın kutusuna göre (çizim önce uygulansa da aynı kesiciler, aynı kayıtlar).
          const base = bareGeo ?? (meshed && meshed.shape === rp ? meshed.geometry : meshOf(rp));
          const pb = localBboxOf(base);
          _accSig.set(panel.id, { sig: accSigOf(plinthHoles, pb) + boxSig, pb });
          const liveBoxes = pb ? boxes.filter(c => boxTouches(c, pb)) : [];
          const liveHoles = pb ? holes.filter(c => boxTouches(holeCutterBox(c), pb)) : [];
          const liveSolids = pb ? [...tilted, ...itemSolids, ...conn.solids].filter(c => boxTouches(c.box, pb)) : [];
          // Kesim ARAÇLARI: bağlayıcı noktaları birim araç olarak (araç–araç kesişimi önceden çözülmüş), kalanlar tek tek.
          const tool = pb ? {
            holes: [...plinthHoles, ...conn.loose.holes].filter(c => boxTouches(holeCutterBox(c), pb)),
            solids: [...tilted, ...itemSolids, ...conn.loose.solids].filter(c => boxTouches(c.box, pb)), units: conn.units.filter(u => boxTouches(u.box, pb)),
          } : { holes: [], solids: [], units: [] };
          if (pb && (liveBoxes.length || liveHoles.length || liveSolids.length)) {
            const pbox = { min: [pb.min.x, pb.min.y, pb.min.z] as Vec3, max: [pb.max.x, pb.max.y, pb.max.z] as Vec3 };
            const sig = `${meshSignature(base)}${sketchFirst && sketched ? `|S${meshSignature(sketched.geometry)}` : ''}|${liveBoxes.map(c => c.min.map(round1).join(',') + '/' + c.max.map(round1).join(',')).join(';')}|${liveHoles.map(c => c.key).join(';')}|${liveSolids.map(c => c.key).join(';')}`;
            // Kesilmemiş hâlin görüntü ağı: çizimli panelde çizimli (deliksiz) ağ.
            const shown = sketchFirst && sketched ? sketched.geometry : base;
            const holeRecords = liveHoles.map(c => panelHoleRecord(c, isBent ? null : pbox, !!flatFit));
            const hit = _grooveCache.get(panel.id);
            if (hit && hit.sig === sig) { ungrooved = base; grooved = { rp: hit.rp, geometry: hit.geometry, holes: hit.holes }; }
            else {
              // KESİM İŞÇİSİ: aynı tek boolean (kanal + delikler + bağlayıcı katıları) işçide. Kesimden sonra katıya bir şey uygulanmıyorsa
              // (çizim adımı / çizim sonrası extrude yok) ve işçi hazırsa; aksi halde burada, eski yol.
              // DELİKLER PANELLE AYNI ANDA: aynı kesiciler önce panelin görüntü ağından kesilir (birkaç ms — `fastDecorOf`) → panel sahneye
              // delikleri ve delik kayıtlarıyla yazılır; işçinin kesin katısı sonra sessizce yerine konur. Ağ kesilemediyse panel eskisi gibi
              // kesilmemiş yazılır, delikler işçiden gelir.
              if ((!feats.length || sketchFirst) && !postSteps.length && cutWorkerReady()) {
                try {
                  const plan: DecorPlan = { sig, base: rp, specs: specsOf(liveBoxes, tool.holes, tool.solids, tool.units), pb: pbox, holes: holeRecords, simplify: liveBoxes.length > 0 };
                  const fast = fastDecorOf(panel.id, shown, plan);
                  decor = { plan, bytes: fast ? null : shapeToBytes(window.__ocInstance, rp) };
                  ungrooved = base; grooved = { rp, geometry: fast ?? shown, holes: fast ? holeRecords : [] };
                } catch (err) { console.warn('[YAGO][KESİM] katı işçiye aktarılamadı, burada kesiliyor:', errMsg(err)); decor = null; }
              }
              if (!decor) {
                const cut = await cutByTools(rp, liveBoxes, tool.holes, pbox, tool.solids, tool.units);
                if (cut) {
                  ungrooved = base; grooved = { rp: cut, geometry: convertReplicadToThreeGeometry(cut), holes: holeRecords };
                  keepGroove(panel.id, { sig, rp: cut, geometry: grooved.geometry, holes: holeRecords });
                }
              }
            }
          }
        }
      }
      const rpBare = sketchFirst ? bareRp : rp;   // çizim / kanal / delik uygulanmadan önceki katı (biçim ağı ve cep için)
      if (grooved) rp = grooved.rp;
      // Çizim önce uygulandıysa ayak izi ağı çizim öncesi levhadır (delik olsun olmasın).
      if (sketchFirst && (sketched || grooved)) ungrooved = bareGeo;

      // Çizim sonrası extrude'u olan panel eski sırada kalır: kanal / delik → çizim → extrude (extrude deliklere göre sıraya duyarlı).
      if (feats.length && !sketchFirst) {
        preGeo = grooved ? grooved.geometry : meshed && meshed.shape === rp ? meshed.geometry : meshOf(rp);
        // Çerçeve ağı: kesilmemiş mesh; komşunun boşluğundan geçmiş panelde uzantı öncesi levha.
        const baseGeo = fitFrameGeo ?? ungrooved ?? preGeo;
        // Parametric adımların formül değişkenleri üst gövdeden okunur (ölçüler + özel parametreler); değerleri önbellek anahtarına girer.
        const vars = feats.some(f => f.mode === 'points') ? sketchVarsOf((shapeById(parentShapeId) ?? parentFresh)?.parameters) : {};
        sketchArgs = { baseGeo, vars };
        const sig = `${meshSignature(preGeo)}|${meshSignature(baseGeo)}|${stepRot.toArray().map(x => x.toFixed(5)).join(',')}|${sketchFeaturesKey(feats)}|${JSON.stringify(vars)}`;
        const hit = _sketchCache.get(panel.id);
        if (hit && hit.sig === sig) { sketched = hit.rp ? { rp: hit.rp, geometry: hit.geometry! } : null; sketchErrors = hit.errors; }
        else {
          const res = await applySketchFeatures(rp, baseGeo, feats, stepRot, vars);
          sketched = res.applied ? { rp: res.shape, geometry: convertReplicadToThreeGeometry(res.shape) } : null;
          sketchErrors = res.errors;
          if (_sketchCache.size > 200) _sketchCache.clear();
          _sketchCache.set(panel.id, { sig, rp: sketched?.rp ?? null, geometry: sketched?.geometry ?? null, errors: sketchErrors });
        }
        if (sketched) { ungrooved = ungrooved ?? preGeo; rp = sketched.rp; }
      }

      // Çizim sonrası extrude (`postExtrudeSteps`): çizim uygulanmış son katının yüzlerine; yalnız son geçişte, katı düzeyinde.
      let posted: THREE.BufferGeometry | null = null;
      let resolvedPostUpdate: ExtrudeStep[] | null = null;
      if (postSteps.length) {
        try {
          const before = sketched ? sketched.geometry : preGeo ?? (grooved ? grooved.geometry : meshed && meshed.shape === rp ? meshed.geometry : meshOf(rp));
          const ext = await applyExtrudeSteps(rp, postSteps, useAppStore.getState().shapes);
          if (ext) {
            if (ext.shape !== rp) { if (!ungrooved) ungrooved = before; rp = ext.shape; posted = ext.geometry; }
            resolvedPostUpdate = mergeResolved(postSteps, ext.resolved) as ExtrudeStep[] | null;
          }
        } catch (err) {
          console.error('[YAGO][MOTOR] çizim sonrası extrude hatası:', panel.id, errMsg(err));
        }
      }

      // Katı extrude'dan sonra değişmediyse mevcut mesh yeniden kullanılır (aynı tessellation).
      const geometry = sketchFirst ? (grooved ? grooved.geometry : sketched ? sketched.geometry : bareGeo!)
        : posted ?? (sketched ? sketched.geometry : preGeo ?? (grooved ? grooved.geometry : meshed && meshed.shape === rp ? meshed.geometry : meshOf(rp)));
      // Bükülmüş panelin AYAK İZİ düz ağıdır (bölge çözümü, damga ve araçlar paneli düz haliyle okur); görünen / kesilen katı bükülmüş olandır.
      if (isBent && flatGeo) ungrooved = flatGeo;
      if (ungrooved) ungrooved.userData.groovedUuid = geometry.uuid;
      if (fitFrameGeo) { setSketchFrameGeometry(geometry, fitFrameGeo); if (ungrooved) setSketchFrameGeometry(ungrooved, fitFrameGeo); }
      // BİÇİM AĞI (`shapedGeometry`, bkz. Geometry.outlineGeometry): çizim / çizim sonrası extrude uygulanmış, kanal / delik / bağlayıcı
      // kesilmemiş ağ. Kesici yoksa son ağın kendisi; varsa aynı adımlar kesilmemiş katıya bir kez daha uygulanır (sonuç saklanır).
      let shapedGeo: THREE.BufferGeometry | null = null;
      if (sketched || posted) {
        if (sketchFirst) shapedGeo = sketched!.geometry;   // çizimli, deliksiz ağ zaten elde
        else if (!grooved) shapedGeo = geometry;
        else {
          const cacheable = !postSteps.some((s: any) => s?.refShapeId);
          const sig = `${fitFrameGeo && ungrooved ? `${meshSignature(ungrooved)}|` : ''}${meshSignature(sketchArgs?.baseGeo ?? ungrooved ?? geometry)}|${stepRot.toArray().map(x => x.toFixed(5)).join(',')}|${sketchFeaturesKey(feats)}|${JSON.stringify(sketchArgs?.vars ?? {})}|${JSON.stringify(postSteps)}`;
          const hit = cacheable ? _shapedCache.get(panel.id) : undefined;
          if (hit && hit.sig === sig) shapedGeo = hit.geometry;
          else {
            try {
              let bare = rpBare, g: THREE.BufferGeometry | null = null;
              if (sketched && sketchArgs) { const res = await applySketchFeatures(bare, sketchArgs.baseGeo, feats, stepRot, sketchArgs.vars); if (res.applied) bare = res.shape; }
              if (posted) { const ext = await applyExtrudeSteps(bare, postSteps, useAppStore.getState().shapes); if (ext && ext.shape !== bare) { bare = ext.shape; g = ext.geometry; } }
              shapedGeo = g ?? convertReplicadToThreeGeometry(bare);
              if (_shapedCache.size > 200) _shapedCache.clear();
              if (cacheable) _shapedCache.set(panel.id, { sig, geometry: shapedGeo });
            } catch (err) { console.warn('[YAGO][MOTOR] biçim ağı kurulamadı:', panel.id, errMsg(err)); }
          }
        }
        if (shapedGeo && shapedGeo !== geometry) shapedGeo.userData.shapedFor = geometry.uuid;
      }
      // BÜKÜLMÜŞ panelin biçim ağı bükülmüş (kanalsız, deliksiz) ağıdır: taşıma / döndürme referans noktaları, modül hayaleti ve seçim çerçevesi
      // panelin bükülmüş köşelerini gösterir. Ayak izi düz kalır (bölge çözümü, bölme / bükme araçları: Geometry.flatOutlineGeometry).
      // (Goker, 1 Oca 2027: "bükülmüş panelin move ederken noktaları bükülmemiş halindeki noktalar görünüyor".)
      if (isBent && bentOutline && !shapedGeo) { shapedGeo = bentOutline; if (shapedGeo !== geometry) shapedGeo.userData.shapedFor = geometry.uuid; }
      // ÇİZİM CEBİ kaydı: çizimin bu panelden çıkardığı hacim (çizim öncesi katı − biçim katısı). Sonra gelen "yüzeyin şeklini al" açık
      // kardeş ona uzar (fillSketchPockets); hacim seçimi de parçalarını okur (Geometry.sketchPocketsOf). Çizim değişmedikçe yeniden kurulmaz.
      if (groove) {
        if (!sketched || !sketchArgs) _sketchPockets.delete(panel.id);
        else {
          const sig = `${fitFrameGeo && ungrooved ? `${meshSignature(ungrooved)}|` : ''}${meshSignature(sketchArgs.baseGeo)}|${stepRot.toArray().map(x => x.toFixed(5)).join(',')}|${sketchFeaturesKey(feats)}|${JSON.stringify(sketchArgs.vars)}`;
          let pk = _sketchPockets.get(panel.id);
          if (pk && pk.sig === sig) pk.uuid = geometry.uuid;
          else {
            pk = undefined; _sketchPockets.delete(panel.id);
            try {
              // Biçim katısı: kanal / delik kesilmemiş katıya çizim (kesici yoksa çizimli katının kendisi) → cebe kanal / delik hacmi karışmaz.
              let shapedSolid: Shape3D | null = sketched.rp;
              if (grooved && !sketchFirst) { const res = await applySketchFeatures(rpBare, sketchArgs.baseGeo, feats, stepRot, sketchArgs.vars); shapedSolid = res.applied ? res.shape : null; }
              const pocket: Shape3D | null = shapedSolid ? deepCopyShape(rpBare).cut(deepCopyShape(shapedSolid)) : null;
              const { measureVolume } = await import('replicad');
              if (pocket && volOf(measureVolume, pocket) > 1) {
                const pieces = solidsOf(pocket).filter(x => volOf(measureVolume, x) > 1).map(x => convertReplicadToThreeGeometry(x));
                pk = { sig, uuid: geometry.uuid, rp: pocket, shaped: shapedSolid!, n: [...vf.normal] as Vec3, pieces };
                if (_sketchPockets.size > 200) _sketchPockets.clear();
                _sketchPockets.set(panel.id, pk);
              }
            } catch (err) { console.warn('[YAGO][MOTOR] çizim cebi kurulamadı:', panel.id, errMsg(err)); }
          }
          if (pk) setSketchPockets(geometry, pk.pieces);
        }
      }
      const paramPatch: any = {};
      // Uygulanamayan çizim adımları (boş profil, yüz dışında kalan şekil…) panelde işaretlenir → adım listesinde uyarı.
      if (groove) {
        const errs = Object.keys(sketchErrors).length ? sketchErrors : undefined;
        if (JSON.stringify((panel.parameters as any)?.sketchErrors ?? null) !== JSON.stringify(errs ?? null)) paramPatch.sketchErrors = errs;
      }
      if (dimsUpdate) Object.assign(paramPatch, dimsUpdate);
      if (!!(panel.parameters as any)?.curved !== (isCurved || isBent)) paramPatch.curved = isCurved || isBent || undefined;   // bükülmüş düz panel de eğri panel sayılır
      if (!!(panel.parameters as any)?.bent !== bentDoor) paramPatch.bent = bentDoor || undefined;   // bükümlü kapak: ölçüsü açınımdır (PanelSchematics.panelDims)
      if (resolvedStepsUpdate) paramPatch.extrudeSteps = resolvedStepsUpdate;
      if (resolvedPostUpdate) paramPatch.postExtrudeSteps = resolvedPostUpdate;
      if (refDeltaApplied) paramPatch._refDeltaApplied = refDeltaApplied;
      if (groove && JSON.stringify((panel.parameters as { _fitBase?: CavityBox } | undefined)?._fitBase ?? null) !== JSON.stringify(fitBase)) paramPatch._fitBase = fitBase ?? undefined;
      // BÜKÜLMÜŞ panelin DÜZ kutusu (her geçişte): raf / arkalık / kapak bölgeleri panel düzken neyse odur (PanelGroupService.panelLocalBox bunu
      // okur), katıları sonra bükülmüş yüze oturtulur. Bükülmüş katının kutusuyla sınırlansalardı içe bombede raf ve arkalık uçlarda kısa kalıyordu.
      if (JSON.stringify((panel.parameters as { _bendBase?: CavityBox } | undefined)?._bendBase ?? null) !== JSON.stringify(isBent ? bendBase : null)) paramPatch._bendBase = (isBent && bendBase) || undefined;
      if (stepsChanged) paramPatch.transformSteps = steps;
      // GEÇİŞ ARASINDA DELİKLER KAYBOLMASIN: ara geçiş paneli kesilmemiş yazar, delikler son geçişte gelir — arada çizilen karede panel
      // deliksiz (çizimli panelde çizimsiz) görünüp geri geliyordu; komşusuna raf konan yan panelin mevcut delikleri de yenileri gelene dek
      // siliniyordu. Panelin kesilmemiş ağı değişmediyse ekrandaki SON hâli kalır; yeni kesilmemiş ağ ayak izi olarak yazılır (motorun
      // okuduğu durum aynı: ayak izi / damga `footprintGeometry`'den). Son geçiş her zamanki gibi kendi sonucunu yazar.
      let onScreen = geometry, onScreenHoles = grooved?.holes.length ? grooved.holes : undefined;
      if (!groove) {
        const cur = shapeById(panel.id), cg = cur?.geometry, cu = cur?.ungroovedGeometry;
        if (cur && cg && cu && cg !== geometry && cu.userData?.groovedUuid === cg.uuid && meshSignature(cu) === meshSignature(geometry)) {
          geometry.userData.groovedUuid = cg.uuid;
          ungrooved = geometry; onScreen = cg; onScreenHoles = cur.holes;
        }
      }
      if (flatFit && !isBent) { flatFit.userData.fitFor = (ungrooved ?? onScreen).uuid; _flatFit.set(panel.id, flatFit); } else _flatFit.delete(panel.id);
      // ANINDA YAZ: sonraki panel ve VF yeniden hesabı güncel ayak izini görsün.
      updateShape(panel.id, {
        // Panel geometrisi gövde-yerel → dönüşümü gövdeninkiyle aynı olmalı.
        geometry: onScreen, position: parentPos, rotation: [...(parentFresh.rotation || [0, 0, 0])] as Vec3, scale: [...(parentFresh.scale || [1, 1, 1])] as Vec3,
        replicadShape: rp, ungroovedGeometry: ungrooved ?? undefined, shapedGeometry: shapedGeo ?? undefined, holes: onScreenHoles,
        ...(Object.keys(paramPatch).length ? { parameters: { ...panel.parameters, ...paramPatch } } : {}),
      } as any);
      if (groove) {
        // Delikler işçide → beklenen sonuç kaydedilir; yoksa eski bekleyen iş geçersizdir (sonucu yazılmaz).
        if (decor) scheduleDecor(panel.id, decor.plan, decor.bytes, geometry);
        else _decorWant.delete(panel.id);
        // Giriş animasyonu bu panelin son geçiş geometrisini bekliyordu.
        entryGate.ready.add(panel.id);
      }
    } catch (err) {
      console.error('[YAGO][MOTOR] panel üretim hatası:', panel.id, errMsg(err));
    }
  };

  // BAĞLAYICI DÜZELTMESİ: birleşim, komşunun SON geometrisinden okunur. Panel üretilirken komşusu henüz eski / hiç üretilmemiş olabilir
  // (tek-panel modu, geçiş içi sıra) → üretim bitince kesici imzası değişen paneller bir kez daha üretilir (ayak izi değişmez, VF'ye dokunulmaz).
  /** İş takibiyle üretim: adım bekleme penceresine yazılır (ad = VF adı), gerekiyorsa önce bir kare çizdirilir. */
  const buildStep = async (panel: Shape, vfs: VirtualFace[], final: boolean) => {
    await jobStep(panel, final, panelNameOf(vfOfPanel(panel, vfs)));
    await buildPanel(panel, vfs, final);
  };
  const connectorFixup = async (vfs: VirtualFace[], title?: string) => {
    for (let round = 0; round < 2; round++) {
      const st = useAppStore.getState();
      const stale = children.filter(c => {
        const p = shapeById(c.id, st.shapes);
        if (!p) return false;
        if (isDoorPanel(p)) return accHolesNow(p, st).stale;   // kapakta yalnız çekmece kapağının vida delikleri
        if ((!isSheetPanel(p) || isBackPanel(p)) && (connectorCutSig(p, st) !== (_connSig.get(c.id) ?? '') || accHolesNow(p, st).stale)) return true;
        const g = _grooveSig.get(c.id);
        const gs = g !== undefined && !isSheetPanel(p) && g !== grooveSigOf(p);
        return gs;
      });
      if (!stale.length) return;
      jobPlan(stale.map(panel => ({ panel, final: true })), title);
      for (const c of stale) {
        await buildStep(c, vfs, true);
        // Üretim bu panelin delik kaydını yazmadıysa (erken çıkış) şimdiki küme "denendi" sayılır — her üretimde yeniden denenmez.
        const p = shapeById(c.id), now = p ? accHolesNow(p) : null;
        if (now?.stale) _accSig.set(c.id, { sig: now.sig, pb: now.pb });
      }
    }
  };
  // Yalnız kesiciler: bağlayıcısı ya da aksesuar deliği değişen paneller son geçişle yeniden üretilir (ayak izi değişmez, VF'ye dokunulmaz).
  if (opts?.connectorsOnly) {
    await connectorFixup(useAppStore.getState().virtualFaces.filter(f => f.shapeId === parentShapeId), 'Cutting connector holes');
    return;
  }
  if (singleMode) {
    const vfs = useAppStore.getState().virtualFaces.filter(f => (f as any).shapeId === parentShapeId);
    jobPlan([{ panel: changedChild!, final: true }]);
    await buildStep(changedChild!, vfs, true);
    await connectorFixup(vfs);
    return;
  }

  // İKİ GEÇİŞ: her panelden sonra VF'ler currentVfs üzerinden yeniden hesaplanır; 2. geçiş bayat komşu bölgelerini düzeltir.
  const recalc = (vfs: VirtualFace[]) => {
    const st = useAppStore.getState();
    const parentNow = shapeById(parentShapeId, st.shapes) || parentFresh;
    return recalculateVirtualFacesForShape(parentNow, vfs, st.shapes, st.panelGroups);
  };
  let currentVfs = recalc(useAppStore.getState().virtualFaces);
  jobPlan([0, 1].flatMap(pass => children.map(panel => ({ panel, final: pass === 1 }))));
  for (let pass = 0; pass < 2; pass++) {
    for (const panel of children) {
      await buildStep(panel, currentVfs, pass === 1);
      await jobBreath();
      currentVfs = recalc(currentVfs);
    }
  }
  await connectorFixup(currentVfs);
  // Yalnız regen alanları yazılır — rebuild sürerken kullanıcının değiştirdiği alanlar ezilmez.
  const patches = new Map<string, Partial<VirtualFace>>();
  for (const f of currentVfs) {
    if (f.shapeId !== parentShapeId) continue;
    const p: any = {};
    for (const k of VF_REGEN_FIELDS) if (k in f) p[k] = (f as any)[k];
    patches.set(f.id, p);
  }
  useAppStore.setState(st => ({ virtualFaces: st.virtualFaces.map(f => (patches.has(f.id) ? { ...f, ...patches.get(f.id) } : f)) }));
  for (const sync of [syncPanelGroups, syncDoorGroups, syncBackGroups, syncDrawerUnits]) {
    try { sync(parentShapeId); } catch { /* grup senkron hatası rebuild sonucunu bozmaz */ }
  }
}

// ARKALIK KANALI yardımcıları: kanallı sonuç önbelleği (panel id → kanalsız mesh imzası + kesiciler), mesh imzası, kesici birleştirme.
/** Kesici kutu panel kutusuna (0.01 pay) değiyor mu? */
const boxTouches = (c: CavityBox, b: THREE.Box3) => !(c.max[0] <= b.min.x + 0.01 || c.min[0] >= b.max.x - 0.01
  || c.max[1] <= b.min.y + 0.01 || c.min[1] >= b.max.y - 0.01 || c.max[2] <= b.min.z + 0.01 || c.min[2] >= b.max.z - 0.01);
const _grooveCache = new Map<string, { sig: string; rp: any; geometry: THREE.BufferGeometry; holes: PanelHole[] }>();
/** Çizim adımı sonucu önbelleği: panel id → (adım öncesi katı + adımlar) imzası. rp null = hiçbir adım uygulanamadı. */
/** Panelin son üretimde kullandığı bağlayıcı kesici imzası ('' = yok): üretim sonunda güncel imzayla karşılaştırılır (connectorFixup). */
const _connSig = new Map<string, string>();
/** ARKALIK KANALI imzası — panelin son üretiminde kesilen kanal kutuları. Arkalık grubunun sınırı bükülmüş panelin kutusuna bağlıdır: panel
 *  düzlenince / bükülünce komşunun kanalı arkalık yeniden çözülmeden ÖNCE kesilmiş olur (0,5 mm sığ kalıyordu) → imzası değişen panel bir kez daha üretilir. */
const _grooveSig = new Map<string, string>();
sceneCaches.add(_grooveSig);
const grooveSigOf = (p: Shape): string => backGrooveCuttersFor(p).map(b => `${b.min.map(v => v.toFixed(2)).join(',')}/${b.max.map(v => v.toFixed(2)).join(',')}`).join(';');
/** Sade levhanın saklı katısı (panel → köşe imzası) ve katı → görüntü ağı (bkz. buildPanel `plainKey`). Saklı katıya boolean dokunmaz. */
const _plainSlab = new Map<string, { key: string; rp: OccShape }>();
const _meshOf = new WeakMap<object, THREE.BufferGeometry>();
function meshOf(rp: OccShape): THREE.BufferGeometry {
  let g = _meshOf.get(rp);
  if (!g) { g = convertReplicadToThreeGeometry(rp); _meshOf.set(rp, g); }
  return g;
}
/** AKSESUAR DELİKLERİ (ayak + çekmece rayı) — panelin son üretiminde ona DEĞEN deliklerin imzası ve o üretimdeki panel kutusu. `connectorsOnly`
 *  üretimde yalnız bu kümesi değişen panel yenilenir: çekmece yerleşince / kayınca bütün dolap değil, deliği değişen iki yan panel. */
const _accSig = new Map<string, { sig: string; pb: THREE.Box3 | null }>();
const accSigOf = (holes: HoleCutter[], pb: THREE.Box3 | null): string => (pb ? holes.filter(c => boxTouches(holeCutterBox(c), pb)).map(c => c.key).sort().join(';') : '');
function accHolesNow(p: Shape, st = useAppStore.getState()): { sig: string; pb: THREE.Box3 | null; stale: boolean } {
  const door = isDoorPanel(p), holes = door ? [...drawerHoleCuttersFor(p, st), ...hingeHoleCuttersFor(p, st), ...liftHoleCuttersFor(p, st), ...handleHoleCuttersFor(p, st)] : [...plinthHoleCuttersFor(p, st), ...drawerHoleCuttersFor(p, st), ...hingeHoleCuttersFor(p, st), ...liftHoleCuttersFor(p, st), ...hangerHoleCuttersFor(p, st), ...itemHoleCuttersFor(p, st)];
  const e = _accSig.get(p.id), boxSig = door ? '' : hangerBoxSig(p, st) + itemCutSig(p, st);
  if (!e && !holes.length && !boxSig) return { sig: '', pb: null, stale: false };
  const pb = e?.pb ?? (p.geometry ? localBboxOf(p.geometry) : null), sig = accSigOf(holes, pb) + boxSig;
  return { sig, pb, stale: sig !== (e?.sig ?? '') };
}
const _sketchCache = new Map<string, { sig: string; rp: any | null; geometry: THREE.BufferGeometry | null; errors: Record<string, string> }>();
/** Biçim ağı (çizim uygulanmış, kesicisiz) — panel başına son sonuç. */
const _shapedCache = new Map<string, { sig: string; geometry: THREE.BufferGeometry }>();
/** BİRİM ARAÇ önbelleği (ConnectorService.ConnUnitCut): kanonik çerçevede birleştirilmiş bağlayıcı aracı (ana iş parçacığı; işçinin kendi
 *  önbelleği var). */
const _unitTools: UnitCache = new Map();
/** Kesiciler → taşınabilir tarifler (CutWorker.ToolSpec). */
const specsOf = (boxes: CavityBox[], holes: HoleCutter[], solids: ConnSolidCut[] = [], units: ConnUnitCut[] = []): ToolSpec[] => [
  ...boxes.map((c): ToolSpec => ({ k: 'box', min: c.min, max: c.max })), ...holes.map(holeSpec), ...solids.map(c => c.spec), ...units.map(unitSpec),
];
/** Kutu + delik + bağlayıcı kesicileri ana iş parçacığında, tek boolean (CutWorker.cutBySpecs). Hiçbiri kesilemezse null. */
async function cutByTools(rp: any, boxes: CavityBox[], holes: HoleCutter[], pb: CavityBox, solids: ConnSolidCut[] = [], units: ConnUnitCut[] = []): Promise<any | null> {
  return cutBySpecs(await initReplicad(), rp, specsOf(boxes, holes, solids, units), pb, boxes.length > 0, _unitTools);
}

/* ───────── SON GEÇİŞ KESİMİ İŞÇİDE: arkalık kanalı + ayak / bağlayıcı delikleri ─────────
   Panelin son geçişi KESİLMEMİŞ katıyla biter ve hemen yazılır; aynı tek boolean (eski yolla birebir: araçlar, sıra, `simplify`) kesim
   işçisinde yapılır. Ana iş parçacığı kesimi beklemez → panel giriş animasyonu akar; gelen sonuçlar animasyonlar bitince TEK yazımla
   yerine konur (`flushDecor`) — kesimin süresi animasyonun içinde geçer, oynarken sahneye yazım girmez.
   Neden güvenli: ayak izi / damga zaten kesilmemiş ağdan okunur (`ungroovedGeometry`); kardeş kesiminde (`cutByEarlierOverlaps`) kanalın
   hacmine giren tek parça arkalıktır ve arkalık / kapak bu kesime hiç girmez; delikler panelin kendi hacminde.
   Yalnız kesimden SONRA katıya bir şey uygulanmayan panelde (çizim adımı / çizim sonrası extrude yok) ve işçi hazırken; aksi halde eski yol. */
interface DecorPlan { sig: string; base: OccShape; specs: ToolSpec[]; pb: CutBox; holes: PanelHole[]; simplify: boolean }
/** Panel başına beklenen süsleme: imza + yazıldığında GÖSTERİLEN geometri. Sonuç ancak ikisi hâlâ tutuyorsa yazılır (o arada yeniden
 *  üretilen panelde yeni iş yoldadır; eski sonuç atılır). */
const _decorWant = new Map<string, { sig: string; geoUuid: string; shown: string }>();
/** Yoldaki işler: `panelId|imza`. */
const _decorInFlight = new Set<string>();
/** Delikli GÖRÜNTÜ ağı (CutWorker.cutMeshBySpecs): panel başına son sonuç — aynı imzayla yeniden üretilen panel AYNI ağ nesnesini alır
 *  (sahne yeniden yüklemez). Kesin katı yerine konunca kayıt düşer. null (eski yol: panel kesilmemiş yazılır, delikler işçiden gelir):
 *  çekirdek yüklenmedi · ağ kesilemedi · çizim açılıyor (sahne gizli — görülmeyecek ağ için boşuna iş) · kesici çok fazla (ana iş parçacığını
 *  ~100 ms'den uzun tutar: delik başına ~0,4 ms). */
const _fastDecor = new Map<string, { sig: string; geometry: THREE.BufferGeometry }>();
const FAST_DECOR_MAX = 240;
function fastDecorOf(panelId: string, shown: THREE.BufferGeometry, plan: DecorPlan): THREE.BufferGeometry | null {
  if (!meshCutReady() || useAppStore.getState().sceneHidden) return null;
  if (plan.specs.reduce((n, s) => n + (s.k === 'unit' ? s.parts.length : 1), 0) > FAST_DECOR_MAX) return null;
  const hit = _fastDecor.get(panelId);
  if (hit && hit.sig === plan.sig) return hit.geometry;
  const geometry = cutMeshBySpecs(shown, plan.specs, plan.pb);
  if (!geometry) { _fastDecor.delete(panelId); return null; }
  if (_fastDecor.size > 600) _fastDecor.clear();
  _fastDecor.set(panelId, { sig: plan.sig, geometry });
  return geometry;
}
/** Kesim işçide: işi kuyruğa koyar (aynı imzalı iş yoldaysa yalnız beklenen geometri güncellenir).
 *  `bytes` yok = SESSİZ iş: panel zaten delikli görünüyor (hızlı ağ kesimi), işçiden yalnız KESİN KATI beklenir → acelesi yoktur. Durum çubuğuna
 *  yazılmaz, işçiye sahne DURULUNCA verilir (`startQuietDecor`): animasyon sırasında işlemciyi paylaşmaz, katı o zaman bayta çevrilir (motor
 *  çalışırken ana iş parçacığına yük binmez) ve aynı panelin o arada eskiyen işi (hızlı gövdede arkalık kanalı sonradan gelir) hiç kesilmez. */
function scheduleDecor(panelId: string, plan: DecorPlan, bytes: Uint8Array | null, shown: THREE.BufferGeometry): void {
  _decorWant.set(panelId, { sig: plan.sig, geoUuid: shown.uuid, shown: meshSignature(shown) });
  const key = `${panelId}|${plan.sig}`;
  if (_decorInFlight.has(key)) return;
  const old = _decorQuiet.get(panelId);
  if (old) { _decorQuiet.delete(panelId); _decorInFlight.delete(old.key); }
  _decorInFlight.add(key);
  if (!bytes) {
    _decorQuiet.set(panelId, { plan, key });
    if (decorMayLand()) startQuietDecor(); else _decorStartT ??= setTimeout(startQuietDecor, 4000);   // sahne hiç durulmuyorsa sonsuza dek bekletme
    return;
  }
  jobDecorAdd(panelId);
  runDecor(panelId, plan, key, bytes, false);
}
/** Sessiz işler: panel → en son plan (işçiye henüz verilmedi). */
const _decorQuiet = new Map<string, { plan: DecorPlan; key: string }>();
let _decorStartT: ReturnType<typeof setTimeout> | null = null;
/** Bekleyen sessiz işleri işçiye verir (katı burada bayta çevrilir; çok panelde ~12 ms'lik dilimlerle). */
function startQuietDecor(): void {
  if (_decorStartT) { clearTimeout(_decorStartT); _decorStartT = null; }
  const t0 = performance.now();
  for (const [panelId, { plan, key }] of _decorQuiet) {
    if (performance.now() - t0 > 12) { _decorStartT = setTimeout(startQuietDecor, 0); return; }
    _decorQuiet.delete(panelId);
    // Panel o arada başka kesicilerle / kesicisiz yeniden üretildi: iş geçersiz.
    if (_decorWant.get(panelId)?.sig !== plan.sig) { _decorInFlight.delete(key); continue; }
    try { runDecor(panelId, plan, key, shapeToBytes(window.__ocInstance, plan.base), true); }
    catch (err) { _decorInFlight.delete(key); console.warn('[YAGO][KESİM] katı işçiye aktarılamadı, burada kesiliyor:', errMsg(err)); void decorOnMain(panelId, plan); }
  }
}
function runDecor(panelId: string, plan: DecorPlan, key: string, bytes: Uint8Array, quiet: boolean): void {
  void cutInWorker(panelId, bytes, plan.specs, plan.pb, plan.simplify).then(r => {
    if (!quiet) { if (r.type === 'done' && r.ok) jobDecorDone(panelId, r.ms); else jobDecorDone(panelId, null); }
    if (r.type !== 'done' || !r.ok) {
      _decorInFlight.delete(key);
      if (r.type === 'done' && r.msg !== 'superseded' && _decorWant.get(panelId)?.sig === plan.sig) void decorOnMain(panelId, plan);
      return;
    }
    _decorHeld.set(key, { panelId, plan, r, at: Date.now() });
    if (decorMayLand()) flushDecor();
    else _decorHoldT ??= setTimeout(flushDecor, 5000);   // sahne çizilmiyorsa (gizli sekme) sonsuza dek bekletme
  });
}
/** İşçiden gelmiş, animasyonların bitmesini bekleyen sonuçlar. */
const _decorHeld = new Map<string, { panelId: string; plan: DecorPlan; r: Extract<CutReply, { ok: true }>; at: number }>();
let _decorHoldT: ReturnType<typeof setTimeout> | null = null, _decorWaiters = 0;
/** Sonuç hemen yazılabilir mi: sahne durgun, gizli (çizim açılıyor) ya da motorun kendisi onu bekliyor (kasa kopyalanacak) ve oynayan animasyon yok. */
const decorMayLand = (): boolean => sceneAtRest() || (!entryGate.playing && (_decorWaiters > 0 || useAppStore.getState().sceneHidden));
/** Bekleyen kesim sonuçlarını sahneye yazar: hepsi tek yazımda; çok panelde ~30 ms'lik dilimlerle. */
function flushDecor(): void {
  if (_decorHoldT) { clearTimeout(_decorHoldT); _decorHoldT = null; }
  if (!_decorHeld.size) return;
  const t0 = performance.now(), done: DecorResult[] = [], shapes = useAppStore.getState().shapes;
  let more = false;
  for (const [key, { panelId, plan, r, at }] of _decorHeld) {
    _decorInFlight.delete(key);
    // Paneli şu an sahnede yok: çekmece atölyesi / örnek kasa kurulurken asıl sahne kenardadır — geri gelince yazılır; silinmişse bir süre sonra düşer.
    if (!shapeById(panelId, shapes)) { if (Date.now() - at > 180_000) { _decorHeld.delete(key); _decorWant.delete(panelId); } continue; }
    if (performance.now() - t0 > 30) { more = true; break; }
    _decorHeld.delete(key);
    try {
      const rp = shapeFromBytes(window.__ocInstance, r.bytes), geometry = geometryFromMeshData(r.mesh);
      keepGroove(panelId, { sig: plan.sig, rp, geometry, holes: plan.holes });
      done.push({ panelId, sig: plan.sig, rp, geometry, holes: plan.holes });
    } catch (err) { console.warn('[YAGO][KESİM] işçi sonucu okunamadı, delikler ana iş parçacığında kesilecek:', errMsg(err)); void decorOnMain(panelId, plan); }
  }
  writeDecor(done);
  if (more) _decorHoldT = setTimeout(flushDecor, 0);
}
onSceneRest(flushDecor);
onSceneRest(startQuietDecor);
const keepGroove = (panelId: string, v: { sig: string; rp: OccShape; geometry: THREE.BufferGeometry; holes: PanelHole[] }): void => {
  if (_grooveCache.size > 600) _grooveCache.clear();
  _grooveCache.set(panelId, v);
};
/** İşçi kesemedi / sonucu okunamadı: eski yol (ana iş parçacığı). */
async function decorOnMain(panelId: string, plan: DecorPlan): Promise<void> {
  try {
    const cut = await cutBySpecs(await initReplicad(), plan.base, plan.specs, plan.pb, plan.simplify, _unitTools);
    if (!cut) return;
    const geometry = convertReplicadToThreeGeometry(cut);
    keepGroove(panelId, { sig: plan.sig, rp: cut, geometry, holes: plan.holes });
    writeDecor([{ panelId, sig: plan.sig, rp: cut, geometry, holes: plan.holes }]);
  } catch (err) { console.warn('[YAGO][KESİM] delikler kesilemedi:', panelId, errMsg(err)); }
}
interface DecorResult { panelId: string; sig: string; rp: OccShape; geometry: THREE.BufferGeometry; holes: PanelHole[] }
function writeDecor(list: DecorResult[]): void {
  const st = useAppStore.getState(), out = new Map<string, Partial<Shape>>();
  for (const { panelId, sig, rp, geometry, holes } of list) {
    const want = _decorWant.get(panelId), cur = shapeById(panelId, st.shapes);
    // Beklenen imza ve görüntülenen ağ tutmalı (aynı köşeli yeni ağ nesnesi de olur).
    if (!want || !cur || want.sig !== sig || (cur.geometry?.uuid !== want.geoUuid && meshSignature(cur.geometry) !== want.shown)) continue;
    // Ayak izi kesilmemiş mesh'ten okunmaya devam eder: etiket yeni (delikli) geometriye taşınır.
    if (cur.ungroovedGeometry) cur.ungroovedGeometry.userData.groovedUuid = geometry.uuid;
    // Çizimli panel: biçim ağı (çizimli, deliksiz — o ana kadar görüntülenen ağın kendisi) ve çizim cebi kaydı yeni geometriye taşınır.
    const sg = (cur as Shape & { shapedGeometry?: THREE.BufferGeometry }).shapedGeometry;
    if (sg && sg !== geometry) sg.userData.shapedFor = geometry.uuid;
    const pk = _sketchPockets.get(panelId);
    if (pk && pk.uuid === want.geoUuid) { pk.uuid = geometry.uuid; setSketchPockets(geometry, pk.pieces); }
    _decorWant.delete(panelId);
    _fastDecor.delete(panelId);   // kesin ağ geldi: hızlı ağ bırakılır
    out.set(panelId, { geometry, replicadShape: rp, holes: holes.length ? holes : undefined });
  }
  if (out.size) useAppStore.setState(s => ({ shapes: s.shapes.map(x => (out.has(x.id) ? { ...x, ...out.get(x.id) } : x)) }));
}
for (const c of [_cutMemo, _curvedCutCache, _sketchPockets, _fillMemo, _overlapMemo, _grooveCache, _connSig, _accSig, _plainSlab, _sketchCache, _shapedCache, _decorWant, _decorHeld, _stepMs, _fastDecor]) sceneCaches.add(c);
// Çizim kapanınca bekleyen sessiz işler de düşer (yoldaki iş sayacından çıkarılarak — yoksa `decorPending` hiç sıfırlanmaz).
sceneCaches.add({ clear: () => { for (const { key } of _decorQuiet.values()) _decorInFlight.delete(key); _decorQuiet.clear(); } });
/* ───────── AÇILIŞ ÖNBELLEĞİ (ProjectFile) ─────────
   Üretilmiş panel sahneye motor çalışmadan geri konunca motorun "bu panelde hangi kesiciler var" işaretleri de geri konur; yoksa ilk düzenlemede
   hiç değişmemiş paneller yeniden kesilirdi. */
export interface EngineMark { conn?: string; acc?: { sig: string; pb: [number[], number[]] | null }; groove?: string }
export function engineMarkOf(p: Shape): EngineMark {
  const a = _accSig.get(p.id), g = _grooveCache.get(p.id);
  return { conn: _connSig.get(p.id), acc: a && { sig: a.sig, pb: a.pb ? [a.pb.min.toArray(), a.pb.max.toArray()] : null }, groove: g && g.geometry === p.geometry ? g.sig : undefined };
}
export function setEngineMark(p: Shape, m: EngineMark): void {
  if (m.conn !== undefined) _connSig.set(p.id, m.conn);
  if (m.acc) _accSig.set(p.id, { sig: m.acc.sig, pb: m.acc.pb ? new THREE.Box3(new THREE.Vector3(...m.acc.pb[0]), new THREE.Vector3(...m.acc.pb[1])) : null });
  if (m.groove !== undefined) keepGroove(p.id, { sig: m.groove, rp: p.replicadShape, geometry: p.geometry, holes: p.holes ?? [] });
}
/** Kesilmekte / yazılmayı beklemekte olan delik işi sayısı. */
export const decorPending = (): number => _decorInFlight.size;
/** Testler / dışa aktarma için: işçideki bütün delik işleri bitene (ve yazılana) kadar bekler. */
export async function whenDecorIdle(): Promise<void> {
  _decorWaiters++;
  try {
    for (let i = 0; i < 6000 && (_decorInFlight.size || inFlight.size || pending.size); i++) {
      if (_decorQuiet.size && !inFlight.size && !pending.size) startQuietDecor();   // bekleyen var: sahnenin durulması beklenmez
      if (_decorHeld.size && decorMayLand()) flushDecor();
      await new Promise(r => setTimeout(r, 10));
    }
  } finally { _decorWaiters--; }
}
function meshSignature(g: THREE.BufferGeometry): string {
  const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos) return '0';
  let h = 7;
  for (let i = 0; i < pos.count * 3; i++) h = (Math.imul(h, 31) + Math.round(pos.array[i] * 100)) | 0;
  return `${pos.count}:${h}`;
}
/** Aynı eksen aralıklarına sahip, çapraz eksende bitişik/örtüşen kanal kutuları tek kutuda birleşir (daha az boolean). */
function mergeGrooveCutters(boxes: CavityBox[]): CavityBox[] {
  const out: CavityBox[] = boxes.map(b => ({ min: [...b.min] as Vec3, max: [...b.max] as Vec3 }));
  const same = (x: number, y: number) => Math.abs(x - y) < 0.05;
  for (let i = 0; i < out.length; i++) for (let j = out.length - 1; j > i; j--) {
    const a = out[i], b = out[j];
    const axes = [0, 1, 2].filter(k => same(a.min[k], b.min[k]) && same(a.max[k], b.max[k]));
    if (axes.length !== 2) continue;
    const c = [0, 1, 2].find(k => !axes.includes(k))!;
    if (b.min[c] > a.max[c] + 0.05 || b.max[c] < a.min[c] - 0.05) continue;
    a.min[c] = Math.min(a.min[c], b.min[c]); a.max[c] = Math.max(a.max[c], b.max[c]);
    out.splice(j, 1);
  }
  return out;
}

/** VF yeniden hesabının sahip olduğu alanlar (geri kalanı kullanıcı verisidir). */
const VF_REGEN_FIELDS = ['normal', 'center', 'vertices', 'rawFaceBBox', 'sideRelations', 'regionAnchor', 'stackDepth', 'splitRegen'] as const;

// VF bölge yeniden hesabı: VF = gövde yüz konturu ∩ serbest bölge (yakalama ile aynı). Damga tek yönlü: yalnız önce gelen kardeşler;
// istisna bu yüze ilerleten adımlar; datum onu referans alan panelce kırpılmaz.

type RawBBox = { xMin: number; xMax: number; yMin: number; yMax: number; xSpan: number; ySpan: number };

function uvBox(pts: Iterable<{ x: number; y: number }>): RawBBox {
  let xMin = Infinity, xMax = -Infinity, yMin = Infinity, yMax = -Infinity;
  for (const q of pts) { if (q.x < xMin) xMin = q.x; if (q.x > xMax) xMax = q.x; if (q.y < yMin) yMin = q.y; if (q.y > yMax) yMax = q.y; }
  return { xMin, xMax, yMin, yMax, xSpan: Math.max(xMax - xMin, 1e-6), ySpan: Math.max(yMax - yMin, 1e-6) };
}
function planeFrame(n3: THREE.Vector3) {
  const { u, v } = getFacePlaneAxes(n3);
  const at = (pu: number, pv: number, pn: number): Vec3 => [u.x * pu + v.x * pv + n3.x * pn, u.y * pu + v.y * pv + n3.y * pn, u.z * pu + v.z * pv + n3.z * pn];
  return { u, v, dU: (a: Vec3) => dot3(a, u), dV: (a: Vec3) => dot3(a, v), dN: (a: Vec3) => dot3(a, n3), at };
}

function buildPrismFromVertices(vertices: Vec3[], normal: Vec3, thickness: number): THREE.BufferGeometry | null {
  const N = vertices.length;
  const n = new THREE.Vector3(normal[0], normal[1], normal[2]).normalize();
  const front = vertices.map(toVector3);
  const back = front.map(p => p.clone().addScaledVector(n, -thickness)); // extrude(-th) ile aynı yön
  const arr = new Float32Array(N * 2 * 3);
  [...front, ...back].forEach((p, i) => { arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z; });
  // Kapaklar fan (dış kenarlar tek kullanımlı kalır → kenar-halkası doğru), yanlar quad.
  const idx: number[] = [];
  for (let i = 1; i < N - 1; i++) idx.push(0, i, i + 1);
  for (let i = 1; i < N - 1; i++) idx.push(N, N + i + 1, N + i);    // arka kapak (ters sarım)
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    idx.push(i, j, N + j, i, N + j, N + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  g.setIndex(idx);
  return g;
}

function freshRawBox(freshRawVerts: Vec3[], f: ReturnType<typeof planeFrame>) {
  return { ...uvBox(freshRawVerts.map(p => ({ x: f.dU(p), y: f.dV(p) }))), planeD: f.dN(freshRawVerts[0]) };
}
function remapUV(pu: number, pv: number, oldRaw: RawBBox, nb: RawBBox): { x: number; y: number } {
  if (Math.abs(oldRaw.xSpan - nb.xSpan) < 1 && Math.abs(oldRaw.ySpan - nb.ySpan) < 1) {
    return { x: pu + (nb.xMin + nb.xMax) / 2 - (oldRaw.xMin + oldRaw.xMax) / 2, y: pv + (nb.yMin + nb.yMax) / 2 - (oldRaw.yMin + oldRaw.yMax) / 2 };
  }
  return { x: nb.xMin + ((pu - oldRaw.xMin) / oldRaw.xSpan) * nb.xSpan, y: nb.yMin + ((pv - oldRaw.yMin) / oldRaw.ySpan) * nb.ySpan };
}

// DAMGA TABANI = panelin KENDİ VF bölgesi; kayıtlı rawFaceBBox'tan güncel ham kutuya taşınır (yoksa izdüşer / ham kontur).
function stampBaseVertsFromVf(vf: VirtualFace | undefined, freshRawVerts: Vec3[] | undefined): Vec3[] | undefined {
  if (!vf) return freshRawVerts;
  const region = vf.vertices as Vec3[] | undefined;
  if (!region || region.length < 3) return freshRawVerts;
  if (!freshRawVerts || freshRawVerts.length < 3) return region;
  const f = planeFrame(vfNormal(vf));
  const nb = freshRawBox(freshRawVerts, f);
  const oldRaw = (vf as any).rawFaceBBox as RawBBox | undefined;
  if (!oldRaw) {
    for (const q of region) {
      const pu = f.dU(q), pv = f.dV(q);
      if (pu < nb.xMin - 1 || pu > nb.xMax + 1 || pv < nb.yMin - 1 || pv > nb.yMax + 1) return freshRawVerts;
    }
    return region.map(q => f.at(f.dU(q), f.dV(q), nb.planeD));
  }
  return region.map(q => { const m = remapUV(f.dU(q), f.dV(q), oldRaw, nb); return f.at(m.x, m.y, nb.planeD); });
}

/** Adımın işaretli miktarı: çözülmüş değer; FIXED'da hedef − mevcut açıklık; DYN'de değer. */
// Ref adımı yalnız çözülen değeriyle sayılır: çözülmemiş ref katıyı değiştirmez → damga da 0.
const stepAmount = (step: any, span: number): number => (step.resolvedValue !== undefined && step.resolvedValue !== null ? step.resolvedValue
  : step.refShapeId ? 0 : step.isFixed ? (step.value ?? 0) - span : (step.value ?? 0));

// Extrude'lu damga: VF tabanı adımların işaretli miktarıyla budanır; kalınlık extrude'u [tMin, tMax] aralığını değiştirir.
function trimmedStampGeometryFromVf(vf: VirtualFace, thickness: number, extrudeSteps: any[], targetFaceNormal: THREE.Vector3): THREE.BufferGeometry | null {
  if (!vf.vertices || vf.vertices.length < 3) return null;
  const trimmed: Vec3[] = vf.vertices.map(v => [...v] as Vec3);
  const vfN = vfNormal(vf);
  let tMin = -thickness, tMax = 0;
  for (const step of extrudeSteps) {
    if (!step.faceNormal) continue;
    const eN = new THREE.Vector3(...step.faceNormal).normalize();
    const alignN = eN.dot(vfN);
    if (Math.abs(alignN) > 0.7) {
      const amountN = stepAmount(step, tMax - tMin);
      if (Math.abs(amountN) < 0.01) continue;
      if (alignN > 0) tMax += amountN; else tMin -= amountN;
      if (tMax - tMin < 0.5) tMin = tMax - 0.5;   // dejenere kalınlık koruması
      continue;
    }
    const alignT = eN.dot(targetFaceNormal);
    if (alignT < -0.3) continue;   // hedef yüzden uzaklaşan extrude: yakın kenar yerinde
    const projs = trimmed.map(p => dot3(p, eN));
    const amount = stepAmount(step, Math.max(...projs) - Math.min(...projs));
    if (Math.abs(amount) < 0.01) continue;
    if (alignT > 0.7 && amount > 0) continue;
    const mx = Math.max(...projs);
    if (amount > 0) {
      // Büyüme: adımın yüzündeki köşeler amount kadar dışarı (eskiden min taraf içeri çekiliyordu).
      for (let i = 0; i < trimmed.length; i++) {
        if (projs[i] < mx - 0.01) continue;
        trimmed[i][0] += amount * eN.x; trimmed[i][1] += amount * eN.y; trimmed[i][2] += amount * eN.z;
      }
      continue;
    }
    const threshold = mx + amount;
    for (let i = 0; i < trimmed.length; i++) {
      if (projs[i] > threshold) {
        const delta = threshold - projs[i];
        trimmed[i][0] += delta * eN.x; trimmed[i][1] += delta * eN.y; trimmed[i][2] += delta * eN.z;
      }
    }
  }
  const front: Vec3[] = Math.abs(tMax) < 1e-9 ? trimmed
    : trimmed.map(([x, y, z]) => [x + vfN.x * tMax, y + vfN.y * tMax, z + vfN.z * tMax] as Vec3);
  return buildPrismFromVertices(front, vf.normal, tMax - tMin);
}

// ORANSAL DAMGA: baked mesh henüz eski boyutta → eski VF bölgesi yeni ham kutuya taşınır; değişiklik yoksa null.
function scaledFlatPanelStamp(oldVf: VirtualFace, freshRawVerts: Vec3[], thickness: number): THREE.BufferGeometry | null {
  if (!oldVf.vertices || oldVf.vertices.length < 3 || freshRawVerts.length < 3) return null;
  const oldRaw = (oldVf as any).rawFaceBBox as RawBBox | undefined;
  if (!oldRaw) return null;
  const n3 = vfNormal(oldVf);
  const f = planeFrame(n3);
  const nb = freshRawBox(freshRawVerts, f);
  const nrm: Vec3 = [n3.x, n3.y, n3.z];
  if (Math.abs(oldRaw.xSpan - nb.xSpan) < 1 && Math.abs(oldRaw.ySpan - nb.ySpan) < 1) {
    const dN = nb.planeD - f.dN(oldVf.vertices[0]);
    const dU = (nb.xMin + nb.xMax) / 2 - (oldRaw.xMin + oldRaw.xMax) / 2;
    const dV = (nb.yMin + nb.yMax) / 2 - (oldRaw.yMin + oldRaw.yMax) / 2;
    if (Math.abs(dN) < 0.5 && Math.abs(dU) < 0.5 && Math.abs(dV) < 0.5) return null;
    const d = f.at(dU, dV, dN);
    return buildPrismFromVertices(oldVf.vertices.map(([x, y, z]) => [x + d[0], y + d[1], z + d[2]] as Vec3), nrm, thickness);
  }
  const remapped = oldVf.vertices.map(q => { const m = remapUV(f.dU(q), f.dV(q), oldRaw, nb); return f.at(m.x, m.y, nb.planeD); });
  return buildPrismFromVertices(remapped, nrm, thickness);
}

// Yüz grubu önceliği: descriptor (±5 mm) → aynı düzlemde merkeze en yakın → merkez-kutusu → en yakın; eğik yüzde dot>0.5.
function findMatchingFaceGroup(vf: VirtualFace, faces: FaceData[], faceGroups: CoplanarFaceGroup[], geometry: THREE.BufferGeometry): CoplanarFaceGroup | null {
  const vfN = vfNormal(vf);
  const vfCenter = toVector3(vf.center);
  const groupBox = (g: CoplanarFaceGroup) => {
    const bb = new THREE.Box3();
    g.faceIndices.forEach(fi => { const f = faces[fi]; if (f) f.vertices.forEach(vv => bb.expandByPoint(vv)); });
    return bb;
  };
  const clampDistToGroup = (g: CoplanarFaceGroup) => { const bb = groupBox(g); return vfCenter.clone().clamp(bb.min, bb.max).distanceTo(vfCenter); };
  // Eğri grup (radüslü yüz) düz VF'nin yüzü olamaz: ortalama normali komşu düz yüzle aynı yöne bakabilir.
  const candidateGroups = faceGroups.filter(g => !g.isCurved && vfN.dot(g.normal.clone().normalize()) > 0.95);

  if (candidateGroups.length === 0) {
    let best: CoplanarFaceGroup | null = null, bestD = Infinity, bestDot = 0;
    for (const g of faceGroups) {
      if (g.isCurved) continue;
      const dot = vfN.dot(g.normal.clone().normalize());
      if (dot <= 0.5) continue;
      const d = clampDistToGroup(g);
      if (d < bestD - 1e-6 || (Math.abs(d - bestD) <= 1e-6 && dot > bestDot)) { bestD = d; best = g; bestDot = dot; }
    }
    return best;
  }

  if (vf.faceGroupDescriptor) {
    const matchedFace = findFaceByDescriptor(vf.faceGroupDescriptor, faces, geometry);
    const matchedGroup = matchedFace ? candidateGroups.find(g => g.faceIndices.includes(matchedFace.faceIndex)) : undefined;
    if (matchedGroup && clampDistToGroup(matchedGroup) <= 5) return matchedGroup;
    // Dış yüz dış yüz kalır: tanımlayıcı gövde kutusunun sınırındaysa ve gövde büyüdüyse güncel kutunun aynı sınırı alınır
    // (yoksa panel cebin tabanına sıçrıyordu).
    const d = vf.faceGroupDescriptor;
    if (candidateGroups.length > 1 && d.axisDirection && !d.isCurved) {
      const ax = axisIndexOf(d.axisDirection), nc = d.normalizedCenter[ax];
      const bb = nc < 0.002 || nc > 0.998 ? localBboxOf(geometry) : null;
      if (bb) {
        const lim = (nc > 0.5 ? bb.max : bb.min).getComponent(ax);
        const outer = candidateGroups.filter(g => Math.abs(g.center.getComponent(ax) - lim) < 0.5);
        if (outer.length === 1) return outer[0];
      }
    }
  }
  if (candidateGroups.length === 1) return candidateGroups[0];

  // Aynı düzlemdeki kopuk yüzler: en iyi düzlem-ofsetine ±0.5 mm yakınlar içinden merkeze en yakın.
  const vfPlaneOffset = vfCenter.dot(vfN);
  const planeDiffOf = (g: CoplanarFaceGroup) => Math.abs(g.center.dot(g.normal.clone().normalize()) - vfPlaneOffset);
  let minPlaneDiff = Infinity;
  for (const g of candidateGroups) minPlaneDiff = Math.min(minPlaneDiff, planeDiffOf(g));
  if (minPlaneDiff < 5) {
    let best: CoplanarFaceGroup | null = null, bestD = Infinity;
    for (const g of candidateGroups.filter(g => planeDiffOf(g) <= minPlaneDiff + 0.5)) {
      const d = clampDistToGroup(g);
      if (d < bestD) { bestD = d; best = g; }
    }
    if (best) return best;
  }

  let bestGroup: CoplanarFaceGroup | null = null, bestDist = Infinity;
  for (const g of candidateGroups) {
    if (!groupBox(g).expandByScalar(5).containsPoint(vfCenter)) continue;
    const dist = vfCenter.distanceTo(g.center);
    if (dist < bestDist) { bestDist = dist; bestGroup = g; }
  }
  if (bestGroup) return bestGroup;
  bestDist = Infinity;
  for (const g of candidateGroups) {
    const dist = vfCenter.distanceTo(g.center);
    if (dist < bestDist) { bestDist = dist; bestGroup = g; }
  }
  return bestGroup;
}

/** Panel dönmüş sayılır: rotate adımı (açıdan bağımsız) ya da VF-eğimli levha. */
function isRotatedPanel(p: any): boolean {
  const t = p?.parameters?.transformSteps;
  if (Array.isArray(t) && t.some((st: any) => st?.type === 'rotate')) return true;
  return panelIsTiltedSlab(p);
}
const hasExtrudeTowardFace = (p: any, n: THREE.Vector3) =>
  hasExtrudeSteps(p) && p.parameters.extrudeSteps.some((st: any) => st.faceNormal && new THREE.Vector3(...st.faceNormal).normalize().dot(n) > 0.7);

/** Taze ham kontur: bayat rawFaceBBox fixed telafisine karışmasın. */
const composeFresh = (p: any, vf: VirtualFace) => composeSteps(getUnifiedSteps(p), { ...(vf as any), rawFaceBBox: undefined });
/** Motorun GERÇEKTEN uyguladığı REF taşıma deltası (_refDeltaApplied) — tek kaynak, yeniden çözülmez. */
function refDeltaOf(p: any): THREE.Vector3 | null {
  const rda = p?.parameters?._refDeltaApplied;
  return Array.isArray(rda) && rda.length === 3 ? new THREE.Vector3(rda[0], rda[1], rda[2]) : null;
}
/** Panelin tüm dönüş adımları kendi normali etrafında mı (levha kendi düzleminde döner, eğilmez). Eğik VF'de (adımsız eğim) false. */
function rotatesInPlaneOnly(steps: TransformStep[], vf: VirtualFace): boolean {
  const rots = steps.filter(st => st.type === 'rotate') as RotateTransformStep[];
  if (!rots.length || !vf.normal) return false;
  const n = new THREE.Vector3(...(vf.normal as Vec3)).normalize();
  return rots.every(st => {
    const a = st.axisVec ?? mapAxisToVfLocal(vf, st.axis as AxisLetter);
    return !!a && Math.abs(new THREE.Vector3(...(a as Vec3)).normalize().dot(n)) > 0.9999;
  });
}
/** Panelin taşıma / döndürme adımlarının bileşik RİJİT dönüşümü, panel geometrisinin koordinatında: adımsız levha → şimdiki levha.
 *  Damgalamadaki çözümün aynısı (composeFresh + uygulanan REF deltası). Ölçü çapaları (Dim) noktayı panelin adımsız çerçevesinde tutar
 *  ki panel taşınıp döndürülünce ölçü tıklanan yerde kalsın. Taşıma / döndürme adımı yoksa null. */
export function panelStepMatrix(p: Shape, vfs: VirtualFace[] = useAppStore.getState().virtualFaces): THREE.Matrix4 | null {
  const steps = getUnifiedSteps(p);
  if (!steps.some(s => s.type === 'move' || s.type === 'rotate')) return null;
  const vf = vfOfPanel(p, vfs);
  if (!vf) return null;
  try {
    const m = new THREE.Matrix4(), t = new THREE.Matrix4(), r = new THREE.Matrix4();
    for (const o of composeFresh(p, vf).ops) {
      if (o.kind === 'rotate') {
        r.makeRotationAxis(o.axis.clone().normalize(), (o.deg * Math.PI) / 180);
        t.makeTranslation(o.pivot.x, o.pivot.y, o.pivot.z).multiply(r).multiply(new THREE.Matrix4().makeTranslation(-o.pivot.x, -o.pivot.y, -o.pivot.z));
      } else {
        const d = o.kind === 'translate' ? o.d : refDeltaOf(p) ?? o.fallback;
        t.makeTranslation(d.x, d.y, d.z);
      }
      m.premultiply(t);
    }
    return m;
  } catch { return null; }
}

function recalculateVirtualFacesForShape(shape: Shape, virtualFaces: VirtualFace[], allShapes?: any[], panelGroups?: PanelGroup[]): VirtualFace[] {
  const allShapeFaces = virtualFaces.filter(vf => vf.shapeId === shape.id);
  if (allShapeFaces.length === 0 || !shape.geometry) return virtualFaces;
  // İÇ VF'LER (raf/dikme): yüz eşlemesine girmez, grup çözücüsü yazar (aşağıda).
  const shapeFaces = allShapeFaces.filter(vf => !isInteriorVf(vf));
  const shapesArr = (allShapes || []) as Shape[];
  const interiorMap = panelGroups
    ? recalculateInteriorVfs(shape, allShapeFaces.filter(vf => isInteriorVf(vf) && !isSheetVf(vf)), shapesArr, panelGroups)
    : new Map<string, VirtualFace>();
  const doorVfs = recalculateDoorVfs(shape, allShapeFaces.filter(isDoorVf), shapesArr, useAppStore.getState().doorGroups);
  for (const [id, vf] of doorVfs) interiorMap.set(id, vf);
  const backVfs = recalculateBackVfs(shape, allShapeFaces.filter(isBackVf), shapesArr, useAppStore.getState().backGroups);
  for (const [id, vf] of backVfs) interiorMap.set(id, vf);
  if (shapeFaces.length === 0) return virtualFaces.map(vf => interiorMap.get(vf.id) || vf);

  const { faces, groups: faceGroups } = getFacesAndGroups(shape.geometry);
  const worldToLocal = getShapeMatrix(shape).invert();
  // İç paneller (raf/dikme) de kardeştir: sırada önce geldikleri gövde panelini damgalar (yetki yalnız sıra).
  const childPanels = childPanelsOf(shape.id, shapesArr);
  const vfById = new Map(virtualFaces.map(f => [f.id, f] as const));
  const vfIndexOf = new Map<string, number>();
  virtualFaces.forEach((f, i) => vfIndexOf.set(f.id, i));
  const panelPriority = (p: any) => vfIndexOf.get(p?.parameters?.virtualFaceId) ?? Number.MAX_SAFE_INTEGER;
  const refsCache = new Map<string, ReturnType<typeof stepRefTargets>>();
  const refsOf = (p: any) => { let r = refsCache.get(p.id); if (!r) { r = stepRefTargets(p); refsCache.set(p.id, r); } return r; };

  const matchOf = new Map<string, { group: CoplanarFaceGroup; contour: ReturnType<typeof computeFaceComponentContour> } | null>();
  const freshVfVertices = new Map<string, Vec3[]>();
  const freshStackDepth = new Map<string, number>();
  /** Taze ham kontur köşeleri; kontur yoksa mevcut VF köşeleri. */
  const setFresh = (vf: VirtualFace, corners: THREE.Vector3[] | undefined) => {
    if (corners && corners.length >= 3) freshVfVertices.set(vf.id, corners.map(vec3));
    else if (vf.vertices && vf.vertices.length >= 3) freshVfVertices.set(vf.id, vf.vertices);
  };
  // Eğri yüz VF'leri: güncel mesh'te aynı eğri yüz bulunur, köşe / normal / merkez tazelenir; bölge çözülmez.
  const curvedRegen = new Map<string, VirtualFace>();
  for (const vf of shapeFaces) {
    if (vf.curved) {
      // Çıpa = TIK, gövde kutusuna ORANLI (yerleşirken yazılan `normalizedCenter`): gövde ölçüsü değişince dikmeyle birlikte kayar, bölünmüş
      // yüzde panel dikmenin öbür yanına geçmez. Yüzeyde kalır (en yakın nokta) — üçgen merkezine çekilmez (silindir ağında üçgen yüzü boydan
      // boya geçer; merkezi tıkın yay boyunca yerini taşır ama kanal boyunca yerini taşımaz).
      const bodyBox = localBboxOf(shape.geometry), fr = vf.faceGroupDescriptor?.normalizedCenter;
      const want = bodyBox && fr ? pointFromFracBox(bodyBox, fr) : toVector3(vf.center);
      const hit = matchCurvedFaceGroup(want, vfNormal(vf), faces, faceGroups);
      const gN = hit ? hit.group.normal.clone().normalize() : null;
      // Zincir paneli: kontur zincirin bütün üçgenlerinden (dizi zincir başına saklıdır → kontur önbelleği tutar).
      const ch = hit && vf.chain ? curvedChainAt(shape, vec3(want)) : null;
      const c = hit && gN ? computeFaceComponentContour(faces, ch?.tris ?? hit.group.faceIndices, hit.nearest, gN) : null;
      matchOf.set(vf.id, null);
      setFresh(vf, c?.corners);
      if (hit && gN && c) curvedRegen.set(vf.id, { ...vf, normal: vec3(gN), center: vec3(closestPointOnFaces(faces, hit.group.faceIndices, want) ?? hit.nearest), vertices: c.corners.map(vec3) });
      continue;
    }
    // Üst üste panel — eğimli taban: düzlem tabanın güncel iç büyük yüzü, VF normali tabana doğru.
    if (vf.stackOnPanel && vf.stackBaseVfId) {
      const basePanel = childPanels.find(p => p.parameters?.virtualFaceId === vf.stackBaseVfId);
      // "İç" yüz = boşluğa bakan: merkezden VF normalinin tersine (boşluğa doğru) uzak bir nokta hedef alınır.
      const inner = basePanel ? panelInnerBigFace(basePanel, toVector3(vf.center).addScaledVector(vfNormal(vf), -200)) : null;
      if (inner) {
        const nIn = inner.group.normal.clone().normalize();
        const c = computeFaceComponentContour(inner.faces, inner.group.faceIndices, toVector3(vf.center), nIn);
        matchOf.set(vf.id, c ? { group: { ...inner.group, normal: nIn.clone().multiplyScalar(-1) }, contour: c } : null);
        setFresh(vf, c?.corners);
      } else matchOf.set(vf.id, null);
      continue;
    }
    // ÜST ÜSTE PANEL: yüz eşlemesi merkez yüze geri izdüşürülerek yapılır; kontur ve tohum yüzün stackDepth içindeki düzlemine taşınır.
    const sd0 = vf.stackDepth && vf.stackDepth > 0 ? vf.stackDepth : 0;
    const probe = sd0 ? { ...vf, center: [0, 1, 2].map(i => vf.center[i] + vf.normal[i] * sd0) as Vec3 } : vf;
    const group = findMatchingFaceGroup(probe, faces, faceGroups, shape.geometry);
    const gN = group ? group.normal.clone().normalize() : null;
    let contour = group && gN ? computeFaceComponentContour(faces, group.faceIndices, toVector3(probe.center), gN) : null;
    let sd = sd0;
    // AYAĞIN ÜSTÜ: derinlik = zeminden setin üst yüzüne (set yükselince / alt panele bağlı set değişince panel onunla gider).
    if (vf.stackOnPlinthId && contour && gN) {
      const ps = plinthSetsOf(shape.id).find(x => x.id === vf.stackOnPlinthId);
      if (ps) {
        const pb = plinthBoxOf(ps, shapesArr);
        const faceD = contour.corners[0].dot(gN);                      // yüz düzlemi (alt yüzde −y0)
        const topD = new THREE.Vector3(0, pb.max[1], 0).dot(gN);         // setin üst düzlemi, yüz normali yönünde
        const d = faceD - topD;
        if (d > 0.5 && Math.abs(d - sd0) > 1e-3) { sd = d; freshStackDepth.set(vf.id, d); }
      }
    }
    if (vf.stackOnBack && contour && gN) {
      // ARKALIĞIN ÖNÜ: derinlik arkalık parçası + önüne yığılmış (sırada önce gelen) bitişik katmanlardan her regen'de yeniden okunur.
      const c = toVector3(probe.center);
      const onFace = c.addScaledVector(gN, contour.corners[0].dot(gN) - c.dot(gN));
      const myIdx = vfIndexOf.get(vf.id) ?? Number.MAX_SAFE_INTEGER;
      const layers = childPanels.filter(p => !isBackPanel(p) && !isDoorPanel(p) && !isInteriorPanel(p) && !panelHasRotation(p)
        && p.parameters?.virtualFaceId !== vf.id && panelPriority(p) < myIdx);
      const hit = backStackAt(gN, onFace, childPanels.filter(isBackPanel), layers, virtualFaces);
      if (hit) { sd = hit.depth; if (Math.abs(sd - sd0) > 1e-3) freshStackDepth.set(vf.id, sd); }
    }
    if (contour && gN && sd) {
      const sh = gN.clone().multiplyScalar(-sd);
      const mv = (p: THREE.Vector3) => p.clone().add(sh);
      contour = { ...contour, corners: contour.corners.map(mv), center: mv(contour.center), boundary: contour.boundary.map(e => ({ a: mv(e.a), b: mv(e.b) })) };
    }
    matchOf.set(vf.id, group ? { group, contour } : null);
    setFresh(vf, contour?.corners);
  }
  const stampBaseVertices = new Map<string, Vec3[]>();
  for (const vf of shapeFaces) {
    const base = stampBaseVertsFromVf(vf, freshVfVertices.get(vf.id));
    if (base && base.length >= 3) stampBaseVertices.set(vf.id, base);
  }

  // İŞARETLİ EXTRUDE MİKTARI (damga-trim ile birebir): + uzuyor, − kısalıyor.
  const signedExtrudeAmountOf = (p: any, step: any, eN: THREE.Vector3): number => {
    if (step.resolvedValue !== undefined && step.resolvedValue !== null) return step.resolvedValue;
    if (step.refShapeId) return 0;   // çözülmemiş ref adımı katıyı değiştirmez (stepAmount ile aynı)
    if (!step.isFixed) return step.value ?? 0;
    const vfId = p?.parameters?.virtualFaceId;
    const verts = vfId ? stampBaseVertices.get(vfId) || freshVfVertices.get(vfId) || vfById.get(vfId)?.vertices : undefined;
    if (!verts || verts.length < 3) return 0;
    const r = vRange(verts, eN);
    // KALINLIK YÖNÜ: VF köşeleri normal boyunca 0 açıklık verir; gerçek açıklık kalınlıktır.
    const pvf = vfId ? vfById.get(vfId) : undefined;
    const alongNormal = !!pvf && Math.abs(eN.dot(vfNormal(pvf))) > 0.7;
    return (step.value ?? 0) - (alongNormal ? panelThickness(p) : r.max - r.min);
  };
  const extrudeAdvancesTowardFace = (p: any, n: THREE.Vector3 | null): boolean => {
    if (!n || !hasExtrudeSteps(p)) return false;
    for (const step of p.parameters.extrudeSteps) {
      if (!step.faceNormal) continue;
      const eN = new THREE.Vector3(...step.faceNormal).normalize();
      const align = eN.dot(n);
      if (Math.abs(align) < 0.7) continue;
      // Yalnız uzayan adım (amount > 0) yetki verir; kısalan uç yeni alan kaplamaz.
      const amt = signedExtrudeAmountOf(p, step, eN);
      if (amt > 0.01 && amt * align > 0.01) return true;
    }
    return false;
  };

  // Taşınmış panel sırayı ancak taşıması onu bu yüze DOĞRU itiyorsa devirebilir (Δ·n > 0); paralel taşıma yetki vermez.
  const moveAdvancesTowardFace = (p: any, n: THREE.Vector3 | null): boolean => {
    if (!n || !hasMoveSteps(p)) return false;
    let d = refDeltaOf(p);
    if (!d) { try { d = toVector3(applyTransformSteps([0, 0, 0], [0, 0, 0], getUnifiedSteps(p)).position); } catch { return true; } }
    return d.dot(n) > 0.01;
  };

  // Arkalık çakma kenarı: iç parça çakma kenarındaki gövde panelini sırası ne olursa olsun basar; başka hiçbir durumda damgalamaz.
  /** p, VF sırasında vfId'den ÖNCE mi (basan)? */
  const precedes = (p: any, vfId: string) => { const myIdx = vfIndexOf.get(vfId); return myIdx != null && panelPriority(p) < myIdx; };
  const backNailBox = new Map<string, CavityBox | null>();
  const backNailFor = (p: any, vfId: string): CavityBox | null => {
    const key = `${p.id}|${vfId}`;
    // Sıra: arkalık hedef VF'den önceyse (basan) hedef panel arkalığa kadar yerleşir.
    if (!backNailBox.has(key)) backNailBox.set(key, backNailStampFor(p, vfId, precedes(p, vfId)));
    return backNailBox.get(key) ?? null;
  };
  const stamps = (p: any, vfId: string, myPanel: any, myFaceNormal: THREE.Vector3 | null): boolean => {
    if (p.parameters?.virtualFaceId === vfId) return false;
    // Aynı panelden bölünmüş parça: bölge bütün panel gibi çözülür, payı sonra kırpılır (bkz. applySplitSpans).
    if (splitTwins(vfById.get(p.parameters?.virtualFaceId), vfById.get(vfId))) return false;
    // Eğri yüz paneli bölge damgalamaz: komşu yüz kenarına kadar çözülür, katı düzeyinde kesişir (ayak izi kama boşluk bırakıyordu).
    if (!panelStampsRegions(p, shape, virtualFaces)) return false;
    if (isBackPanel(p)) return !!backNailFor(p, vfId);
    if (isSheetPanel(p)) return false;
    // Raf/dikme yalnız VF sırasıyla basar (istisna yok) — PanelGroupService.groupObstacles da aynı sırayı okur.
    if (isInteriorPanel(p)) return precedes(p, vfId);
    // Extrude datumu bu paneli damgalamaz — ama "yüzeyin şeklini al" açıksa damgalar (bölgenin şekli o izden doğar).
    const myFit = !!vfById.get(vfId)?.fitFaceShape;
    if (myPanel && ((refsOf(myPanel).extrude.has(p.id) && !myFit) || refsOf(p).rotate.has(myPanel.id))) return false;
    const pIsRefBoundToMe = !!myPanel && refsOf(p).move.has(myPanel.id);
    if (myPanel && refsOf(p).extrude.has(myPanel.id) && extrudeAdvancesTowardFace(p, myFaceNormal)) return true;
    // Farklı yüzdeki taşınmış / yüze doğru extrude'lu panel sırayı devirebilir (datum hariç).
    const pVf = vfById.get(p.parameters?.virtualFaceId);
    if (pVf && myFaceNormal && !(Math.abs(myFaceNormal.dot(vfNormal(pVf))) > 0.95)) {
      if ((hasMoveSteps(p) && !pIsRefBoundToMe && moveAdvancesTowardFace(p, myFaceNormal)) || extrudeAdvancesTowardFace(p, myFaceNormal)) return true;
    }
    return precedes(p, vfId);
  };

  // Damga: extrude'lu → budanmış taban + ops; düz → oransal damga ya da mesh; dönmüş → nihai geometri. Extrude'suzda panel başına önbellek.
  const stampCache = new Map<string, any>();
  const stampOf = (p: any, myFaceNormal: THREE.Vector3 | null, vfId?: string): any => {
    // Arkalık damgası = baskı kutusu (parça levhası, çakma kenarda panelin dış yüzünün ötesine uzatılmış), hedef VF'ye göre.
    if (isBackPanel(p) && vfId) {
      const box = backNailFor(p, vfId);
      if (!box) return p;
      const key = `${p.id}|back|${vfId}`;
      if (!stampCache.has(key)) {
        const sz = [0, 1, 2].map(a => Math.max(0.01, box.max[a] - box.min[a]));
        const mid = [0, 1, 2].map(a => (box.min[a] + box.max[a]) / 2);
        stampCache.set(key, { ...p, geometry: new THREE.BoxGeometry(sz[0], sz[1], sz[2]).translate(mid[0], mid[1], mid[2]) });
      }
      return stampCache.get(key);
    }
    const key = hasExtrudeSteps(p) ? `${p.id}|${myFaceNormal ? `${myFaceNormal.x},${myFaceNormal.y},${myFaceNormal.z}` : '-'}` : p.id;
    if (stampCache.has(key)) return stampCache.get(key);
    const r = buildStamp(p, myFaceNormal);
    stampCache.set(key, r);
    return r;
  };
  const buildStamp = (p: any, myFaceNormal: THREE.Vector3 | null): any => {
    // Eğri yüz paneli: damga = gerçek katının mesh'i (VF köşe dörtgeninden prizma kirişi basardı).
    if (isCurvedPanel(p) && !p.parameters?._bendBase && !vfById.get(p.parameters?.virtualFaceId)?.bend) return p;
    // İç panel (düz): damga bu geçişte çözülen grup VF'sinden — store mesh'i bir rebuild geride olabilir.
    if (isInteriorPanel(p) && !isRotatedPanel(p)) {
      const ivf = interiorMap.get(p.parameters?.virtualFaceId) || vfById.get(p.parameters?.virtualFaceId);
      let geo: THREE.BufferGeometry | null = null;
      if (ivf?.vertices && ivf.vertices.length >= 3) {
        // Extrude'lu üye: damga gerçek kalınlık/uzunlukla (100 mm'ye extrude'lu raf gövdede 18 mm görünmesin).
        if (hasExtrudeSteps(p) && myFaceNormal) geo = trimmedStampGeometryFromVf(ivf, panelThickness(p), p.parameters.extrudeSteps, myFaceNormal);
        if (!geo) geo = buildPrismFromVertices(ivf.vertices, ivf.normal, panelThickness(p));
      }
      return geo ? { ...p, geometry: geo } : p;
    }
    const ownVfRaw = vfById.get(p.parameters?.virtualFaceId);
    const ownVfFreshVerts = freshVfVertices.get(p.parameters?.virtualFaceId);
    const ownVf = ownVfRaw && ownVfFreshVerts ? { ...ownVfRaw, vertices: ownVfFreshVerts } : ownVfRaw;
    const ownVfStampVerts = ownVfRaw ? (stampBaseVertices.get(ownVfRaw.id) || ownVfFreshVerts) : undefined;
    const ownVfStamp = ownVfRaw && ownVfStampVerts ? { ...ownVfRaw, vertices: ownVfStampVerts } : ownVfRaw;
    // REF taşıma deltası motorun GERÇEKTEN uyguladığı _refDeltaApplied'dan okunur — tek kaynak.
    const composedFromSteps = (stampGeo?: THREE.BufferGeometry | null): RotOp[] | undefined => {
      if (!ownVf) return undefined;
      try {
        const { ops } = composeFresh(p, ownVf);
        const refDeltaApplied = refDeltaOf(p);
        const rpBox = worldBboxOf(p, stampGeo || undefined);
        return ops.map((o: any) =>
          o.kind === 'rotate' ? { kind: 'rotate', pivot: o.pivot, axis: o.axis, angleRad: (o.deg * Math.PI) / 180 }
            : o.kind === 'refTranslate' ? { kind: 'translate', d: refDeltaApplied || (rpBox ? resolveRefTranslateDelta(o, rpBox) : o.fallback) }
              : { kind: 'translate', d: o.d });
      } catch { return undefined; }
    };

    if (hasExtrudeSteps(p) && ownVfStamp) {
      const th = panelThickness(p);
      if (myFaceNormal && hasExtrudeTowardFace(p, myFaceNormal) && extrudeAdvancesTowardFace(p, myFaceNormal)) {
        const baseGeo = ownVfStamp.vertices?.length >= 3 ? buildPrismFromVertices(ownVfStamp.vertices, ownVfStamp.normal, th) : null;
        if (baseGeo) return { ...p, geometry: baseGeo, __isRotatedPanel: true, __composedOps: composedFromSteps(baseGeo) || [] };
      } else if (myFaceNormal) {
        const trimGeo = trimmedStampGeometryFromVf(ownVfStamp, th, p.parameters.extrudeSteps, myFaceNormal);
        if (trimGeo) return { ...p, geometry: trimGeo, __isRotatedPanel: true, __composedOps: composedFromSteps(trimGeo) || [] };
      }
    }
    if (!isRotatedPanel(p)) {
      if (ownVfRaw && ownVfFreshVerts) {
        const scaled = scaledFlatPanelStamp(ownVfRaw, ownVfFreshVerts, panelThickness(p));
        if (scaled) {
          // Taşınmış düz panel: damga çözülmüş ÖTELEME kadar kaydırılır (dönmüş yola sokulmaz).
          if (hasMoveSteps(p)) {
            const ops = composedFromSteps(scaled);
            if (Array.isArray(ops) && ops.length > 0) {
              const d = new THREE.Vector3();
              for (const op of ops) if (op?.kind === 'translate' && op.d) d.add(op.d);
              if (d.lengthSq() > 1e-12) scaled.translate(d.x, d.y, d.z);
            }
          }
          return { ...p, geometry: scaled };
        }
      }
      return flatStampPanel(p);
    }
    // Dönmüş panel: store geometrisi ZATEN dönmüş/sığdırılmış → ops'suz gerçek geometri.
    return { ...p, __isRotatedPanel: true, __rotatedRealGeom: true, __composedOps: [] };
  };

  // Hedefin kendi ötelemesi: damgalar hedefin ötelemesinin tersi kadar kaydırılır → bölge panelin gerçek konumunda çözülür.
  const ownShiftOf = (p: any, vf: VirtualFace | undefined): THREE.Vector3 | null => {
    if (!p || !vf || !hasMoveSteps(p) || isRotatedPanel(p)) return null;
    try {
      const { ops } = composeFresh(p, vf);
      const rd = refDeltaOf(p);
      const d = new THREE.Vector3();
      for (const o of ops as any[]) {
        if (o.kind === 'translate' && o.d) d.add(o.d);
        else if (o.kind === 'refTranslate') { const x = rd ?? o.fallback; if (x) d.add(x); }
      }
      return d.lengthSq() > 1e-6 ? d : null;
    } catch { return null; }
  };
  // Kaydırılmış damga yüz düzlemini gövdesiyle keser → __pierceObstacle (gerçek engel). Ops'lu damgada pivotlar da kayar.
  const shiftStamp = (s: any, d: THREE.Vector3): any => {
    if (!s || typeof s !== 'object' || !s.geometry) return s;
    const base = footprintGeometry(s) ?? s.geometry;
    const ops = Array.isArray(s.__composedOps)
      ? s.__composedOps.map((o: any) => (o && o.kind === 'rotate' && o.pivot ? { ...o, pivot: o.pivot.clone().add(d) } : o)) : undefined;
    return {
      ...s, geometry: base.clone().translate(d.x, d.y, d.z), ungroovedGeometry: undefined, __pierceObstacle: true,
      ...(ops ? { __composedOps: ops } : {}),
    };
  };
  /** Ayak damgaları: her ayak ayrı kutu (set hacmi değil) — değmeyen panel tam yerleşir, değen yalnız o ayak kadar çentiklenir. */
  const plinthStampCache = new Map<string, any[]>();
  // Ayak kutusunun üstü set üstünden biraz aşağı (> 3 mm değme toleransı): set önce gelince üstüne oturan alt panel çentiklenmez.
  const PLINTH_STAMP_TOP_CLEAR = 4;
  const plinthStampsOf = (ps: { id: string; vfId: string }, body: Shape): any[] => {
    const hit = plinthStampCache.get(ps.id); if (hit) return hit;
    const full = plinthSetsOf(body.id).find(x => x.id === ps.id); if (!full) return [];
    const list = plinthLegBoxes(full, shapesArr, virtualFaces).map((b0, i) => {
      const b = { min: b0.min, max: [b0.max[0], Math.max(b0.min[1] + 0.01, b0.max[1] - PLINTH_STAMP_TOP_CLEAR), b0.max[2]] as Vec3 };
      const sz = [0, 1, 2].map(a => Math.max(0.01, b.max[a] - b.min[a]));
      const mid = [0, 1, 2].map(a => (b.min[a] + b.max[a]) / 2);
      return {
        id: `plinth-stamp-${ps.id}-${i}`, type: 'panel', position: body.position, rotation: body.rotation, scale: body.scale,
        geometry: new THREE.BoxGeometry(sz[0], sz[1], sz[2]).translate(mid[0], mid[1], mid[2]),
        parameters: { parentShapeId: body.id, virtualFaceId: ps.vfId, panelThickness: sz[1] }, __pierceObstacle: true,
      };
    });
    plinthStampCache.set(ps.id, list);
    return list;
  };
  const stampingPanelsFor = (vfId: string): any[] => {
    const myPanel = childPanels.find(p => p.parameters?.virtualFaceId === vfId);
    const myVf = vfById.get(vfId);
    const myFaceNormal = myVf ? vfNormal(myVf) : null;
    // Üst üste panelde düzlemin gerisindeki paneller (taban + yığın) kardeş değildir; düzlemi aşanlar kalır.
    const sd = myVf && myFaceNormal && ((myVf.stackDepth && myVf.stackDepth > 0) || myVf.stackOnPanel) ? 1 : 0;
    // Düz yığında düzlem bu geçişin konturundan (derinlik yeni okunmuş olabilir); eğimli tabanda VF merkezinden.
    const fresh = sd && !myVf!.stackOnPanel ? matchOf.get(vfId)?.contour?.corners[0] : undefined;
    const planeIn = sd && myFaceNormal ? (fresh ?? new THREE.Vector3(...myVf!.center)).dot(myFaceNormal.clone().multiplyScalar(-1)) : 0;
    const behind = (p: any) => !!sd && !!myFaceNormal && panelBehindStackPlane(p, myFaceNormal, planeIn);
    // Uç kuralıyla (quickEdges +) bu yüzün düzlemini AŞAN parça (üstten taşan yan, önden taşan üst panel) yüzü yalnız deler, yüzde köşesi
    // kalmaz → gerçek engel olarak işaretlenir (yoksa ince kesit sayılıp bölgeden düşmez, sonraki parça onun içine çözülür).
    const outPastMyFace = (p: Shape): boolean => !!myFaceNormal && !!vfById.get(p.parameters?.virtualFaceId)?.quickEdges
      ?.some(e => e.amount > 0.01 && new THREE.Vector3(...e.dir).normalize().dot(myFaceNormal) > 0.7);
    // HIZLI GÖVDE YANI ↔ bantlı parça (baza, dikey kayıt): kenarın yalnız bir kısmını tutar → yan boydan boya kesilmez, izi kadar çentiklenir.
    const sideTarget = quickSideKey(myVf?.quickBody);
    const notchesMe = (p: Shape): boolean => { const pv = vfById.get(p.parameters?.virtualFaceId); return sideTarget && !!pv?.quickBand && !quickSideKey(pv.quickBody); };
    let list = childPanels.filter(p => !behind(p) && stamps(p, vfId, myPanel, myFaceNormal)).map(p => {
      const s = stampOf(p, myFaceNormal, vfId);
      if (!s || typeof s !== 'object') return s;
      return notchesMe(p) ? { ...s, __notch: true } : outPastMyFace(p) ? { ...s, __pierceObstacle: true } : s;
    });
    // Baza setleri: sırada önce gelen set kutusuyla damgalar; sonra gelen set panelin arasında kalır. Gerideki set `behind` ile elenir.
    const myIdx = vfIndexOf.get(vfId) ?? Number.MAX_SAFE_INTEGER;
    for (const ps of plinthSetsOf(shape.id)) {
      const pi = vfIndexOf.get(ps.vfId);
      if (pi == null || pi >= myIdx || myVf?.stackOnPlinthId === ps.id) continue;
      for (const st of plinthStampsOf(ps, shape)) if (!behind(st)) list.push(st);
    }
    // Üst üste panel düzlemi gövdenin içindedir: o düzlemi DELEN levhalar (üst/alt/arkalık) gerçek engel sayılır.
    if (sd) list = list.map(s => (s && typeof s === 'object' ? { ...s, __pierceObstacle: true } : s));
    const own = ownShiftOf(myPanel, myVf);
    return own ? list.map(s => shiftStamp(s, own.clone().negate())) : list;
  };

  // KAYIT UZATMASI hedefe (gövde yüzü) her regen'de yeniden ölçülür (RailExtTarget; gövde ölçüsü değişince kayıt hedefe değer).
  const land = (from: THREE.Vector3, dir: THREE.Vector3, to: RailExtTarget) => railLandingOnBody(faces, faceGroups, from, dir, to);
  const updatedMap = new Map<string, VirtualFace>();
  for (const vf of shapeFaces) {
    const m = matchOf.get(vf.id);
    const regen = m && m.contour ? regenerateParentFaceShapeVF(vf, shape.id, m.group, m.contour, worldToLocal, stampingPanelsFor(vf.id), land) : null;
    const sdNew = regen ? freshStackDepth.get(vf.id) : undefined;
    updatedMap.set(vf.id, regen ? (sdNew !== undefined ? { ...regen, stackDepth: sdNew } : regen) : curvedRegen.get(vf.id) ?? vf);
  }
  return virtualFaces.map(vf => updatedMap.get(vf.id) || interiorMap.get(vf.id) || vf);
}

/** Hızlı gövde YAN paneli mi (sol / sağ; L gövdede "left#1" …). */
const quickSideKey = (k: string | undefined | null): boolean => !!k && /^(left|right)(#\d+)?$/.test(k);

// VF = yüz konturu ∩ serbest bölge; seed MUTLAK (güncel düzleme izdüşer); sideRelations STORED-WINS → panel ilk tarafında kalır.
function regenerateParentFaceShapeVF(
  vf: VirtualFace, shapeId: string, matchedGroup: CoplanarFaceGroup,
  contour: NonNullable<ReturnType<typeof computeFaceComponentContour>>,
  worldToLocal: THREE.Matrix4, siblingPanels: any[],
  land?: (from: THREE.Vector3, dir: THREE.Vector3, to: RailExtTarget) => number | null,
): VirtualFace {
  const localNormal = matchedGroup.normal.clone().normalize();
  // Bölünmüş panelin parçası: bütün parçalar aynı tohumdan aynı (bölünmemiş) bölgeyi çözer.
  const seed = toVector3(vf.split?.seed ?? vf.center);
  const { u, v } = getFacePlaneAxes(localNormal);
  const planeN = contour.corners[0].dot(localNormal);
  const uvOf = (p3: THREE.Vector3) => toUV(p3, u, v);
  const to3D = (q: { x: number; y: number }) => fromPlaneUV(u, v, localNormal, q.x, q.y, planeN);
  const newB = uvBox(contour.corners.map(uvOf));
  const cUV = uvOf(seed);
  const newCenter = to3D({ x: Math.max(newB.xMin, Math.min(newB.xMax, cUV.x)), y: Math.max(newB.yMin, Math.min(newB.yMax, cUV.y)) });

  const storedRel = (vf as any).sideRelations as Record<string, number> | undefined;
  const prevVerts = vf.split && vf.splitRegen && vf.splitRegen.whole.length >= 3 ? vf.splitRegen.whole : vf.vertices;
  const prevRegion = prevVerts && prevVerts.length >= 3 ? prevVerts.map(([x, y, z]) => new THREE.Vector3(x, y, z)) : undefined;
  // Kayıt şeridi bölgenin TAM şeklinden kırpılır (L konturda yanlar / önceki kayıtlar kesin düşsün).
  const region = computeFreeRegionLocal(contour.corners, localNormal, seed, siblingPanels, worldToLocal, shapeId, prevRegion, storedRel, !!vf.fitFaceShape || !!vf.railStrip);

  let cornersOut = region && region.polygon.length >= 3 ? region.polygon.map(to3D) : contour.corners;
  let centerOut = newCenter;
  if (vf.railStrip) {
    // Kayıt şeridi: serbest bölge bağlı kenardan şeride kırpılır (boşsa kontur şeridi); merkez şeridin ağırlık merkezine alınır.
    const base = region && region.polygon.length >= 3 ? region.polygon : contour.corners.map(uvOf);
    const resolve = land ? (e: RailExt, fromUV: { x: number; y: number }) => (e.to ? land(to3D(fromUV), new THREE.Vector3(...e.dir), e.to) : null) : undefined;
    const clip = clipRegionToRailStrip(base, contour.corners.map(uvOf), vf.railStrip, u, v, cUV, resolve)
      ?? clipRegionToRailStrip(contour.corners.map(uvOf), contour.corners.map(uvOf), vf.railStrip, u, v, cUV, resolve);
    if (clip) { cornersOut = clip.polygon.map(to3D); centerOut = to3D(clip.center); }
  }
  // DİKEY KAYIT UÇ AYARI: iç köşede hedefe kadar uzar (yüzün dışına, gövdenin içinde), dış köşede komşunun gerisinde kalır.
  if (vf.railExt?.length) cornersOut = applyRailExt(cornersOut, contour.corners, localNormal, vf.railExt, land);
  // HIZLI GÖVDE DOĞAL KURALLARI (adım yerine): bant (ayak payı / baza ve dikey kayıt yüksekliği) ve uç ayarları çözülen bölgeye uygulanır.
  if (vf.quickBand) { cornersOut = applyQuickBand(cornersOut, contour.corners, vf.quickBand); centerOut = seedIntoBand(centerOut, cornersOut, vf.quickBand); }
  if (vf.regionClip) cornersOut = applyRegionClip(cornersOut, vf.regionClip);   // kertik paneli: kendi kertiğinin yüzü
  if (vf.quickEdges?.length) cornersOut = applyQuickEdges(cornersOut, vf.quickEdges);
  // SONRADAN BÖLÜNMÜŞ PANEL: bölünmemiş bölge parçanın payına kırpılır; merkez parçanın içine alınır.
  let splitRegen: VirtualFace['splitRegen'];
  if (vf.split) {
    const sp = applySplitSpans(cornersOut, vf.split, [[newB.xMin, newB.yMin], [newB.xMax, newB.yMin], [newB.xMax, newB.yMax], [newB.xMin, newB.yMax]].map(([x, y]) => to3D({ x, y })));
    splitRegen = { whole: cornersOut.map(vec3), lines: sp.lines, ranges: sp.ranges };
    cornersOut = sp.verts;
    centerOut = cornersOut.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / cornersOut.length);
  }

  // `splitRegen` anahtarı yalnız bölünmüş (ya da az önce birleştirilmiş) panelde yazılır — öteki VF'ler eskisiyle birebir aynı kalır.
  const out: any = { ...vf, normal: vec3(localNormal), vertices: cornersOut.map(vec3), center: vec3(centerOut), ...(splitRegen || vf.splitRegen ? { splitRegen } : {}) };
  out.rawFaceBBox = { ...newB };
  out.sideRelations = { ...(region?.sideRelations || {}), ...(storedRel || {}) };
  if (region?.anchor) out.regionAnchor = vec3(to3D(region.anchor));
  return out;
}
