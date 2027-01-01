import * as THREE from 'three';
import React, { useMemo, useRef, useEffect, useState, useCallback, useLayoutEffect } from 'react';
import { Line } from '@react-three/drei/core/Line';
import { TransformControls } from '@react-three/drei/core/TransformControls';
import { PerspectiveCamera } from '@react-three/drei/core/PerspectiveCamera';
import { OrthographicCamera } from '@react-three/drei/core/OrthographicCamera';
import { Html } from '@react-three/drei/web/Html';
import { OrbitControls } from '@react-three/drei/core/OrbitControls';
import { GizmoHelper } from '@react-three/drei/core/GizmoHelper';
import { useThree, useFrame, Canvas, type ThreeElements, type ThreeEvent } from '@react-three/fiber';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RefreshCw, MoveVertical, Move, PenLine, Trash2, ArrowLeftRight, Aperture, Eye, Box } from 'lucide-react';
import {
  type BackPick, type DoorGroup, type EngineBusy, camNav, engineLoad, entryGate, frameStats, slowDevice, sceneSwap, onSceneRest, onEngineIdle, sceneRestCheck, useAppStore, shapeById, useStoreFields, ViewMode, type VirtualFace, childPanelsOf, vfOfPanel, type CavityPick,
  type XformDelta, applyXformDelta, hostedDrawerShapeIds, rigidXformMap, Tool, type Shape, CameraType, type SceneToolStatus, type GuideKey, type PanelGroup, type DrawerRail, type RailSize,
  sidebarNavBack, useLeftInset, leftInsetNow, leftVisualInset, RT_EDGE, leaveFocus, moduleIds, focusBlurred, focusSoloed, rnd, useChrome, SIDE_TAB_W,
} from './store';
import {
  type DoorMemberRect, doorMembersOf, doorPlaneAxes, isDoorPanel, splitDoorAtPanel, collectDoorCuts, DOOR_THICKNESS, confirmDoorPick, doorSlabPolygon,
  doorCurveCandidatesAt, doorCurvePreview, doorCurvePoint, doorRunOf, type CurvedChain, curvedChainAt,
  DOOR_GAP, pickRectFor, rayDoorEntry, doorCandidatesAt,
} from './DoorService';
import {
  localBboxOf, type Vec3, edgePointsOf, planeCornerShift, planeNeighbourNormal, planeSpanOf, type FaceData, type CoplanarFaceGroup, createFaceHighlightGeometry,
  flatGroupOfFace, getShapeMatrix, REF_COLORS, confirmRefFaceExtrude, getFacesAndGroups, computeFaceComponentContour, panelInnerBigFace, panelBehindStackPlane,
  computeFreeRegionLocal, freeRegionOutline, genId, createFaceDescriptor, getFacePlaneAxes, earClipTriangulate, pointInTriangle3D, findPanelCoveringPoint,
  groupIndexOfFace, panelHasRotation, matchCurvedFaceGroup, isFlatNormal, pointInPoly, curvedFacePart, closestPointOnFaces, slabFrameOf, type SlabFrame, panelThickness, type AxisLetter, type AxisDir,
  axisDirToVec, uniqueMeshPoints, confirmPanelMoveRef, confirmPanelRotateRef, axisIndexOf, round1,
  swingPoints, footprintGeometry, outlineGeometry, isPostSketchFace, dominantAxisLabel, executeFaceExtrude, mapAxisToVfLocal, angleToTouchPlane, executePanelMove,
  executePanelMoveFixed, executePanelRotate, FACE_ROLE_COLOR, faceRoleText,
  matchReferenceFace, groupTriangles, lineToTriangles, vmid, easeInOutCubic, listen, pressOwned, pressRelease,
} from './Geometry';
import { connectorPartInstances, type ConnPartInstance, paintPanelBands, panelBandKey, panelBanding, placementTypeFor, namedFreeRole, panelTypeChoice, edgeKeyRole } from './ConnectorService';
import {
  type PlinthPick, type PlinthSet, type PlinthLegFrame, confirmPlinthPick, plinthBoxOf, plinthBoxesOf, plinthCandidates, plinthLegFrames, plinthPickBox,
  plinthRowKey, plinthSetsOf, isPlinthRow, finishPlinthEdit, plinthRegionOf, prismGeometry, bodyFrontAxis, bodyFaces, bodyRoleFaces, bodyFacesByRole,
  plinthLegsOf, applyPlinthFace,
} from './PlinthService';
import { CABINET_LAYERS, LAYER_DEFAULT_COLOR, type LegAssemblyPart, type LegTone, accessoryGeometryNow, legAssembly, legKindOf, legRepParts, onAccessoryGeometry } from './AccessoryService';
import {
  boxCenter, executeCavityExtrudeAt, executeCavityExtrudeToReference, groupBoundsPanelPredicate, isInteriorPanel, repickObstacles, collectObstacles,
  gridForObstacles, boxesSurface, rayCavityCandidates, GROUP_PANEL_THICKNESS, confirmVolumePick, makeInsideMeshTest,
} from './PanelGroupService';
import {
  vfBackBound, isBackPanel, splitBackAtPanel, backPreviewStamp, slopedBackTool, backPickObstacle, collectBackCuts, BACK_THICKNESS, confirmBackPick, backSlabPolygon,
  BACK_GAP, backPickRect, rayBackEntry, backCandidatesAt, backStackAt,
} from './BackService';
import { bendRefPoints, flatStampPanel, panelStampsRegions, panelStepRotation } from './PanelEngine';
import {
  drawerActiveVf, drawerConfigOf, drawerCornersFor, drawerDoorStandIn, swapDrawerCorner, type DrawerCornerMark, drawerSlotBoxes, drawerSlotLabel, drawerSlotOn, drawerSlotVf, drawerSlotVfs, drawerSlotsOf, selectedDrawerSlot, setDrawerSlotOn, selectDrawerSlot,
  toggleDrawerTool, type DrawerFrontInfo, type DrawerSolve, drawerFrontKey, fitFrontsOf, drawerUnitHost, railProfileNow, solveDrawerFit, solveDrawerUnit, RAIL_SHEET,
  unitStandInDoorVfs, drawerDisplay, useDrawerFreeze,
} from './DrawerService';
import { HANGER_MAT, bodyHangers, hangerModel } from './HangerService';
import { type HingeTone, bodyHandles, bodyHinges, bodyLifts, handleMatrix, handleModelMatrix, handleRepMesh, hingeCtxOf, hingeMatrix, hingeMesh, liftInputOf, liftMesh, liftModel, liftModelFrame, liftModelsVersion, onLiftModels } from './HingeService';
import { ErrorBoundary, FrameDriver, MONO_FONT, UI_FONT, selMarks, useAutoDispose, useLiveFrames, useSelMark } from './Ui';
import { DimLayer, DraftLayer, setSketchAround, sketchScene } from './DraftView';
import { SpaceLayer } from './Space';
import { FORM_LINE, useForms, usePanelFormGeometry } from './DoorForms';
import { RenderLayer, RenderBadge } from './RenderMode';
import { setAccOpen, setCatOpen, setSpaceOpen, useDraft } from './Draft';
import { OWN_OBC, ensurePanelUV, matMaps, matTexture, panelRtMat, reliefOf, setRawEdge, useMatChain, useMats, usePanelChain, usePanelLayer } from './MaterialService';
import { MaterialPaintLayer } from './Materials';
import { HandlePaintLayer } from './Hinges';
import { bodyItemsOf, isItemBody, itemParts, solveItem, useItems } from './ItemService';
import { CatalogSceneLayer } from './Catalog';
import { frontYaw } from './CatalogService';

// ═════════════════════════════════════════════════ 1. SAHNE NESNELERİ ═════════════════════════════════════════════════
/* Sahne nesneleri — şekil başına çizilenler: PanelDrawing, FaceOverlays (yüz / VF / hacim / kapak seçimi), ShapeWithTransform.
   Seçili panel taranmaz: dolgu çelik-mavi tona karışır, kenar koyu petrol. Her kapakta şemadaki açılış işareti. */

const PANEL_COLORS = {
  selected: { shapeEdge: '#e8590c' },
  edge: { default: '#5b6470' },
} as const;

/** SEÇİM = KONTUR, BOYAMA YOK (Goker, 25 Ara 2026: "dış hatlarına kalın bir kontur atarak göster … turuncuya boyanınca üzerindeki bantların detayı, panel
 *  rengi görünmüyor; aynısını panel seçiminde yapalım"): seçili modülün / panelin ekrandaki DIŞ hattı kalın, malzemeye zıt renkte çizilir (SELECT_LINE · contrastHue; MainPass ›
 *  drawSelMask + SelOutline), rengi, deseni ve bandı olduğu gibi kalır. Tel kafeste yüzey yoktur → seçim eskisi gibi turuncu kenarlarla.
 *  `through`: listede / resimde üzerine gelinen aday öndekilerin arkasından görünür (dolgu + kenar, derinlik testsiz). */
// KOYU MALZEME (Goker, 25 Ara 2026: "daha koyu materiallerde çizgisel seçim belli olmuyor"): turuncunun iki yanında beyaz şerit (`rim`; dışta komşudan,
// içte parçanın kendi yüzünden ayırır). Açık zeminde beyaz kaybolur, yalnız turuncu kalır.
// İNCE AMA BELİRGİN (Goker, 25 Ara 2026 akşam: "çizgiler çok rahatsız edici şekilde kalın olmuş … ince görünsün ama belirgin olsun"): 5 / 4,5 / 2 idi.
const SELECT_LINE = { /** kalınlık (CSS px) */ module: 2, panel: 2, rim: 1 } as const;
const PANEL_SELECT = {
  tint: '#dd6420', edge: '#b4460f', edgeExtra: 0.8, through: { hoverFill: 0.2, line: '#ea580c', width: 2.2 },
} as const;
/** SEÇİLİ MODÜL: tel kafesteki kenar rengi ve kalın çerçevesi. */
const MODULE_SELECT = { edge: '#b4460f', outline: '#ea580c', width: 1.8 } as const;
/** ARKADAKİ SEÇİLİ PANEL (dolu görünüm): önündekilerin üstünden kendi rengi, deseni ve bandıyla görünür; `veil` kadarı öndekilerden kalır (arkada
 *  olduğu anlaşılır). Üç geçiş, hepsi donuk listede (`transparent` değil, özel karışım; tuvalin alfası 1 kalmalı, yoksa sayfanın beyazı sızar): silüetin derinliğini en uzağa at → panelin kendi derinliği → panelin kendisi. Ek doku yok.
 *  Modülün donanımı (kulp, menteşe …) bunlardan SONRA çizilir (`hw`): panelin önünde duran kulp örtülmez. */
const SEE = { layer: 29, veil: 0.2, far: 2, depth: 2.1, face: 2.2, edge: 2.3, hw: 2.4 } as const;
const SEE_UD = { ...RT_EDGE, pickThrough: true, see: true } as const;
const depthFar = (gl: THREE.WebGLRenderer) => { gl.getContext().depthRange(1, 1); };
const depthBack = (gl: THREE.WebGLRenderer) => { gl.getContext().depthRange(0, 1); };
const seeLayer = (o: THREE.Object3D | null) => { o?.layers.set(SEE.layer); };
/** Seçili düğümün işareti (şekil grubunda; MainPass okur). */
const SEL_UD = { module: { sel: 'module' }, panel: { sel: 'panel' }, none: {} } as const;
/** Panel kipinde imlecin altındaki (henüz seçilmemiş) panel: seçim renginin çok açığı. */
const PANEL_HOVER = { mix: 0.2, edge: '#ea580c' } as const;
const DOOR_SWING = {
  idle: '#9a9389', idleWidth: 0.75,
  active: '#b4460f', activeWidth: 1.0,
} as const;
const SELECT_TINT = new THREE.Color(PANEL_SELECT.tint);
const tintedPanelColor = (base: string | undefined, mix: number) => `#${new THREE.Color(base || '#ffffff').lerp(SELECT_TINT, mix).getHexString()}`;

/** Tek seçim paleti (petrol mavisi); extrude* yalnız yüz-extrude için. Hacimler düşük opaklıkta. REF_COLORS (sarı) ayrı rol. */
const SEL_COLORS = {
  hover: 0xa9c6d8, active: 0x3a7ca5, muted: 0xb8b2aa, edge: '#24577a',
  faceHoverOpacity: 0.4, faceActiveOpacity: 0.5,
  volumeHoverOpacity: 0.12, volumeActiveOpacity: 0.16,
  edgeWidth: 1.3,
  volumeEdge: '#dc2626',
  extrudeHover: 0x3a7ca5, extrudeHoverOpacity: 0.4,
  extrudeActive: 0x1f5578, extrudeActiveOpacity: 0.72,
  extrudeEdge: '#0f3550', extrudeEdgeWidth: 2.2,
} as const;

const DOOR_COLORS = { boundEdge: '#d97706', boundEmissive: '#6b4a10' } as const;

/** Yüz-extrude'da hedef dışı paneller: X-ray opaklığı; kenarlar derinlik testli — arkadakiler öndekini delmez. */
const XRAY_PANEL_OPACITY = 0.35;
/** X-ray kipinde panel dolgusu: KATMAN rengiyle koyu perde (Goker, 22 Ara 2026: "dolaplar daha koyu xray olsun, panellerin rengi katmanına göre
 *  ayrı olsun"). Üst üste binen yüzler (bir bakışta 6–8 yüz) koyulaşır ama donanım (menteşe, ray) arkada seçilir kalır. Duvarlar X-ray olmaz. */
const XRAY_MODE_PANEL_OPACITY = 0.27;
/** Katmanın X-ray tonu. Body / Door'un hazır renkleri birbirine çok yakın iki kahverengi → saydamken ayrılmazlar: hazır renkte duran katman
 *  buradaki koyu tonu alır; katman yöneticisinde rengi DEĞİŞTİRİLMİŞ katman kendi renginin koyusunu. */
const XRAY_LAYER: Record<string, string> = { body: '#3b5673', door: '#b3491d', glass: '#127a8a' };
const _xt = new Map<string, { fill: string; edge: string }>();
function xrayTone(name: string, color: string): { fill: string; edge: string } {
  const key = `${name}|${color}`, hit = _xt.get(key);
  if (hit) return hit;
  const n = name.trim().toLowerCase(), stock = CABINET_LAYERS.find(l => l.k === n), own = !XRAY_LAYER[n] || (!!stock && stock.color.toLowerCase() !== color.toLowerCase());
  const c = new THREE.Color(own ? color || '#64748b' : XRAY_LAYER[n]), h = { h: 0, s: 0, l: 0 };
  if (own) { c.getHSL(h, THREE.SRGBColorSpace); c.setHSL(h.h, Math.min(1, h.s < 0.06 ? h.s : Math.max(0.42, h.s)), Math.min(0.42, h.l), THREE.SRGBColorSpace); }
  const e = c.clone(); e.getHSL(h, THREE.SRGBColorSpace); e.setHSL(h.h, h.s, h.l * 0.62, THREE.SRGBColorSpace);
  const out = { fill: `#${c.getHexString()}`, edge: `#${e.getHexString()}` };
  _xt.set(key, out);
  return out;
}
const EXTRUDE_XRAY_EDGE = '#6b7280';

/* Kapak açılış işareti (3B) — şemadaki DIN/AWI sözleşmesinin aynısı (aynalama ve double / fold kanatları dahil). */
type Pt2 = { x: number; y: number };
const SWING_LIFT = 0.8;   // ön yüzden dışa pay (mm): z-fighting olmasın, kenar çizgisinin altında kalsın

/** Üyenin menteşe yönü kapak düzleminin (u,v) uzayında birim vektör; menteşesiz tiplerde (drawer/fixed) null. */
function doorHingeUV(group: Pick<DoorGroup, 'axis' | 'side'>, m: Pick<DoorMemberRect, 'type' | 'leaf'>): Pt2 | null {
  const mirrorU = (group.axis === 2 && group.side < 0) || (group.axis === 0 && group.side > 0);
  const mirrorV = group.axis === 1 && group.side > 0;
  const L: Pt2 = { x: mirrorU ? 1 : -1, y: 0 }, R: Pt2 = { x: -L.x, y: 0 };
  const T: Pt2 = { x: 0, y: mirrorV ? -1 : 1 }, B: Pt2 = { x: 0, y: -T.y };
  switch (m.type) {
    case 'left': return L;
    case 'right': return R;
    case 'up': return T;
    case 'down': return B;
    case 'double': return { x: m.leaf === 0 ? -1 : 1, y: 0 };   // kanatlar DIŞ kenarlarından menteşeli (aynalı görünüşte de)
    case 'fold': return T;
    default: return null;
  }
}


/** Kapağın ön yüzüne açılış işareti; VF çokgeni panel geometrisinin ön yüzüne oturtulur (taşıma adımında da mesh'le kalır). */
const DoorSwingMark: React.FC<{ geometry: THREE.BufferGeometry; vfId: string; active: boolean; mono?: string }> = React.memo(({ geometry, vfId, active, mono }) => {
  const vf = useAppStore(s => s.virtualFaces.find(f => f.id === vfId));
  const group = useAppStore(s => (vf?.doorGroupId ? s.doorGroups.find(g => g.id === vf.doorGroupId) : undefined));
  const mark = useMemo(() => {
    if (!vf?.vertices || vf.vertices.length < 3 || !group) return null;
    const idx = vf.doorIndex ?? group.memberVfIds.indexOf(vf.id);
    let m: DoorMemberRect | undefined;
    try { m = doorMembersOf(group)[idx]; } catch { return null; }
    const hinge = m ? doorHingeUV(group, m) : null;
    if (!hinge) return null;
    if (group.curve) {
      // Eğri yüzü izleyen kapak: işaret açınımda kurulur, çizgileri yüzeye sarılır.
      const parent = shapeById(group.shapeId), run = parent ? doorRunOf(parent, group.curve) : null;
      if (!run || !m) return null;
      const span = Math.min(m.u1 - m.u0, m.v1 - m.v0);
      if (span < 30) return null;
      const tri = swingPoints([{ x: m.u0, y: m.v0 }, { x: m.u1, y: m.v0 }, { x: m.u1, y: m.v1 }, { x: m.u0, y: m.v1 }], hinge, THREE.MathUtils.clamp(span * 0.07, 12, 45), 1e-3);
      if (!tri) return null;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i + 1 < tri.length; i++) for (let k = i ? 1 : 0; k <= 24; k++) {
        const q = { x: tri[i].x + (tri[i + 1].x - tri[i].x) * k / 24, y: tri[i].y + (tri[i + 1].y - tri[i].y) * k / 24 };
        pts.push(new THREE.Vector3(...doorCurvePoint(run, group, q.x, q.y, SWING_LIFT)));
      }
      return { pts, dash: THREE.MathUtils.clamp(span * 0.025, 6, 18) };
    }
    const bb = localBboxOf(geometry);
    if (!bb) return null;
    const { u, v } = doorPlaneAxes(group.axis);
    const poly = vf.vertices.map(p => ({ x: p[u], y: p[v] }));
    const xs = poly.map(q => q.x), ys = poly.map(q => q.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const du = (bb.min.getComponent(u) + bb.max.getComponent(u)) / 2 - (minX + maxX) / 2;
    const dv = (bb.min.getComponent(v) + bb.max.getComponent(v)) / 2 - (minY + maxY) / 2;
    const span = Math.min(maxX - minX, maxY - minY);
    if (span < 30) return null;
    const ins = THREE.MathUtils.clamp(span * 0.07, 12, 45);
    const tri = swingPoints(poly, hinge, ins, 1e-3);
    if (!tri) return null;
    const plane = (group.side > 0 ? bb.max.getComponent(group.axis) : bb.min.getComponent(group.axis)) + group.side * SWING_LIFT;
    const to3 = (q: Pt2) => {
      const p = new THREE.Vector3(); p.setComponent(group.axis, plane); p.setComponent(u, q.x + du); p.setComponent(v, q.y + dv); return p;
    };
    const dash = THREE.MathUtils.clamp(span * 0.025, 6, 18);
    return { pts: tri.map(to3), dash };
  }, [geometry, vf, group]);
  if (!mark) return null;
  return (
    <Line points={mark.pts} color={mono ?? (active ? DOOR_SWING.active : DOOR_SWING.idle)} lineWidth={active ? DOOR_SWING.activeWidth : DOOR_SWING.idleWidth}
      dashed dashSize={mark.dash} gapSize={mark.dash * 0.8}
      transparent={!!mono} depthTest={!mono} depthWrite={false} renderOrder={mono ? XRAY_EDGE.order : 3} raycast={noRaycast} />
  );
});

// Z-fighting: mesh küçük polygonOffset alır; kenar çizgisi yalnız sabit birim payı (eğim payı uzakta büyüyüp arka kenarı öne çıkarır).
const MESH_OFFSET = 1.0, EDGE_OFFSET_FACTOR = 0, EDGE_OFFSET_UNITS = -1.0, EDGE_RENDER_ORDER = 1;
/** Görünüm kipi çizgileri: wireframe'de tek renk (seçim kalınlıkla); X-ray'de kenarlar saydam dolguların ardından, koyu ve kalın. */
const WIRE_COLOR = '#3f4650';
const XRAY_EDGE = { color: '#39414c', extra: 0.2, order: 30 };
export const EDGE_LINE_WIDTH = 1.0;
export const EDGE_ANGLE_THRESHOLD = 15;

export const HitMaterial = () => <meshBasicMaterial transparent opacity={0.01} side={THREE.DoubleSide} depthTest={false} depthWrite={false} />;
const OverlayMat = ({ color, opacity }: { color: number; opacity: number }) =>
  <meshBasicMaterial color={color} transparent opacity={opacity} side={THREE.DoubleSide} depthTest={false} depthWrite={false} />;
/** Yarı saydam dolgu (derinlik yazmaz, derinlik testli): hacim / levha önizlemeleri. */
const FillMat = ({ color, opacity }: { color: number; opacity: number }) =>
  <meshBasicMaterial color={color} transparent opacity={opacity} side={THREE.DoubleSide} depthWrite={false} />;
const noRaycast = () => null;
const stopEvent = (e: any) => e.stopPropagation();
/** Vurgu katmanı: tıklanmaz, her şeyin üstünde. */
const OverlayMesh = ({ geometry, color, opacity, order }: { geometry: THREE.BufferGeometry; color: number; opacity: number; order: number }) => (
  <mesh geometry={geometry} renderOrder={order} raycast={noRaycast}><OverlayMat color={color} opacity={opacity} /></mesh>
);
/** Tıklanmaz, derinlik testsiz kenar çizgileri (segment çiftleri). */
export const EdgeLines = ({ points, color, width, order }: { points: Vec3[]; color: string; width: number; order: number }) => (
  <Line points={points} segments color={color} lineWidth={width} transparent={false} depthTest={false} depthWrite={false} renderOrder={order} raycast={noRaycast} />
);
const FaceOutline: React.FC<{ geometry: THREE.BufferGeometry; color: string; width: number }> = ({ geometry, color, width }) => {
  const pts = useMemo(() => edgePointsOf(geometry, 1), [geometry]);
  if (pts.length < 2) return null;
  return <EdgeLines points={pts} color={color} width={width} order={13} />;
};
/** Yüz grubunun vurgu geometrisi (grup yoksa null). */
const groupHighlight = (faces: FaceData[], groups: CoplanarFaceGroup[], gi: number | null) =>
  (gi !== null && groups[gi] ? createFaceHighlightGeometry(faces, groups[gi].faceIndices) : null);
/** Vuruş mesh'inde yüz grubu hover'ı (düz grup). `pick`: yüz → grup eşlemesi (varsayılan: eğri grup en yakın düz gruba yaslanır). */
const faceHoverEvents = (groups: CoplanarFaceGroup[], onHover: (gi: number | null) => void,
  pick: (groups: CoplanarFaceGroup[], faceIndex: number | undefined) => number = flatGroupOfFace) => ({
  onPointerMove: (e: any) => { e.stopPropagation(); const gi = pick(groups, e.faceIndex); onHover(gi !== -1 ? gi : null); },
  onPointerOut: (e: any) => { e.stopPropagation(); onHover(null); },
});
/** Extrude hedef yüzü: yalnız düz yüzler; eğri yüz vurgulanmaz, tık yok sayılır. */
const planarGroupOfFace = (groups: CoplanarFaceGroup[], faceIndex: number | undefined) => {
  const gi = groupIndexOfFace(groups, faceIndex);
  return gi >= 0 && !groups[gi].isCurved ? gi : -1;
};
/** Gövdeye (ya da panellerinden birine) çift tık: gövdenin düzenlemesine girilir — gövde seçilir, panel seçim kipi açılır (paneller tek tek
 *  tıklanır, gövdenin taşıma okları kalkar) ve sol kenar çubuğu açılır. Aktif araç / yerleştirme sürerken çift tık yok sayılır. */
export function enterBodyEdit(bodyId: string) {
  const st = useAppStore.getState();
  if (st.faceExtrudeMode || st.panelMoveMode || st.panelRotateMode || st.raycastMode || st.volumePickMode || st.doorPickMode || st.backPickMode
    || st.plinthPickMode || st.quickBodyMode || st.splitTool) return;
  const d = useDraft.getState();
  if (d.isolate || d.bodyPreview || d.planePick) return;
  if (st.selectedShapeId !== bodyId) st.selectShape(bodyId);
  if (!st.panelSelectMode) st.setPanelSelectMode(true);
  // ODAK: modül yalnız kalır, sahnenin gerisi yumuşakça flulaşır (MainPass). Çekmece atölyesinde ve render kipinde yok.
  if (!st.drawerEdit && st.viewMode !== ViewMode.RENDER) { setSpaceOpen(false); setCatOpen(false); st.setFocus(bodyId); }
  st.requestSidebarOpen();
}
/** TIKLANAN YERİN ALTINDAKİ PARÇALAR (Goker, 23 Ara 2026): ışının geçtiği, aynı modüle ait bütün paneller önden arkaya sıralanır. İlk tık en öndekini
 *  seçer; aynı yere tıklamaya devam ettikçe bir arkadakine geçilir, sondan başa döner. Resimleri dolabın yanında (ModuleTools.PanelPickStrip),
 *  çerçeveleri parça listesinde (Assembly). */
export const pickPos = { /** tıklanan noktanın ekrandaki şimdiki yeri (PanelPickWatch günceller) */ x: 0, y: 0 };
const PICK_SAME_PX = 22;
function pickPanelsAt(e: ThreeEvent<MouseEvent>, bodyId: string, frontVf: string): void {
  const st = useAppStore.getState(), known = new Set(st.virtualFaces.filter(f => f.shapeId === bodyId).map(f => f.id)), ids = known.has(frontVf) ? [frontVf] : [];
  for (const h of e.intersections) {
    let o: THREE.Object3D | null = h.object;
    while (o && !o.name.startsWith('shape-')) o = o.parent;
    const s = o ? shapeById(o.name.slice(6), st.shapes) : undefined, vf = s?.type === 'panel' && s.parameters?.parentShapeId === bodyId ? s.parameters.virtualFaceId as string | undefined : undefined;
    if (vf && known.has(vf) && !ids.includes(vf)) ids.push(vf);   // listede satırı olmayan parça aday değildir
  }
  if (!ids.length) return;
  const { clientX: x, clientY: y } = e.nativeEvent, k = st.panelPick;
  const again = !!k && k.open && k.shapeId === bodyId && k.ids.length === ids.length && ids.every(id => k.ids.includes(id)) && Math.hypot(x - pickPos.x, y - pickPos.y) <= PICK_SAME_PX;
  if (again) { st.pickPanel({ ...k, at: (k.at + 1) % ids.length }); return; }
  pickPos.x = x; pickPos.y = y;
  st.pickPanel({ shapeId: bodyId, ids, at: 0, p: e.point.toArray() as Vec3, open: true });
}
/** Panel kipinde art arda tıklama parçaları gezer: ikinci tık "çift tık" sayılıp odağa girilmesin (kamera kıpırdar, sıra bozulurdu). */
const pickingPanels = (): boolean => { const st = useAppStore.getState(); return st.panelSelectMode && !!st.panelPick; };
/** Olay noktası şeklin yerel uzayında. */
const localPointOf = (e: any, shape: any): Vec3 | null => {
  if (!e.point) return null;
  const l = e.point.clone().applyMatrix4(getShapeMatrix(shape).invert());
  return [l.x, l.y, l.z];
};
/** Kenar noktaları (açı eşiğiyle); geometri yok / hata → null. */
export const safeEdgePoints = (geo: THREE.BufferGeometry | undefined, angle: number): Vec3[] | null => {
  try { const p = geo ? edgePointsOf(geo, angle) : []; return p.length ? p : null; } catch { return null; }
};

/* Panel giriş efekti: panel ilk belirdiğinde yerine gelir ya da geçici shader ile oluşur; efekt bileşimden üretilir (son 64 imza
   tekrarlanmaz). Yalnız sarmalayıcı grubun transformu oynar; bitince shader sökülür. */
interface EntryCtx {
  center: THREE.Vector3; size: THREE.Vector3; min: THREE.Vector3; max: THREE.Vector3;
  normal: THREE.Vector3; side: THREE.Vector3; long: THREE.Vector3; short: THREE.Vector3; far: number;
}
type Ease = (t: number) => number;
const EASES: Record<string, Ease> = {
  cubic: t => 1 - Math.pow(1 - t, 3),
  quint: t => 1 - Math.pow(1 - t, 5),
  expo: t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  circ: t => Math.sqrt(1 - Math.pow(t - 1, 2)),
  back: t => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
  backHard: t => { const c = 2.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
  elastic: t => (t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)) + 1),
  bounce: t => {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
};
const Y_UP = new THREE.Vector3(0, 1, 0);
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
const sgnR = () => (Math.random() < 0.5 ? -1 : 1);
const perpOf = (d: THREE.Vector3) => new THREE.Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? Y_UP : new THREE.Vector3(1, 0, 0)).normalize();
const axisIdx = (v: THREE.Vector3) => { const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)]; return a.indexOf(Math.max(...a)); };

const FX_PATHS = ['line', 'arc', 'spiral', 'serpent', 'orbit', 'drop', 'still'] as const;
const FX_DIRS = ['normal', 'side', 'up', 'down', 'long', 'longNeg', 'normalUp', 'normalSide', 'sideUp', 'normalDown'] as const;
const FX_ROTS = ['none', 'flipLong', 'flipShort', 'twist', 'tumble', 'yaw', 'wobble'] as const;
const FX_SCALES = ['none', 'grow', 'unfoldLong', 'unfoldShort', 'stretch', 'pulse'] as const;
const FX_PIVOTS = ['center', 'base', 'longEnd', 'longEndFar', 'sideEdge'] as const;
interface EntryFx {
  kind: 'motion'; sig: string; dur: number; delay: number; ease: Ease;
  path: typeof FX_PATHS[number]; D: THREE.Vector3; L: THREE.Vector3; A: THREE.Vector3; B: THREE.Vector3;
  k: number; turns: number; waves: number; phi: number;
  rot: typeof FX_ROTS[number]; ax1: THREE.Vector3; ax2: THREE.Vector3; ang1: number; ang2: number; wobF: number;
  scale: typeof FX_SCALES[number]; s0: number; sIdx: number; pivot: THREE.Vector3;
}
const _recentFx: string[] = [];
const _burst = { t: -1e9, n: 0 };
/** YAVAŞ CİHAZDA (store.slowDevice — kare 38 ms'den uzun) giriş animasyonu kısalır: süre ve dalga aralığı %55. Her kare pahalıyken uzun animasyon
 *  yalnız beklemedir (Goker, 27 Ara 2026: "tablette çok bekliyor; programın hızlı çalışması şart"). Hızlı cihazda 1. */
const entryPace = (): number => (slowDevice() ? 0.55 : 1);
/** Animasyon saatinin bir karede en çok ilerleyeceği süre (sn). Hızlı cihazda 1/30: ana iş parçacığı bir an dolu kalınca animasyon zıplamaz.
 *  Kareler SÜREKLİ uzunsa (yavaş ekran kartı) saat gerçek süreyi izler — eskiden 100 ms'lik karede saat 33 ms ilerliyor, 1 sn'lik animasyon
 *  3 sn sürüyordu. */
const entryClockStep = (): number => Math.max(1 / 30, Math.min(0.14, frameStats.ema * 1.3 / 1000));
/** Aynı anda beliren paneller sırayla (dalga) gelir. */
function burstDelay(): number {
  const now = performance.now();
  _burst.n = now - _burst.t < 140 ? _burst.n + 1 : 0;
  _burst.t = now;
  return (Math.min(_burst.n, 18) * 60 + rnd(0, 70)) * entryPace();
}
function rememberFx(sig: string) { _recentFx.push(sig); if (_recentFx.length > 64) _recentFx.shift(); }

function buildEntryFx(c: EntryCtx): EntryFx {
  const dirVec = (d: typeof FX_DIRS[number]): THREE.Vector3 => {
    switch (d) {
      case 'normal': return c.normal.clone();
      case 'side': return c.side.clone();
      case 'up': return Y_UP.clone();
      case 'down': return Y_UP.clone().negate();
      case 'long': return c.long.clone();
      case 'longNeg': return c.long.clone().negate();
      case 'normalUp': return c.normal.clone().add(Y_UP).normalize();
      case 'normalSide': return c.normal.clone().add(c.side).normalize();
      case 'sideUp': return c.side.clone().add(Y_UP).normalize();
      default: return c.normal.clone().sub(Y_UP.clone().multiplyScalar(0.7)).normalize();
    }
  };
  let path: EntryFx['path'] = 'line', dir: typeof FX_DIRS[number] = 'normal', rot: EntryFx['rot'] = 'none', scale: EntryFx['scale'] = 'none';
  let pivotK: typeof FX_PIVOTS[number] = 'center', easeK = 'cubic', sig = '';
  for (let tries = 0; tries < 30; tries++) {
    path = pick(FX_PATHS);
    dir = path === 'drop' ? 'up' : pick(FX_DIRS);
    rot = pick(FX_ROTS);
    scale = pick(FX_SCALES);
    // Yerinde efekt yalnız büyüme/açılma ile: panel hep 'yoktan' gelir, yerinde belirip sallanmaz.
    if (path === 'still' && scale !== 'grow' && scale !== 'unfoldLong' && scale !== 'unfoldShort') scale = pick(['grow', 'unfoldLong', 'unfoldShort'] as const);
    pivotK = scale === 'unfoldLong' ? pick(['longEnd', 'longEndFar'] as const) : scale === 'unfoldShort' ? 'sideEdge' : pick(FX_PIVOTS);
    easeK = path === 'drop' ? pick(['bounce', 'backHard', 'elastic'] as const)
      : pick(path === 'line' || path === 'still' ? Object.keys(EASES) : ['cubic', 'quint', 'expo', 'circ', 'back', 'backHard', 'elastic']);
    sig = `${path}|${dir}|${rot}|${scale}|${pivotK}|${easeK}`;
    if (!_recentFx.includes(sig)) break;
  }
  rememberFx(sig);

  const D = dirVec(dir);
  const L = path === 'arc' && Math.abs(D.y) < 0.7 ? Y_UP.clone() : perpOf(D).multiplyScalar(sgnR());
  const A = perpOf(D), B = new THREE.Vector3().crossVectors(D, A).normalize();
  const long = c.long, short = c.short, normal = c.normal;
  const rotAxes: Record<string, [THREE.Vector3, THREE.Vector3]> = {
    none: [normal, short], flipLong: [long, short], flipShort: [short, long], twist: [normal, long],
    tumble: [long, short], yaw: [Y_UP, normal], wobble: [pick([long, short, normal]), normal],
  };
  const [ax1, ax2] = rotAxes[rot];
  const ang1 = rot === 'twist' ? sgnR() * rnd(Math.PI * 0.6, Math.PI * 2)
    : rot === 'tumble' ? sgnR() * rnd(Math.PI * 0.5, Math.PI * 1.3)
    : rot === 'yaw' ? sgnR() * rnd(Math.PI / 3, Math.PI)
    : rot === 'wobble' ? sgnR() * rnd(0.12, 0.28)
    : sgnR() * rnd(Math.PI / 2, Math.PI * 1.15);
  const half = c.size.clone().multiplyScalar(0.5);
  const along = (v: THREE.Vector3) => Math.abs(v.x) * half.x + Math.abs(v.y) * half.y + Math.abs(v.z) * half.z;
  const pivot = pivotK === 'base' ? c.center.clone().addScaledVector(Y_UP, -half.y)
    : pivotK === 'longEnd' ? c.center.clone().addScaledVector(long, -along(long))
    : pivotK === 'longEndFar' ? c.center.clone().addScaledVector(long, along(long))
    : pivotK === 'sideEdge' ? c.center.clone().addScaledVector(short, sgnR() * along(short))
    : c.center.clone();
  const slow = easeK === 'elastic' || easeK === 'bounce' ? 250 : 0;
  return {
    kind: 'motion', sig, ease: EASES[easeK], dur: (rnd(620, 1050) + slow) * entryPace(), delay: burstDelay(),
    path, D, L, A, B, k: rnd(0.65, 1.35), turns: rnd(0.6, 1.8) * sgnR(), waves: Math.floor(rnd(2, 5)), phi: sgnR() * rnd(Math.PI / 3, Math.PI * 0.9),
    rot, ax1: ax1.clone().normalize(), ax2: ax2.clone().normalize(), ang1, ang2: sgnR() * rnd(Math.PI / 4, Math.PI), wobF: Math.floor(rnd(2, 4)) * 2,
    scale, s0: rnd(0.04, 0.45), sIdx: axisIdx(scale === 'unfoldShort' ? short : scale === 'stretch' ? D : long), pivot,
  };
}

const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
function applyEntryFx(fx: EntryFx, t: number, c: EntryCtx, g: THREE.Group) {
  const e = fx.ease(t), r = 1 - e, far = c.far * fx.k;
  // Yörünge
  const off = new THREE.Vector3();
  switch (fx.path) {
    case 'line': case 'drop': off.copy(fx.D).multiplyScalar(far * r); break;
    case 'arc': off.copy(fx.D).multiplyScalar(far * r).addScaledVector(fx.L, far * 0.55 * 4 * e * r); break;
    case 'spiral': {
      const th = fx.turns * 2 * Math.PI * r;
      off.copy(fx.D).multiplyScalar(far * r).addScaledVector(fx.A, Math.cos(th) * far * 0.4 * r).addScaledVector(fx.B, Math.sin(th) * far * 0.4 * r);
      break;
    }
    case 'serpent': off.copy(fx.D).multiplyScalar(far * r).addScaledVector(fx.L, far * 0.2 * Math.sin(fx.waves * Math.PI * e) * r); break;
    case 'orbit': off.copy(fx.D).applyAxisAngle(Y_UP, fx.phi * r).multiplyScalar(far * r); break;
    default: break;
  }
  // Dönüş
  const q = new THREE.Quaternion();
  if (fx.rot === 'wobble') q.setFromAxisAngle(fx.ax1, fx.ang1 * Math.sin(fx.wobF * Math.PI * t) * Math.pow(1 - t, 2) * 4);
  else if (fx.rot === 'tumble') q.multiplyQuaternions(_q1.setFromAxisAngle(fx.ax1, fx.ang1 * r), _q2.setFromAxisAngle(fx.ax2, fx.ang2 * r));
  else if (fx.rot !== 'none') q.setFromAxisAngle(fx.ax1, fx.ang1 * r);
  // Ölçek (geometri ekseninde; sıfıra yaklaşmaz → matris tekil olmaz)
  const s = new THREE.Vector3(1, 1, 1);
  if (fx.scale === 'grow') s.setScalar(fx.s0 + (1 - fx.s0) * e);
  else if (fx.scale === 'unfoldLong' || fx.scale === 'unfoldShort') s.setComponent(fx.sIdx, 0.03 + 0.97 * e);
  else if (fx.scale === 'stretch') { const st = 1 + 0.45 * r; s.setScalar(1 / Math.sqrt(Math.max(0.2, st))); s.setComponent(fx.sIdx, st); }
  else if (fx.scale === 'pulse') s.setScalar(1 + 0.1 * Math.sin(2 * Math.PI * t) * (1 - t));
  s.set(Math.max(0.01, s.x), Math.max(0.01, s.y), Math.max(0.01, s.z));
  // p' = pivot + R·S·(p − pivot) + off
  g.quaternion.copy(q);
  g.scale.copy(s);
  g.position.copy(fx.pivot).add(off).sub(fx.pivot.clone().multiply(s).applyQuaternion(q));
}

/* ── OLUŞMA (reveal) ailesi ── */
const REVEAL_MODES = ['wipe', 'shutter', 'radial', 'corner', 'pixel', 'mosaic', 'dissolve', 'blinds', 'scan', 'diag'] as const;
type RevealMode = typeof REVEAL_MODES[number];
// Shader mod kimlikleri: 1 silme · 2 perde · 3 halka · 4 piksel · 5 mozaik · 6 erime · 7 jaluzi · 8 tarama
const REVEAL_SHADER_ID: Record<RevealMode, number> = {
  wipe: 1, diag: 1, shutter: 2, radial: 3, corner: 3, pixel: 4, mosaic: 5, dissolve: 6, blinds: 7, scan: 8,
};
const REVEAL_GLOWS = ['#f59e0b', '#ea580c', '#fbbf24', '#fde68a', '#fff7ed', '#fb923c'] as const;
interface RevealFx {
  kind: 'reveal'; sig: string; dur: number; delay: number; mode: RevealMode; shaderId: number;
  clip: 'wipe' | 'shutter' | null; axis: THREE.Vector3; u: THREE.Vector3; origin: THREE.Vector3; len: number;
  cell: number; band: number; seed: number; glow: THREE.Color; drift: THREE.Vector3;
}
type AnyEntryFx = EntryFx | RevealFx;

function buildRevealFx(c: EntryCtx): RevealFx {
  const inPlane = [c.long, c.short];
  const yIn = inPlane.find(a => Math.abs(a.y) > 0.9);   // dik panel: alttan oluşma doğal
  const corners: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) corners.push(new THREE.Vector3(i & 1 ? c.max.x : c.min.x, i & 2 ? c.max.y : c.min.y, i & 4 ? c.max.z : c.min.z));
  let mode: RevealMode = 'wipe', axis = Y_UP.clone(), axisKey = 'y', sig = '';
  for (let tries = 0; tries < 30; tries++) {
    mode = pick(REVEAL_MODES);
    // Eksen: dikse ağırlıklı olarak alttan yukarı; aksi halde düzlem içi eksenlerden biri, rastgele yön.
    const r = Math.random();
    if (yIn && r < 0.45) { axis = Y_UP.clone().multiplyScalar(r < 0.33 ? 1 : -1); axisKey = r < 0.33 ? 'up' : 'down'; }
    else if (mode === 'diag') { axis = c.long.clone().multiplyScalar(sgnR()).add(c.short.clone().multiplyScalar(sgnR())).normalize(); axisKey = 'diag'; }
    else { const a = pick(inPlane); axis = a.clone().multiplyScalar(sgnR()); axisKey = a === c.long ? 'long' : 'short'; }
    sig = `reveal|${mode}|${axisKey}`;
    if (!_recentFx.includes(sig)) break;
  }
  const proj = corners.map(p => p.dot(axis));
  const minP = Math.min(...proj), maxP = Math.max(...proj);
  const span = Math.max(1, maxP - minP);
  const u = new THREE.Vector3().crossVectors(c.normal, axis).normalize();
  const inSpan = Math.max(c.size.x, c.size.y, c.size.z);
  let origin = axis.clone().multiplyScalar(minP), len = span, cell = 10;
  if (mode === 'shutter') { origin = c.center.clone(); len = span / 2; }
  else if (mode === 'radial' || mode === 'corner') {
    origin = mode === 'radial' ? c.center.clone() : pick(corners).clone();
    len = Math.max(1, ...corners.map(p => p.distanceTo(origin)));
  }
  if (mode === 'pixel') cell = THREE.MathUtils.clamp(inSpan / 70, 3, 12);
  else if (mode === 'mosaic') cell = inSpan / rnd(5, 10);
  else if (mode === 'dissolve') cell = rnd(50, 130);
  else if (mode === 'blinds') cell = rnd(28, 80);
  sig += `|${pick(['a', 'b', 'c'])}`;
  rememberFx(sig);
  const drift = Math.random() < 0.5 ? new THREE.Vector3()
    : (Math.random() < 0.5 ? axis.clone().multiplyScalar(-rnd(25, 80)) : c.normal.clone().multiplyScalar(rnd(30, 110)));
  return {
    kind: 'reveal', sig, dur: rnd(950, 1650) * entryPace(), delay: burstDelay(), mode, shaderId: REVEAL_SHADER_ID[mode],
    clip: mode === 'wipe' || mode === 'diag' || mode === 'scan' ? 'wipe' : mode === 'shutter' ? 'shutter' : null,
    axis, u, origin, len, cell, band: rnd(0.035, 0.09), seed: Math.random() * 100, glow: new THREE.Color(pick(REVEAL_GLOWS)), drift,
  };
}

const REVEAL_VERT_PARS = 'varying vec3 vRvPos;\n';
const REVEAL_FRAG_PARS = `
uniform float uRvMode; uniform float uRvProg; uniform float uRvLen; uniform float uRvCell; uniform float uRvBand; uniform float uRvSeed;
uniform vec3 uRvAxis; uniform vec3 uRvOrigin; uniform vec3 uRvGlow; uniform vec3 uRvU;
varying vec3 vRvPos;
float rvHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419) + uRvSeed); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rvNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rvHash(i), rvHash(i + vec3(1, 0, 0)), f.x), mix(rvHash(i + vec3(0, 1, 0)), rvHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(rvHash(i + vec3(0, 0, 1)), rvHash(i + vec3(1, 0, 1)), f.x), mix(rvHash(i + vec3(0, 1, 1)), rvHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;
const REVEAL_FRAG_MAIN = `
  float rvGlow = 0.0;
  if (uRvMode > 0.5) {
    vec3 rp = vRvPos - uRvOrigin;
    float sweep = clamp(dot(rp, uRvAxis) / uRvLen, 0.0, 1.0);
    float d;
    if (uRvMode < 1.5) d = sweep;
    else if (uRvMode < 2.5) d = abs(dot(rp, uRvAxis)) / uRvLen;
    else if (uRvMode < 3.5) d = length(rp) / uRvLen;
    else if (uRvMode < 4.5) { float c = mix(uRvCell * 9.0, uRvCell, smoothstep(0.0, 0.8, uRvProg)); d = rvHash(floor(vRvPos / c)) * 0.93; }
    else if (uRvMode < 5.5) d = rvHash(floor(vRvPos / uRvCell)) * 0.82 + sweep * 0.12;
    else if (uRvMode < 6.5) d = rvNoise(vRvPos / uRvCell) * 0.78 + sweep * 0.2;
    else if (uRvMode < 7.5) d = fract(dot(rp, uRvU) / uRvCell) * 0.62 + sweep * 0.34;
    else d = sweep;
    if (d > uRvProg) discard;
    float z = uRvProg - d;
    rvGlow = 1.0 - smoothstep(0.0, uRvBand, z);
    if (uRvMode > 7.5 && z < uRvBand * 5.0) {
      if (fract(dot(vRvPos, uRvAxis) / 6.0) > 0.5) discard;
      rvGlow = max(rvGlow, 0.55 * (1.0 - z / (uRvBand * 5.0)));
    }
  }
`;
const REVEAL_FRAG_TAIL = '\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, uRvGlow, clamp(rvGlow, 0.0, 1.0) * 0.85);\n';
const _defaultOnBeforeCompile = THREE.Material.prototype.onBeforeCompile;
const _defaultCacheKey = THREE.Material.prototype.customProgramCacheKey;

function installRevealShader(mat: THREE.Material, fx: RevealFx): Record<string, { value: any }> {
  const u: Record<string, { value: any }> = {
    uRvMode: { value: fx.shaderId }, uRvProg: { value: 0 }, uRvLen: { value: fx.len }, uRvCell: { value: fx.cell }, uRvBand: { value: fx.band },
    uRvSeed: { value: fx.seed }, uRvAxis: { value: fx.axis.clone() }, uRvOrigin: { value: fx.origin.clone() }, uRvGlow: { value: fx.glow.clone() },
    uRvU: { value: fx.u.clone() },
  };
  const own = OWN_OBC.get(mat);   // malzemenin kendi kancası (dokulu panelin ham kenarı) zincirlenir
  mat.onBeforeCompile = (sh: any) => {
    own?.obc(sh);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = REVEAL_VERT_PARS + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRvPos = transformed;');
    sh.fragmentShader = REVEAL_FRAG_PARS + sh.fragmentShader
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + REVEAL_FRAG_MAIN)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>' + REVEAL_FRAG_TAIL);
  };
  mat.customProgramCacheKey = () => `yago-reveal-v1${own ? `|${own.key}` : ''}`;
  mat.needsUpdate = true;
  return u;
}
function uninstallRevealShader(mat: THREE.Material) {
  const own = OWN_OBC.get(mat);
  mat.onBeforeCompile = own ? (own.obc as typeof mat.onBeforeCompile) : _defaultOnBeforeCompile;
  mat.customProgramCacheKey = own ? () => own.key : _defaultCacheKey;
  mat.needsUpdate = true;
}

function entryCtxOf(shape: any): EntryCtx | null {
  const bb = localBboxOf(shape.geometry);
  if (!bb) return null;
  const size = bb.getSize(new THREE.Vector3()), center = bb.getCenter(new THREE.Vector3());
  const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  const dims = [size.x, size.y, size.z];
  const thin = dims.indexOf(Math.min(...dims)), longI = dims.indexOf(Math.max(...dims));
  const parent = shapeById(shape.parameters?.parentShapeId);
  const pbb = parent?.geometry ? localBboxOf(parent.geometry) : null;
  const pc = pbb ? pbb.getCenter(new THREE.Vector3()) : center.clone();
  const psize = pbb ? pbb.getSize(new THREE.Vector3()) : size;
  const rel = center.clone().sub(pc);
  const sgn = (i: number) => (rel.getComponent(i) >= 0 ? 1 : -1);
  const normal = axes[thin].clone().multiplyScalar(sgn(thin));
  const sideI = thin !== 0 ? 0 : 2;
  const side = axes[sideI].clone().multiplyScalar(sgn(sideI));
  const long = axes[longI === thin ? (thin + 1) % 3 : longI].clone().multiplyScalar(sgn(longI));
  const short = new THREE.Vector3().crossVectors(normal, long).normalize();
  const far = Math.max(psize.x, psize.y, psize.z) * 0.6 + 250;
  return { center, size, min: bb.min.clone(), max: bb.max.clone(), normal, side, long, short, far };
}
/** Hazır panelin, motorun kalan işini en çok bekleyeceği süre (ms). */
const HOLD_MAX = 1100;
/* BAĞLAYICI PANELLE BİRLİKTE GELİR (Goker, 23 Ara 2026: "bağlayıcı panelle beraber, hissedilmeyecek şekilde yerleşsin"). Bağlayıcı modelleri eskiden
   bütün giriş animasyonları bitince (sahne durulunca) beliriyordu: panel yerine oturur, bağlayıcısı sonradan "düşerdi". Artık giriş animasyonu
   süren panel burada kayıtlıdır; o panele (ya da birleşimin öteki paneline) ait bağlayıcı örnekleri izleyici olarak eklenir ve panel her karede
   kendi durumunu onlara verir: uçarak gelen panelde bağlayıcı da onunla uçar; yerinde oluşan panelde oluşma cephesi bağlayıcının yerinden
   geçerken (silme / perde) ya da kenar çizgileriyle birlikte (öteki oluşma türleri) belirir.
   Kayıt = panelin o anki animasyon dönüşümü `m`, belirme oranı `k` (0..1), oluşma cephesi `cut` (gövde-yerel eksen üzerinde görünen aralık).
   Son durum kayıtta durur: animasyonun ortasında eklenen izleyici (bağlayıcılar yeniden okundu) bir kare gizli kalmadan oradan başlar;
   `shown` = panel görünür oldu (animasyonu başladı). İzleyiciye null = panel yerleşti. */
interface EntryRec { fol: Set<(r: EntryRec | null) => void>; m: THREE.Matrix4; k: number; cut: { axis: THREE.Vector3; lo: number; hi: number } | null; shown: boolean }
const entering = new Map<string, EntryRec>();
function finishEntering(id: string): void {
  const rec = entering.get(id); if (!rec) return;
  entering.delete(id);
  for (const f of rec.fol) f(null);
}
// Sahne durgunsa giren panel yoktur: kayıtta kalan (hiç çizilmemiş panel) varsa bağlayıcısı gizli kalmasın.
onSceneRest(() => { for (const id of [...entering.keys()]) finishEntering(id); });
function usePanelEntryAnimation(ref: React.RefObject<THREE.Group>, meshRef: React.RefObject<THREE.Mesh>, lineRef: React.MutableRefObject<any>, shape: any) {
  const gl = useThree(st => st.gl);
  const anim = useRef<{
    started: boolean; ctx: EntryCtx | null; fx: AnyEntryFx | null; done: boolean; mat: THREE.Material | null; u: Record<string, { value: any }> | null; shadow: boolean;
    /** Yerel animasyon saati (ms; gecikme süresince negatif) · başlamadan önce beklenen süre · hazırken motorun bitmesi beklenen süre (ms). */
    t: number; waited: number; held: number;
    /** Sayaçtaki yeri (entryGate.waiting / playing). */
    slot: 'none' | 'waiting' | 'playing';
  }>({ started: false, ctx: null, fx: null, done: false, mat: null, u: null, shadow: true, t: 0, waited: 0, held: 0, slot: 'none' });
  const setSlot = (to: 'none' | 'waiting' | 'playing') => {
    const a = anim.current;
    if (a.slot === to) return;
    if (a.slot === 'waiting') entryGate.waiting--; else if (a.slot === 'playing') entryGate.playing--;
    if (to === 'waiting') entryGate.waiting++; else if (to === 'playing') entryGate.playing++;
    a.slot = to;
    if (to === 'none') sceneRestCheck();
  };
  const finishReveal = () => {
    const a = anim.current;
    if (a.mat) { uninstallRevealShader(a.mat); a.mat = null; a.u = null; }
    const mesh = meshRef.current;
    if (mesh) mesh.castShadow = a.shadow;
    const lm = lineRef.current?.material;
    if (lm) { lm.clippingPlanes = null; lm.transparent = false; lm.opacity = 1; lm.needsUpdate = true; }
  };
  useEffect(() => () => { if (anim.current.mat) uninstallRevealShader(anim.current.mat); setSlot('none'); }, []);
  // Girişi süren panel: bağlayıcı modelleri onu izler (bkz. `entering`).
  useLayoutEffect(() => {
    const id = shape.id as string;
    if (!anim.current.done && !entering.has(id)) entering.set(id, { fol: new Set(), m: new THREE.Matrix4(), k: 0, cut: null, shown: false });
    return () => finishEntering(id);
  }, [shape.id]);
  useFrame((_, delta) => {
    const a = anim.current, g = ref.current;
    if (a.done || !g || !shape.geometry) return;
    // Atölyeden dönüşte geri konan panel: yeni doğmadı → efekt yok. Kertik eşitlenirken doğan panel de (sceneSwap.quiet) yerinde belirir.
    if (!a.started && (sceneSwap.still.has(shape.id) || sceneSwap.quiet > 0)) { a.done = true; g.visible = true; finishEntering(shape.id); return; }
    if (!a.started) {
      // Panel SON geçiş geometrisini ve motorun işini bitirmesini bekler (hesap önce, animasyon sonra — kare düşmesin). Uzun işte (HOLD_MAX) motoru
      // beklemeden başlar: motor adım aralarında kare verir. Motor dışında doğan panel, motor boşsa kısa bir beklemeden sonra başlar; en çok 20 sn.
      const built = entryGate.ready.has(shape.id);
      if (built && entryGate.busy) a.held += delta * 1000;
      const ready = (built && (!entryGate.busy || a.held > HOLD_MAX)) || (!engineLoad.active && a.waited > 120) || a.waited > 20000;
      if (!ready) { a.waited += delta * 1000; g.visible = false; setSlot('waiting'); return; }
      g.visible = true;
      a.started = true;
      a.ctx = entryCtxOf(shape);
      if (!a.ctx) { a.done = true; setSlot('none'); finishEntering(shape.id); return; }
      setSlot('playing');
      a.fx = Math.random() < 0.45 ? buildRevealFx(a.ctx) : buildEntryFx(a.ctx);
      a.t = -a.fx.delay;
      if (a.fx.kind === 'reveal') {
        gl.localClippingEnabled = true;
        const mesh = meshRef.current;
        if (mesh && mesh.material && !Array.isArray(mesh.material)) {
          a.mat = mesh.material;
          a.u = installRevealShader(a.mat, a.fx);
          a.shadow = mesh.castShadow;
          mesh.castShadow = false;   // oluşurken tam gövdenin gölgesi düşmesin
        }
      }
    }
    const fx = a.fx!;
    // YEREL SAAT: kare aralığı sınırlı (hızlı cihazda 1/30 sn; `entryClockStep`) — ana iş parçacığı dolu kaldığında animasyon zıplamaz, durduğu
    // yerden sürer. Kesim işçisini BEKLEMEZ, yavaşlamaz (takılıyor izlenimi veriyordu): delikler gelince, animasyonlar bittiğinde yazılır.
    a.t += Math.min(delta, entryClockStep()) * 1000;
    const t = Math.min(1, Math.max(0, a.t / fx.dur));
    if (fx.kind === 'motion') applyEntryFx(fx, t, a.ctx!, g);
    else {
      const p = easeInOutCubic(t) * 1.04;
      if (a.u) a.u.uRvProg.value = p;
      const e = 1 - Math.pow(1 - t, 3);
      g.position.copy(fx.drift).multiplyScalar(1 - e);
      g.quaternion.identity(); g.scale.setScalar(1);
      const line = lineRef.current, lm = line?.material;
      if (lm) {
        // Kenarlar: silme/perde modlarında oluşma cephesiyle kırpılır, diğerlerinde sona doğru belirir.
        if (fx.clip) {
          line.updateWorldMatrix(true, false);
          const c0 = fx.origin.dot(fx.axis), reach = Math.min(1, p) * fx.len;
          const planes = fx.clip === 'wipe'
            ? [new THREE.Plane(fx.axis.clone().negate(), c0 + reach)]
            : [new THREE.Plane(fx.axis.clone().negate(), c0 + reach), new THREE.Plane(fx.axis.clone(), -(c0 - reach))];
          lm.clippingPlanes = planes.map(pl => pl.applyMatrix4(line.matrixWorld));
        } else {
          const o = THREE.MathUtils.smoothstep(t, 0.45, 1);
          if (!lm.transparent) { lm.transparent = true; lm.needsUpdate = true; }
          lm.opacity = o;
        }
      }
    }
    if (t >= 1) {
      a.done = true;
      setSlot('none');
      g.position.set(0, 0, 0); g.quaternion.identity(); g.scale.setScalar(1);
      if (fx.kind === 'reveal') finishReveal();
      finishEntering(shape.id);
    } else {
      const rec = entering.get(shape.id);
      if (rec) {
        g.updateMatrix();
        rec.m.copy(g.matrix); rec.shown = true;
        // Kenar çizgileriyle aynı kural: cepheli oluşmada cephenin geçtiği yer, ötekilerde sona doğru belirme.
        if (fx.kind === 'reveal' && fx.clip) {
          const c0 = fx.origin.dot(fx.axis), reach = Math.min(1, easeInOutCubic(t) * 1.04) * fx.len;
          rec.cut = { axis: fx.axis, lo: fx.clip === 'wipe' ? -Infinity : c0 - reach, hi: c0 + reach }; rec.k = 1;
        } else { rec.cut = null; rec.k = fx.kind === 'reveal' ? THREE.MathUtils.smoothstep(t, 0.45, 1) : 1; }
        for (const f of rec.fol) f(rec);
      }
    }
  });
}

const NO_FACES: ReturnType<typeof getFacesAndGroups> = { faces: [], groups: [] };
const NO_UD: Record<string, unknown> = {};
/** Seçili parçanın öndekilerin üstüne çizilen katmanı (aday resimlerine girmez; bkz. ModuleTools › PieceShots). */
const PICK_THROUGH = { ...RT_EDGE, pickThrough: true } as const;
/** Giriş animasyonunun gölgelendiricisini açılışta, boşta derletir: yoksa İLK animasyon başlarken program derlenir / bağlanır (ölçülen
 *  ~300–500 ms; yazılımsal GPU'da). Panel malzemesiyle aynı tür ve ayarlar (Lambert, iki yüz, gölge) → program önbelleğine aynı anahtar.
 *  Bağlayıcı modellerinin (örneklemeli çelik + plastik — ConnInstances) programları da burada derlenir: modeller panelle birlikte, animasyon
 *  sürerken sahneye girer; ilk dolapta derleme o ana denk gelip yerleşmeyi bekletmesin. */
export function RevealShaderWarmup() {
  const gl = useThree(st => st.gl), scene = useThree(st => st.scene), camera = useThree(st => st.camera);
  const env = useMetalEnv();
  useEffect(() => {
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      const mat = new THREE.MeshLambertMaterial({ color: '#f0ebe3', side: THREE.DoubleSide, vertexColors: true });
      const fx = { shaderId: 1, len: 1, cell: 1, band: 0.05, seed: 0, axis: new THREE.Vector3(0, 1, 0), origin: new THREE.Vector3(), glow: new THREE.Color('#fff'), u: new THREE.Vector3(1, 0, 0) };
      installRevealShader(mat, fx as unknown as RevealFx);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      // Arkadan görünen seçili panelin programı da (SEE): ilk panel seçimi derlemeyi beklemesin.
      const seeMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true, blending: THREE.CustomBlending, opacity: 1 - SEE.veil }), seeMesh = new THREE.Mesh(mesh.geometry, seeMat);
      seeMesh.receiveShadow = true;
      const s = METAL.satin, conn = [
        new THREE.MeshStandardMaterial({ color: s.color, roughness: s.roughness, metalness: s.metalness, envMap: env, envMapIntensity: s.env }),
        new THREE.MeshStandardMaterial({ color: LAYER_DEFAULT_COLOR, metalness: 0.05, roughness: 0.62 }),
      ].map(m => { const im = new THREE.InstancedMesh(mesh.geometry, m, 1); im.setMatrixAt(0, new THREE.Matrix4()); im.castShadow = true; im.frustumCulled = false; return im; });
      const warm = new THREE.Group().add(mesh, seeMesh, ...conn);
      warm.scale.setScalar(1e-6);
      scene.add(warm);
      const done = () => { scene.remove(warm); mesh.geometry.dispose(); mat.dispose(); seeMat.dispose(); for (const im of conn) { (im.material as THREE.Material).dispose(); im.dispose(); } };
      // Yalnız bu grup derlenir (ışıklar sahneden): bütün sahne verilirse three, derleme sürerken silinen başka bir malzemede
      // "reading 'isReady'" hatası fırlatıp hiç bitmiyordu (ısınma mesh'i sahnede kalıyordu).
      try { void gl.compileAsync(warm, camera, scene).then(done, done); } catch { done(); }
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const t = setTimeout(() => (w.requestIdleCallback ? w.requestIdleCallback(run, { timeout: 4000 }) : run()), 2500);
    return () => { cancelled = true; clearTimeout(t); };
  }, [gl, scene, camera, env]);
  return null;
}

export const PanelDrawing: React.FC<{ shape: any; isSelected: boolean }> = React.memo(({ shape, isSelected }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const animRef = useRef<THREE.Group>(null);
  const edgeRef = useRef<any>(null);
  usePanelEntryAnimation(animRef, meshRef, edgeRef, shape);
  const S = useStoreFields('selectShape', 'selectSecondaryShape', 'selectedShapeId', 'selectedPanelRow', 'setSelectedPanelRow', 'panelSelectMode',
    'viewMode', 'faceExtrudeMode', 'faceExtrudeTargetPanelId', 'faceExtrudeSelectedFace', 'setFaceExtrudeSelectedFace', 'setFaceExtrudeClickPoint',
    'raycastMode', 'faceExtrudeValueMode', 'faceExtrudeRefCandidate', 'panelMoveMode', 'panelMoveValueMode', 'panelMoveTargetPanelId',
    'panelMoveRefSourceVertex', 'panelMoveRefTargetPanelId', 'panelMoveRefTargetVertex', 'panelRotateMode', 'panelRotateValueMode',
    'panelRotateTargetPanelId', 'panelRotatePivot', 'panelRotateRefArmVertex', 'panelRotateAxis', 'panelRotateRefFace', 'setPanelRotateRefFace',
    'selectedPanelGroupId', 'volumePickMode', 'volumePickGroupId', 'selectedDoorGroupId', 'doorPickMode', 'doorRefPickGroupId', 'setDoorRefPickGroupId', 'plinthPickMode',
    'selectedBackGroupId', 'backFocusVfIds', 'backPickMode', 'backRefPickGroupId', 'setBackRefPickGroupId', 'virtualFaces');
  const [hoveredExtrudeGroup, setHoveredExtrudeGroup] = useState<number | null>(null);
  const [moveRefHover, setMoveRefHover] = useState(false);
  const draftIso = useDraft(st => st.isolate);
  const rp = useRefPick();
  const [panelHover, setPanelHover] = useState(false);
  const layerId = usePanelLayer(shape.parameters?.virtualFaceId);
  // Katmanın X-ray tonu yalnız o kipte okunur ("ad|renk"): katman rengi değişince panel yenilenir.
  const xrayKey = useAppStore(st => { if (st.viewMode !== ViewMode.XRAY) return ''; const L = st.accessoryLayers.find(l => l.id === layerId); return `${L?.name ?? 'body'}|${L?.color ?? CABINET_LAYERS[0].color}`; });
  const matOpen = useDraft(st => st.matOpen);
  // Tıklanan yerin altındakiler gezilirken: seçili / resminin üzerine gelinen parça öndekilerin arkasından görünür.
  const through = useAppStore(st => { const k = st.panelPick, id = shape.parameters?.virtualFaceId; return !k || !id ? null : st.panelPickHover === id ? 'hover' : k.ids[k.at] === id && !st.panelPickHover ? 'on' : null; });
  const draftBodyEdit = useDraft(st => st.bodyPreview?.shapeId ?? null);
  // KAPAK FORMU (DoorForms): formu olan panel levhası yerine form ağıyla çizilir; motor ve araçlar levhayı (shape.geometry) kullanmayı sürdürür.
  const formGeo = usePanelFormGeometry(shape);

  const params = shape.parameters;
  const parentShapeId = params?.parentShapeId;
  const virtualFaceId = params?.virtualFaceId;
  const isParentSelected = parentShapeId === S.selectedShapeId;
  // Panel her zaman gövdenin güncel dönüşümüyle çizilir (eski kayıtlarda panelin kendi dönüşü 0 kalmış olabilir).
  const parentPos = useAppStore(st => (parentShapeId ? st.shapes.find(x => x.id === parentShapeId)?.position : undefined));
  const parentRot = useAppStore(st => (parentShapeId ? st.shapes.find(x => x.id === parentShapeId)?.rotation : undefined));
  const parentScale = useAppStore(st => (parentShapeId ? st.shapes.find(x => x.id === parentShapeId)?.scale : undefined));
  // Arkalık: şemada parça seçiliyse yalnız o parçalar (backFocusVfIds), değilse grubun tüm üyeleri.
  const backFocused = !S.backFocusVfIds.length || S.backFocusVfIds.includes(virtualFaceId);
  const isGroupSelected = isParentSelected && ((!!S.selectedPanelGroupId && params?.panelGroupId === S.selectedPanelGroupId)
    || (!!S.selectedDoorGroupId && params?.doorGroupId === S.selectedDoorGroupId)
    || (!!S.selectedBackGroupId && params?.backGroupId === S.selectedBackGroupId && backFocused));
  const isRowSelectedRaw = isGroupSelected || (isParentSelected && !!virtualFaceId && S.selectedPanelRow === `vf-${virtualFaceId}`);
  // Sınır vurgusu: kapak seçme/ref → doorBound, arkalık seçme/ref → backBound.
  const ownVf = virtualFaceId ? S.virtualFaces.find(f => f.id === virtualFaceId) : undefined;
  const doorPicking = S.doorPickMode || !!S.doorRefPickGroupId, backPicking = S.backPickMode || !!S.backRefPickGroupId;
  const isDoorBoundPanel = isParentSelected && !!ownVf && ((doorPicking && !!ownVf.doorBound) || (backPicking && vfBackBound(ownVf)));
  // Bu modlarda kapaklar/arkalıklar saydam ve tıklanmaz: arkasındaki dikme/raf seçilebilsin.
  const isDoorPickGhost = isParentSelected && ((doorPicking && isDoorPanel(shape)) || (backPicking && isBackPanel(shape)));

  const edgePoints = useMemo(() => safeEdgePoints(shape.geometry, EDGE_ANGLE_THRESHOLD), [shape.geometry]);
  // KENAR BANDI: bantsız kenar ham levha renginde, bantlı kenar yüzey renginde (köşe rengi). İmza komşu panel değişince de değişir (birleşim).
  const bandKey = useAppStore(st => panelBandKey(shape.id, st));
  // MALZEME (Materials): atanmış (ya da fırçanın altında önizlenen) malzeme. Doku desen ekseni = panelin ok ekseni (ensurePanelUV).
  const ym = useMatChain(usePanelChain(virtualFaceId));   // nesne → dolabın katmanı → katman
  useMats(st => (ym?.surface === 'image' ? st.texVer : 0));
  const matTex = matTexture(ym), pbr = matMaps(ym), relief = ym ? reliefOf(ym) : 0;
  const matNrm = relief > 0 ? pbr?.normal ?? null : null;   // kabartma (normal haritası): Lambert de destekler — ışıkla derinlik okunur
  const nrmScale = useMemo(() => new THREE.Vector2(relief, relief), [relief]);
  useMemo(() => { if (matTex) ensurePanelUV(shape); }, [matTex, shape.geometry, params?.arrowRotated, params?.transformSteps]);   // eslint-disable-line react-hooks/exhaustive-deps
  const surfaceColor = ym ? ym.color : (shape.color || '#ffffff');
  // Form detay çizgisinin tonu: yüzey koyuysa açık çizgi (parlaklık eşiği ~%38).
  const formLineTone = useMemo(() => { const c = new THREE.Color(surfaceColor); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b < 0.12 ? FORM_LINE.light : FORM_LINE.dark; }, [surfaceColor]);
  const rawEdgeRef = useCallback((mm: THREE.Material | null) => { if (mm) setRawEdge(mm, !!matTex); }, [!!matTex]);   // eslint-disable-line react-hooks/exhaustive-deps
  useMemo(() => paintPanelBands(shape.geometry, panelBanding(shape.id), surfaceColor), [shape.geometry, bandKey, surfaceColor]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Ok modunda yüz seçilmez (oklar en dış yüzü büyütür) → yüz yakalama / vurgu kapalı, panel normal çizilir.
  const isFaceExtrudeTarget = S.faceExtrudeMode && shape.id === S.faceExtrudeTargetPanelId;
  // Yüz grupları YALNIZ yüz extrude hedefinde gerekir (vurgu + yüz seçimi). Her geometri değişiminde her panel için hesaplanıyordu (üretim
  // sırasında ana iş parçacığının en büyük kalemlerinden biri).
  const { faces, groups: faceGroups } = useMemo(() => (isFaceExtrudeTarget && shape.geometry ? getFacesAndGroups(shape.geometry) : NO_FACES), [isFaceExtrudeTarget, shape.geometry]);
  const isFaceExtrudeXray = S.faceExtrudeMode && shape.id !== S.faceExtrudeTargetPanelId;
  // Referans seçiminde yalnız bırakılan panel (yüzü / köşesi seçilirken): olduğu gibi çizilir, öteki her şey gizlenir.
  const isRefIso = rp?.stage === 'isolated' && rp.isoId === shape.id;
  const isRefHidden = rp?.stage === 'isolated' && rp.isoId !== shape.id;
  // Yeniden hacim seçimi: sahne grubun adımından önceki duruma döner (sonraki paneller çizilmez, grubun üyeleri saydam).
  const repickRole: 'none' | 'bounds' | 'member' | 'later' = (() => {
    if (!S.volumePickMode || !S.volumePickGroupId || !isParentSelected) return 'none';
    const st = useAppStore.getState();
    const g = st.panelGroups.find(x => x.id === S.volumePickGroupId);
    if (!g) return 'none';
    if (params?.panelGroupId === g.id) return 'member';
    return groupBoundsPanelPredicate(g, st.panelGroups, st.virtualFaces)(shape) ? 'bounds' : 'later';
  })();
  const isRepickXray = repickRole === 'member';
  const isRepickHidden = repickRole === 'later';
  const isGhost = (isFaceExtrudeXray && !isRefIso) || isRepickXray || isDoorPickGhost;
  const isPanelRowSelected = isRowSelectedRaw && !isRepickXray;
  const anyPick = S.raycastMode || S.volumePickMode !== null || S.doorPickMode || S.backPickMode;
  const isRaycastOnParent = anyPick && parentShapeId && parentShapeId === S.selectedShapeId;
  // REFERANS SEÇİMİ (bkz. refPickOf): önce PANEL tıklanır → o panel yalnız bırakılır → yüzü (taşımada köşesi) seçilir.
  // Panel aşamasında hedef dışındaki her panel tıklanabilir ve üzerine gelince vurgulanır; hacimde grubun kendi üyeleri referans olamaz.
  const moveRefSrc = rp?.tool === 'move';
  const isMoveRefTargetPanel = moveRefSrc && rp!.stage === 'picked' && S.panelMoveRefTargetPanelId === shape.id;
  const isMoveRefPickMode = !!rp && shape.id !== rp.ownerId && !(rp.cavityId && params?.panelGroupId === rp.cavityId)
    && (rp.stage === 'panel' || (rp.stage === 'picked' && rp.tool !== 'move'));
  const isMoveRefHovered = isMoveRefPickMode && moveRefHover;
  const moveRefHighlight = isMoveRefTargetPanel || isMoveRefHovered;
  const disableRaycast = isRefIso || ((isFaceExtrudeTarget || (isFaceExtrudeXray && !isMoveRefPickMode) || isRaycastOnParent
    || (!!S.doorRefPickGroupId && isDoorPanel(shape)) || (!!S.backRefPickGroupId && isBackPanel(shape))) && !isMoveRefPickMode);

  useEffect(() => { const mesh = meshRef.current; if (mesh) mesh.raycast = disableRaycast ? () => {} : THREE.Mesh.prototype.raycast; }, [disableRaycast]);
  useEffect(() => { if (!isMoveRefPickMode && moveRefHover) setMoveRefHover(false); }, [isMoveRefPickMode, moveRefHover]);

  const extrudeHighlightGeometry = useMemo(() => (isFaceExtrudeTarget && hoveredExtrudeGroup !== S.faceExtrudeSelectedFace && faces.length
    ? groupHighlight(faces, faceGroups, hoveredExtrudeGroup) : null), [isFaceExtrudeTarget, hoveredExtrudeGroup, faceGroups, faces, S.faceExtrudeSelectedFace]);
  const extrudeSelectedGeometry = useMemo(() => (isFaceExtrudeTarget && faces.length ? groupHighlight(faces, faceGroups, S.faceExtrudeSelectedFace) : null),
    [isFaceExtrudeTarget, S.faceExtrudeSelectedFace, faceGroups, faces]);
  useAutoDispose(extrudeHighlightGeometry, extrudeSelectedGeometry);
  // Kancalar aşağıdaki erken dönüşlerden ÖNCE: panel gizlenince (çizim izolasyonu, referans / yeniden seçim) kanca sayısı değişirse React sahneyi düşürür.
  const extrudeArmed = useRef(false);   // yüz çekme: sol tuş bu gövdenin yüzünde basıldı (bırakınca seçilir)

  if (!shape.geometry) return null;
  if (isRepickHidden || isRefHidden) return null;
  // Yüz çiziminde izolasyon (DraftView): yalnız hedef panel çizilir; gövde yüzüne çizimde tüm paneller gizlenir.
  if (draftIso && draftIso.targetId !== shape.id) return null;
  // Gövde adımı düzenlenirken (izolasyon kapatılsa da) gövdenin panelleri çizilmez: yalnız çizgiler görünür; paneller depoda aynen durur.
  if (draftBodyEdit && shape.parameters?.parentShapeId === draftBodyEdit) return null;

  // Çizim hedefi panel dolgusuz, yalnız kenarlarla çizilir (çizim ve düğümler kaybolmasın); yüz seçimi kendi ışınıyla çalışır.
  const isDraftTarget = !!draftIso && draftIso.targetId === shape.id;
  const isWireframe = S.viewMode === ViewMode.WIREFRAME || isDraftTarget;
  const isXray = S.viewMode === ViewMode.XRAY && !isDraftTarget;
  const moveRefCss = isMoveRefTargetPanel ? '#15803d' : REF_COLORS.selectedCss;
  // MODÜL SEÇİLİ (Modül kipi, araç yok, parça seçili değil): dolabın bütün panelleri blok olarak boyanır. Malzeme paneli açıkken renkler bozulmasın diye yok.
  const toolOn = S.faceExtrudeMode || S.panelMoveMode || S.panelRotateMode || anyPick || S.plinthPickMode || !!rp;
  const hostSelected = isParentSelected || (!!S.selectedShapeId && !!parentShapeId && drawerUnitHost(shapeById(parentShapeId)) === S.selectedShapeId);
  const isBlockSel = hostSelected && !S.panelSelectMode && !toolOn && !matOpen && S.viewMode !== ViewMode.RENDER && S.selectedPanelRow === null
    && !S.selectedPanelGroupId && !S.selectedDoorGroupId && !S.selectedBackGroupId;
  const isHoverPanel = (panelHover || through === 'hover') && S.panelSelectMode && !toolOn && !isPanelRowSelected && S.viewMode !== ViewMode.RENDER;
  const tone = isXray ? xrayTone(xrayKey.slice(0, xrayKey.lastIndexOf('|')), xrayKey.slice(xrayKey.lastIndexOf('|') + 1)) : null;
  const edgeColorRaw = moveRefHighlight ? moveRefCss : isDoorBoundPanel ? DOOR_COLORS.boundEdge : isSelected ? PANEL_COLORS.selected.shapeEdge
    : isPanelRowSelected && isWireframe ? PANEL_SELECT.edge : isGhost ? EXTRUDE_XRAY_EDGE : isBlockSel && isWireframe ? MODULE_SELECT.edge : isHoverPanel ? PANEL_HOVER.edge : PANEL_COLORS.edge.default;
  // Wireframe: tek renk; X-ray: katmanın koyu tonu — ikisinde de seçim / vurgu kendi rengini korur.
  const edgeColor = isDraftTarget ? PANEL_COLORS.edge.default : edgeColorRaw !== PANEL_COLORS.edge.default ? edgeColorRaw : isWireframe ? WIRE_COLOR : tone ? tone.edge : edgeColorRaw;
  const edgeWidth = moveRefHighlight ? EDGE_LINE_WIDTH + 0.9 : isDoorBoundPanel ? EDGE_LINE_WIDTH + 1.1 : isSelected ? EDGE_LINE_WIDTH + 0.7
    : isPanelRowSelected && isWireframe ? EDGE_LINE_WIDTH + PANEL_SELECT.edgeExtra : EDGE_LINE_WIDTH;
  // Seçim dolguyu boyamaz (bkz. SELECT_LINE); yalnız imlecin altındaki aday hafifçe tonlanır.
  const baseColor = tone ? tone.fill : surfaceColor;
  const panelColor = !moveRefHighlight && isHoverPanel ? tintedPanelColor(baseColor, PANEL_HOVER.mix) : baseColor;
  // Açılış işareti her kapakta görünür; kapaklar saydamlaştığı modlarda (kapak seçme/ref, X-ray hedef dışı) gizlenir.
  const showSwing = !!virtualFaceId && isDoorPanel(shape) && !isGhost && !isDraftTarget;

  const handleClick = (e: any) => {
    e.stopPropagation();
    if (S.volumePickMode || S.doorPickMode || S.backPickMode || S.plinthPickMode) return;   // HACİM / KAPAK / ARKALIK / BAZA SEÇME: tıklama araca aittir
    if (S.doorRefPickGroupId) {
      if (virtualFaceId) { const ids = splitDoorAtPanel(S.doorRefPickGroupId, virtualFaceId); if (ids.length) S.setDoorRefPickGroupId(null); }
      return;
    }
    if (S.backRefPickGroupId) {
      if (virtualFaceId) { const ids = splitBackAtPanel(S.backRefPickGroupId, virtualFaceId); if (ids.length) S.setBackRefPickGroupId(null); }
      return;
    }
    // Taşıma modu: hedef panel canvas seviyesinde seçilir (MoveRefPanelPicker).
    if (S.panelMoveMode) return;
    // Extrude / hacim / döndürme referansı: tıklanan panel yalnız bırakılır (yüzü RefIsolatePicker'da seçilir).
    if (rp && rp.tool !== 'move') { if (isMoveRefPickMode) pickRefPanelFromEvent(e, rp); return; }
    if (S.panelRotateMode) return;
    if (S.faceExtrudeMode) return;
    // Body modunda panel tıklansa da tüm blok seçilir; panel satırı yalnız Panel modunda yazılır.
    // Dolaba yerleşmiş çekmece kasasının paneli: dolabın kendisi seçilir (kasa kütüphaneden düzenlenir).
    const host = parentShapeId ? drawerUnitHost(shapeById(parentShapeId)) : null;
    if (host) { if (S.selectedShapeId !== host) S.selectShape(host); S.selectSecondaryShape(null); return; }
    const targetId = parentShapeId ? parentShapeId : shape.id;
    if (S.selectedShapeId !== targetId) S.selectShape(targetId);
    // Çekmece atölyesinin kendi parça listesi var: orada tıklama eskisi gibi yalnız o paneli seçer.
    if (S.panelSelectMode && parentShapeId && virtualFaceId && !useAppStore.getState().drawerEdit) pickPanelsAt(e, parentShapeId, virtualFaceId);
    else if (S.panelSelectMode && parentShapeId) S.setSelectedPanelRow(virtualFaceId ? `vf-${virtualFaceId}` : null, parentShapeId);
    else if (parentShapeId) S.setSelectedPanelRow(null);
    S.selectSecondaryShape(null);
  };

  const meshEvents = {
    onClick: handleClick,
    onDoubleClick: (e: any) => { e.stopPropagation(); if (parentShapeId && !pickingPanels()) enterBodyEdit(drawerUnitHost(shapeById(parentShapeId)) ?? parentShapeId); },
    onPointerOver: (e: any) => {
      if (isMoveRefPickMode) { e.stopPropagation(); setMoveRefHover(true); }
      else if (S.panelSelectMode && !toolOn && e.pointerType !== 'touch') { e.stopPropagation(); setPanelHover(true); }   // Panel kipi: tıklanınca seçilecek panel önceden belli olur
    },
    onPointerOut: () => { if (moveRefHover) setMoveRefHover(false); if (panelHover) setPanelHover(false); },
    onContextMenu: (e: any) => { if (isMoveRefPickMode || isMoveRefTargetPanel) e.stopPropagation(); },
  };
  const moveRefEmissive = isMoveRefTargetPanel ? '#22c55e' : REF_COLORS.hoverCss;
  const emissive = moveRefHighlight ? moveRefEmissive : isDoorBoundPanel ? DOOR_COLORS.boundEmissive : isXray ? '#000000' : '#2a2a2a';
  const emissiveIntensity = moveRefHighlight ? (isMoveRefTargetPanel ? 1.0 : 0.8) : isDoorBoundPanel ? 0.55 : 1;
  const xrayOpacity = moveRefHighlight ? (isMoveRefTargetPanel ? 0.5 : 0.6) : isPanelRowSelected ? 0.5 : XRAY_MODE_PANEL_OPACITY;
  const opacity = (isXray ? xrayOpacity : isMoveRefHovered ? 0.9 : isGhost ? XRAY_PANEL_OPACITY : isMoveRefTargetPanel ? 0.55 : 1) * (isXray ? 1 : ym?.opacity ?? 1);
  const matSeeThrough = !!ym && ym.opacity < 1;
  // Seçim / vurgu tonu olmadan görünüşü: aday resimleri paneli gerçek rengiyle çizer (ModuleTools › PieceShots).
  const plainMesh = { plain: { color: baseColor, emissive: isXray ? '#000000' : '#2a2a2a', opacity: isXray ? XRAY_MODE_PANEL_OPACITY : ym?.opacity ?? 1 } };
  const plainEdge = { ...RT_EDGE, plain: { color: isWireframe ? WIRE_COLOR : tone ? tone.edge : PANEL_COLORS.edge.default } };
  // Seçili panel dolu görünümde öndekilerin arkasından da görünür (bkz. SEE).
  const seeThrough = isPanelRowSelected && S.viewMode === ViewMode.SOLID && !isDraftTarget && !isGhost && !moveRefHighlight && !matSeeThrough && !rp && !anyPick && !S.plinthPickMode;
  const matKey = `${matTex && !tone ? 'tx' : 'pl'}${matNrm && !tone ? 'n' : ''}`;
  const edgeLine = (xray: boolean) => edgePoints && (
    <Line ref={edgeRef} points={edgePoints} segments color={edgeColor} lineWidth={xray ? edgeWidth + XRAY_EDGE.extra : edgeWidth}
      transparent={xray} opacity={1} depthTest={!xray} depthWrite={!xray}
      {...(!xray && !isWireframe ? { polygonOffset: true, polygonOffsetFactor: EDGE_OFFSET_FACTOR, polygonOffsetUnits: EDGE_OFFSET_UNITS } : {})}
      renderOrder={xray ? XRAY_EDGE.order : seeThrough ? SEE.edge : EDGE_RENDER_ORDER} raycast={noRaycast} userData={plainEdge} />
  );

  return (
    <group name={`shape-${shape.id}`} position={parentPos ?? shape.position} rotation={parentRot ?? shape.rotation} scale={parentScale ?? shape.scale}
      userData={isPanelRowSelected && !isGhost && !isDraftTarget ? SEL_UD.panel : SEL_UD.none}>
      <group ref={animRef}>
        {!isWireframe && (
          <mesh ref={meshRef} geometry={formGeo ?? shape.geometry} castShadow={!isXray} receiveShadow={!isXray} userData={plainMesh} {...meshEvents}>
            <meshLambertMaterial key={matKey} ref={rawEdgeRef} color={panelColor} map={tone ? null : matTex} normalMap={tone ? null : matNrm} normalScale={nrmScale} vertexColors emissive={emissive} emissiveIntensity={emissiveIntensity} side={THREE.DoubleSide}
              transparent={isXray || isGhost || moveRefHighlight || matSeeThrough} opacity={opacity} depthWrite={!isXray && !isGhost && !isMoveRefTargetPanel && !matSeeThrough}
              userData={ym ? { rtBase: panelRtMat(ym) } : NO_UD}
              polygonOffset polygonOffsetFactor={MESH_OFFSET} polygonOffsetUnits={MESH_OFFSET} />
          </mesh>
        )}
        {/* Kapak formunun kabartması: aynı ağın üstünde saydam açık / koyu (DoorForms.panelFormGeometry) — yalnız dolu görünümde. */}
        {formGeo && !isWireframe && !isXray && !isGhost && (
          <mesh geometry={formGeo.userData.relief} raycast={noRaycast} renderOrder={1} userData={FORM_RELIEF_UD}>
            <meshBasicMaterial vertexColors transparent depthWrite={false} toneMapped={false} opacity={opacity} />
          </mesh>
        )}
        {/* Kapak formunun detay çizgileri (kırıklar, duvar kenarları): tek piksel, belli belirsiz — model kendini hafifçe belli eder. Koyu yüzeyde açık,
            açık yüzeyde koyu. Tel kafeste formun kendisidir (levha çizilmez). Render kipinin kontur katmanı da basar (rtFine). */}
        {formGeo?.userData.lines && !isXray && !isGhost && (
          <lineSegments geometry={formGeo.userData.lines} raycast={noRaycast} renderOrder={2} userData={FORM_LINE_UD}>
            <lineBasicMaterial color={isWireframe ? WIRE_COLOR : formLineTone} transparent opacity={isWireframe ? 0.55 : FORM_LINE.opacity * opacity} depthWrite={false} toneMapped={false} />
          </lineSegments>
        )}
        {edgeLine(isXray)}
        {seeThrough && <>
          <mesh ref={seeLayer} geometry={shape.geometry} raycast={noRaycast} renderOrder={SEE.far} userData={SEE_UD} onBeforeRender={depthFar} onAfterRender={depthBack}>
            <meshBasicMaterial colorWrite={false} depthFunc={THREE.AlwaysDepth} side={THREE.DoubleSide} />
          </mesh>
          <mesh ref={seeLayer} geometry={shape.geometry} raycast={noRaycast} renderOrder={SEE.depth} userData={SEE_UD}>
            <meshBasicMaterial colorWrite={false} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={MESH_OFFSET} polygonOffsetUnits={MESH_OFFSET} />
          </mesh>
          <mesh ref={seeLayer} geometry={shape.geometry} receiveShadow raycast={noRaycast} renderOrder={SEE.face} userData={SEE_UD}>
            <meshLambertMaterial key={matKey} ref={rawEdgeRef} color={panelColor} map={matTex} normalMap={matNrm} normalScale={nrmScale} vertexColors emissive={emissive} emissiveIntensity={emissiveIntensity} side={THREE.DoubleSide}
              blending={THREE.CustomBlending} blendSrcAlpha={THREE.OneFactor} blendDstAlpha={THREE.OneMinusSrcAlphaFactor} opacity={1 - SEE.veil} depthWrite={false} />
          </mesh>
        </>}
        {(through === 'hover' || (through === 'on' && isWireframe)) && !toolOn && S.viewMode !== ViewMode.RENDER && <>
          {through === 'hover' && <mesh geometry={shape.geometry} raycast={noRaycast} renderOrder={XRAY_EDGE.order + 2} userData={PICK_THROUGH}>
            <meshBasicMaterial color={PANEL_SELECT.through.line} transparent opacity={PANEL_SELECT.through.hoverFill} depthTest={false} depthWrite={false} toneMapped={false} />
          </mesh>}
          {edgePoints && <Line points={edgePoints} segments color={PANEL_SELECT.through.line} lineWidth={PANEL_SELECT.through.width} transparent depthTest={false} depthWrite={false} renderOrder={XRAY_EDGE.order + 3} raycast={noRaycast} userData={PICK_THROUGH} />}
        </>}
        {showSwing && <DoorSwingMark geometry={shape.geometry} vfId={virtualFaceId} active={isPanelRowSelected} mono={isWireframe ? WIRE_COLOR : tone ? tone.edge : undefined} />}

        {isFaceExtrudeTarget && (
          <>
            <mesh geometry={shape.geometry} renderOrder={10} {...faceHoverEvents(faceGroups, setHoveredExtrudeGroup, planarGroupOfFace)}
              onPointerDown={(e: ThreeEvent<PointerEvent>) => { if (e.button === 0) { e.stopPropagation(); extrudeArmed.current = true; } }}
              onPointerUp={(e: ThreeEvent<PointerEvent>) => {   // BIRAKINCA seçer; sürüklendiyse buraya gelmez (events.filter) — bkz. Geometry › TIK ≠ SÜRÜKLEME
                if (e.button !== 0 || !extrudeArmed.current) return;
                extrudeArmed.current = false;
                e.stopPropagation();
                const gi = planarGroupOfFace(faceGroups, e.faceIndex);
                if (gi === -1) return;
                S.setFaceExtrudeSelectedFace(gi);
                setHoveredExtrudeGroup(gi);
                const lp = localPointOf(e, shape);
                if (lp) S.setFaceExtrudeClickPoint(lp);
              }}>
              <HitMaterial />
            </mesh>
            {extrudeHighlightGeometry && (
              <mesh geometry={extrudeHighlightGeometry} renderOrder={11}>
                <OverlayMat color={SEL_COLORS.extrudeHover} opacity={SEL_COLORS.extrudeHoverOpacity} />
              </mesh>
            )}
            {extrudeSelectedGeometry && (
              <>
                <mesh geometry={extrudeSelectedGeometry} renderOrder={12}>
                  <OverlayMat color={SEL_COLORS.extrudeActive} opacity={SEL_COLORS.extrudeActiveOpacity} />
                </mesh>
                <FaceOutline geometry={extrudeSelectedGeometry} color={SEL_COLORS.extrudeEdge} width={SEL_COLORS.extrudeEdgeWidth} />
              </>
            )}
          </>
        )}

      </group>
    </group>
  );
});

PanelDrawing.displayName = 'PanelDrawing';

function useFaceGroups(geometry: THREE.BufferGeometry | undefined, onChange?: () => void) {
  const [faces, setFaces] = useState<FaceData[]>([]);
  const [groups, setGroups] = useState<CoplanarFaceGroup[]>([]);
  const uuid = geometry?.uuid || '';
  useEffect(() => {
    if (!geometry) return;
    const r = getFacesAndGroups(geometry);
    setFaces(r.faces); setGroups(r.groups);
    onChange?.();
  }, [geometry, uuid]);
  return { faces, groups };
}

function useShapeMatrices(shape: any) {
  const p = shape.position, r = shape.rotation, s = shape.scale;
  const localToWorld = useMemo(() => getShapeMatrix(shape), [p[0], p[1], p[2], r[0], r[1], r[2], s[0], s[1], s[2]]);
  const worldToLocal = useMemo(() => localToWorld.clone().invert(), [localToWorld]);
  return { localToWorld, worldToLocal };
}

const highlightMat = (color: number, opacity: number, offset = -2, depthTest = false) => (
  <meshBasicMaterial color={color} transparent opacity={opacity} side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={offset} polygonOffsetUnits={offset}
    depthTest={depthTest} />
);

export function confirmBodyPanelPlacement(vf: VirtualFace | null | undefined): void {
  const st = useAppStore.getState();
  if (!vf) return;
  const name = st.placementName.trim();
  // Gövde paneli varsayılan kapak + arkalık sınırıdır (satırdan kapatılır); var olan gruplar sonraki rebuild'de devralır.
  // Eğri yüz paneli sınır başlamaz (sınır kutusu köşe bloğu gibi davranırdı).
  // Şeritte seçilen bağlayıcı (grup başına) panelin kendi seçimi olur; seçilmemişse panel gövdenin / grubun varsayılan setini izler.
  const conn = Object.keys(st.placementConnectorSets).length ? { connectorSets: { ...st.placementConnectorSets } } : {};
  const bound = { ...vf, doorBound: vf.doorBound ?? !vf.curved, backBound: vf.backBound ?? !vf.curved, ...conn };
  // Şeritte elle seçilen tip yalnız otomatikten farklıysa yazılır (yoksa panel konumunu izler).
  const type = placementTypeFor(vf, st.placementPanelType), typed = type ? { ...bound, panelType: type } : bound;
  // SERBEST PANEL + yazılmış ad: ad panelin değil ROLÜN adıdır — o adla yeni rol ("Free panel"in kopyası) oluşur, panel onu taşır ve satırı
  // açılır: bandı ve bağlayıcısı hemen orada tanımlanır (Assembly › FreeRoleRules).
  if (name && (type ?? panelTypeChoice({ ...vf, panelType: undefined }, st)?.auto) === 'free') {
    void namedFreeRole(name).then(id => {
      const now = useAppStore.getState();
      now.addVirtualFace({ ...bound, panelType: id ?? 'free' });
      now.setRaycastMode(false);
      now.setSelectedPanelRow(`vf-${vf.id}`, vf.shapeId);
    });
    return;
  }
  st.addVirtualFace(name ? { ...typed, description: name } : typed);
  st.setRaycastMode(false);
}

interface PendingPreview { geo: THREE.BufferGeometry; edgeGeo: THREE.BufferGeometry; virtualFace: VirtualFace }

/** ÜST ÜSTE PANEL isteği: yüzün `depth` mm içindeki düzlem (altındaki panelin iç yüzü); altındaki panel bölgede yok sayılır. */
export interface StackSpec {
  depth: number; baseVfId: string; basePanelId: string;
  /** Eğimli taban: düzlem = tabanın büyük yüzü (`face` verilmezse boşluğa bakan). */
  onPanel?: any; face?: CoplanarFaceGroup;
  /** Arkalığın önü: derinlik her regen'de arkalık + önündeki katmanlardan yeniden okunur (VF.stackOnBack). */
  onBack?: boolean;
  /** Ayağın üstü: derinlik her regen'de baza setinin üst yüzünden okunur (VF.stackOnPlinthId). */
  onPlinth?: string;
}
/** Tıklanan yüzün serbest bölgesi ve VF'si: bölge tek kaynaktan (computeFreeRegionLocal), yerel uzayda. */
export function buildFacePreview(
  clickWorld: THREE.Vector3, group: CoplanarFaceGroup, faces: FaceData[], worldToLocal: THREE.Matrix4,
  shapeId: string, geometry?: THREE.BufferGeometry, childPanels: any[] = [], stack?: StackSpec
): PendingPreview | null {
  const clickOnFace = clickWorld.clone().applyMatrix4(worldToLocal);
  const faceContour = computeFaceComponentContour(faces, group.faceIndices, clickOnFace, group.normal);
  if (!faceContour) return null;
  let contour = faceContour, corners = faceContour.corners, clickLocal = clickOnFace;
  let nrm = group.normal.clone().normalize();
  if (stack?.onPanel) {
    // Eğimli taban: düzlem tabanın iç büyük yüzü; tık o düzleme izdüşer, VF normali tabana doğru.
    const inner = stack.face ? { faces: getFacesAndGroups(stack.onPanel.geometry).faces, group: stack.face }
      : panelInnerBigFace(stack.onPanel, clickOnFace.clone().addScaledVector(nrm, -200));
    if (!inner) return null;
    const nIn = inner.group.normal.clone().normalize();
    const seed = clickOnFace.clone().sub(nIn.clone().multiplyScalar(clickOnFace.clone().sub(inner.group.center).dot(nIn)));
    const c = computeFaceComponentContour(inner.faces, inner.group.faceIndices, seed, nIn);
    if (!c) return null;
    contour = c; corners = c.corners; clickLocal = seed; nrm = nIn.clone().multiplyScalar(-1);
  } else if (stack) {
    const shift = nrm.clone().multiplyScalar(-stack.depth);
    corners = faceContour.corners.map(c => c.clone().add(shift));
    clickLocal = clickOnFace.clone().add(shift);
  }
  // Yığındaki paneller kardeş değil; düzlemi aşanlar delen-engel. Arkalık damgası gerçek parçasıyla sınanır (bolluk bölgeyi silmesin).
  const stackPlane = clickLocal.dot(nrm.clone().multiplyScalar(-1));
  const realOf = (p: any) => (isBackPanel(p) ? shapeById(p.id) ?? p : p);
  // (bükülmüş komşusuna oturtulmuş panel düz haliyle damgalar — motorla aynı kural, bkz. PanelEngine.flatStampPanel)
  const siblings = stack
    ? childPanels.filter(p => !panelBehindStackPlane(realOf(p), nrm, stackPlane)).map(p => ({ ...flatStampPanel(p), __pierceObstacle: true }))
    : childPanels.map(flatStampPanel);
  // Eğri yüz paneli bölge damgalamaz (motorla aynı kural: komşusuyla katı düzeyinde kesişir).
  const region = computeFreeRegionLocal(corners, nrm, clickLocal, siblings.filter(p => panelStampsRegions(p, shapeById(shapeId))), worldToLocal, shapeId);
  if (!region) return null;
  const { u, v, planeN, uMin, vMin, cw, ch, nx, ny, reach, touchingSiblingIds } = region;
  const to3D = (px: number, py: number) => new THREE.Vector3().addScaledVector(u, px).addScaledVector(v, py).addScaledVector(nrm, planeN);
  const pos: number[] = [], epos: number[] = [];
  // Vurgu = erişilen serbest alanın KESİN dış çizgisi (yay kenarı, sivri uç basamaksız). Yazılamıyorsa (ortada ada iz) ızgara hücreleri.
  const outline = freeRegionOutline(region);
  if (outline) {
    const P3 = outline.map(q => to3D(q.x, q.y)), tri = earClipTriangulate(outline);
    for (const k of tri) pos.push(P3[k].x, P3[k].y, P3[k].z);
    P3.forEach((a, k) => { const b = P3[(k + 1) % P3.length]; epos.push(a.x, a.y, a.z, b.x, b.y, b.z); });
  }
  if (!pos.length) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!reach[j * nx + i]) continue;
    const x0 = uMin + i * cw, x1 = x0 + cw, y0 = vMin + j * ch, y1 = y0 + ch;
    const p00 = to3D(x0, y0), p10 = to3D(x1, y0), p11 = to3D(x1, y1), p01 = to3D(x0, y1);
    for (const q of [p00, p10, p11, p00, p11, p01]) pos.push(q.x, q.y, q.z);
    const bnd: Array<[THREE.Vector3, THREE.Vector3]> = [];
    if (i === 0 || !reach[j * nx + i - 1]) bnd.push([p00, p01]);
    if (i === nx - 1 || !reach[j * nx + i + 1]) bnd.push([p10, p11]);
    if (j === 0 || !reach[(j - 1) * nx + i]) bnd.push([p00, p10]);
    if (j === ny - 1 || !reach[(j + 1) * nx + i]) bnd.push([p01, p11]);
    for (const [a, b] of bnd) epos.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.computeVertexNormals();
  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(epos), 3));

  const localNormal = nrm;   // eğimli tabanda VF normali taban yüzünün tersidir (gövde yüzü değil)
  // Merkez = TIKLANAN nokta (bileşen merkezi değil): aynı yüzdeki iki VF ayrışır, kardeş kesimi doğru tarafı tutar.
  const anchor = to3D(region.anchor.x, region.anchor.y);
  const virtualFace: VirtualFace = {
    id: genId('vf'), shapeId,
    normal: [localNormal.x, localNormal.y, localNormal.z],
    center: [clickLocal.x, clickLocal.y, clickLocal.z],
    vertices: region.polygon.map(p2 => { const c = to3D(p2.x, p2.y); return [c.x, c.y, c.z] as [number, number, number]; }),
    description: '', hasPanel: false, parentFaceShape: true, touchingSiblingIds,
    // Taraf sözleşmesi doğuştan kilitli: regen STORED-WINS birleştirir, bir daha değişmez.
    sideRelations: region.sideRelations,
    faceGroupDescriptor: geometry ? createFaceDescriptor(faces[contour.seedFi], geometry) : undefined,
    ...(stack ? {
      stackDepth: stack.depth, stackBaseVfId: stack.baseVfId,
      ...(stack.onPanel ? { stackOnPanel: true } : {}), ...(stack.onBack ? { stackOnBack: true } : {}),
      ...(stack.onPlinth ? { stackOnPlinthId: stack.onPlinth } : {}),
    } : {}),
    ...({ regionAnchor: [anchor.x, anchor.y, anchor.z] } as any),
  };
  return { geo, edgeGeo, virtualFace };
}

/** Tıklanan / üzerinde durulan üçgenin girdiği yüz zinciri (yoksa null): eğri üçgende kendi zinciri; DÜZ üçgende yalnız o düz yüz en yakın eğri
 *  yüzün zincirindeyse (iki yayın arasındaki dar düz parça). `memo` (fare gezerken): zincir ağ başına bir kez okunur — her fare adımında kesit
 *  çizgisi yeniden yürünmez; dönen zincirin üçgenleri doğrudur, tohumu / dikişi ilk bakılan noktaya göredir (tıkta memo'suz çağrılır). */
const _hoverChains = new WeakMap<THREE.BufferGeometry, Map<number, CurvedChain | null>>();
function curvedChainOfFace(geometry: THREE.BufferGeometry, faceIndex: number, pointLocal: THREE.Vector3, memo = false): CurvedChain | null {
  const brep = geometry.userData?.brep as { tri?: ArrayLike<number>; curved?: ArrayLike<unknown> } | undefined;
  if (!brep?.tri || !brep.curved || faceIndex < 0 || faceIndex >= brep.tri.length) return null;
  let seen = memo ? _hoverChains.get(geometry) : undefined;
  if (memo && !seen) { seen = new Map(); _hoverChains.set(geometry, seen); }
  const had = seen?.get(faceIndex);
  if (had !== undefined) return had;
  const sid = brep.tri[faceIndex], ch = curvedChainAt({ geometry }, [pointLocal.x, pointLocal.y, pointLocal.z], brep.curved[sid] ? faceIndex : undefined);
  const res = ch && ch.sids.has(sid) && ch.tris.includes(faceIndex) ? ch : null;
  if (seen) {
    if (res) for (const t of res.tris) seen.set(t, res);
    else if (brep.curved[sid]) seen.set(faceIndex, null);   // aynı silindirin başka yaması zincirde olabilir → yalnız bu üçgen
    else for (let t = 0; t < brep.tri.length; t++) if (brep.tri[t] === sid && !seen.has(t)) seen.set(t, null);   // düz yüz tek parçadır: zinciri yok
  }
  return res;
}
/** Eğri yüzü bölebilen kardeşler: düz levhalar (dikme / raf / gövde paneli). Kapak, arkalık ve eğri panel bölmez. */
const curvedFaceSplitters = (panels: Shape[]): SlabFrame[] =>
  panels.filter(p => !isDoorPanel(p) && !isBackPanel(p)).map(slabFrameOf).filter((f): f is SlabFrame => !!f);
/** Eğri yüz adayı: vurgu yüzün TIKLANAN parçası (yüzü boydan boya kesen kardeş levhalar onu böler — Geometry.curvedFacePart; kesen yoksa tamamı);
 *  VF `curved`, merkezi = tık (motor kesimlerden sonra o noktadaki parçayı tutar). Panel yüzün içe kalınlaştırılmışı; bölge çözülmez, katı
 *  düzeyinde sıraya göre kesişir. */
export function buildCurvedFacePreview(
  clickWorld: THREE.Vector3, group: CoplanarFaceGroup, faces: FaceData[], worldToLocal: THREE.Matrix4, shapeId: string, geometry?: THREE.BufferGeometry,
  childPanels: Shape[] = [], /** tıklanan üçgen (eğri yüzdeyse zincirin tohumu) */ seedTri?: number,
): PendingPreview | null {
  const clickLocal = clickWorld.clone().applyMatrix4(worldToLocal);
  const nrm = group.normal.clone().normalize();
  // ZİNCİR: teğet süren eğri komşular + aralarındaki düz parçalar tıklanan yüzle TEK paneldir (DoorService.curvedChainAt).
  const chain = geometry ? curvedChainAt({ geometry }, [clickLocal.x, clickLocal.y, clickLocal.z], seedTri) : null;
  const contour = computeFaceComponentContour(faces, chain?.tris ?? group.faceIndices, clickLocal, nrm);
  if (!contour) return null;
  // Çıpa yüzeyde: tık (üçgen merkezi değil — silindir ağında üçgen yüzü boydan boya geçer, merkezi tıkın yerini söylemez).
  // Zincirde çıpa TIKLANAN EĞRİ yüzde kalır (aradaki düz parçaya tıklanmışsa en yakın yeri): panel yüzünü çıpadan bulur (matchCurvedFaceGroup).
  const own = chain ? new Set(group.faceIndices) : null, onSeed = own ? contour.comp.filter(fi => own.has(fi)) : contour.comp;
  const anchor = closestPointOnFaces(faces, onSeed.length ? onSeed : contour.comp, clickLocal) ?? faces[contour.seedFi].center;
  const slabs = curvedFaceSplitters(childPanels);
  const part = slabs.length ? curvedFacePart(faces, contour.comp, anchor, slabs) : null;
  let geo: THREE.BufferGeometry, edgeGeo: THREE.BufferGeometry;
  if (part?.split && part.soup.length >= 9) {
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(part.soup, 3));
    geo.computeVertexNormals();
    edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(part.edges, 3));
  } else {
    const epos: number[] = [];
    for (const e of contour.boundary) epos.push(e.a.x, e.a.y, e.a.z, e.b.x, e.b.y, e.b.z);
    edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(epos), 3));
    geo = createFaceHighlightGeometry(faces, contour.comp);
  }
  const virtualFace: VirtualFace = {
    id: genId('vf'), shapeId, curved: true, ...(chain ? { chain: true } : {}),
    normal: [nrm.x, nrm.y, nrm.z], center: [anchor.x, anchor.y, anchor.z],
    vertices: contour.corners.map(c => [c.x, c.y, c.z] as [number, number, number]),
    description: '', hasPanel: false, parentFaceShape: true, touchingSiblingIds: [], sideRelations: {},
    faceGroupDescriptor: geometry ? createFaceDescriptor({ ...faces[contour.seedFi], center: anchor }, geometry) : undefined,
  };
  return { geo, edgeGeo, virtualFace };
}

const RAYCAST_COLORS = {
  previewFill: SEL_COLORS.active, previewEdge: SEL_COLORS.edge, hoverEmpty: SEL_COLORS.hover, hoverHasVF: SEL_COLORS.muted, vfFill: 0x38bdf8, vfEdge: 0x0369a1,
};

function buildSurfaceMeshes(vf: VirtualFace): { geo: THREE.BufferGeometry; edgeGeo: THREE.BufferGeometry } | null {
  if (vf.vertices.length < 3) return null;
  const corners = vf.vertices.map(v => new THREE.Vector3(v[0], v[1], v[2]));
  const normal = new THREE.Vector3(...vf.normal).normalize();
  const { u: uAxis, v: vAxis } = getFacePlaneAxes(normal);
  const origin = corners[0];
  const projected2D = corners.map(c => { const d = new THREE.Vector3().subVectors(c, origin); return { x: d.dot(uAxis), y: d.dot(vAxis) }; });
  let area = 0;
  for (let i = 0; i < projected2D.length; i++) {
    const a = projected2D[i], b = projected2D[(i + 1) % projected2D.length];
    area += a.x * b.y - b.x * a.y;
  }
  if (area < 0) { projected2D.reverse(); corners.reverse(); }
  const triIndices = earClipTriangulate(projected2D);
  const positions = new Float32Array(triIndices.length * 3);
  triIndices.forEach((ti, i) => corners[ti].toArray(positions, i * 3));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  const edgeVerts: number[] = [];
  corners.forEach((a, i) => { const b = corners[(i + 1) % corners.length]; edgeVerts.push(a.x, a.y, a.z, b.x, b.y, b.z); });
  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(edgeVerts), 3));
  return { geo, edgeGeo };
}


export const VirtualFaceOverlay: React.FC<{ shape: any }> = ({ shape }) => {
  const { virtualFaces, setSelectedPanelRow, panelSelectMode } = useStoreFields('virtualFaces', 'setSelectedPanelRow', 'panelSelectMode');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const shapeFaces = useMemo(() => virtualFaces.filter(f => f.shapeId === shape.id && !f.hasPanel && !f.plinthId), [virtualFaces, shape.id]);
  const meshes = useMemo(() => shapeFaces.map(vf => { const r = buildSurfaceMeshes(vf); return r ? { id: vf.id, vf, ...r } : null; })
    .filter(Boolean) as Array<{ id: string; vf: VirtualFace; geo: THREE.BufferGeometry; edgeGeo: THREE.BufferGeometry }>, [shapeFaces]);
  // Yüz kaplamaları her VF değişiminde yeniden kurulur: eskiler GPU'dan bırakılır (yoksa her yeniden üretimde birikiyordu).
  useEffect(() => () => meshes.forEach(m => { m.geo.dispose(); m.edgeGeo.dispose(); }), [meshes]);
  if (meshes.length === 0) return null;
  return (
    <>
      {meshes.map((surface) => (
        <React.Fragment key={surface.id}>
          <mesh geometry={surface.geo}
            onClick={(e) => { e.stopPropagation(); if (panelSelectMode) setSelectedPanelRow(`vf-${surface.vf.id}`, shape.id); }}
            onPointerOver={(e) => { e.stopPropagation(); setHoveredId(surface.id); }}
            onPointerOut={(e) => { e.stopPropagation(); setHoveredId(null); }}>
            {highlightMat(RAYCAST_COLORS.vfFill, hoveredId === surface.id ? 0.55 : 0.30)}
          </mesh>
          <lineSegments geometry={surface.edgeGeo}>
            <lineBasicMaterial color={RAYCAST_COLORS.vfEdge} linewidth={2} depthTest={false} transparent opacity={0.85} />
          </lineSegments>
        </React.Fragment>
      ))}
    </>
  );
};

/** Gövde paneli değil: iç panel (raf/dikme), kapak ya da arkalık. */
const isSpecialPanel = (p: any) => isInteriorPanel(p) || isDoorPanel(p) || isBackPanel(p);
type FaceCandidate = { index: number; depth: number; hitPoint: THREE.Vector3; stack?: StackSpec };

export const FaceRaycastOverlay: React.FC<{ shape: any; allShapes?: any[] }> = ({ shape, allShapes = [] }) => {
  const { raycastMode, virtualFaces, setSelectedPanelRow, setRaycastPendingVf, plinthSets } = useStoreFields('raycastMode', 'virtualFaces', 'setSelectedPanelRow',
    'setRaycastPendingVf', 'plinthSets');
  const [hoveredGroupIndex, setHoveredGroupIndex] = useState<number | null>(null);
  /** Fare bir panelin ÜZERİNDEYKEN (yüz orada panelle örtülü) o panel vurgulanır; tık o yüzün en yakın boşluğunu aday yapar. */
  const [hoverCover, setHoverCover] = useState<{ id: string; geometry: THREE.BufferGeometry } | null>(null);
  const hoverProbeRef = useRef<{ gi: number; point: THREE.Vector3 } | null>(null);
  const [pending, setPending] = useState<PendingPreview | null>(null);
  const lastClickRef = useRef<{ point: THREE.Vector3; groupIndex: number; cycleIndex: number } | null>(null);
  const shapeVirtualFaces = useMemo(() => virtualFaces.filter(vf => vf.shapeId === shape.id && !vf.plinthId), [virtualFaces, shape.id]);
  const effGeometry: THREE.BufferGeometry = shape.geometry;
  const { localToWorld, worldToLocal } = useShapeMatrices(shape);
  const normalMatrix = useMemo(() => new THREE.Matrix3().getNormalMatrix(localToWorld), [localToWorld]);
  const { faces, groups: faceGroups } = useFaceGroups(effGeometry, () => { setPending(null); lastClickRef.current = null; });
  useEffect(() => {
    if (raycastMode) return;
    setHoveredGroupIndex(null); setHoverChain(null); setHoverCover(null); hoverProbeRef.current = null; setPending(null); lastClickRef.current = null;
  }, [raycastMode]);
  useEffect(() => { setRaycastPendingVf(pending ? pending.virtualFace : null); }, [pending]);
  // İç paneller de girer (yeni panel sırada SONRA → mevcutlar onu basar); kapaklar/arkalıklar engel değildir.
  const childPanels = useMemo(() => childPanelsOf(shape.id, allShapes).filter(p => !isDoorPanel(p) && !isBackPanel(p)), [allShapes, shape.id]);
  // Bölge önizlemesi: iç arkalık parçaları da basar (yeni panel sırada en sonda → arkalığa kadar yerleşir; motorla aynı kural).
  const regionSiblings = useMemo(() => [
    ...childPanels, ...childPanelsOf(shape.id, allShapes).filter(isBackPanel).map(backPreviewStamp).filter((x): x is NonNullable<typeof x> => !!x),
  ], [childPanels, allShapes, shape.id]);
  // Arkalığın önü: arkalık parçaları + önlerine yığılabilen gövde panelleri (katmanlar).
  const backPanels = useMemo(() => childPanelsOf(shape.id, allShapes).filter(isBackPanel), [allShapes, shape.id]);
  const stackLayers = useMemo(() => childPanels.filter(p => !isSpecialPanel(p) && !panelHasRotation(p)), [childPanels]);
  const groupHasVirtualFace = useCallback((gi: number): boolean => {
    if (gi < 0 || gi >= faceGroups.length || shapeVirtualFaces.length === 0) return false;
    const gn = faceGroups[gi].normal.clone().normalize(), gc = faceGroups[gi].center;
    return shapeVirtualFaces.some(vf => Math.abs(gn.dot(new THREE.Vector3(...vf.normal).normalize())) >= 0.98
      && Math.abs(new THREE.Vector3(...vf.center).sub(gc).dot(gn)) < 2);
  }, [faceGroups, shapeVirtualFaces]);
  /** Fare bir yüz ZİNCİRİNİN üzerindeyse (teğet süren eğri yüzler + aralarındaki düz parçalar) vurgu zincirin tamamıdır: panel oraya tek parça yerleşir. */
  const [hoverChain, setHoverChain] = useState<CurvedChain | null>(null);
  const hoverHighlightGeometry = useMemo(() => (hoverChain ? createFaceHighlightGeometry(faces, hoverChain.tris) : groupHighlight(faces, faceGroups, hoveredGroupIndex)),
    [hoveredGroupIndex, faceGroups, faces, hoverChain]);
  useAutoDispose(hoverHighlightGeometry);
  const localNormalOf = (gi: number) => faceGroups[gi].normal.clone().normalize();
  const worldNormalOf = (gi: number) => localNormalOf(gi).applyMatrix3(normalMatrix).normalize();
  const inGroup = (fis: number[], fcs: FaceData[], p: THREE.Vector3, toWorld?: THREE.Matrix4) => fis.some(fi => {
    const f = fcs[fi];
    if (!f) return false;
    const [a, b, c] = toWorld ? f.vertices.map(v => v.clone().applyMatrix4(toWorld)) : f.vertices;
    return pointInTriangle3D(p, a, b, c);
  });
  /* Panel üstünden yerleştirme: örtülü vuruşta yüzün tıklanan noktaya en yakın boş noktası tohum olur; yüz doluysa aday yok. */
  const nearestFreePointOnGroup = (gi: number, hitWorld: THREE.Vector3, nW: THREE.Vector3): THREE.Vector3 | null => {
    const group = faceGroups[gi]; if (!group) return null;
    const nL = group.normal.clone().normalize();
    const { u, v } = getFacePlaneAxes(nL);
    const verts = group.faceIndices.flatMap(fi => faces[fi]?.vertices ?? []);
    if (!verts.length) return null;
    let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
    for (const p of verts) {
      const a = p.dot(u), b = p.dot(v);
      if (a < uMin) uMin = a; if (a > uMax) uMax = a; if (b < vMin) vMin = b; if (b > vMax) vMax = b;
    }
    const planeN = verts[0].dot(nL);
    const N = 28, du = (uMax - uMin) / N, dv = (vMax - vMin) / N;
    if (!(du > 0.01) || !(dv > 0.01)) return null;
    let best: THREE.Vector3 | null = null, bestD = Infinity;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const pl = new THREE.Vector3().addScaledVector(u, uMin + (i + 0.5) * du).addScaledVector(v, vMin + (j + 0.5) * dv).addScaledVector(nL, planeN);
      const pw = pl.clone().applyMatrix4(localToWorld);
      const d = pw.distanceTo(hitWorld);
      if (d >= bestD) continue;
      if (!inGroup(group.faceIndices, faces, pl)) continue;
      // Kanallı arkalığın arkası boşluk değildir (panel arkalığın içine girerdi).
      if (backPanels.length && backStackAt(nL, pl, backPanels, [])) continue;
      if (findPanelCoveringPoint(pw, childPanels, nW, pw)) continue;
      best = pw; bestD = d;
    }
    return best;
  };
  const handlePointerMove = (e: any) => {
    if (!raycastMode || faces.length === 0) return;
    e.stopPropagation();
    const gi = groupIndexOfFace(faceGroups, e.faceIndex);
    if (gi === -1) return;
    setHoveredGroupIndex(gi);
    // Örten panel vurgusu: yüz ya da nokta (≥ 8 mm) değişince yeniden bakılır.
    const pt: THREE.Vector3 = e.point.clone();
    const prev = hoverProbeRef.current;
    if (prev && prev.gi === gi && prev.point.distanceTo(pt) < 8) return;
    hoverProbeRef.current = { gi, point: pt };
    setHoverChain(curvedChainOfFace(effGeometry, e.faceIndex ?? -1, pt.clone().applyMatrix4(worldToLocal), true));
    const cover = findPanelCoveringPoint(pt, childPanels, worldNormalOf(gi), pt)
      ?? (backPanels.length ? backStackAt(localNormalOf(gi), pt.clone().applyMatrix4(worldToLocal), backPanels, stackLayers)?.base : null) ?? null;
    setHoverCover(prevC => (!cover ? null
      : prevC && prevC.id === cover.id && prevC.geometry === cover.geometry ? prevC : { id: cover.id, geometry: cover.geometry }));
  };
  // Örten panelin önüne panel: o yüzdeki dönmemiş gövde paneli; derinlik = üst üste duran tüm panellerin en içteki yüzü.
  const stackSpecFor = (cover: any, gi: number, hitWorld: THREE.Vector3): StackSpec | undefined => {
    if (!cover || isSpecialPanel(cover)) return undefined;
    if (panelHasRotation(cover)) {
      const cvf = vfOfPanel(cover); if (!cvf) return undefined;
      const inner = panelInnerBigFace(cover, hitWorld.clone().applyMatrix4(worldToLocal).addScaledVector(localNormalOf(gi), -200));
      if (!inner) return undefined;
      return { depth: 0, baseVfId: cvf.id, basePanelId: cover.id, onPanel: cover, face: inner.group };
    }
    const nL = localNormalOf(gi);
    const k = Math.abs(nL.x) > 0.9 ? 'x' : Math.abs(nL.y) > 0.9 ? 'y' : 'z';
    const hitL = hitWorld.clone().applyMatrix4(worldToLocal);
    const plane = hitL[k];
    let depth = 0, top: any = null;
    for (const p of childPanels) {
      if (isSpecialPanel(p) || panelHasRotation(p)) continue;
      const pvf = vfOfPanel(p); if (!pvf || new THREE.Vector3(...pvf.normal).normalize().dot(nL) < 0.95) continue;
      // Bükülmüş panel DÜZ kutusuyla ölçülür (`_bendBase`): üstüne atılan panel düz derinliğe oturur, sonra bombeyi izler (PanelEngine.bentVfOf).
      // (Bombeli ağın kutusundan ölçülünce derinlik bombe kadar şaşıyordu: içe bombede panel çok içeride, dışa bombede 1 mm açıkta.)
      const fb = p.parameters?._bendBase as { min: number[]; max: number[] } | undefined;
      const bb = fb ? new THREE.Box3(new THREE.Vector3(...fb.min), new THREE.Vector3(...fb.max)) : localBboxOf(p.geometry); if (!bb) continue;
      const inside = (['x', 'y', 'z'] as const).every(a => a === k || (hitL[a] >= bb.min[a] - 0.5 && hitL[a] <= bb.max[a] + 0.5));
      if (!inside) continue;
      const d = Math.abs((nL[k] < 0 ? bb.max[k] : bb.min[k]) - plane);
      if (d > depth) { depth = d; top = p; }
    }
    const tvf = top ? vfOfPanel(top) : undefined;
    return depth > 0.5 && top && tvf ? { depth, baseVfId: tvf.id, basePanelId: top.id } : undefined;
  };
  /** Ayağın üstü: ışın baza setinin üst düzlemini kesiyorsa derinlik döngüsüne aday eklenir (alt yüz setin üstüne kaydırılmış). */
  const bodySets = useMemo(() => plinthSetsOf(shape.id, plinthSets), [plinthSets, shape.id]);
  const plinthTopHits = (cameraPos: THREE.Vector3, clickPoint: THREE.Vector3): FaceCandidate[] => {
    if (!bodySets.length) return [];
    // Alt yüz grubu (normal −Y); çentikli gövdede set merkezine en yakın
    const bottoms = faceGroups.map((g, i) => ({ g, i })).filter(x => x.g.normal.clone().normalize().y < -0.95);
    if (!bottoms.length) return [];
    const rayDir = clickPoint.clone().sub(cameraPos).normalize();
    const oL = cameraPos.clone().applyMatrix4(worldToLocal);
    const dL = clickPoint.clone().applyMatrix4(worldToLocal).sub(oL).normalize();
    const out: FaceCandidate[] = [];
    for (const ps of bodySets) {
      const b = plinthBoxOf(ps);
      const depth = b.max[1] - b.min[1];
      if (!(depth > 0.5) || Math.abs(dL.y) < 1e-6) continue;
      const tL = (b.max[1] - oL.y) / dL.y; if (tL < 0) continue;
      const hL = oL.clone().addScaledVector(dL, tL);
      // Setin üstü bölge şeklindedir (L / çentik): vuruş bölge kutularından birinin x/z kapsamında olmalı
      if (!plinthBoxesOf(ps).some(rb => hL.x >= rb.min[0] - 0.5 && hL.x <= rb.max[0] + 0.5 && hL.z >= rb.min[2] - 0.5 && hL.z <= rb.max[2] + 0.5)) continue;
      const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
      const gi = bottoms.reduce((best, x) => (Math.hypot(x.g.center.x - cx, x.g.center.z - cz) < Math.hypot(best.g.center.x - cx, best.g.center.z - cz) ? x : best)).i;
      const hitW = hL.clone().applyMatrix4(localToWorld);
      // Önizleme noktası alt yüzün düzleminde (buildFacePreview stack.depth kadar içeri kaydırır)
      const onFace = new THREE.Vector3(hL.x, b.min[1], hL.z).applyMatrix4(localToWorld);
      out.push({ index: gi, depth: hitW.clone().sub(cameraPos).dot(rayDir), hitPoint: onFace,
        stack: { depth, baseVfId: ps.vfId, basePanelId: `plinth-${ps.id}`, onPlinth: ps.id } });
    }
    return out;
  };
  /** Arkalığın önü: noktanın arkasında kanallı arkalık varsa önüne panel isteği; örtülü nokta gibi davranır. */
  const backSpecAt = (gi: number, hitWorld: THREE.Vector3): StackSpec | undefined => {
    if (!backPanels.length) return undefined;
    const hit = backStackAt(localNormalOf(gi), hitWorld.clone().applyMatrix4(worldToLocal), backPanels, stackLayers);
    const bvf = hit ? vfOfPanel(hit.base) : undefined;
    return hit && bvf ? { depth: hit.depth, baseVfId: bvf.id, basePanelId: hit.base.id, onBack: true } : undefined;
  };
  // Eğimli panelin kendi yüzleri: ışın dönmüş gövde panellerinin iki büyük yüzüyle de kesiştirilir (derinlik sırasına girer).
  const rotatedFaceHits = (cameraPos: THREE.Vector3, clickPoint: THREE.Vector3) => {
    const hits: Array<FaceCandidate & { stack: StackSpec }> = [];
    const rayLocalO = cameraPos.clone().applyMatrix4(worldToLocal);
    const rayLocalD = clickPoint.clone().sub(cameraPos).normalize().transformDirection(worldToLocal).normalize();
    for (const p of childPanels) {
      if (isSpecialPanel(p) || !panelHasRotation(p) || !p.geometry) continue;
      const pvf = vfOfPanel(p); if (!pvf) continue;
      const nVf = new THREE.Vector3(...pvf.normal).normalize();
      // Taban VF'sinin gövde yüzü (descriptor için)
      let gi = -1, best = Infinity;
      faceGroups.forEach((g, i) => {
        if (!(g.normal.clone().normalize().dot(nVf) > 0.95)) return;
        const d = g.center.distanceTo(new THREE.Vector3(...pvf.center));
        if (d < best) { best = d; gi = i; }
      });
      if (gi < 0) continue;
      const { faces: pf, groups: pg } = getFacesAndGroups(p.geometry);
      const big = [...pg].filter(g => !g.isCurved).sort((a, b) => b.totalArea - a.totalArea).slice(0, 2);
      for (const g of big) {
        const n = g.normal.clone().normalize();
        const den = n.dot(rayLocalD); if (Math.abs(den) < 1e-6) continue;
        const t = g.center.clone().sub(rayLocalO).dot(n) / den; if (t < 0) continue;
        const hitL = rayLocalO.clone().addScaledVector(rayLocalD, t);
        if (!inGroup(g.faceIndices, pf, hitL)) continue;
        // Yalnız ışına BAKAN yüz (arka yüz aynı panelin öbür tarafı; o da kendi vuruşuyla gelir)
        if (den > 0) continue;
        const stack = { depth: 0, baseVfId: pvf.id, basePanelId: p.id, onPanel: p, face: g };
        hits.push({ index: gi, depth: t, hitPoint: hitL.clone().applyMatrix4(localToWorld), stack });
      }
    }
    return hits;
  };
  // Derinlik döngüsü adayları: panel izi altındaki gruplarda o panelin önü + yüzün en yakın boşluğu; boşluklar geçerli hedeftir.
  const depthCandidates = (cameraPos: THREE.Vector3, clickPoint: THREE.Vector3, rotHits: Array<FaceCandidate & { stack: StackSpec }>) => {
    const rayDir = clickPoint.clone().sub(cameraPos).normalize();
    const out: FaceCandidate[] = [...rotHits, ...plinthTopHits(cameraPos, clickPoint)];
    for (let gi = 0; gi < faceGroups.length; gi++) {
      const group = faceGroups[gi];
      if (group.isCurved) continue;   // eğri yüzün düzlemi yoktur; doğrudan tıklanır (handlePointerDown)
      const nW = worldNormalOf(gi);
      const denom = nW.dot(rayDir);
      if (Math.abs(denom) < 1e-6) continue;
      const t = group.center.clone().applyMatrix4(localToWorld).sub(cameraPos).dot(nW) / denom;
      if (t < 0) continue;
      const hitOnPlane = cameraPos.clone().addScaledVector(rayDir, t);
      if (!inGroup(group.faceIndices, faces, hitOnPlane, localToWorld)) continue;
      const cover = findPanelCoveringPoint(hitOnPlane, childPanels, nW, hitOnPlane);
      if (!cover) {
        const bst = backSpecAt(gi, hitOnPlane);
        if (!bst) { out.push({ index: gi, depth: t, hitPoint: hitOnPlane }); continue; }
        out.push({ index: gi, depth: t, hitPoint: hitOnPlane, stack: bst });
        const freeB = nearestFreePointOnGroup(gi, hitOnPlane, nW);
        if (freeB) out.push({ index: gi, depth: t + 0.01, hitPoint: freeB });
        continue;
      }
      const st = stackSpecFor(cover, gi, hitOnPlane);
      // Eğimli örten panelin yüzleri ışın kesişiminden (rotHits) zaten adaydır; aynı yüz iki kez eklenmez.
      if (st && !(st.onPanel && rotHits.some(h => h.stack.basePanelId === st.basePanelId))) out.push({ index: gi, depth: t, hitPoint: hitOnPlane, stack: st });
      const free = nearestFreePointOnGroup(gi, hitOnPlane, nW);
      if (free) out.push({ index: gi, depth: t + 0.01, hitPoint: free });
    }
    return out.sort((a, b) => a.depth - b.depth);
  };
  const handlePointerDown = (e: any) => {
    if (!raycastMode) return;
    if (e.button === 2) {
      e.stopPropagation();
      if (pending) { confirmBodyPanelPlacement(pending.virtualFace); setPending(null); lastClickRef.current = null; }
      return;
    }
    if (e.button === 0) { e.stopPropagation(); armedRef.current = true; }
  };
  /** Sol tuş BIRAKILINCA yüz seçilir / adaylar arasında dönülür; basılı sürüklenirse görünüm döner ve bırakış buraya gelmez (events.filter ›
   *  PRESS.turned) — bkz. Geometry › TIK ≠ SÜRÜKLEME. Ardından gelen `click` eskisi gibi gövdeye gider. */
  const armedRef = useRef(false);
  const handlePointerUp = (e: ThreeEvent<PointerEvent>) => {
    if (!raycastMode || e.button !== 0 || !armedRef.current) return;
    armedRef.current = false;
    e.stopPropagation();
    if (hoveredGroupIndex === null || !faceGroups[hoveredGroupIndex]) return;
    const clickPoint: THREE.Vector3 = e.point.clone();
    const clickLocal = clickPoint.clone().applyMatrix4(worldToLocal);
    // EĞRİ YÜZ (radüs): yüzün tamamı tek adaydır; o yüzde zaten eğri panel varsa satırı seçilir.
    // Tık bir yüz ZİNCİRİNİN düz parçasına düştüyse (iki yayın arasındaki dar düz — arasında kenar çizgisi yoktur) zincirin eğri yüzü sayılır.
    const chainHit = curvedChainOfFace(effGeometry, e.faceIndex ?? -1, clickLocal);
    const hovered = chainHit && !faceGroups[hoveredGroupIndex].isCurved
      ? faceGroups.find(g => g.isCurved && g.faceIndices.includes(chainHit.seed)) ?? faceGroups[hoveredGroupIndex] : faceGroups[hoveredGroupIndex];
    if (hovered.isCurved) {
      // Yüz kardeş levhalarla bölünmüşse (dikmenin iki yanı) her parça ayrı paneldir: satır yalnız tık o panelin ÜZERİNDEYSE seçilir.
      const fi = e.faceIndex ?? -1, inward = (faces[fi]?.normal ?? hovered.normal).clone().normalize().multiplyScalar(-1);
      const brepTri = (effGeometry.userData?.brep as { tri?: ArrayLike<number> } | undefined)?.tri;
      const own = shapeVirtualFaces.find(vf => {
        if (!vf.curved) return false;
        const on = matchCurvedFaceGroup(new THREE.Vector3(...vf.center), new THREE.Vector3(...vf.normal).normalize(), faces, faceGroups)?.group;
        // zincir paneli zincirin HER yüzünü kaplar (tıklanan yüz panelin kendi yüzü olmayabilir)
        if (on !== hovered && !(vf.chain && brepTri && curvedChainAt({ geometry: effGeometry }, vf.center)?.sids.has(brepTri[hovered.faceIndices[0]]))) return false;
        const pnl = childPanels.find(p => p.parameters?.virtualFaceId === vf.id);
        if (!pnl?.geometry) return true;   // paneli henüz kurulmadı: yüz dolu sayılır
        const q = clickLocal.clone().addScaledVector(inward, Math.min(panelThickness(pnl) / 2, 6));
        return makeInsideMeshTest(pnl.geometry)([q.x, q.y, q.z]);
      });
      if (own) { setSelectedPanelRow(`vf-${own.id}`, shape.id); return; }
      lastClickRef.current = { point: clickLocal, groupIndex: hoveredGroupIndex, cycleIndex: 0 };
      setPending(buildCurvedFacePreview(clickPoint, hovered, faces, worldToLocal, shape.id, effGeometry, childPanels, chainHit?.seed ?? fi));
      return;
    }
    const isSameSpot = lastClickRef.current && lastClickRef.current.point.distanceTo(clickLocal) < 5;
    // Nokta değen bir panelin GÜNCEL ayak izi içindeyse yüz orada "tanımlı"dır; aradaki boşluk serbesttir.
    const coveringPanel = findPanelCoveringPoint(clickPoint, childPanels, worldNormalOf(hoveredGroupIndex), clickPoint);
    const hoveredIsDefined = coveringPanel !== null;
    // Kanallı arkalığın arkasına tık da örtülü sayılır: ilk tıkta adaylar (arkalığın önü → boşluk) gelir.
    const hoveredUnderBack = !hoveredIsDefined && !!backSpecAt(hoveredGroupIndex, clickPoint);
    let targetGroupIndex = hoveredGroupIndex;
    let previewClickPoint = clickPoint;
    let previewStack: StackSpec | undefined;
    const cameraPos = e.camera?.position?.clone();
    const rotHits = cameraPos ? rotatedFaceHits(cameraPos, clickPoint) : [];
    const cycleCandidates = cameraPos && (isSameSpot || hoveredIsDefined || hoveredUnderBack || rotHits.length > 0)
      ? depthCandidates(cameraPos, clickPoint, rotHits) : null;
    if (cycleCandidates && cycleCandidates.length > 0) {
      // Aynı noktaya tekrar tık adayları döndürür — örtülü noktada da (panelin önü → o yüzün boşluğu → arkadaki yüzler).
      const next = isSameSpot ? (lastClickRef.current!.cycleIndex + 1) % cycleCandidates.length : 0;
      targetGroupIndex = cycleCandidates[next].index;
      previewClickPoint = cycleCandidates[next].hitPoint;
      previewStack = cycleCandidates[next].stack;
      lastClickRef.current = { point: clickLocal, groupIndex: targetGroupIndex, cycleIndex: next };
    } else if (hoveredIsDefined) {
      const vfId = coveringPanel?.parameters?.virtualFaceId;
      if (vfId) setSelectedPanelRow(`vf-${vfId}`, shape.id);
      return;
    } else {
      lastClickRef.current = { point: clickLocal, groupIndex: targetGroupIndex, cycleIndex: 0 };
    }
    setHoveredGroupIndex(targetGroupIndex);
    setPending(buildFacePreview(previewClickPoint, faceGroups[targetGroupIndex], faces, worldToLocal, shape.id, effGeometry, regionSiblings, previewStack));
  };
  if (!raycastMode) return null;
  const hoverColor = hoveredGroupIndex !== null && groupHasVirtualFace(hoveredGroupIndex) ? RAYCAST_COLORS.hoverHasVF : RAYCAST_COLORS.hoverEmpty;
  return (
    <>
      <mesh geometry={effGeometry} visible={false} onPointerMove={handlePointerMove} onPointerDown={handlePointerDown} onPointerUp={handlePointerUp}
        onPointerOut={(e) => { e.stopPropagation(); setHoveredGroupIndex(null); setHoverChain(null); setHoverCover(null); hoverProbeRef.current = null; }} />
      {hoverCover && !pending && (
        <mesh geometry={hoverCover.geometry} raycast={noRaycast}>
          {highlightMat(RAYCAST_COLORS.hoverEmpty, SEL_COLORS.faceHoverOpacity, -1, true)}
        </mesh>
      )}
      {hoverHighlightGeometry && (
        <mesh geometry={hoverHighlightGeometry} raycast={noRaycast}>{highlightMat(hoverColor, SEL_COLORS.faceHoverOpacity, -1, true)}</mesh>
      )}
      {pending && (
        <>
          <mesh geometry={pending.geo} raycast={noRaycast}>{highlightMat(RAYCAST_COLORS.previewFill, SEL_COLORS.faceActiveOpacity)}</mesh>
          <lineSegments geometry={pending.edgeGeo} raycast={noRaycast}>
            <lineBasicMaterial color={RAYCAST_COLORS.previewEdge} depthTest={false} transparent opacity={0.9} />
          </lineSegments>
        </>
      )}
    </>
  );
};

// Hacim seçme: ışın gövde kutusunu hücre hücre yürür. Sol tık aynı ışındaki adaylarda döner; sağ tık / ✓ oluşturur.
const PICK_COLORS = { hover: SEL_COLORS.hover, selected: SEL_COLORS.active, selectedEdge: SEL_COLORS.volumeEdge, currentEdge: '#78716c' };

function surfaceMesh(surface: number[]): { geo: THREE.BufferGeometry; edgePts: [number, number, number][] } {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(surface), 3));
  return { geo, edgePts: edgePointsOf(geo, 1) };
}

// Gerçek şekil önizlemesi: kutu önizleme hemen çizilir, OCC ile kesilmiş şekil (refinedVolumeSurface / refinedSlabSurface) gelince
// yerini alır; düz kutuda motor null döner. Sonuç anahtarla saklanır.
const _refinedCache = new Map<string, Float32Array | null>();
function useRefinedSoup(key: string | null, build: () => Promise<Float32Array | null>, delayMs = 0): Float32Array | null {
  const [, bump] = useState(0);
  const buildRef = useRef(build);
  buildRef.current = build;
  useEffect(() => {
    if (!key || _refinedCache.has(key)) return;
    let live = true;
    const h = setTimeout(() => {
      buildRef.current().catch(() => null).then(v => {
        if (_refinedCache.size > 48) _refinedCache.delete(_refinedCache.keys().next().value as string);
        _refinedCache.set(key, v ?? null);
        if (live) bump(x => x + 1);
      });
    }, delayMs);
    return () => { live = false; clearTimeout(h); };
  }, [key, delayMs]);
  return key ? _refinedCache.get(key) ?? null : null;
}
/** Üçgen çorbası → mesh + kenar çizgileri (eğri yüzün faset kenarları çizilmez). */
function soupMesh(soup: Float32Array): { geo: THREE.BufferGeometry; edgePts: [number, number, number][] } {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(soup, 3));
  geo.computeVertexNormals();
  return { geo, edgePts: edgePointsOf(geo, 20) };
}
const panelsStamp = (shapeId: string, shapes: any[]) => childPanelsOf(shapeId, shapes).map(p => p.geometry?.uuid ?? '').join(',');

/** Yön oku: hacmin dışında, hacme bakar; ekranda minPx..maxPx. Derinlik tamponu okun öncesinde temizlenir (her şeyin üstünde). */
const FACING_ARROW = { edge: '#7f1d1d', lengthMm: 108, minPx: 43, maxPx: 80, tiltRad: 0.5, gapFrac: 0.2, shaftLen: 0.62 } as const;

const FACING_ARROW_GEO: THREE.BufferGeometry = (() => {
  const L = FACING_ARROW.shaftLen, w = 0.075, h = w / 2, A = 0.34, r2 = Math.SQRT2;
  const up = (s: number, off: number): [number, number] => [(-s - off) / r2, (s - off) / r2];
  const dn = (s: number, off: number): [number, number] => [(-s - off) / r2, (-s + off) / r2];
  const jx = -h - w * r2;                                                                          // gövde kenarı ↔ kol iç kenarı
  const pts: Array<[number, number]> = [[0, 0], up(A, 0), up(A, w), [jx, h], [-L, h], [-L, -h], [jx, -h], dn(A, w), dn(A, 0)];
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  let g: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  g = g.index ? g.toNonIndexed() : g;
  g.computeBoundingBox();
  const c = g.boundingBox!.getCenter(new THREE.Vector3());
  g.translate(-c.x, -c.y, -c.z);
  g.computeVertexNormals();
  const pos = g.getAttribute('position'), cols = new Float32Array(pos.count * 3);
  const cap = new THREE.Color('#e02424'), sideLo = new THREE.Color('#8f1818'), sideHi = new THREE.Color('#b91c1c'), tmp = new THREE.Color();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); d.fromBufferAttribute(pos, i + 2);
    n.subVectors(b, a).cross(d.sub(a)).normalize();
    if (Math.abs(n.z) > 0.9) tmp.copy(cap); else tmp.copy(sideLo).lerp(sideHi, 0.5 + 0.5 * n.y);
    for (let k = 0; k < 3; k++) tmp.toArray(cols, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
})();
const FACING_ARROW_EDGES = new THREE.EdgesGeometry(FACING_ARROW_GEO, 25);

export const FacingArrow: React.FC<{ box: { min: Vec3; max: Vec3 }; axis: 0 | 1 | 2; facing: 1 | -1; label?: string }> = ({ box, axis, facing, label }) => {
  const ref = useRef<THREE.Group>(null);
  const faceCenter = useMemo<Vec3>(() => {
    const c = boxCenter(box); c[axis] = facing > 0 ? box.min[axis] : box.max[axis]; return c;
  }, [box, axis, facing]);
  const t = useMemo(() => ({
    pPos: new THREE.Vector3(), pQuat: new THREE.Quaternion(), pScale: new THREE.Vector3(), pQuatInv: new THREE.Quaternion(),
    wp: new THREE.Vector3(), cam: new THREE.Vector3(), D: new THREE.Vector3(), V: new THREE.Vector3(), N: new THREE.Vector3(), Y: new THREE.Vector3(),
    m: new THREE.Matrix4(), q: new THREE.Quaternion(),
  }), []);
  useFrame(({ camera, size }) => {
    const g = ref.current;
    if (!g || !g.parent) return;
    g.parent.updateWorldMatrix(true, false);
    g.parent.matrixWorld.decompose(t.pPos, t.pQuat, t.pScale);
    t.wp.set(faceCenter[0], faceCenter[1], faceCenter[2]).applyMatrix4(g.parent.matrixWorld);
    camera.getWorldPosition(t.cam);
    let wpp: number;
    if ((camera as THREE.OrthographicCamera).isOrthographicCamera) {
      const c = camera as THREE.OrthographicCamera;
      wpp = (c.top - c.bottom) / c.zoom / Math.max(1, size.height);
    } else {
      const c = camera as THREE.PerspectiveCamera;
      wpp = (2 * t.cam.distanceTo(t.wp) * Math.tan(THREE.MathUtils.degToRad(c.fov) / 2)) / (c.zoom || 1) / Math.max(1, size.height);
    }
    const px = THREE.MathUtils.clamp(FACING_ARROW.lengthMm / wpp, FACING_ARROW.minPx, FACING_ARROW.maxPx);
    const len = px * wpp;
    g.scale.set(len / (t.pScale.x || 1), len / (t.pScale.y || 1), len / (t.pScale.z || 1));
    const back = (len * (FACING_ARROW.gapFrac + FACING_ARROW.shaftLen / 2)) / (t.pScale.getComponent(axis) || 1);
    g.position.set(faceCenter[0], faceCenter[1], faceCenter[2]);
    g.position.setComponent(axis, faceCenter[axis] - facing * back);
    t.D.set(0, 0, 0).setComponent(axis, facing).applyQuaternion(t.pQuat).normalize();
    t.V.subVectors(t.cam, t.wp);
    t.N.copy(t.V).addScaledVector(t.D, -t.V.dot(t.D));
    if (t.N.lengthSq() < 1e-8) t.N.set(0, 1, 0).cross(t.D);
    if (t.N.lengthSq() < 1e-8) t.N.set(1, 0, 0).cross(t.D);
    t.N.normalize().applyAxisAngle(t.D, FACING_ARROW.tiltRad);
    t.Y.crossVectors(t.N, t.D).normalize();
    t.m.makeBasis(t.D, t.Y, t.N);
    t.q.setFromRotationMatrix(t.m);
    g.quaternion.copy(t.pQuatInv.copy(t.pQuat).invert().multiply(t.q));
  });
  return (
    <group ref={ref} position={faceCenter} scale={0.0001} renderOrder={30}>
      <mesh geometry={FACING_ARROW_GEO} raycast={noRaycast} renderOrder={30} frustumCulled={false} onBeforeRender={(r: THREE.WebGLRenderer) => r.clearDepth()}>
        <meshBasicMaterial vertexColors transparent opacity={1} depthTest depthWrite polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />
      </mesh>
      <lineSegments geometry={FACING_ARROW_EDGES} raycast={noRaycast} renderOrder={31} frustumCulled={false}>
        <lineBasicMaterial color={FACING_ARROW.edge} transparent opacity={0.9} depthTest depthWrite={false} />
      </lineSegments>
      {label && (
        <Html position={[-(FACING_ARROW.gapFrac + FACING_ARROW.shaftLen + 0.55), 0, 0]} center zIndexRange={[999, 1000]} style={{ pointerEvents: 'none' }}>
          <div style={{
            fontFamily: FONT, fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#ffffff', background: '#b91c1c',
            padding: '2px 7px', borderRadius: 5, whiteSpace: 'nowrap', boxShadow: '0 1px 3px rgba(40,30,20,0.25)',
          }}>{label}</div>
        </Html>
      )}
    </group>
  );
};


/** Görünmez seçim kutusu: gövde kutusundan her yönde 1 mm büyük (açık yüzlerde de olayları alır). */
const pickBoxGeometry = (b: { min: Vec3; max: Vec3 }) => {
  const g = new THREE.BoxGeometry(b.max[0] - b.min[0] + 2, b.max[1] - b.min[1] + 2, b.max[2] - b.min[2] + 2);
  g.translate(...boxCenter(b));
  return g;
};
/** Olay ışını şeklin yerel uzayında. */
const localRay = (e: any, worldToLocal: THREE.Matrix4): [Vec3, Vec3] => {
  const o = e.ray.origin.clone().applyMatrix4(worldToLocal);
  const d = e.ray.origin.clone().add(e.ray.direction).applyMatrix4(worldToLocal).sub(o).normalize();
  return [[o.x, o.y, o.z], [d.x, d.y, d.z]];
};
type PickCycle<P> = { hoverPick: P | null; setHoverPick: (p: P | null) => void; onPointerMove: (e: any) => void; onPointerDown: (e: any) => void; onPointerUp: (e: ThreeEvent<PointerEvent>) => void };
/** Aday döngüsü (hacim / kapak / arkalık seçme): hover ilk adayı önizler; sol tık (BIRAKINCA) aynı aday kümesinde sıradakine geçer — basılı sürükleme
 *  görünümü döndürür, bırakış buraya gelmez (bkz. Geometry › TIK ≠ SÜRÜKLEME); sağ tık onaylar. */
function usePickCycle<P extends { key: string }>(active: boolean, fromEvent: (e: any) => P[], setPick: (c: P[], i: number) => void, confirm: () => void)
  : PickCycle<P> {
  const [hoverPick, setHoverPick] = useState<P | null>(null);
  const lastRef = useRef<{ keys: string; index: number } | null>(null), armed = useRef(false);
  useEffect(() => { if (!active) { setHoverPick(null); lastRef.current = null; } }, [active]);
  const onPointerMove = (e: any) => {
    if (!active) return;
    e.stopPropagation();
    const first = fromEvent(e)[0] || null;
    setHoverPick(prev => (prev?.key === first?.key ? prev : first));
  };
  const onPointerDown = (e: any) => {
    if (!active) return;
    e.stopPropagation();
    if (e.button === 2) confirm();
    else if (e.button === 0) armed.current = true;
  };
  const onPointerUp = (e: ThreeEvent<PointerEvent>) => {
    if (!active || e.button !== 0 || !armed.current) return;
    armed.current = false;
    e.stopPropagation();
    const c = fromEvent(e);
    if (!c.length) { setPick([], 0); lastRef.current = null; return; }
    const keys = c.map(x => x.key).join(';');
    const index = lastRef.current && lastRef.current.keys === keys ? (lastRef.current.index + 1) % c.length : 0;
    lastRef.current = { keys, index };
    setPick(c, index);
  };
  return { hoverPick, setHoverPick, onPointerMove, onPointerDown, onPointerUp };
}
const PickHitBox = ({ geometry, cycle }: { geometry: THREE.BufferGeometry; cycle: PickCycle<any> }) => (
  <mesh geometry={geometry} visible={false} onPointerMove={cycle.onPointerMove} onPointerOut={() => cycle.setHoverPick(null)}
    onPointerDown={cycle.onPointerDown} onPointerUp={cycle.onPointerUp} onContextMenu={stopEvent} />
);
const useDisposable = <T extends { dispose: () => void } | null | undefined>(x: T) => { useEffect(() => () => { x?.dispose(); }, [x]); };

export const VolumePickOverlay: React.FC<{ shape: any; allShapes: any[] }> = ({ shape, allShapes }) => {
  const { volumePickMode, volumePickGroupId, volumePickCandidates, volumePickIndex, setVolumePick, panelGroups } =
    useStoreFields('volumePickMode', 'volumePickGroupId', 'volumePickCandidates', 'volumePickIndex', 'setVolumePick', 'panelGroups');
  // Yeniden seçim: ızgara yalnız gruptan ÖNCEKİ panellerle kurulur (sonrakiler + üyeler engel değil).
  const repickGroup = useMemo(() => (volumePickGroupId ? panelGroups.find(g => g.id === volumePickGroupId) || null : null), [panelGroups, volumePickGroupId]);
  // Düz paneller kutu engeli; dönmüş/eğik paneller yarım-uzay. Yeni grup sırada en sonda: iç arkalık parçaları engeldir.
  const oset = useMemo(() => (repickGroup ? repickObstacles(repickGroup, shape, allShapes) : collectObstacles(shape, allShapes, () => true, backPickObstacle)),
    [allShapes, shape, repickGroup]);
  const grid = useMemo(() => (volumePickMode ? gridForObstacles(shape, oset) : null), [shape, oset, volumePickMode]);
  const currentMesh = useMemo(() => (repickGroup ? surfaceMesh(boxesSurface(repickGroup.region || [repickGroup.cavity])) : null), [repickGroup]);
  useDisposable(currentMesh?.geo);
  const { worldToLocal } = useShapeMatrices(shape);
  const pickGeo = useMemo(() => (grid ? pickBoxGeometry(grid.body) : null), [grid]);
  useAutoDispose(pickGeo);
  useDisposable(pickGeo);
  const selected = volumePickCandidates[volumePickIndex] || null;
  // İÇ ÇEKMECE: yalnız DÜZ KUTU hacimler (tıklanan yerin kutusu). Hareketli raf ön / yan payı kadar kısa olduğundan altı ile üstü birleşik bir
  // "sarmal" bölge olur — dikme için doğru (dikme hareketli raftan geçer), bölme için yanlış: dolabın bütün iç boşluğu seçiliyordu
  // (Goker, 14 Ara 2026: "rafın alt hacmi seçilmesine rağmen dolabın iç tüm boşluğuna yerleşiyor").
  const bayPick = useAppStore(s => s.volumePickBay);
  const cycle = usePickCycle<CavityPick>(!!volumePickMode,
    e => {
      if (!grid || !volumePickMode || !e?.ray) return [];
      const all = rayCavityCandidates(...localRay(e, worldToLocal), grid, GROUP_PANEL_THICKNESS * 2, volumePickMode);
      if (!bayPick) return all;
      const boxes = all.filter(c => c.shape === 'box' && !c.fit);
      return boxes.length ? boxes : all;
    },
    setVolumePick, () => { if (selected) confirmVolumePick(shape.id, volumePickMode!, selected); });
  const { hoverPick } = cycle;
  const hoverIsSelected = !!hoverPick && !!selected && hoverPick.key === selected.key;
  // Gerçek şekil: bölge kutuları ∩ gövde − ızgaradaki eğri / eğik paneller.
  const cutIds = useMemo(() => [...(oset.solids ?? []).map(x => x.id), ...oset.tiltFaces.map(x => x.id)], [oset]);
  const refineKey = (p: CavityPick | null) => (p && volumePickMode
    ? `vol|${shape.geometry?.uuid}|${p.boxes.map(b => [...b.min, ...b.max].map(n => n.toFixed(1)).join(',')).join(';')}|${p.seed.map(n => n.toFixed(0)).join(',')}|${cutIds.map(id => shapeById(id, allShapes)?.geometry?.uuid ?? '').join(',')}`
      // "Biçimi izleyen" eş seçenek: hacme komşu panellerin çizim cepleri eklenir.
      + (p.fit ? `|fit:${p.fit.ids.map(id => shapeById(id, allShapes)?.geometry?.uuid ?? '').join(',')}:${p.fit.boxes.map(b => [...b.min, ...b.max].map(n => n.toFixed(1)).join(',')).join(';')}` : '')
    : null);
  const refine = (p: CavityPick | null) => async () => (p ? (await import('./PanelEngine')).refinedVolumeSurface(shape, p.boxes, p.seed, cutIds, p.fit) : null);
  const selectedSoup = useRefinedSoup(refineKey(selected), refine(selected));
  const hoverSoup = useRefinedSoup(hoverIsSelected ? null : refineKey(hoverPick), refine(hoverPick), 180);
  const selectedMesh = useMemo(() => (selected ? (selectedSoup ? soupMesh(selectedSoup) : surfaceMesh(selected.surface)) : null), [selected, selectedSoup]);
  const hoverMesh = useMemo(() => (hoverPick ? (hoverSoup ? soupMesh(hoverSoup) : surfaceMesh(hoverPick.surface)) : null), [hoverPick, hoverSoup]);
  useDisposable(selectedMesh?.geo);
  useDisposable(hoverMesh?.geo);

  if (!volumePickMode || !pickGeo) return null;
  return (
    <>
      <PickHitBox geometry={pickGeo} cycle={cycle} />
      {currentMesh && currentMesh.edgePts.length >= 2 && (
        <Line points={currentMesh.edgePts} segments color={PICK_COLORS.currentEdge} lineWidth={1.2} transparent opacity={0.8} depthTest={false} depthWrite={false}
          renderOrder={4} raycast={noRaycast} />
      )}
      {hoverMesh && !hoverIsSelected && (
        <mesh geometry={hoverMesh.geo} raycast={noRaycast} renderOrder={5}><FillMat color={PICK_COLORS.hover} opacity={SEL_COLORS.volumeHoverOpacity} /></mesh>
      )}
      {selectedMesh && (
        <>
          <mesh geometry={selectedMesh.geo} raycast={noRaycast} renderOrder={6}>
            <FillMat color={PICK_COLORS.selected} opacity={SEL_COLORS.volumeActiveOpacity} />
          </mesh>
          {selectedMesh.edgePts.length >= 2 && <EdgeLines points={selectedMesh.edgePts} color={PICK_COLORS.selectedEdge} width={SEL_COLORS.edgeWidth} order={7} />}
          {selected && <FacingArrow box={selected.bbox} axis={selected.arrow.axis} facing={selected.arrow.facing} />}
        </>
      )}
    </>
  );
};

// Kapak / arkalık seçme: tıklanan yüz levha düzlemini verir; aday dönmüş sınır panelleriyle kırpılmış konveks çokgen prizması.
type DoorSlabPoly = { normal: Vec3; vertices: Vec3[]; /** hazır ağ (eğri yüzü izleyen kapak adayı): çokgen prizması yerine bu çizilir */ wrap?: { key: string; soup: Float32Array } };
const slabPrism = (poly: DoorSlabPoly, t: number): { geo: THREE.BufferGeometry; edges: Vec3[] } => {
  const n = poly.normal, front = poly.vertices, back = front.map(v => [v[0] - n[0] * t, v[1] - n[1] * t, v[2] - n[2] * t] as Vec3);
  const k = front.length, pos: number[] = [], idx: number[] = [];
  for (const v of front) pos.push(...v); for (const v of back) pos.push(...v);
  for (let i = 1; i + 1 < k; i++) { idx.push(0, i, i + 1); idx.push(k, k + i + 1, k + i); }   // ön yelpaze + arka (ters)
  for (let i = 0; i < k; i++) { const j = (i + 1) % k; idx.push(i, k + i, k + j, i, k + j, j); }   // yan yüzler
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const edges: Vec3[] = [];
  for (let i = 0; i < k; i++) { const j = (i + 1) % k; edges.push(front[i], front[j], back[i], back[j], front[i], back[i]); }
  return { geo, edges };
};
const polyKey = (p: DoorSlabPoly, t: number) => (p.wrap ? `wrap|${p.wrap.key}` : `${t}|${p.normal.join(',')}|${p.vertices.map(v => v.map(x => x.toFixed(1)).join(',')).join(';')}`);
type SlabRefine = { key: string; build: () => Promise<Float32Array | null> };
type DoorSlabProps = { poly: DoorSlabPoly; thickness: number; fill: number; opacity: number; edge?: string; order: number; refine?: SlabRefine | null; delay?: number };
const DoorSlab: React.FC<DoorSlabProps> = ({ poly, thickness, fill, opacity, edge, order, refine, delay = 0 }) => {
  const key = polyKey(poly, thickness);
  // Şekilli gövdede levhanın gerçek şekli (kemeri izleyen kapak / arkalık) hazır olunca dikdörtgen prizmanın yerini alır.
  const soup = useRefinedSoup(refine ? `${refine.key}|${key}` : null, refine ? refine.build : async () => null, delay);
  const { geo, edges: pts } = useMemo(() => {
    if (!soup && !poly.wrap) return slabPrism(poly, thickness);
    const m = soupMesh(soup ?? poly.wrap!.soup);
    return { geo: m.geo, edges: m.edgePts as Vec3[] };
  }, [key, soup]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <>
      <mesh geometry={geo} raycast={noRaycast} renderOrder={order}><FillMat color={fill} opacity={opacity} /></mesh>
      {edge && <EdgeLines points={pts} color={edge} width={SEL_COLORS.edgeWidth} order={order + 1} />}
    </>
  );
};

type BodyBox = { min: Vec3; max: Vec3 };
type SlabPickProps<P extends { key: string }> = {
  shape: any; active: boolean; candidates: P[]; index: number; setPick: (c: P[], i: number) => void; thickness: number;
  /** Aday önizleme levhası; `deps` (yerleşim + kesimler) değişince yeniden kurulur. */
  slabOf: (c: P) => DoorSlabPoly; deps: [unknown, unknown];
  /** Şekilli gövdede adayın gerçek şekli (PanelEngine.refinedSlabSurface); anahtar adayın çokgeniyle tamamlanır. */
  refineOf?: (c: P, poly: DoorSlabPoly) => SlabRefine | null;
  /** Yerel ışın + gövde kutusu → adaylar (alan büyükten küçüğe). */
  candidatesAt: (o: Vec3, d: Vec3, body: BodyBox) => P[];
  confirm: (c: P) => void;
};
/** Kapak ve arkalık seçmenin ortak gövdesi: görünmez kutu olayları alır, her sol tık sıradaki adaya geçer, sağ tık yerleştirir. */
function SlabPickOverlay<P extends { key: string }>({ shape, active, candidates, index, setPick, thickness, slabOf, deps, candidatesAt, confirm, refineOf }: SlabPickProps<P>) {
  const { worldToLocal } = useShapeMatrices(shape);
  const body = useMemo((): BodyBox | null => {
    const bb = localBboxOf(shape.geometry);
    return bb ? { min: [bb.min.x, bb.min.y, bb.min.z], max: [bb.max.x, bb.max.y, bb.max.z] } : null;
  }, [shape.geometry]);
  const pickGeo = useMemo(() => (body ? pickBoxGeometry(body) : null), [body]);
  useAutoDispose(pickGeo);
  useDisposable(pickGeo);
  const selected = candidates[index] || null;
  const cycle = usePickCycle<P>(active, e => (body && active && e?.ray ? candidatesAt(...localRay(e, worldToLocal), body) : []), setPick,
    () => { if (selected) confirm(selected); });
  const selectedBox = useMemo(() => (selected ? slabOf(selected) : null), [selected, ...deps]);
  const hoverBox = useMemo(() => (cycle.hoverPick ? slabOf(cycle.hoverPick) : null), [cycle.hoverPick, ...deps]);
  if (!active || !pickGeo) return null;
  const hoverIsSelected = !!cycle.hoverPick && !!selected && cycle.hoverPick.key === selected.key;
  return (
    <>
      <PickHitBox geometry={pickGeo} cycle={cycle} />
      {hoverBox && !hoverIsSelected && (
        <DoorSlab poly={hoverBox} thickness={thickness} fill={PICK_COLORS.hover} opacity={SEL_COLORS.faceHoverOpacity * 0.6} order={5}
          refine={refineOf && cycle.hoverPick ? refineOf(cycle.hoverPick, hoverBox) : null} delay={180} />
      )}
      {selectedBox && (
        <DoorSlab poly={selectedBox} thickness={thickness} fill={PICK_COLORS.selected} opacity={SEL_COLORS.faceActiveOpacity * 0.7}
          edge={PICK_COLORS.selectedEdge} order={6} refine={refineOf && selected ? refineOf(selected, selectedBox) : null} />
      )}
    </>
  );
}
const grownBox = (b: BodyBox, m: number): BodyBox => ({
  min: [b.min[0] - m, b.min[1] - m, b.min[2] - m], max: [b.max[0] + m, b.max[1] + m, b.max[2] + m],
});

export const DoorPickOverlay: React.FC<{ shape: any }> = ({ shape }) => {
  const s = useStoreFields('doorPickMode', 'doorPickCandidates', 'doorPickIndex', 'setDoorPick', 'doorPickPlacement', 'shapes', 'virtualFaces');
  const { doorPickMode, doorPickPlacement: placement, shapes, virtualFaces } = s;
  const cuts = useMemo(() => (doorPickMode ? collectDoorCuts(shape, shapes, virtualFaces) : []), [doorPickMode, shape, shapes, virtualFaces]);
  return (
    <SlabPickOverlay shape={shape} active={doorPickMode} candidates={s.doorPickCandidates} index={s.doorPickIndex} setPick={s.setDoorPick}
      thickness={DOOR_THICKNESS} deps={[placement, cuts]} confirm={c => confirmDoorPick(shape.id, c)}
      refineOf={(c, poly) => (c.curve ? null : {
        key: `door|${shape.geometry?.uuid}|${placement}|${panelsStamp(shape.id, shapes)}`,
        build: async () => (await import('./PanelEngine')).refinedSlabSurface(shape, 'door', poly, DOOR_THICKNESS, c.axis, c.side, DOOR_GAP, placement),
      })}
      slabOf={c => {
        const flat = doorSlabPolygon({ axis: c.axis, side: c.side, placement, thickness: DOOR_THICKNESS, gap: DOOR_GAP, anchor: c.at }, pickRectFor(c, placement), cuts);
        // Eğri yüz adayı: vurgu yüzeye sarılmış kapağın kendisidir (yerleşecek kapakla aynı kesit çizgisinden).
        const wrap = c.curve ? doorCurvePreview(shape, c, placement, DOOR_THICKNESS) : null;
        return wrap ? { ...flat, wrap: { key: `${shape.geometry?.uuid}|${wrap.key}`, soup: wrap.soup } } : flat;
      }}
      candidatesAt={(o, d, body) => {
        // EĞRİ yüze tık (bombeli / S / yuvarlak ön): kapak o yüzü izler (DoorService › EĞRİ YÜZDE KAPAK).
        const onCurve = doorCurveCandidatesAt(shape, o, d, shapes, virtualFaces);
        if (onCurve.length) return onCurve;
        // Önce FRONT rolündeki yüzler (Parameters › Faces; L köşe dolabının çentik yüzü dahil), sonra gövde kutusunun girilen yüzü
        const entry = rayDoorEntry(o, d, grownBox(body, 1), bodyFacesByRole(shape, 'front'));
        return entry ? doorCandidatesAt(shape, entry.axis, entry.side, entry.point, shapes, virtualFaces, entry.faceBox) : [];
      }} />
  );
};

/** Gövdenin EĞİMLİ arka yüzleri (rolü rear, normali eksene hizalı değil) — arkalık orada yüzün kendi panelidir (BackService › EĞİMLİ ARKA YÜZ). */
const slopedRearFaces = (shape: Shape) => bodyFaces(shape).filter(f => f.role === 'rear' && !isFlatNormal(new THREE.Vector3(...f.normal), 0.999 - Number.EPSILON));
/** Eğimli arka yüz adayı: ışının yüz düzlemini kestiği nokta (yüzün dışındaysa yüzdeki en yakın nokta) tohum olur; bölge gövde paneli gibi
 *  çözülür (kardeşler damgalar, yeni panel sırada en sonda). `only`: gövdede düz arka yüz yoksa ışın yüzü ıskalasa da aday verilir. */
function slopedBackPick(shape: Shape, o: Vec3, d: Vec3, shapes: Shape[] = useAppStore.getState().shapes, only = true): BackPick | null {
  const rears = slopedRearFaces(shape);
  if (!rears.length || !shape?.geometry) return null;
  const { faces, groups } = getFacesAndGroups(shape.geometry), O = new THREE.Vector3(...o), D = new THREE.Vector3(...d).normalize();
  let best: { gi: number; p: THREE.Vector3; t: number; inside: boolean } | null = null;
  for (const f of rears) {
    const g = groups[f.gi]; if (!g) continue;
    const n = g.normal.clone().normalize(), den = n.dot(D);
    if (Math.abs(den) < 1e-6) continue;
    const t = g.center.clone().sub(O).dot(n) / den;
    if (!(t > 0)) continue;
    const hit = O.clone().addScaledVector(D, t);
    const inside = g.faceIndices.some(fi => { const v = faces[fi]?.vertices; return !!v && pointInTriangle3D(hit, v[0], v[1], v[2]); });
    if (!inside && !only) continue;
    if (!best || (inside && !best.inside) || (inside === best.inside && t < best.t)) best = { gi: f.gi, p: inside ? hit : closestPointOnFaces(faces, g.faceIndices, hit) ?? hit, t, inside };
  }
  if (!best) return null;
  const toWorld = getShapeMatrix(shape), kids = childPanelsOf(shape.id, shapes), body = kids.filter(p => !isDoorPanel(p) && !isBackPanel(p));
  // Nokta zaten bir panelin (konmuş eğimli arkalık / o yüzdeki gövde paneli) altındaysa aday yok — üst üste ikinci arkalık kurulmaz.
  const pW = best.p.clone().applyMatrix4(toWorld);
  if (findPanelCoveringPoint(pW, body, groups[best.gi].normal.clone().normalize().transformDirection(toWorld), pW)) return null;
  // Fare gezerken her kıpırtıda bölge yeniden çözülmez: aynı sahnede, son adayın bölgesinin içine düşen nokta aynı adaydır.
  const last = _slopedLast, ax = getFacePlaneAxes(groups[best.gi].normal.clone().normalize());
  if (last && last.geo === shape.geometry && last.shapes === shapes && last.gi === best.gi && pointInPoly({ x: best.p.dot(ax.u), y: best.p.dot(ax.v) }, last.poly)) return last.pick;
  const siblings = [...body, ...kids.filter(isBackPanel).map(backPreviewStamp).filter((x): x is NonNullable<typeof x> => !!x)];
  const pv = buildFacePreview(pW, groups[best.gi], faces, toWorld.clone().invert(), shape.id, shape.geometry, siblings);
  if (!pv) return null;
  pv.geo.dispose(); pv.edgeGeo.dispose();
  const vf = pv.virtualFace, n = vf.normal, axis = ([0, 1, 2] as const).reduce<0 | 1 | 2>((m, k) => (Math.abs(n[k]) > Math.abs(n[m]) ? k : m), 0), side = (n[axis] >= 0 ? 1 : -1) as 1 | -1;
  const [u, v] = ([0, 1, 2] as const).filter(k => k !== axis), us = vf.vertices.map(q => q[u]), vs = vf.vertices.map(q => q[v]);
  const rect = { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs), front: Math.min(...vf.vertices.map(q => q[axis] * side)) * side };
  const key = `sloped:${best.gi}:${vf.vertices.map(q => q.map(x => Math.round(x)).join(',')).join(';')}`;
  const pick: BackPick = {
    key, axis, side, sloped: vf, bounds: { uMin: { body: true }, uMax: { body: true }, vMin: { body: true }, vMax: { body: true } }, inner: rect, outer: rect,
    area: (rect.u1 - rect.u0) * (rect.v1 - rect.v0), depth: { body: true }, depthIndex: 0, depthCount: 1, boundPanelCount: 0, at: [best.p.getComponent(u), best.p.getComponent(v)],
  };
  _slopedLast = { geo: shape.geometry, shapes, gi: best.gi, pick, poly: vf.vertices.map(q => { const p3 = new THREE.Vector3(...q); return { x: p3.dot(ax.u), y: p3.dot(ax.v) }; }) };
  return pick;
}
let _slopedLast: { geo: THREE.BufferGeometry; shapes: Shape[]; gi: number; pick: BackPick; poly: Array<{ x: number; y: number }> } | null = null;

slopedBackTool.pick = slopedBackPick;

// ARKALIK SEÇME (BackService): kapak akışıyla aynı — tıklama gövdenin ARKA yüzüne taşınır (rayBackEntry).
export const BackPickOverlay: React.FC<{ shape: any }> = ({ shape }) => {
  const s = useStoreFields('backPickMode', 'backPickCandidates', 'backPickIndex', 'setBackPick', 'backPickPlacement', 'shapes', 'virtualFaces');
  const { backPickMode, backPickPlacement: placement, shapes, virtualFaces } = s;
  const cuts = useMemo(() => (backPickMode ? collectBackCuts(shape, shapes, virtualFaces) : []), [backPickMode, shape, shapes, virtualFaces]);
  return (
    <SlabPickOverlay shape={shape} active={backPickMode} candidates={s.backPickCandidates} index={s.backPickIndex} setPick={s.setBackPick}
      thickness={BACK_THICKNESS} deps={[placement, cuts]} confirm={c => confirmBackPick(shape.id, c)}
      refineOf={(c, poly) => (c.sloped ? null : {
        key: `back|${shape.geometry?.uuid}|${placement}|${panelsStamp(shape.id, shapes)}`,
        build: async () => (await import('./PanelEngine')).refinedSlabSurface(shape, 'back', poly, BACK_THICKNESS, c.axis, c.side, 0),
      })}
      slabOf={c => (c.sloped ? { normal: c.sloped.normal, vertices: c.sloped.vertices } : backSlabPolygon(
        { axis: c.axis, side: c.side, placement, thickness: BACK_THICKNESS, gap: BACK_GAP, anchor: c.at }, backPickRect(c, placement), cuts))}
      candidatesAt={(o, d, body) => {
        // Tıklama REAR rolündeki yüze taşınır (Parameters › Faces); L gövdede iki rear yüz → hangisine tıklandıysa o.
        // EĞİMLİ arka yüz: arkalık o yüzün kendi düzleminde çözülür (dik levha eğimli yüzde durmaz). Düz arka yüz de varsa ışının vurduğu kazanır.
        const flat = bodyFacesByRole(shape, 'rear').filter(f => isFlatNormal(new THREE.Vector3(...f.normal), 0.999 - Number.EPSILON));
        const sloped = slopedBackPick(shape, o, d, shapes, !flat.length);
        if (sloped) return [sloped];
        if (!flat.length && slopedRearFaces(shape).length) return [];
        const entry = rayBackEntry(o, d, body, flat);
        return entry ? backCandidatesAt(shape, entry.axis, entry.side, entry.point, shapes, virtualFaces, entry.bounds) : [];
      }} />
  );
};

// Hacim düzenleme: grubun şekilli hacmi çizilir; seçilen yüzün normali + tıklama noktası (çıpa) store'a yazılır.
export const CavityEditOverlay: React.FC<{ shape: any }> = ({ shape }) => {
  const S = useStoreFields('panelGroups', 'faceExtrudeCavityGroupId');
  const group = S.panelGroups.find(g => g.id === S.faceExtrudeCavityGroupId);
  const active = !!group && group.shapeId === shape.id;
  const cav = group?.cavity;
  const boxes = group ? (group.region && group.region.length ? group.region : cav ? [cav] : []) : [];
  return <BoxFacePickOverlay shape={shape} active={active} boxes={boxes} />;
};
// Baza seti hacim düzenleme (Volume): set kutusu — aynı yüz seçimi, yalnız Fixed / Dyn (şerit uygular).
export const PlinthEditOverlay: React.FC<{ shape: any }> = ({ shape }) => {
  const S = useStoreFields('plinthSets', 'faceExtrudePlinthId', 'shapes');
  const set = S.plinthSets.find(x => x.id === S.faceExtrudePlinthId);
  const active = !!set && set.shapeId === shape.id;
  // Bölge kutuları: L sette iki +X yüzü gibi ayrı düzlemler de seçilebilir; uygulanan ölçü kapsamın o eksenidir (applyPlinthFace)
  const boxes = useMemo(() => (set ? plinthBoxesOf(set, S.shapes) : []), [set, S.shapes]);
  return <BoxFacePickOverlay shape={shape} active={active} boxes={boxes} />;
};
/** Kutu yüzeyinin (bölge kutularının dış kabuğu) ağı — hacim / baza seti çizimi ve sahne oklarının yüzleri AYNI ağdan okunur (yüz indeksleri tutar). */
function boxSurfaceGeometry(boxes: Array<{ min: Vec3; max: Vec3 }>): THREE.BufferGeometry | null {
  const surface = boxes.length ? boxesSurface(boxes) : [];
  if (surface.length < 9) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(surface), 3));
  g.computeVertexNormals();
  return g;
}
const boxesKey = (boxes: Array<{ min: Vec3; max: Vec3 }>) => boxes.map(b => [...b.min, ...b.max].map(n => n.toFixed(1)).join('|')).join(';');
/** Düzenlenen hacmin / baza setinin çizimi + seçili yüzün vurgusu. Yüz, sahnedeki oklarla seçilir (VolumeSceneExtrude / PlinthSceneExtrude). */
const BoxFacePickOverlay: React.FC<{ shape: any; active: boolean; boxes: Array<{ min: Vec3; max: Vec3 }> }> = ({ active, boxes }) => {
  const selFace = useAppStore(st => st.faceExtrudeSelectedFace);
  const cavKey = boxesKey(boxes);
  const boxGeo = useMemo(() => boxSurfaceGeometry(boxes), [cavKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  useAutoDispose(boxGeo);
  useDisposable(boxGeo);
  const { faces, groups } = useMemo(() => (boxGeo ? getFacesAndGroups(boxGeo) : NO_FACES), [boxGeo]);
  const edgePts = useMemo(() => (boxGeo ? edgePointsOf(boxGeo, 1) : []), [boxGeo]);
  const selGeo = useMemo(() => groupHighlight(faces, groups, selFace), [selFace, groups, faces]);
  useAutoDispose(selGeo);
  if (!active || !boxGeo) return null;
  return (
    <>
      <mesh geometry={boxGeo} raycast={noRaycast} renderOrder={5}><FillMat color={PICK_COLORS.selected} opacity={SEL_COLORS.volumeActiveOpacity} /></mesh>
      {edgePts.length >= 2 && <EdgeLines points={edgePts} color={PICK_COLORS.selectedEdge} width={SEL_COLORS.edgeWidth} order={7} />}
      {selGeo && (
        <>
          <OverlayMesh geometry={selGeo} order={12} color={SEL_COLORS.active} opacity={SEL_COLORS.faceActiveOpacity} />
          <FaceOutline geometry={selGeo} color={SEL_COLORS.edge} width={SEL_COLORS.extrudeEdgeWidth} />
        </>
      )}
    </>
  );
};

const EDGE_COLOR = PANEL_COLORS.edge.default;
type Xform = { position: Vec3; rotation: Vec3; scale: Vec3 };
const readXform = (o: THREE.Object3D): Xform => ({
  position: o.position.toArray() as Vec3, rotation: o.rotation.toArray().slice(0, 3) as Vec3, scale: o.scale.toArray() as Vec3,
});
const deltaOf = (from: Xform, to: Xform): XformDelta => ({
  pd: [0, 1, 2].map(i => to.position[i] - from.position[i]),
  rd: [0, 1, 2].map(i => to.rotation[i] - from.rotation[i]),
  sd: [0, 1, 2].map(i => to.scale[i] / from.scale[i]),
});

export const ShapeWithTransform: React.FC<{ shape: any; isSelected: boolean; orbitControlsRef: any }> = React.memo(({ shape, isSelected, orbitControlsRef }) => {
  const S = useStoreFields('selectShape', 'selectSecondaryShape', 'secondarySelectedShapeId', 'selectedShapeId', 'activeTool', 'viewMode',
    'showOutlines', 'setSelectedPanelRow', 'panelSelectMode', 'raycastMode', 'shapes', 'faceExtrudeMode',
    'faceExtrudeValueMode', 'faceExtrudeTargetPanelId', 'faceExtrudeSelectedFace', 'faceExtrudeRefCandidate', 'setFaceExtrudeRefCandidate',
    'panelMoveMode', 'panelMoveValueMode', 'panelMoveRefSourceVertex', 'panelMoveRefTargetPanelId', 'panelRotateMode', 'volumePickMode',
    'faceExtrudeCavityGroupId', 'doorPickMode', 'backPickMode', 'plinthPickMode', 'faceExtrudePlinthId', 'faceRoleHover', 'showFaceRoles',
    'selectedPanelRow', 'selectedPanelGroupId', 'selectedDoorGroupId', 'selectedBackGroupId', 'drawerEdit', 'tempBodyId');
  const { scene, invalidate } = useThree();
  const meshRef = useRef<THREE.Mesh>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  /** Süren ÖLÇEK sürüklemesinin başlangıcı (yoksa null). Taşıma / döndürme TransformControls ile yapılmaz (ModuleTools: tek, atomik depo yazımı). */
  const initialRef = useRef<{ self: Xform; childPanels: Map<string, Xform>; hosted: Map<string, Xform> } | null>(null);
  const [localGeometry, setLocalGeometry] = useState(shape.geometry);
  const [geometryKey, setGeometryKey] = useState(0);
  const [moveRefHover, setMoveRefHover] = useState(false);
  const draftIso = useDraft(st => st.isolate);
  const rp = useRefPick();
  // Gövde adımı düzenlenirken çizilen katı ADIMSIZ önizlemedir; depodaki gövde (ve panelleri) oturum boyunca değişmez.
  const draftPreview = useDraft(st => (st.bodyPreview && st.bodyPreview.shapeId === shape.id ? st.bodyPreview.geometry as THREE.BufferGeometry : null));
  const { faces: refFaces, groups: refFaceGroups } = useMemo(() => (shape.geometry ? getFacesAndGroups(shape.geometry) : { faces: [], groups: [] }),
    [shape.geometry]);
  const drawGeometry = draftPreview ?? localGeometry;
  const edgePoints = useMemo(() => safeEdgePoints(drawGeometry, 5), [drawGeometry]);

  // Çizilen gövde = shape.geometry (yerleştirme, VF regen ve motorla aynı kaynak).
  // Kopya bu bileşenindir: yenisi gelince / bileşen kalkınca eskisi GPU'dan bırakılır (her gövde yeniden üretiminde bir kopya birikiyordu).
  const ownGeo = useRef<THREE.BufferGeometry | null>(null);
  useEffect(() => {
    if (!shape.geometry || shape.geometry === localGeometry) return;
    const copy = shape.geometry.clone();
    ownGeo.current?.dispose(); ownGeo.current = copy;
    setLocalGeometry(copy);
    setGeometryKey(prev => prev + 1);
  }, [shape.parameters?.width, shape.parameters?.height, shape.parameters?.depth, shape.parameters?.modified, shape.geometry, shape.id]);
  useEffect(() => () => { ownGeo.current?.dispose(); ownGeo.current = null; }, []);

  // Gövde grubu HER ZAMAN depodaki dönüşümde durur; tek istisna süren ölçek sürüklemesi (nesneyi TransformControls oynatır).
  // KÖK NEDEN (Goker, 22 Ara 2026: "dolabı taşıdığımda aksesuarlar yerinde kalabiliyor; bir keresinde paneller başka yerde küp başka yerde"):
  // eski taşıma (TransformControls) sahne gruplarını elle oynatıp depoya BIRAKINCA yazıyordu; "güncelleniyor" bayrağı açıkken bu eşitleme
  // atlanıyordu. Sürükleme yarıda kesilince (sürüklerken Esc / seçim ya da araç değişimi → gizmo kalkar, "bırakıldı" olayı hiç gelmez) bayrak açık
  // kalıyordu: küp ve İÇİNE çizilen aksesuarlar (ayak, menteşe, ray, bağlayıcı) sürüklenen yerde donuyor, yerini depodan okuyan paneller ise
  // depoyla birlikte başka yere gidiyordu. Artık bayrak yok: eşitleme yalnız SÜREN ölçek sürüklemesinde bekler, o da kesilirse sahne depoya döner.
  const placeGroup = (g: THREE.Group, at: Xform) => { g.position.set(...at.position); g.rotation.set(...at.rotation); g.scale.set(...at.scale); };
  useEffect(() => {
    if (groupRef.current && !initialRef.current) placeGroup(groupRef.current, shape);
  }, [shape.position, shape.rotation, shape.scale, shape.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Grup, gövde gizlenince sahneden kalkar (başka modülün yüzünde çizim, yalnız bırakılmış referans) ve YENİDEN kurulur: depodaki dönüşüm o an
  // değişmediği için yukarıdaki eşitleme çalışmaz, küp ve içindeki bağlayıcı / ayak / menteşe sahnenin sıfırında kalırdı (Goker, 27 Ara 2026:
  // "paneller başka yerde referans küp başka yerde"). Bu yüzden grup kurulduğu anda da yerine konur.
  const xform = useRef<Xform>(shape);
  xform.current = shape;
  const attachGroup = useCallback((g: THREE.Group | null) => { groupRef.current = g; if (g) placeGroup(g, xform.current); }, []);
  /** Modülün sahne gruplarını (gövde, panelleri, yerleşmiş kasalar) depodaki dönüşüme geri alır: yarıda kalan sürüklemeden iz kalmaz. */
  const resyncModule = useCallback(() => {
    const st = useAppStore.getState();
    for (const id of moduleIds(shape.id, st.shapes)) {
      const sh = shapeById(id, st.shapes), host = sh?.type === 'panel' ? shapeById(String(sh.parameters?.parentShapeId ?? ''), st.shapes) ?? sh : sh;
      const g = id === shape.id ? groupRef.current : scene.getObjectByName(`shape-${id}`);
      if (!host || !g) continue;
      g.position.set(...(host.position as Vec3)); g.rotation.set(...(host.rotation as Vec3)); g.scale.set(...(host.scale as Vec3));
    }
    invalidate();
  }, [shape.id, scene, invalidate]);
  useEffect(() => () => { cleanupListenersRef.current?.(); cleanupListenersRef.current = null; }, []);

  // ÖLÇEK: sürüklerken çocuk paneller canlı ölçeklenir; bırakınca depoya yazılır (grup üyeleri dahil).
  const transformRefCallback = useCallback((controls: any) => {
    cleanupListenersRef.current?.(); cleanupListenersRef.current = null;
    if (!controls || !groupRef.current) return;
    let isDragging = false;
    const onDraggingChanged = (event: any) => {
      isDragging = event.value;
      if (orbitControlsRef.current) orbitControlsRef.current.enabled = !event.value;
      if (event.value && groupRef.current) {
        const snapshot = (p: Xform): Xform => ({ position: [...p.position] as Vec3, rotation: [...p.rotation] as Vec3, scale: [...p.scale] as Vec3 });
        const st = useAppStore.getState(), hosted = hostedDrawerShapeIds(st, shape.id);
        initialRef.current = {
          self: readXform(groupRef.current), childPanels: new Map(childPanelsOf(shape.id).map(p => [p.id, snapshot(p)])),
          hosted: new Map(st.shapes.filter(x => hosted.has(x.id)).map(x => [x.id, snapshot(x)])),
        };
      }
      if (!event.value && groupRef.current && initialRef.current) {
        const final = readXform(groupRef.current);
        const d = deltaOf(initialRef.current.self, final);
        const captured = initialRef.current.childPanels, hostedInit = initialRef.current.hosted;
        const carry = hostedInit.size ? rigidXformMap(initialRef.current.self, final) : null;
        initialRef.current = null;
        useAppStore.setState((state) => {
          const sh = state.shapes.find(s => s.id === shape.id);
          if (!sh) return state;
          return { shapes: state.shapes.map(s => {
            if (s.id === shape.id) return { ...s, ...final };
            if (sh.groupId && s.groupId === sh.groupId) return { ...s, ...applyXformDelta(s, d) };
            const init = captured.get(s.id);
            if (init) return { ...s, ...applyXformDelta(init, d) };
            // Sürükleme sırasında doğan panel başlangıç dökümünde yoktur: gövdenin dönüşümünü alır.
            if (s.type === 'panel' && s.parameters?.parentShapeId === shape.id) return { ...s, ...final };
            const h = carry ? hostedInit.get(s.id) : undefined;
            return h ? { ...s, ...carry!(h) } : s;
          }) };
        });
        resyncModule();
      }
    };
    const onChange = () => {
      if (!groupRef.current || !isDragging || !initialRef.current) return;
      const d = deltaOf(initialRef.current.self, readXform(groupRef.current));
      initialRef.current.childPanels.forEach((init, panelId) => {
        const g = scene.getObjectByName(`shape-${panelId}`);
        if (!g) return;
        const x = applyXformDelta(init, d);
        g.position.set(...x.position); g.rotation.set(...x.rotation); g.scale.set(...x.scale);
      });
    };
    controls.addEventListener('dragging-changed', onDraggingChanged);
    controls.addEventListener('change', onChange);
    cleanupListenersRef.current = () => {
      controls.removeEventListener('dragging-changed', onDraggingChanged); controls.removeEventListener('change', onChange);
      // Gizmo sürükleme bitmeden kalktı (araç / seçim değişti): yarım hareket bırakılmaz, sahne depoya döner.
      if (initialRef.current) { initialRef.current = null; if (orbitControlsRef.current) orbitControlsRef.current.enabled = true; resyncModule(); }
    };
  }, [shape.id, orbitControlsRef, scene, resyncModule]);

  const isWireframe = S.viewMode === ViewMode.WIREFRAME;
  const isXray = S.viewMode === ViewMode.XRAY;
  const shouldShowAsReference = shape.isReferenceBox || shape.id === S.secondarySelectedShapeId;
  const hasPanels = S.shapes.some(s => s.type === 'panel' && s.parameters?.parentShapeId === shape.id);
  // REFERANS SEÇİMİ: extrude / hacim / döndürmede gövde de referans olabilir (ışın sırasının SONUNDA — önce paneller). Taşımada yalnız panel.
  const isRefMode = !!rp && rp.tool !== 'move' && rp.stage !== 'isolated';
  const isRefIsoBody = rp?.stage === 'isolated' && rp.isoId === shape.id;
  const isMoveRefPickActive = isRefMode;
  // Görünmez gövde mesh'i yalnız panel / yüz seçim modlarında bastırılır (ref modları muaf); hacim / kapak / arkalıkta her zaman.
  const isVolumePickOnThis = (S.volumePickMode !== null || S.doorPickMode || S.backPickMode || S.plinthPickMode) && isSelected;
  const suppressBodyRaycast = isRefIsoBody || (hasPanels && (S.panelSelectMode || S.raycastMode) && !isRefMode) || isVolumePickOnThis;
  const moveRefBodyHighlight = isMoveRefPickActive && moveRefHover;
  useEffect(() => { if (!isMoveRefPickActive && moveRefHover) setMoveRefHover(false); }, [isMoveRefPickActive, moveRefHover]);

  const partSelected = S.selectedPanelRow !== null || !!S.selectedPanelGroupId || !!S.selectedDoorGroupId || !!S.selectedBackGroupId
    || S.faceExtrudeMode || S.panelMoveMode || S.panelRotateMode;

  if (shape.isolated === false || !localGeometry) return null;
  // Referans seçiminde yalnız bırakılan şey bu gövde değilse gövde (ve üstündeki her şey) çizilmez.
  if (rp?.stage === 'isolated' && !isRefIsoBody) return null;
  // Yüz çiziminde izolasyon (DraftView): başka gövdeler gizlenir; hedef GÖVDE yüzüyse (panelleri gizli) gövde görünür kılınır.
  if (draftIso && draftIso.bodyId !== shape.id) return null;
  const isoBody = !!draftPreview || (draftIso?.kind === 'body' && draftIso.targetId === shape.id) || isRefIsoBody;

  // Dolaba yerleşmiş çekmece kasasının gövdesi: kendi başına seçilmez (tık dolaba geçer), çerçevesi çizilmez.
  const unitHost = drawerUnitHost(shape);
  const raycastProps = suppressBodyRaycast || unitHost ? { raycast: noRaycast } : {};
  const hoverProps = isMoveRefPickActive ? {
    onPointerOver: (e: any) => { e.stopPropagation(); setMoveRefHover(true); },
    onPointerOut: () => { if (moveRefHover) setMoveRefHover(false); },
  } : {};
  // Çekmece kasasının örnek küpü: hacmin çerçeve çizgileri çizilmez (kasa parçalarıyla görünür).
  // Çerçeve OTOMATİK (Goker, 22 Ara 2026: "bir panel varsa referans kübün outline çizgileri otomatik iptal olsun … açılırsa özellikle açık tutalım kapatana
  // kadar"): gövdenin paneli olunca küpün çizgileri kalkar; araç çubuğundaki düğme açıksa (showOutlines) hep çizilir.
  // Aksesuarın KENDİ gövdesi (bulaşık makinesi, tablo …): kutusu yalnız seçim içindir — çerçevesi çizilmez (araç çubuğundaki düğme açıksa çizilir).
  const itemBody = isItemBody(shape);
  const outlinesVisible = !unitHost && S.drawerEdit?.shapeId !== shape.id && (S.showOutlines || (!hasPanels && !itemBody) || S.raycastMode || !!S.volumePickMode || S.doorPickMode || S.backPickMode || S.plinthPickMode || isoBody);
  const outline = (color: string, width: number, depthWrite: boolean, onTop = false) => outlinesVisible && edgePoints && (
    <Line points={edgePoints} segments color={color} lineWidth={width} transparent={onTop} depthTest={!onTop} depthWrite={depthWrite && !onTop}
      renderOrder={onTop ? XRAY_EDGE.order : 1} raycast={noRaycast} />
  );
  // MODÜL SEÇİLİ: dolabın ekrandaki dış hattı kalın turuncu (SelOutline). Tel kafeste gövdenin çizgileri turuncu.
  const block = isSelected && !shouldShowAsReference && !S.panelSelectMode && !partSelected && !S.raycastMode && !isVolumePickOnThis && !rp && !draftIso && !draftPreview && !unitHost && S.viewMode !== ViewMode.RENDER;
  const accented = shouldShowAsReference;
  const geoUuid = shape.geometry?.uuid || '';
  const bodyEmissive = moveRefBodyHighlight ? REF_COLORS.hoverCss : '#000000';
  const bodyOpacity = isRefIsoBody ? 0.72 : isoBody ? 0.14 : hasPanels || itemBody ? (moveRefBodyHighlight ? 0.35 : 0) : (moveRefBodyHighlight ? 0.5 : 0.06);

  return (
    <>
      <group ref={attachGroup} name={`shape-${shape.id}`} userData={block && !isWireframe ? SEL_UD.module : SEL_UD.none}
        onClick={(e) => {
          if (rp && rp.tool !== 'move') { e.stopPropagation(); if (isRefMode) pickRefPanelFromEvent(e, rp); return; }
          if (S.panelMoveMode && S.panelMoveValueMode === 'ref' && !!S.panelMoveRefSourceVertex) { e.stopPropagation(); return; }
          // Aktif panel aracı: stopPropagation YOK — arkadaki panelin araç işleyicisi olayı alsın.
          if (S.faceExtrudeMode || S.panelMoveMode || S.panelRotateMode) return;
          if (S.volumePickMode || S.doorPickMode || S.backPickMode || S.plinthPickMode) { e.stopPropagation(); return; }
          if (S.panelSelectMode && hasPanels) return;
          e.stopPropagation();
          if (e.nativeEvent.ctrlKey || e.nativeEvent.metaKey) {
            S.selectSecondaryShape(shape.id === S.secondarySelectedShapeId ? null : shape.id);
          } else {
            S.selectShape(shape.id);
            S.selectSecondaryShape(null);
            if (S.panelSelectMode || hasPanels) S.setSelectedPanelRow(null);
          }
        }}
        onDoubleClick={(e) => { e.stopPropagation(); if (itemBody) { setAccOpen(true); return; } if (!pickingPanels()) enterBodyEdit(shape.id); }}
        onContextMenu={(e: any) => { if (isMoveRefPickActive) e.stopPropagation(); }}>
        {!isWireframe && !isXray && !shouldShowAsReference && (
          <>
            {/* Gövde kutusu yalnız seçim / çerçeve içindir (neredeyse saydam): gölge DÜŞÜRMEZ — gölge eklenen panellerden gelir. */}
            <mesh ref={meshRef} geometry={drawGeometry} {...raycastProps} {...hoverProps}>
              <meshStandardMaterial color="#c8c8c8" emissive={bodyEmissive} emissiveIntensity={moveRefBodyHighlight ? 0.9 : 0}
                metalness={0} roughness={1.0} transparent opacity={bodyOpacity}
                side={THREE.DoubleSide} depthWrite={false} flatShading={false} polygonOffset polygonOffsetFactor={4} polygonOffsetUnits={8} />
            </mesh>
            {outline(EDGE_COLOR, EDGE_LINE_WIDTH, false)}
          </>
        )}
        {isWireframe && (
          <>
            <mesh ref={meshRef} geometry={drawGeometry} visible={false} {...raycastProps} />
            {!block && outline(WIRE_COLOR, accented ? EDGE_LINE_WIDTH + 0.75 : EDGE_LINE_WIDTH + 0.25, true)}
          </>
        )}
        {(isXray || shouldShowAsReference) && (
          <>
            <mesh ref={meshRef} geometry={drawGeometry} {...raycastProps}>
              <meshStandardMaterial color={shouldShowAsReference ? '#ef4444' : '#c8c8c8'} emissive="#000000" emissiveIntensity={0} metalness={0} roughness={1.0}
                transparent opacity={hasPanels || (itemBody && !shouldShowAsReference) ? 0 : shouldShowAsReference ? 0.2 : 0.06} side={THREE.DoubleSide} depthWrite={false} flatShading={false} />
            </mesh>
            {outline(shouldShowAsReference ? '#991b1b' : XRAY_EDGE.color, (accented ? EDGE_LINE_WIDTH + 0.5 : EDGE_LINE_WIDTH) + XRAY_EDGE.extra, false, isXray)}
          </>
        )}

        {block && isWireframe && edgePoints && <Line points={edgePoints} segments color={MODULE_SELECT.outline} lineWidth={MODULE_SELECT.width} renderOrder={5} raycast={noRaycast} />}
        {isSelected && S.raycastMode && <FaceRaycastOverlay key={`raycast-${shape.id}-${geoUuid}`} shape={shape} allShapes={S.shapes} />}
        {isSelected && S.volumePickMode && <VolumePickOverlay shape={shape} allShapes={S.shapes} />}
        {isSelected && S.doorPickMode && <DoorPickOverlay shape={shape} />}
        {isSelected && S.backPickMode && <BackPickOverlay shape={shape} />}
        {isSelected && S.plinthPickMode && <PlinthPickOverlay shape={shape} />}
        {!draftIso && !draftPreview && !isRefIsoBody && <PlinthSets shape={shape} />}
        {!draftIso && !draftPreview && !isRefIsoBody && <ConnectorParts shape={shape} xray={isXray} />}
        {!draftIso && !draftPreview && !isRefIsoBody && <DrawerUnitRails shape={shape} />}
        {!draftIso && !draftPreview && !isRefIsoBody && <DoorHinges shape={shape} />}
        {!draftIso && !draftPreview && !isRefIsoBody && <DoorLifts shape={shape} />}
        {!draftIso && !draftPreview && !isRefIsoBody && <DoorHandles shape={shape} />}
        {!draftIso && !draftPreview && !isRefIsoBody && <BackHangers shape={shape} />}
        {!draftIso && !draftPreview && !isRefIsoBody && bodyItemsOf(shape).length > 0 && <BodyItems shape={shape} />}
        {S.faceExtrudeMode && S.faceExtrudeCavityGroupId && !isRefIsoBody && <CavityEditOverlay shape={shape} />}
        {S.faceExtrudeMode && S.faceExtrudePlinthId && <PlinthEditOverlay shape={shape} />}
        {!draftIso && !draftPreview && !isRefIsoBody && <VirtualFaceOverlay shape={shape} />}
        {S.showFaceRoles && isSelected && <BodyFaceRoleLabels shape={shape} hovered={S.faceRoleHover?.shapeId === shape.id ? S.faceRoleHover!.gi : null} />}
        {S.faceRoleHover && S.faceRoleHover.shapeId === shape.id && <FaceRoleHighlight shape={shape} faces={refFaces} groups={refFaceGroups} gi={S.faceRoleHover.gi} />}
      </group>

      {/* Ölçek tutamakları (kutu dışındaki gövdeler). Taşıma / döndürme / noktadan noktaya: ModuleTools (oklar, halkalar, önizleme, yakalama). */}
      {isSelected && S.activeTool === Tool.SCALE && groupRef.current && !shape.isReferenceBox && !S.panelSelectMode && !partSelected && S.tempBodyId !== shape.id && (
        <TransformControls key={geometryKey} ref={transformRefCallback} object={groupRef.current} mode="scale" size={0.8} />
      )}
    </>
  );
});
ShapeWithTransform.displayName = 'ShapeWithTransform';

// ════════════════════════════════════════ 2. SAHNE (gizmolar, kamera, Canvas) ════════════════════════════════════════
/* Sahne — gizmolar, ViewCube, kamera denetimi, ref-akış onayları ve ana Canvas. */

const RENDER_ORDER = 999;
export const DOT_RENDER_ORDER = 1009;
const DOT_UNIT = new THREE.CircleGeometry(1, 32);
const DOT_IVORY = '#fffdf9';
const FONT = '"Inter", "SF Pro Display", system-ui, sans-serif';
export const AXIS_RGB: Record<AxisLetter, { main: string; hover: string }> = {
  x: { main: '#ef4444', hover: '#f87171' }, y: { main: '#22c55e', hover: '#4ade80' }, z: { main: '#3b82f6', hover: '#60a5fa' },
};
const vertEq = (a: Vec3 | null, b: Vec3, tol = 0.5) =>
  !!a && Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol && Math.abs(a[2] - b[2]) < tol;
const hoverCursor = (on: boolean) => { document.body.style.cursor = on ? 'pointer' : 'default'; };
const worldOf = (v: THREE.Vector3, m: THREE.Matrix4): Vec3 => { const w = v.clone().applyMatrix4(m); return [w.x, w.y, w.z]; };

export function worldPerPixel(camera: THREE.Camera, viewportHeight: number, worldPos: THREE.Vector3): number {
  const persp = camera as THREE.PerspectiveCamera;
  if (persp.isPerspectiveCamera) {
    const dist = persp.position.distanceTo(worldPos);
    return (2 * Math.tan(((persp.fov * Math.PI) / 180) / 2) * dist) / Math.max(viewportHeight, 1);
  }
  const ortho = camera as THREE.OrthographicCamera;
  return (ortho.top - ortho.bottom) / (ortho.zoom || 1) / Math.max(viewportHeight, 1);
}

interface GizmoDotProps {
  position: Vec3;
  isSelected: boolean;
  accent?: string;
  onClick: (pos: Vec3) => void;
  groupRef?: (g: THREE.Group | null) => void;
}

const DotMat = ({ color, opacity = 1 }: { color: string; opacity?: number }) =>
  <meshBasicMaterial color={color} transparent opacity={opacity} depthTest={false} depthWrite={false} toneMapped={false} />;

/** İmlecin üzerinde durduğu nokta: tuval seviyesindeki seçiciler (MoveRefPanelPicker) nokta tıklamasını panel tıklaması saymasın. */
let _hoveredDot: THREE.Group | null = null;
export function GizmoDot({ position, isSelected, accent = '#44403c', onClick, groupRef }: GizmoDotProps) {
  const [hovered, setHovered] = useState(false);
  const g = useRef<THREE.Group | null>(null);
  // Nokta, üzerindeyken kaldırılırsa (kaynak köşe seçilince liste kapanır) pointerout gelmez → iz burada silinir.
  useEffect(() => { const el = g.current; return () => { if (_hoveredDot === el) _hoveredDot = null; }; }, []);
  const filled = hovered || isSelected;
  const diameterPx = isSelected ? 12 : hovered ? 13 : 10;
  useFrame(({ camera, size }) => {
    const o = g.current;
    if (!o) return;
    o.quaternion.copy(camera.quaternion);
    o.scale.setScalar((diameterPx / 2) * worldPerPixel(camera, size.height, o.position));
  });
  // Tıklama önceliği: disk panellerin önünde sayılsın (mesafe 0); gizliyken (çakışan köşe) hiç yakalanmasın.
  const hitRaycast = function (this: THREE.Mesh, rc: THREE.Raycaster, hits: THREE.Intersection[]) {
    if (!g.current?.visible) return;
    const before = hits.length;
    THREE.Mesh.prototype.raycast.call(this, rc, hits);
    for (let i = before; i < hits.length; i++) hits[i].distance = 0;
  };
  return (
    <group ref={el => { g.current = el; groupRef?.(el); }} position={position} renderOrder={DOT_RENDER_ORDER}>
      {isSelected && (
        <mesh geometry={DOT_UNIT} scale={2.1} renderOrder={DOT_RENDER_ORDER} raycast={noRaycast}><DotMat color={accent} opacity={0.2} /></mesh>
      )}
      <mesh geometry={DOT_UNIT} scale={1.3} position={[0.12, -0.18, 0]} renderOrder={DOT_RENDER_ORDER + 1} raycast={noRaycast}>
        <DotMat color="#281e14" opacity={0.22} />
      </mesh>
      <mesh geometry={DOT_UNIT} renderOrder={DOT_RENDER_ORDER + 2} raycast={noRaycast}><DotMat color={filled ? DOT_IVORY : accent} /></mesh>
      <mesh geometry={DOT_UNIT} scale={0.6} renderOrder={DOT_RENDER_ORDER + 3} raycast={noRaycast}><DotMat color={filled ? accent : DOT_IVORY} /></mesh>
      <mesh name="gz-dot" geometry={DOT_UNIT} scale={2.4} raycast={hitRaycast}
        onClick={e => { e.stopPropagation(); onClick(position); }}
        onPointerOver={e => { e.stopPropagation(); setHovered(true); hoverCursor(true); _hoveredDot = g.current; }}
        onPointerOut={() => { setHovered(false); hoverCursor(false); if (_hoveredDot === g.current) _hoveredDot = null; }}>
        <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Gerçek köşeler (dünya) — taşıma / döndürme referans noktaları. Panelin BİÇİM ağından okunur (Geometry.outlineGeometry): çizimin verdiği
 *  şekil dahil, kanal / delik / bağlayıcı kesimleri HARİÇ (her delik çemberi onlarca nokta ekliyordu). Eğri kenarın (yay, daire, radüs)
 *  ara noktaları da köşe değildir: yalnız yayın düz kenarla buluştuğu uçlar kalır. */
export function computeRealCorners(panelShape: Shape): Vec3[] {
  const geo = outlineGeometry(panelShape) ?? panelShape.geometry;
  if (!geo) return [];
  const edges = new THREE.EdgesGeometry(geo, 1);
  const ep = edges.getAttribute('position') as THREE.BufferAttribute;
  const k = (x: number, y: number, z: number) => `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
  const incident = new Map<string, Array<{ d: THREE.Vector3; len: number }>>();
  const pts = new Map<string, THREE.Vector3>();
  for (let i = 0; i + 1 < ep.count; i += 2) {
    const a = new THREE.Vector3(ep.getX(i), ep.getY(i), ep.getZ(i));
    const b = new THREE.Vector3(ep.getX(i + 1), ep.getY(i + 1), ep.getZ(i + 1));
    const len = a.distanceTo(b);
    if (len < 1e-4) continue;
    const ka = k(a.x, a.y, a.z), kb = k(b.x, b.y, b.z);
    const d = b.clone().sub(a).divideScalar(len);
    if (!incident.has(ka)) incident.set(ka, []);
    if (!incident.has(kb)) incident.set(kb, []);
    incident.get(ka)!.push({ d: d.clone(), len });
    incident.get(kb)!.push({ d: d.clone().negate(), len });
    pts.set(ka, a); pts.set(kb, b);
  }
  edges.dispose();
  const mat = getShapeMatrix(panelShape);
  const result: Vec3[] = [];
  for (const [key, v] of pts) {
    const inc = incident.get(key);
    if (!inc || inc.length === 0) continue;
    if (inc.length === 2 && inc[0].d.dot(inc[1].d) < -0.999) continue; // düz kenarın ara noktası
    // Eğri kenarın ara noktası: neredeyse karşılıklı (< ~25°) ve boyları yakın iki kenar = aynı yayın ardışık kirişleri. Tam doğrusal çift
    // (T birleşimi) ve boyları çok farklı çift (düz kenar ↔ yay ucu) köşe sayılır.
    let curve = false;
    for (let i = 0; i < inc.length && !curve; i++) for (let j = i + 1; j < inc.length; j++) {
      const dot = inc[i].d.dot(inc[j].d);
      if (dot < -0.9 && dot > -0.999999 && Math.max(inc[i].len, inc[j].len) < 4 * Math.min(inc[i].len, inc[j].len)) { curve = true; break; }
    }
    if (curve) continue;
    result.push(worldOf(v, mat));
  }
  // Sonradan bükülmüş panel: büküm noktalarındaki (bombenin tepesi / çukuru) kenar noktaları da tutulabilir.
  if (panelShape.parameters?._bendBase) for (const q of bendRefPoints(panelShape)) result.push(worldOf(new THREE.Vector3(...q), mat));
  return result;
}

/** Ekranda üst üste binen noktalardan yalnız kameraya en yakını (ya da `preferred`) görünür; konum asla ötelenmez. */
function resolveDotOverlap(
  camera: THREE.Camera, size: { width: number; height: number },
  marks: Array<{ pos: Vec3; group: number }>, preferred: (i: number) => boolean,
  groups: (THREE.Group | null)[], tmp: THREE.Vector3, overlapPx = 4,
): void {
  const n = marks.length;
  if (!n) return;
  const sx = new Array<number>(n), sy = new Array<number>(n), dist = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    tmp.set(...marks[i].pos);
    dist[i] = camera.position.distanceTo(tmp);
    const v = tmp.project(camera);
    sx[i] = (v.x * 0.5 + 0.5) * size.width;
    sy[i] = (1 - (v.y * 0.5 + 0.5)) * size.height;
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => (Number(preferred(b)) - Number(preferred(a))) || (dist[a] - dist[b]));
  const shown: number[] = [];
  const visible = new Array<boolean>(n).fill(false);
  for (const i of order) {
    const clash = shown.some(j => marks[j].group === marks[i].group && Math.hypot(sx[i] - sx[j], sy[i] - sy[j]) < overlapPx);
    if (!clash) { shown.push(i); visible[i] = true; }
  }
  for (let i = 0; i < n; i++) { const el = groups[i]; if (el && el.visible !== visible[i]) el.visible = visible[i]; }
}

function useDotOverlap(marks: Array<{ pos: Vec3; group: number }>, preferred: (i: number) => boolean) {
  const markRefs = useRef<(THREE.Group | null)[]>([]);
  const tmpVec = useRef(new THREE.Vector3());
  useFrame(({ camera, size }) => resolveDotOverlap(camera, size, marks, preferred, markRefs.current, tmpVec.current));
  return (i: number) => (el: THREE.Group | null) => { markRefs.current[i] = el; };
}

// Ekran-ölçeği kilidi: iki kilit arasında ekranda sabit boy (~TARGET_PX); dışında dünya ölçüsü donar (MIN/MAX_SCALE).
const TARGET_PX = 56, MIN_SCALE = 0.45, MAX_SCALE = 2.20;

function useScreenLockedScale(ref: React.RefObject<THREE.Group | THREE.Mesh>, baseLength: number) {
  const wp = useRef(new THREE.Vector3());
  useFrame(({ camera, size }) => {
    const o = ref.current;
    if (!o || baseLength <= 0) return;
    o.getWorldPosition(wp.current);
    o.scale.setScalar(THREE.MathUtils.clamp(TARGET_PX * worldPerPixel(camera, size.height, wp.current) / baseLength, MIN_SCALE, MAX_SCALE));
  });
}

export const AXIS_DISPLAY: Record<string, string> = { 'x+': '+X', 'x-': '−X', 'y+': '+Y', 'y-': '−Y', 'z+': '+Z', 'z-': '−Z' };

/* BAZA AYAĞI SETİ (PlinthService) — seçme kaplaması, çizim ve ok gizmosu. */
/** Seçme: gövde + altındaki varsayılan yükseklik tıklanır; adaylar (alt panelin altı · gövdenin altı) raf/dikme gibi döner, sağ tık yerleştirir. */
export const PlinthPickOverlay: React.FC<{ shape: any }> = ({ shape }) => {
  const s = useStoreFields('plinthPickMode', 'plinthPickCandidates', 'plinthPickIndex', 'setPlinthPick', 'plinthPickHeight', 'shapes', 'virtualFaces');
  const { plinthPickMode: active, plinthPickHeight: H, shapes, virtualFaces } = s;
  const hitBox = useMemo(() => (active ? plinthPickBox(shape) : null), [active, shape]);
  const pickGeo = useMemo(() => (hitBox ? pickBoxGeometry(hitBox) : null), [hitBox]);
  useAutoDispose(pickGeo);
  useDisposable(pickGeo);
  // ÖN YÖN gövdenin parametresidir (bodyFrontAxis: parametre → kapaklar → +Z).
  const candsAt = () => (active ? plinthCandidates(shape, shapes, virtualFaces, H, bodyFrontAxis(shape).facing) : []);
  const selected = s.plinthPickCandidates[s.plinthPickIndex] || null;
  const cycle = usePickCycle<PlinthPick>(active, candsAt, s.setPlinthPick, () => { if (selected) confirmPlinthPick(shape.id, selected, useAppStore.getState().placementName); });
  const { hoverPick } = cycle;
  // Aday hacim gerçek şekliyle (bölge prizması: L gövde, çıkarma, yanlar arası); bölge yoksa kutu
  const pickMesh = (p: PlinthPick) => (p.poly && p.poly.length >= 3
    ? (() => { const geo = prismGeometry(p.poly, p.box.min[1], p.box.max[1]); return { geo, edgePts: edgePointsOf(geo, 1) }; })()
    : surfaceMesh(boxesSurface(p.boxes?.length ? p.boxes : [p.box])));
  const selectedMesh = useMemo(() => (selected ? pickMesh(selected) : null), [selected]);
  const hoverMesh = useMemo(() => (hoverPick ? pickMesh(hoverPick) : null), [hoverPick]);
  useDisposable(selectedMesh?.geo); useDisposable(hoverMesh?.geo);
  if (!active || !pickGeo) return null;
  const hoverIsSelected = !!hoverPick && !!selected && hoverPick.key === selected.key;
  return (
    <>
      <PickHitBox geometry={pickGeo} cycle={cycle} />
      {hoverMesh && !hoverIsSelected && (
        <mesh geometry={hoverMesh.geo} raycast={noRaycast} renderOrder={5}><FillMat color={PICK_COLORS.hover} opacity={SEL_COLORS.volumeHoverOpacity} /></mesh>
      )}
      {selectedMesh && (
        <>
          <mesh geometry={selectedMesh.geo} raycast={noRaycast} renderOrder={6}><FillMat color={PICK_COLORS.selected} opacity={SEL_COLORS.volumeActiveOpacity} /></mesh>
          {selectedMesh.edgePts.length >= 2 && <EdgeLines points={selectedMesh.edgePts} color={PICK_COLORS.selectedEdge} width={SEL_COLORS.edgeWidth} order={7} />}
        </>
      )}
    </>
  );
};
/** Setler (gövde-yerel çerçevede): ayak silindirleri + taban diski; tık satırı seçer; seçili sette oklar. */
/* Yerleşik plastik baza ayağı: taban + ayar mili + kovan + tabla; ölçüler Ø ve set yüksekliğinden. */
const FOOT_COLORS = { plastic: '#2b2a28', housing: '#34322f', plate: '#2f2d2a', screw: '#8c8a86' } as const;
function lathe(profile: Array<[number, number]>, seg = 40): THREE.LatheGeometry {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}
/** Ayak geometrileri (set yüksekliği h, taban çapı d) — aynı (h, d) için önbellek. */
const footGeoCache = new Map<string, { base: THREE.BufferGeometry; stem: THREE.BufferGeometry; housing: THREE.BufferGeometry; plate: THREE.BufferGeometry; screwR: number }>();
function plinthFootGeometries(h: number, d: number) {
  const key = `${round1(h)}|${round1(d)}`;
  const hit = footGeoCache.get(key); if (hit) return hit;
  const r = Math.max(10, d / 2), rs = r * 0.5, rh = r * 0.7, plateR = r * 1.15, baseH = Math.min(12, h * 0.15);
  // Taban: düz oturma yüzü, yuvarlatılmış kenar, mile geçişte boyun
  const base = lathe([[0, 0], [r, 0], [r, baseH * 0.45], [r * 0.93, baseH * 0.8], [r * 0.75, baseH], [rs * 1.15, baseH], [rs * 1.15, baseH + 3], [0, baseH + 3]]);
  // Dişli mil: kovanın altına kadar görünür; dişler 3 mm hatveli zigzag profil
  const stemTop = Math.max(baseH + 6, h * 0.62), pitch = 3, depth = Math.min(1.2, rs * 0.12);
  const prof: Array<[number, number]> = [[0, baseH + 2], [rs - depth, baseH + 2]];
  for (let y = baseH + 2; y < stemTop - pitch; y += pitch) prof.push([rs, y + pitch * 0.5], [rs - depth, y + pitch]);
  prof.push([rs - depth, stemTop], [0, stemTop]);
  const stem = lathe(prof, 32);
  // Kovan (ayar yuvası): alt ucu hafif konik, gövdede tutma kanalları, üstte tablaya geçiş
  const hb = Math.max(baseH + 8, h * 0.5), ht = h - 4;
  const hp: Array<[number, number]> = [[0, hb], [rh * 0.9, hb], [rh, hb + 3]];
  const ribs = Math.max(2, Math.floor((ht - hb - 10) / 6));
  for (let i = 0; i < ribs; i++) { const y = hb + 6 + i * 6; hp.push([rh, y], [rh * 0.94, y + 1.5], [rh * 0.94, y + 3.5], [rh, y + 5]); }
  hp.push([rh, ht - 2], [rh * 0.8, ht], [0, ht]);
  const housing = lathe(hp, 40);
  // Montaj tablası: kalın disk + 4 vida yuvası
  const plate = new THREE.CylinderGeometry(plateR, plateR * 0.96, 4, 40).translate(0, h - 2, 0);
  const out = { base, stem, housing, plate, screwR: plateR * 0.72 };
  if (footGeoCache.size > 64) footGeoCache.clear();
  footGeoCache.set(key, out);
  return out;
}
function PlinthFoot({ h, d, xray, onClick, pickable = true }: { h: number; d: number; xray: boolean; onClick: (e: any) => void; pickable?: boolean }) {
  const g = useMemo(() => plinthFootGeometries(h, d), [h, d]);
  const mat = (color: string, rough = 0.62) => (
    <meshStandardMaterial color={color} metalness={0.05} roughness={rough} transparent={xray} opacity={xray ? 0.35 : 1} />
  );
  const ev = pickable ? { onClick, onPointerOver: (e: any) => { e.stopPropagation(); hoverCursor(true); }, onPointerOut: () => hoverCursor(false) }
    : { raycast: noRaycast };
  return (
    <group>
      <mesh geometry={g.base} castShadow receiveShadow {...ev}>{mat(FOOT_COLORS.plastic, 0.7)}</mesh>
      <mesh geometry={g.stem} castShadow {...ev}>{mat(FOOT_COLORS.plastic, 0.55)}</mesh>
      <mesh geometry={g.housing} castShadow {...ev}>{mat(FOOT_COLORS.housing, 0.65)}</mesh>
      <mesh geometry={g.plate} castShadow {...ev}>{mat(FOOT_COLORS.plate, 0.6)}</mesh>
      {[45, 135, 225, 315].map(a => (
        <mesh key={a} position={[Math.cos(a * Math.PI / 180) * g.screwR, h - 0.2, Math.sin(a * Math.PI / 180) * g.screwR]} raycast={noRaycast}>
          <cylinderGeometry args={[2.2, 2.2, 1.2, 12]} />
          <meshStandardMaterial color={FOOT_COLORS.screw} metalness={0.6} roughness={0.35} transparent={xray} opacity={xray ? 0.35 : 1} />
        </mesh>
      ))}
    </group>
  );
}

/** Seçilince içindekiler ortak konturla çevrilen grup. */
const MarkedGroup: React.FC<{ on: boolean; children: React.ReactNode }> = ({ on, children }) => <group ref={useSelMark(on)}>{children}</group>;
/** Setler (gövde-yerel çerçevede): plastik baza ayakları; tık satırı seçer, seçili setin ayakları konturlanır. Bölge yalnız hacim düzenlemede (PlinthEditOverlay). */
export const PlinthSets: React.FC<{ shape: any }> = ({ shape }) => {
  const { plinthSets, selectedPanelRow, setSelectedPanelRow, viewMode, shapes, raycastMode, legPresets, legModels, accessoryModels } =
    useStoreFields('plinthSets', 'selectedPanelRow', 'setSelectedPanelRow', 'viewMode', 'shapes', 'raycastMode',
      'legPresets', 'legModels', 'accessoryModels');
  const sets = useMemo(() => plinthSetsOf(shape.id, plinthSets), [plinthSets, shape.id]);
  // Etkin bölge: taban zeminde, üst bağlı alt panelden (canlı), şekil gövde + erken yanlardan (L / çentik) — ayaklar bölgenin içinde.
  const regions = useMemo(() => sets.map(set => plinthRegionOf(set, shapes)), [sets, shapes]);
  // Etkin ayak düzeni kayıtlı setten: kütüphane değişince ayaklar yenilenir.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const legsOf = useMemo(() => sets.map(set => plinthLegsOf(set.legs)), [sets, legPresets, legModels, accessoryModels]);
  // Ayak çerçeveleri: yer + sağ / ön yönü (aynalı ayakta ters) — model ve paneldeki delikler aynı çerçeveyi okur.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const frames = useMemo(() => sets.map(set => plinthLegFrames(set, shapes)), [sets, shapes, legsOf]);
  if (!sets.length || viewMode === ViewMode.WIREFRAME) return null;
  const xray = viewMode === ViewMode.XRAY;
  return (
    <>
      {sets.map((set, k) => {
        const active = selectedPanelRow === plinthRowKey(set.id);
        const box = regions[k].bbox, h = box.max[1] - box.min[1], y0 = box.min[1];
        const click = (e: any) => { e.stopPropagation(); setSelectedPanelRow(active ? null : plinthRowKey(set.id), shape.id); };
        // Model, Ø ve delikler seçili AYAKTAN, düzen DİZİLİMDEN; kütüphanede ayak yoksa yerleşik ayak.
        const L = legsOf[k];
        return (
          <MarkedGroup key={set.id} on={active}>
            {frames[k].map((p, i) => (
              <group key={i} matrixAutoUpdate={false} matrix={legFrameMatrix(p, y0)}>
                {/* Panel yerleştirme kipinde ayaklar tıklamayı ALMAZ: ışın gövdenin yüz seçimine gider (setin üstü orada aday) */}
                <LegFoot legModelId={L.legModelId} h={h} d={L.diameter} xray={xray} onClick={click} pickable={!raycastMode} />
              </group>
            ))}
          </MarkedGroup>
        );
      })}
    </>
  );
};
/** Ayağın çerçevesi → matris: yerel +X ayağın sağı, +Z önü (aynalı ayakta ters — three eksi ölçekte yüz yönünü kendisi çevirir). */
function legFrameMatrix(f: PlinthLegFrame, y0: number): THREE.Matrix4 {
  return new THREE.Matrix4().set(f.ex[0], 0, f.ez[0], f.x, 0, 1, 0, y0, f.ex[1], 0, f.ez[1], f.z, 0, 0, 0, 1);
}
const REP_FOOT: Record<LegTone, { color: string; rough: number; metal: number }> = {
  foot: { color: FOOT_COLORS.plastic, rough: 0.7, metal: 0.05 }, tube: { color: '#32302d', rough: 0.55, metal: 0.05 }, collar: { color: FOOT_COLORS.housing, rough: 0.65, metal: 0.05 },
  plate: { color: '#3b3835', rough: 0.6, metal: 0.05 }, pin: { color: FOOT_COLORS.screw, rough: 0.35, metal: 0.6 },
};
/** SETİN AYAĞI: seçili ayak kaydına göre — temsili ayak (AccessoryService.legRepParts; pimleri paneldeki deliklere girer) ya da kendi modeli
 *  (ImportedFoot). Kayıt yoksa yerleşik ayak. */
export function LegFoot({ legModelId, h, d, xray, onClick, pickable = true }: Parameters<typeof PlinthFoot>[0] & { legModelId: string | null | undefined }) {
  const { legModels } = useStoreFields('legModels');
  const leg = legModelId ? legModels.find(x => x.id === legModelId) : undefined;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const parts = useMemo(() => (leg && legKindOf(leg) === 'rep' ? legRepParts(leg.rep, h, leg.panelHoles) : null), [leg?.rep, leg?.panelHoles, leg?.kind, h]);
  if (!leg) return <PlinthFoot h={h} d={d} xray={xray} onClick={onClick} pickable={pickable} />;
  if (!parts) return <ImportedFoot legModelId={leg.id} h={h} d={d} xray={xray} onClick={onClick} pickable={pickable} />;
  const ev = pickable ? { onClick, onPointerOver: (e: Parameters<typeof onClick>[0]) => { e.stopPropagation(); hoverCursor(true); }, onPointerOut: () => hoverCursor(false) } : { raycast: noRaycast };
  return (
    <group>
      {parts.map(p => (
        <mesh key={p.tone} geometry={p.geo} castShadow={p.tone !== 'pin'} receiveShadow {...(p.tone === 'pin' ? { raycast: noRaycast } : ev)}>
          <meshStandardMaterial color={REP_FOOT[p.tone].color} metalness={REP_FOOT[p.tone].metal} roughness={REP_FOOT[p.tone].rough} side={THREE.DoubleSide} transparent={xray} opacity={xray ? 0.35 : 1} />
        </mesh>
      ))}
    </group>
  );
}
/* Aksesuar kütüphanesinden ayak: parçalar alt alta, `stem` set yüksekliğine göre ölçeklenir; geometri yoksa yerleşik ayak. */
export function useLegAssembly(legModelId: string | null | undefined, h: number): LegAssemblyPart[] | null {
  const { legModels } = useStoreFields('legModels');
  const [tick, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  const leg = legModelId ? legModels.find(x => x.id === legModelId) : undefined;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (leg ? legAssembly(leg, h) : null), [leg, h, tick]);
}
const IMPORTED_FOOT_COLORS: Record<string, string> = { base: FOOT_COLORS.plastic, stem: FOOT_COLORS.housing, top: FOOT_COLORS.plate };
/** BAĞLAYICI MODELLERİ: gövdenin birleşim noktalarında (gövde-yerel), bağlayıcı editöründeki duruşuyla. Tıklanmaz; rengi katmanından.
 *  ÖRNEKLEMELİ ÇİZİM (Goker, 18 Ara 2026 — performans): aynı model + aynı malzemedeki bütün parçalar TEK InstancedMesh, tek çizim çağrısı
 *  ve ortak malzeme. Eskiden her parça ayrı ağ + ayrı malzeme idi (4 dolapta 100 ağ, 100 malzeme → gölge geçişiyle kare başına ~200 çağrı). */
type ConnBatch = { key: string; geo: THREE.BufferGeometry; metal: boolean; color: string; mats: THREE.Matrix4[]; /** örnek başına: takıldığı panel · birleşimin öteki paneli */ owners: string[]; mates: string[] };
const CONN_HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0), _connM = new THREE.Matrix4(), _connS = new THREE.Matrix4();
function ConnectorParts({ shape, xray }: { shape: { id: string }; xray: boolean }) {
  const { shapes, virtualFaces, panelGroups, connectors, panelTypeConfig, accessoryLayers } =
    useStoreFields('shapes', 'virtualFaces', 'panelGroups', 'connectors', 'panelTypeConfig', 'accessoryLayers');
  const [tick, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  // Birleşimler motorun işi BİTİNCE okunur (her panel yazımında yeniden hesaplanmaz). Sahnenin durulması beklenmez: yeni yerleşen panelin
  // bağlayıcıları onun giriş animasyonuyla birlikte gelir (ConnInstances ↔ `entering`), havada durmaz.
  const [items, setItems] = useState<ConnPartInstance[]>([]);
  useEffect(() => {
    const read = () => setItems(old => { const next = connectorPartInstances(shape.id); return next.length || old.length ? next : old; });
    if (!entryGate.busy) { read(); return; }
    const off = onEngineIdle(() => { off(); read(); });
    return off;
  }, [shape.id, shapes, virtualFaces, panelGroups, connectors, panelTypeConfig]);
  const batches = useMemo(() => {
    const by = new Map<string, ConnBatch>(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (const it of items) {
      const g = accessoryGeometryNow(it.modelId);
      if (!g) continue;
      const layer = accessoryLayers.find(l => l.id === it.layerId);
      // "Metal" katmanındaki parça (kam, mil, vida) öteki donanımla aynı çelik görünümde; plastik gövde katmanının renginde, mat.
      const metal = !!layer && /metal|steel|zinc|nickel/i.test(layer.name), color = layer?.color ?? LAYER_DEFAULT_COLOR;
      const key = `${it.modelId}|${metal ? 'metal' : color}`;
      let b = by.get(key);
      if (!b) { b = { key, geo: g.geo, metal, color, mats: [], owners: [], mates: [] }; by.set(key, b); }
      b.mats.push(new THREE.Matrix4().compose(p.set(...it.pos), q.set(...it.quat), sc.set(...(it.scale ?? [1, 1, 1]))));
      b.owners.push(it.owner); b.mates.push(it.mate);
    }
    return [...by.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, accessoryLayers, tick]);
  if (!batches.length) return null;
  return <>{batches.map(b => <ConnInstances key={`${b.key}|${b.mats.length}`} b={b} xray={xray} />)}</>;
}
function ConnInstances({ b, xray }: { b: ConnBatch; xray: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current; if (!m) return;
    const offs: Array<() => void> = [];
    b.mats.forEach((x, i) => {
      // Paneli (yoksa birleşimin öteki paneli) hâlâ giriyorsa: görünene dek gizli, sonra onun dönüşümüyle; yerleşince kendi yerinde.
      const rec = entering.get(b.owners[i]) ?? entering.get(b.mates[i]);
      if (!rec) { m.setMatrixAt(i, x); return; }
      const e = x.elements, f = (r: EntryRec | null) => {
        if (!r) m.setMatrixAt(i, x);
        else {
          // Oluşma cephesi parçanın yerinden geçerken 12 mm'lik bantta büyüyerek belirir.
          const d = r.cut ? e[12] * r.cut.axis.x + e[13] * r.cut.axis.y + e[14] * r.cut.axis.z : 0;
          const k = r.cut ? Math.min(1, Math.max(0, Math.min(r.cut.hi - d, d - r.cut.lo) / 12)) : r.k;
          _connM.multiplyMatrices(r.m, x);
          if (k < 1) _connM.multiply(_connS.makeScale(k, k, k));
          m.setMatrixAt(i, _connM);
        }
        m.instanceMatrix.needsUpdate = true;
      };
      if (rec.shown) f(rec); else m.setMatrixAt(i, CONN_HIDDEN);
      rec.fol.add(f); offs.push(() => rec.fol.delete(f));
    });
    m.count = b.mats.length; m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere();
    return () => { for (const off of offs) off(); };
  }, [b]);
  return (
    <instancedMesh ref={ref} args={[b.geo, undefined, b.mats.length]} raycast={noRaycast} castShadow={!xray} frustumCulled={false}>
      {b.metal ? <MetalMat kind="satin" transparent={xray} opacity={xray ? 0.5 : 1} />
        : <meshStandardMaterial color={b.color} metalness={0.05} roughness={0.62} transparent={xray} opacity={xray ? 0.5 : 1} />}
    </instancedMesh>
  );
}
export function ImportedFoot({ legModelId, h, d, xray, onClick, pickable = true }: {
  legModelId: string; h: number; d: number; xray: boolean; onClick: (e: any) => void; pickable?: boolean;
}) {
  const parts = useLegAssembly(legModelId, h);
  const { accessoryLayers } = useStoreFields('accessoryLayers');   // katman rengi değişince parçalar yeniden boyanır
  if (!parts) return <PlinthFoot h={h} d={d} xray={xray} onClick={onClick} pickable={pickable} />;
  const ev = pickable ? { onClick, onPointerOver: (e: any) => { e.stopPropagation(); hoverCursor(true); }, onPointerOut: () => hoverCursor(false) }
    : { raycast: noRaycast };
  // Parça rengi KATMANINDAN (Aksesuar › Layers); katmansız parça rolüne göre eski renk.
  const colorOf = (p: LegAssemblyPart) => accessoryLayers.find(l => l.id === p.layerId)?.color ?? IMPORTED_FOOT_COLORS[p.role];
  return (
    <group>
      {parts.map((p, i) => (
        <mesh key={`${p.modelId}-${i}`} geometry={p.geo} position={[p.x, p.y, p.z]} scale={[p.scaleX, p.scaleY, p.scaleZ]} castShadow receiveShadow {...ev}>
          <meshStandardMaterial color={colorOf(p)} metalness={0.05} roughness={0.6} transparent={xray} opacity={xray ? 0.35 : 1} />
        </mesh>
      ))}
    </group>
  );
}
/** KÜPÜN ÜZERİNDE ROLLER: seçili gövdenin her yüzünde rol etiketi; tık → rol listesi (Ui.FaceRoleMenu). Kameraya bakan yüzlerin etiketi öndedir ve
 *  dolu görünür, arkada kalanlarınki soluktur (hangi yüzün adı olduğu karışmasın). Elle verilmiş rol turuncu. */
const FACE_TAG_CSS = `
.fr-tag{pointer-events:auto;display:flex;align-items:center;gap:6px;height:24px;padding:0 6px 0 9px;border:none;outline:none;border-radius:7px;background:#fff;box-shadow:0 0 0 1px #ddd6cc,0 2px 6px rgba(40,30,20,.16);
  font:600 11.5px ${UI_FONT};color:#44403c;white-space:nowrap;cursor:pointer;user-select:none;transition:opacity .15s,box-shadow .12s,color .12s}
.fr-tag i{width:8px;height:8px;border-radius:99px;flex-shrink:0}
.fr-tag svg{color:#a39b91}
.fr-tag.set{color:#c2410c}
.fr-tag.back{opacity:.5}
.fr-tag:hover,.fr-tag.hot,.fr-tag:focus-visible{opacity:1;box-shadow:0 0 0 1.5px #ea580c,0 3px 9px rgba(40,30,20,.22)}
html[data-touch] .fr-tag{height:30px;font-size:12.5px;padding:0 8px 0 11px}`;
const BodyFaceRoleLabels: React.FC<{ shape: any; hovered: number | null }> = ({ shape, hovered }) => {
  const setHover = useAppStore(s => s.setFaceRoleHover), setMenu = useAppStore(s => s.setFaceRoleMenu);
  const root = useRef<THREE.Group>(null), tags = useRef(new Map<number, HTMLButtonElement>()), [front, setFront] = useState('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const faces = useMemo(() => bodyRoleFaces(shape), [shape, shape.parameters?.faceRoles]);
  useFrame(({ camera, size }) => {
    const g = root.current; if (!g) return;
    const inv = g.matrixWorld.clone().invert(), eye = camera.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv), look = camera.getWorldDirection(new THREE.Vector3()).transformDirection(inv).negate();
    const flat = (camera as THREE.OrthographicCamera).isOrthographicCamera, v = new THREE.Vector3();
    const key = faces.filter(f => (flat ? v.copy(look) : v.set(eye.x - f.center[0], eye.y - f.center[1], eye.z - f.center[2])).dot(new THREE.Vector3(...f.normal)) > 1e-3).map(f => f.gi).join();
    if (key !== front) setFront(key);
    // Etiketler üst üste binmesin (kolon basamağı gibi dar yüzler): önce öndekiler yerini alır, çakışan etiket boş yere kadar aşağı kayar.
    const seen = new Set(key.split(',').map(Number)), put: Array<{ x: number; y: number; w: number }> = [];
    const order = [...faces].sort((a, b) => Number(seen.has(b.gi)) - Number(seen.has(a.gi)) || b.area - a.area);
    for (const f of order) {
      const el = tags.current.get(f.gi); if (!el) continue;
      v.set(...f.center).applyMatrix4(g.matrixWorld).project(camera);
      const x = (v.x + 1) * size.width / 2, w = el.offsetWidth, h = el.offsetHeight + 4; let y = (1 - v.y) * size.height / 2; const y0 = y;
      for (let i = 0; i < put.length; i++) { const p = put[i]; if (Math.abs(p.x - x) < (p.w + w) / 2 + 4 && Math.abs(p.y - y) < h - 0.5) { y = p.y + h; i = -1; } }
      put.push({ x, y, w });
      const t = y - y0 > 0.5 ? `translateY(${Math.round(y - y0)}px)` : ''; if (el.style.transform !== t) el.style.transform = t;
    }
  });
  const near = new Set(front.split(',').map(Number)), stopAll = { onPointerDown: stopEvent, onPointerUp: stopEvent, onDoubleClick: stopEvent, onContextMenu: stopEvent };
  return (
    <group ref={root}>
      {faces.map((f, i) => {
        const on = front !== '' && near.has(f.gi), hot = hovered === f.gi;
        return (
          <Html key={f.gi} position={[f.center[0] + f.normal[0] * 6, f.center[1] + f.normal[1] * 6, f.center[2] + f.normal[2] * 6]} center zIndexRange={hot ? [38, 37] : on ? [36, 31] : [30, 24]}
            style={{ pointerEvents: 'none' }}>
            {i === 0 && <style>{FACE_TAG_CSS}</style>}
            <button type="button" ref={el => { if (el) tags.current.set(f.gi, el); else tags.current.delete(f.gi); }} className={`fr-tag${f.overridden ? ' set' : ''}${on ? '' : ' back'}${hot ? ' hot' : ''}`} data-face-tag={f.gi} data-role={f.kind ?? f.role} title={`${faceRoleText(f)} — click to change this face's role`} {...stopAll}
              onMouseEnter={() => { if (!useAppStore.getState().faceRoleMenu) setHover({ shapeId: shape.id, gi: f.gi }); }} onMouseLeave={() => { if (!useAppStore.getState().faceRoleMenu) setHover(null); }}
              onClick={e => { stopEvent(e); const r = e.currentTarget.getBoundingClientRect(); setMenu({ shapeId: shape.id, gi: f.gi, at: { left: r.left, right: r.right, top: r.top, bottom: r.bottom } }); }}>
              <i style={{ background: FACE_ROLE_COLOR[f.kind ?? f.role] }} />{faceRoleText(f)}
              <svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2 3.5 5 6.5 8 3.5" /></svg>
            </button>
          </Html>
        );
      })}
    </group>
  );
};
/** YÜZ ROLÜ VURGUSU (Faces satırına ya da küpteki rozete gelince): yüz grubu turuncu dolgu + kenar (rozet BodyFaceRoleLabels'ta). */
const FaceRoleHighlight: React.FC<{ shape: any; faces: FaceData[]; groups: CoplanarFaceGroup[]; gi: number }> = ({ faces, groups, gi }) => {
  const geo = useMemo(() => groupHighlight(faces, groups, gi), [faces, groups, gi]);
  useAutoDispose(geo);
  useDisposable(geo);
  if (!geo) return null;
  return (
    <>
      <OverlayMesh geometry={geo} order={12} color={SEL_COLORS.active} opacity={SEL_COLORS.faceActiveOpacity} />
      <FaceOutline geometry={geo} color={SEL_COLORS.edge} width={SEL_COLORS.extrudeEdgeWidth} />
    </>
  );
};
/* ───────── GÖRÜNÜŞ GİZMOSU (dışa adı `ViewCube` kalır; küp yok) ─────────
   Goker, 15 Ara 2026: "profesyonel CAD gizmosu gibi — ortada sandalye, kimsede olmayan, turuncu–beyaz temamda, animasyonlu". 2. tur (22:20):
   "sandalyenin ZEMİNİNDE çizgiler olsun, bakışları oradan döndürelim: ön / arka / sol / sağ ve güneydoğu gibi çapraz çizgiler; çaprazlara basınca
   kamera ÜSTTEN dönsün (sağ ön üst, sol ön üst, sağ arka üst, sol arka üst) — alttan çapraz bakış gerekmez; sandalyenin tepesine tıklayınca
   plandan (üstten) bak."
     • zemin diskinde 8 çizgi: F / R / B / L uzun çizgi + harfli pul → yan görünüş · 4 çapraz kısa çizgi + nokta → ÜSTTEN izometrik görünüş;
     • sandalye → plan görünüşü (üstten); alttan görünüş yok;
     • gizmo HİÇBİR ZAMAN zemine yatay bakmaz: eğimi en az `GZ_MIN_EL` (yan görünüşte zemin çizgileri tıklanabilir kalsın), yönü kameranınki;
     • o anki görünüşün çizgisi / pulu turuncu (planda zemin halkası); üstüne gelince çizgi kalınlaşır, kameranın geleceği yerden sandalyeye
       turuncu bakış çizgisi iner (çaprazlarda yukarıdan); tıkta halka yayılır; açılışta sandalye ve çizgiler sırayla açılır.
   Sürekli dönen bir şey YOK: yalnız bir canlandırma sürerken `invalidate`. Snap `__snapView` ile CameraController'a; kendi tuvali olan sahneler
   `onSnap` ile kendi kamerasına bağlar. */
/** Kare canvas dokusu: `draw` çizer, CanvasTexture döner. */
function canvasTexture(S: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.needsUpdate = true;
  return t;
}
type GzV3 = [number, number, number];
interface GzSpot { dir: GzV3; up: GzV3; kind: 'side' | 'iso' | 'top'; letter?: string; az: number; out: number; tip: number; r: number }
/* 3. tur (22:44): "zemindeki yuvarlak daha kibar olsun; CAD aracı gibi; sandalye belirgin ve ön planda; çevresindeki şerit çizgisel, minimal".
   Zemin = ince tek halka + çok soluk dolgu (iç halka / koyu disk yok) · yön çizgileri ince, sandalyeden uzakta başlar · pullar küçük ·
   sandalye 1.3 kat, koyu ayaklar + ince koyu kenar çizgileri (CAD tel çerçevesi gibi). */
const GZ = { ivory: '#fffdf9', dot: '#ffffff', line: '#cfc6b9', rim: '#bdb2a4', ink: '#4a453f', accent: '#ea580c', deep: '#c2410c', seat: '#e8692c', wood: '#f1e7d7', leg: '#b8a68c', edge: '#6f6457', hot: '#fbd2b4', floor: '#f7f3ed' } as const;
const GZ_MIN_EL = THREE.MathUtils.degToRad(24), GZ_Y = -0.56, GZ_IN = 0.66, GZ_ISO = 1 / Math.sqrt(3), GZ_CHAIR_S = 1.3;
const gzSide = (letter: string, x: number, z: number): GzSpot => ({ dir: [x, 0, z], up: [0, 1, 0], kind: 'side', letter, az: Math.atan2(x, z), out: 1.12, tip: 1.28, r: 0.15 });
const gzIso = (x: number, z: number): GzSpot => ({ dir: [x * GZ_ISO, GZ_ISO, z * GZ_ISO], up: [0, 1, 0], kind: 'iso', az: Math.atan2(x, z), out: 1.06, tip: 1.12, r: 0.055 });
/** Bakış noktaları: 4 yan (ön = +Z) · 4 üst çapraz · plan. Son eleman (sandalye) = plan. */
const GZ_SPOTS: GzSpot[] = [
  gzSide('F', 0, 1), gzIso(1, 1), gzSide('R', 1, 0), gzIso(1, -1), gzSide('B', 0, -1), gzIso(-1, -1), gzSide('L', -1, 0), gzIso(-1, 1),
  { dir: [0, 1, 0], up: [0, 0, -1], kind: 'top', az: 0, out: 0, tip: 0, r: 0 },
];
const GZ_TOP = GZ_SPOTS.length - 1;
const _gzLetters = new Map<string, THREE.CanvasTexture>();
/** Beyaz harf (malzemenin rengiyle boyanır: mürekkep ↔ beyaz). */
const gzLetter = (letter: string): THREE.CanvasTexture => {
  let t = _gzLetters.get(letter);
  if (!t) {
    t = canvasTexture(128, ctx => {
      ctx.clearRect(0, 0, 128, 128);
      ctx.fillStyle = '#ffffff'; ctx.font = '700 84px Inter, "DM Sans", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(letter, 64, 69);
    });
    t.anisotropy = 4;
    _gzLetters.set(letter, t);
  }
  return t;
};
const gzBack = (t: number) => { const c = 1.70158, u = Math.min(1, Math.max(0, t)) - 1; return 1 + (c + 1) * u * u * u + c * u * u; };   // hafif taşan yumuşama
const GZ_CHAIR: Array<{ at: GzV3; size: GzV3; color: string }> = [
  { at: [0, 0, 0.01], size: [0.66, 0.07, 0.62], color: GZ.wood },                                                                 // oturak
  { at: [0, 0.066, 0.02], size: [0.58, 0.07, 0.54], color: GZ.seat },                                                              // minder
  ...([[-1, 1], [1, 1], [-1, -1], [1, -1]] as Array<[number, number]>).map(([x, z]) => ({ at: [x * 0.29, -0.265, z * 0.27] as GzV3, size: [0.075, 0.46, 0.075] as GzV3, color: GZ.leg })),
  ...[-1, 1].map(x => ({ at: [x * 0.29, 0.345, -0.27] as GzV3, size: [0.075, 0.62, 0.075] as GzV3, color: GZ.leg })),                // sırtlık dikmeleri
  { at: [0, 0.555, -0.27], size: [0.66, 0.2, 0.06], color: GZ.wood },                                                              // üst kayıt
  { at: [0, 0.3, -0.27], size: [0.52, 0.07, 0.04], color: GZ.wood },                                                               // ara kayıt
];
/** Kamera yönelimi `q`yu eğimi en az GZ_MIN_EL olacak şekilde (yatay eksen çevresinde) yukarı çevirir; yön (azimut) aynı kalır. */
const gzLift = (() => {
  const d = new THREE.Vector3(), a = new THREE.Vector3(), h = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), r = new THREE.Quaternion();
  return (q: THREE.Quaternion, out: THREE.Quaternion): THREE.Quaternion => {
    out.copy(q);
    d.set(0, 0, 1).applyQuaternion(q);                                         // hedeften kameraya
    if (d.y >= Math.sin(GZ_MIN_EL)) return out;
    a.set(1, 0, 0).applyQuaternion(q); a.y = 0;
    if (a.lengthSq() < 1e-8) a.set(1, 0, 0);
    a.normalize();
    h.crossVectors(a, Y).normalize();
    const th = Math.atan2(d.y, d.dot(h)), to = th < -Math.PI / 2 - 1e-6 || th > Math.PI / 2 ? Math.PI - GZ_MIN_EL : GZ_MIN_EL;
    r.setFromAxisAngle(a.negate(), to - th);
    return out.premultiply(r);
  };
})();
/* KÖŞEYE OTURMA (Goker, 18 Ara 2026: "gizmo biraz daha sağa ve alta — en dış kısmından, altındaki yuvarlağın kapladığı alandan 10 mm sağa,
   10 mm alta pay kalsın"). Gizmonun ekrandaki en dış noktası her karede hesaplanır: zemin halkası (eğik bakışta elips) ve halkanın üstündeki
   pullar (ekrana dönük daireler). Gövde, sağdaki en dış nokta görünür alanın sağ kenarından, alttaki en dış nokta durum çubuğunun üstünden
   tam GZ_GAP_PX uzakta kalacak kadar kaydırılır (bakış eğildikçe elips büyür / küçülür; pay hep aynı kalır). 10 mm = 37,8 CSS piksel. */
const GZ_GAP_PX = 38, GZ_FLOOR_R = 1.12;
/** Tuvalin altını örten çubukların (durum + komut satırı) yüksekliği, CSS px. */
function useBottomCover(canvas: HTMLCanvasElement): React.MutableRefObject<number> {
  const cover = useRef(64);
  useEffect(() => {
    const read = () => {
      const bar = document.querySelector('[data-yago-statusbar]') as HTMLElement | null, cr = canvas.getBoundingClientRect();
      cover.current = bar ? Math.max(0, cr.bottom - bar.getBoundingClientRect().top) : 0;
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(canvas);
    const bar = document.querySelector('[data-yago-statusbar]');
    if (bar) ro.observe(bar);
    window.addEventListener('resize', read);
    return () => { ro.disconnect(); window.removeEventListener('resize', read); };
  }, [canvas]);
  return cover;
}
/** fit: GizmoHelper'ın margin'i [sağ, alt] (gövde merkezinin köşeye uzaklığı) — verilirse gizmo dış hattıyla köşeye oturur. */
export const ViewCube: React.FC<{ onSnap?: (dir: THREE.Vector3, up: THREE.Vector3) => void; fit?: [number, number] }> = ({ onSnap, fit }) => {
  const invalidate = useThree(s => s.invalidate);
  const cover = useBottomCover(useThree(s => s.gl).domElement);
  const fitRef = useRef(fit);
  fitRef.current = fit;
  const root = useRef<THREE.Group>(null), fixed = useRef<THREE.Group>(null), chair = useRef<THREE.Group>(null), sight = useRef<THREE.Group>(null);
  const rim = useRef<THREE.Mesh>(null), lines = useRef<Array<THREE.Mesh | null>>([]), tips = useRef<Array<THREE.Group | null>>([]);
  const live = useRef({ hov: -1, born: 0, hit: -1, hitAt: -1e9, k: GZ_SPOTS.map(() => 0), sight: 0, sightAt: GZ_TOP });
  const geo = useMemo(() => ({
    disc: new THREE.CircleGeometry(1, 40), ring: new THREE.RingGeometry(0.86, 1, 48), glyph: new THREE.PlaneGeometry(1.5, 1.5), box: new THREE.BoxGeometry(1, 1, 1),
    edges: new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
    floor: new THREE.CircleGeometry(1, 96), rim: new THREE.RingGeometry(0.992, 1.004, 128), shade: new THREE.CircleGeometry(1, 48),
  }), []);
  const chairMats = useMemo(() => GZ_CHAIR.map(c => new THREE.MeshLambertMaterial({ color: c.color, toneMapped: false })), []);
  useEffect(() => () => { Object.values(geo).forEach(g => g.dispose()); chairMats.forEach(m => m.dispose()); }, [geo, chairMats]);
  /* EĞİM SINIRI: drei GizmoHelper gizmoyu kameranın tersiyle döndürür. Çizimden hemen önce (ebeveynin dünya matrisi o kareye göre hazırken)
     kendi yerel dönüşümüz, dünya yönelimini "eğimi sınırlanmış kamera"nın tersi yapar: yerel = kamera · sınırlı⁻¹. */
  useLayoutEffect(() => {
    const g = root.current;
    if (!g) return;
    const pq = new THREE.Quaternion(), cq = new THREE.Quaternion(), lq = new THREE.Quaternion(), tv = new THREE.Vector3(), ts = new THREE.Vector3();
    const wq = new THREE.Quaternion(), ex = new THREE.Vector3(), ez = new THREE.Vector3(), pv = new THREE.Vector3();
    g.updateMatrixWorld = function (force?: boolean) {
      if (this.parent) {
        this.parent.matrixWorld.decompose(tv, pq, ts);
        cq.copy(pq).invert();
        this.quaternion.copy(cq).multiply(gzLift(cq, lq).invert());
        const f = fitRef.current;
        if (f) {
          // Ekrandaki dış sınır (gövde merkezine göre, gizmo birimi): GizmoHelper'ın sanal kamerası 1 birim = 1 CSS px, x sağa, y yukarı.
          wq.copy(pq).multiply(this.quaternion);
          ex.set(1, 0, 0).applyQuaternion(wq); ez.set(0, 0, 1).applyQuaternion(wq); pv.set(0, GZ_Y, 0).applyQuaternion(wq);
          // DÖNÜŞTE KIMILDAMAZ (Goker, 18 Ara 2026: "gizmo dönerken hafif hareket ederek dönüyor sağa sola"). Kök: dış sınır, uç noktaların
          // O ANKİ yerlerinin en dışından alınıyordu; kamera dönünce en dıştaki uç değişip içeri / dışarı kaydıkça gizmo yana kayıyordu.
          // Şimdi sınır, uçların dolaştığı ÇEMBERİN izdüşümüdür: zemin düzleminde dönme (yatay döndürme) izdüşüm genişliğini değiştirmez →
          // gizmo yatay dönüşte yerinde döner; yalnız eğim değişince (elips basıklığı) yumuşakça ayarlanır. Boşluk yine en dış parçadan 10 mm.
          const hx = Math.hypot(ex.x, ez.x), hy = Math.hypot(ex.y, ez.y);
          let right = pv.x + GZ_FLOOR_R * hx, bottom = pv.y - GZ_FLOOR_R * hy;
          pv.set(0, GZ_Y + 0.02, 0).applyQuaternion(wq);
          for (let i = 0; i < GZ_TOP; i++) {
            const s = GZ_SPOTS[i];
            right = Math.max(right, pv.x + s.tip * hx + s.r); bottom = Math.min(bottom, pv.y - s.tip * hy - s.r);
          }
          const k = ts.x || 1, sx = f[0] - right * k - GZ_GAP_PX, sy = GZ_GAP_PX + cover.current - (f[1] + bottom * k);
          this.position.set(sx / k, sy / k, 0).applyQuaternion(cq);
        }
      }
      THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
    };
    return () => { delete (g as Partial<THREE.Group>).updateMatrixWorld; };
  }, [cover]);
  const snap = useCallback((i: number) => {
    const s = GZ_SPOTS[i], d = new THREE.Vector3(...s.dir).normalize(), u = new THREE.Vector3(...s.up);
    live.current.hit = i; live.current.hitAt = performance.now();
    invalidate();
    if (onSnap) onSnap(d, u); else (window as any).__snapView?.(d, u);
  }, [onSnap, invalidate]);
  const tmp = useMemo(() => ({ q: new THREE.Quaternion(), inv: new THREE.Quaternion(), p: new THREE.Quaternion(), d: new THREE.Vector3(), v: new THREE.Vector3(), z: new THREE.Vector3(0, 0, 1),
    hot: new THREE.Color(GZ.hot), base: GZ_CHAIR.map(c => new THREE.Color(c.color)) }), []);
  useFrame((_, dt) => {
    const g = root.current;
    if (!g) return;
    const L = live.current, now = performance.now();
    if (!L.born) L.born = now;
    const age = now - L.born;
    let moving = age < 1200 || now - L.hitAt < 460;
    g.getWorldQuaternion(tmp.q); tmp.inv.copy(tmp.q).invert();
    fixed.current?.quaternion.copy(tmp.inv);                                   // ışık görüşe sabit
    g.parent?.getWorldQuaternion(tmp.p);
    tmp.d.set(0, 0, 1).applyQuaternion(tmp.p.invert());                         // KAMERANIN gerçek yönü (sınırsız): etkin görünüş bundan
    const ease = (i: number, want: number, speed = 16) => {
      if (Math.abs(want - L.k[i]) > 0.004) { L.k[i] += (want - L.k[i]) * Math.min(1, dt * speed); moving = true; } else L.k[i] = want;
      return L.k[i];
    };
    // sandalye: açılış + üstüne gelince sıcak renk (tık = plan)
    chair.current?.scale.setScalar(Math.max(0.001, GZ_CHAIR_S * gzBack(age / 420)));
    const hotK = ease(GZ_TOP, L.hov === GZ_TOP ? 1 : 0);
    chairMats.forEach((m, j) => { if (j !== 1) m.color.copy(tmp.base[j]).lerp(tmp.hot, hotK * 0.85); });
    const topActive = tmp.d.y > 0.9995;
    if (rim.current) (rim.current.material as THREE.MeshBasicMaterial).color.set(topActive || L.hov === GZ_TOP ? GZ.accent : GZ.rim);
    for (let i = 0; i < GZ_TOP; i++) {
      const s = GZ_SPOTS[i], line = lines.current[i], tip = tips.current[i];
      if (!line || !tip) continue;
      const hov = L.hov === i, active = tmp.v.set(s.dir[0], s.dir[1], s.dir[2]).normalize().dot(tmp.d) > 0.9995, lit = hov || active, k = ease(i, hov ? 1 : 0);
      const grow = Math.max(0.001, gzBack((age - 160 - i * 55) / 320));
      const len = (s.out - GZ_IN) * Math.min(1, grow), w = (s.kind === 'side' ? 0.022 : 0.016) * (1 + 1.6 * k);
      line.scale.set(w, 0.006, len); line.position.set(0, 0.008, GZ_IN + len / 2);
      (line.material as THREE.MeshBasicMaterial).color.set(lit ? GZ.accent : GZ.line);
      tip.quaternion.copy(tmp.inv);
      const [fill, ring, wave, glyph] = tip.children as THREE.Mesh[];
      // sandalyenin ARKASINDA kalan uç (üstte çizildiği için sandalyenin üzerine düşer) soluk: tıklanır ama sandalyeyi bastırmaz
      const hd = Math.hypot(tmp.d.x, tmp.d.z), behind = hd > 0.2 && (Math.sin(s.az) * tmp.d.x + Math.cos(s.az) * tmp.d.z) / hd < -0.4 && !lit;
      const fade = behind ? 0.6 : 1;
      // arkadaki çapraz nokta sandalyenin üstüne düşer: biraz büyük çizilir (hedef görünsün); tıklama alanı zaten geniş (~12 px)
      tip.scale.setScalar(Math.max(0.0001, s.r * (1 + 0.3 * k) * (behind && s.kind === 'iso' ? 1.35 : 1) * grow));
      const fm = fill.material as THREE.MeshBasicMaterial, rm = ring.material as THREE.MeshBasicMaterial;
      fm.color.set(lit ? GZ.accent : s.kind === 'side' ? GZ.ivory : GZ.dot); fm.opacity = fade;
      rm.color.set(lit ? GZ.deep : GZ.rim); rm.opacity = fade;
      const t = i === L.hit ? (now - L.hitAt) / 440 : 2;
      wave.visible = t < 1;
      if (t < 1) { wave.scale.setScalar(1 + 1.7 * t); (wave.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t); }
      if (glyph && s.letter) { const gm = glyph.material as THREE.MeshBasicMaterial; gm.color.set(lit ? '#ffffff' : GZ.ink); gm.opacity = fade; }
    }
    // bakış çizgisi: kameranın geleceği yerden sandalyeye (çaprazlarda yukarıdan, planda tepeden)
    const sg = sight.current, wantS = L.hov >= 0 ? 1 : 0;
    if (L.hov >= 0) L.sightAt = L.hov;
    if (Math.abs(wantS - L.sight) > 0.01) { L.sight += (wantS - L.sight) * Math.min(1, dt * 14); moving = true; } else L.sight = wantS;
    if (sg) {
      sg.visible = L.sight > 0.02;
      const s = GZ_SPOTS[L.sightAt];
      sg.quaternion.setFromUnitVectors(tmp.z, tmp.v.set(s.dir[0], s.dir[1], s.dir[2]).normalize());
      const [bar, head] = sg.children as THREE.Mesh[], from = s.kind === 'top' ? 1.0 : 0.66, len = 0.6 * L.sight;
      bar.scale.set(0.024, 0.024, Math.max(0.001, len)); bar.position.set(0, 0, from + len / 2);
      head.scale.setScalar(0.085 * L.sight); head.position.set(0, 0, from + len);
      (bar.material as THREE.MeshBasicMaterial).opacity = 0.75 * L.sight;
    }
    if (moving) invalidate();
  });
  const over = (i: number) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); live.current.hov = i; hoverCursor(true); invalidate(); };
  const out = (i: number) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); if (live.current.hov === i) live.current.hov = -1; hoverCursor(false); invalidate(); };
  const click = (i: number) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); snap(i); };
  /* Sandalye pulların ÖNÜNDE durur (yan görünüşte arkadaki pul sandalyenin üstüne düşer); pullar üstte çizildiği için tıkta da önceliklidir:
     ışın bir pula da değiyorsa sandalye olayı bırakır, olay pula geçer. */
  type GzEvt = { stopPropagation: () => void; intersections: Array<{ object: THREE.Object3D }> };
  const onTip = (e: GzEvt) => e.intersections.some(x => x.object.userData.gzTip != null);
  const chairMove = (e: GzEvt) => {
    if (onTip(e)) { if (live.current.hov === GZ_TOP) { live.current.hov = -1; invalidate(); } return; }
    e.stopPropagation();
    if (live.current.hov !== GZ_TOP) { live.current.hov = GZ_TOP; hoverCursor(true); invalidate(); }
  };
  const chairClick = (e: GzEvt) => { if (onTip(e)) return; e.stopPropagation(); snap(GZ_TOP); };
  const hit = { transparent: true, opacity: 0, depthWrite: false, colorWrite: false } as const;
  return (
    <group ref={root}>
      <group ref={fixed}><ambientLight intensity={2.1} /><directionalLight position={[2.5, 4.5, 5]} intensity={1.5} /></group>
      {/* zemin: disk + dış halka (planda turuncu) + iç halka + gölge */}
      <group position={[0, GZ_Y, 0]}>
        <mesh geometry={geo.floor} rotation={[-Math.PI / 2, 0, 0]} scale={1.12}><meshBasicMaterial color={GZ.floor} transparent opacity={0.55} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} /></mesh>
        <mesh ref={rim} geometry={geo.rim} rotation={[-Math.PI / 2, 0, 0]} scale={1.12} position={[0, 0.003, 0]}><meshBasicMaterial color={GZ.rim} side={THREE.DoubleSide} toneMapped={false} /></mesh>
        <mesh geometry={geo.shade} rotation={[-Math.PI / 2, 0, 0]} scale={[0.5, 0.46, 1]} position={[0, 0.004, -0.01]}><meshBasicMaterial color="#5b4a36" transparent opacity={0.09} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} /></mesh>
        {/* yön çizgileri (yatay, zeminde) + geniş, görünmez tıklama şeridi */}
        {GZ_SPOTS.slice(0, GZ_TOP).map((s, i) => (
          <group key={i} rotation={[0, s.az, 0]} onPointerEnter={over(i)} onPointerLeave={out(i)} onClick={click(i)}>
            <mesh ref={el => { lines.current[i] = el; }} geometry={geo.box}><meshBasicMaterial color={GZ.line} toneMapped={false} /></mesh>
            <mesh geometry={geo.box} scale={[s.kind === 'side' ? 0.26 : 0.22, 0.03, s.out - GZ_IN + 0.1]} position={[0, 0.015, (GZ_IN + s.out) / 2]}><meshBasicMaterial {...hit} /></mesh>
          </group>
        ))}
      </group>
      {/* çizgi uçları: yanlarda harfli pul, çaprazlarda nokta (ekrana dönük) */}
      {GZ_SPOTS.slice(0, GZ_TOP).map((s, i) => (
        <group key={i} ref={el => { tips.current[i] = el; }} position={[Math.sin(s.az) * s.tip, GZ_Y + 0.02, Math.cos(s.az) * s.tip]}
          onPointerEnter={over(i)} onPointerLeave={out(i)} onClick={click(i)}>
          {/* üstte çizilir (sandalyenin arkasında kalan pul da görünür ve tıklanır) */}
          <mesh geometry={geo.disc} renderOrder={20} userData={{ gzTip: i }}><meshBasicMaterial transparent depthTest={false} depthWrite={false} toneMapped={false} /></mesh>
          <mesh geometry={geo.ring} renderOrder={21}><meshBasicMaterial transparent depthTest={false} depthWrite={false} toneMapped={false} /></mesh>
          <mesh geometry={geo.ring} renderOrder={22} visible={false}><meshBasicMaterial color={GZ.accent} transparent opacity={0} depthTest={false} depthWrite={false} toneMapped={false} /></mesh>
          {s.letter
            ? <mesh geometry={geo.glyph} renderOrder={23}><meshBasicMaterial map={gzLetter(s.letter)} transparent depthTest={false} depthWrite={false} toneMapped={false} /></mesh>
            : null}
          {/* GENİŞ TIKLAMA ALANI (Goker 22:54: "sol çaprazdayken sağ arka çapraz düğmesine tıklayamıyorum, üst bakışa tıklatıyor"): uç sandalyenin
              üstüne düştüğünde ~5 px'lik hedef ıskalanınca tık sandalyeye (plana) gidiyordu. Alan ~12 px; sandalye ışında pul varsa olayı bırakır. */}
          <mesh geometry={geo.disc} scale={s.kind === 'iso' ? 5.4 : 1.9} userData={{ gzTip: i }}><meshBasicMaterial {...hit} /></mesh>
        </group>
      ))}
      {/* sandalye = plan görünüşü (tıklama alanı sandalyenin dış kutusu: ince dikmelerin arası da sayılır) */}
      <group ref={chair} position={[0, GZ_Y + 0.495 * GZ_CHAIR_S, 0]} onPointerMove={chairMove} onPointerLeave={out(GZ_TOP)} onClick={chairClick}>
        {GZ_CHAIR.map((c, i) => <mesh key={i} geometry={geo.box} position={c.at} scale={c.size} material={chairMats[i]} />)}
        {GZ_CHAIR.map((c, i) => <lineSegments key={`e${i}`} geometry={geo.edges} position={c.at} scale={c.size}><lineBasicMaterial color={GZ.edge} transparent opacity={0.85} toneMapped={false} /></lineSegments>)}
        <mesh geometry={geo.box} position={[0, 0.08, 0]} scale={[0.74, 1.16, 0.7]}><meshBasicMaterial {...hit} /></mesh>
      </group>
      <group ref={sight} visible={false}>
        <mesh geometry={geo.box}><meshBasicMaterial color={GZ.accent} transparent opacity={0} depthWrite={false} toneMapped={false} /></mesh>
        <mesh geometry={geo.box}><meshBasicMaterial color={GZ.accent} toneMapped={false} /></mesh>
      </group>
    </group>
  );
};

const PERSP_FOV = 45;
/** Ana sahne gizmosunun merkezi (köşeden, CSS px); son yeri ViewCube `fit` ile dış hattına göre ayarlanır (sağ / alt 10 mm). */
const GZ_MARGIN: [number, number] = [100, 165];
/** Odak düzleminde perspektifle aynı ölçeği veren ortografik zoom. */
const orthoZoomFor = (dist: number, h: number) => h / (2 * dist * Math.tan((PERSP_FOV * Math.PI / 180) / 2));
/** Ters eşleme: ortografik zoom'un verdiği çerçeveyi perspektifte veren uzaklık. */
const perspDistFor = (zoom: number, h: number) => h / (2 * Math.max(zoom, 1e-6) * Math.tan((PERSP_FOV * Math.PI / 180) / 2));
// Perspektif ↔ ortografik geçiş: "dolly-zoom" — perspektif kamera çerçeveyi koruyarak PERSP_FOV → NARROW_FOV daralıp geri çekilir,
// ortografik aynı çerçeveyle devralır; dönüşte tersi. O → P uzaklığı zoom'dan (yakınlaştırma sonrası sıçrama olmasın).
const NARROW_FOV = 4, CAMERA_BLEND_MS = 260;
const tanHalfDeg = (deg: number) => Math.tan((deg * Math.PI / 180) / 2);

/** Görünen genişlik `fromW` → `toW` daralırken seçili (yoksa görünen) gövdelerin yatayda sığması için gereken ek pay: perspektifte geri
 *  çekilme (dünya birimi), ortografikte ln(yakınlaştırma çarpanı) (< 0 = uzaklaş). Daralmadan önce de sığmıyorsa (yakın çalışma) pay yok. */
function sidebarFitPull(cam: THREE.Camera, controls: { target: THREE.Vector3 }, fromW: number, toW: number, h: number): { persp: number; ortho: number } {
  const none = { persp: 0, ortho: 0 };
  if (!(toW < fromW - 1) || toW < 40) return none;
  const st = useAppStore.getState();
  const bodies = st.shapes.filter(x => x.type !== 'panel' && x.geometry && x.isolated !== false);
  const pool = bodies.some(x => x.id === st.selectedShapeId) ? bodies.filter(x => x.id === st.selectedShapeId) : bodies;
  const box = new THREE.Box3();
  for (const b of pool) { const bb = localBboxOf(b.geometry); if (bb) box.union(bb.applyMatrix4(getShapeMatrix(b))); }
  if (box.isEmpty()) return none;
  cam.updateMatrixWorld();
  const pts = [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)
    .applyMatrix4(cam.matrixWorldInverse));
  if (cam instanceof THREE.PerspectiveCamera) {
    const tan = tanHalfDeg(cam.fov), dist = cam.position.distanceTo(controls.target);
    const reach = (w: number) => Math.max(...pts.map(q => (q.z < -1 ? Math.abs(q.x) / -q.z / (tan * w / h) : Infinity)));
    const before = reach(fromW);
    if (before > 1.001 || reach(toW) <= Math.max(0.9, before)) return none;
    const lim = Math.max(0.9, before) * tan * toW / h;
    const back = Math.min(25000 - dist, Math.max(0, ...pts.map(q => Math.abs(q.x) / lim + q.z)));
    return back > 0.5 ? { persp: back, ortho: 0 } : none;
  }
  if (cam instanceof THREE.OrthographicCamera) {
    const reach = (w: number) => Math.max(...pts.map(q => Math.abs(q.x) * cam.zoom / (w / 2)));
    const before = reach(fromW), after = reach(toW);
    if (before > 1.001 || after <= Math.max(0.9, before)) return none;
    return { persp: 0, ortho: Math.log(Math.max(0.9, before) / after) };
  }
  return none;
}

const CameraController: React.FC<{ controlsRef: React.RefObject<any>; cameraType: CameraType }> = ({ controlsRef, cameraType }) => {
  const cameraRef = useRef<THREE.PerspectiveCamera | THREE.OrthographicCamera>(null);
  const savedRef  = useRef<{ position: THREE.Vector3; target: THREE.Vector3; up: THREE.Vector3 } | null>(null);
  const prevType  = useRef<CameraType>(cameraType);
  const { size, invalidate } = useThree();  // canvas boyutu (CSS px, pencere değil)
  // Sahnedeki kamera tipi: store'daki tipten geçiş animasyonu kadar geride kalır (perspektif önce daralır, sonra değişir).
  const [shown, setShown] = useState<CameraType>(cameraType);
  const busyRef = useRef(false);       // geçiş sürüyor: konum kaydı ve yörünge algısı durur
  const autoRef = useRef(false);       // ortografiğe OTOMATİK girildi (yüz / standart görünüş) → döndürünce perspektife dönülür
  const internalRef = useRef(false);   // tip değişimini biz istedik (araç çubuğundan elle değişim otomatiği bırakır)
  const waiters = useRef<Array<() => void>>([]);
  const enterRef = useRef<{ target: THREE.Vector3; dir: THREE.Vector3; dist: number } | null>(null);
  const boundControls = useRef<any>(null);
  const blendTarget = useRef<THREE.Vector3 | null>(null);
  // ÜRETİM SIRASINDA BAKIŞ (store.camNav; PanelEngine › lockedNav): giriş kilitliyken sürükleme döndürür, tekerlek / iki parmak yakınlaştırır.
  const navGl = useThree(st => st.gl);
  useEffect(() => {
    const live = () => { const c = controlsRef.current; return c?.object && !busyRef.current ? c : null; };
    camNav.canvas = navGl.domElement;
    camNav.orbit = (dx, dy) => {
      const c = live(); if (!c) return;
      const cam = c.object as THREE.Camera, k = (2 * Math.PI / Math.max(200, navGl.domElement.clientHeight)) * 0.8;
      if (cam.up.x !== 0 || cam.up.y !== 1 || cam.up.z !== 0) { cam.up.set(0, 1, 0); c.update(); }   // üst / yüz görünüşünden çıkış (bkz. OrbitControls onChange)
      c.setAzimuthalAngle(c.getAzimuthalAngle() - dx * k);
      c.setPolarAngle(Math.min(Math.PI - 0.02, Math.max(0.02, c.getPolarAngle() - dy * k)));
      c.update(); invalidate();
    };
    camNav.zoom = dir => { const c = live(); if (!c) return; if (dir > 0) c.dollyIn(0.9); else c.dollyOut(0.9); c.update(); invalidate(); };   // tekerlekle aynı yön: 1'den küçük ölçek yaklaştırır
    return () => { camNav.orbit = null; camNav.zoom = null; camNav.canvas = null; };
  }, [controlsRef, navGl, invalidate]);
  const blendUp = useRef(new THREE.Vector3(0, 1, 0));
  const blendM = useRef(new THREE.Matrix4());
  const epochRef = useRef(0);          // her geçiş bir kuşak: üst üste gelen geçişte eski animasyon döngüsü kendini bırakır
  /* GEÇİŞ BELLİ OLMASIN (Goker, 15 Ara 2026: "ortografikten perspektife geçerken kamera sonradan genişlediği çok belli"): projeksiyon artık
     dönüşten SONRA değil dönüşle BİRLİKTE değişir. `poseRef` = o an istenen bakış yönü / up; açılma-daralma döngüleri yönü buradan okur:
       • gizmo tıkı: dönüş pose'u yürütür, projeksiyon aynı anda açılır / daralır;
       • ortografik görünüşü fareyle döndürmek: dönme başlar başlamaz perspektif kameraya geçilir (kamera değişince OrbitControls yeniden
         kurulur ve sürüklemeyi unutur) → sürüklemenin kalanını `manualRef` ile biz yürütürüz; açılma kullanıcının kendi dönüşünün içinde erir. */
  const poseRef = useRef<{ dir: THREE.Vector3; up: THREE.Vector3 } | null>(null);
  const snapSeq = useRef(0), snapOn = useRef(false);
  const manualRef = useRef<{ x: number; y: number; h: number } | null>(null);
  const ptrRef = useRef({ x: 0, y: 0, down: false });
  // Geçiş boyunca drei'nin kontrol güncellemesinden (−1) önce: yeni OrbitControls kurulurken hedef (0,0,0) ile kamerayı çevirir →
  // hedef ve yönelim her karede yeniden yazılır.
  useFrame(() => {
    const c = controlsRef.current, t = blendTarget.current, cam = cameraRef.current, pose = poseRef.current;
    if (!busyRef.current || !t) {
      if (!pose || !cam || !c?.target || busyRef.current) return;
      if (manualRef.current) {
        // elle döndürme (geçiş bitti, fare hâlâ basılı): yeni kontrol bu sürüklemeyi görmedi → kamerayı pose yürütür
        const d = cam.position.distanceTo(c.target) || 1;
        c.enabled = false;
        cam.position.copy(c.target).addScaledVector(pose.dir, d); cam.up.set(0, 1, 0); cam.lookAt(c.target); cam.updateMatrixWorld();
      } else if (!snapOn.current) { poseRef.current = null; c.enabled = true; c.update(); }   // sürükleme bırakıldı → kontrol devralır
      return;
    }
    if (c) { c.target.copy(t); c.enabled = false; }
    invalidate();   // geçiş sürüyor
    if (cam) {
      if (pose) { const d = cam.position.distanceTo(t) || 1; cam.position.copy(t).addScaledVector(pose.dir, d); blendUp.current.copy(pose.up); }
      cam.quaternion.setFromRotationMatrix(blendM.current.lookAt(cam.position, t, blendUp.current)); cam.updateMatrixWorld();
    }
  }, -2);
  const finishBlend = useCallback((target?: THREE.Vector3, viewUp?: THREE.Vector3, oldControls?: any) => {
    // OrbitControls yörünge çerçevesini kurulurken camera.up'tan alır; üst / alt görünüşte up (0,0,∓1) döndürmeyi kilitler →
    // kamera up = dünya-Y ile bağlanır, görünüşün up'ı yeni kontrol geldikten sonra geri yazılır.
    let n = 0;
    const settle = () => {
      const c = controlsRef.current, cam = cameraRef.current;
      const fresh = !!c && (c !== oldControls || n >= 3);
      if (c && target) {
        c.target.copy(target);
        if (fresh) { const vu = poseRef.current?.up ?? viewUp; if (cam && vu) cam.up.copy(vu); c.enabled = !manualRef.current; c.update(); }
        else c.enabled = false;
      }
      invalidate();
      if (++n < 5 && !(fresh && n >= 2)) { requestAnimationFrame(settle); return; }
      busyRef.current = false;
      blendTarget.current = null;
      waiters.current.splice(0).forEach(r => r());
    };
    blendTarget.current = target ? target.clone() : null;
    if (viewUp) blendUp.current.copy(viewUp);
    settle();
  }, [controlsRef, invalidate]);

  // Snap: hedef etrafında sabit yarıçapla yörünge (yön slerp, konum lerp değil). Projeksiyon dönüşle AYNI ANDA değişir: eksene dik görünüşe
  // giderken daralma, köşe / kenar görünüşüne giderken açılma tıkta başlar; kamerayı geçiş sürerken geçişin kendisi, yoksa bu döngü yerleştirir.
  const snapToView = useCallback((dir: THREE.Vector3, up: THREE.Vector3) => {
    const cam0 = cameraRef.current, c0 = controlsRef.current;
    if (!cam0 || !c0) return;
    const target = c0.target.clone();
    if (cam0.position.distanceTo(target) < 1e-6) return;
    const startDir = (poseRef.current?.dir ?? cam0.position.clone().sub(target)).clone().normalize(), endDir = dir.clone().normalize();
    const startUp = (poseRef.current?.up ?? cam0.up).clone(), endUp = up.clone().normalize();
    const fullRot = new THREE.Quaternion().setFromUnitVectors(startDir, endDir), frameRot = new THREE.Quaternion();
    const pose = { dir: startDir.clone(), up: startUp.clone() };
    poseRef.current = pose; manualRef.current = null; snapOn.current = true;
    const id = ++snapSeq.current, dur = 380;
    let t0 = performance.now();
    const apply = () => {
      const cam = cameraRef.current, c = controlsRef.current;
      if (!cam || !c?.target || busyRef.current) return;
      c.enableDamping = false;
      const d = cam.position.distanceTo(target) || 1;   // önce ölç: copy() konumu değiştirir
      cam.position.copy(target).addScaledVector(pose.dir, d);
      cam.up.copy(pose.up); cam.lookAt(target);
      if (cam instanceof THREE.OrthographicCamera) cam.updateProjectionMatrix();
      c.target.copy(target); c.update();
    };
    // Standart (eksene dik) görünüş → ortografik; köşe / kenar görünüşü → otomatik girildiyse perspektife.
    const axial = Math.max(Math.abs(endDir.x), Math.abs(endDir.y), Math.abs(endDir.z)) > 0.999;
    const isOrtho = useAppStore.getState().cameraType === CameraType.ORTHOGRAPHIC;
    // Projeksiyon değişecekse dönüş, geçiş GERÇEKTEN başlayana dek (React bir-iki kare sonra işler) bekler → ikisi aynı anda yürür.
    let hold = !busyRef.current && (axial ? !isOrtho : isOrtho && autoRef.current);
    void (window as any).__cameraAuto?.(axial ? 'ortho' : 'persp');
    const tick = () => {
      if (id !== snapSeq.current) return;
      if (hold) {
        if (!busyRef.current && performance.now() - t0 < 400) { requestAnimationFrame(tick); return; }
        hold = false; t0 = performance.now();
      }
      const now = performance.now(), raw = Math.min((now - t0) / dur, 1);
      const e = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2; // easeInOutQuad
      pose.dir.copy(startDir).applyQuaternion(frameRot.identity().slerp(fullRot, e));
      pose.up.copy(startUp).lerp(endUp, e).normalize();
      apply();
      // dönüş bitti ama projeksiyon geçişi sürüyorsa (kamera değişimi) onu bekle: son yerleşim yeni kamerada yapılır
      if (raw < 1 || (busyRef.current && now - t0 < dur + 1500)) { requestAnimationFrame(tick); return; }
      pose.dir.copy(endDir); pose.up.copy(endUp);
      apply();
      const c = controlsRef.current;
      if (c) c.enableDamping = true;
      snapOn.current = false;
      if (poseRef.current === pose) poseRef.current = null;
    };
    tick();
  }, [controlsRef]);

  useEffect(() => {
    const ORTHO = CameraType.ORTHOGRAPHIC, PERSP = CameraType.PERSPECTIVE;
    (window as any).__cameraAuto = (type: 'ortho' | 'persp'): Promise<void> => new Promise<void>(res => {
      const st = useAppStore.getState(), cur = st.cameraType;
      // Geçiş sürerken gelen istek kaybolmaz: süren geçiş bitince yeniden denenir (yüze girip hemen çıkmak gibi).
      if (busyRef.current) { waiters.current.push(() => { void ((window as any).__cameraAuto?.(type) ?? Promise.resolve()).then(res); }); return; }
      if (type === 'ortho') { if (cur === ORTHO) { res(); return; } autoRef.current = true; }
      else { if (cur !== ORTHO || !autoRef.current) { res(); return; } autoRef.current = false; }
      internalRef.current = true;
      waiters.current.push(res);
      st.setCameraType(type === 'ortho' ? ORTHO : PERSP);
    });
    return () => { delete (window as any).__cameraAuto; };
  }, []);

  // Store'daki tip değişti → geçiş. P→O: önce bu (perspektif) kamerada daral, sonra tipi değiştir. O→P: tipi değiştir, yeni kamerada aç.
  useEffect(() => {
    if (!internalRef.current) autoRef.current = false;
    internalRef.current = false;
    if (cameraType === shown) return;
    const cam = cameraRef.current, controls = controlsRef.current;
    if (!cam || !controls) { setShown(cameraType); return; }
    const target = controls.target.clone();
    const off = cam.position.clone().sub(target), dir = off.clone().normalize(), up = cam.up.clone();
    const h = size.height || window.innerHeight;
    const ep = ++epochRef.current;
    busyRef.current = true;
    blendTarget.current = target.clone();
    blendUp.current.copy(up);
    if (cameraType === CameraType.ORTHOGRAPHIC && cam instanceof THREE.PerspectiveCamera) {
      // Başlangıç kameranın O ANKİ açısıdır (yarıda kalmış bir açılmanın üstüne gelindiyse 45° değildir) → çerçeve yine korunur.
      const fov0 = cam.fov, dNow = off.length() || 1, tanNow = tanHalfDeg(fov0), d0 = dNow * tanNow / tanHalfDeg(PERSP_FOV), t0 = performance.now();
      const liveDir = () => poseRef.current?.dir ?? dir, liveUp = () => (poseRef.current?.up ?? up).clone();
      controls.enabled = false;
      const tick = () => {
        if (ep !== epochRef.current) return;
        const raw = Math.min((performance.now() - t0) / CAMERA_BLEND_MS, 1), e = raw * raw * (3 - 2 * raw);
        const fov = fov0 + (NARROW_FOV - fov0) * e, d = dNow * tanNow / tanHalfDeg(fov);
        cam.fov = fov; cam.near = Math.max(1, d / 100); cam.far = d + 50000;
        cam.position.copy(target).addScaledVector(liveDir(), d);
        cam.up.copy(liveUp()); cam.lookAt(target); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
        invalidate();
        if (raw < 1) { requestAnimationFrame(tick); return; }
        savedRef.current = { position: target.clone().addScaledVector(liveDir(), d0), target: target.clone(), up: liveUp() };
        if (useAppStore.getState().cameraType !== CameraType.ORTHOGRAPHIC) {
          // Daralma sürerken tip geri alındı: perspektif kamera eski açısına / yerine döner, kamera değişmez.
          cam.fov = PERSP_FOV; cam.near = Math.max(1, d0 / 100); cam.far = 50000;
          cam.position.copy(target).addScaledVector(liveDir(), d0); cam.lookAt(target); cam.updateProjectionMatrix();
          finishBlend(target, liveUp());
          return;
        }
        setShown(CameraType.ORTHOGRAPHIC);
      };
      tick();
    } else if (cameraType === CameraType.PERSPECTIVE && cam instanceof THREE.OrthographicCamera) {
      const d0 = Math.min(25000, Math.max(50, perspDistFor(cam.zoom, h)));
      savedRef.current = { position: target.clone().addScaledVector(dir, d0), target: target.clone(), up };
      enterRef.current = { target: target.clone(), dir, dist: d0 };
      setShown(CameraType.PERSPECTIVE);
    } else { busyRef.current = false; blendTarget.current = null; setShown(cameraType); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraType]);

  useEffect(() => {
    (window as any).__snapView = snapToView;
    return () => { delete (window as any).__snapView; };
  }, [snapToView]);

  // Orto ↔ perspektif: kamera kıpırdamaz, FOV sabit; yalnız projeksiyon değişir — pan/taşıma sonrası görünüm uçmaz.
  useLayoutEffect(() => {
    if (prevType.current === shown) return;
    const saved = savedRef.current;
    const cam = cameraRef.current;
    const controls = controlsRef.current;
    if (!saved || !cam || !controls) { prevType.current = shown; finishBlend(); return; }
    const target = saved.target.clone(), viewUp = saved.up.clone();
    const dist   = saved.position.distanceTo(target) || 1;
    const lookM = new THREE.Matrix4();
    const vUp = () => poseRef.current?.up ?? viewUp;
    const orient = (at: THREE.Vector3) => { cam.quaternion.setFromRotationMatrix(lookM.lookAt(cam.position, at, vUp())); cam.updateMatrixWorld(); };
    cam.position.copy(saved.position);  // yerinde kal — dolly yok
    cam.up.set(0, 1, 0);                // yeni OrbitControls bu up'la kurulur (bkz. finishBlend)
    prevType.current = shown;
    if (shown === CameraType.ORTHOGRAPHIC && cam instanceof THREE.OrthographicCamera) {
      cam.zoom = orthoZoomFor(dist, size.height || window.innerHeight);
      cam.updateProjectionMatrix();
      orient(target);
      finishBlend(target, vUp().clone(), controls);
      return;
    }
    const enter = enterRef.current;
    enterRef.current = null;
    if (shown === CameraType.PERSPECTIVE && cam instanceof THREE.PerspectiveCamera && enter) {
      // Ortografikten gelindi: dar açıyla (aynı çerçeve) başla, boyamadan önce yerleş, sonra PERSP_FOV'a açıl.
      const d0 = enter.dist, tan0 = tanHalfDeg(PERSP_FOV), t0 = performance.now(), ep = epochRef.current;
      const place = (e: number) => {
        const fov = NARROW_FOV + (PERSP_FOV - NARROW_FOV) * e, d = d0 * tan0 / tanHalfDeg(fov);
        cam.fov = fov; cam.near = Math.max(1, d / 100); cam.far = Math.max(50000, d + 50000);
        cam.position.copy(enter.target).addScaledVector(poseRef.current?.dir ?? enter.dir, d);
        orient(enter.target); cam.updateProjectionMatrix();
        invalidate();
      };
      place(0);
      const tick = () => {
        if (ep !== epochRef.current) return;   // açılırken yeniden ortografik istendi: o geçiş bu kameranın şimdiki açısından sürdürür
        const c = controlsRef.current;
        if (c) { c.enabled = false; c.target.copy(enter.target); }
        const raw = Math.min((performance.now() - t0) / CAMERA_BLEND_MS, 1), e = raw * raw * (3 - 2 * raw);
        place(e);
        if (raw < 1) { requestAnimationFrame(tick); return; }
        cam.far = 50000; cam.updateProjectionMatrix();
        finishBlend(enter.target, vUp().clone(), controls);
      };
      requestAnimationFrame(tick);
      return;
    }
    if (cam instanceof THREE.PerspectiveCamera) { cam.fov = PERSP_FOV; cam.updateProjectionMatrix(); }
    orient(target);
    finishBlend(target, viewUp, controls);
  }, [shown, controlsRef, size.height, finishBlend, invalidate]);

  useEffect(() => {
    // Otomatik ortografikten çıkış: görünüm döndürülüp bırakılınca perspektif (sürüklerken kamera değişirse sürükleme kopar).
    let dir0: THREE.Vector3 | null = null;
    const dirOf = (c: any) => c.object.position.clone().sub(c.target).normalize();
    const onStart = () => { const c = boundControls.current; dir0 = c && !busyRef.current ? dirOf(c) : null; };
    // Ortografik görünüş fareyle DÖNMEYE BAŞLADI → hemen perspektif kameraya; sürüklemenin kalanını biz yürütürüz (bkz. poseRef). Açılma
    // kullanıcının dönüşüyle aynı anda olur — bırakınca "sonradan genişleme" kalmaz.
    const onChange = () => {
      const c = boundControls.current;
      if (!c || !dir0 || busyRef.current || !autoRef.current || manualRef.current || snapOn.current || !ptrRef.current.down) return;
      if (!(c.object instanceof THREE.OrthographicCamera) || dirOf(c).angleTo(dir0) < 0.012) return;
      poseRef.current = { dir: dirOf(c), up: new THREE.Vector3(0, 1, 0) };
      manualRef.current = { x: ptrRef.current.x, y: ptrRef.current.y, h: (c.domElement as HTMLElement | undefined)?.clientHeight || window.innerHeight };
      dir0 = null;
      void (window as any).__cameraAuto?.('persp');
    };
    const onEnd = () => {
      const c = boundControls.current;
      if (!c || !dir0 || busyRef.current || !autoRef.current) return;
      if (dirOf(c).angleTo(dir0) > 0.02) void (window as any).__cameraAuto?.('persp');
    };
    // Fare: yer her zaman izlenir; elle döndürmede OrbitControls ile aynı oran (2π · piksel / tuval yüksekliği · rotateSpeed).
    const sph = new THREE.Spherical();
    const onMove = (e: PointerEvent) => {
      const m = manualRef.current, pose = poseRef.current;
      ptrRef.current.x = e.clientX; ptrRef.current.y = e.clientY;
      if (!m || !pose) return;
      const k = (2 * Math.PI / Math.max(1, m.h)) * 0.8;
      sph.setFromVector3(pose.dir);
      sph.theta -= (e.clientX - m.x) * k;
      sph.phi = Math.min(Math.PI - 1e-4, Math.max(1e-4, sph.phi - (e.clientY - m.y) * k));
      pose.dir.setFromSpherical(sph).normalize();
      m.x = e.clientX; m.y = e.clientY;
      invalidate();
    };
    const onDown = (e: PointerEvent) => { ptrRef.current = { x: e.clientX, y: e.clientY, down: true }; };
    const onUp = () => { ptrRef.current.down = false; manualRef.current = null; invalidate(); };
    window.addEventListener('pointerdown', onDown, true); window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true); window.addEventListener('pointercancel', onUp, true);
    const bind = (c: any) => {
      const old = boundControls.current;
      if (old === c) return;
      old?.removeEventListener?.('start', onStart); old?.removeEventListener?.('end', onEnd); old?.removeEventListener?.('change', onChange);
      c?.addEventListener?.('start', onStart); c?.addEventListener?.('end', onEnd); c?.addEventListener?.('change', onChange);
      boundControls.current = c ?? null;
    };
    const id = setInterval(() => {
      const cam = cameraRef.current, controls = controlsRef.current;
      if (!cam || !controls) return;
      bind(controls);
      if (busyRef.current) return;
      savedRef.current = { position: cam.position.clone(), target: controls.target.clone(), up: cam.up.clone() };
    }, 100);
    return () => {
      clearInterval(id); bind(null);
      window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true); window.removeEventListener('pointercancel', onUp, true);
    };
  }, [controlsRef, invalidate]);

  // Dinamik near: sabit near'da uzakta polygonOffset panel kalınlığını aşar; near = uzaklık / 100 (≥ 1). Ortografik etkilenmez.
  useFrame(() => {
    const cam = cameraRef.current, controls = controlsRef.current;
    if (!(cam instanceof THREE.PerspectiveCamera) || !controls || busyRef.current) return;
    const near = Math.max(1, cam.position.distanceTo(controls.target) / 100);
    if (Math.abs(near - cam.near) / cam.near > 0.05) { cam.near = near; cam.updateProjectionMatrix(); }
  });

  // SOL YUVA KAYMASI (Edit şeridi · Space · Sketch, hepsi sekme şeridiyle) — sahne yuvanın kenarıyla birlikte akar: şerit kayarken tuval TAM genişlikte kalır (DraftViewport açılışta kayma bitince
  // daralır, kapanışta hemen genişler); her karede kamera projeksiyonu (setViewOffset) şeridin GERÇEK kenarına göre kaydırılır → gövde
  // görünen alanın ortasına süzülür. Daralınca yatayda sığmayacak gövde için kamera yalnız GEREKTİĞİ kadar geri çekilir (daralmadan önce de
  // sığmıyorsa — yakın çalışma — dokunulmaz), şerit kapanınca verilen pay geri alınır; ikisi de şeridin yolu boyunca, oranla.
  // Kaymanın sonunda tuval boyutu değişir: R3F yeni boyutu ResizeObserver → React ile bir kare geç görür → değiştiği karede burada uygulanır,
  // projeksiyon kaydırması da gerçek dikdörtgenlerden hesaplandığından el değişiminde sahne kımıldamaz.
  const sbInset = useLeftInset();
  const prevInset = useRef(sbInset);
  const pulled = useRef({ persp: 0, ortho: 0 });   // şerit yüzünden verilmiş pay (perspektif: dünya birimi geri · ortografik: ln yakınlaştırma)
  const glide = useRef<{ from: number; to: number; t0: number; pull: { persp: number; ortho: number }; done: number; still: number; lastV: number } | null>(null);
  const offCam = useRef<THREE.Camera | null>(null);
  useEffect(() => {
    const from0 = prevInset.current;
    prevInset.current = sbInset;
    if (from0 === sbInset) return;
    // Çekmece atölyesinde tuval ana ekranda değil (sahne yuvası): kayma yok.
    if (useAppStore.getState().drawerEdit) { glide.current = null; return; }
    const focused = !!useAppStore.getState().focusId;   // odakta kamerayı FocusCamera sığdırır: burada ne pay verilir ne geri alınır
    if (focused) pulled.current = { persp: 0, ortho: 0 };
    const cv = document.querySelector('[data-yago-viewport] canvas') as HTMLCanvasElement | null;
    const vp = cv?.closest('[data-yago-viewport]') as HTMLElement | null, par = vp?.parentElement;
    const from = par ? leftVisualInset(par.getBoundingClientRect()) ?? from0 : from0;
    let pull = { persp: 0, ortho: 0 };
    const cam = cameraRef.current, controls = controlsRef.current;
    if (sbInset < from) pull = { persp: -pulled.current.persp, ortho: -pulled.current.ortho };   // açılıyor değil → verilen pay geri
    else if (vp && par && cam && controls?.target && !busyRef.current && !focused) {
      const right = vp.getBoundingClientRect().right, left = par.getBoundingClientRect().left;
      pull = sidebarFitPull(cam, controls, right - (left + from), right - (left + sbInset), size.height || 1);
    }
    glide.current = { from, to: sbInset, t0: performance.now(), pull, done: 0, still: 0, lastV: NaN };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sbInset]);
  useFrame(state => {
    const g = glide.current;
    if (!g) return;
    const cam = state.camera as THREE.PerspectiveCamera | THREE.OrthographicCamera;
    if (offCam.current && offCam.current !== cam) (offCam.current as THREE.PerspectiveCamera).clearViewOffset?.();
    offCam.current = cam;
    const cv = state.gl.domElement, wrapEl = cv.parentElement, vp = cv.closest('[data-yago-viewport]'), par = vp?.parentElement;
    const end = () => { if (cam.view?.enabled) cam.clearViewOffset(); glide.current = null; };
    if (!wrapEl || !vp || !par) { end(); return; }
    // Kap yeni boyuttaysa R3F'in görmesi beklenmez: tuval + kamera bu karede güncellenir.
    const wr = wrapEl.getBoundingClientRect();
    if (Math.abs(wr.width - state.size.width) > 0.5 || Math.abs(wr.height - state.size.height) > 0.5) {
      state.setSize(wr.width, wr.height, undefined, wr.top, wr.left);
    }
    const pr = par.getBoundingClientRect(), vr = vp.getBoundingClientRect();
    const v = leftVisualInset(pr) ?? g.to;
    // Geri çekilme: şeridin yolundaki ilerleme oranında.
    const e = Math.abs(g.to - g.from) < 0.5 ? 1 : Math.min(1, Math.max(0, (v - g.from) / (g.to - g.from)));
    const d = e - g.done, controls = controlsRef.current;
    if (Math.abs(d) > 1e-5 && controls?.target && !busyRef.current) {
      if (cam instanceof THREE.PerspectiveCamera && g.pull.persp) {
        const dir = cam.position.clone().sub(controls.target), dist = dir.length() || 1;
        const next = dist + g.pull.persp * d;
        if (next >= 50) { cam.position.copy(controls.target).addScaledVector(dir.normalize(), next); pulled.current.persp += g.pull.persp * d; }
      } else if (cam instanceof THREE.OrthographicCamera && g.pull.ortho) {
        cam.zoom *= Math.exp(g.pull.ortho * d); cam.updateProjectionMatrix(); pulled.current.ortho += g.pull.ortho * d;
      }
      g.done = e;
    }
    if (g.to < g.from && e >= 1) pulled.current = { persp: 0, ortho: 0 };
    // Görünen alanın ortası ↔ tuvalin ortası: fark projeksiyonla kaydırılır.
    const visL = Math.max(vr.left, Math.min(vr.right - 120, pr.left + v));
    const off = (visL + vr.right) / 2 - (wr.left + wr.width / 2);
    if (Math.abs(off) > 0.25) cam.setViewOffset(wr.width, wr.height, -off, 0, wr.width, wr.height);
    else if (cam.view?.enabled) cam.clearViewOffset();
    g.still = Math.abs(v - g.lastV) < 0.3 ? g.still + 1 : 0;
    g.lastV = v;
    const age = performance.now() - g.t0;
    if (g.still >= 3 && ((age > 200 && e >= 1 && Math.abs(off) <= 0.25) || age > 2600)) end();   // şerit durduysa; el değişimi gecikirse 2,6 s güvenlik
    else invalidate();   // kayma sürüyor: sahne her karede şeridin kenarını izler (istek üzerine çizimde kare kendiliğinden gelmez)
  }, -3);

  // Mount prop'ları yalnız kamera tipi değişince; yoksa R3F etkileşim ortasında yeniden uygular, kamera kontrolden kopar.
  const mount = useMemo(() => {
    const s = savedRef.current;
    if (!s) return { position: [2000, 2000, 2000] as [number, number, number], zoom: 0.25 };
    const dist = s.position.distanceTo(s.target) || 1;
    return { position: s.position.toArray() as [number, number, number], zoom: orthoZoomFor(dist, size.height || window.innerHeight) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  return shown === CameraType.PERSPECTIVE
    ? <PerspectiveCamera ref={cameraRef as React.RefObject<THREE.PerspectiveCamera>} makeDefault position={mount.position} fov={PERSP_FOV}
      near={1} far={50000} />
    : <OrthographicCamera ref={cameraRef as React.RefObject<THREE.OrthographicCamera>} makeDefault position={mount.position} zoom={mount.zoom}
      near={-50000} far={50000} />;
};

// Taşıma-ref hedef panel seçici: R3F raycast'ini bilerek atlar; canvas tıklamasında tüm panelleri tarar (ışın sırası: Tab ile arkadaki).

function MoveRefPanelPicker({ shapes }: { shapes: any[] }) {
  const { camera, gl } = useThree();
  const { panelMoveMode, panelMoveValueMode, panelMoveRefSourceVertex, panelMoveRefTargetPanelId, panelMoveTargetPanelId } =
    useStoreFields('panelMoveMode', 'panelMoveValueMode', 'panelMoveRefSourceVertex', 'panelMoveRefTargetPanelId', 'panelMoveTargetPanelId');
  // Kaynak seçildikten sonra hedef PANEL seçilene kadar aktif. Tıklanan panel yalnız bırakılır (köşesi orada seçilir); ışının arkadaki
  // panelleri sıraya yazılır → yalnızken Tab sıradakine geçer.
  const active = panelMoveMode && panelMoveValueMode === 'ref' && !!panelMoveRefSourceVertex && !panelMoveRefTargetPanelId;

  useEffect(() => {
    if (!active) return;
    const canvas = gl.domElement;
    const handler = (ev: MouseEvent) => {
      if (ev.button !== 0 || PRESS.turned) return;
      if (_hoveredDot?.visible && _hoveredDot.parent) return;   // hedef KÖŞE tıklandı: hedef panel değişmesin (köşe eski panelin, panel öndeki olurdu)
      const rect = canvas.getBoundingClientRect();
      const ndcX = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
      const idMap = new Map<THREE.Mesh, string>();
      for (const p of shapes) {
        if (p.type !== 'panel' || !p.geometry || p.id === panelMoveTargetPanelId) continue;
        const m = new THREE.Mesh(p.geometry);
        m.matrixWorld.copy(getShapeMatrix(p));
        m.matrixAutoUpdate = false;
        idMap.set(m, p.id);
      }
      const hits = raycaster.intersectObjects([...idMap.keys()], false);
      if (hits.length === 0) return;
      const ordered = [...new Set(hits.map(h => idMap.get(h.object as THREE.Mesh)).filter((id): id is string => !!id))];
      if (ordered.length === 0) return;
      _refPanelRing = { ids: ordered, idx: 0 };
      isolateRefShape('move', ordered[0]);
    };
    return listen(canvas, { click: handler }, true);
  }, [active, shapes, camera, gl, panelMoveTargetPanelId]);

  return null;
}

/** Ref akışı sağ tık onayı: hazır değilse yalnız menüyü engeller. capture=true → orbit/diğer contextmenu dinleyicilerinden önce. */
function RefConfirmOnRightClick({ active, ready, confirm }: { active: boolean; ready: () => boolean; confirm: () => Promise<unknown> }) {
  const { gl } = useThree();
  useEffect(() => {
    if (!active) return;
    const canvas = gl.domElement;
    let busy = false;
    const handler = async (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (busy || !ready()) return;
      busy = true;
      try { await confirm(); } finally { busy = false; }
    };
    return listen(canvas, { contextmenu: handler }, true);
  }, [active, gl]);
  return null;
}

const moveRefReady = () => {
  const st = useAppStore.getState();
  return st.panelMoveMode && st.panelMoveValueMode === 'ref' && !!st.panelMoveRefSourceVertex && !!st.panelMoveRefTargetPanelId
    && !!st.panelMoveRefTargetVertex && !!shapeById(st.panelMoveTargetPanelId, st.shapes);
};
function MoveRefConfirmOnRightClick() {
  const { panelMoveMode, panelMoveValueMode, panelMoveRefSourceVertex } = useStoreFields('panelMoveMode', 'panelMoveValueMode', 'panelMoveRefSourceVertex');
  return <RefConfirmOnRightClick active={panelMoveMode && panelMoveValueMode === 'ref' && !!panelMoveRefSourceVertex} ready={moveRefReady}
    confirm={async () => {
      if (!(await confirmPanelMoveRef())) return;   // aynı noktaya taşıma: seçim durur
      useAppStore.getState().setPanelMoveValueMode('ref');   // seçimler sıfırlanır, araç açık kalır (sıradaki taşıma için)
    }} />;
}

const rotateRefReady = () => {
  const st = useAppStore.getState();
  return st.panelRotateMode && st.panelRotateValueMode === 'ref' && !!st.panelRotatePivot && !!st.panelRotateRefArmVertex && st.panelRotateAxis !== null
    && !!st.panelRotateRefFace && !!shapeById(st.panelRotateTargetPanelId, st.shapes);
};
/** Ref-dönüş: referans bir YÜZ (panel → yalnız bırak → yüz; bkz. REFERANS SEÇİMİ); burada yalnız onay. */
function RotateRefConfirmOnRightClick() {
  const { panelRotateMode, panelRotateValueMode, panelRotatePivot } = useStoreFields('panelRotateMode', 'panelRotateValueMode', 'panelRotatePivot');
  return <RefConfirmOnRightClick active={panelRotateMode && panelRotateValueMode === 'ref' && !!panelRotatePivot} ready={rotateRefReady}
    confirm={async () => {
      if (!(await confirmPanelRotateRef())) return;   // açı çözülemedi: seçim durur
      useAppStore.getState().setPanelRotateValueMode('ref');   // seçimler sıfırlanır, araç açık kalır
    }} />;
}

/* ─────────────────────────── REFERANS SEÇİMİ ───────────────────────────
   Extrude · hacim · döndürme · taşıma ortak akışı (Goker): ÖNCE PANEL tıklanır → o panel YALNIZ bırakılır (öteki her şey gizlenir, çevresinde
   dönülebilir) → YÜZÜ seçilir (taşımada köşesi) → sahne geri gelir, seçilen yüz vurgulu kalır → sağ tık onaylar.
   Eski akışta yüz doğrudan ışınla seçiliyordu: gövde yüzüyle aynı düzlemdeki panellerde tıklama yutuluyor, panelde seçilen yüz hiç
   vurgulanmıyordu ("neresi seçili anlamadım"). Yalnız bırakılan panelde HER yüz tıklanabilir; referans olamayan yüz (extrude yönüne paralel,
   eğri) koyu gösterilir ve nedeni durum çubuğuna yazılır.
   Aşama depodan türetilir (`refPickOf`): extrude / döndürmede yalnız bırakılan şey `refIsolateId`, taşımada hedef panel (köşesi seçilene kadar). */
type RefPick = {
  tool: 'extrude' | 'rotate' | 'move';
  /** panel: referans paneli bekleniyor · isolated: panel yalnız, yüzü / köşesi bekleniyor · picked: seçildi, onay bekleniyor */
  stage: 'panel' | 'isolated' | 'picked';
  isoId: string | null; /** aracın kendi paneli (referans olamaz) */ ownerId: string | null; /** hacim: grubun üyeleri referans olamaz */ cavityId: string | null;
};
type AppState = ReturnType<typeof useAppStore.getState>;
function refPickOf(st: Pick<AppState, 'faceExtrudeMode' | 'faceExtrudeValueMode' | 'faceExtrudeSelectedFace' | 'faceExtrudePlinthId' | 'faceExtrudeRefCandidate'
  | 'faceExtrudeTargetPanelId' | 'faceExtrudeCavityGroupId' | 'refIsolateId' | 'panelRotateMode' | 'panelRotateValueMode' | 'panelRotatePivot'
  | 'panelRotateRefArmVertex' | 'panelRotateAxis' | 'panelRotateRefFace' | 'panelRotateTargetPanelId' | 'panelMoveMode' | 'panelMoveValueMode'
  | 'panelMoveRefSourceVertex' | 'panelMoveRefTargetPanelId' | 'panelMoveRefTargetVertex' | 'panelMoveTargetPanelId'>): RefPick | null {
  const faceStage = (picked: boolean): RefPick['stage'] => (st.refIsolateId ? 'isolated' : picked ? 'picked' : 'panel');
  if (st.faceExtrudeMode && st.faceExtrudeValueMode === 'ref' && st.faceExtrudeSelectedFace !== null && !st.faceExtrudePlinthId) {
    const c = st.faceExtrudeRefCandidate;
    return { tool: 'extrude', stage: faceStage(!!c && c.faceGroupIndex >= 0), isoId: st.refIsolateId, ownerId: st.faceExtrudeTargetPanelId, cavityId: st.faceExtrudeCavityGroupId };
  }
  if (st.panelRotateMode && st.panelRotateValueMode === 'ref' && !!st.panelRotatePivot && !!st.panelRotateRefArmVertex && st.panelRotateAxis !== null) {
    const c = st.panelRotateRefFace;
    return { tool: 'rotate', stage: faceStage(!!c && c.faceGroupIndex >= 0), isoId: st.refIsolateId, ownerId: st.panelRotateTargetPanelId, cavityId: null };
  }
  if (st.panelMoveMode && st.panelMoveValueMode === 'ref' && !!st.panelMoveRefSourceVertex) {
    const tp = st.panelMoveRefTargetPanelId, tv = st.panelMoveRefTargetVertex;
    return { tool: 'move', stage: tv ? 'picked' : tp ? 'isolated' : 'panel', isoId: tp && !tv ? tp : null, ownerId: st.panelMoveTargetPanelId, cavityId: null };
  }
  return null;
}
function useRefPick(): RefPick | null {
  return refPickOf(useStoreFields('faceExtrudeMode', 'faceExtrudeValueMode', 'faceExtrudeSelectedFace', 'faceExtrudePlinthId', 'faceExtrudeRefCandidate',
    'faceExtrudeTargetPanelId', 'faceExtrudeCavityGroupId', 'refIsolateId', 'panelRotateMode', 'panelRotateValueMode', 'panelRotatePivot',
    'panelRotateRefArmVertex', 'panelRotateAxis', 'panelRotateRefFace', 'panelRotateTargetPanelId', 'panelMoveMode', 'panelMoveValueMode',
    'panelMoveRefSourceVertex', 'panelMoveRefTargetPanelId', 'panelMoveRefTargetVertex', 'panelMoveTargetPanelId'));
}
/** Son panel tıklamasının ışın sırası: yalnız bırakılmışken Tab sıradaki (arkadaki) panele geçer. */
let _refPanelRing: { ids: string[]; idx: number } | null = null;
function isolateRefShape(tool: RefPick['tool'], id: string) {
  const st = useAppStore.getState();
  if (tool === 'move') { st.setPanelMoveRefTargetPanelId(id); st.setPanelMoveRefTargetVertex(null); return; }
  if (tool === 'rotate') st.setPanelRotateRefFace(null); else st.setFaceExtrudeRefCandidate(null);
  st.setRefIsolateId(id);
}
/** Referans PANELİ tıklaması (extrude · hacim · döndürme): ışının geçtiği paneller derinlik sırasıyla, gövde EN SONDA (panelli gövdenin mesh'i
 *  görünmez — ilk tık her zaman görünen paneli alır). Tıklanan yalnız bırakılır. */
function pickRefPanelFromEvent(e: any, rp: RefPick) {
  const st = useAppStore.getState();
  const panels: string[] = [], bodies: string[] = [];
  for (const hit of (e.intersections ?? []) as THREE.Intersection[]) {
    let id: string | null = null;
    for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (o.name?.startsWith('shape-')) { id = o.name.slice(6); break; }
    if (!id || id === rp.ownerId) continue;
    const sh = shapeById(id, st.shapes);
    if (!sh?.geometry) continue;
    if (sh.type !== 'panel') { if (!bodies.includes(id)) bodies.push(id); continue; }
    if (rp.cavityId && sh.parameters?.panelGroupId === rp.cavityId) continue;
    if (!panels.includes(id)) panels.push(id);
  }
  const ids = [...panels, ...bodies];
  if (!ids.length) return;
  _refPanelRing = { ids, idx: 0 };
  isolateRefShape(rp.tool, ids[0]);
}
/** Tab: yalnız bırakılmış panelden, aynı tıklamanın arkasındaki sıradaki panele. */
function cycleRefPanel(): boolean {
  const rp = refPickOf(useAppStore.getState());
  if (!rp || rp.stage !== 'isolated' || !_refPanelRing || _refPanelRing.ids.length < 2) return false;
  const at = _refPanelRing.ids.indexOf(rp.isoId ?? '');
  if (at < 0) return false;
  _refPanelRing.idx = (at + 1) % _refPanelRing.ids.length;
  isolateRefShape(rp.tool, _refPanelRing.ids[_refPanelRing.idx]);
  return true;
}
const refRingCount = () => _refPanelRing?.ids.length ?? 0;

/** Referans şeklinin yüz ağı (panel ya da gövde) — motorun `matchReferenceFace`i aynısını okur. */
const refGeometryOf = (shape: Shape): THREE.BufferGeometry | undefined => shape.geometry;
/** Hareket eden yüzün dünya normali (extrude / hacim): referans yüzün geçerliliği buna göre. Döndürmede null. */
function refMovingNormal(st: AppState, rp: RefPick): { n: THREE.Vector3; min: number } | null {
  if (rp.tool !== 'extrude' || st.faceExtrudeSelectedFace === null) return null;
  if (rp.cavityId) {
    const g = st.panelGroups.find(x => x.id === rp.cavityId), body = g ? shapeById(g.shapeId, st.shapes) : undefined, n = st.faceExtrudeCavityFaceNormal;
    return body && n ? { n: new THREE.Vector3(...n).transformDirection(getShapeMatrix(body)), min: 0.7 } : null;
  }
  const panel = shapeById(rp.ownerId, st.shapes);
  const g = panel?.geometry ? getFacesAndGroups(panel.geometry).groups[st.faceExtrudeSelectedFace] : undefined;
  return panel && g ? { n: g.normal.clone().normalize().transformDirection(getShapeMatrix(panel)), min: 0.5 } : null;
}

/** YALNIZ BIRAKILAN panelin / gövdenin yüz seçimi: üzerine gelinen yüz vurgulanır, referans olamayanlar koyu durur (nedeni durum çubuğunda),
 *  geçerli yüze tık referansı yazar ve sahneyi geri getirir. */
function RefIsolatePicker({ rp }: { rp: RefPick }) {
  const s = useStoreFields('shapes', 'faceExtrudeSelectedFace', 'faceExtrudeCavityFaceNormal', 'panelGroups');
  const shape = shapeById(rp.isoId, s.shapes);
  const geometry = useMemo(() => (shape ? refGeometryOf(shape) : undefined), [shape?.geometry]);   // eslint-disable-line react-hooks/exhaustive-deps
  const { faces, groups } = useMemo(() => (geometry ? getFacesAndGroups(geometry) : NO_FACES), [geometry]);
  const matrix = useMemo(() => (shape ? getShapeMatrix(shape) : new THREE.Matrix4()), [shape?.position, shape?.rotation, shape?.scale]);   // eslint-disable-line react-hooks/exhaustive-deps
  const moving = useMemo(() => refMovingNormal(useAppStore.getState(), rp), [rp.tool, rp.cavityId, rp.ownerId, s.faceExtrudeSelectedFace, s.faceExtrudeCavityFaceNormal]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Yüz başına hüküm: null = referans olabilir, metin = neden olamaz.
  const verdicts = useMemo(() => groups.map((g: CoplanarFaceGroup): string | null => {
    if (g.isCurved) {
      // Eğri (bombeli) yüz yalnız panel Extrude / Dimensions edit referansı olur (hacim ve döndürme düzlem ister); kenarın gidiş yönüne
      // bakan bir kısmı olmalı.
      if (rp.tool !== 'extrude' || rp.cavityId) return 'Curved face — pick a flat face';
      if (!moving) return null;
      const faces1 = g.faceIndices.some(fi => Math.abs(faces[fi].normal.clone().normalize().transformDirection(matrix).dot(moving.n)) >= moving.min);
      return faces1 ? null : 'This face runs along the direction the edge moves — the edge can never reach it';
    }
    if (!moving) return null;
    const dot = Math.abs(g.normal.clone().normalize().transformDirection(matrix).dot(moving.n));
    return dot >= moving.min ? null : rp.cavityId ? 'This face is not square to the volume face — it cannot be reached'
      : 'This face runs along the direction the edge moves — the edge can never reach it';
  }), [faces, groups, moving, matrix, rp.cavityId, rp.tool]);
  const [hover, setHover] = useState<number | null>(null);
  const blockedGeo = useMemo(() => {
    const idx = groups.flatMap((g: CoplanarFaceGroup, i: number) => (verdicts[i] ? g.faceIndices : []));
    return idx.length ? createFaceHighlightGeometry(faces, idx) : null;
  }, [faces, groups, verdicts]);
  const hoverGeo = useMemo(() => groupHighlight(faces, groups, hover), [faces, groups, hover]);
  useAutoDispose(hoverGeo);
  useDisposable(blockedGeo); useDisposable(hoverGeo);
  const edges = useMemo(() => (hoverGeo ? edgePointsOf(hoverGeo, 1) : []), [hoverGeo]);
  useEffect(() => () => { hoverCursor(false); useAppStore.getState().setRefPickNote(null); }, []);
  if (!shape || !geometry) return null;
  const giOf = (e: any) => { const gi = groupIndexOfFace(groups, e.faceIndex); return gi >= 0 ? gi : null; };
  const note = (gi: number | null) => useAppStore.getState().setRefPickNote(gi === null ? null : verdicts[gi] ?? (groups[gi].isCurved
    ? (useAppStore.getState().sceneExtrudePlane ? 'Click to use this curved face — the edge stops where it first touches it' : 'Click to use this curved face — the edge takes its shape')
    : `Click to use this face (${dominantAxisLabel(groups[gi].normal)})`));
  const ok = hover !== null && !verdicts[hover];
  return (
    <group matrix={matrix} matrixAutoUpdate={false}>
      <mesh geometry={geometry} renderOrder={10} onContextMenu={stopEvent}
        onPointerMove={(e: any) => { e.stopPropagation(); const gi = giOf(e); if (gi !== hover) { setHover(gi); note(gi); document.body.style.cursor = gi !== null && verdicts[gi] ? 'not-allowed' : 'pointer'; } }}
        onPointerOut={() => { setHover(null); note(null); hoverCursor(false); }}
        onClick={(e: any) => {
          e.stopPropagation();
          const gi = giOf(e);
          if (gi === null || verdicts[gi]) return;
          const N = groups[gi].normal.clone().normalize().transformDirection(matrix), st = useAppStore.getState();
          const pick = { panelId: shape.id, faceGroupIndex: gi, normalWorld: [N.x, N.y, N.z] as Vec3, pointWorld: [e.point.x, e.point.y, e.point.z] as Vec3,
            ...(groups[gi].isCurved ? { curved: true } : {}) };
          if (rp.tool === 'rotate') st.setPanelRotateRefFace(pick); else st.setFaceExtrudeRefCandidate(pick);
        }}>
        <HitMaterial />
      </mesh>
      {blockedGeo && <mesh geometry={blockedGeo} renderOrder={11} raycast={noRaycast}><OverlayMat color={0x44403c} opacity={0.3} /></mesh>}
      {hoverGeo && ok && (
        <>
          <OverlayMesh geometry={hoverGeo} order={12} color={REF_COLORS.selected} opacity={0.55} />
          <EdgeLines points={edges} color={SCENE_EX.ref.main} width={2} order={13} />
        </>
      )}
    </group>
  );
}

/** SEÇİLEN referans yüz (onay bekleniyor): sahne geri geldiğinde yüz, öteki panellerin arkasında kalsa da vurgulu görünür. */
function RefFaceMark({ rp }: { rp: RefPick }) {
  const s = useStoreFields('shapes', 'faceExtrudeRefCandidate', 'panelRotateRefFace');
  const cand = rp.tool === 'rotate' ? s.panelRotateRefFace : s.faceExtrudeRefCandidate;
  const shape = cand ? shapeById(cand.panelId, s.shapes) : undefined;
  const geometry = useMemo(() => (shape ? refGeometryOf(shape) : undefined), [shape?.geometry]);   // eslint-disable-line react-hooks/exhaustive-deps
  const geo = useMemo(() => {
    if (!geometry || !cand || cand.faceGroupIndex < 0) return null;
    const { faces, groups } = getFacesAndGroups(geometry);
    return groupHighlight(faces, groups, cand.faceGroupIndex);
  }, [geometry, cand?.faceGroupIndex]);   // eslint-disable-line react-hooks/exhaustive-deps
  useDisposable(geo);
  const edges = useMemo(() => (geo ? edgePointsOf(geo, 1) : []), [geo]);
  if (!shape || !geo) return null;
  return (
    <group matrix={getShapeMatrix(shape)} matrixAutoUpdate={false}>
      <OverlayMesh geometry={geo} order={12} color={REF_COLORS.selected} opacity={REF_COLORS.selectedOpacity} />
      <EdgeLines points={edges} color={SCENE_EX.ref.main} width={2.2} order={13} />
    </group>
  );
}

const extrudeRefReady = () => refPickOf(useAppStore.getState())?.stage === 'picked';
/** Extrude / hacim referansı: sağ tık onaylar (yüz seçilmeden yalnız menüyü engeller). Araç açık kalır. */
function ExtrudeRefConfirmOnRightClick() {
  const rp = useRefPick();
  return <RefConfirmOnRightClick active={rp?.tool === 'extrude'} ready={extrudeRefReady}
    confirm={async () => {
      const st = useAppStore.getState(), gid = st.faceExtrudeCavityGroupId, cand = st.faceExtrudeRefCandidate, n = st.faceExtrudeCavityFaceNormal;
      if (!gid) { await confirmRefFaceExtrude(); return; }
      if (!cand || !n) return;
      await executeCavityExtrudeToReference(gid, n, cand, st.faceExtrudeClickPoint);
      const now = useAppStore.getState();
      now.setFaceExtrudeSelectedFace(null); now.setFaceExtrudeCavityFaceNormal(null); now.setFaceExtrudeRefCandidate(null);
    }} />;
}

/* ─────────────────────────── SAHNE EXTRUDE ───────────────────────────
   Tek başına seçili panelin her düz yüzünde: Dyn / Fixed modunda OK, Ref modunda NOKTA (ilk tip Dyn). Tip (Fixed / Dyn / Ref) HER OKUN KENDİSİNE aittir: okun yanındaki
   döngü düğmesi (SceneExTypeBtn) o okun tipini çevirir, okun dönmesi tipi anlatır; açıklama durum çubuğunda. Araç Assembly'deki
   Extrude düğmesiyle açılır (sceneExtrudePanelId). Değer girişi okun ucunda, çerçevesiz. Ok kenarın GİDECEĞİ yöne bakar: Fixed içeri (kenar karşı kenardan ölçülen sabit
   ölçüye çekilir), Dyn dışarı (değer kadar oynar); girilen değer yönü değiştirirse ok da döner. Üzerine gelinen / seçili kenarın nereye
   gideceğini akan hayalet çizgiler ve taranan hacim gösterir (kısalma kırmızı, uzama mavi). Adım motoru aynı: executeFaceExtrude / ref onayı. */

type SceneExMode = 'fixed' | 'dyn' | 'ref';
/** Okların tip sırası — HER YERDE Dyn (turuncu) ilk gelir (taşıma / döndürme ile aynı), düğme Dyn → Fixed → Ref çevirir. */
const SCENE_EX_ORDER: SceneExMode[] = ['dyn', 'fixed', 'ref'];
const SCENE_EX_LABEL: Record<SceneExMode, string> = { fixed: 'Fixed', dyn: 'Dyn', ref: 'Ref' };
/** Okların tipi panel başına, oturum boyunca hatırlanır (anahtar: yüzün kalıcı adı — `SceneFace.key`). Kayda yazılmaz. */
const _exTypes = new Map<string, Record<string, SceneExMode>>();
export const SCENE_EX = {
  fixed: { main: '#1f5578', lit: '#2f7fb3' }, dyn: { main: '#d9540a', lit: '#f97316' }, ref: { main: '#a16207', lit: '#ca8a04' },
  rim: '#fffdf9', shrink: '#d9480f', grow: '#2f7fb3', ink: '#292524',
} as const;
const EX_GAP = 0.2, EX_Y = new THREE.Vector3(0, 1, 0);

/** Ok: tek parça döner gövde (ince sap + geriye taranmış uç), birim boy, +Y'ye bakar; `pad` kadar şişirilmişi fildişi kenar çizgisidir. */
const exArrowLathe = (pad: number) => new THREE.LatheGeometry([
  new THREE.Vector2(0, -0.5 - pad), new THREE.Vector2(0.02 + pad, -0.5 - pad), new THREE.Vector2(0.027 + pad, 0.2 - pad * 0.4),
  new THREE.Vector2(0.108 + pad * 1.5, 0.04 - pad * 1.9), new THREE.Vector2(0, 0.5 + pad * 2.4),
], 32);
const EX_ARROW = { body: exArrowLathe(0), rim: exArrowLathe(0.015), knob: new THREE.SphereGeometry(0.044, 20, 14), knobRim: new THREE.SphereGeometry(0.06, 20, 14) };

type SceneFace = {
  gi: number;
  /** rebuild'ler arası kalıcı ad: bakış yönü + o yöndeki sıra (ok tipi buna bağlanır; `gi` her üretimde değişebilir) */ key: string;
  /** yüz normali ve yüz ÜSTÜNDE bir nokta (panel-yerel) */ n: THREE.Vector3; anchor: THREE.Vector3;
  /** Fixed ölçüsü: karşı kutu sınırından bu yüze (motorun `faceDist`i) */ span: number;
  /** Dimensions edit'in Fixed ölçüsü: katının yüz NORMALİ boyunca yüzün arkasındaki boyu (motorun `planeSpanOf`u) */ spanN?: number;
  /** Dimensions edit: yüz düzlemi 1 mm oynarken sınır köşelerinin kayması (komşu yüzlerin düzleminde; anahtar = `ptKey`). Yoksa köşe dik gider. */
  shifts?: Map<string, THREE.Vector3>;
  /** motorun yüz eşlemesi için örnek nokta (adımın `samplePoint`i) */ sample: Vec3;
  /** büyük yüz (kalınlık yönü): ok yerine küçük nokta, üzerine gelince ok; arkası dönükken gizli */ thick: boolean;
  /** yüzün uzun ekseni boyunca orta çizgi (yüzün İÇİNDE kalıyorsa): işaret ekran dışına düşünce bu ray üstünde görünen yere kayar */
  rail: [THREE.Vector3, THREE.Vector3] | null;
  fill: THREE.BufferGeometry; edges: Vec3[];
};

/** Yüzün işaret çıpası: alan ağırlıklı merkez; yüzün dışına düşerse (L / U yüz) ona en yakın üçgenin merkezi. */
function faceAnchorOf(faces: FaceData[], g: CoplanarFaceGroup): THREE.Vector3 {
  const c = new THREE.Vector3();
  let area = 0;
  for (const fi of g.faceIndices) { const f = faces[fi]; if (f) { c.addScaledVector(f.center, f.area); area += f.area; } }
  if (area > 0) c.divideScalar(area); else c.copy(g.center);
  if (g.faceIndices.some(fi => { const v = faces[fi]?.vertices; return !!v && pointInTriangle3D(c, v[0], v[1], v[2]); })) return c;
  let anchor = c, best = Infinity;
  for (const fi of g.faceIndices) { const f = faces[fi]; if (!f) continue; const d = f.center.distanceToSquared(c); if (d < best) { best = d; anchor = f.center.clone(); } }
  return anchor;
}
/** Ray: en uzun kenarın yönünde, çıpadan geçen doğru parçası (uçlardan içeri); ara noktaları yüzün içindeyse geçerli. */
function faceRailOf(faces: FaceData[], g: CoplanarFaceGroup, anchor: THREE.Vector3, edges: Vec3[]): SceneFace['rail'] {
  let long = 0;
  const dir = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i + 1 < edges.length; i += 2) {
    const l = e.set(edges[i + 1][0] - edges[i][0], edges[i + 1][1] - edges[i][1], edges[i + 1][2] - edges[i][2]).length();
    if (l > long) { long = l; dir.copy(e).divideScalar(l); }
  }
  if (long <= 1) return null;
  let lo = 0, hi = 0;
  for (const fi of g.faceIndices) for (const v of faces[fi]?.vertices ?? []) { const t = e.copy(v).sub(anchor).dot(dir); if (t < lo) lo = t; if (t > hi) hi = t; }
  const pad = Math.min((hi - lo) * 0.12, 40);
  const a = anchor.clone().addScaledVector(dir, lo + pad), b = anchor.clone().addScaledVector(dir, hi - pad);
  const inside = (q: THREE.Vector3) => g.faceIndices.some(fi => { const v = faces[fi]?.vertices; return !!v && pointInTriangle3D(q, v[0], v[1], v[2]); });
  return hi - lo > 60 && [0, 0.25, 0.5, 0.75, 1].every(t => inside(a.clone().lerp(b, t))) ? [a, b] : null;
}
/** Kalıcı adlar: bakış yönü + o yöndeki sıra (ok tipi buna bağlanır). */
function nameSceneFaces(out: SceneFace[]) {
  const byLabel = new Map<string, SceneFace[]>();
  for (const f of out) { const l = dominantAxisLabel(f.n); byLabel.set(l, [...(byLabel.get(l) ?? []), f]); }
  for (const [l, list] of byLabel) {
    list.sort((a, b) => a.anchor.dot(a.n) - b.anchor.dot(b.n) || a.anchor.x - b.anchor.x || a.anchor.y - b.anchor.y || a.anchor.z - b.anchor.z)
      .forEach((f, i) => { f.key = `${l}#${i}`; });
  }
}
/** Kutu yüzeyinin (hacim / baza seti) düz yüzleri — hepsi ok alır. `spanOf`: Fixed ölçüsü (yüzün arkasındaki derinlik / setin o eksendeki ölçüsü). */
function boxSceneFaces(geo: THREE.BufferGeometry, spanOf: (n: THREE.Vector3, anchor: THREE.Vector3) => number): SceneFace[] {
  const { faces, groups } = getFacesAndGroups(geo);
  const out: SceneFace[] = [];
  groups.forEach((g, gi) => {
    if (g.isCurved || g.totalArea < 4) return;
    const n = g.normal.clone().normalize(), anchor = faceAnchorOf(faces, g);
    const fill = createFaceHighlightGeometry(faces, g.faceIndices), edges = edgePointsOf(fill, 1);
    out.push({ gi, key: '', n, anchor, span: round1(spanOf(n, anchor)), sample: [anchor.x, anchor.y, anchor.z], thick: false, rail: faceRailOf(faces, g, anchor, edges), fill, edges });
  });
  nameSceneFaces(out);
  return out;
}
/** Hacim yüzünün arkasındaki derinlik: çıpadan içeri, bitişik bölge kutuları boyunca (motorun `depthBehind`i — Fixed bunu hedefler). */
function boxColumnDepth(boxes: Array<{ min: Vec3; max: Vec3 }>, p: THREE.Vector3, n: THREE.Vector3): number {
  const a = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)].indexOf(Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)));
  const side = n.getComponent(a) > 0 ? 1 : -1, [u, v] = [0, 1, 2].filter(k => k !== a), pu = p.getComponent(u), pv = p.getComponent(v);
  let coord = p.getComponent(a), depth = 0;
  for (let guard = 0; guard < 64; guard++) {
    const q = coord - side * 0.05;
    const b = boxes.find(x => q > x.min[a] && q < x.max[a] && pu > x.min[u] - 0.01 && pu < x.max[u] + 0.01 && pv > x.min[v] - 0.01 && pv < x.max[v] + 0.01);
    if (!b) break;
    const far = side > 0 ? b.min[a] : b.max[a];
    depth += Math.abs(coord - far); coord = far;
  }
  return depth;
}

const ptKey = (p: { x: number; y: number; z: number }) => `${Math.round(p.x * 50)},${Math.round(p.y * 50)},${Math.round(p.z * 50)}`;
/** Dimensions edit önizlemesi: istenen yüz gruplarının sınır köşelerinin birim kayması — motorun `planeMoveTool`uyla aynı kural, ağ üzerinden
 *  (kenarın komşusu = o kenarı sınırında taşıyan öteki grup; düz ve yüze açılıysa köşe onun düzleminde kayar, değilse dik gider). */
function planeShiftsOf(faces: FaceData[], groups: CoplanarFaceGroup[], want: number[]): Map<number, Map<string, THREE.Vector3>> {
  const bounds = groups.map(g => {
    const seen = new Map<string, { n: number; a: THREE.Vector3; b: THREE.Vector3 }>();
    for (const fi of g.faceIndices) {
      const v = faces[fi]?.vertices;
      if (!v || v.length < 3) continue;
      for (let i = 0; i < 3; i++) {
        const a = v[i], b = v[(i + 1) % 3], ka = ptKey(a), kb = ptKey(b);
        if (ka === kb) continue;
        const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`, hit = seen.get(k);
        if (hit) hit.n++; else seen.set(k, { n: 1, a, b });
      }
    }
    return [...seen].filter(([, e]) => e.n === 1);
  });
  const owners = new Map<string, number[]>();
  bounds.forEach((list, gi) => { for (const [k] of list) { const o = owners.get(k); if (o) o.push(gi); else owners.set(k, [gi]); } });
  const out = new Map<number, Map<string, THREE.Vector3>>();
  for (const gi of want) {
    const n = groups[gi].normal.clone().normalize();
    const at = new Map<string, Array<{ e: THREE.Vector3; m: THREE.Vector3 }>>();
    for (const [k, seg] of bounds[gi]) {
      const e = seg.b.clone().sub(seg.a).normalize();
      const nb = (owners.get(k) ?? []).filter(x => x !== gi);
      const nbN = nb.length === 1 && !groups[nb[0]].isCurved ? groups[nb[0]].normal.clone().normalize() : null;
      const m = planeNeighbourNormal(n, e, nbN);
      for (const p of [seg.a, seg.b]) { const key = ptKey(p), l = at.get(key); if (l) l.push({ e, m }); else at.set(key, [{ e, m }]); }
    }
    const map = new Map<string, THREE.Vector3>();
    let tilted = false;
    for (const [key, l] of at) {
      if (l.length !== 2) continue;
      const sft = planeCornerShift(n, l[0].e, l[0].m, l[1].m);
      if (sft.distanceToSquared(n) > 1e-8) tilted = true;
      map.set(key, sft);
    }
    if (tilted) out.set(gi, map);
  }
  return out;
}

/** Panelin extrude edilebilir düz yüzleri. Kanal / delik gibi son geçiş kesimlerinin açtığı yüzler alınmaz (kesilmemiş ağda karşılığı yok). */
function sceneFacesOf(panel: Shape): SceneFace[] {
  const geometry = panel.geometry;
  const box = localBboxOf(geometry);
  if (!geometry || !box) return [];
  const { faces, groups } = getFacesAndGroups(geometry);
  const pre = footprintGeometry(panel);
  const preGroups = pre && pre !== geometry ? (() => {
    const r = getFacesAndGroups(pre);
    return r.groups.filter(g => !g.isCurved).map(g => {
      const bb = new THREE.Box3();
      for (const fi of g.faceIndices) for (const v of r.faces[fi]?.vertices ?? []) bb.expandByPoint(v);
      const n = g.normal.clone().normalize();
      return { n, d: g.center.dot(n), bb: bb.expandByScalar(0.5) };
    });
  })() : null;
  let bigN: THREE.Vector3 | null = null, bigA = 0;
  for (const g of groups) if (!g.isCurved && g.totalArea > bigA) { bigA = g.totalArea; bigN = g.normal.clone().normalize(); }
  const out: SceneFace[] = [];
  groups.forEach((g, gi) => {
    if (g.isCurved || g.totalArea < 4) return;
    const n = g.normal.clone().normalize();
    // Büyük yüzün kanalla ayrılmış dar şeritleri (kanalın arkasında kalan 10 mm) ayrı kenar değildir.
    const thick = !!bigN && Math.abs(n.dot(bigN)) > 0.95;
    if (thick && g.totalArea < bigA * 0.25) return;
    const anchor = faceAnchorOf(faces, g);
    if (preGroups && !preGroups.some(q => q.n.dot(n) > 0.9995 && Math.abs(q.d - anchor.dot(n)) < 0.1 && q.bb.containsPoint(anchor))
      && !isPostSketchFace(panel, gi)) return;
    const k = axisIndexOf(dominantAxisLabel(n).toLowerCase());
    const span = n.getComponent(k) > 0 ? anchor.getComponent(k) - box.min.getComponent(k) : box.max.getComponent(k) - anchor.getComponent(k);
    const fill = createFaceHighlightGeometry(faces, g.faceIndices);
    const edges = edgePointsOf(fill, 1);
    const rail = faceRailOf(faces, g, anchor, edges);
    out.push({ gi, key: '', n, anchor, span: round1(span), spanN: round1(planeSpanOf(geometry, n, anchor)), sample: [anchor.x, anchor.y, anchor.z], thick, rail, fill, edges });
  });
  nameSceneFaces(out);
  const shifts = planeShiftsOf(faces, groups, out.map(f => f.gi));
  for (const f of out) f.shifts = shifts.get(f.gi);
  // Örnek nokta: motor adımın yüzünü, katı yüzlerinin KÖŞELERİNE en yakın olana göre eşler. Yüz ortası iki paralel yüze neredeyse eşit
  // uzak kalabiliyor (L panelin iki ucu) → aynı yöne bakan öteki yüzlerin köşelerinden EN UZAK kendi köşesi, 0.5 mm içeri.
  const labelOf = (g: CoplanarFaceGroup) => dominantAxisLabel(g.normal);
  for (const f of out) {
    const g = groups[f.gi], lbl = labelOf(g);
    const others: THREE.Vector3[] = [];
    groups.forEach((q, qi) => { if (qi !== f.gi && labelOf(q) === lbl) for (const fi of q.faceIndices) for (const v of faces[fi]?.vertices ?? []) others.push(v); });
    if (!others.length) continue;
    let best: THREE.Vector3 | null = null, bestD = -1;
    for (const fi of g.faceIndices) for (const v of faces[fi]?.vertices ?? []) {
      let dm = Infinity;
      for (const o of others) { const d = v.distanceToSquared(o); if (d < dm) dm = d; }
      if (dm > bestD) { bestD = dm; best = v; }
    }
    if (best) { const p = best.clone().add(f.anchor.clone().sub(best).setLength(0.5)); f.sample = [p.x, p.y, p.z]; }
  }
  return out;
}

/** Sahne extrude hedefi: tek başına seçili panel satırının paneli, Extrude aracı O panelde açıkken. Başka araç / yerleştirme / çizim / gövde düzenleme açıkken yok. */
function useSceneExtrudePanel(): Shape | null {
  const s = useStoreFields('shapes', 'selectedShapeId', 'selectedPanelRow', 'sceneExtrudePanelId', 'panelMoveMode', 'panelRotateMode', 'raycastMode', 'volumePickMode',
    'doorPickMode', 'backPickMode', 'plinthPickMode', 'quickBodyMode', 'faceExtrudeMode', 'faceExtrudeTargetPanelId', 'faceExtrudeCavityGroupId',
    'faceExtrudePlinthId', 'doorRefPickGroupId', 'backRefPickGroupId');
  const drafting = useDraft(st => !!st.isolate || !!st.bodyPreview || !!st.planePick);
  const row = s.selectedPanelRow;
  if (row === null || !s.selectedShapeId || drafting) return null;
  if (s.panelMoveMode || s.panelRotateMode || s.raycastMode || s.volumePickMode || s.doorPickMode || s.backPickMode || s.plinthPickMode || s.quickBodyMode
    || s.doorRefPickGroupId || s.backRefPickGroupId) return null;
  const panel = typeof row === 'number' ? childPanelsOf(s.selectedShapeId, s.shapes).find(p => p.parameters?.faceIndex === row)
    : row.startsWith('vf-') ? s.shapes.find(p => p.type === 'panel' && p.parameters?.virtualFaceId === row.slice(3)) : undefined;
  if (!panel?.geometry || panel.parameters?.parentShapeId !== s.selectedShapeId) return null;
  if (panel.id !== s.sceneExtrudePanelId) return null;   // yalnız Assembly'deki Extrude düğmesiyle açılır
  if (s.faceExtrudeMode && (s.faceExtrudeCavityGroupId || s.faceExtrudePlinthId || s.faceExtrudeTargetPanelId !== panel.id)) return null;
  return panel;
}

/** Seçili kenarı bırakır (panel seçili kalır, oklar geri gelir). */
/** Durum çubuğu yönlendiricisini yayınlar (içerik değişince); araç kalkınca siler. Sahnede yazı yok — adımlar ve tuşlar orada. */
function useStatusGuide(guide: SceneToolStatus) {
  const key = JSON.stringify(guide);
  useEffect(() => { useAppStore.getState().setSceneExStatus(guide); }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => useAppStore.getState().setSceneExStatus(null), []);
}
export const gk = (k: string, t: string): GuideKey => ({ k, t });
function stopSceneExtrude() {
  const st = useAppStore.getState();
  st.setFaceExtrudeSelectedFace(null); st.setFaceExtrudeRefCandidate(null); st.setFaceExtrudeMode(false);
}
/** Ok / nokta tıklaması: yüz extrude modu bu panelde, O OKUN tipiyle açılır, yüz seçilir (ref akışı ve hedef dışı panellerin saydamlığı aynı moddan gelir). */
function pickSceneFace(panel: Shape, f: SceneFace, type: SceneExMode) {
  const st = useAppStore.getState();
  if (!st.faceExtrudeMode || st.faceExtrudeTargetPanelId !== panel.id) { st.setFaceExtrudeMode(true); st.setFaceExtrudeTargetPanelId(panel.id); }
  // Depodaki mod seçili kenarın tipidir (ref akışı ve yüz yakalama onu okur).
  if (st.faceExtrudeValueMode !== type) st.setFaceExtrudeValueMode(type);
  st.setFaceExtrudeRefCandidate(null);
  st.setFaceExtrudeSelectedFace(f.gi);
  st.setFaceExtrudeClickPoint(f.sample);
}

/** Tıklama önceliği: vuruş mesafesi 0 → derinlik testsiz çizilen işaret, önündeki panelden önce yakalanır. Gizli işaret yakalanmaz. */
function frontHitRaycast(this: THREE.Mesh, rc: THREE.Raycaster, hits: THREE.Intersection[]) {
  for (let o: THREE.Object3D | null = this; o; o = o.parent) if (!o.visible) return;
  const before = hits.length;
  THREE.Mesh.prototype.raycast.call(this, rc, hits);
  for (let i = before; i < hits.length; i++) hits[i].distance = 0;
}
/** İşaretin dünyadaki yeri: çıpa ekranda görünüyorsa çıpa; ekran dışındaysa (uzun kenar, yakın çalışma) rayın görünen kısmında çıpaya en
 *  yakın nokta. Ray yoksa / kameranın arkasına geçiyorsa çıpa. */
const _railA = new THREE.Vector3(), _railB = new THREE.Vector3(), _railP = new THREE.Vector3();
function placeOnRail(out: THREE.Vector3, camera: THREE.Camera, anchor: Vec3, rail: [THREE.Vector3, THREE.Vector3] | null): THREE.Vector3 {
  out.set(anchor[0], anchor[1], anchor[2]);
  if (!rail) return out;
  const LIM = 0.84;
  const p = _railP.copy(out).project(camera);
  if (Math.abs(p.x) <= LIM && Math.abs(p.y) <= LIM && p.z < 1) return out;
  const a = _railA.copy(rail[0]).project(camera), b = _railB.copy(rail[1]).project(camera);
  if (a.z >= 1 || b.z >= 1) return out;
  // Liang–Barsky: ekran kutusuna kırpılan ray aralığı (NDC'de).
  let t0 = 0, t1 = 1;
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const [pp, q] of [[-dx, a.x + LIM], [dx, LIM - a.x], [-dy, a.y + LIM], [dy, LIM - a.y]] as const) {
    if (Math.abs(pp) < 1e-9) { if (q < 0) return out; continue; }
    const r = q / pp;
    if (pp < 0) { if (r > t1) return out; if (r > t0) t0 = r; } else { if (r < t0) return out; if (r < t1) t1 = r; }
  }
  // NDC oranı → dünya oranı (perspektifte doğrusal değil): ikiye bölerek.
  const want = THREE.MathUtils.clamp(0.5, t0, t1), len2 = dx * dx + dy * dy || 1;
  let lo = 0, hi = 1;
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    _railP.copy(rail[0]).lerp(rail[1], m).project(camera);
    if (((_railP.x - a.x) * dx + (_railP.y - a.y) * dy) / len2 < want) lo = m; else hi = m;
  }
  return out.copy(rail[0]).lerp(rail[1], (lo + hi) / 2);
}
/** Tekrarlanan "itme": gideceği yöne yumuşakça ilerler, geri döner (0 → 1 → 0). */
const exPush = (t: number) => { const p = (t % 1.15) / 1.15; return p < 0.55 ? 1 - Math.pow(1 - p / 0.55, 3) : 1 - Math.pow((p - 0.55) / 0.45, 2); };
const fmtEx = (v: number) => String(round1(v));
/** Kutusuz sahne yazısı: fildişi hale ile panelin / çizgilerin üstünde okunur. */
const EX_HALO = '0 0 2px #fffdf9,0 0 2px #fffdf9,0 0 4px #fffdf9,0 0 6px #fffdf9,0 1px 1px rgba(255,253,249,0.9)';
export const EX_TEXT: React.CSSProperties = { fontFamily: MONO_FONT, fontWeight: 650, color: SCENE_EX.ink, textShadow: EX_HALO, userSelect: 'none', whiteSpace: 'nowrap' };

/** Okun yanındaki DEĞİŞTİR düğmesi: yalnız döngü simgesi (yazı yok — okun kendisi tipi gösterir, açıklama durum çubuğunda). Basınca o okun
 *  tipi Fixed → Dyn → Ref çevrilir; simge her basışta yarım tur döner, üzerine gelince hafifçe döner ve tipin renginde kenar alır. */
function SceneExTypeBtn({ type, onCycle, onHover }: { type: SceneExMode; onCycle: () => void; onHover: (h: boolean) => void }) {
  const c = SCENE_EX[type].main;
  const [hov, setHov] = useState(false);
  const [turns, setTurns] = useState(0);
  const hover = (h: boolean) => { setHov(h); onHover(h); };
  // Düğme üzerindeyken kalkarsa (ok ↔ nokta dalı değişir) mouseleave gelmez → vurgu burada bırakılır (durum çubuğunda "Switch…" kalıyordu).
  const hovRef = useRef(false), offRef = useRef(onHover);
  hovRef.current = hov; offRef.current = onHover;
  useEffect(() => () => { if (hovRef.current) offRef.current(false); }, []);
  return (
    <button type="button" aria-label="Switch arrow type"
      onClick={e => { e.stopPropagation(); setTurns(t => t + 1); onCycle(); }} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.stopPropagation()}
      onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)} onContextMenu={e => e.preventDefault()}
      style={{
        pointerEvents: 'auto', width: 20, height: 20, borderRadius: 10, padding: 0, margin: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: hov ? '#ffffff' : 'rgba(255,253,249,0.94)', color: c, cursor: 'pointer', outline: 'none',
        border: `1px solid ${hov ? c : 'rgba(60,50,40,0.16)'}`,
        boxShadow: hov ? `0 0 0 3px ${c}1f,0 2px 6px -2px rgba(40,30,20,0.35)` : '0 1px 3px rgba(40,30,20,0.18),inset 0 1px 0 #fff',
        transform: `scale(${hov ? 1.1 : 1})`, transition: 'transform 0.15s, border-color 0.15s, box-shadow 0.15s, background 0.15s, color 0.2s',
      }}>
      <RefreshCw size={11} strokeWidth={2.3} style={{
        display: 'block', transform: `rotate(${turns * 180 + (hov ? 30 : 0)}deg)`, transition: 'transform 0.38s cubic-bezier(0.34,1.4,0.5,1)',
      }} />
    </button>
  );
}

type SceneExArrowProps = {
  origin: Vec3; normal: THREE.Vector3; rail: [THREE.Vector3, THREE.Vector3] | null; /** +1 dışarı · −1 içeri */ sign: 1 | -1; base: number;
  color: string; litColor: string; lit: boolean; active: boolean; compact: boolean; phase: number; tip?: string | null; onPick: () => void; onHover: (h: boolean) => void;
  /** okun YANINDA duran tip düğmesi */ side?: React.ReactNode; children?: React.ReactNode;
  /** oka BASILDI (sol tuş): sürükleyerek taşıyan araçlar buradan başlar; tıklama yine `onPick`e gelir */ onGrab?: (e: ThreeEvent<PointerEvent>) => void;
  /** boşta salınmaz, yalnız vurguluyken canlı kare ister (seçili modülün okları hep sahnededir: boştayken GPU çalışmasın) */ calm?: boolean;
};
/** Kenar oku: yüzün hemen dışında durur, hareket yönüne DÖNEREK geçer (mod değişimi / değer işareti), boşta hafifçe nefes alır, vurguda iter.
 *  Kameraya arkası dönük yüzün oku soluklaşır. `compact`: büyük yüzde küçük nokta — üzerine gelince ok olur. */
export function SceneExArrow({ origin, normal, rail, sign, base, color, litColor, lit, active, compact, phase, tip, onPick, onHover, onGrab, calm, side, children }: SceneExArrowProps) {
  const root = useRef<THREE.Group>(null), spin = useRef<THREE.Group>(null), slide = useRef<THREE.Group>(null), dot = useRef<THREE.Group>(null);
  const bodyMat = useRef<THREE.MeshBasicMaterial>(null), rimMat = useRef<THREE.MeshBasicMaterial>(null);
  const knobMat = useRef<THREE.MeshBasicMaterial>(null), knobRimMat = useRef<THREE.MeshBasicMaterial>(null);
  const tag = useRef<HTMLDivElement>(null), sideTag = useRef<HTMLDivElement>(null), tagA = useRef(new THREE.Vector3()), tagB = useRef(new THREE.Vector3());
  const settled = useRef<THREE.Group | null>(null);
  useScreenLockedScale(root, base);
  useLiveFrames(!calm || lit);   // ok hafifçe salınır: her kare
  const target = useMemo(() => new THREE.Quaternion().setFromUnitVectors(EX_Y, normal.clone().multiplyScalar(sign)), [normal, sign]);
  const tmp = useRef(new THREE.Vector3());
  const showArrow = !compact || lit;
  useFrame(({ camera, clock, size }, dt) => {
    const g = spin.current, r = root.current;
    if (!r) return;
    placeOnRail(r.position, camera, origin, rail);
    if (g) {
      if (settled.current !== g) { g.quaternion.copy(target); settled.current = g; }   // yeni kurulan ok dönerek değil, yerinde gelir
      else if (g.quaternion.angleTo(target) > 1e-3) g.quaternion.slerp(target, 1 - Math.exp(-dt * 15));
    }
    const t = clock.elapsedTime;
    if (slide.current) slide.current.position.y = (lit ? exPush(t) * 0.17 - 0.04 : calm ? 0 : Math.sin(t * 1.7 + phase) * 0.028) * base;
    // Arkası dönük yüz: kamera yüzün arka yarı-uzayında.
    const back = tmp.current.copy(camera.position).sub(r.position).dot(normal) < 0 && !lit;
    // Büyük yüzün arkası dönük olanı çizilmez: ince panelde iki yüzün noktası üst üste biner.
    r.visible = !(compact && back);
    // Arkadaki ok SOLUK RENKLE çizilir (saydamlıkla değil: saydam katmanlar üst üste binip lekeleniyordu).
    const c = back ? tones.pale : tones.fill;
    bodyMat.current?.color.copy(c); knobMat.current?.color.copy(c);
    const ro = back ? 0.7 : 0.96;
    if (rimMat.current) rimMat.current.opacity = ro;
    if (knobRimMat.current) knobRimMat.current.opacity = ro;
    if (dot.current) { dot.current.quaternion.copy(camera.quaternion); dot.current.scale.setScalar(4.2 * worldPerPixel(camera, size.height, r.position) / (r.scale.x || 1)); }
    const el = tag.current, sd = sideTag.current;
    if (el || sd) {
      // Okun ekrandaki yönü; kameraya doğru bakan okta (izdüşümü birkaç piksel) etiket okun üstüne, düğme sağına alınır.
      const a = tagA.current.copy(r.position).project(camera), b = tagB.current.copy(r.position).addScaledVector(normal, base * r.scale.x).project(camera);
      let dx = (b.x - a.x) * size.width, dy = -(b.y - a.y) * size.height;
      const len = Math.hypot(dx, dy), head = len < 16;
      if (head) { dx = 0; dy = -1; } else { dx /= len; dy /= len; }
      if (el) {
        const k = Math.abs(dx) * el.offsetWidth / 2 + Math.abs(dy) * el.offsetHeight / 2 + (head ? 20 : 9);
        el.style.transform = `translate(${(dx * k).toFixed(1)}px, ${(dy * k).toFixed(1)}px)`;
      }
      if (sd) {
        // Okun YANI: ekranda oka dik, hep üst / sağ tarafta (ok dönse de düğme yer değiştirmez).
        let px = -dy, py = dx;
        if (py > 0.02 || (Math.abs(py) <= 0.02 && px < 0)) { px = -px; py = -py; }
        if (head) { px = 1; py = 0; }
        sd.style.transform = `translate(${(px * 18).toFixed(1)}px, ${(py * 18).toFixed(1)}px)`;
        sd.style.opacity = back ? '0.6' : '1';
      }
    }
  });
  const mid = (EX_GAP + 0.5) * base;
  const off = (k: number): Vec3 => [normal.x * k, normal.y * k, normal.z * k];
  const hover = (h: boolean) => { onHover(h); hoverCursor(h); };
  const fill = lit ? litColor : color;
  const tones = useMemo(() => ({ fill: new THREE.Color(fill), pale: new THREE.Color(color).lerp(new THREE.Color('#f1eee9'), 0.55) }), [fill, color]);
  const hitQ = useMemo(() => new THREE.Quaternion().setFromUnitVectors(EX_Y, normal), [normal]);
  return (
    <group ref={root} position={origin}>
      {/* Ayrı anahtarlar: ok ↔ nokta geçişinde aynı THREE.Group yeniden kullanılırsa noktanın ölçeği / yönü oka kalır. */}
      {showArrow ? (
        <group key="arrow" position={off(mid)}>
          <group ref={spin}>
            <group ref={slide} scale={base * (active ? 1.12 : 1)} dispose={null}>
              <mesh geometry={EX_ARROW.rim} renderOrder={RENDER_ORDER} raycast={noRaycast}>
                <meshBasicMaterial ref={rimMat} color={SCENE_EX.rim} transparent depthTest={false} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
              </mesh>
              <mesh geometry={EX_ARROW.knobRim} position={[0, -0.5, 0]} renderOrder={RENDER_ORDER} raycast={noRaycast}>
                <meshBasicMaterial ref={knobRimMat} color={SCENE_EX.rim} transparent depthTest={false} depthWrite={false} toneMapped={false} />
              </mesh>
              <mesh geometry={EX_ARROW.body} renderOrder={RENDER_ORDER + 1} raycast={noRaycast}>
                {/* transparent: kenar çizgisiyle aynı (saydam) sıralama listesinde, ondan SONRA çizilsin — opaklık hep 1 */}
                <meshBasicMaterial ref={bodyMat} color={fill} transparent depthTest={false} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
              </mesh>
              <mesh geometry={EX_ARROW.knob} position={[0, -0.5, 0]} renderOrder={RENDER_ORDER + 1} raycast={noRaycast}>
                <meshBasicMaterial ref={knobMat} color={fill} transparent depthTest={false} depthWrite={false} toneMapped={false} />
              </mesh>
            </group>
          </group>
        </group>
      ) : (
        <group key="dot" ref={dot} renderOrder={DOT_RENDER_ORDER} dispose={null}>
          <mesh geometry={DOT_UNIT} scale={1.45} renderOrder={DOT_RENDER_ORDER} raycast={noRaycast}><DotMat color={SCENE_EX.rim} opacity={0.95} /></mesh>
          <mesh geometry={DOT_UNIT} renderOrder={DOT_RENDER_ORDER + 1} raycast={noRaycast}><DotMat color={color} opacity={0.8} /></mesh>
        </group>
      )}
      {/* Vuruş alanı: yüzden ok ucuna kadar görünmez kapsül (ince sap zor hedef). */}
      <mesh name="sx-arrow" position={off((EX_GAP + 1) * base * 0.5)} quaternion={hitQ} raycast={frontHitRaycast}
        onClick={e => { e.stopPropagation(); onPick(); }} onPointerDown={e => { e.stopPropagation(); if (e.button === 0) onGrab?.(e); }}
        onPointerOver={e => { e.stopPropagation(); hover(true); }} onPointerOut={() => hover(false)}>
        <cylinderGeometry args={[base * 0.19, base * 0.19, (EX_GAP + 1.05) * base, 10]} />
        <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} />
      </mesh>
      {side && showArrow && (
        <Html position={off(mid)} center zIndexRange={[66, 56]} style={{ pointerEvents: 'none' }}><div ref={sideTag} style={{ pointerEvents: 'none' }}>{side}</div></Html>
      )}
      {/* Etiket / değer girişi: kutusuz. Çıpası okun ucu; `tag` her karede okun EKRANDAKİ yönünde kendi yarı boyu kadar itilir → oku örtmez. */}
      {(children || tip) && (
        <Html position={off((EX_GAP + 1.2) * base)} center zIndexRange={children ? [70, 60] : [60, 50]} style={{ pointerEvents: 'none' }}>
          <div ref={tag} style={{ pointerEvents: 'none', whiteSpace: 'nowrap' }}>
            {children ?? <span style={{ ...EX_TEXT, fontSize: 11.5 }}>{tip}</span>}
          </div>
        </Html>
      )}
    </group>
  );
}

/** Ref modunun noktası: yüzün ortasında, ekranda sabit boy; seçiliyken halkası atar. */
function SceneExDot({ position, normal, rail, thick, selected, onPick, onHover, side }: {
  position: Vec3; normal: THREE.Vector3; rail: [THREE.Vector3, THREE.Vector3] | null; thick: boolean; selected: boolean; onPick: () => void; onHover: (h: boolean) => void;
  /** noktanın yanında duran tip düğmesi */ side?: React.ReactNode;
}) {
  const g = useRef<THREE.Group>(null), halo = useRef<THREE.Mesh>(null), tmp = useRef(new THREE.Vector3()), sideTag = useRef<HTMLDivElement>(null);
  const [hov, setHov] = useState(false);
  const px = selected ? 13 : hov ? 13 : 10;
  useLiveFrames();   // hale nabzı
  useFrame(({ camera, size, clock }) => {
    const o = g.current;
    if (!o) return;
    placeOnRail(o.position, camera, position, rail);
    const back = tmp.current.copy(camera.position).sub(o.position).dot(normal) < 0;
    o.visible = selected || !(thick && back);
    if (sideTag.current) { sideTag.current.style.display = o.visible ? '' : 'none'; sideTag.current.style.opacity = back && !selected ? '0.6' : '1'; }
    o.quaternion.copy(camera.quaternion);
    o.scale.setScalar((px / 2) * worldPerPixel(camera, size.height, o.position));
    if (halo.current) { const p = (clock.elapsedTime % 1.3) / 1.3; halo.current.scale.setScalar(1.4 + p * 1.9); (halo.current.material as THREE.MeshBasicMaterial).opacity = 0.34 * (1 - p); }
  });
  const c = SCENE_EX.ref.main, filled = selected || hov;
  const hover = (h: boolean) => { setHov(h); onHover(h); hoverCursor(h); };
  return (
    <group ref={g} position={position} renderOrder={DOT_RENDER_ORDER}>
      {selected && <mesh ref={halo} geometry={DOT_UNIT} renderOrder={DOT_RENDER_ORDER} raycast={noRaycast}><DotMat color={c} opacity={0.3} /></mesh>}
      <mesh geometry={DOT_UNIT} scale={1.32} renderOrder={DOT_RENDER_ORDER + 1} raycast={noRaycast}><DotMat color={filled ? c : DOT_IVORY} /></mesh>
      <mesh geometry={DOT_UNIT} renderOrder={DOT_RENDER_ORDER + 2} raycast={noRaycast}><DotMat color={filled ? DOT_IVORY : c} /></mesh>
      <mesh geometry={DOT_UNIT} scale={0.52} renderOrder={DOT_RENDER_ORDER + 3} raycast={noRaycast}><DotMat color={c} /></mesh>
      <mesh name="sx-dot" geometry={DOT_UNIT} scale={2.5} raycast={frontHitRaycast} onClick={e => { e.stopPropagation(); onPick(); }} onPointerDown={stopEvent}
        onPointerOver={e => { e.stopPropagation(); hover(true); }} onPointerOut={() => hover(false)}>
        <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} />
      </mesh>
      {side && (
        <Html center zIndexRange={[66, 56]} style={{ pointerEvents: 'none' }}>
          <div ref={sideTag} style={{ pointerEvents: 'none', transform: 'translate(14px, -14px)' }}>{side}</div>
        </Html>
      )}
    </group>
  );
}

/** Kenarın gideceği yer (panel-yerel çizilir): taranan hacim + hedef çizgisi + kenardan hedefe AKAN hayalet çizgiler.
 *  `demo`: değer yokken yalnız yön gösterimi (dolgu ve hedef yok). `measure`: Fixed ölçüsünün çizgisi — karşı kenardan (kalın çentik) hedefe; değer okun ucundaki girişte. */
function SceneExPreview({ matrix, face, amount, demo, color, measure, plane }: {
  matrix: THREE.Matrix4; face: SceneFace; amount: number; demo: boolean; color: string; measure?: { from: number } | null;
  /** Dimensions edit: köşeler komşu yüzlerin düzleminde kayar (`face.shifts`) → taranan hacim ve hedef çizgisi GERÇEK sonucu gösterir. */ plane?: boolean;
}) {
  const d = useMemo(() => face.n.clone().multiplyScalar(amount), [face, amount]);
  const shifts = plane ? face.shifts ?? null : null;
  // Noktanın tam değerdeki yer değiştirmesi: düzlem kaydırmada köşeye özel, yoksa yüz normali boyunca.
  const dispOf = useMemo(() => (p: ArrayLike<number>) => {
    const sft = shifts?.get(ptKey({ x: p[0], y: p[1], z: p[2] }));
    return sft ? [sft.x * amount, sft.y * amount, sft.z * amount] : [d.x, d.y, d.z];
  }, [shifts, amount, d]);
  const sweep = useMemo(() => {
    const pos: number[] = [];
    for (let i = 0; i + 1 < face.edges.length; i += 2) {
      const a = face.edges[i], b = face.edges[i + 1], da = dispOf(a), db = dispOf(b);
      pos.push(a[0], a[1], a[2], b[0], b[1], b[2], b[0] + db[0], b[1] + db[1], b[2] + db[2], a[0], a[1], a[2], b[0] + db[0], b[1] + db[1], b[2] + db[2], a[0] + da[0], a[1] + da[1], a[2] + da[2]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }, [face, dispOf]);
  useEffect(() => () => sweep.dispose(), [sweep]);
  // Düzlem kaydırma: hedef yüz ve çizgisi yeni biçimiyle (köşeler ayrı ayrı kayar); akan çizgiler her karede köşe köşe ilerler.
  const warp = useMemo(() => {
    if (!shifts) return null;
    const base = new Float32Array(face.edges.length * 3), disp = new Float32Array(face.edges.length * 3);
    face.edges.forEach((p, i) => { const q = dispOf(p); base.set(p, i * 3); disp.set(q, i * 3); });
    const target: Vec3[] = face.edges.map((p, i) => [p[0] + disp[i * 3], p[1] + disp[i * 3 + 1], p[2] + disp[i * 3 + 2]]);
    const fill = face.fill.clone(), pos = fill.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) { const q = dispOf([pos.getX(i), pos.getY(i), pos.getZ(i)]); pos.setXYZ(i, pos.getX(i) + q[0], pos.getY(i) + q[1], pos.getZ(i) + q[2]); }
    return { base, disp, target, fill, tmp: new Float32Array(base.length) };
  }, [shifts, face, dispOf]);
  useEffect(() => () => warp?.fill.dispose(), [warp]);
  const echoes = useRef<Array<THREE.Group | null>>([]);
  const N = 3;
  useLiveFrames();   // yankılar akar
  useFrame(({ clock }) => {
    for (let i = 0; i < N; i++) {
      const g = echoes.current[i];
      if (!g) continue;
      const p = (clock.elapsedTime / 1.5 + i / N) % 1, e = p * p * (3 - 2 * p);
      const line: any = g.children[0];
      if (warp) {
        for (let k = 0; k < warp.tmp.length; k++) warp.tmp[k] = warp.base[k] + warp.disp[k] * e;
        g.position.set(0, 0, 0);
        line?.geometry?.setPositions?.(warp.tmp);
      } else g.position.set(d.x * e, d.y * e, d.z * e);
      if (line?.material) line.material.opacity = Math.sin(Math.PI * p) * (demo ? 0.85 : 0.95);
    }
  });
  const css = new THREE.Color(color).getHex();
  // Fixed ölçü çizgisi: yüzün ortasından geçer; çentikler yüz düzleminde, harekete dik.
  const dim = useMemo(() => {
    if (!measure) return null;
    const p0 = face.anchor.clone().addScaledVector(face.n, -measure.from), p1 = face.anchor.clone().add(d);
    const ax = Math.abs(face.n.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const t = new THREE.Vector3().crossVectors(face.n, ax).normalize();
    const len = THREE.MathUtils.clamp(p0.distanceTo(p1) * 0.05, 5, 16);
    const seg = (p: THREE.Vector3, k: number): Vec3[] => [vec3Of(p.clone().addScaledVector(t, -len * k)), vec3Of(p.clone().addScaledVector(t, len * k))];
    return { main: [vec3Of(p0), vec3Of(p1)] as Vec3[], fixedTick: seg(p0, 1.5), endTick: seg(p1, 1) };
  }, [measure, face, d]);
  return (
    <group matrix={matrix} matrixAutoUpdate={false}>
      {demo && <mesh geometry={sweep} renderOrder={14} raycast={noRaycast}><OverlayMat color={css} opacity={0.1} /></mesh>}
      {!demo && (
        <>
          <mesh geometry={sweep} renderOrder={14} raycast={noRaycast}><OverlayMat color={css} opacity={0.2} /></mesh>
          {warp ? (
            <>
              <mesh geometry={warp.fill} renderOrder={14} raycast={noRaycast} dispose={null}><OverlayMat color={css} opacity={0.3} /></mesh>
              <EdgeLines points={warp.target} color={color} width={2.4} order={16} />
            </>
          ) : (
            <>
              <mesh geometry={face.fill} position={d} renderOrder={14} raycast={noRaycast} dispose={null}><OverlayMat color={css} opacity={0.3} /></mesh>
              <group position={d}><EdgeLines points={face.edges} color={color} width={2.4} order={16} /></group>
            </>
          )}
        </>
      )}
      {Array.from({ length: N }, (_, i) => (
        <group key={i} ref={el => { echoes.current[i] = el; }}>
          <Line points={face.edges} segments color={color} lineWidth={demo ? 1.6 : 1.9} transparent opacity={0} depthTest={false} depthWrite={false} renderOrder={15} raycast={noRaycast} />
        </group>
      ))}
      {dim && (
        <>
          <EdgeLines points={dim.main} color={SCENE_EX.ink} width={1.1} order={17} />
          <EdgeLines points={dim.fixedTick} color={SCENE_EX.ink} width={3.2} order={17} />
          <EdgeLines points={dim.endTick} color={SCENE_EX.ink} width={1.6} order={17} />
        </>
      )}
    </group>
  );
}
const vec3Of = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

/** Girilen metnin anlamı: Fixed'de değer = karşı kenardan ölçü (hareket = değer − şimdiki ölçü), Dyn'de değer = hareket. */
function exEntry(mode: 'fixed' | 'dyn', span: number, text: string) {
  const p = parseFloat(text.replace(',', '.'));
  const value = Number.isFinite(p) ? p : null;
  const amount = value === null ? null : mode === 'fixed' ? value - span : value;
  const moving = amount !== null && Math.abs(amount) > 0.01;
  return { value, amount, moving, valid: value !== null && (mode === 'fixed' ? value > 0 : moving && value > -span + 0.5) };
}
/** Sahnedeki değer girişi: KUTUSUZ — yalnız rakam, renkli ince alt çizgi ve birim. Enter uygular, Esc bırakır.
 *  Metin durumu BURADA (Html'in kendi DOM kökünde) tutulur: sahne kökündeki durumla denetlenen giriş, tuş aralarında eski değere dönüp
 *  imleci kaydırıyordu. Üst bileşene yalnız önizleme için haber verilir. */
export function SceneNumInput({ initial, placeholder, unit, color, title, parse, onText, onApply, onCancel }: {
  initial: string; placeholder: string; unit: string; color: string; title: string; parse: (t: string) => { value: number | null; valid: boolean };
  onText: (t: string) => void; onApply: (v: number) => void; onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const { value, valid } = parse(text);
  const line = valid || !text ? color : '#dc2626';
  return (
    <div style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'baseline', gap: 3 }} onPointerDown={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()}>
      <input autoFocus type="text" inputMode="decimal" value={text} placeholder={placeholder} spellCheck={false} title={title}
        onFocus={e => e.currentTarget.select()} onChange={e => { setText(e.target.value); onText(e.target.value); }}
        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && valid && value !== null) onApply(value); if (e.key === 'Escape') onCancel(); }}
        style={{
          ...EX_TEXT, userSelect: 'auto', width: `${Math.max(3, text.length + 0.6)}ch`, boxSizing: 'content-box', padding: '0 1px 1px', margin: 0, fontSize: 14,
          lineHeight: 1.2, textAlign: 'center', background: 'transparent', border: 'none', borderBottom: `1.5px solid ${line}`, borderRadius: 0, outline: 'none',
          caretColor: color,
        }} />
      <span style={{ ...EX_TEXT, fontSize: 10, fontWeight: 600, color: '#6b645c' }}>{unit}</span>
    </div>
  );
}
/** Extrude okunun girişi: Fixed'de şimdiki ölçüyle dolu gelir. */
function SceneExInput({ mode, span, color, onText, onApply, onCancel }: {
  mode: 'fixed' | 'dyn'; span: number; color: string; onText: (t: string) => void; onApply: (v: number) => void; onCancel: () => void;
}) {
  return <SceneNumInput initial={mode === 'fixed' ? fmtEx(span) : ''} placeholder={mode === 'fixed' ? fmtEx(span) : '0'} unit="mm" color={color}
    title={mode === 'fixed' ? 'Size (mm) — Enter applies, Esc cancels' : 'Move from where it is now (mm): + out, − in — Enter applies, Esc cancels'}
    parse={t => exEntry(mode, span, t)} onText={onText} onApply={onApply} onCancel={onCancel} />;
}

/** Sahne extrude aracının HEDEFİ: panelin kenarları, raf / dikme hacminin yüzleri ya da baza setinin yüzleri. Oklar, okun yanındaki tip düğmesi,
 *  kutusuz giriş, önizleme ve durum çubuğu ortaktır (`SceneExtrudeTool`); hedef yalnız yüzleri ve adımın nasıl yazılacağını verir. */
type SceneExTarget = {
  /** tip hafızası (`_exTypes`) anahtarı */ id: string;
  /** durum çubuğunda araç adı · yüzün adı */ label: string; noun: 'edge' | 'face';
  /** Dimensions edit: önizleme düzlem kaydırmayı gösterir (köşeler komşu yüzlerde kayar) */ plane?: boolean;
  faces: SceneFace[]; matrix: THREE.Matrix4; /** okların dünya ölçeği */ base: number;
  /** izinli tipler (baza setinde Ref yok); ilki varsayılan */ modes: SceneExMode[];
  /** depoda seçili yüz (yüz extrude modu bu hedefteyse) */ activeGi: number | null;
  select: (f: SceneFace, type: SceneExMode) => void; /** seçili yüzü bırakır (araç açık kalır) */ deselect: () => void;
  apply: (f: SceneFace, mode: 'fixed' | 'dyn', v: number) => Promise<unknown>;
  fixedText: (span: string) => string; dynText: string; refText: string;
};
const SX_NOUN = { edge: 'Edge', face: 'Face' } as const;

let _sceneExBusy = false;
function SceneExtrudeTool({ t }: { t: SceneExTarget }) {
  const S = useStoreFields('faceExtrudeRefCandidate', 'refPickNote');
  const rp = useRefPick();
  const { faces, matrix, base } = t;
  const world = useMemo(() => faces.map(f => ({
    origin: worldOf(f.anchor, matrix), normal: f.n.clone().transformDirection(matrix),
    rail: f.rail ? [f.rail[0].clone().applyMatrix4(matrix), f.rail[1].clone().applyMatrix4(matrix)] as [THREE.Vector3, THREE.Vector3] : null,
  })), [faces, matrix]);
  // HER OKUN KENDİ TİPİ (varsayılan: hedefin ilk tipi): okun yanındaki düğme yalnız o oku çevirir.
  const [types, setTypes] = useState<Record<string, SceneExMode>>(() => _exTypes.get(t.id) ?? {});
  const typeOf = (f: SceneFace): SceneExMode => { const x = types[f.key]; return x && t.modes.includes(x) ? x : t.modes[0]; };
  const nextType = (f: SceneFace) => nextOf(t.modes, typeOf(f));
  const [hover, setHover] = useState<number | null>(null);
  const [swHover, setSwHover] = useState<number | null>(null);
  const [entry, setEntry] = useState<{ key: string; text: string } | null>(null);
  const active = t.activeGi !== null ? faces.find(f => f.gi === t.activeGi) ?? null : null;
  const mode = active ? typeOf(active) : null;
  // Vurgu bırakma kısa gecikmeli: imleç oktan yanındaki düğmeye geçerken ok (ve büyük yüzde düğmenin kendisi) kaybolmasın.
  const hoverOff = useRef<number | undefined>(undefined);
  const hoverFace = (gi: number, h: boolean) => {
    window.clearTimeout(hoverOff.current);
    if (h) setHover(gi);
    else hoverOff.current = window.setTimeout(() => setHover(cur => (cur === gi ? null : cur)), 160);
  };
  useEffect(() => () => window.clearTimeout(hoverOff.current), []);
  // Yüzler değişti (uygulama / başka yerden rebuild): yüz indeksleri eskidir → vurgu ve seçili yüz düşer.
  const facesRef = useRef(faces), activeRef = useRef(t.activeGi), deselectRef = useRef(t.deselect);
  activeRef.current = t.activeGi; deselectRef.current = t.deselect;
  useEffect(() => {
    window.clearTimeout(hoverOff.current);
    setHover(null);
    if (facesRef.current === faces) return;
    facesRef.current = faces;
    if (activeRef.current !== null && !_sceneExBusy) deselectRef.current();
  }, [faces]);
  /** Okun tipini sıradakine çevirir; seçili yüzün oku ise yüz korunur, giriş yeni tipte yeniden açılır. */
  const cycleType = (f: SceneFace) => {
    const next = nextType(f);
    const all = { ...types, [f.key]: next };
    _exTypes.set(t.id, all);
    setTypes(all);
    if (f === active) t.select(f, next);
  };
  // Yüz ya da tip değişince giriş yenilenir: Fixed'de ŞİMDİKİ ölçü yazılı ve seçili gelir, Dyn boş başlar (şimdiki yerden fark).
  const entryKey = active ? `${active.gi}|${mode}|${active.span}` : '';
  const draft = entry && entry.key === entryKey ? entry.text : active && mode === 'fixed' ? fmtEx(active.span) : '';
  const setDraft = (text: string) => setEntry({ key: entryKey, text });

  const cur = active && mode && mode !== 'ref' ? exEntry(mode, active.span, draft) : null;
  const amount = cur?.amount ?? null, moving = !!cur?.moving;
  const amountOf = (f: SceneFace): number | null => (f === active ? amount : null);
  const signOf = (f: SceneFace): 1 | -1 => { const a = amountOf(f); return a !== null && Math.abs(a) > 0.01 ? (a > 0 ? 1 : -1) : typeOf(f) === 'fixed' ? -1 : 1; };
  const demoOf = (f: SceneFace) => (typeOf(f) === 'fixed' ? -Math.min(Math.max(f.span * 0.3, 6), base * 1.1, Math.max(f.span - 1, 1)) : base * 0.9);

  const apply = async (v: number) => {
    if (!active || !mode || mode === 'ref' || _sceneExBusy) return;
    _sceneExBusy = true;
    try { await t.apply(active, mode, v); }
    catch (e) { console.error('[YAGO][SAHNE-EXTRUDE] uygulanamadı:', e); }
    finally { _sceneExBusy = false; }
    t.deselect();
  };

  // Ref: seçili yüzün referans yüze kadar gideceği yol (yüz normali boyunca); çok dik referansta yol yok.
  const refAmount = useMemo(() => {
    const cand = S.faceExtrudeRefCandidate;
    if (mode !== 'ref' || !active || !cand || cand.faceGroupIndex < 0) return null;
    const i = faces.indexOf(active), nW = world[i].normal, N = new THREE.Vector3(...cand.normalWorld), par = nW.dot(N);
    if (cand.curved) {
      // Eğri referans: yol, yüzün çıpasından yüz normali boyunca yüzeye (motorla aynı ölçüm; uç yüzeyin şeklini alır).
      const m = matchReferenceFace(shapeById(cand.panelId), cand.faceGroupIndex, cand.normalWorld, cand.pointWorld, true);
      return m ? lineToTriangles(groupTriangles(m.faces, m.group, m.matrix), new THREE.Vector3(...world[i].origin), nW) : null;
    }
    if (Math.abs(par) < 0.5) return null;
    return new THREE.Vector3(...cand.pointWorld).sub(new THREE.Vector3(...world[i].origin)).dot(N) / par;
  }, [mode, active, S.faceExtrudeRefCandidate, faces, world]);
  const hovered = hover !== null ? faces.find(f => f.gi === hover) ?? null : null;
  const previewFace = active ?? hovered;
  // Durum çubuğu: okun yanında yazı yok — tip, adımlar ve ne yapılacağı burada.
  const swFace = swHover !== null ? faces.find(f => f.gi === swHover) ?? null : null;
  const exType: SceneExMode | null = active && mode ? mode : hovered ? typeOf(hovered) : null;
  const noun = t.noun, Noun = SX_NOUN[noun];
  const refStage = active && mode === 'ref' && rp?.tool === 'extrude' ? rp.stage : null;
  const isolated = refStage === 'isolated';
  const exStep = !active || !mode ? 0 : mode !== 'ref' ? 1 : refStage === 'picked' ? 3 : isolated ? 2 : 1;
  const more = refRingCount() > 1;
  useStatusGuide({
    label: t.label, type: swFace ? typeOf(swFace) : exType,
    steps: exType === 'ref' ? [Noun, 'Reference panel', 'Its face', 'Confirm'] : [Noun, exType === 'fixed' ? 'Size' : exType === 'dyn' ? 'Distance' : 'Value'],
    step: exStep,
    text: !active || !mode ? `Click the arrow of the ${noun} to move${t.modes.length > 1 ? ' · the round button next to an arrow switches its type' : ''}`
      : mode === 'fixed' ? t.fixedText(fmtEx(active.span))
      : mode === 'dyn' ? t.dynText
      : refStage === 'picked' ? `Right-click — the ${noun} goes up to that face and follows it · click another panel to change it`
      : isolated ? 'Click the face to reach — the panel is shown alone, turn the view to see every face'
      : `Click the panel (or the body) the ${noun} should reach — it is then shown alone to pick its face`,
    note: swFace ? `Switch this arrow → ${SCENE_EX_LABEL[nextType(swFace)]}`
      : isolated ? S.refPickNote
      : !active && hovered ? (typeOf(hovered) === 'fixed' ? `Fixed — ${t.fixedText(fmtEx(hovered.span))}` : typeOf(hovered) === 'dyn' ? `Dyn — ${t.dynText}` : `Ref — ${t.refText}`)
      : null,
    keys: !active || !mode ? [gk('Esc', 'close')]
      : mode !== 'ref' ? [gk('Enter', 'apply'), gk('Esc', 'back')]
      : refStage === 'picked' ? [gk('Right-click', 'confirm'), gk('Esc', 'back')]
      : isolated ? [...(more ? [gk('Tab', 'panel behind')] : []), gk('Esc', 'back')] : [gk('Esc', 'back')],
  });
  const pType = previewFace ? typeOf(previewFace) : 'fixed', PC = SCENE_EX[pType];
  const previewAmount = !previewFace ? null
    : pType === 'ref' ? (previewFace === active ? refAmount : null)
    : previewFace === active && moving ? Math.max(amount!, -active!.span + 0.5) : null;
  // Referans paneli yalnız bırakılmışken (yüzü seçiliyor) aracın kendi işaretleri çizilmez.
  if (isolated) return null;
  return (
    <group>
      {faces.map((f, i) => {
        const ty = typeOf(f), C = SCENE_EX[ty], isActive = f === active, lit = isActive || hover === f.gi;
        const typeBtn = t.modes.length > 1 ? <SceneExTypeBtn type={ty} onCycle={() => cycleType(f)}
          onHover={h => { hoverFace(f.gi, h); setSwHover(c => (h ? f.gi : c === f.gi ? null : c)); }} /> : undefined;
        if (ty === 'ref') {
          return (
            <SceneExDot key={f.key} position={world[i].origin} normal={world[i].normal} rail={world[i].rail} thick={f.thick} selected={isActive}
              onPick={() => t.select(f, ty)} onHover={h => hoverFace(f.gi, h)} side={typeBtn} />
          );
        }
        return (
          <SceneExArrow key={f.key} origin={world[i].origin} normal={world[i].normal} rail={world[i].rail} sign={signOf(f)} base={base} color={C.main} litColor={C.lit}
            lit={lit} active={isActive} compact={f.thick} phase={i * 1.3} tip={lit && !isActive ? (ty === 'fixed' ? `${fmtEx(f.span)} mm` : '± mm') : null}
            onPick={() => t.select(f, ty)} onHover={h => hoverFace(f.gi, h)} side={typeBtn}>
            {isActive ? <SceneExInput key={entryKey} mode={ty} span={f.span} color={C.main} onText={setDraft} onApply={v => { void apply(v); }} onCancel={t.deselect} /> : null}
          </SceneExArrow>
        );
      })}
      {/* Üzerine gelinen yüz (seçili değilken): açık vurgu + yön gösterimi. */}
      {hovered && hovered !== active && (
        <group matrix={matrix} matrixAutoUpdate={false}>
          <mesh geometry={hovered.fill} renderOrder={11} raycast={noRaycast} dispose={null}><OverlayMat color={new THREE.Color(PC.lit).getHex()} opacity={0.34} /></mesh>
          <EdgeLines points={hovered.edges} color={PC.main} width={1.8} order={13} />
        </group>
      )}
      {previewFace && pType !== 'ref' && previewAmount === null && (
        <SceneExPreview matrix={matrix} face={previewFace} amount={demoOf(previewFace)} demo color={PC.lit} plane={t.plane} />
      )}
      {previewFace && previewAmount !== null && Math.abs(previewAmount) > 0.01 && (
        <SceneExPreview matrix={matrix} face={previewFace} amount={previewAmount} demo={false} plane={t.plane}
          color={pType === 'ref' ? SCENE_EX.ref.lit : previewAmount < 0 ? SCENE_EX.shrink : SCENE_EX.grow}
          measure={pType === 'fixed' && previewFace === active ? { from: active!.span } : null} />
      )}
    </group>
  );
}
const useFaceDisposal = (faces: SceneFace[]) => useEffect(() => () => { for (const f of faces) f.fill.dispose(); }, [faces]);
const sceneExBase = (maxDim: number) => THREE.MathUtils.clamp(maxDim * 0.12, 34, 96);

/** PANEL: kenar okları. Adım motoru aynı (executeFaceExtrude / ref onayı). */
export function PanelSceneExtrude({ panel }: { panel: Shape }) {
  const S = useStoreFields('faceExtrudeMode', 'faceExtrudeTargetPanelId', 'faceExtrudeSelectedFace', 'sceneExtrudePlane');
  const plane = S.sceneExtrudePlane;   // Dimensions edit: aynı oklar; adım düzlem kaydırma, Fixed ölçüsü yüz normali boyunca
  const all = useMemo(() => sceneFacesOf(panel), [panel.geometry, panel.ungroovedGeometry]);   // eslint-disable-line react-hooks/exhaustive-deps
  useFaceDisposal(all);
  const faces = useMemo(() => (plane ? all.map(f => ({ ...f, span: f.spanN ?? f.span })) : all), [all, plane]);
  const matrix = useMemo(() => getShapeMatrix(panel), [panel.position, panel.rotation, panel.scale]);   // eslint-disable-line react-hooks/exhaustive-deps
  const base = useMemo(() => { const sz = localBboxOf(panel.geometry)?.getSize(new THREE.Vector3()); return sceneExBase(sz ? Math.max(sz.x, sz.y, sz.z) : 400); }, [panel.geometry]);
  return <SceneExtrudeTool t={{
    id: plane ? `${panel.id}:dims` : panel.id, label: plane ? 'Dimensions edit' : 'Extrude', noun: 'edge', plane, faces, matrix, base, modes: SCENE_EX_ORDER,
    activeGi: S.faceExtrudeMode && S.faceExtrudeTargetPanelId === panel.id ? S.faceExtrudeSelectedFace : null,
    select: (f, type) => pickSceneFace(panel, f, type), deselect: stopSceneExtrude,
    apply: async (f, mode, v) => {
      const st = useAppStore.getState(), fresh = shapeById(panel.id, st.shapes);
      if (fresh) await executeFaceExtrude({ panelShape: fresh, faceGroupIndex: f.gi, value: v, isFixed: mode === 'fixed', updateShape: st.updateShape,
        clickPoint: st.faceExtrudeClickPoint ?? undefined, plane });
    },
    ...(plane ? {
      fixedText: (span: string) => `Type the size across the panel up to this edge (now ${span} mm) — the neighbouring edges stretch to it`,
      dynText: 'Type how far the edge plane moves: + out, − in — the neighbouring edges stretch or shorten to it',
      refText: 'the edge plane goes up to a face you pick and follows it — the neighbouring edges stretch to it',
    } : {
      fixedText: (span: string) => `Type the size from the opposite edge (now ${span} mm)`, dynText: 'Type how far the edge moves: + out, − in',
      refText: 'the edge goes up to a face you pick, and follows it',
    }),
  }} />;
}

/** Kutu hedefinin (hacim / baza seti) yüz seçimi: depodaki yüz + normal + çıpa (motor adımı bunlarla yazar). */
function selectBoxFace(f: SceneFace, type: SceneExMode) {
  const st = useAppStore.getState();
  if (st.faceExtrudeValueMode !== type) st.setFaceExtrudeValueMode(type);
  st.setFaceExtrudeRefCandidate(null);
  st.setFaceExtrudeSelectedFace(f.gi);
  st.setFaceExtrudeCavityFaceNormal([f.n.x, f.n.y, f.n.z]);
  st.setFaceExtrudeClickPoint(f.sample);
}
function deselectBoxFace() {
  const st = useAppStore.getState();
  st.setFaceExtrudeSelectedFace(null); st.setFaceExtrudeCavityFaceNormal(null); st.setFaceExtrudeRefCandidate(null);
}
function useBoxFaces(boxes: Array<{ min: Vec3; max: Vec3 }>, spanOf: (n: THREE.Vector3, anchor: THREE.Vector3) => number) {
  const key = boxesKey(boxes);
  const geo = useMemo(() => boxSurfaceGeometry(boxes), [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  useAutoDispose(geo);
  useDisposable(geo);
  const faces = useMemo(() => (geo ? boxSceneFaces(geo, spanOf) : []), [geo]);   // eslint-disable-line react-hooks/exhaustive-deps
  useFaceDisposal(faces);
  const base = useMemo(() => {
    const bb = new THREE.Box3();
    for (const b of boxes) { bb.expandByPoint(new THREE.Vector3(...b.min)); bb.expandByPoint(new THREE.Vector3(...b.max)); }
    const sz = bb.getSize(new THREE.Vector3());
    return sceneExBase(Math.max(sz.x, sz.y, sz.z, 0) || 400);
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  return { faces, base };
}

/** RAF / DİKME HACMİ (Volume): hacmin her yüzünde ok. Fixed = yüzün arkasındaki derinlik · Dyn = yüz şimdiki yerinden · Ref = panel yüzüne kadar. */
function VolumeSceneExtrude({ group, parent }: { group: PanelGroup; parent: Shape }) {
  const S = useStoreFields('faceExtrudeSelectedFace', 'faceExtrudeCavityFaceNormal');
  const boxes = useMemo(() => (group.region && group.region.length ? group.region : group.cavity ? [group.cavity] : []), [group.region, group.cavity]);
  const { faces, base } = useBoxFaces(boxes, (n, a) => boxColumnDepth(boxes, a, n));
  const matrix = useMemo(() => getShapeMatrix(parent), [parent.position, parent.rotation, parent.scale]);   // eslint-disable-line react-hooks/exhaustive-deps
  return <SceneExtrudeTool t={{
    id: group.id, label: 'Volume', noun: 'face', faces, matrix, base, modes: SCENE_EX_ORDER,
    activeGi: S.faceExtrudeCavityFaceNormal ? S.faceExtrudeSelectedFace : null, select: selectBoxFace, deselect: deselectBoxFace,
    apply: (f, mode, v) => executeCavityExtrudeAt(group.id, [f.n.x, f.n.y, f.n.z], v, mode, f.sample),
    fixedText: span => `Type the depth of the volume behind this face (now ${span} mm) — the shelves follow`,
    dynText: 'Type how far the face moves from where it is now: − in, + out (never beyond the free volume)',
    refText: 'the face goes up to a panel face you pick, and follows it',
  }} />;
}

/** BAZA SETİ (Volume): setin her yüzünde ok — yalnız Fixed / Dyn. Fixed = setin o eksendeki ölçüsü · Dyn = yüz değer kadar dışarı (− içeri). */
function PlinthSceneExtrude({ set, parent, shapes }: { set: PlinthSet; parent: Shape; shapes: Shape[] }) {
  const S = useStoreFields('faceExtrudeSelectedFace', 'faceExtrudeCavityFaceNormal');
  const boxes = useMemo(() => plinthBoxesOf(set, shapes), [set, shapes]);
  const { faces, base } = useBoxFaces(boxes, n => {
    const a = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)].indexOf(Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)));
    return Math.max(...boxes.map(b => b.max[a])) - Math.min(...boxes.map(b => b.min[a]));
  });
  const matrix = useMemo(() => getShapeMatrix(parent), [parent.position, parent.rotation, parent.scale]);   // eslint-disable-line react-hooks/exhaustive-deps
  return <SceneExtrudeTool t={{
    id: set.id, label: 'Plinth set', noun: 'face', faces, matrix, base, modes: ['dyn', 'fixed'],
    activeGi: S.faceExtrudeCavityFaceNormal ? S.faceExtrudeSelectedFace : null, select: selectBoxFace, deselect: deselectBoxFace,
    apply: async (f, mode, v) => { applyPlinthFace(set.id, [f.n.x, f.n.y, f.n.z], v, mode); },
    fixedText: span => `Type the size of the set along this direction (now ${span} mm)`, dynText: 'Type how far the face moves: + out, − in',
    refText: '',
  }} />;
}

/* ─────────────────────────── SAHNE TAŞIMA + DÖNDÜRME ───────────────────────────
   Extrude ile aynı düzen: araç Assembly'deki Move / Rotate düğmesiyle açılır; tip sahnedeki döngü düğmesiyle çevrilir, değer okun / halkanın
   ucundaki kutusuz girişe yazılır, panelin gideceği yer akan hayalet çizgilerle görünür, açıklama durum çubuğundadır.
   TAŞIMA  — Dyn / Fixed: altı ok (panelin o anki dönüş çerçevesinde, motorla aynı eksenler); ok → mesafe. Ref: köşe noktaları (kaynak → hedef panel →
             hedef köşe → sağ tık). Dyn ve Fixed aynı kadar taşır; fark gövde boyutlanınca: Dyn oranla ölçeklenir, Fixed mm olarak sabit kalır.
   DÖNDÜRME — Dyn: eksen noktası → halka (X / Y / Z) → açı. Ref: eksen noktası → nişan noktası → halka → referans yüz → sağ tık. */

export const numOf = (t: string): number | null => { const p = parseFloat(t.replace(',', '.')); return Number.isFinite(p) ? p : null; };
/** Sahne değer girişi: sıfırdan farklı sayı geçerli. */
export const parseNonZero = (t: string) => { const v = numOf(t); return { value: v, valid: v !== null && Math.abs(v) > 0.001 }; };
/** Taşıma / döndürme gizmosunun ortak çerçevesi: dünya matrisi · birikmiş dönüş · kenar çizgileri. */
function usePanelFrame(panel: Shape, vfs: VirtualFace[]) {
  const matrix = useMemo(() => getShapeMatrix(panel), [panel.position, panel.rotation, panel.scale]);   // eslint-disable-line react-hooks/exhaustive-deps
  const frame = useMemo(() => panelStepRotation(panel, vfs), [panel.parameters?.transformSteps, vfs]);   // eslint-disable-line react-hooks/exhaustive-deps
  const edges = useMemo(() => safeEdgePoints(panel.geometry, EDGE_ANGLE_THRESHOLD) ?? [], [panel.geometry]);
  return { matrix, frame, edges };
}
const nextOf = <T,>(order: T[], cur: T): T => order[(order.indexOf(cur) + 1) % order.length];

/** Panelin TAMAMININ gideceği yer: hedefte net çizgi + şimdiki yerden hedefe akan hayalet çizgiler. `pose(e, o)`: 0..1 ilerlemede panelin duruşunu
 *  (panel-yerel) `o`ya yazar. `demo`: değer yokken yalnız yön gösterimi (hedef çizgisi yok). */
export function ScenePanelGhost({ matrix, edges, color, demo, pose }: {
  matrix: THREE.Matrix4; edges: Vec3[]; color: string; demo: boolean; pose: (e: number, o: THREE.Object3D) => void;
}) {
  const echoes = useRef<Array<THREE.Group | null>>([]), target = useRef<THREE.Group>(null);
  const N = 3;
  useLiveFrames();   // yankılar akar
  useFrame(({ clock }) => {
    if (target.current) pose(1, target.current);
    for (let i = 0; i < N; i++) {
      const g = echoes.current[i];
      if (!g) continue;
      const p = (clock.elapsedTime / 1.6 + i / N) % 1;
      pose(p * p * (3 - 2 * p), g);
      const line: any = g.children[0];
      if (line?.material) line.material.opacity = Math.sin(Math.PI * p) * (demo ? 0.7 : 0.9);
    }
  });
  if (edges.length < 2) return null;
  return (
    <group matrix={matrix} matrixAutoUpdate={false}>
      {!demo && <group ref={target}><EdgeLines points={edges} color={color} width={2.2} order={16} /></group>}
      {Array.from({ length: N }, (_, i) => (
        <group key={i} ref={el => { echoes.current[i] = el; }}>
          <Line points={edges} segments color={color} lineWidth={demo ? 1.3 : 1.6} transparent opacity={0} depthTest={false} depthWrite={false} renderOrder={15} raycast={noRaycast} />
        </group>
      ))}
    </group>
  );
}

/** Aracın tip düğmesi (panelin ortasında): extrude'daki döngü düğmesinin aynısı, bütün gizmonun tipini çevirir. */
function SceneTypeSwitch({ position, shift, type, onCycle, onHover }: {
  position: Vec3; shift?: string; type: SceneExMode; onCycle: () => void; onHover: (h: boolean) => void;
}) {
  return (
    <Html position={position} center zIndexRange={[66, 56]} style={{ pointerEvents: 'none' }}>
      <div style={{ pointerEvents: 'none', transform: shift }}><SceneExTypeBtn type={type} onCycle={onCycle} onHover={onHover} /></div>
    </Html>
  );
}

const MOVE_DIRS: AxisDir[] = ['x+', 'x-', 'y+', 'y-', 'z+', 'z-'];
const MOVE_TYPES: SceneExMode[] = ['dyn', 'fixed', 'ref'];
let _sceneMoveBusy = false;
export function PanelMoveGizmo({ panelShape }: { panelShape: Shape }) {
  const s = useStoreFields('panelMoveAxis', 'setPanelMoveAxis', 'panelMoveValueMode', 'setPanelMoveValueMode', 'panelMoveRefSourceVertex',
    'setPanelMoveRefSourceVertex', 'panelMoveRefTargetPanelId', 'setPanelMoveRefTargetPanelId', 'panelMoveRefTargetVertex', 'setPanelMoveRefTargetVertex',
    'shapes', 'virtualFaces');
  const { panelMoveRefSourceVertex: srcVertex, panelMoveRefTargetPanelId: targetId, panelMoveRefTargetVertex: tgtVertex, shapes } = s;
  const type = s.panelMoveValueMode as SceneExMode, isRef = type === 'ref', C = SCENE_EX[type];
  const panel = useMemo(() => shapeById(panelShape.id, shapes) || panelShape, [shapes, panelShape.id, panelShape]);
  const { matrix, frame, edges } = usePanelFrame(panel, s.virtualFaces);
  // Oklar: panelin dönüş çerçevesindeki ±X / ±Y / ±Z; her ok panelin o yöndeki en dış noktasından çıkar.
  const layout = useMemo(() => {
    const pos = panel.geometry?.getAttribute('position') as THREE.BufferAttribute | undefined;
    const bb = localBboxOf(panel.geometry);
    if (!pos || !bb) return null;
    const c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3()), v = new THREE.Vector3();
    const arrows = MOVE_DIRS.map(axis => {
      const dir = axisDirToVec(axis).applyQuaternion(frame).normalize();
      let ext = 0;
      for (let i = 0; i < pos.count; i++) { const d = v.fromBufferAttribute(pos, i).sub(c).dot(dir); if (d > ext) ext = d; }
      return { axis, dir, origin: worldOf(c.clone().addScaledVector(dir, ext), matrix), normal: dir.clone().transformDirection(matrix) };
    });
    return { arrows, center: worldOf(c, matrix), base: THREE.MathUtils.clamp(Math.max(sz.x, sz.y, sz.z) * 0.12, 34, 96) };
  }, [panel.geometry, frame, matrix]);
  const [hover, setHover] = useState<AxisDir | null>(null);
  const [swHover, setSwHover] = useState(false);
  const [entry, setEntry] = useState<{ key: string; text: string } | null>(null);
  const axis = isRef ? null : s.panelMoveAxis;
  const entryKey = axis ? `${axis}|${type}` : '';
  const value = entry && entry.key === entryKey ? numOf(entry.text) : null;
  const moving = value !== null && Math.abs(value) > 0.001;

  const apply = async (v: number) => {
    if (!axis || _sceneMoveBusy) return;
    const st = useAppStore.getState();
    const fresh = shapeById(panel.id, st.shapes);
    if (!fresh) return;
    _sceneMoveBusy = true;
    try { await (type === 'fixed' ? executePanelMoveFixed : executePanelMove)({ panelShape: fresh, axis, value: v, updateShape: st.updateShape }); }
    catch (e) { console.error('[YAGO][SAHNE-TAŞIMA] uygulanamadı:', e); }
    finally { _sceneMoveBusy = false; }
    useAppStore.getState().setPanelMoveAxis(null);
  };
  const cycle = () => {
    const next = nextOf(MOVE_TYPES, type) as 'dyn' | 'fixed' | 'ref';
    s.setPanelMoveValueMode(next);
    if (next === 'ref') s.setPanelMoveAxis(null);
  };

  // Ref: kaynak / hedef köşe noktaları (mevcut akış) + seçilen iki nokta arasındaki yol.
  const sourceVertices = useMemo(() => (isRef && panel.geometry ? computeRealCorners(panel) : []), [isRef, panel]);
  const targetPanel = useMemo(() => (isRef && targetId ? shapeById(targetId, shapes) || null : null), [isRef, targetId, shapes]);
  const targetVertices = useMemo(() => (targetPanel?.geometry ? computeRealCorners(targetPanel) : []), [targetPanel]);
  const allMarks = useMemo(() => [...sourceVertices.map(v => ({ pos: v, group: 0 })), ...targetVertices.map(v => ({ pos: v, group: 1 }))],
    [sourceVertices, targetVertices]);
  const refAt = useDotOverlap(allMarks, i => vertEq(allMarks[i].group ? tgtVertex : srcVertex, allMarks[i].pos));
  const needsTargetPanel = !!srcVertex && !targetId;
  // Hedef panel seçildi, köşesi bekleniyor: hedef panel YALNIZ çizilir (refPickOf) → burada yalnız onun köşeleri görünür.
  const isolated = isRef && !!srcVertex && !!targetId && !tgtVertex;
  const pickSource = (pos: Vec3) => { s.setPanelMoveRefSourceVertex(pos); s.setPanelMoveRefTargetPanelId(null); s.setPanelMoveRefTargetVertex(null); };

  // Önizleme: panel-yerel öteleme vektörü.
  const lit = axis ?? hover;
  const litArrow = lit && layout ? layout.arrows.find(a => a.axis === lit) ?? null : null;
  const shift = useMemo(() => {
    if (isRef) {
      if (!srcVertex || !tgtVertex) return null;
      const inv = matrix.clone().invert();
      return { d: new THREE.Vector3(...tgtVertex).applyMatrix4(inv).sub(new THREE.Vector3(...srcVertex).applyMatrix4(inv)), demo: false };
    }
    if (!litArrow || !layout) return null;
    return axis && moving ? { d: litArrow.dir.clone().multiplyScalar(value!), demo: false } : { d: litArrow.dir.clone().multiplyScalar(layout.base * 1.1), demo: true };
  }, [isRef, srcVertex, tgtVertex, matrix, litArrow, layout, axis, moving, value]);

  const refStep = !srcVertex ? 0 : !targetId ? 1 : !tgtVertex ? 2 : 3;
  useStatusGuide(isRef ? {
    label: 'Move', type, steps: ['Corner', 'Target panel', 'Target corner', 'Confirm'], step: refStep,
    text: ['Click the corner of this panel to move from', 'Click the panel to move to — it is then shown alone to pick its corner',
      'Click the corner it should land on — the target panel is shown alone, turn the view to see every corner',
      'Right-click — the panel moves so the two corners meet'][refStep],
    note: swHover ? `Switch the move type → ${SCENE_EX_LABEL[nextOf(MOVE_TYPES, type)]}` : null,
    keys: refStep === 0 ? [gk('Esc', 'close')]
      : refStep === 1 ? [gk('Esc', 'back')]
      : refStep === 2 ? [...(refRingCount() > 1 ? [gk('Tab', 'panel behind')] : []), gk('Esc', 'back')] : [gk('Right-click', 'move'), gk('Esc', 'back')],
  } : {
    label: 'Move', type, steps: ['Arrow', 'Distance'], step: axis ? 1 : 0,
    text: axis ? `Type the distance along ${AXIS_DISPLAY[axis]} · negative moves the other way`
      : `Click an arrow — the direction to move · ${type === 'fixed' ? 'Fixed keeps the distance in mm' : 'Dyn scales the distance'} when the body is resized`,
    note: swHover ? `Switch the move type → ${SCENE_EX_LABEL[nextOf(MOVE_TYPES, type)]}` : !axis && hover ? `Move along ${AXIS_DISPLAY[hover]}` : null,
    keys: axis ? [gk('Enter', 'apply'), gk('Esc', 'back')] : [gk('Esc', 'close')],
  });
  if (!layout) return null;
  return (
    <group>
      {!isRef && layout.arrows.map((a, i) => {
        const isActive = a.axis === axis;
        return (
          <SceneExArrow key={a.axis} origin={a.origin} normal={a.normal} rail={null} sign={isActive && value !== null && value < 0 ? -1 : 1} base={layout.base}
            color={C.main} litColor={C.lit} lit={isActive || hover === a.axis} active={isActive} compact={false} phase={i * 1.1}
            tip={hover === a.axis && !isActive ? AXIS_DISPLAY[a.axis] : null}
            onPick={() => s.setPanelMoveAxis(isActive ? null : a.axis)} onHover={h => setHover(cur => (h ? a.axis : cur === a.axis ? null : cur))}>
            {isActive ? (
              <SceneNumInput key={entryKey} initial="" placeholder="0" unit="mm" color={C.main}
                title={`Distance along ${AXIS_DISPLAY[a.axis]} (mm) — Enter applies, Esc cancels`}
                parse={parseNonZero}
                onText={t => setEntry({ key: entryKey, text: t })} onApply={v => { void apply(v); }} onCancel={() => useAppStore.getState().setPanelMoveAxis(null)} />
            ) : null}
          </SceneExArrow>
        );
      })}
      {isRef && !needsTargetPanel && !isolated && sourceVertices.map((v, i) => (
        <GizmoDot key={`src-${i}`} position={v} isSelected={vertEq(srcVertex, v)} accent={SCENE_EX.ref.main} groupRef={refAt(i)} onClick={pickSource} />
      ))}
      {isRef && targetId && targetVertices.map((v, i) => (
        <GizmoDot key={`tgt-${i}`} position={v} isSelected={vertEq(tgtVertex, v)} accent="#ea580c" onClick={s.setPanelMoveRefTargetVertex}
          groupRef={refAt(sourceVertices.length + i)} />
      ))}
      {isRef && srcVertex && tgtVertex && <EdgeLines points={[srcVertex, tgtVertex]} color={SCENE_EX.ref.main} width={1.6} order={17} />}
      {shift && (
        <ScenePanelGhost matrix={matrix} edges={edges} demo={shift.demo} color={isRef ? SCENE_EX.ref.lit : C.lit}
          pose={(e, o) => { o.position.copy(shift.d).multiplyScalar(e); }} />
      )}
      {!isolated && <SceneTypeSwitch position={layout.center} shift="translate(0, 26px)" type={type} onCycle={cycle} onHover={setSwHover} />}
    </group>
  );
}

/** Dönüş halkası: eksene dik çember (çizgi + görünmez simit vuruş alanı) ve üzerinde eksen harfi (kutusuz). Açı girişi harfin üstünde açılır. */
export function SceneRotateRing({ center, normal, labelDir, radius, letter, color, selected, dimmed, disabled, onPick, onHover, children }: {
  center: Vec3; normal: THREE.Vector3; /** çember üstünde harfin duracağı yön (eksene dik, dünya) */ labelDir: THREE.Vector3; radius: number; letter: string;
  color: string; selected: boolean; dimmed: boolean; /** seçilemez (soluk, tıklanmaz) */ disabled?: boolean; onPick: () => void; onHover: (h: boolean) => void;
  children?: React.ReactNode;
}) {
  const [hov, setHov] = useState(false);
  const quat = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize()), [normal]);
  const pts = useMemo(() => Array.from({ length: 97 }, (_, i): Vec3 => { const a = (i / 96) * Math.PI * 2; return [Math.cos(a) * radius, Math.sin(a) * radius, 0]; }), [radius]);
  const labelPos = useMemo<Vec3>(() => [center[0] + labelDir.x * radius, center[1] + labelDir.y * radius, center[2] + labelDir.z * radius], [center, labelDir, radius]);
  const hover = (h: boolean) => { setHov(h); onHover(h); hoverCursor(h); };
  const on = !disabled && (selected || hov);
  const fade = disabled ? 0.12 : dimmed ? 0.18 : 0.7;
  return (
    <group>
      <group position={center} quaternion={quat}>
        <Line points={pts} color={color} lineWidth={selected ? 2.8 : hov ? 2.3 : 1.5} transparent opacity={on ? 1 : fade} depthTest={false} depthWrite={false}
          renderOrder={RENDER_ORDER} raycast={noRaycast} />
        {selected && (
          <mesh renderOrder={RENDER_ORDER - 1} raycast={noRaycast}>
            <circleGeometry args={[radius, 64]} />
            <meshBasicMaterial color={color} transparent opacity={0.07} depthTest={false} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
        )}
        {!disabled && (
          <mesh name="sx-ring" raycast={frontHitRaycast} onClick={e => { e.stopPropagation(); onPick(); }} onPointerDown={stopEvent}
            onPointerOver={e => { e.stopPropagation(); hover(true); }} onPointerOut={() => hover(false)}>
            <torusGeometry args={[radius, radius * 0.05, 8, 64]} />
            <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
        )}
      </group>
      <Html position={labelPos} center zIndexRange={[64, 54]} style={{ pointerEvents: 'none' }}>
        <div onClick={e => { e.stopPropagation(); if (!disabled) onPick(); }} onMouseEnter={() => { if (!disabled) hover(true); }} onMouseLeave={() => hover(false)}
          style={{ ...EX_TEXT, pointerEvents: disabled ? 'none' : 'auto', cursor: 'pointer', fontFamily: FONT, fontSize: 12, fontWeight: 800, color, padding: '1px 4px',
            opacity: on ? 1 : disabled ? 0.25 : dimmed ? 0.35 : 0.9 }}>{letter}</div>
      </Html>
      {children && (
        <Html position={labelPos} center zIndexRange={[70, 60]} style={{ pointerEvents: 'none' }}>
          <div style={{ pointerEvents: 'none', transform: 'translate(0, -24px)', whiteSpace: 'nowrap' }}>{children}</div>
        </Html>
      )}
    </group>
  );
}

/** Dönüş açısı dilimi: eksen noktasında, halka düzleminde 0 → açı (dünya koordinatları). */
export function SceneAngleSector({ center, normal, toward, fallback, radius, deg, color }: {
  center: Vec3; normal: THREE.Vector3; /** dilimin başladığı yön (düzleme izdüşer); eksene paralelse `fallback` */ toward: THREE.Vector3; fallback: THREE.Vector3;
  radius: number; deg: number; color: string;
}) {
  const { fill, arc } = useMemo(() => {
    const c = new THREE.Vector3(...center), n = normal.clone().normalize();
    const flat = (v: THREE.Vector3) => v.clone().addScaledVector(n, -v.dot(n));
    let u = flat(toward);
    if (u.lengthSq() < 1) u = flat(fallback);
    u.normalize();
    const w = new THREE.Vector3().crossVectors(n, u);
    const rad = (deg * Math.PI) / 180, steps = Math.max(6, Math.ceil(Math.abs(deg) / 4));
    const at = (t: number) => c.clone().addScaledVector(u, Math.cos(t) * radius).addScaledVector(w, Math.sin(t) * radius);
    const pos: number[] = [], line: Vec3[] = [[c.x, c.y, c.z]];
    for (let i = 0; i < steps; i++) {
      const a = at((rad * i) / steps), b = at((rad * (i + 1)) / steps);
      pos.push(c.x, c.y, c.z, a.x, a.y, a.z, b.x, b.y, b.z);
      if (i === 0) line.push([a.x, a.y, a.z]);
      line.push([b.x, b.y, b.z]);
    }
    line.push([c.x, c.y, c.z]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return { fill: g, arc: line };
  }, [center, normal, toward, fallback, radius, deg]);
  useEffect(() => () => fill.dispose(), [fill]);
  return (
    <>
      <mesh geometry={fill} renderOrder={14} raycast={noRaycast}><OverlayMat color={new THREE.Color(color).getHex()} opacity={0.3} /></mesh>
      <Line points={arc} color={color} lineWidth={2} depthTest={false} depthWrite={false} transparent renderOrder={16} raycast={noRaycast} />
    </>
  );
}

function computeFaceCenters(panelShape: Shape): Vec3[] {
  // Sonradan bükülmüş panel: iki geniş yüzün ortası düz ayak izinden bulunur, sonra BÜKÜLMÜŞ yüzeye taşınır (kalınlık yönündeki ışının
  // bükülmüş ağa girdiği ve çıktığı yer) — yoksa orta noktalar panelin bükülmemiş halindeki yerinde, boşlukta duruyordu.
  const bent = !!panelShape.parameters?._bendBase;
  const geo = (bent ? footprintGeometry(panelShape) : outlineGeometry(panelShape)) ?? panelShape.geometry;   // delik / kanal köşeleri merkezi kaydırmasın
  if (!geo) return [];
  const corners = uniqueMeshPoints(geo, 100);
  if (corners.length < 8) return [];
  let minD = Infinity;
  const thickDir = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < corners.length; i++) for (let j = i + 1; j < corners.length; j++) {
    const d = corners[i].distanceTo(corners[j]);
    if (d > 0.01 && d < minD) { minD = d; thickDir.copy(corners[j]).sub(corners[i]).normalize(); }
  }
  const projs = corners.map(c => c.dot(thickDir));
  const mid = (Math.min(...projs) + Math.max(...projs)) / 2;
  const g1: THREE.Vector3[] = [], g2: THREE.Vector3[] = [];
  corners.forEach((c, i) => (projs[i] <= mid ? g1 : g2).push(c));
  const avg = (pts: THREE.Vector3[]) => { const c = new THREE.Vector3(); for (const p of pts) c.add(p); return c.divideScalar(pts.length || 1); };
  const mat = getShapeMatrix(panelShape);
  let centers = [avg(g1), avg(g2)];
  const real = bent ? outlineGeometry(panelShape) ?? panelShape.geometry : null;
  if (real && real !== geo) {
    const mesh = new THREE.Mesh(real, _centerMat), rc = new THREE.Raycaster(centers[0].clone().addScaledVector(thickDir, -5000), thickDir.clone());
    const hits = rc.intersectObject(mesh, false);
    if (hits.length >= 2) centers = [hits[0].point, hits[hits.length - 1].point];
  }
  return centers.map(p => worldOf(p, mat));
}
const _centerMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

type PivotKind = 'vertex' | 'center';
const ROTATE_TYPES: SceneExMode[] = ['dyn', 'ref'];
const ROT_LETTERS: AxisLetter[] = ['x', 'y', 'z'];
let _sceneRotateBusy = false;
export function PanelRotateGizmo({ panelShape }: { panelShape: Shape }) {
  const s = useStoreFields('panelRotatePivot', 'setPanelRotatePivot', 'panelRotateAxis', 'setPanelRotateAxis', 'panelRotateValueMode', 'setPanelRotateValueMode',
    'panelRotateRefArmVertex', 'setPanelRotateRefArmVertex', 'panelRotateRefFace', 'setPanelRotateRefFace', 'virtualFaces', 'refPickNote');
  const { panelRotatePivot: pivot, panelRotateRefArmVertex: arm, panelRotateRefFace: refFace, refPickNote: refNote } = s;
  const { setPanelRotatePivot, setPanelRotateAxis, setPanelRotateRefArmVertex, setPanelRotateRefFace } = s;
  const type: SceneExMode = s.panelRotateValueMode === 'ref' ? 'ref' : 'dyn', isRef = type === 'ref', C = SCENE_EX[type];
  const hasPivot = pivot !== null, axis = s.panelRotateAxis;
  const showRings = hasPivot && (!isRef || arm !== null);
  const vf = vfOfPanel(panelShape, s.virtualFaces);
  const { matrix, frame, edges } = usePanelFrame(panelShape, s.virtualFaces);
  const pivots = useMemo<Array<{ pos: Vec3; kind: PivotKind }>>(() => [
    ...computeRealCorners(panelShape).map(p => ({ pos: p, kind: 'vertex' as const })),
    ...computeFaceCenters(panelShape).map(p => ({ pos: p, kind: 'center' as const })),
  ], [panelShape.position, panelShape.rotation, panelShape.scale, panelShape.geometry]);   // eslint-disable-line react-hooks/exhaustive-deps
  const { ringRadius, center } = useMemo(() => {
    const bb = localBboxOf(panelShape.geometry);
    if (!bb) return { ringRadius: 40, center: panelShape.position as Vec3 };
    const sz = bb.getSize(new THREE.Vector3());
    return { ringRadius: Math.max(sz.x, sz.y, sz.z) * 0.35, center: worldOf(bb.getCenter(new THREE.Vector3()), matrix) };
  }, [panelShape.geometry, matrix]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Eksenler motorla aynı: harf → VF'ye en yakın yerel eksen (`mapAxisToVfLocal`) → birikmiş dönüş çerçevesi. Dünya = gövde dönüşüyle.
  const axes = useMemo(() => Object.fromEntries(ROT_LETTERS.map(l => {
    const m = mapAxisToVfLocal(vf, l);
    const local = (m ? new THREE.Vector3(...m) : axisDirToVec(`${l}+`)).normalize().applyQuaternion(frame).normalize();
    return [l, { local, world: local.clone().transformDirection(matrix) }];
  })) as Record<AxisLetter, { local: THREE.Vector3; world: THREE.Vector3 }>, [vf, frame, matrix]);
  // Ref: nişan noktası bir eksenin ÜZERİNDEYSE o eksende dönmez (açı tanımsız) → o halka seçilemez.
  const blocked = useMemo(() => {
    const out: Record<AxisLetter, boolean> = { x: false, y: false, z: false };
    if (!isRef || !pivot || !arm) return out;
    const a0 = new THREE.Vector3(...arm).sub(new THREE.Vector3(...pivot));
    for (const l of ROT_LETTERS) out[l] = new THREE.Vector3().crossVectors(axes[l].world, a0).length() < 0.5;
    return out;
  }, [isRef, pivot, arm, axes]);
  const anyBlocked = blocked.x || blocked.y || blocked.z;
  const refAt = useDotOverlap(useMemo(() => pivots.map(pv => ({ pos: pv.pos, group: 0 })), [pivots]),
    i => vertEq(pivot, pivots[i].pos) || vertEq(arm, pivots[i].pos));
  const [hover, setHover] = useState<AxisLetter | null>(null);
  const [swHover, setSwHover] = useState(false);
  const [entry, setEntry] = useState<{ key: string; text: string } | null>(null);
  const entryKey = axis && pivot ? `${axis}|${pivot.join(',')}` : '';
  const value = entry && entry.key === entryKey ? numOf(entry.text) : null;
  const turning = value !== null && Math.abs(value) > 0.001;

  // dyn: her tıklama eksen noktasını yeniden belirler. ref: 1. tık eksen noktası, 2. tık NİŞAN; seçili noktaya tekrar tık akışı sıfırlar.
  const resetAfterPivot = () => { setPanelRotateAxis(null); setPanelRotateRefArmVertex(null); setPanelRotateRefFace(null); };
  const handleOwnDotClick = (point: Vec3) => {
    if (!isRef) { setPanelRotatePivot(point); setPanelRotateAxis(null); return; }
    if (!hasPivot) { setPanelRotatePivot(point); resetAfterPivot(); return; }
    if (vertEq(pivot, point)) { setPanelRotatePivot(null); resetAfterPivot(); return; }
    setPanelRotateRefArmVertex(point); setPanelRotateAxis(null); setPanelRotateRefFace(null);
  };
  const handleAxisSelect = (a: AxisLetter) => {
    if (blocked[a]) return;
    setPanelRotateAxis(a === axis ? null : a);
    if (isRef) setPanelRotateRefFace(null);   // eksen değişti → referans seçimi baştan
  };
  const apply = async (v: number) => {
    if (isRef || !axis || !pivot || _sceneRotateBusy) return;
    const st = useAppStore.getState();
    const fresh = shapeById(panelShape.id, st.shapes);
    if (!fresh) return;
    _sceneRotateBusy = true;
    // Motor eksen noktasını GÖVDE-YEREL çözer (VF oranı); sahnedeki nokta dünya koordinatında → taşınmış / dönmüş gövdede yerele çevrilir.
    const local = new THREE.Vector3(...pivot).applyMatrix4(getShapeMatrix(fresh).clone().invert());
    try { await executePanelRotate({ panelShape: fresh, axis, value: v, pivot: [local.x, local.y, local.z], updateShape: st.updateShape }); }
    catch (e) { console.error('[YAGO][SAHNE-DÖNDÜRME] uygulanamadı:', e); }
    finally { _sceneRotateBusy = false; }
    useAppStore.getState().setPanelRotateAxis(null);
  };

  // Önizleme açısı: Dyn'de girilen (yoksa yön gösterimi), Ref'te nişan noktası referans yüze değene kadar.
  const litAxis = axis ?? hover;
  const turn = useMemo(() => {
    if (!pivot || !litAxis || !showRings) return null;
    if (isRef) {
      if (!axis || !arm || !refFace || refFace.faceGroupIndex < 0) return null;
      const sol = angleToTouchPlane(new THREE.Vector3(...pivot), new THREE.Vector3(...arm), axes[axis].world, new THREE.Vector3(...refFace.normalWorld),
        new THREE.Vector3(...refFace.pointWorld), 0);
      return sol && Math.abs(sol.deg) > 0.01 ? { deg: sol.deg, demo: false, letter: axis } : null;
    }
    return axis && turning ? { deg: value!, demo: false, letter: axis } : { deg: 24, demo: true, letter: litAxis };
  }, [pivot, litAxis, showRings, isRef, axis, arm, refFace, axes, turning, value]);
  const pivotLocal = useMemo(() => (pivot ? new THREE.Vector3(...pivot).applyMatrix4(matrix.clone().invert()) : null), [pivot, matrix]);
  const tmpQ = useRef(new THREE.Quaternion()), tmpV = useRef(new THREE.Vector3());

  // Panel yeniden kurulunca (uygulama / dış değişiklik) seçili nokta artık bir köşe değilse akış başa döner.
  useEffect(() => {
    const st = useAppStore.getState();
    const gone = (p: Vec3 | null) => !!p && !pivots.some(pv => vertEq(p, pv.pos));
    if (gone(st.panelRotatePivot)) { st.setPanelRotatePivot(null); st.setPanelRotateAxis(null); st.setPanelRotateRefArmVertex(null); st.setPanelRotateRefFace(null); }
    else if (gone(st.panelRotateRefArmVertex)) { st.setPanelRotateRefArmVertex(null); st.setPanelRotateAxis(null); st.setPanelRotateRefFace(null); }
  }, [pivots]);
  // Referans: panel tıklanır → yalnız bırakılır → yüzü seçilir (REFERANS SEÇİMİ); o sırada gizmo çizilmez.
  const rp = useRefPick(), isolated = isRef && rp?.tool === 'rotate' && rp.stage === 'isolated';
  const refStep = !hasPivot ? 0 : !arm ? 1 : !axis ? 2 : refFace ? 5 : isolated ? 4 : 3;
  const dynStep = !hasPivot ? 0 : !axis ? 1 : 2;
  const swNote = swHover ? `Switch the rotate type → ${SCENE_EX_LABEL[nextOf(ROTATE_TYPES, type)]}` : null;
  useStatusGuide(isRef ? {
    label: 'Rotate', type, steps: ['Pivot', 'Aim point', 'Axis', 'Reference panel', 'Its face', 'Confirm'], step: refStep,
    text: ['Click the point the panel turns around — a corner or a face centre', 'Click the aim point — the point that will touch the face',
      `Click a ring — the axis to turn around${anyBlocked ? ' · the faded ring passes through the aim point' : ''}`,
      'Click the panel (or the body) to aim at — it is then shown alone to pick its face',
      'Click the face to aim at — the panel is shown alone, turn the view to see every face',
      'Right-click — the panel turns until the aim point touches the face · click another panel to change it'][refStep],
    note: swNote ?? (isolated ? refNote : refStep === 2 && hover && !blocked[hover] ? `Turn around ${hover.toUpperCase()}` : null),
    keys: refStep === 0 ? [gk('Esc', 'close')]
      : refStep === 4 ? [...(refRingCount() > 1 ? [gk('Tab', 'panel behind')] : []), gk('Esc', 'back')]
      : refStep === 5 ? [gk('Right-click', 'turn'), gk('Esc', 'back')] : [gk('Esc', 'back')],
  } : {
    label: 'Rotate', type, steps: ['Pivot', 'Axis', 'Angle'], step: dynStep,
    text: ['Click the point the panel turns around — a corner or a face centre', 'Click a ring — the axis to turn around',
      `Type the angle around ${(axis ?? 'x').toUpperCase()} in degrees · negative turns the other way`][dynStep],
    note: swNote ?? (dynStep === 1 && hover ? `Turn around ${hover.toUpperCase()}` : null),
    keys: dynStep === 2 ? [gk('Enter', 'apply'), gk('Esc', 'back')] : dynStep === 1 ? [gk('Esc', 'back')] : [gk('Esc', 'close')],
  });
  if (isolated) return null;
  return (
    <group>
      {pivots.map((pv, i) => {
        const isArm = isRef && vertEq(arm, pv.pos);
        return <GizmoDot key={`pivot-${i}`} position={pv.pos} groupRef={refAt(i)} onClick={() => handleOwnDotClick(pv.pos)}
          isSelected={vertEq(pivot, pv.pos) || isArm} accent={isArm ? '#0d9488' : pv.kind === 'center' ? '#ea580c' : '#44403c'} />;
      })}
      {showRings && ROT_LETTERS.map((l, i) => (
        <SceneRotateRing key={l} center={pivot!} normal={axes[l].world} labelDir={axes[ROT_LETTERS[(i + 1) % 3]].world} radius={ringRadius} letter={l.toUpperCase()}
          color={AXIS_RGB[l].main} selected={axis === l} dimmed={axis !== null && axis !== l} disabled={blocked[l]} onPick={() => handleAxisSelect(l)}
          onHover={h => setHover(cur => (h ? l : cur === l ? null : cur))}>
          {!isRef && axis === l ? (
            <SceneNumInput key={entryKey} initial="" placeholder="0" unit="°" color={AXIS_RGB[l].main}
              title={`Angle around ${l.toUpperCase()} (degrees) — Enter applies, Esc cancels`}
              parse={parseNonZero}
              onText={t => setEntry({ key: entryKey, text: t })} onApply={v => { void apply(v); }} onCancel={() => useAppStore.getState().setPanelRotateAxis(null)} />
          ) : null}
        </SceneRotateRing>
      ))}
      {turn && pivot && pivotLocal && (
        <>
          {!turn.demo && (
            <SceneAngleSector center={pivot} normal={axes[turn.letter].world} radius={ringRadius} deg={turn.deg} color={C.lit}
              toward={new THREE.Vector3(...center).sub(new THREE.Vector3(...pivot))} fallback={axes[ROT_LETTERS[(ROT_LETTERS.indexOf(turn.letter) + 1) % 3]].world} />
          )}
          <ScenePanelGhost matrix={matrix} edges={edges} demo={turn.demo} color={C.lit}
            pose={(e, o) => {
              const q = tmpQ.current.setFromAxisAngle(axes[turn.letter].local, (turn.deg * e * Math.PI) / 180);
              o.quaternion.copy(q);
              o.position.copy(pivotLocal).sub(tmpV.current.copy(pivotLocal).applyQuaternion(q));
            }} />
        </>
      )}
      <SceneTypeSwitch position={center} shift="translate(22px, -22px)" type={type} onHover={setSwHover}
        onCycle={() => s.setPanelRotateValueMode(nextOf(ROTATE_TYPES, type) as 'dyn' | 'ref')} />
    </group>
  );
}

export function PanelGizmos({ shapes }: { shapes: any[] }) {
  const s = useStoreFields('panelMoveMode', 'panelMoveTargetPanelId', 'panelRotateMode', 'panelRotateTargetPanelId', 'faceExtrudeMode',
    'faceExtrudeCavityGroupId', 'faceExtrudePlinthId', 'panelGroups', 'plinthSets');
  const rp = useRefPick();
  const panelOf = (on: boolean, id: string | null) => { const p = on && id ? shapeById(id, shapes) : undefined; return p && p.type === 'panel' ? p : null; };
  const mv = panelOf(s.panelMoveMode, s.panelMoveTargetPanelId), rt = panelOf(s.panelRotateMode, s.panelRotateTargetPanelId);
  // Extrude sahnede: panelin kenarları (PanelSceneExtrude), raf / dikme hacminin yüzleri (VolumeSceneExtrude), baza setinin yüzleri (PlinthSceneExtrude).
  const ex = useSceneExtrudePanel();
  const cav = s.faceExtrudeMode && s.faceExtrudeCavityGroupId ? s.panelGroups.find(g => g.id === s.faceExtrudeCavityGroupId) : undefined;
  const ps = s.faceExtrudeMode && s.faceExtrudePlinthId ? s.plinthSets.find(x => x.id === s.faceExtrudePlinthId) : undefined;
  const cavParent = cav ? shapeById(cav.shapeId, shapes) : undefined, psParent = ps ? shapeById(ps.shapeId, shapes) : undefined;
  // Referans seçimi: yalnız bırakılan panelin yüzleri (taşımada köşeleri gizmonun kendisinde) · seçilmiş yüzün vurgusu.
  const facePick = rp && rp.tool !== 'move' ? rp : null;
  return <>{mv && <PanelMoveGizmo panelShape={mv} />}{rt && <PanelRotateGizmo panelShape={rt} />}{ex && <PanelSceneExtrude key={ex.id} panel={ex} />}
    {cav && cavParent && <VolumeSceneExtrude key={cav.id} group={cav} parent={cavParent} />}
    {ps && psParent && <PlinthSceneExtrude key={ps.id} set={ps} parent={psParent} shapes={shapes} />}
    {facePick?.stage === 'isolated' && <RefIsolatePicker key={facePick.isoId} rp={facePick} />}
    {facePick?.stage === 'picked' && <RefFaceMark rp={facePick} />}</>;
}

/* ───────── ÇEKMECE KASASI ATÖLYESİ (DrawerService) ─────────
   Atölyede sahnede yalnız kasanın geçici gövdesi vardır. Bu katman: 1) kamerayı kasaya çevirir (kapanınca eski bakışa döner) · 2) YERLEŞMEMİŞ
   parçaları kesikli hayalet olarak çizer — hayalete tık parçayı yerleştirir · 3) yerleşmiş parçanın adını, üzerine gelinince / arayüzde
   işaretlenince gösterir (tık = seç). Parçaların kendisi sıradan paneldir: seçim, oklar ve çizim öteki panellerdekiyle aynıdır. */
const DRAWER_INK = '#ea580c';
function boxEdgePoints(min: Vec3, max: Vec3): Vec3[] {
  const c = (i: number): Vec3 => [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]];
  return [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]].flatMap(([a, b]) => [c(a), c(b)]);
}
const DRAWER_TAG: React.CSSProperties = {
  fontFamily: FONT, fontSize: 10.5, fontWeight: 600, letterSpacing: '0.03em', lineHeight: '18px', padding: '0 8px', borderRadius: 9, whiteSpace: 'nowrap',
  userSelect: 'none', transition: 'background 0.12s, color 0.12s, box-shadow 0.12s',
};
function DrawerSlotMark({ min, max, label, ghost, hot, onPick, onHover }: {
  min: Vec3; max: Vec3; label: string; /** yerleşmemiş parça: tıklanır */ ghost: boolean; hot: boolean; onPick: () => void; onHover: (h: boolean) => void;
}) {
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]], mid: Vec3 = vmid(min, max);
  const edges = useMemo(() => boxEdgePoints(min, max), [min[0], min[1], min[2], max[0], max[1], max[2]]);   // eslint-disable-line react-hooks/exhaustive-deps
  const events = { onPointerDown: stopEvent, onPointerUp: stopEvent, onDoubleClick: stopEvent, onContextMenu: stopEvent };
  return (
    <>
      {ghost && (
        <mesh position={mid} renderOrder={6}
          onClick={e => { e.stopPropagation(); onPick(); }} onPointerOver={e => { e.stopPropagation(); onHover(true); }} onPointerOut={() => onHover(false)}>
          <boxGeometry args={size} />
          <meshBasicMaterial color={DRAWER_INK} transparent opacity={hot ? 0.22 : 0.07} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
      <Line points={edges} segments color={DRAWER_INK} lineWidth={hot ? 2 : 1.2} dashed={ghost} dashSize={9} gapSize={6} transparent opacity={ghost && !hot ? 0.75 : 1}
        depthTest={false} renderOrder={XRAY_EDGE.order} raycast={noRaycast} />
      <Html position={mid} center zIndexRange={[870, 890]} style={{ pointerEvents: 'none' }}>
        <div {...events} onClick={e => { e.stopPropagation(); onPick(); }} onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)}
          title={ghost ? `Place the ${label.toLowerCase()}` : `${label} — click to select`}
          style={{
            ...DRAWER_TAG, pointerEvents: 'auto', cursor: 'pointer',
            ...(ghost ? { background: hot ? DRAWER_INK : 'rgba(255,252,247,0.94)', color: hot ? '#fff' : '#c2410c', border: `1px dashed ${DRAWER_INK}` }
              : { background: DRAWER_INK, color: '#fff', border: `1px solid ${DRAWER_INK}`, boxShadow: '0 1px 4px rgba(40,30,20,0.3)' }),
          }}>{ghost ? `+ ${label}` : label}</div>
      </Html>
    </>
  );
}
/** Kenar rolü → gövde ekseni + yönü (kasanın küpünde: x sol → sağ · y aşağı → yukarı · z arka → ön). */
const DRAWER_EDGE_SIDE: Record<string, [0 | 1 | 2, 1 | -1]> = { left: [0, -1], right: [0, 1], bottom: [1, -1], top: [1, 1], rear: [2, -1], front: [2, 1] };
/** TEMSİLİ KAPAK: gerçek panelin katısı (taşmalarıyla, varsa tabanın kanalıyla) mavi-yeşil, yarı saydam, kenar çizgili — parça gibi görünmez,
 *  tıklanmaz (arkasındaki parçalara tık geçer). Seçiliyken / üzerine gelinince koyulaşır. */
const DOOR_STANDIN = '#0d9488';
function DrawerDoorStandIn({ geometry, hot }: { geometry: THREE.BufferGeometry; hot: boolean }) {
  const edges = useMemo(() => new THREE.EdgesGeometry(geometry, 30), [geometry]);
  useEffect(() => () => edges.dispose(), [edges]);
  return (
    <>
      <mesh geometry={geometry} raycast={noRaycast} renderOrder={6}>
        <meshBasicMaterial color={DOOR_STANDIN} transparent opacity={hot ? 0.3 : 0.16} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <lineSegments geometry={edges} raycast={noRaycast} renderOrder={7}>
        <lineBasicMaterial color={DOOR_STANDIN} transparent opacity={hot ? 1 : 0.75} />
      </lineSegments>
    </>
  );
}
/** Metal kutunun yan profili (panel değil — rayla gelir): kasanın iki yanında soluk gri hacim, tıklanmaz. */
function DrawerMetalSide({ min, max }: { min: Vec3; max: Vec3 }) {
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]], mid: Vec3 = vmid(min, max);
  const edges = useMemo(() => boxEdgePoints(min, max), [min[0], min[1], min[2], max[0], max[1], max[2]]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <mesh position={mid} raycast={noRaycast} renderOrder={5}>
        <boxGeometry args={size} />
        <meshStandardMaterial color="#b9c0c7" transparent opacity={0.35} depthWrite={false} roughness={0.5} metalness={0.2} />
      </mesh>
      <Line points={edges} segments color="#8b939b" lineWidth={1} transparent opacity={0.8} raycast={noRaycast} />
    </>
  );
}
/** SEÇİLİ PARÇANIN SAHNE DÜĞMELERİ: parçanın üstünde küçük hap — Resize (oklar) · Move · Shape (çizim) · Remove. Araç açılınca hap gizlenir
 *  (oklar / çizim sahneyi alır); Esc araçtan çıkar, hap geri gelir. Aynı araçlar kenar çubuğundaki parça kartında da durur. */
const DRAWER_PILL_BTN: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, height: 24, padding: '0 8px', border: 'none', borderRadius: 12, background: 'transparent', cursor: 'pointer',
  fontFamily: FONT, fontSize: 11, fontWeight: 600, color: '#44403c', whiteSpace: 'nowrap',
};
function DrawerPartPill({ at, label, panelId, onRemove }: { at: Vec3; label: string; panelId: string; onRemove: () => void }) {
  const [hot, setHot] = useState<string | null>(null);
  const stopAll = { onPointerDown: stopEvent, onPointerUp: stopEvent, onClick: stopEvent, onDoubleClick: stopEvent, onContextMenu: stopEvent };
  const btn = (k: string, text: string, icon: React.ReactNode, title: string, run: () => void, danger = false) => (
    <button key={k} type="button" data-drawer-pill={k} title={title} onMouseEnter={() => setHot(k)} onMouseLeave={() => setHot(null)} onClick={e => { e.stopPropagation(); run(); }}
      style={{ ...DRAWER_PILL_BTN, background: hot === k ? (danger ? '#fef2f2' : '#f3efe8') : 'transparent', color: hot === k ? (danger ? '#dc2626' : '#1c1917') : danger ? '#a8a29e' : '#44403c' }}>
      {icon}{text}
    </button>
  );
  return (
    <Html position={at} center zIndexRange={[891, 899]} style={{ pointerEvents: 'none' }}>
      <div {...stopAll} data-drawer-pill-for={label} style={{
        pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 1, padding: 3, borderRadius: 15, background: 'rgba(255,253,249,0.97)',
        border: '1px solid #ddd6cc', boxShadow: '0 4px 14px -6px rgba(40,30,20,0.4)', transform: 'translateY(-26px)', userSelect: 'none',
      }}>
        <span style={{ ...DRAWER_TAG, background: DRAWER_INK, color: '#fff', marginRight: 2 }}>{label}</span>
        {btn('extrude', 'Resize', <MoveVertical size={12} strokeWidth={2} />, 'Resize — arrows appear on the edges of this part: click an arrow and type a value', () => void toggleDrawerTool(panelId, 'extrude'))}
        {btn('move', 'Move', <Move size={12} strokeWidth={2} />, 'Move — arrows and corner points appear on this part', () => void toggleDrawerTool(panelId, 'move'))}
        {btn('sketch', 'Draw', <PenLine size={12} strokeWidth={2} />, 'Draw on a face of this part, then cut it out or give the part that outline', () => void toggleDrawerTool(panelId, 'sketch'))}
        {btn('remove', '', <Trash2 size={12} strokeWidth={2} />, `Remove the ${label.toLowerCase()} from the box`, onRemove, true)}
      </div>
    </Html>
  );
}
/** Köşe düğmesi (sahnede, köşenin üstünde): üzerine gelince kimin geçtiğini söyler, tıklayınca yalnız bu köşede öteki parça geçer. */
function DrawerCornerSwap({ mark }: { mark: DrawerCornerMark }) {
  const [hot, setHot] = useState(false);
  const stopAll = { onPointerDown: stopEvent, onPointerUp: stopEvent, onDoubleClick: stopEvent, onContextMenu: stopEvent };
  const tip = mark.blocked ? `${mark.runs} runs through here — it cannot change: the four corners would run in a circle`
    : `${mark.runs} runs through here — click: ${mark.other.toLowerCase()} runs through`;
  return (
    <Html position={mark.at} center zIndexRange={[901, 909]} style={{ pointerEvents: 'none' }}>
      <div {...stopAll} style={{ pointerEvents: 'auto', position: 'relative' }}>
        <button type="button" data-drawer-corner={mark.key} data-runs={mark.runs} aria-label={tip} disabled={mark.blocked}
          onMouseEnter={() => setHot(true)} onMouseLeave={() => setHot(false)} onClick={e => { e.stopPropagation(); if (!mark.blocked) swapDrawerCorner(mark.key); }}
          style={{
            width: 24, height: 24, borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: mark.blocked ? 'not-allowed' : 'pointer',
            background: hot && !mark.blocked ? DRAWER_INK : '#fffdf9', color: hot && !mark.blocked ? '#fff' : mark.blocked ? '#c4bcb0' : '#44403c',
            border: `1.5px solid ${hot && !mark.blocked ? DRAWER_INK : '#d6cec2'}`, boxShadow: '0 3px 10px -4px rgba(40,30,20,0.45)', transition: 'background 120ms, color 120ms',
          }}>
          <ArrowLeftRight size={12} strokeWidth={2.2} />
        </button>
        {hot && (
          <div style={{
            position: 'absolute', left: '50%', bottom: 30, transform: 'translateX(-50%)', whiteSpace: 'nowrap', padding: '4px 8px', borderRadius: 7,
            background: 'rgba(28,25,23,0.92)', color: '#fff', fontSize: 11, fontWeight: 500, fontFamily: 'Inter, system-ui, sans-serif', pointerEvents: 'none',
          }}>
            <b style={{ fontWeight: 650 }}>{mark.runs}</b> runs through{mark.blocked ? ' · cannot change' : <> · click: <b style={{ fontWeight: 650 }}>{mark.other.toLowerCase()}</b></>}
          </div>
        )}
      </div>
    </Html>
  );
}
/** Kamera kasaya döner; atölye kapanınca önceki bakış geri gelir. */
function DrawerWorkshopCamera({ center, radius }: { center: Vec3; radius: number }) {
  const camera = useThree(s => s.camera), size = useThree(s => s.size), invalidate = useThree(s => s.invalidate);
  const controls = useThree(s => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  const saved = useRef<{ cam: THREE.Camera; pos: THREE.Vector3; target: THREE.Vector3; zoom: number; up: THREE.Vector3; quat: THREE.Quaternion } | null>(null);
  const done = useRef(false);
  const tall = size.width > 0 && size.height > size.width ? Math.round((size.height / size.width) * 20) / 20 : 1;
  // İlk açılışta önden-sağdan-yukarıdan bakış; örnek ölçü değişince bakış yönü korunur, kasa yeniden kadraja alınır.
  useEffect(() => {
    if (!controls?.target) return;
    const first = !done.current;
    if (first) {
      done.current = true;
      saved.current = { cam: camera, pos: camera.position.clone(), target: controls.target.clone(), zoom: (camera as THREE.OrthographicCamera).zoom ?? 1, up: camera.up.clone(), quat: camera.quaternion.clone() };
    }
    const c = new THREE.Vector3(...center);
    const dir = first ? new THREE.Vector3(0.62, 0.62, 1).normalize() : camera.position.clone().sub(controls.target).normalize();
    // Sahne yuvası dikeyse (arayüzün içindeki sahne) kasa yatayda da sığsın diye kamera o oranda geri durur.
    if (camera instanceof THREE.PerspectiveCamera) camera.position.copy(c).addScaledVector(dir, (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov) / 2)) * 1.25 * tall);
    else if (camera instanceof THREE.OrthographicCamera) {
      camera.position.copy(c).addScaledVector(dir, Math.max(2000, radius * 6));
      camera.zoom = Math.min(size.width, size.height) / (radius * 2.6); camera.updateProjectionMatrix();
    }
    if (first) camera.up.set(0, 1, 0);
    controls.target.copy(c); controls.update(); invalidate();
  }, [controls, camera, center[0], center[1], center[2], radius, tall]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    const s = saved.current; if (!s || !controls?.target) return;
    // Atölyede çizim (eskiz) kameranın "yukarı" yönünü de değiştirir: konumla birlikte o da, bakış yönü de eski haline döner.
    s.cam.position.copy(s.pos); s.cam.up.copy(s.up);
    if (s.cam instanceof THREE.OrthographicCamera) { s.cam.zoom = s.zoom; s.cam.updateProjectionMatrix(); }
    controls.target.copy(s.target); controls.update();
    s.cam.quaternion.copy(s.quat); s.cam.updateMatrixWorld();
    // Yön küpü de eski bakışa dönsün: istek üzerine çizimde küp kameranın matrisini bir kare geriden okur → birkaç kare daha çizilir.
    invalidate(); let n = 0; const more = () => { invalidate(); if (++n < 6) requestAnimationFrame(more); }; requestAnimationFrame(more);
  }, [controls]);   // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
function DrawerWorkshopLayer() {
  const { drawerEdit, shapes, virtualFaces, backGroups, drawerHover, drawerDoorShown, drawerEdgeMark, selectedPanelRow, sceneExtrudePanelId, panelMoveMode, panelRotateMode, faceExtrudeMode } = useStoreFields(
    'drawerEdit', 'shapes', 'virtualFaces', 'backGroups', 'drawerHover', 'drawerDoorShown', 'drawerEdgeMark', 'selectedPanelRow', 'sceneExtrudePanelId', 'panelMoveMode', 'panelRotateMode', 'faceExtrudeMode');
  const draftBusy = useDraft(st => !!st.isolate || st.planePick || !!st.session);
  const body = drawerEdit ? shapeById(drawerEdit.shapeId, shapes) : undefined, cfg = drawerConfigOf(body);
  if (!drawerEdit || !body || !cfg) return null;
  const p = body.parameters as Record<string, number>, size = { w: p.width || 500, h: p.height || 150, d: p.depth || 450 };
  const st = { ...useAppStore.getState(), shapes, virtualFaces, backGroups, selectedPanelRow };
  const sel = selectedDrawerSlot(st);
  // Araç açıkken (oklar, taşıma, döndürme, çizim) işaretler sahneyi kalabalıklaştırmasın.
  const quiet = !!sceneExtrudePanelId || panelMoveMode || panelRotateMode || faceExtrudeMode || draftBusy;
  const setHover = useAppStore.getState().setDrawerHover, standIn = drawerDoorStandIn(cfg);
  const bboxOfVf = (vfId: string): { min: Vec3; max: Vec3 } | null => {
    const g = shapes.find(s => s.type === 'panel' && s.parameters?.virtualFaceId === vfId)?.geometry, bb = g ? localBboxOf(g) : null;
    return bb ? { min: [bb.min.x, bb.min.y, bb.min.z], max: [bb.max.x, bb.max.y, bb.max.z] } : null;
  };
  // Üzerinde çalışılan parça (sink kasada bir yuvanın birkaç parçası olur: seçili olan). Temsili kapakta araç yok.
  const selVf = sel && !(sel === 'door' && (standIn || !drawerDoorShown)) ? drawerActiveVf(body.id, sel, st) : undefined;
  const selPanel = selVf ? shapes.find(s => s.type === 'panel' && s.parameters?.virtualFaceId === selVf.id) : undefined;
  const selBox = selVf ? bboxOfVf(selVf.id) : null;
  return (
    <group position={body.position} rotation={body.rotation} scale={body.scale}>
      <DrawerWorkshopCamera key={drawerEdit.shapeId} center={[size.w / 2, size.h / 2, size.d / 2]} radius={Math.hypot(size.w, size.h, size.d) / 2} />
      {!quiet && drawerSlotsOf(cfg).map(slot => {
        if (slot === 'door' && (standIn || !drawerDoorShown)) return null;   // temsili kapak ayrıca çizilir · gizli kapak
        const on = drawerSlotOn(cfg, slot), hot = drawerHover === slot;
        if ((on && !hot) || (on && sel === slot)) return null;
        // Yerleşmiş parça: gerçek panellerin kutuları (oklarla / çizimle değişmiş olabilir); yoksa ayarlardan temsili kutular.
        const real = on ? drawerSlotVfs(body.id, slot, st).map(vf => bboxOfVf(vf.id)).filter((bx): bx is { min: Vec3; max: Vec3 } => !!bx) : [];
        const boxes = real.length ? real : drawerSlotBoxes(cfg, size, slot);
        return boxes.map((bx, i) => (
          <DrawerSlotMark key={`${slot}-${i}`} min={bx.min} max={bx.max} label={i ? '' : drawerSlotLabel(cfg, slot)} ghost={!on} hot={hot}
            onPick={() => (on ? selectDrawerSlot(slot) : setDrawerSlotOn(slot, true))} onHover={h => setHover(h ? slot : null)} />
        ));
      })}
      {/* TEMSİLİ KAPAK (standart / sink): dolabın kapağının yerini gösterir — yalnız "Show the door" açıkken, ayrı renkte, tıklanmaz. */}
      {standIn && cfg.door.on && drawerDoorShown && (() => {
        const vf = drawerSlotVf(body.id, 'door', st), panel = vf ? shapes.find(s => s.type === 'panel' && s.parameters?.virtualFaceId === vf.id) : undefined;
        return panel?.geometry ? <DrawerDoorStandIn key={panel.geometry.uuid} geometry={panel.geometry} hot={sel === 'door' || drawerHover === 'door'} /> : null;
      })()}
      {cfg.type === 'metal' && ([[-13, 0], [size.w, size.w + 13]] as const).map(([x0, x1]) => (
        <DrawerMetalSide key={x0} min={[x0, 0, 0]} max={[x1, size.h, size.d - (cfg.door.on ? cfg.door.thickness : 0)]} />
      ))}
      {/* Kenar tablosunda üzerine gelinen / seçili kenar: seçili parçanın o kenar yüzü yanar (kutusunun o yöndeki yüzü). */}
      {!quiet && selBox && drawerEdgeMark && (() => {
        const at = DRAWER_EDGE_SIDE[edgeKeyRole(drawerEdgeMark)];
        if (!at) return null;
        const min: Vec3 = [...selBox.min], max: Vec3 = [...selBox.max];
        if (at[1] > 0) min[at[0]] = max[at[0]]; else max[at[0]] = min[at[0]];
        return <Line key={`${sel}:${drawerEdgeMark}`} points={boxEdgePoints(min, max)} segments color={DRAWER_INK} lineWidth={3.5} depthTest={false} renderOrder={XRAY_EDGE.order + 1} raycast={noRaycast} />;
      })()}
      {!quiet && sel && selPanel && selBox && (
        <DrawerPartPill key={selPanel.id} at={[(selBox.min[0] + selBox.max[0]) / 2, selBox.max[1], (selBox.min[2] + selBox.max[2]) / 2]} label={drawerSlotLabel(cfg, sel)} panelId={selPanel.id}
          onRemove={() => setDrawerSlotOn(sel, false)} />
      )}
      {/* KÖŞELER: seçili parçanın her köşesinde ⇄ — o köşede hangi parçanın geçtiğini YALNIZ o köşe için değiştirir. */}
      {!quiet && sel && drawerCornersFor(cfg, size, sel).map(c => <DrawerCornerSwap key={`${c.key}:${c.runs}`} mark={c} />)}
    </group>
  );
}

/* ───────── ÇEKMECE: yerleşmiş raylar + yerleştirme akışı (DrawerService 7. bölüm) ─────────
   Ray çifti gövde-yerel matrisle çizilir (rayın sıfırı = demirin en altı, yan panelin iç yüzünde; sağ ray aynadır). Ray hep tipin temsili profilidir.
   Akış: 'pick' — çekmece kapaklarının üstünde tıklanır kutular (1. tık blok, 2. tık tek kapak) · 'setup' — kamera çekmeceye YANDAN bakar
   (kapak solda, arka sağda: kenar çubuğundaki kesitle aynı bakış), görünüm X-ray olur, ray + kasa + delikler hayalet olarak önizlenir.
   Akış kapanınca kamera ve görünüm kipi eski haline döner. */
const FIT_INK = '#ea580c', FIT_BOX = '#0d9488';
/** 3B ÖLÇÜ (sahnenin içinde): `a`–`b` arası ölçü — uzatma çizgileri `off` kadar dışarı taşınır, ölçü çizgisinin ortasında değer rozeti durur.
 *  `onCommit` verilirse rozet TIKLANIR ve değer yerinde yazılır (Enter / dışarı tık = uygula, Esc = vazgeç). `muted` = yalnız bilgi (yazılmaz).
 *  Çizgiler ve rozet her şeyin üstünde çizilir (derinlik testi kapalı). Ana sahne (çekmece yerleştirme) ve ray düzenleyicinin sahnesi ortak kullanır. */
const DIM_INK = '#57534e', DIM_MUTE = '#a39b91';
export function SceneDim({ a, b, off, letter, label, value, text, on, muted, onHover, onCommit, min = -9999, max = 9999, shift = [0, 0], tag, zIndex = [60, 90], labelAlways }: {
  a: Vec3; b: Vec3; off: Vec3; letter?: string; label?: string; value?: number; /** değer yerine yazı */ text?: string; on?: boolean; muted?: boolean;
  onHover?: (h: boolean) => void; onCommit?: (v: number) => void; min?: number; max?: number; /** rozetin ekrandaki kayması (px) */ shift?: [number, number];
  tag?: string; zIndex?: [number, number];
  /** adı her zaman yaz (yalnız üzerine gelince değil) — harfsiz ölçülerde ne ölçüldüğü okunsun */ labelAlways?: boolean;
}) {
  // Yazma kutusu DENETİMSİZDİR (değer DOM'da durur, onayda okunur): rozet drei <Html>'in ayrı React kökünde çizilir — denetimli girişte her tuşta
  // değer bu kökten geri gelene dek eski yazı geri yazılır, hızlı yazılan rakamlar kaybolur.
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLInputElement | null>(null), dropped = useRef(false);
  const p: Vec3 = [a[0] + off[0], a[1] + off[1], a[2] + off[2]], q: Vec3 = [b[0] + off[0], b[1] + off[1], b[2] + off[2]];
  const ol = Math.hypot(off[0], off[1], off[2]) || 1, ex = Math.min(6, ol * 0.25), k = (ol + ex) / ol;
  const pe: Vec3 = [a[0] + off[0] * k, a[1] + off[1] * k, a[2] + off[2] * k], qe: Vec3 = [b[0] + off[0] * k, b[1] + off[1] * k, b[2] + off[2] * k];
  const mid: Vec3 = vmid(p, q);
  const ends = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...p, ...q], 3)); return g; }, [p[0], p[1], p[2], q[0], q[1], q[2]]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => ends.dispose(), [ends]);
  const color = on ? FIT_INK : muted ? DIM_MUTE : DIM_INK, w = on ? 2 : 1.2, order = XRAY_EDGE.order + 8;
  const shown = text ?? (value == null ? '' : String(Math.round(value * 10) / 10));
  const commit = () => {
    const raw = field.current?.value;
    if (!editing || raw == null || dropped.current) return;
    const n = Number(raw.replace(',', '.'));
    setEditing(false);
    if (onCommit && Number.isFinite(n) && raw.trim() !== '') onCommit(Math.min(max, Math.max(min, n)));
  };
  return (
    <>
      <Line points={[a, pe]} color={color} lineWidth={Math.max(0.8, w - 0.5)} transparent opacity={on ? 0.9 : 0.55} depthTest={false} renderOrder={order} raycast={noRaycast} />
      <Line points={[b, qe]} color={color} lineWidth={Math.max(0.8, w - 0.5)} transparent opacity={on ? 0.9 : 0.55} depthTest={false} renderOrder={order} raycast={noRaycast} />
      <Line points={[p, q]} color={color} lineWidth={w} transparent depthTest={false} renderOrder={order + 1} raycast={noRaycast} />
      <points geometry={ends} renderOrder={order + 2} raycast={noRaycast}><pointsMaterial size={on ? 7 : 5.5} sizeAttenuation={false} color={color} depthTest={false} transparent /></points>
      <Html position={mid} center zIndexRange={zIndex} style={{ pointerEvents: 'none' }}>
        <div data-scene-dim={tag} data-on={on ? '' : undefined} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onPointerDown={stopEvent}
          onClick={e => { e.stopPropagation(); if (onCommit && !editing) { dropped.current = false; setEditing(true); } }} title={label ? `${label}${onCommit ? ' — click to type a value' : ''}` : undefined}
          style={{
            transform: `translate(${shift[0]}px, ${shift[1]}px)`, pointerEvents: 'auto', cursor: onCommit ? 'text' : 'default', display: 'inline-flex', alignItems: 'center', gap: 4, height: 20,
            padding: letter ? '0 7px 0 3px' : '0 7px', borderRadius: 999, whiteSpace: 'nowrap', fontFamily: UI_FONT, fontSize: 10.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums',
            background: muted ? 'rgba(255,253,249,0.86)' : '#fffdf9', color: on ? '#9a3412' : muted ? '#8a8378' : '#44403c',
            border: `1px solid ${on ? FIT_INK : muted ? '#e9e4dd' : '#d9d2c7'}`, boxShadow: on ? '0 2px 8px -2px rgba(234,88,12,0.45)' : '0 1px 3px rgba(40,30,20,0.12)',
          }}>
          {letter && <span style={{ width: 14, height: 14, borderRadius: 999, background: on ? FIT_INK : '#44403c', color: '#fff', fontSize: 8.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{letter}</span>}
          {label && (on || muted || labelAlways) && <span style={{ fontWeight: 500, color: on ? '#9a3412' : '#a39b91' }}>{label}</span>}
          {editing ? (
            <input ref={field} autoFocus defaultValue={shown} inputMode="decimal" onFocus={e => e.currentTarget.select()} onBlur={commit}
              onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') commit(); else if (e.key === 'Escape') { dropped.current = true; setEditing(false); } }}
              style={{ width: 44, height: 16, border: 'none', outline: 'none', background: '#fff1e6', borderRadius: 4, textAlign: 'right', font: 'inherit', color: '#9a3412', padding: '0 3px' }} />
          ) : <span>{shown}</span>}
        </div>
      </Html>
    </>
  );
}
function RailPair({ rail, size, rails, color, ghost, holes }: {
  rail: DrawerRail; size: RailSize; rails: DrawerSolve['rails']; /** aksesuar katmanının rengi (yoksa galvaniz) */ color?: string; ghost?: boolean;
  /** dik kanattaki vida delikleri (ray çerçevesinde z = −h.z) — vida başları çizilir */ holes?: DrawerSolve['holes'];
}) {
  // Ray hep tipin temsili profilidir (dik kanat + taşıyıcı + kızak); sıfırı = demirin en altı, yan panelin iç yüzünde.
  // iki rayın sıfırları arası = dolabın iç genişliği: gizli çekmecenin ön parçası iki yandan ortaya uzanır
  const lw = rails.length > 1 ? Math.hypot(rails[1].zero[0] - rails[0].zero[0], rails[1].zero[2] - rails[0].zero[2]) : undefined;
  const mesh = railProfileNow(rail, size.length, rail, lw);
  const mats = useMemo(() => rails.map(r => new THREE.Matrix4().fromArray(r.m)), [rails]);
  const { screws, punched } = useMemo(() => {
    if (ghost || !holes?.length) return { screws: null, punched: null };
    // Vida başı (yassı, Ø8 · 1.6): dik kanadın iç yüzünde, delik ekseninde (ray çerçevesinde X dolabın içine).
    // Zımbalı delik sırası: gerçek dolap profilindeki gibi vida hattında 32'lik ızgara (ilk vidadan) — vidasız olanlar koyu delik olarak görünür.
    const t = RAIL_SHEET, y = holes[0].y, z0 = Math.min(...holes.map(h => h.z));
    const head = holes.map(h => new THREE.CylinderGeometry(4, 4, 1.6, 20).toNonIndexed().rotateZ(Math.PI / 2).translate(t + 0.8, h.y, -h.z));
    const dots: THREE.BufferGeometry[] = [];
    for (let z = z0 % 32 || 32; z <= size.length - 12; z += 32) if (!holes.some(h => Math.abs(h.z - z) < 4)) dots.push(new THREE.CylinderGeometry(2.5, 2.5, 0.12, 16).toNonIndexed().rotateZ(Math.PI / 2).translate(t + 0.06, y, -z));
    const join = (l: THREE.BufferGeometry[]) => { const g = l.length ? mergeGeometries(l, false) : null; l.forEach(p => p.dispose()); return g; };
    return { screws: join(head), punched: join(dots) };
  }, [ghost, holes, size.length]);
  useEffect(() => () => { screws?.dispose(); punched?.dispose(); }, [screws, punched]);
  if (ghost) {
    const mat = <meshStandardMaterial color={FIT_INK} roughness={0.45} metalness={0} side={THREE.DoubleSide} transparent opacity={0.9} depthTest={false} depthWrite={false} />;
    return <>{mats.map((m, k) => <group key={k} matrix={m} matrixAutoUpdate={false}><mesh geometry={mesh.geo} raycast={noRaycast} renderOrder={XRAY_EDGE.order + 2}>{mat}</mesh></group>)}</>;
  }
  const tones: Array<[keyof typeof mesh.tones, MetalKind]> = [['member', 'galv'], ['slide', 'runner'], ['side', 'coat'], ['extra', 'plastic']];
  return (
    <>
      {mats.map((m, k) => (
        <group key={k} matrix={m} matrixAutoUpdate={false}>
          {tones.map(([tone, kind]) => mesh.tones[tone] && (
            <mesh key={tone} geometry={mesh.tones[tone]!} raycast={noRaycast} castShadow receiveShadow>
              <MetalMat kind={kind} color={tone === 'member' ? color : undefined} side={THREE.DoubleSide} />
            </mesh>
          ))}
          {screws && <mesh geometry={screws} raycast={noRaycast} castShadow><MetalMat kind="zinc" /></mesh>}
          {punched && <mesh geometry={punched} raycast={noRaycast}><meshStandardMaterial color="#2f3337" roughness={0.7} metalness={0.2} side={THREE.DoubleSide} /></mesh>}
        </group>
      ))}
    </>
  );
}
/** Gövdeye yerleşmiş çekmecelerin rayları (gövdenin grubunda, gövde-yerel). Panelde ayarı değişmiş (bekleyen) çekmecenin rayı gizlenir (hayaleti çizilir). */
export const DrawerUnitRails: React.FC<{ shape: { id: string } }> = ({ shape }) => {
  const { drawerUnits, drawerRails, accessoryLayers, drawerFit } = useStoreFields('drawerUnits', 'drawerRails', 'accessoryLayers', 'drawerFit');
  useStoreFields('shapes', 'doorGroups', 'drawerBoxes');   // çözüm bunlara bağlı
  const [, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  const units = drawerUnits.filter(u => u.shapeId === shape.id);
  if (!units.length) return null;
  const st = useAppStore.getState();
  const editing = drawerFit && drawerFit.shapeId === shape.id ? new Set(solveDrawerFit(drawerFit, st).filter(r => r.dirty).map(r => r.front.key)) : null;
  return (
    <>
      {units.map(u => {
        if (editing?.has(drawerFrontKey(u.doorGroupId, u.leafId))) return null;
        const s = solveDrawerUnit(u, st), rail = drawerRails.find(r => r.id === u.railId);
        if (!s.ok || !s.size || !rail) return null;
        return <RailPair key={u.id} rail={rail} size={s.size} rails={s.rails} holes={s.holes} color={accessoryLayers.find(l => l.id === rail.layerId)?.color} />;
      })}
    </>
  );
};
/** MENTEŞELER (gövdenin grubunda, gövde-yerel): menteşeli her kapağın TEMSİLİ menteşeleri — tas kapağın içinde, kol + taban bağlandığı parçada
 *  (HingeService çözümü; delikleri motor keser). Frenli menteşenin pistonu turuncu. Menteşe paneli açıkken üzerinde çalışılan kapağınkiler
 *  panellerin üstünde (derinlik testi kapalı) turuncu çizilir; arkasında parça olmayan menteşe kırmızı. */
/** Menteşe tonu → donanım malzemesi. */
const HINGE_MAT: Record<HingeTone, MetalKind> = { metal: 'nickel', dark: 'satin', screw: 'zinc', soft: 'damper' };
const HINGE_TONES: HingeTone[] = ['metal', 'dark', 'screw', 'soft'];
export const DoorHinges: React.FC<{ shape: { id: string } }> = ({ shape }) => {
  const { doorGroups, hinges, hingeFit, accessoryLayers } = useStoreFields('doorGroups', 'hinges', 'hingeFit', 'accessoryLayers');
  useStoreFields('shapes', 'hingeSets', 'lifts');   // çözüm bunlara bağlı
  React.useSyncExternalStore(onLiftModels, liftModelsVersion);
  if (!hinges.length || !doorGroups.some(g => g.shapeId === shape.id)) return null;
  const picked = hingeFit && hingeFit.shapeId === shape.id ? `${hingeFit.groupId}:${hingeFit.pick}` : null;
  return (
    <>
      {bodyHinges(shape.id).flatMap(d => {
        if (d.off || d.error || !d.hinge) return [];
        const on = picked === `${d.groupId}:${d.key}`, layer = accessoryLayers.find(l => l.id === d.hinge!.layerId)?.color;
        return d.items.map(it => {
          const ctx = hingeCtxOf(d, it.soft); if (!ctx) return null;
          const bad = !it.ok;
          // Katlanır mekanizmanın KENDİ menteşesi: örnek DWG'deki üst / ara menteşe modeli (orijin: menteşe ekseni · kapağın arka yüzü · menteşe kenarı).
          const own = d.byLift === 'own' ? liftModel(d.leaf === 1 ? 'foldMid' : 'foldTop') : null;
          if (own && !bad) {
            const o: [number, number, number] = [0, 0, 0], ex: [number, number, number] = [0, 0, 0], ey: [number, number, number] = [0, 0, 0], ez: [number, number, number] = [0, 0, 0];
            o[d.ea] = d.box.min[d.ea] + it.at; o[d.na] = d.inner; o[d.wa] = d.edge; ex[d.ea] = 1; ey[d.na] = -d.ns; ez[d.wa] = -d.ws;
            return (
              <group key={`${d.groupId}:${d.key}:${it.i}`} matrix={new THREE.Matrix4().fromArray(liftModelFrame(o, ex, ey, ez))} matrixAutoUpdate={false}>
                {own.map(m => <mesh key={m.tone} geometry={m.geo} raycast={noRaycast} castShadow={!on} renderOrder={on ? XRAY_EDGE.order + 2 : 0}>
                  {on ? <meshStandardMaterial color="#f59e0b" roughness={0.45} metalness={0} side={THREE.DoubleSide} transparent opacity={0.92} depthTest={false} depthWrite={false} /> : <MetalMat kind={m.tone} side={THREE.DoubleSide} />}</mesh>)}
              </group>
            );
          }
          const mesh = hingeMesh(d.hinge!, ctx);
          // üzerinde çalışılan kapağınkiler turuncu ve panellerin üstünde; yerleşmeyen kırmızı; ötekiler gerçek malzemesiyle (nikel, döküm, çinko)
          const mat = (tone: HingeTone) => (bad || on
            ? <meshStandardMaterial color={bad ? '#dc2626' : tone === 'soft' ? '#ea580c' : '#f59e0b'} roughness={0.45} metalness={0} side={THREE.DoubleSide}
              transparent opacity={bad ? 0.75 : 0.92} depthTest={!on} depthWrite={!on} />
            : <MetalMat kind={HINGE_MAT[tone]} color={tone === 'metal' ? layer : undefined} side={THREE.DoubleSide} />);
          return (
            <group key={`${d.groupId}:${d.key}:${it.i}`} matrix={new THREE.Matrix4().fromArray(hingeMatrix(d, it))} matrixAutoUpdate={false}>
              {HINGE_TONES.map(tone => mesh[tone] && (
                <mesh key={tone} geometry={mesh[tone]!} raycast={noRaycast} castShadow={!on} renderOrder={on ? XRAY_EDGE.order + 2 : 0}>{mat(tone)}</mesh>
              ))}
            </group>
          );
        });
      })}
    </>
  );
};
/** KALKAR KAPAK MEKANİZMALARI (gövdenin grubunda, gövde-yerel): kalkar / katlanır her kapağın TEMSİLİ mekanizması — tipine göre ayrıntılı model
 *  (HingeService.liftMesh: piston · makas · tek kalkar · katlanır), DELİKLERE bağlı: gövde yan paneldeki deliklerin üstünde, kol / piston
 *  kapaktaki bağlantıya uzanır; sağ uçta çerçeve aynalıdır. Kalkar paneli açıkken üzerinde çalışılan kapağınki panellerin üstünde turuncu çizilir. */
export const DoorLifts: React.FC<{ shape: { id: string } }> = ({ shape }) => {
  const { doorGroups, lifts, liftFit, accessoryLayers } = useStoreFields('doorGroups', 'lifts', 'liftFit', 'accessoryLayers');
  useStoreFields('shapes');   // çözüm buna bağlı
  if (!lifts.length || !doorGroups.some(g => g.shapeId === shape.id)) return null;
  const picked = liftFit && liftFit.shapeId === shape.id ? `${liftFit.groupId}:${liftFit.pick}` : null;
  return (
    <>
      {bodyLifts(shape.id).flatMap(d => {
        if (d.off || d.error || !d.lift) return [];
        const on = picked === `${d.groupId}:${d.key}`, layer = accessoryLayers.find(l => l.id === d.lift!.layerId)?.color, kind = d.lift.kind;
        return d.spots.filter(sp => sp.ok && sp.frame).map(sp => {
          const inp = liftInputOf(d, sp); if (!inp) return null;
          const m = liftMesh(kind, inp);
          return (
            <group key={`${d.groupId}:${d.key}:${sp.end}`} matrix={new THREE.Matrix4().fromArray(sp.frame!)} matrixAutoUpdate={false}>
              {(['nickel', 'satin', 'coat', 'zinc'] as const).map(t => m[t] && <mesh key={t} geometry={m[t]!} raycast={noRaycast} castShadow={!on} renderOrder={on ? XRAY_EDGE.order + 2 : 0}>
                {on ? <meshStandardMaterial color={t === 'coat' ? '#fdba74' : '#f59e0b'} roughness={0.45} metalness={0} side={THREE.DoubleSide} transparent opacity={0.92} depthTest={false} depthWrite={false} />
                  : <MetalMat kind={t} color={t === 'nickel' ? layer : undefined} side={THREE.DoubleSide} />}</mesh>)}
            </group>
          );
        });
      })}
    </>
  );
};
/** ASKI APARATLARI (gövdenin grubunda, gövde-yerel): asılı her arkalığın köşelerindeki TEMSİLİ aparat — Goker'in örnek DWG modelleri
 *  (HangerService.hangerModel: iç · dış), çözümün verdiği çerçevede; sağ uçta aynalı. Askı paneli açıkken o arkalığınkiler panellerin üstünde
 *  turuncu çizilir (dış tip arkalığın arkasında kaldığı için içeriden böyle görünür). */
export const BackHangers: React.FC<{ shape: { id: string } }> = ({ shape }) => {
  const { backGroups, hangers, hangerFit, accessoryLayers } = useStoreFields('backGroups', 'hangers', 'hangerFit', 'accessoryLayers');
  useStoreFields('shapes');   // çözüm buna bağlı
  if (!hangers.length || !backGroups.some(g => g.shapeId === shape.id && g.hanger)) return null;
  return (
    <>
      {bodyHangers(shape.id).flatMap(b => {
        if (!b.on || b.error || !b.hanger) return [];
        const on = hangerFit?.groupId === b.groupId, layer = accessoryLayers.find(l => l.id === b.hanger!.layerId)?.color, parts = hangerModel(b.hanger.kind);
        return b.spots.filter(sp => sp.ok && sp.frame).map(sp => (
          <group key={`${b.groupId}:${sp.key}`} matrix={new THREE.Matrix4().fromArray(sp.frame!)} matrixAutoUpdate={false}>
            {parts.map((m, i) => <mesh key={m.tone} geometry={m.geo} raycast={noRaycast} castShadow={!on} renderOrder={on ? XRAY_EDGE.order + 2 : 0}>
              {on ? <meshStandardMaterial color={m.tone === 'shell' ? '#fdba74' : '#f59e0b'} roughness={0.45} metalness={0} side={THREE.DoubleSide} transparent opacity={0.92} depthTest={false} depthWrite={false} />
                : <MetalMat kind={HANGER_MAT[m.tone].kind} color={i === 0 && layer ? layer : HANGER_MAT[m.tone].color} side={THREE.DoubleSide} />}</mesh>)}
          </group>
        ));
      })}
    </>
  );
};
/** KULPLAR (gövdenin grubunda, gövde-yerel): kulbu olan her kapağın / çekmece önünün DIŞ yüzünde kulp modeli — temsili ağ ya da içe aktarılan
 *  dosya (HingeService çözümü; delikleri motor keser). Kulp paneli açıkken üzerinde çalışılan kapağınki turuncu ve panellerin üstünde çizilir. */
export const DoorHandles: React.FC<{ shape: { id: string } }> = ({ shape }) => {
  const { doorGroups, handles, accessoryLayers } = useStoreFields('doorGroups', 'handles', 'accessoryLayers');
  useStoreFields('shapes', 'handlePlaces', 'accessoryModels');   // çözüm bunlara bağlı
  const [, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  if (!handles.length || !doorGroups.some(g => g.shapeId === shape.id)) return null;
  return (
    <>
      {bodyHandles(shape.id).flatMap(d => {
        const h = d.handle; if (d.error || !h) return [];
        const own = h.kind === 'model' && h.modelId ? accessoryGeometryNow(h.modelId) : null, geo = h.kind === 'model' ? own?.geo : handleRepMesh(h);
        if (!geo) return [];
        const layer = accessoryLayers.find(l => l.id === h.layerId)?.color;
        return d.spots.filter(sp => !sp.error).map(sp => {
          const m = new THREE.Matrix4().fromArray(handleMatrix(d, sp));
          if (own) m.multiply(handleModelMatrix(h, own.size));
          return (
            <mesh key={`${d.groupId}:${d.key}:${sp.point}`} geometry={geo} matrix={m} matrixAutoUpdate={false} raycast={noRaycast} castShadow>
              <MetalMat kind="nickel" color={layer} side={THREE.DoubleSide} />
            </mesh>
          );
        });
      })}
    </>
  );
};
/** SAHNE AKSESUARLARI (gövdenin grubunda, gövde-yerel — ItemService): dolabın içine yerleşmiş parçalar (askı borusu, fırın, LED, kaşıklık …) ve
 *  aksesuarın kendi gövdesindeki parça (bulaşık makinesi, tablo …). Model ağı ya da temsili biçim; seçili parça turuncu çerçeveli. Tıklanmaz —
 *  seçim Items.ItemSceneLayer'da hesapla yapılır (kapak kapalıyken dolabın seçilmesi bozulmasın). */
const ITEM_COLOR = '#b8bcc2';
/** Modelin kendi malzemesinin SAHNE kopyası: donanım metalleriyle aynı stüdyoyu yansıtır (parlak cam / inox düz gri kalmasın). Dokular ortaktır;
 *  katalog resimleri ve render kipi asıl malzemeyi okur. */
const _litMats = new WeakMap<THREE.Material, THREE.Material>();
function litMat(m: THREE.Material, env: THREE.Texture): THREE.Material {
  let c = _litMats.get(m) as THREE.MeshStandardMaterial | undefined;
  if (!c) { c = m.clone() as THREE.MeshStandardMaterial; _litMats.set(m, c); }
  if (c.envMap !== env) { c.envMap = env; c.envMapIntensity = 0.75; c.needsUpdate = true; }
  return c;
}
export const BodyItems: React.FC<{ shape: Shape }> = ({ shape }) => {
  const { accessoryLayers } = useStoreFields('accessoryLayers', 'drawerUnits', 'drawerBoxes', 'accessoryModels', 'doorGroups');   // çekmece yuvası / model kaydı bunlara bağlı
  const picked = useItems(s => s.picked), env = useMetalEnv();
  const [, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  return (
    <>
      {bodyItemsOf(shape).map(it => {
        const s = solveItem(shape, it), parts = s ? itemParts(it.def, s.size) : null;
        if (!s || !parts) return null;
        const color = it.def.color ?? accessoryLayers.find(l => l.id === it.def.layerId)?.color ?? ITEM_COLOR, on = picked?.id === it.id && picked.shapeId === shape.id;
        return (
          <group key={it.id} name={`item-${it.id}`}>
            {parts.map(p => p.mats && !it.def.color && !it.def.layerId ? (
              <mesh key={`${p.key}-own`} geometry={p.geo} material={p.mats.map(m => litMat(m, env))} matrix={new THREE.Matrix4().multiplyMatrices(s.m, p.m)} matrixAutoUpdate={false} raycast={noRaycast} castShadow receiveShadow dispose={null} />
            ) : (
              <mesh key={p.key} geometry={p.geo} matrix={new THREE.Matrix4().multiplyMatrices(s.m, p.m)} matrixAutoUpdate={false} raycast={noRaycast} castShadow receiveShadow>
                <meshStandardMaterial color={color} roughness={0.5} metalness={0.25} side={THREE.DoubleSide} />
              </mesh>
            ))}
            {on && <Line points={boxEdgePoints(s.box.min, s.box.max)} segments color={FIT_INK} lineWidth={2.2} depthTest={false} renderOrder={XRAY_EDGE.order} raycast={noRaycast} />}
          </group>
        );
      })}
    </>
  );
};
/** Akışta seçili çekmece kapağının sahnedeki işareti: turuncu saydam kutu + kenar çizgileri (tıklanmaz; seçim kapak kartının önizlemesinde). */
function DrawerFrontMark({ front }: { front: DrawerFrontInfo }) {
  const b = front.box, g = 1.2;
  const size: Vec3 = [b.max[0] - b.min[0] + g, b.max[1] - b.min[1] + g, b.max[2] - b.min[2] + g], mid: Vec3 = vmid(b.min, b.max);
  const edges = useMemo(() => boxEdgePoints(b.min as Vec3, b.max as Vec3), [b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2]]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <mesh position={mid} renderOrder={XRAY_EDGE.order - 1} raycast={noRaycast}>
        <boxGeometry args={size} />
        <meshBasicMaterial color={FIT_INK} transparent opacity={0.3} depthWrite={false} />
      </mesh>
      <Line points={edges} segments color={FIT_INK} lineWidth={2.4} depthTest={false} renderOrder={XRAY_EDGE.order} raycast={noRaycast} />
    </>
  );
}
/** Önizleme: bir çekmecenin ray çifti + kasanın kutusu + vida delikleri (hepsi panellerin üstünde, derinlik testi kapalı). */
function DrawerFitGhost({ solve, rail }: { solve: DrawerSolve; rail: DrawerRail }) {
  const bx = solve.box, edges = useMemo(() => (bx ? boxEdgePoints(bx.min, bx.max) : []), [bx]);
  const holes = useMemo(() => {
    if (!solve.size) return [] as Array<{ p: Vec3; q: THREE.Quaternion; r: number }>;
    return solve.rails.flatMap(r => solve.holes.map(h => ({
      p: [r.zero[0] - r.ez[0] * h.z, r.zero[1] + h.y, r.zero[2] - r.ez[2] * h.z] as Vec3,
      q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...r.ex)), r: Math.max(2, h.diameter / 2),
    })));
  }, [solve]);
  if (!bx || !solve.size) return null;
  const size: Vec3 = [bx.max[0] - bx.min[0], bx.max[1] - bx.min[1], bx.max[2] - bx.min[2]], mid: Vec3 = vmid(bx.min, bx.max);
  return (
    <>
      <mesh position={mid} raycast={noRaycast} renderOrder={XRAY_EDGE.order + 1}><boxGeometry args={size} /><meshBasicMaterial color={FIT_BOX} transparent opacity={0.16} depthWrite={false} depthTest={false} /></mesh>
      <Line points={edges} segments color={FIT_BOX} lineWidth={1.8} depthTest={false} renderOrder={XRAY_EDGE.order + 2} raycast={noRaycast} />
      <RailPair rail={rail} size={solve.size} rails={solve.rails} ghost />
      {holes.map((h, i) => (
        <mesh key={i} position={h.p} quaternion={h.q} raycast={noRaycast} renderOrder={XRAY_EDGE.order + 4}>
          <ringGeometry args={[h.r * 0.55, h.r + 1.2, 20]} /><meshBasicMaterial color="#1c1917" side={THREE.DoubleSide} depthTest={false} transparent />
        </mesh>
      ))}
    </>
  );
}
/** ÇEKMECE PANELİNİN SAHNEDEKİ EŞLİKÇİSİ: iş kapak kartının yanındaki panelde yürür (seçim, yan görünüş ve ölçüler orada — tek yer). Sahne
 *  yerinden OYNAMAZ (kamera dönmez, görünüm kipi değişmez); yalnız seçili kapakları vurgular ve BEKLEYEN (yeni / değişmiş) çekmecelerin ray +
 *  kasa hayaletini panellerin üstüne çizer. */
function DrawerFitLayer() {
  const { drawerFit: fit, shapes, drawerRails } = useStoreFields('drawerFit', 'shapes', 'drawerRails');
  useStoreFields('doorGroups', 'drawerUnits', 'drawerBoxes', 'virtualFaces');
  const [, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  const parent = fit ? shapeById(fit.shapeId, shapes) : undefined;
  if (!fit || !parent) return null;
  const st = useAppStore.getState();
  const picked = new Set(fit.picks.map(p => drawerFrontKey(p.groupId, p.leafId))), fronts = fitFrontsOf(fit, st).filter(f => picked.has(f.key));
  return (
    <group position={parent.position} rotation={parent.rotation} scale={parent.scale}>
      {fronts.map(f => <DrawerFrontMark key={f.key} front={f} />)}
      {solveDrawerFit(fit, st).map(({ front, plan, solve, dirty }) => {
        const rail = drawerRails.find(r => r.id === plan.railId);
        return dirty && solve.ok && rail ? <DrawerFitGhost key={front.key} solve={solve} rail={rail} /> : null;
      })}
    </group>
  );
}

/** Çizim tamponu KORUNMAZ (preserveDrawingBuffer: false): korunan tampon her karede fazladan kopya + tam ekran bellek demekti. Tuvalin
 *  görüntüsü gereken yer (çekmece atölyesinin arka planı) `canvasSnapshot` ile hemen önce bir kez çizdirir. */
const GL_OPTS = { antialias: true, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' } as const;
/** Ana ışık. GÖLGE yalnız dolu (solid) görünümde: X-ray / tel kafeste saydam paneller ve donanım zemine gereksiz gölge düşürmesin. */
function ShadowLight() {
  const vm = useAppStore(s => s.viewMode), solid = vm === ViewMode.SOLID || vm === ViewMode.RENDER;
  return (
    <directionalLight position={[1500, 2500, 1500]} intensity={4.8} castShadow={solid}
      shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-bias={-0.0005}
      shadow-camera-far={15000} shadow-camera-left={-3000} shadow-camera-right={3000}
      shadow-camera-top={3000} shadow-camera-bottom={-3000} />
  );
}
/* ───────── METAL MALZEME (menteşe, ray, vida) ─────────
   Metal (metalness 1) yüzey rengini YANSIMADAN alır: sahnede ortam haritası yoksa gri plastik gibi düz görünür. Bu yüzden donanım malzemeleri
   ortak bir STÜDYO ortamı yansıtır (çizici başına bir kez PMREM; panellerin malzemesi değişmez). three'nin RoomEnvironment'i koyu duvarlı bir
   oda: bu açık tonlu sahnede metal neredeyse siyah yansıyordu. Stüdyo: üstü beyaz, ufku sıcak açık, altı koyulaşan kubbe + yumuşak ışık
   panoları (üst, ana, dolgu, arka şerit) — ürün fotoğrafındaki gibi parlak-koyu geçişler metali "metal" gösterir. */
function studioEnvScene(): THREE.Scene {
  const sc = new THREE.Scene(), dome = new THREE.SphereGeometry(10, 48, 24), pos = dome.getAttribute('position'), col: number[] = [];
  const top = new THREE.Color('#ffffff'), hor = new THREE.Color('#e7e3dc'), low = new THREE.Color('#77726b'), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 10;
    if (y >= 0) c.copy(hor).lerp(top, Math.pow(y, 0.7)); else c.copy(hor).lerp(low, Math.min(1, -y * 1.6));
    col.push(c.r, c.g, c.b);
  }
  dome.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  sc.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const box = (w: number, h: number, at: Vec3, k: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide }));
    m.position.set(...at); m.lookAt(0, 0, 0); sc.add(m);
  };
  box(9, 5, [0, 8.5, 0.5], 3.2);       // üst
  box(4, 6, [6.5, 3.5, 5.5], 4.2);     // ana (sağ ön)
  box(3, 5, [-7.5, 2.5, 3], 1.8);      // dolgu (sol)
  box(10, 0.9, [0, 3, -8.5], 3.6);     // arka şerit (kenar parlaması)
  return sc;
}
const _metalEnv = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();
function useMetalEnv(): THREE.Texture {
  const gl = useThree(s => s.gl);
  return useMemo(() => {
    let t = _metalEnv.get(gl);
    if (!t) {
      const pm = new THREE.PMREMGenerator(gl), studio = studioEnvScene();
      t = pm.fromScene(studio, 0.02).texture;
      pm.dispose();
      studio.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
      _metalEnv.set(gl, t);
    }
    return t;
  }, [gl]);
}
/** Donanım yüzeyleri: nikel kaplama (menteşe kolu / tas) · saten döküm (taban) · çinko (vida, pim) · galvaniz (ray profili) · kızak ·
 *  toz boya (metal çekmece yanağı) · plastik (tutucu). */
const METAL = {
  // Gri tonlar (Goker: "ray ve menteşe renkleri daha grimsi olsun"): parlak beyazımsı nikel yerine orta gri çelik; yansıma biraz kısık, sert parlama az.
  nickel: { color: '#9ea3a8', roughness: 0.28, metalness: 1, env: 0.85 },
  satin: { color: '#878c92', roughness: 0.42, metalness: 1, env: 0.8 },
  zinc: { color: '#a8a7a2', roughness: 0.24, metalness: 1, env: 0.9 },
  galv: { color: '#959ba1', roughness: 0.36, metalness: 1, env: 0.85 },
  runner: { color: '#7b8188', roughness: 0.42, metalness: 1, env: 0.8 },
  coat: { color: '#a9acaf', roughness: 0.52, metalness: 0.4, env: 0.8 },
  plastic: { color: '#4e5156', roughness: 0.6, metalness: 0, env: 0.6 },
  damper: { color: '#ea580c', roughness: 0.45, metalness: 0.1, env: 0.7 },
} as const;
export type MetalKind = keyof typeof METAL;
/** Ortam yansımalı donanım malzemesi. `color` verilirse (aksesuar katmanının rengi) tonun rengi yerine geçer, metal özellikleri kalır. */
export function MetalMat({ kind, color, ...rest }: { kind: MetalKind; color?: string } & Omit<ThreeElements['meshStandardMaterial'], 'color'>) {
  const env = useMetalEnv(), m = METAL[kind];
  return <meshStandardMaterial color={color ?? m.color} roughness={m.roughness} metalness={m.metalness} envMap={env} envMapIntensity={m.env} {...rest} />;
}
/** Çekmece kasalarının çizim grubunda "düzeltme yok" (paylaşılan, değiştirilmez). */
const IDENTITY_M4 = new THREE.Matrix4();
/** Kapak formunun kabartma katmanı: yalnız ekranda (render kipi ve seçim konturu saymaz). */
const FORM_RELIEF_UD = { formRelief: true };
const FORM_LINE_UD = { rtFine: true };

/** SAHNEDEKİ ŞEKİLLER — tuvalin İÇİNDE, depoyu kendisi dinler: dışarıdaki Scene bileşeni tuvale bir commit geç ulaşır; çekmece kasasının
 *  çizim düzeltmesi (grup matrisi) panelin kendi konumuyla (PanelDrawing, depodan) AYNI commit'te değişmeli — yoksa motor çalışırken kasa
 *  kapaktan taşıp geri gelir. */
function SceneShapes({ controlsRef }: { controlsRef: React.ComponentProps<typeof ShapeWithTransform>['orbitControlsRef'] }) {
  const { shapes, selectedShapeId } = useStoreFields('shapes', 'selectedShapeId');
  // Çekmece atölyesinde "Door" gizliyse kapağın VF'si (panel çizilmez; kasa ayarı ve tabanın kanalı aynen kalır).
  const hiddenDoorVf = useAppStore(s => {
    const e = s.drawerEdit; if (!e) return null;
    // Standart / sink kasada kapak dolabın kapağının temsilidir: panel olarak hiç çizilmez (atölye katmanı ayrı renkte çizer); kilerde gizlenebilir.
    const standIn = ((s.shapes.find(x => x.id === e.shapeId)?.parameters?.drawerBox as { kind?: string } | undefined)?.kind ?? 'standard') !== 'pantry';
    return standIn || !s.drawerDoorShown ? s.virtualFaces.find(f => f.shapeId === e.shapeId && f.drawerPart === 'door')?.id ?? null : null;
  });

  // Dolaba yerleşmiş kasaların temsili kapakları çizilmez (yerlerinde dolabın gerçek çekmece kapağı durur).
  const unitDoorKey = useAppStore(s => (s.drawerUnits.length ? [...unitStandInDoorVfs(s)].join('|') : ''));
  const unitDoors = useMemo(() => new Set(unitDoorKey ? unitDoorKey.split('|') : []), [unitDoorKey]);
  // Çekmece kasaları çözümlerinin yerinde / ölçüsünde çizilir; kurulumu süren kasanın yerine bitmiş eski hali (DrawerService › GÖRÜNÜM).
  useStoreFields('drawerUnits', 'drawerBoxes', 'drawerRails', 'doorGroups', 'virtualFaces');
  useDrawerFreeze(x => x.v);
  const drawerView = drawerDisplay();

  // Çekmece kasasının gövdesi ve panelleri bir grubun içinde (anahtar = şeklin kimliği, düzeltme yokken birim matris): kurulum biterken
  // donmuş kopyadan gerçeğe aynı anahtarla geçilir — bileşen yeniden kurulmaz, giriş animasyonu oynamaz.
  const isDrawerBody = (id: string | undefined) => !!id && (drawerView.hidden.has(id) || drawerView.fix.has(id) || !!shapeById(id, shapes)?.parameters?.drawerUnitId);
  const wrap = (id: string, m: THREE.Matrix4 | null | undefined, el: React.ReactNode) => (
    <group key={id} matrix={m ?? IDENTITY_M4} matrixAutoUpdate={false}>{el}</group>
  );
  const hiddenAll = useAppStore(s => s.sceneHidden);   // çizim açılıyor
  const formShop = useForms(s => !!s.edit);   // kapak formu atölyesi: kullanıcının sahnesi depoda durur, çizilmez (DoorFormsView)
  if (hiddenAll || formShop) return null;
  const items: React.ReactNode[] = shapes.map(shape => {
    const isSel = selectedShapeId === shape.id;
    if (shape.type === 'panel' && hiddenDoorVf && shape.parameters?.virtualFaceId === hiddenDoorVf) return null;   // çekmece atölyesi: kapak gizli
    if (shape.type === 'panel' && unitDoors.size && unitDoors.has(shape.parameters?.virtualFaceId)) return null;
    const host = shape.type === 'panel' ? String(shape.parameters?.parentShapeId ?? '') : shape.id;
    const drawer = isDrawerBody(host) ? host : null;
    if (drawer && drawerView.hidden.has(drawer)) return null;
    const el = shape.type === 'panel' ? <PanelDrawing shape={shape} isSelected={isSel} />
      : <ShapeWithTransform shape={shape} isSelected={isSel} orbitControlsRef={controlsRef} />;
    if (drawer) return wrap(shape.id, drawerView.fix.get(drawer), el);
    return shape.type === 'panel' ? <PanelDrawing key={shape.id} shape={shape} isSelected={isSel} /> : <React.Fragment key={shape.id}>{el}</React.Fragment>;
  });
  const live = new Set(shapes.map(x => x.id));
  for (const f of drawerView.frozen) {
    if (live.has(f.shape.id) && !drawerView.hidden.has(String(f.shape.parameters?.parentShapeId ?? ''))) continue;   // gerçek hali zaten çiziliyor
    items.push(wrap(f.shape.id, f.fix, <PanelDrawing shape={f.shape} isSelected={false} />));
  }
  return <>{items}</>;
}

// ═════════════════════════════════════════════════ ODAK (tek modül + flu sahne) ═════════════════════════
/* Goker, 22 Ara 2026: "çift tık yapınca … diğer sahnedeki diğer şeyleri izole et ama efektli, soft bir geçişi olsun, arka planı da flu olsun, tam
   dolaba odaklanayım". Ana tuvali her zaman MainPass çizer (öncelik 1; görünüş küpü 2'de üstüne basar, render kipinde yerini RenderLayer alır).
     ODAK YOK   tek geçiş, eskisiyle aynı.
     ODAK       1 arka plan (öteki modüller, mekân, zemin gölgesi) küçük bir dokuya, derinliğiyle birlikte çizilir → MERCEK bulanıklığı + loş ışık
                2 bulanık resim ekrana, üstüne yalnız odaktaki modül (ve onun araçları) tam keskinlikte — önünde duran şeyler onu ÖRTMEZ.
                Her şey bir kez çizilir: çizim yükü odaksız sahneyle aynı.
     GEÇİŞ      ~0,5 sn, yalnız o sürede sahnenin olağan hali de çizilir ve odaklı görüntüyle çapraz karışır (modül ikisinde de aynı yerde → kımıldamaz).
   MERCEK (Goker, 22 Ara 2026: "sanki kamera arka planı fokuslayamamış gibi"): buğulu cam gibi yayılan Gauss yerine objektifin daire biçimli
   dağılımı; ışık doğrusal uzayda toplanır, modülün odak düzleminden uzaklaştıkça daire büyür.
   VURGU (Goker, 22 Ara 2026: "bembeyaz dolap parlıyor, onu istemiyorum; seçili modülü farklı şekilde vurgula … yoğunluğunu bir slider ve içindeki
   değer kutucuğu ile revize et, en son değerde kalsın"): modül karanlık zeminde parlatılarak DEĞİL, arka plan geri çekilerek ayrılır — flu, soluk,
   yalnız hafifçe loş; modülün çevresine yumuşak bir ayrılma gölgesi düşer (modülün silüeti küçük bir maskeye çizilip yumuşatılır). Hepsinin gücü
   tek değerdir: `focusLevel` 1…100 (FocusControl: kaydırıcı + değer kutusu; saklanır).
   TAM SAHNE  F9 / düğme (`focusBlur`) ya da kaydırıcı 0: modül düzenlemesi açık kalır, sahnenin gerisi yerinde ve net çizilir; tıklama yine yalnız modülde.
   İZOLE  Shift+F9 / düğme (`focusSolo`, Goker, 22 Ara 2026: "focus yanına bir düğme koy her şeyi izole etsin sadece seçili olan kalsın"): arka plan sahnenin
              boş rengine yumuşakça erir; geçiş bitince yalnız modül, tek geçişte çizilir (öteki modüllerin gölgesi de kalkar).
   Dokular yalnız odaktayken vardır; çıkınca bırakılır. Tıklama: odakta arka plandaki nesneler olay almaz (R3F `events.filter`). */
const FOCUS = { ms: 520, camMs: 720, /** odaktaki modülün ekranda bırakacağı pay */ pad: 1.24, /** modülle aynı uzaklıktaki komşunun payı (0…1) */ near: 0.6,
  // Aşağıdakiler vurgu 100 iken; `focusLevel` ile doğrusal ölçeklenir.
  /** dağılma dairesi (yarıçap / tuval yüksekliği) */ blur: 0.021, /** arka planın kalan ışığı */ light: [0.74, 0.735, 0.72], /** renk solması */ fade: 0.4,
  /** köşelerde ek kararma */ vignette: 0.12, /** ayrılma gölgesi: koyuluk · yarıçap ve aşağı kayma (tuval yüksekliğine oran) */ halo: 0.44, haloR: 0.02, haloDrop: 0.006 } as const;
interface FocusTargets { full: THREE.WebGLRenderTarget | null; bg: THREE.WebGLRenderTarget; a: THREE.WebGLRenderTarget; b: THREE.WebGLRenderTarget; m: THREE.WebGLRenderTarget; tiny: THREE.WebGLRenderTarget }
/** Sketch sürerken (Focus / Isolate): keskin kalan "modül" yerine çizimin kendisi — `own`: çizilen yüzün modülü (serbest çizimde boş). */
const SKETCH_FX = '@sketch';
const focusFx = { own: new Set<string>(), id: null as string | null, k: 0, /** izole oranı (0…1) */ s: 0, /** gölge haritası yalnız modülle çizildi */ alone: false, t: 0, bg: new Set<THREE.Object3D>(), mod: [] as THREE.Object3D[] };
/* DÖNDÜRME ≠ TIKLAMA (Goker, 22 Ara 2026: "panel moduna geçince … basılı tutuyorsam farenin sol tıkıyla paneli seçme, döndürme hareketi yaptığını
   ayrıştır"). Tarayıcı, sürükleyip bıraktıktan sonra da `click` yollar → döndürme biterken imlecin altındaki panel seçiliyordu. Tuvalde basılan fare
   birkaç pikselden fazla oynarsa ya da (Panel kipinde) uzun basılırsa bu bir kamera hareketidir: bırakılana dek sahne nesneleri olay almaz (ne seçim ne
   üzerine gelme vurgusu). Tutamaklar / kendi sürüklemesini yapan araçlar işaretçiyi yakalar ya da pencereyi dinler: etkilenmez. */
const PRESS = { on: false, turned: false, x: 0, y: 0, t: 0, slop: 4 };
const PRESS_SLOP = 4, PRESS_SLOP_TOUCH = 10, PRESS_HOLD_MS = 450;
function watchPress(canvas: HTMLCanvasElement): () => void {
  let clear = 0;
  return listen(window, {
    pointerdown: (e: PointerEvent) => {
      clearTimeout(clear);
      Object.assign(PRESS, { on: e.target === canvas, turned: false, x: e.clientX, y: e.clientY, t: e.timeStamp, slop: e.pointerType === 'touch' ? PRESS_SLOP_TOUCH : PRESS_SLOP });
    },
    pointermove: (e: PointerEvent) => { if (PRESS.on && !PRESS.turned && Math.hypot(e.clientX - PRESS.x, e.clientY - PRESS.y) > PRESS.slop) PRESS.turned = true; },
    pointerup: (e: PointerEvent) => {
      if (!PRESS.on) return;
      PRESS.on = false;
      // Uzun basış = "seçme" yalnız panel SEÇERKEN; yüz / hacim seçen araç açıkken ağır tıklayan kullanıcının tıkı da tıktır.
      const st = useAppStore.getState(), picking = st.raycastMode || !!st.volumePickMode || st.doorPickMode || st.backPickMode || st.plinthPickMode || st.faceExtrudeMode;
      if (st.panelSelectMode && !picking && e.timeStamp - PRESS.t > PRESS_HOLD_MS) PRESS.turned = true;
      clear = window.setTimeout(() => { PRESS.turned = false; pressRelease(); }, 60);   // `click` bırakmanın hemen ardından gelir; sonra üzerine gelme yine çalışsın
    },
    pointercancel: () => { PRESS.on = false; PRESS.turned = false; pressRelease(); },
  }, true);
}
/** Doku tuvalle AYNI görüntüyü tutsun: three, "XR hedefi" işaretli dokuya tuvaldeki gibi ton eşlemeli + sRGB yazar (yoksa renkler kayardı).
 *  Aynı gölgelendirici programları kullanılır → odağa girerken derleme beklemesi yok. */
function screenTarget(w: number, h: number, samples: number): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(w, h, { samples, colorSpace: THREE.SRGBColorSpace, generateMipmaps: false });
  t.texture.internalFormat = 'RGBA8';
  (t as THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
  return t;
}
const plainTarget = (w: number, h: number) => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: false });
/** Arka plan dokusu: derinliği de okunur (odak düzlemine uzaklık). Kenar yumuşatmalı: az flu kalan yakın komşuda (ve düşük vurguda) küçük
 *  dokunun pikselleri basamak basamak görünmesin. */
function depthTarget(w: number, h: number): THREE.WebGLRenderTarget {
  const t = screenTarget(w, h, 4);
  t.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
  return t;
}
/** Tam ekran geçişler: mercek (daire biçimli dağılma; a = daire boyu) · dolgu (örnek aralarını kapatır) · yumuşatma (silüet maskesi → ayrılma gölgesi) ·
 *  karışım (arka planı geri çekip ya da saydam basma). */
const focusQuad = (() => {
  let made: { scene: THREE.Scene; cam: THREE.OrthographicCamera; mesh: THREE.Mesh; lens: THREE.ShaderMaterial; fill: THREE.ShaderMaterial; soft: THREE.ShaderMaterial; mix: THREE.ShaderMaterial } | null = null;
  return () => {
    if (made) return made;
    const vs = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', flags = { depthTest: false, depthWrite: false, toneMapped: false };
    const lens = new THREE.ShaderMaterial({ ...flags, vertexShader: vs,
      uniforms: { t: { value: null }, z: { value: null }, px: { value: new THREE.Vector2() }, r: { value: 0 }, nf: { value: new THREE.Vector2() }, ortho: { value: 0 }, focus: { value: new THREE.Vector2() }, near: { value: FOCUS.near } },
      fragmentShader: `uniform sampler2D t; uniform highp sampler2D z; uniform vec2 px, nf, focus; uniform float r, ortho, near; varying vec2 v;
        float dist(vec2 p){ float d = texture2D(z, p).r; return ortho > 0.5 ? mix(nf.x, nf.y, d) : nf.x * nf.y / (nf.y - d * (nf.y - nf.x)); }
        float coc(float d){ return r * mix(near, 1.0, smoothstep(0.0, 1.0, (abs(d - focus.x) - focus.y * 0.5) / (focus.y * 3.0))); }
        void main(){
          float d0 = dist(v), c0 = coc(d0), w = 1.0, a = 0.0; vec3 s = pow(texture2D(t, v).rgb, vec3(2.2));
          for (int i = 1; i < 56; i++) {
            float q = sqrt(float(i) / 55.0) * r; a += 2.39996323;
            vec2 p = v + vec2(cos(a), sin(a)) * q * px;
            float d = dist(p), c = coc(d); if (d > d0) c = min(c, c0);   // arkadaki, öndekinin üstüne taşmaz
            float k = smoothstep(q - 0.75, q + 0.75, c);
            s += pow(texture2D(t, p).rgb, vec3(2.2)) * k; w += k;
          }
          gl_FragColor = vec4(pow(s / w, vec3(1.0 / 2.2)), c0 / max(r, 0.001)); }` });
    const fill = new THREE.ShaderMaterial({ ...flags, uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, r: { value: 0 } }, vertexShader: vs,
      fragmentShader: `uniform sampler2D t; uniform vec2 px; uniform float r; varying vec2 v;
        void main(){ vec4 c = texture2D(t, v); vec2 q = px * r * c.a * 0.2; vec3 s = c.rgb * 2.0;
          s += texture2D(t, v + vec2(q.x, 0.0)).rgb + texture2D(t, v - vec2(q.x, 0.0)).rgb + texture2D(t, v + vec2(0.0, q.y)).rgb + texture2D(t, v - vec2(0.0, q.y)).rgb;
          q *= 0.7071;
          s += texture2D(t, v + q).rgb + texture2D(t, v - q).rgb + texture2D(t, v + vec2(q.x, -q.y)).rgb + texture2D(t, v + vec2(-q.x, q.y)).rgb;
          gl_FragColor = vec4(s / 10.0, 1.0); }` });
    const soft = new THREE.ShaderMaterial({ ...flags, uniforms: { t: { value: null }, d: { value: new THREE.Vector2() } }, vertexShader: vs,
      fragmentShader: `uniform sampler2D t; uniform vec2 d; varying vec2 v;
        void main(){ float a = texture2D(t, v).a * 0.2042;
          a += (texture2D(t, v + d * 0.25).a + texture2D(t, v - d * 0.25).a) * 0.1802;
          a += (texture2D(t, v + d * 0.5).a + texture2D(t, v - d * 0.5).a) * 0.1238;
          a += (texture2D(t, v + d * 0.75).a + texture2D(t, v - d * 0.75).a) * 0.0663;
          a += (texture2D(t, v + d).a + texture2D(t, v - d).a) * 0.0276;
          gl_FragColor = vec4(a); }` });
    // w = kalan ışık · g = (renk doygunluğu, köşe kararması, gölge koyuluğu) · h = yumuşatılmış silüet (alfa), ho = gölgenin kayması
    const mix = new THREE.ShaderMaterial({ ...flags, transparent: true, vertexShader: vs,
      uniforms: { s: { value: 0 }, c0: { value: new THREE.Vector3(1, 1, 1) }, t: { value: null }, h: { value: null }, o: { value: 1 }, k: { value: 0 }, w: { value: new THREE.Vector3(1, 1, 1) }, g: { value: new THREE.Vector3(1, 0, 0) }, ho: { value: new THREE.Vector2() } },
      fragmentShader: `uniform sampler2D t, h; uniform float o, k, s; uniform vec3 w, g, c0; uniform vec2 ho; varying vec2 v;
        float n(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){ vec3 c = texture2D(t, v).rgb, d = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, g.x) * w;
          d *= 1.0 - g.y * smoothstep(0.25, 0.75, length(v - 0.5));
          if (g.z > 0.0) d *= 1.0 - g.z * smoothstep(0.0, 0.85, texture2D(h, v + ho).a);
          d = mix(d, c0, s);
          gl_FragColor = vec4(mix(c, d, k) + (n(gl_FragCoord.xy) - 0.5) / 255.0, o); }` });   // taneleme: yumuşak geçişte bant izi kalmasın
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    const mesh = new THREE.Mesh(tri, mix), scene = new THREE.Scene();
    mesh.frustumCulled = false; scene.add(mesh);
    made = { scene, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mesh, lens, fill, soft, mix };
    return made;
  };
})();
/** Renk → dokuya / tuvale yazılacak sRGB sayıları (doğrusal bileşen olarak): "XR hedefi"nde arka plan rengi dönüştürülmeden basılır. */
const encoded = (c: THREE.Color): THREE.Color => { const v = c.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace); return new THREE.Color().setRGB(v.r, v.g, v.b, THREE.LinearSRGBColorSpace); };
/** Sahnenin en üst düğümü hangi şeklin (`shape-<id>`; çekmece kasası bir sarmalayıcının içinde). */
const rootShape = (o: THREE.Object3D): string | null => {
  const n = o.name.startsWith('shape-') ? o.name : o.children.find(c => c.name.startsWith('shape-'))?.name;
  return n ? n.slice(6) : null;
};
/** Üst düzey düğümleri ayırır: modülün kendisi · arka plan · (geri kalanı araçlar ve ışıklar — modülle birlikte keskin çizilir). */
function splitFocus(scene: THREE.Scene, id: string, /** duvar / kolon / kirişe çizilirken izole: o nesne görünür kalır */ keep: string | null = null): void {
  const own = id === SKETCH_FX ? focusFx.own : moduleIds(id), d = useDraft.getState(), ground = d.activePlane === 'ground' && !d.cmd;
  focusFx.bg.clear(); focusFx.mod = [];
  for (const o of scene.children) {
    const s = rootShape(o);
    if (s !== null) { if (own.has(s)) focusFx.mod.push(o); else focusFx.bg.add(o); }
    else if (keep === '@walls' && o.name === 'bg-space') continue;   // duvar bloğunun planı düzenleniyor: mekân görünür kalır
    else if (keep && o.name === 'bg-space') {
      const has = (x: THREE.Object3D): boolean => x.userData.spaceWall === keep || x.children.some(has);
      const hide = (x: THREE.Object3D) => { if (x.userData.spaceWall === keep) return; if (has(x)) x.children.forEach(hide); else focusFx.bg.add(x); };
      hide(o);
    } else if (o.name === 'bg-space' || o.name === 'bg-floor' || (o.name === 'bg-draft' && ground)) focusFx.bg.add(o);
  }
}
// ── SEÇİM KONTURU ──
/* Seçili her şeyin (modül, panel; `selMarks`: duvar, kolon, kiriş, kapı, pencere, baza ayağı) silüeti önce tek kanallı bir maskeye çizilir (her şeyin önünde sayılır: başka bir dolabın arkasında kalsa da hattı eksiksiz),
   sonra sahnenin içindeki bir dörtgen maskenin DIŞ kenarına kalın bant (iki yanında ince beyaz) basar. Dörtgen sahnenin parçası olduğu için odak /
   izole geçişlerinde de aynı çalışır; taşıma okları ve ölçüler onun üstünde kalır. Maske yalnız seçim varken durur. Tıklama ve kayıt resmi görmez. */
const SEL_LAYER = 30, SEL_ORDER = 9, SEL_TAPS = 24;
const selScene = new THREE.Scene(), selWhite = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide, toneMapped: false });
selScene.matrixWorldAutoUpdate = false; selScene.overrideMaterial = selWhite;
const selOutlineMat = () => new THREE.ShaderMaterial({
  transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  uniforms: { t: { value: null }, r: { value: new THREE.Vector2() }, w: { value: new THREE.Vector2() }, b: { value: new THREE.Vector4(-1, -1, 1, 1) }, c: { value: SEL_HUES[0].rgb } },
  vertexShader: 'uniform vec4 b; varying vec2 v; void main(){ vec2 p = mix(b.xy, b.zw, uv); v = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D t; uniform vec2 r, w; uniform vec3 c; varying vec2 v;
    void main(){
      float m = texture2D(t, v).r, a = 0.0, o = 0.0, n = 1.0;
      for (int i = 0; i < ${SEL_TAPS}; i++) {
        float q = float(i) * ${(Math.PI * 2 / SEL_TAPS).toFixed(6)}; vec2 d = vec2(cos(q), sin(q));
        if (m > 0.0) n = min(n, texture2D(t, v + d * w).r);                                                   // içteki beyaz şerit
        if (m < 1.0) { a = max(a, max(texture2D(t, v + d * r).r, texture2D(t, v + d * r * 0.5).r)); o = max(o, texture2D(t, v + d * (r + w)).r); }   // turuncu · dıştaki beyaz
      }
      float outA = (1.0 - m) * max(a, o), inA = m * (1.0 - n), k = outA + inA; if (k < 0.01) discard;
      gl_FragColor = vec4((mix(vec3(1.0), c, a) * outA + vec3(1.0) * inA) / k, k);
    }`,
});
/* ZIT RENK (Goker, 25 Ara 2026: "her renkte bir zıt renk olacak şekilde; sarıda çok belirgin olmamış"): kontur, modülün malzemelerine ve boş zemine EN UZAK
   tondadır (OKLab). Modülün bütün panelleri sayılır (panel konturu komşularının üstüne düşer), seçili parça daha ağır. Beyaz / gri / siyahta turuncu. */
const SEL_HUES = ['#ff5a00', '#e6007e', '#8a1fff', '#0050ff', '#0090ff', '#00a39b', '#00a33a'].map(c => ({ rgb: encoded(new THREE.Color(c)), lab: okLab(new THREE.Color(c)) }));   // ilki: renksiz malzemenin turuncusu
const SEL_GROUND = okLab(new THREE.Color('#fdfcfa'));
function okLab(c: THREE.Color): Vec3 {
  const l = Math.cbrt(0.4122 * c.r + 0.5363 * c.g + 0.0515 * c.b), m = Math.cbrt(0.2119 * c.r + 0.6807 * c.g + 0.1074 * c.b), s = Math.cbrt(0.0883 * c.r + 0.2817 * c.g + 0.63 * c.b);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}
/** Dokunun ortalama rengi (doku sürümü başına bir kez); okunamıyorsa beyaz. */
const texMean = new WeakMap<THREE.Texture, { v: number; c: THREE.Color }>();
function meanOf(t: THREE.Texture): THREE.Color {
  const had = texMean.get(t); if (had && had.v === t.version) return had.c;
  const c = new THREE.Color('#ffffff');
  try {
    const cv = document.createElement('canvas'); cv.width = cv.height = 16;
    const g = cv.getContext('2d', { willReadFrequently: true })!; g.drawImage(t.image as CanvasImageSource, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data, a = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) a[k] += d[i + k] / (256 * 255);
    c.setRGB(a[0], a[1], a[2], THREE.SRGBColorSpace);
  } catch { /* görüntü henüz yok ya da okunamıyor */ }
  texMean.set(t, { v: t.version, c });
  return c;
}
let selHue = { sig: '', rgb: SEL_HUES[0].rgb };
function contrastHue(nodes: THREE.Object3D[], chosen: Set<THREE.Object3D>): THREE.Color {
  if (useAppStore.getState().viewMode === ViewMode.XRAY) return SEL_HUES[0].rgb;   // X-ray: panel renkleri katman tonu — kontur hep turuncu (Goker, 25 Ara 2026)
  const own: Array<{ color: string; map: THREE.Texture | null; w: number }> = [];
  for (const n of nodes) n.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh || isFatLine(o)) return;
    // Panel: vurgusuz rengi. İşaretli nesne (duvar, kapı, ayak …): malzemesinin rengi. Gövdenin öteki parçaları (donanım) sayılmaz.
    const tint = (m.material as THREE.MeshLambertMaterial).color as THREE.Color | undefined, color = (o.userData.plain as { color?: string } | undefined)?.color ?? (selMarks.has(n as THREE.Group) && tint ? `#${tint.getHexString()}` : undefined);
    if (!color) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    const e = m.geometry.boundingBox!.getSize(new THREE.Vector3()).toArray().sort((a, b) => b - a);
    own.push({ color, map: (m.material as THREE.MeshLambertMaterial).map ?? null, w: e[0] * e[1] * (chosen.has(n) ? 3 : 1) });
  });
  const sig = own.map(x => `${x.color}${x.map ? `${x.map.uuid}${x.map.version}` : ''}${Math.round(x.w)}`).join();
  if (sig === selHue.sig) return selHue.rgb;
  const sum = own.reduce((a, x) => a + x.w, 0) || 1, lit = (v: number) => 1 - Math.exp(-4.3 * v);   // sahne ışığı malzemeyi açar: ekrandaki renge yakın
  const seen = own.map(x => { const c = new THREE.Color(x.color); if (x.map) c.multiply(meanOf(x.map)); return { w: x.w / sum, lab: okLab(c.setRGB(lit(c.r), lit(c.g), lit(c.b))) }; });
  seen.push({ w: 0.25, lab: SEL_GROUND });
  const far = (a: Vec3, b: Vec3) => Math.hypot((a[0] - b[0]) * 0.6, a[1] - b[1], a[2] - b[2]);   // ton farkı açıklıktan önemli
  // En renkli malzeme bile renksize yakınsa (beyaz, gri, siyah, krem) turuncu ağır basar.
  const vivid = Math.max(...seen.filter(x => x.w > 0.06).map(x => Math.hypot(x.lab[1], x.lab[2]))), calm = 0.06 + 0.35 * Math.max(0, 1 - vivid / 0.08);
  let best = SEL_HUES[0], top = -Infinity;
  for (const h of SEL_HUES) {
    const v = (h === SEL_HUES[0] ? calm : 0) + seen.reduce((a, x) => a + x.w * far(h.lab, x.lab), 0) + Math.min(...seen.filter(x => x.w > 0.06).map(x => far(h.lab, x.lab)));
    if (v > top) { top = v; best = h; }
  }
  selHue = { sig, rgb: best.rgb };
  return best.rgb;
}
const isFatLine = (o: THREE.Object3D) => !!(o as unknown as { isLineSegments2?: boolean }).isLineSegments2;
const _sv = new THREE.Vector4();
/** Seçimi bu kareye hazırlar: maske + dörtgenin yeri, arkadan görünen panelin geçişleri. Dönen işlev kare çizilince her şeyi geri alır. */
function prepareSelection(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, quad: THREE.Mesh | null, mask: { current: THREE.WebGLRenderTarget | null }): () => void {
  let body: string | null = null; const panels: THREE.Object3D[] = [], nodes = new Map<string, THREE.Object3D>();
  for (const o of scene.children) {
    if (!o.visible) continue;
    const n = o.name.startsWith('shape-') ? o : o.children.find(c => c.name.startsWith('shape-')); if (!n) continue;
    nodes.set(n.name.slice(6), n);
    if (n.userData.sel === 'module') body = n.name.slice(6); else if (n.userData.sel === 'panel') panels.push(n);
  }
  const shown = (o: THREE.Object3D) => { let x: THREE.Object3D | null = o; while (x && x !== scene) { if (!x.visible) return false; x = x.parent; } return x === scene; };
  const marks = [...selMarks].filter(shown);
  const roots = [...(body ? [...moduleIds(body)].flatMap(id => nodes.get(id) ?? []) : panels), ...marks];
  const u = quad ? (quad.material as THREE.ShaderMaterial).uniforms : null;
  if (!quad || !u || !roots.length) { mask.current?.dispose(); mask.current = null; return () => {}; }

  // Silüete girenler: görünen yüzeyler (donanım dahil); çizgiler, saydam seçim kutusu ve üst katman işaretleri değil. Beliren panel yerine oturunca girer.
  const parts: THREE.Mesh[] = [], reordered: Array<[THREE.Object3D, number]> = [];
  const walk = (o: THREE.Object3D, root: THREE.Object3D) => {
    if (!o.visible || (o !== root && o.name.startsWith('shape-'))) return;
    const m = o as THREE.Mesh, mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material | undefined;
    if (m.isMesh && m.geometry && mat && !isFatLine(o) && !o.userData.pickThrough && mat.visible && mat.colorWrite && mat.depthTest && !(mat.transparent && mat.opacity <= 0.02)) parts.push(m);
    for (const c of o.children) walk(c, root);
  };
  for (const n of roots) { n.updateWorldMatrix(true, true); if (!entering.has(n.name.slice(6))) walk(n, n); }
  // Kutunun ekrandaki yeri: dörtgen yalnız orayı boyar.
  const px = gl.getPixelRatio() * (body || !panels.length ? SELECT_LINE.module : SELECT_LINE.panel), sz = gl.getDrawingBufferSize(new THREE.Vector2()), W = Math.max(1, sz.x), H = Math.max(1, sz.y);
  camera.updateMatrixWorld();
  const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), mvp = new THREE.Matrix4();
  let x0 = 1, y0 = 1, x1 = -1, y1 = -1;
  for (const m of parts) {
    if ((m as THREE.InstancedMesh).isInstancedMesh) { x0 = y0 = -1; x1 = y1 = 1; break; }
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox!; mvp.multiplyMatrices(vp, m.matrixWorld);
    for (let i = 0; i < 8; i++) {
      _sv.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z, 1).applyMatrix4(mvp);
      if (_sv.w <= 1e-3) { x0 = y0 = -1; x1 = y1 = 1; break; }   // kameranın arkasına uzanıyor: bütün ekran
      x0 = Math.min(x0, _sv.x / _sv.w); x1 = Math.max(x1, _sv.x / _sv.w); y0 = Math.min(y0, _sv.y / _sv.w); y1 = Math.max(y1, _sv.y / _sv.w);
    }
  }
  const rim = gl.getPixelRatio() * SELECT_LINE.rim, px2 = (px + rim + 2) * 2, camMask = camera.layers.mask;
  if (parts.length && x1 > x0 && y1 > y0) {
    const T = mask.current ??= new THREE.WebGLRenderTarget(W, H, { samples: 4, format: THREE.RedFormat, depthBuffer: false, generateMipmaps: false });
    if (T.width !== W || T.height !== H) T.setSize(W, H);
    const was = gl.getRenderTarget(), clr = gl.getClearColor(new THREE.Color()), clrA = gl.getClearAlpha(), auto = gl.autoClear;
    parts.forEach(m => m.layers.enable(SEL_LAYER));
    try {
      // Kendi sahnesi (nesneler ödünç): asıl sahnenin ışık / gölge durumuna dokunulmaz.
      selScene.children = roots; camera.layers.set(SEL_LAYER);
      gl.setClearColor(0x000000, 0); gl.autoClear = true; gl.setRenderTarget(T); gl.render(selScene, camera);
    } finally {
      selScene.children = []; camera.layers.mask = camMask; parts.forEach(m => m.layers.disable(SEL_LAYER));
      gl.setRenderTarget(was); gl.setClearColor(clr, clrA); gl.autoClear = auto;
    }
    const mods = new Set(body ? moduleIds(body) : panels.flatMap(n => [...moduleIds(String(shapeById(n.name.slice(6))?.parameters?.parentShapeId ?? ''))]));
    u.c.value = contrastHue([...[...mods].flatMap(id => nodes.get(id) ?? []), ...marks], new Set([...panels, ...marks]));
    u.t.value = T.texture; u.r.value.set(px / W, px / H); u.w.value.set(rim / W, rim / H);
    u.b.value.set(Math.max(-1, x0 - px2 / W), Math.max(-1, y0 - px2 / H), Math.min(1, x1 + px2 / W), Math.min(1, y1 + px2 / H));
    quad.visible = true;
  }
  // Arkadaki seçili panel (SEE): modülün donanımı ondan sonra çizilir.
  if (!body && !panels.some(n => entering.has(n.name.slice(6)))) {
    camera.layers.enable(SEE.layer);
    const hosts = new Set(panels.map(n => String(shapeById(n.name.slice(6))?.parameters?.parentShapeId ?? '')));
    for (const id of hosts) nodes.get(id)?.traverse(o => {
      const m = o as THREE.Mesh, mat = m.material as THREE.Material | undefined;
      if (m.isMesh && mat && !Array.isArray(mat) && !mat.transparent && o.renderOrder < SEE.hw) { reordered.push([o, o.renderOrder]); o.renderOrder = SEE.hw + o.renderOrder * 0.01; }
    });
  }
  return () => { quad.visible = false; camera.layers.mask = camMask; for (const [o, n] of reordered) o.renderOrder = n; };
}
function MainPass() {
  const gl = useThree(s => s.gl), scene = useThree(s => s.scene), get = useThree(s => s.get), setEvents = useThree(s => s.setEvents), invalidate = useThree(s => s.invalidate);
  const targets = useRef<FocusTargets | null>(null);
  const selQuad = useRef<THREE.Mesh>(null), selMask = useRef<THREE.WebGLRenderTarget | null>(null), selMat = useMemo(selOutlineMat, []);
  useEffect(() => () => { selMask.current?.dispose(); selMask.current = null; selMat.dispose(); }, [selMat]);
  const drop = useCallback(() => { const t = targets.current; targets.current = null; if (t) for (const x of Object.values(t)) x?.dispose(); }, []);
  useEffect(() => {
    const top = (o: THREE.Object3D): THREE.Object3D => { let x = o; while (x.parent && x.parent !== scene) x = x.parent; return x; };
    const unpress = watchPress(gl.domElement);
    setEvents({ filter: hits => {
      if (PRESS.turned || pressOwned(PRESS.t)) return [];   // kamera döndürülüyor / kaydırılıyor · basış nokta seçen bir aracın (Geometry.pressStart)
      const st = useAppStore.getState();
      if (!st.focusId || !focusFx.bg.size) return hits;
      // Tam sahne: modülün önünde duran net bir komşuya tıklamak arkasındaki paneli seçmesin.
      if (!focusBlurred(st) && !focusSoloed(st) && hits[0]) { const o = top(hits[0].object); if (focusFx.bg.has(o) && rootShape(o) !== null) return []; }
      return hits.filter(h => !focusFx.bg.has(top(h.object)));
    } });
    // Boşluğa (flu arka plana) çift tık: odaktan çıkar. Katalogdan düzenlenen modülde çıkış yalnız Save / Cancel ile.
    const rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    const dbl = (e: MouseEvent) => {
      if (!useAppStore.getState().focusId) return;
      const r = gl.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, get().camera);
      if (!focusFx.mod.some(o => rc.intersectObject(o, true).length > 0)) leaveFocus();
    };
    gl.domElement.addEventListener('dblclick', dbl);
    // Odak kendiliğinden biter: modül silindi · sahnede / listede başka bir şey seçildi · seçim bırakıldı · mekân ya da katalog açıldı.
    const check = () => {
      const st = useAppStore.getState(), d = useDraft.getState(), id = st.focusId;
      if (!id || st.tempBodyId || st.drawerEdit) return;
      const sel = st.selectedShapeId;
      if (!st.shapes.some(x => x.id === id) || !sel || (sel !== id && !moduleIds(id, st.shapes).has(sel)) || d.spaceOpen || d.catOpen || d.catPlacing || st.viewMode === ViewMode.RENDER) st.setFocus(null);
    };
    const u1 = useAppStore.subscribe((s, p) => { if (s.focusId !== p.focusId || s.focusBlur !== p.focusBlur || s.focusLevel !== p.focusLevel || s.focusSolo !== p.focusSolo) invalidate(); if (s.focusId && (s.shapes !== p.shapes || s.selectedShapeId !== p.selectedShapeId || s.viewMode !== p.viewMode)) check(); });
    const u2 = useDraft.subscribe((s, p) => { if (s.around !== p.around || s.activePlane !== p.activePlane) invalidate(); if (s.spaceOpen !== p.spaceOpen || s.catOpen !== p.catOpen || s.catPlacing !== p.catPlacing) check(); });
    focusFx.t = performance.now(); focusFx.k = 0;
    return () => { u1(); u2(); unpress(); gl.domElement.removeEventListener('dblclick', dbl); setEvents({ filter: undefined }); focusFx.k = 0; focusFx.s = 0; focusFx.bg.clear(); focusFx.mod = []; drop(); };
  }, [gl, scene, get, setEvents, invalidate, drop]);
  const paint = (camera: THREE.Camera) => {
    const st = useAppStore.getState(), sk = sketchScene(), solo = (sk ? sk.solo : focusSoloed(st)) ? 1 : 0, want = solo || (sk ? sk.blur : focusBlurred(st)) ? 1 : 0, now = performance.now(), dt = Math.min(50, now - focusFx.t);
    focusFx.t = now;
    if (sk) { if (want) { focusFx.id = SKETCH_FX; focusFx.own = sk.own; } }
    else if (st.focusId && !st.drawerEdit) focusFx.id = st.focusId;
    if (focusFx.k !== want || focusFx.s !== solo) {
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const go = (v: number, to: number) => (calm ? to : to > v ? Math.min(to, v + dt / FOCUS.ms) : Math.max(to, v - dt / FOCUS.ms));
      // Tam sahneden izoleye: karışacak odaklı görüntü baştan boş zemindir; tam sahneye dönerken de öyle kalır (arada flu görünüm belirmez).
      if (solo && focusFx.k <= 0) focusFx.s = 1;
      focusFx.k = go(focusFx.k, want);
      if (want || focusFx.k <= 0) focusFx.s = go(focusFx.s, solo);
      invalidate();
    }
    // İZOLE (geçiş bitti): yalnız modül, tek geçişte. Gölge haritası da yalnız onunla; çıkınca bütün sahneyle yenilenir.
    const alone = !!solo && focusFx.k >= 1 && focusFx.s >= 1 && !!focusFx.id;
    if (alone !== focusFx.alone) { focusFx.alone = alone; gl.shadowMap.needsUpdate = true; }
    if (alone) {
      if (targets.current) drop();
      splitFocus(scene, focusFx.id!, sk?.host ?? null);
      const hid = [...focusFx.bg].filter(o => o.visible), auto = gl.autoClear;
      hid.forEach(o => { o.visible = false; });
      try { gl.autoClear = true; gl.render(scene, camera); } finally { gl.autoClear = auto; hid.forEach(o => { o.visible = true; }); }
      return;
    }
    if (focusFx.k <= 0 || !focusFx.id) {
      if (targets.current) drop();
      if (st.focusId && !st.drawerEdit) splitFocus(scene, st.focusId);   // tam sahne: düzenleme sürüyor, tıklama ayrımı geçerli
      else if (focusFx.mod.length || focusFx.bg.size) { focusFx.bg.clear(); focusFx.mod = []; }
      // Kapanan katalog düzenlemesinin gövdesi silinene dek (birkaç kare) olağan sahnede görünmez.
      const own = st.tempBodyId ? moduleIds(st.tempBodyId) : null, hid = own ? scene.children.filter(o => o.visible && own.has(rootShape(o) ?? '')) : [];
      hid.forEach(o => { o.visible = false; });
      const auto = gl.autoClear; gl.autoClear = true; gl.render(scene, camera); gl.autoClear = auto;
      hid.forEach(o => { o.visible = true; });
      return;
    }
    splitFocus(scene, focusFx.id);
    // Hedef dokular (tuval ölçüsü değişince yeniden boyutlanır).
    const sz = gl.getDrawingBufferSize(new THREE.Vector2()), W = Math.max(1, sz.x), H = Math.max(1, sz.y), half = (v: number, n: number) => Math.max(1, Math.round(v / n));
    const n = Math.max(2, H / 760), bw = half(W, n), bh = half(H, n);   // flu görüntüye ~760 satır yeter: 4K'da da yük aynı, mercek örnekleri sık kalır
    const T = targets.current ??= { full: null, bg: depthTarget(bw, bh), a: plainTarget(bw, bh), b: plainTarget(bw, bh), m: screenTarget(bw, bh, 0), tiny: screenTarget(1, 1, 0) };
    if (T.bg.width !== bw || T.bg.height !== bh) for (const x of [T.bg, T.a, T.b, T.m]) x.setSize(bw, bh);
    const lv = Math.max(1, Math.min(100, st.focusLevel)) / 100;   // vurgunun gücü
    const e = focusFx.k * focusFx.k * (3 - 2 * focusFx.k), moving = e < 1;
    if (moving) { T.full ??= screenTarget(W, H, 4); if (T.full.width !== W || T.full.height !== H) T.full.setSize(W, H); }
    else if (T.full) { T.full.dispose(); T.full = null; }

    const kids = scene.children, was = kids.map(o => o.visible), back = scene.background, auto = gl.autoClear, before = scene.onBeforeRender, mwa = scene.matrixWorldAutoUpdate;
    const isLight = (o: THREE.Object3D) => !!(o as THREE.Light).isLight, only = (f: (o: THREE.Object3D) => boolean) => kids.forEach((o, i) => { o.visible = was[i] && f(o); });
    const Q = focusQuad(), quad = (mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => { Q.mesh.material = mat; gl.setRenderTarget(to); gl.render(Q.scene, Q.cam); };
    const temp = st.tempBodyId === focusFx.id ? new Set(focusFx.mod) : null;   // katalogdan düzenlenen geçici modül olağan sahnede görünmez: belirerek gelir, eriyerek gider
    try {
      // Gölge haritası bütün sahneyle, yalnız değiştiyse bir kez: gizli nesnelerle çizilen geçişler onu bozmasın (imza Ui.FrameDriver'ın).
      scene.updateMatrixWorld(); scene.matrixWorldAutoUpdate = false;
      before.call(scene, gl, scene, camera, null as never, null as never, null as never);
      scene.onBeforeRender = () => {};
      scene.background = back instanceof THREE.Color ? encoded(back) : back;
      gl.autoClear = true;
      if (gl.shadowMap.enabled && gl.shadowMap.needsUpdate) { gl.setRenderTarget(T.tiny); gl.render(scene, camera); }
      if (moving && T.full) { if (temp) only(o => !temp.has(o)); gl.setRenderTarget(T.full); gl.render(scene, camera); }
      // Arka plan → odak dışı
      only(o => focusFx.bg.has(o) || isLight(o));
      gl.setRenderTarget(T.bg); gl.render(scene, camera);
      const body = shapeById(focusFx.id), at = new THREE.Vector3(), cam = camera as THREE.PerspectiveCamera | THREE.OrthographicCamera, L = Q.lens.uniforms;
      let rad = 600;
      if (body?.geometry) { if (!body.geometry.boundingSphere) body.geometry.computeBoundingSphere(); const bs = body.geometry.boundingSphere!; at.copy(bs.center).applyMatrix4(getShapeMatrix(body)); rad = Math.max(100, bs.radius); }
      else if (sk) at.copy(sk.at);
      const r = Math.max(0.6, FOCUS.blur * lv * bh * (0.25 + 0.75 * e));
      L.t.value = T.bg.texture; L.z.value = T.bg.depthTexture; L.px.value.set(1 / bw, 1 / bh); L.r.value = r; L.nf.value.set(cam.near, cam.far);
      L.ortho.value = cam instanceof THREE.OrthographicCamera ? 1 : 0; L.focus.value.set(-at.applyMatrix4(camera.matrixWorldInverse).z, rad);
      quad(Q.lens, T.a);
      Q.fill.uniforms.t.value = T.a.texture; Q.fill.uniforms.px.value.set(1 / bw, 1 / bh); Q.fill.uniforms.r.value = r; quad(Q.fill, T.b);
      // Ekran: odak dışı arka plan + keskin modül
      // Modülün silüeti → yumuşak ayrılma gölgesi (maskenin alfası; saydam gövde kutusu iz bırakmaz)
      const clr = gl.getClearColor(new THREE.Color()), clrA = gl.getClearAlpha(), hr = FOCUS.haloR * bh;
      only(o => focusFx.mod.includes(o));
      scene.background = null; gl.setClearColor(0x000000, 0);
      gl.setRenderTarget(T.m); gl.render(scene, camera);
      gl.setClearColor(clr, clrA);
      Q.soft.uniforms.t.value = T.m.texture; Q.soft.uniforms.d.value.set(hr / bw, 0); quad(Q.soft, T.a);
      Q.soft.uniforms.t.value = T.a.texture; Q.soft.uniforms.d.value.set(0, hr / bh); quad(Q.soft, T.m);
      const u = Q.mix.uniforms;
      u.t.value = T.b.texture; u.h.value = T.m.texture; u.o.value = 1; u.k.value = e; u.s.value = focusFx.s * focusFx.s * (3 - 2 * focusFx.s);
      if (back instanceof THREE.Color) { const c0 = back.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace); u.c0.value.set(c0.r, c0.g, c0.b); }
      u.ho.value.set(0, FOCUS.haloDrop);
      u.w.value.set(1 - lv * (1 - FOCUS.light[0]), 1 - lv * (1 - FOCUS.light[1]), 1 - lv * (1 - FOCUS.light[2]));
      u.g.value.set(1 - lv * FOCUS.fade, lv * FOCUS.vignette, lv * FOCUS.halo);
      quad(Q.mix, null);
      gl.autoClear = false; scene.background = null;
      only(o => !focusFx.bg.has(o));
      gl.render(scene, camera);
      if (moving && T.full) { u.t.value = T.full.texture; u.o.value = 1 - e; u.k.value = 0; u.g.value.z = 0; quad(Q.mix, null); }
    } finally {
      kids.forEach((o, i) => { o.visible = was[i]; });
      scene.background = back; scene.onBeforeRender = before; scene.matrixWorldAutoUpdate = mwa; gl.autoClear = auto; gl.setRenderTarget(null);
    }
  };
  useFrame(({ camera }) => {
    const done = prepareSelection(gl, scene, camera, selQuad.current, selMask);
    try { paint(camera); } finally { done(); }
  }, 1);
  return <mesh ref={selQuad} visible={false} frustumCulled={false} raycast={noRaycast} renderOrder={SEL_ORDER} material={selMat}><planeGeometry args={[1, 1]} /></mesh>;
}
/* ───────── DOLABIN ÜSTÜNDE İLERLEME (Goker, 27 Ara 2026: "dolabın hâlâ yerleşmeye devam ettiğini kendi üzerindeki bir bar üzerinden göreyim") ─────────
   Motor bir dolabı üretirken (store.engineBusy.bodies) o dolabın üstünde (ortasında) küçük bir etiket durur: yüzde + ince çubuk. Dolgu durum çubuğundakiyle
   aynı oranı, aynı yöntemle gösterir (yalnız transform — ana iş parçacığı OCC ile doluyken de akar). Çekmece kasası kendi etiketini almaz
   (dolabınınki yeter), panelsiz aksesuar gövdesi de (üretilecek bir şeyi yok). İş bitince etiket kısa bir süre dolu kalıp söner. */
const BUILD_BAR_CSS = `.yago-bb{display:flex;flex-direction:column;gap:4px;min-width:118px;padding:5px 9px 6px;border-radius:8px;
  background:linear-gradient(180deg,rgba(255,253,249,.97),rgba(247,243,236,.97));border:1px solid rgba(120,100,80,.20);box-shadow:0 4px 14px rgba(60,45,30,.16),0 1px 2px rgba(60,45,30,.10);
  font-family:${UI_FONT};pointer-events:none;transition:opacity .24s ease;white-space:nowrap}
.yago-bb-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.yago-bb-t{font-size:10px;font-weight:650;letter-spacing:.07em;text-transform:uppercase;color:#c2410c}
.yago-bb-p{font-size:11.5px;font-weight:650;color:#1c1917;font-variant-numeric:tabular-nums}
.yago-bb-track{position:relative;height:3px;border-radius:2px;background:rgba(120,100,80,.16);overflow:hidden}
.yago-bb-fill{position:absolute;inset:0;border-radius:2px;background:#ea580c;transform-origin:0 50%;will-change:transform;transition-property:transform;transition-timing-function:linear}`;
function BuildBar({ body, view, live }: { body: Shape; view: EngineBusy; live: boolean }) {
  const p = body.position, r = body.rotation, sc = body.scale;
  const at = useMemo(() => {
    const bb = localBboxOf(body.geometry);
    // Dolabın ORTASINDA: boy dolabında üst kenar çoğu zaman ekranın dışındadır.
    return bb ? bb.getCenter(new THREE.Vector3()).applyMatrix4(getShapeMatrix(body)) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body.geometry, p[0], p[1], p[2], r[0], r[1], r[2], sc[0], sc[1], sc[2]]);
  if (!at) return null;
  return (
    <Html position={at} center zIndexRange={[90, 80]} style={{ pointerEvents: 'none' }}>
      <div className="yago-bb" data-build-bar={body.id} role="status" aria-live="polite" style={{ opacity: live ? 1 : 0 }}>
        <style>{BUILD_BAR_CSS}</style>
        <div className="yago-bb-row"><span className="yago-bb-t">{live ? 'Building' : 'Ready'}</span><span className="yago-bb-p">{Math.round((live ? view.frac : 1) * 100)}%</span></div>
        <div className="yago-bb-track"><div className="yago-bb-fill" style={{ transform: `scaleX(${live ? Math.max(0.02, view.fracTo) : 1})`, transitionDuration: `${live ? Math.round(view.stepMs) : 200}ms` }} /></div>
      </div>
    </Html>
  );
}
function BuildBars() {
  const busy = useAppStore(st => st.engineBusy);
  const [view, setView] = useState(busy);
  useEffect(() => {
    if (busy) { setView(busy); return; }
    const t = setTimeout(() => setView(null), 260);
    return () => clearTimeout(t);
  }, [busy]);
  const ids = view?.bodies ?? [];
  if (!view || !ids.length) return null;
  const shapes = useAppStore.getState().shapes;
  return (
    <>
      {ids.map(id => { const b = shapeById(id, shapes); return b && b.type !== 'panel' && !b.parameters?.drawerUnitId && !b.parameters?.itemBody ? <BuildBar key={id} body={b} view={view} live={!!busy} /> : null; })}
    </>
  );
}
/** Odak kamerası: modül görünen alanın ortasına ve ekrana sığacak uzaklığa yumuşakça gelir (bakış yönü korunur; katalogdan açılan modülde önden
 *  üç çeyrek bakış). Odaktan çıkınca kullanıcı kamerayı ellemediyse eski yerine döner. Kullanıcı kamerayı tutarsa uçuş bırakılır. */
function FocusCamera() {
  const id = useAppStore(s => (s.drawerEdit ? null : s.focusId)), get = useThree(s => s.get), invalidate = useThree(s => s.invalidate);
  // Odaktayken sol yuva ya da modülün ölçüsü değişince (kullanıcı kamerayı ellemediyse) yeniden sığdırılır.
  const inset = useLeftInset(), size = useAppStore(s => { const p = id ? shapeById(id, s.shapes)?.parameters : null; return p ? `${p.width}|${p.height}|${p.depth}` : ''; }), refit = useRef<(() => void) | null>(null);
  const saved = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; zoom: number; at: THREE.Vector3 | null; land: THREE.Vector3 | null } | null>(null), gen = useRef(0), flying = useRef(0);
  type Ctl = { target: THREE.Vector3; enableDamping: boolean; update: () => void } | null;
  const fly = useCallback((to: { target: THREE.Vector3; pos: THREE.Vector3; zoom: number }) => {
    const s0 = get(), c0 = s0.controls as unknown as Ctl; if (!c0?.target) return;
    const g = ++gen.current, t0 = performance.now(), T0 = c0.target.clone(), off = s0.camera.position.clone().sub(T0), L0 = off.length() || 1, d0 = off.normalize(), z0 = s0.camera.zoom;
    const o1 = to.pos.clone().sub(to.target), L1 = o1.length() || 1, rot = new THREE.Quaternion().setFromUnitVectors(d0, o1.normalize()), q = new THREE.Quaternion();
    c0.enableDamping = false; flying.current = g;
    const el = s0.gl.domElement, stop = () => { if (gen.current === g) gen.current++; };
    const off1 = listen(el, { pointerdown: stop, wheel: stop }, { capture: true, passive: true });
    const end = () => { off1(); if (flying.current !== g) return; flying.current = 0; const c = get().controls as unknown as Ctl; if (c) c.enableDamping = true; };
    const tick = () => {
      const s = get(), cam = s.camera, c = s.controls as unknown as Ctl;
      if (g !== gen.current || !c?.target) { end(); return; }
      const raw = Math.min(1, (performance.now() - t0) / FOCUS.camMs), e = raw < 0.5 ? 4 * raw ** 3 : 1 - Math.pow(-2 * raw + 2, 3) / 2;
      c.target.copy(T0).lerp(to.target, e);
      cam.position.copy(c.target).addScaledVector(d0.clone().applyQuaternion(q.identity().slerp(rot, e)), L0 * Math.pow(L1 / L0, e));
      if (cam instanceof THREE.OrthographicCamera) { cam.zoom = z0 * Math.pow(to.zoom / z0, e); cam.updateProjectionMatrix(); }
      c.update(); invalidate();
      if (raw < 1) requestAnimationFrame(tick); else end();
    };
    tick();
  }, [get, invalidate]);
  /** Kamera odağın bıraktığı yerde mi (uçuş sürüyorsa varacağı yerde sayılır). */
  const untouched = useCallback((s: typeof saved.current): boolean => {
    const st = get(), c = st.controls as unknown as Ctl;
    if (!s?.at || !s.land || !c?.target) return false;
    if (flying.current) return true;
    const tol = Math.max(2, s.land.distanceTo(s.at) * 0.01);
    return c.target.distanceTo(s.at) < tol && st.camera.position.distanceTo(s.land) < tol;
  }, [get]);
  useEffect(() => {
    if (!id) {
      const s = saved.current; saved.current = null;
      const st = get(), c = st.controls as unknown as Ctl;
      if (!s?.at || !s.land || !c?.target) return;
      if (untouched(s)) fly({ target: s.target, pos: s.pos, zoom: s.zoom });
      return;
    }
    let alive = true, unsub: (() => void) | null = null;
    const go = (again = false) => {
      const st = useAppStore.getState(), body = shapeById(id, st.shapes);
      if (!body?.geometry) return false;
      unsub?.(); unsub = null;
      // Sol yuva açılıyorsa hedef genişliği depoya bir an sonra yazılır: görünen alan ona göre.
      setTimeout(() => {
        const s = get(), cam = s.camera, c = s.controls as unknown as Ctl; if (!alive || !c?.target || (again && !untouched(saved.current))) return;
        const box = new THREE.Box3();
        for (const sid of moduleIds(id)) { const x = shapeById(sid); if (!x?.geometry) continue; if (!x.geometry.boundingBox) x.geometry.computeBoundingBox(); box.union(x.geometry.boundingBox!.clone().applyMatrix4(getShapeMatrix(x.type === 'panel' ? body : x))); }
        if (box.isEmpty()) return;
        saved.current ??= { pos: cam.position.clone(), target: c.target.clone(), zoom: cam.zoom, at: null, land: null };
        const mid = box.getCenter(new THREE.Vector3()), ext = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
        const persp = cam instanceof THREE.PerspectiveCamera, temp = useAppStore.getState().tempBodyId === id;
        const dir = temp && persp && !again ? new THREE.Vector3(Math.sin(FOCUS_AZ), Math.tan(FOCUS_EL), Math.cos(FOCUS_AZ)).applyAxisAngle(Y_UP, frontYaw(body)).normalize() : cam.position.clone().sub(c.target).normalize();
        const right = new THREE.Vector3().crossVectors(Math.abs(dir.y) > 0.999 ? new THREE.Vector3(0, 0, -1) : Y_UP, dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
        const span = (a: THREE.Vector3) => Math.abs(a.x) * ext.x + Math.abs(a.y) * ext.y + Math.abs(a.z) * ext.z, hx = span(right), hy = span(up), hz = span(dir);
        const vp = s.gl.domElement.closest('[data-yago-viewport]'), par = vp?.parentElement, vh = s.size.height || 1;
        const vw = vp && par ? Math.max(160, vp.getBoundingClientRect().right - (par.getBoundingClientRect().left + leftInsetNow())) : s.size.width;
        const tan = persp ? Math.tan((cam.fov * Math.PI) / 360) : 1, dist = persp ? Math.max(hy / tan, hx / (tan * (vw / vh))) * FOCUS.pad + hz : cam.position.distanceTo(c.target);
        const zoom = persp ? cam.zoom : Math.min(vh / (2 * hy), vw / (2 * hx)) / FOCUS.pad, pos = mid.clone().addScaledVector(dir, dist);
        saved.current.at = mid; saved.current.land = pos;
        fly({ target: mid, pos, zoom });
      }, 90);
      return true;
    };
    if (!go()) unsub = useAppStore.subscribe((s, p) => { if (s.shapes !== p.shapes) go(); });
    refit.current = () => { if (saved.current?.land) go(true); };
    return () => { alive = false; unsub?.(); refit.current = null; };
  }, [id, get, fly, untouched]);
  useEffect(() => { refit.current?.(); }, [inset, size]);
  return null;
}
/** Odaktayken görünümün altında — vurgunun gücü: düğme (F9: aç / kapat) + içinde değer kutusu olan kaydırıcı. 0 = tam sahne (arka plan net).
 *  Son ayarlanan değer saklanır. Kaydırıcı klavye odağı almaz (Esc / Delete sahnede kalır). Katalogdan açılan geçici modülde yok. */
function FocusControl() {
  // Sketch sürerken aynı çubuk ÇİZİM için çalışır (Goker, 26 Ara 2026: "modülün edit modundaki gibi … aynısı olsun"): açık / kapalı hâli çizimindir
  // (modülün tercihi değişmez), vurgunun gücü ortaktır.
  const sk = useDraft(s => s.panelOpen && s.activePlane !== 'ground' && !s.planes.some(p => p.id === s.activePlane && !!p.frame)), around = useDraft(s => s.around);   // çerçeveli düzlemde (kapak formu atölyesi) gerisi yok
  const on = useAppStore(s => (sk || (!!s.focusId && !s.tempBodyId)) && !s.drawerEdit && s.viewMode !== ViewMode.RENDER);
  const modSolo = useAppStore(s => s.focusSolo), modBlur = useAppStore(s => s.focusBlur && !s.focusSolo), level = useAppStore(s => s.focusLevel), st = useAppStore.getState();
  const solo = sk ? around === 'solo' : modSolo, active = sk ? around === 'focus' : modBlur, what = sk ? 'drawing' : 'module';
  const setSolo = (b: boolean) => { if (sk) setSketchAround(b ? 'solo' : 'full'); else st.setFocusSolo(b); };
  const setActive = (b: boolean) => { if (sk) setSketchAround(b ? 'focus' : 'full'); else st.setFocusBlur(b); };
  const setLevel = (v: number) => { if (!sk) { st.setFocusLevel(v); return; } if (v > 0) { st.setFocusLevel(v, true); setActive(true); } else setActive(false); };
  const { bottom, w: winW } = useChrome(), room = winW - useLeftInset() - SIDE_TAB_W, roomy = room > 350;   // tuval durum çubuğunun altına kadar iner: çubuk onun üstünde durur · sahne darsa yalnız düğmeler, kenar çubuğu sahneyi örtüyorsa hiç yok
  const [draft, setDraft] = useState<string | null>(null), track = useRef<HTMLDivElement>(null), from = useRef(0);
  if (!on || room < 180) return null;
  const shown = active ? level : 0;
  // Sıfıra çekilirken aradan geçilen küçük değerler saklanmaz: vurgu kapanır, sürüklemeye başlanan değer kalır (F9 ona döner).
  const drag = (e: React.PointerEvent) => {
    const r = track.current?.getBoundingClientRect(); if (!r) return;
    const v = Math.round(((e.clientX - r.left - 5) / Math.max(1, r.width - 10)) * 100);
    if (v > 0) setLevel(v); else { if (from.current > 0) setLevel(from.current); setActive(false); }
  };
  const commit = () => { if (draft !== null && draft.trim() !== '') setLevel(Number(draft.replace(',', '.'))); setDraft(null); };
  return (
    <div role="group" aria-label="Focus emphasis" data-focus-control="" className="absolute left-1/2 -translate-x-1/2 z-30 flex items-center gap-[5px] p-[3px] rounded-[10px] whitespace-nowrap select-none"
      style={{ bottom: bottom + 10, fontFamily: UI_FONT, background: '#f4f1eb', boxShadow: '0 0 0 1px rgba(60,50,40,0.14),0 6px 18px -8px rgba(40,30,20,0.35)' }}>
      <button type="button" aria-pressed={active} data-focus-toggle="" title={active ? 'Emphasis on — click to see the whole scene sharp (F9)' : `Emphasis off — click to set this ${what} apart (F9)`}
        onMouseDown={e => e.preventDefault()} onClick={() => setActive(!active)}
        className={`h-[26px] px-2.5 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-medium transition-colors ${active ? 'bg-white text-[#c2410c] shadow-[0_0_0_1px_#e3ddd4,0_1px_2px_rgba(40,30,20,0.1)]' : 'text-stone-500 hover:text-stone-800'}`}>
        {active ? <Aperture size={13} strokeWidth={2} /> : <Eye size={13} strokeWidth={2} />}Focus
      </button>
      <button type="button" aria-pressed={solo} data-focus-solo="" title={solo ? 'Isolated — click to bring the rest of the scene back (Shift+F9)' : `Isolate — show only this ${what}, hide everything else (Shift+F9)`}
        onMouseDown={e => e.preventDefault()} onClick={() => setSolo(!solo)}
        className={`h-[26px] px-2.5 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-medium transition-colors ${solo ? 'bg-white text-[#c2410c] shadow-[0_0_0_1px_#e3ddd4,0_1px_2px_rgba(40,30,20,0.1)]' : 'text-stone-500 hover:text-stone-800'}`}>
        <Box size={13} strokeWidth={2} />Isolate
      </button>
      {roomy && <div className="relative h-[26px] w-[178px] rounded-[7px] bg-white overflow-hidden flex" style={{ boxShadow: '0 0 0 1px #e3ddd4' }}>
        <div ref={track} role="slider" aria-label="Emphasis strength" aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown} data-focus-slider="" title="Emphasis strength — drag; 0 shows the whole scene sharp"
          className="relative flex-1 cursor-ew-resize" style={{ touchAction: 'none' }}
          onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); from.current = level; drag(e); }}
          onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e); }}>
          <div className="absolute inset-y-0 left-0" style={{ width: `calc(5px + (100% - 10px) * ${shown / 100})`, background: 'linear-gradient(180deg,#efe7dc 0%,#e8dfd2 100%)' }} />
          <div className="absolute top-[5px] bottom-[5px] w-[2px] rounded-full" style={{ left: `calc(4px + (100% - 10px) * ${shown / 100})`, background: active ? '#c2410c' : '#a8a29e' }} />
        </div>
        <label className="flex items-center pr-[7px] pl-[5px]" style={{ borderLeft: '1px solid #ece7df', fontFamily: MONO_FONT }}>
          <input type="text" inputMode="numeric" aria-label="Emphasis strength, percent" data-focus-value="" value={draft ?? String(shown)}
            onFocus={e => e.currentTarget.select()} onChange={e => setDraft(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 3))} onBlur={commit}
            onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { commit(); e.currentTarget.blur(); } else if (e.key === 'Escape') { setDraft(null); const el = e.currentTarget; setTimeout(() => el.blur()); } }}
            className="w-[24px] h-[20px] p-0 border-0 bg-transparent text-right text-[11.5px] font-semibold text-stone-800 outline-none" />
          <span className="text-[10px] text-stone-400 ml-[1px]">%</span>
        </label>
      </div>}
    </div>
  );
}
/** Katalogdan açılan modüle bakış: önünden 30° yana, 18° yukarıdan. */
const FOCUS_AZ = Math.PI / 6, FOCUS_EL = Math.PI / 10;

const Scene: React.FC<{ /** tuvalin içine çizilecek ek katmanlar (CadApp verir: modül araçları) */ children?: React.ReactNode }> = ({ children }) => {
  const controlsRef = useRef<any>(null);
  const upFixRef = useRef<THREE.Vector3 | null>(null);   // hareketin başındaki bakış yönü; yalnız yön değişirse (döndürme) up düzeltilir
  const { shapes, cameraType, selectedShapeId, secondarySelectedShapeId, selectShape, exitIsolation } =
    useStoreFields('shapes', 'cameraType', 'selectedShapeId', 'secondarySelectedShapeId', 'selectShape', 'exitIsolation');
  const rendering = useAppStore(s => s.viewMode) === ViewMode.RENDER;
  const formShop = useForms(s => !!s.edit);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      // Kısayollar input/textarea içindeyken ÇALIŞMAZ (Delete gövdeyi silmesin, Escape panel satırını kapatmasın).
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      // Tab: referans paneli yalnız bırakılmışken aynı tıklamanın arkasındaki panele geçer.
      if (e.key === 'Tab' && cycleRefPanel()) { e.preventDefault(); return; }
      // Delete tuşu: ModuleTools.deleteTarget (araç çubuğundaki düğmeyle aynı).
      if (e.key === 'Escape') {
        // Başka bir dinleyici bu basışı zaten kullandıysa (kenar çubuğunda bir üst seviyeye dönüş, çizim komutu …) sahne dokunmaz.
        if (e.defaultPrevented) return;
        // Aktif araç/mod varsa Escape yalnız onu kapatır (şeridin ✕'i gibi); seçim korunur.
        const st = useAppStore.getState();
        // preventDefault: kenar çubuğunun Esc'i aynı basışta şeridi kapatmasın (durum çubuğu "Esc exit" der, yalnız araç kapanır).
        // Çekmece paneli: Esc kapatır.
        if (st.drawerFit) { e.preventDefault(); st.setDrawerFit(null); return; }
        if (st.hingeFit) { e.preventDefault(); st.setHingeFit(null); return; }
        if (st.liftFit) { e.preventDefault(); st.setLiftFit(null); return; }
        if (st.hangerFit) { e.preventDefault(); st.setHangerFit(null); return; }
        if (st.volumePickMode) { e.preventDefault(); st.setVolumePickMode(null); return; }
        if (st.doorPickMode) { e.preventDefault(); st.setDoorPickMode(false); return; }
        if (st.backPickMode) { e.preventDefault(); st.setBackPickMode(false); return; }
        if (st.plinthPickMode) { e.preventDefault(); st.setPlinthPickMode(false); return; }
        if (st.raycastMode) { e.preventDefault(); st.setRaycastMode(false); return; }
        if (st.quickBodyMode) { e.preventDefault(); st.setQuickBodyMode(false); return; }
        // REFERANS SEÇİMİ (extrude · hacim · döndürme): yalnız bırakılan panel → geri (panel seçimi); seçilmiş yüz → geri.
        if (st.refIsolateId) { e.preventDefault(); st.setRefIsolateId(null); return; }
        // SAHNE EXTRUDE (panel · hacim · baza seti): Esc bir adım geri — referans yüzü → seçili yüz → araç. Kenar çubuğu açık kalır.
        if (st.faceExtrudeMode || st.sceneExtrudePanelId) {
          e.preventDefault();
          const box = !!st.faceExtrudeCavityGroupId || !!st.faceExtrudePlinthId;
          if (st.faceExtrudeMode && st.faceExtrudeRefCandidate) st.setFaceExtrudeRefCandidate(null);
          else if (st.faceExtrudeMode && st.faceExtrudeSelectedFace !== null) {
            if (box) { st.setFaceExtrudeSelectedFace(null); st.setFaceExtrudeCavityFaceNormal(null); } else st.setFaceExtrudeMode(false);
          }
          else if (st.sceneExtrudePanelId) { st.setFaceExtrudeMode(false); st.setSceneExtrudePanelId(null); }
          else st.setFaceExtrudeMode(false);
          return;
        }
        if (isPlinthRow(st.selectedPanelRow)) { e.preventDefault(); finishPlinthEdit(); return; }   // seçili baza seti: önce seti bırak (kenar çubuğu açık kalır)
        // Sahne taşıma / döndürme: Esc bir adım geri alır (eksen → seçimler → araç). preventDefault: kenar çubuğu açık kalsın.
        if (st.panelMoveMode) {
          e.preventDefault();
          if (st.panelMoveAxis) st.setPanelMoveAxis(null);
          else if (st.panelMoveValueMode === 'ref' && st.panelMoveRefTargetVertex) st.setPanelMoveRefTargetVertex(null);   // → hedef panel yine yalnız
          else if (st.panelMoveValueMode === 'ref' && st.panelMoveRefTargetPanelId) st.setPanelMoveRefTargetPanelId(null);   // → hedef panel seçimi
          else if (st.panelMoveValueMode === 'ref' && st.panelMoveRefSourceVertex) st.setPanelMoveValueMode('ref');
          else st.setPanelMoveMode(false);
          return;
        }
        if (st.panelRotateMode) {
          e.preventDefault();
          if (st.panelRotateRefFace) st.setPanelRotateRefFace(null);
          else if (st.panelRotateAxis !== null) { st.setPanelRotateAxis(null); st.setPanelRotateRefFace(null); }
          else if (st.panelRotateRefArmVertex) st.setPanelRotateRefArmVertex(null);
          else if (st.panelRotatePivot) st.setPanelRotatePivot(null);
          else st.setPanelRotateMode(false);
          return;
        }
        // Tıklanan yerin altındaki parçalar gezilirken: Esc seçimi bırakır, liste ve odak kalır.
        if (st.panelPick) { e.preventDefault(); st.setSelectedPanelRow(null); return; }
        // Çekmece atölyesi: gövde seçili kalır (sahnede başka bir şey yok); Esc yalnız seçili parçayı bırakır.
        if (st.drawerEdit) { e.preventDefault(); st.setSelectedPanelRow(null); return; }
        // Kenar çubuğunda açık bir alt seviye (satır kartı, kütüphane düzenleyicisi …): Esc önce bir üst seviyeye döner — gövde seçili kalır.
        if (sidebarNavBack()) { e.preventDefault(); return; }
        // Odak: Esc önce odaktan çıkar (modül seçili kalır); katalogdan düzenlenen modülde yalnız seçili parçayı bırakır (Save / Cancel panelde).
        if (leaveFocus()) { e.preventDefault(); return; }
        selectShape(null); exitIsolation();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'g') {
        e.preventDefault();
        if (selectedShapeId && secondarySelectedShapeId) useAppStore.getState().createGroup(selectedShapeId, secondarySelectedShapeId);
      }
    };
    return listen(window, { keydown: handle });
  }, [selectedShapeId, secondarySelectedShapeId, selectShape, exitIsolation]);

  useEffect(() => {
    const blockContextMenu = (e: MouseEvent) => e.preventDefault();
    return listen(window, { contextmenu: blockContextMenu }, true);
  }, []);

  const handleCreated = useCallback(({ gl }: { gl: THREE.WebGLRenderer }) => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.domElement.addEventListener('webglcontextlost', e => e.preventDefault());
  }, []);

  return (
    <ErrorBoundary>
      <Canvas shadows frameloop="demand" gl={GL_OPTS} dpr={[1, 2]} onCreated={handleCreated}>
        {/* Yalnız değişince çizim + gölge haritası yalnız sahne değişince + uyarlanır çözünürlük + FPS (Ui.FrameDriver). */}
        <FrameDriver main />
        <color attach="background" args={['#fdfcfa']} />
        <CameraController controlsRef={controlsRef} cameraType={cameraType} />

        <ambientLight intensity={4.0} />
        <ShadowLight />
        <directionalLight position={[-1000, 1500, -1000]} intensity={0.4} />
        <directionalLight position={[0, 2000, -2000]} intensity={0.3} />
        <directionalLight position={[500, 500, 3000]} intensity={0.5} />

        {/* Turntable: üst / alt / yüz görünüşünde up dünya-Y değildir; up yalnız görünüm GERÇEKTEN döndürülünce dünya-Y'ye alınır.
            'start' kaydırma (sağ tık), tekerlek ve sürüklemesiz tıkta da gelir — orada up'a dokunmak görünümü kendi ekseninde çeviriyordu. */}
        <OrbitControls ref={controlsRef} makeDefault target={[0, 0, 0]} enableDamping dampingFactor={0.2} rotateSpeed={0.8} maxDistance={25000} minDistance={50}
          onStart={() => {
            const c: any = controlsRef.current;
            upFixRef.current = c?.object ? c.object.position.clone().sub(c.target).normalize() : null;
          }}
          onChange={() => {
            const d0 = upFixRef.current, c: any = controlsRef.current, cam: any = c?.object;
            if (!d0 || !cam?.up) return;
            if (cam.position.clone().sub(c.target).normalize().angleTo(d0) < 1e-4) return;   // kaydırma / yakınlaştırma: yön aynı
            upFixRef.current = null;
            if (cam.up.x !== 0 || cam.up.y !== 1 || cam.up.z !== 0) { cam.up.set(0, 1, 0); c.update(); }
          }}
          onEnd={() => { upFixRef.current = null; }} />
        <RevealShaderWarmup />

        <SceneShapes controlsRef={controlsRef} />
        {/* Ana çizim (odak: tek modül + flu sahne) ve odak kamerası. `bg-…` adlı gruplar odakta arka plandır. */}
        {!rendering && <MainPass />}
        <FocusCamera />

        {!formShop && <>
          <MoveRefPanelPicker shapes={shapes} />
          <MoveRefConfirmOnRightClick />
          <RotateRefConfirmOnRightClick />
          <ExtrudeRefConfirmOnRightClick />
          <PanelGizmos shapes={shapes} />
          <BuildBars />
          <DrawerWorkshopLayer />
          <DrawerFitLayer />
        </>}
        {/* 2B çizim katmanı: çizim düzlemi, nesneler, önizleme, yakalama işareti (DraftView). */}
        <group name="bg-draft"><DraftLayer /></group>
        {/* 3B ölçülendirme katmanı: ölçüler, önizleme, yakalama işareti (DraftView › DimLayer). */}
        {/* Kapak formu atölyesinde (DoorFormsView) sahne atölyenindir: ölçüler, mekân, boyama ve katalog katmanları çizilmez. */}
        {!formShop && <>
          <DimLayer />
          {/* Mekân katmanı: duvarlar, zemin, plan taraması, duvar çizimi / tutamaklar (Space). */}
          <group name="bg-space"><SpaceLayer /></group>
          <MaterialPaintLayer />
          <HandlePaintLayer />
          {/* Modül kataloğu: yerleştirilen modülün silüeti, duvara / dolaba yapışma (Catalog). */}
          <CatalogSceneLayer />
        </>}
        {children}
        {/* Realtime render kipi: ekranı path tracer çizer (RenderMode). */}
        <RenderLayer />

        <mesh name="bg-floor" position={[0, -1, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[30000, 30000]} />
          <shadowMaterial opacity={0.12} />
        </mesh>

        {/* Sahneyi MainPass (render kipinde RenderLayer) çizer (öncelik 1); küp yalnız kendi HUD'unu üstüne basar (öncelik 2). */}
        <GizmoHelper alignment="bottom-right" margin={GZ_MARGIN} renderPriority={2}>
          <group scale={42}>
            <ViewCube fit={GZ_MARGIN} />
          </group>
        </GizmoHelper>
      </Canvas>
      <FocusControl />
      <RenderBadge />
    </ErrorBoundary>
  );
};

export default Scene;
