/* AKSESUAR SEKMESİ — kategori soldaki raydan (Legs · Connector · Connector layout · Panel rules · Layers); Assembly / Parameters ile aynı parçalar.
   Panel kuralları (temsili dolap → tek parça: kenar bandı + bağlayıcı, rol kopyaları) ve bağlayıcılar dosyanın ikinci yarısında (çekirdek: ConnectorService).
   Ayak modeli: 3 yuva (Top · Middle · Bottom), her parça nihai ölçü + taşıma + Stretch + katman; delikler önizlemede parça yüzüne
   tıklanarak eklenir (yön = yüz normali, parçaya bağlı). Ayak seti ("kaset") = model + köşe düzeni + mesafeler + yükseklik; yerleşim
   otomatik (gövde yüz rolleri). Katmanlar kütüphane geneli (ad + renk). Kütüphane IndexedDB'de. */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, GizmoHelper, Grid, Html, Line, OrbitControls, useGizmoContext } from '@react-three/drei';
import { Plus, Trash2, Upload, Pencil, RotateCcw, Drill, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, CopyPlus, ArrowLeft, RefreshCw, SlidersHorizontal, FlaskConical, Crosshair, Magnet, Maximize2, Minus, MousePointer2, PenLine, Scissors, Spline, Square, BoxSelect, Star, Circle as CircleIcon, Move, MoveVertical, Eye, EyeOff, MousePointerClick, RotateCw, X } from 'lucide-react';
import {
  type AccessoryLayer, type AccessoryUnit, type ConnHole, type ConnOp, type ConnOpType, type ConnPart, type ConnShape, type ConnSurface, type Connector, type ConnectorGroup, type ConnectorLayoutSet,
  type HoleSpec, type LayoutKind, type LayoutLine, type LegModel, type LegModelPart, type LegPartRole, type LegPreset, type PanelEdgeDir, type PanelSurface,
  type PanelTypeConfig, type PanelTypeId, type BasePanelTypeId, type StepEnds, type BandTypeId, useAppStore, useStoreFields,
  type DrawerBoxConfig, type DrawerBoxKind, type DrawerBoxType, type DrawerBottomRel, type DrawerCornerKey, type DrawerEdit, type DrawerSlot, DRAWER_BOX_DEFAULTS,
  type DrawerBox, type DrawerFit, type DrawerRail, type DrawerRailType, type RailHole, type RailSize, RAIL_LENGTHS,
} from '../store';
import { UI_FONT, useEscapeOwner } from './Ui';
import { type AxisDir, type Vec3, round1, standardLegRules } from './Geometry';
import {
  ACCESSORY_ACCEPT, HOLE_AXES, HOLE_DEFAULTS, LAYER_DEFAULT_COLOR, type LegAssemblyPart, type LegHoleAt, type SnapPoint, accessoryGeometryNow, assemblyFootprint, axisVecOf,
  deleteAccessoryLayer, deleteLegModel, deleteLegPreset, detectPartEmbed, holeAxisOf, holeLegPos, holePosFromLeg, importAccessoryFile, layerUseCount, legAssembly, legContactHeight, legHolesAt,
  legModelDims, legModelHasStem, legPartDims, legPartEmbed, legPartOffset, legPartStretches, legTopHeight, meshSnapPoints, newAccessoryLayer, newHole, newLegModel, newLegPreset, onAccessoryGeometry,
  presetLayout, pruneUnusedAccessoryModels, saveAccessoryLayer, saveLegModel, saveLegPreset, snapDirToAxis, updateAccessoryModel,
} from './AccessoryService';
import {
  ApplyBtn, CARD_BODY, CARD_BODY_STYLE, CardAction, ExitBtn, FIELD_INPUT, LegLayoutCells, LegLayoutDiagram, QB_CELL_ROW, QbNum, QbSection, QbSelect,
  FieldBox, QbSwitch, ROW_SEL_BAR, ROW_SEL_HEAD, ReadCell, ReadValue, RowCells, RowChevron, SECTION_LABEL, type SegItem, Segmented, SelectBox, rectLegPoints, rowCardClass,
  unitTxt, BandMark, ConnMark, EdgeRuleTable, type EdgeRuleRow,
  PanelSteps, type StepEdit, hintCells,
} from './Assembly';
import {
  CONN_REP, CONN_SURFACES, EDGE_ENDS, PANEL_SURFACES, type PanelPlane, candidateTypesFor, cloneConnector,
  connOpSummary, connShapeClosed, connShapePoints, connSurfaceCoords, connSurfaceDepth, connSurfaceExtent, connSurfacePoint, connThickness, connectorUseCount, deleteConnector, addSampleConnector,
  edgeRulesOf, newConnHole, newConnOp, newConnPart, newConnector, panelTypeLabel, panelTypeShort, saveConnector, setEdgeGroup, setSurfaceRule,
  surfaceLabel, surfaceRuleOf, LAYOUT_KINDS, MAX_LAYOUT_POINTS, MAX_LAYOUT_STEPS, cloneLayoutSet, deleteLayoutSet, layoutKindLabel, layoutUseCount, lineApplies,
  linePositions, lineSummary, newLayoutLine, pointD, pointPos, rearIsMin, frontIsMin, stepEndsOf, isHandList, LIST_EQUAL_COUNT, LIST_EQUAL_GAP, newLayoutSet, saveLayoutSet, holeFaceOptions, CONNECTOR_GROUPS, defaultSetOf, groupLabel, newRuleLine, ruleIdOf, setDefaultLayout, setGroupOf, setsOfGroup,
  bandMm, bandRuleOf, bandTypeDef, bodyBandTotals, fmtBand, patchEdgeBandConfig,
  allPanelTypes, baseTypeOf, clearPanelRules, copiesOf, copyPanelRules, deletePanelType, duplicatePanelType, isTypeCopy, liveType, panelRuleSummary, panelTypeUseCount,
  renamePanelType, setTypeFlip, typeFlipOf, clearNotchRules, notchRulesOf, setNotchGroup, edgeKeyLabel, edgeKeyOf, edgeKeyRole, isNotchKey,
  PLANE_EDGES, panelOrientation, panelTypeChoice, setVfPanelType,
} from './ConnectorService';
import {
  DRAWER_TYPE_LABEL, DRAWER_TYPE_SUB, closeDrawerWorkshop,
  deleteDrawerBox, drawerConfigOf, drawerJoinsEffective, drawerSlotBoxes, drawerSlotOn, drawerSlotThickness, drawerSummary, drawerActiveVf, drawerDoorStandIn,
  drawerNotchRect, drawerSlotLabel, drawerSlotsOf, setDrawerKind, setDrawerNotch, setDrawerNotchPiece, DRAWER_KINDS, DRAWER_KIND_LABEL, DRAWER_KIND_SUB, duplicateDrawerBox,
  normalizeDrawerConfig, openDrawerWorkshop, renameDrawerWorkshop, selectDrawerSlot, selectedDrawerSlot, setDrawerBottom, setDrawerWallEnds, setDrawerSize, setDrawerSlotOn,
  setDrawerSlotThickness, setDrawerType, type DrawerPartTool, activeDrawerTool, toggleDrawerTool,
  drawerBottomEdges, drawerBottomGrooved, drawerBoxDepthOf, drawerDoorDepth, setDrawerBottomRel, setDrawerDoor, isDrawerOverlayStep,
  RAIL_TYPE_LABEL, RAIL_TYPE_SUB, type DrawerFrontInfo, type DrawerSolve, clickDrawerFront, deleteDrawerRail, drawerFrontKey, drawerFrontsOf, duplicateDrawerRail, editDrawerUnit,
  newDrawerRail, newRailHole, newRailSize, nextRailHole, normalizeRail, pickFitRail, placeDrawers, railAutoTurn, railDefaultZero, railEnvelope, railModelRef, railSummary,
  railTurnBy, railTurnedNow, railWithType, removeDrawerUnit, saveDrawerRail, solveDrawerFit, solveDrawerUnit,
} from './DrawerService';
import { useDraft as useSketch } from './Draft';
import { syncPlinthSetsUsingPreset } from './PlinthService';
import { fmt1, stop } from './PanelSchematics';

const UNIT_OPTS: Array<{ v: AccessoryUnit; label: string }> = [{ v: 'mm', label: 'mm' }, { v: 'cm', label: 'cm' }, { v: 'm', label: 'm' }, { v: 'in', label: 'in' }];
const UP_OPTS: Array<{ v: 'y' | 'z'; label: string }> = [{ v: 'y', label: 'Y↑' }, { v: 'z', label: 'Z↑' }];
/** Yuvalar ekranda ÜSTTEN alta (ayağın kendisi gibi); montaj alttan üste (AccessoryService.orderedParts). */
const SLOTS: Array<{ role: LegPartRole; label: string }> = [{ role: 'top', label: 'Top' }, { role: 'stem', label: 'Middle' }, { role: 'base', label: 'Bottom' }];
const SLOT_ROLE_LABEL: Record<LegPartRole, string> = { top: 'Top', stem: 'Middle', base: 'Bottom' };
const ROW = 'yago-cell w-full min-w-0 h-[30px] pl-2 pr-1 flex items-center gap-2';
const ICON_BTN = 'shrink-0 w-[24px] h-[24px] flex items-center justify-center rounded-[6px] text-stone-400 hover:text-stone-900 hover:bg-[#ece7e0] transition-colors';
const DEL_BTN = `${ICON_BTN} hover:!text-red-600 hover:!bg-red-50`;
const TEXT_INPUT: React.CSSProperties = { ...FIELD_INPUT, width: 'auto', flex: 1, textAlign: 'left', fontSize: 12 };
const MUTED = 'text-[10.5px] text-stone-400 tabular-nums';
/** Set düzenleyici önizlemesinin örnek gövde izi (mm): set gövdeden bağımsızdır (kenardan mm), yerleşince gerçek ize göre çözülür. */
const SAMPLE_W = 600, SAMPLE_D = 560;

/* ═════════════════════════════════ Önizleme sahnesi ═════════════════════════════════ */
function useDraftAssembly(leg: LegModel | null, h: number): LegAssemblyPart[] | null {
  const [tick, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  // Parçalar + taşıma / ölçek / katman: değişince montaj yeniden kurulur
  const key = leg ? JSON.stringify(leg.parts.map(p => [p.modelId, p.role, p.offset ?? null, p.dims ?? null, p.stretch ?? null, p.scale ?? null, p.layerId ?? null, p.embed ?? null])) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (leg && leg.parts.length ? legAssembly(leg, h, accessoryGeometryNow) : null), [key, h, tick]);
}
/* Sahne dili: yumuşak eksen renkleri (doygun kırmızı / yeşil / mavi yerine), turuncu yalnız seçim. */
const AXIS = { x: '#c75050', y: '#4a9a62', z: '#4a74c9' } as const;
const SEL = '#ea580c', INK = '#57534e', SOFT = '#b8b0a4';
const PREVIEW_H = 320;
/** Kamera: model ya da yükseklik kutusu değişince 3/4 görünüşe oturur (fitKey = parçalar + yükseklik). */
function FitView({ R, total, fitKey }: { R: number; total: number; fitKey: string }) {
  const camera = useThree(s => s.camera) as THREE.PerspectiveCamera;
  const controls = useThree(s => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  useEffect(() => {
    // 3/4 görünüş: hedef modelin ortası, uzaklık görüş alanına (fov 26°) model + pay sığacak kadar
    const target = new THREE.Vector3(0, total * 0.5, 0);
    camera.position.copy(target).addScaledVector(new THREE.Vector3(0.62, 0.42, 0.68).normalize(), R * 3.9);
    camera.near = Math.max(0.2, R * 0.005); camera.far = R * 80; camera.updateProjectionMatrix();
    if (controls) { controls.target.copy(target); controls.update(); } else camera.lookAt(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, !!controls]);
  return null;
}
/** MİNİMAL EKSEN ÜÇLÜSÜ (GizmoViewport yerine): üç ince çubuk + küçük harf başlığı; başlığa tık kamerayı o eksene çevirir. */
function MiniTriad() {
  const { tweenCamera } = useGizmoContext();
  const gl = useThree(s => s.gl);
  const heads = useMemo(() => (['X', 'Y', 'Z'] as const).map((label, i) => {
    const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.beginPath(); ctx.arc(32, 32, 15, 0, Math.PI * 2); ctx.fillStyle = [AXIS.x, AXIS.y, AXIS.z][i]; ctx.fill();
    ctx.font = '600 20px Inter, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#ffffff'; ctx.fillText(label, 32, 33);
    const tex = new THREE.CanvasTexture(canvas); tex.anisotropy = gl.capabilities.getMaxAnisotropy() || 1;
    return tex;
  }), [gl]);
  const dirs: Array<[number, number, number]> = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const rots: Array<[number, number, number]> = [[0, 0, 0], [0, 0, Math.PI / 2], [0, -Math.PI / 2, 0]];
  const colors = [AXIS.x, AXIS.y, AXIS.z];
  return (
    <group scale={38}>
      {dirs.map((d, i) => (
        <group key={i}>
          <group rotation={rots[i]}>
            <mesh position={[0.4, 0, 0]}><boxGeometry args={[0.8, 0.028, 0.028]} /><meshBasicMaterial color={colors[i]} toneMapped={false} /></mesh>
          </group>
          <sprite position={d} scale={0.52} onPointerDown={e => { e.stopPropagation(); tweenCamera(e.object.position); }}
            onPointerOver={e => { e.stopPropagation(); gl.domElement.style.cursor = 'pointer'; }} onPointerOut={() => { gl.domElement.style.cursor = ''; }}>
            <spriteMaterial map={heads[i]} alphaTest={0.3} toneMapped={false} />
          </sprite>
        </group>
      ))}
    </group>
  );
}
/** ORİJİN (0,0,0): ayağın zemine bastığı nokta, iz merkezi — küçük nokta + üç kısa ince eksen çizgisi (yazı rozeti yok). */
function OriginMark({ len }: { len: number }) {
  const r = Math.max(0.45, len * 0.045);
  const axis = (to: [number, number, number], color: string, label: string) => (
    <group key={label}>
      <Line points={[[0, 0, 0], to]} color={color} lineWidth={1.1} transparent opacity={0.8} depthTest={false} renderOrder={10} />
      <Html position={to} center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}>
        <span style={{ fontFamily: UI_FONT, fontSize: 8.5, fontWeight: 700, color, letterSpacing: '0.04em', textShadow: '0 0 2px #fff, 0 0 2px #fff', transform: 'translate(7px, -6px)', display: 'inline-block' }}>{label}</span>
      </Html>
    </group>
  );
  return (
    <group>
      {axis([len, 0, 0], AXIS.x, 'x')}{axis([0, len, 0], AXIS.y, 'y')}{axis([0, 0, len], AXIS.z, 'z')}
      <mesh renderOrder={11}><sphereGeometry args={[r, 16, 12]} /><meshBasicMaterial color={INK} depthTest={false} /></mesh>
    </group>
  );
}
/** Yükseklik ölçüsü: modelin yanında ince dikey ölçü çizgisi + uçlarda kısa tırnaklar + değer. */
function HeightMark({ x, total }: { x: number; total: number }) {
  const t = Math.max(0.8, total * 0.025);
  return (
    <group>
      <Line points={[[x, 0, 0], [x, total, 0]]} color={SOFT} lineWidth={0.9} />
      <Line points={[[x - t, 0, 0], [x + t, 0, 0]]} color={SOFT} lineWidth={0.9} />
      <Line points={[[x - t, total, 0], [x + t, total, 0]]} color={SOFT} lineWidth={0.9} />
      <Html position={[x, total / 2, 0]} zIndexRange={[20, 30]} style={{ pointerEvents: 'none', transform: 'translate(7px, -50%)' }}>
        <span style={{ fontFamily: UI_FONT, fontSize: 9.5, fontWeight: 600, color: INK, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', textShadow: '0 0 2px #fff, 0 0 2px #fff' }}>
          {fmt1(total)}
        </span>
      </Html>
    </group>
  );
}
/** Hayalet panel: temas düzleminde yarı saydam 18 mm levha (panele giren kısım görünür); ışına yanıt vermez. */
function GhostPanel({ y, size }: { y: number; size: number }) {
  const t = 18;
  const edges = useMemo(() => { const h = size / 2; const pts: [number, number, number][] = [[-h, 0, -h], [h, 0, -h], [h, 0, h], [-h, 0, h], [-h, 0, -h]]; return pts; }, [size]);
  return (
    <group position={[0, y, 0]}>
      <mesh position={[0, t / 2, 0]} raycast={() => null} renderOrder={5}>
        <boxGeometry args={[size, t, size]} />
        <meshStandardMaterial color="#d6b98f" transparent opacity={0.16} depthWrite={false} roughness={0.9} />
      </mesh>
      <Line points={edges} color="#c9b18f" lineWidth={0.9} transparent opacity={0.7} />
      <Line points={edges.map(p => [p[0], t, p[2]] as [number, number, number])} color="#c9b18f" lineWidth={0.9} transparent opacity={0.5} />
    </group>
  );
}
const UP = new THREE.Vector3(0, 1, 0);
const quatToDir = (dir: Vec3) => new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...dir).normalize());
const circlePts = (r: number, n = 48): [number, number, number][] => Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) * r, 0, Math.sin(a) * r]; });
/** DELİK İŞARETİ (CAD delik özelliği gibi): ağızda halka + yönde yarı saydam silindir + eksen çizgisi; seçili turuncu, tık satırı seçer. */
function HoleGlyph({ at, selected, onClick }: { at: Pick<LegHoleAt, 'center' | 'dir' | 'radius' | 'depth'>; selected: boolean; onClick: () => void }) {
  const gl = useThree(s => s.gl);
  const q = useMemo(() => quatToDir(at.dir), [at.dir]);
  const ring = useMemo(() => circlePts(at.radius), [at.radius]);
  const color = selected ? SEL : INK;
  const d = at.depth;
  return (
    <group position={at.center} quaternion={q}>
      <mesh position={[0, d / 2, 0]} onClick={e => { e.stopPropagation(); onClick(); }}
        onPointerOver={e => { e.stopPropagation(); gl.domElement.style.cursor = 'pointer'; }} onPointerOut={() => { gl.domElement.style.cursor = ''; }}>
        <cylinderGeometry args={[at.radius, at.radius, d, 24]} />
        <meshStandardMaterial color={selected ? SEL : '#6b655e'} transparent opacity={selected ? 0.5 : 0.3} depthWrite={false} roughness={0.8} />
      </mesh>
      <Line points={ring} color={color} lineWidth={selected ? 1.8 : 1.2} depthTest={false} renderOrder={12} />
      <Line points={[[0, -d * 0.25, 0], [0, d * 1.2, 0]]} color={color} lineWidth={0.8} dashed dashSize={1.2} gapSize={0.8} depthTest={false} renderOrder={12} transparent opacity={0.9} />
    </group>
  );
}
/** Delik kipinde imlecin altındaki nokta: hayalet halka + artı; yakalanmışsa türüne göre işaret (■ köşe · ▲ orta · ◎ merkez). */
function HoverRing({ at, radius }: { at: HoverAt; radius: number }) {
  const q = useMemo(() => quatToDir(at.dir), [at.dir]);
  const ring = useMemo(() => circlePts(radius), [radius]);
  const mark = at.kind === 'vertex' ? <rect x="2" y="2" width="8" height="8" /> : at.kind === 'mid' ? <path d="M6 1.5 L11 10.5 L1 10.5 Z" /> : at.kind === 'center' ? <circle cx="6" cy="6" r="4.2" /> : null;
  return (
    <group position={at.point} quaternion={q}>
      <Line points={ring} color={SEL} lineWidth={1.4} depthTest={false} renderOrder={13} />
      <Line points={[[-radius * 1.6, 0, 0], [radius * 1.6, 0, 0]]} color={SEL} lineWidth={0.8} depthTest={false} renderOrder={13} />
      <Line points={[[0, 0, -radius * 1.6], [0, 0, radius * 1.6]]} color={SEL} lineWidth={0.8} depthTest={false} renderOrder={13} />
      {mark && (
        <Html center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}>
          <svg width="12" height="12" viewBox="0 0 12 12" style={{ display: 'block', fill: 'none', stroke: SEL, strokeWidth: 1.6, filter: 'drop-shadow(0 0 1.5px #fff)' }}>{mark}</svg>
        </Html>
      )}
    </group>
  );
}
type PickAt = { point: Vec3; dir: Vec3; part: LegPartRole };
type HoverAt = PickAt & { kind: SnapPoint['kind'] | null };
/** Yakalama adayı (ayak uzayında): parça yakalama noktası + parça yeri / ölçeği uygulanmış; normaller ölçekle düzeltilmiş. */
type SnapCand = { kind: SnapPoint['kind']; point: Vec3; normals: Vec3[]; part: LegPartRole };
const SNAP_PX = 14;
function snapCandidatesOf(parts: LegAssemblyPart[]): SnapCand[] {
  const out: SnapCand[] = [];
  for (const p of parts) {
    for (const s of meshSnapPoints(p.geo)) {
      const point: Vec3 = [p.x + s.p[0] * p.scaleX, p.y + s.p[1] * p.scaleY, p.z + s.p[2] * p.scaleZ];
      const normals = s.normals.map(n => { const v = new THREE.Vector3(n[0] / (p.scaleX || 1), n[1] / (p.scaleY || 1), n[2] / (p.scaleZ || 1)).normalize(); return [v.x, v.y, v.z] as Vec3; });
      out.push({ kind: s.kind, point, normals, part: p.role });
    }
  }
  return out;
}
/** Parça: katman renginde; normal kipte tık yuva satırını açar; delik kipinde olaylar yakalayıcıya (LegScene) gider. */
function PartMesh({ p, color, highlight, holeMode, onMove, onPick, onSelect, onLeave }: {
  p: LegAssemblyPart; color: string; highlight: boolean; holeMode: boolean;
  onMove: (e: any, part: LegAssemblyPart) => void; onPick: () => void; onSelect: () => void; onLeave: () => void;
}) {
  const gl = useThree(s => s.gl);
  return (
    <mesh geometry={p.geo} position={[p.x, p.y, p.z]} scale={[p.scaleX, p.scaleY, p.scaleZ]} castShadow receiveShadow
      onPointerMove={e => { if (!holeMode) return; e.stopPropagation(); onMove(e, p); }}
      onPointerOver={e => { e.stopPropagation(); gl.domElement.style.cursor = holeMode ? 'crosshair' : 'pointer'; }}
      onPointerOut={() => { onLeave(); gl.domElement.style.cursor = ''; }}
      onClick={e => { e.stopPropagation(); if (holeMode) onPick(); else onSelect(); }}>
      <meshStandardMaterial color={color} roughness={0.52} metalness={0.1} emissive={highlight ? SEL : '#000000'} emissiveIntensity={highlight ? 0.22 : 0} />
    </mesh>
  );
}
/** Delik kipinde TÜM yakalama noktaları soluk nokta olarak (nerede yakalayacağı görünür). */
function SnapDots({ cands }: { cands: SnapCand[] }) {
  const geo = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(cands.flatMap(c => c.point), 3)); return g; }, [cands]);
  useEffect(() => () => geo.dispose(), [geo]);
  if (!cands.length) return null;
  return <points geometry={geo} renderOrder={11}><pointsMaterial size={3} sizeAttenuation={false} color="#a3998c" depthTest={false} transparent opacity={0.85} /></points>;
}
/** Sahne içi: parçalar + delikler + yakalama. Delik kipinde ≤ 14 px içindeki yakalama noktasına kilitlenir (boşluktaki delik ağzı da),
 *  yoksa yüzey noktası (0,5 mm). Yön: yüz normali ya da noktanın kameraya bakan normali, eksene kıstırılmış. */
function LegScene({ parts, holes, layers, openSlot, onSelectSlot, holeMode, holeRadius, selectedHoleId, onSelectHole, onAddHole, R }: {
  parts: LegAssemblyPart[] | null; holes: LegHoleAt[]; layers: AccessoryLayer[]; openSlot: LegPartRole | null; onSelectSlot: (r: LegPartRole) => void;
  holeMode: boolean; holeRadius: number; selectedHoleId: string | null; onSelectHole: (id: string | null) => void; onAddHole: (at: PickAt) => void; R: number;
}) {
  const camera = useThree(s => s.camera), size = useThree(s => s.size), gl = useThree(s => s.gl);
  const [hover, setHover] = useState<HoverAt | null>(null);
  const hoverRef = useRef<HoverAt | null>(null); hoverRef.current = hover;
  useEffect(() => { if (!holeMode) setHover(null); }, [holeMode]);
  const cands = useMemo(() => (holeMode && parts ? snapCandidatesOf(parts) : []), [holeMode, parts]);
  // Harness kancası (yalnız dev): imlecin altındaki yakalama + ayak uzayı → kanvas pikseli izdüşümü
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__legHover = hover; w.__legSnaps = cands;
    w.__legProject = (pt: Vec3) => { const v = new THREE.Vector3(...pt).project(camera); return [(v.x + 1) / 2 * size.width, (1 - v.y) / 2 * size.height]; };
  }, [hover, cands, camera, size]);
  const colorOf = (p: LegAssemblyPart) => layers.find(l => l.id === p.layerId)?.color ?? LAYER_DEFAULT_COLOR;
  const faceDir = (e: any): Vec3 | null => {
    if (!e.face) return null;
    const n = e.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(e.object.matrixWorld)).normalize();
    return snapDirToAxis([n.x, n.y, n.z]);
  };
  const onMove = (e: any, part: LegAssemblyPart | null) => {
    if (!holeMode) return;
    const px = e.pointer as THREE.Vector2;
    let best: SnapCand | null = null, bestD = SNAP_PX, bestZ = Infinity;
    const v = new THREE.Vector3();
    for (const c of cands) {
      v.set(c.point[0], c.point[1], c.point[2]).project(camera);
      if (v.z > 1 || v.z < -1) continue;
      const d = Math.hypot((v.x - px.x) * size.width / 2, (v.y - px.y) * size.height / 2);
      if (d < bestD - 0.5 || (d <= bestD + 0.5 && v.z < bestZ)) { best = c; bestD = Math.min(bestD, d); bestZ = v.z; }
    }
    const fd = part ? faceDir(e) : null;
    if (best) {
      let dir = fd && part && part.role === best.part ? fd : null;
      if (!dir) {
        // Kameraya en çok bakan normal
        const toCam = new THREE.Vector3().subVectors(camera.position, new THREE.Vector3(...best.point)).normalize();
        let bn = best.normals[0] ?? [0, 1, 0], bd = -Infinity;
        for (const n of best.normals) { const d = n[0] * toCam.x + n[1] * toCam.y + n[2] * toCam.z; if (d > bd) { bd = d; bn = n; } }
        dir = snapDirToAxis(bn);
      }
      setHover({ point: best.point, dir, part: best.part, kind: best.kind });
    } else if (part && fd) {
      const pt = e.point as THREE.Vector3;
      setHover({ point: [Math.round(pt.x * 2) / 2, Math.round(pt.y * 2) / 2, Math.round(pt.z * 2) / 2], dir: fd, part: part.role, kind: null });
    } else setHover(null);
  };
  const pick = () => { const h = hoverRef.current; if (h) onAddHole({ point: h.point, dir: h.dir, part: h.part }); };
  return (
    <>
      {parts?.map((p, i) => (
        <PartMesh key={`${p.modelId}-${i}`} p={p} color={colorOf(p)} highlight={openSlot === p.role} holeMode={holeMode}
          onMove={onMove} onPick={pick} onSelect={() => onSelectSlot(p.role)} onLeave={() => { if (!hoverRef.current?.kind) setHover(null); }} />
      ))}
      {holes.map(at => <HoleGlyph key={at.hole.id} at={at} selected={at.hole.id === selectedHoleId} onClick={() => onSelectHole(at.hole.id)} />)}
      {holeMode && (
        <>
          {/* Arka plan küresi: parça dışında da imleç izlenir (delik merkezi boşlukta kalabilir); görünmez, ışına yanıt verir */}
          <mesh onPointerMove={e => { e.stopPropagation(); onMove(e, null); gl.domElement.style.cursor = 'crosshair'; }} onPointerOut={() => { setHover(null); gl.domElement.style.cursor = ''; }}
            onClick={e => { e.stopPropagation(); pick(); }}>
            <sphereGeometry args={[R * 30, 12, 8]} />
            <meshBasicMaterial side={THREE.BackSide} transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
          <SnapDots cands={cands} />
          {hover && <HoverRing at={hover} radius={holeRadius} />}
        </>
      )}
    </>
  );
}
const HUD: React.CSSProperties = { fontFamily: UI_FONT, fontSize: 10.5, color: '#8a8378', pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' };
const PREVIEW_TOOL = (on: boolean) => `h-[24px] px-2 flex items-center gap-1.5 rounded-[6px] text-[10.5px] font-semibold transition-colors duration-150
  ${on ? 'bg-[#292524] text-white' : 'bg-white/90 text-stone-600 ring-1 ring-[#e3ddd4] hover:bg-white hover:ring-[#cfc7bc] hover:text-stone-900'}`;
/** Ayak önizleme sahnesi. Sol sürükle döndür, sağ sürükle kaydır, tekerlek yaklaş (kenar çubuğunu kaydırmaz); "Hole" kipi delik ekler. */
function LegPreview({ leg, parts, height, layers, openSlot, onSelectSlot, holeMode, onHoleMode, holeRadius, selectedHoleId, onSelectHole, onAddHole }: {
  leg: LegModel | null; parts: LegAssemblyPart[] | null; height: number; layers: AccessoryLayer[]; openSlot: LegPartRole | null; onSelectSlot: (r: LegPartRole) => void;
  holeMode: boolean; onHoleMode: (b: boolean) => void; holeRadius: number; selectedHoleId: string | null; onSelectHole: (id: string | null) => void;
  onAddHole: (at: PickAt) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Tekerlek sahnede kalır (yakınlaştırma); kenar çubuğu kaymaz. React'in wheel'i passive → yerel dinleyici.
  useEffect(() => {
    const el = box.current; if (!el) return;
    const onWheel = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  const footprint = useMemo(() => (parts ? Math.max(20, assemblyFootprint(parts)) : 60), [parts]);
  // total = model tepesi (kadraj); contact = temas yüksekliği (panelin altı; ölçü ve HUD) — pimler panele giriyorsa farklıdır
  const total = useMemo(() => (parts ? legTopHeight(parts) : height), [parts, height]);
  const contact = useMemo(() => (parts ? legContactHeight(parts) : height), [parts, height]);
  const holes = useMemo(() => (leg ? legHolesAt(leg, parts) : []), [leg, parts]);
  const R = Math.max(total, footprint) * 1.15;
  // Kamera model ya da yükseklik kutusu değişince modele yeniden oturur (kutu Enter / blur ile tek seferde yazılır).
  const fitKey = parts ? `${parts.map(p => p.modelId).join('|')}@${Math.round(total)}@${Math.round(footprint)}` : 'none';
  return (
    <div ref={box} onContextMenu={e => e.preventDefault()} className="relative w-full rounded-[9px] overflow-hidden ring-1 ring-[#e3ddd4]"
      style={{ height: PREVIEW_H, background: 'linear-gradient(180deg,#fbfaf7 0%,#f2eee7 100%)', overscrollBehavior: 'contain' }}>
      <Canvas dpr={[1, 2]} shadows camera={{ position: [R * 2.6, total * 0.5 + R * 1.9, R * 2.85], fov: 26, near: 1, far: 20000 }}
        gl={{ antialias: true, alpha: true }} style={{ touchAction: 'none' }} onPointerMissed={() => { if (!holeMode) onSelectHole(null); }}>
        <FitView R={R} total={total} fitKey={fitKey} />
        {/* Stüdyo: gökyüzü/zemin yarım küre + yumuşak gölgeli ana ışık + arkadan dolgu */}
        <hemisphereLight args={['#ffffff', '#d8d1c6', 0.95]} />
        <directionalLight position={[R * 1.4, R * 2.4, R * 1.1]} intensity={0.7} castShadow shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-R} shadow-camera-right={R} shadow-camera-top={R} shadow-camera-bottom={-R} shadow-camera-near={0.5} shadow-camera-far={R * 8} shadow-bias={-0.0004} shadow-radius={6} />
        <directionalLight position={[-R * 2, R * 1.1, -R * 1.6]} intensity={0.42} />
        <directionalLight position={[R * 0.4, R * 0.8, -R * 2.2]} intensity={0.22} />
        {/* Zemin: ince, düşük kontrastlı ızgara (10 mm hücre, 50 mm bölüm) + yumuşak temas gölgesi */}
        <Grid position={[0, -0.02, 0]} args={[R * 6, R * 6]} cellSize={10} cellThickness={0.55} cellColor="#d9d2c7" sectionSize={50} sectionThickness={0.9}
          sectionColor="#c3bab0" fadeDistance={R * 4} fadeStrength={1.6} infiniteGrid followCamera={false} />
        <ContactShadows position={[0, 0.01, 0]} opacity={0.3} scale={R * 3} blur={2.8} far={total + 10} resolution={512} color="#2f2a25" />
        <LegScene parts={parts} holes={holes} layers={layers} openSlot={openSlot} onSelectSlot={onSelectSlot} holeMode={holeMode} holeRadius={holeRadius}
          selectedHoleId={selectedHoleId} onSelectHole={onSelectHole} onAddHole={onAddHole} R={R} />
        <OriginMark len={Math.max(footprint * 0.45, total * 0.16)} />
        {parts && <HeightMark x={footprint / 2 + Math.max(8, footprint * 0.22)} total={contact} />}
        {parts && <GhostPanel y={contact} size={Math.max(footprint * 1.9, 90)} />}
        {/* Sol = döndür · orta = yaklaş · SAĞ = kaydır */}
        <OrbitControls makeDefault enablePan screenSpacePanning panSpeed={0.9} enableDamping dampingFactor={0.12} minDistance={R * 1.2} maxDistance={R * 12} maxPolarAngle={Math.PI * 0.85}
          mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }} />
        <GizmoHelper alignment="bottom-right" margin={[38, 38]}>
          <MiniTriad />
        </GizmoHelper>
      </Canvas>
      {/* Sağ üst: Hole kipi (yüzeye / yakalama noktasına tık → delik) */}
      {parts && (
        <div className="absolute right-2 top-2 flex items-center gap-1" style={{ fontFamily: UI_FONT }}>
          <button type="button" title={holeMode ? 'Hole mode — click a face or a snap point (corner · edge middle · circle centre); Esc to leave' : 'Add holes by clicking the part faces (snaps to corners, edge middles and circle centres)'}
            onClick={e => { stop(e); onHoleMode(!holeMode); }} className={PREVIEW_TOOL(holeMode)}>
            <Drill size={12} strokeWidth={2.1} />{holeMode ? 'Click a face' : 'Hole'}
          </button>
        </div>
      )}
      {parts && (
        <div className="absolute left-2.5 bottom-2 flex items-center gap-1.5" style={HUD}>
          <span className="font-semibold text-stone-500" title={total - contact > 0.05 ? `Height to the panel; ${fmt1(total - contact)} mm goes into the panel` : 'Height to the panel'}>H {fmt1(contact)}</span>
          {total - contact > 0.05 && <><span>·</span><span title="Into the panel">↑ {fmt1(total - contact)}</span></>}<span>·</span>
          <span className="font-semibold text-stone-500">Ø {fmt1(footprint)}</span><span>·</span>
          <span>{parts.length} part{parts.length === 1 ? '' : 's'}</span>
          {holes.length > 0 && <><span>·</span><span>{holes.length} hole{holes.length === 1 ? '' : 's'}</span></>}
        </div>
      )}
      {!parts && leg && leg.parts.length > 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-[11px] text-stone-400" style={{ fontFamily: UI_FONT }}>Loading…</div>
      )}
      {!parts && (!leg || !leg.parts.length) && (
        <div className="absolute inset-0 flex items-center justify-center text-[11px] text-stone-400" style={{ fontFamily: UI_FONT }}>Add a model below</div>
      )}
    </div>
  );
}

/* ═════════════════════════════════ Ayak modeli: 3 yuva ═════════════════════════════════
   Yuva = Assembly satırı gibi başlık; tıklayınca kart (Size / Move nihai mm · Stretch · Unit · Up · Layer). Tek kart açık. */
/** Düzenlenebilir hücre (beyaz; Assembly hücreleriyle aynı görünüm). */
const EditCell = ({ label, title, className = '', children }: { label: string; title?: string; className?: string; children: React.ReactNode }) => (
  <div title={title} onClick={stop} className={`${className} yago-cell min-w-0 h-full pl-2 pr-1 flex items-center gap-1`}>
    <span className="yago-label flex-1 min-w-0 truncate">{label}</span>
    {children}
  </div>
);
const Swatch = ({ color, size = 10 }: { color: string; size?: number }) => (
  <span className="shrink-0 rounded-full ring-1 ring-black/10" style={{ width: size, height: size, background: color }} />
);
/** Katman seçici: renk noktası + seçim (— = katmansız). */
function LayerSelect({ value, layers, onChange }: { value: string | null | undefined; layers: AccessoryLayer[]; onChange: (id: string | null) => void }) {
  const cur = layers.find(l => l.id === value);
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <Swatch color={cur?.color ?? LAYER_DEFAULT_COLOR} />
      <QbSelect value={cur ? cur.id : ''} w={88} options={[{ v: '', label: layers.length ? '— none' : 'no layers' }, ...layers.map(l => ({ v: l.id, label: l.name }))]}
        onChange={v => onChange(v || null)} />
    </div>
  );
}
function SlotRow({ role, draft, setDraft, onPick, busy, open, onToggle, layers }: {
  role: LegPartRole; draft: LegModel; setDraft: (m: LegModel) => void; onPick: (role: LegPartRole) => void; busy: boolean;
  open: boolean; onToggle: () => void; layers: AccessoryLayer[];
}) {
  const { accessoryModels } = useStoreFields('accessoryModels');
  const part = draft.parts.find(p => p.role === role);
  const m = part ? accessoryModels.find(x => x.id === part.modelId) : undefined;
  const setPart = (patch: Partial<LegModelPart>) => setDraft({ ...draft, parts: draft.parts.map(p => (p.role === role ? { ...p, ...patch } : p)) });
  const label = SLOT_ROLE_LABEL[role];
  if (!part || !m) {
    return (
      <div className={`${rowCardClass(false, false, false)} h-[34px] !flex-row items-center gap-2 pl-2.5 pr-1.5`}>
        <span className="yago-label shrink-0 w-[50px]">{label}</span>
        <button type="button" disabled={busy} onClick={e => { stop(e); onPick(role); }}
          className="flex-1 min-w-0 h-[24px] flex items-center justify-center gap-1.5 rounded-[6px] border border-dashed border-[#d3ccc2] text-[11px] font-semibold text-stone-500 hover:bg-[#f6f3ee] hover:border-[#bfb7ab] hover:text-stone-800 transition-colors">
          <Upload size={12} strokeWidth={2} />Add model
        </button>
      </div>
    );
  }
  const dims = legPartDims(part, m.size), off = legPartOffset(part), st = legPartStretches(part), embed = legPartEmbed(part, dims[1]);
  // Modelden bul: geometri hazırsa en büyük +Y düzlem; nihai ölçüye (Size Y / model Y) göre
  const detectEmbed = () => { const g = accessoryGeometryNow(part.modelId); return g ? detectPartEmbed(g.geo, dims[1] / (g.size[1] || 1)) : 0; };
  const layer = layers.find(l => l.id === part.layerId);
  const setDim = (i: number, v: number) => { const d = [...dims] as Vec3; d[i] = Math.max(0.1, v); setPart({ dims: d, scale: undefined }); };
  const setOff = (i: number, v: number) => { const o = [...off] as Vec3; o[i] = v; setPart({ offset: o }); };
  const num = (v: number, on: (v: number) => void, min = -100000) => <QbNum value={v} min={min} w={46} onCommit={on} />;
  const toggle = (e: React.MouseEvent) => { stop(e); onToggle(); };
  const removePart = () => setDraft({ ...draft, parts: draft.parts.filter(p => p.role !== role), holes: (draft.holes ?? []).filter(h => h.part !== role) });
  return (
    <div className={rowCardClass(open, false, false)}>
      <div onClick={toggle} className={`relative h-[34px] pl-2.5 pr-1 flex items-center gap-2 cursor-pointer transition-colors duration-150 hover:bg-[#faf8f5] ${open ? ROW_SEL_HEAD : ''}`}>
        {open && <span className={ROW_SEL_BAR} />}
        <span className="yago-label shrink-0 w-[50px]">{label}</span>
        <Swatch color={layer?.color ?? LAYER_DEFAULT_COLOR} size={8} />
        <span className="flex-1 min-w-0 truncate text-[11.5px] font-medium text-stone-700" title={`${m.source ? `${m.source} → STL` : m.fileName}${layer ? ` · layer ${layer.name}` : ''}`}>{m.name}</span>
        {embed > 0 && <span className="shrink-0 text-[10px] font-semibold tabular-nums text-stone-400" title={`${fmt1(embed)} mm goes into the panel`}>↑{fmt1(embed)}</span>}
        <RowCells cells={[['X', dims[0]], ['Y', st ? '↕' : dims[1]], ['Z', dims[2]]]} title={`${fmt1(dims[0])} × ${fmt1(dims[1])} × ${fmt1(dims[2])} mm${st ? ' · stretches' : ''}${embed > 0 ? ` · ${fmt1(embed)} into the panel` : ''}`} />
        <RowChevron open={open} onClick={toggle} />
      </div>
      {open && (
        <div className={CARD_BODY} style={CARD_BODY_STYLE} onClick={stop}>
          <div className="flex flex-col gap-1">
            <div className="grid grid-cols-3 gap-x-1" style={QB_CELL_ROW}>
              <EditCell label="Size X">{num(dims[0], v => setDim(0, v), 0.1)}</EditCell>
              <EditCell label="Size Y" title={st ? 'Stretches with the leg height (this value sets its share)' : undefined}>{num(dims[1], v => setDim(1, v), 0.1)}</EditCell>
              <EditCell label="Size Z">{num(dims[2], v => setDim(2, v), 0.1)}</EditCell>
              <EditCell label="Move X">{num(off[0], v => setOff(0, v))}</EditCell>
              <EditCell label="Move Y">{num(off[1], v => setOff(1, v))}</EditCell>
              <EditCell label="Move Z">{num(off[2], v => setOff(2, v))}</EditCell>
              <EditCell label="Stretch" title={st ? 'Stretches when the leg height changes' : 'Fixed at Size Y'}>
                <QbSwitch on={st} onToggle={() => setPart({ stretch: !st })} />
              </EditCell>
              <EditCell label="Unit"><QbSelect value={m.unit} options={UNIT_OPTS} w={40} onChange={v => void updateAccessoryModel(m.id, { unit: v })} /></EditCell>
              <EditCell label="Up"><QbSelect value={m.upAxis} options={UP_OPTS} w={40} onChange={v => void updateAccessoryModel(m.id, { upAxis: v })} /></EditCell>
              <EditCell label="Layer" className="col-span-2" title="Layer of this part — colour in the preview and the 3D scene (Accessories › Layers)">
                <LayerSelect value={part.layerId} layers={layers} onChange={id => setPart({ layerId: id })} />
              </EditCell>
              {role === 'top' && (
                <EditCell label="Into panel" title="How much of the top of this part sits above the contact plane and goes INTO the panel (pins, screw bosses above the plate). The leg height is measured to the contact plane; the model extends this far into the panel. ↻ = detect from the model (largest upward-facing plane).">
                  <button type="button" title="Detect from the model: the largest upward-facing plane is the contact plane" onClick={e => { stop(e); setPart({ embed: detectEmbed() }); }}
                    className="w-[18px] h-[18px] shrink-0 rounded-[5px] flex items-center justify-center text-stone-400 hover:bg-[#f3efe8] hover:text-stone-700"><RotateCcw size={11} strokeWidth={2.2} /></button>
                  {num(embed, v => setPart({ embed: Math.max(0, v) }), 0)}
                </EditCell>
              )}
            </div>
            <div className="flex items-center gap-1 pt-0.5">
              <CardAction compact icon={Upload} label="Replace" title="Replace the model file (size and move are kept)" onClick={() => onPick(role)} />
              <CardAction compact icon={RotateCcw} label="Reset" title="Model size, no move" onClick={() => setPart({ dims: undefined, offset: undefined, scale: undefined, embed: undefined })} />
              <div className="flex-1" />
              <CardAction compact icon={Trash2} label="Remove" title="Remove this part (and its holes)" onClick={removePart} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ═════════════════════════════════ Delikler ═════════════════════════════════
   Tek satır, kart yok: # · yön · X Y Z (ayak sıfırına göre) · Ø D · parça · sil. Satır ↔ 3D seçimi eşli; Delete siler. */
const PART_OPTS: Array<{ v: string; label: string }> = [{ v: '', label: 'Origin' }, { v: 'top', label: 'Top' }, { v: 'stem', label: 'Middle' }, { v: 'base', label: 'Bottom' }];
const DIR_OPTS = [...HOLE_AXES.map(a => ({ v: a.v as string, label: a.label })), { v: 'custom', label: '·' }];
/** Satır içi küçük alan: harf + değer. */
const Mini = ({ label, title, children }: { label: string; title?: string; children: React.ReactNode }) => (
  <span className="shrink-0 inline-flex items-center gap-[2px]" title={title} onClick={stop}>
    <span className="text-[10px] font-semibold text-stone-400">{label}</span>{children}
  </span>
);
function HoleRow({ hole, index, legPos, parts, selected, onSelect, onChange, onRemove }: {
  hole: HoleSpec; index: number; legPos: Vec3; parts: LegAssemblyPart[] | null; selected: boolean; onSelect: () => void;
  onChange: (patch: Partial<HoleSpec>) => void; onRemove: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (selected) ref.current?.scrollIntoView({ block: 'nearest' }); }, [selected]);
  const axis = holeAxisOf(hole.dir);
  const setLeg = (i: number, v: number) => { const p = [...legPos] as Vec3; p[i] = v; onChange({ pos: holePosFromLeg(p, hole.part, parts) }); };
  const setPartRole = (v: string) => { const part = (v || null) as LegPartRole | null; onChange({ part, pos: holePosFromLeg(legPos, part, parts) }); };
  const num = (v: number, on: (v: number) => void, min = -100000) => <QbNum value={v} min={min} w={36} onCommit={on} />;
  return (
    <div ref={ref} onClick={e => { stop(e); onSelect(); }}
      className={`relative h-[30px] pl-2 pr-1 flex items-center gap-[5px] rounded-[8px] ring-1 cursor-pointer transition-colors duration-150
        ${selected ? 'bg-[#fbf9f6] ring-[#d4cdc3]' : 'bg-white ring-[#e6e1d9] hover:ring-[#cfc7bc]'}`}>
      {selected && <span className={ROW_SEL_BAR} />}
      <span className={`shrink-0 w-[14px] text-[11px] font-semibold tabular-nums ${selected ? 'text-stone-700' : 'text-stone-400'}`}>{index + 1}</span>
      <span onClick={stop} title="Drilling direction — out of the leg surface, into the panel it touches">
        <QbSelect value={axis ?? 'custom'} options={DIR_OPTS} w={40} onChange={v => { if (v !== 'custom') onChange({ dir: axisVecOf(v as AxisDir) }); }} />
      </span>
      <Mini label="X" title="From the leg origin (mm)">{num(legPos[0], v => setLeg(0, v))}</Mini>
      <Mini label="Y" title="From the leg origin (mm)">{num(legPos[1], v => setLeg(1, v))}</Mini>
      <Mini label="Z" title="From the leg origin (mm)">{num(legPos[2], v => setLeg(2, v))}</Mini>
      <span className="w-px h-3.5 bg-[#e6e0d6] shrink-0" />
      <Mini label="Ø" title="Diameter (mm)">{num(hole.diameter, v => onChange({ diameter: Math.max(0.2, v) }), 0.2)}</Mini>
      <Mini label="D" title="Depth from the mouth (mm) — the panel is cut where the cylinder enters it">{num(hole.depth, v => onChange({ depth: Math.max(0.1, v) }), 0.1)}</Mini>
      <span className="flex-1 min-w-0" />
      <span onClick={stop} title="Bound part — the hole moves with it (Origin = fixed to the leg origin)">
        <QbSelect value={hole.part ?? ''} options={PART_OPTS} w={58} onChange={setPartRole} />
      </span>
      <button type="button" title="Remove this hole" onClick={e => { stop(e); onRemove(); }}
        className="shrink-0 w-[22px] h-[22px] rounded-md flex items-center justify-center text-stone-400 hover:bg-red-50 hover:text-red-500 transition-colors"><Trash2 size={12} strokeWidth={2} /></button>
    </div>
  );
}

/** Ayak modeli düzenleyici: üst blok (ad + önizleme) yapışık kalır — sahne kaydırılmadan delikler görülsün; altı kayar. */
function LegModelEditor({ draft, setDraft, onSave, onCancel, layers }: {
  draft: LegModel; setDraft: (m: LegModel) => void; onSave: () => void; onCancel: () => void; layers: AccessoryLayer[];
}) {
  const [testH, setTestH] = useState(100);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);   // DWG / DXF dönüşüm özeti (hata değil)
  const [openSlot, setOpenSlot] = useState<LegPartRole | null>(null);
  const [holeMode, setHoleMode] = useState(false);
  const [selectedHole, setSelectedHole] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const slotRef = useRef<LegPartRole>('stem');
  const draftRef = useRef(draft); draftRef.current = draft;
  const selRef = useRef(selectedHole); selRef.current = selectedHole;
  const pick = (role: LegPartRole) => { slotRef.current = role; setError(null); setInfo(null); fileRef.current?.click(); };
  const onFile = async (files: FileList | null) => {
    const f = files?.[0]; if (!f) return;
    setBusy(true); setError(null); setInfo(null);
    try {
      const m = await importAccessoryFile(f);
      setInfo(m.note ?? null);
      const role = slotRef.current, cur = draftRef.current;
      // Model değiştirilirse yuvanın ölçü / taşıma / uzama / katman ayarı korunur
      const prev = cur.parts.find(p => p.role === role);
      setDraft({ ...cur, parts: [...cur.parts.filter(p => p.role !== role), { ...(prev ?? {}), modelId: m.id, role }] });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const setHoles = (next: HoleSpec[]) => setDraft({ ...draftRef.current, holes: next });
  const removeHole = (id: string) => { setHoles((draftRef.current.holes ?? []).filter(h => h.id !== id)); if (selRef.current === id) setSelectedHole(null); };
  // Esc delik kipinden çıkar; Delete (bir giriş alanında değilken) seçili deliği siler
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? '').toLowerCase();
      if (e.key === 'Escape') setHoleMode(false);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selRef.current && tag !== 'input' && tag !== 'select' && tag !== 'textarea') { e.preventDefault(); removeHole(selRef.current); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEscapeOwner('leg-hole', holeMode);
  const parts = useDraftAssembly(draft, testH);
  const holes = draft.holes ?? [];
  const last = holes[holes.length - 1];
  const holeDefaults = { diameter: last?.diameter ?? HOLE_DEFAULTS.diameter, depth: last?.depth ?? HOLE_DEFAULTS.depth };
  const addHole = (at: PickAt) => {
    const h = newHole({ ...holeDefaults, part: at.part, dir: at.dir, pos: holePosFromLeg(at.point, at.part, parts) });
    setHoles([...(draftRef.current.holes ?? []), h]); setSelectedHole(h.id);
  };
  const changeHole = (id: string, patch: Partial<HoleSpec>) => setHoles((draftRef.current.holes ?? []).map(h => (h.id === id ? { ...h, ...patch } : h)));
  const stretchy = legModelHasStem(draft), natural = legModelDims(draft)?.height ?? 0;
  return (
    <>
      {/* YAPIŞIK üst blok: ad + önizleme (kenar çubuğu kayarken yerinde kalır) */}
      <div className="sticky top-0 z-30 -mx-1.5 -mt-1.5 px-1.5 pt-1.5 pb-1.5 flex flex-col gap-1.5" onClick={stop}
        style={{ background: '#f8f6f2', boxShadow: '0 6px 10px -8px rgba(40,30,20,0.18)' }}>
        <div className="flex items-center gap-1.5">
          <div className="yago-cell flex-1 min-w-0 h-[28px] px-2 flex items-center">
            <input type="text" value={draft.name} placeholder="Leg model" spellCheck={false} onChange={e => setDraft({ ...draft, name: e.target.value })}
              onKeyDown={e => { if (e.key === 'Enter') onSave(); if (e.key === 'Escape') onCancel(); }} className="yago-field yago-field-text" style={TEXT_INPUT} />
          </div>
          <ApplyBtn enabled={!busy && draft.parts.length > 0} onClick={onSave} title="Save" />
          <ExitBtn onClick={onCancel} />
        </div>
        <LegPreview leg={draft} parts={parts} height={testH} layers={layers} openSlot={openSlot} onSelectSlot={r => setOpenSlot(o => (o === r ? null : r))}
          holeMode={holeMode} onHoleMode={setHoleMode} holeRadius={holeDefaults.diameter / 2} selectedHoleId={selectedHole} onSelectHole={setSelectedHole} onAddHole={addHole} />
      </div>
      <QbSection title="Leg model" sub={draft.name || undefined}>
        <div className="flex flex-col gap-1.5" onClick={stop}>
          {/* Ayak yüksekliği (mm kutusu): uzayan parçalar bu boya uzar; uzayan parça yoksa ayak doğal boyunda sabit */}
          <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
            {stretchy
              ? <EditCell label="Leg height"><QbNum value={testH} min={1} w={56} onCommit={setTestH} /></EditCell>
              : <ReadCell label="Leg height"><ReadValue color="#a8a29e">{natural ? `${fmt1(natural)} · fixed` : '—'}</ReadValue></ReadCell>}
            <ReadCell label="Natural height"><ReadValue color="#57534e">{natural ? fmt1(natural) : '—'}</ReadValue></ReadCell>
          </div>
          <div className="flex flex-col gap-1">
            {SLOTS.map(s => <SlotRow key={s.role} role={s.role} draft={draft} setDraft={setDraft} onPick={pick} busy={busy} layers={layers}
              open={openSlot === s.role} onToggle={() => setOpenSlot(o => (o === s.role ? null : s.role))} />)}
          </div>
          {/* DELİKLER */}
          {draft.parts.length > 0 && (
            <div className="flex flex-col gap-1 pt-1">
              <div className="flex items-center gap-1.5 px-0.5">
                <span style={SECTION_LABEL}>Holes</span>
                {holes.length > 0 && <span className="text-[10px] font-semibold tabular-nums text-stone-400">{holes.length}</span>}
                <span className="min-w-0 truncate text-[10px] text-stone-400">{holeMode ? 'click a face or a snap point · Esc' : holes.length ? 'cut from the panel they touch · Delete removes the selected' : ''}</span>
                <div className="flex-1" />
                <CardAction compact icon={Drill} label={holeMode ? 'Done' : 'Add hole'} active={holeMode} tone="amber"
                  title={holeMode ? 'Leave hole mode' : 'Add a hole: click a part face or a snap point in the preview (corner · edge middle · circle centre)'} onClick={() => setHoleMode(!holeMode)} />
              </div>
              {holes.map((h, i) => (
                <HoleRow key={h.id} hole={h} index={i} legPos={holeLegPos(h, parts).map(round1) as Vec3} parts={parts} selected={selectedHole === h.id}
                  onSelect={() => setSelectedHole(s => (s === h.id ? null : h.id))} onChange={patch => changeHole(h.id, patch)} onRemove={() => removeHole(h.id)} />
              ))}
            </div>
          )}
          <input ref={fileRef} type="file" accept={ACCESSORY_ACCEPT} className="hidden" onChange={e => { void onFile(e.target.files); e.target.value = ''; }} />
          {(busy || error || info) && <div className={`px-1 text-[10.5px] ${busy ? 'text-stone-400' : error ? 'text-red-600' : 'text-stone-500'}`}>{busy ? 'Importing…' : error ?? info}</div>}
        </div>
      </QbSection>
    </>
  );
}

/* ═════════════════════════════════ Ayak seti ═════════════════════════════════ */
/** Set düzenleyici: model · köşe düzeni · mesafeler · yükseklik. Plan örnek iz (600 × 560) üstünde; yerleşince gerçek ize göre çözülür. */
function LegPresetEditor({ draft, setDraft, legModels, onSave, onCancel }: {
  draft: LegPreset; setDraft: (p: LegPreset) => void; legModels: LegModel[]; onSave: () => void; onCancel: () => void;
}) {
  const [hint, setHint] = useState<string | null>(null);
  const L = presetLayout(draft);
  const lm = legModels.find(m => m.id === draft.legModelId);
  const diameter = legModelDims(lm)?.diameter || 50;
  const modelOpts: Array<[string, string]> = legModels.length
    ? [...(lm ? [] : [['', 'Choose a leg model…'] as [string, string]]), ...legModels.map(m => [m.id, m.name] as [string, string])]
    : [['', 'No leg models yet — add one above']];
  const setLayout = (p: Partial<{ count: number; side: number; front: number; rear: number }>) => {
    const n = { ...L, ...p, count: ((p.count ?? L.count) as 4 | 5 | 6) };
    setDraft({ ...draft, ...n, rules: standardLegRules(n.count, n.side, n.front, n.rear) });
  };
  const points = useMemo(() => rectLegPoints({ ...L, diameter }, SAMPLE_W, SAMPLE_D), [L.count, L.side, L.front, L.rear, diameter]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="flex flex-col gap-1.5" onClick={stop} onMouseLeave={() => setHint(null)}>
      <div className="flex items-center gap-1.5">
        <div className="yago-cell flex-1 min-w-0 h-[28px] px-2 flex items-center">
          <input type="text" value={draft.name} placeholder="Leg set" spellCheck={false} onChange={e => setDraft({ ...draft, name: e.target.value })}
            onKeyDown={e => { if (e.key === 'Enter') onSave(); if (e.key === 'Escape') onCancel(); }} className="yago-field yago-field-text" style={TEXT_INPUT} />
        </div>
        <ApplyBtn enabled={!!lm || !legModels.length} onClick={onSave} title={lm || !legModels.length ? 'Save' : 'Choose a leg model first'} />
        <ExitBtn onClick={onCancel} />
      </div>
      <div className="flex items-center gap-1.5">
        <div className="flex-1 min-w-0 flex">
          <SelectBox label="Model" className="flex-1" value={lm ? lm.id : ''} options={modelOpts} title="Foot model (Leg models above) — Ø comes from it" onChange={v => setDraft({ ...draft, legModelId: v || null })} />
        </div>
      </div>
      <LegLayoutDiagram points={points} footprint={[{ x: 0, y: 0 }, { x: SAMPLE_W, y: 0 }, { x: SAMPLE_W, y: SAMPLE_D }, { x: 0, y: SAMPLE_D }]} facing="z+"
        diameter={diameter} active={hint} className="w-full" />
      <LegLayoutCells legs={L} diameter={diameter}
        onChange={setLayout} hint={hint} onHint={setHint}
        heightCell={<EditCell label="Height" title="Default height of a free set (a set under a bottom panel follows the panel)">
          <QbNum value={draft.height} min={1} onCommit={v => setDraft({ ...draft, height: v })} />
        </EditCell>} />
    </div>
  );
}

/* ═════════════════════════════════ Katmanlar ═════════════════════════════════
   Satır: renk · ad (yerinde düzenlenir) · kullanan parça sayısı · sil. */
function LayerRow({ layer, uses }: { layer: AccessoryLayer; uses: number }) {
  const [name, setName] = useState(layer.name);
  useEffect(() => setName(layer.name), [layer.name]);
  const commit = () => { const n = name.trim() || layer.name; if (n !== layer.name) void saveAccessoryLayer({ ...layer, name: n }); else setName(layer.name); };
  return (
    <div className={ROW}>
      <label className="relative shrink-0 w-[18px] h-[18px] rounded-full ring-1 ring-black/10 cursor-pointer overflow-hidden" style={{ background: layer.color }} title="Colour — click to change">
        <input type="color" value={layer.color} onChange={e => void saveAccessoryLayer({ ...layer, color: e.target.value })}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
      </label>
      <input type="text" value={name} spellCheck={false} onChange={e => setName(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setName(layer.name); (e.target as HTMLInputElement).blur(); } }}
        className="yago-field yago-field-text" style={TEXT_INPUT} title="Layer name — click to rename" />
      <span className={`shrink-0 ${MUTED}`} title="Parts on this layer">{uses ? `${uses} part${uses === 1 ? '' : 's'}` : 'unused'}</span>
      <button type="button" title={uses ? 'Delete the layer — its parts become unlayered' : 'Delete'} onClick={() => void deleteAccessoryLayer(layer.id)} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
    </div>
  );
}
function LayersPanel() {
  const { accessoryLayers, legModels, connectors } = useStoreFields('accessoryLayers', 'legModels', 'connectors');
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }}>
      <QbSection title="Layers" sub="shared by every accessory part"
        trailing={<CardAction compact icon={Plus} label="New" title="New layer" onClick={() => void saveAccessoryLayer(newAccessoryLayer(`Layer ${accessoryLayers.length + 1}`))} />}>
        {!accessoryLayers.length ? <Empty /> : (
          <div className="flex flex-col gap-1">
            {accessoryLayers.map(l => <LayerRow key={l.id} layer={l} uses={layerUseCount(l.id, legModels, connectors)} />)}
          </div>
        )}
      </QbSection>
    </div>
  );
}

/* ═════════════════════════════════ PANEL KURALLARI (kenar bandı + bağlayıcı — SİHİRBAZ) ═════════════════════════════════
   Kural = panel rolü (tipi) × kenar → BANT kalınlığı + BAĞLAYICI grubu (sabit · hareketli) + DELİK YÜZÜ (çekirdek: ConnectorService).
   SİHİRBAZ: her sayfa TEK, sade bir örnek dolap — 1 Standard · 2 – 3 Traverses (yatay · dikey) · 4 Column · 5 Beam · 6 Blind corner · 7 Corner.
      Üstteki şerit: adımlar + Back / Next. Her sayfa yalnız KENDİ rollerini sorar (CAB_OWN); önceki sayfada tanımlanan panel sonraki
      sayfalarda soluk durur, yeniden sorulmaz. Kolon / kiriş sayfasında çentik alan paneller yalnız ÇENTİK kenarları için sorulur (CAB_NOTCH).
   GÖRÜNÜM DİLİ: tek renkli, sakin çizim — ayar girilmemiş dolap düz bir çizgi resmidir; ayar yalnız işaret ekler (bkz. RC): bantlı kenar kalın
      koyu çizgi · bağlayıcılı kenarda deliklerin gireceği yüzde ince çelik mavisi çizgi + üzerinde bağlayıcı yerleri (küçük boncuk: sabit dolu,
      hareketli halka) · turuncu yalnız seçimde. Delik izi (kam yuvası) ÇİZİLMEZ.
   1) DOLAP (3B, döndürülebilir): parçaya tık → seçilir; ‹ › sayfanın panelleri arasında sırayla gezer. Küçük kalem / çift tık → öteki parçalar
      animasyonla DAĞILIR, yalnız o parça kalır, kamera ona döner (kenar parçada da seçilir; geniş yüze tık → delikler o yüze).
   2) KENAR TABLOSU (Assembly.EdgeRuleTable — dolapta da, tek parçada da görünümün altında): satır = kenar (çentik ayrı satır: "Rear notch"),
      sütun = Band · Connectors · Holes on; en üstte "All edges". Hücre yalın yazı ("—" = ayar yok), tık → küçük liste. Satıra gelince /
      tıklayınca kenar parçada turuncu yanar; bağlayıcılı satır seçilince altında dizilim şeridi açılır.
   3) ROL KOPYALARI: rol çoğaltılır ("Fixed shelf 2"), adı değişir, kendi kuralı olur; panel yerleştirilirken o yüzeyin rol seçenekleri
      arasında çıkar (Assembly › yerleştirme şeridi). Ayarlar aynı bakıştaki başka rollere kopyalanabilir.
   Köşe dolabında kenar rolü çekirdekteki gibi KONUMA göre verilir (kenarın baktığı gövde yüzünün rolü).
   Bu ekran açıkken kenar çubuğu genişler (Ui.SIDEBAR_WIDE). Her değişiklik anında kaydedilir; sahne yeniden boyanır / gövdeler yeniden üretilir. */
const PT = { stroke: '#8a8073', fill: '#efe6d4', ghost: '#cfc7bc', sel: '#ea580c', ink: '#44403c', mute: '#a39b91', dark: '#292524' } as const;
/** Kenardaki bağlayıcıların renkleri (sıra numarasına göre): turuncu · petrol · mor · hardal. */
const RULE_COLORS = ['#ea580c', '#0f766e', '#6d5fa3', '#a16207'] as const;
/** Işına yanıt: varsayılan / hiç (kipine göre açılıp kapanan nesnelerde `undefined` verilemez). */
const MESH_RAY = THREE.Mesh.prototype.raycast, NO_RAY = () => null;

// ───────── 1. Temsili dolaplar (sihirbaz sayfaları) ─────────
/** Temsili dolap (mm, gövde-yerel: x sol → sağ · y yukarı · z arka → ön). cw × cd = kolon (sol arka köşe) · bh × bd = kiriş (üst arka). */
const CAB = { W: 900, H: 780, D: 540, T: 18, PL: 100, cw: 160, cd: 140, bh: 130, bd: 200 } as const;
/** Örnek dolabın tabanı: baza ya da ayak (ayakta baza parçaları yok, yanlar alt panel hizasından başlar). */
type CabBase = 'plinth' | 'legs';
/** SİHİRBAZ SAYFASI = bir örnek dolap. Sırayla: düz gövde · yatay kayıtlı · dikey kayıtlı · kolonlu · kirişli · kör köşe · köşe. Her sayfa yalnız
 *  KENDİ rollerini sorar (CAB_OWN); önceki sayfada tanımlanan roller sonrakilerde soluk durur, yeniden sorulmaz. Kolon / kiriş sayfasında
 *  çentik alan paneller (CAB_NOTCH) yalnız ÇENTİK kenarları için sorulur. */
type CabTemplate = 'cabinet' | 'railsH' | 'railsV' | 'column' | 'beam' | 'blind' | 'corner' | 'drawer';
const CAB_PAGES: Array<{ key: CabTemplate; label: string; sub: string }> = [
  { key: 'cabinet', label: 'Standard cabinet', sub: 'Sides, top, bottom, shelves, divider and plinth' },
  { key: 'railsH', label: 'Traverses · horizontal', sub: 'Lying traverses instead of a full top / bottom panel' },
  { key: 'railsV', label: 'Traverses · vertical', sub: 'Standing traverses instead of a full top / bottom panel' },
  { key: 'column', label: 'Column cabinet', sub: 'Panels boxing the column + the notch edges it leaves' },
  { key: 'beam', label: 'Beam cabinet', sub: 'Panels boxing the beam + the notch edges it leaves' },
  { key: 'blind', label: 'Blind corner', sub: 'Blind door, extra piece and inner extra piece' },
  { key: 'corner', label: 'Corner cabinet', sub: 'The corner post where the two backs meet' },
  { key: 'drawer', label: 'Drawer box', sub: 'Left and right side, front, back, bottom and the door of a drawer box' },
];
/** Dolaptaki parçanın rolü (yerleşik rol; kopyalar tabanlarının parçasında gösterilir). */
type CabKey = BasePanelTypeId;
/** Yön + nokta → kenar rolü (çekirdekteki `roleOfDir` ile aynı: o yöne bakan gövde yüzlerinden noktanın önündeki). */
type RoleAt = (d: Vec3, at: Vec3) => PanelEdgeDir | null;
/** Parça: `ax` (kalınlık) ekseni boyunca çekilmiş çokgen. Çokgen ekseni izleyen iki eksende: ax 0 → (y, z) · 1 → (z, x) · 2 → (x, y).
 *  `id` = şablonda tekil (aynı rolden iki parça olabilir: köşe dolabının iki arkalığı, iki dikmesi). `plane` / `hidden` = bakış ve görünmeyen
 *  geniş yüz eksenden çıkarılamıyorsa (köşe dolabında x'e dik duran arkalık / dikme önseldir). `roleAt` = kenar rolü konuma bağlıysa (L gövde). */
type CabPart = {
  id: string; key: CabKey; ax: 0 | 1 | 2; from: number; to: number; poly: Array<[number, number]>; pale?: boolean;
  plane?: Exclude<PanelPlane, 'any'>; hidden?: 1 | -1; roleAt?: RoleAt;
  /** bu sayfada yalnız GÖSTERİLİR (seçilmez): kuralı önceki bir sayfada verilen rol */ locked?: boolean;
  /** bu sayfada yalnız ÇENTİK kenarları sorulur (kolonun / kirişin çentik açtığı, öteki kenarları önceki sayfada tanımlı panel) */ notchOnly?: boolean;
};
/** Duvardaki / yandaki hacim (tıklanmaz): kolon · kiriş · komşu dolap. */
type CabGhost = { label: string; min: Vec3; max: Vec3; labelAt: Vec3; order: number };
/** Sayfanın sahnesi: parçalar + hayalet hacimler + dağılmanın merkezi + dolaba bakış. */
type CabScene = { parts: CabPart[]; ghosts: CabGhost[]; center: Vec3; goal: CamGoal; /** ayak noktaları (x, z) — ayaklı tabanda */ legs: Array<[number, number]> };
const AXV = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const to3 = (ax: number, u: number, v: number, t: number): Vec3 => { const p: Vec3 = [0, 0, 0]; p[ax] = t; p[(ax + 1) % 3] = u; p[(ax + 2) % 3] = v; return p; };
/** Kutu → parça: kalınlık = en küçük ölçü. */
function boxPart(key: CabKey, a: Vec3, b: Vec3, more?: Partial<CabPart>): CabPart {
  const size = [0, 1, 2].map(i => b[i] - a[i]), ax = size.indexOf(Math.min(...size)) as 0 | 1 | 2, u = (ax + 1) % 3, v = (ax + 2) % 3;
  return { id: key, key, ax, from: a[ax], to: b[ax], poly: [[a[u], a[v]], [b[u], a[v]], [b[u], b[v]], [a[u], b[v]]], ...more };
}
/** Yatay parça: üstten çokgen (x, z köşeleri), `y` yüksekliğinde. */
const flatPart = (key: CabKey, y: number, pts: Array<[number, number]>): CabPart => ({ id: key, key, ax: 1, from: y, to: y + CAB.T, poly: pts.map(([x, z]) => [z, x]) });
/** Bazalar (ayaklı tabanda yok). `x0` = arka bazanın sol ucu (kolonlu dolapta kolonun yanından başlar). */
const plinthParts = (legs: boolean, x0: number = CAB.T): CabPart[] => (legs ? [] : [
  boxPart('frontPlinth', [CAB.T, 0, CAB.D - 50 - CAB.T], [CAB.W - CAB.T, CAB.PL, CAB.D - 50]), boxPart('rearPlinth', [x0, 0, 60], [CAB.W - CAB.T, CAB.PL, 60 + CAB.T]),
]);
/** 1 · DÜZ GÖVDE: yanlar geçer, üst / alt arada; dikme, sabit + hareketli raf, arkalık, ön + arka baza. Kolon, kiriş, kayıt YOK. */
function standardParts(legs: boolean): CabPart[] {
  const { W, H, D, T, PL } = CAB, yB = PL + T, yU = H - T, zB = 18, xd = 500, y0 = legs ? PL : 0;
  return [
    boxPart('leftSide', [0, y0, 0], [T, H, D]), boxPart('rightSide', [W - T, y0, 0], [W, H, D]),
    boxPart('top', [T, H - T, 0], [W - T, H, D]), boxPart('bottom', [T, PL, 0], [W - T, PL + T, D]),
    boxPart('back', [T, yB, 10], [W - T, yU, 18], { pale: true }),
    boxPart('divider', [xd, yB, zB], [xd + T, yU, D - 20]),
    boxPart('fixedShelf', [T, 430, zB], [xd, 448, D - 20]),
    boxPart('adjustableShelf', [xd + T + 1, 330, zB + 2], [W - T - 1, 348, D - 45]),
    ...plinthParts(legs),
  ];
}
/** 2 – 3 · KAYITLI GÖVDE: üst / alt panel yerine önde + arkada kayıtlar — yatay (yatık) ya da dikey (ayakta). */
function railParts(vertical: boolean, legs: boolean): CabPart[] {
  const { W, H, D, T, PL } = CAB, yB = PL + T, zB = 18, y0 = legs ? PL : 0;
  return [
    boxPart('leftSide', [0, y0, 0], [T, H, D]), boxPart('rightSide', [W - T, y0, 0], [W, H, D]),
    boxPart('back', [T, yB, 10], [W - T, H - T, 18], { pale: true }),
    ...(vertical ? [
      boxPart('topFrontRailV', [T, H - 90, D - T], [W - T, H, D]), boxPart('topRearRailV', [T, H - 90, zB], [W - T, H, zB + T]),
      boxPart('bottomFrontRailV', [T, PL, D - T], [W - T, PL + 90, D]), boxPart('bottomRearRailV', [T, PL, zB], [W - T, PL + 90, zB + T]),
    ] : [
      boxPart('topFrontRailH', [T, H - T, D - 110], [W - T, H, D]), boxPart('topRearRailH', [T, H - T, 0], [W - T, H, 110]),
      boxPart('bottomFrontRailH', [T, PL, D - 110], [W - T, PL + T, D]), boxPart('bottomRearRailH', [T, PL, 0], [W - T, PL + T, 110]),
    ]),
    ...plinthParts(legs).slice(0, 1),
  ];
}
/** 4 · KOLONLU GÖVDE: sol arka köşede kolon (yerden tavana). Kolonu iki panel döner (yan + ön); alt, üst ve sabit raf kolonun çevresinde
 *  ÇENTİKLİDİR — çentik kenarları ayrıca sorulur. */
function columnParts(legs: boolean): CabPart[] {
  const { W, H, D, T, PL, cw, cd } = CAB, yB = PL + T, yU = H - T, zB = 18, y0 = legs ? PL : 0;
  const el = (key: CabKey, y: number): CabPart => ({ id: key, key, ax: 1, from: y, to: y + T, poly: [[0, cw], [0, W - T], [D, W - T], [D, T], [cd, T], [cd, cw]] });
  return [
    boxPart('leftSide', [0, y0, cd], [T, H, D]), boxPart('rightSide', [W - T, y0, 0], [W, H, D]),
    el('bottom', PL), el('top', H - T),
    boxPart('back', [cw + T, yB, 10], [W - T, yU, 18], { pale: true }),
    boxPart('columnSide', [cw, yB, 0], [cw + T, yU, cd + T]), boxPart('columnFront', [T, yB, cd], [cw, yU, cd + T]),
    { id: 'fixedShelf', key: 'fixedShelf', ax: 1, from: 430, to: 448, poly: [[zB, cw + T], [zB, W - T], [D - 20, W - T], [D - 20, T], [cd + T, T], [cd + T, cw + T]] },
    ...plinthParts(legs, cw + T),
  ];
}
/** 5 · KİRİŞLİ GÖVDE: üst arkada kiriş (boydan boya). Kirişi iki panel döner (ön + yatay); yanlar ve dikme kirişin altında / önünde
 *  ÇENTİKLİDİR — çentik kenarları ayrıca sorulur. */
function beamParts(legs: boolean): CabPart[] {
  const { W, H, D, T, PL, bh, bd } = CAB, yB = PL + T, yU = H - bh - T, zB = 18, xd = 500, y0 = legs ? PL : 0;
  const side = (key: CabKey, x: number): CabPart => ({ id: key, key, ax: 0, from: x, to: x + T, poly: [[y0, 0], [H - bh, 0], [H - bh, bd], [H, bd], [H, D], [y0, D]] });
  return [
    side('leftSide', 0), side('rightSide', W - T),
    boxPart('top', [T, H - T, bd], [W - T, H, D]), boxPart('bottom', [T, PL, 0], [W - T, PL + T, D]),
    boxPart('back', [T, yB, 10], [W - T, yU, 18], { pale: true }),
    boxPart('beamHoriz', [T, yU, zB], [W - T, yU + T, bd + T]), boxPart('beamFront', [T, H - bh, bd], [W - T, H - T, bd + T]),
    { id: 'divider', key: 'divider', ax: 0, from: xd, to: xd + T, poly: [[yB, zB], [yU, zB], [yU, bd + T], [H - T, bd + T], [H - T, D - 20], [yB, D - 20]] },
    ...plinthParts(legs),
  ];
}
/** KÖR KÖŞE DOLABI (W = gövde eni · bw = kör kapağın eni · fw = ekstra parçanın eni): önün solu KÖR KAPAK ile kapalıdır (önüne komşu dolap
 *  gelir), sağında dar EKSTRA PARÇA, onun arkasında (gövdenin içinde) İÇ EKSTRA PARÇA durur; kalan açıklık asıl kapağındır. */
const BLIND = { W: 1000, bw: 430, fw: 80 } as const;
function blindParts(legs: boolean): CabPart[] {
  const { H, D, T, PL } = CAB, { W, bw, fw } = BLIND, yB = PL + T, yU = H - T, zF = D + 2, y0 = legs ? PL : 0;
  return [
    boxPart('leftSide', [0, y0, 0], [T, H, D]), boxPart('rightSide', [W - T, y0, 0], [W, H, D]),
    boxPart('bottom', [T, PL, 0], [W - T, PL + T, D]), boxPart('top', [T, H - T, 0], [W - T, H, D]),
    boxPart('back', [T, yB, 10], [W - T, yU, 18], { pale: true }),
    // İçeride iki sabit raf (kör bölüm dahil boydan boya)
    boxPart('fixedShelf', [T, 330, 18], [W - T, 348, D - 40]), boxPart('fixedShelf', [T, 555, 18], [W - T, 573, D - 40], { id: 'fixedShelf#2' }),
    ...(legs ? [] : [boxPart('frontPlinth', [T, 0, D - 50 - T], [W - T, PL, D - 50])]),
    boxPart('fillerInner', [bw - 22, yB, D - T], [bw + fw + 22, yU, D]),
    boxPart('blindDoor', [3, PL + 3, zF], [bw, H - 3, zF + T]),
    boxPart('filler', [bw + 3, PL + 3, zF], [bw + fw, H - 3, zF + T]),
  ];
}
/** KÖŞE DOLABI (L gövde; X × Z = iki duvar boyunca ölçüler · L = kol derinliği · pw = dikmenin eni): iki arka duvar x = 0 ve z = 0'da, iç
 *  köşede buluşur; ön = çentiğin iki yüzü. ARKA KÖŞE DİKMESİ iki arkalığın buluştuğu köşede durur (hızlı gövde: Back corner). */
const CORNER = { X: 1000, Z: 900, L: 540, pw: 100 } as const;
type BodyFace = { role: PanelEdgeDir; n: Vec3; min: Vec3; max: Vec3 };
/** Gövde yüzleri → rol çözücü. Çekirdekteki `roleOfDir` puanı: yüz noktanın gerisindeyse en sona · sonra izdüşümün yüze uzaklığı · sonra düzleme
 *  uzaklık (L gövdede aynı yöne bakan iki yüzün rolü farklıdır: kolun ucu "left / right", çentik yüzü "front"). */
const faceRoleAt = (faces: BodyFace[]): RoleAt => (d, at) => {
  let best: { role: PanelEdgeDir; score: number } | null = null;
  for (const f of faces) {
    if (f.n[0] * d[0] + f.n[1] * d[1] + f.n[2] * d[2] <= 0.9) continue;
    let along = 0, outside = 0;
    for (let a = 0; a < 3; a++) {
      along += ((f.min[a] + f.max[a]) / 2 - at[a]) * d[a];
      if (Math.abs(d[a]) < 0.5) outside += Math.max(0, f.min[a] - at[a] - 1, at[a] - f.max[a] - 1);
    }
    const score = (along < -2 ? 1e6 : 0) + outside * 4 + Math.max(0, along);
    if (!best || score < best.score) best = { role: f.role, score };
  }
  return best?.role ?? null;
};
function cornerParts(legs: boolean): CabPart[] {
  const { H, T, PL } = CAB, { X, Z, L, pw } = CORNER, yB = PL + T, yU = H - T, b = 18, s = L - 20, p = L - 50, y0 = legs ? PL : 0;
  const roleAt = faceRoleAt([
    { role: 'rear', n: [-1, 0, 0], min: [0, 0, 0], max: [0, H, Z] }, { role: 'rear', n: [0, 0, -1], min: [0, 0, 0], max: [X, H, 0] },
    { role: 'right', n: [1, 0, 0], min: [X, 0, 0], max: [X, H, L] }, { role: 'front', n: [1, 0, 0], min: [L, 0, L], max: [L, H, Z] },
    { role: 'left', n: [0, 0, 1], min: [0, 0, Z], max: [L, H, Z] }, { role: 'front', n: [0, 0, 1], min: [L, 0, L], max: [X, H, L] },
  ]);
  const el: Array<[number, number]> = [[0, 0], [X - T, 0], [X - T, L], [L, L], [L, Z - T], [0, Z - T]];
  const parts: CabPart[] = [
    boxPart('rightSide', [X - T, y0, 0], [X, H, L]),
    boxPart('leftSide', [0, y0, Z - T], [L, H, Z], { plane: 'side', hidden: 1 }),
    flatPart('bottom', PL, el), flatPart('top', H - T, el),
    boxPart('back', [10, yB, 10], [X - T, yU, b], { pale: true }),
    boxPart('back', [10, yB, b], [b, yU, Z - T], { id: 'back#2', pale: true, plane: 'frontal' }),
    // Dikmeler (hızlı gövdenin "Both · 1 passes" düzeni): 1. arkalığın önündeki köşeye kadar geçer, 2. arkalığınki ona dayanır.
    boxPart('cornerPost', [b, yB, b], [b + pw, yU, b + T]),
    boxPart('cornerPost', [b, yB, b + T], [b + T, yU, b + T + pw], { id: 'cornerPost#2', plane: 'frontal' }),
    flatPart('fixedShelf', 430, [[b + pw, b], [X - T, b], [X - T, s], [s, s], [s, Z - T], [b, Z - T], [b, b + T + pw], [b + T, b + T + pw], [b + T, b + T], [b + pw, b + T]]),
    ...(legs ? [] : [boxPart('frontPlinth', [p, 0, p - T], [X - T, PL, p]), boxPart('frontPlinth', [p - T, 0, p - T], [p, PL, Z - T], { id: 'frontPlinth#2', plane: 'frontal' })]),
  ];
  return parts.map(q => ({ ...q, roleAt }));
}
/** Sayfanın KENDİ rolleri — yalnız bunlar o sayfada seçilip bütün kenarlarıyla ayarlanır (sıra = sihirbazın panel sırası). Bir rol ilk
 *  geçtiği sayfada tanımlanır; sonraki sayfalarda yalnız görünür (kuralı oradan gelir), yeniden sorulmaz. */
const CAB_OWN: Record<CabTemplate, CabKey[]> = {
  cabinet: ['leftSide', 'rightSide', 'top', 'bottom', 'fixedShelf', 'adjustableShelf', 'divider', 'back', 'frontPlinth', 'rearPlinth'],
  railsH: ['topFrontRailH', 'topRearRailH', 'bottomFrontRailH', 'bottomRearRailH'],
  railsV: ['topFrontRailV', 'topRearRailV', 'bottomFrontRailV', 'bottomRearRailV'],
  column: ['columnSide', 'columnFront'], beam: ['beamFront', 'beamHoriz'],
  blind: ['blindDoor', 'filler', 'fillerInner'], corner: ['cornerPost'],
  drawer: ['drawerLeft', 'drawerRight', 'drawerFront', 'drawerBack', 'drawerBottom', 'drawerDoor'],
};
/** Sayfada ÇENTİK kenarları sorulan paneller (öteki kenarları daha önce tanımlı). */
const CAB_NOTCH: Partial<Record<CabTemplate, CabKey[]>> = { column: ['fixedShelf', 'bottom', 'top'], beam: ['leftSide', 'rightSide', 'divider'] };
function cabScene(template: CabTemplate, base: CabBase): CabScene {
  const sc = cabSceneOf(template, base === 'legs'), own = CAB_OWN[template], notch = CAB_NOTCH[template] ?? [];
  return { ...sc, parts: sc.parts.map(p => (own.includes(p.key) ? p : notch.includes(p.key) ? { ...p, notchOnly: true } : { ...p, locked: true })) };
}
/** Sayfada sırayla gezilen parçalar (rol başına ilk parça): önce sayfanın kendi rolleri, sonra çentiği sorulan paneller. */
const cabSteps = (template: CabTemplate, parts: CabPart[]): string[] =>
  [...CAB_OWN[template], ...(CAB_NOTCH[template] ?? [])].flatMap(k => { const p = parts.find(q => q.key === k); return p ? [p.id] : []; });
function cabSceneOf(template: CabTemplate, legs: boolean): CabScene {
  const { W, H, D, T, PL, cw, cd, bh, bd } = CAB, k = 70;   // k = ayağın alt panelin köşesinden içeri mesafesi
  const four = (w: number): Array<[number, number]> => [[k, k], [w - k, k], [k, D - k], [w - k, D - k]];
  const mid: Vec3 = [W / 2, H / 2, D / 2];
  if (template === 'drawer') {
    // ÇEKMECE KASASI (Accessories › Drawer box): yanlar geçer, ön / arka arada, taban kanalda, önde temsili kapak. Üstü açık — yukarıdan bakılır.
    const w = 560, h = 170, d = 500, t = 16, g = 8, dt = 18, ov = 20;
    return {
      legs: [], ghosts: [], center: [w / 2, h / 2, d / 2], goal: cabGoal('drawer', [w / 2 - 10, h / 2 - 34, d / 2], 2150, [0.4, 0.52, 0.76]),
      parts: [
        boxPart('drawerLeft', [0, 0, 0], [t, h, d]), boxPart('drawerRight', [w - t, 0, 0], [w, h, d]),
        boxPart('drawerBack', [t, 0, 0], [w - t, h, t]), boxPart('drawerFront', [t, 0, d - t], [w - t, h, d]),
        boxPart('drawerBottom', [t - g, 12, t - g], [w - t + g, 20, d - t + g], { pale: true }),
        boxPart('drawerDoor', [-ov, -15, d], [w + ov, h + 30, d + dt]),
      ],
    };
  }
  if (template === 'blind') {
    const { W: bW, bw } = BLIND, z0 = D + T + 6;
    return {
      legs: legs ? four(bW) : [],
      parts: blindParts(legs), center: [bW / 2, H / 2, D / 2], goal: cabGoal('blind', [bW / 2 - 30, H / 2 - 28, D / 2 + 70], 2860),
      ghosts: [{ label: 'NEXT CABINET', min: [-34, 0, z0], max: [bw - 14, PL, z0 + 400], labelAt: [bw / 2 - 30, PL + 2, z0 + 210], order: 1 }],
    };
  }
  if (template === 'corner') {
    const { X, Z, L } = CORNER;
    return { legs: legs ? ([[k, k], [X - k, k], [X - k, L - k], [L - k, L - k], [L - k, Z - k], [k, Z - k]]) : [], parts: cornerParts(legs), center: [X / 2, H / 2, Z / 2], goal: cabGoal('corner', [X / 2 - 60, H / 2 - 34, Z / 2 - 50], 3420, [0.6, 0.3, 0.74]), ghosts: [] };
  }
  if (template === 'column') return {
    legs: legs ? ([[k, D - k], [W - k, D - k], [W - k, k], [cw + 50, k], [k, cd + 50]]) : [],
    parts: columnParts(legs), center: mid, goal: cabGoal('column', [W / 2 - 30, H / 2 - 6, D / 2 - 10], 2860),
    ghosts: [{ label: 'COLUMN', min: [-34, 0, -34], max: [cw, H + 44, cd], labelAt: [cw / 2 - 16, H + 62, cd / 2 - 16], order: 1 }],
  };
  if (template === 'beam') return {
    legs: legs ? four(W) : [],
    parts: beamParts(legs), center: mid, goal: cabGoal('beam', [W / 2 - 10, H / 2 - 8, D / 2 - 10], 2860),
    ghosts: [{ label: 'BEAM', min: [-34, H - bh, -34], max: [W + 34, H + 44, bd], labelAt: [W * 0.72, H + 18, bd + 2], order: 3 }],
  };
  return {
    legs: legs ? four(W) : [],
    parts: template === 'cabinet' ? standardParts(legs) : railParts(template === 'railsV', legs), center: mid,
    goal: cabGoal(template, [W / 2 - 10, H / 2 - 28, D / 2], 2720), ghosts: [],
  };
}
function cabGeometry(p: Pick<CabPart, 'ax' | 'from' | 'to' | 'poly'>): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(p.poly.map(([u, v]) => new THREE.Vector2(u, v))), { depth: p.to - p.from, bevelEnabled: false });
  // Çokgen düzlemi (u, v) + çekme yönü → gövde eksenleri; taban sağ-elli kalır (yüzler ters dönmez).
  return g.applyMatrix4(new THREE.Matrix4().makeBasis(AXV[(p.ax + 1) % 3], AXV[(p.ax + 2) % 3], AXV[p.ax]).setPosition(AXV[p.ax].clone().multiplyScalar(p.from)));
}
/** Parçanın geniş yüzü (düz çokgen; `sign` + → `to` yüzü): üzerine gelinen yüzün vurgusu. */
function cabFaceGeometry(p: CabPart, sign: 1 | -1): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(new THREE.Shape(p.poly.map(([u, v]) => new THREE.Vector2(u, v))));
  return g.applyMatrix4(new THREE.Matrix4().makeBasis(AXV[(p.ax + 1) % 3], AXV[(p.ax + 2) % 3], AXV[p.ax]).setPosition(AXV[p.ax].clone().multiplyScalar(sign > 0 ? p.to + 0.7 : p.from - 0.7)));
}
/** Katının keskin kenarları → çizgi parçası noktaları (kalın çizgi için; ince `lineSegments` panelleri seçtirmiyordu). */
function edgeSegments(geo: THREE.BufferGeometry): Vec3[] {
  const e = new THREE.EdgesGeometry(geo, 20), pos = e.getAttribute('position') as THREE.BufferAttribute, out: Vec3[] = [];
  for (let i = 0; i < pos.count; i++) out.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
  e.dispose();
  return out;
}
/** Örnek dolabın eksen yönü → kenar rolü (x sol → sağ · y yukarı · z arka → ön) ve tersi. */
const CAB_ROLE: Array<[PanelEdgeDir, PanelEdgeDir]> = [['left', 'right'], ['bottom', 'top'], ['rear', 'front']];
const ROLE_VEC: Record<PanelEdgeDir, Vec3> = { left: [-1, 0, 0], right: [1, 0, 0], bottom: [0, -1, 0], top: [0, 1, 0], rear: [0, 0, -1], front: [0, 0, 1] };
const CAB_PLANE = ['side', 'horizontal', 'frontal'] as const;
/** Kenar satırlarının sırası (önce ön: en çok ayarlanan kenar). */
const EDGE_ROW_ORDER: PanelEdgeDir[] = ['front', 'rear', 'left', 'right', 'top', 'bottom'];
const add3 = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dotV = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Parçanın kenarı = çokgenin bir kenarı (kalınlığın ortasında a → b); rol = dış normalin baktığı yön. Çentikli parçada aynı role birden çok kenar
 *  bakar; `notch` = kenar, parçanın o yöndeki en dış hizasından İÇERİDE (kolon / kiriş çentiği, L panelin iç köşesi) — çekirdekle aynı ölçüt. */
type PartEdge = { role: PanelEdgeDir; a: Vec3; b: Vec3; n: Vec3; len: number; notch: boolean };
/** `keys` = kenar anahtarları (Assembly.edgeKeyOf): önce ana kenarlar (rolün kendisi), sonra çentikler (`rol@n`). */
type PartInfo = { plane: Exclude<PanelPlane, 'any'>; roles: PanelEdgeDir[]; keys: string[]; edges: PartEdge[]; center: Vec3; /** kutunun yarı ölçüleri */ half: Vec3; mid: number; thick: number };
function partInfo(p: CabPart): PartInfo {
  const { ax, poly } = p, mid = (p.from + p.to) / 2, n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const [u, v] = poly[i], [u2, v2] = poly[(i + 1) % n]; area += u * v2 - u2 * v; }
  const k = area > 0 ? 1 : -1, pts = poly.map(([u, v]) => to3(ax, u, v, mid));
  const edges: PartEdge[] = poly.map(([u, v], i) => {
    const [u2, v2] = poly[(i + 1) % n], du = u2 - u, dv = v2 - v, len = Math.hypot(du, dv) || 1;
    const nrm = to3(ax, (k * dv) / len, (-k * du) / len, 0), a = [0, 1, 2].reduce((m, j) => (Math.abs(nrm[j]) > Math.abs(nrm[m]) ? j : m), 0);
    const pa = pts[i], pb = pts[(i + 1) % n];
    const role = p.roleAt?.(nrm, [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2]) ?? CAB_ROLE[a][nrm[a] > 0 ? 1 : 0];
    return { role, a: pa, b: pb, n: nrm, len: round1(len), notch: Math.max(...pts.map(q => dotV(q, nrm))) - dotV(pa, nrm) > 0.6 };
  });
  const us = poly.map(q => q[0]), vs = poly.map(q => q[1]);
  const lo = to3(ax, Math.min(...us), Math.min(...vs), p.from), hi = to3(ax, Math.max(...us), Math.max(...vs), p.to);
  const plane = p.plane ?? CAB_PLANE[ax];
  return {
    plane, roles: EDGE_ROW_ORDER.filter(r => edges.some(e => e.role === r)), edges, mid, thick: p.to - p.from,
    keys: [...EDGE_ROW_ORDER.filter(r => edges.some(e => e.role === r && !e.notch)), ...EDGE_ROW_ORDER.filter(r => edges.some(e => e.role === r && e.notch)).map(r => `${r}@n`)],
    center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], half: [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2],
  };
}
/** Anahtarın en uzun kenarı (etiketin durduğu, dizilim önizlemesinin boyunu veren kenar). */
const mainEdgeOf = (info: PartInfo, key: string): PartEdge | undefined => info.edges.filter(e => edgeKeyOf(e) === key).sort((x, y) => y.len - x.len)[0];
/** Yüz deliklerinin VARSAYILAN (görünmeyen) geniş yüzü, kalınlık ekseninde işaret olarak — çekirdekteki `hiddenFaceRole` ile aynı kural:
 *  üst panel / üst kayıt → üst · öteki yataylar → alt · önsel → arka · yan → dolabın ortasından uzağa (tam ortada sol) · kolon / kiriş paneli →
 *  kolona / kirişe bakan yüz. `flip` öteki yüze alır. */
function holeFaceSign(part: CabPart, info: PartInfo, flip: boolean): 1 | -1 {
  const hidden = part.hidden ?? (part.key === 'beamHoriz' ? 1 : part.key === 'columnSide' || part.key === 'columnFront' || part.key === 'beamFront' ? -1
    : info.plane === 'horizontal' ? (part.key.startsWith('top') ? 1 : -1) : info.plane === 'frontal' ? -1 : info.mid > CAB.W / 2 + 1 ? 1 : -1);
  return (flip ? -hidden : hidden) as 1 | -1;
}
/** KURAL EKRANININ RENKLERİ — tek renkli, sakin çizim dili: fildişi levha + ince taş rengi çizgi. Ayar girilmemiş dolap düz bir çizimdir; girilen
 *  ayar yalnız İŞARET ekler — bant = kenarda kalın koyu çizgi · bağlayıcı = çelik mavisi nokta (dolu = sabit, halka = hareketli) + deliklerin
 *  gireceği yüzde ince çizgi. Vurgu rengi (turuncu) yalnız seçimde. (3B sahnenin / panel önizlemesinin renkleri BAND_COLORS'ta, buradan bağımsız.) */
const RC = { face: '#f6f1e7', pale: '#fbf8f2', thick: '#e9dfce', hover: '#efe6d6', line: '#a59b8e', ink: '#2b2622', sel: '#ea580c', conn: '#4a6679', wall: '#d9d5ce', wallLine: '#b9b3aa', bg: '#fbfaf7' } as const;
/** Parçanın köşe renkleri: geniş yüzler fildişi · kalınlık yüzleri bir ton koyu (levhanın kenarı olduğu okunur). Kural renkle değil çizgiyle gösterilir. */
function cabColors(geo: THREE.BufferGeometry, part: CabPart): THREE.BufferAttribute {
  const pos = geo.getAttribute('position'), nrm = geo.getAttribute('normal'), col = new Float32Array(pos.count * 3);
  const tone = new THREE.Color(part.pale || part.locked ? RC.pale : RC.face), thick = new THREE.Color(part.locked ? '#f1ebe0' : RC.thick);
  for (let i = 0; i < pos.count; i++) {
    const n = [nrm.getX(i), nrm.getY(i), nrm.getZ(i)], a = [0, 1, 2].reduce((m, k) => (Math.abs(n[k]) > Math.abs(n[m]) ? k : m), 0);
    const c = a === part.ax ? tone : thick;
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  return new THREE.BufferAttribute(col, 3);
}
/** BANT ÇİZGİSİ: bantlı her kenarın iki geniş yüzdeki sınırı boyunca (uzaktan tek kalın çizgi; yakından kenarın iki yanı — kalınlık yüzü bakışa
 *  yan ya da arkada kalsa da okunur). Bantsız kenara çizgi konmaz. */
function bandSegments(part: CabPart, info: PartInfo, bandOf: (key: string) => number): Vec3[] {
  const out: Vec3[] = [];
  for (const e of info.edges) {
    if (!(bandOf(edgeKeyOf(e)) > 0)) continue;
    for (const t of [part.from - 0.8, part.to + 0.8]) { const a = add3(e.a, e.n, 0.8), b = add3(e.b, e.n, 0.8); a[part.ax] = t; b[part.ax] = t; out.push(a, b); }
  }
  return out;
}
/** Yüz normali → geniş yüz (işaret) ya da kenar rolü. */
function hitOf(part: CabPart, n: THREE.Vector3 | undefined): { face: 1 | -1 } | { role: PanelEdgeDir } | null {
  if (!n) return null;
  const v = [n.x, n.y, n.z], a = [0, 1, 2].reduce((m, k) => (Math.abs(v[k]) > Math.abs(v[m]) ? k : m), 0);
  return a === part.ax ? { face: v[a] > 0 ? 1 : -1 } : { role: CAB_ROLE[a][v[a] > 0 ? 1 : 0] };
}
/** Dolap parçası: fildişi katı + ince çizgi; bantlı kenarlarında kalın koyu çizgi. Seçili parça turuncu çerçeveli ve öteki panellerin ARKASINDAN
 *  da görünür (röntgen). `mode`: 'pick' = dolapta seçilir · 'edit' = tek parça: geniş yüzü delik yüzü olarak tıklanır · 'off' = ışına yanıt
 *  vermez (dağılmış parça). */
function CabinetPartMesh({ part, info, state, mode, bandOf, paintSig, faceTint, onOver, onOut, onPick, onEdit, onFaceHover, onFace }: {
  part: CabPart; info: PartInfo; state: 'sel' | 'hover' | 'idle'; mode: 'pick' | 'edit' | 'off'; bandOf: (key: string) => number; paintSig: string;
  /** düzenlemede üzerine gelinen geniş yüz */ faceTint?: 1 | -1 | null;
  onOver?: () => void; onOut?: () => void; onPick?: () => void; onEdit?: () => void; onFaceHover?: (sign: 1 | -1 | null) => void; onFace?: (sign: 1 | -1) => void;
}) {
  const gl = useThree(s => s.gl), invalidate = useThree(s => s.invalidate);
  const geo = useMemo(() => { const g = cabGeometry(part); g.setAttribute('color', cabColors(g, part)); return g; }, [part]);
  const lines = useMemo(() => edgeSegments(geo), [geo]);
  const bands = useMemo(() => bandSegments(part, info, bandOf), [part, info, paintSig]);   // eslint-disable-line react-hooks/exhaustive-deps
  const tintGeo = useMemo(() => (faceTint ? cabFaceGeometry(part, faceTint) : null), [part, faceTint]);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => tintGeo?.dispose(), [tintGeo]);
  useEffect(() => { invalidate(); }, [bands, invalidate]);
  const sel = state === 'sel', edit = mode === 'edit';
  const cursor = (c: string) => { gl.domElement.style.cursor = c; };
  return (
    <group>
      <mesh geometry={geo} raycast={mode === 'off' ? NO_RAY : MESH_RAY}
        onClick={e => { e.stopPropagation(); if (e.delta >= 5) return; if (edit) { const h = hitOf(part, e.face?.normal); if (h && 'face' in h) onFace?.(h.face); } else onPick?.(); }}
        onDoubleClick={e => { e.stopPropagation(); if (!edit) onEdit?.(); }}
        onPointerMove={edit ? e => { e.stopPropagation(); const h = hitOf(part, e.face?.normal); onFaceHover?.(h && 'face' in h ? h.face : null); } : undefined}
        onPointerOver={e => { e.stopPropagation(); if (!edit) { onOver?.(); cursor('pointer'); } }}
        onPointerOut={() => { if (edit) onFaceHover?.(null); else onOut?.(); cursor(''); }}>
        <meshStandardMaterial vertexColors roughness={0.95} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} color={state === 'hover' ? '#f1e6d4' : '#ffffff'} />
      </mesh>
      <Line points={lines} segments color={part.locked ? '#cdc5b9' : RC.line} lineWidth={edit ? 1.1 : 0.9} raycast={NO_RAY} />
      {bands.length > 1 && <Line points={bands} segments color={part.locked ? '#9c948a' : RC.ink} lineWidth={edit ? 2.6 : part.locked ? 1.3 : 1.7} raycast={NO_RAY} renderOrder={5} />}
      {sel && !edit && (
        <>
          <mesh geometry={geo} raycast={NO_RAY} renderOrder={20}><meshBasicMaterial color={RC.sel} transparent opacity={0.06} depthTest={false} depthWrite={false} /></mesh>
          <Line points={lines} segments color={RC.sel} lineWidth={1.5} transparent opacity={0.95} depthTest={false} renderOrder={21} raycast={NO_RAY} />
        </>
      )}
      {edit && tintGeo && (
        <mesh geometry={tintGeo} raycast={NO_RAY} renderOrder={8}>
          <meshBasicMaterial color={RC.conn} transparent opacity={0.1} side={THREE.DoubleSide} depthWrite={false} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
        </mesh>
      )}
    </group>
  );
}
/** Duvardaki kolon / kiriş: açık gri yarı saydam hacim + ad etiketi (tıklanmaz). */
function CabinetGhost({ min, max, label, labelAt }: { min: Vec3; max: Vec3; label: string | null; labelAt: Vec3 }) {
  const geo = useMemo(() => cabGeometry({ ax: 1, from: min[1], to: max[1], poly: [[min[2], min[0]], [max[2], min[0]], [max[2], max[0]], [min[2], max[0]]] }), []);   // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useMemo(() => edgeSegments(geo), [geo]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <group>
      <mesh geometry={geo} raycast={NO_RAY} renderOrder={2}><meshStandardMaterial color={RC.wall} roughness={1} transparent opacity={0.3} depthWrite={false} /></mesh>
      <Line points={lines} segments color={RC.wallLine} lineWidth={0.8} transparent opacity={0.7} raycast={NO_RAY} />
      {label && (
        <Html position={labelAt} center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}>
          <span style={{ fontFamily: UI_FONT, fontSize: 8, fontWeight: 600, letterSpacing: '0.12em', color: '#a39b91', whiteSpace: 'nowrap' }}>{label}</span>
        </Html>
      )}
    </group>
  );
}
/** Ayaklar (tıklanmaz): alt panelin altında silindir + taban diski. */
function CabinetLegs({ pts, h }: { pts: Array<[number, number]>; h: number }) {
  const geo = useMemo(() => new THREE.CylinderGeometry(19, 19, h - 8, 20).translate(0, (h + 8) / 2, 0), [h]);
  const foot = useMemo(() => new THREE.CylinderGeometry(27, 27, 8, 20).translate(0, 4, 0), []);
  const lines = useMemo(() => pts.flatMap(([x, z]) => [geo, foot].flatMap(g => edgeSegments(g).map(q => [q[0] + x, q[1], q[2] + z] as Vec3))), [pts, geo, foot]);
  useEffect(() => () => { geo.dispose(); foot.dispose(); }, [geo, foot]);
  return (
    <group>
      {pts.map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh geometry={geo} raycast={NO_RAY}><meshStandardMaterial color={RC.thick} roughness={1} /></mesh>
          <mesh geometry={foot} raycast={NO_RAY}><meshStandardMaterial color="#ddd3c3" roughness={1} /></mesh>
        </group>
      ))}
      <Line points={lines} segments color={RC.line} lineWidth={0.8} raycast={NO_RAY} />
    </group>
  );
}

// ───────── Bağlayıcı işaretleri (parçanın üzerinde) ─────────
type RoleRule = { band: number; group?: ConnectorGroup; flip: boolean };
/** `edge` = delik yüzünün kenarı boyunca ince çizgi · `dots` = sabit bağlayıcı (dolu boncuk) · `rings` = hareketli bağlayıcı (halka boncuk). */
type PartMarks = { edge: Vec3[]; dots: Array<{ c: Vec3; n: Vec3 }>; rings: Vec3[]; /** boncuk yarıçapı (mm): parçanın boyuna göre — uzaktan da seçilsin */ r: number };
const circleSegments = (out: Vec3[], c: Vec3, u: Vec3, v: Vec3, r: number, N = 18): void => {
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
    out.push(add3(add3(c, u, Math.cos(a0) * r), v, Math.sin(a0) * r), add3(add3(c, u, Math.cos(a1) * r), v, Math.sin(a1) * r));
  }
};
/** Parçanın bağlayıcı işaretleri — "ipe dizili boncuk": her bağlayıcılı kenarda DELİK YÜZÜNÜN kenarı boyunca ince çizgi (yüzü ve kenarı birlikte
 *  gösterir). `detail`: çizginin üzerinde, grubun varsayılan setinin o kenar boyunda geçerli satırlarından bağlayıcı YERLERİ — küçük boncuk
 *  (sabit dolu · hareketli halka). Delik izi (kam yuvası dairesi + mil çizgisi) ÇİZİLMEZ: kaba duruyordu, ayrıntısı Connector ekranında.
 *  Dizilim başlangıç ucundan (EDGE_ENDS). */
function partMarksOf(part: CabPart, info: PartInfo, ruleOf: (key: string) => RoleRule, sets: ConnectorLayoutSet[], connectors: Connector[], detail: boolean): PartMarks {
  const m: PartMarks = { edge: [], dots: [], rings: [], r: Math.max(5, Math.min(9, Math.max(...info.half) * 0.021)) }, thin: Vec3 = [0, 0, 0]; thin[part.ax] = 1;
  for (const e of info.edges) {
    const r = ruleOf(edgeKeyOf(e)); if (!r.group) continue;
    const s = holeFaceSign(part, info, r.flip), tFace = (s > 0 ? part.to : part.from) + s * 1.1, inw: Vec3 = [-e.n[0], -e.n[1], -e.n[2]];
    const endRole = EDGE_ENDS[info.plane][e.role]?.[1], fwd = endRole ? dotV(add3(e.b, e.a, -1), ROLE_VEC[endRole]) >= 0 : true;
    const start = fwd ? e.a : e.b, dir = add3(fwd ? e.b : e.a, start, -1).map(x => x / e.len) as Vec3, across = detail ? m.r + 6 : 5;
    /** Kenar boyunca `d`, kenardan içeri `across` — delik yüzünün üstünde. */
    const onFace = (d: number): Vec3 => { const q = add3(add3(start, dir, d), inw, across); q[part.ax] = tFace; return q; };
    m.edge.push(onFace(0), onFace(e.len));
    if (!detail) continue;
    const seen = new Set<number>();
    for (const row of lineViews(defaultSetOf(r.group, sets), connectors)) {
      if (!row.conn || !lineApplies(row.line, e.len)) continue;
      for (const d of linePositions(row.line, e.len)) {
        const at = Math.round(d); if (seen.has(at)) continue; seen.add(at);
        if (r.group === 'movable') circleSegments(m.rings, onFace(d), dir, inw, m.r, 16); else m.dots.push({ c: onFace(d), n: [thin[0] * s, thin[1] * s, thin[2] * s] });
      }
    }
  }
  return m;
}
/** Noktalar → tek ağ (her nokta, normaline dik küçük daire). */
function dotsGeometry(dots: Array<{ c: Vec3; n: Vec3 }>, r: number): THREE.BufferGeometry {
  const pos: number[] = [], N = 16, up = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  for (const d of dots) {
    const n = new THREE.Vector3(...d.n);
    up.set(Math.abs(n.y) > 0.9 ? 1 : 0, Math.abs(n.y) > 0.9 ? 0 : 1, 0); t1.crossVectors(n, up).normalize(); t2.crossVectors(n, t1);
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      pos.push(...d.c);
      for (const a of [a0, a1]) pos.push(d.c[0] + (t1.x * Math.cos(a) + t2.x * Math.sin(a)) * r, d.c[1] + (t1.y * Math.cos(a) + t2.y * Math.sin(a)) * r, d.c[2] + (t1.z * Math.cos(a) + t2.z * Math.sin(a)) * r);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
/** İşaretlerin çizimi. `look`: 'solid' = parçanın üzerinde (arkada kalan görünmez) · 'xray' = dolapta seçili parçanın işaretleri öteki panellerin
 *  arkasından da görünür (seçim örtüsüyle aynı katman) · 'ghost' = tek parçada ARKA yüzde kalan işaretler panelin içinden soluk görünür
 *  (delikler öteki yüzdeyse "hiçbir şey olmadı" sanılmasın). */
function PartMarksView({ marks, look, detail }: { marks: PartMarks; look: 'solid' | 'xray' | 'ghost'; detail: boolean }) {
  const dots = useMemo(() => (marks.dots.length ? dotsGeometry(marks.dots, marks.r) : null), [marks]);
  useEffect(() => () => dots?.dispose(), [dots]);
  const through = look !== 'solid', alpha = look === 'ghost' ? 0.22 : look === 'xray' ? 0.95 : 1, order = look === 'xray' ? 25 : look === 'ghost' ? 2 : 3;
  const line = (pts: Vec3[], w: number, k: number) => pts.length > 1
    && <Line points={pts} segments color={RC.conn} lineWidth={w} transparent={through} opacity={alpha} depthTest={!through} renderOrder={order + k} raycast={NO_RAY} />;
  return (
    <>
      {line(marks.edge, detail ? 1.3 : 1.5, 0)}
      {line(marks.rings, 1.5, 2)}
      {dots && (
        <mesh geometry={dots} raycast={NO_RAY} renderOrder={order + 4}>
          <meshBasicMaterial color={RC.conn} side={THREE.DoubleSide} transparent={through} opacity={alpha} depthTest={!through} depthWrite={!through} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
        </mesh>
      )}
    </>
  );
}

// ───────── Dağılma animasyonu + kamera ─────────
const easeIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Önceki kareden bu yana geçen süre (sn). Çerçeve döngüsü istek üzerine çalıştığı için saat animasyon başlarken sıfırlanır (`clock.current = 0`);
 *  ilk kare 0 döner, tek karede en çok 0,12 sn ilerlenir. */
const frameStep = (clock: React.MutableRefObject<number>): number => {
  const now = performance.now(), dt = clock.current ? Math.min(0.12, (now - clock.current) / 1000) : 0;
  clock.current = now;
  return dt;
};
/** İşletim sisteminde "hareketi azalt" açıksa animasyon yok: parçalar ve kamera doğrudan yerine geçer. */
const REDUCED_MOTION = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** DAĞILMA: `away` olunca içerik dolabın ortasından dışarı doğru uçar, hafifçe döner, küçülür ve solar; geri dönünce yerine oturur. Parçalar
 *  sırayla (dalga) çıkar. Çerçeve döngüsü istek üzerine çalıştığı için hareket sürerken her karede yeniden çizim istenir. */
function Scatter({ away, order, center, origin, children }: { away: boolean; order: number; center: Vec3; /** dağılmanın merkezi (dolabın ortası) */ origin: Vec3; children: React.ReactNode }) {
  const outer = useRef<THREE.Group>(null), spin = useRef<THREE.Group>(null), invalidate = useThree(s => s.invalidate);
  const p = useRef(away ? 1 : 0), wait = useRef(0), clock = useRef(0);
  const fly = useMemo(() => {
    const rnd = (k: number) => { const x = Math.sin((order + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x) - 0.5; };
    const dir = new THREE.Vector3(center[0] - origin[0] + rnd(1) * 240, center[1] - origin[1] + rnd(2) * 240, center[2] - origin[2] + rnd(3) * 240);
    if (dir.lengthSq() < 1) dir.set(0, 1, 0);
    return { dir: dir.normalize().multiplyScalar(1300 + rnd(4) * 500), axis: new THREE.Vector3(rnd(5), rnd(6), rnd(7)).normalize(), turn: 0.9 + rnd(8) };
  }, [order, center, origin]);
  /** Solma malzemelerin kendi saydamlığı üzerinden: hareket boyunca asıl değer `userData`da tutulur, yerine oturunca geri yazılıp silinir
   *  (aradaki sürede React'in malzemeye verdiği değerler ezilmesin diye yalnız hareket ederken dokunulur). */
  const dirty = useRef(false);
  const apply = (v: number) => {
    const g = outer.current, s = spin.current; if (!g || !s) return;
    const e = easeIO(v);
    if (e === 0 && !dirty.current) return;
    g.position.copy(fly.dir).multiplyScalar(e); g.visible = e < 0.985;
    s.quaternion.setFromAxisAngle(fly.axis, e * fly.turn); s.scale.setScalar(1 - 0.4 * e);
    g.traverse(o => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined; if (!m || Array.isArray(m)) return;
      const u = m.userData as { o0?: number; t0?: boolean };
      if (e === 0) {
        if (u.o0 !== undefined) { m.opacity = u.o0; if (m.transparent !== !!u.t0) { m.transparent = !!u.t0; m.needsUpdate = true; } delete u.o0; delete u.t0; }
        return;
      }
      if (u.o0 === undefined) { u.o0 = m.opacity; u.t0 = m.transparent; }
      if (!m.transparent) { m.transparent = true; m.needsUpdate = true; }
      m.opacity = u.o0 * (1 - e);
    });
    dirty.current = e > 0;
  };
  useLayoutEffect(() => { apply(p.current); });   // ilk çizim + yeniden çizimde (yeni gelen malzemeler) aynı duruma getir
  useEffect(() => { wait.current = REDUCED_MOTION ? 0 : away ? order * 0.03 : order * 0.012; clock.current = 0; invalidate(); }, [away]);   // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(() => {
    const goal = away ? 1 : 0; if (p.current === goal) return;
    // Gerçek süre (çerçeve hızından bağımsız — yavaş ekran kartında animasyon uzamaz); ilk karede 0 (bekleme süresi sayılmaz).
    const step = frameStep(clock);
    if (wait.current > 0) { wait.current -= step; invalidate(); return; }
    p.current = REDUCED_MOTION ? goal : away ? Math.min(1, p.current + step / 0.62) : Math.max(0, p.current - step / 0.5);
    apply(p.current); invalidate();
  });
  return (
    <group ref={outer}>
      <group position={center}><group ref={spin}><group position={[-center[0], -center[1], -center[2]]}>{children}</group></group></group>
    </group>
  );
}
type CamGoal = { key: string; pos: Vec3; target: Vec3; free: boolean };
/** Görünümün yüksekliği: pencereye göre (büyük ekranda dolap büyüsün) — altında kenar tablosu kaydırmadan sığsın diye sınırlı; düzenlemede
 *  (yapışık görünüm) biraz daha kısa. */
const CAB_VIEW_H = 'clamp(300px, 40vh, 440px)', PART_VIEW_H = 'clamp(280px, 34vh, 400px)', CAB_FOV = 25;
/** Kamera: önden, biraz sağdan ve yukarıdan — açık ön yüzden dolabın içi (raflar, kolon / kiriş panelleri) görünür. */
const cabGoal = (key: string, target: Vec3, dist: number, dir: Vec3 = [0.44, 0.25, 0.86]): CamGoal =>
  ({ key, pos: [target[0] + dist * dir[0], target[1] + dist * dir[1], target[2] + dist * dir[2]], target, free: false });
/** Tek parçaya bakış: geniş yüze karşıdan, kalınlık yüzleri de görünsün diye biraz eğik. `side` = bakılan geniş yüz (kalınlık ekseninde işaret).
 *  Uzaklık parçanın ekrandaki eni / boyu + kenar etiketlerinin payına ve görünümün en / boy oranına göre (dik duran yan panel de, enli alt panel
 *  de etiketleriyle sığar, geniş görünümde parça büyür). */
function partGoal(part: CabPart, info: PartInfo, side: 1 | -1, turn: number, aspect: number): CamGoal {
  const d = new THREE.Vector3(...(part.ax === 1 ? [0.2, 0.62 * side, 0.76] : part.ax === 2 ? [0.44, 0.38, 0.81 * side] : [0.8 * side, 0.38, 0.47])).normalize();
  const h = info.half, tan = Math.tan((CAB_FOV / 2) * (Math.PI / 180));
  const [right, up] = part.ax === 1 ? [h[0] + h[2] * 0.25, h[2] * 0.72] : part.ax === 2 ? [h[0], h[1] + h[0] * 0.2] : [h[2], h[1] + h[2] * 0.2];
  const dist = Math.max(900, (up + 125) / tan, (right + 175) / (tan * Math.max(1, aspect) * 0.94));
  return { key: `${part.id}:${side}:${turn}`, pos: [info.center[0] + d.x * dist, info.center[1] + d.y * dist, info.center[2] + d.z * dist], target: info.center, free: true };
}
/** Kamera + döndürme: hedef değişince yumuşakça oraya gider; kullanıcı döndürmeye başlarsa geçiş bırakılır. */
function CabRig({ goal, axis, onSide }: { goal: CamGoal; /** tek parçanın kalınlık ekseni: bakılan geniş yüz değişince `onSide` */ axis: number | null; onSide: (s: 1 | -1) => void }) {
  const ctl = useRef<{ target: THREE.Vector3; update: () => void } | null>(null), camera = useThree(s => s.camera), invalidate = useThree(s => s.invalidate);
  const anim = useRef<{ t: number; p0: THREE.Vector3; t0: THREE.Vector3 } | null>(null), first = useRef(true), seen = useRef(0), clock = useRef(0);
  const report = () => {
    const c = ctl.current; if (!c || axis == null) { seen.current = 0; return; }
    const s = camera.position.getComponent(axis) - c.target.getComponent(axis) >= 0 ? 1 : -1;
    if (s !== seen.current) { seen.current = s; onSide(s); }
  };
  useLayoutEffect(() => {
    const c = ctl.current; if (!c) return;
    if (first.current || REDUCED_MOTION) { first.current = false; camera.position.set(...goal.pos); c.target.set(...goal.target); c.update(); invalidate(); return; }
    anim.current = { t: 0, p0: camera.position.clone(), t0: c.target.clone() }; clock.current = 0; invalidate();
  }, [goal.key]);   // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(() => {
    const a = anim.current, c = ctl.current; if (!a || !c) return;
    a.t = Math.min(1, a.t + frameStep(clock) / 0.7);
    const e = easeIO(a.t);
    camera.position.lerpVectors(a.p0, new THREE.Vector3(...goal.pos), e); c.target.lerpVectors(a.t0, new THREE.Vector3(...goal.target), e); c.update();
    if (a.t >= 1) anim.current = null; else invalidate();
  });
  return (
    <OrbitControls ref={ctl as never} enableZoom={false} enablePan={false} rotateSpeed={0.7} onStart={() => { anim.current = null; }} onChange={report}
      minPolarAngle={goal.free ? 0.06 : 0.5} maxPolarAngle={goal.free ? Math.PI - 0.06 : Math.PI / 2 + 0.2} />
  );
}

// ───────── Tek parça: kenar hedefleri · vurgular · etiketler ─────────
const axisOf = (v: Vec3): number => [0, 1, 2].reduce((m, k) => (Math.abs(v[k]) > Math.abs(v[m]) ? k : m), 0);
/** Kenarın çevresindeki kutu: kenar boyu × dışa / içe `across` × kalınlık + `over`. */
function edgeBox(part: CabPart, info: PartInfo, e: PartEdge, across: number, over: number, out = 0): { pos: Vec3; size: Vec3 } {
  const size: Vec3 = [0, 0, 0];
  size[axisOf(add3(e.b, e.a, -1))] = e.len + over; size[axisOf(e.n)] = across; size[part.ax] = info.thick + over;
  return { pos: add3([(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2, (e.a[2] + e.b[2]) / 2], e.n, out), size };
}
const LABEL_FONT: React.CSSProperties = { fontFamily: UI_FONT, fontSize: 9, fontWeight: 600, letterSpacing: '0.09em', whiteSpace: 'nowrap', lineHeight: 1 };
const HALO = '0 0 3px #fbfaf7, 0 0 3px #fbfaf7, 0 0 2px #fbfaf7';
/** KENAR KATMANI: üzerine gelinen / seçili kenarın turuncu çizgisi (tabloda satıra gelince de yanar). `active` (tek parça düzenleniyor): ayrıca
 *  her kenarın çevresinde görünmez geniş tıklama hedefi (18 mm'lik kalınlık yüzü tek başına tıklanamayacak kadar ince) ve her kenarın yalın
 *  etiketi (ad · bant kalınlığı · bağlayıcı işareti; tık = tabloda o satırı seç). Çentik kenarının etiketi parçanın İÇİNDE durur (çentiğin
 *  boşluğunda iki çentik etiketi üst üste biniyordu). Yalnız çentiği sorulan parçada ana kenarlar tıklanmaz. */
function PartEditLayer({ part, info, ruleOf, cur, hover, active, onHover, onPick }: {
  part: CabPart; info: PartInfo; ruleOf: (key: string) => RoleRule; cur: string | null; hover: string | null; active: boolean;
  onHover: (k: string | null) => void; onPick: (k: string) => void;
}) {
  const gl = useThree(s => s.gl);
  const glow = (key: string | null): Vec3[] => (key ? bandSegments(part, info, k => (k === key ? 1 : 0)) : []);
  const curLine = useMemo(() => glow(cur), [part, info, cur]), hovLine = useMemo(() => glow(hover !== cur ? hover : null), [part, info, hover, cur]);   // eslint-disable-line react-hooks/exhaustive-deps
  const asked = (key: string) => !part.notchOnly || isNotchKey(key);
  return (
    <group>
      {hovLine.length > 1 && <Line points={hovLine} segments color={RC.sel} lineWidth={2.4} transparent opacity={0.45} depthTest={active} raycast={NO_RAY} renderOrder={active ? 9 : 26} />}
      {curLine.length > 1 && <Line points={curLine} segments color={RC.sel} lineWidth={3} depthTest={active} raycast={NO_RAY} renderOrder={active ? 10 : 27} />}
      {active && info.edges.map((e, i) => {
        const key = edgeKeyOf(e); if (!asked(key)) return null;
        const hit = edgeBox(part, info, e, 76, 40);
        return (
          <mesh key={i} position={hit.pos} onClick={ev => { ev.stopPropagation(); if (ev.delta < 5) onPick(key); }}
            onPointerOver={ev => { ev.stopPropagation(); onHover(key); gl.domElement.style.cursor = 'pointer'; }}
            onPointerMove={ev => ev.stopPropagation()} onPointerOut={() => { onHover(null); gl.domElement.style.cursor = ''; }}>
            <boxGeometry args={hit.size} /><meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
        );
      })}
      {active && info.keys.filter(asked).map(key => {
        const e = mainEdgeOf(info, key)!, r = ruleOf(key), on = cur === key, hv = hover === key, name = edgeKeyLabel(key);
        return (
          <Html key={key} position={add3([(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2, (e.a[2] + e.b[2]) / 2], e.n, isNotchKey(key) ? -64 : 74)} center zIndexRange={[30, 40]}>
            <button type="button" data-edge-chip={key} data-band={r.band} data-group={r.group ?? ''} onClick={ev => { stop(ev); onPick(key); }} onPointerDown={stop}
              onMouseEnter={() => onHover(key)} onMouseLeave={() => onHover(null)}
              title={`${name} edge — ${r.band > 0 ? `${fmtBand(r.band)} mm band` : 'no band'} · ${r.group ? `${groupLabel(r.group).toLowerCase()} connectors` : 'no connectors'} · click to pick its row`}
              style={{
                ...LABEL_FONT, height: 18, padding: '0 7px', borderRadius: 9, display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', border: 'none', outline: 'none',
                background: on ? RC.ink : hv ? '#ffffff' : 'transparent', color: on ? '#fff' : hv ? RC.ink : '#8a8378', textShadow: on || hv ? 'none' : HALO,
                boxShadow: hv && !on ? '0 0 0 1px #e3ddd4' : 'none', transition: 'background 0.12s, color 0.12s',
              }}>
              {name.toUpperCase()}
              {r.band > 0 && <span style={{ fontWeight: 700, letterSpacing: 0, color: on ? '#fff' : RC.ink, fontVariantNumeric: 'tabular-nums' }}>{fmtBand(r.band)}</span>}
              {r.group && <ConnMark group={r.group} color={on ? '#fff' : RC.conn} size={6} />}
            </button>
          </Html>
        );
      })}
    </group>
  );
}

const CAB_BASE_SEG: SegItem[] = [
  { key: 'plinth', label: 'Plinth', title: 'Sample cabinet on a plinth — the plinth roles can be set' },
  { key: 'legs', label: 'Legs', title: 'Sample cabinet on legs — no plinth, the sides start at the bottom panel' },
];
const BAR_BASE = 'shrink-0 h-[24px] px-2 rounded-[6px] flex items-center gap-1.5 text-[11px] transition-colors duration-150';
const BAR_BTN = `${BAR_BASE} font-medium text-stone-600 hover:text-stone-900 hover:bg-[#f1ede6]`, BAR_DARK = `${BAR_BASE} font-semibold bg-[#292524] text-white hover:bg-[#44403c]`;
/** Araç satırında açılır seçim: yalnız geçerli değer yazar (soluk başlık + değer + ok), tık → küçük liste. Dışarı tık / Esc kapatır. */
function BarMenu({ tag, cap, items, active, onPick }: { tag: string; cap: string; items: SegItem[]; active: string; onPick: (k: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('pointerdown', off, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', off, true); window.removeEventListener('keydown', key, true); };
  }, [open]);
  const cur = items.find(i => i.key === active);
  return (
    <div ref={box} className="relative" data-cab-menu={tag} data-value={active}>
      <button type="button" aria-expanded={open} title={cur?.title} onClick={e => { stop(e); setOpen(o => !o); }}
        className={`${BAR_BASE} !px-1.5 hover:bg-[#f1ede6] ${open ? 'bg-[#f1ede6]' : ''}`}>
        <span className="font-medium text-stone-400">{cap}</span>
        <span className="font-semibold text-stone-800">{cur?.label}</span>
        <ChevronDown size={11} strokeWidth={2.2} className={`text-stone-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-[27px] z-40 min-w-[150px] py-1 rounded-[8px] bg-white ring-1 ring-[#e3ddd4] shadow-[0_8px_20px_-8px_rgba(40,30,20,0.28)]">
          {items.map(i => (
            <button key={i.key} type="button" data-cab-opt={i.key} title={i.title} onClick={e => { stop(e); setOpen(false); if (i.key !== active) onPick(i.key); }}
              className={`w-full h-[26px] pl-2 pr-3 flex items-center gap-1.5 text-left text-[11px] whitespace-nowrap hover:bg-[#f6f3ee] ${i.key === active ? 'font-semibold text-stone-900' : 'text-stone-600'}`}>
              <Check size={11} strokeWidth={2.4} className={i.key === active ? 'text-stone-800' : 'opacity-0'} />{i.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
/** Gösterge (yalın yazı): bant · sabit · hareketli. */
const RulesLegend = () => (
  <div className="flex items-center gap-3" style={{ ...HUD, fontSize: 9.5, color: '#a39b91' }}>
    <span className="flex items-center gap-1.5"><BandMark color="#57534e" />band</span>
    <span className="flex items-center gap-1.5"><ConnMark group="fixed" size={6} />fixed</span>
    <span className="flex items-center gap-1.5"><ConnMark group="movable" size={6} />movable</span>
  </div>
);
/** TEMSİLİ DOLAP + TEK PARÇA (3B görünüm). Dolap: parçaya tık → seçilir (kenar tablosu altta açılır), üzerindeki küçük kalem / çift tık →
 *  düzenleme. Düzenleme (`edit`): öteki parçalar dağılır, kamera seçili parçaya döner; üstte ince araç satırı (geri, bakılan yüz, çevir, bitir);
 *  kenar / etiket tık → `onEdge` (tabloda o satır), geniş yüz tık → `onFace` (delik yüzü). Sol sürükle her iki kipte döndürür. Bu sayfada
 *  sorulmayan paneller (önceki sayfada tanımlı) soluk durur, ışına yanıt vermez. */
function RulesCabinet({ scene, selId, selLabel, typeOfKey, rulesOf, paintSig, sets, connectors, edit, edge, hover, view, faceInfo,
  template, onSel, onEdit, onExit, onEdge, onHover, onFace, onTurn }: {
  scene: CabScene; /** seçili parça (sayfada tekil kimlik) */ selId: string; selLabel: string; typeOfKey: (k: CabKey) => PanelTypeId;
  rulesOf: (type: PanelTypeId, key: string) => RoleRule; paintSig: string;
  sets: ConnectorLayoutSet[]; connectors: Connector[]; edit: boolean; /** seçili / üzerine gelinen kenar (anahtar: rol ya da `rol@n`) */ edge: string | null; hover: string | null;
  /** düzenlemede bakılan geniş yüz (`turn` artınca kamera o yüze yeniden döner) */ view: { side: 1 | -1; turn: number };
  /** geniş yüzün adı + o yüze tıklanınca ne olacağı (`scope` yok = bağlayıcılı kenar yok: tık bir şey yapmaz) */
  faceInfo: (sign: 1 | -1) => { label: string; current: boolean; scope: string | null } | null;
  template: CabTemplate; onSel: (id: string) => void; onEdit: (id: string) => void; onExit: () => void; onEdge: (k: string) => void;
  onHover: (k: string | null) => void; onFace: (sign: 1 | -1) => void; /** öteki geniş yüze dön (`seen` = şu an bakılan) */ onTurn: (seen: 1 | -1) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const [face, setFace] = useState<1 | -1 | null>(null);
  const [seen, setSeen] = useState<1 | -1>(1);
  // Görünümün en / boy oranı (tek parçanın kadrajı buna göre): şerit genişleyince / pencere değişince yenilenir.
  const wrap = useRef<HTMLDivElement>(null);
  const [aspect, setAspect] = useState(1.8);
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => { if (el.clientHeight > 0) setAspect(Math.round((el.clientWidth / el.clientHeight) * 20) / 20); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { parts, ghosts, center, legs } = scene;
  const infos = useMemo(() => parts.map(partInfo), [parts]);
  const selAt = parts.findIndex(p => p.id === selId), selPart = selAt >= 0 ? parts[selAt] : null, selInfo = selPart ? infos[selAt] : null;
  const goal = edit && selPart && selInfo ? partGoal(selPart, selInfo, view.side, view.turn, aspect) : scene.goal;
  // İşaretler: dolapta her parçanın kenar çizgisi (seçilinin boncukları da), düzenlemede yalnız kalan parçanın tam dizilimi.
  const marks = useMemo(() => parts.map((p, i) => { const t = typeOfKey(p.key); return partMarksOf(p, infos[i], k => rulesOf(t, k), sets, connectors, p.id === selId); }),
    [parts, infos, paintSig, sets, connectors, selId]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!edit) setFace(null); }, [edit]);
  const fi = edit && face ? faceInfo(face) : null, seenFace = edit ? faceInfo(seen) : null;
  const overPart = over && over !== selId ? parts.find(p => p.id === over) : null;
  const dim = parts.some(p => p.locked);
  return (
    <div className="flex flex-col" data-rules-view={edit ? 'part' : 'cabinet'}>
      {edit && (
        <div className="min-h-[36px] px-2 py-1.5 flex items-center gap-x-2 gap-y-1 flex-wrap border-b border-[#eee9e1]" style={{ fontFamily: UI_FONT }} onClick={stop}>
          <button type="button" data-rules-back title="Back to the cabinet — the other panels come back (Esc)" onClick={e => { stop(e); onExit(); }} className={BAR_BTN}><ArrowLeft size={12} strokeWidth={2} />Cabinet</button>
          <span className="min-w-0 truncate text-[12px] font-semibold text-stone-800">{selLabel}</span>
          <span className="flex-1" />
          {seenFace && <span data-rules-seen className="yago-label shrink-0" title="The wide face of the panel you are looking at">{seenFace.label}</span>}
          <button type="button" data-rules-turn title="Turn the panel over — look at its other wide face" onClick={e => { stop(e); onTurn(seen); }} className={BAR_BTN}><RefreshCw size={12} strokeWidth={2} />Turn over</button>
          <button type="button" data-rules-done title="Done — back to the cabinet (Esc)" onClick={e => { stop(e); onExit(); }} className={BAR_DARK}><Check size={12} strokeWidth={2.3} />Done</button>
        </div>
      )}
      <div ref={wrap} onContextMenu={e => e.preventDefault()} data-rules-canvas className="relative w-full overflow-hidden" style={{ height: edit ? PART_VIEW_H : CAB_VIEW_H, background: RC.bg }}>
        <Canvas flat dpr={[1, 2]} frameloop="demand" gl={{ antialias: true, alpha: true }} style={{ touchAction: 'none' }} camera={{ position: scene.goal.pos, fov: CAB_FOV, near: 10, far: 16000 }}>
          {/* Yumuşak, neredeyse gölgesiz ışık (çizim dili): alt / arka yüzler de açık kalır */}
          <hemisphereLight args={['#ffffff', '#fbf8f2', 2.95]} />
          <directionalLight position={[1300, 2100, 2300]} intensity={0.45} />
          <directionalLight position={[-1900, 700, 500]} intensity={0.2} />
          <CabRig goal={goal} axis={edit && selPart ? selPart.ax : null} onSide={setSeen} />
          {ghosts.map(g => (
            <Scatter key={`${template}:${g.label}`} away={edit} order={g.order} origin={center} center={[(g.min[0] + g.max[0]) / 2, (g.min[1] + g.max[1]) / 2, (g.min[2] + g.max[2]) / 2]}>
              <CabinetGhost label={edit ? null : g.label} min={g.min} max={g.max} labelAt={g.labelAt} />
            </Scatter>
          ))}
          {legs.length > 0 && (
            <Scatter key={`${template}:legs`} away={edit} order={2} origin={center} center={[center[0], CAB.PL / 2, center[2]]}>
              <CabinetLegs pts={legs} h={CAB.PL} />
            </Scatter>
          )}
          {parts.map((p, i) => {
            const info = infos[i], t = typeOfKey(p.key), isSel = p.id === selId, m = marks[i];
            return (
              <Scatter key={`${template}:${p.id}`} away={edit && !isSel} order={i} center={info.center} origin={center}>
                <CabinetPartMesh part={p} info={info} paintSig={`${t}|${paintSig}`} bandOf={k => rulesOf(t, k).band} state={isSel ? 'sel' : p.id === over ? 'hover' : 'idle'}
                  mode={!edit ? (p.locked ? 'off' : 'pick') : isSel ? 'edit' : 'off'} faceTint={isSel && fi?.scope && !fi.current ? face : null}
                  onOver={() => setOver(p.id)} onOut={() => setOver(h => (h === p.id ? null : h))} onPick={() => onSel(p.id)} onEdit={() => onEdit(p.id)}
                  onFaceHover={setFace} onFace={onFace} />
                <PartMarksView key={isSel && !edit ? 'xray' : 'solid'} marks={m} look={isSel && !edit ? 'xray' : 'solid'} detail={isSel} />
                {isSel && edit && <PartMarksView marks={m} look="ghost" detail />}
              </Scatter>
            );
          })}
          {selPart && selInfo && <PartEditLayer part={selPart} info={selInfo} ruleOf={k => rulesOf(typeOfKey(selPart.key), k)} cur={edge} hover={hover} active={edit} onHover={onHover} onPick={onEdge} />}
          {!edit && selPart && selInfo && (
            <Html position={selInfo.center} center zIndexRange={[30, 40]}>
              <button type="button" data-rules-edit onClick={e => { stop(e); onEdit(selId); }} onPointerDown={stop} title={`Look at ${selLabel} alone — the other panels move aside and you pick its edges on the panel itself (double-click a panel does the same)`}
                className="w-[22px] h-[22px] rounded-full bg-white text-[#ea580c] hover:bg-[#ea580c] hover:text-white flex items-center justify-center shadow-[0_1px_4px_rgba(40,30,20,0.22)] ring-1 ring-[#f3c7a5] transition-colors duration-150">
                <Pencil size={11} strokeWidth={2.2} />
              </button>
            </Html>
          )}
        </Canvas>
        <div className="absolute left-3 right-3 bottom-2.5 flex items-center gap-2" style={{ ...HUD, fontSize: 10.5 }}>
          {!edit ? (
            <span className="flex-1 min-w-0 truncate">
              <b className="font-semibold text-stone-700">{selLabel}</b>
              {overPart ? <> · {bandTypeDef(typeOfKey(overPart.key))?.label}</> : selPart?.notchOnly ? ' · only its notch edges are asked here' : ' · click a panel, set its edges below'}
              {dim && <span data-rules-locked title="Pale panels were set on an earlier step — they are not asked again here"> · pale panels were set on an earlier step</span>}
            </span>
          ) : (
            <span className="flex-1 min-w-0 truncate" data-rules-hint>
              {hover ? <><b className="font-semibold text-stone-700">{edgeKeyLabel(hover)} edge</b> — click to pick its row</>
                : fi?.scope ? (fi.current ? <><b className="font-semibold text-stone-700">{fi.label}</b> — holes of {fi.scope} go into this face</>
                  : <>Click: holes of {fi.scope} go into the <b className="font-semibold text-stone-700">{fi.label.toLowerCase()}</b></>)
                  : 'Click an edge · drag to turn'}
            </span>
          )}
          <RulesLegend />
        </div>
      </div>
    </div>
  );
}

// ───────── 2. Dizilim satırları ─────────
/** Çizime hazır dizilim satırı: bağlayıcısı + rengi (renk bağlayıcıya göre — aynı bağlayıcının farklı boy kuralları aynı renkte). */
type LineView = { line: LayoutLine; conn: Connector | undefined; color: string };
const NO_CONN_COLOR = '#a8a29e';
function lineViews(set: ConnectorLayoutSet | undefined | null, connectors: Connector[]): LineView[] {
  const order: string[] = [];
  return (set?.lines ?? []).map(line => {
    const conn = connectors.find(c => c.id === line.connectorId);
    if (conn && !order.includes(conn.id)) order.push(conn.id);
    return { line, conn, color: conn ? RULE_COLORS[order.indexOf(conn.id) % RULE_COLORS.length] : NO_CONN_COLOR };
  });
}
/** Kural = aynı `rule` kimliğini taşıyan satırlar (boy aralığını paylaşan bağlayıcılar); ilk görülme sırası korunur. */
type RuleView = { id: string; lines: LineView[] };
function ruleViews(views: LineView[]): RuleView[] {
  const out: RuleView[] = [];
  for (const v of views) { const id = ruleIdOf(v.line), r = out.find(x => x.id === id); if (r) r.lines.push(v); else out.push({ id, lines: [v] }); }
  return out;
}

// ───────── 3. Dizilim: önizleme şeridi (Rules) · boy aralıkları listesi · bağlayıcı şeritleri (Layout) ─────────
const Unit = () => <span className="yago-unit shrink-0 pr-1">mm</span>;
const LEN_MIN = 40, LEN_MAX = 2400;
/** Sayı kutusu: boş = `placeholder` (ör. "fit" = sığdığı kadar, "any" = sınırsız) → 0 olarak kaydedilir. */
/** `focusKey` değişince kutuya odaklanır (içerik seçili) — yeni açılan aralığın "to" kutusu gibi. */
function BlankNum({ value, onCommit, title, placeholder, limit = 9999, w = 30, focusKey }: { value: number; onCommit: (n: number) => void; title: string; placeholder: string; limit?: number; w?: number; focusKey?: number }) {
  const [draft, setDraft] = useState<string | null>(null);
  const el = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focusKey) el.current?.focus({ preventScroll: false }); }, [focusKey]);
  const commit = () => { if (draft == null) return; const n = parseFloat(draft.replace(',', '.')); setDraft(null); onCommit(Number.isFinite(n) && n > 0 ? Math.min(limit, round1(n)) : 0); };
  return (
    <input ref={el} type="text" inputMode="numeric" value={draft ?? (value > 0 ? String(value) : '')} placeholder={placeholder} title={title} onClick={stop}
      onChange={e => setDraft(e.target.value)} onBlur={commit} onFocus={e => e.target.select()}
      onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(null); }}
      className="yago-field placeholder:text-stone-400 placeholder:font-medium" style={{ ...FIELD_INPUT, width: w, flexShrink: 0, textAlign: 'right' }} />
  );
}
type BandRow = LineView;
const BAND = { VW: 480, VH: 140, X0: 24, X1: 456, yA: 22, hA: 13, hB: 54, ky: 0.82 } as const;
/** KENAR ŞERİDİ — birleşime üstten bakış: üstte dayandığı panel (taralı), altında bu panelin kenar bandı; o boyda geçerli her satır kendi
 *  bağlayıcısının renginde, gerçek delik iziyle. Etkin satırın ölçü zinciri altta (baştaki ve sondaki ölçünün altında "fixed" / "min …").
 *  '32 grid'de ızgara çentikleri; 'grid' / 'steps'te sondaki EN AZ mesafe bölgesi taralı (delik oraya giremez). Salt okunur (Rules önizlemesi);
 *  düzenleme Layout'taki bağlayıcı şeritlerinde (LaneTrack). */
function LayoutBand({ length, ends, rows, active, onPick }: { length: number; ends: [string, string]; rows: BandRow[]; active: number; onPick?: (i: number) => void }) {
  const { VW, VH, X0, X1, yA, hA, hB, ky } = BAND, yJ = yA + hA, kx = (X1 - X0) / Math.max(1, length), xOf = (d: number) => X0 + d * kx;
  const pos = rows.map(r => linePositions(r.line, length));
  const act = rows[active], actPos = pos[active] ?? [], L = act?.line;
  // Farklı satırların üst üste gelen noktaları (≤ 9 mm): kırmızı halka.
  const clash = pos.flatMap((list, i) => list.filter(d => pos.some((o, j) => j !== i && o.some(x => Math.abs(x - d) < 9))));
  const chain = act ? [0, ...actPos, length] : [];
  const mid = L && (L.kind === 'ends' || L.kind === 'grid') ? { on: actPos.length === 3, from: L.midFrom } : null;
  const minZone = L && rearIsMin(L) && actPos.length ? Math.min(Math.max(0, frontIsMin(L) ? L.start : L.end), length) : 0;
  const frontZone = L && frontIsMin(L) && actPos.length ? Math.min(Math.max(0, L.start), length) : 0;
  const pitch = L?.kind === 'grid' ? (L.pitch > 0 ? L.pitch : 32) : 0;
  const ticks = L && pitch && actPos.length && pitch * kx >= 3 ? Array.from({ length: Math.floor((length - L.start) / pitch + 1e-6) + 1 }, (_, i) => L.start + i * pitch) : [];
  const total = pos.reduce((n, list) => n + list.length, 0), rear = actPos.length ? length - actPos[actPos.length - 1] : 0;
  const note = !rows.length ? 'no rule applies to this joint length'
    : clash.length ? 'two connectors overlap'
      : !act ? `${total} connector${total === 1 ? '' : 's'} · ${rows.length} rule${rows.length === 1 ? '' : 's'} at this length`
        : `${actPos.length} × ${act.conn?.name ?? 'connector'}${frontZone ? ` · ${fmt1(actPos[0])} from both ends (min ${fmt1(L!.start)})` : minZone ? ` · ${fmt1(rear)} from ${ends[1]} (min ${fmt1(L!.end)})` : ''}${mid ? (mid.on ? ' · middle added' : mid.from > 0 ? ` · middle from ${fmt1(mid.from)} mm` : '') : ''}`;
  const yC = yJ + hB + 16;
  const cap = (i: number): string => (!L || isHandList(L) ? '' : frontIsMin(L) ? `min ${fmt1(L.start)}` : i === 0 || !rearIsMin(L) ? 'fixed' : `min ${fmt1(L.end)}`);
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} className="block w-full select-none" style={{ fontFamily: UI_FONT }}>
      <defs>
        <linearGradient id="yago-band-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0.55" stopColor={PT.fill} /><stop offset="1" stopColor={PT.fill} stopOpacity={0} /></linearGradient>
        <pattern id="yago-band-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="#cfc6b8" strokeWidth="1.1" /></pattern>
        <pattern id="yago-band-keepout" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="4" stroke="#b5a998" strokeWidth="0.9" /></pattern>
      </defs>
      <text x={X0} y={12} fontSize={8.4} fontWeight={700} fill={PT.ink} style={{ letterSpacing: '0.08em' }}>{ends[0].toUpperCase()}</text>
      <text x={X1} y={12} textAnchor="end" fontSize={8.4} fontWeight={700} fill={PT.ink} style={{ letterSpacing: '0.08em' }}>{ends[1].toUpperCase()}</text>
      <text x={(X0 + X1) / 2} y={12} textAnchor="middle" fontSize={8.4} fontWeight={clash.length ? 700 : 600} style={{ fontVariantNumeric: 'tabular-nums' }}
        fill={clash.length ? '#dc2626' : act ? act.color : PT.mute}>{note}</text>
      {/* dayandığı panel (taralı) + bu panelin kenar bandı */}
      <rect x={X0 - 10} y={yA} width={X1 - X0 + 20} height={hA} fill="#f4efe6" /><rect x={X0 - 10} y={yA} width={X1 - X0 + 20} height={hA} fill="url(#yago-band-hatch)" />
      <rect x={X0} y={yJ} width={X1 - X0} height={hB} fill="url(#yago-band-fade)" />
      {frontZone > 0 && (
        <g>
          <rect x={X0} y={yJ} width={frontZone * kx} height={hB - 22} fill="url(#yago-band-keepout)" opacity={0.7} />
          <line x1={xOf(frontZone)} y1={yJ} x2={xOf(frontZone)} y2={yJ + hB - 22} stroke="#8a8073" strokeWidth={0.9} strokeDasharray="2.5 2" />
        </g>
      )}
      {minZone > 0 && (
        <g>
          <rect x={xOf(length - minZone)} y={yJ} width={minZone * kx} height={hB - 22} fill="url(#yago-band-keepout)" opacity={0.7} />
          <line x1={xOf(length - minZone)} y1={yJ} x2={xOf(length - minZone)} y2={yJ + hB - 22} stroke="#8a8073" strokeWidth={0.9} strokeDasharray="2.5 2" />
        </g>
      )}
      {ticks.map((d, i) => <line key={`t${i}`} x1={xOf(d)} y1={yJ} x2={xOf(d)} y2={yJ + 3.5} stroke="#a89f92" strokeWidth={0.7} />)}
      <path d={`M${X0} ${yJ + hB - 6}V${yJ}H${X1}V${yJ + hB - 6}`} fill="none" stroke={PT.stroke} strokeWidth={1.2} />
      {rows.map((r, ri) => {
        const on = ri === active || active < 0;
        return (
          <g key={r.line.id} opacity={on ? 1 : 0.45} onClick={e => { stop(e); onPick?.(ri); }} style={{ cursor: !onPick || ri === active ? undefined : 'pointer' }}>
            {pos[ri].map((d, i) => {
              const holes = r.conn?.holes ?? [];
              const scale = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v * ky));
              return (
                <g key={i}>
                  {holes.filter(h => h.surface === 'aFace').map(h => { const wv = scale(h.diameter, 1.6, 8), dv = Math.min(h.depth * ky, hA - 2);
                    return <rect key={h.id} x={xOf(d + h.along) - wv / 2} y={yJ - dv} width={wv} height={dv} fill={r.color} fillOpacity={0.55} />; })}
                  {holes.filter(h => h.surface === 'bEdge').map(h => { const wv = scale(h.diameter, 1.6, 8), dv = Math.min(h.depth * ky, hB - 10);
                    return <rect key={h.id} x={xOf(d + h.along) - wv / 2} y={yJ} width={wv} height={dv} fill={r.color} fillOpacity={0.16} stroke={r.color} strokeWidth={0.8} strokeDasharray="2.5 1.8" />; })}
                  {holes.filter(h => h.surface === 'bFace').map(h => { const rr = scale(h.diameter / 2, 2.2, 9.5);
                    return <circle key={h.id} cx={xOf(d + h.along)} cy={yJ + Math.max(rr + 1.5, Math.min(hB - rr - 8, h.across * ky))} r={rr} fill="#fff" stroke={r.color} strokeWidth={ri === active ? 1.6 : 1.2} />; })}
                  {!holes.length && <path d={`M${xOf(d)} ${yJ + 5}l5 6l-5 6l-5 -6z`} fill="#fff" stroke={r.color} strokeWidth={1.3} />}
                  <circle cx={xOf(d)} cy={yJ} r={2.6} fill={r.color} stroke="#fff" strokeWidth={0.9} />
                </g>
              );
            })}
          </g>
        );
      })}
      {clash.map((d, i) => <circle key={`c${i}`} cx={xOf(d)} cy={yJ} r={8} fill="none" stroke="#dc2626" strokeWidth={1.3} strokeDasharray="3 2" />)}
      {/* orta bağlayıcı henüz yok → geleceği yer */}
      {mid && !mid.on && mid.from > 0 && actPos.length === 2 && <circle cx={(xOf(actPos[0]) + xOf(actPos[1])) / 2} cy={yJ} r={5} fill="none" stroke={act!.color} strokeWidth={1.1} strokeDasharray="2.4 2" opacity={0.75} />}
      {/* etkin satırın ölçü zinciri */}
      {act && chain.slice(0, -1).map((a, i) => {
        const b = chain[i + 1], xa = xOf(a), xb = xOf(b), edge = i === 0 || i === chain.length - 2, wide = xb - xa >= 24, c = edge ? cap(i) : '';
        if (b - a < 0.05) return null;
        return (
          <g key={`d${i}`}>
            <line x1={xa} y1={yC} x2={xb} y2={yC} stroke={edge ? act.color : '#b5ada2'} strokeWidth={edge ? 1.3 : 0.9} />
            <line x1={xa} y1={yJ + (i === 0 ? 0 : 3)} x2={xa} y2={yC + 4} stroke="#cfc7bc" strokeWidth={0.8} /><line x1={xb} y1={yJ + (i === chain.length - 2 ? 0 : 3)} x2={xb} y2={yC + 4} stroke="#cfc7bc" strokeWidth={0.8} />
            {wide && <text x={(xa + xb) / 2} y={yC + 12} textAnchor="middle" fontSize={9.4} fontWeight={edge ? 700 : 500} fill={edge ? act.color : '#8a8378'} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt1(b - a)}</text>}
            {c && <text x={i === 0 ? Math.max(X0 - 8, (xa + xb) / 2 - 14) : Math.min(X1 + 8, (xa + xb) / 2 + 14)} y={yC + 22} textAnchor={i === 0 ? 'start' : 'end'} fontSize={7.6} fontWeight={600} fill={PT.mute}
              style={{ letterSpacing: '0.05em' }}>{c.toUpperCase()}</text>}
          </g>
        );
      })}
    </svg>
  );
}
/** Önizleme boyu: kaydırıcı + kutu. Yalnız önizleme — gerçek panelde dizilim panelin kendi birleşim boyuna uygulanır.
 *  `marks` = boy aralığı sınırları (kaydırıcının altında çentik: nerede kural değişiyor). */
function LengthSlider({ value, onChange, marks = [] }: { value: number; onChange: (v: number) => void; marks?: number[] }) {
  return (
    <div className="flex items-center gap-2 h-[26px] pl-1" onClick={stop}
      title="Preview only: slide to see how the connectors spread on a shorter or longer joint. Real panels use their own joint length.">
      <span className="yago-label shrink-0">Joint length</span>
      <div className="relative flex-1 min-w-0 h-[14px] flex items-center">
        <input type="range" min={LEN_MIN} max={LEN_MAX} step={10} value={Math.min(LEN_MAX, Math.max(LEN_MIN, value))} onChange={e => onChange(Number(e.target.value))}
          className="w-full min-w-0 h-[14px] cursor-pointer" style={{ accentColor: SEL }} />
        {[...new Set(marks)].filter(m => m > LEN_MIN && m < LEN_MAX).map(m => (
          <span key={m} title={`A length rule starts / ends at ${fmt1(m)} mm`} className="pointer-events-none absolute top-[11px] w-[2px] h-[5px] rounded-full bg-stone-500"
            style={{ left: `calc(7px + (100% - 14px) * ${(m - LEN_MIN) / (LEN_MAX - LEN_MIN)} - 1px)` }} />
        ))}
      </div>
      <div className="yago-cell shrink-0 h-[24px] pl-1 pr-0.5 flex items-center"><QbNum value={value} min={1} max={6000} w={40} onCommit={onChange} /><Unit /></div>
    </div>
  );
}
const setMarks = (set: ConnectorLayoutSet | undefined | null): number[] => (set?.lines ?? []).flatMap(l => [l.min, l.max]).filter(v => v > 0);
/** Kuralın küçük resmi (seçim kartında): birleşim şeridi + o kurala özgü işaretler. */
function KindGlyph({ kind, on }: { kind: LayoutKind; on: boolean }) {
  const c = on ? SEL : '#8a8073', soft = on ? '#f5b48a' : '#cfc7bc', y = 15, x0 = 6, x1 = 98;
  const dot = (x: number, hollow = false) => <circle key={`o${x}`} cx={x} cy={y} r={3.1} fill={hollow ? '#fff' : c} stroke={c} strokeWidth={1.2} strokeDasharray={hollow ? '2 1.5' : undefined} />;
  const dim = (xa: number, xb: number, yy: number, key: string) => <path key={key} d={`M${xa} ${yy - 2.5}v5M${xb} ${yy - 2.5}v5M${xa} ${yy}H${xb}`} stroke={c} strokeWidth={1} fill="none" />;
  const hatch = (xa: number) => <g key="h">{[0, 3, 6, 9].map(i => <line key={i} x1={xa + i} y1={y + 2} x2={xa + i + 4} y2={y + 9} stroke={soft} strokeWidth={1} />)}</g>;
  return (
    <svg viewBox="0 0 104 36" className="block w-full" style={{ height: 34 }}>
      <rect x={x0} y={y} width={x1 - x0} height={12} fill={on ? '#fff4ec' : '#f4efe6'} />
      <path d={`M${x0} ${y + 12}V${y}H${x1}V${y + 12}`} fill="none" stroke={soft} strokeWidth={1.1} />
      {kind === 'ends' && [dim(x0, 18, 32, 'a'), dim(86, x1, 32, 'b'), dot(18), dot(52, true), dot(86)]}
      {kind === 'grid' && [
        <g key="t">{Array.from({ length: 12 }, (_, i) => <line key={i} x1={16 + i * 6.4} y1={y} x2={16 + i * 6.4} y2={y + 4} stroke={soft} strokeWidth={1} />)}</g>,
        hatch(x1 - 13), dim(x0, 16, 32, 'a'), dot(16), dot(54.4, true), dot(80),
        <text key="n" x={50} y={9} textAnchor="middle" fontSize={7.4} fontWeight={700} fill={c}>× 32</text>,
      ]}
      {kind === 'steps' && [
        hatch(x1 - 13),
        ...[[16, 40], [40, 60], [60, 76]].map(([a, b], i) => <g key={`s${i}`}>
          <path d={`M${a} ${y - 4}Q${(a + b) / 2} ${y - 14} ${b} ${y - 4}`} fill="none" stroke={c} strokeWidth={1} />
          <text x={(a + b) / 2} y={y - 9.5} textAnchor="middle" fontSize={6.6} fontWeight={700} fill={c}>{i + 1}</text>
        </g>),
        dot(16), dot(40), dot(60), dot(76),
      ]}
      {kind === 'list' && [
        <path key="a" d={`M${x0} 30H22M${x0} 34H44M${x1} 30H74`} stroke={c} strokeWidth={1} fill="none" />,
        <path key="b" d="M22 28v4M44 32v4M74 28v4" stroke={c} strokeWidth={1} fill="none" />,
        dot(22), dot(44), dot(74),
      ]}
    </svg>
  );
}
const KIND_HELP: Record<LayoutKind, string> = {
  ends: 'One connector at a fixed distance from the front, one at a fixed distance from the rear. Once the joint reaches the “Middle ≥” length, a third one goes exactly in the middle.',
  grid: 'The first connector sits exactly at the front distance; the others land on the 32 mm grid counted from it. The rear value is a minimum: the last connector takes the grid hole nearest the rear that still keeps it, and whatever is left over stays at the rear. Once the joint reaches “Middle ≥”, one more goes on the grid hole nearest the middle.',
  steps: 'Walks from the front: the first connector at the front distance, then step 1, step 2, step 3 … one after another, each putting a connector. Ends: front fixed + rear minimum, both fixed, or both minimum and centred (equal front and rear).',
  list: 'By hand: every connector is typed in — its distance and whether it is measured from the front, the rear or the middle. Equal spacing: fixed front and rear, the connectors in between share the rest equally — by a count you give, or by an approximate gap (the count then follows the length).',
};
/** Dört kural, resimli kart olarak (seçili = turuncu çerçeve + onay). */
function LayoutKindCards({ value, onPick }: { value: LayoutKind; onPick: (k: LayoutKind) => void }) {
  return (
    <div className="grid grid-cols-4 gap-1" onClick={stop}>
      {LAYOUT_KINDS.map(k => {
        const on = k.key === value;
        return (
          <button key={k.key} type="button" title={KIND_HELP[k.key]} onClick={() => onPick(k.key)}
            className={`relative rounded-[8px] px-1 pt-1 pb-[5px] flex flex-col items-stretch gap-[2px] transition-all duration-150
              ${on ? 'bg-white ring-[1.5px] ring-orange-500' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#bfb7ab] hover:bg-[#faf8f5]'}`}>
            <KindGlyph kind={k.key} on={on} />
            <span className={`text-[11px] font-semibold leading-none text-center ${on ? 'text-orange-700' : 'text-stone-700'}`}>{k.label}</span>
            {on && <span className="absolute -top-[5px] -right-[5px] w-[14px] h-[14px] rounded-full bg-orange-500 text-white flex items-center justify-center ring-2 ring-white"><Check size={9} strokeWidth={3.2} /></span>}
          </button>
        );
      })}
    </div>
  );
}
const SMALL_SELECT = 'h-[22px] pl-1 pr-5 rounded-[5px] bg-transparent text-[12px] font-semibold text-stone-800 appearance-none outline-none cursor-pointer hover:bg-[#f6f3ee] transition-colors duration-150 max-w-full truncate';
const POINT_SEG: SegItem[] = [
  { key: 'start', label: 'Front', title: 'Measured from the front (start) of the joint' },
  { key: 'mid', label: 'Middle', title: 'Measured from the exact middle of the joint — 0 = in the middle, minus = toward the front, plus = toward the rear' },
  { key: 'end', label: 'Rear', title: 'Measured from the rear (end) of the joint' },
];
type PointFrom = LayoutLine['points'][number]['from'];
const LIST_MODE_SEG: SegItem[] = [
  { key: 'hand', label: 'By hand', title: 'Type every position yourself — from the front, the rear or the middle' },
  { key: 'equal', label: 'Equal · count', title: 'Front and rear fixed; you give how many connectors, the ones in between share the rest equally' },
  { key: 'gap', label: 'Equal · gap', title: 'Front and rear fixed; you give an approximate gap — the count follows the joint length, the gaps stay equal' },
];
const STEP_ENDS_SEG: SegItem[] = [
  { key: 'front', label: 'Front fixed', title: 'Front exact, rear a minimum — the leftover of the steps stays at the rear' },
  { key: 'both', label: 'Both fixed', title: 'Front and rear exact — the steps walk from the front; the leftover sits between the last step and the rear' },
  { key: 'centre', label: 'Both min · centred', title: 'Front and rear equal and at least the minimum — the steps are centred, so the holes keep your step distances (32 multiples) and both ends match' },
];
const POINT_FROM_NAME: Record<PointFrom, string> = { start: 'front', mid: 'middle', end: 'rear' };
/** Ortadan ölçülen nokta eksi / artı olabilir: yarım boydan öteye gidemez; ötekiler 0 … boy. */
const clampPointD = (from: PointFrom, d: number, length: number): number => Math.round(from === 'mid' ? Math.max(-length / 2, Math.min(length / 2, d)) : Math.max(0, Math.min(length, d)));
const MAX_RULE_CONNECTORS = RULE_COLORS.length;
const KIND_HINT: Record<LayoutKind, string> = {
  ends: 'Fixed distance from both ends; one more exactly in the middle once the joint reaches “Middle ≥”.',
  grid: 'Front is exact, the others sit on the grid counted from it. Rear is a minimum — the leftover stays at the rear.',
  steps: 'Holes step by step (step 1, step 2 …). “Ends” says how the front and the rear are used — hover each choice for details.',
  list: 'By hand: type each position — from the front, the rear or the middle (click the strip to add, double-click to remove). Equal · count / Equal · gap: fixed ends, equal gaps — you give the count or an approximate gap.',
};

/* BOY ARALIKLARI — düzenleyicide aralıklar ÜST ÜSTE BİNMEZ: birleşim boyu ekseni ardışık aralıklara bölünür, her aralık kendi bağlayıcılarını
   taşır (aralık = aynı `rule` kimliğini paylaşan satırlar); hiçbir aralığa düşmeyen boy = "bağlayıcı yok" (boşluk satırı). Çekirdek değişmedi:
   satırlar yine `min` / `max` taşır, yalnız düzenleyici bu düzeni korur. */
type Range = { id: string; min: number; max: number };
const INF = Number.POSITIVE_INFINITY;
const topOf = (r: { max: number }): number => (r.max > 0 ? r.max : INF);
const freshLineIds = () => { const l = newLayoutLine(null); return { id: l.id, rule: l.rule as string }; };
function rangesOf(lines: LayoutLine[]): Range[] {
  const out: Range[] = [];
  for (const l of lines) { const id = ruleIdOf(l); if (!out.some(r => r.id === id)) out.push({ id, min: Math.max(0, Math.round(l.min || 0)), max: Math.max(0, Math.round(l.max || 0)) }); }
  return out;
}
/** Satırları ardışık aralıklara çevirir (boya göre sıralı). Zaten düzenliyse aynı diziyi döndürür. Üst üste binen eski kurallar (ör. "her boy" +
 *  "100 – 500") kesişim parçalarına bölünür — her parça o boyda geçerli bütün bağlayıcıları alır, davranış aynı kalır; ters girilmiş aralık
 *  (hiç uygulanmıyordu) düşer. */
function partitionLines(lines: LayoutLine[]): LayoutLine[] {
  const all = rangesOf(lines).filter(r => topOf(r) >= r.min).sort((a, b) => a.min - b.min), of = (id: string) => lines.filter(l => ruleIdOf(l) === id);
  if (all.every((r, i) => i === 0 || r.min > topOf(all[i - 1]))) {
    const out = all.flatMap(r => of(r.id).map(l => (l.min === r.min && l.max === r.max ? l : { ...l, min: r.min, max: r.max })));
    return out.length === lines.length && out.every((l, i) => l === lines[i]) ? lines : out;
  }
  const cuts = [...new Set(all.flatMap(r => (r.max > 0 ? [r.min, r.max + 1] : [r.min])))].sort((a, b) => a - b), seen = new Set<string>();
  return cuts.flatMap((a, i) => {
    const b = i + 1 < cuts.length ? cuts[i + 1] - 1 : INF, members = all.filter(r => r.min <= a && topOf(r) >= b);
    if (!members.length) return [];
    const rule = freshLineIds().rule;
    return members.flatMap(m => of(m.id).map(l => {
      const first = !seen.has(l.id); seen.add(l.id);
      return { ...(JSON.parse(JSON.stringify(l)) as LayoutLine), id: first ? l.id : freshLineIds().id, rule, min: a, max: b === INF ? 0 : b };
    }));
  });
}
/** Aralık sınırını değiştirir: bitişik komşunun sınırı birlikte kayar (sınır ortaktır), bitişik olmayan komşu ancak üstüne binilirse itilir;
 *  hiçbir aralık 1 mm'nin altına inmez. Üst sınırı boş ("any") yalnız son aralık olabilir. */
function moveRange(lines: LayoutLine[], id: string, p: { min?: number; max?: number }): LayoutLine[] {
  const rs = rangesOf(lines).map(r => ({ ...r })), i = rs.findIndex(r => r.id === id), r = rs[i], prev = rs[i - 1], next = rs[i + 1];
  if (!r) return lines;
  if (p.min !== undefined) {
    const v = Math.min(topOf(r), Math.max(prev ? Math.max(prev.min, 1) + 1 : 0, Math.round(p.min)));
    if (prev && (prev.max === r.min - 1 || topOf(prev) >= v)) prev.max = v - 1;
    r.min = v;
  }
  if (p.max !== undefined) {
    let v = Math.round(p.max);
    if (!(v > 0)) { if (next) return lines; v = 0; } else {
      v = Math.max(r.min, 1, next ? Math.min(v, topOf(next) - 1) : v);
      if (next && (next.min === topOf(r) + 1 || next.min <= v)) next.min = v + 1;
    }
    r.max = v;
  }
  return lines.map(l => { const x = rs.find(q => q.id === ruleIdOf(l)); return x && (l.min !== x.min || l.max !== x.max) ? { ...l, min: x.min, max: x.max } : l; });
}
const rangeLabel = (min: number, max: number): string => (max > 0 ? (min > 1 ? `${min} – ${max} mm` : `up to ${max} mm`) : min > 1 ? `from ${min} mm` : 'any length');
/** Aralığın önizleme boyu (elle seçilmemişse): kapalı aralıkta ortası, üstü açık aralıkta alt sınırın 1,5 katı (en az 560). */
const sampleLength = (min: number, max: number): number => (max > 0 ? Math.max(1, Math.round((Math.max(min, 1) + max) / 2)) : Math.max(min, 560, Math.round((min * 1.5) / 10) * 10));
type RangeRow = { gap: false; rule: RuleView; min: number; max: number } | { gap: true; min: number; max: number };
/** Listede gösterilecek satırlar: aralıklar + aralarında / başta / sonda kalan bağlayıcısız boşluklar. */
function rangeRows(rules: RuleView[]): RangeRow[] {
  const out: RangeRow[] = [];
  let cur = 1;
  for (const rule of rules) {
    const { min, max } = rule.lines[0].line;
    if (min > cur) out.push({ gap: true, min: cur === 1 ? 0 : cur, max: min - 1 });
    out.push({ gap: false, rule, min, max });
    cur = max > 0 ? max + 1 : INF;
  }
  if (rules.length && cur !== INF) out.push({ gap: true, min: cur, max: 0 });
  return out;
}

/** ARALIĞIN KÜÇÜK RESMİ (kapalı satırda): birleşim şeridi o aralığın önizleme boyunda, bütün bağlayıcılar kendi renginde. Şeridin uzunluğu boyla
 *  büyür (`scale` = en uzun önizlenen aralığa göre, karekök) — satırlar alt alta basamak gibi okunur: kısa birleşim kısa şerit, uzun birleşim uzun. */
const THUMB_W = 200;
function RangeThumb({ lines, length, scale }: { lines: LineView[]; length: number; scale: number }) {
  const VW = THUMB_W, x0 = 2, w = 26 + (VW - 40 - 26) * Math.max(0, Math.min(1, scale)), used = lines.filter(v => !!v.conn), hh = used.length > 2 ? 16 : 12, y = (24 - hh) / 2;
  return (
    <svg viewBox={`0 0 ${VW} 24`} width={VW} height={24} className="block select-none" style={{ fontFamily: UI_FONT }}>
      <title>{`How the connectors sit on a ${fmt1(length)} mm joint`}</title>
      <rect x={x0} y={y} width={w} height={hh} rx={1.5} fill={PT.fill} stroke={PT.stroke} strokeWidth={0.9} />
      {used.map((v, i) => linePositions(v.line, length).map((d, k) => (
        <circle key={`${v.line.id}-${k}`} cx={x0 + (d / Math.max(1, length)) * w} cy={12 + (i - (used.length - 1) / 2) * (used.length > 2 ? 3.6 : 4.4)} r={used.length > 1 ? 2.5 : 3} fill={v.color} stroke="#fff" strokeWidth={0.8} />
      )))}
      <text x={x0 + w + 6} y={15} fontSize={8.4} fontWeight={500} fill={PT.mute} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt1(length)}</text>
    </svg>
  );
}
const LANE = { VW: 330, VH: 50, X0: 12, X1: 318, yT: 13, hS: 15, yC: 37 } as const, LANE_SIDE = 134;
/** BAĞLAYICI ŞERİDİ — TEK bağlayıcının birleşim boyunca yerleri, kendi renginde, kendi ölçü zinciriyle (uç ölçüler kalın = girilen değerler).
 *  Tutamaklar SÜRÜKLENİR: ilk / son bağlayıcı (baş mesafesi · son mesafesi ya da EN AZ mesafe), listede her nokta. Seçili 'list' şeridinde
 *  boş yere tık → oraya bağlayıcı ekler, tutamağa çift tık → siler. '32 grid'de ızgara çentikleri; 'grid' / 'steps'te sondaki EN AZ bölgesi taralı.
 *  `clash` = başka şeritteki bir bağlayıcıyla çakışan noktalar (kırmızı halka). */
function LaneTrack({ view, length, selected, clash, onPatch }: { view: LineView; length: number; selected: boolean; clash: number[]; onPatch: (p: Partial<LayoutLine>) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<string | null>(null);
  const [grab, setGrab] = useState(false);
  const { VW, VH, X0, X1, yT, hS, yC } = LANE, L = view.line, c = view.color, kx = (X1 - X0) / Math.max(1, length), xOf = (d: number) => X0 + d * kx, yM = yT + hS / 2;
  const pos = view.conn ? linePositions(L, length) : [], a = Math.max(0, L.start), b = length - Math.max(0, L.end);
  // Baş + son mesafesi sığmıyor → tek bağlayıcı ortada: sürüklenecek uç yok.
  const centred = !isHandList(L) && pos.length === 1 && b - a < (L.kind === 'ends' || L.kind === 'list' ? 1 : -1e-6);
  const clampI = (v: number, hi: number) => Math.round(Math.min(Math.max(0, hi), Math.max(0, v)));
  const handles: Array<{ key: string; d: number; title: string; point?: number; apply: (mm: number) => Partial<LayoutLine> }> = !view.conn || centred ? []
    : isHandList(L)
      ? L.points.map((p, i) => ({
        key: `p${i}`, point: i, d: pointPos(p, length), title: `Drag to move · double-click to remove (measured from the ${POINT_FROM_NAME[p.from]})`,
        apply: (mm: number) => ({ points: L.points.map((q, k) => (k === i ? { ...q, d: clampPointD(q.from, pointD(q.from, mm, length), length) } : q)) }),
      })).filter(hd => hd.d >= 0 && hd.d <= length)
      : pos.length ? [
        // Ortalanmış steps: iki uç tek değer (en az) — hangi tutamak sürüklenirse ikisi birlikte.
        ...(frontIsMin(L) ? [
          { key: 'start', d: pos[0], title: 'Drag to change the minimum distance from both ends', apply: (mm: number) => { const v = clampI(mm, length / 2); return { start: v, end: v }; } },
          ...(pos.length >= 2 ? [{ key: 'end', d: pos[pos.length - 1], title: 'Drag to change the minimum distance from both ends', apply: (mm: number) => { const v = clampI(length - mm, length / 2); return { start: v, end: v }; } }] : []),
        ] : [
          { key: 'start', d: pos[0], title: 'Drag to change the distance from the front', apply: (mm: number) => ({ start: clampI(mm, length - L.end - 1) }) },
          ...(pos.length >= 2 ? [{ key: 'end', d: pos[pos.length - 1], title: `Drag to change the ${rearIsMin(L) ? 'minimum distance' : 'distance'} from the rear`,
            apply: (mm: number) => ({ end: clampI(length - mm, length - L.start - 1) }) }] : []),
        ]),
      ] : [];
  const mmAt = (e: { clientX: number }) => { const r = svg.current!.getBoundingClientRect(); return (((e.clientX - r.left) / r.width) * VW - X0) / kx; };
  const move = (e: React.PointerEvent) => { const hd = handles.find(x => x.key === drag.current); if (hd) onPatch(hd.apply(mmAt(e))); };
  const drop = (e: React.PointerEvent) => { if (!drag.current) return; (e.target as Element).releasePointerCapture?.(e.pointerId); drag.current = null; setGrab(false); };
  const canAdd = selected && !!view.conn && isHandList(L) && L.points.length < MAX_LAYOUT_POINTS;
  const addAt = (e: React.MouseEvent) => {
    // Ortaya yakın tık (boyun ± %8'i) → ortadan ölçülür; ötekiler yakın uçtan.
    const mm = Math.min(length, Math.max(0, mmAt(e))), from: PointFrom = Math.abs(mm - length / 2) <= length * 0.08 ? 'mid' : mm > length / 2 ? 'end' : 'start';
    onPatch({ points: [...L.points, { from, d: clampPointD(from, pointD(from, mm, length), length) }] });
  };
  const chain = pos.length ? [0, ...pos, length] : [];
  const mid = L.kind === 'ends' || L.kind === 'grid' ? { on: pos.length === 3, from: L.midFrom } : null;
  const minZone = rearIsMin(L) && pos.length && !centred ? Math.min(Math.max(0, frontIsMin(L) ? L.start : L.end), length) : 0;
  const frontZone = frontIsMin(L) && pos.length && !centred ? Math.min(Math.max(0, L.start), length) : 0;
  const pitch = L.kind === 'grid' ? (L.pitch > 0 ? L.pitch : 32) : 0;
  const ticks = pitch && pos.length && !centred && pitch * kx >= 3 ? Array.from({ length: Math.floor((length - L.start) / pitch + 1e-6) + 1 }, (_, i) => L.start + i * pitch) : [];
  const note = !view.conn ? 'pick a connector' : !pos.length ? 'nothing fits on this length' : centred ? 'centred — the end distances do not fit' : '';
  return (
    <svg ref={svg} viewBox={`0 0 ${VW} ${VH}`} className="block w-full select-none" style={{ fontFamily: UI_FONT, touchAction: 'none', cursor: grab ? 'grabbing' : undefined }}
      onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
      <rect x={X0} y={yT} width={X1 - X0} height={hS} fill={selected ? '#f6ecd9' : PT.fill} />
      {frontZone > 0 && <rect x={X0} y={yT} width={frontZone * kx} height={hS} fill="url(#yago-lane-keepout)" opacity={0.75} />}
      {frontZone > 0 && <line x1={xOf(frontZone)} y1={yT} x2={xOf(frontZone)} y2={yT + hS} stroke="#8a8073" strokeWidth={0.9} strokeDasharray="2.5 2" />}
      {minZone > 0 && <rect x={xOf(length - minZone)} y={yT} width={minZone * kx} height={hS} fill="url(#yago-lane-keepout)" opacity={0.75} />}
      {minZone > 0 && <line x1={xOf(length - minZone)} y1={yT} x2={xOf(length - minZone)} y2={yT + hS} stroke="#8a8073" strokeWidth={0.9} strokeDasharray="2.5 2" />}
      {ticks.map((d, i) => <line key={`t${i}`} x1={xOf(d)} y1={yT} x2={xOf(d)} y2={yT + 3.5} stroke="#a89f92" strokeWidth={0.7} />)}
      <rect x={X0} y={yT} width={X1 - X0} height={hS} fill="none" stroke={PT.stroke} strokeWidth={1} rx={1} />
      {canAdd && <rect x={X0} y={yT - 2} width={X1 - X0} height={hS + 4} fill="transparent" style={{ cursor: 'copy' }} onClick={e => { stop(e); addAt(e); }}><title>Click to add a connector here</title></rect>}
      {/* orta bağlayıcı henüz yok → geleceği yer */}
      {/* liste ortadan ölçülen nokta taşıyorsa ölçünün referansı: birleşimin ortası */}
      {isHandList(L) && L.points.some(p => p.from === 'mid') && (
        <g style={{ pointerEvents: 'none' }}>
          <line x1={xOf(length / 2)} y1={yT - 3} x2={xOf(length / 2)} y2={yT + hS + 3} stroke={c} strokeWidth={0.9} strokeDasharray="2 1.6" opacity={0.85} />
          <text x={xOf(length / 2)} y={yT - 4} textAnchor="middle" fontSize={7.4} fontWeight={700} fill={c} style={{ letterSpacing: '0.06em' }}>MID</text>
        </g>
      )}
      {mid && !mid.on && mid.from > 0 && pos.length === 2 && <circle cx={(xOf(pos[0]) + xOf(pos[1])) / 2} cy={yM} r={4.2} fill="none" stroke={c} strokeWidth={1} strokeDasharray="2.2 1.8" opacity={0.8} />}
      {pos.map((d, i) => <circle key={i} cx={xOf(d)} cy={yM} r={4.2} fill={c} stroke="#fff" strokeWidth={1.1} style={{ pointerEvents: 'none' }} />)}
      {clash.map((d, i) => <circle key={`c${i}`} cx={xOf(d)} cy={yM} r={7.4} fill="none" stroke="#dc2626" strokeWidth={1.2} strokeDasharray="3 2" style={{ pointerEvents: 'none' }} />)}
      {/* ölçü zinciri */}
      {chain.slice(0, -1).map((p, i) => {
        const q = chain[i + 1], xa = xOf(p), xb = xOf(q), edge = (i === 0 || i === chain.length - 2) && !isHandList(L) && !centred;
        if (q - p < 0.05) return null;
        return (
          <g key={`d${i}`} style={{ pointerEvents: 'none' }}>
            <line x1={xa} y1={yC} x2={xb} y2={yC} stroke={edge ? c : '#b5ada2'} strokeWidth={edge ? 1.3 : 0.9} />
            <line x1={xa} y1={yT + hS} x2={xa} y2={yC + 3} stroke="#cfc7bc" strokeWidth={0.8} /><line x1={xb} y1={yT + hS} x2={xb} y2={yC + 3} stroke="#cfc7bc" strokeWidth={0.8} />
            {xb - xa >= 17 && <text x={(xa + xb) / 2} y={yC + 10.5} textAnchor="middle" fontSize={9.2} fontWeight={edge ? 700 : 500} fill={edge ? c : '#8a8378'} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt1(q - p)}</text>}
          </g>
        );
      })}
      {note && <text x={(X0 + X1) / 2} y={pos.length ? 9 : yM + 3} textAnchor="middle" fontSize={8.2} fontWeight={600} fill={PT.mute} style={{ pointerEvents: 'none' }}>{note}</text>}
      {handles.map(hd => (
        <g key={hd.key} style={{ cursor: grab ? 'grabbing' : 'ew-resize' }}
          onPointerDown={e => { e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); drag.current = hd.key; setGrab(true); }}
          onClick={e => { if (selected) stop(e); }}
          onDoubleClick={hd.point === undefined ? undefined : e => { stop(e); onPatch({ points: L.points.filter((_, k) => k !== hd.point) }); }}>
          <title>{hd.title}</title>
          <rect x={xOf(hd.d) - 8} y={0} width={16} height={yT + hS + 2} fill="transparent" />
          <path d={`M${xOf(hd.d) - 5} ${yT - 11}h10v6.5l-5 5.5l-5 -5.5z`} fill={c} stroke="#fff" strokeWidth={0.9} />
        </g>
      ))}
    </svg>
  );
}
/** BİR BAĞLAYICI = BİR ŞERİT SATIRI: solda bağlayıcı seçimi + kural adı, sağda kendi şeridi (ölçüler şeridin üstünde, sürüklenir). Satıra tık →
 *  altında o bağlayıcının ayarları açılır: dört kuraldan biri (resimli kart) + sayılar. Ölçü hep kendi bağlayıcısının satırında, kendi renginde. */
function ConnectorLane({ view, selected, length, clash, connectors, removable, onSelect, onPatch, onRemove }: {
  view: LineView; selected: boolean; length: number; clash: number[]; connectors: Connector[]; removable: boolean;
  onSelect: () => void; onPatch: (p: Partial<LayoutLine>) => void; onRemove: () => void;
}) {
  const l = view.line, n = view.conn ? linePositions(l, length).length : 0;
  const mm = (v: number, on: (v: number) => void, min = 0, w = 34) => <><QbNum value={v} min={min} w={w} onCommit={on} /><Unit /></>;
  const front = <EditCell label="From front" title="Exact distance of the first connector from the front (start) of the joint (mm)">{mm(l.start, v => onPatch({ start: v }))}</EditCell>;
  const rearMin = <EditCell label="Rear min" title="Smallest allowed distance of the last connector from the rear (end) of the joint (mm) — the real distance is this or a little more">{mm(l.end, v => onPatch({ end: v }))}</EditCell>;
  const middle = <EditCell label="Middle ≥" title="One more connector goes in the middle when the joint is at least this long (mm) · 0 = never">{mm(l.midFrom, v => onPatch({ midFrom: v }))}</EditCell>;
  return (
    <div className="rounded-[8px] overflow-hidden transition-shadow duration-150" data-lane={view.conn?.name ?? ''}
      style={{ background: selected ? '#fff' : '#faf8f5', boxShadow: `inset 3px 0 0 ${view.color}, 0 0 0 1px ${selected ? view.color : '#e3ddd4'}` }}>
      <div onClick={e => { stop(e); onSelect(); }} className="flex items-center cursor-pointer" title={selected ? undefined : 'Click to edit the rule and the measurements of this connector — or just drag its handles'}>
        <div className="shrink-0 pl-2.5 flex flex-col gap-[1px]" style={{ width: LANE_SIDE }}>
          <div className="flex items-center gap-1 min-w-0">
            <span className="shrink-0 w-[9px] h-[9px] rounded-full" style={{ background: view.color }} />
            <div className="relative min-w-0" onClick={stop} title="Connector of this strip">
              <select aria-label="Connector" value={l.connectorId ?? ''} onChange={e => onPatch({ connectorId: e.target.value || null })} className={SMALL_SELECT} style={{ fontFamily: UI_FONT }}>
                {!view.conn && <option value="">Pick…</option>}
                {connectors.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <ChevronDown size={11} strokeWidth={2.2} className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-stone-400" />
            </div>
          </div>
          <span className={`pl-[14px] truncate ${MUTED}`} title={`${layoutKindLabel(l.kind)} · ${lineSummary(l)}`}>{layoutKindLabel(l.kind)}{n ? ` · ${n} ×` : ''}</span>
        </div>
        <div className="flex-1 min-w-0"><LaneTrack view={view} length={length} selected={selected} clash={clash} onPatch={onPatch} /></div>
        <div className="shrink-0 w-[26px] flex justify-center">{removable && <RowTrash title="Remove this connector from the range" onClick={onRemove} />}</div>
      </div>
      {selected && (
        <div className="pl-3 pr-1.5 pb-1.5 pt-1 flex flex-col gap-1.5" onClick={stop} style={{ borderTop: '1px solid #efeae2' }}>
          <LayoutKindCards value={l.kind} onPick={k => onPatch({ kind: k })} />
          <div className="yago-hint px-1">{KIND_HINT[l.kind]}</div>
          {l.kind === 'ends' && (
            <div className="grid gap-x-1" style={{ ...QB_CELL_ROW, gridTemplateColumns: '1.1fr 1.02fr 0.96fr' }}>
              {front}
              <EditCell label="From rear" title="Exact distance of the last connector from the rear (end) of the joint (mm)">{mm(l.end, v => onPatch({ end: v }))}</EditCell>
              {middle}
            </div>
          )}
          {l.kind === 'grid' && (
            <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
              {front}{rearMin}
              <EditCell label="Grid" title="Grid pitch (mm) — 32 for the 32 mm system">{mm(l.pitch, v => onPatch({ pitch: v }), 1)}</EditCell>
              {middle}
            </div>
          )}
          {l.kind === 'steps' && (
            <>
              <div className="flex items-center gap-2 h-[24px] pl-1" title="How the front and rear values are used">
                <span className="yago-label shrink-0">Ends</span>
                <div className="flex-1 min-w-0"><Segmented items={STEP_ENDS_SEG} active={stepEndsOf(l)} height={20}
                  // Ortalanmaya geçince iki uç tek değer: arka = ön.
                  onPick={k => onPatch({ stepEnds: k as StepEnds, endFixed: undefined, ...(k === 'centre' ? { end: l.start } : {}) })} /></div>
              </div>
              {stepEndsOf(l) === 'centre' ? (
                <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
                  <EditCell label="Ends min" title="Smallest distance of the first and the last connector from the front and the rear (mm) — both ends always get the same distance">
                    {mm(l.start, v => onPatch({ start: v, end: v }))}</EditCell>
                  <div className="yago-cell h-[28px] px-2 flex items-center gap-1" title={`On a ${fmt1(length)} mm joint the pattern is centred: this much stays at the front and at the rear`}>
                    <span className="yago-label shrink-0">Now</span><span className="flex-1 min-w-0" />
                    <span className="text-[12px] font-semibold tabular-nums text-stone-800">{n ? fmt1(linePositions(l, length)[0]) : '—'}</span><Unit /><span className={`shrink-0 ${MUTED}`}>each end</span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
                  {front}
                  {stepEndsOf(l) === 'both'
                    ? <EditCell label="Rear fixed" title="Exact distance of the last connector from the rear (end) of the joint (mm)">{mm(l.end, v => onPatch({ end: v }))}</EditCell>
                    : rearMin}
                </div>
              )}
              <div className="flex flex-col" style={{ rowGap: QB_CELL_ROW.rowGap }}>
                {l.steps.map((s, i) => (
                  <div key={i} className="yago-cell h-[28px] pl-2 pr-1 flex items-center gap-1" onClick={stop}
                    title={`Step ${i + 1}: move ${fmt1(s.d)} mm from the previous connector and put one — ${s.n > 0 ? `${s.n} time${s.n === 1 ? '' : 's'}` : 'as many times as fit'}`}>
                    <span className="yago-label shrink-0 w-[48px]">Step {i + 1}</span>
                    <span className="flex-1 min-w-0" />
                    <QbNum value={s.d} min={1} w={44} onCommit={v => onPatch({ steps: l.steps.map((x, k) => (k === i ? { ...x, d: v } : x)) })} /><Unit />
                    <span className="yago-label shrink-0 pl-2">Times</span>
                    <BlankNum value={s.n} placeholder="fit" limit={40} onCommit={v => onPatch({ steps: l.steps.map((x, k) => (k === i ? { ...x, n: Math.round(v) } : x)) })}
                      title="How many connectors this step puts — empty (fit) = as many as fit before the rear minimum" />
                    {l.steps.length > 1 ? <RowTrash title="Remove this step" onClick={() => onPatch({ steps: l.steps.filter((_, k) => k !== i) })} /> : <span className="shrink-0 w-[22px]" />}
                  </div>
                ))}
                {l.steps.length < MAX_LAYOUT_STEPS && (
                  <div className="flex justify-end h-[24px]">
                    <CardAction compact icon={Plus} label="Add step" className="!h-[22px] !px-2" title="Add the next step"
                      onClick={() => onPatch({ steps: [...l.steps, { d: l.steps[l.steps.length - 1]?.d ?? 256, n: 1 }] })} />
                  </div>
                )}
              </div>
            </>
          )}
          {l.kind === 'list' && (
            <div className="flex items-center gap-2 h-[24px] pl-1" title="How the positions are given">
              <span className="yago-label shrink-0">Positions</span>
              <div className="flex-1 min-w-0"><Segmented items={LIST_MODE_SEG} active={l.listMode ?? 'hand'} height={20}
                onPick={k => onPatch(k === 'equal' ? { listMode: 'equal', count: l.count ?? LIST_EQUAL_COUNT } : k === 'gap' ? { listMode: 'gap', gap: l.gap ?? LIST_EQUAL_GAP } : { listMode: undefined })} /></div>
            </div>
          )}
          {l.kind === 'list' && (l.listMode === 'equal' || l.listMode === 'gap') && (() => {
            const p = linePositions(l, length), gap = p.length >= 2 ? p[1] - p[0] : 0;
            return (
              <>
                <div className="grid gap-x-1" style={{ ...QB_CELL_ROW, gridTemplateColumns: '1.1fr 1.02fr 0.96fr' }}>
                  {front}
                  <EditCell label="From rear" title="Exact distance of the last connector from the rear (end) of the joint (mm)">{mm(l.end, v => onPatch({ end: v }))}</EditCell>
                  {l.listMode === 'gap'
                    ? <EditCell label="Gap ≈" title="Approximate gap between connectors (mm) — the count is chosen so the real, equal gap comes out closest to this">
                      {mm(l.gap ?? LIST_EQUAL_GAP, v => onPatch({ gap: Math.max(1, v) }), 1)}</EditCell>
                    : <EditCell label="Count" title="How many connectors in total, the two end ones included — the ones in between are spread with equal gaps">
                      <QbNum value={l.count ?? LIST_EQUAL_COUNT} min={1} max={40} w={34} onCommit={v => onPatch({ count: Math.round(v) })} /></EditCell>}
                </div>
                <div className="yago-hint px-1" data-equal-readout>{gap > 0 ? `On a ${fmt1(length)} mm joint: ${l.listMode === 'gap' ? `${p.length} connectors, ` : ''}${fmt1(gap)} mm between connectors.` : p.length === 1 ? 'One connector, in the middle.' : ''}</div>
              </>
            );
          })()}
          {isHandList(l) && (
            <div className="flex flex-col" style={{ rowGap: QB_CELL_ROW.rowGap }}>
              {l.points.map((p, i) => (
                <div key={i} className="yago-cell h-[28px] pl-2 pr-1 flex items-center gap-1.5" onClick={stop}>
                  <span className="yago-label shrink-0 w-[14px]">{i + 1}</span>
                  <div className="w-[186px] shrink-0"><Segmented items={POINT_SEG} active={p.from} height={20} onPick={k => onPatch({ points: l.points.map((x, j) => (j !== i ? x
                    // Ortaya geçince tam ortaya (0); öne / arkaya geçince nokta yerinde kalır, değer yeni ucundan yazılır.
                    : { ...x, from: k as PointFrom, d: k === 'mid' ? 0 : clampPointD(k as PointFrom, pointD(k as PointFrom, pointPos(x, length), length), length) })) })} /></div>
                  <span className="flex-1 min-w-0 truncate text-right yago-hint" title="Measured from the exact middle: 0 = centred, minus = toward the front, plus = toward the rear">
                    {p.from === 'mid' ? (p.d === 0 ? 'centred' : p.d < 0 ? 'toward front' : 'toward rear') : ''}</span>
                  <QbNum value={p.d} min={p.from === 'mid' ? -9999 : 0} w={44} onCommit={v => onPatch({ points: l.points.map((x, j) => (j === i ? { ...x, d: v } : x)) })} /><Unit />
                  <RowTrash title="Remove this connector from the list" onClick={() => onPatch({ points: l.points.filter((_, j) => j !== i) })} />
                </div>
              ))}
              {l.points.length < MAX_LAYOUT_POINTS && (
                <div className="flex justify-end h-[24px]">
                  <CardAction compact icon={Plus} label="Add position" className="!h-[22px] !px-2" title="Add one more position to the list — or click the strip where it should go"
                    onClick={() => { const last = l.points.filter(p => p.from === 'start').reduce((m, p) => Math.max(m, p.d), 0); onPatch({ points: [...l.points, { from: 'start', d: last + 50 }] }); }} />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
/** BOY ARALIĞI KARTI. Kapalı: aralık · küçük resmi · bağlayıcıları (ad + adet). Açık: aralığın iki sınırı (yazılır) → önizleme boyu (kaydırıcı
 *  yalnız aralığın içinde gezer; "Split" aralığı o boydan ikiye böler) → her bağlayıcı kendi şerit satırında → "Add connector". */
function RangeCard({ rule, open, lineId, length, scale, hasNext, connectors, focusTo, asking, onToggle, onLength, onRange, onSelectLine, onPatchLine, onAddConnector, onRemoveLine, onSplit, onRemove }: {
  rule: RuleView; open: boolean; lineId: string | null; length: number; scale: number; hasNext: boolean; connectors: Connector[];
  /** değişince "to" kutusuna odaklanır · `asking` = + basıldı, bu aralığın bitişi bekleniyor (girilince sonraki aralık açılır) */
  focusTo?: number; asking?: boolean;
  onToggle: () => void; onLength: (v: number) => void; onRange: (p: { min?: number; max?: number }) => void; onSelectLine: (id: string) => void;
  onPatchLine: (id: string, p: Partial<LayoutLine>) => void; onAddConnector: () => void; onRemoveLine: (id: string) => void; onSplit: () => void; onRemove: () => void;
}) {
  const { min, max } = rule.lines[0].line, label = rangeLabel(min, max), lo = Math.max(1, min), top = max > 0 ? max : Math.max(LEN_MAX, lo * 2), span = top - lo;
  const pos = rule.lines.map(v => (v.conn ? linePositions(v.line, length) : []));
  // Farklı bağlayıcıların üst üste gelen noktaları (≤ 9 mm).
  const clash = pos.map((list, i) => list.filter(d => pos.some((o, j) => j !== i && o.some(x => Math.abs(x - d) < 9))));
  const total = pos.reduce((n, list) => n + list.length, 0), clashing = clash.some(c => c.length > 0);
  const chips = rule.lines.reduce<Array<{ key: string; name: string; color: string; n: number }>>((list, v, i) => {
    const key = v.conn?.id ?? '', hit = list.find(x => x.key === key);
    if (hit) hit.n += pos[i].length; else list.push({ key, name: v.conn?.name ?? 'No connector', color: v.color, n: pos[i].length });
    return list;
  }, []);
  return (
    <div className={rowCardClass(open, false, false)} data-range={label}>
      {!open ? (
        <div onClick={e => { stop(e); onToggle(); }} className="min-h-[36px] pl-2.5 pr-2 flex items-center gap-2 cursor-pointer transition-colors duration-150 hover:bg-[#faf8f5]"
          title={`Joints ${label === 'any length' ? 'of any length' : label} — click to edit`}>
          <span className="shrink-0 w-[82px] text-[11.5px] font-semibold tabular-nums text-stone-800">{label}</span>
          <div className="shrink-0"><RangeThumb lines={rule.lines} length={length} scale={scale} /></div>
          <div className="flex-1 min-w-0 flex items-center justify-end gap-2 overflow-hidden">
            {chips.map(c => (
              <span key={c.key} className="min-w-0 shrink flex items-center gap-1" title={`${c.n} × ${c.name} on a ${fmt1(length)} mm joint`}>
                <span className="shrink-0 w-[8px] h-[8px] rounded-full" style={{ background: c.color }} />
                <span className="min-w-0 truncate text-[11px] font-medium text-stone-700">{c.name}</span>
                <span className={`shrink-0 ${MUTED}`}>{c.n}</span>
              </span>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div onClick={e => { stop(e); onToggle(); }} className={`relative h-[36px] pl-2.5 pr-1 flex items-center gap-1.5 cursor-pointer ${ROW_SEL_HEAD}`}>
            <span className={ROW_SEL_BAR} />
            <span className="yago-label shrink-0">Joint from</span>
            <div className="yago-cell shrink-0 h-[24px] pl-1 pr-0.5 flex items-center" title="Shortest joint of this range (mm) — the range before it ends just below"><QbNum value={min} min={0} w={40} onCommit={v => onRange({ min: v })} /><Unit /></div>
            <span className="yago-label shrink-0">to</span>
            <div className="yago-cell shrink-0 h-[24px] pl-1 pr-0.5 flex items-center" title={hasNext ? 'Longest joint of this range (mm) — the next range starts just above' : 'Longest joint of this range (mm) — empty = any length'}
              style={!hasNext && !(max > 0) && (asking || focusTo) ? { boxShadow: `0 0 0 1.5px ${SEL}` } : undefined}>
              {hasNext ? <QbNum value={max} min={lo} w={40} onCommit={v => onRange({ max: v })} />
                : <BlankNum value={max} placeholder="any" w={40} limit={99999} focusKey={focusTo} onCommit={v => onRange({ max: v })} title="Longest joint of this range (mm) — empty = any length" />}<Unit /></div>
            <span className="flex-1 min-w-0" />
            <RowTrash title="Remove this range — joints of this length get no connectors" onClick={onRemove} />
            <RowChevron open onClick={e => { stop(e); onToggle(); }} title="Close" />
          </div>
          <div className={`${CARD_BODY} flex flex-col gap-1.5`} style={CARD_BODY_STYLE} onClick={stop}>
            {!hasNext && !(max > 0) && (asking || focusTo) && (
              <div className="pl-1 text-[11px] font-semibold" style={{ color: SEL }} data-ask-end>
                {asking ? `Where does this range end? Type it in “to” — the next range then starts at +1 mm.` : `Starts at ${min} mm — type where it ends in “to” (empty = any length).`}</div>
            )}
            <div className="flex items-center gap-2 h-[26px] pl-1" title="Preview only: slide to see how the connectors spread on a shorter or longer joint of this range. Real panels use their own joint length.">
              <span className="yago-label shrink-0">Preview at</span>
              {span > 0
                ? <input type="range" min={lo} max={top} step={span <= 200 ? 1 : span <= 1000 ? 5 : 10} value={Math.min(top, length)} onChange={e => onLength(Number(e.target.value))}
                  className="flex-1 min-w-0 h-[14px] cursor-pointer" style={{ accentColor: SEL }} />
                : <span className="flex-1 min-w-0 truncate yago-hint">this range is a single length</span>}
              <div className="yago-cell shrink-0 h-[24px] pl-1 pr-0.5 flex items-center"><QbNum value={length} min={lo} max={max > 0 ? max : 9999} w={48} onCommit={onLength} /><Unit /></div>
              {length > lo && <CardAction compact icon={Scissors} label={`Split at ${fmt1(length)}`} className="!h-[24px] !px-2"
                title={`Other connectors from ${fmt1(length)} mm on: cuts this range in two at the previewed length — the upper part starts as a copy you can change`} onClick={onSplit} />}
            </div>
            {/* şeritlerin üstünde: uç adları (şeridin uçlarına hizalı) + o boydaki toplam */}
            <div className="flex items-center h-[12px]">
              <span className="shrink-0" style={{ width: LANE_SIDE }} />
              <div className="flex-1 min-w-0 flex items-center text-[8.4px] font-bold tracking-[0.08em] text-stone-600">
                <span style={{ marginLeft: `${(LANE.X0 / LANE.VW) * 100}%` }}>FRONT</span>
                <span className={`flex-1 min-w-0 truncate text-center font-semibold tracking-normal ${clashing ? 'text-red-600' : 'text-stone-400'}`} style={{ fontSize: 10 }}>
                  {clashing ? 'two connectors overlap' : `${total} connector${total === 1 ? '' : 's'} on a ${fmt1(length)} mm joint`}</span>
                <span style={{ marginRight: `${(1 - LANE.X1 / LANE.VW) * 100}%` }}>REAR</span>
              </div>
              <span className="shrink-0 w-[26px]" />
            </div>
            {rule.lines.map((v, i) => (
              <ConnectorLane key={v.line.id} view={v} selected={v.line.id === lineId} length={length} clash={clash[i]} connectors={connectors} removable={rule.lines.length > 1}
                onSelect={() => onSelectLine(v.line.id)} onPatch={p => onPatchLine(v.line.id, p)} onRemove={() => onRemoveLine(v.line.id)} />
            ))}
            {rule.lines.length < MAX_RULE_CONNECTORS && (
              <div className="flex items-center gap-2 h-[24px]">
                <span className="flex-1 min-w-0 truncate yago-hint pl-1">Drag a handle, or click a strip for its rule and numbers.</span>
                <CardAction compact icon={Plus} label="Add connector" className="!h-[22px] !px-2" title="Add another connector to this range — it gets its own strip with its own rule and measurements" onClick={onAddConnector} />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
const GROUP_SEG: SegItem[] = CONNECTOR_GROUPS.map(g => ({ key: g.key, label: g.label, title: `${g.label} set — ${g.sub}` }));
/** Düzenlemeye açılan set: satırlar ardışık boy aralıklarına çevrilmiş kopya (bkz. partitionLines). */
const editableLayoutSet = (l: ConnectorLayoutSet): ConnectorLayoutSet => { const c = cloneLayoutSet(l); return { ...c, lines: partitionLines(c.lines) }; };
/** SET DÜZENLEYİCİ. Üstte ad + grup (Fixed / Movable). Altında TEK LİSTE: birleşim boyu aralıkları, kısadan uzuna — her satır o aralığın resmi
 *  (basamak gibi büyüyen şerit + bağlayıcıları). Aralığa tık → açılır: sınırlar, önizleme boyu ve her bağlayıcı kendi şerit satırında. */
function ConnectorLayoutEditor({ draft, setDraft, onSave, onCancel }: { draft: ConnectorLayoutSet; setDraft: (l: ConnectorLayoutSet) => void; onSave: () => void; onCancel: () => void }) {
  const { connectors } = useStoreFields('connectors');
  // Tek aralıklı set açık gelir (tek bağlayıcısı varsa ayarlarıyla); çok aralıklı set kapalı gelir — önce bütün aralıkların resmi görünsün.
  const [openRule, setOpenRule] = useState<string | null>(() => { const rs = rangesOf(draft.lines); return rs.length === 1 ? rs[0].id : null; });
  const [lineId, setLineId] = useState<string | null>(draft.lines.length === 1 ? draft.lines[0].id : null);
  const [lens, setLens] = useState<Record<string, number>>({});
  const ref = useRef(draft); ref.current = draft;
  const setLines = (fn: (lines: LayoutLine[]) => LayoutLine[]) => setDraft({ ...ref.current, lines: partitionLines(fn(ref.current.lines)) });
  const linesOf = (ruleId: string) => ref.current.lines.filter(l => ruleIdOf(l) === ruleId);
  const views = lineViews(draft, connectors), rules = ruleViews(views), rows = rangeRows(rules);
  const lenOf = (r: { id: string; min: number; max: number }) => Math.min(topOf(r), Math.max(1, r.min, lens[r.id] ?? sampleLength(r.min, r.max)));
  const lenOfRule = (r: RuleView) => lenOf({ id: r.id, min: r.lines[0].line.min, max: r.lines[0].line.max });
  const longest = Math.max(1, ...rules.map(lenOfRule));
  const openLine = (l: LayoutLine) => { setOpenRule(ruleIdOf(l)); setLineId(l.id); };
  const patchLine = (id: string, p: Partial<LayoutLine>) => setLines(ls => ls.map(l => (l.id === id ? { ...l, ...p } : l)));
  const newLine = (init: Partial<LayoutLine>) => newLayoutLine(connectors[0]?.id ?? null, init);
  /** "to" kutusuna odak isteği (sayaç: aynı aralığa yeniden odaklanabilsin) · `askId` = + basıldı, bitişi beklenen son aralık. */
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(() => (draft.lines.length === 1 && !(draft.lines[0].max > 0) && !useAppStore.getState().connectorLayouts.some(s => s.id === draft.id) ? { id: ruleIdOf(draft.lines[0]), n: 1 } : null));
  const [askId, setAskId] = useState<string | null>(null);
  const focusOn = (id: string) => setFocus(f => ({ id, n: (f?.n ?? 0) + 1 }));
  /** + : yeni aralık kaldığı yerden başlar (öncekinin sonu + 1), BİTİŞİNİ kullanıcı girer ("to" kutusu açık + odakta).
   *  Son aralığın bitişi henüz girilmemişse ("any") önce o sorulur; girilince sonraki aralık kendiliğinden açılır. */
  const addRange = () => {
    const rs = rangesOf(ref.current.lines), last = rs[rs.length - 1];
    if (last && !(last.max > 0)) { setOpenRule(last.id); setLineId(null); setAskId(last.id); focusOn(last.id); return; }
    const line = newLine({ min: last ? last.max + 1 : 0, max: 0 });
    setLines(ls => [...ls, line]); openLine(line); setAskId(null); focusOn(ruleIdOf(line));
  };
  /** Sınır değişimi; bitişi beklenen aralığa bitiş girildiyse sonraki aralık aynı adımda eklenir (başlangıcı bitiş + 1). */
  const changeRange = (id: string, p: { min?: number; max?: number }) => {
    const next = askId === id && (p.max ?? 0) > 0 ? newLine({ min: 0, max: 0 }) : null;
    setLines(ls => {
      const moved = moveRange(ls, id, p), r = next && rangesOf(moved).find(x => x.id === id);
      return next && r && r.max > 0 ? [...moved, { ...next, min: r.max + 1 }] : moved;
    });
    if (next) { setAskId(null); openLine(next); focusOn(ruleIdOf(next)); }
  };
  const fillGap = (min: number, max: number) => { if (!(max > 0)) { addRange(); return; } const line = newLine({ min, max }); setLines(ls => [...ls, line]); openLine(line); };
  /** Aralığı önizleme boyundan ikiye böler; üst parça alt parçanın kopyasıdır (sonra değiştirilir). */
  const splitRange = (ruleId: string, at: number) => {
    const cur = linesOf(ruleId), first = cur[0]; if (!first || !(at > Math.max(1, first.min)) || at > topOf(first)) return;
    const rule = freshLineIds().rule, copy = cur.map(l => ({ ...(JSON.parse(JSON.stringify(l)) as LayoutLine), id: freshLineIds().id, rule, min: at, max: first.max }));
    setLines(ls => [...ls.map(l => (ruleIdOf(l) === ruleId ? { ...l, max: at - 1 } : l)), ...copy]);
    setOpenRule(rule); setLineId(null);
  };
  /** Aralığa bağlayıcı ekle: kütüphanede aralıkta henüz olmayan ilk bağlayıcıyla, kendi şeridinde. */
  const addConnector = (ruleId: string) => {
    const cur = linesOf(ruleId), last = cur[cur.length - 1]; if (!last) return;
    const line = newRuleLine(last, (connectors.find(c => !cur.some(l => l.connectorId === c.id)) ?? connectors[0])?.id ?? null);
    setLines(ls => { const i = ls.lastIndexOf(last); return [...ls.slice(0, i + 1), line, ...ls.slice(i + 1)]; }); openLine(line);
  };
  const removeLine = (id: string) => { setLines(ls => ls.filter(l => l.id !== id)); if (lineId === id) setLineId(null); };
  const removeRange = (ruleId: string) => { setLines(ls => ls.filter(l => ruleIdOf(l) !== ruleId)); if (openRule === ruleId) { setOpenRule(null); setLineId(null); } };
  const nConn = new Set(draft.lines.map(l => l.connectorId).filter(Boolean)).size;
  return (
    <>
      <div className="sticky top-0 z-30 -mx-1.5 -mt-1.5 px-1.5 pt-1.5 pb-1.5 flex items-center gap-1.5" onClick={stop} style={{ background: '#f8f6f2', boxShadow: '0 6px 10px -8px rgba(40,30,20,0.18)' }}>
        <div className="yago-cell flex-1 min-w-0 h-[28px] px-2 flex items-center">
          <input type="text" value={draft.name} placeholder="Set name" spellCheck={false} onChange={e => setDraft({ ...ref.current, name: e.target.value })}
            onKeyDown={e => { if (e.key === 'Enter') onSave(); }} className="yago-field yago-field-text" style={TEXT_INPUT} />
        </div>
        <div className="shrink-0 w-[150px]" title="Group of this set — a panel-type edge only says Fixed or Movable; a panel then chooses among the sets of that group">
          <Segmented items={GROUP_SEG} active={setGroupOf(draft)} height={24} onPick={k => { if (k !== setGroupOf(ref.current)) setDraft({ ...ref.current, group: k as ConnectorGroup, isDefault: undefined }); }} />
        </div>
        <ApplyBtn enabled onClick={onSave} title="Save" />
        <ExitBtn onClick={onCancel} />
      </div>
      <QbSection title="By joint length" sub={`${rules.length} range${rules.length === 1 ? '' : 's'} · ${nConn} connector${nConn === 1 ? '' : 's'}`}
        trailing={<CardAction compact icon={Plus} label="Add range" title="Add the next range: it starts 1 mm after the last one ends — you type where it ends" onClick={addRange} />}>
        <div className="flex flex-col gap-1" onClick={stop}>
          <svg width="0" height="0" className="absolute" aria-hidden>
            <defs><pattern id="yago-lane-keepout" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="4" stroke="#b5a998" strokeWidth="0.9" /></pattern></defs>
          </svg>
          {!connectors.length && <div className="yago-hint px-1">No connectors in the library yet — create one under Connect first.</div>}
          {!rules.length && <div className="yago-hint px-1">No ranges yet — add one: a joint-length range and the connectors used on it.</div>}
          {rows.map((row, i) => (row.gap ? (
            <div key={`gap-${row.min}`} className="h-[32px] pl-2.5 pr-1 flex items-center gap-2 rounded-[9px] border border-dashed border-[#d6cfc3]" data-gap={rangeLabel(row.min, row.max)}>
              <span className="shrink-0 w-[82px] text-[11.5px] font-semibold tabular-nums text-stone-400">{rangeLabel(row.min, row.max)}</span>
              {/* Aralıklar küçükten büyüğe kurulur: ilk aralığın ALTINDAKİ boşluk yalnız bilgi (düğme yok — her + yukarı, kaldığı yerden devam eder);
                  orayı kapsamak için ilk aralığın "from"u düşürülür. Aradaki boşluk iki sınırıyla, sondaki boşluk Add range gibi doldurulur. */}
              {i === 0 ? (
                <span className="flex-1 min-w-0 truncate yago-hint" title="To put connectors on shorter joints, lower “Joint from” of the first range">
                  no connectors below {row.max + 1} mm</span>
              ) : (
                <>
                  <span className="flex-1 min-w-0 truncate yago-hint">no connectors on joints of this length</span>
                  <CardAction compact icon={Plus} label="Add" className="!h-[22px] !px-2" title={row.max > 0 ? 'Put connectors on joints of this length' : `Add the next range — it starts at ${row.min} mm, you type where it ends`} onClick={() => fillGap(row.min, row.max)} />
                </>
              )}
            </div>
          ) : (
            <RangeCard key={row.rule.id} rule={row.rule} open={row.rule.id === openRule} lineId={lineId} length={lenOfRule(row.rule)} scale={Math.sqrt(lenOfRule(row.rule) / longest)}
              hasNext={rows.slice(i + 1).some(x => !x.gap)} connectors={connectors} focusTo={focus?.id === row.rule.id ? focus.n : undefined} asking={askId === row.rule.id}
              onToggle={() => { setLineId(null); setAskId(null); setOpenRule(o => (o === row.rule.id ? null : row.rule.id)); }}
              onLength={v => setLens(m => ({ ...m, [row.rule.id]: v }))} onRange={p => changeRange(row.rule.id, p)}
              onSelectLine={id => setLineId(cur => (cur === id ? null : id))} onPatchLine={patchLine}
              onAddConnector={() => addConnector(row.rule.id)} onRemoveLine={removeLine} onSplit={() => splitRange(row.rule.id, lenOfRule(row.rule))} onRemove={() => removeRange(row.rule.id)} />
          )))}
          <div className="yago-hint px-1 pt-0.5">Each row is a joint-length range with its own connectors, shortest joints first — a joint uses the row its length falls in. Open a row to change its limits and connectors.</div>
        </div>
      </QbSection>
    </>
  );
}
const layoutSetSummary = (l: ConnectorLayoutSet, connectors: Connector[]): string => {
  const names = [...new Set(l.lines.map(x => connectors.find(c => c.id === x.connectorId)?.name).filter((x): x is string => !!x))], n = new Set(l.lines.map(ruleIdOf)).size;
  return `${names.join(' + ') || 'no connector'} · ${n} rule${n === 1 ? '' : 's'}`;
};
/** SETLER (Accessories › Layout): İKİ AYRI LİSTE — Fixed setler · Movable setler — + düzenleyici. Yıldız = grubun varsayılan seti (panelde elle
 *  seçim yapılmamış her yerde o kullanılır). Taslak üstte (AccessoriesPanel) tutulur. */
function ConnectorLayoutsPanel({ draft, setDraft }: { draft: ConnectorLayoutSet | null; setDraft: (l: ConnectorLayoutSet | null) => void }) {
  const { connectorLayouts: sets, connectors, setAccessoryCategory } = useStoreFields('connectorLayouts', 'connectors', 'setAccessoryCategory', 'virtualFaces', 'panelGroups');
  const save = async () => { if (!draft) return; await saveLayoutSet({ ...draft, name: draft.name.trim() || 'Layout' }); setDraft(null); };
  const nextName = () => { let n = sets.length + 1; while (sets.some(x => x.name === `Layout ${n}`)) n++; return `Layout ${n}`; };
  if (draft) return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }}>
      <ConnectorLayoutEditor key={draft.id} draft={draft} setDraft={setDraft} onSave={() => void save()} onCancel={() => setDraft(null)} />
    </div>
  );
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }}>
      {!connectors.length && (
        <div className="yago-hint px-1 py-0.5 flex items-center gap-1"><span>A set places connectors — the library has none yet.</span>
          <button type="button" onClick={e => { stop(e); setAccessoryCategory('connectors'); }} className="font-semibold text-orange-700 hover:underline">Create a connector</button></div>
      )}
      {CONNECTOR_GROUPS.map(g => {
        const list = setsOfGroup(g.key, sets), def = defaultSetOf(g.key, sets);
        return (
          <QbSection key={g.key} title={`${g.label} sets`} sub={g.sub}
            trailing={<CardAction compact icon={Plus} label="New" title={`New ${g.label.toLowerCase()} connector set`} onClick={() => setDraft(newLayoutSet(nextName(), connectors[0]?.id ?? null, g.key))} />}>
            {!list.length ? <div className="yago-hint px-1 py-0.5">None yet — edges marked “{g.label}” under Connector rules stay without connectors until a {g.label.toLowerCase()} set exists.</div> : (
              <div className="flex flex-col gap-1">
                {list.map(l => {
                  const uses = layoutUseCount(l.id), isDef = l.id === def?.id;
                  return (
                    <div key={l.id} className={ROW} data-set={l.name}>
                      <button type="button" aria-pressed={isDef} onClick={() => { if (!isDef) void setDefaultLayout(l.id); }} className={`${ICON_BTN} ${isDef ? 'cursor-default hover:!bg-transparent' : ''}`}
                        style={isDef ? { color: '#292524' } : undefined}
                        title={isDef ? `Default ${g.label.toLowerCase()} set — used on every panel that has not chosen another one` : `Make this the default ${g.label.toLowerCase()} set`}>
                        <Star size={12} strokeWidth={1.9} fill={isDef ? 'currentColor' : 'none'} /></button>
                      <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-stone-700">{l.name}</span>
                      <span className={`shrink min-w-0 truncate ${MUTED}`}>{layoutSetSummary(l, connectors)}</span>
                      <span className={`shrink-0 ${MUTED}`} title="Default set of its group, or the number of panels that chose this set by hand (Assembly)">· {isDef ? 'default' : uses ? `${uses} panel${uses === 1 ? '' : 's'}` : 'not chosen'}</span>
                      <button type="button" title="Edit" onClick={() => setDraft(editableLayoutSet(l))} className={ICON_BTN}><Pencil size={12} strokeWidth={1.9} /></button>
                      <button type="button" title="Duplicate" onClick={() => void saveLayoutSet({ ...cloneLayoutSet(l), id: newLayoutSet().id, name: `${l.name} copy`, isDefault: undefined, createdAt: Date.now() })} className={ICON_BTN}><Copy size={12} strokeWidth={1.9} /></button>
                      <button type="button" title={isDef ? 'Delete — panels fall back to the next set of this group' : 'Delete — panels that chose it go back to the default set'} onClick={() => void deleteLayoutSet(l.id)} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
                    </div>
                  );
                })}
              </div>
            )}
          </QbSection>
        );
      })}
      <div className="yago-hint px-1">A set says which connectors go where along a joint. A connector rule (Connector rules) only marks an edge of a panel type as Fixed or Movable; every panel then uses the default set of that group — or the set chosen for that panel under Assembly.</div>
    </div>
  );
}
const CHIP = 'h-[22px] px-2 rounded-full text-[10.5px] font-semibold whitespace-nowrap transition-colors duration-150 flex items-center gap-1';
const CHIP_ON = 'bg-[#292524] text-white ring-1 ring-[#292524]', CHIP_IDLE = 'bg-white text-stone-600 ring-1 ring-[#e3ddd4] hover:ring-[#bfb7ab] hover:text-stone-900 hover:bg-[#faf8f5]';
const CHIP_OFF = 'bg-transparent text-stone-400 border border-dashed border-[#d6cfc3] hover:text-stone-700 hover:border-[#bfb7ab]';
const RULE_LABEL = 'yago-label shrink-0 w-[86px]';
const RULE_CARD = 'rounded-[10px] bg-white ring-1 ring-[#e3ddd4] overflow-hidden shadow-[0_1px_2px_rgba(40,30,20,0.04)]';
/** Kapalı gelen ayar satırı (seyrek değişen ayarlar): başlık + tek satır özet; tık → açılır. */
function FoldRow({ title, sub, open, onToggle, tag, children }: { title: string; sub: string; open: boolean; onToggle: () => void; tag: string; children: React.ReactNode }) {
  return (
    <div className={rowCardClass(open, false, false)} data-fold={tag}>
      <div onClick={e => { stop(e); onToggle(); }} className="min-h-[34px] pl-3 pr-1 flex items-center gap-2 cursor-pointer transition-colors duration-150 hover:bg-[#faf8f5]">
        <span style={SECTION_LABEL}>{title}</span>
        <span className="flex-1 min-w-0 truncate text-[10.5px] text-stone-400">{sub}</span>
        <RowChevron open={open} onClick={e => { stop(e); onToggle(); }} title={open ? 'Close' : 'Open'} />
      </div>
      {open && <div className={`${CARD_BODY} flex flex-col gap-1`} style={CARD_BODY_STYLE} onClick={stop}>{children}</div>}
    </div>
  );
}
/** Kopyanın adı: yazılır, Enter / odaktan çıkınca kaydedilir (boş ad yazılmaz). */
function CopyNameField({ id, name, focusKey }: { id: PanelTypeId; name: string; focusKey: number }) {
  const [draft, setDraft] = useState<string | null>(null);
  const el = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focusKey) { el.current?.focus(); el.current?.select(); } }, [focusKey]);
  const commit = () => { if (draft != null && draft.trim() && draft.trim() !== name) void renamePanelType(id, draft); setDraft(null); };
  return (
    <FieldBox label="Name" title="Name of this role — panels that carry it take this name (until you type a name on the panel itself)">
      <input ref={el} type="text" data-copy-name value={draft ?? name} spellCheck={false} onChange={e => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') { commit(); el.current?.blur(); } if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); el.current?.blur(); } }}
        className="yago-field yago-field-text" style={{ ...FIELD_INPUT, flex: 1, width: 'auto', textAlign: 'left', fontFamily: UI_FONT }} />
    </FieldBox>
  );
}
/** Yüzey satırı: sunulan tipler çip olarak (koyu = varsayılan; çipe tık → varsayılan olur). Açınca yüzeye konabilecek yerleşik tipler aç / kapa;
 *  kopyalar tabanlarını izler (tabanı sunulan yerde sunulur) ve varsayılan yapılabilir. */
function SurfaceRow({ surface, cfg, open, onToggle }: { surface: PanelSurface; cfg: PanelTypeConfig; open: boolean; onToggle: () => void }) {
  const rule = surfaceRuleOf(surface, cfg), cands = candidateTypesFor(surface), bases = rule.allowed.filter(t => !isTypeCopy(t));
  const toggleAllowed = (t: PanelTypeId) => {
    const on = bases.includes(t);
    if (on && bases.length === 1) return;   // en az bir tip kalır
    const allowed = on ? bases.filter(x => x !== t) : cands.filter(x => x === t || bases.includes(x));
    void setSurfaceRule(surface, { allowed, def: allowed.includes(baseTypeOf(rule.def)) ? rule.def : allowed[0] });
  };
  return (
    <div className={rowCardClass(open, false, false)}>
      <div onClick={e => { stop(e); onToggle(); }} className={`relative min-h-[34px] py-[5px] pl-2.5 pr-1 flex items-center gap-2 cursor-pointer transition-colors duration-150 hover:bg-[#faf8f5] ${open ? ROW_SEL_HEAD : ''}`}>
        {open && <span className={ROW_SEL_BAR} />}
        <span className="yago-label shrink-0 w-[104px]">{surfaceLabel(surface)}</span>
        <div className="flex-1 min-w-0 flex flex-wrap gap-1">
          {rule.allowed.map(t => (
            <button key={t} type="button" onClick={e => { stop(e); if (t !== rule.def) void setSurfaceRule(surface, { ...rule, def: t }); }}
              title={t === rule.def ? `${panelTypeLabel(t)} — the role a new panel gets on this ${surfaceLabel(surface).toLowerCase()}` : `${panelTypeLabel(t)} — offered here · click to make it the default`}
              className={`${CHIP} ${t === rule.def ? CHIP_ON : CHIP_IDLE}`}>{panelTypeShort(t)}</button>
          ))}
        </div>
        <RowChevron open={open} onClick={e => { stop(e); onToggle(); }} title={open ? 'Close' : 'Choose which roles are offered on this face'} />
      </div>
      {open && (
        <div className={CARD_BODY} style={CARD_BODY_STYLE} onClick={stop}>
          <div className="yago-hint pb-1.5">Roles offered when a panel is placed here — only these appear while placing. The dark one above is the default. A duplicated role is offered wherever its original is.</div>
          <div className="flex flex-wrap gap-1">
            {cands.map(t => {
              const on = bases.includes(t);
              return (
                <button key={t} type="button" onClick={e => { stop(e); toggleAllowed(t); }}
                  title={`${panelTypeLabel(t)} — ${on ? 'offered · click to remove' : 'not offered · click to add'}`}
                  className={`${CHIP} ${on ? (t === rule.def ? CHIP_ON : CHIP_IDLE) : CHIP_OFF}`}>
                  {on && <Check size={10} strokeWidth={2.6} className="-ml-0.5" />}{panelTypeShort(t)}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
/** Son açık sihirbaz sayfası (tarayıcıda saklanır: ekran yeniden açılınca kaldığı dolaptan sürer). */
const RULES_PAGE_KEY = 'yago.panelRules.page';
const savedRulesPage = (): CabTemplate => {
  try { const k = localStorage.getItem(RULES_PAGE_KEY); return CAB_PAGES.some(p => p.key === k) ? (k as CabTemplate) : 'cabinet'; } catch { return 'cabinet'; }
};
/** PANEL KURALLARI PANELİ — SİHİRBAZ: üstte sayfa şeridi (1 … 7 · Back / Next), ortada o sayfanın dolabı, altta seçili panelin KENAR TABLOSU.
 *  Dolap (genel bakış) ↔ tek parça (düzenleme: öteki paneller dağılır). */
function PanelRulesPanel({ onEditLayout }: { /** seti Connector layout bölümünde düzenlemeye aç */ onEditLayout: (l: ConnectorLayoutSet) => void }) {
  const { panelTypeConfig: cfg, edgeBandConfig: bandCfg, connectors, connectorLayouts: sets, setAccessoryCategory, selectedShapeId } =
    useStoreFields('panelTypeConfig', 'edgeBandConfig', 'connectors', 'connectorLayouts', 'setAccessoryCategory', 'selectedShapeId', 'shapes', 'virtualFaces', 'panelGroups');
  const [template, setTemplate] = useState<CabTemplate>(savedRulesPage);
  const [base, setBase] = useState<CabBase>('plinth');
  const scene = useMemo(() => cabScene(template, base), [template, base]), parts = scene.parts;
  /** Sayfada sırayla gezilen paneller (‹ ›). */
  const steps = useMemo(() => cabSteps(template, parts), [template, parts]);
  /** Seçili parça (sayfada tekil kimlik; aynı rolden iki parça olabilir). */
  const [selId, setSelId] = useState<string>(steps[0]);
  /** Parçada gösterilen rol: yerleşik rolün kendisi ya da kopyalarından biri (rol başına son seçilen). */
  const [shown, setShown] = useState<Partial<Record<CabKey, PanelTypeId>>>({});
  const [edit, setEdit] = useState(false);
  /** Seçili / üzerine gelinen kenar (anahtar: rol ya da çentikte `rol@n`). */
  const [edge, setEdge] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState<{ side: 1 | -1; turn: number }>({ side: 1, turn: 0 });
  const [tool, setTool] = useState<'copy' | 'delete' | null>(null);
  const [targets, setTargets] = useState<BandTypeId[]>([]);
  const [len, setLen] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const [posOpen, setPosOpen] = useState(false);
  const [nameFocus, setNameFocus] = useState(0);
  const [fold, setFold] = useState<'faces' | 'band' | 'body' | null>(null);
  /** Seyrek ayarlar (başlıktaki ayar düğmesiyle açılır; varsayılan gizli). */
  const [more, setMore] = useState(false);
  const [openSurface, setOpenSurface] = useState<PanelSurface | null>(null);

  const part = parts.find(p => p.id === selId && !p.locked) ?? parts.find(p => p.id === steps[0]) ?? parts[0];
  const selKey = part.key, info = useMemo(() => partInfo(part), [part]);
  const typeOfKey = (k: CabKey): PanelTypeId => liveType(shown[k], cfg) ?? k;
  const sel = typeOfKey(selKey), def = bandTypeDef(sel, cfg)!, copies = copiesOf(selKey, cfg);
  const rulesOf = (type: PanelTypeId, key: string): RoleRule => {
    const role = edgeKeyRole(key), notch = isNotchKey(key), r = (notch ? notchRulesOf(type, role, cfg) : edgeRulesOf(type, role, cfg))[0];
    return { band: bandRuleOf(type, role, bandCfg, notch), group: r?.group, flip: !!r?.flipFace };
  };
  const paintSig = `${JSON.stringify(bandCfg.rules)}#${JSON.stringify(bandCfg.notch ?? {})}#${JSON.stringify(cfg.rules ?? {})}#${JSON.stringify(shown)}`;
  // Aynı rolden birden çok parça olabilir (köşe dolabında iki dikme: birinin serbest kenarı "right", ötekinin "left"). Kural role verildiği için
  // tablo hepsinin kenarlarını gösterir; görünümdeki parçada olmayan kenarın satırı seçilince görünüm o kenarı taşıyan parçaya geçer.
  const twins = useMemo(() => parts.filter(p => p.key === selKey && !p.locked).map(p => ({ id: p.id, keys: partInfo(p).keys })), [parts, selKey]);
  /** Tablonun satırları: ana kenarlar (ön önce) + çentikler; yalnız çentiği sorulan panelde ana kenarlar yok. */
  const keys = useMemo(() => {
    const all = [...new Set(twins.flatMap(t => t.keys))];
    const ordered = [...EDGE_ROW_ORDER.filter(r => all.includes(r)), ...EDGE_ROW_ORDER.map(r => `${r}@n`).filter(k => all.includes(k))];
    return part.notchOnly ? ordered.filter(isNotchKey) : ordered;
  }, [twins, part.notchOnly]);
  const rows = useMemo<EdgeRuleRow[]>(() => keys.map(k => ({ role: edgeKeyRole(k), notch: isNotchKey(k) })), [keys]), plane = info.plane;
  const roles = useMemo(() => [...new Set(keys.map(edgeKeyRole))], [keys]);
  const partFor = (k: string): string => (info.keys.includes(k) ? part.id : twins.find(t => t.keys.includes(k))?.id ?? part.id);
  const faces = holeFaceOptions(sel, plane), faceName = (flip: boolean) => faces.find(f => f.flip === flip)?.label ?? '';
  const connKeys = keys.filter(k => !!rulesOf(sel, k).group);
  const typeFlip = typeFlipOf(sel, cfg);
  const pageAt = CAB_PAGES.findIndex(p => p.key === template), page = CAB_PAGES[pageAt];
  const stepAt = Math.max(0, steps.findIndex(id => parts.find(p => p.id === id)?.key === selKey));

  const pickPart = (id: string) => { setSelId(id); setEdge(null); setTool(null); setLen(null); setActive(0); };
  /** Düzenlemeye gir: bakış, deliklerin girdiği yüze (bağlayıcı yoksa doğal yüze: üst · ön · yan panelde sol). */
  const enterEdit = (id: string = part.id, open: string | null = null) => {
    const p = parts.find(x => x.id === id); if (!p || p.locked) return;
    const pi = partInfo(p), t = typeOfKey(p.key), first = pi.keys.map(k => rulesOf(t, k)).find(r => !!r.group);
    setSelId(id); setEdge(open); setTool(null); setLen(null); setActive(0);
    setView(v => ({ side: first ? holeFaceSign(p, pi, first.flip) : pi.plane === 'side' ? -1 : 1, turn: v.turn + 1 }));
    setEdit(true);
  };
  const exitEdit = () => { setEdit(false); setHover(null); setTool(null); };
  useEscapeOwner('panel-rules', edit);
  useEffect(() => {
    if (!edit) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) exitEdit(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [edit]);
  /** Kenar seçimi (tablo satırı ya da parçadaki kenar): kenar öteki ikiz parçadaysa görünüm ona geçer; aynı kenara tekrar tık seçimi kaldırır. */
  const pickEdge = (k: string | null) => {
    setLen(null); setActive(0);
    if (k && partFor(k) !== part.id) { if (edit) enterEdit(partFor(k), k); else { setSelId(partFor(k)); setEdge(k); } return; }
    setEdge(e => (e === k ? null : k));
  };
  /** SAYFA değiştir: o sayfanın ilk paneli seçilir. */
  const goPage = (t: CabTemplate) => {
    if (t === template) return;
    try { localStorage.setItem(RULES_PAGE_KEY, t); } catch { /* saklanamazsa sayfa yine değişir */ }
    exitEdit(); setTemplate(t); pickPart(cabSteps(t, cabScene(t, base).parts)[0]);
  };
  /** Sayfanın sonraki / önceki paneli (düzenlemede görünüm o panele geçer). */
  const stepTo = (d: 1 | -1) => {
    if (steps.length < 2) return;
    const id = steps[(stepAt + d + steps.length) % steps.length];
    if (edit) enterEdit(id); else pickPart(id);
  };

  const setFlip = (k: string, flip: boolean): Promise<void> => {
    const g = rulesOf(sel, k).group; if (!g) return Promise.resolve();
    return isNotchKey(k) ? setNotchGroup(sel, edgeKeyRole(k), g, flip) : setEdgeGroup(sel, edgeKeyRole(k), g, flip);
  };
  /** Bütün (bu sayfada sorulan) bağlayıcılı kenarların yüzü: tam panelde tek kayıtla, yalnız çentiği sorulan panelde çentik çentik. */
  const setAllFlip = async (flip: boolean) => { if (!part.notchOnly) return setTypeFlip(sel, flip); for (const k of connKeys) await setFlip(k, flip); };
  /** Geniş yüze tık: seçili kenar bağlayıcılıysa onun, değilse bütün bağlayıcılı kenarların delikleri o yüze. */
  const cur = edge && keys.includes(edge) ? edge : null, curRule = cur ? rulesOf(sel, cur) : null;
  const faceScope = cur && curRule?.group ? cur : null;
  const allFlip = part.notchOnly ? (connKeys.length && connKeys.every(k => rulesOf(sel, k).flip === rulesOf(sel, connKeys[0]).flip) ? rulesOf(sel, connKeys[0]).flip : null) : typeFlip;
  const faceInfo = (sign: 1 | -1) => {
    const flip = holeFaceSign(part, info, false) !== sign;
    if (!connKeys.length) return { label: faceName(flip), current: false, scope: null };
    const on = faceScope ? rulesOf(sel, faceScope).flip === flip : allFlip === flip;
    return { label: faceName(flip), current: on, scope: faceScope ? `the ${edgeKeyLabel(faceScope).toLowerCase()} edge` : connKeys.length > 1 ? 'all edges' : `the ${edgeKeyLabel(connKeys[0]).toLowerCase()} edge` };
  };
  const onFace = (sign: 1 | -1) => {
    if (!connKeys.length) return;
    const flip = holeFaceSign(part, info, false) !== sign;
    if (faceScope) void setFlip(faceScope, flip); else void setAllFlip(flip);
  };
  const duplicate = () => {
    void duplicatePanelType(sel).then(id => { setShown(s => ({ ...s, [selKey]: id })); setTool(null); setNameFocus(n => n + 1); });
  };
  const remove = () => { if (!isTypeCopy(sel)) return; const id = sel; setShown(s => ({ ...s, [selKey]: undefined })); setTool(null); void deletePanelType(id); };
  /** Ayarların kopyalanabileceği roller: aynı bakıştaki (aynı kenar rollerine sahip) öteki roller + önsel panelde kapak (yalnız bant). */
  const copyTargets = useMemo<Array<{ id: BandTypeId; label: string }>>(() => [
    ...allPanelTypes(cfg).filter(t => t.plane === plane && t.id !== sel).map(t => ({ id: t.id as BandTypeId, label: t.label })),
    ...(plane === 'frontal' ? [{ id: 'door' as BandTypeId, label: 'Door' }] : []),
  ], [cfg, plane, sel]);
  const openCopy = () => { setTargets([]); setTool(t => (t === 'copy' ? null : 'copy')); };

  // Seçili kenarın dizilim önizlemesi: grubun VARSAYILAN seti, parçanın o kenarının gerçek boyunda (kaydırıcıyla başka boy denenir).
  const curSet = curRule?.group ? defaultSetOf(curRule.group, sets) : undefined;
  const curEdge = cur ? mainEdgeOf(info, cur) : undefined;
  const length = len ?? curEdge?.len ?? 500;
  const bandRows = lineViews(curSet, connectors).filter(v => !!v.conn && lineApplies(v.line, length));
  const total = bandRows.reduce((k, r) => k + linePositions(r.line, length).length, 0);
  // Kenarın uçları: bakışın tablosundan; tabloda olmayan rol (köşe dolabında önsel parçanın "rear" kenarı) kenarın yönünden.
  const upright = !!curEdge && Math.abs(curEdge.b[1] - curEdge.a[1]) > 1;
  const ends = (cur ? EDGE_ENDS[plane][edgeKeyRole(cur)] : undefined) ?? ((upright ? ['bottom', 'top'] : ['left', 'right']) as [PanelEdgeDir, PanelEdgeDir]);
  const totals = selectedShapeId ? bodyBandTotals(selectedShapeId) : null, sum = totals?.rows.reduce((m, r) => m + r.length, 0) ?? 0;
  const uses = panelTypeUseCount(sel);
  const typeChip = (on: boolean) => `shrink-0 h-[22px] px-2.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap transition-colors duration-150 flex items-center gap-1 ${on ? CHIP_ON : CHIP_IDLE}`;
  const stepDot = (i: number) => `shrink-0 h-[20px] min-w-[20px] rounded-full text-[10px] font-semibold tabular-nums flex items-center justify-center transition-colors duration-150
    ${i === pageAt ? 'bg-[#292524] text-white' : i < pageAt ? 'bg-[#e9e4dc] text-stone-600 hover:bg-[#ddd6cc]' : 'text-stone-400 ring-1 ring-inset ring-[#e3ddd4] hover:text-stone-700 hover:ring-[#bfb7ab]'}`;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-panel-rules={edit ? 'edit' : 'cabinet'} data-rules-page={template}>
      {/* SİHİRBAZ ŞERİDİ: adımlar (tık = o dolaba git) · sayfanın adı + ne sorduğu · taban · ayarlar · Back / Next */}
      <div className="min-h-[36px] pl-1 flex items-center gap-2" data-rules-wizard onClick={stop}>
        <div className="shrink-0 flex items-center gap-[3px]">
          {CAB_PAGES.map((p, i) => (
            <button key={p.key} type="button" data-rules-step={p.key} aria-current={i === pageAt ? 'step' : undefined} title={`${i + 1} · ${p.label} — ${p.sub}`} onClick={() => goPage(p.key)} className={stepDot(i)}>{i + 1}</button>
          ))}
        </div>
        <div className="flex-1 min-w-0 flex flex-col justify-center leading-[1.25]">
          <span className="truncate text-[12.5px] font-semibold text-stone-800" data-rules-title>{page.label}</span>
          <span className="truncate text-[10.5px] text-stone-400">{page.sub}</span>
        </div>
        {template !== 'drawer' && <BarMenu tag="base" cap="Base" items={CAB_BASE_SEG} active={base} onPick={k => setBase(k as CabBase)} />}
        <button type="button" data-rules-more aria-pressed={more} onClick={() => setMore(m => !m)}
          title="More settings — which roles each face offers, edge band options, band totals of the selected body"
          className={`${BAR_BTN} !px-1.5 ${more ? '!bg-[#f1ede6] !text-stone-900' : ''}`}><SlidersHorizontal size={13} strokeWidth={2} /></button>
        <button type="button" data-rules-prev disabled={pageAt === 0} onClick={() => goPage(CAB_PAGES[pageAt - 1].key)} title={pageAt ? `Back to ${CAB_PAGES[pageAt - 1].label}` : 'This is the first cabinet'}
          className={`${BAR_BTN} ring-1 ring-[#e3ddd4] bg-white disabled:opacity-40 disabled:pointer-events-none`}><ChevronLeft size={12} strokeWidth={2.2} />Back</button>
        <button type="button" data-rules-next disabled={pageAt === CAB_PAGES.length - 1} onClick={() => goPage(CAB_PAGES[pageAt + 1].key)}
          title={pageAt < CAB_PAGES.length - 1 ? `Next: ${CAB_PAGES[pageAt + 1].label} — everything here is already saved` : 'This is the last cabinet — everything is saved'}
          className={`${BAR_DARK} disabled:opacity-40 disabled:pointer-events-none`}>Next<ChevronRight size={12} strokeWidth={2.4} /></button>
      </div>

      {/* GÖRÜNÜM. Düzenlemede yukarıda YAPIŞIK kalır: aşağıdaki tabloda ayar değişirken sonucu parçada görülür. */}
      <div className={edit ? 'sticky top-0 z-30 -mx-1.5 px-1.5 pt-1 pb-1.5' : ''} style={edit ? { background: '#f8f6f2', boxShadow: '0 6px 10px -8px rgba(40,30,20,0.18)' } : undefined} onClick={stop}>
        <div className={RULE_CARD}>
          <RulesCabinet scene={scene} selId={part.id} selLabel={def.label} typeOfKey={typeOfKey} rulesOf={rulesOf} paintSig={paintSig} sets={sets} connectors={connectors}
            edit={edit} edge={cur} hover={hover} view={view} faceInfo={faceInfo} template={template}
            onSel={pickPart} onEdit={id => enterEdit(id)} onExit={exitEdit} onEdge={pickEdge} onHover={setHover} onFace={onFace} onTurn={seen => setView(v => ({ side: seen > 0 ? -1 : 1, turn: v.turn + 1 }))} />
        </div>
      </div>

      <div className={RULE_CARD} onClick={stop}>
        {/* PANEL SATIRI: ‹ › sayfanın panelleri arasında gezer · rol + kopyaları (çip = dolaptaki parçanın gösterdiği rol) · Duplicate */}
        <div className="min-h-[38px] pl-1.5 pr-2 py-1.5 flex items-center flex-wrap gap-1" data-type-chips>
          <button type="button" data-step-prev disabled={steps.length < 2} onClick={() => stepTo(-1)} title="Previous panel of this cabinet" className={`${ICON_BTN} disabled:opacity-30`}><ChevronLeft size={14} strokeWidth={2} /></button>
          <button type="button" data-step-next disabled={steps.length < 2} onClick={() => stepTo(1)} title="Next panel of this cabinet" className={`${ICON_BTN} disabled:opacity-30`}><ChevronRight size={14} strokeWidth={2} /></button>
          <span className="shrink-0 pl-0.5 pr-1.5 text-[10.5px] tabular-nums text-stone-400" data-step-count title="Panels asked on this step">{stepAt + 1} / {steps.length}</span>
          <button type="button" data-type-chip={selKey} title={`${panelTypeLabel(selKey)} — built-in role`} onClick={() => { setShown(s => ({ ...s, [selKey]: undefined })); setTool(null); }}
            className={typeChip(sel === selKey)}>{panelTypeLabel(selKey)}</button>
          {copies.map(c => (
            <button key={c.id} type="button" data-type-chip={c.id} title={`${c.name} — a copy of ${panelTypeLabel(c.base)} with its own rules · ${panelRuleSummary(c.id)}`}
              onClick={() => { setShown(s => ({ ...s, [selKey]: c.id })); setTool(null); }} className={typeChip(sel === c.id)}>{c.name}</button>
          ))}
          <button type="button" data-type-duplicate onClick={duplicate} title={`Duplicate ${def.label}: a new role that starts with the same edge bands and connectors — rename it, change its rules (e.g. no connectors at the rear); it is offered next to ${panelTypeLabel(selKey)} when you place a panel`}
            className={BAR_BTN}><CopyPlus size={12} strokeWidth={2} />Duplicate</button>
          <span className="flex-1" />
          <button type="button" data-rules-copy title="Copy these edge bands and connectors to other roles with the same edges" onClick={openCopy} className={`${BAR_BTN} ${tool === 'copy' ? '!bg-[#f1ede6] !text-stone-900' : ''}`}><Copy size={12} strokeWidth={2} />Copy to</button>
          <button type="button" data-rules-clear title={part.notchOnly ? 'Reset the notch edges — they follow the main edges again' : 'Remove every edge band and connector from this role'}
            onClick={() => void (part.notchOnly ? clearNotchRules(sel) : clearPanelRules(sel))} className={BAR_BTN}><RotateCcw size={12} strokeWidth={2} />{part.notchOnly ? 'Reset' : 'Clear'}</button>
          {!edit && <button type="button" data-rules-edit-btn title={`Look at ${def.label} alone: the other panels move aside and you pick its edges on the panel itself`} onClick={() => enterEdit()} className={`${BAR_BTN} ring-1 ring-[#e3ddd4]`}><Pencil size={12} strokeWidth={2} />On the panel</button>}
        </div>
        {/* Kopyanın adı + silme (kopya kaç panele verilmiş olursa olsun silinir, paneller tabana döner) */}
        {isTypeCopy(sel) && (
          <div className="px-2 pb-1.5 flex items-center gap-1" data-copy-tools>
            <CopyNameField key={sel} id={sel} name={def.label} focusKey={nameFocus} />
            <button type="button" data-copy-delete title={`Delete the role “${def.label}”`} onClick={() => setTool(t => (t === 'delete' ? null : 'delete'))} className={`${DEL_BTN} ${tool === 'delete' ? '!text-red-600 !bg-red-50' : ''}`}><Trash2 size={12} strokeWidth={1.9} /></button>
          </div>
        )}
        {isTypeCopy(sel) && tool === 'delete' && (
          <div className="mx-2 mb-1.5 rounded-[8px] bg-[#faf8f5] ring-1 ring-[#e3ddd4] px-2.5 py-1.5 flex items-center gap-2" data-copy-confirm>
            <span className="flex-1 min-w-0 text-[11px] text-stone-600">Delete <b className="font-semibold text-stone-800">{def.label}</b>? {uses ? `${uses} panel${uses === 1 ? '' : 's'} carry it — they go back to ${panelTypeLabel(selKey)}.` : 'No panel carries it.'}</span>
            <button type="button" onClick={remove} className="shrink-0 h-[24px] px-2.5 rounded-[6px] bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold">Delete</button>
            <button type="button" onClick={() => setTool(null)} className={`${BAR_BTN} ring-1 ring-[#e3ddd4] bg-white`}>Keep</button>
          </div>
        )}
        {tool === 'copy' && (
          <div className="mx-2 mb-1.5 rounded-[8px] bg-[#faf8f5] ring-1 ring-[#e3ddd4] px-2.5 py-2 flex flex-col gap-1.5" data-copy-to>
            <span className="yago-hint">Copy the edge bands, connectors and hole faces of <b className="font-semibold text-stone-700">{def.label}</b> to — their own settings are replaced:</span>
            <div className="flex flex-wrap gap-1">
              {copyTargets.map(t => {
                const on = targets.includes(t.id);
                return (
                  <button key={t.id} type="button" data-copy-target={t.id} onClick={() => setTargets(l => (on ? l.filter(x => x !== t.id) : [...l, t.id]))} className={typeChip(on)}>
                    {on && <Check size={10} strokeWidth={2.6} className="-ml-0.5" />}{t.label}
                  </button>
                );
              })}
              {!copyTargets.length && <span className="yago-hint">No other role has the same edges.</span>}
            </div>
            <div className="flex items-center justify-end gap-1">
              <button type="button" onClick={() => setTool(null)} className={`${BAR_BTN} ring-1 ring-[#e3ddd4] bg-white`}>Cancel</button>
              <button type="button" data-copy-apply disabled={!targets.length} onClick={() => { void copyPanelRules(sel, targets, roles); setTool(null); }}
                className="h-[24px] px-2.5 rounded-[6px] bg-[#292524] hover:bg-[#44403c] disabled:bg-[#e8e3dc] disabled:text-[#a39b91] text-white text-[11px] font-semibold">Copy to {targets.length || '…'}</button>
            </div>
          </div>
        )}
        {/* KENAR TABLOSU: satır = kenar (çentik kenarı ayrı satır), sütun = bant · bağlayıcı · delik yüzü. Satıra gelince / tıklayınca kenar
            dolaptaki parçada yanar. Ayar girilmemiş hücre "—". */}
        <div className="border-t border-[#eee9e1] pt-1 pb-1">
          {part.notchOnly && (
            <div className="px-2.5 pt-0.5 pb-1 text-[11px] leading-snug text-stone-500" data-notch-note>
              Only the <b className="font-semibold text-stone-700">notch edges</b> are asked here — the other edges of {def.label} were set on step 1.
            </div>
          )}
          <EdgeRuleTable type={sel} plane={plane} rows={rows} cur={cur} onPick={pickEdge} onHover={setHover} all={!part.notchOnly} />
        </div>
        {/* Seçili kenarın bağlayıcı yerleri (grubun varsayılan setinden; tek panel Assembly'de başka set seçebilir) */}
        {cur && curRule?.group && (
          <div className="border-t border-[#eee9e1] pl-3 pr-2 py-2 flex flex-col gap-1.5" data-edge-card={cur}>
            {!curSet ? (
              <div className="yago-hint flex items-center gap-1">
                <span>No {groupLabel(curRule.group).toLowerCase()} set in the library yet.</span>
                <button type="button" onClick={e => { stop(e); setAccessoryCategory('layouts'); }} className="font-semibold text-orange-700 hover:underline">Create one</button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 min-h-[24px]" data-edge-positions>
                  <span className={RULE_LABEL} title="Where the connectors sit along the joint — from the default set of this group; a single panel can pick another set under Assembly">{edgeKeyLabel(cur)}</span>
                  <button type="button" onClick={() => setPosOpen(o => !o)} title={posOpen ? 'Hide the layout strip' : 'Show how the connectors spread along the joint'}
                    className="min-w-0 h-[22px] px-1.5 rounded-[6px] flex items-center gap-1 text-[11px] text-stone-600 hover:bg-[#f1ede6] hover:text-stone-900">
                    <span className="truncate">{total} × {curSet.name}</span>
                    <ChevronDown size={11} strokeWidth={2.2} className={`shrink-0 text-stone-400 transition-transform duration-200 ${posOpen ? 'rotate-180' : ''}`} />
                  </button>
                  <span className="flex-1" />
                  <button type="button" title={`Open “${curSet.name}” in the set editor (Connector layout)`} onClick={() => onEditLayout(curSet)} className={BAR_BTN}><Pencil size={11} strokeWidth={2} />Edit set</button>
                </div>
                {posOpen && (
                  <>
                    <div className="rounded-[8px] ring-1 ring-[#e3ddd4] bg-white px-1 pt-1">
                      <LayoutBand length={length} ends={[ends[0], ends[1]]} rows={bandRows} active={Math.min(active, bandRows.length - 1)} onPick={setActive} />
                    </div>
                    <LengthSlider value={length} onChange={setLen} marks={setMarks(curSet)} />
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {!edit && more && (
        <>
          {/* Seyrek değişen ayarlar → başlıktaki ayar düğmesiyle açılır */}
          <FoldRow tag="faces" title="Roles by face" sub="which role a new panel gets, and which are offered while placing" open={fold === 'faces'} onToggle={() => setFold(f => (f === 'faces' ? null : 'faces'))}>
            {PANEL_SURFACES.map(s => <SurfaceRow key={s.key} surface={s.key} cfg={cfg} open={openSurface === s.key} onToggle={() => setOpenSurface(o => (o === s.key ? null : s.key))} />)}
          </FoldRow>
          <FoldRow tag="band" title="Edge band options" sub={`${bandCfg.skipJoints ? 'joints stay raw' : 'joints banded'} · ${bandCfg.deduct ? 'cut = size − band' : 'cut = size'} · ${bandCfg.presets.map(fmtBand).join(' / ')} mm`}
            open={fold === 'band'} onToggle={() => setFold(f => (f === 'band' ? null : 'band'))}>
            <div className="yago-cell min-h-[30px] py-1 pl-2 pr-2 flex items-center gap-2" data-band-opt="joints"
              title="An edge that butts against another panel (its whole length touches the panel, lies against its end, or sits in its groove) gets no band — even when the rule bands that edge. A panel can still be banded by hand under Assembly.">
              <span className="flex-1 min-w-0 text-[11.5px] font-semibold text-stone-700">No band where two panels join <span className="font-normal text-stone-400">— overrides the rule</span></span>
              <QbSwitch on={bandCfg.skipJoints} onToggle={() => void patchEdgeBandConfig({ skipJoints: !bandCfg.skipJoints })} />
            </div>
            <div className="yago-cell min-h-[30px] py-1 pl-2 pr-2 flex items-center gap-2" data-band-opt="deduct"
              title="Cut size of a panel = finished size minus the band thickness on its outer edges (shown as CUT on the panel preview)">
              <span className="flex-1 min-w-0 text-[11.5px] font-semibold text-stone-700">Cut size = finished size − band <span className="font-normal text-stone-400">— the board is cut smaller by the band</span></span>
              <QbSwitch on={bandCfg.deduct} onToggle={() => void patchEdgeBandConfig({ deduct: !bandCfg.deduct })} />
            </div>
            <div className="yago-cell min-h-[30px] py-1 pl-2 pr-1 flex items-center gap-1.5 flex-wrap" data-band-opt="presets" title="Thicknesses offered as quick picks (here and on the panel preview)">
              <span className="yago-label shrink-0 pr-1">Quick thicknesses</span>
              {bandCfg.presets.map(t => (
                <span key={t} className="shrink-0 h-[20px] pl-2 pr-0.5 rounded-full bg-[#f1ede6] text-[10.5px] font-semibold tabular-nums text-stone-700 flex items-center gap-0.5">
                  {fmtBand(t)}
                  <button type="button" title={`Remove ${fmtBand(t)} mm from the quick picks`} disabled={bandCfg.presets.length < 2}
                    onClick={() => void patchEdgeBandConfig({ presets: bandCfg.presets.filter(x => x !== t), ...(bandCfg.brush === t ? { brush: bandCfg.presets.find(x => x !== t)! } : {}) })}
                    className="w-[16px] h-[16px] rounded-full flex items-center justify-center text-stone-400 hover:text-red-600 hover:bg-white disabled:opacity-30"><Minus size={9} strokeWidth={2.6} /></button>
                </span>
              ))}
              <span className="flex-1" />
              <div className="shrink-0 flex items-center gap-0.5 text-stone-400" title="Type a thickness and press Enter to add it to the quick picks">
                <Plus size={11} strokeWidth={2.4} />
                <QbNum fine value={0} w={30} min={0} max={10} onCommit={v => { const t = bandMm(v); if (t > 0 && !bandCfg.presets.includes(t) && bandCfg.presets.length < 8) void patchEdgeBandConfig({ presets: [...bandCfg.presets, t].sort((x, y) => x - y) }); }} />{unitTxt('mm')}
              </div>
            </div>
          </FoldRow>
          {totals && (totals.rows.length > 0 || totals.joints > 0) && (
            <FoldRow tag="body" title="Selected body" sub={`${(sum / 1000).toFixed(2)} m of edge band`} open={fold === 'body'} onToggle={() => setFold(f => (f === 'body' ? null : 'body'))}>
              <div className="flex flex-col gap-[3px]" data-band-totals>
                {totals.rows.map(r => (
                  <div key={`${r.band}x${r.width}`} className="yago-cell is-passive h-[26px] pl-2 pr-2 flex items-center gap-2">
                    <BandMark />
                    <span className="shrink-0 text-[11.5px] font-semibold tabular-nums text-stone-700">{fmtBand(r.band)} mm</span>
                    <span className={`flex-1 min-w-0 truncate ${MUTED}`}>on {fmt1(r.width)} mm board · {r.edges} edge{r.edges === 1 ? '' : 's'}</span>
                    <span className="shrink-0 text-[11.5px] font-semibold tabular-nums text-stone-800">{(r.length / 1000).toFixed(2)} m</span>
                  </div>
                ))}
                {(totals.joints > 0 || totals.manual > 0) && (
                  <div className="yago-hint px-1 pt-0.5">
                    {totals.joints > 0 && <>{totals.joints} edge{totals.joints === 1 ? '' : 's'} left raw by the joint rule. </>}
                    {totals.manual > 0 && <>{totals.manual} edge{totals.manual === 1 ? '' : 's'} set by hand on a panel.</>}
                  </div>
                )}
              </div>
            </FoldRow>
          )}
        </>
      )}
    </div>
  );
}

/* ═════════════════════════════════ BAĞLAYICILAR ═════════════════════════════════
   Bağlayıcı = delikler + çizilmiş operasyonlar (pocket / line) + modeller; hepsi TEMSİLİ BİRLEŞİMDE tanımlanır: B paneli ucuyla A panelinin
   yüzüne dayanır. Üç yüzey: B'nin geniş yüzü · B'nin ucu (kalınlığı) · A'nın temas yüzü. Etkin yüzey üstten seçilir (kamera ona döner,
   öteki panel saydamlaşır); delik / model yüzeye tıklanarak konur, değerler satırdan düzeltilir. Operasyon düz görünümde 2B araçlarla çizilir. */
const JOINT = { a: '#efe4cf', b: '#e3d3b6', edge: '#9f9486' } as const;
const JOINT_TARGET = new THREE.Vector3(CONN_REP.bLen * 0.36, 6, 0);
const JOINT_VIEW: Record<ConnSurface, [number, number, number]> = { bFace: [0.6, 0.62, 0.7], aFace: [0.82, 0.4, 0.62], bEdge: [-0.8, 0.42, 0.62] };
const JOINT_R = 118;
type ConnMode = 'none' | 'hole' | 'place';
type SurfHover = { along: number; across: number; snapAlong: boolean; snapAcross: boolean };
/** Kamera etkin yüzeye döner (yön yumuşak geçer, uzaklık korunur); ilk açılışta doğrudan oturur. */
function JointCamera({ surface }: { surface: ConnSurface }) {
  const camera = useThree(s => s.camera) as THREE.PerspectiveCamera;
  const controls = useThree(s => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  const goal = useRef<THREE.Vector3 | null>(null), first = useRef(true);
  useEffect(() => {
    const off = new THREE.Vector3(...JOINT_VIEW[surface]).normalize().multiplyScalar(JOINT_R * 5.3);
    if (first.current) {
      camera.position.copy(JOINT_TARGET).add(off); camera.near = 1; camera.far = 8000; camera.updateProjectionMatrix();
      if (controls) { controls.target.copy(JOINT_TARGET); controls.update(); first.current = false; } else camera.lookAt(JOINT_TARGET);
    } else goal.current = off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surface, !!controls]);
  useFrame(() => {
    const g = goal.current; if (!g) return;
    const cur = camera.position.clone().sub(JOINT_TARGET), len = cur.length() + (g.length() - cur.length()) * 0.2;
    cur.lerp(g, 0.2).setLength(len);
    if (cur.distanceTo(g) < 1) { cur.copy(g); goal.current = null; }
    camera.position.copy(JOINT_TARGET).add(cur); controls?.update();
  });
  return null;
}
/** Temsili panel: ahşap tonunda kutu + kenar çizgileri + harf (A / B). Saydam (hayalet) panel ışına yanıt vermez. */
function JointPanel({ min, max, color, ghost, letter, sub, labelAt }: { min: Vec3; max: Vec3; color: string; ghost: boolean; letter: string; sub: string; labelAt: Vec3 }) {
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]], center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(size[0], size[1], size[2])), [size[0], size[1], size[2]]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => edges.dispose(), [edges]);
  return (
    <group>
      <group position={center}>
        <mesh raycast={() => null} castShadow={!ghost} receiveShadow={!ghost} renderOrder={ghost ? 3 : 0}>
          <boxGeometry args={size} />
          <meshStandardMaterial key={ghost ? 'g' : 's'} color={color} roughness={0.86} transparent={ghost} opacity={ghost ? 0.13 : 1} depthWrite={!ghost} />
        </mesh>
        <lineSegments geometry={edges} raycast={() => null}><lineBasicMaterial color={JOINT.edge} transparent opacity={ghost ? 0.4 : 0.95} /></lineSegments>
      </group>
      <Html position={labelAt} center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}>
        <div style={{ fontFamily: UI_FONT, display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', opacity: ghost ? 0.45 : 1 }}>
          <span style={{ width: 16, height: 16, borderRadius: 8, background: '#292524', color: '#fff', fontSize: 9.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{letter}</span>
          <span style={{ fontSize: 9.5, fontWeight: 600, color: '#6b645b', textShadow: '0 0 2px #fff, 0 0 2px #fff' }}>{sub}</span>
        </div>
      </Html>
    </group>
  );
}
/** Yüzey koordinatını sınıra kıstırır ve yakalar: 0 çizgisine (bağlayıcı noktası / kalınlık ortası) ve var olan deliklerin hizasına (≤ 2,5 mm). */
function snapOnSurface(surface: ConnSurface, along: number, across: number, tB: number, refs: Array<{ along: number; across: number }>): SurfHover {
  const ext = connSurfaceExtent(surface, tB), clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  let x = clamp(along, ext.x0, ext.x1), y = clamp(across, ext.y0, ext.y1), sx = false, sy = false;
  const near = (v: number, targets: number[]) => targets.find(t => Math.abs(v - t) <= 2.5);
  const tx = near(x, [0, ...refs.map(r => r.along)]); if (tx !== undefined) { x = tx; sx = true; }
  const ty = near(y, [...(surface === 'bFace' ? [] : [0]), ...refs.map(r => r.across)]); if (ty !== undefined) { y = ty; sy = true; }
  return { along: x, across: y, snapAlong: sx, snapAcross: sy };
}
/** Etkin yüzey: hafif turuncu ton + (araç kipinde) tıklama düzlemi. Düzlem yüzeyin 0,05 mm üstünde; iki yönden ışına yanıt verir. */
function SurfacePlane({ surface, tB, active, interactive, onMove, onLeave, onClick }: {
  surface: ConnSurface; tB: number; active: boolean; interactive: boolean; onMove: (p: Vec3) => void; onLeave: () => void; onClick: () => void;
}) {
  const gl = useThree(s => s.gl);
  const ext = connSurfaceExtent(surface, tB), wAlong = ext.x1 - ext.x0, wAcross = ext.y1 - ext.y0, cAcross = (ext.y0 + ext.y1) / 2;
  const place: { pos: Vec3; rot: Vec3; args: [number, number] } = surface === 'bFace'
    ? { pos: [cAcross, tB / 2 + 0.05, 0], rot: [-Math.PI / 2, 0, 0], args: [wAcross, wAlong] }
    : surface === 'bEdge' ? { pos: [-0.05, cAcross, 0], rot: [0, -Math.PI / 2, 0], args: [wAlong, wAcross] }
      : { pos: [0.05, cAcross, 0], rot: [0, Math.PI / 2, 0], args: [wAlong, wAcross] };
  if (!active) return null;
  return (
    <mesh position={place.pos} rotation={place.rot} renderOrder={6} raycast={interactive ? MESH_RAY : NO_RAY}
      onPointerMove={e => { e.stopPropagation(); onMove([e.point.x, e.point.y, e.point.z]); gl.domElement.style.cursor = 'crosshair'; }}
      onPointerOut={() => { onLeave(); gl.domElement.style.cursor = ''; }}
      onClick={e => { e.stopPropagation(); onClick(); }}>
      <planeGeometry args={place.args} />
      <meshBasicMaterial color={SEL} transparent opacity={interactive ? 0.16 : 0.09} side={THREE.DoubleSide} depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </mesh>
  );
}
/** Yüzey 2B (along, across) → sahne dönüşümü: çizim nesneleri ve pocket dolgusu bununla yüzeye serilir (0,12 mm üstünde). */
function surfaceMatrix(surface: ConnSurface, tB: number): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  // along = −z (bkz. ConnectorService çerçevesi); üçüncü eksen sağ el kuralıyla
  if (surface === 'bFace') m.makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0)).setPosition(0, tB / 2 + 0.12, 0);
  else m.makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)).setPosition(surface === 'bEdge' ? -0.12 : 0.12, 0, 0);
  return m;
}
/** Operasyon sahnede: çizgileri + pocket'ta kapalı çevrelerin yarı saydam dolgusu; line tipinde takım genişliği bant olarak. */
function OpGlyph({ op, tB, selected, faint, onClick }: { op: ConnOp; tB: number; selected: boolean; faint: boolean; onClick: () => void }) {
  const pose = useMemo(() => {
    const m = surfaceMatrix(op.surface, tB);
    return { p: new THREE.Vector3().setFromMatrixPosition(m), q: new THREE.Quaternion().setFromRotationMatrix(m) };
  }, [op.surface, tB]);
  const color = selected ? SEL : '#3f3a35';
  const fills = useMemo(() => (op.type !== 'pocket' ? [] : op.shapes.filter(connShapeClosed).map(s => {
    const pts = connShapePoints(s), sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, p.y)));
    return new THREE.ShapeGeometry(sh);
  })), [op.type, op.shapes]);
  useEffect(() => () => fills.forEach(g => g.dispose()), [fills]);
  return (
    <group position={pose.p} quaternion={pose.q} onClick={e => { e.stopPropagation(); onClick(); }}>
      {fills.map((g, i) => (
        <mesh key={`f${i}`} geometry={g} renderOrder={7}>
          <meshBasicMaterial color={color} transparent opacity={faint ? 0.1 : selected ? 0.32 : 0.2} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      ))}
      {op.shapes.map((s, i) => {
        const pts = connShapePoints(s).map(p => [p.x, p.y, 0] as [number, number, number]);
        if (pts.length < 2) return null;
        return (
          <group key={i}>
            {op.type === 'line' && op.width > 0 && <Line points={pts} color={color} lineWidth={op.width} worldUnits transparent opacity={faint ? 0.1 : 0.22} depthWrite={false} renderOrder={7} />}
            <Line points={pts} color={color} lineWidth={selected ? 2 : 1.4} transparent opacity={faint ? 0.4 : 1} depthTest={false} renderOrder={12} />
          </group>
        );
      })}
    </group>
  );
}
/** Model (aksesuar dosyası): tabanı yüzey noktasında, +Y'si yüzeyden dışarı (flip → içeri), `inset` kadar gömülü, `spin` normal etrafında. */
function ConnPartMesh({ part, tB, color, selected, pickable, onClick }: { part: ConnPart; tB: number; color: string; selected: boolean; pickable: boolean; onClick: () => void }) {
  const gl = useThree(s => s.gl);
  const [, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  const g = accessoryGeometryNow(part.modelId);
  const { p, q } = useMemo(() => {
    const at = connSurfacePoint(part.surface, part.along, part.across, tB), n = new THREE.Vector3(...at.normal);
    const quat = new THREE.Quaternion().setFromUnitVectors(UP, n.clone().multiplyScalar(part.flip ? -1 : 1));
    quat.multiply(new THREE.Quaternion().setFromAxisAngle(UP, (part.spin * Math.PI) / 180));
    return { p: new THREE.Vector3(...at.pos).addScaledVector(n, -part.inset), q: quat };
  }, [part.surface, part.along, part.across, part.inset, part.spin, part.flip, tB]);
  if (!g) return null;
  return (
    <mesh geometry={g.geo} position={p} quaternion={q} castShadow raycast={pickable ? MESH_RAY : NO_RAY}
      onClick={e => { e.stopPropagation(); onClick(); }}
      onPointerOver={e => { e.stopPropagation(); gl.domElement.style.cursor = 'pointer'; }} onPointerOut={() => { gl.domElement.style.cursor = ''; }}>
      <meshStandardMaterial color={color} roughness={0.5} metalness={0.15} emissive={selected ? SEL : '#000000'} emissiveIntensity={selected ? 0.3 : 0} />
    </mesh>
  );
}
/** İmlecin altındaki yüzey noktası: halka + artı + koordinat etiketi; hizaya yakalanınca o eksen çizgisi uzar. */
function SurfaceHover({ surface, at, tB, radius, acrossLabel }: { surface: ConnSurface; at: SurfHover; tB: number; radius: number; acrossLabel: string }) {
  const sp = connSurfacePoint(surface, at.along, at.across, tB);
  const q = useMemo(() => quatToDir(sp.normal), [sp.normal[0], sp.normal[1], sp.normal[2]]);   // eslint-disable-line react-hooks/exhaustive-deps
  const ring = useMemo(() => circlePts(radius), [radius]);
  const arm = (snap: boolean) => (snap ? 60 : radius * 1.7);
  // Yerel eksenler (yukarı = normal): bFace'te yerel x = across, z = along; öteki yüzeylerde yerel z = along, x ⟂ (across)
  return (
    <group position={sp.pos} quaternion={q}>
      <Line points={ring} color={SEL} lineWidth={1.5} depthTest={false} renderOrder={13} />
      <Line points={[[-arm(at.snapAlong), 0, 0], [arm(at.snapAlong), 0, 0]]} color={SEL} lineWidth={0.8} depthTest={false} renderOrder={13} transparent opacity={at.snapAlong ? 0.9 : 0.7} />
      <Line points={[[0, 0, -arm(at.snapAcross)], [0, 0, arm(at.snapAcross)]]} color={SEL} lineWidth={0.8} depthTest={false} renderOrder={13} transparent opacity={at.snapAcross ? 0.9 : 0.7} />
      <Html center zIndexRange={[30, 40]} style={{ pointerEvents: 'none', transform: 'translate(0, -26px)' }}>
        <span style={{ fontFamily: UI_FONT, fontSize: 10, fontWeight: 600, color: '#fff', background: '#292524', borderRadius: 5, padding: '2px 6px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          along {fmt1(at.along)} · {acrossLabel.toLowerCase()} {fmt1(at.across)}
        </span>
      </Html>
    </group>
  );
}
function JointScene({ conn, tA, tB, active, mode, holeRadius, sel, onSel, onAddHole, onPlace, layers }: {
  conn: Connector; tA: number; tB: number; active: ConnSurface; mode: ConnMode; holeRadius: number; sel: string | null; onSel: (id: string | null) => void;
  onAddHole: (along: number, across: number) => void; onPlace: (along: number, across: number) => void; layers: AccessoryLayer[];
}) {
  const [hover, setHover] = useState<SurfHover | null>(null);
  const hoverRef = useRef<SurfHover | null>(null); hoverRef.current = hover;
  useEffect(() => { setHover(null); }, [mode, active]);
  const tool = mode !== 'none', w = CONN_REP.width / 2;
  const refs = useMemo(() => conn.holes.filter(h => h.surface === active).map(h => ({ along: h.along, across: h.across })), [conn.holes, active]);
  const move = (p: Vec3) => { const c = connSurfaceCoords(active, p); setHover(snapOnSurface(active, c.along, c.across, tB, refs)); };
  const click = () => { const h = hoverRef.current; if (!h) return; if (mode === 'hole') onAddHole(h.along, h.across); else if (mode === 'place') onPlace(h.along, h.across); };
  const acrossLabel = CONN_SURFACES.find(s => s.v === active)!.across;
  return (
    <>
      <JointPanel letter="A" sub="passes" min={[-tA, -CONN_REP.aHeight / 2, -w]} max={[0, CONN_REP.aHeight / 2, w]} color={JOINT.a} ghost={active === 'bEdge'}
        labelAt={[-tA / 2, CONN_REP.aHeight / 2 + 12, 0]} />
      <JointPanel letter="B" sub="butts" min={[0, -tB / 2, -w]} max={[CONN_REP.bLen, tB / 2, w]} color={JOINT.b} ghost={active === 'aFace'}
        labelAt={[CONN_REP.bLen + 14, 0, 0]} />
      {/* Birleşim çizgisi + bağlayıcı noktası (0) */}
      <Line points={[[0, 0, -w - 14], [0, 0, w + 14]]} color={SEL} lineWidth={1} dashed dashSize={4} gapSize={3} depthTest={false} renderOrder={9} transparent opacity={0.75} />
      <mesh renderOrder={11} raycast={() => null}><sphereGeometry args={[2.1, 16, 12]} /><meshBasicMaterial color={SEL} depthTest={false} /></mesh>
      <Html position={[0, 0, -w - 20]} center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}>
        <span title="Positive direction along the joint" style={{ fontFamily: UI_FONT, fontSize: 9, fontWeight: 700, color: SEL, whiteSpace: 'nowrap', textShadow: '0 0 2px #fff, 0 0 2px #fff' }}>along +</span>
      </Html>
      {(['bFace', 'bEdge', 'aFace'] as ConnSurface[]).map(s => (
        <SurfacePlane key={s} surface={s} tB={tB} active={s === active} interactive={tool} onMove={move} onLeave={() => setHover(null)} onClick={click} />
      ))}
      {conn.holes.map(h => {
        const sp = connSurfacePoint(h.surface, h.along, h.across, tB);
        const at = { center: sp.pos, dir: [-sp.normal[0], -sp.normal[1], -sp.normal[2]] as Vec3, radius: h.diameter / 2, depth: Math.min(h.depth, connSurfaceDepth(h.surface, tA, tB)) };
        return <HoleGlyph key={h.id} at={at} selected={sel === h.id} onClick={() => { if (!tool) onSel(h.id); }} />;
      })}
      {conn.ops.map(op => <OpGlyph key={op.id} op={op} tB={tB} selected={sel === op.id} faint={false} onClick={() => { if (!tool) onSel(op.id); }} />)}
      {conn.parts.map(p => <ConnPartMesh key={p.id} part={p} tB={tB} color={layers.find(l => l.id === p.layerId)?.color ?? LAYER_DEFAULT_COLOR} selected={sel === p.id} pickable={!tool}
        onClick={() => onSel(p.id)} />)}
      {tool && hover && <SurfaceHover surface={active} at={hover} tB={tB} radius={mode === 'hole' ? holeRadius : 5} acrossLabel={acrossLabel} />}
    </>
  );
}
/** Bağlayıcı sahnesi: sol üstte yüzey seçimi, sağ üstte Hole kipi; sol sürükle döndür · sağ sürükle kaydır · tekerlek yaklaş. */
function JointPreview({ conn, tA, tB, active, onActive, mode, onMode, holeRadius, sel, onSel, onAddHole, onPlace, layers }: {
  conn: Connector; tA: number; tB: number; active: ConnSurface; onActive: (s: ConnSurface) => void; mode: ConnMode; onMode: (m: ConnMode) => void; holeRadius: number;
  sel: string | null; onSel: (id: string | null) => void; onAddHole: (along: number, across: number) => void; onPlace: (along: number, across: number) => void; layers: AccessoryLayer[];
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const onWheel = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  const R = JOINT_R;
  return (
    <div ref={box} onContextMenu={e => e.preventDefault()} className="relative w-full rounded-[9px] overflow-hidden ring-1 ring-[#e3ddd4]"
      style={{ height: PREVIEW_H, background: 'linear-gradient(180deg,#fbfaf7 0%,#f2eee7 100%)', overscrollBehavior: 'contain' }}>
      <Canvas flat dpr={[1, 2]} shadows camera={{ position: [R * 2.6, R * 2.6, R * 3], fov: 26, near: 1, far: 8000 }} gl={{ antialias: true, alpha: true }} style={{ touchAction: 'none' }}
        onPointerMissed={() => { if (mode === 'none') onSel(null); }}>
        <JointCamera surface={active} />
        <hemisphereLight args={['#ffffff', '#efe6d6', 1.9]} />
        <directionalLight position={[R * 1.4, R * 2.4, R * 1.1]} intensity={0.9} castShadow shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-R * 2} shadow-camera-right={R * 2} shadow-camera-top={R * 2} shadow-camera-bottom={-R * 2} shadow-camera-near={0.5} shadow-camera-far={R * 8} shadow-bias={-0.0004} />
        <directionalLight position={[-R * 2, R * 1.1, -R * 1.6]} intensity={0.5} />
        <directionalLight position={[-R * 1.2, R * 0.8, R * 2.2]} intensity={0.35} />
        <JointScene conn={conn} tA={tA} tB={tB} active={active} mode={mode} holeRadius={holeRadius} sel={sel} onSel={onSel} onAddHole={onAddHole} onPlace={onPlace} layers={layers} />
        <OrbitControls makeDefault enablePan screenSpacePanning panSpeed={0.9} enableDamping dampingFactor={0.12} minDistance={R * 1.2} maxDistance={R * 12}
          mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }} />
      </Canvas>
      {/* Sol üst: etkin yüzey (delik / model / operasyon buraya eklenir; kamera ona döner) */}
      <div className="absolute left-2 top-2 flex items-center gap-1" style={{ fontFamily: UI_FONT }}>
        {CONN_SURFACES.map(s => (
          <button key={s.v} type="button" title={`${s.label} — ${s.hint}`} onClick={e => { stop(e); onActive(s.v); }} className={PREVIEW_TOOL(active === s.v)}>{s.short}</button>
        ))}
      </div>
      <div className="absolute right-2 top-2 flex items-center gap-1" style={{ fontFamily: UI_FONT }}>
        <button type="button" title={mode === 'hole' ? 'Hole mode — click the highlighted surface; Esc to leave' : 'Add holes by clicking the highlighted surface'}
          onClick={e => { stop(e); onMode(mode === 'hole' ? 'none' : 'hole'); }} className={PREVIEW_TOOL(mode === 'hole')}>
          <Drill size={12} strokeWidth={2.1} />{mode === 'hole' ? 'Click the surface' : 'Hole'}
        </button>
      </div>
      {mode === 'place' && (
        <div className="absolute left-1/2 -translate-x-1/2 top-10 h-[22px] px-2.5 rounded-full bg-[#292524] text-white text-[10.5px] font-semibold flex items-center" style={{ fontFamily: UI_FONT }}>
          Click the highlighted surface to place the model · Esc
        </div>
      )}
      <div className="absolute left-2.5 bottom-2 flex items-center gap-1.5" style={HUD}>
        <span className="font-semibold text-stone-500">A {fmt1(tA)}</span><span>·</span><span className="font-semibold text-stone-500">B {fmt1(tB)}</span><span>·</span>
        <span>{conn.holes.length} hole{conn.holes.length === 1 ? '' : 's'}</span><span>·</span>
        <span>{conn.ops.length} operation{conn.ops.length === 1 ? '' : 's'}</span><span>·</span><span>{conn.parts.length} model{conn.parts.length === 1 ? '' : 's'}</span>
      </div>
    </div>
  );
}

/* ───────── 2B ÇİZİM ALANI (operasyon) ─────────
   Seçilen yüzeyin düz görünümü: x = birleşim boyunca (along), y = across (yukarı). Araçlar: Select · Line · Polyline · Rectangle · Circle.
   Yakalama: uç · orta · merkez · yüzey köşeleri · delik merkezleri · 0 noktası, yoksa 0,5 mm ızgara; Shift = dik. Değer kutusu: "x,y" mutlak,
   "@dx,dy" göreli, tek sayı = boy / yarıçap (dikdörtgende "en,boy"), "c" = polyline'ı kapat. Tekerlek yaklaştırır, sağ sürükle kaydırır. */
type SkTool = 'select' | 'line' | 'pline' | 'rect' | 'circle';
type P2 = { x: number; y: number };
type SnapMark = 'end' | 'mid' | 'center' | 'origin' | null;
const SK_TOOLS: Array<{ key: SkTool; label: string; Icon: typeof Minus; title: string }> = [
  { key: 'select', label: 'Select', Icon: MousePointer2, title: 'Select a shape (Delete removes it)' },
  { key: 'line', label: 'Line', Icon: Minus, title: 'Line: two points' },
  { key: 'pline', label: 'Poly', Icon: Spline, title: 'Polyline: click points · click the first point or type c to close · Enter / right-click to finish open' },
  { key: 'rect', label: 'Rect', Icon: Square, title: 'Rectangle: two opposite corners (or type width,height after the first corner)' },
  { key: 'circle', label: 'Circle', Icon: CircleIcon, title: 'Circle: centre, then a point on it (or type the radius)' },
];
const dist2 = (a: P2, b: P2) => Math.hypot(a.x - b.x, a.y - b.y);
const half = (v: number) => Math.round(v * 2) / 2;
/** Nesnenin yakalama noktaları. */
function shapeSnapPoints(s: ConnShape): Array<{ p: P2; kind: Exclude<SnapMark, null> }> {
  if (s.t === 'line') return [{ p: s.a, kind: 'end' }, { p: s.b, kind: 'end' }, { p: { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, kind: 'mid' }];
  if (s.t === 'circle') return [{ p: s.c, kind: 'center' }, ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ p: { x: s.c.x + dx * s.r, y: s.c.y + dy * s.r }, kind: 'end' as const }))];
  const out: Array<{ p: P2; kind: Exclude<SnapMark, null> }> = s.v.map(p => ({ p, kind: 'end' as const }));
  const n = s.v.length, segs = s.closed ? n : n - 1;
  for (let i = 0; i < segs; i++) { const a = s.v[i], b = s.v[(i + 1) % n]; out.push({ p: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, kind: 'mid' }); }
  return out;
}
/** Noktanın nesneye uzaklığı (mm) — seçim için. */
function distToShape(s: ConnShape, q: P2): number {
  if (s.t === 'circle') return Math.abs(dist2(s.c, q) - s.r);
  const pts = connShapePoints(s);
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(q.x - (a.x + dx * t), q.y - (a.y + dy * t)));
  }
  return best;
}
function SketchPad({ op, conn, tB, onShapes, onDone }: { op: ConnOp; conn: Connector; tB: number; onShapes: (shapes: ConnShape[]) => void; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const [size, setSize] = useState({ w: 480, h: PREVIEW_H });
  const ext = useMemo(() => connSurfaceExtent(op.surface, tB), [op.surface, tB]);
  const fitView = (s = size) => {
    const k = Math.min((s.w - 70) / (ext.x1 - ext.x0), (s.h - 110) / (ext.y1 - ext.y0));
    return { cx: (ext.x0 + ext.x1) / 2, cy: (ext.y0 + ext.y1) / 2, k: Math.max(0.4, Math.min(14, k)) };
  };
  const [view, setView] = useState(() => fitView());
  const [tool, setTool] = useState<SkTool>('line');
  const [pts, setPts] = useState<P2[]>([]);
  const [cursor, setCursor] = useState<{ p: P2; mark: SnapMark } | null>(null);
  const [selIdx, setSelIdx] = useState<number | null>(null);
  const [typed, setTyped] = useState('');
  const [snapOn, setSnapOn] = useState(true);
  const st = useRef({ view, size, pts, tool, cursor, selIdx, shapes: op.shapes });
  st.current = { view, size, pts, tool, cursor, selIdx, shapes: op.shapes };
  const pan = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  // Boyut ölçülür; yüzey değişince / ilk ölçümde görünüm yüzeye oturur.
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const read = () => { const r = el.getBoundingClientRect(); if (r.width > 10) setSize(s => (Math.abs(s.w - r.width) > 0.5 ? { w: r.width, h: PREVIEW_H } : s)); };
    read();
    const ro = new ResizeObserver(read); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setView(fitView(size)); }, [op.surface, tB, size.w]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPts([]); setSelIdx(null); setTyped(''); }, [op.id, tool]);
  // B yüzünde birleşim ÜSTTE, across aşağı doğru artar (3B görünüşte de birleşim uzakta); öteki yüzeylerde across yukarı.
  const ySign = op.surface === 'bFace' ? 1 : -1;
  const S = (p: P2) => ({ x: size.w / 2 + (p.x - view.cx) * view.k, y: size.h / 2 + ySign * (p.y - view.cy) * view.k });
  const toModel = (sx: number, sy: number, v = st.current.view, s = st.current.size): P2 => ({ x: v.cx + (sx - s.w / 2) / v.k, y: v.cy + ySign * (sy - s.h / 2) / v.k });
  // Yakalama adayları: bu operasyonun ve yüzeydeki öteki operasyonların nesneleri, delik merkezleri, yüzey köşeleri / kenar ortaları, 0.
  const snapPts = useMemo(() => {
    const out: Array<{ p: P2; kind: Exclude<SnapMark, null> }> = [{ p: { x: 0, y: 0 }, kind: 'origin' }];
    for (const o of conn.ops) if (o.surface === op.surface) for (const s of o.shapes) out.push(...shapeSnapPoints(s));
    for (const h of conn.holes) if (h.surface === op.surface) out.push({ p: { x: h.along, y: h.across }, kind: 'center' });
    const { x0, x1, y0, y1 } = ext, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) out.push({ p: { x, y }, kind: 'end' });
    for (const [x, y] of [[mx, y0], [mx, y1], [x0, my], [x1, my]]) out.push({ p: { x, y }, kind: 'mid' });
    return out;
  }, [conn.ops, conn.holes, op.surface, ext]);
  const resolve = (raw: P2, shift: boolean): { p: P2; mark: SnapMark } => {
    const { view: v, pts: cur } = st.current, last = cur[cur.length - 1];
    if (snapOn) {
      let best: { p: P2; kind: Exclude<SnapMark, null> } | null = null, bd = 9 / v.k;
      for (const c of snapPts) { const d = dist2(c.p, raw); if (d < bd) { bd = d; best = c; } }
      if (best) return { p: best.p, mark: best.kind };
    }
    let p = { x: half(raw.x), y: half(raw.y) };
    if (shift && last) p = Math.abs(raw.x - last.x) >= Math.abs(raw.y - last.y) ? { x: p.x, y: last.y } : { x: last.x, y: p.y };
    return { p, mark: null };
  };
  const add = (s: ConnShape) => onShapes([...st.current.shapes, s]);
  const finishPline = (closed: boolean) => {
    const cur = st.current.pts;
    if (cur.length >= (closed ? 3 : 2)) add({ t: 'pline', v: cur, closed: closed || undefined });
    setPts([]);
  };
  /** Bir nokta girildi (tık ya da yazılan değer). */
  const feed = (p: P2) => {
    const { tool: t, pts: cur } = st.current;
    if (t === 'select') return;
    if (!cur.length) { setPts([p]); return; }
    const a = cur[0];
    if (t === 'line') { if (dist2(a, p) > 1e-6) add({ t: 'line', a, b: p }); setPts([]); }
    else if (t === 'rect') { if (Math.abs(p.x - a.x) > 1e-6 && Math.abs(p.y - a.y) > 1e-6) add({ t: 'pline', closed: true, v: [a, { x: p.x, y: a.y }, p, { x: a.x, y: p.y }] }); setPts([]); }
    else if (t === 'circle') { const r = dist2(a, p); if (r > 1e-6) add({ t: 'circle', c: a, r: round1(r) }); setPts([]); }
    else if (cur.length >= 2 && dist2(a, p) < 1e-6) finishPline(true);
    else if (dist2(cur[cur.length - 1], p) > 1e-6) setPts([...cur, p]);
  };
  /** Değer kutusu: "x,y" · "@dx,dy" · tek sayı (boy / yarıçap) · "c". */
  const applyTyped = () => {
    const text = typed.trim().toLowerCase(); setTyped('');
    const { tool: t, pts: cur, cursor: c } = st.current, last = cur[cur.length - 1];
    if (!text) { if (t === 'pline' && cur.length) finishPline(false); return; }
    if (text === 'c') { if (t === 'pline') finishPline(true); return; }
    const rel = text.startsWith('@'), nums = text.replace('@', '').split(/[,;\s]+/).filter(Boolean).map(v => parseFloat(v.replace(',', '.')));
    if (nums.some(v => !Number.isFinite(v))) return;
    if (nums.length >= 2) {
      const relative = rel || (t === 'rect' && !!last);
      feed(relative && last ? { x: last.x + nums[0], y: last.y + nums[1] } : { x: nums[0], y: nums[1] });
    } else if (nums.length === 1 && last) {
      if (t === 'circle') { feed({ x: last.x + nums[0], y: last.y }); return; }
      const d = c ? { x: c.p.x - last.x, y: c.p.y - last.y } : { x: 1, y: 0 }, l = Math.hypot(d.x, d.y) || 1;
      feed({ x: round1(last.x + (d.x / l) * nums[0]), y: round1(last.y + (d.y / l) * nums[0]) });
    }
  };
  const typedRef = useRef(applyTyped); typedRef.current = applyTyped;
  const ySignRef = useRef(ySign); ySignRef.current = ySign;
  const local = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const onMove = (e: React.PointerEvent) => {
    const l = local(e);
    if (pan.current) {
      const dx = l.x - pan.current.x, dy = l.y - pan.current.y;
      if (Math.hypot(dx, dy) > 3) pan.current.moved = true;
      setView(v => ({ ...v, cx: pan.current!.cx - dx / v.k, cy: pan.current!.cy - ySign * dy / v.k }));
      return;
    }
    setCursor(resolve(toModel(l.x, l.y), e.shiftKey));
  };
  const onDown = (e: React.PointerEvent) => {
    const l = local(e);
    if (e.button === 2 || e.button === 1) { pan.current = { x: l.x, y: l.y, cx: view.cx, cy: view.cy, moved: false }; (e.currentTarget as Element).setPointerCapture(e.pointerId); return; }
    if (e.button !== 0) return;
    const hit = resolve(toModel(l.x, l.y), e.shiftKey);
    if (tool === 'select') {
      const raw = toModel(l.x, l.y);
      let best: number | null = null, bd = 7 / view.k;
      op.shapes.forEach((s, i) => { const d = distToShape(s, raw); if (d < bd) { bd = d; best = i; } });
      setSelIdx(best);
    } else feed(hit.p);
  };
  const onUp = (e: React.PointerEvent) => {
    const p = pan.current; if (!p) return;
    pan.current = null;
    // Sürüklemeden sağ tık: polyline'ı bitirir / başlanmış nesneyi iptal eder
    if (!p.moved && e.button === 2) { if (tool === 'pline' && pts.length >= 2) finishPline(false); else setPts([]); }
  };
  // Tekerlek: imlecin altındaki nokta sabit kalarak yaklaş (kenar çubuğu kaymaz)
  useEffect(() => {
    const el = box.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, { view: v, size: s } = st.current;
      const k = Math.max(0.3, Math.min(60, v.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15))), m = toModel(sx, sy, v, s);
      setView({ k, cx: m.x - (sx - s.w / 2) / k, cy: m.y - ySignRef.current * (sy - s.h / 2) / k });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const removeSel = () => { const i = st.current.selIdx; if (i == null) return; onShapes(st.current.shapes.filter((_, k) => k !== i)); setSelIdx(null); };
  const escape = () => { if (st.current.pts.length) setPts([]); else if (st.current.tool !== 'select') setTool('select'); else onDone(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null, inOwn = el === input.current, tag = (el?.tagName ?? '').toLowerCase();
      if (!inOwn && (tag === 'input' || tag === 'select' || tag === 'textarea')) return;
      if (e.key === 'Escape') { e.preventDefault(); escape(); }
      else if ((e.key === 'Delete' || (e.key === 'Backspace' && !(inOwn && input.current!.value))) && st.current.selIdx != null) { e.preventDefault(); removeSel(); }
      // Odak kutuda değilken: değer karakteri kutuya gider, Enter kutudaki değeri uygular (ya da polyline'ı bitirir)
      else if (!inOwn && !e.ctrlKey && !e.metaKey && /^[0-9@.,\-c]$/i.test(e.key)) input.current?.focus({ preventScroll: true });
      else if (!inOwn && e.key === 'Enter') { e.preventDefault(); typedRef.current(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // ── çizim ──
  const path = (s: ConnShape) => { const p = connShapePoints(s).map(S); return p.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(' ') + (connShapeClosed(s) ? ' Z' : ''); };
  const ca = S({ x: ext.x0, y: ext.y0 }), cb = S({ x: ext.x1, y: ext.y1 }), o = S({ x: 0, y: 0 });
  const r0 = { x: Math.min(ca.x, cb.x), y: Math.min(ca.y, cb.y) }, r1 = { x: Math.max(ca.x, cb.x), y: Math.max(ca.y, cb.y) };   // ekranda sol-üst / sağ-alt
  const grid = useMemo(() => {
    const step = view.k * 10 >= 9 ? 10 : 50, xs: number[] = [], ys: number[] = [];
    for (let x = Math.ceil(ext.x0 / step) * step; x <= ext.x1 + 1e-6; x += step) xs.push(x);
    for (let y = Math.ceil(ext.y0 / step) * step; y <= ext.y1 + 1e-6; y += step) ys.push(y);
    return { xs, ys };
  }, [view.k, ext]);
  const last = pts[pts.length - 1], cur = cursor?.p;
  const rubber = (() => {
    if (!last || !cur) return null;
    const a = S(pts[0]), b = S(cur), common = { fill: 'none', stroke: SEL, strokeWidth: 1.3, strokeDasharray: '5 3' } as const;
    if (tool === 'rect') return <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(b.x - a.x)} height={Math.abs(b.y - a.y)} {...common} />;
    if (tool === 'circle') return <circle cx={a.x} cy={a.y} r={dist2(pts[0], cur) * view.k} {...common} />;
    const l = S(last);
    return <><polyline points={[...pts.map(S), b].map(q => `${q.x},${q.y}`).join(' ')} {...common} strokeDasharray={undefined} opacity={tool === 'pline' ? 1 : 0} /><line x1={l.x} y1={l.y} x2={b.x} y2={b.y} {...common} /></>;
  })();
  const readout = !last || !cur ? null : tool === 'rect' ? `${fmt1(Math.abs(cur.x - pts[0].x))} × ${fmt1(Math.abs(cur.y - pts[0].y))}`
    : tool === 'circle' ? `R ${fmt1(dist2(pts[0], cur))}` : `${fmt1(dist2(last, cur))} mm`;
  const placeholder = tool === 'select' ? 'select a shape' : !last ? 'x,y' : tool === 'rect' ? 'width,height' : tool === 'circle' ? 'radius' : tool === 'pline' ? 'length · @dx,dy · c' : 'length · @dx,dy';
  const sc = cur ? S(cur) : null;
  const strip = op.surface === 'aFace' ? { a: S({ x: ext.x0, y: tB / 2 }), b: S({ x: ext.x1, y: -tB / 2 }) } : null;   // aFace'te y yukarı: a sol-üst
  const surfaceName = CONN_SURFACES.find(s => s.v === op.surface)!;
  return (
    <div ref={box} onContextMenu={e => e.preventDefault()} className="relative w-full rounded-[9px] overflow-hidden ring-1 ring-[#e3ddd4] select-none"
      style={{ height: PREVIEW_H, background: '#faf8f5', overscrollBehavior: 'contain', cursor: tool === 'select' ? 'default' : 'crosshair', touchAction: 'none' }}
      onPointerMove={onMove} onPointerDown={onDown} onPointerUp={onUp} onPointerLeave={() => setCursor(null)}
      onClick={() => input.current?.focus({ preventScroll: true })}>
      <svg width={size.w} height={size.h} className="absolute inset-0 block" style={{ fontFamily: UI_FONT }}>
        <defs>
          <clipPath id={`sk-clip-${op.id}`}><rect x={r0.x} y={r0.y} width={r1.x - r0.x} height={r1.y - r0.y} /></clipPath>
          <pattern id={`sk-hatch-${op.id}`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1={0} y1={0} x2={0} y2={6} stroke="#d9cfbf" strokeWidth={1.2} /></pattern>
        </defs>
        <rect x={r0.x} y={r0.y} width={r1.x - r0.x} height={r1.y - r0.y} fill="#f0ebe3" stroke={PT.stroke} strokeWidth={1} />
        <g clipPath={`url(#sk-clip-${op.id})`}>
          {grid.xs.map(x => <line key={`x${x}`} x1={S({ x, y: 0 }).x} x2={S({ x, y: 0 }).x} y1={r0.y} y2={r1.y} stroke={x % 50 === 0 ? '#ddd5c9' : '#e8e2d8'} strokeWidth={0.7} />)}
          {grid.ys.map(y => <line key={`y${y}`} y1={S({ x: 0, y }).y} y2={S({ x: 0, y }).y} x1={r0.x} x2={r1.x} stroke={y % 50 === 0 ? '#ddd5c9' : '#e8e2d8'} strokeWidth={0.7} />)}
          {strip && <rect x={strip.a.x} y={strip.a.y} width={strip.b.x - strip.a.x} height={strip.b.y - strip.a.y} fill={`url(#sk-hatch-${op.id})`} stroke="#c9bda9" strokeWidth={0.8} strokeDasharray="4 3" />}
        </g>
        {/* Birleşim: B yüzünde alt kenar (A paneli oradadır); öteki yüzeylerde B kalınlığının ortası */}
        {op.surface === 'bFace'
          ? <><line x1={r0.x} x2={r1.x} y1={o.y} y2={o.y} stroke="#292524" strokeWidth={2.4} />
            <text x={r1.x} y={r0.y - 7} textAnchor="end" fontSize={8} fontWeight={700} fill={PT.ink} style={{ letterSpacing: '0.08em' }}>JOINT · PANEL A</text></>
          : <line x1={r0.x} x2={r1.x} y1={o.y} y2={o.y} stroke={PT.ghost} strokeWidth={0.8} strokeDasharray="6 3 1 3" />}
        {strip && <text x={strip.a.x + 4} y={strip.a.y - 4} fontSize={8} fontWeight={700} fill="#a8997f" style={{ letterSpacing: '0.08em' }}>PANEL B LANDS HERE</text>}
        <line x1={o.x} x2={o.x} y1={r0.y} y2={r1.y} stroke={PT.ghost} strokeWidth={0.8} strokeDasharray="6 3 1 3" />
        {/* Öteki operasyonlar + delikler (soluk) */}
        {conn.ops.filter(x => x.id !== op.id && x.surface === op.surface).map(x => x.shapes.map((s, i) => <path key={`${x.id}-${i}`} d={path(s)} fill="none" stroke="#b8b0a4" strokeWidth={1} />))}
        {conn.holes.filter(h => h.surface === op.surface).map(h => { const c = S({ x: h.along, y: h.across }); return <circle key={h.id} cx={c.x} cy={c.y} r={Math.max(2, (h.diameter / 2) * view.k)} fill="#fff" stroke="#b8b0a4" strokeWidth={1} strokeDasharray="3 2" />; })}
        {/* Bu operasyon */}
        {op.shapes.map((s, i) => {
          const on = selIdx === i, closed = connShapeClosed(s);
          return <g key={i}>
            {op.type === 'line' && op.width > 0 && <path d={path(s)} fill="none" stroke={on ? SEL : '#3f3a35'} strokeOpacity={0.16} strokeWidth={Math.max(1.5, op.width * view.k)} strokeLinecap="round" strokeLinejoin="round" />}
            <path d={path(s)} fill={op.type === 'pocket' && closed ? (on ? 'rgba(234,88,12,0.18)' : 'rgba(41,37,36,0.12)') : 'none'} stroke={on ? SEL : '#292524'} strokeWidth={on ? 2 : 1.5}
              strokeDasharray={op.type === 'pocket' && !closed ? '5 3' : undefined} strokeLinejoin="round" />
          </g>;
        })}
        {rubber}
        {pts.map((p, i) => { const q = S(p); return <rect key={i} x={q.x - 2.5} y={q.y - 2.5} width={5} height={5} fill="#fff" stroke={SEL} strokeWidth={1.2} />; })}
        {/* 0 noktası */}
        <circle cx={o.x} cy={o.y} r={3} fill={SEL} /><text x={o.x + 6} y={o.y - 5} fontSize={8.5} fontWeight={700} fill={SEL}>0</text>
        <text x={r1.x} y={r1.y + 13} textAnchor="end" fontSize={8} fontWeight={600} fill={PT.mute} style={{ letterSpacing: '0.08em' }}>ALONG THE JOINT →</text>
        <text x={r0.x} y={r1.y + 13} fontSize={8} fontWeight={600} fill={PT.mute} style={{ letterSpacing: '0.08em' }}>{ySign > 0 ? '↓' : '↑'} {surfaceName.across.toUpperCase()}</text>
        {sc && tool !== 'select' && <g pointerEvents="none">
          <line x1={sc.x - 9} x2={sc.x + 9} y1={sc.y} y2={sc.y} stroke={SEL} strokeWidth={1} /><line x1={sc.x} x2={sc.x} y1={sc.y - 9} y2={sc.y + 9} stroke={SEL} strokeWidth={1} />
          {cursor?.mark === 'end' && <rect x={sc.x - 4.5} y={sc.y - 4.5} width={9} height={9} fill="none" stroke={SEL} strokeWidth={1.6} />}
          {cursor?.mark === 'mid' && <path d={`M${sc.x} ${sc.y - 5.5} L${sc.x + 5.5} ${sc.y + 4.5} L${sc.x - 5.5} ${sc.y + 4.5} Z`} fill="none" stroke={SEL} strokeWidth={1.6} />}
          {(cursor?.mark === 'center' || cursor?.mark === 'origin') && <circle cx={sc.x} cy={sc.y} r={5} fill="none" stroke={SEL} strokeWidth={1.6} />}
          {readout && <g><rect x={sc.x + 12} y={sc.y + 10} width={readout.length * 5.8 + 12} height={17} rx={5} fill="#292524" />
            <text x={sc.x + 18} y={sc.y + 22} fontSize={10} fontWeight={600} fill="#fff" style={{ fontVariantNumeric: 'tabular-nums' }}>{readout}</text></g>}
        </g>}
      </svg>
      <div className="absolute left-2 top-2 flex items-center gap-1" style={{ fontFamily: UI_FONT }} onPointerDown={stop} onPointerUp={stop}>
        {SK_TOOLS.map(t => (
          <button key={t.key} type="button" title={t.title} onClick={e => { stop(e); setTool(t.key); }} className={PREVIEW_TOOL(tool === t.key)}><t.Icon size={12} strokeWidth={2.1} />{t.label}</button>
        ))}
      </div>
      <div className="absolute right-2 top-2 flex items-center gap-1" style={{ fontFamily: UI_FONT }} onPointerDown={stop} onPointerUp={stop}>
        <button type="button" title={snapOn ? 'Snap on: ends · middles · centres · corners · hole centres · 0 (off = 0.5 mm grid only)' : 'Snap off — 0.5 mm grid only'}
          onClick={e => { stop(e); setSnapOn(v => !v); }} className={PREVIEW_TOOL(snapOn)}><Magnet size={12} strokeWidth={2.1} />Snap</button>
        <button type="button" title="Fit the surface in the view" onClick={e => { stop(e); setView(fitView()); }} className={PREVIEW_TOOL(false)}><Maximize2 size={12} strokeWidth={2.1} /></button>
        <button type="button" title="Finish drawing and go back to the 3D view" onClick={e => { stop(e); onDone(); }}
          className="h-[24px] px-2.5 flex items-center gap-1.5 rounded-[6px] text-[10.5px] font-semibold bg-orange-600 text-white hover:bg-orange-700 transition-colors"><Check size={12} strokeWidth={2.4} />Done</button>
      </div>
      <div className="absolute left-2 bottom-2 flex items-center gap-1.5" style={{ fontFamily: UI_FONT }} onPointerDown={stop} onPointerUp={stop}>
        <div className="yago-cell h-[24px] w-[150px] px-2 flex items-center">
          <input ref={input} type="text" value={typed} placeholder={placeholder} spellCheck={false} onChange={e => setTyped(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyTyped(); } }}
            className="yago-field yago-field-text" style={{ ...TEXT_INPUT, fontSize: 11.5 }} title="Type a value and press Enter: x,y (absolute) · @dx,dy (relative) · a single number = length / radius · c = close the polyline" />
        </div>
        <span style={HUD}>{cur ? `X ${fmt1(cur.x)} · Y ${fmt1(cur.y)}` : 'X — · Y —'}</span>
      </div>
      <div className="absolute right-2.5 bottom-2 flex items-center gap-1.5" style={HUD}>
        <span className="font-semibold text-stone-500">{op.type === 'pocket' ? 'Pocket' : 'Line'}</span><span>·</span><span>{surfaceName.short}</span><span>·</span><span>{connOpSummary(op)}</span>
        {selIdx != null && <button type="button" onPointerDown={stop} onClick={e => { stop(e); removeSel(); }} title="Delete the selected shape (Delete)"
          className="pointer-events-auto ml-1 h-[20px] px-1.5 rounded-[5px] bg-white ring-1 ring-[#e3ddd4] text-[10px] font-semibold text-red-600 hover:bg-red-50 flex items-center gap-1"><Trash2 size={10} strokeWidth={2} />Delete</button>}
      </div>
    </div>
  );
}

/* ───────── Satırlar ───────── */
const SURF_OPTS = CONN_SURFACES.map(s => ({ v: s.v, label: s.short }));
const OP_TYPE_OPTS: Array<{ v: ConnOpType; label: string }> = [{ v: 'pocket', label: 'Pocket' }, { v: 'line', label: 'Line' }];
const ROW_SHELL = (selected: boolean) => `relative h-[30px] pl-2 pr-1 flex items-center gap-[5px] rounded-[8px] ring-1 cursor-pointer transition-colors duration-150
  ${selected ? 'bg-[#fbf9f6] ring-[#d4cdc3]' : 'bg-white ring-[#e6e1d9] hover:ring-[#cfc7bc]'}`;
const RowIndex = ({ n, selected }: { n: number; selected: boolean }) => <span className={`shrink-0 w-[14px] text-[11px] font-semibold tabular-nums ${selected ? 'text-stone-700' : 'text-stone-400'}`}>{n}</span>;
const RowTrash = ({ title, onClick }: { title: string; onClick: () => void }) => (
  <button type="button" title={title} onClick={e => { stop(e); onClick(); }}
    className="shrink-0 w-[22px] h-[22px] rounded-md flex items-center justify-center text-stone-400 hover:bg-red-50 hover:text-red-500 transition-colors"><Trash2 size={12} strokeWidth={2} /></button>
);
const ALONG_TIP = 'Along the joint line, from the connector point (mm)';
const acrossTip = (s: ConnSurface) => (s === 'bFace' ? 'Distance from the joint into panel B (mm)' : "Offset from the centre of panel B's thickness (mm)");
/** Delik: # · yüzey · along · across · Ø · derinlik · sil. Derinlik malzemeyi aşıyorsa "thru". */
function ConnHoleRow({ hole, index, selected, limit, onSelect, onChange, onRemove }: {
  hole: ConnHole; index: number; selected: boolean; limit: number; onSelect: () => void; onChange: (patch: Partial<ConnHole>) => void; onRemove: () => void;
}) {
  const num = (v: number, on: (v: number) => void, min = -100000, w = 48) => <QbNum value={v} min={min} w={w} onCommit={on} />;
  return (
    <div onClick={e => { stop(e); onSelect(); }} className={ROW_SHELL(selected)}>
      {selected && <span className={ROW_SEL_BAR} />}
      <RowIndex n={index + 1} selected={selected} />
      <span onClick={stop} title="Surface the hole is drilled from"><QbSelect value={hole.surface} options={SURF_OPTS} w={54} onChange={v => onChange({ surface: v })} /></span>
      <Mini label="Along" title={ALONG_TIP}>{num(hole.along, v => onChange({ along: v }))}</Mini>
      <Mini label={hole.surface === 'bFace' ? 'Joint' : 'Centre'} title={acrossTip(hole.surface)}>{num(hole.across, v => onChange({ across: v }))}</Mini>
      <span className="w-px h-3.5 bg-[#e6e0d6] shrink-0" />
      <Mini label="Ø" title="Diameter (mm)">{num(hole.diameter, v => onChange({ diameter: Math.max(0.2, v) }), 0.2, 36)}</Mini>
      <Mini label="D" title={`Depth from the surface (mm) — the material is ${fmt1(limit)} mm here`}>{num(hole.depth, v => onChange({ depth: Math.max(0.1, v) }), 0.1, 42)}</Mini>
      {hole.depth >= limit - 1e-6 && <span className="shrink-0 text-[9.5px] font-bold tracking-[0.05em] text-orange-600" title="Goes through the panel">THRU</span>}
      <span className="flex-1 min-w-0" />
      <RowTrash title="Remove this hole" onClick={onRemove} />
    </div>
  );
}
/** Operasyon: # · tip · yüzey · derinlik · (line) takım Ø · özet · çiz · sil. */
function ConnOpRow({ op, index, selected, drawing, onSelect, onChange, onDraw, onRemove }: {
  op: ConnOp; index: number; selected: boolean; drawing: boolean; onSelect: () => void; onChange: (patch: Partial<ConnOp>) => void; onDraw: () => void; onRemove: () => void;
}) {
  return (
    <div onClick={e => { stop(e); onSelect(); }} className={ROW_SHELL(selected || drawing)}>
      {(selected || drawing) && <span className={ROW_SEL_BAR} />}
      <RowIndex n={index + 1} selected={selected || drawing} />
      <span onClick={stop} title="Pocket = the inside of closed shapes is cleared to the depth · Line = the tool follows the drawn lines at the depth">
        <QbSelect value={op.type} options={OP_TYPE_OPTS} w={52} onChange={v => onChange({ type: v })} /></span>
      <span onClick={stop} title="Surface the operation is machined on"><QbSelect value={op.surface} options={SURF_OPTS} w={54} onChange={v => onChange({ surface: v })} /></span>
      <Mini label="Depth" title="Machining depth from the surface (mm)"><QbNum value={op.depth} min={0.1} w={36} onCommit={v => onChange({ depth: v })} /></Mini>
      {op.type === 'line' && <Mini label="Tool Ø" title="Cutter diameter — the width of the groove along the line (mm)"><QbNum value={op.width} min={0} w={32} onCommit={v => onChange({ width: v })} /></Mini>}
      <span className="flex-1 min-w-0 truncate text-[10.5px] text-stone-400 text-right">{connOpSummary(op)}</span>
      <button type="button" title={drawing ? 'Drawing — click to go back to the 3D view' : 'Draw / edit the shapes of this operation'} onClick={e => { stop(e); onDraw(); }}
        className={`shrink-0 h-[22px] px-1.5 rounded-md flex items-center gap-1 text-[10.5px] font-semibold transition-colors ${drawing ? 'bg-orange-600 text-white' : 'text-stone-500 hover:bg-[#ece7e0] hover:text-stone-900'}`}>
        <PenLine size={11} strokeWidth={2} />{drawing ? 'Drawing' : 'Draw'}</button>
      <RowTrash title="Remove this operation" onClick={onRemove} />
    </div>
  );
}
/** Model: başlık (katman rengi · ad · yüzey · yerleştir · sil) + iki sıra değer (along · across · gömme / dönüş · çevir · katman). */
function ConnPartRow({ part, selected, placing, layers, onSelect, onChange, onPlace, onRemove }: {
  part: ConnPart; selected: boolean; placing: boolean; layers: AccessoryLayer[]; onSelect: () => void; onChange: (patch: Partial<ConnPart>) => void; onPlace: () => void; onRemove: () => void;
}) {
  const { accessoryModels } = useStoreFields('accessoryModels');
  const m = accessoryModels.find(x => x.id === part.modelId), layer = layers.find(l => l.id === part.layerId);
  const num = (v: number, on: (v: number) => void, min = -100000) => <QbNum value={v} min={min} w={46} onCommit={on} />;
  return (
    <div className={rowCardClass(selected, false, false)} onClick={e => { stop(e); onSelect(); }}>
      <div className={`relative h-[32px] pl-2.5 pr-1 flex items-center gap-2 cursor-pointer ${selected ? ROW_SEL_HEAD : ''}`}>
        {selected && <span className={ROW_SEL_BAR} />}
        <Swatch color={layer?.color ?? LAYER_DEFAULT_COLOR} size={8} />
        <span className="flex-1 min-w-0 truncate text-[11.5px] font-medium text-stone-700" title={m ? (m.source ? `${m.source} → STL` : m.fileName) : 'Model missing'}>{m?.name ?? 'Missing model'}</span>
        {m && <span className={`shrink-0 ${MUTED}`}>{fmt1(m.size[0])} × {fmt1(m.size[1])} × {fmt1(m.size[2])}</span>}
        <span onClick={stop} title="Surface the model sits on"><QbSelect value={part.surface} options={SURF_OPTS} w={54} onChange={v => onChange({ surface: v })} /></span>
        <button type="button" title={placing ? 'Click the highlighted surface in the preview · Esc' : 'Place by clicking the surface in the preview'} onClick={e => { stop(e); onPlace(); }}
          className={`shrink-0 h-[22px] px-1.5 rounded-md flex items-center gap-1 text-[10.5px] font-semibold transition-colors ${placing ? 'bg-orange-600 text-white' : 'text-stone-500 hover:bg-[#ece7e0] hover:text-stone-900'}`}>
          <Crosshair size={11} strokeWidth={2} />Place</button>
        <RowTrash title="Remove this model" onClick={onRemove} />
      </div>
      {selected && (
        <div className={CARD_BODY} style={CARD_BODY_STYLE} onClick={stop}>
          <div className="grid grid-cols-12 gap-x-1" style={QB_CELL_ROW}>
            <EditCell className="col-span-4" label="Along" title={ALONG_TIP}>{num(part.along, v => onChange({ along: v }))}</EditCell>
            <EditCell className="col-span-4" label={part.surface === 'bFace' ? 'From joint' : 'From centre'} title={acrossTip(part.surface)}>{num(part.across, v => onChange({ across: v }))}</EditCell>
            <EditCell className="col-span-4" label="Sink" title="How far the model's base sits below the surface (mm) — e.g. the hole depth for a cam that sits in its hole">{num(part.inset, v => onChange({ inset: v }))}</EditCell>
            <EditCell className="col-span-3" label="Spin °" title="Rotation about the surface normal (degrees)">{num(part.spin, v => onChange({ spin: v }))}</EditCell>
            <EditCell className="col-span-3" label="Flip" title="Off: the model's up axis points out of the surface · On: into the material"><QbSwitch on={!!part.flip} onToggle={() => onChange({ flip: !part.flip })} /></EditCell>
            <EditCell className="col-span-6" label="Layer" title="Layer of this model — colour in the preview (Accessories › Layers)"><LayerSelect value={part.layerId} layers={layers} onChange={id => onChange({ layerId: id })} /></EditCell>
          </div>
        </div>
      )}
    </div>
  );
}
const ListHead = ({ label, count, hint, children }: { label: string; count: number; hint?: string; children?: React.ReactNode }) => (
  <div className="flex items-center gap-1.5 px-0.5 pt-1">
    <span style={SECTION_LABEL}>{label}</span>
    {count > 0 && <span className="text-[10px] font-semibold tabular-nums text-stone-400">{count}</span>}
    <span className="min-w-0 truncate text-[10px] text-stone-400">{hint}</span>
    <div className="flex-1" />
    {children}
  </div>
);

/** Bağlayıcı düzenleyici: üst blok (ad + sahne / çizim alanı) yapışık; altında örnek kalınlıklar, delikler, operasyonlar, modeller. */
function ConnectorEditor({ draft, setDraft, onSave, onCancel, layers }: {
  draft: Connector; setDraft: (c: Connector) => void; onSave: () => void; onCancel: () => void; layers: AccessoryLayer[];
}) {
  const { tA, tB } = connThickness(draft);
  const [active, setActive] = useState<ConnSurface>('bFace');
  const [mode, setMode] = useState<ConnMode>('none');
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [drawId, setDrawId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const ref = useRef({ draft, sel, drawId, active }); ref.current = { draft, sel, drawId, active };
  const patch = (p: Partial<Connector>) => setDraft({ ...ref.current.draft, ...p });
  const drawOp = draft.ops.find(o => o.id === drawId) ?? null;
  const removeSelected = () => {
    const { draft: d, sel: id } = ref.current; if (!id) return;
    setDraft({ ...d, holes: d.holes.filter(h => h.id !== id), ops: d.ops.filter(o => o.id !== id), parts: d.parts.filter(p => p.id !== id) });
    setSel(null);
  };
  // Esc araç kipinden çıkar; Delete (giriş alanı dışında, çizim alanı kapalıyken) seçili deliği / operasyonu / modeli siler
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (ref.current.drawId) return;   // çizim alanı kendi tuşlarını yönetir
      const tag = (document.activeElement?.tagName ?? '').toLowerCase();
      if (e.key === 'Escape') { setMode('none'); setPlaceId(null); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && ref.current.sel && tag !== 'input' && tag !== 'select' && tag !== 'textarea') { e.preventDefault(); removeSelected(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEscapeOwner('connector-tool', mode !== 'none' || !!drawId);
  const lastHole = draft.holes[draft.holes.length - 1];
  const holeDefaults = { diameter: lastHole?.diameter ?? 8, depth: lastHole?.depth ?? 12 };
  const addHole = (along: number, across: number) => {
    const h = newConnHole({ ...holeDefaults, depth: Math.min(holeDefaults.depth, connSurfaceDepth(active, tA, tB)), surface: active, along, across });
    patch({ holes: [...ref.current.draft.holes, h] }); setSel(h.id);
  };
  const changeHole = (id: string, p: Partial<ConnHole>) => patch({ holes: ref.current.draft.holes.map(h => (h.id === id ? { ...h, ...p } : h)) });
  const changeOp = (id: string, p: Partial<ConnOp>) => patch({ ops: ref.current.draft.ops.map(o => (o.id === id ? { ...o, ...p } : o)) });
  const changePart = (id: string, p: Partial<ConnPart>) => patch({ parts: ref.current.draft.parts.map(x => (x.id === id ? { ...x, ...p } : x)) });
  const addOp = (type: ConnOpType) => {
    const op = newConnOp(active, type, { depth: Math.min(5, connSurfaceDepth(active, tA, tB)) });
    patch({ ops: [...ref.current.draft.ops, op] }); setSel(op.id); setMode('none'); setPlaceId(null); setDrawId(op.id);
  };
  const placePart = (along: number, across: number) => {
    if (!placeId) return;
    changePart(placeId, { surface: active, along, across }); setSel(placeId); setMode('none'); setPlaceId(null);
  };
  const startPlace = (id: string) => {
    if (placeId === id && mode === 'place') { setMode('none'); setPlaceId(null); return; }
    const p = draft.parts.find(x => x.id === id); if (p) setActive(p.surface);
    setDrawId(null); setSel(id); setPlaceId(id); setMode('place');
  };
  const onFile = async (files: FileList | null) => {
    const f = files?.[0]; if (!f) return;
    setBusy(true); setError(null); setInfo(null);
    try {
      const m = await importAccessoryFile(f);
      setInfo(m.note ?? null);
      const part = newConnPart(m.id, { surface: ref.current.active });
      patch({ parts: [...ref.current.draft.parts, part] });
      setDrawId(null); setSel(part.id); setPlaceId(part.id); setMode('place');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  /** Satır seçimi: etkin yüzey o öğenin yüzeyine döner (sahne ona bakar). */
  const select = (id: string, surface: ConnSurface) => { setSel(s => (s === id ? null : id)); setActive(surface); };
  const empty = !draft.holes.length && !draft.ops.length && !draft.parts.length;
  return (
    <>
      <div className="sticky top-0 z-30 -mx-1.5 -mt-1.5 px-1.5 pt-1.5 pb-1.5 flex flex-col gap-1.5" onClick={stop}
        style={{ background: '#f8f6f2', boxShadow: '0 6px 10px -8px rgba(40,30,20,0.18)' }}>
        <div className="flex items-center gap-1.5">
          <div className="yago-cell flex-1 min-w-0 h-[28px] px-2 flex items-center">
            <input type="text" value={draft.name} placeholder="Connector" spellCheck={false} onChange={e => patch({ name: e.target.value })}
              onKeyDown={e => { if (e.key === 'Enter') onSave(); }} className="yago-field yago-field-text" style={TEXT_INPUT} />
          </div>
          <ApplyBtn enabled={!busy} onClick={onSave} title="Save" />
          <ExitBtn onClick={onCancel} />
        </div>
        {drawOp
          ? <SketchPad op={drawOp} conn={draft} tB={tB} onShapes={shapes => changeOp(drawOp.id, { shapes })} onDone={() => setDrawId(null)} />
          : <JointPreview conn={draft} tA={tA} tB={tB} active={active} onActive={s => { setActive(s); }} mode={mode} onMode={m => { setMode(m); setPlaceId(null); }}
            holeRadius={holeDefaults.diameter / 2} sel={sel} onSel={setSel} onAddHole={addHole} onPlace={placePart} layers={layers} />}
      </div>
      <QbSection title="Connector" sub={draft.name || undefined}>
        <div className="flex flex-col gap-1.5" onClick={stop}>
          <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
            <EditCell label="Panel A thickness" title="Sample thickness of the passing panel — preview only; real panels use their own thickness"><QbNum value={tA} min={3} w={44} onCommit={v => patch({ tA: v })} /><Unit /></EditCell>
            <EditCell label="Panel B thickness" title="Sample thickness of the butting panel — preview only; real panels use their own thickness"><QbNum value={tB} min={3} w={44} onCommit={v => patch({ tB: v })} /><Unit /></EditCell>
          </div>
          {empty && <div className="yago-hint px-1">Panel B butts with its end against the face of panel A. Pick a surface on the preview (B face · B edge · A face), then add holes, drawn operations or a model to it.</div>}
          <div className="flex flex-col gap-1">
            <ListHead label="Holes" count={draft.holes.length} hint={mode === 'hole' ? 'click the highlighted surface · Esc' : draft.holes.length ? 'Delete removes the selected' : ''}>
              <CardAction compact icon={Drill} label={mode === 'hole' ? 'Done' : 'Add hole'} active={mode === 'hole'} tone="amber"
                title={mode === 'hole' ? 'Leave hole mode' : 'Add a hole: click the highlighted surface in the preview'} onClick={() => { setDrawId(null); setPlaceId(null); setMode(mode === 'hole' ? 'none' : 'hole'); }} />
            </ListHead>
            {draft.holes.map((h, i) => (
              <ConnHoleRow key={h.id} hole={h} index={i} selected={sel === h.id} limit={connSurfaceDepth(h.surface, tA, tB)} onSelect={() => select(h.id, h.surface)}
                onChange={p => { changeHole(h.id, p); if (p.surface) setActive(p.surface); }} onRemove={() => { patch({ holes: draft.holes.filter(x => x.id !== h.id) }); if (sel === h.id) setSel(null); }} />
            ))}
          </div>
          <div className="flex flex-col gap-1">
            <ListHead label="Operations" count={draft.ops.length} hint={drawOp ? 'drawing on the flat view above' : 'drawn on the active surface'}>
              <CardAction compact icon={BoxSelect} label="Pocket" title="New pocket on the active surface — draw closed shapes; their inside is cleared to the depth" onClick={() => addOp('pocket')} />
              <CardAction compact icon={Spline} label="Line" title="New line operation on the active surface — the tool follows the drawn lines at the depth" onClick={() => addOp('line')} />
            </ListHead>
            {draft.ops.map((o, i) => (
              <ConnOpRow key={o.id} op={o} index={i} selected={sel === o.id} drawing={drawId === o.id} onSelect={() => select(o.id, o.surface)}
                onChange={p => { changeOp(o.id, p); if (p.surface) setActive(p.surface); }} onDraw={() => { setMode('none'); setPlaceId(null); setSel(o.id); setActive(o.surface); setDrawId(d => (d === o.id ? null : o.id)); }}
                onRemove={() => { patch({ ops: draft.ops.filter(x => x.id !== o.id) }); if (sel === o.id) setSel(null); if (drawId === o.id) setDrawId(null); }} />
            ))}
          </div>
          <div className="flex flex-col gap-1">
            <ListHead label="Models" count={draft.parts.length} hint="placed like a hole — independent of the holes">
              <CardAction compact icon={Upload} label="Add model" title="Import the connector's 3D model (STL · OBJ · STEP · DWG …), then click the surface to place it" onClick={() => { setError(null); setInfo(null); fileRef.current?.click(); }} />
            </ListHead>
            {draft.parts.map(p => (
              <ConnPartRow key={p.id} part={p} selected={sel === p.id} placing={mode === 'place' && placeId === p.id} layers={layers} onSelect={() => select(p.id, p.surface)}
                onChange={x => { changePart(p.id, x); if (x.surface) setActive(x.surface); }} onPlace={() => startPlace(p.id)}
                onRemove={() => { patch({ parts: draft.parts.filter(x => x.id !== p.id) }); if (sel === p.id) setSel(null); if (placeId === p.id) { setPlaceId(null); setMode('none'); } }} />
            ))}
          </div>
          <input ref={fileRef} type="file" accept={ACCESSORY_ACCEPT} className="hidden" onChange={e => { void onFile(e.target.files); e.target.value = ''; }} />
          {(busy || error || info) && <div className={`px-1 text-[10.5px] ${busy ? 'text-stone-400' : error ? 'text-red-600' : 'text-stone-500'}`}>{busy ? 'Importing…' : error ?? info}</div>}
        </div>
      </QbSection>
    </>
  );
}
const connSummary = (c: Connector): string => {
  const part = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : '');
  return [part(c.holes.length, 'hole'), part(c.ops.length, 'operation'), part(c.parts.length, 'model')].filter(Boolean).join(' · ') || 'empty';
};
/** Taslak üstte (AccessoriesPanel) tutulur: kategori değişip geri gelince (ör. katman eklemek için) düzenleme kaybolmaz. */
function ConnectorsPanel({ draft, setDraft, keepModels }: { draft: Connector | null; setDraft: (c: Connector | null) => void; /** açık ayak taslağının modelleri (silinmez) */ keepModels: string[] }) {
  const { connectors, accessoryLayers, connectorLayouts } = useStoreFields('connectors', 'accessoryLayers', 'connectorLayouts');
  const save = async () => {
    if (!draft) return;
    await saveConnector({ ...draft, name: draft.name.trim() || 'Connector' });
    setDraft(null);
    await pruneUnusedAccessoryModels(keepModels);
  };
  const cancel = async () => { setDraft(null); await pruneUnusedAccessoryModels(keepModels); };
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }}>
      {draft ? <ConnectorEditor draft={draft} setDraft={setDraft} layers={accessoryLayers} onSave={() => void save()} onCancel={() => void cancel()} /> : (
        <QbSection title="Connectors" sub={connectors.length ? 'holes, drawn operations and a model on a two-panel joint' : undefined}
          trailing={<div className="flex items-center gap-1">
            <CardAction compact icon={FlaskConical} label="Sample" title="Add a ready-made cam connector to test with: Ø15 cam pocket on the panel face, Ø8 bolt bore in its edge, Ø5 hole in the other panel, with a cam + bolt model"
              onClick={() => void addSampleConnector(connectors.some(c => c.name === 'Connector 1') ? `Connector ${connectors.length + 1}` : 'Connector 1')} />
            <CardAction compact icon={Plus} label="New" title="New connector" onClick={() => setDraft(newConnector(`Connector ${connectors.length + 1}`))} />
          </div>}>
          {!connectors.length ? <div className="yago-hint px-1 py-0.5">None yet — a connector describes what is machined on two joined panels (holes, pockets, grooves) and its 3D model. Layouts decide where it sits along a joint; panel types decide which edges get a layout.</div> : (
            <div className="flex flex-col gap-1">
              {connectors.map(c => {
                const uses = connectorUseCount(c.id, connectorLayouts);
                return (
                  <div key={c.id} className={ROW}>
                    <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-stone-700">{c.name}</span>
                    <span className={`shrink-0 ${MUTED}`}>{connSummary(c)}</span>
                    <span className={`shrink-0 ${MUTED}`} title="Connector layouts that place this connector (Accessories › Connector layout)">· {uses ? `${uses} layout${uses === 1 ? '' : 's'}` : 'unused'}</span>
                    <button type="button" title="Edit" onClick={() => setDraft(cloneConnector(c))} className={ICON_BTN}><Pencil size={12} strokeWidth={1.9} /></button>
                    <button type="button" title={uses ? 'Delete — the layout rules that use it are left without a connector' : 'Delete'} onClick={() => void deleteConnector(c.id).then(() => pruneUnusedAccessoryModels(keepModels))} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
                  </div>
                );
              })}
            </div>
          )}
        </QbSection>
      )}
    </div>
  );
}

/* ═════════════════════════════════ ÇEKMECE KASASI (Drawer box) ═════════════════════════════════
   Liste (kütüphane) → tip seç (Wood box · Metal box) → ATÖLYE: 3B sahnede yalnız kasa durur; bu panel kasanın ayarlarıdır. İlke: önce resim,
   sonra sayı — parçalar plan görünüşünde (ve sahnede) tıklanır, köşe birleşimi köşeye tıklanarak değişir, tabanın bağlanışı kesit resmiyle
   seçilir. Parçalar gerçek paneldir: seçili parçada oklar (Resize / Size edit / Move), çizimle şekil (Shape), rol ve rolün kenar tablosu
   (bant + bağlayıcı) aynı araçlardır. Çekirdek: DrawerService. */
const DRW = {
  wood: '#f1e7d3', woodTop: '#f8f1e2', woodSide: '#e2d3b8', line: '#8a8073', metal: '#cfd4d9', metalTop: '#e4e7eb', metalSide: '#b4bac1',
  bottom: '#f8f3e8', door: '#e9dfcd', doorTop: '#f3ecdf', doorSide: '#dccfb8',
  sel: '#ea580c', selFill: '#fde6d3', hover: '#fbf0e3', ghost: '#bdb5a9', ink: '#44403c', mute: '#a39b91',
} as const;
/** Metal kutunun yan profili (panel değil — rayla gelir): resimlerde kasanın iki yanında gri, tıklanmaz. Kalınlığı temsili. */
const METAL_SIDE_T = 13;

/** Kasanın küçük eğik resmi (önden, sağdan, yukarıdan): hangi parçalar var, taban nerede, metal yanlar gri, kapak yarı saydam önde. */
function DrawerBoxArt({ cfg, className = 'w-full h-full' }: { cfg: DrawerBoxConfig; className?: string }) {
  const sink = cfg.kind === 'sink', size = { w: sink ? 460 : 300, h: 100, d: (sink ? 290 : 250) + drawerDoorDepth(cfg) };
  const P = (x: number, y: number, z: number): [number, number] => [(x - z) * 0.74, (x + z) * 0.36 - y * 0.86];
  // Arkadan öne boyanır (sink kasada kertik panelleri arka ile yanların arasında).
  const order: DrawerSlot[] = ['bottom', 'back', 'left', 'notch', 'right', 'front', 'door'];
  const boxes: Array<{ s: DrawerSlot; min: Vec3; max: Vec3; metal?: boolean }> = order.filter(s => drawerSlotOn(cfg, s)).flatMap(s => drawerSlotBoxes(cfg, size, s).map(bx => ({ s, ...bx })));
  if (cfg.type === 'metal') {
    // Metal yan profiller: sol olan arkada kalır (önce çizilir), sağ olan öne (taban + arkadan sonra).
    const dBox = size.d - drawerDoorDepth(cfg), mt = METAL_SIDE_T * 0.7;
    boxes.unshift({ s: 'left', metal: true, min: [-mt, 0, 0], max: [0, size.h, dBox] });
    boxes.splice(boxes.findIndex(x => x.s === 'front' || x.s === 'door') < 0 ? boxes.length : boxes.findIndex(x => x.s === 'front' || x.s === 'door'), 0,
      { s: 'right', metal: true, min: [size.w, 0, 0], max: [size.w + mt, size.h, dBox] });
  }
  const pts = boxes.flatMap(({ min: a, max: b }) => [0, 1, 2, 3, 4, 5, 6, 7].map(i => P(i & 1 ? b[0] : a[0], i & 2 ? b[1] : a[1], i & 4 ? b[2] : a[2])));
  const xs = pts.map(c => c[0]), ys = pts.map(c => c[1]), pad = 6;
  const vb = xs.length ? [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad] : [0, 0, 10, 10];
  const poly = (key: string, q: Vec3[], fill: string, op = 1) => (
    <polygon key={key} points={q.map(p => P(p[0], p[1], p[2]).map(n => n.toFixed(1)).join(',')).join(' ')} fill={fill} fillOpacity={op} stroke={DRW.line} strokeWidth={1.1}
      strokeOpacity={op < 1 ? 0.7 : 1} strokeLinejoin="round" />
  );
  return (
    <svg viewBox={vb.map(n => n.toFixed(1)).join(' ')} className={className} preserveAspectRatio="xMidYMid meet" aria-hidden>
      {boxes.flatMap(({ s: slot, min: a, max: b, metal }, bi) => {
        const door = slot === 'door', op = door && drawerDoorStandIn(cfg) ? 0.35 : 1, s = `${slot}${bi}`;
        const top = slot === 'bottom' ? DRW.bottom : door ? DRW.doorTop : metal ? DRW.metalTop : DRW.woodTop;
        const front = door ? DRW.door : metal ? DRW.metal : DRW.wood, side = door ? DRW.doorSide : metal ? DRW.metalSide : DRW.woodSide;
        return [
          poly(`${s}-t`, [[a[0], b[1], a[2]], [b[0], b[1], a[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]], top, op),
          poly(`${s}-f`, [[a[0], a[1], b[2]], [b[0], a[1], b[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]], front, op),
          poly(`${s}-r`, [[b[0], a[1], a[2]], [b[0], a[1], b[2]], [b[0], b[1], b[2]], [b[0], b[1], a[2]]], side, op),
        ];
      })}
    </svg>
  );
}

const DRAWER_TYPE_CARDS: DrawerBoxType[] = ['wood', 'metal'];
const DRAWER_TYPE_SHORT: Record<DrawerBoxType, string> = { wood: 'all wood', metal: 'back + bottom' };
/** TİP KARTLARI: resim + ad + bir satır açıklama (seçili = turuncu çerçeve). */
function DrawerTypeCards({ value, onPick, big }: { value: DrawerBoxType | null; onPick: (t: DrawerBoxType) => void; big?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-1.5" data-drawer-types>
      {DRAWER_TYPE_CARDS.map(t => {
        const on = value === t;
        return (
          <button key={t} type="button" data-drawer-type={t} aria-pressed={on} title={`${DRAWER_TYPE_LABEL[t]} — ${DRAWER_TYPE_SUB[t]}`} onClick={e => { stop(e); if (!on) onPick(t); }}
            className={`relative flex ${big ? 'flex-col' : 'items-center gap-2'} text-left rounded-[9px] p-1.5 ${big ? 'pb-2' : ''} transition-[box-shadow,background-color] duration-150 ${on
              ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] hover:shadow-[0_3px_8px_-4px_rgba(40,30,20,0.18)]'}`} style={{ fontFamily: UI_FONT }}>
            {on && <span className="absolute top-1.5 right-1.5 w-[16px] h-[16px] rounded-full bg-[#ea580c] text-white flex items-center justify-center"><Check size={10} strokeWidth={3} /></span>}
            <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1" style={big ? { height: 112 } : { width: 66, height: 42 }}><DrawerBoxArt cfg={DRAWER_BOX_DEFAULTS[t].config} /></div>
            <div className="min-w-0">
              <div className={`${big ? 'pt-1.5 px-0.5' : ''} text-[12px] font-semibold ${on ? 'text-[#9a3412]' : 'text-stone-800'}`}>{DRAWER_TYPE_LABEL[t]}</div>
              <div className={`${big ? 'px-0.5' : ''} text-[10.5px] leading-[1.3] text-stone-500`}>{big ? DRAWER_TYPE_SUB[t] : DRAWER_TYPE_SHORT[t]}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
/** Küçük kesit resmi (seçenek kartı): panel (solda, dik) + taban (yatay). groove = taban panelin kanalına girer · nail = panel tabanın üstüne
 *  biner · butt = taban panelin yüzünde biter (kanal yok). Kapakta panel daha ince ve aşağı taşar. */
function DrawerJointGlyph({ rel, door }: { rel: DrawerBottomRel; door?: boolean }) {
  const wx = door ? 13 : 11, ww = door ? 9 : 13, wall = door ? DRW.door : DRW.wood, by = rel === 'nail' ? 32 : 24, bh = 6;
  const wy1 = rel === 'nail' ? by : door ? 42 : 38, bx0 = rel === 'nail' ? wx : rel === 'groove' ? wx + ww - 6 : wx + ww;
  return (
    <svg viewBox="0 0 66 44" className="w-full h-full" aria-hidden>
      <rect x={wx} y={3} width={ww} height={wy1 - 3} fill={wall} stroke={DRW.line} strokeWidth={1} />
      {rel === 'groove' && <rect x={bx0 - 1} y={by - 1} width={7} height={bh + 2} fill="#fffdf9" stroke={DRW.line} strokeWidth={0.8} />}
      <path d={`M${bx0} ${by}H58l3 ${bh / 2}l-3 ${bh / 2}H${bx0}z`} fill="#f6cfae" stroke={DRW.sel} strokeWidth={1.2} strokeLinejoin="round" />
      {rel === 'nail' && <path d={`M${wx + ww / 2} ${by - 5}v9`} stroke={DRW.ink} strokeWidth={1.2} strokeLinecap="round" />}
      <path d="M4 40.5H62" stroke={DRW.ghost} strokeWidth={0.8} strokeDasharray="2 2.5" />
    </svg>
  );
}
/** Küçük plan resmi (yukarıdan): ön / arka panel yanların ARASINDA mı durur, yan uçlarının ÜZERİNDEN mi geçer. */
function DrawerEndsGlyph({ over, back }: { over: boolean; back?: boolean }) {
  const y = back ? 6 : 32, sy0 = over && back ? 12 : 6, sy1 = over && !back ? 32 : 38;
  return (
    <svg viewBox="0 0 66 44" className="w-full h-full" aria-hidden>
      <rect x={14} y={sy0} width={6} height={sy1 - sy0} fill={DRW.wood} stroke={DRW.line} strokeWidth={1} />
      <rect x={46} y={sy0} width={6} height={sy1 - sy0} fill={DRW.wood} stroke={DRW.line} strokeWidth={1} />
      <rect x={over ? 14 : 20} y={y} width={over ? 38 : 26} height={6} fill="#f6cfae" stroke={DRW.sel} strokeWidth={1.2} />
    </svg>
  );
}
const DRAWER_BLOCK = 'yago-label px-0.5 pb-1';
/** Kertik köşesi (yukarıdan, arka yukarıda): `which` = 'front' → kertik önü ↔ kertik yanları · 'back' → arka parça ↔ kertik yanı. Geçen parça turuncu. */
function DrawerNotchGlyph({ which, pass }: { which: 'front' | 'back'; pass: boolean }) {
  const hi = { fill: '#f6cfae', stroke: DRW.sel, strokeWidth: 1.2 }, lo = { fill: DRW.wood, stroke: DRW.line, strokeWidth: 1 };
  if (which === 'front') {
    // pass = kertik önü yan uçlarının üzerinden geçer
    return (
      <svg viewBox="0 0 66 44" className="w-full h-full" aria-hidden>
        <rect x={18} y={4} width={6} height={pass ? 24 : 30} {...lo} /><rect x={42} y={4} width={6} height={pass ? 24 : 30} {...lo} />
        <rect x={pass ? 18 : 24} y={28} width={pass ? 30 : 18} height={6} {...hi} />
      </svg>
    );
  }
  // pass = arka parça kertiğe kadar gelir (kertik yanı onun arkasından başlar)
  return (
    <svg viewBox="0 0 66 44" className="w-full h-full" aria-hidden>
      <rect x={6} y={8} width={pass ? 30 : 24} height={6} {...(pass ? hi : lo)} />
      <rect x={30} y={pass ? 14 : 8} width={6} height={pass ? 24 : 30} {...(pass ? lo : hi)} />
      <path d="M36 8H60" stroke={DRW.ghost} strokeWidth={0.8} strokeDasharray="2 2.5" />
    </svg>
  );
}
/** SİNK KERTİĞİ — yukarıdan resim + iki satır: EN ve DERİNLİK ayrı ayrı ya kertiğin kendi ölçüsüyle ya da kalanla verilir (karışık olur).
 *  Etkin ölçü resimde turuncu; öteki ölçü gri (ondan hesaplanır). Kertik enine hep ortalıdır. */
function DrawerNotchBlock({ cfg, size, num }: { cfg: DrawerBoxConfig; size: { w: number; d: number }; num: ReturnType<typeof hintCells>['num'] }) {
  const n = cfg.notch, r = drawerNotchRect(cfg, size.w, size.d), side = r.a, front = Math.round((size.d - r.nd) * 10) / 10;
  const X0 = 30, X1 = 230, Y0 = 16, Y1 = 104, sx = (X1 - X0) / size.w, sy = (Y1 - Y0) / size.d;
  const ax = X0 + r.a * sx, bx = X0 + r.b * sx, ny = Y0 + r.nd * sy;
  const dim = (on: boolean) => ({ stroke: on ? DRW.sel : DRW.ghost, strokeWidth: on ? 1.4 : 1, fill: 'none' });
  const txt = (on: boolean) => ({ fontSize: 9.5, fontWeight: on ? 700 : 500, fill: on ? '#c2410c' : DRW.mute, style: { fontVariantNumeric: 'tabular-nums' as const } });
  const wSize = n.wMode === 'size', dSize = n.dMode === 'size';
  const mode = (cur: string, items: SegItem[], pick: (k: string) => void) => <Segmented active={cur} items={items} onPick={pick} />;
  return (
    <div data-drawer-notch className="pt-2">
      <div className={DRAWER_BLOCK}>Notch — centred, cut from the back</div>
      <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4]">
        <svg viewBox="0 0 260 124" className="w-full" style={{ height: 124 }} aria-hidden>
          <path d={`M${X0} ${Y0}H${ax}V${ny}H${bx}V${Y0}H${X1}V${Y1}H${X0}Z`} fill={DRW.bottom} stroke={DRW.line} strokeWidth={1.2} strokeLinejoin="round" />
          <text x={(X0 + X1) / 2} y={Y0 - 5} textAnchor="middle" fontSize={8} fontWeight={700} fill={DRW.mute} style={{ letterSpacing: '0.1em' }}>BACK</text>
          <text x={(X0 + X1) / 2} y={Y1 + 12} textAnchor="middle" fontSize={8} fontWeight={700} fill={DRW.mute} style={{ letterSpacing: '0.1em' }}>FRONT</text>
          {/* en: kertiğin eni (kertiğin içinde) · yanda kalan (iki yanda) */}
          <path d={`M${ax + 2} ${Y0 + 9}H${bx - 2}`} {...dim(wSize)} /><text x={(ax + bx) / 2} y={Y0 + 20} textAnchor="middle" {...txt(wSize)}>{fmt1(r.nw)}</text>
          <path d={`M${X0 + 2} ${Y0 + 9}H${ax - 2}`} {...dim(!wSize)} /><text x={(X0 + ax) / 2} y={Y0 + 20} textAnchor="middle" {...txt(!wSize)}>{fmt1(side)}</text>
          <path d={`M${bx + 2} ${Y0 + 9}H${X1 - 2}`} {...dim(!wSize)} /><text x={(bx + X1) / 2} y={Y0 + 20} textAnchor="middle" {...txt(!wSize)}>{fmt1(side)}</text>
          {/* derinlik: kertiğin derinliği (kertiğin yanında) · önde kalan (kertiğin altında) */}
          <path d={`M${bx + 8} ${Y0 + 26}V${ny - 2}`} {...dim(dSize)} /><text x={bx + 12} y={(Y0 + 26 + ny) / 2 + 3} {...txt(dSize)}>{fmt1(r.nd)}</text>
          <path d={`M${(ax + bx) / 2} ${ny + 3}V${Y1 - 3}`} {...dim(!dSize)} /><text x={(ax + bx) / 2 + 5} y={(ny + Y1) / 2 + 3} {...txt(!dSize)}>{fmt1(front)}</text>
        </svg>
      </div>
      <div className="flex flex-col gap-1 pt-1.5">
        <div className="flex items-center gap-1.5" data-drawer-notch-row="w">
          <div className="flex-1 min-w-0">{mode(n.wMode, [
            { key: 'size', label: 'Notch width', title: 'Give the width of the notch — it stays this wide when the box gets wider' },
            { key: 'rest', label: 'Left at each side', title: 'Give what is left at each side — the notch grows with the box' },
          ], k => setDrawerNotch(k === 'rest' ? { wMode: 'rest', side } : { wMode: 'size', width: r.nw }, 0))}</div>
          <div className="w-[104px] shrink-0" style={QB_CELL_ROW}>{wSize ? num('', 'nw', r.nw, v => setDrawerNotch({ width: v }), false, 40) : num('', 'ns', side, v => setDrawerNotch({ side: v }), false, 20)}</div>
        </div>
        <div className="flex items-center gap-1.5" data-drawer-notch-row="d">
          <div className="flex-1 min-w-0">{mode(n.dMode, [
            { key: 'size', label: 'Notch depth', title: 'Give the depth of the notch from the back — it stays this deep when the box gets deeper' },
            { key: 'rest', label: 'Left at the front', title: 'Give what is left at the front — the notch grows with the box' },
          ], k => setDrawerNotch(k === 'rest' ? { dMode: 'rest', front } : { dMode: 'size', depth: r.nd }, 0))}</div>
          <div className="w-[104px] shrink-0" style={QB_CELL_ROW}>{dSize ? num('', 'ndp', r.nd, v => setDrawerNotch({ depth: v }), false, 40) : num('', 'nf', front, v => setDrawerNotch({ front: v }), false, 20)}</div>
        </div>
      </div>
      <div className="yago-hint px-0.5 pt-1">Orange = the size you give; grey follows from it. The panels around the notch are “Notch walls” in step 2.</div>
    </div>
  );
}
/** Resimli seçenek (iki cevaptan biri): resim + tek satır ad. */
function DrawerChoice({ tag, on, label, art, onPick }: { tag: string; on: boolean; label: string; art: React.ReactNode; onPick: () => void }) {
  return (
    <button type="button" data-drawer-opt={tag} aria-pressed={on} title={label} onClick={e => { stop(e); if (!on) onPick(); }}
      className={`relative min-w-0 flex items-center gap-2 text-left rounded-[9px] p-1.5 transition-[box-shadow,background-color] duration-150 ${on
        ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] hover:shadow-[0_3px_8px_-4px_rgba(40,30,20,0.18)]'}`}>
      <span className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4] overflow-hidden" style={{ width: 60, height: 40 }}>{art}</span>
      <span className={`min-w-0 text-[11.5px] font-semibold leading-[1.25] ${on ? 'text-[#9a3412]' : 'text-stone-800'}`}>{label}</span>
      {on && <span className="absolute top-1 right-1 w-[14px] h-[14px] rounded-full bg-[#ea580c] text-white flex items-center justify-center"><Check size={9} strokeWidth={3} /></span>}
    </button>
  );
}

/** SEÇİLİ PARÇANIN KARTI — o parçayla ilgili her şey TEK yerde, yukarıdan aşağı: kalınlık · (ön / arka) köşeler · (taban) her panelle birleşimi +
 *  kanal ölçüsü · sahnede elle değiştirme (ok / taşı / çiz) · kenar bandı + bağlayıcı (kapalı gelir). Tabanın birleşimi YALNIZ taban kartında
 *  ayarlanır; duvar kartında o birleşimi söyleyen tek satır tabana götürür. */
function DrawerPartCard({ slot, cfg, bodyId }: { slot: DrawerSlot; cfg: DrawerBoxConfig; bodyId: string }) {
  // Kenar tablosunda seçili / üzerine gelinen satır → kasanın sahnesinde o kenar yanar (store: drawerEdgeMark).
  const [curEdge, setCurEdge] = useState<string | null>(null);
  const [hotEdge, setHotEdge] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [fine, setFine] = useState(false);
  useEffect(() => { useAppStore.getState().setDrawerEdgeMark(rulesOpen ? hotEdge ?? curEdge : null); }, [hotEdge, curEdge, rulesOpen]);
  useEffect(() => () => useAppStore.getState().setDrawerEdgeMark(null), []);
  const { shapes, setDrawerHover } = useStoreFields(
    'shapes', 'virtualFaces', 'backGroups', 'sceneExtrudePanelId', 'sceneExtrudePlane', 'panelMoveMode', 'panelMoveTargetPanelId', 'panelTypeConfig', 'edgeBandConfig', 'setDrawerHover');
  const draftIso = useSketch(st => st.isolate);
  const [stepEdit, setStepEdit] = useState<StepEdit>(null);
  const [hint, setHint] = useState<string | null>(null);
  const { num } = hintCells(hint, setHint);
  const st = useAppStore.getState();
  // Sink kasada bir yuvanın birkaç parçası olur (arka 2, kertik 3): araçlar resimde seçili olan parçada çalışır.
  const vf = drawerActiveVf(bodyId, slot, st), panel = vf ? shapes.find(s => s.type === 'panel' && s.parameters?.virtualFaceId === vf.id) : undefined;
  const choice = vf ? panelTypeChoice(vf, st) : null, role = choice?.current ?? null;
  const o = panelOrientation(panel), plane = o?.plane ?? (role ? allPanelTypes().find(t => t.id === role)?.plane : undefined);
  const rows = useMemo<EdgeRuleRow[]>(() => (plane && plane !== 'any' ? PLANE_EDGES[plane].map(r => ({ role: r, notch: false })) : []), [plane]);
  const tool = activeDrawerTool(panel?.id, draftIso?.targetId, st);
  const pickTool = (k: string) => { if (panel) void toggleDrawerTool(panel.id, k as DrawerPartTool); };
  const variant = async () => { if (!vf || !role) return; const id = await duplicatePanelType(role); setVfPanelType(vf.id, id); };
  const isDoor = slot === 'door', isBottom = slot === 'bottom', name = drawerSlotLabel(cfg, slot), b = cfg.bottom;
  const standIn = isDoor && drawerDoorStandIn(cfg), many = cfg.kind === 'sink' && (slot === 'back' || slot === 'notch'), nj = cfg.notch.joins;
  // Kapağın taşma adımları yukarıdaki kutulardan yazılır — adım listesinde yalnız elle verilenler görünür.
  const stepPanel = useMemo(() => {
    if (!panel || !isDoor) return panel;
    const steps = (panel.parameters?.extrudeSteps as Array<{ id: string }> | undefined) ?? [];
    return { ...panel, parameters: { ...panel.parameters, extrudeSteps: steps.filter(s => !isDrawerOverlayStep(s)) } };
  }, [panel, isDoor]);
  const edges = b.on ? drawerBottomEdges(cfg) : [], mine = edges.find(e => e.key === slot), grooved = b.on && drawerBottomGrooved(cfg);
  const ends = slot === 'front' || slot === 'back' ? slot : null, endKeys: DrawerCornerKey[] = ends === 'front' ? ['fl', 'fr'] : ['bl', 'br'];
  const hasSides = cfg.parts.left.on || cfg.parts.right.on, j = drawerJoinsEffective(cfg);
  const endNow = ends && j[endKeys[0]] === j[endKeys[1]] ? j[endKeys[0]] : null;
  const relText = (rel: DrawerBottomRel) => (rel === 'groove' ? 'goes into a groove in this panel' : rel === 'nail' ? 'is under this panel (the panel sits on it)'
    : isDoor ? 'stops behind this panel — no groove' : 'stops against this panel (the panel goes down to the floor)');
  return (
    <div className="rounded-[10px] bg-white ring-1 ring-[#e3ddd4] overflow-hidden" data-drawer-part={slot} onClick={stop} onMouseLeave={() => setHint(null)}>
      <div className="flex items-center gap-2 pl-2.5 pr-1.5 h-[34px] bg-[#fff7f0] border-b border-[#f3dcc8]">
        <span className="w-[7px] h-[7px] rounded-full bg-[#ea580c]" />
        <span className="text-[12.5px] font-semibold text-[#9a3412]">{name}</span>
        <div className="flex-1" />
        <button type="button" data-drawer-remove onClick={() => setDrawerSlotOn(slot, false)} title={`Take the ${name.toLowerCase()} out of the box (you can add it again in step 2)`}
          className="h-[24px] px-2 rounded-[6px] text-[11px] font-medium text-stone-500 hover:text-[#b91c1c] hover:bg-white flex items-center gap-1 transition-colors"><Trash2 size={11} strokeWidth={1.9} />Remove</button>
      </div>
      <div className="p-2 flex flex-col gap-2.5">
        <div className="grid grid-cols-1" style={QB_CELL_ROW}>{num('Thickness', 'pt', drawerSlotThickness(cfg, slot), v => setDrawerSlotThickness(slot, v), false, 1)}</div>
        {standIn && (
          <div data-drawer-door-overlay="standin">
            <div className={DRAWER_BLOCK}>Bigger than the box by</div>
            <div className="grid grid-cols-3 gap-x-1" style={QB_CELL_ROW}>
              {num('Sides', 'os', cfg.door.overlay.left, v => setDrawerDoor({ overlay: { left: v, right: v } }), false, 0)}
              {num('Up', 'ot', cfg.door.overlay.top, v => setDrawerDoor({ overlay: { top: v } }), false, 0)}
              {num('Down', 'ob', cfg.door.overlay.bottom, v => setDrawerDoor({ overlay: { bottom: v } }), false, 0)}
            </div>
            <div className="yago-hint px-0.5 pt-1">Only a stand-in for the cabinet’s door: it is outside the box, shown in green when you press “Show the door”, and it is not a part of the box.</div>
          </div>
        )}
        {isDoor && !standIn && (
          <div data-drawer-door-overlay="hidden">
            <div className={DRAWER_BLOCK}>Grows past the box by</div>
            <div className="grid grid-cols-2 gap-x-1 gap-y-1" style={QB_CELL_ROW}>
              {num('Left', 'ol', cfg.door.overlay.left, v => setDrawerDoor({ overlay: { left: v } }), false, 0)}
              {num('Right', 'or', cfg.door.overlay.right, v => setDrawerDoor({ overlay: { right: v } }), false, 0)}
              {num('Up', 'ot', cfg.door.overlay.top, v => setDrawerDoor({ overlay: { top: v } }), false, 0)}
              {num('Down', 'ob', cfg.door.overlay.bottom, v => setDrawerDoor({ overlay: { bottom: v } }), false, 0)}
            </div>
            <div className="yago-hint px-0.5 pt-1">The hidden door is a real part of this box, fixed to its front. Each edge can grow past the box on its own.</div>
          </div>
        )}
        {slot === 'notch' && (() => {
          // Parçalar tek tek kapanır · köşeler: iki köşe birlikte seçilir; farklıysa (sahnede ⇄ ile tek köşe değiştirilmiş) hiçbiri işaretli değil.
          const pcs = cfg.notch.walls.pieces, both = <T,>(l: T, r: T, lOn: boolean, rOn: boolean): T | null => (lOn && rOn ? (l === r ? l : null) : lOn ? l : rOn ? r : null);
          const fNow = both(nj.frontL, nj.frontR, pcs.left && pcs.front, pcs.right && pcs.front), bNow = both(nj.backL, nj.backR, pcs.left, pcs.right);
          const fAny = pcs.front && (pcs.left || pcs.right), bAny = cfg.parts.back.on && (pcs.left || pcs.right);
          const mixed = <div className="yago-hint px-0.5 pt-1">The two corners differ — click ⇄ on a corner in the picture to change just that one.</div>;
          return (
            <div data-drawer-notch-joins>
              <div className={DRAWER_BLOCK}>Pieces</div>
              <div className="grid grid-cols-3 gap-1.5" data-drawer-notch-pieces>
                {(['left', 'front', 'right'] as const).map(k => (
                  <button key={k} type="button" data-drawer-notch-piece={k} aria-pressed={pcs[k]} onClick={e => { stop(e); setDrawerNotchPiece(k, !pcs[k]); }}
                    title={pcs[k] ? `Take the notch ${k} panel out — the bottom then ends at the notch` : `Put the notch ${k} panel back`}
                    className={`h-[30px] rounded-[7px] text-[11.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${pcs[k]
                      ? 'bg-white ring-1 ring-[#e3ddd4] text-stone-800 hover:ring-[#c4bcb0]' : 'bg-transparent ring-1 ring-dashed ring-[#cfc6b9] text-stone-400 hover:text-stone-700'}`}>
                    <span className={`w-[13px] h-[13px] rounded-[4px] flex items-center justify-center ${pcs[k] ? 'bg-[#ea580c] text-white' : 'ring-1 ring-[#cfc6b9]'}`}>{pcs[k] && <Check size={9} strokeWidth={3} />}</span>
                    {k === 'left' ? 'Left' : k === 'right' ? 'Right' : 'Front'}
                  </button>
                ))}
              </div>
              {fAny && <>
                <div className={`${DRAWER_BLOCK} pt-2`}>Notch front and its sides</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <DrawerChoice tag="notch-front-over" on={fNow === 'cross'} label="Front over the side ends" art={<DrawerNotchGlyph which="front" pass />} onPick={() => setDrawerNotch({ joins: { frontL: 'cross', frontR: 'cross' } }, 0)} />
                  <DrawerChoice tag="notch-front-between" on={fNow === 'side'} label="Front between the sides" art={<DrawerNotchGlyph which="front" pass={false} />} onPick={() => setDrawerNotch({ joins: { frontL: 'side', frontR: 'side' } }, 0)} />
                </div>
                {!fNow && mixed}
              </>}
              {bAny && <>
                <div className={`${DRAWER_BLOCK} pt-2`}>Where the notch meets the back</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <DrawerChoice tag="notch-back-back" on={bNow === 'back'} label="Back runs to the notch" art={<DrawerNotchGlyph which="back" pass />} onPick={() => setDrawerNotch({ joins: { backL: 'back', backR: 'back' } }, 0)} />
                  <DrawerChoice tag="notch-back-notch" on={bNow === 'notch'} label="Notch side runs to the back" art={<DrawerNotchGlyph which="back" pass={false} />} onPick={() => setDrawerNotch({ joins: { backL: 'notch', backR: 'notch' } }, 0)} />
                </div>
                {!bNow && mixed}
              </>}
            </div>
          );
        })()}
        {ends && hasSides && cfg.type !== 'metal' && (
          <div data-drawer-ends={endNow ?? 'mixed'}>
            <div className={DRAWER_BLOCK}>Corners with the sides</div>
            <div className="grid grid-cols-2 gap-1.5">
              <DrawerChoice tag="ends-between" on={endNow === 'side'} label="Between the sides" art={<DrawerEndsGlyph over={false} back={ends === 'back'} />} onPick={() => setDrawerWallEnds(ends, 'side')} />
              <DrawerChoice tag="ends-over" on={endNow === 'cross'} label="Over the side ends" art={<DrawerEndsGlyph over back={ends === 'back'} />} onPick={() => setDrawerWallEnds(ends, 'cross')} />
            </div>
            {!endNow && <div className="yago-hint px-0.5 pt-1">The two corners differ — click ⇄ on a corner in the picture to change just that one.</div>}
          </div>
        )}
        {isBottom && (
          <div data-drawer-bottom-joints>
            <div className={DRAWER_BLOCK}>How the bottom meets each panel</div>
            <div className="grid grid-cols-3 gap-1.5 pb-1.5" data-drawer-bottom-legend>
              {([['groove', 'Groove', 'the bottom goes into the panel'], ['nail', 'On top', 'the panel sits on the bottom'],
                ['butt', 'Against', 'the panel goes down, the bottom stops at it']] as const).map(([rel, t, s]) => (
                <div key={rel} className="flex flex-col items-center gap-0.5 rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] px-1 pt-1 pb-1.5 text-center">
                  <span style={{ width: 54, height: 34 }}><DrawerJointGlyph rel={rel} /></span>
                  <span className="text-[11px] font-semibold text-stone-700">{t}</span>
                  <span className="text-[9.5px] leading-[1.25] text-stone-500">{s}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-0.5">
              {edges.map(e => (
                <div key={e.key} data-drawer-bottom-row={e.key} data-rel={e.rel} onMouseEnter={() => setDrawerHover(e.key)} onMouseLeave={() => setDrawerHover(null)}
                  className="flex items-center gap-2 h-[32px] pl-2 pr-1 rounded-[7px] hover:bg-[#fbf6ef] transition-colors">
                  <span className="w-[72px] shrink-0 text-[11.5px] font-semibold text-stone-700 truncate">{drawerSlotLabel(cfg, e.key)}</span>
                  <div className="flex-1 min-w-0">
                    <Segmented active={e.rel} onPick={k => setDrawerBottomRel(e.key, k as DrawerBottomRel)} items={e.key === 'door'
                      ? [{ key: 'groove', label: 'Groove', title: `The bottom goes into a groove cut in the ${drawerSlotLabel(cfg, 'door').toLowerCase()}` }, { key: 'butt', label: 'No groove', title: `The bottom stops behind the ${drawerSlotLabel(cfg, 'door').toLowerCase()}` }]
                      : [{ key: 'groove', label: 'Groove', title: `The bottom goes into a groove cut in the ${drawerSlotLabel(cfg, e.key).toLowerCase()}` },
                        { key: 'nail', label: 'On top', title: `The ${drawerSlotLabel(cfg, e.key).toLowerCase()} sit${e.key === 'notch' ? '' : 's'} on the bottom` },
                        { key: 'butt', label: 'Against', title: `The ${drawerSlotLabel(cfg, e.key).toLowerCase()} go${e.key === 'notch' ? '' : 'es'} down to the floor; the bottom stops against ${e.key === 'notch' ? 'them' : 'it'} — no groove` }]} />
                  </div>
                </div>
              ))}
            </div>
            <div className="yago-hint px-0.5 pt-1">Point at a row: that panel lights up in the picture.</div>
            {grooved && (
              <div className="pt-2" data-drawer-groove>
                <div className={DRAWER_BLOCK}>The groove</div>
                <div className="grid grid-cols-1 gap-y-1" style={QB_CELL_ROW}>
                  {num('Height from the box bottom', 'bs', b.start, v => setDrawerBottom({ start: v }))}
                  {num('Depth into the panel', 'bi', b.inset, v => setDrawerBottom({ inset: v }))}
                </div>
                <button type="button" data-drawer-fine aria-expanded={fine} onClick={() => setFine(x => !x)} className="mt-1 h-[22px] px-1 text-[10.5px] font-medium text-stone-500 hover:text-stone-900 flex items-center gap-1">
                  <ChevronDown size={11} strokeWidth={2.2} className={`transition-transform ${fine ? '' : '-rotate-90'}`} />Fine tuning — play around the bottom
                </button>
                {fine && (
                  <div className="grid grid-cols-3 gap-x-1" style={QB_CELL_ROW}>
                    {num('Above', 'ga', b.clear.above, v => setDrawerBottom({ clear: { ...b.clear, above: v } }))}
                    {num('Below', 'gb', b.clear.below, v => setDrawerBottom({ clear: { ...b.clear, below: v } }))}
                    {num('At the end', 'gd', b.clear.depth, v => setDrawerBottom({ clear: { ...b.clear, depth: v } }))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {mine && (
          <button type="button" data-drawer-to-bottom onClick={() => selectDrawerSlot('bottom')} title="The bottom joints are all set in one place: on the bottom"
            className="w-full min-h-[30px] px-2 py-1 rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] hover:ring-[#d9d0c3] text-left flex items-center gap-2 transition-colors">
            <span className="shrink-0" style={{ width: 36, height: 24 }}><DrawerJointGlyph rel={mine.rel} door={isDoor} /></span>
            <span className="flex-1 min-w-0 text-[11px] leading-[1.3] text-stone-600">The bottom {relText(mine.rel)}.</span>
            <span className="shrink-0 text-[11px] font-semibold text-[#c2410c]">Change on Bottom ›</span>
          </button>
        )}
        {!standIn && <div>
          <div className={DRAWER_BLOCK}>Change it in the picture</div>
          {many && vf && <div className="yago-hint px-0.5 pb-1" data-drawer-piece>Working on <b className="font-semibold text-stone-700">{vf.description}</b> — click another piece in the picture to switch.</div>}
          <Segmented fit active={tool} onPick={pickTool} height={30} items={[
            { key: 'extrude', label: 'Resize', Icon: MoveVertical, title: 'Resize — arrows appear on the edges of this part in the picture: click an arrow and type a value', disabled: !panel },
            { key: 'move', label: 'Move', Icon: Move, title: 'Move — arrows appear on this part in the picture', disabled: !panel },
            { key: 'sketch', label: 'Draw', Icon: PenLine, title: 'Draw on a face of this part, then cut it out or give the part that outline (handle cut-outs, notches)', disabled: !panel },
          ]} />
        </div>}
        {!standIn && role && rows.length > 0 && plane && plane !== 'any' && (
          <div data-drawer-role-rules={role} className="rounded-[8px] ring-1 ring-[#efebe4]">
            <button type="button" data-drawer-rules-toggle aria-expanded={rulesOpen} onClick={() => setRulesOpen(x => !x)}
              className="w-full h-[30px] px-2 flex items-center gap-1.5 text-[11.5px] font-semibold text-stone-700 hover:text-stone-900">
              <ChevronDown size={12} strokeWidth={2.2} className={`transition-transform ${rulesOpen ? '' : '-rotate-90'}`} />Edge bands &amp; connectors
              <span className="flex-1" /><span className="yago-hint">{rulesOpen ? '' : 'optional'}</span>
            </button>
            {rulesOpen && (
              <div className="px-1 pb-1.5 flex flex-col gap-1">
                {choice && (
                  <div className="flex items-center gap-1 min-w-0">
                    <SelectBox label="Role" value={role} options={choice.options.map(t => [t, panelTypeLabel(t)] as [PanelTypeId, string])}
                      title="Role of this part — the role carries its edge bands and connectors" onChange={t => vf && setVfPanelType(vf.id, t === choice.auto ? null : t)} />
                    <button type="button" data-drawer-role-variant onClick={() => void variant()} title={`New variant of “${panelTypeLabel(role)}” with its own edge bands and connectors — this part takes it`}
                      className="shrink-0 w-[28px] h-[28px] rounded-[7px] ring-1 ring-[#e3ddd4] bg-white text-stone-500 hover:text-stone-900 hover:bg-[#f6f3ee] flex items-center justify-center transition-colors"><CopyPlus size={13} strokeWidth={1.9} /></button>
                  </div>
                )}
                <EdgeRuleTable type={role} plane={plane} rows={rows} cur={curEdge} onPick={setCurEdge} onHover={setHotEdge} />
                <div className="yago-hint px-1">Point at a row: that edge lights up in the picture. Saved to the role — every drawer part with this role follows it.</div>
              </div>
            )}
          </div>
        )}
        {!standIn && <PanelSteps panel={stepPanel} edit={stepEdit} setEdit={setStepEdit} />}
      </div>
    </div>
  );
}

/** KASA DÜZENLEYİCİ (atölye açıkken) — çekmece arayüzünün tamamı: solda KASANIN SAHNESİ (3B tuval buradaki yuvaya oturur; kasa ana ekrana
 *  çizilmez), sağda kılavuz sütunu: 1 Kutu (tip + ölçü) → 2 Parçalar (tıkla) → seçili parçanın kartı. Her ayarın tek yeri var. */
const DRAWER_GUIDE_W = 384;
function DrawerBoxEditor({ edit }: { edit: DrawerEdit }) {
  const { shapes, engineBusy, selectedPanelRow, virtualFaces, backGroups, drawerDoorShown, setDrawerDoorShown, setDrawerHover, setDrawerStage } = useStoreFields(
    'shapes', 'engineBusy', 'selectedPanelRow', 'virtualFaces', 'backGroups', 'drawerDoorShown', 'setDrawerDoorShown', 'setDrawerHover', 'setDrawerStage');
  const [hint, setHint] = useState<string | null>(null);
  const { num } = hintCells(hint, setHint);
  const [closing, setClosing] = useState(false);
  const [height, setHeight] = useState(0);
  const root = useRef<HTMLDivElement>(null), stageRef = useRef<HTMLDivElement>(null), guideRef = useRef<HTMLDivElement>(null);
  // Sahne yuvasının yeri her karede ölçülür (şerit genişlerken / pencere boyu değişirken tuval yuvayı izler); arayüz kapanınca yuva bırakılır.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const sc = root.current?.parentElement?.closest('.bone-skin') as HTMLElement | null;
      if (sc && root.current) {
        // Arayüz kaydırma alanını TAM doldurur (dış alan kaymaz: kayan yalnız kılavuz sütunudur); üstteki pay kadar alttan da pay kalır.
        if (sc.scrollTop) sc.scrollTop = 0;
        const a = sc.getBoundingClientRect(), r = root.current.getBoundingClientRect(), top = Math.max(0, r.top - a.top), fit = Math.max(320, Math.floor(sc.clientHeight - top - Math.min(top, 8)));
        setHeight(h => (h === fit ? h : fit));
      }
      const par = document.querySelector('[data-yago-viewport]')?.parentElement, s = stageRef.current, g = guideRef.current;
      if (par && s && g) {
        const p = par.getBoundingClientRect(), a = s.getBoundingClientRect(), c = g.getBoundingClientRect();
        if (a.width > 60 && a.height > 60) {
          setDrawerStage({ x: Math.round(a.left - p.left), y: Math.round(a.top - p.top), w: Math.round(a.width), h: Math.round(a.height), gx: Math.round(c.left - p.left), gy: Math.round(c.top - p.top), gw: Math.round(c.width), gh: Math.round(c.height) });
        }
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(raf); useAppStore.getState().setDrawerStage(null); };
  }, [setDrawerStage]);
  const body = shapes.find(s => s.id === edit.shapeId), cfg = drawerConfigOf(body);
  // Parça seçilince kartı (3. adım) kılavuz sütununda görünür yere gelir.
  const selNow = body && cfg ? selectedDrawerSlot({ ...useAppStore.getState(), shapes, virtualFaces, backGroups, selectedPanelRow }) : null;
  useEffect(() => {
    const g = guideRef.current, el = g?.querySelector('[data-drawer-step3]') as HTMLElement | null;
    if (!g || !el || !selNow) return;
    const top = el.getBoundingClientRect().top - g.getBoundingClientRect().top + g.scrollTop - 8;
    g.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }, [selNow]);
  if (!body || !cfg) return <div ref={root} />;
  const st = { ...useAppStore.getState(), shapes, virtualFaces, backGroups, selectedPanelRow };
  const sel = selectedDrawerSlot(st);
  const p = body.parameters as Record<string, number>, size = { w: p.width || 500, h: p.height || 150, d: drawerBoxDepthOf(body) || 450 };
  const allowed = drawerSlotsOf(cfg), standIn = drawerDoorStandIn(cfg);
  const busy = closing || !!engineBusy, metal = cfg.type === 'metal';
  const close = async (save: boolean) => { if (closing) return; setClosing(true); try { await closeDrawerWorkshop(save); } finally { setClosing(false); } };
  const pick = (s: DrawerSlot) => {
    if (s === 'door' && standIn && sel !== s) setDrawerDoorShown(true);   // temsili kapak seçilince görünür olur
    if (!drawerSlotOn(cfg, s)) setDrawerSlotOn(s, true); else selectDrawerSlot(sel === s ? null : s);
  };
  const guide: [string, string] = engineBusy ? ['Building the box…', 'one moment']
    : sel === 'door' && standIn ? ['The door is only a stand-in', 'It shows where the cabinet’s door will be — set how far it goes past the box in step 3']
    : sel ? [`${drawerSlotLabel(cfg, sel)} — selected`, 'Change it in step 3 — or use Resize, Move and Draw in the picture']
      : ['Click a part in the picture', 'or pick it in step 2 — then change it'];
  return (
    <div ref={root} data-drawer-editor className="flex flex-col" style={{ fontFamily: UI_FONT, height: height || 640 }} onMouseLeave={() => setHint(null)}>
      <div className="shrink-0 h-[42px] pl-3 pr-2 flex items-center gap-2 bg-[#f7f4ef] border-b border-[#e6dfd5]" data-drawer-bar>
        <span className="w-[7px] h-[7px] rounded-full bg-[#ea580c]" />
        <span className="text-[10.5px] font-bold tracking-[0.08em] text-stone-700">DRAWER BOX</span>
        <input type="text" value={edit.name} spellCheck={false} placeholder="Name" data-drawer-name onChange={e => renameDrawerWorkshop(e.target.value)} onClick={stop}
          title="Name of this drawer box in the library" className="yago-field yago-field-text h-[26px] rounded-[6px] px-2 ring-1 ring-[#e3ddd4] bg-white"
          style={{ ...FIELD_INPUT, width: 200, textAlign: 'left', fontFamily: UI_FONT }} />
        <span className="flex-1" />
        <button type="button" data-drawer-save disabled={busy} onClick={() => void close(true)} title="Save this drawer box to the library and close"
          className="h-[28px] px-3 rounded-[7px] bg-[#292524] hover:bg-[#44403c] disabled:opacity-50 disabled:pointer-events-none text-white text-[11.5px] font-semibold flex items-center gap-1 transition-colors"><Check size={12} strokeWidth={2.8} />Save &amp; close</button>
        <button type="button" data-drawer-discard disabled={busy} onClick={() => void close(false)} title="Close without saving"
          className="h-[28px] px-2.5 rounded-[7px] text-[11.5px] font-medium text-stone-500 hover:text-stone-900 hover:bg-[#ece7e0] disabled:opacity-50 disabled:pointer-events-none transition-colors">Discard</button>
      </div>
      <div className="flex-1 min-h-0 flex">
        {/* SAHNE: 3B tuval bu yuvanın tam üstüne oturur (DraftViewport). */}
        <div className="flex-1 min-w-0 flex flex-col p-2 pr-1.5 gap-1.5">
          <div className="shrink-0 h-[26px] flex items-center gap-2 px-1">
            <span className="text-[11px] font-semibold text-stone-600">Picture of the box</span>
            <span className="yago-hint min-w-0 truncate">click a part · drag to turn · wheel to zoom</span>
            <span className="flex-1" />
            {cfg.door.on && standIn && (
              <button type="button" data-drawer-door-toggle aria-pressed={drawerDoorShown} onClick={() => setDrawerDoorShown(!drawerDoorShown)}
                title={drawerDoorShown ? 'Hide the stand-in door' : 'Show where the cabinet’s door will be — a green stand-in outside the box, not a part of it'}
                className={`h-[24px] px-2 rounded-[6px] ring-1 ring-[#ddd6cc] text-[11px] font-semibold flex items-center gap-1.5 transition-colors ${drawerDoorShown ? 'bg-white text-stone-600 hover:text-stone-900' : 'bg-[#292524] text-white ring-[#292524]'}`}>
                {drawerDoorShown ? <Eye size={12} strokeWidth={2} /> : <EyeOff size={12} strokeWidth={2} />}{drawerDoorShown ? 'Hide the door' : 'Show the door'}
              </button>
            )}
          </div>
          <div ref={stageRef} data-drawer-stage className="flex-1 min-h-0 rounded-[9px] bg-[#fdfcfa] ring-1 ring-[#ddd6cc]" />
        </div>
        {/* KILAVUZ: yukarıdan aşağı üç adım. */}
        <div ref={guideRef} data-drawer-guide className="shrink-0 overflow-y-auto custom-scrollbar border-l border-[#e6dfd5] bg-[#faf8f4]" style={{ width: DRAWER_GUIDE_W }}>
          <div className="p-2 flex flex-col gap-2.5">
          <div className={`rounded-[9px] px-2.5 py-2 flex items-center gap-2 ${sel ? 'bg-[#fff7f0] ring-1 ring-[#f3dcc8]' : 'bg-white ring-1 ring-[#e3ddd4]'}`} data-drawer-guide-now>
            <span className={`shrink-0 w-[22px] h-[22px] rounded-full flex items-center justify-center ${engineBusy ? 'bg-stone-200 text-stone-500' : 'bg-[#ea580c] text-white'}`}><MousePointerClick size={12} strokeWidth={2.2} /></span>
            <span className="min-w-0 flex flex-col"><span className="text-[12.5px] font-semibold text-stone-900">{guide[0]}</span><span className="text-[11px] leading-[1.3] text-stone-500">{guide[1]}</span></span>
          </div>
          <QbSection title="1 · Box" sub={DRAWER_TYPE_SUB[cfg.type].toLowerCase()}>
            <DrawerTypeCards value={cfg.type} onPick={setDrawerType} />
            <div className={`${DRAWER_BLOCK} pt-2`}>Kind of drawer</div>
            <div data-drawer-kinds><Segmented active={cfg.kind} onPick={k => setDrawerKind(k as DrawerBoxKind)} height={30}
              items={DRAWER_KINDS.map(k => ({ key: k, label: DRAWER_KIND_LABEL[k], title: `${DRAWER_KIND_LABEL[k]} — ${DRAWER_KIND_SUB[k]}` }))} /></div>
            <div className="yago-hint px-0.5 pt-1">{DRAWER_KIND_LABEL[cfg.kind]}: {DRAWER_KIND_SUB[cfg.kind]}.</div>
            {cfg.kind === 'sink' && <DrawerNotchBlock cfg={cfg} size={{ w: size.w, d: size.d }} num={num} />}
            <div className={`${DRAWER_BLOCK} pt-2`}>Sample size</div>
            <div className="grid grid-cols-3 gap-x-1" style={QB_CELL_ROW}>
              {num('Wide', 'sw', size.w, v => void setDrawerSize({ w: v }), false, 60)}
              {num('High', 'sh', size.h, v => void setDrawerSize({ h: v }), false, 30)}
              {num('Deep', 'sd', size.d, v => void setDrawerSize({ d: v }), false, 60)}
            </div>
            <div className="yago-hint px-0.5 pt-1">Only to try it out: in a cabinet the box takes its size from the drawer opening.</div>
          </QbSection>
          <QbSection title="2 · Parts" sub="click one to change it · dashed = not in the box">
            <div className="grid grid-cols-3 gap-1.5" data-drawer-chips>
              {allowed.map(s => {
                const on = drawerSlotOn(cfg, s), cur = sel === s;
                return (
                  <button key={s} type="button" data-drawer-chip={s} data-on={on ? '' : undefined} aria-pressed={cur} onClick={e => { stop(e); pick(s); }}
                    onMouseEnter={() => setDrawerHover(s)} onMouseLeave={() => setDrawerHover(null)} title={on ? `${drawerSlotLabel(cfg, s)} — click to change it` : `Add the ${drawerSlotLabel(cfg, s).toLowerCase()} to the box`}
                    className={`h-[42px] px-2 rounded-[8px] flex flex-col items-start justify-center text-left transition-[box-shadow,background-color] duration-150 ${cur ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]'
                      : on ? 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0]' : 'bg-transparent ring-1 ring-dashed ring-[#cfc6b9] hover:ring-[#ea580c]'}`}>
                    <span className={`text-[11.5px] font-semibold ${cur ? 'text-[#9a3412]' : on ? 'text-stone-800' : 'text-stone-500'}`}>{drawerSlotLabel(cfg, s)}</span>
                    <span className={`text-[10px] ${on ? 'text-stone-500' : 'text-[#c2410c] font-semibold'}`}>{on ? `${fmt1(drawerSlotThickness(cfg, s))} mm` : '+ add'}</span>
                  </button>
                );
              })}
            </div>
            {metal && <div className="yago-hint px-0.5 pt-1.5">A metal box has only a wooden back and bottom — the grey sides are the metal rails.</div>}
          </QbSection>
          {sel ? (
            <div data-drawer-step3>
              <div className="px-1 pb-1 text-[10.5px] font-bold tracking-[0.06em] text-stone-500">3 · {drawerSlotLabel(cfg, sel).toUpperCase()}</div>
              <DrawerPartCard key={sel} slot={sel} cfg={cfg} bodyId={body.id} />
            </div>
          ) : (
            <div className="rounded-[9px] ring-1 ring-dashed ring-[#d9d0c3] px-2.5 py-3 text-[11.5px] leading-[1.4] text-stone-500" data-drawer-step3="empty">
              <span className="font-semibold text-stone-700">3 · The part you click</span> shows up here: its thickness, how it joins, and Resize · Move · Draw.
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}


/** KASA LİSTESİ + yeni kasa (tip seçimi). Atölye açıkken yerini düzenleyici alır. */
function DrawerBoxesPanel() {
  const { drawerBoxes, drawerEdit } = useStoreFields('drawerBoxes', 'drawerEdit');
  const [picking, setPicking] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  if (drawerEdit) return <DrawerBoxEditor edit={drawerEdit} />;
  const open = async (target: { boxId: string } | { type: DrawerBoxType }) => {
    if (opening) return;
    setOpening('boxId' in target ? target.boxId : target.type);
    try { await openDrawerWorkshop(target); } finally { setOpening(null); setPicking(false); }
  };
  const showTypes = picking || !drawerBoxes.length;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-drawer-boxes>
      <QbSection title="Drawer boxes" sub={drawerBoxes.length ? 'the boxes you can put behind a drawer front' : undefined}
        trailing={drawerBoxes.length ? <CardAction compact icon={picking ? ArrowLeft : Plus} label={picking ? 'Back' : 'New'} title={picking ? 'Back to the list' : 'New drawer box'} onClick={() => setPicking(x => !x)} /> : null}>
        {showTypes ? (
          <div className="flex flex-col gap-1.5">
            <div className="px-1 pt-0.5 text-[12px] font-semibold text-stone-800">{opening ? 'Opening the workshop…' : 'What kind of box is it?'}</div>
            <div className={opening ? 'opacity-60 pointer-events-none' : ''}><DrawerTypeCards value={null} big onPick={t => void open({ type: t })} /></div>
            <div className="yago-hint px-1">The box opens in its own simple scene: place the left side, right side, front, back and bottom, then resize or shape any part. Your scene comes back when you close it.</div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {drawerBoxes.map(bx => (
              <div key={bx.id} data-drawer-row={bx.id} className={`yago-cell w-full min-w-0 h-[46px] pl-1.5 pr-1 flex items-center gap-2 ${opening === bx.id ? 'opacity-60' : ''}`}>
                <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 58, height: 36 }}><DrawerBoxArt cfg={normalizeDrawerConfig(bx.config)} /></div>
                <button type="button" onClick={() => void open({ boxId: bx.id })} title="Open this drawer box in the workshop" className="min-w-0 flex-1 flex flex-col items-start text-left">
                  <span className="max-w-full truncate text-[12px] font-semibold text-stone-800">{bx.name}</span>
                  <span className={`max-w-full truncate ${MUTED}`}>{DRAWER_TYPE_LABEL[bx.config.type]} · {drawerSummary(normalizeDrawerConfig(bx.config))} · {fmt1(bx.size.w)} × {fmt1(bx.size.h)} × {fmt1(bx.size.d)}</span>
                </button>
                <button type="button" title="Edit in the workshop" onClick={() => void open({ boxId: bx.id })} className={ICON_BTN}><Pencil size={12} strokeWidth={1.9} /></button>
                <button type="button" title="Duplicate" onClick={() => void duplicateDrawerBox(bx.id)} className={ICON_BTN}><Copy size={12} strokeWidth={1.9} /></button>
                <button type="button" title="Delete" onClick={() => void deleteDrawerBox(bx.id)} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
              </div>
            ))}
          </div>
        )}
      </QbSection>
    </div>
  );
}
/* ═════════════════════════════════ ÇEKMECE RAYLARI ═════════════════════════════════
   Ray = ray AİLESİ (çekirdek: DrawerService 6. bölüm). Düzenleyici yukarıdan aşağı beş numaralı adım — her adım bir resim + o resimdeki
   harfli ölçüler: 1 tip (ahşap kasa / metal yanak) · 2 boylar · 3 model (DWG / STL → çevir → SIFIR NOKTASI modelde tıklanır) · 4 kasa raya
   nasıl oturur (yan kesit + ön kesit, A…G) · 5 dolabın yan paneline delikler (yandan bakış: kapak kesidi, ray, kasa; resme tık ya da "+").
   Aynı yan kesit resmi çekmece yerleştirme akışında (DrawerFitPanel) gerçek dolabın ölçüleriyle çizilir. */
const RL = {
  panel: '#f7f2e8', panelLine: '#d9cfbe', back: '#e6dac6', door: '#0d9488', rail: '#b7bec6', railLine: '#727a83', ink: '#57534e', mute: '#a39b91',
  dim: '#8f877c', sel: '#ea580c', hole: '#2b2622', box: '#f1e7d3', boxLine: '#8a8073', metal: '#dfe3e7', metalLine: '#8b939b',
} as const;
/** Yan kesitin modeli (mm). x = kapağın İÇ yüzünden arkaya · y = rayın sıfır noktasından yukarı. */
interface SideModel {
  type: DrawerRailType; doorT: number; doorLo: number; doorHi: number; setback: number; L: number; railLo: number; railHi: number;
  lift: number; H: number; d: number; grooveStart: number; bottomShorter: number; backAt: number | null; backT: number; panelLo: number; panelHi: number; depth: number;
}
interface SideDim { key: string; letter: string; text: string; dir: 'h' | 'v'; a: number; b: number; at: number }
const LetterBadge = ({ letter, on }: { letter: string; on?: boolean }) => (
  <span className={`shrink-0 inline-flex items-center justify-center w-[16px] h-[16px] rounded-full text-[9.5px] font-bold leading-none text-white ${on ? 'bg-[#ea580c]' : 'bg-[#44403c]'}`}>{letter}</span>
);
/** Resimdeki ölçü etiketi: harf rozeti + değer. */
function dimTag(x: number, y: number, letter: string, text: string, on: boolean, anchor: 'middle' | 'start' | 'end' = 'middle') {
  const w = 16 + text.length * 5.6, x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  return (
    <g fontFamily="Inter, system-ui, sans-serif">
      <rect x={x0 - 3} y={y - 9} width={w + 6} height={18} rx={9} fill="#fffdf9" stroke={on ? RL.sel : '#e3dcd1'} strokeWidth={on ? 1.2 : 0.8} />
      <circle cx={x0 + 6} cy={y} r={6.5} fill={on ? RL.sel : '#44403c'} />
      <text x={x0 + 6} y={y + 3.2} textAnchor="middle" fontSize={8.5} fontWeight={700} fill="#fff">{letter}</text>
      <text x={x0 + 16} y={y + 3.5} fontSize={10} fontWeight={600} fill={on ? '#9a3412' : RL.ink} style={{ fontVariantNumeric: 'tabular-nums' }}>{text}</text>
    </g>
  );
}
/** YAN KESİT (ölçekli): dolabın yan paneli (arkada), kapak kesidi (solda), ray, kasa, arkalık, delikler, sıfır noktası, harfli ölçüler.
 *  `onAddHole` verilirse resme tık o noktaya delik ekler (sıfır noktasına göre mm, 1 mm'ye yuvarlanır). */
function RailSideView({ m, dims = [], hint = null, holes = [], selHole = null, onSelectHole, onAddHole, maxH = 240, labels = true }: {
  m: SideModel; dims?: SideDim[]; hint?: string | null; holes?: RailHole[]; selHole?: string | null; onSelectHole?: (id: string) => void;
  onAddHole?: (z: number, y: number) => void; maxH?: number; labels?: boolean;
}) {
  const uid = React.useId().replace(/:/g, ''), svg = useRef<SVGSVGElement>(null);
  const VW = 500, PL = 40, PR = 14, PT = 16, PB = 36;
  const xa = -m.doorT - 4, xb = Math.max(m.depth, m.setback + m.L, m.d) + 4;
  const ya = Math.min(m.panelLo, m.doorLo, m.railLo, m.lift, ...holes.map(h => h.y - h.diameter)), yb = Math.max(m.panelHi, m.doorHi, m.lift + m.H, m.railHi, ...holes.map(h => h.y + h.diameter));
  const k = Math.min((VW - PL - PR) / Math.max(1, xb - xa), (maxH - PT - PB) / Math.max(1, yb - ya));
  const VH = Math.round((yb - ya) * k + PT + PB), ox = PL + ((VW - PL - PR) - (xb - xa) * k) / 2;
  const X = (x: number) => ox + (x - xa) * k, Y = (y: number) => PT + (yb - y) * k;
  const bx = (x0: number, x1: number, y0: number, y1: number) => ({ x: X(Math.min(x0, x1)), y: Y(Math.max(y0, y1)), width: Math.abs(x1 - x0) * k, height: Math.abs(y1 - y0) * k });
  const click = (e: React.MouseEvent) => {
    if (!onAddHole || !svg.current) return;
    const r = svg.current.getBoundingClientRect(), px = ((e.clientX - r.left) * VW) / r.width, py = ((e.clientY - r.top) * VH) / r.height;
    const z = Math.round((px - ox) / k + xa - m.setback), y = Math.round(yb - (py - PT) / k);
    if (z < 0 || z > m.L || y < m.panelLo || y > m.panelHi) return;
    onAddHole(z, y);
  };
  const metal = m.type === 'metal', bt = Math.min(16, m.H * 0.3);
  const dimEl = (d: SideDim) => {
    const on = hint === d.key, c = on ? RL.sel : RL.dim, sw = on ? 1.4 : 0.9;
    // Ok uçları: çizgi bir parça gibi değil ölçü gibi okunsun (dar aralıkta çizilmez).
    const head = (x: number, y: number, dx: number, dy: number) => <path d={`M${x} ${y} l${dx * 6 - dy * 2.6} ${dy * 6 + dx * 2.6} l${dy * 5.2} ${-dx * 5.2} z`} fill={c} />;
    if (d.dir === 'h') {
      const x0 = X(d.a), x1 = X(d.b), y = Y(d.at);
      return (
        <g key={d.key}>
          {Math.abs(x1 - x0) >= 18 && <>{head(Math.min(x0, x1), y, 1, 0)}{head(Math.max(x0, x1), y, -1, 0)}</>}
          <line x1={x0} y1={y - 5} x2={x0} y2={y + 5} stroke={c} strokeWidth={sw} /><line x1={x1} y1={y - 5} x2={x1} y2={y + 5} stroke={c} strokeWidth={sw} />
          <line x1={Math.min(x0, x1) - (Math.abs(x1 - x0) < 14 ? 8 : 0)} y1={y} x2={Math.max(x0, x1) + (Math.abs(x1 - x0) < 14 ? 8 : 0)} y2={y} stroke={c} strokeWidth={sw} />
          {dimTag((x0 + x1) / 2, y + 14, d.letter, d.text, on)}
        </g>
      );
    }
    const y0 = Y(d.a), y1 = Y(d.b), x = X(d.at);
    return (
      <g key={d.key}>
        {Math.abs(y1 - y0) >= 18 && <>{head(x, Math.min(y0, y1), 0, 1)}{head(x, Math.max(y0, y1), 0, -1)}</>}
        <line x1={x - 5} y1={y0} x2={x + 5} y2={y0} stroke={c} strokeWidth={sw} /><line x1={x - 5} y1={y1} x2={x + 5} y2={y1} stroke={c} strokeWidth={sw} />
        <line x1={x} y1={Math.min(y0, y1) - (Math.abs(y1 - y0) < 14 ? 8 : 0)} x2={x} y2={Math.max(y0, y1) + (Math.abs(y1 - y0) < 14 ? 8 : 0)} stroke={c} strokeWidth={sw} />
        {dimTag(x - 8, (y0 + y1) / 2, d.letter, d.text, on, 'end')}
      </g>
    );
  };
  const zx = X(m.setback), zy = Y(0);
  return (
    <svg ref={svg} viewBox={`0 0 ${VW} ${VH}`} className="block w-full rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#e9e4dd]" style={{ cursor: onAddHole ? 'crosshair' : 'default' }} onClick={click} data-rail-side>
      <defs>
        <pattern id={`dh${uid}`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1={0} y1={0} x2={0} y2={5} stroke={RL.door} strokeWidth={1.1} strokeOpacity={0.55} /></pattern>
      </defs>
      {/* dolabın yan paneli (bakılan yüz) + arkalık */}
      <rect {...bx(0, m.depth, m.panelLo, m.panelHi)} fill={RL.panel} stroke={RL.panelLine} strokeWidth={0.9} />
      {m.backAt != null && <rect {...bx(m.backAt, m.backAt + m.backT, m.panelLo, m.panelHi)} fill={RL.back} stroke={RL.panelLine} strokeWidth={0.9} />}
      {/* kapak kesidi */}
      <rect {...bx(-m.doorT, 0, m.doorLo, m.doorHi)} fill="#e6f4f2" stroke={RL.door} strokeWidth={1} />
      <rect {...bx(-m.doorT, 0, m.doorLo, m.doorHi)} fill={`url(#dh${uid})`} />
      {/* kasa: ahşap = yan panel + taban kanalı (kesikli) · metal = metal yanak + ahşap taban + arka dik */}
      {metal ? (
        <>
          <rect {...bx(0, m.d, m.lift, m.lift + m.H)} fill={RL.metal} stroke={RL.metalLine} strokeWidth={1} rx={1.5} />
          <rect {...bx(0, m.d - m.bottomShorter, m.lift, m.lift + bt)} fill={RL.box} stroke={RL.boxLine} strokeWidth={0.9} />
          <rect {...bx(m.d - bt, m.d, m.lift, m.lift + m.H * 0.86)} fill={RL.box} stroke={RL.boxLine} strokeWidth={0.9} />
        </>
      ) : (
        <>
          <rect {...bx(0, m.d, m.lift, m.lift + m.H)} fill={RL.box} stroke={RL.boxLine} strokeWidth={1} />
          <rect {...bx(0, m.d, m.lift + m.grooveStart, m.lift + m.grooveStart + Math.min(8, m.H * 0.2))} fill="#fbf6ea" stroke={RL.boxLine} strokeWidth={0.7} strokeDasharray="3 2" />
        </>
      )}
      {/* ray */}
      <rect {...bx(m.setback, m.setback + m.L, m.railLo, m.railHi)} fill={RL.rail} stroke={RL.railLine} strokeWidth={1} rx={1.5} />
      {/* delikler */}
      {holes.map((h, i) => {
        const on = h.id === selHole, cx = X(m.setback + h.z), cy = Y(h.y), r = Math.max(3, (h.diameter / 2) * k);
        return (
          <g key={h.id} onClick={e => { e.stopPropagation(); onSelectHole?.(h.id); }} style={{ cursor: onSelectHole ? 'pointer' : 'default' }}>
            <circle cx={cx} cy={cy} r={r + 5} fill="transparent" />
            <circle cx={cx} cy={cy} r={r} fill={on ? '#fff1e6' : '#ffffff'} stroke={on ? RL.sel : RL.hole} strokeWidth={on ? 1.8 : 1.2} />
            <line x1={cx - r - 2} y1={cy} x2={cx + r + 2} y2={cy} stroke={on ? RL.sel : RL.hole} strokeWidth={0.6} /><line x1={cx} y1={cy - r - 2} x2={cx} y2={cy + r + 2} stroke={on ? RL.sel : RL.hole} strokeWidth={0.6} />
            <text x={cx} y={cy - r - 4} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={on ? RL.sel : RL.ink} fontFamily="Inter, system-ui, sans-serif">{i + 1}</text>
          </g>
        );
      })}
      {/* sıfır noktası */}
      <g pointerEvents="none">
        <circle cx={zx} cy={zy} r={5.5} fill="#fff" stroke={RL.sel} strokeWidth={1.4} /><line x1={zx - 9} y1={zy} x2={zx + 9} y2={zy} stroke={RL.sel} strokeWidth={1} /><line x1={zx} y1={zy - 9} x2={zx} y2={zy + 9} stroke={RL.sel} strokeWidth={1} />
      </g>
      {dims.map(dimEl)}
      {labels && (
        <g fontFamily="Inter, system-ui, sans-serif" fontSize={8.5} fontWeight={600} fill={RL.mute} pointerEvents="none" style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          <text x={X(-m.doorT / 2)} y={PT - 5} textAnchor="middle" fill={RL.door}>door</text>
          <text x={X(m.depth) - 4} y={Y(m.panelHi) + 11} textAnchor="end">cabinet side</text>
          <text x={X(Math.min(m.d, m.setback + m.L) / 2)} y={Y(m.lift + m.H) + 12} textAnchor="middle" fill={RL.boxLine}>drawer box</text>
          <text x={X(m.setback) + 12} y={Y(m.railLo) + 10} fill="#4b5259">rail</text>
        </g>
      )}
    </svg>
  );
}
/** ÖN KESİT (şematik, ölçeksiz): kasa ile dolabın yanları arasındaki boşluklar. Ahşap: E yan boşluk · F taban kanalının başlangıcı.
 *  Metal: E taban ↔ yan · F arka dik ↔ yan. Sol taraf ölçülü, sağ taraf aynası. */
function RailFrontGlyph({ rail, hint }: { rail: DrawerRail; hint: string | null }) {
  const W = 500, H = 140, metal = rail.type === 'metal';
  const half = metal ? (
    <>
      <rect x={58} y={96} width={34} height={14} fill={RL.rail} stroke={RL.railLine} strokeWidth={1} rx={1.5} />
      <path d="M61 32 h30 v70 h-30 z M67 38 v58 h18 v-58 z" fill={RL.metal} stroke={RL.metalLine} strokeWidth={1} fillRule="evenodd" />
      <rect x={112} y={36} width={138} height={52} fill="#fbf6ea" stroke={RL.boxLine} strokeWidth={0.8} strokeDasharray="4 3" />
      <rect x={96} y={88} width={154} height={12} fill={RL.box} stroke={RL.boxLine} strokeWidth={1} />
    </>
  ) : (
    <>
      <rect x={58} y={108} width={68} height={6} fill={RL.rail} stroke={RL.railLine} strokeWidth={0.9} />
      <rect x={100} y={88} width={24} height={20} fill={RL.rail} stroke={RL.railLine} strokeWidth={1} rx={1.5} />
      <rect x={80} y={30} width={16} height={76} fill={RL.box} stroke={RL.boxLine} strokeWidth={1} />
      <rect x={90} y={78} width={160} height={8} fill="#fbf6ea" stroke={RL.boxLine} strokeWidth={1} />
    </>
  );
  const hd = (key: string, letter: string, text: string, x0: number, x1: number, y: number, below = false) => {
    const on = hint === key, c = on ? RL.sel : RL.dim, sw = on ? 1.4 : 0.9;
    return (
      <g key={key}>
        <line x1={x0} y1={y - 5} x2={x0} y2={y + 5} stroke={c} strokeWidth={sw} /><line x1={x1} y1={y - 5} x2={x1} y2={y + 5} stroke={c} strokeWidth={sw} /><line x1={x0} y1={y} x2={x1} y2={y} stroke={c} strokeWidth={sw} />
        {dimTag(x1 + 10, y + (below ? 0 : 0), letter, text, on, 'start')}
      </g>
    );
  };
  const vd = (key: string, letter: string, text: string, y0: number, y1: number, x: number) => {
    const on = hint === key, c = on ? RL.sel : RL.dim, sw = on ? 1.4 : 0.9;
    return (
      <g key={key}>
        <line x1={x - 5} y1={y0} x2={x + 5} y2={y0} stroke={c} strokeWidth={sw} /><line x1={x - 5} y1={y1} x2={x + 5} y2={y1} stroke={c} strokeWidth={sw} /><line x1={x} y1={y0 - 6} x2={x} y2={y1 + 6} stroke={c} strokeWidth={sw} />
        {dimTag(x + 10, (y0 + y1) / 2, letter, text, on, 'start')}
      </g>
    );
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#e9e4dd]" data-rail-front>
      {[0, 1].map(i => (
        <g key={i} transform={i ? `translate(${W},0) scale(-1,1)` : undefined}>
          <rect x={40} y={12} width={18} height={116} fill={RL.panel} stroke={RL.panelLine} strokeWidth={1} />
          {half}
        </g>
      ))}
      <path d="M244 20 l6 8 l-6 8 l6 8 M244 100 l6 8 l-6 8 l6 8" fill="none" stroke="#c9c1b5" strokeWidth={1} />
      <g fontFamily="Inter, system-ui, sans-serif" fontSize={8.5} fontWeight={600} fill={RL.mute} style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>
        <text x={49} y={9} textAnchor="middle">side</text><text x={W - 49} y={9} textAnchor="middle">side</text>
        <text x={250} y={metal ? 66 : 62} textAnchor="middle" fill={RL.boxLine}>{metal ? 'back (behind)' : 'drawer box · seen from the front'}</text>
        {metal && <text x={250} y={122} textAnchor="middle" fill={RL.boxLine}>bottom · seen from the front</text>}
      </g>
      {metal ? (
        <>
          {hd('bottomGap', 'E', fmt1(rail.bottomGap), 58, 96, 120)}
          {hd('backGap', 'F', fmt1(rail.backGap), 58, 112, 24)}
        </>
      ) : (
        <>
          {hd('sideGap', 'E', fmt1(rail.sideGap), 58, 80, 22)}
          {vd('grooveStart', 'F', fmt1(rail.grooveStart), 86, 106, 150)}
        </>
      )}
    </svg>
  );
}
/** Tip kartının küçük resmi: ön kesitin sol köşesi (dolabın yanı, ray, kasa). */
function RailTypeArt({ type }: { type: DrawerRailType }) {
  return (
    <svg viewBox="30 16 150 104" className="w-full h-full" preserveAspectRatio="xMidYMid meet" aria-hidden>
      <rect x={40} y={20} width={18} height={96} fill={RL.panel} stroke={RL.panelLine} strokeWidth={1.2} />
      {type === 'metal' ? (
        <>
          <rect x={58} y={96} width={34} height={14} fill={RL.rail} stroke={RL.railLine} strokeWidth={1.2} rx={1.5} />
          <path d="M61 32 h30 v70 h-30 z M67 38 v58 h18 v-58 z" fill={RL.metal} stroke={RL.metalLine} strokeWidth={1.2} fillRule="evenodd" />
          <rect x={96} y={88} width={84} height={12} fill={RL.box} stroke={RL.boxLine} strokeWidth={1.2} />
        </>
      ) : (
        <>
          <rect x={58} y={108} width={68} height={6} fill={RL.rail} stroke={RL.railLine} strokeWidth={1.1} />
          <rect x={100} y={88} width={24} height={20} fill={RL.rail} stroke={RL.railLine} strokeWidth={1.2} rx={1.5} />
          <rect x={80} y={30} width={16} height={76} fill={RL.box} stroke={RL.boxLine} strokeWidth={1.2} />
          <rect x={90} y={78} width={90} height={8} fill="#fbf6ea" stroke={RL.boxLine} strokeWidth={1.2} />
        </>
      )}
    </svg>
  );
}
const RAIL_TYPES: DrawerRailType[] = ['wood', 'metal'];
function RailTypeCards({ value, onPick }: { value: DrawerRailType | null; onPick: (t: DrawerRailType) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1.5" data-rail-types>
      {RAIL_TYPES.map(t => {
        const on = value === t;
        return (
          <button key={t} type="button" data-rail-type={t} aria-pressed={on} onClick={e => { stop(e); if (!on) onPick(t); }}
            className={`relative flex flex-col text-left rounded-[9px] p-1.5 pb-2 transition-[box-shadow,background-color] duration-150 ${on
              ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] hover:shadow-[0_3px_8px_-4px_rgba(40,30,20,0.18)]'}`} style={{ fontFamily: UI_FONT }}>
            {on && <span className="absolute top-1.5 right-1.5 w-[16px] h-[16px] rounded-full bg-[#ea580c] text-white flex items-center justify-center"><Check size={10} strokeWidth={3} /></span>}
            <div className="rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1" style={{ height: 92 }}><RailTypeArt type={t} /></div>
            <div className={`pt-1.5 px-0.5 text-[12px] font-semibold ${on ? 'text-[#9a3412]' : 'text-stone-800'}`}>{RAIL_TYPE_LABEL[t]}</div>
            <div className="px-0.5 text-[10.5px] leading-[1.3] text-stone-500">{RAIL_TYPE_SUB[t]}</div>
          </button>
        );
      })}
    </div>
  );
}

/* ───────── Ray modeli önizlemesi (3B): ray çerçevesinde — sıfır noktası orijinde, dolabın yanı x < 0'da, kapak önde (z > 0) ───────── */
function RailCamera({ L, fitKey }: { L: number; fitKey: string }) {
  const camera = useThree(s => s.camera) as THREE.PerspectiveCamera;
  const controls = useThree(s => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  useEffect(() => {
    const target = new THREE.Vector3(18, 12, -L / 2);
    camera.position.copy(target).addScaledVector(new THREE.Vector3(0.95, 0.5, 0.72).normalize(), L * 2.05);
    camera.near = Math.max(0.5, L * 0.004); camera.far = L * 60; camera.updateProjectionMatrix();
    if (controls) { controls.target.copy(target); controls.update(); } else camera.lookAt(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, !!controls]);
  return null;
}
const RAIL_TAG: React.CSSProperties = { fontFamily: UI_FONT, fontSize: 9, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 0 3px #fbfaf7, 0 0 3px #fbfaf7' };
function GhostSlab({ min, max, color, opacity }: { min: Vec3; max: Vec3; color: string; opacity: number }) {
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]], mid: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(size[0], size[1], size[2])), [size[0], size[1], size[2]]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => edges.dispose(), [edges]);
  return (
    <group position={mid}>
      <mesh raycast={() => null} renderOrder={4}><boxGeometry args={size} /><meshStandardMaterial color={color} transparent opacity={opacity} depthWrite={false} roughness={0.9} /></mesh>
      <lineSegments geometry={edges} raycast={() => null}><lineBasicMaterial color={color} transparent opacity={Math.min(1, opacity * 3.2)} /></lineSegments>
    </group>
  );
}
type ZeroHover = { p: Vec3; kind: SnapPoint['kind'] };
function RailModelScene({ geo, zero, color, zeroMode, onPickZero, R }: {
  /** çevrilmiş model (sıfır noktası uygulanmamış) */ geo: THREE.BufferGeometry; zero: Vec3; color: string; zeroMode: boolean; onPickZero: (p: Vec3) => void; R: number;
}) {
  const camera = useThree(s => s.camera), size = useThree(s => s.size), gl = useThree(s => s.gl);
  const [hover, setHover] = useState<ZeroHover | null>(null);
  const hoverRef = useRef<ZeroHover | null>(null); hoverRef.current = hover;
  useEffect(() => { if (!zeroMode) setHover(null); }, [zeroMode]);
  const cands = useMemo(() => (zeroMode ? meshSnapPoints(geo) : []), [zeroMode, geo]);
  const dots = useMemo(() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(cands.flatMap(c => c.p), 3)); return g; }, [cands]);
  useEffect(() => () => dots.dispose(), [dots]);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__railSnaps = cands.map(c => c.p);
    w.__railProject = (pt: Vec3) => { const v = new THREE.Vector3(pt[0] - zero[0], pt[1] - zero[1], pt[2] - zero[2]).project(camera); return [((v.x + 1) / 2) * size.width, ((1 - v.y) / 2) * size.height]; };
  }, [cands, camera, size, zero]);
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (!zeroMode) return;
    e.stopPropagation();
    const px = e.pointer, v = new THREE.Vector3();
    let best: ZeroHover | null = null, bestD = SNAP_PX, bestZ = Infinity;
    for (const c of cands) {
      v.set(c.p[0] - zero[0], c.p[1] - zero[1], c.p[2] - zero[2]).project(camera);
      if (v.z > 1 || v.z < -1) continue;
      const d = Math.hypot(((v.x - px.x) * size.width) / 2, ((v.y - px.y) * size.height) / 2);
      if (d < bestD - 0.5 || (d <= bestD + 0.5 && v.z < bestZ)) { best = { p: c.p, kind: c.kind }; bestD = Math.min(bestD, d); bestZ = v.z; }
    }
    setHover(best);
  };
  const pick = (e: ThreeEvent<MouseEvent>) => { if (!zeroMode) return; e.stopPropagation(); const h = hoverRef.current; if (h) onPickZero(h.p); };
  return (
    <group position={[-zero[0], -zero[1], -zero[2]]}>
      <mesh geometry={geo} castShadow receiveShadow onPointerMove={onMove} onClick={pick}
        onPointerOver={() => { gl.domElement.style.cursor = zeroMode ? 'crosshair' : ''; }} onPointerOut={() => { gl.domElement.style.cursor = ''; }}>
        <meshStandardMaterial color={color} roughness={0.5} metalness={0.25} side={THREE.DoubleSide} />
      </mesh>
      {zeroMode && (
        <>
          <mesh onPointerMove={onMove} onClick={pick} onPointerOut={() => setHover(null)}>
            <sphereGeometry args={[R * 30, 12, 8]} /><meshBasicMaterial side={THREE.BackSide} transparent opacity={0} depthWrite={false} colorWrite={false} />
          </mesh>
          {cands.length > 0 && <points geometry={dots} renderOrder={11}><pointsMaterial size={3.2} sizeAttenuation={false} color="#8f877c" depthTest={false} transparent opacity={0.9} /></points>}
          {hover && (
            <group position={hover.p}>
              <mesh renderOrder={14}><sphereGeometry args={[Math.max(1.4, R * 0.012), 16, 12]} /><meshBasicMaterial color={SEL} depthTest={false} /></mesh>
              <Html center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}>
                <span style={{ ...RAIL_TAG, color: SEL, transform: 'translate(0,-16px)', display: 'inline-block' }}>zero here</span>
              </Html>
            </group>
          )}
        </>
      )}
    </group>
  );
}
/** Ray önizleme sahnesi. Model yoksa tipin temsili çubuğu. Hayalet yan panel + kapak: modelin hangi yöne bakması gerektiği görünür. */
function RailModelPreview({ rail, size, zeroMode, onPickZero, selHole, onSelectHole, layers }: {
  rail: DrawerRail; size: RailSize; zeroMode: boolean; onPickZero: (p: Vec3) => void; selHole: string | null; onSelectHole: (id: string | null) => void; layers: AccessoryLayer[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const [, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const onWheel = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  const ref = railModelRef(rail, size), turned = ref ? railTurnedNow(ref.modelId, ref.turn) : null;
  const zero = turned ? ref!.zero ?? railDefaultZero(turned.box) : null, env = railEnvelope(rail, size);
  const L = size.length, color = layers.find(l => l.id === rail.layerId)?.color ?? '#9aa1a8';
  const lo = Math.min(-30, env.min[1] - 20), hi = Math.max(110, env.max[1] + 30);
  const fitKey = `${size.id}|${ref?.modelId ?? ''}|${(ref?.turn ?? []).join('')}|${L}`;
  return (
    <div ref={box} onContextMenu={e => e.preventDefault()} className="relative w-full rounded-[9px] overflow-hidden ring-1 ring-[#e3ddd4]"
      style={{ height: 300, background: 'linear-gradient(180deg,#fbfaf7 0%,#f2eee7 100%)', overscrollBehavior: 'contain' }} data-rail-preview>
      <Canvas dpr={[1, 2]} shadows camera={{ position: [L, L * 0.6, L], fov: 26, near: 1, far: 20000 }} gl={{ antialias: true, alpha: true }} style={{ touchAction: 'none' }}
        onPointerMissed={() => onSelectHole(null)}>
        <RailCamera L={L} fitKey={fitKey} />
        <ambientLight intensity={0.55} />
        <hemisphereLight args={['#ffffff', '#d8d1c6', 0.95]} />
        <directionalLight position={[L * 1.2, L * 2, L * 1.1]} intensity={0.75} castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-L} shadow-camera-right={L} shadow-camera-top={L} shadow-camera-bottom={-L} shadow-camera-near={0.5} shadow-camera-far={L * 8} shadow-bias={-0.0004} />
        <directionalLight position={[-L, L * 0.8, -L]} intensity={0.35} />
        {/* dolabın yan paneli (x < 0) · kapak (sıfır noktasının önünde) */}
        <GhostSlab min={[-18, lo, -L - 46]} max={[0, hi, rail.setback]} color="#c9a877" opacity={0.2} />
        <GhostSlab min={[-18, lo, rail.setback]} max={[150, hi, rail.setback + 18]} color={RL.door} opacity={0.13} />
        {turned && zero ? (
          <group scale={[1, 1, ref!.scaleZ]}>
            <RailModelScene geo={turned.geo} zero={zero} color={color} zeroMode={zeroMode && ref!.own} onPickZero={onPickZero} R={L} />
          </group>
        ) : (
          <GhostSlab min={env.min as Vec3} max={env.max as Vec3} color="#7d858d" opacity={0.32} />
        )}
        {size.holes.map(h => <HoleGlyph key={h.id} at={{ center: [0, h.y, -h.z], dir: [-1, 0, 0], radius: h.diameter / 2, depth: h.depth }} selected={h.id === selHole} onClick={() => onSelectHole(h.id)} />)}
        <OriginMark len={Math.max(26, L * 0.09)} />
        <Html position={[-9, hi, -L / 2]} center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}><span style={{ ...RAIL_TAG, color: '#a07f4c', transform: 'translate(0,-10px)', display: 'inline-block' }}>cabinet side</span></Html>
        <Html position={[90, hi, rail.setback + 9]} center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}><span style={{ ...RAIL_TAG, color: RL.door, transform: 'translate(0,-10px)', display: 'inline-block' }}>door · front</span></Html>
        <Html position={[40, lo, -L - 30]} center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}><span style={{ ...RAIL_TAG, color: '#8a8378' }}>back</span></Html>
        <OrbitControls makeDefault enablePan screenSpacePanning panSpeed={0.9} enableDamping dampingFactor={0.12} minDistance={L * 0.3} maxDistance={L * 8}
          mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }} />
        <GizmoHelper alignment="bottom-right" margin={[38, 38]}><MiniTriad /></GizmoHelper>
      </Canvas>
      <div className="absolute left-2.5 bottom-2 flex items-center gap-1.5" style={HUD}>
        <span className="font-semibold text-stone-500">{fmt1(L)} mm</span><span>·</span>
        <span>{!ref ? 'no model — a plain bar is shown' : ref.own ? `${fmt1(env.max[0] - env.min[0])} × ${fmt1(env.max[1] - env.min[1])} × ${fmt1(env.max[2] - env.min[2])}` : 'model borrowed from another length, stretched'}</span>
      </div>
      {zeroMode && ref?.own && (
        <div className="absolute left-1/2 top-2 -translate-x-1/2 h-[24px] px-3 rounded-full bg-[#292524] text-white text-[10.5px] font-semibold flex items-center gap-1.5" style={{ fontFamily: UI_FONT }}>
          <Crosshair size={12} strokeWidth={2.2} />Click the point on the rail that touches the cabinet side at the front · Esc
        </div>
      )}
      {ref && !turned && <div className="absolute inset-0 flex items-center justify-center text-[11px] text-stone-400" style={{ fontFamily: UI_FONT }}>Loading…</div>}
    </div>
  );
}

/* ───────── Ray düzenleyici ───────── */
const STEP_NO = ({ n }: { n: number }) => <span className="shrink-0 inline-flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[#292524] text-white text-[10.5px] font-bold">{n}</span>;
/** Numaralı adım kutusu: başlıkta adım numarası + ne yapılacağı tek satır. */
function StepBox({ n, title, sub, trailing, children, tag }: { n: number; title: string; sub?: string; trailing?: React.ReactNode; children: React.ReactNode; tag?: string }) {
  return (
    <div className="rounded-[10px] ring-1 ring-[#ddd6cc] bg-white overflow-hidden shadow-[0_1px_2px_rgba(40,30,20,0.04)]" data-step={tag ?? n}>
      <div className="flex items-center gap-2 pl-2 pr-1.5 min-h-[36px] py-1 bg-[#f1ede6] border-b border-[#e3dcd1]">
        <STEP_NO n={n} />
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-semibold text-stone-800 leading-tight">{title}</div>
          {sub && <div className="text-[10.5px] text-stone-500 leading-tight truncate">{sub}</div>}
        </div>
        {trailing}
      </div>
      <div className="p-1.5">{children}</div>
    </div>
  );
}
/** Harfli ölçü hücresi: resimdeki harf + düz yazı + sayı. Üzerine gelince resimde o ölçü turuncu yanar. */
function LetterCell({ letter, label, k, value, min = 0, hint, onHint, onCommit, title }: {
  letter: string; label: string; k: string; value: number; min?: number; hint: string | null; onHint: (k: string | null) => void; onCommit: (v: number) => void; title?: string;
}) {
  const on = hint === k;
  return (
    <div title={title} onClick={stop} onMouseEnter={() => onHint(k)} onFocusCapture={() => onHint(k)} onBlurCapture={() => onHint(null)}
      onMouseLeave={e => { if (!(e.currentTarget as HTMLElement).contains(document.activeElement)) onHint(null); }} data-rail-cell={k}
      className={`yago-cell min-w-0 h-[30px] pl-1.5 pr-1 flex items-center gap-1.5 ${on ? 'is-accent' : ''}`}>
      <LetterBadge letter={letter} on={on} />
      <span className={`flex-1 min-w-0 truncate text-[11px] font-medium ${on ? 'text-orange-700' : 'text-stone-600'}`}>{label}</span>
      <QbNum value={value} min={min} w={40} onCommit={onCommit} />{unitTxt('mm')}
    </div>
  );
}
/** Şematik yan kesit (ölçeksiz — küçük boşluklar görünsün diye büyütülmüş) + ray ayarlarının harfleri. */
function railSchematic(rail: DrawerRail): { m: SideModel; dims: SideDim[] } {
  const metal = rail.type === 'metal', L = 300, setback = 16, lift = 18, H = 92, d = L - 30, safety = 30;
  const m: SideModel = {
    type: rail.type, doorT: 18, doorLo: -44, doorHi: 136, setback, L, railLo: 0, railHi: metal ? 30 : 24, lift, H, d, grooveStart: 14, bottomShorter: metal ? 26 : 0,
    backAt: setback + L + safety, backT: 10, panelLo: -44, panelHi: 136, depth: setback + L + safety + 10,
  };
  const dims: SideDim[] = [
    { key: 'setback', letter: 'A', text: fmt1(rail.setback), dir: 'h', a: 0, b: setback, at: -16 },
    { key: 'lift', letter: 'B', text: fmt1(rail.lift), dir: 'v', a: 0, b: lift, at: d + 14 },
    { key: 'boxShorter', letter: 'C', text: fmt1(rail.boxShorter), dir: 'h', a: d, b: setback + L, at: lift + 62 },
    { key: 'safety', letter: 'D', text: fmt1(rail.safety), dir: 'h', a: setback + L, b: setback + L + safety, at: -16 },
  ];
  if (metal) dims.push({ key: 'bottomShorter', letter: 'G', text: fmt1(rail.bottomShorter), dir: 'h', a: d - 26, b: d, at: lift + 30 });
  return { m, dims };
}
/** Ölçekli yan kesit — bir boyun delikleri için (yalnız rayın çevresi). */
function railHoleModel(rail: DrawerRail, size: RailSize): SideModel {
  const env = railEnvelope(rail, size), L = size.length, H = 110;
  const lo = Math.min(-26, env.min[1] - 12, ...size.holes.map(h => h.y - 14)), hi = Math.max(rail.lift + H + 14, env.max[1] + 12, ...size.holes.map(h => h.y + 14));
  return {
    type: rail.type, doorT: 18, doorLo: lo, doorHi: hi, setback: rail.setback, L, railLo: env.min[1], railHi: env.max[1], lift: rail.lift, H, d: Math.max(40, L - rail.boxShorter),
    grooveStart: rail.grooveStart, bottomShorter: rail.bottomShorter, backAt: rail.setback + L + rail.safety, backT: 8, panelLo: lo, panelHi: hi, depth: rail.setback + L + rail.safety + 8,
  };
}
const RAIL_SAMPLE_LW = 564;   // örnek: 600 mm dolap, 18 mm yanlar
function RailHoleRow({ hole, index, setback, selected, onSelect, onChange, onRemove }: {
  hole: RailHole; index: number; setback: number; selected: boolean; onSelect: () => void; onChange: (p: Partial<RailHole>) => void; onRemove: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (selected) ref.current?.scrollIntoView({ block: 'nearest' }); }, [selected]);
  const num = (v: number, on: (v: number) => void, min = -1000) => <QbNum value={v} min={min} w={38} onCommit={on} />;
  return (
    <div ref={ref} onClick={e => { stop(e); onSelect(); }} data-rail-hole={hole.id}
      className={`relative h-[30px] pl-2 pr-1 flex items-center gap-[6px] rounded-[8px] ring-1 cursor-pointer transition-colors duration-150 ${selected ? 'bg-[#fbf9f6] ring-[#d4cdc3]' : 'bg-white ring-[#e6e1d9] hover:ring-[#cfc7bc]'}`}>
      {selected && <span className={ROW_SEL_BAR} />}
      <span className={`shrink-0 w-[14px] text-[11px] font-semibold tabular-nums ${selected ? 'text-stone-700' : 'text-stone-400'}`}>{index + 1}</span>
      <Mini label="Back" title={`From the zero point towards the back (mm) — ${fmt1(hole.z + setback)} mm from the door's inner face`}>{num(hole.z, v => onChange({ z: v }), 0)}</Mini>
      <Mini label="Up" title="Above the zero point (mm); a minus value is below it">{num(hole.y, v => onChange({ y: v }))}</Mini>
      <span className="w-px h-3.5 bg-[#e6e0d6] shrink-0" />
      <Mini label="Ø" title="Hole diameter (mm)">{num(hole.diameter, v => onChange({ diameter: Math.max(0.5, v) }), 0.5)}</Mini>
      <Mini label="Depth" title="How deep the hole goes into the cabinet side (mm)">{num(hole.depth, v => onChange({ depth: Math.max(0.5, v) }), 0.5)}</Mini>
      <span className="flex-1 min-w-0 truncate text-right text-[10px] text-stone-400 tabular-nums" title="From the door's inner face">{fmt1(hole.z + setback)} from door</span>
      <button type="button" title="Remove this hole" onClick={e => { stop(e); onRemove(); }}
        className="shrink-0 w-[22px] h-[22px] rounded-md flex items-center justify-center text-stone-400 hover:bg-red-50 hover:text-red-500 transition-colors"><Trash2 size={12} strokeWidth={2} /></button>
    </div>
  );
}
function DrawerRailEditor({ draft, setDraft, onSave, onCancel, layers }: {
  draft: DrawerRail; setDraft: (r: DrawerRail) => void; onSave: () => void; onCancel: () => void; layers: AccessoryLayer[];
}) {
  const { accessoryModels } = useStoreFields('accessoryModels');
  const [selSize, setSelSize] = useState<string | null>(() => draft.sizes[Math.floor((draft.sizes.length - 1) / 2)]?.id ?? null);
  const [zeroMode, setZeroMode] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [selHole, setSelHole] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [custom, setCustom] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef(draft); draftRef.current = draft;
  const selRef = useRef({ size: selSize, hole: selHole }); selRef.current = { size: selSize, hole: selHole };
  const size = draft.sizes.find(z => z.id === selSize) ?? draft.sizes[0] ?? null;
  const patch = (p: Partial<DrawerRail>) => setDraft({ ...draftRef.current, ...p });
  const patchSize = (id: string, p: Partial<RailSize>) => setDraft({ ...draftRef.current, sizes: draftRef.current.sizes.map(z => (z.id === id ? { ...z, ...p } : z)) });
  const setHoles = (id: string, holes: RailHole[]) => patchSize(id, { holes });
  const removeHole = (id: string) => {
    const z = draftRef.current.sizes.find(x => x.id === selRef.current.size) ?? draftRef.current.sizes[0]; if (!z) return;
    setHoles(z.id, z.holes.filter(h => h.id !== id)); if (selRef.current.hole === id) setSelHole(null);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? '').toLowerCase();
      if (e.key === 'Escape') setZeroMode(false);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selRef.current.hole && tag !== 'input' && tag !== 'select' && tag !== 'textarea') { e.preventDefault(); removeHole(selRef.current.hole); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEscapeOwner('rail-zero', zeroMode);
  const toggleLength = (len: number) => {
    const cur = draftRef.current, hit = cur.sizes.find(z => z.length === len);
    if (hit) { setSelSize(hit.id); setSelHole(null); return; }
    const near = [...cur.sizes].sort((a, b) => Math.abs(a.length - len) - Math.abs(b.length - len))[0];
    const z = newRailSize(len, near, cur.setback);
    setDraft({ ...cur, sizes: [...cur.sizes, z].sort((a, b) => a.length - b.length) }); setSelSize(z.id); setSelHole(null);
  };
  const removeLength = (id: string) => {
    const cur = draftRef.current, rest = cur.sizes.filter(z => z.id !== id);
    setDraft({ ...cur, sizes: rest }); setSelSize(rest[0]?.id ?? null); setSelHole(null);
  };
  const onFile = async (files: FileList | null) => {
    const f = files?.[0], id = selRef.current.size ?? draftRef.current.sizes[0]?.id; if (!f || !id) return;
    setBusy(true); setError(null); setInfo(null);
    try {
      const m = await importAccessoryFile(f);
      // Yeni model: en uzun kenarı derinliğe yatırılır, sıfır noktası varsayılana (yan panele bakan yüz · alt · ön uç) döner.
      // Modelin boyu başka bir boya uyuyorsa (± 6 mm) o boya atanır; listede yoksa boy eklenir — yanlış boya model yüklenmesin.
      const len = Math.max(...m.size), cur = draftRef.current, here = cur.sizes.find(z => z.id === id);
      let target = here && Math.abs(here.length - len) <= 6 ? here : cur.sizes.find(z => Math.abs(z.length - len) <= 6) ?? null, sizes = cur.sizes;
      if (!target) {
        const std = RAIL_LENGTHS.find(l => Math.abs(l - len) <= 6);
        if (std) { target = newRailSize(std, here, cur.setback); sizes = [...sizes, target].sort((a, b) => a.length - b.length); }
      }
      const to = target ?? here;
      if (!to) return;
      setDraft({ ...cur, sizes: sizes.map(z => (z.id === to.id ? { ...z, modelId: m.id, turn: railAutoTurn(m.size), zero: undefined } : z)) });
      setSelSize(to.id); setSelHole(null);
      setInfo([m.note, to.id !== id ? `The model is ${fmt1(len)} mm long — it was put on the ${fmt1(to.length)} mm rail.` : !target ? `Check the length: the model is ${fmt1(len)} mm long, this rail is ${fmt1(to.length)} mm.` : null].filter(Boolean).join(' · ') || null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const lengths = [...new Set([...RAIL_LENGTHS, ...draft.sizes.map(z => z.length)])].sort((a, b) => a - b);
  const metal = draft.type === 'metal', model = size?.modelId ? accessoryModels.find(x => x.id === size.modelId) : undefined;
  const sch = railSchematic(draft), cell = { hint, onHint: setHint };
  const exL = size?.length ?? 500, exW = metal ? RAIL_SAMPLE_LW - 2 * draft.bottomGap : RAIL_SAMPLE_LW - 2 * draft.sideGap;
  const turn = (axis: 0 | 1 | 2, n = 1) => { if (size?.modelId) patchSize(size.id, { turn: railTurnBy(size.turn, axis, n), zero: undefined }); };
  const TOOL = 'h-[26px] px-2 flex items-center gap-1.5 rounded-[7px] text-[11px] font-semibold bg-white ring-1 ring-[#e3ddd4] text-stone-600 hover:bg-[#f6f3ee] hover:ring-[#cfc7bc] hover:text-stone-900 transition-colors disabled:opacity-40 disabled:pointer-events-none';
  return (
    <div className="flex flex-col gap-1.5" data-rail-editor>
      <div className="sticky top-0 z-30 -mx-1.5 -mt-1.5 px-1.5 pt-1.5 pb-1.5 flex items-center gap-1.5" onClick={stop} style={{ background: '#f8f6f2', boxShadow: '0 -14px 0 0 #f8f6f2, 0 6px 10px -8px rgba(40,30,20,0.18)' }}>
        <div className="yago-cell flex-1 min-w-0 h-[30px] px-2 flex items-center">
          <input type="text" value={draft.name} placeholder="Rail name" spellCheck={false} onChange={e => patch({ name: e.target.value })} className="yago-field yago-field-text" style={TEXT_INPUT} data-rail-name />
        </div>
        <button type="button" disabled={busy || !draft.sizes.length} onClick={e => { stop(e); onSave(); }} data-rail-save
          className="shrink-0 h-[30px] px-3 rounded-[7px] bg-[#292524] text-white text-[11.5px] font-semibold flex items-center gap-1.5 hover:bg-[#44403c] disabled:opacity-40"><Check size={13} strokeWidth={2.4} />Save</button>
        <button type="button" onClick={e => { stop(e); onCancel(); }} className="shrink-0 h-[30px] px-2.5 rounded-[7px] bg-white ring-1 ring-[#e3ddd4] text-stone-600 text-[11.5px] font-semibold hover:bg-[#f6f3ee]">Cancel</button>
      </div>

      <StepBox n={1} title="What kind of rail is it?" sub="the drawer boxes offered later are of the same kind">
        <RailTypeCards value={draft.type} onPick={t => setDraft(railWithType(draftRef.current, t))} />
      </StepBox>

      <StepBox n={2} title="Which lengths does this rail come in?" sub="click to add · click a dark one to work on it">
        <div className="flex flex-wrap gap-1" data-rail-lengths>
          {lengths.map(len => {
            const z = draft.sizes.find(x => x.length === len), on = !!z && z.id === size?.id;
            return (
              <span key={len} className={`h-[28px] rounded-full flex items-center text-[11.5px] font-semibold tabular-nums transition-colors ${on ? 'bg-[#292524] text-white' : z ? 'bg-[#fff4ec] text-[#9a3412] ring-1 ring-orange-300' : 'bg-white text-stone-400 ring-1 ring-dashed ring-[#d6cec2] hover:text-stone-700'}`}>
                <button type="button" data-rail-length={len} onClick={e => { stop(e); toggleLength(len); }} className="h-full pl-3 pr-1.5 flex items-center gap-1" title={z ? `Work on the ${len} mm rail` : `Add a ${len} mm rail`}>
                  {!z && <Plus size={10} strokeWidth={2.6} />}{len}{z?.modelId && <span className={`w-[5px] h-[5px] rounded-full ${on ? 'bg-white' : 'bg-[#ea580c]'}`} title="has its own model" />}
                </button>
                {z ? <button type="button" title={`Remove the ${len} mm rail`} onClick={e => { stop(e); removeLength(z.id); }} className={`h-full pr-2 pl-0.5 flex items-center ${on ? 'text-white/70 hover:text-white' : 'text-orange-400 hover:text-red-600'}`}><Minus size={11} strokeWidth={2.6} /></button> : <span className="pr-1.5" />}
              </span>
            );
          })}
          <span className="h-[28px] pl-2.5 pr-1 rounded-full bg-white ring-1 ring-[#e3ddd4] flex items-center gap-1 text-[10.5px] font-medium text-stone-400" title="Another length (mm)">other
            <QbNum value={custom} min={0} max={3000} w={36} onCommit={setCustom} />
            <button type="button" disabled={custom < 50} onClick={e => { stop(e); toggleLength(Math.round(custom)); setCustom(0); }} className="w-[20px] h-[20px] rounded-full flex items-center justify-center text-stone-500 hover:bg-[#f3efe8] disabled:opacity-30"><Plus size={12} strokeWidth={2.4} /></button>
          </span>
        </div>
      </StepBox>

      {size && (
        <StepBox n={3} title={`Model and zero point — ${fmt1(size.length)} mm rail`} sub="load the drawing, turn it like the picture, click where the rail meets the cabinet side">
          <div className="flex flex-col gap-1.5">
            <RailModelPreview rail={draft} size={size} zeroMode={zeroMode} layers={layers} selHole={selHole} onSelectHole={setSelHole}
              onPickZero={p => { patchSize(size.id, { zero: [round1(p[0]), round1(p[1]), round1(p[2])] }); setZeroMode(false); }} />
            <div className="flex flex-wrap items-center gap-1">
              <button type="button" disabled={busy} onClick={e => { stop(e); setError(null); setInfo(null); fileRef.current?.click(); }} className={`${TOOL} !bg-[#292524] !text-white !ring-[#292524] hover:!bg-[#44403c]`} data-rail-upload
                title="DWG, DXF, STL, STEP, OBJ … — a DWG / DXF drawing is converted to a 3D model automatically"><Upload size={12} strokeWidth={2.2} />{size.modelId ? 'Replace model' : 'Load model (DWG · STL)'}</button>
              <button type="button" disabled={!size.modelId} onClick={e => { stop(e); turn(2); }} className={TOOL} title="Turn the rail around its own length" data-rail-turn="z"><RotateCw size={12} strokeWidth={2.1} />Roll</button>
              <button type="button" disabled={!size.modelId} onClick={e => { stop(e); turn(1, 2); }} className={TOOL} title="Swap the front and the back end" data-rail-turn="y"><RefreshCw size={12} strokeWidth={2.1} />Swap ends</button>
              <button type="button" disabled={!size.modelId} onClick={e => { stop(e); turn(0); }} className={TOOL} title="Tip the model over (when it does not lie along the depth)" data-rail-turn="x"><RotateCcw size={12} strokeWidth={2.1} />Tip</button>
              <button type="button" disabled={!size.modelId} onClick={e => { stop(e); setZeroMode(z => !z); }} data-rail-zero
                className={`${TOOL} ${zeroMode ? '!bg-[#fff4ec] !text-[#9a3412] !ring-orange-300' : ''}`} title="Pick the zero point: the point of the rail that sits on the inner face of the cabinet side, at the front"><Crosshair size={12} strokeWidth={2.2} />{zeroMode ? 'Click a point…' : 'Set zero point'}</button>
              {size.zero && <button type="button" onClick={e => { stop(e); patchSize(size.id, { zero: undefined }); }} className={TOOL} title="Back to the automatic zero point: the face on the cabinet side, bottom, front end">Auto zero</button>}
              {size.modelId && <button type="button" onClick={e => { stop(e); patchSize(size.id, { modelId: null, turn: undefined, zero: undefined }); }} className={`${TOOL} hover:!text-red-600`} title="Remove the model of this length"><Trash2 size={12} strokeWidth={2} /></button>}
            </div>
            <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
              {model ? <EditCell label="Drawing unit" title="Unit of the loaded drawing"><QbSelect value={model.unit} options={UNIT_OPTS} w={44} onChange={v => void updateAccessoryModel(model.id, { unit: v })} /></EditCell>
                : <ReadCell label="Model"><ReadValue color="#a8a29e">{draft.sizes.some(z => z.modelId) ? 'borrowed, stretched' : 'none — a plain bar'}</ReadValue></ReadCell>}
              <EditCell label="Layer" title="Colour of the rail in the pictures (Accessories › Layers)"><LayerSelect value={draft.layerId} layers={layers} onChange={id => patch({ layerId: id })} /></EditCell>
            </div>
            <input ref={fileRef} type="file" accept={ACCESSORY_ACCEPT} className="hidden" data-rail-file onChange={e => { void onFile(e.target.files); e.target.value = ''; }} />
            {(busy || error || info) && <div className={`px-1 text-[10.5px] ${busy ? 'text-stone-400' : error ? 'text-red-600' : 'text-stone-500'}`}>{busy ? 'Loading the model…' : error ?? info}</div>}
            <div className="yago-hint px-1">The orange cross is the <b className="font-semibold text-stone-600">zero point</b>: it sits exactly on the inner face of the cabinet side. A length without its own model borrows the nearest one.</div>
          </div>
        </StepBox>
      )}

      <StepBox n={4} title="How does the drawer box sit on the rail?" sub="point at a value — it lights up in the picture">
        <div className="flex flex-col gap-1.5">
          <div className="px-0.5 text-[10px] font-semibold uppercase tracking-[0.07em] text-stone-400">Seen from the side</div>
          <RailSideView m={sch.m} dims={sch.dims} hint={hint} maxH={236} />
          <div className="grid grid-cols-2 gap-1">
            <LetterCell letter="A" label="Rail behind the door" k="setback" value={draft.setback} {...cell} onCommit={v => patch({ setback: v })} title="From the door's inner face to the zero point of the rail" />
            <LetterCell letter="B" label={metal ? 'Bottom above zero point' : 'Box above zero point'} k="lift" value={draft.lift} min={-200} {...cell} onCommit={v => patch({ lift: v })} title="How far the underside of the box is above the zero point of the rail" />
            <LetterCell letter="C" label="Box shorter than the rail" k="boxShorter" value={draft.boxShorter} min={-200} {...cell} onCommit={v => patch({ boxShorter: v })} title="Box depth = rail length − this" />
            <LetterCell letter="D" label="Free space behind the rail" k="safety" value={draft.safety} {...cell} onCommit={v => patch({ safety: v })} title="Safety gap: when the cabinet leaves less than this behind the rail, the next shorter rail is used" />
            {metal && <LetterCell letter="G" label="Bottom short at the back" k="bottomShorter" value={draft.bottomShorter} {...cell} onCommit={v => patch({ bottomShorter: v })} title="The wooden bottom stops this much before the back end of the box" />}
          </div>
          <div className="px-0.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-stone-400">Seen from the front</div>
          <RailFrontGlyph rail={draft} hint={hint} />
          <div className="grid grid-cols-2 gap-1">
            {metal ? <>
              <LetterCell letter="E" label="Bottom to cabinet side" k="bottomGap" value={draft.bottomGap} {...cell} onCommit={v => patch({ bottomGap: v })} title="Gap between the wooden bottom and the cabinet side — on each side" />
              <LetterCell letter="F" label="Back to cabinet side" k="backGap" value={draft.backGap} {...cell} onCommit={v => patch({ backGap: v })} title="Gap between the upright back panel and the cabinet side — on each side" />
            </> : <>
              <LetterCell letter="E" label="Box to cabinet side" k="sideGap" value={draft.sideGap} {...cell} onCommit={v => patch({ sideGap: v })} title="Gap between the drawer box and the cabinet side — on each side" />
              <LetterCell letter="F" label="Bottom groove starts at" k="grooveStart" value={draft.grooveStart} {...cell} onCommit={v => patch({ grooveStart: v })} title="From the bottom edge of the box side up to the underside of the bottom panel — the rail hides in this recess" />
            </>}
          </div>
          <div className="rounded-[7px] bg-[#f6f3ee] px-2 py-1.5 text-[11px] text-stone-600 leading-snug" data-rail-example>
            <b className="font-semibold text-stone-800">Example</b> — opening {RAIL_SAMPLE_LW} mm wide, {fmt1(exL)} mm rail: {metal
              ? <>bottom <b className="font-semibold">{fmt1(exW)} × {fmt1(exL - draft.boxShorter - draft.bottomShorter)}</b>, back <b className="font-semibold">{fmt1(RAIL_SAMPLE_LW - 2 * draft.backGap)}</b> wide</>
              : <>box <b className="font-semibold">{fmt1(exW)}</b> wide, <b className="font-semibold">{fmt1(exL - draft.boxShorter)}</b> deep</>}; the cabinet must leave <b className="font-semibold">{fmt1(exL + draft.setback + draft.safety)}</b> mm behind the door.
          </div>
        </div>
      </StepBox>

      {size && (
        <StepBox n={5} tag="holes" title={`Holes in the cabinet side — ${fmt1(size.length)} mm rail`} sub="click the picture or press + · both cabinet sides get the same holes"
          trailing={<CardAction compact icon={Plus} label="Add hole" title="Add a hole 32 mm behind the last one" onClick={() => { const h = nextRailHole(size); setHoles(size.id, [...size.holes, h]); setSelHole(h.id); }} />}>
          <div className="flex flex-col gap-1.5">
            <RailSideView m={railHoleModel(draft, size)} holes={size.holes} selHole={selHole} onSelectHole={id => setSelHole(s => (s === id ? null : id))} maxH={210}
              onAddHole={(z, y) => { const last = size.holes[size.holes.length - 1]; const h = newRailHole({ z, y, ...(last ? { diameter: last.diameter, depth: last.depth } : {}) }); setHoles(size.id, [...size.holes, h]); setSelHole(h.id); }} />
            {!size.holes.length && <div className="yago-hint px-1">No hole yet — click on the rail in the picture, or press <b className="font-semibold text-stone-600">Add hole</b>.</div>}
            <div className="flex flex-col gap-1" data-rail-holes>
              {size.holes.map((h, i) => (
                <RailHoleRow key={h.id} hole={h} index={i} setback={draft.setback} selected={selHole === h.id} onSelect={() => setSelHole(s => (s === h.id ? null : h.id))}
                  onChange={p => setHoles(size.id, size.holes.map(x => (x.id === h.id ? { ...x, ...p } : x)))} onRemove={() => removeHole(h.id)} />
              ))}
            </div>
            {draft.sizes.length > 1 && size.holes.length > 0 && (
              <div className="flex items-center gap-1.5">
                <CardAction compact icon={CopyPlus} label="Use these holes for every length" title="Copies the holes of this length to the other lengths (holes beyond a shorter rail are left out)"
                  onClick={() => setDraft({ ...draftRef.current, sizes: draftRef.current.sizes.map(z => (z.id === size.id ? z : { ...z, holes: size.holes.filter(h => h.z <= z.length - 8).map(h => ({ ...h, id: newRailHole().id })) })) })} />
                <span className="yago-hint min-w-0 truncate">Back = from the zero point · Up = above it</span>
              </div>
            )}
          </div>
        </StepBox>
      )}
    </div>
  );
}
/** RAY LİSTESİ + yeni ray (tip seçimi) · düzenleyici. */
function DrawerRailsPanel({ draft, setDraft, keepModels }: { draft: DrawerRail | null; setDraft: (r: DrawerRail | null) => void; /** öteki açık taslakların modelleri (silinmez) */ keepModels: string[] }) {
  const { drawerRails, accessoryLayers, drawerUnits } = useStoreFields('drawerRails', 'accessoryLayers', 'drawerUnits');
  const [picking, setPicking] = useState(false);
  const save = async () => {
    if (!draft || !draft.sizes.length) return;
    await saveDrawerRail({ ...draft, name: draft.name.trim() || RAIL_TYPE_LABEL[draft.type] });
    setDraft(null); setPicking(false);
    await pruneUnusedAccessoryModels(keepModels);
  };
  const cancel = async () => { setDraft(null); setPicking(false); await pruneUnusedAccessoryModels(keepModels); };
  if (draft) {
    return (
      <div className="px-1.5 pt-1.5 pb-2" style={{ fontFamily: UI_FONT }} data-drawer-rails>
        <DrawerRailEditor draft={draft} setDraft={setDraft} layers={accessoryLayers} onSave={() => void save()} onCancel={() => void cancel()} />
      </div>
    );
  }
  const showTypes = picking || !drawerRails.length;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-drawer-rails>
      <QbSection title="Drawer rails" sub={drawerRails.length ? 'the rails you can put behind a drawer front' : undefined}
        trailing={drawerRails.length ? <CardAction compact icon={picking ? ArrowLeft : Plus} label={picking ? 'Back' : 'New'} title={picking ? 'Back to the list' : 'New rail'} onClick={() => setPicking(x => !x)} /> : null}>
        {showTypes ? (
          <div className="flex flex-col gap-1.5">
            <div className="px-1 pt-0.5 text-[12px] font-semibold text-stone-800">What kind of rail is it?</div>
            <RailTypeCards value={null} onPick={t => setDraft(newDrawerRail(t))} />
            <div className="yago-hint px-1">Next you load the rail's drawing (DWG or STL), mark its zero point, say how the drawer box sits on it and where the holes in the cabinet side go.</div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {drawerRails.map(r => {
              const used = drawerUnits.filter(u => u.railId === r.id).length;
              return (
                <div key={r.id} data-rail-row={r.id} className="yago-cell w-full min-w-0 h-[46px] pl-1.5 pr-1 flex items-center gap-2">
                  <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 58, height: 36 }}><RailTypeArt type={r.type} /></div>
                  <button type="button" onClick={() => setDraft(normalizeRail(JSON.parse(JSON.stringify(r)) as DrawerRail))} title="Edit this rail" className="min-w-0 flex-1 flex flex-col items-start text-left">
                    <span className="max-w-full truncate text-[12px] font-semibold text-stone-800">{r.name}</span>
                    <span className={`max-w-full truncate ${MUTED}`}>{RAIL_TYPE_LABEL[r.type]} · {railSummary(r)}{used ? ` · in ${used} drawer${used === 1 ? '' : 's'}` : ''}</span>
                  </button>
                  <button type="button" title="Edit" onClick={() => setDraft(normalizeRail(JSON.parse(JSON.stringify(r)) as DrawerRail))} className={ICON_BTN}><Pencil size={12} strokeWidth={1.9} /></button>
                  <button type="button" title="Duplicate" onClick={() => void duplicateDrawerRail(r.id)} className={ICON_BTN}><Copy size={12} strokeWidth={1.9} /></button>
                  <button type="button" title={used ? `Delete — also removes the ${used} drawer${used === 1 ? '' : 's'} that use it` : 'Delete'} onClick={() => void deleteDrawerRail(r.id).then(() => pruneUnusedAccessoryModels(keepModels))} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
                </div>
              );
            })}
          </div>
        )}
      </QbSection>
    </div>
  );
}

/* ═════════════════════════════════ ÇEKMECE YERLEŞTİRME (Assembly › Drawers) ═════════════════════════════════
   Akış iki ekran (store.drawerFit.stage): 'pick' — sahnede çekmece kapağına tık (1. tık üst üste bloğun tamamı, 2. tık yalnız o kapak) ·
   'setup' — kamera çekmeceye yandan bakar; burada sırayla 1 ray · 2 kasa (rayın tipinde) · 3 konum (kapağın alt kenarından yükseklik, kasa
   yüksekliği, en uzun ray). Kesit resmi gerçek dolabın ölçüleriyle çizilir; "Place" ray çiftini + kasayı kurar (DrawerService 7. bölüm). */
function FitPickArt() {
  return (
    <svg viewBox="0 0 200 104" className="w-full h-full" aria-hidden>
      <rect x={52} y={8} width={96} height={88} fill={RL.panel} stroke={RL.panelLine} strokeWidth={1.2} rx={2} />
      {[0, 1, 2].map(i => <rect key={i} x={57} y={13 + i * 27} width={86} height={24} rx={1.5} fill="#fde6d3" stroke={RL.sel} strokeWidth={1.3} />)}
      {[0, 1, 2].map(i => <line key={i} x1={90} y1={25 + i * 27} x2={110} y2={25 + i * 27} stroke={RL.sel} strokeWidth={2} strokeLinecap="round" />)}
      <path d="M150 58 l0 20 l5 -4.5 l3.5 8 l3.5 -1.6 l-3.5 -7.6 l7 -0.6 z" fill="#292524" stroke="#fff" strokeWidth={1} />
    </svg>
  );
}
function fitSideModel(s: DrawerSolve | undefined, rail: DrawerRail | undefined, box: DrawerBox | undefined, fit: DrawerFit): SideModel {
  const type: DrawerRailType = rail?.type ?? box?.config.type ?? 'wood', fb = s && s.front.max[1] > s.front.min[1] ? s.front : null;
  const doorT = fb && s ? Math.max(4, fb.max[s.axis] - fb.min[s.axis]) : 18, doorH = fb ? fb.max[1] - fb.min[1] : 200;
  const size = s?.size ?? (rail ? [...rail.sizes].sort((a, b) => b.length - a.length).find(z => fit.maxLength == null || z.length <= fit.maxLength) ?? rail.sizes[0] : null);
  const L = size?.length ?? 450, env = rail && size ? railEnvelope(rail, size) : { min: [0, 0, -L], max: [12, 26, 0] };
  const setback = rail?.setback ?? 3, lift = rail?.lift ?? 0, H = Math.max(30, fit.boxHeight ?? box?.size.h ?? 150), d = s?.box?.d ?? Math.max(60, L - (rail?.boxShorter ?? 10));
  const backAt = s && s.avail > 0 ? s.avail + setback : null, depth = backAt != null ? backAt + 18 : setback + L + 50;
  const lo = -fit.frontBottom, hi = doorH - fit.frontBottom;
  return {
    type, doorT, doorLo: lo, doorHi: hi, setback, L, railLo: env.min[1], railHi: env.max[1], lift, H, d, grooveStart: rail?.grooveStart ?? 13, bottomShorter: rail?.bottomShorter ?? 0,
    backAt, backT: 18, panelLo: Math.min(lo, env.min[1]) - 14, panelHi: Math.max(hi, lift + H) + 14, depth,
  };
}
const FIT_BTN = 'h-[34px] rounded-[8px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors';
export function DrawerFitPanel() {
  const { drawerFit: fit, drawerRails, drawerBoxes, drawerUnits, shapes, doorGroups, virtualFaces, drawerFitHover, selectedShapeId, engineBusy } = useStoreFields(
    'drawerFit', 'drawerRails', 'drawerBoxes', 'drawerUnits', 'shapes', 'doorGroups', 'virtualFaces', 'drawerFitHover', 'selectedShapeId', 'engineBusy');
  const [msg, setMsg] = useState<{ ok: boolean; lines: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  // Başka gövde seçilirse (ya da gövde silinirse) akış kapanır.
  useEffect(() => { if (fit && selectedShapeId !== fit.shapeId) useAppStore.getState().setDrawerFit(null); }, [fit, selectedShapeId]);
  const stage = fit?.stage;
  useEffect(() => { if (stage === 'setup') setMsg(null); }, [stage]);
  useEscapeOwner('drawer-fit', !!fit);
  if (!fit) return null;
  const S = useAppStore.getState(), st = { ...S, shapes, doorGroups, virtualFaces, drawerUnits, drawerRails, drawerBoxes };
  const fronts = drawerFrontsOf(fit.shapeId, st), picked = new Set(fit.picks.map(p => drawerFrontKey(p.groupId, p.leafId)));
  const rail = drawerRails.find(r => r.id === fit.railId), box = drawerBoxes.find(b => b.id === fit.boxId);
  const close = () => S.setDrawerFit(null);
  const head = (
    <div className="flex items-center gap-2 px-1 pt-0.5">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-stone-900">Drawers</div>
        <div className="text-[11px] text-stone-500 truncate">{fit.stage === 'pick' ? 'rails and a box behind the drawer fronts' : `${fit.picks.length} drawer front${fit.picks.length === 1 ? '' : 's'} chosen`}</div>
      </div>
      {([['pick', '1', 'Fronts'], ['setup', '2', 'Rail · box · place']] as const).map(([k, n, label]) => (
        <span key={k} className={`h-[24px] pl-1 pr-2.5 rounded-full flex items-center gap-1.5 text-[10.5px] font-semibold ${fit.stage === k ? 'bg-[#292524] text-white' : 'bg-[#ece8e1] text-stone-500'}`}>
          <span className={`w-[16px] h-[16px] rounded-full flex items-center justify-center text-[9.5px] ${fit.stage === k ? 'bg-white text-stone-900' : 'bg-white/70 text-stone-500'}`}>{n}</span>{label}
        </span>
      ))}
      <button type="button" title="Close (Esc)" onClick={e => { stop(e); close(); }} className={ICON_BTN} data-fit-close><X size={14} strokeWidth={2.1} /></button>
    </div>
  );
  if (fit.stage === 'pick') {
    const u = (f: DrawerFrontInfo) => (f.axis === 2 ? 0 : 2);
    return (
      <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-drawer-fit="pick" onClick={stop}>
        {head}
        <div className="rounded-[10px] ring-1 ring-[#ddd6cc] bg-white p-2 flex items-center gap-3">
          <div className="shrink-0 rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 150, height: 78 }}><FitPickArt /></div>
          <div className="min-w-0 flex flex-col gap-1">
            <div className="text-[12.5px] font-semibold text-stone-900 leading-snug">Click a drawer front in the 3D picture</div>
            <div className="text-[11px] text-stone-600 leading-snug flex items-center gap-1.5"><span className="shrink-0 w-[16px] h-[16px] rounded-full bg-[#ea580c] text-white text-[9.5px] font-bold flex items-center justify-center">1</span>first click — the whole stack of drawers</div>
            <div className="text-[11px] text-stone-600 leading-snug flex items-center gap-1.5"><span className="shrink-0 w-[16px] h-[16px] rounded-full bg-[#ea580c] text-white text-[9.5px] font-bold flex items-center justify-center">2</span>click it again — only that drawer</div>
          </div>
        </div>
        {!fronts.length ? (
          <div className="rounded-[10px] ring-1 ring-[#f0d9b5] bg-[#fffaf0] p-2.5 text-[11.5px] text-stone-700 leading-snug" data-fit-empty>
            <b className="font-semibold">This cabinet has no drawer front yet.</b> Place a door with the <b className="font-semibold">Door</b> tool, split it into rows and set the door type to <b className="font-semibold">Drawer</b> — then come back here.
          </div>
        ) : (
          <div className="flex flex-col gap-1" data-fit-fronts>
            {fronts.map((f, i) => {
              const on = picked.has(f.key), hot = drawerFitHover === f.key, ur = f.unit ? drawerRails.find(r => r.id === f.unit!.railId) : undefined, ub = f.unit ? drawerBoxes.find(b => b.id === f.unit!.boxId) : undefined;
              const sv = f.unit ? solveDrawerUnit(f.unit, st) : null;
              return (
                <div key={f.key} data-fit-front={f.key} onMouseEnter={() => S.setDrawerFitHover(f.key)} onMouseLeave={() => S.setDrawerFitHover(null)}
                  onClick={e => { stop(e); clickDrawerFront(f.key, e.shiftKey || e.ctrlKey || e.metaKey); }}
                  className={`relative h-[40px] pl-2 pr-1 flex items-center gap-2 rounded-[9px] ring-1 cursor-pointer transition-colors ${on ? 'bg-[#fff7f0] ring-[#ea580c]' : hot ? 'bg-[#fbf9f6] ring-[#cfc7bc]' : 'bg-white ring-[#e6e1d9]'}`}>
                  <span className={`shrink-0 w-[20px] h-[20px] rounded-full flex items-center justify-center text-[10.5px] font-bold ${on ? 'bg-[#ea580c] text-white' : 'bg-[#ece8e1] text-stone-500'}`}>{on ? <Check size={11} strokeWidth={3} /> : i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-semibold text-stone-800 leading-tight">{f.label} <span className="font-medium text-stone-400 tabular-nums">· {fmt1(f.box.max[u(f)] - f.box.min[u(f)])} × {fmt1(f.box.max[1] - f.box.min[1])}</span></div>
                    <div className={`text-[10.5px] leading-tight truncate ${f.unit ? (sv && !sv.ok ? 'text-red-600' : 'text-stone-500') : 'text-stone-400'}`}>
                      {f.unit ? (sv && !sv.ok ? sv.error : `${ur?.name ?? 'rail'} ${sv?.length ? fmt1(sv.length) : ''} · ${ub?.name ?? 'box'}`) : 'no rail and box yet'}
                    </div>
                  </div>
                  {f.unit && <>
                    <button type="button" title="Change the rail, the box or the position of this drawer" onClick={e => { stop(e); editDrawerUnit(f.unit!.id); }} className={ICON_BTN}><Pencil size={12} strokeWidth={1.9} /></button>
                    <button type="button" title="Remove the rails and the box of this drawer" onClick={e => { stop(e); void removeDrawerUnit(f.unit!.id); }} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
                  </>}
                </div>
              );
            })}
          </div>
        )}
        {msg && <div className={`rounded-[8px] px-2 py-1.5 text-[11px] leading-snug ${msg.ok ? 'bg-[#f0f7f1] text-[#2f6b3c]' : 'bg-red-50 text-red-700'}`} data-fit-msg>{msg.lines.map((l, i) => <div key={i}>{l}</div>)}</div>}
        <button type="button" disabled={!fit.picks.length} data-fit-next onClick={e => { stop(e); S.patchDrawerFit({ stage: 'setup' }); }}
          className={`${FIT_BTN} ${fit.picks.length ? 'bg-[#292524] text-white hover:bg-[#44403c]' : 'bg-[#e8e3dc] text-stone-400 cursor-not-allowed'}`}>
          {fit.picks.length ? <>Next — choose the rail for {fit.picks.length} drawer{fit.picks.length === 1 ? '' : 's'}<ChevronRight size={14} strokeWidth={2.4} /></> : 'Click a drawer front first'}
        </button>
      </div>
    );
  }
  // ── 2. ekran: ray · kasa · konum ──
  const solves = solveDrawerFit(fit, st), first = solves.find(x => x.solve.ok) ?? solves[0];
  const okCount = solves.filter(x => x.solve.ok).length, boxes = rail ? drawerBoxes.filter(b => b.config.type === rail.type) : [];
  const m = fitSideModel(first?.solve, rail, box, fit), H = Math.max(30, fit.boxHeight ?? box?.size.h ?? 150);
  const dims: SideDim[] = [
    { key: 'frontBottom', letter: 'A', text: fmt1(fit.frontBottom), dir: 'v', a: m.doorLo, b: 0, at: -m.doorT - 6 },
    { key: 'boxHeight', letter: 'B', text: fmt1(H), dir: 'v', a: m.lift, b: m.lift + H, at: m.d * 0.8 },
  ];
  const sizes = rail ? [...rail.sizes].sort((a, b) => b.length - a.length) : [];
  const place = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await placeDrawers();
      setMsg({ ok: r.placed > 0 && !r.errors.length, lines: [...(r.placed ? [`${r.placed} drawer${r.placed === 1 ? '' : 's'} placed — rails, box and the holes in the cabinet sides.`] : []), ...r.errors] });
      if (r.placed) useAppStore.getState().patchDrawerFit({ stage: 'pick', picks: [], last: null });
    } finally { setBusy(false); }
  };
  const card = (on: boolean) => `relative flex items-center gap-2 text-left rounded-[9px] p-1.5 transition-[box-shadow,background-color] duration-150 ${on
    ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] hover:shadow-[0_3px_8px_-4px_rgba(40,30,20,0.18)]'}`;
  const tick = <span className="absolute top-1.5 right-1.5 w-[16px] h-[16px] rounded-full bg-[#ea580c] text-white flex items-center justify-center"><Check size={10} strokeWidth={3} /></span>;
  const working = busy || !!engineBusy;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-drawer-fit="setup" onClick={stop}>
      {head}
      <button type="button" onClick={e => { stop(e); S.patchDrawerFit({ stage: 'pick' }); }} data-fit-back
        className="self-start h-[24px] pl-1 pr-2 rounded-[7px] flex items-center gap-1 text-[11px] font-semibold text-stone-500 hover:bg-[#f1ede6] hover:text-stone-800"><ChevronLeft size={14} strokeWidth={2.2} />Choose other fronts</button>

      <StepBox n={1} tag="rail" title="Which rail?" sub={rail ? `${RAIL_TYPE_LABEL[rail.type]} · ${railSummary(rail)}` : 'pick one'}>
        {!drawerRails.length ? (
          <div className="rounded-[8px] bg-[#fffaf0] ring-1 ring-[#f0d9b5] p-2 text-[11.5px] text-stone-700 leading-snug" data-fit-norail>
            <b className="font-semibold">No rail in the library yet.</b> Open <b className="font-semibold">Accessories › Drawer rails</b>, press New and describe your rail once — it is offered here afterwards.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5" data-fit-rails>
            {drawerRails.map(r => {
              const on = r.id === fit.railId;
              return (
                <button key={r.id} type="button" data-fit-rail={r.id} aria-pressed={on} onClick={e => { stop(e); pickFitRail(r.id); }} className={card(on)}>
                  {on && tick}
                  <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 62, height: 44 }}><RailTypeArt type={r.type} /></div>
                  <div className="min-w-0">
                    <div className={`text-[12px] font-semibold truncate ${on ? 'text-[#9a3412]' : 'text-stone-800'}`}>{r.name}</div>
                    <div className="text-[10.5px] text-stone-500 truncate">{RAIL_TYPE_LABEL[r.type]}</div>
                    <div className="text-[10.5px] text-stone-400 truncate tabular-nums">{railSummary(r)}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </StepBox>

      <StepBox n={2} tag="box" title="Which drawer box?" sub={rail ? `only ${rail.type === 'metal' ? 'metal' : 'wood'} boxes fit this rail` : 'choose the rail first'}>
        {!rail ? <div className="yago-hint px-1 py-0.5">Choose the rail first.</div> : !boxes.length ? (
          <div className="rounded-[8px] bg-[#fffaf0] ring-1 ring-[#f0d9b5] p-2 text-[11.5px] text-stone-700 leading-snug" data-fit-nobox>
            <b className="font-semibold">No {rail.type === 'metal' ? 'metal' : 'wood'} drawer box in the library yet.</b> Open <b className="font-semibold">Accessories › Drawer box</b>, press New and save a {rail.type === 'metal' ? 'metal' : 'wood'} box.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5" data-fit-boxes>
            {boxes.map(b => {
              const on = b.id === fit.boxId, cfg = normalizeDrawerConfig(b.config);
              return (
                <button key={b.id} type="button" data-fit-box={b.id} aria-pressed={on} onClick={e => { stop(e); S.patchDrawerFit({ boxId: b.id, boxHeight: null }); }} className={card(on)}>
                  {on && tick}
                  <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 62, height: 44 }}><DrawerBoxArt cfg={cfg} /></div>
                  <div className="min-w-0">
                    <div className={`text-[12px] font-semibold truncate ${on ? 'text-[#9a3412]' : 'text-stone-800'}`}>{b.name}</div>
                    <div className="text-[10.5px] text-stone-500 truncate">{DRAWER_KIND_LABEL[cfg.kind]} · {drawerSummary(cfg)}</div>
                    <div className="text-[10.5px] text-stone-400 truncate tabular-nums">height {fmt1(b.size.h)}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </StepBox>

      <StepBox n={3} tag="position" title="Where does it sit behind the front?" sub="seen from the side — the same view as the 3D picture">
        <div className="flex flex-col gap-1.5">
          <RailSideView m={m} dims={dims} hint={hint} holes={first?.solve.size?.holes ?? []} maxH={250} />
          <div className="grid grid-cols-2 gap-1">
            <LetterCell letter="A" label="Rail above front bottom" k="frontBottom" value={fit.frontBottom} hint={hint} onHint={setHint} onCommit={v => S.patchDrawerFit({ frontBottom: v })}
              title="From the bottom edge of the drawer front up to the zero point of the rail" />
            <LetterCell letter="B" label="Box height" k="boxHeight" value={H} min={30} hint={hint} onHint={setHint} onCommit={v => S.patchDrawerFit({ boxHeight: v })} title="Height of the drawer box behind this front" />
          </div>
          {rail && (
            <div className="flex flex-col gap-1" data-fit-lengths>
              <div className="px-0.5 text-[11px] font-semibold text-stone-700">Longest rail to try <span className="font-medium text-stone-400">— a shorter one is taken when it does not fit</span></div>
              <div className="flex flex-wrap gap-1">
                {[null, ...sizes.map(z => z.length)].map(len => {
                  const on = fit.maxLength === len, used = first?.solve.ok && first.solve.length === len;
                  return (
                    <button key={len ?? 'auto'} type="button" data-fit-length={len ?? 'auto'} onClick={e => { stop(e); S.patchDrawerFit({ maxLength: len }); }}
                      className={`h-[26px] px-2.5 rounded-full text-[11px] font-semibold tabular-nums flex items-center gap-1 transition-colors ${on ? 'bg-[#292524] text-white' : 'bg-white ring-1 ring-[#e3ddd4] text-stone-600 hover:ring-[#c4bcb0]'}`}>
                      {len == null ? 'Longest that fits' : len}{used && <span className={`w-[5px] h-[5px] rounded-full ${on ? 'bg-[#fdba74]' : 'bg-[#ea580c]'}`} title="this length is used" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="flex flex-col gap-1" data-fit-results>
            {solves.map(({ front, solve }) => (
              <div key={front.key} className={`rounded-[8px] px-2 py-1.5 text-[11px] leading-snug ring-1 ${solve.ok ? 'bg-[#f6f3ee] ring-[#e6e0d6] text-stone-700' : 'bg-red-50 ring-red-200 text-red-700'}`} data-fit-result={solve.ok ? 'ok' : 'error'}>
                <b className="font-semibold">{front.label}</b>{' — '}
                {solve.ok && solve.box ? <>rail <b className="font-semibold tabular-nums">{fmt1(solve.length)}</b> · box <span className="tabular-nums">{fmt1(solve.box.w)} × {fmt1(solve.box.h)} × {fmt1(solve.box.d)}</span> · <span className="tabular-nums">{fmt1(solve.free)}</span> mm free behind the rail</> : solve.error}
                {solve.warnings.map((w, i) => <div key={i} className="text-[#b45309]">⚠ {w}</div>)}
              </div>
            ))}
          </div>
        </div>
      </StepBox>

      {msg && <div className={`rounded-[8px] px-2 py-1.5 text-[11px] leading-snug ${msg.ok ? 'bg-[#f0f7f1] text-[#2f6b3c]' : 'bg-red-50 text-red-700'}`} data-fit-msg>{msg.lines.map((l, i) => <div key={i}>{l}</div>)}</div>}
      {/* Yerleştir düğmesi hep görünür (kayan içeriğin altında yapışık); arkasındaki şerit içeriğin sürdüğünü belli eder. */}
      <div className="sticky bottom-0 -mx-1.5 px-1.5 pt-3 pb-1.5 flex flex-col" style={{ background: 'linear-gradient(180deg, rgba(248,246,242,0) 0, #f8f6f2 12px)' }}>
        <button type="button" disabled={!okCount || working} data-fit-place onClick={e => { stop(e); void place(); }}
          className={`${FIT_BTN} ${okCount && !working ? 'bg-[#ea580c] text-white hover:bg-[#c2410c] shadow-[0_6px_14px_-8px_rgba(234,88,12,0.8)]' : 'bg-[#e8e3dc] text-stone-400 cursor-not-allowed'}`}>
          {working ? 'Placing…' : okCount ? <><Check size={14} strokeWidth={2.6} />Place {okCount} drawer{okCount === 1 ? '' : 's'}</> : !rail ? 'Choose a rail first' : !box ? 'Choose a drawer box' : 'It does not fit — see the red note above'}
        </button>
      </div>
    </div>
  );
}
/** ANA EKRAN, çekmece arayüzü açıkken: kasa ana ekrana ÇİZİLMEZ — 3B tuval arayüzün içindeki sahneye taşınmıştır. Burada kullanıcının
 *  sahnesinin o anki DONMUŞ resmi durur (soluk; üstünde çalışılmaz), arayüz kapanınca sahne olduğu gibi geri gelir. */
export function DrawerWorkshopBar() {
  const { drawerBackdrop: bd, drawerEdit } = useStoreFields('drawerBackdrop', 'drawerEdit');
  if (!bd && !drawerEdit) return null;
  return (
    <div className="absolute inset-0 z-[2] overflow-hidden bg-[#fdfcfa]" data-drawer-backdrop onPointerDown={stop} onClick={stop}>
      {bd && <img src={bd.url} alt="" draggable={false} className="absolute max-w-none select-none" style={{ left: bd.x, top: bd.y, width: bd.w, height: bd.h, opacity: 0.55, filter: 'saturate(0.6)' }} />}
      {drawerEdit && (
        // Arayüz 1040 px; yanında etikete yer kalmayan dar ekranda (ana sahne ince bir şerit) etiket gösterilmez.
        <div className="absolute right-4 top-3 h-[28px] px-3 rounded-full bg-white/95 ring-1 ring-[#ddd6cc] shadow-[0_2px_8px_-3px_rgba(40,30,20,0.2)] hidden min-[1500px]:flex items-center gap-2" style={{ fontFamily: UI_FONT }}>
          <span className="w-[6px] h-[6px] rounded-full bg-stone-400" />
          <span className="text-[11px] font-medium text-stone-600">Your scene is waiting — it comes back when you close the drawer box</span>
        </div>
      )}
    </div>
  );
}


/* ═════════════════════════════════ Panel ═════════════════════════════════ */
const Empty = () => <div className="yago-hint px-1 py-0.5">None yet</div>;
export function AccessoriesPanel() {
  const { accessoryCategory, accessoryModels, legModels, legPresets, accessoryLayers, drawerEdit } = useStoreFields('accessoryCategory', 'accessoryModels', 'legModels', 'legPresets', 'accessoryLayers', 'drawerEdit');
  const [legDraft, setLegDraft] = useState<LegModel | null>(null);
  const [presetDraft, setPresetDraft] = useState<LegPreset | null>(null);
  const [connDraft, setConnDraft] = useState<Connector | null>(null);
  const [layoutDraft, setLayoutDraft] = useState<ConnectorLayoutSet | null>(null);
  const [railDraft, setRailDraft] = useState<DrawerRail | null>(null);
  const setCategory = useAppStore.getState().setAccessoryCategory;
  // Kaydedilmemiş taslakların modelleri budamada korunur (iki düzenleyici aynı anda açık olabilir).
  const railKeep = railDraft?.sizes.map(z => z.modelId).filter((x): x is string => !!x) ?? [];
  const connKeep = [...(connDraft?.parts.map(p => p.modelId) ?? []), ...railKeep], legKeep = [...(legDraft?.parts.map(p => p.modelId) ?? []), ...railKeep];
  const saveLeg = async () => {
    if (!legDraft || !legDraft.parts.length) return;
    await saveLegModel({ ...legDraft, name: legDraft.name.trim() || 'Leg' });
    setLegDraft(null);
    await pruneUnusedAccessoryModels(connKeep);   // değiştirilen yuvaların eski dosyaları (açık bağlayıcı taslağının modelleri kalır)
    syncPlinthSetsUsingPreset(null);      // Ø / model / delikler değişmiş olabilir: setleri kullanan gövdeler yeniden çözülür
  };
  const cancelLeg = async () => { setLegDraft(null); await pruneUnusedAccessoryModels(connKeep); };
  const savePreset = async () => {
    if (!presetDraft) return;
    await saveLegPreset({ ...presetDraft, name: presetDraft.name.trim() || 'Leg set' });
    setPresetDraft(null);
    syncPlinthSetsUsingPreset(presetDraft.id);   // Auto setler düzeni canlı okur: engel / damga kutuları yenilenir
  };
  if (accessoryCategory === 'layers') return <LayersPanel />;
  if (accessoryCategory === 'drawerBoxes' || drawerEdit) return <DrawerBoxesPanel />;   // atölye açıkken şerit kasanın ayar sütunudur
  if (accessoryCategory === 'rails') return <DrawerRailsPanel draft={railDraft} setDraft={setRailDraft} keepModels={[...(connDraft?.parts.map(p => p.modelId) ?? []), ...(legDraft?.parts.map(p => p.modelId) ?? [])]} />;
  if (accessoryCategory === 'connectors') return <ConnectorsPanel draft={connDraft} setDraft={setConnDraft} keepModels={legKeep} />;
  if (accessoryCategory === 'layouts') return <ConnectorLayoutsPanel draft={layoutDraft} setDraft={setLayoutDraft} />;
  if (accessoryCategory === 'panelTypes') return <PanelRulesPanel onEditLayout={l => { setLayoutDraft(editableLayoutSet(l)); setCategory('layouts'); }} />;
  if (accessoryCategory !== 'legs') return null;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }}>
      {legDraft && <LegModelEditor draft={legDraft} setDraft={setLegDraft} layers={accessoryLayers} onSave={() => void saveLeg()} onCancel={() => void cancelLeg()} />}
      {!legDraft && <QbSection title="Leg models"
        trailing={<CardAction compact icon={Plus} label="New" title="New leg model" onClick={() => setLegDraft(newLegModel(`Leg ${legModels.length + 1}`))} />}>
        {!legModels.length ? <Empty /> : (
            <div className="flex flex-col gap-1">
              {legModels.map(lm => {
                const d = legModelDims(lm, accessoryModels), nh = lm.holes?.length ?? 0;
                return (
                  <div key={lm.id} className={ROW}>
                    <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-stone-700">{lm.name}</span>
                    {d && <span className={`shrink-0 ${MUTED}`}>H {fmt1(d.height)} · Ø {fmt1(d.diameter)}{nh ? ` · ${nh} hole${nh === 1 ? '' : 's'}` : ''}</span>}
                    <button type="button" title="Edit" onClick={() => setLegDraft({ ...lm, parts: [...lm.parts], holes: [...(lm.holes ?? [])] })} className={ICON_BTN}><Pencil size={12} strokeWidth={1.9} /></button>
                    <button type="button" title="Delete" onClick={() => void deleteLegModel(lm.id).then(() => pruneUnusedAccessoryModels(connKeep))} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
                  </div>
                );
              })}
            </div>
          )}
      </QbSection>}
      <QbSection title="Leg sets" sub={legPresets.length ? 'the sets offered when placing legs' : undefined}
        trailing={!presetDraft && <CardAction compact icon={Plus} label="New" title="New leg set" onClick={() => setPresetDraft(newLegPreset(`Leg set ${legPresets.length + 1}`))} />}>
        {presetDraft ? <LegPresetEditor draft={presetDraft} setDraft={setPresetDraft} legModels={legModels} onSave={() => void savePreset()} onCancel={() => setPresetDraft(null)} />
          : !legPresets.length ? <Empty /> : (
            <div className="flex flex-col gap-1">
              {legPresets.map(p => {
                const lm = legModels.find(m => m.id === p.legModelId), L = presetLayout(p);
                return (
                  <div key={p.id} className={ROW}>
                    <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-stone-700">{p.name}</span>
                    <span className={`shrink-0 ${MUTED}`}>{lm ? lm.name : 'no model'} · {L.count} legs · {fmt1(L.side)} / {fmt1(L.front)} / {fmt1(L.rear)} · H {fmt1(p.height)}</span>
                    <button type="button" title="Edit" onClick={() => setPresetDraft({ ...p })} className={ICON_BTN}><Pencil size={12} strokeWidth={1.9} /></button>
                    <button type="button" title="Delete" onClick={() => void deleteLegPreset(p.id).then(() => syncPlinthSetsUsingPreset(null))} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
                  </div>
                );
              })}
            </div>
          )}
      </QbSection>
    </div>
  );
}
