/* AKSESUAR SEKMESİ — kategori soldaki raydan (Legs · Leg layout · Connector · … · Layers); Assembly / Parameters ile aynı parçalar.
   Panel kuralları (temsili dolap → tek parça: kenar bandı + bağlayıcı, rol kopyaları) ve bağlayıcılar dosyanın ikinci yarısında (çekirdek: ConnectorService).
   AYAK (Legs): temsili ayak ya da kendi modeli (3 yuva: Top · Middle · Bottom) + PANELDEKİ delikler — sahneli, adım adım düzenleyici (LegEditor).
   AYAK DİZİLİMİ (Leg layout): kaç ayak + kenarlardan mesafeler — ayaktan bağımsız kayıt; yerleşim otomatik (gövde yüz rolleri).
   Katmanlar kütüphane geneli (ad + renk). Kütüphane IndexedDB'de. */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { GizmoHelper } from '@react-three/drei/core/GizmoHelper';
import { Html } from '@react-three/drei/web/Html';
import { Line } from '@react-three/drei/core/Line';
import { OrbitControls } from '@react-three/drei/core/OrbitControls';
import { AlertTriangle, BookOpen, Plus, Trash2, Upload, Pencil, RotateCcw, Drill, Check, Search, ChevronDown, ChevronLeft, ChevronRight, Copy, CopyPlus, ArrowLeft, RefreshCw, SlidersHorizontal, FlaskConical, Crosshair, Magnet, Maximize2, Minus, MousePointer2, PenLine, Scissors, Spline, Square, BoxSelect, Circle as CircleIcon, Move, MoveVertical, Eye, EyeOff, MousePointerClick, X, Wand2 } from 'lucide-react';
import {
  type AccessoryLayer, type AccessoryUnit, type ConnHole, type ConnOp, type ConnOpType, type ConnPart, type ConnShape, type ConnSurface, type Connector, type ConnectorGroup, type ConnectorLayoutSet,
  type LayoutKind, type LayoutLine, type LegHole, type LegKind, type LegModel, type LegModelPart, type LegPartRole, type LegPlate, type LegPreset, type LegRep, type PanelEdgeDir, type PanelSurface,
  type PanelTypeConfig, type PanelTypeId, type BasePanelTypeId, type StepEnds, type BandTypeId, useAppStore, useStoreFields,
  type DrawerBoxConfig, type DrawerBoxKind, type DrawerBoxType, type DrawerBottomRel, type DrawerCornerKey, type DrawerEdit, type DrawerSlot, DRAWER_BOX_DEFAULTS,
  type Handle, type Hanger, type HangerBackHole, type HangerHole, type Lift, type LiftHole, type DrawerRail, type DrawerRailType, type RailHole, type RailFrontHole, type RailSize, RAIL_LENGTHS, RAIL_LENGTHS_MORE, DRAWER_RAIL_DEFAULTS, type DoorGroup, type DrawerFit, railBoxType,
  type DrawerBayConfig,
  type Shape, childPanelsOf,
} from './store';
import { Icon, UI_FONT, useEscapeOwner, EditorBar, NavLevel, FrameDriver, StockLink } from './Ui';
import { useChrome } from './store';
import { touchText, useTouch } from '../Input';
import { type LegFifth, type PressAt, type Vec3, type NotchEndSide, type NotchFaceKey, listen, pressStart, pressStill, notchStateOf, outlineGeometry, round1, standardLegRules, toFacing, easeInOutCubic } from './Geometry';
import { type NotchInfo, notchEndsOf, notchPassOrder, notchPlannedParts, notchRealParts } from './NotchService';
import {
  ACCESSORY_ACCEPT, LAYER_DEFAULT_COLOR, LEG_BRANDS, LEG_HOLE_MAX, LEG_KINDS, LEG_KIND_LABEL, LEG_KIND_SUB, LEG_REP_DEFAULT, LEG_TRUST_TITLE, type LegAssemblyPart, type LegTone, accessoryGeometryNow,
  defaultLeg, defaultLegPreset, deleteAccessoryLayer, deleteLegModel, deleteLegPreset, detectPartEmbed, duplicateLeg, duplicateLegPreset, importAccessoryFile, layerUseCount, legAssembly, legContactHeight, legDiameter,
  legKindOf, legModelDims, legModelHasStem, legPartDims, legPartEmbed, legPartOffset, legPartStretches, legRepParts, legSummary, legTrust, legUseCount, legWithKind, newAccessoryLayer, newLeg, newLegPreset, onAccessoryGeometry,
  legCountText, presetLayout, pruneUnusedAccessoryModels, saveAccessoryLayer, saveLeg, saveLegPreset, setDefaultLeg, setDefaultLegPreset, updateAccessoryModel,
} from './AccessoryService';
import { spaceLayerUse, useSpace } from './Space';
import { panelLayerCount } from './MaterialService';
import {
  CARD_BODY, CARD_BODY_STYLE, CardAction, FIELD_INPUT, LegLayoutDiagram, QB_CELL_ROW, QbNum, QbSection, QbSelect,
  FieldBox, QbSwitch, ROW_SEL_BAR, ROW_SEL_HEAD, RowCells, RowChevron, SECTION_LABEL, type SegItem, Segmented, SelectBox, rectLegPoints, rowCardClass,
  unitTxt, BandMark, ConnMark, ConnGlyph, ClearanceRow, EdgeRuleTable, type EdgeRuleRow,
  PanelSteps, type StepEdit, hintCells, LibRow, type QuickStagePart, type QuickStageProps,
} from './Assembly';
import {
  CONN_REP, CONN_SURFACES, EDGE_ENDS, PANEL_SURFACES, type PanelPlane, candidateTypesFor, cloneConnector,
  connOpSummary, connShapeClosed, connShapePoints, connSurfaceCoords, connSurfaceDepth, connSurfaceExtent, connSurfacePoint, connThickness, connectorUseCount, deleteConnector, addSampleConnector,
  CONNECTOR_BRANDS, applyRecommendedPanelRules, connEff, flangeOf,
  edgeRulesOf, newConnHole, newConnOp, newConnPart, newConnector, panelTypeLabel, panelTypeShort, saveConnector, setEdgeGroup, setSurfaceRule,
  surfaceLabel, surfaceRuleOf, LAYOUT_KINDS, MAX_LAYOUT_POINTS, MAX_LAYOUT_STEPS, cloneLayoutSet, deleteLayoutSet, layoutKindLabel, layoutUseCount, lineApplies,
  linePositions, lineSummary, newLayoutLine, pointD, pointPos, fracLabel, parseArr, arrLines, rearIsMin, frontIsMin, stepEndsOf, isHandList, LIST_EQUAL_COUNT, LIST_EQUAL_GAP, newLayoutSet, saveLayoutSet, holeFaceOptions, CONNECTOR_GROUPS, defaultSetOf, groupLabel, newRuleLine, ruleIdOf, setDefaultLayout, setGroupOf, setsOfGroup,
  bandMm, bandRuleOf, bandTypeDef, bodyBandTotals, fmtBand, patchEdgeBandConfig,
  allPanelTypes, baseTypeOf, clearPanelRules, copiesOf, copyPanelRules, deletePanelType, duplicatePanelType, isTypeCopy, liveType, panelRuleSummary, panelTypeUseCount,
  renamePanelType, setTypeFlip, typeFlipOf, clearNotchRules, notchRulesOf, setNotchGroup, edgeKeyLabel, edgeKeyOf, edgeKeyRole, isNotchKey,
  PLANE_EDGES, panelOrientation, panelTypeChoice, setVfPanelType,
  isAdjustableShelfType, typeClearanceOf, setTypeClearance,
} from './ConnectorService';
import {
  DRAWER_TYPE_LABEL, DRAWER_TYPE_SUB, closeDrawerWorkshop,
  deleteDrawerBox, drawerConfigOf, drawerJoinsEffective, drawerSlotBoxes, drawerSlotOn, drawerSlotThickness, drawerSummary, drawerActiveVf, drawerDoorStandIn,
  drawerNotchRect, drawerSlotLabel, drawerSlotsOf, setDrawerKind, setDrawerNotch, setDrawerNotchPiece, DRAWER_KINDS, DRAWER_KIND_LABEL, DRAWER_KIND_SUB, duplicateDrawerBox,
  normalizeDrawerConfig, openDrawerWorkshop, renameDrawerWorkshop, selectDrawerSlot, selectedDrawerSlot, setDrawerBottom, setDrawerWallEnds, setDrawerSize, setDrawerSlotOn,
  setDrawerSlotThickness, setDrawerType, type DrawerPartTool, activeDrawerTool, toggleDrawerTool,
  drawerBottomEdges, drawerBottomGrooved, drawerBoxDepthOf, drawerDoorDepth, setDrawerBottomRel, setDrawerDoor, isDrawerOverlayStep,
  RAIL_TYPE_LABEL, RAIL_TYPE_SUB, applyDrawerFix, railBrandOf, searchFold, deleteDrawerRail, setDefaultDrawerRail, drawerSideScene, duplicateDrawerRail, setFitBoxRise, setFitBoxHeight, setFitMaxLength, pickFitBox, discardDrawerFit,
  drawerSamplesNeeded, ensureDrawerSamples, setFitPicks, fitAnchor, fitFrontsOf, fitPlanOf, pickDrawerFront, solveDrawerUnit, toggleFitInner, fitInnerState, innerRailFor,
  newDrawerRail, newRailHole, newRailSize, nextRailHole, normalizeRail, pickFitRail, placeDrawers, railSummary,
  railWithType, saveDrawerRail, solveDrawerFit,
  type RailPt, type RailSectionPart, RAIL_METAL_SEAT, RAIL_METAL_SIDE_H, railSeated, RAIL_SHEET, railFixedBoxH, railSideY0, railDoorHoles, railThin, railExtras, railPartSpan, railCarrierX, railHoleOn, railHolesFor, railPartGeometry, railRuleOn, railSection,
  RAIL_TYPES, railDrop, railScrewY, drawerFrontFixNote, drawerFrontFixPoints, setDrawerFrontFix,
  type BayPlan, type BayDrawerEstimate, BAY_FRONT_T, railProfileNow, baySideOn, bayGap, bayFill,
} from './DrawerService';
import { MetalMat, type MetalKind, SceneDim, ViewCube } from './Scene';
import { useDraft as useSketch } from './Draft';
import { bodyFrontAxis, syncPlinthSetsUsingPreset } from './PlinthService';
import { DrawerSideSchematic, fmt1, stop } from './PanelSchematics';
import { createPortal } from 'react-dom';
import { type HandleEditorProps, HandleStepBody, type HangerEditorProps, type HangerStep, HangerStepBody, HangersPanel, HingeSetsPanel, HingesPanel, type LiftEditorProps, type LiftStep, LiftStepBody, LiftsPanel, numCell, textCell, KindGrid, DefaultMoreRow } from './Hinges';
import { HANGER_KIND_LABEL, HANGER_MAT, hangerFrame, hangerModel, hangerModelShift } from './HangerService';
import { LIFT_KIND_LABEL, liftMesh, liftSided, liftModel, liftModelFrame, liftModelsVersion, onLiftModels, type HandleStep, HANDLE_PICK_LABEL, HANDLE_STEP_HINT, handleExtent, handleHolesAbs, handleModelMatrix, handlePickOf, handleRepMesh, nextHandleName } from './HingeService';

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

/* ═════════════════════════════════ Ortak sahne parçaları (ayak · bağlayıcı) ═════════════════════════════════ */
function useDraftAssembly(leg: LegModel | null, h: number): LegAssemblyPart[] | null {
  const [tick, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  // Parçalar + taşıma / ölçek / katman: değişince montaj yeniden kurulur
  const key = leg ? JSON.stringify(leg.parts.map(p => [p.modelId, p.role, p.offset ?? null, p.dims ?? null, p.stretch ?? null, p.scale ?? null, p.layerId ?? null, p.embed ?? null])) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (leg && leg.parts.length ? legAssembly(leg, h, accessoryGeometryNow) : null), [key, h, tick]);
}
/* Sahne dili: turuncu yalnız seçim. */
const SEL = '#ea580c';
/** Düzenleyicilerin üstündeki resim: kısa ekranda küçülür ki altındaki ayarlar da görünsün (yapışık kalması: index.css › yago-pin). */
const PREVIEW_H = 'clamp(190px, calc(var(--app-h, 100vh) - 460px), 320px)', STAGE_H = 'clamp(210px, calc(var(--app-h, 100vh) - 430px), 348px)';
const UP = new THREE.Vector3(0, 1, 0);
const quatToDir = (dir: Vec3) => new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...dir).normalize());
const circlePts = (r: number, n = 48): [number, number, number][] => Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) * r, 0, Math.sin(a) * r]; });
/** DELİK İŞARETİ (CAD delik özelliği gibi): ağızda halka + yönde yarı saydam silindir + eksen çizgisi; seçili turuncu, tık satırı seçer. */
function HoleGlyph({ at, selected, onClick }: { at: { center: Vec3; dir: Vec3; radius: number; depth: number }; selected: boolean; onClick: () => void }) {
  const gl = useThree(s => s.gl);
  const q = useMemo(() => quatToDir(at.dir), [at.dir]);
  const ring = useMemo(() => circlePts(at.radius), [at.radius]);
  const color = selected ? SEL : '#57534e';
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
const HUD: React.CSSProperties = { fontFamily: UI_FONT, fontSize: 10.5, color: '#8a8378', pointerEvents: 'none', fontVariantNumeric: 'tabular-nums' };
const PREVIEW_TOOL = (on: boolean) => `h-[24px] px-2 flex items-center gap-1.5 rounded-[6px] text-[10.5px] font-semibold transition-colors duration-150
  ${on ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold' : 'bg-white/90 text-stone-600 ring-1 ring-[#e3ddd4] hover:bg-white hover:ring-[#cfc7bc] hover:text-stone-900'}`;

/* ═════════════════════════════════ Kendi ayak modeli: 3 yuva ═════════════════════════════════
   Yuva = Assembly satırı gibi başlık; tıklayınca kart (Size / Move nihai mm · Stretch · Unit · Up · Layer). Tek kart açık. Ayak düzenleyicisinin
   2. adımında (LegEditor) durur; delikler modelin üstünde DEĞİL, panelde girilir (3. adım). */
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
  const removePart = () => setDraft({ ...draft, parts: draft.parts.filter(p => p.role !== role) });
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
              <CardAction compact icon={Trash2} label="Remove" title="Remove this part" onClick={removePart} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Satır içi küçük alan: harf + değer. */
const Mini = ({ label, title, children }: { label: string; title?: string; children: React.ReactNode }) => (
  <span className="shrink-0 inline-flex items-center gap-[2px]" title={title} onClick={stop}>
    <span className="text-[10px] font-semibold text-stone-400">{label}</span>{children}
  </span>
);

/* ═════════════════════════════════ Katmanlar ═════════════════════════════════
   Satır: renk · ad (yerinde düzenlenir) · kullanan parça sayısı · sil. */
function LayerRow({ layer, uses, extra }: { layer: AccessoryLayer; uses: number; extra?: string | null }) {
  const [name, setName] = useState(layer.name);
  useEffect(() => setName(layer.name), [layer.name]);
  const commit = () => { const n = name.trim() || layer.name; if (n !== layer.name) void saveAccessoryLayer({ ...layer, name: n }); else setName(layer.name); };
  return (
    <div className={ROW}>
      <label className="relative shrink-0 w-[18px] h-[18px] rounded-full ring-1 ring-black/10 cursor-pointer overflow-hidden" style={{ background: layer.color }} title="Colour — click to change">
        <input type="color" value={layer.color} onChange={e => void saveAccessoryLayer({ ...layer, color: e.target.value })}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
      </label>
      <input type="text" data-commit value={name} spellCheck={false} onChange={e => setName(e.target.value)} onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setName(layer.name); (e.target as HTMLInputElement).blur(); } }}
        className="yago-field yago-field-text" style={TEXT_INPUT} title="Layer name — click to rename" />
      <span className={`shrink-0 ${MUTED}`} title="Parts on this layer">{[uses ? `${uses} part${uses === 1 ? '' : 's'}` : '', extra ?? ''].filter(Boolean).join(' · ') || 'unused'}</span>
      <button type="button" title={uses ? 'Delete the layer — its parts become unlayered' : 'Delete'} onClick={() => void deleteAccessoryLayer(layer.id)} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
    </div>
  );
}
function LayersPanel() {
  const { accessoryLayers, legModels, connectors } = useStoreFields('accessoryLayers', 'legModels', 'connectors');
  useAppStore(st => st.virtualFaces); useAppStore(st => st.objectLayers);   // panel sayıları (Body / Door / elle verilen katmanlar)
  useSpace(st => st.walls); useSpace(st => st.layers); useSpace(st => st.floor); useSpace(st => st.cols); useSpace(st => st.beams); useSpace(st => st.tops);   // mekân (duvar / zemin / kolon / kiriş / tezgah) sayıları güncel kalsın
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }}>
      <QbSection title="Layers" sub="shared by panels, accessory parts, walls and floors"
        trailing={<CardAction compact icon={Plus} label="New" title="New layer" onClick={() => void saveAccessoryLayer(newAccessoryLayer(`Layer ${accessoryLayers.length + 1}`))} />}>
        {!accessoryLayers.length ? <Empty /> : (
          <div className="flex flex-col gap-1">
            {accessoryLayers.map(l => {
              const np = panelLayerCount(l.id), extra = [np ? `${np} panel${np === 1 ? '' : 's'}` : '', spaceLayerUse(l.id) ?? ''].filter(Boolean).join(' · ');
              return <LayerRow key={l.id} layer={l} uses={layerUseCount(l.id, legModels, connectors)} extra={extra || null} />;
            })}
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
type CabTemplate = 'cabinet' | 'railsH' | 'railsV' | 'column' | 'beam' | 'blind' | 'corner' | 'drawer' | 'bay';
const CAB_PAGES: Array<{ key: CabTemplate; label: string; sub: string }> = [
  { key: 'cabinet', label: 'Standard cabinet', sub: 'Sides, top, bottom, shelves, divider and plinth' },
  { key: 'railsH', label: 'Traverses · horizontal', sub: 'Lying traverses instead of a full top / bottom panel' },
  { key: 'railsV', label: 'Traverses · vertical', sub: 'Standing traverses instead of a full top / bottom panel' },
  { key: 'column', label: 'Column cabinet', sub: 'Panels boxing the column + the notch edges it leaves' },
  { key: 'beam', label: 'Beam cabinet', sub: 'Panels boxing the beam + the notch edges it leaves' },
  { key: 'blind', label: 'Blind corner', sub: 'Blind door, extra piece and inner extra piece' },
  { key: 'corner', label: 'Corner cabinet', sub: 'The corner post where the two backs meet' },
  { key: 'drawer', label: 'Drawer box', sub: 'Left and right side, front, back, bottom and the door of a drawer box' },
  { key: 'bay', label: 'Inner drawers', sub: 'Upright, filler and the extra cabinet for drawers behind a hinged door' },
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
  bay: ['bayUpright', 'bayFiller', 'bayFillerReturn', 'bayCabSide', 'bayCabTop', 'bayCabBottom', 'bayCabRailH', 'bayCabRailV'],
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
  if (template === 'bay') {
    // İÇ ÇEKMECE BÖLMESİ (Assembly › Inner drawers) — sihirbazın sahnesindeki gibi (Goker, 14 Ara 2026: "panel tanımlarında da benzer kabin
    // üzerinden gidelim"): ortadan dikmeyle bölünmüş dolap — SOL gözde iki yanda boşluk + dikme; solda DÜZ kapama, sağda L kapama (düz parça +
    // gözün yanına yaslı dönüş). SAĞ gözde ilave kabin (iki yan + üst + alt + kayıtlar). Önler / çekmeceler çizilmez: kuralları kapak ve çekmece
    // kasası sayfalarında.
    const yB = PL + T, yU = H - T, xd = 441, g = 40, rc = 50, zf = D - rc, y0 = legs ? PL : 0, xa = xd + T + 30, xb = W - T - 30, yc = yU - 40;
    return {
      legs: legs ? four(W) : [], ghosts: [], center: mid, goal: cabGoal('bay', [W / 2 - 20, H / 2 - 10, D / 2 + 20], 2860),
      parts: [
        boxPart('leftSide', [0, y0, 0], [T, H, D]), boxPart('rightSide', [W - T, y0, 0], [W, H, D]),
        boxPart('top', [T, H - T, 0], [W - T, H, D]), boxPart('bottom', [T, PL, 0], [W - T, PL + T, D]),
        boxPart('back', [T, yB, 10], [W - T, yU, 18], { pale: true }), boxPart('divider', [xd, yB, 18], [xd + T, yU, D - 20]),
        boxPart('bayUpright', [T + g, yB, 18], [T + g + T, yU, zf]),
        boxPart('bayFiller', [T, yB, zf - T], [T + g, yU, zf]),
        boxPart('bayUpright', [xd - g - T, yB, 18], [xd - g, yU, zf], { id: 'bayUpright#2' }),
        boxPart('bayFiller', [xd - g, yB, zf - T], [xd, yU, zf], { id: 'bayFiller#2' }),
        boxPart('bayFillerReturn', [xd - T, yB, zf - T - 70], [xd, yU, zf - T]),
        boxPart('bayCabSide', [xa, yB, 18], [xa + T, yc, zf]), boxPart('bayCabSide', [xb - T, yB, 18], [xb, yc, zf], { id: 'bayCabSide#2' }),
        boxPart('bayCabBottom', [xa + T, yB, 18], [xb - T, yB + T, zf]), boxPart('bayCabTop', [xa + T, yc - T, 18], [xb - T, yc, zf]),
        boxPart('bayCabRailH', [xa + T, yc - 2 * T, zf - 90], [xb - T, yc - T, zf]), boxPart('bayCabRailV', [xa + T, yc - T - 90, 18], [xb - T, yc - T, 18 + T]),
        ...plinthParts(legs),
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
    const e = easeInOutCubic(v);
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
const CAB_VIEW_H = 'clamp(220px, calc(var(--app-h, 100vh) * 0.4), 440px)', PART_VIEW_H = 'clamp(200px, calc(var(--app-h, 100vh) * 0.34), 400px)', CAB_FOV = 25;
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
    const e = easeInOutCubic(a.t);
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
const BAR_BTN = `${BAR_BASE} font-medium text-stone-600 hover:text-stone-900 hover:bg-[#f1ede6]`, BAR_DARK = `${BAR_BASE} font-semibold bg-[#6b6258] text-white hover:bg-[#5c544b]`;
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
    <input ref={el} type="text" inputMode="numeric" data-commit value={draft ?? (value > 0 ? String(value) : '')} placeholder={placeholder} title={title} onClick={stop}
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
const clampPointD = (from: PointFrom, d: number, length: number, frac = 0): number => {
  if (from === 'mid') return Math.round(Math.max(-length / 2, Math.min(length / 2, d)));
  const base = frac * length;   // kesirli uç (L/4 …): değer kesrin öncesine (eksi) de gidebilir
  return Math.round(Math.max(-base, Math.min(length - base, d)));
};
/** Ön / arka noktanın başlangıcı: uç ya da boyun kesri (başka yazılımların dizilim dosyalarındaki L/3, L/4). */
const POINT_BASES: Array<[string, string]> = [['0', 'edge'], [String(1 / 3), 'L/3'], [String(1 / 4), 'L/4'], [String(1 / 5), 'L/5'], [String(1 / 6), 'L/6']];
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
        apply: (mm: number) => ({ points: L.points.map((q, k) => (k === i ? { ...q, d: clampPointD(q.from, pointD(q.from, mm, length, q.frac), length, q.frac) } : q)) }),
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
                    : { ...x, from: k as PointFrom, frac: k === 'mid' ? undefined : x.frac, d: k === 'mid' ? 0 : clampPointD(k as PointFrom, pointD(k as PointFrom, pointPos(x, length), length, x.frac), length, x.frac) })) })} /></div>
                  {p.from !== 'mid' ? (
                    <div className="relative shrink-0" title={`Where the measure starts: the ${p.from === 'end' ? 'rear' : 'front'} edge, or a fraction of the joint length (L/3, L/4 … as in other programs' layout files) — the value is added to it`}>
                      <select data-point-base value={POINT_BASES.some(([v]) => Math.abs(Number(v) - (p.frac ?? 0)) < 1e-9) ? POINT_BASES.find(([v]) => Math.abs(Number(v) - (p.frac ?? 0)) < 1e-9)![0] : String(p.frac)}
                        onChange={e => { const f = Number(e.target.value) || undefined; onPatch({ points: l.points.map((x, j) => (j !== i ? x
                          // Başlangıç değişince nokta yerinde kalır; değer yeni başlangıçtan yazılır.
                          : { ...x, frac: f, d: clampPointD(x.from, pointD(x.from, pointPos(x, length), length, f), length, f) })) }); }}
                        className={`${SMALL_SELECT} !text-[11px] w-[58px] ${p.frac ? '!text-[#9a3412]' : '!text-stone-500'}`} style={{ fontFamily: UI_FONT }}>
                        {POINT_BASES.map(([v, lb]) => <option key={v} value={v}>{v === '0' ? (p.from === 'end' ? 'rear' : 'front') : `${p.from === 'end' ? 'L−' : ''}${lb}`}</option>)}
                        {p.frac && !POINT_BASES.some(([v]) => Math.abs(Number(v) - p.frac!) < 1e-9) && <option value={String(p.frac)}>{fracLabel(p.frac)}</option>}
                      </select>
                      <ChevronDown size={10} strokeWidth={2.2} className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-stone-400" />
                    </div>
                  ) : null}
                  <span className="flex-1 min-w-0 truncate text-right yago-hint" title={p.from === 'mid' ? 'Measured from the exact middle: 0 = centred, minus = toward the front, plus = toward the rear' : 'Position on the preview joint'}>
                    {p.from === 'mid' ? (p.d === 0 ? 'centred' : p.d < 0 ? 'toward front' : 'toward rear') : p.frac ? `= ${fmt1(pointPos(p, length))}` : ''}</span>
                  <QbNum value={p.d} min={p.from === 'mid' || p.frac ? -9999 : 0} w={44} onCommit={v => onPatch({ points: l.points.map((x, j) => (j === i ? { ...x, d: v } : x)) })} /><Unit />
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
      <div className="yago-pin sticky top-0 z-30 -mx-1.5 -mt-1.5 px-1.5 pt-1.5 pb-1.5" onClick={stop} style={{ background: '#f8f6f2', boxShadow: '0 6px 10px -8px rgba(40,30,20,0.18)' }}>
        <EditorBar kind="Connector layout" name={draft.name} placeholder="Set name" onName={v => setDraft({ ...ref.current, name: v })} draft={draft}
          onSave={onSave} onDiscard={onCancel} saveTitle="Save the layout to the library and close"
          extra={<div className="flex items-center gap-2 min-w-0" title="Group of this set — a panel-type edge only says Fixed or Movable; a panel then chooses among the sets of that group">
            <span className="yago-label shrink-0 pl-0.5">Group</span>
            <div className="shrink-0 w-[170px]"><Segmented items={GROUP_SEG} active={setGroupOf(draft)} height={24} onPick={k => { if (k !== setGroupOf(ref.current)) setDraft({ ...ref.current, group: k as ConnectorGroup, isDefault: undefined }); }} /></div>
          </div>} />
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
/** Setin bağlayıcıları (satır sırası, tekrarsız). */
const setConns = (l: ConnectorLayoutSet, connectors: Connector[]): Connector[] =>
  [...new Set(l.lines.map(x => x.connectorId))].map(id => connectors.find(c => c.id === id)).filter((c): c is Connector => !!c);
/** Kısa özet: kaç boy aralığı, en kısa birleşim, aralıklardaki bağlayıcı sayısı (en az – en çok). */
function layoutSetFacts(l: ConnectorLayoutSet): string {
  const rules = [...new Set(l.lines.map(ruleIdOf))].map(id => l.lines.filter(x => ruleIdOf(x) === id));
  const counts = rules.map(ls => { const r = ls[0], len = r.max > 0 ? Math.round((Math.max(1, r.min) + r.max) / 2) : Math.max(r.min, 1) + 600; return ls.reduce((n, x) => n + linePositions(x, len).length, 0); });
  const lo = Math.min(...counts), hi = Math.max(...counts), from = Math.min(...l.lines.map(x => x.min));
  return [`${rules.length} length range${rules.length === 1 ? '' : 's'}`, ...(from > 0 ? [`from ${from} mm`] : []), ...(counts.length ? [`${lo === hi ? lo : `${lo}–${hi}`} per joint`] : [])].join(' · ');
}
/** .arr bölümünün bağlayıcısı: adı bölüm adıyla (ya da Türkçe karşılığıyla: KAVELA → dowel, VIDA → screw) BAŞLAYAN bağlayıcı; yoksa adında geçen;
 *  o da yoksa ilk bağlayıcı ("Minifix … Ø8 dowel bolt" kavela sayılmasın diye önce baştan eşleşme). */
function arrConnectorFor(section: string, connectors: Connector[]): string | null {
  const key = searchFold(section), alias: Record<string, string[]> = { kavela: ['dowel'], dowel: ['dowel'], vida: ['screw', 'confirmat'], screw: ['screw', 'confirmat'], minifix: ['minifix'], kam: ['minifix'] };
  const words = [key, ...(alias[key] ?? [])], name = (c: Connector) => searchFold(c.name);
  return (connectors.find(c => words.some(w => name(c).startsWith(w))) ?? connectors.find(c => words.some(w => name(c).includes(w))) ?? connectors[0])?.id ?? null;
}
/** SETLER (Accessories › Layout): İKİ AYRI LİSTE — Fixed setler · Movable setler — + düzenleyici. Satır iki katlı: üstte setin TAM adı, altında
 *  bağlayıcıları + aralık sayısı; solda yıldız (grubun varsayılanı) ve ilk bağlayıcının plan resmi. Çok setli listede arama + marka başlıkları.
 *  "Import" başka yazılımın dizilim dosyasını (.arr) okur ve düzenleyicide açar (kaydedilmeden önce gözden geçirilir). */
function ConnectorLayoutsPanel({ draft, setDraft }: { draft: ConnectorLayoutSet | null; setDraft: (l: ConnectorLayoutSet | null) => void }) {
  const { connectorLayouts: sets, connectors, setAccessoryCategory } = useStoreFields('connectorLayouts', 'connectors', 'setAccessoryCategory', 'virtualFaces', 'panelGroups', 'shapes');
  const save = async () => { if (!draft) return; await saveLayoutSet({ ...draft, name: draft.name.trim() || 'Layout', updatedAt: Date.now() }); setDraft(null); };
  const nextName = () => { let n = sets.length + 1; while (sets.some(x => x.name === `Layout ${n}`)) n++; return `Layout ${n}`; };
  const [q, setQ] = useState('');
  const fileRef = useRef<HTMLInputElement>(null), importGroup = useRef<ConnectorGroup>('fixed');
  const importArr = async (file: File) => {
    const sections = parseArr(await file.text());
    if (!sections.length) { window.alert(`${file.name}: no layout found — expected [SECTION] headers and lines like 240=60;L-60`); return; }
    const lines = arrLines(sections.map(section => ({ connectorId: arrConnectorFor(section.name, connectors), section })));
    const title = (x: string) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
    setDraft(editableLayoutSet({ ...newLayoutSet(`${sections.map(x => title(x.name)).join(' + ')} (${file.name})`, null, importGroup.current), lines }));
  };
  if (draft) return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-editor-scope>
      <ConnectorLayoutEditor key={draft.id} draft={draft} setDraft={setDraft} onSave={() => void save()} onCancel={() => setDraft(null)} />
    </div>
  );
  const words = searchFold(q).split(/\s+/).filter(Boolean);
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-layout-sets>
      <input ref={fileRef} type="file" accept=".arr,.txt,.ini" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importArr(f); }} />
      {!connectors.length && (
        <div className="yago-hint px-1 py-0.5 flex items-center gap-1"><span>A set places connectors — the library has none yet.</span>
          <button type="button" onClick={e => { stop(e); setAccessoryCategory('connectors'); }} className="font-semibold text-orange-700 hover:underline">Create a connector</button></div>
      )}
      {sets.length > 6 && (
        <div className="yago-cell h-[30px] px-2 flex items-center gap-1.5">
          <Search size={13} strokeWidth={2.2} className="shrink-0 text-stone-400" />
          <input type="text" value={q} onChange={e => setQ(e.target.value)} placeholder="Search sets — name, connector, brand" spellCheck={false}
            className="flex-1 min-w-0 bg-transparent outline-none text-[12px] text-stone-800 placeholder:text-stone-400" data-layout-search />
          {q && <button type="button" title="Clear" onClick={() => setQ('')} className="shrink-0 text-stone-400 hover:text-stone-700"><X size={12} strokeWidth={2.2} /></button>}
        </div>
      )}
      {CONNECTOR_GROUPS.map(g => {
        const all = setsOfGroup(g.key, sets), def = defaultSetOf(g.key, sets);
        const rows = all.map(l => { const cs = setConns(l, connectors), brand = cs.find(c => c.brand)?.brand ?? 'My sets';
          return { l, cs, brand, text: searchFold(`${l.name} ${brand} ${cs.map(c => `${c.name} ${c.code ?? ''}`).join(' ')}`) }; })
          .filter(r => words.every(w => r.text.includes(w)));
        const brands = [...new Set(rows.map(r => r.brand))].sort((a, b) => Number(a === 'My sets') - Number(b === 'My sets'));
        const headed = brands.length > 1;
        return (
          <QbSection key={g.key} title={`${g.label} sets`} sub={all.length ? `${all.length} · ${g.sub}` : g.sub}
            trailing={<div className="flex items-center gap-1">
              <CardAction compact icon={Upload} label="Import" title="Import a layout file from another program (.arr: [MINIFIX] sections with lines like 240=60;L-60 — L = joint length, L- from the rear). Opens in the editor before saving."
                onClick={() => { importGroup.current = g.key; fileRef.current?.click(); }} />
              <CardAction compact icon={Plus} label="New" title={`New ${g.label.toLowerCase()} connector set`} onClick={() => setDraft(newLayoutSet(nextName(), connectors[0]?.id ?? null, g.key))} />
            </div>}>
            {!all.length ? <div className="yago-hint px-1 py-0.5">None yet — edges marked “{g.label}” under Connector rules stay without connectors until a {g.label.toLowerCase()} set exists.</div>
              : !rows.length ? <div className="yago-hint px-1 py-0.5">No {g.label.toLowerCase()} set matches “{q}”.</div> : (
              <div className="flex flex-col gap-1">
                {brands.map(b => (
                  <React.Fragment key={b}>
                    {headed && <div className="px-1.5 pt-1 text-[9.5px] font-bold tracking-[0.12em] uppercase text-stone-400">{b}</div>}
                    {rows.filter(r => r.brand === b).sort((x, y) => Number(y.cs.length > 1) - Number(x.cs.length > 1)).map(({ l, cs }) => {
                      const uses = layoutUseCount(l.id), isDef = l.id === def?.id, edit = () => setDraft(editableLayoutSet(l));
                      // Tek bağlayıcılı set bağlayıcının adını taşıyorsa alt satırda tekrar edilmez.
                      const named = cs.length === 1 && searchFold(cs[0].name) === searchFold(l.name);
                      const sub = [...(named ? [] : [cs.map(c => c.name).join(' + ') || 'no connector']), layoutSetFacts(l)].join(' · ');
                      return (
                        <LibRow key={l.id} id={l.id} data={{ 'data-set': l.name }} art={<ConnGlyph conn={cs[0]} w={64} h={44} />} name={l.name} title={`${l.name}\n${sub}`} sub={sub}
                          note={uses > 0 ? `${uses} panel${uses === 1 ? '' : 's'}` : undefined}
                          inUse={isDef} onUse={() => void setDefaultLayout(l.id)} useTitle={`Make this the default ${g.label.toLowerCase()} set (comes with every new panel)`}
                          onEdit={edit} onCopy={() => void saveLayoutSet({ ...cloneLayoutSet(l), id: newLayoutSet().id, name: `${l.name} copy`, isDefault: undefined, createdAt: Date.now(), updatedAt: Date.now() })}
                          onDelete={() => void deleteLayoutSet(l.id)} deleteTitle={isDef ? 'Delete — panels fall back to the next set of this group' : 'Delete — panels that chose it go back to the default set'} />
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            )}
          </QbSection>
        );
      })}
      <div className="yago-hint px-1">A set says which connectors go where along a joint. A connector rule (Connector rules) only marks an edge of a panel type as Fixed or Movable; every panel then uses the starred set of that group — or the set chosen for that panel under Assembly.</div>
    </div>
  );
}
const CHIP = 'h-[22px] px-2 rounded-full text-[10.5px] font-semibold whitespace-nowrap transition-colors duration-150 flex items-center gap-1';
const CHIP_ON = 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold', CHIP_IDLE = 'bg-white text-stone-600 ring-1 ring-[#e3ddd4] hover:ring-[#bfb7ab] hover:text-stone-900 hover:bg-[#faf8f5]';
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
      <input ref={el} type="text" data-copy-name data-commit value={draft ?? name} spellCheck={false} onChange={e => setDraft(e.target.value)} onBlur={commit}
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
    ${i === pageAt ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold' : i < pageAt ? 'bg-[#e9e4dc] text-stone-600 hover:bg-[#ddd6cc]' : 'text-stone-400 ring-1 ring-inset ring-[#e3ddd4] hover:text-stone-700 hover:ring-[#bfb7ab]'}`;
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
        <button type="button" data-rules-recommended onClick={() => { if (window.confirm('Apply the recommended rules to every panel role?\n\nConnectors: the edges that can butt another panel get the Fixed group, and the holes always go on the face that looks into the cabinet.\nEdge bands: only edges that have no band yet are filled in.\n\nYour connector edge choices are replaced.')) void applyRecommendedPanelRules(true); }}
          title="Recommended rules for every role: connectors on the edges that butt another panel, always on the face that looks into the cabinet; edge bands filled in where none is set"
          className={`${BAR_BTN} !px-1.5`}><Wand2 size={13} strokeWidth={2} /></button>
        <button type="button" data-rules-prev disabled={pageAt === 0} onClick={() => goPage(CAB_PAGES[pageAt - 1].key)} title={pageAt ? `Back to ${CAB_PAGES[pageAt - 1].label}` : 'This is the first cabinet'}
          className={`${BAR_BTN} ring-1 ring-[#e3ddd4] bg-white disabled:opacity-40 disabled:pointer-events-none`}><ChevronLeft size={12} strokeWidth={2.2} />Back</button>
        <button type="button" data-rules-next disabled={pageAt === CAB_PAGES.length - 1} onClick={() => goPage(CAB_PAGES[pageAt + 1].key)}
          title={pageAt < CAB_PAGES.length - 1 ? `Next: ${CAB_PAGES[pageAt + 1].label} — everything here is already saved` : 'This is the last cabinet — everything is saved'}
          className={`${BAR_DARK} disabled:opacity-40 disabled:pointer-events-none`}>Next<ChevronRight size={12} strokeWidth={2.4} /></button>
      </div>

      {/* GÖRÜNÜM. Düzenlemede yukarıda YAPIŞIK kalır: aşağıdaki tabloda ayar değişirken sonucu parçada görülür. */}
      <div className={edit ? 'yago-pin sticky top-0 z-30 -mx-1.5 px-1.5 pt-1 pb-1.5' : ''} style={edit ? { background: '#f8f6f2', boxShadow: '0 6px 10px -8px rgba(40,30,20,0.18)' } : undefined} onClick={stop}>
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
                className="h-[24px] px-2.5 rounded-[6px] bg-[#6b6258] hover:bg-[#5c544b] disabled:bg-[#e8e3dc] disabled:text-[#a39b91] text-white text-[11px] font-semibold">Copy to {targets.length || '…'}</button>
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
        {/* HAREKETLİ RAF: rolün varsayılan boşlukları — yeni hareketli raflar bununla gelir (yerleştirirken / grup kartında değişir). */}
        {isAdjustableShelfType(sel) && !part.notchOnly && (
          <div className="border-t border-[#eee9e1] pl-3 pr-2 py-2 flex flex-col gap-1" data-role-clearance>
            <div className="flex items-center gap-2 min-w-0">
              <span className={RULE_LABEL}>Shelf gaps</span>
              <span className="yago-hint truncate">every new {def.label} starts with these</span>
            </div>
            <ClearanceRow value={typeClearanceOf(sel, cfg)} onChange={patch => { void setTypeClearance(sel, patch); }} />
          </div>
        )}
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
  const controls = useThree(s => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null, invalidate = useThree(s => s.invalidate);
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
    if (cur.distanceTo(g) < 1) { cur.copy(g); goal.current = null; } else invalidate();   // istek üzerine çizim: süzülme bitene dek kare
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
          <span style={{ width: 16, height: 16, borderRadius: 8, background: '#6b6258', color: '#fff', fontSize: 9.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{letter}</span>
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
    const at = connSurfacePoint(part.surface, part.along, part.across, tB, 0, part.fromFace), n = new THREE.Vector3(...at.normal);
    const quat = new THREE.Quaternion().setFromUnitVectors(UP, n.clone().multiplyScalar(part.flip ? -1 : 1));
    quat.multiply(new THREE.Quaternion().setFromAxisAngle(UP, (part.spin * Math.PI) / 180));
    return { p: new THREE.Vector3(...at.pos).addScaledVector(n, -part.inset), q: quat };
  }, [part.surface, part.along, part.across, part.inset, part.spin, part.flip, part.fromFace, tB]);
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
        <span style={{ fontFamily: UI_FONT, fontSize: 10, fontWeight: 600, color: '#fff', background: '#6b6258', borderRadius: 5, padding: '2px 6px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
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
        const sp = connSurfacePoint(h.surface, h.along, h.across, tB, 0, h.fromFace);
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
      <Canvas flat frameloop="demand" dpr={[1, 2]} shadows camera={{ position: [R * 2.6, R * 2.6, R * 3], fov: 26, near: 1, far: 8000 }} gl={{ antialias: true, alpha: true }} style={{ touchAction: 'none' }}
        onPointerMissed={() => { if (mode === 'none') onSel(null); }}>
        <FrameDriver />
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
        <div className="absolute left-1/2 -translate-x-1/2 top-10 h-[22px] px-2.5 rounded-full bg-[#6b6258] text-white text-[10.5px] font-semibold flex items-center" style={{ fontFamily: UI_FONT }}>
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
  const [size, setSize] = useState({ w: 480, h: 320 });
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
    const read = () => { const r = el.getBoundingClientRect(); if (r.width > 10) setSize(s => (Math.abs(s.w - r.width) > 0.5 || Math.abs(s.h - r.height) > 0.5 ? { w: r.width, h: r.height } : s)); };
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
    // Parmak: nokta BIRAKINCA konur (basılı tutma ve iki parmak nokta bırakmasın); fare eskisi gibi basınca.
    if (e.pointerType === 'touch') { tapAt.current = pressStart(e.nativeEvent, false); return; }
    place(l, e.shiftKey);
  };
  const tapAt = useRef<PressAt | null>(null);
  const place = (l: { x: number; y: number }, shift: boolean) => {
    const hit = resolve(toModel(l.x, l.y), shift);
    if (tool === 'select') {
      const raw = toModel(l.x, l.y);
      let best: number | null = null, bd = 7 / view.k;
      op.shapes.forEach((s, i) => { const d = distToShape(s, raw); if (d < bd) { bd = d; best = i; } });
      setSelIdx(best);
    } else feed(hit.p);
  };
  const onUp = (e: React.PointerEvent) => {
    if (e.button === 0 && tapAt.current) { const still = pressStill(tapAt.current, e); tapAt.current = null; if (still) place(local(e), e.shiftKey); }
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
      else if (e.key === 'Delete' && !(inOwn && input.current!.value) && st.current.selIdx != null) { e.preventDefault(); removeSel(); }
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
    <div ref={box} data-touch-pad data-esc-empty onContextMenu={e => e.preventDefault()} className="relative w-full rounded-[9px] overflow-hidden ring-1 ring-[#e3ddd4] select-none"
      style={{ height: PREVIEW_H, background: '#faf8f5', overscrollBehavior: 'contain', cursor: tool === 'select' ? 'default' : 'crosshair', touchAction: 'none' }}
      onPointerMove={onMove} onPointerDown={onDown} onPointerUp={onUp} onPointerLeave={() => setCursor(null)}
      onClick={() => { if (!useTouch.getState().on) input.current?.focus({ preventScroll: true }); /* dokunmatikte her nokta ekran klavyesini açmasın: kutuya dokununca açılır */ }}>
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
      {hole.surface === 'bFace' ? <Mini label="Joint" title={acrossTip(hole.surface)}>{num(hole.across, v => onChange({ across: v }))}</Mini> : (
        <span className="shrink-0 inline-flex items-center gap-[2px]" onClick={stop}>
          <button type="button" onClick={() => onChange({ fromFace: !hole.fromFace })} className="text-[10px] font-semibold text-stone-400 hover:text-orange-600 underline decoration-dotted underline-offset-2"
            title={hole.fromFace ? 'Measured from the machined face of panel B, into its thickness — the hole keeps its distance to the face on any panel thickness. Click to measure from the centre.' : "Measured from the centre of panel B's thickness. Click to measure from the machined face instead (connectors whose body sits in a face pocket)."}>
            {hole.fromFace ? 'Face' : 'Centre'}</button>{num(hole.across, v => onChange({ across: v }))}
        </span>
      )}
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
function ConnOpRow({ op, index, selected, drawing, flangeOff, onSelect, onChange, onDraw, onRemove }: {
  op: ConnOp; index: number; selected: boolean; drawing: boolean; /** flanş operasyonu kapalı: flanş yuvası kesilmiyor */ flangeOff: boolean;
  onSelect: () => void; onChange: (patch: Partial<ConnOp>) => void; onDraw: () => void; onRemove: () => void;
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
      {op.surface === 'bFace' && (
        <button type="button" onClick={e => { stop(e); onChange({ flange: !op.flange }); }}
          title={op.flange ? (flangeOff ? 'Flange recess — NOT machined: the flange operation is switched off (the flange stays on the surface)' : 'Flange recess — machined only while the flange operation is on. Click to make it an ordinary operation.') : 'Mark this operation as the flange recess: it is machined only while the flange operation is on'}
          className={`shrink-0 h-[18px] px-1.5 rounded-[5px] text-[9.5px] font-bold tracking-[0.04em] transition-colors ${op.flange ? (flangeOff ? 'bg-stone-200 text-stone-400 line-through' : 'bg-orange-50 text-orange-700 ring-1 ring-orange-200') : 'text-stone-300 hover:text-stone-500'}`}>FLANGE</button>
      )}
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
            <EditCell className="col-span-4" label={part.surface === 'bFace' ? 'From joint' : part.fromFace ? 'From face' : 'From centre'} title={part.surface === 'bFace' ? acrossTip(part.surface) : `${acrossTip(part.surface)} — double-click the value's label to switch between centre and face`}>
              {part.surface !== 'bFace' && <button type="button" title={part.fromFace ? 'Measured from the machined face — click for centre' : 'Measured from the centre — click for the machined face'} onClick={() => onChange({ fromFace: !part.fromFace })}
                className="shrink-0 w-[14px] h-[14px] rounded-[4px] text-[8.5px] font-bold text-stone-400 hover:text-orange-600 ring-1 ring-[#e3ddd4]">{part.fromFace ? 'F' : 'C'}</button>}
              {num(part.across, v => onChange({ across: v }))}</EditCell>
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
      else if (e.key === 'Delete' && ref.current.sel && tag !== 'input' && tag !== 'select' && tag !== 'textarea') { e.preventDefault(); removeSelected(); }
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
  // Önizleme GEÇERLİ hali gösterir: flanş operasyonu kapalıyken flanş yuvası yok, bağlayıcı flanş kadar yukarıda (listeler kayıttaki — flanşlı — ölçüleri gösterir).
  const flange = flangeOf(draft), shown = useMemo(() => connEff(draft), [draft]);
  const setFlange = (p: Partial<NonNullable<Connector['flange']>>) => {
    const next = { on: draft.flange?.on ?? true, depth: draft.flange?.depth ?? 0, ...p };
    patch({ flange: next.depth > 0 ? next : undefined });
  };
  return (
    <>
      <div className="yago-pin sticky top-0 z-30 -mx-1.5 -mt-1.5 px-1.5 pt-1.5 pb-1.5 flex flex-col gap-1.5" onClick={stop}
        style={{ background: '#f8f6f2', boxShadow: '0 6px 10px -8px rgba(40,30,20,0.18)' }}>
        <EditorBar kind="Connector" name={draft.name} placeholder="Connector" onName={v => patch({ name: v })} draft={draft} stock={{ kind: 'connector', id: draft.id }}
          onSave={onSave} onDiscard={onCancel} canSave={!busy} saveTitle={busy ? 'Wait — the model is still importing' : 'Save the connector to the library and close'} />
        {drawOp
          ? <SketchPad op={drawOp} conn={draft} tB={tB} onShapes={shapes => changeOp(drawOp.id, { shapes })} onDone={() => setDrawId(null)} />
          : <JointPreview conn={shown} tA={tA} tB={tB} active={active} onActive={s => { setActive(s); }} mode={mode} onMode={m => { setMode(m); setPlaceId(null); }}
            holeRadius={holeDefaults.diameter / 2} sel={sel} onSel={setSel} onAddHole={addHole} onPlace={placePart} layers={layers} />}
      </div>
      <QbSection title="Connector" sub={draft.name || undefined}>
        <div className="flex flex-col gap-1.5" onClick={stop}>
          <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
            <EditCell label="Panel A thickness" title="Sample thickness of the passing panel — preview only; real panels use their own thickness"><QbNum value={tA} min={3} w={44} onCommit={v => patch({ tA: v })} /><Unit /></EditCell>
            <EditCell label="Panel B thickness" title="Sample thickness of the butting panel — preview only; real panels use their own thickness"><QbNum value={tB} min={3} w={44} onCommit={v => patch({ tB: v })} /><Unit /></EditCell>
          </div>
          <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
            <EditCell label="Flange" title="Thickness of the thin flange on top of the connector body (mm) — 0 = the connector has no flange"><QbNum value={draft.flange?.depth ?? 0} min={0} w={44} onCommit={v => setFlange({ depth: Math.min(5, Math.max(0, v)) })} /><Unit /></EditCell>
            <EditCell label="Flange recess" title="On: a shallow recess is machined for the flange (operations marked FLANGE) and the connector sits flush with the panel face. Off: no recess — the flange stays on the surface and the whole connector moves up by the flange thickness (models, the body pocket's depth, the screw / bolt holes in the other panel).">
              <QbSwitch on={!!flange?.on} disabled={!flange} onToggle={() => setFlange({ on: !flange?.on })} /></EditCell>
          </div>
          {flange && <div className="yago-hint px-1">{flange.on
            ? `Flush: the flange sits in a ${fmt1(flange.depth)} mm recess — the values below are for this position.`
            : `On the surface: no recess is machined; the connector sits ${fmt1(flange.depth)} mm higher and its pocket depth and the holes in the other panel follow (preview above). The values below stay as entered for the flush position.`}</div>}
          {(draft.brand || draft.code || draft.note) && (
            <div className="px-1 text-[10.5px] leading-[1.45] text-stone-500">
              {(draft.brand || draft.code) && <span className="font-semibold text-stone-600">{[draft.brand, draft.code].filter(Boolean).join(' · ')}{draft.note ? ' — ' : ''}</span>}{draft.note}
            </div>
          )}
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
              <ConnOpRow key={o.id} op={o} index={i} selected={sel === o.id} drawing={drawId === o.id} flangeOff={!!flange && !flange.on} onSelect={() => select(o.id, o.surface)}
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
/** Deliklerin kısa tarifi: hangi parçaya ne açılır — "face Ø15 · edge Ø8 · other Ø5" (B yüzü = bağlayıcının oturduğu yüz, B kenarı = dayanan
 *  panelin ucu, A = karşı panel). Aynı yüzde aynı çap bir kez yazılır; delik yoksa model / operasyon sayısı. */
const connHoleText = (c: Connector): string => {
  const place: Record<ConnSurface, string> = { bFace: 'face', bEdge: 'edge', aFace: 'other' }, seen = new Set<string>(), out: string[] = [];
  for (const h of [...c.holes].sort((a, b) => ['bFace', 'bEdge', 'aFace'].indexOf(a.surface) - ['bFace', 'bEdge', 'aFace'].indexOf(b.surface))) {
    const t = `${place[h.surface]} Ø${fmt1(h.diameter)}`; if (seen.has(t)) continue; seen.add(t); out.push(t);
  }
  if (c.ops.length) out.push(`${c.ops.length} operation${c.ops.length === 1 ? '' : 's'}`);
  return out.join(' · ') || connSummary(c);
};
const connSummary = (c: Connector): string => {
  const part = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : '');
  return [part(c.holes.length, 'hole'), part(c.ops.length, 'operation'), part(c.parts.length, 'model')].filter(Boolean).join(' · ') || 'empty';
};
/** Taslak üstte (AccessoriesPanel) tutulur: kategori değişip geri gelince (ör. katman eklemek için) düzenleme kaybolmaz. */
function ConnectorsPanel({ draft, setDraft, keepModels }: { draft: Connector | null; setDraft: (c: Connector | null) => void; /** açık ayak taslağının modelleri (silinmez) */ keepModels: string[] }) {
  const { connectors, accessoryLayers, connectorLayouts } = useStoreFields('connectors', 'accessoryLayers', 'connectorLayouts');
  const save = async () => {
    if (!draft) return;
    await saveConnector({ ...draft, name: draft.name.trim() || 'Connector', updatedAt: Date.now() });
    setDraft(null);
    await pruneUnusedAccessoryModels(keepModels);
  };
  const cancel = async () => { setDraft(null); await pruneUnusedAccessoryModels(keepModels); };
  // Liste: arama (ad, marka, kod) + marka başlıkları; kendi yaptıkların (markasız) "My connectors" başlığında en sonda.
  const [q, setQ] = useState('');
  const words = searchFold(q).split(/\s+/).filter(Boolean);
  const brandOf = (c: Connector) => c.brand ?? 'My connectors';
  const listed = connectors.filter(c => words.every(w => searchFold(`${c.name} ${c.brand ?? ''} ${c.code ?? ''}`).includes(w)));
  const brands = [...CONNECTOR_BRANDS.filter(b => listed.some(c => c.brand === b)), ...[...new Set(listed.map(brandOf))].filter(b => !CONNECTOR_BRANDS.includes(b) && b !== 'My connectors'),
    ...(listed.some(c => !c.brand) ? ['My connectors'] : [])];
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-connector-list data-editor-scope={draft ? '' : undefined}>
      {draft ? <ConnectorEditor draft={draft} setDraft={setDraft} layers={accessoryLayers} onSave={() => void save()} onCancel={() => void cancel()} /> : (
        <>
          {connectors.length > 6 && (
            <div className="yago-cell h-[30px] px-2 flex items-center gap-1.5">
              <Search size={13} strokeWidth={2.2} className="shrink-0 text-stone-400" />
              <input type="text" value={q} onChange={e => setQ(e.target.value)} placeholder="Search connectors — name, brand, code" spellCheck={false}
                className="flex-1 min-w-0 bg-transparent outline-none text-[12px] text-stone-800 placeholder:text-stone-400" data-connector-search />
              {q && <button type="button" title="Clear" onClick={() => setQ('')} className="shrink-0 text-stone-400 hover:text-stone-700"><X size={12} strokeWidth={2.2} /></button>}
            </div>
          )}
          <QbSection title="Connectors" sub={connectors.length ? String(connectors.length) : undefined}
            trailing={<div className="flex items-center gap-1">
              <CardAction compact icon={FlaskConical} label="Sample" title="Add a ready-made cam connector to test with: Ø15 cam pocket on the panel face, Ø8 bolt bore in its edge, Ø5 hole in the other panel, with a cam + bolt model"
                onClick={() => void addSampleConnector(connectors.some(c => c.name === 'Connector 1') ? `Connector ${connectors.length + 1}` : 'Connector 1')} />
              <CardAction compact icon={Plus} label="New" title="New connector" onClick={() => setDraft(newConnector(`Connector ${connectors.length + 1}`))} />
            </div>}>
            {!connectors.length ? <div className="yago-hint px-1 py-0.5">None yet — a connector describes what is machined on two joined panels (holes, pockets, grooves) and its 3D model. Layouts decide where it sits along a joint; panel types decide which edges get a layout.</div>
              : !listed.length ? <div className="yago-hint px-1 py-0.5">No connector matches “{q}”.</div> : (
              <div className="flex flex-col gap-1">
                {brands.map(b => (
                  <React.Fragment key={b}>
                    {brands.length > 1 && <div className="px-1.5 pt-1 text-[9.5px] font-bold tracking-[0.12em] uppercase text-stone-400">{b}</div>}
                    {listed.filter(c => brandOf(c) === b).map(c => {
                      const uses = connectorUseCount(c.id, connectorLayouts), edit = () => setDraft(cloneConnector(c));
                      const sub = [...(c.code ? [c.code] : []), connHoleText(c), uses ? `in ${uses} layout${uses === 1 ? '' : 's'}` : 'in no layout'].join(' · ');
                      return (
                        <LibRow key={c.id} id={c.id} data={{ 'data-connector': c.name }} art={<ConnGlyph conn={c} w={64} h={44} />} name={c.name}
                          title={[c.name, sub, c.note].filter(Boolean).join('\n')} sub={sub} onEdit={edit}
                          onDelete={() => void deleteConnector(c.id).then(() => pruneUnusedAccessoryModels(keepModels))} deleteTitle={uses ? 'Delete — the layout rules that use it are left without a connector' : 'Delete'} />
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            )}
          </QbSection>
        </>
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

/** KAPAK VİDALARI (ön panelin kartında — tek yeri burası): aç / kapat · ÖNDEN resim (delikler + S / B / T harfleri hücrelerle aynı) · ön paneldeki
 *  ve kapaktaki deliğin çapı / derinliği · dizilim. Delikler kasanın ölçüsünü izler: resimdeki örnek kasa, dolapta çekmecenin kendi ölçüsü. */
function DrawerFrontFixBlock({ cfg, size, num }: { cfg: DrawerBoxConfig; size: { w: number; h: number }; num: ReturnType<typeof hintCells>['num'] }) {
  const f = cfg.frontFix, note = drawerFrontFixNote(cfg), pts = drawerFrontFixPoints({ ...cfg, frontFix: { ...f, on: true } }, size);
  const W = 320, H = 118, k = Math.min((W - 110) / Math.max(1, size.w), (H - 52) / Math.max(1, size.h)), bw = size.w * k, bh = size.h * k, x0 = (W - bw) / 2, yb = (H + bh) / 2;
  const X = (x: number) => x0 + x * k, Y = (y: number) => yb - y * k, two = pts.some(q => Math.abs(q.y - pts[0].y) > 0.5), p0 = pts[0], pT = pts[pts.length - 1];
  // Harf rozetleri panelin DIŞINDA durur (delikleri örtmez); kesikli çizgi ölçünün nereden nereye olduğunu gösterir.
  const tag = (x: number, y: number, t: string) => (
    <g><circle cx={x} cy={y} r={7} fill="#44403c" /><text x={x} y={y + 3.1} textAnchor="middle" fontSize={8.5} fontWeight={700} fill="#fff" fontFamily="Inter, system-ui, sans-serif">{t}</text></g>
  );
  const dim = (x1: number, y1: number, x2: number, y2: number) => <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#ea580c" strokeWidth={1.1} strokeDasharray="3 2" />;
  return (
    <div data-drawer-frontfix={f.on ? 'on' : 'off'}>
      <div className={DRAWER_BLOCK}>Screws to the door</div>
      <Segmented active={f.on ? 'on' : 'off'} height={30} onPick={v => setDrawerFrontFix({ on: v === 'on' }, 0)} items={[
        { key: 'off', label: 'No screw holes', title: 'Nothing is drilled between the front panel and the door' },
        { key: 'on', label: 'Drill screw holes', title: 'Holes through the front panel and matching holes in the back of the door' },
      ]} />
      {f.on && (
        <div className="pt-1.5 flex flex-col gap-1.5">
          <svg viewBox={`0 0 ${W} ${H}`} className="block w-full rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" data-drawer-frontfix-art aria-hidden>
            <rect x={x0} y={yb - bh} width={bw} height={bh} fill="#f6ecd4" stroke="#8a8073" strokeWidth={1} />
            <text x={W / 2} y={yb - bh / 2 + 3} textAnchor="middle" fontSize={8.5} fontWeight={600} letterSpacing="0.08em" fill="#b9ac93" fontFamily="Inter, system-ui, sans-serif">FRONT PANEL</text>
            {p0 && <>
              {dim(x0 - 16, Y(p0.y), X(p0.x), Y(p0.y))}{tag(x0 - 22, Y(p0.y), 'S')}
              {two && <>{dim(X(p0.x), yb + 9, X(p0.x), Y(p0.y))}{tag(X(p0.x), yb + 15, 'B')}{dim(X(pT.x), yb - bh - 9, X(pT.x), Y(pT.y))}{tag(X(pT.x), yb - bh - 15, 'T')}</>}
            </>}
            {pts.map((q, i) => <g key={i}><circle cx={X(q.x)} cy={Y(q.y)} r={3.8} fill="#fffdf9" stroke="#1c1917" strokeWidth={1.1} /><circle cx={X(q.x)} cy={Y(q.y)} r={1.4} fill="#1c1917" /></g>)}
          </svg>
          <Segmented active={String(f.rows)} height={28} onPick={v => setDrawerFrontFix({ rows: v === '1' ? 1 : 2 }, 0)} items={[
            { key: '2', label: 'Two rows', title: 'A row of screws near the bottom and one near the top' }, { key: '1', label: 'One row', title: 'One row of screws at the middle of the height' },
          ]} />
          <div className="grid grid-cols-2 gap-x-1 gap-y-1" style={QB_CELL_ROW}>
            <span title="S — from each side edge of the box to the first screw column">{num('S · Sides', 'ffs', f.side, v => setDrawerFrontFix({ side: v }), false, 5)}</span>
            <span title="A third screw column in the middle when the box is at least this wide (0 = never)">{num('Middle ≥', 'ffm', f.midFrom, v => setDrawerFrontFix({ midFrom: v }), false, 0)}</span>
            <span title="B — from the bottom edge of the box up to the lower row">{num('B · Bottom', 'ffb', f.bottom, v => setDrawerFrontFix({ bottom: v }), f.rows === 1, 5)}</span>
            <span title="T — from the top edge of the box down to the upper row">{num('T · Top', 'fft', f.top, v => setDrawerFrontFix({ top: v }), f.rows === 1, 5)}</span>
          </div>
          <div>
            <div className={DRAWER_BLOCK}>Hole in the front panel</div>
            <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
              {num('Diameter', 'ffd', f.frontD, v => setDrawerFrontFix({ frontD: v }), false, 0.5)}
              {num('Depth', 'ffp', f.frontDepth, v => setDrawerFrontFix({ frontDepth: v }), false, 0.5)}
            </div>
          </div>
          <div>
            <div className={DRAWER_BLOCK}>Matching hole in the door</div>
            <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
              {num('Diameter', 'fdd', f.doorD, v => setDrawerFrontFix({ doorD: v }), false, 0.5)}
              {num('Depth', 'fdp', f.doorDepth, v => setDrawerFrontFix({ doorDepth: v }), false, 0.5)}
            </div>
          </div>
          <div className="yago-hint px-0.5">
            {f.frontDepth >= cfg.parts.front.thickness - 0.05 ? 'The front panel hole goes right through.' : `The front panel hole is ${fmt1(f.frontDepth)} deep, from the face that touches the door.`}{' '}
            {drawerDoorStandIn(cfg) ? 'In a cabinet the matching holes are drilled into the back of the drawer front.' : 'The matching holes go into the hidden door.'}
          </div>
        </div>
      )}
      {note && <div className="px-0.5 pt-1 text-[11px] font-semibold text-[#b45309]" data-drawer-frontfix-note>{note}</div>}
    </div>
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
  const bodyP = shapes.find(x => x.id === bodyId)?.parameters as Record<string, number> | undefined, boxSize = { w: bodyP?.width || 500, h: bodyP?.height || 150 };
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
        {slot === 'front' && cfg.type === 'wood' && <DrawerFrontFixBlock cfg={cfg} size={boxSize} num={num} />}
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
          className="h-[28px] px-3 rounded-[7px] bg-[#6b6258] hover:bg-[#5c544b] disabled:opacity-50 disabled:pointer-events-none text-white text-[11.5px] font-semibold flex items-center gap-1 transition-colors"><Check size={12} strokeWidth={2.8} />Save &amp; close</button>
        <button type="button" data-drawer-discard disabled={busy} onClick={() => void close(false)} title="Close without saving"
          className="h-[28px] px-2.5 rounded-[7px] text-[11.5px] font-medium text-stone-500 hover:text-stone-900 hover:bg-[#ece7e0] disabled:opacity-50 disabled:pointer-events-none transition-colors">Discard</button>
      </div>
      <div className="flex-1 min-h-0 flex">
        {/* SAHNE: 3B tuval bu yuvanın tam üstüne oturur (DraftViewport). */}
        <div className="flex-1 min-w-0 flex flex-col p-2 pr-1.5 gap-1.5">
          <div className="shrink-0 h-[26px] flex items-center gap-2 px-1">
            <span className="text-[11px] font-semibold text-stone-600">Picture of the box</span>
            <span className="yago-hint min-w-0 truncate">{touchText('click a part · drag to turn · wheel to zoom')}</span>
            <span className="flex-1" />
            {cfg.door.on && standIn && (
              <button type="button" data-drawer-door-toggle aria-pressed={drawerDoorShown} onClick={() => setDrawerDoorShown(!drawerDoorShown)}
                title={drawerDoorShown ? 'Hide the stand-in door' : 'Show where the cabinet’s door will be — a green stand-in outside the box, not a part of it'}
                className={`h-[24px] px-2 rounded-[6px] ring-1 ring-[#ddd6cc] text-[11px] font-semibold flex items-center gap-1.5 transition-colors ${drawerDoorShown ? 'bg-white text-stone-600 hover:text-stone-900' : 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50]'}`}>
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
          <StockLink kind="box" id={edit.boxId} name={edit.name} />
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
              <LibRow key={bx.id} id={bx.id} data={{ 'data-drawer-row': bx.id }} art={<DrawerBoxArt cfg={normalizeDrawerConfig(bx.config)} />} name={bx.name} dim={opening === bx.id}
                sub={<>{DRAWER_TYPE_LABEL[bx.config.type]} · {drawerSummary(normalizeDrawerConfig(bx.config))} · {fmt1(bx.size.w)} × {fmt1(bx.size.h)} × {fmt1(bx.size.d)}</>}
                onEdit={() => void open({ boxId: bx.id })} editTitle="Open this drawer box in the workshop" onCopy={() => void duplicateDrawerBox(bx.id)} onDelete={() => void deleteDrawerBox(bx.id)} />
            ))}
          </div>
        )}
      </QbSection>
    </div>
  );
}
/* ═════════════════════════════════ ÇEKMECE RAYLARI ═════════════════════════════════
   Ray = ray AİLESİ (çekirdek: DrawerService 6. bölüm). Düzenleyici = SAHNE + KILAVUZ. Solda rayın kendi 3B sahnesi: dolabın yanı, kapak, RAY
   (hep tipin temsili profili — model yüklenmez; ray SABİTTİR, sıfırı demirin en altıdır) ve kasanın köşesi — hepsi rayın AYARLARINDAN kurulur,
   ölçüler sahnenin İÇİNDE durur ve rozetine tıklanıp yazılır. Sağda beş adım (aynı anda biri açık); açık adım sahnenin bakışını seçer:
     1 tip · 2 boylar · 3 kasa ENİNE nasıl oturur (ÖNDEN KESİT; kasa panel kalınlıkları da burada) · 4 DERİNLİKTE (yandan) ·
     5 ray ve vida delikleri (yandan: rayın metalinin yüksekliği, vida hattı, delikler METALİN ÜSTÜNDE; her delik "şu boydan uzun raylarda").
   Yön küpünde bir yüze tıklanınca kamera kendiliğinden ortografiğe geçer, elle döndürülüp bırakılınca perspektife döner (ana sahnedeki kural). */
const RL = {
  panel: '#f7f2e8', panelLine: '#d9cfbe', back: '#e6dac6', door: '#0d9488', rail: '#8ea4ba', railLine: '#34495e', ink: '#57534e', mute: '#a39b91',
  dim: '#8f877c', sel: '#ea580c', hole: '#2b2622', box: '#f1e7d3', boxLine: '#8a8073', metal: '#cfdbe7', metalLine: '#587088',
} as const;
/** Sahnedeki parça renkleri. Ray ÇELİK MAVİSİ (sıcak tonlu dolabın içinde ayrışsın): taşıyıcı koyu, kızak orta, metal yanak açık; tutucu ve ön
 *  parça ara ton — kesitte hepsi ayrışır. */
const RS = {
  cab: '#dfcdab', cabLine: '#7f725f', cabBack: '#efe7d8', box: '#f6ecd4', boxLine: '#6f6557', bottom: '#fbf4e3', far: '#f5efe2', member: '#2f4a66', slide: '#7f9bb8', side: '#c5d5e4', steelLine: '#1c2f44',
  holder: '#a9bed3', innerFront: '#b3c6d9', sideDark: '#6f8aa6',
  bg: '#f9f6f1',
} as const;
const LetterBadge = ({ letter, on }: { letter: string; on?: boolean }) => (
  <span className={`shrink-0 inline-flex items-center justify-center w-[16px] h-[16px] rounded-full text-[9.5px] font-bold leading-none text-white ${on ? 'bg-[#ea580c]' : 'bg-[#44403c]'}`}>{letter}</span>
);
const noRay = () => null;
/** Taban, kasa yanındaki kanala bu kadar girer (yalnız resim: gerçek değer kasanın kendi ayarıdır) · resimde çizilen kasa yüksekliği. */
const RAIL_ART_INSET = 8, RAIL_BOX_H: Record<DrawerRailType, number> = { wood: 110, metal: 96, telescopic: 110 };
/** Teleskopik rayda taban kanalı kasanın kendi ayarıdır (ray onu belirlemez): resimlerde bu temsili değerle çizilir. */
const TELE_ART_GROOVE = 10;
/** Resimde kasanın altı rayın altından ne kadar yukarıda: gizli / metal ray `lift`; teleskopikte ray kasanın yanında (ortasında ya da alttan ölçüyle). */
const artLift = (rail: Pick<DrawerRail, 'type' | 'lift' | 'railH' | 'teleAt' | 'teleUp'>, boxH: number): number => (rail.type === 'telescopic' ? -railDrop(rail, boxH) : rail.lift);

/* ───────── Tip resmi: rayın KESİTİ (DrawerService.railSection — sahnedeki profille aynı çizgi) + dolabın yanı + kasanın köşesi ───────── */
const p2path = (pts: RailPt[]): string => `M${pts.map(p => `${round1(p[0])} ${round1(-p[1])}`).join('L')}Z`;
const TONE_FILL: Record<RailSectionPart['tone'], string> = { member: '#4f565d', slide: '#98a0a8', side: '#e4e8eb' };
function RailTypeArt({ type }: { type: DrawerRailType }) {
  const d = DRAWER_RAIL_DEFAULTS[type], parts = useMemo(() => railSection(DRAWER_RAIL_DEFAULTS[type]), [type]);
  const metal = type === 'metal', tele = type === 'telescopic', X1 = 92, lift = artLift(d, 78), top = metal ? lift + RAIL_METAL_SIDE_H : lift + (tele ? 78 : 58);
  const lo = Math.min(-5, lift - 6), gs = tele ? TELE_ART_GROOVE : d.grooveStart;
  const rect = (x0: number, x1: number, y0: number, y1: number, fill: string, stroke: string, dash?: string) =>
    <rect x={x0} y={-y1} width={x1 - x0} height={y1 - y0} fill={fill} stroke={stroke} strokeWidth={1} strokeDasharray={dash} vectorEffect="non-scaling-stroke" />;
  return (
    <svg viewBox={`-24 ${-(top + 8)} ${X1 + 28} ${top + 11 - lo}`} className="w-full h-full" preserveAspectRatio="xMidYMid meet" aria-hidden>
      {rect(-18, 0, lo, top + 5, RL.panel, RL.panelLine)}
      {metal ? (
        <>
          {rect(d.backGap, X1, lift + d.bottomT, top - 10, '#fdfaf3', RL.boxLine, '3 2.5')}
          {rect(d.bottomGap, X1, lift, lift + d.bottomT, RL.box, RL.boxLine)}
        </>
      ) : (
        <>
          {rect(d.sideGap, d.sideGap + d.panelT, lift, top, RL.box, RL.boxLine)}
          {rect(d.sideGap + d.panelT - RAIL_ART_INSET, X1, lift + gs, lift + gs + d.bottomT, '#fdf9ef', RL.boxLine)}
        </>
      )}
      {parts.filter(p => p.only == null).map(p => <path key={p.key} d={p2path(p.outer) + (p.hole ? p2path(p.hole) : '')} fillRule="evenodd" fill={TONE_FILL[p.tone]} stroke="#2f3439" strokeWidth={0.7} vectorEffect="non-scaling-stroke" />)}
      <path d={`M${X1} ${-(top - 4)} l-4 6 l8 6 l-4 6 M${X1} ${-(lift + 26)} l-4 6 l8 6 l-4 6`} fill="none" stroke="#c9c1b5" strokeWidth={1} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
function RailTypeCards({ value, onPick }: { value: DrawerRailType | null; onPick: (t: DrawerRailType) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5" data-rail-types>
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

/* ───────── SAHNE: kamera ─────────
   Tek perspektif kamera. "Ortografik" = çok dar açı (1.4°) + uzak duruş: odak düzlemindeki kadraj korunarak açı daraltılır → görüntü ortografikle
   aynıdır, kamera / denetim değişmez (geçişte hedef ve sürükleme kopmaz). Kural ana sahnedekiyle aynı: eksene dik bakış (küp yüzü, Front / Side)
   → ortografik; köşe / kenar bakışı ya da elle döndürme → perspektif. */
// "Ortografik" bakış çok dar açılı perspektiftir (kamera uzakta). 1.4°'de 500 mm derinlikteki parçalar %4 küçülüyordu — önden bakışta arka
// panel ve ray kayık görünüyordu ("perspektif gibi"). 0.1°'de fark binde 3'ün altında: düz, gerçek önden / yandan görünüş.
const STAGE_FOV = 30, STAGE_ORTHO_FOV = 0.1;
/** `pts` verilirse kadraj kutuyla değil bu noktaların GERÇEK izdüşümüyle kurulur (perspektifte öndeki köşeler de taşmaz). */
interface StageView { dir: Vec3; min: Vec3; max: Vec3; ortho: boolean; pts?: Vec3[] }
interface StageRigApi { snap: (dir: THREE.Vector3) => void }
/** Sığdırma kipi (iç çekmece sahnesi): ekranın üst / alt / yan payları (px, düğmeler örtmesin) ve yakınlaştırma sınırı (sığan kadrajın katı:
 *  [en yakın, en uzak]). Yön küpü de kadrajı yeniden kurar. */
interface StageFit { inset: { t: number; b: number; l: number; r: number }; zoom: [number, number] }
type RigState = { dir: THREE.Vector3; target: THREE.Vector3; half: number; tan: number };
const tanHalf = (fov: number) => Math.tan(THREE.MathUtils.degToRad(fov) / 2);
function StageRig({ api, view, viewKey, refitKey = '', R, onOrtho, fit }: { api: React.MutableRefObject<StageRigApi | null>; view: StageView; viewKey: string; /** sığdırma kipi: değişince kullanıcının baktığı YÖN korunarak yeniden sığdırılır (kart açıldı, ölçü eklendi) */ refitKey?: string; /** sahnenin yarıçapı (kırpma düzlemleri) */ R: number; onOrtho: (o: boolean) => void; fit?: StageFit }) {
  const camera = useThree(s => s.camera) as THREE.PerspectiveCamera, size = useThree(s => s.size), invalidate = useThree(s => s.invalidate);
  const controls = useThree(s => s.controls) as unknown as (THREE.EventDispatcher<{ start: object; end: object }> & { target: THREE.Vector3; update: () => void; minDistance: number; maxDistance: number }) | null;
  const anim = useRef<{ t0: number; dur: number; from: RigState; to: RigState; q: THREE.Quaternion } | null>(null);
  // Ortografik görünüş fareyle dönerken perspektif DÖNÜŞLE BİRLİKTE açılır (bırakınca "sonradan genişleme" olmasın): yalnız açı / uzaklık
  // canlandırılır, yönü OrbitControls yürütmeye devam eder (tek kamera — sürükleme kopmaz).
  const open = useRef<{ t0: number; dur: number; from: number; to: number; half: number } | null>(null);
  const drag = useRef<THREE.Vector3 | null>(null);
  const live = useRef({ ortho: false, placed: false, touched: false, view, R, fitHalf: 0 }); live.current.view = view; live.current.R = R;
  const stateNow = (): RigState => {
    const target = controls!.target.clone(), off = camera.position.clone().sub(target), dist = off.length() || 1, tan = tanHalf(camera.fov);
    return { dir: off.normalize(), target, half: dist * tan, tan };
  };
  const place = (s: RigState) => {
    const dist = s.half / s.tan, span = live.current.R * 6;
    camera.fov = THREE.MathUtils.radToDeg(Math.atan(s.tan)) * 2;
    camera.position.copy(s.target).addScaledVector(s.dir, dist);
    camera.near = dist > span * 1.2 ? dist - span : Math.max(0.5, dist / 200); camera.far = dist + span;
    camera.updateProjectionMatrix();
    // Yakınlaştırma sınırı: sığan kadrajın katları (uzaklık = yarı yükseklik / tan; geçişte o anki kadraj sınırın dışında kalmasın).
    if (fit && live.current.fitHalf > 0) {
      controls!.minDistance = Math.min(live.current.fitHalf * fit.zoom[0], s.half) / s.tan;
      controls!.maxDistance = Math.max(live.current.fitHalf * fit.zoom[1], s.half) / s.tan;
    }
    controls!.target.copy(s.target); controls!.update();
  };
  const go = (to: { dir: THREE.Vector3; target: THREE.Vector3; half: number; ortho: boolean }, dur: number) => {
    if (!controls?.target) return;
    const dir = to.dir.clone().normalize();
    if (Math.abs(dir.y) > 0.999) dir.set(0, Math.sign(dir.y), 0.0012).normalize();   // tam üstten / alttan: yön açısı tanımlı kalsın (ön taraf ekranın altında)
    const end: RigState = { dir, target: to.target.clone(), half: to.half, tan: tanHalf(to.ortho ? STAGE_ORTHO_FOV : STAGE_FOV) };
    if (live.current.ortho !== to.ortho) { live.current.ortho = to.ortho; onOrtho(to.ortho); }
    open.current = null;
    if (!live.current.placed || dur <= 0) { anim.current = null; live.current.placed = true; place(end); return; }
    const from = stateNow();
    anim.current = { t0: performance.now(), dur, from, to: end, q: new THREE.Quaternion().setFromUnitVectors(from.dir, end.dir) };
  };
  /** Bakış + kutu → hedef ve kadraj: kutu ekrana (en–boy oranıyla) sığacak yarı yükseklik. */
  const frame = (v: StageView) => {
    const d = new THREE.Vector3(...v.dir).normalize(), dd = Math.abs(d.y) > 0.999 ? new THREE.Vector3(0, Math.sign(d.y), 0.0012).normalize() : d;
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dd).normalize(), up = new THREE.Vector3().crossVectors(dd, right).normalize();
    const c = new THREE.Vector3((v.min[0] + v.max[0]) / 2, (v.min[1] + v.max[1]) / 2, (v.min[2] + v.max[2]) / 2), p = new THREE.Vector3();
    let hx = 1, hy = 1;
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? v.max[0] : v.min[0], i & 2 ? v.max[1] : v.min[1], i & 4 ? v.max[2] : v.min[2]).sub(c);
      hx = Math.max(hx, Math.abs(p.dot(right))); hy = Math.max(hy, Math.abs(p.dot(up)));
    }
    const aspect = size.width / Math.max(1, size.height);
    if (fit && v.pts?.length) {
      const f = fitPts(v.pts, dd, right, up, tanHalf(v.ortho ? STAGE_ORTHO_FOV : STAGE_FOV));
      live.current.fitHalf = f.half;
      return { dir: dd.clone(), ...f, ortho: v.ortho };
    }
    return { dir: d, target: c, half: Math.max(hy, hx / Math.max(0.2, aspect)) * (v.ortho ? 1.05 : 1.28), ortho: v.ortho };
  };
  /** TAM SIĞDIRMA: kamera C = a·sağ + b·yukarı + c·yön. Her nokta güvenli dikdörtgenin (payların içi) içinde kalsın diye x ve y ayrı ayrı
   *  doğrusal koşul verir; en yakın c ikiye bölmeyle bulunur, a / b o c'de izin verilen aralığın ortası (kadraj ortalanır). */
  const fitPts = (pts: Vec3[], dd: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, tan: number) => {
    const W = Math.max(1, size.width), H = Math.max(1, size.height), ins = fit!.inset;
    const kx = tan * W / H, ky = tan;
    const xl = -1 + (2 * ins.l) / W, xr = 1 - (2 * ins.r) / W, yb = -1 + (2 * ins.b) / H, yt = 1 - (2 * ins.t) / H;
    const P = pts.map(q => { const v = new THREE.Vector3(...q); return [v.dot(right), v.dot(up), v.dot(dd)] as const; });
    const dMin = Math.min(...P.map(q => q[2])), dMax = Math.max(...P.map(q => q[2]));
    /** c'de x (k = 0) ya da y (k = 1) için a / b aralığı (lo ≤ hi ise sığar). */
    const span = (c: number, k: 0 | 1) => {
      const kk = k ? ky : kx, lo1 = k ? yt : xr, hi1 = k ? yb : xl;
      let lo = -Infinity, hi = Infinity;
      for (const q of P) { const z = c - q[2]; lo = Math.max(lo, q[k] - lo1 * kk * z); hi = Math.min(hi, q[k] - hi1 * kk * z); }
      return [lo, hi] as const;
    };
    const ok = (c: number) => { const x = span(c, 0), y = span(c, 1); return x[0] <= x[1] && y[0] <= y[1]; };
    let lo = dMax + 1, hi = dMax + 1 + (dMax - dMin + 100);
    for (let i = 0; i < 60 && !ok(hi); i++) hi = dMax + (hi - dMax) * 2;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
    const sx = span(hi, 0), sy = span(hi, 1), a = (sx[0] + sx[1]) / 2, b = (sy[0] + sy[1]) / 2, dc = (dMin + dMax) / 2;
    const target = right.clone().multiplyScalar(a).addScaledVector(up, b).addScaledVector(dd, dc), half = (hi - dc) * tan;
    return { target, half };
  };
  /** DÖNERKEN DE SIĞAR (Goker, 25 Ara 2026: "dolap dönerken sahnenin dışına çıkıyor"): sürüklemenin her karesinde o anki yönden yeniden tam
   *  sığdırılır; yönü OrbitControls yürütür, kullanıcının tekerlekle verdiği yakınlık (sığan kadrajın katı) korunur. */
  const keepFit = (s: RigState, tan: number): RigState => {
    const pts = live.current.view.pts;
    if (!fit || !pts?.length) return { ...s, tan };
    const right = new THREE.Vector3(0, 1, 0).cross(s.dir);
    if (right.lengthSq() < 1e-10) return { ...s, tan };
    right.normalize();
    const zoom = live.current.fitHalf > 0 ? s.half / live.current.fitHalf : 1, f = fitPts(pts, s.dir, right, new THREE.Vector3().crossVectors(s.dir, right).normalize(), tan);
    live.current.fitHalf = f.half;
    return { dir: s.dir, target: f.target, half: f.half * zoom, tan };
  };
  // Adım / bakış / boy değişti → o bakışa süzül. Sahne yuvasının boyu değişince (şerit genişlerken) kullanıcı kamerayı oynatmadıysa yeniden kadrajla.
  useEffect(() => { live.current.touched = false; go(frame(view), 520); }, [viewKey, !!controls]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!live.current.placed) return;
    if (!live.current.touched) go(frame(live.current.view), 0);
    else if (fit) { const s = stateNow(); go(frame({ ...live.current.view, dir: s.dir.toArray() as Vec3, ortho: live.current.ortho }), 0); }
  }, [size.width, size.height]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fit || !live.current.placed || !controls?.target) return;
    const s = live.current.touched ? stateNow() : null;
    go(frame(s ? { ...live.current.view, dir: s.dir.toArray() as Vec3, ortho: live.current.ortho } : live.current.view), 260);
  }, [refitKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!controls?.addEventListener) return;
    let d0: THREE.Vector3 | null = null;
    const dirOf = () => camera.position.clone().sub(controls.target).normalize();
    const onStart = () => { live.current.touched = true; anim.current = null; d0 = dirOf(); drag.current = d0.clone(); };
    // Ortografikte görünüm döndürülüp bırakıldı → perspektife (sürüklerken geçilmez: sürükleme kopmasın).
    const onEnd = () => { drag.current = null; if (live.current.ortho && d0 && dirOf().angleTo(d0) > 0.02) { const s = stateNow(); go({ dir: s.dir, target: s.target, half: s.half, ortho: false }, 420); } };
    controls.addEventListener('start', onStart); controls.addEventListener('end', onEnd);
    return () => { controls.removeEventListener('start', onStart); controls.removeEventListener('end', onEnd); };
  }, [controls, camera]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api.current = {
      snap: dir => {
        if (!controls?.target) return;
        const s = stateNow(), d = dir.clone().normalize(), ortho = Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)) > 0.999;
        live.current.touched = true;
        // Sığdırma kipinde küp yeni yönden yine TAM kadrajlar; ötekinde yakınlık / hedef korunur.
        if (fit && live.current.view.pts?.length) go(frame({ ...live.current.view, dir: [d.x, d.y, d.z], ortho }), 380);
        else go({ dir: d, target: s.target, half: s.half, ortho }, 380);
      },
    };
    return () => { api.current = null; };
  });
  useFrame(() => {
    const a = anim.current;
    if (!controls?.target) return;
    if (a) {
      const t = Math.min(1, (performance.now() - a.t0) / a.dur), e = t * t * (3 - 2 * t);
      place({
        dir: a.from.dir.clone().applyQuaternion(new THREE.Quaternion().slerp(a.q, e)), target: a.from.target.clone().lerp(a.to.target, e),
        half: a.from.half + (a.to.half - a.from.half) * e, tan: Math.exp(Math.log(a.from.tan) + (Math.log(a.to.tan) - Math.log(a.from.tan)) * e),
      });
      if (t >= 1) anim.current = null; else invalidate();
      return;
    }
    if (drag.current && live.current.ortho && !open.current && camera.position.clone().sub(controls.target).normalize().angleTo(drag.current) > 0.012) {
      const s = stateNow();
      live.current.ortho = false; onOrtho(false);
      open.current = { t0: performance.now(), dur: 320, from: s.tan, to: tanHalf(STAGE_FOV), half: s.half };
    }
    const o = open.current;
    if (o) {
      const t = Math.min(1, (performance.now() - o.t0) / o.dur), e = t * t * (3 - 2 * t), s = stateNow();
      place(keepFit({ ...s, half: fit ? s.half : o.half }, Math.exp(Math.log(o.from) + (Math.log(o.to) - Math.log(o.from)) * e)));
      if (t >= 1) open.current = null; else invalidate();
      return;
    }
    if (fit && drag.current) { const s = stateNow(); place(keepFit(s, s.tan)); return; }
    // Tekerlekle yaklaşıp uzaklaşınca kırpma düzlemleri uzaklığı izler.
    const dist = camera.position.distanceTo(controls.target), span = live.current.R * 6, near = dist > span * 1.2 ? dist - span : Math.max(0.5, dist / 200);
    if (Math.abs(near - camera.near) > camera.near * 0.05 || Math.abs(dist + span - camera.far) > camera.far * 0.05) { camera.near = near; camera.far = dist + span; camera.updateProjectionMatrix(); }
  });
  return null;
}

/* ───────── SAHNE: parçalar ───────── */
const RAIL_TAG: React.CSSProperties = { fontFamily: UI_FONT, fontSize: 9, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', whiteSpace: 'nowrap', pointerEvents: 'none', textShadow: '0 0 3px #fbfaf7, 0 0 3px #fbfaf7, 0 0 2px #fbfaf7' };
const StageTag = ({ at, text, color = '#8a8378' }: { at: Vec3; text: string; color?: string }) => (
  <Html position={at} center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}><span style={{ ...RAIL_TAG, color }}>{text}</span></Html>
);
/** Kenar çizgileri (kalın çizgi: teknik resim gibi net okunur). */
function EdgeLines({ geo, angle = 1, color, width = 1.7, opacity = 1 }: { geo: THREE.BufferGeometry; angle?: number; color: string; width?: number; opacity?: number }) {
  const pts = useMemo(() => {
    const e = new THREE.EdgesGeometry(geo, angle), a = e.getAttribute('position').array as ArrayLike<number>, out: Vec3[] = [];
    for (let i = 0; i + 2 < a.length; i += 3) out.push([a[i], a[i + 1], a[i + 2]]);
    e.dispose();
    return out;
  }, [geo, angle]);
  return pts.length ? <Line points={pts} segments color={color} lineWidth={width} transparent opacity={opacity} raycast={noRay} /> : null;
}
/** Düz levha (dolabın yanı, kasa panelleri, kapak): dolgu + kenar çizgileri. Boyu sıfıra inen levha çizilmez (kesitte öne taşan parça). */
function StageSlab({ min, max, color, line = RS.boxLine, opacity = 1 }: { min: Vec3; max: Vec3; color: string; line?: string; opacity?: number }) {
  const sx = max[0] - min[0], sy = max[1] - min[1], sz = max[2] - min[2];
  const geo = useMemo(() => new THREE.BoxGeometry(Math.max(0.01, sx), Math.max(0.01, sy), Math.max(0.01, sz)), [sx, sy, sz]);
  useEffect(() => () => geo.dispose(), [geo]);
  if (sx <= 0.05 || sy <= 0.05 || sz <= 0.05) return null;
  const ghost = opacity < 1;
  return (
    <group position={[(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]}>
      <mesh geometry={geo} raycast={noRay} renderOrder={ghost ? 4 : 0}>
        <meshStandardMaterial key={ghost ? 'ghost' : 'solid'} color={color} roughness={0.9} metalness={0} transparent={ghost} opacity={opacity} depthWrite={!ghost} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />
      </mesh>
      <EdgeLines geo={geo} color={line} opacity={ghost ? Math.min(1, opacity * 3.2) : 1} />
    </group>
  );
}
/** Kesit parçası (ray / metal yanak) derinlikte uzatılmış: çelik dolgu + kenar çizgileri. */
function StageExtrude({ part, length, zFront, color, opacity = 1 }: { part: RailSectionPart; length: number; zFront: number; color: string; opacity?: number }) {
  const sig = `${part.outer.map(p => `${round1(p[0])},${round1(p[1])}`).join(';')}|${part.hole?.length ?? 0}|${round1(length)}|${round1(zFront)}`;
  const geo = useMemo(() => railPartGeometry(part, length, zFront), [sig]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geo.dispose(), [geo]);
  if (length + zFront <= 0.5) return null;
  const ghost = opacity < 1;
  return (
    <group>
      <mesh geometry={geo} raycast={noRay} renderOrder={ghost ? 5 : 0}>
        {/* saydam ↔ dolu geçişinde malzeme YENİDEN kurulur (three "opak" bilgisini gölgelendiriciye derler; canlı malzemede değişmez) */}
        {ghost ? <meshStandardMaterial key="ghost" color={color} roughness={0.55} metalness={0.15} transparent opacity={opacity} depthWrite={false} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />
          : <MetalMat key="solid" kind={part.tone === 'slide' ? 'runner' : part.tone === 'side' ? 'coat' : 'galv'} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />}
      </mesh>
      <EdgeLines geo={geo} angle={30} color={RS.steelLine} width={1.1} opacity={ghost ? 0.16 : 1} />
    </group>
  );
}
/* ───────── SAHNE: içerik ─────────
   Her şey RAY ÇERÇEVESİNDE (sol ray): orijin = rayın sıfırı (demirin en altı, yan panelin iç yüzünde, rayın ön ucu) · +x boşluğa · +y yukarı ·
   +z öne (kapağa). RAY SABİTTİR; kasa `lift` ile ona göre aşağı yukarı oynar. Kasa kapağın iç yüzünden (z = geri çekilme) arkaya uzanır;
   `cutX` = kasanın enine kesildiği yer (yalnız sol köşe çizilir). 'across' adımında her parça `cz` düzleminde ÖNDEN KESİLİR: önden bakınca
   rayın, kasa yanının ve tabanın kesiti görünür. Sıfır noktası işareti çizilmez. */
type RailStep = 'type' | 'lengths' | 'across' | 'depth' | 'holes' | 'hook' | 'front' | 'gallery';
type StageLook = 'front' | 'side' | '3d';
const STEP_LOOK: Record<RailStep, StageLook> = { type: '3d', lengths: '3d', across: 'front', depth: 'side', holes: 'side', hook: '3d', front: '3d', gallery: '3d' };
/** Kapağın iç yüzüne bakılan adımlarda profillerin çizilen boyu (mm). */
const DOOR_FACE_STUB = 26;
/** Kapağın İÇ yüzüne bakılan adımlar (metal yanak): yanağın kapağa açtığı delikler · bordür. */
const isDoorFaceStep = (s: RailStep): boolean => s === 'front' || s === 'gallery';
interface StageNums {
  metal: boolean; /** teleskopik: ray kasanın yanında */ tele: boolean; /** tabanın altı (kasa yanının alt kenarından) */ gs: number; /** ÇİZİLEN boy ('depth' adımında ortası koparılmış kısa boy) */ L: number; /** gerçek boy (yazılan değer) */ realL: number; broken: boolean;
  sb: number; lift: number; H: number; d: number; zF: number; zB: number; zBack: number; g: number; cutX: number; lo: number; hi: number;
  /** kesit düzlemi (yalnız 'across' adımında) */ cz: number | null; /** taşıyıcının sağ kenarı */ xr1: number;
}
/** 'depth' adımında ray ORTASINDAN KOPARILARAK çizilir (teknik resimdeki kırık görünüş): 3 mm'lik geri çekilme / güvenlik boşluğu 500 mm'lik
 *  rayın yanında görünmez olurdu — iki uç büyük ölçekte yan yana durur, ölçülerdeki sayılar gerçek boydur. */
const DEPTH_SHOWN = 170;
function stageNums(rail: DrawerRail, realL: number, step: RailStep): StageNums {
  // Metal yanaklı rayda kasa yüksekliği rayın ölçüsüdür (arka panel yüksekliği): resim de onu gösterir.
  const metal = rail.type === 'metal', tele = rail.type === 'telescopic', sb = rail.setback, H = metal ? (railFixedBoxH(rail) ?? 84) - railThin(rail) : RAIL_BOX_H[rail.type], lift = artLift(rail, H), broken = step === 'depth' && realL > DEPTH_SHOWN, L = broken ? DEPTH_SHOWN : realL;
  const d = Math.max(40, L - rail.boxShorter), g = metal ? rail.bottomGap : rail.sideGap, top = Math.max(rail.railH, lift + H);
  return {
    metal, tele, gs: metal ? 0 : tele ? TELE_ART_GROOVE : rail.grooveStart, L, realL, broken, sb, lift, H, d, zF: sb, zB: sb - d, zBack: -(L + rail.safety), g, cutX: (metal ? Math.max(rail.bottomGap, rail.backGap) : rail.sideGap + rail.panelT) + 118,
    lo: Math.min(-46, lift - 46), hi: top + 46, cz: step === 'across' ? -Math.min(90, L * 0.3) : null, xr1: railCarrierX(rail)[1] + (metal ? 0 : 2.2),
  };
}
function stageView(look: StageLook, step: RailStep, n: StageNums, rail: DrawerRail): StageView {
  if (look === 'front') {
    // Ahşap kasada yalnız alt köşe kadraja girer (kasa yanı yukarıda kadrajın dışına çıkar — ray ve taban büyük görünür); metal yanak boyunca görünür.
    const z = n.cz ?? 0, lo = Math.min(-22, n.lift - 22);
    return n.metal ? { dir: [0, 0, 1], min: [-36, lo, z], max: [Math.max(rail.backGap, rail.bottomGap) + 58, Math.max(rail.railH, n.lift + n.H) + 38, z], ortho: true }
      : { dir: [0, 0, 1], min: [-36, lo, z], max: [n.g + rail.panelT + 64, Math.max(rail.railH + 44, n.lift + 80), z], ortho: true };
  }
  if (look === 'side') {
    if (step === 'holes') return { dir: [1, 0, 0], min: [0, -40, -n.L - 74], max: [0, rail.railH + 60, n.sb + 62], ortho: true };
    return { dir: [1, 0, 0], min: [n.cutX, Math.min(-52, n.lift - 52), n.zBack - 44], max: [n.cutX, n.lift + n.H + 52, n.sb + 56], ortho: true };
  }
  if (step === 'across') return { dir: [0.62, 0.36, 1], min: [-18, n.lo, n.zBack], max: [n.cutX, n.hi, n.cz ?? 0], ortho: false };
  // Kanca deliği kasanın ARKA panelinin arka yüzündedir: tam ARKADAN, düz (ortografik) bakılır — dolabın arkası çizilmez, dolabın yanı sağda kalır.
  if (step === 'hook') return { dir: [0, 0, -1], min: [-16, n.lift - 10, n.zB], max: [n.g + rail.panelT + 78, n.lift + n.gs + 58, n.zB], ortho: true };
  // Kapak delikleri / bordür: kapağın İÇ yüzüne, dolabın içinden düz (ortografik) bakılır — yanağın kesiti, taban ve delikler aynı resimde.
  if (isDoorFaceStep(step)) {
    const y0 = railSideY0(rail), yTop = Math.max(rail.sideH, ...rail.frontHoles.map(h => h.y), ...rail.galleries.map(q => q.y));
    return { dir: [0, 0, -1], min: [-16, Math.min(y0, 0) - 14, n.sb], max: [Math.max(rail.bottomGap, rail.galleryX, ...rail.frontHoles.map(h => h.x)) + 74, y0 + yTop + 30, n.sb], ortho: true };
  }
  if (step === 'holes') return { dir: [0.8, 0.46, 1], min: [-18, -30, -n.L], max: [70, rail.railH + 40, n.sb + 4], ortho: false };
  return { dir: [0.8, 0.46, 1], min: [-18, n.lo, n.zBack - 8], max: [n.cutX, n.hi, n.sb + 18], ortho: false };
}
interface DimSpec {
  key: string; letter?: string; label: string; value: number; a: Vec3; b: Vec3; off: Vec3; shift?: [number, number]; min?: number; muted?: boolean;
  /** yazılabilir ölçü: yeni değerle rayın yaması */ patch?: (v: number) => Partial<DrawerRail>;
}
/** Açık adımın ölçüleri (sahnede çizilir). Harfler kılavuzdaki hücrelerle aynıdır. Kasa yüksekliği (B) hep rayın ALTINDAN ölçülür. */
function stageDims(step: RailStep, rail: DrawerRail, n: StageNums, selId: string | null = null): DimSpec[] {
  const { metal, L, sb, lift, H, g, zB, zBack, cutX, xr1 } = n, top = lift + H;
  if (metal && isDoorFaceStep(step)) {
    // Kapağın iç yüzünde: K = dolabın yan panelinin iç yüzünden deliğe · J = yanağın ALT kenarından deliğe (bordürde ikinci çubuk N).
    const y0 = railSideY0(rail), zz = sb - 0.6;
    if (step === 'front') {
      const h = rail.frontHoles.find(x => x.id === selId) ?? rail.frontHoles[0]; if (!h) return [];
      const set = (q: Partial<RailFrontHole>) => ({ frontHoles: rail.frontHoles.map(x => (x.id === h.id ? { ...x, ...q } : x)) });
      return [
        { key: 'fhX', letter: 'K', label: 'From the side', value: h.x, a: [0, y0 + h.y, zz], b: [h.x, y0 + h.y, zz], off: [0, 20, 0], shift: [0, -14], patch: v => set({ x: v }) },
        { key: 'fhY', letter: 'J', label: 'Height', value: h.y, a: [h.x, y0, zz], b: [h.x, y0 + h.y, zz], off: [30, 0, 0], shift: [-30, 0], min: -100, patch: v => set({ y: v }) },
      ];
    }
    const gs = rail.galleries, gx = rail.galleryX; if (!gs.length) return [];
    return [
      { key: 'galX', letter: 'K', label: 'From the side', value: gx, a: [0, y0 + gs[gs.length - 1].y, zz], b: [gx, y0 + gs[gs.length - 1].y, zz], off: [0, 20, 0], shift: [0, -14], patch: v => ({ galleryX: v }) },
      ...gs.map((q, i): DimSpec => ({ key: `galY${i}`, letter: i ? 'N' : 'J', label: i ? 'Upper' : 'Height', value: q.y, a: [gx, y0, zz], b: [gx, y0 + q.y, zz], off: [30 + i * 30, 0, 0], shift: [-30, 0],
        patch: v => ({ galleries: rail.galleries.map(x => (x.id === q.id ? { ...x, y: v } : x)) }) })),
    ];
  }
  if (step === 'across') {
    const z = (n.cz ?? 0) + 0.8;
    if (metal) {
      return [
        { key: 'bottomGap', letter: 'E', label: 'Bottom gap', value: rail.bottomGap, a: [0, lift, z], b: [g, lift, z], off: [0, -(lift + 16), 0], shift: [0, 15], patch: v => ({ bottomGap: v }) },
        { key: 'backGap', letter: 'F', label: 'Back gap', value: rail.backGap, a: [0, top - 10, z], b: [rail.backGap, top - 10, z], off: [0, 26, 0], shift: [0, -15], patch: v => ({ backGap: v }) },
        { key: 'lift', letter: 'B', label: 'Bottom up', value: lift, a: [g + 24, 0, z], b: [g + 24, lift, z], off: [12, 0, 0], shift: [30, 8], min: RAIL_METAL_SEAT, patch: v => ({ lift: v }) },
        { key: 'bottomT', letter: 'U', label: 'Bottom', value: rail.bottomT, a: [g + 24, lift - railThin(rail), z], b: [g + 24, lift - railThin(rail) + rail.bottomT, z], off: [12, 0, 0], shift: [30, -8], min: 2, patch: v => ({ bottomT: v }) },
        // YANAK yüksekliği (alt kenarından) ve ARKA panel yüksekliği — çekmecenin yüksekliğini bu ikisi belirler (ray takımının ölçüsü).
        { key: 'sideH', letter: 'S', label: 'Side', value: rail.sideH, a: [2, railSideY0(rail), z], b: [2, railSideY0(rail) + rail.sideH, z], off: [-12, 0, 0], shift: [-26, 0], min: 10, patch: v => ({ sideH: v }) },
        { key: 'backH', letter: 'R', label: 'Back', value: rail.backH, a: [rail.backGap + 34, top - rail.backH, z], b: [rail.backGap + 34, top, z], off: [16, 0, 0], shift: [30, 0], min: 10, patch: v => ({ backH: v }) },
      ];
    }
    const yE = Math.max(rail.railH + 10, lift + 44), yb = lift + n.gs;
    if (n.tele) {
      const xm = g + rail.panelT + 14;
      return [
        { key: 'sideGap', letter: 'E', label: 'Side gap', value: rail.sideGap, a: [0, yE, z], b: [g, yE, z], off: [0, 12, 0], shift: [-30, -2], patch: v => ({ sideGap: v }) },
        { key: 'panelT', letter: 'T', label: 'Panels', value: rail.panelT, a: [g, yE, z], b: [g + rail.panelT, yE, z], off: [0, 12, 0], shift: [40, -2], min: 3, patch: v => ({ panelT: v }) },
        { key: 'railH', letter: 'H', label: 'Rail', value: rail.railH, a: [0, 0, z], b: [0, rail.railH, z], off: [-9, 0, 0], shift: [-4, 0], min: 4, patch: v => ({ railH: v }) },
        // Rayın MERKEZİ kasanın altından: ortalıyken yalnız bilgi (kasa yüksekliğinin yarısı — resimdeki örnek kasada), alttan ölçüyle verilince yazılır.
        rail.teleAt === 'bottom'
          ? { key: 'teleUp', letter: 'M', label: 'Centre up', value: rail.teleUp, a: [xm, lift, z], b: [xm, rail.railH / 2, z], off: [10, 0, 0], shift: [34, 0], patch: v => ({ teleUp: v }) }
          : { key: 's-mid', label: 'middle', value: n.H / 2, muted: true, a: [xm, lift, z], b: [xm, rail.railH / 2, z], off: [10, 0, 0], shift: [34, 0] },
      ];
    }
    return [
      { key: 'sideGap', letter: 'E', label: 'Side gap', value: rail.sideGap, a: [0, yE, z], b: [g, yE, z], off: [0, 12, 0], shift: [-30, -2], patch: v => ({ sideGap: v }) },
      { key: 'panelT', letter: 'T', label: 'Panels', value: rail.panelT, a: [g, yE, z], b: [g + rail.panelT, yE, z], off: [0, 12, 0], shift: [40, -2], min: 3, patch: v => ({ panelT: v }) },
      { key: 'grooveStart', letter: 'F', label: 'Groove', value: rail.grooveStart, a: [xr1 + 4, lift, z], b: [xr1 + 4, yb, z], off: [10, 0, 0], shift: [30, 8], patch: v => ({ grooveStart: v }) },
      { key: 'bottomT', letter: 'U', label: 'Bottom', value: rail.bottomT, a: [xr1 + 4, yb, z], b: [xr1 + 4, yb + rail.bottomT, z], off: [10, 0, 0], shift: [30, -8], min: 2, patch: v => ({ bottomT: v }) },
      { key: 'lift', letter: 'B', label: 'Box up', value: lift, a: [0, 0, z], b: [0, lift, z], off: [-9, 0, 0], shift: [0, 17], min: -200, patch: v => ({ lift: v }) },
    ];
  }
  if (step === 'depth') {
    const x = cutX + 0.8, base = Math.min(0, lift) - 6, down: Vec3 = [0, -22, 0];
    const out: DimSpec[] = [
      { key: 'setback', letter: 'A', label: 'Behind door', value: sb, a: [x, base, sb], b: [x, base, 0], off: down, shift: [-34, 15], patch: v => ({ setback: v }) },
      { key: 's-rail', label: 'rail', value: n.realL, muted: true, a: [x, base, 0], b: [x, base, -L], off: down, shift: [0, 15] },
      { key: 'safety', letter: 'D', label: 'Free behind', value: rail.safety, a: [x, base, -L], b: [x, base, zBack], off: down, shift: [34, 15], patch: v => ({ safety: v }) },
      { key: 's-box', label: 'box', value: Math.max(0, n.realL - rail.boxShorter), muted: true, a: [x, top, sb], b: [x, top, zB], off: [0, 30, 0], shift: [0, -14] },
      { key: 'boxShorter', letter: 'C', label: 'Box shorter', value: rail.boxShorter, a: [x, top, zB], b: [x, top, zB - rail.boxShorter], off: [0, 14, 0], shift: [34, -14], min: -200, patch: v => ({ boxShorter: v }) },
    ];
    if (metal) {
      out.push({ key: 'bottomShorter', letter: 'G', label: 'Bottom short', value: rail.bottomShorter, a: [x, lift, zB], b: [x, lift, zB + rail.bottomShorter], off: [0, -9, 0], shift: [-30, 14], patch: v => ({ bottomShorter: v }) });
      out.push({ key: 'panelT', letter: 'T', label: 'Back panel', value: rail.panelT, a: [x, top - 10, zB], b: [x, top - 10, zB + rail.panelT], off: [0, -(H * 0.42), 0], shift: [-34, 0], min: 3, patch: v => ({ panelT: v }) });
    }
    return out;
  }
  if (step === 'holes') {
    // Rayın metali (dik kanat): yüksekliği ön uçta, vida hattı arka uçta ölçülür — ikisi de rayın ALTINDAN.
    const x = xr1 + 4;
    return [
      { key: 'railH', letter: 'H', label: n.tele ? 'Rail' : 'Metal', value: rail.railH, a: [x, 0, 0], b: [x, rail.railH, 0], off: [0, 0, 16], shift: [-30, 0], min: 4, patch: v => ({ railH: v }) },
      n.tele ? { key: 's-screw', label: 'centre', value: rail.railH / 2, muted: true, a: [x, 0, -L], b: [x, rail.railH / 2, -L], off: [0, 0, -14], shift: [26, 0] }
        : { key: 'screwY', letter: 'S', label: 'Screw line', value: rail.screwY, a: [x, 0, -L], b: [x, rail.screwY, -L], off: [0, 0, -14], shift: [26, 0], patch: v => ({ screwY: v }) },
    ];
  }
  if (step === 'hook' && rail.type === 'wood' && rail.hook.on) {
    // Arkadan bakış: K = kasa yanının İÇ yüzünden deliğe · J = tabanın ALTINDAN deliğe. Ölçüler arka panelin arka yüzünde (z = zB).
    const k = rail.hook, x0 = g + rail.panelT, yb = lift + n.gs, zz = zB - 0.6;
    return [
      { key: 'hookSide', letter: 'K', label: 'From the side', value: k.side, a: [x0, yb + k.up, zz], b: [x0 + k.side, yb + k.up, zz], off: [0, 26, 0], shift: [0, -14], patch: v => ({ hook: { ...k, side: v } }) },
      { key: 'hookUp', letter: 'J', label: 'Above the bottom', value: k.up, a: [x0 + k.side, yb, zz], b: [x0 + k.side, yb + k.up, zz], off: [30, 0, 0], shift: [-30, 0], patch: v => ({ hook: { ...k, up: v } }) },
    ];
  }
  return [];
}
function RailStageScene({ rail, size, step, look, hint, onHint, onPatch, showDoor, showBox, selHole, onSelectHole, onAddHole, onPatchHole, layers }: {
  rail: DrawerRail; size: RailSize | null; step: RailStep; look: StageLook; hint: string | null; onHint: (k: string | null) => void; onPatch: (p: Partial<DrawerRail>) => void;
  showDoor: boolean; showBox: boolean; selHole: string | null; onSelectHole: (id: string | null) => void;
  onAddHole: (z: number) => void; onPatchHole: (id: string, p: Partial<RailHole>) => void; layers: AccessoryLayer[];
}) {
  const gl = useThree(s => s.gl);
  const realL = size?.length ?? 450, n = stageNums(rail, realL, step), { L, metal, sb, lift, H, g, zF, zB, zBack, cutX, lo, hi, cz } = n;
  const cut = (z: number) => (cz == null ? z : Math.min(z, cz)), holes = step === 'holes', hookStep = step === 'hook', doorFace = metal && isDoorFaceStep(step);
  const holesShown = step !== 'across' && step !== 'depth' && !hookStep && !doorFace, behind = metal && rail.backJoin === 'behind';
  const thin = railThin(rail), bTop = lift - thin + rail.bottomT, bz0 = doorFace ? zF - DOOR_FACE_STUB : zB + rail.bottomShorter + (behind ? rail.panelT : 0);
  const extras = useMemo(() => railExtras(rail, L), [rail, L]), innerGap = metal && rail.inner !== 'none' ? rail.innerBack : 0;
  const screwY = railScrewY(rail);
  const color = layers.find(l => l.id === rail.layerId)?.color ?? RS.member;
  const section = useMemo(() => railSection(rail), [rail.type, rail.railH, rail.lift, rail.grooveStart, rail.sideGap, rail.panelT, rail.bottomT, rail.bottomGap, rail.sideH, rail.sideDrop, rail.galleries, rail.galleryX, rail.galleryD, rail.inner]);   // eslint-disable-line react-hooks/exhaustive-deps
  const boxOn = (showBox && !holes) || hookStep || doorFace, doorOn = doorFace || (showDoor && step !== 'across' && look !== 'front' && !hookStep);
  const dims = stageDims(step, rail, n, selHole);
  const doorHoles = useMemo(() => (doorFace ? railDoorHoles(rail) : []), [doorFace, rail]);
  const selFront = step === 'front' ? (rail.frontHoles.find(h => h.id === selHole) ?? rail.frontHoles[0])?.id ?? null : null;
  const top = lift + H, zm = -L / 2, yb = lift + n.gs;   // tabanın altı
  const zig = useMemo(() => {
    const out: Vec3[] = [], k = Math.max(4, Math.round((hi - lo) / 14));
    for (let i = 0; i <= k; i++) out.push([0, lo - 2 + ((hi - lo + 4) * i) / k, i % 2 ? 1.6 : -1.6]);
    return out;
  }, [lo, hi]);
  const sorted = useMemo(() => [...rail.holes].sort((a, b) => a.z - b.z), [rail.holes]);
  const sel = holes ? rail.holes.find(h => h.id === selHole) : undefined;
  const hx = RAIL_SHEET + 0.25, hr = Math.max(1.5, rail.holeD / 2);   // delikler metalin (dik kanadın) iç yüzünde
  return (
    <>
      {/* ışık: yüzler kendi rengine yakın çıksın (toplam ≈ π), yan / üst yüzler hafif koyu kalsın → hacim okunur */}
      <ambientLight intensity={1.55} />
      <hemisphereLight args={['#ffffff', '#cfc7ba', 0.75]} />
      <directionalLight position={[0.5, 0.9, 1.3]} intensity={0.95} />
      <directionalLight position={[1.4, 0.5, -0.4]} intensity={0.6} />
      {/* dolap: yan panel (x < 0) · arkalık (rayın arkasında, güvenlik boşluğu kadar geride) · kapak (rayın ön ucunun önünde) */}
      <StageSlab min={[-18, lo, zBack - 8 - 14]} max={[0, hi, cut(sb)]} color={RS.cab} line={RS.cabLine} />
      {!hookStep && !doorFace && <StageSlab min={[0, lo, zBack - 8]} max={[cutX + 26, hi, zBack]} color={cz == null ? RS.cab : RS.cabBack} line={cz == null ? RS.cabLine : '#cfc6b8'} />}
      {/* kapak: delik adımlarında dolu (delikler üstünde okunur), öbür adımlarda saydam */}
      {doorOn && (doorFace ? <StageSlab min={[-18, lo - 30, sb]} max={[cutX + 60, hi + 60, sb + 18]} color="#efe7da" line="#cdbfa8" />
        // gizli çekmecede kapak, kasanın (ve ön parçanın) `innerBack` kadar önünde durur
        : <StageSlab min={[-18, lo + 8, sb + innerGap]} max={[cutX + 26, hi - 8, sb + innerGap + 18]} color={RL.door} line={RL.door} opacity={0.2} />)}
      {/* ray: tipin temsili profili — sabit (kasa oynar, ray uzamaz) */}
      {/* kapağın iç yüzüne bakılan adımlarda profiller KISA çizilir (kapağın dibindeki kesit): uzun çubuklar deliklerin üstünü örtmesin */}
      {section.filter(p => p.tone !== 'side').map(p => <StageExtrude key={p.key} part={p} length={doorFace ? DOOR_FACE_STUB : L} zFront={cz ?? 0} color={p.tone === 'member' ? color : RS.slide} />)}
      {/* kasanın köşesi: ahşap = yan + taban (kanalda) + arka + ön · metal = metal yanak + ahşap taban + arka dik */}
      {boxOn && (metal ? (
        <>
          {/* yanak tonundaki parçalar kendi aralığında uzatılır (bordür başlığın / dikmenin içinde biter; uç kapağı yalnız ön uçta — kesitte ve
              kapağın iç yüzüne bakılan adımlarda çizilmez) */}
          {section.filter(p => p.tone === 'side' && (p.only == null || (cz == null && !doorFace))).map(p => {
            const [z0, z1] = railPartSpan(p, zB, zF);
            return <StageExtrude key={p.key} part={p} length={doorFace ? DOOR_FACE_STUB - zF : -z0} zFront={Math.min(cz ?? z1, z1)} color={p.only != null ? RS.holder : p.dark ? RS.sideDark : RS.side} />;
          })}
          {/* taban yanağın içinde; arka ya tabanın ÜSTÜNDE durur ya da tabanın altına kadar iner (taban ona dayanır) — yüksekliği rayın ölçüsü */}
          {/* TABAN: yanağın kabul ettiğinden kalınsa iki yan kenarı ALT yüzden inceltilir (kademe) — kenar şeridi oturma düzleminde, ortası aşağıda */}
          {thin > 0 && <StageSlab min={[g, lift, bz0]} max={[g + rail.thinW, bTop, cut(zF)]} color={RS.bottom} />}
          <StageSlab min={[thin > 0 ? g + rail.thinW : g, lift - thin, bz0]} max={[cutX, bTop, cut(zF)]} color={RS.bottom} />
          {!doorFace && <StageSlab min={[rail.backGap, behind ? lift : bTop, zB]} max={[cutX, top, cut(zB + rail.panelT)]} color={cz == null ? RS.box : RS.far} line={cz == null ? RS.boxLine : '#b3a999'} />}
          {/* ARKA DİKME + kanadı · bordürün ön başlığı ve kapağa giren pimler · GİZLİ ÇEKMECENİN ön parçası, köşe dikmesi, enine bordürü */}
          {/* arkadaki parçalar (dikme, kanat) kesit görünüşünde de çizilir; öndekiler yalnız kesitsiz görünüşlerde — kapağın iç yüzüne bakılan
              adımlarda delikleri örtmesinler diye hiçbiri çizilmez */}
          {extras.filter(e => (e.max[2] < (cz ?? -1e9) || e.kind === 'holder' ? !doorFace : cz == null && !doorFace)).map(e => e.kind === 'peg' ? (
            <mesh key={e.key} position={[(e.min[0] + e.max[0]) / 2, (e.min[1] + e.max[1]) / 2, (e.min[2] + e.max[2]) / 2]} rotation={[Math.PI / 2, 0, 0]} raycast={noRay}>
              <cylinderGeometry args={[(e.max[0] - e.min[0]) / 2, (e.max[0] - e.min[0]) / 2, e.max[2] - e.min[2], 18]} /><meshStandardMaterial color={RS.holder} roughness={0.55} metalness={0.15} />
            </mesh>
          ) : (
            <StageSlab key={e.key} min={[e.min[0], e.min[1], e.min[2]]} max={[Math.min(e.max[0], cutX), e.max[1], e.kind === 'holder' ? cut(e.max[2]) : e.max[2]]}
              color={e.kind === 'inner' ? RS.innerFront : e.kind === 'cross' ? RS.side : RS.holder} line={RS.steelLine} />
          ))}
        </>
      ) : (
        <>
          {/* teleskopik ray kasa yanının ARKASINDA kalır: yandan bakışta kasa yanı yarı saydam çizilir, ray görünür */}
          <StageSlab min={[g, lift, zB]} max={[g + rail.panelT, top, cut(zF)]} color={RS.box} opacity={n.tele && step === 'depth' ? 0.28 : 1} />
          <StageSlab min={[g + rail.panelT - Math.min(RAIL_ART_INSET, rail.panelT * 0.5), yb, zB]} max={[cutX, yb + rail.bottomT, cut(zF)]} color={RS.bottom} />
          <StageSlab min={[g + rail.panelT, yb + rail.bottomT, zB]} max={[cutX, top - 12, cut(zB + rail.panelT)]} color={cz == null ? RS.box : RS.far} line={cz == null ? RS.boxLine : '#b3a999'} />
          {cz == null && <StageSlab min={[g + rail.panelT, yb + rail.bottomT, zF - rail.panelT]} max={[cutX, top, zF]} color={RS.box} />}
          {/* MANDAL (gizli rayın ön kilit klipsi): tabanın altında, ön uçta — kesitte ve arkadan bakışta çizilmez */}
          {cz == null && !hookStep && extras.map(e => <StageSlab key={e.key} min={e.min} max={e.max} color={RS.slide} line={RS.steelLine} />)}
        </>
      ))}
      {/* kırık görünüş: rayın ortası koparılmış (iki zikzak çizgi arası boş) */}
      {n.broken && (
        <>
          <mesh position={[(cutX + 8) / 2, (lo + hi) / 2, zm]} raycast={noRay}><boxGeometry args={[cutX + 48, hi - lo + 6, 9]} /><meshBasicMaterial color={RS.bg} /></mesh>
          {[-4.5, 4.5].map(dz => <group key={dz} position={[cutX + 28.2, 0, zm + dz]}><Line points={zig} color="#8f8576" lineWidth={1.2} raycast={noRay} /></group>)}
        </>
      )}
      {/* VİDA DELİKLERİ rayın METALİNDE (dik kanadın iç yüzü, vida hattında): bu boyda delinenler dolu, delinmeyenler yalnız halka */}
      {holesShown && sorted.map((h, i) => {
        const on = railHoleOn(h, realL), cur = h.id === selHole;
        if ((!holes && !on) || h.z > L) return null;   // rayın ucunu aşan delik boşlukta çizilmez (satırında "behind the end" yazar)
        return (
          <group key={h.id} position={[hx, screwY, -h.z]}>
            <mesh rotation={[0, Math.PI / 2, 0]} renderOrder={12} {...(holes ? {
              onClick: (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onSelectHole(cur ? null : h.id); },
              onPointerOver: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); gl.domElement.style.cursor = 'pointer'; }, onPointerOut: () => { gl.domElement.style.cursor = ''; },
            } : { raycast: noRay })}>
              <circleGeometry args={[hr + (holes ? 1.6 : 0.4), 28]} /><meshBasicMaterial color={cur ? SEL : on ? '#f4f1ec' : '#8e959c'} depthTest={!holes} transparent opacity={on || cur ? 1 : 0.9} />
            </mesh>
            {on && <mesh position={[0.05, 0, 0]} rotation={[0, Math.PI / 2, 0]} renderOrder={13} raycast={noRay}><circleGeometry args={[hr, 28]} /><meshBasicMaterial color="#17191c" depthTest={!holes} transparent /></mesh>}
            {holes && <Html center zIndexRange={[30, 40]} style={{ pointerEvents: 'none' }}>
              <span style={{ ...RAIL_TAG, fontSize: 9.5, color: cur ? SEL : on ? '#292524' : '#a39b91', transform: 'translate(0,-16px)', display: 'inline-block' }}>{i + 1}</span>
            </Html>}
          </group>
        );
      })}
      {holes && (
        // metalin üstüne tık = o noktaya yeni delik (yalnız derinlikteki yeri alınır; yükseklik vida hattıdır)
        <mesh position={[hx - 0.1, rail.railH / 2, -L / 2]} rotation={[0, Math.PI / 2, 0]}
          onClick={e => { e.stopPropagation(); const z = Math.round(-e.point.z); if (z >= 4 && z <= L - 8) onAddHole(z); }}
          onPointerOver={() => { gl.domElement.style.cursor = 'copy'; }} onPointerOut={() => { gl.domElement.style.cursor = ''; }}>
          <planeGeometry args={[L, rail.railH]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      )}
      {holes && <Line points={[[hx, screwY, 0], [hx, screwY, -L]]} color={hint === 'screwY' ? SEL : '#e9e4dc'} lineWidth={1} dashed dashSize={5} gapSize={4} depthTest={false} renderOrder={11} raycast={noRay} />}
      {sel && <SceneDim tag="hole-z" label="From front" value={sel.z} min={0} max={3000} on a={[hx, screwY, 0]} b={[hx, screwY, -sel.z]} off={[0, rail.railH - screwY + 24, 0]} shift={[0, -14]} onCommit={v => onPatchHole(sel.id, { z: v })} />}
      {/* ARKA KANCA DELİĞİ: kasanın arka panelinin ARKA yüzünde (arkadan bakılır) — delik koyu daire, çevresinde açık halka */}
      {hookStep && rail.type === 'wood' && rail.hook.on && (
        <group position={[g + rail.panelT + rail.hook.side, yb + rail.hook.up, zB - 0.35]} rotation={[0, Math.PI, 0]}>
          <mesh renderOrder={12} raycast={noRay}><circleGeometry args={[rail.hook.d / 2 + 1.3, 32]} /><meshBasicMaterial color={hint === 'hookSide' || hint === 'hookUp' ? SEL : '#f4f1ec'} depthTest={false} transparent /></mesh>
          <mesh position={[0, 0, 0.05]} renderOrder={13} raycast={noRay}><circleGeometry args={[rail.hook.d / 2, 32]} /><meshBasicMaterial color="#17191c" depthTest={false} transparent /></mesh>
        </group>
      )}
      {/* KAPAK DELİKLERİ (metal yanak): kapağın İÇ yüzünde — ön bağlantı delikleri (seçili olan turuncu halkalı) ve bordür başlığı delikleri */}
      {doorHoles.map((h, i) => {
        const mine = step === 'front' ? h.kind === 'front' : h.kind === 'gallery', cur = h.id === selFront;
        return (
          <group key={`${h.kind}-${h.id}`} position={[h.x, h.y, sb - 0.35]} rotation={[0, Math.PI, 0]}>
            <mesh renderOrder={12} {...(step === 'front' && mine ? {
              onClick: (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onSelectHole(h.id); },
              onPointerOver: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); gl.domElement.style.cursor = 'pointer'; }, onPointerOut: () => { gl.domElement.style.cursor = ''; },
            } : { raycast: noRay })}>
              <circleGeometry args={[h.d / 2 + (mine ? 1.6 : 0.8), 32]} /><meshBasicMaterial color={cur ? SEL : mine ? '#ffffff' : '#d9d2c6'} depthTest={false} transparent />
            </mesh>
            <mesh position={[0, 0, 0.05]} renderOrder={13} raycast={noRay}><circleGeometry args={[h.d / 2, 32]} /><meshBasicMaterial color={mine ? '#17191c' : '#8e959c'} depthTest={false} transparent /></mesh>
            {mine && step === 'front' && <StageTag at={[-(h.d / 2 + 7), 0, 0.2]} text={String(i + 1)} color="#57534e" />}
          </group>
        );
      })}
      {dims.map(d => (
        <SceneDim key={d.key} tag={d.key} letter={d.letter} label={d.label} value={d.value} a={d.a} b={d.b} off={d.off} shift={d.shift} min={d.min ?? 0} max={3000} muted={d.muted} on={hint === d.key}
          onHover={d.patch ? h => onHint(h ? d.key : null) : undefined} onCommit={d.patch ? v => onPatch(d.patch!(v)) : undefined} />
      ))}
      {/* parça adları: resim ilk bakışta okunsun */}
      {step === 'across' ? (
        <>
          <StageTag at={[-9, metal ? Math.max(rail.railH, top) + 26 : Math.max(rail.railH + 36, lift + 70), cz ?? 0]} text="cabinet" color="#8a6d3e" />
          {metal ? <>
            {boxOn && <StageTag at={[rail.backGap + 62, lift + rail.bottomT + (H - rail.bottomT) * 0.5, cz ?? 0]} text="back · behind" color="#a1978a" />}
            {boxOn && <StageTag at={[rail.backGap + 6, lift + H + 8, cz ?? 0]} text="back holder" color={RS.holder} />}
            {boxOn && <StageTag at={[Math.max(10, g * 0.5), railSideY0(rail) + rail.sideH + 9, cz ?? 0]} text="metal side" color="#5d666e" />}
          </> : <>
            {boxOn && <StageTag at={[g + rail.panelT / 2, lift + 30, cz ?? 0]} text="box side" color={RS.boxLine} />}
            {boxOn && <StageTag at={[g + rail.panelT + 48, yb + rail.bottomT + 30, cz ?? 0]} text="back · behind" color="#a1978a" />}
            {n.tele && rail.teleAt === 'center' && boxOn && <StageTag at={[g + rail.panelT + 44, rail.railH / 2, cz ?? 0]} text="rail in the middle of the side" color="#c2410c" />}
          </>}
          <StageTag at={[metal ? 16 : n.tele ? g / 2 : n.xr1 - 11, n.tele ? -7 : -8, cz ?? 0]} text="rail" color="#3f464d" />
          {n.tele && rail.teleAt === 'center' && <Line points={[[-6, rail.railH / 2, (cz ?? 0) + 0.9], [g + rail.panelT + 8, rail.railH / 2, (cz ?? 0) + 0.9]]} color="#ea580c" lineWidth={1} dashed dashSize={4} gapSize={3} depthTest={false} renderOrder={11} raycast={noRay} />}
        </>
      ) : doorFace ? (
        <>
          <StageTag at={[Math.max(rail.bottomGap, rail.galleryX) + 44, railSideY0(rail) + Math.max(rail.sideH, ...rail.galleries.map(q => q.y)) + 20, sb - 1]} text="drawer front · seen from inside" color="#8a6d3e" />
          <StageTag at={[-8, railSideY0(rail) + rail.sideH * 0.5, sb - 1]} text="cabinet" color="#a07f4c" />
          <StageTag at={[rail.bottomGap + 46, lift + rail.bottomT / 2, sb - 1]} text="bottom" color="#8a8073" />
          {step === 'gallery' && rail.galleries.length > 0 && <StageTag at={[rail.galleryX + 34, railSideY0(rail) + rail.galleries[rail.galleries.length - 1].y + 10, sb - 1]} text="gallery" color="#5d666e" />}
        </>
      ) : hookStep ? (
        <>
          <StageTag at={[g + rail.panelT + 44, yb + 50, zB - 1]} text="drawer back · seen from behind" color={RS.boxLine} />
          <StageTag at={[g + rail.panelT / 2, yb + 34, zB - 1]} text="side" color={RS.boxLine} />
          <StageTag at={[g + rail.panelT + 66, yb + rail.bottomT / 2, zB - 1]} text="bottom" color="#a1978a" />
          <StageTag at={[-8, yb + 50, zB - 1]} text="cabinet" color="#a07f4c" />
        </>
      ) : (
        <>
          <StageTag at={[-9, hi + 8, -L / 2]} text="cabinet side" color="#a07f4c" />
          {doorOn && <StageTag at={[cutX * 0.5, hi + 4, sb + 9]} text="door · front" color={RL.door} />}
          <StageTag at={[cutX * 0.5, hi + 8, zBack - 4]} text="cabinet back" color="#8a8378" />
          {boxOn && look !== '3d' && <StageTag at={[cutX, lift + H * 0.55, sb - n.d * 0.24]} text="drawer box" color={RS.boxLine} />}
          {holes && <StageTag at={[hx, -9, -L / 2]} text="rail" color="#3f464d" />}
        </>
      )}
    </>
  );
}
/** RAY SAHNESİ (düzenleyicinin sol yarısı): tuval + üstünde bakış düğmeleri, boy seçici, kapak / kasa göster-gizle, yön küpü. */
function RailStage({ rail, size, step, hint, onHint, onPatch, onSelectSize, selHole, onSelectHole, onAddHole, onPatchHole, layers }: {
  rail: DrawerRail; size: RailSize | null; step: RailStep; hint: string | null; onHint: (k: string | null) => void; onPatch: (p: Partial<DrawerRail>) => void; onSelectSize: (id: string) => void;
  selHole: string | null; onSelectHole: (id: string | null) => void; onAddHole: (z: number) => void; onPatchHole: (id: string, p: Partial<RailHole>) => void; layers: AccessoryLayer[];
}) {
  const box = useRef<HTMLDivElement>(null), rig = useRef<StageRigApi | null>(null);
  const [pick, setPick] = useState<{ step: RailStep; look: StageLook; n: number } | null>(null);
  const [ortho, setOrtho] = useState(false), [showDoor, setShowDoor] = useState(true), [showBox, setShowBox] = useState(true);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const onWheel = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  // Elle seçilen bakış yalnız o adımda geçerlidir; adım değişince adımın kendi bakışına dönülür.
  const look = pick && pick.step === step ? pick.look : STEP_LOOK[step];
  const L = size?.length ?? 450, n = stageNums(rail, L, step), view = stageView(look, step, n, rail);
  const viewKey = `${step}|${look}|${pick?.step === step ? pick.n : 0}|${L}|${rail.type}`;
  const BTN = 'h-[24px] px-2 rounded-[6px] text-[11px] font-semibold flex items-center gap-1 transition-colors';
  const eye = (on: boolean, set: (v: boolean) => void, label: string, tag: string, disabled?: boolean) => (
    <button type="button" disabled={disabled} aria-pressed={on} data-stage-toggle={tag} onClick={e => { stop(e); set(!on); }} title={`${on ? 'Hide' : 'Show'} the ${label.toLowerCase()} in the picture`}
      className={`${BTN} ring-1 ring-[#ddd6cc] ${disabled ? 'opacity-40 pointer-events-none bg-white text-stone-500' : on ? 'bg-white text-stone-700 hover:text-stone-900' : 'bg-[#ece7e0] text-stone-500 hover:text-stone-800'}`}>
      {on ? <Eye size={12} strokeWidth={2} /> : <EyeOff size={12} strokeWidth={2} />}{label}
    </button>
  );
  return (
    <div ref={box} onContextMenu={e => e.preventDefault()} className="relative w-full h-full rounded-[9px] overflow-hidden ring-1 ring-[#ddd6cc]"
      style={{ background: 'linear-gradient(180deg,#fdfcfa 0%,#f4f0e9 100%)', overscrollBehavior: 'contain' }} data-rail-stage data-look={look} data-ortho={ortho ? '' : undefined}>
      <Canvas flat frameloop="demand" dpr={[1, 2]} camera={{ position: [L, L * 0.6, L * 1.4], fov: STAGE_FOV, near: 1, far: 60000 }} gl={{ antialias: true, alpha: true }} style={{ touchAction: 'none' }} onPointerMissed={() => onSelectHole(null)}>
        <FrameDriver />
        <StageRig api={rig} view={view} viewKey={viewKey} R={Math.max(300, L)} onOrtho={setOrtho} />
        <RailStageScene rail={rail} size={size} step={step} look={look} hint={hint} onHint={onHint} onPatch={onPatch} showDoor={showDoor} showBox={showBox}
          selHole={selHole} onSelectHole={onSelectHole} onAddHole={onAddHole} onPatchHole={onPatchHole} layers={layers} />
        <OrbitControls makeDefault enablePan screenSpacePanning panSpeed={0.9} enableDamping={false} mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }} />
        <GizmoHelper alignment="bottom-right" margin={[62, 66]}>
          <group scale={34}><ViewCube onSnap={dir => rig.current?.snap(dir)} /></group>
        </GizmoHelper>
      </Canvas>
      <div className="absolute left-2 top-2 right-2 flex flex-wrap items-center gap-1.5" style={{ fontFamily: UI_FONT }} onClick={stop}>
        <div className="flex items-center p-[2px] rounded-[8px] bg-white/95 ring-1 ring-[#ddd6cc] shadow-[0_1px_3px_rgba(40,30,20,0.08)]" data-stage-looks>
          {([['front', 'Front'], ['side', 'Side'], ['3d', '3D']] as const).map(([k, label]) => (
            <button key={k} type="button" data-stage-look={k} aria-pressed={look === k} onClick={e => { stop(e); setPick(p => ({ step, look: k, n: (p?.n ?? 0) + 1 })); }}
              title={k === 'front' ? 'Seen from the front — orthographic' : k === 'side' ? 'Seen from the side, door on the left — orthographic' : 'Turn it freely in 3D'}
              className={`${BTN} ${look === k ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold' : 'text-stone-600 hover:bg-[#f1ede6] hover:text-stone-900'}`}>{label}</button>
          ))}
        </div>
        {rail.sizes.length > 0 && (
          <label className="h-[28px] pl-2 pr-1 rounded-[8px] bg-white/95 ring-1 ring-[#ddd6cc] flex items-center gap-1 text-[11px] font-medium text-stone-500 shadow-[0_1px_3px_rgba(40,30,20,0.08)]" title="Which length is shown in the picture">
            Rail
            <select value={size?.id ?? ''} onChange={e => onSelectSize(e.target.value)} onClick={stop} data-stage-length className="yago-field appearance-none cursor-pointer" style={{ ...FIELD_INPUT, width: 52, textAlign: 'right' }}>
              {rail.sizes.map(z => <option key={z.id} value={z.id}>{fmt1(z.length)}</option>)}
            </select>
            <span className="yago-unit pr-1">mm</span>
          </label>
        )}
        <span className="flex-1" />
        {eye(showBox, setShowBox, 'Box', 'box', step === 'holes' || step === 'hook' || isDoorFaceStep(step))}
        {eye(showDoor, setShowDoor, 'Door', 'door', step === 'across' || step === 'hook' || look === 'front' || isDoorFaceStep(step))}
      </div>
      <div className="absolute left-2.5 bottom-2 right-[120px] flex flex-wrap items-center gap-x-1.5 gap-y-0.5" style={HUD} title="Drag to turn · wheel to zoom · right-drag to move · click a face of the cube for a straight (orthographic) view">
        <span className="h-[18px] px-1.5 rounded-full bg-white/90 ring-1 ring-[#e3ddd4] font-semibold text-stone-500 flex items-center" data-stage-proj>{ortho ? 'Orthographic' : 'Perspective'}</span>
        {n.broken && <span className="whitespace-nowrap">rail shortened in the picture</span>}
      </div>
      {step === 'holes' && (
        <div className="absolute left-1/2 top-11 -translate-x-1/2 h-[22px] px-2.5 rounded-full bg-white/95 ring-1 ring-[#ddd6cc] text-stone-600 text-[10.5px] font-semibold flex items-center gap-1.5 whitespace-nowrap" style={{ fontFamily: UI_FONT }}>
          <Plus size={11} strokeWidth={2.6} />Click the rail to add a hole
        </div>
      )}
    </div>
  );
}

/* ───────── Ray düzenleyici: kılavuz parçaları ───────── */
const STEP_NO = ({ n }: { n: number }) => <span className="shrink-0 inline-flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[#6b6258] text-white text-[10.5px] font-bold">{n}</span>;
/** Numaralı adım kutusu: başlıkta adım numarası + ne yapılacağı tek satır. `onToggle` verilirse başlık tıklanır (aynı anda bir adım açık);
 *  kapalıyken alt satırda adımın o anki değerlerinin özeti durur. */
function StepBox({ n, title, sub, trailing, children, tag, open = true, onToggle, unit }: {
  n: number; title: string; sub?: string; trailing?: React.ReactNode; children: React.ReactNode; tag?: string; open?: boolean; onToggle?: () => void;
  /** açıkken başlıkta "mm" (hücrelerde birim yazılmaz) */ unit?: boolean;
}) {
  return (
    <div className={`rounded-[10px] ring-1 bg-white overflow-hidden transition-shadow duration-150 ${onToggle && open ? 'ring-[#cfc6b9] shadow-[0_4px_12px_-8px_rgba(40,30,20,0.35)]' : 'ring-[#ddd6cc] shadow-[0_1px_2px_rgba(40,30,20,0.04)]'}`} data-step={tag ?? n} data-open={open ? '' : undefined}>
      <div onClick={onToggle ? e => { stop(e); onToggle(); } : undefined}
        className={`flex items-center gap-2 pl-2 pr-1.5 min-h-[36px] py-1 ${open ? 'bg-[#f1ede6] border-b border-[#e3dcd1]' : 'bg-[#f7f4ef]'} ${onToggle ? 'cursor-pointer hover:bg-[#ece7df] transition-colors' : ''}`}>
        <STEP_NO n={n} />
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-semibold text-stone-800 leading-tight">{title}{unit && open && <span className="pl-1.5 text-[10.5px] font-medium text-stone-400">mm</span>}</div>
          {sub && <div className="text-[10.5px] text-stone-500 leading-tight truncate">{sub}</div>}
        </div>
        {open && trailing}
        {onToggle && <ChevronDown size={14} strokeWidth={2.2} className={`shrink-0 text-stone-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />}
      </div>
      {open && <div className="p-1.5">{children}</div>}
    </div>
  );
}
/** Harfli ölçü hücresi: sahnedeki harf + düz yazı + sayı. Üzerine gelince sahnede o ölçü turuncu yanar. */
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
      {/* üç haneli + ondalıklı değer (111.5) kırpılmasın */}
      <QbNum value={value} min={min} w={Math.abs(value) >= 100 && !Number.isInteger(value) ? 46 : 36} onCommit={onCommit} />
    </div>
  );
}
const RAIL_SAMPLE_LW = 564;   // örnek: 600 mm dolap, 18 mm yanlar
/** VİDA DELİĞİ SATIRI: sıra · rayın ön ucundan uzaklık · hangi raylarda ("every rail" ya da "350 mm and longer"). Tek satır, tek koşul. */
function RailHoleRow({ hole, index, lens, shown, selected, onSelect, onChange, onRemove }: {
  hole: RailHole; index: number; /** ailenin boyları (kısadan uzuna) */ lens: number[]; /** resimdeki boy */ shown: number | null; selected: boolean;
  onSelect: () => void; onChange: (p: Partial<RailHole>) => void; onRemove: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (selected) ref.current?.scrollIntoView({ block: 'nearest' }); }, [selected]);
  const from = hole.from ?? 0, opts = [...new Set([...lens.slice(1), ...(from > 0 ? [from] : [])])].sort((a, b) => a - b);
  const off = shown != null && !railHoleOn(hole, shown) ? (!railRuleOn(hole, shown) ? `not ${fmt1(shown)}` : `past ${fmt1(shown)}`) : null;
  return (
    <div ref={ref} onClick={e => { stop(e); onSelect(); }} data-rail-hole={hole.id}
      className={`relative h-[32px] pl-2 pr-1 flex items-center gap-1.5 rounded-[8px] ring-1 cursor-pointer transition-colors duration-150 ${selected ? 'bg-[#fff7f0] ring-[#ea580c]' : 'bg-white ring-[#e6e1d9] hover:ring-[#cfc7bc]'}`}>
      <span className={`shrink-0 w-[18px] h-[18px] rounded-full flex items-center justify-center text-[10px] font-bold tabular-nums ${selected ? 'bg-[#ea580c] text-white' : off ? 'bg-[#efebe4] text-stone-400' : 'bg-[#6b6258] text-white'}`}>{index + 1}</span>
      <span className="shrink-0 flex items-center" title="Distance from the front end of the rail to this hole (mm)" onClick={stop}><QbNum value={hole.z} min={0} max={3000} w={40} onCommit={v => onChange({ z: v })} />{unitTxt('mm')}</span>
      <select value={String(from)} data-rail-hole-from onClick={stop} title="Which rails get this hole: every length, or only rails this long and longer"
        onChange={e => onChange({ from: Number(e.target.value), to: 0 })}
        className="yago-field appearance-none cursor-pointer rounded-[6px] bg-[#faf8f4] ring-1 ring-[#e3ddd4] flex-1 min-w-0" style={{ ...FIELD_INPUT, width: 'auto', textAlign: 'left', paddingLeft: 6 }}>
        <option value={0}>all</option>
        {opts.map(l => <option key={l} value={l}>≥ {fmt1(l)}</option>)}
      </select>
      {!!hole.to && <button type="button" title="This hole stops at this length (from an older record) — click to remove the upper limit" onClick={e => { stop(e); onChange({ to: 0 }); }}
        className="shrink-0 h-[20px] px-1.5 rounded-full bg-[#f1ede6] text-[10px] font-semibold text-stone-600 hover:bg-[#e6dfd5] flex items-center gap-0.5">≤ {fmt1(hole.to)}<X size={9} strokeWidth={2.6} /></button>}
      {off && <span className="shrink-0 text-[10px] font-semibold text-[#b45309] whitespace-nowrap" title="Not drilled on the rail shown in the picture">{off}</span>}
      <button type="button" title="Remove this hole" onClick={e => { stop(e); onRemove(); }}
        className="shrink-0 w-[22px] h-[22px] rounded-md flex items-center justify-center text-stone-400 hover:bg-red-50 hover:text-red-500 transition-colors"><Trash2 size={12} strokeWidth={2} /></button>
    </div>
  );
}
/** SONUÇ: her boy bir çubuk, üstünde o boyda delinen delikler — "hangi ray hangi delikleri alıyor" tek bakışta. Satıra tık = o boyu resimde göster. */
function RailHoleChart({ rail, shownId, selHole, onPick }: { rail: DrawerRail; shownId: string | null; selHole: string | null; onPick: (id: string) => void }) {
  const W = 380, X0 = 40, X1 = 352, RH = 17, max = Math.max(1, ...rail.sizes.map(z => z.length)), k = (X1 - X0) / max;
  return (
    <svg viewBox={`0 0 ${W} ${rail.sizes.length * RH + 4}`} className="block w-full" data-rail-chart>
      {rail.sizes.map((z, i) => {
        const y = i * RH + RH / 2 + 2, on = z.id === shownId, hs = railHolesFor(rail, z.length);
        return (
          <g key={z.id} onClick={e => { e.stopPropagation(); onPick(z.id); }} style={{ cursor: 'pointer' }} data-rail-chart-row={z.length}>
            <rect x={0} y={y - RH / 2} width={W} height={RH} fill={on ? '#fff4ec' : 'transparent'} rx={4} />
            <text x={X0 - 7} y={y + 3.5} textAnchor="end" fontSize={10.5} fontWeight={on ? 700 : 600} fill={on ? '#9a3412' : '#57534e'} fontFamily="Inter, system-ui, sans-serif" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt1(z.length)}</text>
            <rect x={X0} y={y - 3.5} width={z.length * k} height={7} rx={1.5} fill={on ? '#4d555d' : '#aab1b8'} />
            {hs.map(h => <circle key={h.id} cx={X0 + h.z * k} cy={y} r={h.id === selHole ? 3.4 : 2.7} fill={h.id === selHole ? '#ea580c' : '#fffdf9'} stroke={h.id === selHole ? '#ea580c' : '#1c1917'} strokeWidth={1.1} />)}
            <text x={W - 3} y={y + 3.5} textAnchor="end" fontSize={9.5} fontWeight={600} fill="#a39b91" fontFamily="Inter, system-ui, sans-serif">{hs.length}</text>
          </g>
        );
      })}
    </svg>
  );
}
/** GENİŞ DÜZENLEYİCİ SAHNESİ (ray · kalkar · askı · ayak düzenleyicileri): düzenleyici açıkken şerit genişler. Geniş alanda (≥ 800 px) sahne solda,
 *  adımlar sağda durur ve yükseklik kaydırma alanına sığdırılır (her karede ölçülür); dar alanda sahne üstte yapışık durur. */
function useWideStage() {
  const { setRailEditOpen } = useStoreFields('setRailEditOpen');
  const [wide, setWide] = useState(true), [height, setHeight] = useState(0), root = useRef<HTMLDivElement>(null);
  useEffect(() => { setRailEditOpen(true); return () => setRailEditOpen(false); }, [setRailEditOpen]);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = root.current, sc = el?.parentElement?.closest('.bone-skin') as HTMLElement | null;
      if (el) {
        const w = el.clientWidth >= 800;
        setWide(v => (v === w ? v : w));
        if (sc && w) {
          if (sc.scrollTop) sc.scrollTop = 0;
          const a = sc.getBoundingClientRect(), r = el.getBoundingClientRect(), top = Math.max(0, r.top - a.top), fit = Math.max(420, Math.floor(sc.clientHeight - top - Math.min(top, 8)));
          setHeight(h => (h === fit ? h : fit));
        }
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return { wide, height, root };
}
/** Sahneli düzenleyicinin kabuğu (kalkar · askı · ayak): üstte ad çubuğu; geniş alanda sahne solda + adımlar sağda, dar alanda sahne üstte yapışık. */
function stageShell({ wide, height, root }: ReturnType<typeof useWideStage>, tag: 'lift' | 'hanger' | 'leg', stage: React.ReactNode, guide: React.ReactNode, bar: React.ReactNode) {
  const mark = (k: string) => ({ [`data-${tag}-${k}`]: true });
  return (
    <div ref={root} {...mark('editor')} data-editor-scope data-wide={wide ? '' : undefined} className="flex flex-col" style={{ fontFamily: UI_FONT, ...(wide ? { height: height || 640 } : {}) }}>
      <div className="px-1.5 pt-1.5">{bar}</div>
      {wide ? (
        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 p-2 pr-1.5">{stage}</div>
          <div className="shrink-0 overflow-y-auto custom-scrollbar border-l border-[#e6dfd5] bg-[#faf8f4] p-2" style={{ width: 372 }} {...mark('guide')}>{guide}</div>
        </div>
      ) : (
        <>
          <div className="yago-pin sticky top-[42px] z-20 p-1.5 bg-[#f8f6f2]" style={{ height: STAGE_H, boxShadow: '0 6px 10px -8px rgba(40,30,20,0.18)' }}>{stage}</div>
          <div className="p-1.5" {...mark('guide')}>{guide}</div>
        </>
      )}
    </div>
  );
}
function DrawerRailEditor({ draft, setDraft, onSave, onCancel, layers }: {
  draft: DrawerRail; setDraft: (r: DrawerRail) => void; onSave: () => void; onCancel: () => void; layers: AccessoryLayer[];
}) {
  const [step, setStep] = useState<RailStep>('lengths');
  const [selSize, setSelSize] = useState<string | null>(() => (draft.sizes.find(z => z.length === 500) ?? draft.sizes[Math.floor((draft.sizes.length - 1) / 2)])?.id ?? null);
  const [hint, setHint] = useState<string | null>(null);
  const [selHole, setSelHole] = useState<string | null>(null);
  // TELESKOPİK: iki delik listesi — dış ray dolabın yanına, iç ray kasanın yanına vidalanır. 5. adımdaki liste / resim seçili olanı gösterir.
  const [holeSide, setHoleSide] = useState<'cab' | 'box'>('cab');
  const [custom, setCustom] = useState(0);
  const draftRef = useRef(draft); draftRef.current = draft;
  const selRef = useRef({ size: selSize, hole: selHole }); selRef.current = { size: selSize, hole: selHole };
  const size = draft.sizes.find(z => z.id === selSize) ?? draft.sizes[0] ?? null;
  // metal yanak hep kızağa oturur: B (tabanın yüksekliği) girilince taban yanağın içinde kayar, yanak yerinde kalır
  const patch = (p: Partial<DrawerRail>) => setDraft(railSeated({ ...draftRef.current, ...p }, 'lift' in p && !('sideDrop' in p)));
  const tele = draft.type === 'telescopic', boxSide = tele && holeSide === 'box', hk: 'holes' | 'boxHoles' = boxSide ? 'boxHoles' : 'holes';
  const hkRef = useRef(hk); hkRef.current = hk;
  const patchHole = (id: string, p: Partial<RailHole>) => patch({ [hkRef.current]: draftRef.current[hkRef.current].map(h => (h.id === id ? { ...h, ...p } : h)) });
  const removeHole = (id: string) => { patch({ [hkRef.current]: draftRef.current[hkRef.current].filter(h => h.id !== id) }); if (selRef.current.hole === id) setSelHole(null); };
  const addHole = (h: RailHole) => { patch({ [hkRef.current]: [...draftRef.current[hkRef.current], h] }); setSelHole(h.id); };
  // Şerit bu düzenleyici açıkken genişler (içinde sahne var). Geniş alanda sahne solda, kılavuz sağda; dar alanda sahne üstte yapışık durur.
  const { wide, height, root } = useWideStage();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? '').toLowerCase();
      if (e.key === 'Delete' && selRef.current.hole && tag !== 'input' && tag !== 'select' && tag !== 'textarea') { e.preventDefault(); removeHole(selRef.current.hole); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (step !== 'holes') setSelHole(null); }, [step]);
  useEffect(() => { setSelHole(null); }, [holeSide]);
  // Kanca adımı yalnız gizli (ahşap kasa) rayda var: tip değişince açık kalmasın.
  useEffect(() => { if ((step === 'hook' && draft.type !== 'wood') || (isDoorFaceStep(step) && draft.type !== 'metal')) setStep('holes'); }, [step, draft.type]);
  const addLength = (len: number) => {
    const cur = draftRef.current, hit = cur.sizes.find(z => z.length === len);
    if (hit) { setSelSize(hit.id); return; }
    const z = newRailSize(len);
    setDraft({ ...cur, sizes: [...cur.sizes, z].sort((a, b) => a.length - b.length) }); setSelSize(z.id);
  };
  const removeLength = (id: string) => {
    const cur = draftRef.current, rest = cur.sizes.filter(z => z.id !== id);
    setDraft({ ...cur, sizes: rest });
    if (selRef.current.size === id) setSelSize(rest[Math.floor((rest.length - 1) / 2)]?.id ?? null);
  };
  const metal = draft.type === 'metal', cell = { hint, onHint: setHint };
  const exL = size?.length ?? 500, exW = metal ? RAIL_SAMPLE_LW - 2 * draft.bottomGap : RAIL_SAMPLE_LW - 2 * draft.sideGap;
  const lens = draft.sizes.map(z => z.length), more = [...RAIL_LENGTHS, ...RAIL_LENGTHS_MORE].filter(l => !lens.includes(l)).sort((a, b) => a - b);
  // 5. adımda gösterilen liste: dolap yanı delikleri ya da (teleskopik) kasa yanı delikleri — resim, satırlar ve "Per length" aynı listeyi okur.
  const shown: DrawerRail = boxSide ? { ...draft, holes: draft.boxHoles, holeD: draft.boxHoleD, holeDepth: draft.boxHoleDepth } : draft;
  const holes = [...shown.holes].sort((a, b) => a.z - b.z), onL = size ? railHolesFor(shown, size.length).length : 0;
  const stepProps = (s: RailStep) => ({ open: step === s, onToggle: () => setStep(s), tag: s });
  const hook = draft.hook, setHook = (p: Partial<DrawerRail['hook']>) => patch({ hook: { ...draftRef.current.hook, ...p } });
  const stage = (
    <RailStage rail={step === 'holes' ? shown : draft} size={size} step={step} hint={hint} onHint={setHint} onPatch={patch} onSelectSize={id => setSelSize(id)} layers={layers}
      selHole={selHole} onSelectHole={setSelHole} onPatchHole={patchHole}
      onAddHole={z => { const lens2 = draftRef.current.sizes.map(x => x.length).sort((a, b) => a - b), fit = lens2.find(l => z <= l - 8); addHole(newRailHole({ z, from: fit != null && fit !== lens2[0] ? fit : 0 })); }} />
  );
  const guide = (
    <div className="flex flex-col gap-1.5">
      <StepBox n={1} title="Type" sub={step === 'type' ? undefined : RAIL_TYPE_LABEL[draft.type]} {...stepProps('type')}>
        <div className="flex flex-col gap-1.5">
          <RailTypeCards value={draft.type} onPick={t => setDraft(railWithType(draftRef.current, t))} />
          <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
            <EditCell label="Colour" title="Colour of the rail in the pictures (Accessories › Layers)"><LayerSelect value={draft.layerId} layers={layers} onChange={id => patch({ layerId: id })} /></EditCell>
          </div>
        </div>
      </StepBox>

      <StepBox n={2} title="Lengths" sub={step === 'lengths' ? undefined : lens.length ? lens.map(fmt1).join(' · ') : 'none'} {...stepProps('lengths')}>
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-1" data-rail-lengths>
            {draft.sizes.map(z => {
              const on = z.id === size?.id;
              return (
                <span key={z.id} data-rail-length={z.length} data-on="" className={`h-[28px] rounded-full flex items-center text-[11.5px] font-semibold tabular-nums transition-colors ${on ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold' : 'bg-white text-stone-700 ring-1 ring-[#d9d2c7] hover:ring-[#b9b0a3]'}`}>
                  <button type="button" onClick={e => { stop(e); setSelSize(z.id); }} className="h-full pl-3 pr-1 flex items-center gap-1" title={`Show the ${fmt1(z.length)} mm rail in the picture`}>{fmt1(z.length)}</button>
                  <button type="button" data-rail-length-remove={z.length} title={`Take the ${fmt1(z.length)} mm rail out`} onClick={e => { stop(e); removeLength(z.id); }}
                    className={`h-full pr-2 pl-0.5 flex items-center ${on ? 'text-white/60 hover:text-white' : 'text-stone-400 hover:text-red-600'}`}><X size={11} strokeWidth={2.6} /></button>
                </span>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1" data-rail-lengths-more>
            <span className="text-[10.5px] font-medium text-stone-400 pr-0.5">Add</span>
            {more.map(len => (
              <button key={len} type="button" data-rail-length-add={len} onClick={e => { stop(e); addLength(len); }} title={`Add a ${len} mm rail`}
                className="h-[24px] pl-1.5 pr-2 rounded-full flex items-center gap-0.5 text-[11px] font-semibold tabular-nums text-stone-500 ring-1 ring-dashed ring-[#cfc6b9] hover:ring-[#ea580c] hover:text-[#c2410c] transition-colors"><Plus size={10} strokeWidth={2.6} />{len}</button>
            ))}
            <span className="h-[24px] pl-2 pr-0.5 rounded-full bg-white ring-1 ring-[#e3ddd4] flex items-center gap-1 text-[10.5px] font-medium text-stone-400" title="Another length (mm)">other
              <QbNum value={custom} min={0} max={3000} w={36} onCommit={setCustom} />
              <button type="button" disabled={custom < 50} data-rail-length-custom onClick={e => { stop(e); addLength(Math.round(custom)); setCustom(0); }} className="w-[20px] h-[20px] rounded-full flex items-center justify-center text-stone-500 hover:bg-[#f3efe8] disabled:opacity-30"><Plus size={12} strokeWidth={2.4} /></button>
            </span>
          </div>
        </div>
      </StepBox>

      <StepBox n={3} title="Front view" unit sub={step === 'across' ? undefined : metal ? `S ${fmt1(draft.sideH)} · R ${fmt1(draft.backH)} · E ${fmt1(draft.bottomGap)} · F ${fmt1(draft.backGap)} · U ${fmt1(draft.bottomT)}`
        : tele ? `E ${fmt1(draft.sideGap)} · T ${fmt1(draft.panelT)} · H ${fmt1(draft.railH)} · ${draft.teleAt === 'center' ? 'middle of the side' : `M ${fmt1(draft.teleUp)}`}`
          : `E ${fmt1(draft.sideGap)} · T ${fmt1(draft.panelT)} · B ${fmt1(draft.lift)} · F ${fmt1(draft.grooveStart)} · U ${fmt1(draft.bottomT)}`} {...stepProps('across')}>
        <div className="flex flex-col gap-1.5">
          {tele && (
            <div data-rail-tele-at>
              <div className="px-0.5 pb-1 text-[11px] font-semibold text-stone-700">Where the rail sits on the box side</div>
              <Segmented active={draft.teleAt} height={30} onPick={k => patch({ teleAt: k as DrawerRail['teleAt'] })} items={[
                { key: 'center', label: 'Middle of the side', title: 'The centre of the rail is exactly at the middle of the box side — whatever the box height and the rail height' },
                { key: 'bottom', label: 'From the bottom', title: 'The centre of the rail is a fixed distance above the bottom edge of the box side' },
              ]} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-1">
            {tele ? <>
              <LetterCell letter="E" label="Side gap" k="sideGap" value={draft.sideGap} {...cell} onCommit={v => patch({ sideGap: v })} title="Gap between the drawer box and the cabinet side — on each side. The rail lives in this gap (12.7 mm rails need 13)" />
              <LetterCell letter="T" label="Panels" k="panelT" value={draft.panelT} min={3} {...cell} onCommit={v => patch({ panelT: v })} title="Thickness of the box sides, front and back this rail is made for — the drawer box gets it when it is placed" />
              <LetterCell letter="H" label="Rail height" k="railH" value={draft.railH} min={4} {...cell} onCommit={v => patch({ railH: v })} title="Height of the rail’s profile (17 · 27 · 35 · 43 · 45 · 46 …). Everything is measured from its centre" />
              {draft.teleAt === 'bottom' && <LetterCell letter="M" label="Centre up" k="teleUp" value={draft.teleUp} {...cell} onCommit={v => patch({ teleUp: v })} title="From the bottom edge of the box side up to the CENTRE of the rail" />}
              <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" title="Thickness of the bottom panel this rail is made for — the drawer box gets it when it is placed"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Bottom</span><QbNum value={draft.bottomT} min={2} max={60} w={36} onCommit={v => patch({ bottomT: v })} /></div>
            </> : metal ? <>
              <LetterCell letter="E" label="Bottom gap" k="bottomGap" value={draft.bottomGap} {...cell} onCommit={v => patch({ bottomGap: v })} title="Gap between the wooden bottom and the cabinet side — on each side" />
              <LetterCell letter="F" label="Back gap" k="backGap" value={draft.backGap} {...cell} onCommit={v => patch({ backGap: v })} title="Gap between the upright back panel and the cabinet side — on each side" />
              <LetterCell letter="B" label="Bottom up" k="lift" value={draft.lift} min={RAIL_METAL_SEAT} {...cell} onCommit={v => patch({ lift: v })} title="The metal side sits on the rail’s slide; the bottom moves up and down inside the side by this" />
              <LetterCell letter="U" label="Bottom" k="bottomT" value={draft.bottomT} min={2} {...cell} onCommit={v => patch({ bottomT: v })} title="Thickness of the wooden bottom this rail is made for — the drawer box gets it when it is placed" />
              <LetterCell letter="S" label="Side height" k="sideH" value={draft.sideH} min={10} {...cell} onCommit={v => patch({ sideH: v })} title="Height of the metal side of this rail set (N · M · K …), from its bottom edge" />
              <LetterCell letter="R" label="Back height" k="backH" value={draft.backH} min={10} {...cell} onCommit={v => patch({ backH: v })} title="Height of the wooden back panel this rail set needs. It fixes the drawer height — it cannot be chosen when the drawer is placed" />
              <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" data-rail-cell="sideDrop" title="The bottom panel sits inside the metal side: from the bottom edge of the side up to the underside of the bottom panel"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Bottom in side</span><QbNum value={draft.sideDrop} min={0} max={200} w={36} onCommit={v => patch({ sideDrop: v })} /></div>
              <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" data-rail-cell="panelT" title="Thickness of the wooden back panel — the drawer box gets it when it is placed"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Back thickness</span><QbNum value={draft.panelT} min={3} max={60} w={36} onCommit={v => patch({ panelT: v })} /></div>
              <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" data-rail-cell="fitT" title="Bottom thickness the metal side accepts (16 mm on most systems). A thicker bottom is thinned along both side edges, from underneath, down to this"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Side accepts</span><QbNum value={draft.fitT} min={2} max={60} w={36} onCommit={v => patch({ fitT: v })} /></div>
              <div className={`yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5 ${railThin(draft) > 0 ? '' : 'opacity-50'}`} data-rail-cell="thinW" title="Width of the thinned strip along each side edge of the bottom"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Thinned width</span><QbNum value={draft.thinW} min={1} max={100} w={36} onCommit={v => patch({ thinW: v })} /></div>
            </> : <>
              <LetterCell letter="E" label="Side gap" k="sideGap" value={draft.sideGap} {...cell} onCommit={v => patch({ sideGap: v })} title="Gap between the drawer box and the cabinet side — on each side" />
              <LetterCell letter="T" label="Panels" k="panelT" value={draft.panelT} min={3} {...cell} onCommit={v => patch({ panelT: v })} title="Thickness of the box sides, front and back this rail is made for — the drawer box gets it when it is placed" />
              <LetterCell letter="B" label="Box up" k="lift" value={draft.lift} min={-200} {...cell} onCommit={v => patch({ lift: v })} title="The rail stays where it is; the box moves up and down by this" />
              <LetterCell letter="F" label="Groove" k="grooveStart" value={draft.grooveStart} {...cell} onCommit={v => patch({ grooveStart: v })} title="From the bottom edge of the box side up to the underside of the bottom panel — the rail hides in this recess" />
              <LetterCell letter="U" label="Bottom" k="bottomT" value={draft.bottomT} min={2} {...cell} onCommit={v => patch({ bottomT: v })} title="Thickness of the bottom panel this rail is made for — the drawer box gets it when it is placed" />
            </>}
          </div>
          {tele && <div className="yago-hint px-1">{draft.teleAt === 'center' ? 'The rail’s centre follows the middle of the box side — a taller box lifts the rail with it.' : 'The rail’s centre stays this far above the bottom edge of the box side.'}</div>}
          {metal && (
            <div data-rail-backjoin>
              <div className="px-0.5 pb-1 text-[11px] font-semibold text-stone-700">Where the back meets the bottom</div>
              <Segmented active={draft.backJoin} height={30} onPick={k => patch({ backJoin: k as DrawerRail['backJoin'] })} items={[
                { key: 'behind', label: 'Bottom against the back', title: 'The back panel runs down to the underside of the bottom; the bottom stops at its inner face (TANDEMBOX, MERIVOBOX …)' },
                { key: 'on', label: 'Back on the bottom', title: 'The bottom runs to the rear end; the back panel stands on top of it (LEGRABOX …)' },
              ]} />
              <div className="mt-1 px-1 text-[10.5px] text-stone-500 tabular-nums" data-rail-fixed-h>Drawer height is fixed by this rail: <b className="font-semibold text-stone-700">{fmt1(railFixedBoxH(draft) ?? 0)}</b> mm</div>
              <div className={`px-1 text-[10.5px] tabular-nums ${railThin(draft) > 0 ? 'text-[#c2410c]' : 'text-stone-500'}`} data-rail-thin>{railThin(draft) > 0
                ? <>Bottom {fmt1(draft.bottomT)} mm → both side edges thinned to <b className="font-semibold">{fmt1(draft.fitT)}</b> ({fmt1(railThin(draft))} mm off the underside, {fmt1(draft.thinW)} wide)</>
                : <>No thinning: the side accepts a {fmt1(draft.bottomT)} mm bottom</>}</div>
            </div>
          )}
          <div className="px-1 text-[10.5px] text-stone-500 tabular-nums" data-rail-example>{RAIL_SAMPLE_LW} opening → {metal ? <>bottom <b className="font-semibold text-stone-700">{fmt1(exW)}</b> · back <b className="font-semibold text-stone-700">{fmt1(RAIL_SAMPLE_LW - 2 * draft.backGap)}</b></> : <>box <b className="font-semibold text-stone-700">{fmt1(exW)}</b></>}</div>
        </div>
      </StepBox>

      <StepBox n={4} title="Side view" unit sub={step === 'depth' ? undefined : `A ${fmt1(draft.setback)} · C ${fmt1(draft.boxShorter)} · D ${fmt1(draft.safety)}`} {...stepProps('depth')}>
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-2 gap-1">
            <LetterCell letter="A" label="Behind door" k="setback" value={draft.setback} {...cell} onCommit={v => patch({ setback: v })} title="From the door's inner face to the front end of the rail" />
            <LetterCell letter="C" label="Box shorter" k="boxShorter" value={draft.boxShorter} min={-200} {...cell} onCommit={v => patch({ boxShorter: v })} title="Box depth = rail length − this" />
            <LetterCell letter="D" label="Free behind" k="safety" value={draft.safety} {...cell} onCommit={v => patch({ safety: v })} title="Safety gap: when the cabinet leaves less than this behind the rail, the next shorter rail is used" />
            {metal && <LetterCell letter="G" label="Bottom short" k="bottomShorter" value={draft.bottomShorter} {...cell} onCommit={v => patch({ bottomShorter: v })} title="The wooden bottom stops this much before the back end of the box" />}
            {metal && <LetterCell letter="T" label="Back panel" k="panelT" value={draft.panelT} min={3} {...cell} onCommit={v => patch({ panelT: v })} title="Thickness of the upright back panel — the drawer box gets it when it is placed" />}
          </div>
          <div className="px-1 text-[10.5px] text-stone-500 tabular-nums" data-rail-example-depth>{fmt1(exL)} rail → {metal ? 'bottom' : 'box'} <b className="font-semibold text-stone-700">{fmt1(exL - draft.boxShorter - (metal ? draft.bottomShorter : 0))}</b> · needs <b className="font-semibold text-stone-700">{fmt1(exL + draft.setback + draft.safety)}</b></div>
        </div>
      </StepBox>

      <StepBox n={5} title="Screw holes" unit sub={step === 'holes' ? undefined : tele ? `H ${fmt1(draft.railH)} · cabinet ${draft.holes.length} · box ${draft.boxHoles.length} holes` : `H ${fmt1(draft.railH)} · S ${fmt1(draft.screwY)} · ${draft.holes.length} holes`} {...stepProps('holes')}
        trailing={<CardAction compact icon={Plus} label="Hole" title="Add a screw hole 32 mm behind the last one — or click on the rail’s metal in the picture" onClick={() => addHole(nextRailHole({ holes: draftRef.current[hkRef.current], sizes: draftRef.current.sizes }))} />}>
        <div className="flex flex-col gap-2" data-rail-holes>
          {tele && (
            <div data-rail-hole-side>
              <Segmented active={holeSide} height={30} onPick={k => setHoleSide(k as 'cab' | 'box')} items={[
                { key: 'cab', label: `Cabinet side · ${draft.holes.length}`, title: 'Holes for the outer rail — drilled into the cabinet side' },
                { key: 'box', label: `Box side · ${draft.boxHoles.length}`, title: 'Holes for the inner rail — drilled into the outside of the drawer box side' },
              ]} />
              <div className="yago-hint px-1 pt-1">{boxSide ? 'Inner rail → the drawer box side. All on the rail’s centre line.' : 'Outer rail → the cabinet side. All on the rail’s centre line.'}</div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-1">
            <LetterCell letter="H" label={tele ? 'Rail height' : 'Metal'} k="railH" value={draft.railH} min={4} {...cell} onCommit={v => patch({ railH: v })} title={tele ? 'Height of the rail’s profile — the screws are on its centre line' : 'Height of the rail’s metal on the cabinet side, from its very bottom'} />
            {tele ? <div className="yago-cell h-[30px] pl-2 pr-2 flex items-center gap-1.5" title="On a telescopic rail the screws are always on the centre line of the profile"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Screw line</span><span className="text-[11px] font-semibold text-stone-500 tabular-nums">centre · {fmt1(draft.railH / 2)}</span></div>
              : <LetterCell letter="S" label="Screw line" k="screwY" value={draft.screwY} {...cell} onCommit={v => patch({ screwY: v })} title="How far the screw holes are above the very bottom of the rail — the same for every hole" />}
            <div className="yago-cell h-[30px] pl-1.5 pr-1 flex items-center gap-1.5" title={boxSide ? 'Diameter of the hole drilled into the drawer box side' : 'Diameter of the hole drilled into the cabinet side'}><span className="shrink-0 w-[16px] text-center text-[11px] font-bold text-stone-500">Ø</span><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Hole</span><QbNum value={shown.holeD} min={0.5} max={60} w={36} onCommit={v => patch(boxSide ? { boxHoleD: v } : { holeD: v })} /></div>
            <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" title={boxSide ? 'How deep the hole goes into the drawer box side' : 'How deep the hole goes into the cabinet side'}><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Hole depth</span><QbNum value={shown.holeDepth} min={0.5} max={60} w={36} onCommit={v => patch(boxSide ? { boxHoleDepth: v } : { holeDepth: v })} /></div>
          </div>
          <div className="flex flex-col gap-1">
            {!holes.length && <div className="yago-hint px-1 pb-0.5">No hole — click the rail or press <b className="font-semibold text-stone-600">Hole</b>.</div>}
            {holes.map((h, i) => (
              <RailHoleRow key={h.id} hole={h} index={i} lens={lens} shown={size?.length ?? null} selected={selHole === h.id}
                onSelect={() => setSelHole(x => (x === h.id ? null : h.id))} onChange={p => patchHole(h.id, p)} onRemove={() => removeHole(h.id)} />
            ))}
          </div>
          {draft.sizes.length > 0 && (
            <div className="rounded-[9px] ring-1 ring-[#e3ddd4] bg-white px-1.5 pt-1.5 pb-1" data-rail-holes-sum>
              <div className="px-1 pb-1 flex items-baseline gap-2"><span className="text-[11px] font-semibold text-stone-700">Per length</span>{size && <span className="yago-hint">{fmt1(size.length)}: {onL}</span>}</div>
              <RailHoleChart rail={shown} shownId={size?.id ?? null} selHole={selHole} onPick={id => setSelSize(id)} />
            </div>
          )}
        </div>
      </StepBox>

      {draft.type === 'wood' && (
        <StepBox n={6} title="Hook hole · drawer back" unit sub={step === 'hook' ? undefined : hook.on ? `Ø${fmt1(hook.d)} × ${fmt1(hook.depth)} · K ${fmt1(hook.side)} · J ${fmt1(hook.up)}` : 'no hook hole'} {...stepProps('hook')}>
          <div className="flex flex-col gap-1.5" data-rail-hook>
            <Segmented active={hook.on ? 'on' : 'off'} height={30} onPick={k => setHook({ on: k === 'on' })} items={[
              { key: 'on', label: 'Drill the hook hole', title: 'The hook at the back end of the rail goes into a hole in the rear face of the drawer back — one on each side' },
              { key: 'off', label: 'No hole', title: 'This rail has no rear hook (or the back is cut out instead)' },
            ]} />
            {hook.on && (
              <div className="grid grid-cols-2 gap-1">
                <div className="yago-cell h-[30px] pl-1.5 pr-1 flex items-center gap-1.5" title="Diameter of the hook hole"><span className="shrink-0 w-[16px] text-center text-[11px] font-bold text-stone-500">Ø</span><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Hole</span><QbNum value={hook.d} min={0.5} max={40} w={36} onCommit={v => setHook({ d: v })} /></div>
                <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" title="How deep the hook hole goes into the drawer back, from its rear face"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Hole depth</span><QbNum value={hook.depth} min={0.5} max={80} w={36} onCommit={v => setHook({ depth: v })} /></div>
                <LetterCell letter="K" label="From the side" k="hookSide" value={hook.side} {...cell} onCommit={v => setHook({ side: v })} title="From the INNER face of the box side to the centre of the hole" />
                <LetterCell letter="J" label="Above bottom" k="hookUp" value={hook.up} {...cell} onCommit={v => setHook({ up: v })} title="From the UNDERSIDE of the box bottom up to the centre of the hole" />
              </div>
            )}
            <div className="yago-hint px-1">{hook.on ? 'Drilled into the rear face of the drawer back (the face towards the cabinet back), on both sides, when the drawer is placed.' : 'Nothing is drilled into the drawer back for this rail.'}</div>
          </div>
        </StepBox>
      )}
      {metal && (
        <StepBox n={6} title="Front · drawer front or inner drawer" unit sub={step === 'front' ? undefined : draft.inner !== 'none' ? `inner drawer · metal front${draft.inner === 'gallery' ? ' + gallery' : ''} · ${fmt1(draft.innerBack)} behind`
          : draft.frontHoles.length ? `${draft.frontHoles.length} × Ø${fmt1(draft.frontD)} · ${draft.frontHoles.map(h => fmt1(h.y)).join(' / ')}` : 'no hole'} {...stepProps('front')}>
          <div className="flex flex-col gap-1.5" data-rail-front>
            {/* DIŞ / GİZLİ ÇEKMECE: gizli (iç) çekmece kapağa bağlanmaz — önünde metal ön parça (istenirse üstünde enine bordür) durur */}
            <Segmented active={draft.inner} height={30} onPick={k => patch({ inner: k as DrawerRail['inner'] })} items={[
              { key: 'none', label: 'On the front', title: 'Normal drawer: the metal sides are fixed to the drawer front through the holes below' },
              { key: 'front', label: 'Inner · metal front', title: 'Inner (hidden) drawer behind a door or a tall front: a closed metal front piece instead of a wooden front' },
              { key: 'gallery', label: 'Inner · + gallery', title: 'Inner drawer / pantry pull-out: a low metal front piece with a cross gallery above it' },
            ]} />
            {draft.inner !== 'none' && (
              <div className="grid grid-cols-2 gap-1" data-rail-inner>
                <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" title="How far the inner drawer stays behind the inner face of the door / front"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Behind the door</span><QbNum value={draft.innerBack} min={0} max={300} w={36} onCommit={v => patch({ innerBack: v })} /></div>
                <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" title="Height of the metal front piece, from the bottom edge of the metal side"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Front piece height</span><QbNum value={draft.innerH} min={10} max={800} w={40} onCommit={v => patch({ innerH: v })} /></div>
                <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" title="Thickness of the metal front piece"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Front piece thick.</span><QbNum value={draft.innerT} min={1} max={60} w={36} onCommit={v => patch({ innerT: v })} /></div>
              </div>
            )}
            {draft.inner !== 'none' && <div className="yago-hint px-1">An inner drawer is not fixed to the door: nothing is drilled into the front. {draft.inner === 'gallery' ? 'The cross gallery sits at the gallery heights of step 7 (one bar if none is set).' : 'The metal front piece closes the drawer at the front.'} Look at it in 3D or Side.</div>}
          </div>
          <div className={`flex flex-col gap-1.5 ${draft.inner !== 'none' ? 'hidden' : 'mt-1.5'}`}>
            <div className="grid grid-cols-2 gap-1">
              <div className="yago-cell h-[30px] pl-1.5 pr-1 flex items-center gap-1.5" title="Diameter of the holes the metal side needs in the drawer front"><span className="shrink-0 w-[16px] text-center text-[11px] font-bold text-stone-500">Ø</span><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Hole</span><QbNum value={draft.frontD} min={0.5} max={40} w={36} onCommit={v => patch({ frontD: v })} /></div>
              <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" title="How deep the holes go into the drawer front, from its inner face"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Hole depth</span><QbNum value={draft.frontDepth} min={0.5} max={60} w={36} onCommit={v => patch({ frontDepth: v })} /></div>
            </div>
            {draft.frontHoles.map((h, i) => {
              const on = (selHole && draft.frontHoles.some(x => x.id === selHole) ? selHole : draft.frontHoles[0]?.id) === h.id;
              const setH = (q: Partial<RailFrontHole>) => patch({ frontHoles: draftRef.current.frontHoles.map(x => (x.id === h.id ? { ...x, ...q } : x)) });
              return (
                <div key={h.id} data-front-hole={i} onClick={() => setSelHole(h.id)} className={`flex items-center gap-1 rounded-[8px] p-[3px] cursor-pointer ${on ? 'bg-[#fff7f0] ring-1 ring-[#f3b98e]' : 'ring-1 ring-transparent hover:bg-[#f7f4ef]'}`}>
                  <span className={`shrink-0 w-[18px] h-[18px] rounded-full text-[10px] font-bold flex items-center justify-center ${on ? 'bg-[#ea580c] text-white' : 'bg-[#e9e4dc] text-stone-600'}`}>{i + 1}</span>
                  <div className="flex-1 min-w-0 yago-cell h-[28px] pl-1.5 pr-1 flex items-center gap-1" title="From the bottom edge of the metal side up to the centre of the hole"><span className="shrink-0 text-[10.5px] font-bold text-stone-500">J</span><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Height</span><QbNum value={h.y} min={-100} max={800} w={44} onCommit={v => setH({ y: v })} /></div>
                  <div className="flex-1 min-w-0 yago-cell h-[28px] pl-1.5 pr-1 flex items-center gap-1" title="From the inner face of the cabinet side to the centre of the hole"><span className="shrink-0 text-[10.5px] font-bold text-stone-500">K</span><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">From side</span><QbNum value={h.x} min={0} max={300} w={38} onCommit={v => setH({ x: v })} /></div>
                  <button type="button" title="Remove this hole" onClick={e => { stop(e); patch({ frontHoles: draftRef.current.frontHoles.filter(x => x.id !== h.id) }); }} className="shrink-0 w-[24px] h-[24px] rounded-[6px] flex items-center justify-center text-stone-400 hover:text-red-600 hover:bg-[#f5e9e6]"><Trash2 size={12} strokeWidth={2} /></button>
                </div>
              );
            })}
            <button type="button" data-front-add onClick={e => {
              stop(e); const hs = draftRef.current.frontHoles, last = hs[hs.length - 1], id = `fh-${Date.now().toString(36)}`;
              patch({ frontHoles: [...hs, { id, x: last?.x ?? 15.5, y: last ? last.y + 32 : 40 }] }); setSelHole(id);
            }} className="h-[28px] rounded-[7px] ring-1 ring-[#e3ddd4] bg-white hover:bg-[#f7f4ef] text-[11.5px] font-semibold text-stone-700 flex items-center justify-center gap-1"><Plus size={12} strokeWidth={2.4} />Add a hole</button>
            <div className="yago-hint px-1">Drilled into the inner face of the drawer front, on both sides, when the drawer is placed. Heights are from the bottom edge of the metal side.</div>
          </div>
        </StepBox>
      )}
      {metal && (
        <StepBox n={7} title="Gallery" unit sub={step === 'gallery' ? undefined : draft.galleries.length ? `${draft.galleries.length} × · ${draft.galleries.map(q => fmt1(q.y)).join(' / ')} · Ø${fmt1(draft.galleryD)}` : 'no gallery'} {...stepProps('gallery')}>
          <div className="flex flex-col gap-1.5" data-rail-gallery>
            <Segmented active={String(draft.galleries.length)} height={30} onPick={k => {
              const want = Number(k), cur = draftRef.current.galleries, base = Math.max(draftRef.current.sideH + 28, (cur[cur.length - 1]?.y ?? 0) + 64);
              patch({ galleries: want <= cur.length ? cur.slice(0, want) : [...cur, ...Array.from({ length: want - cur.length }, (_, i) => ({ id: `gl-${Date.now().toString(36)}${i}`, y: Math.round(base + i * 64) }))] });
            }} items={[
              { key: '0', label: 'No gallery', title: 'Closed drawer — nothing above the metal side' },
              { key: '1', label: '1 gallery', title: 'One gallery rail above the metal side, from the drawer front to the back panel' },
              { key: '2', label: '2 galleries', title: 'Two gallery rails, one above the other' },
            ]} />
            {draft.galleries.length > 0 && (
              <div className="grid grid-cols-2 gap-1">
                <div className="yago-cell h-[30px] pl-1.5 pr-1 flex items-center gap-1.5" title="Diameter of the hole the gallery head needs in the drawer front"><span className="shrink-0 w-[16px] text-center text-[11px] font-bold text-stone-500">Ø</span><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Hole</span><QbNum value={draft.galleryD} min={0.5} max={40} w={36} onCommit={v => patch({ galleryD: v })} /></div>
                <div className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5" title="How deep the gallery hole goes into the drawer front, from its inner face"><span className="flex-1 min-w-0 truncate text-[11px] font-medium text-stone-600">Hole depth</span><QbNum value={draft.galleryDepth} min={0.5} max={60} w={36} onCommit={v => patch({ galleryDepth: v })} /></div>
                <LetterCell letter="K" label="From the side" k="galX" value={draft.galleryX} {...cell} onCommit={v => patch({ galleryX: v })} title="From the inner face of the cabinet side to the centre of the gallery hole" />
                {draft.galleries.map((q, i) => (
                  <LetterCell key={q.id} letter={i ? 'N' : 'J'} label={i ? 'Upper height' : 'Height'} k={`galY${i}`} value={q.y} {...cell} title="From the bottom edge of the metal side up to the centre of the gallery hole"
                    onCommit={v => patch({ galleries: draftRef.current.galleries.map(x => (x.id === q.id ? { ...x, y: v } : x)) })} />
                ))}
              </div>
            )}
            <div className="yago-hint px-1">{draft.galleries.length ? 'A gallery rail is drawn from the drawer front to the back panel; its hole is drilled into the inner face of the front on both sides. Set the back panel height (R) to reach the gallery.' : 'No gallery rail — nothing extra is drilled into the drawer front.'}</div>
          </div>
        </StepBox>
      )}
    </div>
  );
  const bar = (
    <div className={`shrink-0 p-1.5 bg-[#f7f4ef] border-b border-[#e6dfd5] ${wide ? '' : 'sticky top-0 z-30'}`} onClick={stop} data-rail-bar>
      <EditorBar kind="Drawer rail" name={draft.name} placeholder="Rail name" onName={v => patch({ name: v })} draft={draft} nameData="rail-name" stock={{ kind: 'rail', id: draft.id, variants: draft.sizes.map(z => z.length).sort((a, b) => a - b) }}
        onSave={onSave} onDiscard={onCancel} canSave={draft.sizes.length > 0} saveTitle={draft.sizes.length ? 'Save this rail to the library and close' : 'Add at least one length first'}
        extra={(() => {
          // GİZLİ ÇEKMECE EŞİ: bu rayla yerleşmiş çekmecenin kapağının arkasına gizli (kiler) çekmece eklenince İLK gelen ray (çekmece panelindeki "Inner").
          const all = useAppStore.getState().drawerRails.filter(r => r.id !== draft.id), auto = innerRailFor({ ...draft, innerRailId: null });
          return (
            <label className="flex items-center gap-2 min-w-0" data-rail-inner-mate
              title={'Inner drawer rail — when a hidden (pantry) drawer is added behind a drawer on this rail, this rail comes first. "Auto" takes the inner-drawer rail of the same family.'}>
              <span className="yago-label shrink-0 pl-0.5">Inner drawer rail</span>
              <select value={draft.innerRailId ?? ''} onChange={e => patch({ innerRailId: e.target.value || null })}
                className="min-w-0 flex-1 h-[26px] rounded-[7px] bg-white ring-1 ring-[#e3ddd4] px-1.5 text-[11.5px] text-stone-800 outline-none focus:ring-[#ea580c]">
                <option value="">Auto{auto && auto.id !== draft.id ? ` — ${auto.name}` : ' — this rail'}</option>
                {all.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
          );
        })()} />
    </div>
  );
  return (
    <div ref={root} data-rail-editor data-wide={wide ? '' : undefined} className="flex flex-col" style={{ fontFamily: UI_FONT, ...(wide ? { height: height || 640 } : {}) }} onMouseLeave={() => setHint(null)}>
      {bar}
      {wide ? (
        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 p-2 pr-1.5">{stage}</div>
          <div className="shrink-0 overflow-y-auto custom-scrollbar border-l border-[#e6dfd5] bg-[#faf8f4] p-2" style={{ width: RAIL_GUIDE_W }} data-rail-guide>{guide}</div>
        </div>
      ) : (
        <>
          <div className="yago-pin sticky top-[42px] z-20 p-1.5 bg-[#f8f6f2]" style={{ height: STAGE_H, boxShadow: '0 6px 10px -8px rgba(40,30,20,0.18)' }}>{stage}</div>
          <div className="p-1.5" data-rail-guide>{guide}</div>
        </>
      )}
    </div>
  );
}
const RAIL_GUIDE_W = 332;

/* ═════════════════════════════════════════ KALKAR MEKANİZMASI DÜZENLEYİCİSİ (3B sahne + adımlar) ═════════════════════════════════════════
   Ray düzenleyicisinin düzeni: solda TEMSİLİ DOLAP sahnesi, sağda numaralı adımlar (aynı anda biri açık). Sahne açık adımın yerine süzülür:
     Type → içeriden genel bakış · Cabinet side → yan panelin iç yüzü (ön kenar solda) · Door / Upper / Lower door → kapağın iç yüzü ·
     Hinges → üst kenar + katlanma çizgisi · How many → önden bakış (iki yan).
   Delikler sahnede numaralı noktalardır (tık = seç); seçili deliğin iki ölçüsü sahnede yazılır ve ROZETE TIKLANIP yerinde değiştirilir.
   Mekanizma Goker'in örnek DWG'sinden çizilir (HingeService.liftModel); delik adımlarında soluklaşır. Adım ayarları: Hinges.LiftStepBody.
   Sahne çerçevesi: x = sol yan panelin İÇ yüzünden dolabın içine · y = üst panelin ALTINDAN yukarı (aşağısı eksi) · z = ön kenardan öne (içerisi eksi). */
const LS = { T: 18, W: 600, D: 300, OV: 16.5 } as const;
const liftStageH = (l: Lift) => (l.kind === 'fold' ? 720 : 440);
function LiftStageScene({ lift, step, hint, onHint, onPatch }: { lift: Lift; step: LiftStep; hint: string | null; onHint: (id: string | null) => void; onPatch: (p: Partial<Lift>) => void }) {
  React.useSyncExternalStore(onLiftModels, liftModelsVersion);
  const { T, W, D, OV } = LS, H = liftStageH(lift), IW = W - 2 * T, IH = H - 2 * T, fold = lift.kind === 'fold', mid = -IH / 2;
  const holeStep = step === 'body' || step === 'door' || step === 'door2', ghost = holeStep, doorOp = step === 'type' || step === 'count' ? 0.3 : 1;
  const two = !liftSided(lift.kind), showR = step !== 'body';
  const x0 = lift.xRef === 'cabinet' ? 0 : -OV, y0 = lift.yRef === 'cabinet' ? 0 : OV, lowTop = mid - 1.5, lowBot = -IH - OV;
  const bodyP = (h: LiftHole): Vec3 => [0, -h.y, -h.x], doorP = (h: LiftHole): Vec3 => [x0 + h.x, y0 - h.y, 0];
  const door2P = (h: LiftHole): Vec3 => [x0 + h.x, lift.door2From === 'top' ? lowTop - h.y : lowBot + h.y, 0];
  const lists: Array<{ key: 'body' | 'door' | 'door2'; holes: LiftHole[]; at: (h: LiftHole) => Vec3; rot: [number, number, number]; out: Vec3 }> = [
    { key: 'body', holes: lift.body, at: bodyP, rot: [0, Math.PI / 2, 0], out: [0.4, 0, 0] },
    { key: 'door', holes: lift.door, at: doorP, rot: [0, Math.PI, 0], out: [0, 0, -0.4] },
    ...(fold ? [{ key: 'door2' as const, holes: lift.door2, at: door2P, rot: [0, Math.PI, 0] as [number, number, number], out: [0, 0, -0.4] as Vec3 }] : []),
  ];
  const cur = lists.find(l => l.key === step), sel = cur ? cur.holes.find(h => h.id === hint) ?? cur.holes[0] : undefined;
  const setHole = (key: 'body' | 'door' | 'door2', id: string, p: Partial<LiftHole>) => onPatch({ [key]: lift[key].map(h => (h.id === id ? { ...h, ...p } : h)) });
  // TEMSİLİ MEKANİZMA: piston / tek kalkar örnek DWG'den (sağda aynalı); katlanırın kolu basit (DWG'de yok), menteşeleri DWG'den.
  const topH = fold && lift.hinge !== 'none' ? liftModel('foldTop') : null, midH = fold && lift.hinge !== 'none' ? liftModel('foldMid') : null;
  const frame = (o: Vec3, mirror = false) => new THREE.Matrix4().fromArray(liftModelFrame(o, [mirror ? -1 : 1, 0, 0], [0, 0, -1], [0, 1, 0]));
  const mesh = (m: { tone: 'nickel' | 'satin' | 'coat' | 'zinc'; geo: THREE.BufferGeometry }, faint: boolean) => (
    <mesh key={m.tone} geometry={m.geo} raycast={noRay} renderOrder={faint ? 3 : 0}>
      {faint ? <meshStandardMaterial color="#8d949b" roughness={0.6} metalness={0} side={THREE.DoubleSide} transparent opacity={0.2} depthWrite={false} /> : <MetalMat kind={m.tone} side={THREE.DoubleSide} />}
    </mesh>
  );
  const sideOn = (right: boolean) => two || (lift.single === 'right') === right;
  const REF = '#ea580c', ink = '#57534e';
  return (
    <>
      <hemisphereLight args={['#ffffff', '#f1e9dc', 2.3]} />
      <directionalLight position={[500, 600, -700]} intensity={0.6} /><directionalLight position={[-300, 200, 500]} intensity={0.3} />
      {/* DOLAP: yanlar, üst, alt (arkası açık — içi görünsün) */}
      <StageSlab min={[-T, -IH - T, -D]} max={[0, T, 0]} color={RS.cab} line={RS.cabLine} />
      {showR && <StageSlab min={[IW, -IH - T, -D]} max={[IW + T, T, 0]} color={RS.cab} line={RS.cabLine} opacity={step === 'type' || step === 'hinge' ? 0.25 : 1} />}
      <StageSlab min={[0, 0, -D]} max={[IW, T, 0]} color={RS.cabBack} line={RS.cabLine} opacity={step === 'type' ? 0.45 : 1} />
      <StageSlab min={[0, -IH - T, -D]} max={[IW, -IH, 0]} color={RS.cabBack} line={RS.cabLine} />
      {/* KAPAK(LAR) */}
      {fold ? <>
        <StageSlab min={[-OV, mid + 1.5, 0]} max={[IW + OV, OV, 18]} color={RS.box} opacity={doorOp} />
        <StageSlab min={[-OV, lowBot, 0]} max={[IW + OV, lowTop, 18]} color={RS.box} opacity={doorOp} />
      </> : <StageSlab min={[-OV, lowBot, 0]} max={[IW + OV, OV, 18]} color={RS.box} opacity={doorOp} />}
      {/* MEKANİZMA */}
      {[false, true].map(right => (!right || showR) && (() => {
        // ayrıntılı mekanizma (tipine göre): gövde deliklerin üstünde, kol / piston kapaktaki bağlantıya (sahne → kanonik: x, −z, y)
        const m = liftMesh(lift.kind, { body: lift.body.map(h => [h.x, -h.y] as [number, number]), door: (fold ? lift.door2 : lift.door).map(h => { const p = fold ? door2P(h) : doorP(h); return [p[0], p[1]] as [number, number]; }) });
        return (
          <group key={`m${right}`} matrix={frame([right ? IW : 0, 0, 0], right)} matrixAutoUpdate={false}>
            {(['nickel', 'satin', 'coat', 'zinc'] as const).map(t => m[t] && mesh({ tone: t, geo: m[t]! }, ghost || !sideOn(right)))}
          </group>
        );
      })())}
      {[topH, midH].map((mdl, i) => mdl && [100 - OV, ...(showR ? [IW + OV - 100] : [])].map(x => (
        <group key={`${i}:${x}`} matrix={frame([x, i ? lowTop : OV, 0])} matrixAutoUpdate={false}>{mdl.map(m => mesh(m, step !== 'hinge' && step !== 'type' && step !== 'count'))}</group>
      )))}
      {/* DELİKLER: açık adımınkiler her şeyin üstünde ve numaralı; ötekiler küçük ve soluk */}
      {lists.map(l => l.holes.map((h, i) => {
        const p = l.at(h), act = l.key === step, on = act && sel?.id === h.id, at: Vec3 = [p[0] + l.out[0], p[1] + l.out[1], p[2] + l.out[2]];
        return (
          <group key={`${l.key}:${h.id}`}>
            <mesh position={at} rotation={l.rot} renderOrder={act ? 30 : 2} onPointerDown={act ? e => { e.stopPropagation(); onHint(h.id); } : undefined} raycast={act ? undefined : noRay}>
              <circleGeometry args={[Math.max(act ? 3.2 : 2, h.d / 2), 28]} />
              <meshBasicMaterial color={on ? REF : '#292524'} side={THREE.DoubleSide} transparent opacity={act ? 1 : 0.45} depthTest={!act} depthWrite={false} />
            </mesh>
            {act && <StageTag at={[at[0] + (l.key === 'body' ? 0 : -9), at[1] + 9, at[2] + (l.key === 'body' ? -9 : 0)]} text={String(i + 1)} color={on ? REF : ink} />}
          </group>
        );
      }))}
      {/* BAŞVURU KENARLARI + seçili deliğin ölçüleri (rozete tık = değeri yerinde yaz) */}
      {step === 'body' && <>
        <Line points={[[0.6, T, 0], [0.6, -IH - T, 0]]} color={REF} lineWidth={3.2} raycast={noRay} /><Line points={[[0.6, 0, 0], [0.6, 0, -D]]} color={REF} lineWidth={3.2} raycast={noRay} />
        <StageTag at={[1, -IH * 0.62, 12]} text="front edge" color={REF} /><StageTag at={[1, 9, -D * 0.6]} text="top panel" color={REF} />
        {sel && <>
          <SceneDim tag="lift-x" letter="X" label="From the front edge" value={sel.x} a={[1, bodyP(sel)[1], 0]} b={[1, bodyP(sel)[1], -sel.x]} off={[0, -34, 0]} on min={-200} max={2000} onCommit={v => setHole('body', sel.id, { x: round1(v) })} />
          <SceneDim tag="lift-y" letter="Y" label="From under the top panel" value={sel.y} a={[1, 0, -sel.x]} b={[1, bodyP(sel)[1], -sel.x]} off={[0, 0, -34]} on min={-2000} max={3000} onCommit={v => setHole('body', sel.id, { y: round1(v) })} />
        </>}
      </>}
      {(step === 'door' || step === 'door2') && cur && (() => {
        const yRef = step === 'door' ? y0 : lift.door2From === 'top' ? lowTop : lowBot, p = sel ? cur.at(sel) : null, sgn = step === 'door2' && lift.door2From === 'bottom' ? 1 : -1;
        return <>
          <Line points={[[x0, yRef + 40, -0.6], [x0, yRef + sgn * 260, -0.6]]} color={REF} lineWidth={3.2} raycast={noRay} /><Line points={[[x0 - 4, yRef, -0.6], [x0 + 240, yRef, -0.6]]} color={REF} lineWidth={3.2} raycast={noRay} />
          <StageTag at={[x0 + 4, yRef + sgn * 235, -2]} text={lift.xRef === 'cabinet' ? 'cabinet side · inside' : 'door edge'} color={REF} />
          <StageTag at={[x0 + 205, yRef + 9, -2]} text={step === 'door' ? (lift.yRef === 'cabinet' ? 'under the top panel' : 'top of the door') : lift.door2From === 'top' ? 'top of the lower door' : 'bottom of the lower door'} color={REF} />
          {sel && p && <>
            <SceneDim tag="lift-x" letter="X" label="From the side" value={sel.x} a={[x0, p[1], -1]} b={[p[0], p[1], -1]} off={[0, sgn * 34, 0]} on min={-200} max={2000} onCommit={v => setHole(cur.key, sel.id, { x: round1(v) })} />
            <SceneDim tag="lift-y" letter="Y" label={sgn > 0 ? 'From the bottom edge' : 'From the top'} value={sel.y} a={[p[0], yRef, -1]} b={[p[0], p[1], -1]} off={[34, 0, 0]} on min={-2000} max={3000} onCommit={v => setHole(cur.key, sel.id, { y: round1(v) })} />
          </>}
        </>;
      })()}
      {step === 'count' && <>
        <StageTag at={[IW * 0.12, OV + 30, 20]} text={two || lift.single === 'left' ? 'left · mechanism' : 'left · none'} color={sideOn(false) ? REF : '#a39b91'} />
        <StageTag at={[IW * 0.88, OV + 30, 20]} text={two || lift.single === 'right' ? 'right · mechanism' : 'right · none'} color={sideOn(true) ? REF : '#a39b91'} />
      </>}
    </>
  );
}
const LIFT_STEP_HINT: Record<LiftStep, string> = {
  type: 'Overview', body: 'Side panel · click a hole', door: 'Door, inside · click a hole', door2: 'Lower door, inside · click a hole', hinge: 'Hinges', count: 'Front',
};
function liftStageView(lift: Lift, step: LiftStep): StageView {
  const { T, W, D, OV } = LS, H = liftStageH(lift), IW = W - 2 * T, IH = H - 2 * T, mid = -IH / 2;
  const mx = (l: LiftHole[], f: (h: LiftHole) => number, d: number) => (l.length ? Math.max(...l.map(f)) : d);
  if (step === 'body') { const x = Math.max(190, mx(lift.body, h => h.x, 100) + 90), y = Math.max(190, mx(lift.body, h => h.y, 100) + 90); return { dir: [1, 0, 0], min: [0, -y, -x], max: [0, T + 14, 34], ortho: true }; }
  if (step === 'door') { const x = Math.max(200, mx(lift.door, h => h.x, 60) + 130), y = Math.max(190, mx(lift.door, h => h.y, 80) + 90); return { dir: [0, 0, -1], min: [-T - 8, -y, 0], max: [x, T + 14, 0], ortho: true }; }
  if (step === 'door2') {
    const x = Math.max(200, mx(lift.door2, h => h.x, 60) + 130), y = Math.max(170, mx(lift.door2, h => h.y, 80) + 90);
    return lift.door2From === 'top' ? { dir: [0, 0, -1], min: [-T - 8, mid - y, 0], max: [x, mid + 50, 0], ortho: true } : { dir: [0, 0, -1], min: [-T - 8, -IH - OV - 14, 0], max: [x, -IH - OV + y, 0], ortho: true };
  }
  if (step === 'hinge') return { dir: [0.5, -0.22, -1], min: [-OV, mid - 70, -90], max: [250, T, 18], ortho: false };
  if (step === 'count') return { dir: [0, 0, 1], min: [-T, -IH - T, 0], max: [IW + T, T + 40, 18], ortho: true };
  return { dir: [0.62, 0.3, -1], min: [-T, -Math.min(IH, lift.kind === 'fold' ? IH : 300), -D * 0.75], max: [IW * 0.42, T, 18], ortho: false };
}
/** DÜZENLEYİCİ SAHNESİNİN ÇERÇEVESİ (kalkar · askı · ayak): tuval + kamera düzeni + görünüş küpü; üstte adımın ipucu (`badge` = yanındaki ek rozet),
 *  altta izdüşüm etiketi. Sahnenin kendisi `children`; `tag` = data-* adı ("lift" → data-lift-stage / data-lift-stage-hint). */
function StageFrame({ tag, step, cam, view, viewKey, R, hintText, badge, overlay, children }: {
  tag: string; step: string; cam: [number, number, number]; view: StageView; viewKey: string; R: number; hintText: string; badge?: React.ReactNode; overlay?: React.ReactNode; children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null), rig = useRef<StageRigApi | null>(null), [ortho, setOrtho] = useState(false);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const onWheel = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  return (
    <div ref={box} onContextMenu={e => e.preventDefault()} className="relative w-full h-full rounded-[9px] overflow-hidden ring-1 ring-[#ddd6cc]"
      style={{ background: 'linear-gradient(180deg,#fdfcfa 0%,#f4f0e9 100%)', overscrollBehavior: 'contain' }} {...{ [`data-${tag}-stage`]: step }} data-ortho={ortho ? '' : undefined}>
      <Canvas flat frameloop="demand" dpr={[1, 2]} camera={{ position: cam, fov: STAGE_FOV, near: 1, far: 60000 }} gl={{ antialias: true, alpha: true }} style={{ touchAction: 'none' }}>
        <FrameDriver />
        <StageRig api={rig} view={view} viewKey={viewKey} R={R} onOrtho={setOrtho} />
        {children}
        <OrbitControls makeDefault enablePan screenSpacePanning panSpeed={0.9} enableDamping={false} mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }} />
        <GizmoHelper alignment="bottom-right" margin={[62, 66]}><group scale={34}><ViewCube onSnap={dir => rig.current?.snap(dir)} /></group></GizmoHelper>
      </Canvas>
      <div className="absolute left-2 top-2 right-2 flex items-center gap-1.5 pointer-events-none" style={{ fontFamily: UI_FONT }}>
        <span className="h-[24px] px-2.5 rounded-full bg-white/95 ring-1 ring-[#ddd6cc] text-stone-700 text-[11px] font-semibold flex items-center shadow-[0_1px_3px_rgba(40,30,20,0.08)] truncate" {...{ [`data-${tag}-stage-hint`]: true }}>{hintText}</span>
        {badge}
      </div>
      {overlay}
      <div className="absolute left-2.5 bottom-2 right-[120px] flex flex-wrap items-center gap-x-1.5 gap-y-0.5" style={HUD} title="Drag to turn · wheel to zoom · right-drag to move · click a face of the cube for a straight view">
        <span className="h-[18px] px-1.5 rounded-full bg-white/90 ring-1 ring-[#e3ddd4] font-semibold text-stone-500 flex items-center">{ortho ? 'Orthographic' : 'Perspective'}</span>
      </div>
    </div>
  );
}
function LiftStage({ lift, step, hint, onHint, onPatch }: { lift: Lift; step: LiftStep; hint: string | null; onHint: (id: string | null) => void; onPatch: (p: Partial<Lift>) => void }) {
  const n = step === 'body' ? lift.body.length : step === 'door' ? lift.door.length : step === 'door2' ? lift.door2.length : 0;
  return (
    <StageFrame tag="lift" step={step} cam={[900, 400, -1200]} view={liftStageView(lift, step)} viewKey={`${step}|${lift.kind}|${lift.door2From}|${n}`} R={900} hintText={LIFT_STEP_HINT[step]}>
      <LiftStageScene lift={lift} step={step} hint={hint} onHint={onHint} onPatch={onPatch} />
    </StageFrame>
  );
}
function LiftEditor({ draft, setDraft, onSave, onCancel }: LiftEditorProps) {
  const fold = draft.kind === 'fold', [step, setStep] = useState<LiftStep>('body'), [hint, setHint] = useState<string | null>(null);
  const draftRef = useRef(draft); draftRef.current = draft;
  const patch = (p: Partial<Lift>) => setDraft({ ...draftRef.current, ...p });
  // Şerit bu düzenleyici açıkken genişler (ray düzenleyicisiyle aynı): geniş alanda sahne solda, adımlar sağda; dar alanda sahne üstte yapışık.
  const { wide, height, root } = useWideStage();
  useEffect(() => { if ((!fold && (step === 'door2' || step === 'hinge')) || (step === 'count' && !liftSided(draft.kind))) setStep('door'); }, [fold, step, draft.kind]);
  useEffect(() => { setHint(null); }, [step]);
  const nH = (n: number) => `${n} hole${n === 1 ? '' : 's'}`;
  const steps: Array<[LiftStep, string, string]> = [
    ['type', 'Type', LIFT_KIND_LABEL[draft.kind]], ['body', 'Cabinet side', nH(draft.body.length)], ['door', fold ? 'Upper door' : 'Door', draft.door.length ? nH(draft.door.length) : 'no holes'],
    ...(fold ? [['door2', 'Lower door', nH(draft.door2.length)], ['hinge', 'Hinges', draft.hinge === 'none' ? 'no hinges' : draft.hinge === 'own' ? 'own holes' : 'from the hinge set']] as Array<[LiftStep, string, string]> : []),
    // sağ / sol yalnız piston ve makasta sorulur; katlanır ve tek kalkar hep iki yanda
    ...(liftSided(draft.kind) ? [['count', 'Side', `${draft.single} · both from ${draft.twoFrom} mm`]] as Array<[LiftStep, string, string]> : []),
  ];
  const stage = <LiftStage lift={draft} step={step} hint={hint} onHint={setHint} onPatch={patch} />;
  const guide = (
    <div className="flex flex-col gap-1.5">
      {steps.map(([id, title, sub], i) => (
        <StepBox key={id} n={i + 1} title={title} sub={step === id ? undefined : sub} open={step === id} onToggle={() => setStep(id)} tag={id} unit={id === 'body' || id === 'door' || id === 'door2'}>
          <div className="flex flex-col gap-1.5">
            <LiftStepBody step={id} draft={draft} setDraft={setDraft} hint={hint} onHint={setHint} />
            {i < steps.length - 1 && <button type="button" data-lift-next onClick={e => { stop(e); setStep(steps[i + 1][0]); }}
              className="self-end h-[26px] pl-2.5 pr-1.5 rounded-[7px] flex items-center gap-0.5 text-[11.5px] font-semibold bg-[#6b6258] text-white hover:bg-[#5c544b]">Next<ChevronRight size={13} strokeWidth={2.4} /></button>}
          </div>
        </StepBox>
      ))}
    </div>
  );
  return stageShell({ wide, height, root }, 'lift', stage, guide,
    <EditorBar kind="Lift system" name={draft.name} placeholder={LIFT_KIND_LABEL[draft.kind]} onName={v => patch({ name: v })} draft={draft} nameData="lift-name" stock={{ kind: 'lift', id: draft.id }} onSave={onSave} onDiscard={onCancel} saveTitle="Save the lift system to the library and close" />);
}
/* ═════════════════════════════════════════ ASKI APARATI DÜZENLEYİCİSİ (3B sahne + adımlar) ═════════════════════════════════════════
   Kalkar düzenleyicisinin düzeni: solda TEMSİLİ DOLABIN arka-üst köşesi, sağda numaralı adımlar (aynı anda biri açık). Sahne açık adımın yerine süzülür:
     Type → köşeye genel bakış (iç tipte içeriden, dış tipte arkadan) · Side panel → yan panelin iç yüzü (arka kenar sağda) ·
     Back panel → arkalığa içeriden bakış (yan panel solda).
   Delikler numaralı noktalardır (tık = seç); seçili deliğin iki ölçüsü ve kertiğin eni / yüksekliği sahnede yazılır, ROZETE TIKLANIP yerinde değişir.
   Aparat Goker'in örnek DWG'sinden çizilir (HangerService.hangerModel); delik adımlarında soluklaşır. Adım ayarları: Hinges.HangerStepBody.
   Sahne çerçevesi: x = sol yan panelin İÇ yüzünden dolabın içine · y = üst panelin ALTINDAN yukarı (aşağısı eksi) · z = yan panelin ARKA kenarından öne. */
const HGS = { T: 18, W: 600, D: 300, H: 440, BT: 8 } as const;
/** Sahnedeki arkalığın arka kenardan payı: iç tipte örnek DWG'deki 12; dış tipte aparatın istediği pay (en az 16). */
const hangerStageGap = (h: Hanger) => (h.kind === 'outer' ? Math.max(16, h.minGap) : 12);
const HANGER_STEP_HINT: Record<HangerStep, string> = { type: 'Overview', side: 'Side panel · click a hole', back: 'Back panel, from inside' };
function hangerStageView(h: Hanger, step: HangerStep): StageView {
  const { T, BT } = HGS, S = hangerStageGap(h), zf = S + BT, inner = h.kind === 'inner';
  const mx = <X,>(l: X[], f: (x: X) => number, d: number) => (l.length ? Math.max(...l.map(f)) : d);
  if (step === 'side') {
    const z = Math.max(inner ? 110 : 70, mx(h.side, x => (h.xRef === 'edge' ? x.x : inner ? zf + x.x : S - x.x), 40) + 55), y = Math.max(inner ? 100 : 190, mx(h.side, x => x.y, 60) + 60);
    return { dir: [1, 0, 0], min: [0, -y, -8], max: [0, T + 12, z], ortho: true };
  }
  if (step === 'back') {
    const cut = h.cut === 'notch', x = Math.max(140, cut ? h.notchW + 90 : mx(h.backHoles, b => b.x, 20) + 100), y = Math.max(120, cut ? h.notchH + 80 : mx(h.backHoles, b => b.y + b.len / 2, 60) + 70);
    return { dir: [0, 0, 1], min: [-T - 8, -y, zf], max: [x, T + 12, zf], ortho: true };
  }
  return inner ? { dir: [0.62, -0.3, 1], min: [-T, -150, 0], max: [170, T, 150], ortho: false } : { dir: [0.75, 0.32, -1], min: [-T, -230, -4], max: [150, T, 60], ortho: false };
}
function HangerStageScene({ hanger: h, step, hint, onHint, onPatch }: { hanger: Hanger; step: HangerStep; hint: string | null; onHint: (id: string | null) => void; onPatch: (p: Partial<Hanger>) => void }) {
  const { T, W, D, H, BT } = HGS, IW = W - 2 * T, IH = H - 2 * T, S = hangerStageGap(h), zf = S + BT, inner = h.kind === 'inner';
  const sideZ = (x: HangerHole) => (h.xRef === 'edge' ? x.x : inner ? zf + x.x : S - x.x), zRef = h.xRef === 'edge' ? 0 : inner ? zf : S, sgn = h.xRef === 'edge' || inner ? 1 : -1;
  const selS = step === 'side' ? h.side.find(x => x.id === hint) ?? h.side[0] : undefined, selB = step === 'back' && h.cut === 'holes' ? h.backHoles.find(x => x.id === hint) ?? h.backHoles[0] : undefined;
  const setSide = (id: string, p: Partial<HangerHole>) => onPatch({ side: h.side.map(x => (x.id === id ? { ...x, ...p } : x)) });
  const setBack = (id: string, p: Partial<HangerBackHole>) => onPatch({ backHoles: h.backHoles.map(x => (x.id === id ? { ...x, ...p } : x)) });
  // TEMSİLİ APARAT (örnek DWG): iç tip köşeye dayalı; dış tip en üst pimiyle ilk deliğe oturur (çözümle aynı kural).
  const first = [...h.side].sort((a, b) => a.y - b.y)[0], [dy, dz] = hangerModelShift(h.kind, first ? [sideZ(first) - S, -first.y] : null);
  const frame = useMemo(() => new THREE.Matrix4().fromArray(hangerFrame(inner ? [0, 0, zf] : [0, dz, S + dy], [1, 0, 0], [0, 0, 1], [0, 1, 0])), [inner, zf, S, dy, dz]);
  const ghost = step !== 'type', notch = h.cut === 'notch', backOp = step === 'back' && !inner ? 0.5 : 1;
  const REF = '#ea580c', ink = '#57534e';
  // Kenar adları görünen alanın içinde kalsın (alan deliklere göre değişir).
  const vw = hangerStageView(h, step);
  const dot = (key: string, at: Vec3, rot: [number, number, number], r: number, act: boolean, on: boolean, n: number, tagOff: Vec3, pick: () => void) => (
    <group key={key}>
      <mesh position={at} rotation={rot} renderOrder={act ? 30 : 2} onPointerDown={act ? e => { e.stopPropagation(); pick(); } : undefined} raycast={act ? undefined : noRay}>
        <circleGeometry args={[Math.max(act ? 3.2 : 2, r), 32]} />
        <meshBasicMaterial color={on ? REF : '#292524'} side={THREE.DoubleSide} transparent opacity={act ? 1 : 0.45} depthTest={!act} depthWrite={false} />
      </mesh>
      {act && <StageTag at={[at[0] + tagOff[0], at[1] + tagOff[1], at[2] + tagOff[2]]} text={String(n)} color={on ? REF : ink} />}
    </group>
  );
  return (
    <>
      <hemisphereLight args={['#ffffff', '#f1e9dc', 2.3]} />
      <directionalLight position={[500, 600, 700]} intensity={0.6} /><directionalLight position={[-300, 200, -500]} intensity={0.35} />
      {/* DOLAP: sol yan, üst, alt; sağ yan yalnız genel bakışta ve arkalık adımında (soluk) */}
      <StageSlab min={[-T, -IH - T, 0]} max={[0, T, D]} color={RS.cab} line={RS.cabLine} />
      {step !== 'side' && <StageSlab min={[IW, -IH - T, 0]} max={[IW + T, T, D]} color={RS.cab} line={RS.cabLine} opacity={0.25} />}
      <StageSlab min={[0, 0, 0]} max={[IW, T, D]} color={RS.cabBack} line={RS.cabLine} opacity={step === 'type' && inner ? 0.5 : 1} />
      <StageSlab min={[0, -IH - T, 0]} max={[IW, -IH, D]} color={RS.cabBack} line={RS.cabLine} />
      {/* ARKALIK: kertik varsa köşesi kesik (iki levha) */}
      {notch ? <>
        <StageSlab min={[Math.min(h.notchW, IW - 1), -IH, S]} max={[IW, 0, zf]} color={RS.box} opacity={backOp} />
        <StageSlab min={[0, -IH, S]} max={[Math.min(h.notchW, IW - 1), -Math.min(h.notchH, IH - 1), zf]} color={RS.box} opacity={backOp} />
      </> : <StageSlab min={[0, -IH, S]} max={[IW, 0, zf]} color={RS.box} opacity={backOp} />}
      {/* APARAT */}
      <group matrix={frame} matrixAutoUpdate={false}>
        {hangerModel(h.kind).map(m => (
          <mesh key={m.tone} geometry={m.geo} raycast={noRay} renderOrder={ghost ? 3 : 0}>
            {ghost ? <meshStandardMaterial color="#8d949b" roughness={0.6} metalness={0} side={THREE.DoubleSide} transparent opacity={0.22} depthWrite={false} /> : <MetalMat kind={HANGER_MAT[m.tone].kind} color={HANGER_MAT[m.tone].color} side={THREE.DoubleSide} />}
          </mesh>
        ))}
      </group>
      {/* DELİKLER: yan panel (iç yüz) + arkalık (ön yüz); açık adımınkiler numaralı */}
      {h.side.map((x, i) => dot(`s${x.id}`, [0.4, -x.y, sideZ(x)], [0, Math.PI / 2, 0], x.d / 2, step === 'side', step === 'side' && selS?.id === x.id, i + 1, [0, 9, 9], () => onHint(x.id)))}
      {h.cut === 'holes' && h.backHoles.map((x, i) => {
        const act = step === 'back', on = act && selB?.id === x.id, half = x.len > x.d ? (x.len - x.d) / 2 : 0;
        return (
          <group key={`b${x.id}`}>
            {(half > 0 ? [half, -half] : [0]).map(o => dot(`b${x.id}${o}`, [x.x, -x.y + o, zf + 0.4], [0, 0, 0], x.d / 2, act, on, i + 1, o >= 0 ? [-x.d / 2 - 8, 9, 0] : [9999, 0, 0], () => onHint(x.id)))}
            {half > 0 && <mesh position={[x.x, -x.y, zf + 0.4]} renderOrder={act ? 30 : 2} raycast={noRay}><planeGeometry args={[x.d, half * 2]} /><meshBasicMaterial color={on ? REF : '#292524'} side={THREE.DoubleSide} transparent opacity={act ? 1 : 0.45} depthTest={!act} depthWrite={false} /></mesh>}
          </group>
        );
      })}
      {/* BAŞVURU KENARLARI + ölçüler (rozete tık = değeri yerinde yaz) */}
      {step === 'side' && <>
        <Line points={[[0.6, T, zRef], [0.6, -Math.min(IH, 260), zRef]]} color={REF} lineWidth={3.2} raycast={noRay} /><Line points={[[0.6, 0, 0], [0.6, 0, Math.min(D, 200)]]} color={REF} lineWidth={3.2} raycast={noRay} />
        <StageTag at={[1, vw.min[1] * 0.86, zRef + (h.xRef === 'edge' ? 14 : sgn * -2)]} text={h.xRef === 'edge' ? 'rear edge' : 'back panel'} color={REF} /><StageTag at={[1, 9, vw.max[2] * 0.62]} text="top panel" color={REF} />
        {selS && <>
          <SceneDim tag="hanger-x" letter="X" label={h.xRef === 'edge' ? 'From the rear edge' : inner ? 'In front of the back panel' : 'Behind the back panel'} value={selS.x} a={[1, -selS.y, zRef]} b={[1, -selS.y, sideZ(selS)]} off={[0, -30, 0]} on min={-100} max={1000}
            onCommit={v => setSide(selS.id, { x: round1(v) })} />
          <SceneDim tag="hanger-y" letter="Y" label="From under the top panel" value={selS.y} a={[1, 0, sideZ(selS)]} b={[1, -selS.y, sideZ(selS)]} off={[0, 0, inner || h.xRef === 'edge' ? 34 : 26]} on min={-500} max={3000} onCommit={v => setSide(selS.id, { y: round1(v) })} />
        </>}
      </>}
      {step === 'back' && <>
        <Line points={[[0, T, zf + 0.6], [0, -Math.min(IH, 240), zf + 0.6]]} color={REF} lineWidth={3.2} raycast={noRay} /><Line points={[[-4, 0, zf + 0.6], [220, 0, zf + 0.6]]} color={REF} lineWidth={3.2} raycast={noRay} />
        <StageTag at={[-9, vw.min[1] * 0.86, zf + 2]} text="cabinet side" color={REF} /><StageTag at={[vw.max[0] * 0.72, 9, zf + 2]} text="top panel" color={REF} />
        {notch && <>
          <SceneDim tag="hanger-notch-w" letter="W" label="Notch width, from the cabinet side" value={h.notchW} a={[0, -h.notchH, zf + 1]} b={[h.notchW, -h.notchH, zf + 1]} off={[0, -26, 0]} on={hint !== 'notchH'} min={1} max={600} onHover={o => onHint(o ? 'notchW' : null)} onCommit={v => onPatch({ notchW: round1(v) })} />
          <SceneDim tag="hanger-notch-h" letter="H" label="Notch height, from under the top panel" value={h.notchH} a={[h.notchW, 0, zf + 1]} b={[h.notchW, -h.notchH, zf + 1]} off={[30, 0, 0]} on={hint !== 'notchW'} min={1} max={1500} onHover={o => onHint(o ? 'notchH' : null)} onCommit={v => onPatch({ notchH: round1(v) })} />
        </>}
        {selB && <>
          <SceneDim tag="hanger-bx" letter="X" label="From the cabinet side" value={selB.x} a={[0, -selB.y, zf + 1]} b={[selB.x, -selB.y, zf + 1]} off={[0, -(selB.len > selB.d ? selB.len / 2 : selB.d / 2) - 22, 0]} on min={-100} max={1000} onCommit={v => setBack(selB.id, { x: round1(v) })} />
          <SceneDim tag="hanger-by" letter="Y" label="From under the top panel" value={selB.y} a={[selB.x, 0, zf + 1]} b={[selB.x, -selB.y, zf + 1]} off={[selB.d / 2 + 26, 0, 0]} on min={-500} max={3000} onCommit={v => setBack(selB.id, { y: round1(v) })} />
        </>}
      </>}
    </>
  );
}
function HangerStage({ hanger, step, hint, onHint, onPatch }: { hanger: Hanger; step: HangerStep; hint: string | null; onHint: (id: string | null) => void; onPatch: (p: Partial<Hanger>) => void }) {
  return (
    <StageFrame tag="hanger" step={step} cam={[900, 300, 1200]} view={hangerStageView(hanger, step)} R={900}
      viewKey={`${step}|${hanger.kind}|${hanger.xRef}|${hanger.cut}|${hanger.side.length}|${hanger.backHoles.length}`} hintText={step === 'type' && hanger.kind === 'outer' ? 'Overview · from behind' : HANGER_STEP_HINT[step]}>
      <HangerStageScene hanger={hanger} step={step} hint={hint} onHint={onHint} onPatch={onPatch} />
    </StageFrame>
  );
}
function HangerEditor({ draft, setDraft, onSave, onCancel }: HangerEditorProps) {
  const [step, setStep] = useState<HangerStep>('side'), [hint, setHint] = useState<string | null>(null);
  const draftRef = useRef(draft); draftRef.current = draft;
  const patch = (p: Partial<Hanger>) => setDraft({ ...draftRef.current, ...p });
  // Şerit bu düzenleyici açıkken genişler (ray / kalkar düzenleyicisiyle aynı): geniş alanda sahne solda, adımlar sağda; dar alanda sahne üstte yapışık.
  const { wide, height, root } = useWideStage();
  useEffect(() => { setHint(null); }, [step]);
  const nH = (n: number) => (n ? `${n} hole${n === 1 ? '' : 's'}` : 'no holes');
  const steps: Array<[HangerStep, string, string]> = [
    ['type', 'Type', HANGER_KIND_LABEL[draft.kind]], ['side', 'Side panel', nH(draft.side.length)],
    ['back', 'Back panel', draft.cut === 'notch' ? `notch ${fmt1(draft.notchW)} × ${fmt1(draft.notchH)}` : draft.cut === 'holes' ? nH(draft.backHoles.length) : 'nothing'],
  ];
  const stage = <HangerStage hanger={draft} step={step} hint={hint} onHint={setHint} onPatch={patch} />;
  const guide = (
    <div className="flex flex-col gap-1.5">
      {steps.map(([id, title, sub], i) => (
        <StepBox key={id} n={i + 1} title={title} sub={step === id ? undefined : sub} open={step === id} onToggle={() => setStep(id)} tag={id} unit={id !== 'type'}>
          <div className="flex flex-col gap-1.5">
            <HangerStepBody step={id} draft={draft} setDraft={setDraft} hint={hint} onHint={setHint} />
            {i < steps.length - 1 && <button type="button" data-hanger-next onClick={e => { stop(e); setStep(steps[i + 1][0]); }}
              className="self-end h-[26px] pl-2.5 pr-1.5 rounded-[7px] flex items-center gap-0.5 text-[11.5px] font-semibold bg-[#6b6258] text-white hover:bg-[#5c544b]">Next<ChevronRight size={13} strokeWidth={2.4} /></button>}
          </div>
        </StepBox>
      ))}
    </div>
  );
  return stageShell({ wide, height, root }, 'hanger', stage, guide,
    <EditorBar kind="Hanger" name={draft.name} placeholder={HANGER_KIND_LABEL[draft.kind]} onName={v => patch({ name: v })} draft={draft} nameData="hanger-name" stock={{ kind: 'hanger', id: draft.id }} onSave={onSave} onDiscard={onCancel} saveTitle="Save the hanger to the library and close" />);
}
/* ═════════════════════════════════════════ KULPLAR ("Handles" sekmesi · düzenleyici) ═════════════════════════════════════════
   Çekirdek: HingeService › KULPLAR · liste + adım ayarları: Hinges.tsx. Sahne çerçevesi = KULP ÇERÇEVESİ: x kulpun boyu · y eni · z kapaktan dışarı;
   kapak parçası z ≤ 0'da. 1 Model (temsili: biçim + ölçü · kendi modeli: dosya + duruş) → 2 Holes: önden bakılır, kulp saydamlaşır; turuncu delik
   seçili deliktir — kapağa tıklanınca oraya gider. 1. delik kulpun ORTASINDAN, öbürleri 1. DELİKTEN ölçülür (ölçüler sahnede de yazılır). */
function handleStageView(ext: [number, number, number], step: HandleStep): StageView {
  const [L, W, P] = ext, hx = Math.max(70, L / 2 + 46), hy = Math.max(60, W / 2 + 56);
  if (step === 'holes') return { dir: [0, 0, 1], min: [-hx, -hy, 0], max: [hx, hy, 0], ortho: true };
  return { dir: [0.6, 0.5, 1], min: [-hx, -hy, -18], max: [hx, hy, P], ortho: false };
}
function HandleStageScene({ handle: h, step, hint, onHint, onPatch, ext }: { handle: Handle; step: HandleStep; hint: string | null; onHint: (id: string | null) => void; onPatch: (p: Partial<Handle>) => void; ext: [number, number, number] }) {
  const { accessoryLayers } = useStoreFields('accessoryLayers');
  const [, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  const [L, W] = ext, act = step === 'holes', abs = handleHolesAbs(h), selI = act ? Math.max(0, abs.findIndex(x => x.id === hint)) : -1, sel = act ? abs[selI] : undefined, f = abs[0];
  const own = h.kind === 'model' && h.modelId ? accessoryGeometryNow(h.modelId) : null, geo = h.kind === 'model' ? own?.geo ?? null : handleRepMesh(h);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mat = useMemo(() => (own ? handleModelMatrix(h, own.size) : null), [own, h.out, h.flip, h.swap]);
  const hx = Math.max(70, L / 2 + 46), hy = Math.max(60, W / 2 + 56), REF = '#ea580c', z = 0.6, layer = accessoryLayers.find(x => x.id === h.layerId)?.color;
  const setHole = (i: number, p: { x?: number; y?: number }) => onPatch({ holes: h.holes.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  // kapağa tık → SEÇİLİ delik oraya: 1. delik kulpun ortasından, öbürleri 1. delikten yazılır
  const moveTo = (px: number, py: number) => { if (!sel || !f) return; setHole(selI, selI === 0 ? { x: round1(px), y: round1(py) } : { x: round1(px - f.x), y: round1(py - f.y) }); };
  return (
    <>
      <hemisphereLight args={['#ffffff', '#f1e9dc', 2.3]} />
      <directionalLight position={[400, 500, 800]} intensity={0.6} /><directionalLight position={[-300, -200, 500]} intensity={0.3} />
      {/* KAPAK PARÇASI: kulpun oturduğu yüz z = 0 */}
      <StageSlab min={[-hx, -hy, -18]} max={[hx, hy, 0]} color={RS.cab} line={RS.cabLine} />
      {act && <mesh position={[0, 0, 0.2]} onClick={e => { e.stopPropagation(); moveTo(Math.round(e.point.x), Math.round(e.point.y)); }}>
        <planeGeometry args={[hx * 2, hy * 2]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} /></mesh>}
      {geo && <mesh geometry={geo} raycast={noRay} renderOrder={act ? 5 : 0} {...(mat ? { matrix: mat, matrixAutoUpdate: false } : {})}>
        <MetalMat kind="nickel" color={layer} side={THREE.DoubleSide} transparent={act} opacity={act ? 0.3 : 1} depthWrite={!act} /></mesh>}
      {abs.map((x, i) => {
        const on = act && sel?.id === x.id;
        return (
          <group key={x.id}>
            <mesh position={[x.x, x.y, act ? z : 0.3]} renderOrder={act ? 30 : 2} onPointerDown={act ? e => { e.stopPropagation(); onHint(x.id); } : undefined} onClick={act ? e => e.stopPropagation() : undefined} raycast={act ? undefined : noRay}>
              <circleGeometry args={[Math.max(act ? 3 : 1.5, x.d / 2), 32]} />
              <meshBasicMaterial color={on ? REF : '#292524'} side={THREE.DoubleSide} transparent opacity={act ? 1 : 0.55} depthTest={!act} depthWrite={false} />
            </mesh>
            {act && <Html position={[x.x, x.y, z]} center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}>
              <span style={{ display: 'inline-flex', transform: `translate(${Math.max(11, x.d)}px, -${Math.max(11, x.d)}px)` }}><LetterBadge letter={String(i + 1)} on={on} /></span></Html>}
          </group>
        );
      })}
      {act && <>
        {/* BAŞVURU: kulpun ortası (ince artı) */}
        <Line points={[[-hx, 0, z], [hx, 0, z]]} color="#8f877c" lineWidth={1} dashed dashSize={4} gapSize={3} raycast={noRay} />
        <Line points={[[0, -hy, z], [0, hy, z]]} color="#8f877c" lineWidth={1} dashed dashSize={4} gapSize={3} raycast={noRay} />
        <StageTag at={[hx * 0.7, -7, z]} text="middle of the handle" />
        {sel && f && selI === 0 && <>
          <SceneDim tag="handle-x" letter="X" label="Along · from the middle" value={sel.x} a={[0, sel.y, z]} b={[sel.x, sel.y, z]} off={[0, hy * 0.55, 0]} on min={-3000} max={3000} onCommit={v => setHole(0, { x: round1(v) })} />
          <SceneDim tag="handle-y" letter="Y" label="Across · from the middle" value={sel.y} a={[sel.x, 0, z]} b={[sel.x, sel.y, z]} off={[sel.x >= 0 ? 30 : -30, 0, 0]} on min={-3000} max={3000} onCommit={v => setHole(0, { y: round1(v) })} />
        </>}
        {sel && f && selI > 0 && <>
          <SceneDim tag="handle-x" letter="X" label="Along · from hole 1" value={round1(sel.x - f.x)} a={[f.x, sel.y, z]} b={[sel.x, sel.y, z]} off={[0, hy * 0.55, 0]} on min={-3000} max={3000} onCommit={v => setHole(selI, { x: round1(v) })} />
          <SceneDim tag="handle-y" letter="Y" label="Across · from hole 1" value={round1(sel.y - f.y)} a={[sel.x, f.y, z]} b={[sel.x, sel.y, z]} off={[sel.x >= f.x ? 30 : -30, 0, 0]} on min={-3000} max={3000} onCommit={v => setHole(selI, { y: round1(v) })} />
        </>}
      </>}
    </>
  );
}
/** KULP DÜZENLEYİCİSİ: solda sahne, sağda iki adım. Kendi modelinde dosya 1. adımda yüklenir (DWG / DXF tarayıcıda STL'ye çevrilir) ve kapağa
 *  nasıl oturacağı üç düğmeyle ayarlanır: hangi yüzü kapağa bakar · ters çevir · boyu / eni değiştir. */
/** KULP DÜZENLEYİCİSİ — "Handles" sekmesinin içinde açılır (Hinges.HandlesDock; Kaydet / Vazgeç dokun çubuğunda): ad · sahne · adımlar. */
export function HandleEditor({ draft, setDraft, onSave }: HandleEditorProps) {
  const [step, setStep] = useState<HandleStep>('type'), [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [info, setInfo] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null), draftRef = useRef(draft); draftRef.current = draft;
  const patch = (p: Partial<Handle>) => setDraft({ ...draftRef.current, ...p });
  const { accessoryModels } = useStoreFields('accessoryModels');
  useEffect(() => { setHint(null); }, [step]);
  const own = draft.kind === 'model', file = own && draft.modelId ? accessoryModels.find(x => x.id === draft.modelId) : undefined, ext = handleExtent(draft, accessoryModels);
  const onFile = async (files: FileList | null) => {
    const f = files?.[0]; if (!f) return;
    setBusy(true); setError(null); setInfo(null);
    try {
      const m = await importAccessoryFile(f), cur = draftRef.current, base = f.name.replace(/\.[^.]+$/, '');
      setInfo(m.note ?? null);
      // ilk dosyada ad dosyadan gelir (kullanıcı ad yazmadıysa); duruş sıfırlanır (yeni dosyanın eksenleri başka olabilir)
      setDraft({ ...cur, modelId: m.id, out: 'y', flip: undefined, swap: undefined, name: !cur.name.trim() || /^Handle( \d+)?$/.test(cur.name) ? nextHandleName(base || 'Handle') : cur.name });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const turnBtn = 'flex-1 min-w-0 h-[28px] px-1.5 rounded-[7px] flex items-center justify-center gap-1 text-[11.5px] font-semibold text-stone-700 bg-white ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0] truncate';
  const slots = (
    <div className="flex flex-col gap-1.5" data-handle-model>
      <div className="text-[10.5px] leading-snug text-stone-500 px-0.5">Load the handle as one file — DWG, DXF, STL, STEP, OBJ … It is laid on the door with its longest side as the length.</div>
      <div className="flex items-center gap-1.5">
        <button type="button" data-handle-load disabled={busy} onClick={e => { stop(e); setError(null); setInfo(null); fileRef.current?.click(); }}
          className={`shrink-0 h-[28px] pl-2 pr-2.5 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-semibold text-white ${busy ? 'bg-stone-300' : 'bg-[#6b6258] hover:bg-[#5c544b]'}`}><Upload size={13} strokeWidth={2.2} />{file ? 'Change the file' : 'Load a file'}</button>
        <span className="min-w-0 flex-1 truncate text-[11px] text-stone-600 tabular-nums" data-handle-file title={file?.fileName}>{file ? `${file.fileName} · ${fmt1(ext[0])} × ${fmt1(ext[1])} × ${fmt1(ext[2])}` : 'no file yet'}</span>
      </div>
      {file && <div className="flex gap-1" data-handle-turn>
        <button type="button" className={turnBtn} data-handle-out title="Which face of the model sits on the door — press until the handle stands on the door the right way" onClick={e => { stop(e); patch({ out: draft.out === 'y' ? 'x' : draft.out === 'x' ? 'z' : 'y' }); }}><RefreshCw size={12} strokeWidth={2.2} />Lay another way</button>
        <button type="button" className={turnBtn} data-handle-flip aria-pressed={!!draft.flip} title="Upside down: the other side of the model sits on the door" onClick={e => { stop(e); patch({ flip: !draft.flip || undefined }); }}><MoveVertical size={12} strokeWidth={2.2} />Flip</button>
        <button type="button" className={turnBtn} data-handle-swap aria-pressed={!!draft.swap} title="Turn a quarter: length and width change places" onClick={e => { stop(e); patch({ swap: !draft.swap || undefined }); }}><RotateCcw size={12} strokeWidth={2.2} />Turn 90°</button>
      </div>}
      <input ref={fileRef} type="file" accept={ACCESSORY_ACCEPT} className="hidden" onChange={e => { void onFile(e.target.files); e.target.value = ''; }} />
      {(busy || error || info) && <div data-handle-import className={`px-0.5 text-[10.5px] ${busy ? 'text-stone-400' : error ? 'text-red-600' : 'text-stone-500'}`}>{busy ? 'Importing…' : error ?? info}</div>}
    </div>
  );
  const nH = (n: number) => (n ? `${n} hole${n === 1 ? '' : 's'} in the door` : 'no holes');
  const steps: Array<[HandleStep, string, string]> = [
    ['type', 'Model', own ? (file ? file.fileName : 'no file yet') : `${HANDLE_PICK_LABEL[handlePickOf(draft)]} · ${fmt1(ext[0])} mm`],
    ['holes', 'Holes', nH(draft.holes.length)],
  ];
  const canSave = !busy && (!own || !!draft.modelId), saveTitle = canSave ? 'Save the handle to the library and close' : 'Load a file in step 1 first';
  const stage = (
    <StageFrame tag="handle" step={step} cam={[500, 420, 900]} view={handleStageView(ext, step)} viewKey={`${step}|${handlePickOf(draft)}|${ext.map(Math.round).join('x')}|${draft.out}|${!!draft.flip}|${!!draft.swap}|${draft.holes.length}`} R={Math.max(500, ext[0] * 1.6)}
      hintText={HANDLE_STEP_HINT[step]} overlay={own && !file && <div className="absolute inset-x-0 bottom-10 flex justify-center pointer-events-none" style={{ fontFamily: UI_FONT }}>
        <span className="px-3 h-[26px] rounded-full bg-white/95 ring-1 ring-[#ddd6cc] text-[11.5px] font-medium text-stone-500 flex items-center">Load your model in step 1</span></div>}>
      <HandleStageScene handle={draft} step={step} hint={hint} onHint={setHint} onPatch={patch} ext={ext} />
    </StageFrame>
  );
  const guide = (
    <div className="flex flex-col gap-1.5">
      {steps.map(([id, title, sub], i) => (
        <StepBox key={id} n={i + 1} title={title} sub={step === id ? undefined : sub} open={step === id} onToggle={() => setStep(id)} tag={id} unit>
          <div className="flex flex-col gap-1.5">
            <HandleStepBody step={id} draft={draft} setDraft={setDraft} hint={hint} onHint={setHint} slots={slots} />
            {i < steps.length - 1 ? <button type="button" data-handle-next onClick={e => { stop(e); setStep(steps[i + 1][0]); }}
              className="self-end h-[26px] pl-2.5 pr-1.5 rounded-[7px] flex items-center gap-0.5 text-[11.5px] font-semibold bg-[#6b6258] text-white hover:bg-[#5c544b]">Next<ChevronRight size={13} strokeWidth={2.4} /></button>
              : <button type="button" data-handle-finish disabled={!canSave} onClick={e => { stop(e); if (canSave) onSave(); }} title={saveTitle}
                className={`self-end h-[26px] pl-2 pr-2.5 rounded-[7px] flex items-center gap-1 text-[11.5px] font-semibold text-white ${canSave ? 'bg-[#ea580c] hover:bg-[#c2410c]' : 'bg-stone-300 cursor-default'}`}><Check size={13} strokeWidth={2.6} />Save</button>}
          </div>
        </StepBox>
      ))}
    </div>
  );
  return (
    <>
      <div className="bone-skin shrink-0" style={{ paddingBottom: '0 !important' }}>
        <label className="yago-cell h-[30px] pl-2 pr-1 flex items-center gap-1.5">
          <span className="yago-label shrink-0">Name</span>
          <input type="text" value={draft.name} placeholder={HANDLE_PICK_LABEL[handlePickOf(draft)]} spellCheck={false} onChange={e => patch({ name: e.target.value })} data-editor-name="handle-name"
            onKeyDown={e => { if (e.key === 'Enter' && canSave) onSave(); }} className="yago-field yago-field-text" style={{ flex: 1, minWidth: 0, width: 'auto', textAlign: 'left' }} />
        </label>
      </div>
      <div className="shrink-0 px-1.5 pb-1.5" style={{ height: 268 }}>{stage}</div>
      <div className="bone-skin custom-scrollbar flex-1 min-h-0 overflow-y-auto" data-handle-guide>{guide}<div className="pt-1.5"><StockLink kind="handle" id={draft.id} name={draft.name} /></div></div>
    </>
  );
}
/* ═════════════════════════════════════════ AYAKLAR (Accessories › Legs · Leg layout) ═════════════════════════════════════════
   Çekirdek: AccessoryService › AYAKLAR. Ray / menteşe / askı düzeni: liste (marka süzgeci · güven rozeti · yıldız) + SAHNELİ düzenleyici, adım adım
   ("Next"): 1 Type (temsili ayak · kendi modeli) → 2 Leg (temsili: yükseklik + tabla / boru / taban ölçüleri · kendi modeli: Top / Middle / Bottom
   dosyaları) → 3 Holes (PANELDEKİ delikler: ayak ekseninden sağa / öne, Ø, derinlik; hazır desenler; köşeye göre aynalama).
   Delikler iki tipte de PANELİN üstünde girilir (modelin üstünde değil). DİZİLİM (kaç ayak, kenarlardan mesafe) ayrı kategori: Leg layout.
   Sahne çerçevesi: orijin ayak ekseninin alt panelin ALT yüzündeki noktası · +x sağ · +y yukarı · +z ön (dolabın ön-sol ayağı: sol kenar −x'te,
   ön kenar +z'de). Delik adımında üstten bakılır (ön altta — dizilim resmiyle aynı), panel saydamlaşır, ayak altında görünür. */
type LegStep = 'type' | 'leg' | 'holes';
/** Temsili alt panel: kalınlık · ayak ekseninden SOL ve ÖN kenara · sağa / arkaya uzanım. */
const LGS = { T: 18, S: 60, F: 60, W: 200, R: 200 } as const;
const LEG_STEP_HINT: Record<LegStep, string> = { type: 'Overview · front-left leg', leg: 'From the front', holes: 'Panel from above · click a hole' };
const LEG_MAT: Record<LegTone, { kind: MetalKind; color?: string }> = {
  foot: { kind: 'plastic', color: '#3a3c40' }, tube: { kind: 'plastic', color: '#585b60' }, collar: { kind: 'plastic', color: '#45484d' }, plate: { kind: 'plastic', color: '#63676c' }, pin: { kind: 'zinc' },
};
const newLegHoleId = (i = 0) => `lgh-${Date.now().toString(36)}${i}${Math.random().toString(36).slice(2, 5)}`;
/** AYAK RESMİ (liste satırı · tip kartı): yandan — üstte alt panel (turuncu = delikler), tabla, kovan, boru, taban; kendi modelinde dosya rozeti. */
function LegArt({ leg, kind, className = 'w-full h-full' }: { leg?: LegModel; kind?: LegKind; className?: string }) {
  const k = kind ?? (leg ? legKindOf(leg) : 'rep'), r = leg?.rep ?? LEG_REP_DEFAULT, s = 46 / Math.max(60, leg?.h ?? 120), cx = 48, y0 = 16, yb = y0 + 46;
  const w = (v: number) => Math.min(64, Math.max(4, v * s));
  const pt = Math.max(2, r.plateT * s), ch = Math.min(18, Math.max(3, r.collarH * s)), fh = Math.min(12, Math.max(3, r.footH * s));
  const pw = w(r.plateW), cw = w(r.collarD), tw = w(r.tubeD), fw = w(r.footD), st = { stroke: '#2b2a28', strokeWidth: 1, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 96 72" className={className} preserveAspectRatio="xMidYMid meet" aria-hidden>
      <rect x={8} y={6} width={80} height={10} fill="#e7d9c0" stroke="#9a8f80" strokeWidth={1} />
      {(leg?.panelHoles ?? []).slice(0, 6).map((h, i) => {
        const x = cx + Math.max(-34, Math.min(34, h.x * s));
        return <path key={i} d={`M${round1(x)} 16v${-round1(Math.min(10, Math.max(3, (h.depth || 24) * s)))}`} stroke="#ea580c" strokeWidth={Math.max(1.2, Math.min(4.5, h.d * s))} />;
      })}
      <rect x={cx - pw / 2} y={y0} width={pw} height={pt} rx={r.plate === 'round' ? pt / 2 : 0.8} fill="#6b6e73" {...st} />
      <rect x={cx - cw / 2} y={y0 + pt} width={cw} height={ch} rx={1} fill="#4b4e53" {...st} />
      <rect x={cx - tw / 2} y={y0 + pt + ch} width={tw} height={Math.max(2, yb - fh - (y0 + pt + ch))} fill="#5b5e63" {...st} />
      <rect x={cx - fw / 2} y={yb - fh} width={fw} height={fh} rx={1.5} fill="#3a3c40" {...st} />
      <path d="M10 62.5h76" stroke="#a39b91" strokeWidth={1} strokeDasharray="2 2" />
      {k === 'model' && <g>
        <path d="M68 38h13l7 7v19H68z" fill="#fff" stroke="#c2410c" strokeWidth={1.2} strokeLinejoin="round" /><path d="M81 38v7h7" fill="none" stroke="#c2410c" strokeWidth={1.2} strokeLinejoin="round" />
        <text x={78} y={58.5} textAnchor="middle" fontSize={6.8} fontWeight={700} fill="#c2410c" fontFamily={UI_FONT}>DWG</text>
      </g>}
    </svg>
  );
}
/** GÜVEN ROZETİ (askı / kalkar ile aynı dil): yeşil ✓ = her değer üreticinin çiziminden · sarı ! = bir değer föyde yok (notta yazar). */
function LegTrustMark({ leg, size = 20 }: { leg: Pick<LegModel, 'id' | 'updatedAt'>; size?: number }) {
  const t = legTrust(leg); if (t == null) return null;
  const cls = t === 2 ? 'bg-[#e7f6ec] text-[#15803d] ring-[#b7e2c4]' : t === 1 ? 'bg-[#fff8e6] text-[#b45309] ring-[#f3d9a0]' : 'bg-[#f59e0b] text-white ring-[#d97706]';
  return <span data-leg-trust={t} title={LEG_TRUST_TITLE[t]} className={`shrink-0 rounded-full ring-1 flex items-center justify-center ${cls}`} style={{ width: size, height: size }}>
    {t === 2 ? <Check size={size * 0.62} strokeWidth={3} /> : <AlertTriangle size={size * 0.6} strokeWidth={2.4} />}</span>;
}
/** Hazır delik desenleri (son deliğin Ø / derinliğiyle): kare 4 · üçgen 3 (bir önde ortada, ikisi arkada köşelerde — üç pimli tablalar) ·
 *  eksende sıra 2 · tam eksen. Desen yalnız başlangıç: gerçek mesafeler satırlara yazılır. */
type LegPatternKind = 'square' | 'triangle' | 'line' | 'centre';
function legPattern(kind: LegPatternKind, seed: LegHole | undefined): LegHole[] {
  const small = kind === 'square' || kind === 'triangle';
  const d = seed?.d ?? (small ? 3 : 10), depth = seed?.depth ?? (small ? 10 : 12), mk = (x: number, z: number, i: number): LegHole => ({ id: newLegHoleId(i), x, z, d, depth });
  return kind === 'square' ? [mk(-16, 16, 0), mk(16, 16, 1), mk(-16, -16, 2), mk(16, -16, 3)]
    : kind === 'triangle' ? [mk(0, 16, 0), mk(-16, -16, 1), mk(16, -16, 2)]
    : kind === 'line' ? [mk(0, 16, 0), mk(0, -16, 1)] : [mk(0, 0, 0)];
}
const PAT = { fill: '#fbf7ef', stroke: '#9a8f80', strokeWidth: 1.1 } as const;
const PAT_DOTS: Record<LegPatternKind, number[][]> = {
  square: [[13, 8], [27, 8], [13, 22], [27, 22]], triangle: [[20, 22], [13, 8], [27, 8]], line: [[20, 8], [20, 22]], centre: [[20, 15]],
};
const picPattern = (kind: LegPatternKind) => (
  <svg viewBox="0 0 40 30" width={40} height={30} aria-hidden>
    <rect x={8} y={3} width={24} height={24} rx={3} {...PAT} />
    {PAT_DOTS[kind].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={kind === 'square' || kind === 'triangle' ? 2 : 3} fill="#ea580c" />)}
  </svg>
);
/** Aynalama resmi: dolaba üstten bakış, dört köşede tablalar — açıkken delikler köşeye göre döner, kapalıyken hepsi aynı yöne bakar. */
const picMirror = (on: boolean) => (
  <svg viewBox="0 0 56 40" width={56} height={40} aria-hidden>
    <rect x={4} y={4} width={48} height={32} {...PAT} /><path d="M4 36h48" stroke="#ea580c" strokeWidth={1.6} />
    {([[13, 12, 1, -1], [43, 12, -1, -1], [13, 28, 1, 1], [43, 28, -1, 1]] as const).map(([x, y, mx, mz], i) => {
      const sx = on ? mx : 1, sz = on ? mz : 1;
      return <g key={i}><circle cx={x} cy={y} r={4.2} fill="#d9d2c6" stroke="#78716c" strokeWidth={0.9} /><circle cx={x - 2.2 * sx} cy={y + 2.2 * sz} r={1.5} fill="#ea580c" /></g>;
    })}
  </svg>
);
/** PANELDEKİ DELİKLER: her satır bir delik — sağa · öne · Ø · derinlik (0 = panel boyunca); "+" sonuncunun 32 mm sağına ekler. */
function LegHoleRows({ holes, onChange, hint, onHint }: { holes: LegHole[]; onChange: (list: LegHole[]) => void; hint: string | null; onHint: (id: string | null) => void }) {
  const set = (i: number, p: Partial<LegHole>) => onChange(holes.map((h, k) => (k === i ? { ...h, ...p } : h)));
  const add = () => { const l = holes[holes.length - 1]; onChange([...holes, { ...(l ? { ...l, x: round1(l.x + 32) } : { x: 0, z: 0, d: 10, depth: 12 }), id: newLegHoleId(holes.length) }]); };
  const cols = 'grid grid-cols-[18px_repeat(4,minmax(0,1fr))_24px] gap-1 items-center';
  const num = numCell;
  return (
    <div className="flex flex-col gap-1" data-leg-holes>
      {holes.length > 0 && <div className={`${cols} px-0.5 text-[9.5px] font-semibold tracking-[0.06em] uppercase text-stone-500`}><span />
        <span className="truncate text-right pr-1" title="From the leg axis to the right (− = to the left)">Right</span><span className="truncate text-right pr-1" title="From the leg axis toward the front (− = toward the rear)">Front</span>
        <span className="text-right pr-1">Ø</span><span className="text-right pr-1" title="0 = through the panel">Depth</span><span /></div>}
      {holes.map((h, i) => (
        <div key={h.id} className={cols} data-leg-hole={i + 1} onMouseEnter={() => onHint(h.id)} onFocus={() => onHint(h.id)}>
          <LetterBadge letter={String(i + 1)} on={hint === h.id} />
          {num(h.x, v => set(i, { x: v }), -500, `Hole ${i + 1}: from the leg axis to the right — minus = to the left (mm)`)}
          {num(h.z, v => set(i, { z: v }), -500, `Hole ${i + 1}: from the leg axis toward the front — minus = toward the rear (mm)`)}
          {num(h.d, v => set(i, { d: v }), 0.5, 'Diameter (mm)')}
          {num(h.depth, v => set(i, { depth: v }), 0, 'Depth from the underside of the panel (mm) — 0 = through the panel')}
          <button type="button" title="Remove this hole" onClick={e => { stop(e); onChange(holes.filter((_, k) => k !== i)); }} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
        </div>
      ))}
      {holes.length < LEG_HOLE_MAX && <button type="button" data-leg-add onClick={e => { stop(e); add(); }} title="Add a hole in the panel"
        className="self-start h-[26px] pl-1.5 pr-2.5 rounded-[7px] flex items-center gap-1 text-[11.5px] font-semibold text-stone-700 bg-white ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0]"><Plus size={13} strokeWidth={2.2} />Add a hole</button>}
    </div>
  );
}
/** Resimli seçim düğmesi (iki-üç seçenek yan yana; seçili turuncu çerçeve). */
function LegPick({ on, label, title, art, onPick, data }: { on: boolean; label: string; title: string; art: React.ReactNode; onPick: () => void; data: string }) {
  return (
    <button type="button" data-leg-pick-opt={data} aria-pressed={on} title={title} onClick={e => { stop(e); onPick(); }}
      className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 rounded-[8px] px-1 pt-1 pb-1 transition-colors ${on ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0]'}`}>
      {art}<span className={`text-[10.5px] font-semibold leading-tight truncate max-w-full ${on ? 'text-[#9a3412]' : 'text-stone-700'}`}>{label}</span>
    </button>
  );
}
const picPlate = (p: LegPlate) => (
  <svg viewBox="0 0 40 30" width={40} height={30} aria-hidden>
    {p === 'square' ? <rect x={8} y={3} width={24} height={24} rx={3} fill="#d9d2c6" stroke="#78716c" strokeWidth={1.1} /> : <circle cx={20} cy={15} r={12} fill="#d9d2c6" stroke="#78716c" strokeWidth={1.1} />}
    <circle cx={20} cy={15} r={5} fill="#fbf7ef" stroke="#78716c" strokeWidth={1} />
  </svg>
);
const LegKindCards = ({ value, onPick }: { value: LegKind | null; onPick: (k: LegKind) => void }) =>
  <KindGrid tag="leg" kinds={LEG_KINDS} value={value} onPick={onPick} label={LEG_KIND_LABEL} sub={LEG_KIND_SUB} art={k => <LegArt kind={k} />}
    note={k => (k === 'rep' ? 'ready picture · holes on the panel' : 'load a DWG · holes on the panel')} />;
/** ADIMIN AYARLARI (düzenleyicinin kılavuz sütunu). `slots` = kendi modelinin dosya yuvaları (dosya seçimi düzenleyicide). */
function LegStepBody({ step, draft, setDraft, hint, onHint, slots }: { step: LegStep; draft: LegModel; setDraft: (l: LegModel) => void; hint: string | null; onHint: (id: string | null) => void; slots: React.ReactNode }) {
  const [more, setMore] = useState(false), [sizes, setSizes] = useState(false);
  const set = (p: Partial<LegModel>) => setDraft({ ...draft, ...p }), rep = legKindOf(draft) === 'rep', r = draft.rep ?? LEG_REP_DEFAULT;
  const setRep = (p: Partial<LegRep>) => set({ rep: { ...r, ...p } }), cell = { hint, onHint };
  // Ayar aralığı: Min ≤ Max; anma boyu (Comes at) her zaman aralığın içinde.
  const hMin = draft.hMin ?? 100, hMax = Math.max(hMin, draft.hMax ?? 150), hNow = Math.min(hMax, Math.max(hMin, draft.h ?? 100));
  const setRange = (lo: number, hi: number) => { const a = round1(lo), b = round1(Math.max(lo, hi)); set({ hMin: a, hMax: b, h: round1(Math.min(b, Math.max(a, draft.h ?? 100))) }); };
  const text = textCell;
  if (step === 'type') return (
    <div className="flex flex-col gap-1.5">
      <LegKindCards value={legKindOf(draft)} onPick={k => setDraft(legWithKind(draft, k))} />
      <DefaultMoreRow tag="leg" on={!!draft.isDefault} onToggle={() => set({ isDefault: !draft.isDefault })} title="Comes by itself with legs — a body on legs or a plinth leg set gets this leg unless another one is chosen" trust={<LegTrustMark leg={draft} size={22} />} more={more} onMore={() => setMore(v => !v)} />
      {more && <>
        <div className="grid grid-cols-2 gap-1">{text('Brand', draft.brand, v => set({ brand: v }))}{text('Code', draft.code, v => set({ code: v }))}</div>
        {draft.note && <div className="flex items-start gap-1.5 rounded-[8px] bg-[#f6f3ee] ring-1 ring-[#ece6dc] px-2 py-1.5 text-[10.5px] leading-[1.35] text-stone-600" data-leg-note>
          <BookOpen size={12} strokeWidth={2} className="shrink-0 mt-[1px] text-stone-400" /><span>{draft.note}</span></div>}
      </>}
    </div>
  );
  if (step === 'leg') return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-3 gap-1" data-leg-heights>
        <LetterCell letter="↓" label="Min" k="hMin" value={hMin} min={10} {...cell} onCommit={v => setRange(v, Math.max(v, hMax))} title="Lowest height the leg can be set to — a cabinet drawn with this leg cannot go lower" />
        <LetterCell letter="↑" label="Max" k="hMax" value={hMax} min={10} {...cell} onCommit={v => setRange(Math.min(v, hMin), v)} title="Highest height the leg can be set to — a cabinet drawn with this leg cannot go higher" />
        <LetterCell letter="H" label="Comes at" k="h" value={hNow} min={hMin} {...cell} onCommit={v => set({ h: round1(Math.min(hMax, Math.max(hMin, v))) })} title={`Height the leg comes with, inside ${round1(hMin)}–${round1(hMax)} mm — floor to the underside of the panel`} />
      </div>
      <div className="px-0.5 text-[10.5px] leading-snug text-stone-500" data-leg-range-hint>Range {round1(hMin)}–{round1(hMax)} mm — when this leg is chosen, the leg height of a cabinet stays inside it.</div>
      {rep ? <>
        <div className="flex gap-1" data-leg-plate>
          <LegPick data="square" on={r.plate === 'square'} label="Square top" title="Square or rectangular top plate against the panel" art={picPlate('square')} onPick={() => setRep({ plate: 'square' })} />
          <LegPick data="round" on={r.plate === 'round'} label="Round top" title="Round top plate against the panel" art={picPlate('round')} onPick={() => setRep({ plate: 'round', plateD: r.plateW })} />
        </div>
        <div className="grid grid-cols-2 gap-1">
          <LetterCell letter="W" label={r.plate === 'round' ? 'Top Ø' : 'Top width'} k="plateW" value={r.plateW} min={10} {...cell} onCommit={v => setRep({ plateW: round1(v), ...(r.plate === 'round' ? { plateD: round1(v) } : {}) })} title="Top plate, left to right" />
          {r.plate === 'square' && <LetterCell letter="D" label="Top depth" k="plateD" value={r.plateD} min={10} {...cell} onCommit={v => setRep({ plateD: round1(v) })} title="Top plate, front to rear" />}
        </div>
        <button type="button" data-leg-sizes aria-expanded={sizes} onClick={e => { stop(e); setSizes(v => !v); }} className="self-start h-[26px] px-2 rounded-[8px] flex items-center gap-1 text-[11.5px] font-medium text-stone-500 hover:bg-[#ece7e0]">Tube, socket and foot<ChevronRight size={12} strokeWidth={2.2} className={sizes ? 'rotate-90' : ''} /></button>
        {sizes && <div className="grid grid-cols-2 gap-1">
          <LetterCell letter="T" label="Top thick" k="plateT" value={r.plateT} min={1} {...cell} onCommit={v => setRep({ plateT: round1(v) })} title="Thickness of the top plate" />
          <LetterCell letter="B" label="Tube Ø" k="tubeD" value={r.tubeD} min={6} {...cell} onCommit={v => setRep({ tubeD: round1(v) })} />
          <LetterCell letter="S" label="Socket Ø" k="collarD" value={r.collarD} min={8} {...cell} onCommit={v => setRep({ collarD: round1(v) })} title="The socket under the top plate that the tube enters" />
          <LetterCell letter="s" label="Socket H" k="collarH" value={r.collarH} min={0} {...cell} onCommit={v => setRep({ collarH: round1(v) })} />
          <LetterCell letter="F" label="Foot Ø" k="footD" value={r.footD} min={10} {...cell} onCommit={v => setRep({ footD: round1(v) })} title="The foot standing on the floor" />
          <LetterCell letter="f" label="Foot H" k="footH" value={r.footH} min={2} {...cell} onCommit={v => setRep({ footH: round1(v) })} />
        </div>}
      </> : slots}
    </div>
  );
  const holes = draft.panelHoles ?? [], last = holes[holes.length - 1];
  return (
    <div className="flex flex-col gap-1.5" data-leg-holes-step>
      <div className="flex gap-1" data-leg-patterns>
        <LegPick data="square" on={holes.length === 4} label="4 · square" title="Replace the holes with four on a square around the leg axis — then type the real distances" art={picPattern('square')} onPick={() => set({ panelHoles: legPattern('square', last) })} />
        <LegPick data="triangle" on={holes.length === 3} label="3 · triangle" title="Replace the holes with three — one at the front on the axis, two at the rear corners (three-pin top plates) — then type the real distances" art={picPattern('triangle')} onPick={() => set({ panelHoles: legPattern('triangle', last) })} />
        <LegPick data="line" on={holes.length === 2} label="2 · row" title="Replace the holes with two in a row through the leg axis" art={picPattern('line')} onPick={() => set({ panelHoles: legPattern('line', last) })} />
        <LegPick data="centre" on={holes.length === 1} label="1 · axis" title="Replace the holes with one on the leg axis (centre dowel or fixing screw)" art={picPattern('centre')} onPick={() => set({ panelHoles: legPattern('centre', last) })} />
      </div>
      <LegHoleRows holes={holes} onChange={l => set({ panelHoles: l.slice(0, LEG_HOLE_MAX) })} hint={hint} onHint={onHint} />
      <div className="flex gap-1 pt-0.5" data-leg-mirror={draft.mirror !== false ? 'on' : 'off'}>
        <LegPick data="mirror-on" on={draft.mirror !== false} label="Turn by corner" title="The holes are entered for the front-left leg; the right legs are mirrored left-right and the rear legs front-rear — for top plates that face the corner" art={picMirror(true)} onPick={() => set({ mirror: true })} />
        <LegPick data="mirror-off" on={draft.mirror === false} label="Same on every leg" title="Every leg gets the holes exactly as entered" art={picMirror(false)} onPick={() => set({ mirror: false })} />
      </div>
    </div>
  );
}
/** Sahnede çizilen ayak boyu: temsili ayakta anma boyu; kendi modelinde uzuyorsa anma boyu, uzamıyorsa modelin kendi boyu. */
const legStageH = (l: LegModel, model: LegAssemblyPart[] | null): number => (model ? legContactHeight(model) : Math.max(24, l.h ?? 100));
function legStageView(l: LegModel, step: LegStep, h: number): StageView {
  const { T, S, F } = LGS, r = l.rep ?? LEG_REP_DEFAULT, half = Math.max(r.footD, r.plateW, r.plateD) / 2;
  if (step === 'holes') {
    const ext = Math.max(84, half + 36, ...(l.panelHoles ?? []).map(x => Math.max(Math.abs(x.x), Math.abs(x.z)) + 46));
    return { dir: [0, 1, 0], min: [-ext, T, -ext], max: [ext, T, ext], ortho: true };
  }
  if (step === 'leg') return { dir: [0, 0, 1], min: [-Math.max(S + 8, half + 30), -h - 10, 0], max: [Math.max(96, half + 66), T + 14, 0], ortho: true };
  return { dir: [0.72, 0.1, 1], min: [-S - 6, -h - 4, -80], max: [130, T + 8, F + 6], ortho: false };
}
function LegStageScene({ leg: l, step, hint, onHint, onPatch, model, layers }: {
  leg: LegModel; step: LegStep; hint: string | null; onHint: (id: string | null) => void; onPatch: (p: Partial<LegModel>) => void; model: LegAssemblyPart[] | null; layers: AccessoryLayer[];
}) {
  const { T, S, F, W, R } = LGS, rep = legKindOf(l) === 'rep', r = l.rep ?? LEG_REP_DEFAULT, h = legStageH(l, rep ? null : model), holes = l.panelHoles ?? [], act = step === 'holes';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const parts = useMemo(() => (rep ? legRepParts(l.rep, h, holes) : null), [rep, JSON.stringify(l.rep), h, JSON.stringify(holes)]);
  const sel = act ? holes.find(x => x.id === hint) ?? holes[0] : undefined;
  const setHole = (id: string, p: Partial<LegHole>) => onPatch({ panelHoles: holes.map(x => (x.id === id ? { ...x, ...p } : x)) });
  const REF = '#ea580c', yT = T + 0.5, vw = legStageView(l, step, h), ext = vw.max[0];
  const floor: Vec3[] = [[-S, -h, -90], [140, -h, -90], [140, -h, F + 30], [-S, -h, F + 30], [-S, -h, -90]];
  const xF = Math.max(r.footD, r.plateW) / 2;
  return (
    <>
      <hemisphereLight args={['#ffffff', '#f1e9dc', 2.3]} />
      <directionalLight position={[500, 600, 700]} intensity={0.6} /><directionalLight position={[-300, 200, -500]} intensity={0.35} />
      {/* ALT PANEL (dolabın ön-sol köşesi): delik adımında saydam — altındaki tabla görünür */}
      <StageSlab min={[-S, 0, -R]} max={[W, T, F]} color={RS.cab} line={RS.cabLine} opacity={act ? 0.28 : 1} />
      {!act && <Line points={floor} color="#cfc7bb" lineWidth={1} raycast={noRay} />}
      {/* AYAK: temsili (tona göre) ya da kendi modeli (katman renginde) — tepesi panelin alt yüzünde */}
      <group position={[0, -h, 0]}>
        {parts?.map(p => <mesh key={p.tone} geometry={p.geo} raycast={noRay}><MetalMat kind={LEG_MAT[p.tone].kind} color={LEG_MAT[p.tone].color} side={THREE.DoubleSide} /></mesh>)}
        {!rep && model?.map((p, i) => (
          <mesh key={`${p.modelId}-${i}`} geometry={p.geo} position={[p.x, p.y, p.z]} scale={[p.scaleX, p.scaleY, p.scaleZ]} raycast={noRay}>
            <meshStandardMaterial color={layers.find(x => x.id === p.layerId)?.color ?? '#55585d'} roughness={0.6} metalness={0.05} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </group>
      {/* DELİKLER: panelin üstünden görünen yerleri; delik adımında numaralı ve tıklanır */}
      {holes.map((x, i) => {
        const on = act && sel?.id === x.id;
        return (
          <group key={x.id}>
            <mesh position={[x.x, act ? yT : -0.4, x.z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={act ? 30 : 2} onPointerDown={act ? e => { e.stopPropagation(); onHint(x.id); } : undefined} raycast={act ? undefined : noRay}>
              <circleGeometry args={[Math.max(act ? 3 : 1.5, x.d / 2), 32]} />
              <meshBasicMaterial color={on ? REF : '#292524'} side={THREE.DoubleSide} transparent opacity={act ? 1 : 0.5} depthTest={!act} depthWrite={false} />
            </mesh>
            {act && <Html position={[x.x, yT, x.z]} center zIndexRange={[20, 30]} style={{ pointerEvents: 'none' }}>
              <span style={{ display: 'inline-flex', transform: `translate(${Math.max(11, x.d)}px, -${Math.max(11, x.d)}px)` }}><LetterBadge letter={String(i + 1)} on={on} /></span></Html>}
          </group>
        );
      })}
      {step === 'leg' && <>
        <SceneDim tag="leg-h" letter="H" label="Leg height · floor to panel" value={h} a={[xF + 4, -h, 0]} b={[xF + 4, 0, 0]} off={[34, 0, 0]} on={hint === 'h' || !hint} min={10} max={1000}
          onHover={o => onHint(o ? 'h' : null)} onCommit={rep || (model && legModelHasStem(l)) ? v => onPatch({ h: round1(v) }) : undefined} />
        {rep && <SceneDim tag="leg-w" letter="W" label={r.plate === 'round' ? 'Top plate Ø' : 'Top plate width'} value={r.plateW} a={[-r.plateW / 2, T, 0]} b={[r.plateW / 2, T, 0]} off={[0, 16, 0]} on={hint === 'plateW'} min={10} max={400}
          onHover={o => onHint(o ? 'plateW' : null)} onCommit={v => onPatch({ rep: { ...r, plateW: round1(v), ...(r.plate === 'round' ? { plateD: round1(v) } : {}) } })} />}
        <StageTag at={[vw.max[0] * 0.62, T / 2, 1]} text="bottom panel" color="#8a7a5c" /><StageTag at={[vw.min[0] * 0.55, -h + 7, 1]} text="floor" />
      </>}
      {act && <>
        {/* BAŞVURU: ayak ekseni (ince artı) + panelin ön ve sol kenarı (turuncu) */}
        <Line points={[[-ext, yT, 0], [ext, yT, 0]]} color="#8f877c" lineWidth={1} dashed dashSize={4} gapSize={3} raycast={noRay} />
        <Line points={[[0, yT, -ext], [0, yT, ext]]} color="#8f877c" lineWidth={1} dashed dashSize={4} gapSize={3} raycast={noRay} />
        <Line points={[[-S, yT, F], [W, yT, F]]} color={REF} lineWidth={3.2} raycast={noRay} /><Line points={[[-S, yT, -R], [-S, yT, F]]} color={REF} lineWidth={3.2} raycast={noRay} />
        <StageTag at={[ext * 0.45, yT, F + 9]} text="front edge" color={REF} /><StageTag at={[-S - 2, yT, -ext * 0.62]} text="left side" color={REF} /><StageTag at={[ext * 0.72, yT, -7]} text="leg axis" />
        {sel && <>
          <SceneDim tag="leg-x" letter="X" label="Right of the leg axis (− = left)" value={sel.x} a={[0, yT, sel.z]} b={[sel.x, yT, sel.z]} off={[0, 0, 30]} on min={-500} max={500} onCommit={v => setHole(sel.id, { x: round1(v) })} />
          <SceneDim tag="leg-z" letter="Z" label="Toward the front (− = rear)" value={sel.z} a={[sel.x, yT, 0]} b={[sel.x, yT, sel.z]} off={[sel.x >= 0 ? 30 : -30, 0, 0]} on min={-500} max={500} onCommit={v => setHole(sel.id, { z: round1(v) })} />
        </>}
      </>}
    </>
  );
}
function LegStage({ leg, step, hint, onHint, onPatch, model, layers }: {
  leg: LegModel; step: LegStep; hint: string | null; onHint: (id: string | null) => void; onPatch: (p: Partial<LegModel>) => void; model: LegAssemblyPart[] | null; layers: AccessoryLayer[];
}) {
  const rep = legKindOf(leg) === 'rep', h = legStageH(leg, rep ? null : model), empty = !rep && !model;
  return (
    <StageFrame tag="leg" step={step} cam={[600, 100, 900]} view={legStageView(leg, step, h)} viewKey={`${step}|${legKindOf(leg)}|${Math.round(h)}|${(leg.panelHoles ?? []).length}|${empty}`} R={700} hintText={LEG_STEP_HINT[step]}
      badge={step === 'holes' && <span className="h-[24px] px-2.5 rounded-full bg-[#fff4ec]/95 ring-1 ring-[#f3c9a8] text-[#9a3412] text-[11px] font-semibold flex items-center truncate">front ↓</span>}
      overlay={empty && <div className="absolute inset-x-0 bottom-10 flex justify-center pointer-events-none" style={{ fontFamily: UI_FONT }}>
        <span className="px-3 h-[26px] rounded-full bg-white/95 ring-1 ring-[#ddd6cc] text-[11.5px] font-medium text-stone-500 flex items-center">Load your model in step 2</span></div>}>
      <LegStageScene leg={leg} step={step} hint={hint} onHint={onHint} onPatch={onPatch} model={model} layers={layers} />
    </StageFrame>
  );
}
/** AYAK DÜZENLEYİCİSİ: solda sahne, sağda üç adım (aynı anda biri açık; "Next" sıradakine geçer). Kendi modelinde dosyalar 2. adımda yüklenir
 *  (DWG / DXF tarayıcıda STL'ye çevrilir); delikler her iki tipte de 3. adımda PANELİN üstünde girilir. */
function LegEditor({ draft, setDraft, onSave, onCancel, layers }: { draft: LegModel; setDraft: (l: LegModel) => void; onSave: () => void; onCancel: () => void; layers: AccessoryLayer[] }) {
  const [step, setStep] = useState<LegStep>('type'), [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [info, setInfo] = useState<string | null>(null), [openSlot, setOpenSlot] = useState<LegPartRole | null>(null);
  const fileRef = useRef<HTMLInputElement>(null), slotRef = useRef<LegPartRole>('stem');
  const draftRef = useRef(draft); draftRef.current = draft;
  const patch = (p: Partial<LegModel>) => setDraft({ ...draftRef.current, ...p });
  const { wide, height, root } = useWideStage();
  useEffect(() => { setHint(null); }, [step]);
  const rep = legKindOf(draft) === 'rep', model = useDraftAssembly(rep ? null : draft, draft.h ?? 100), stretchy = legModelHasStem(draft), natural = legModelDims(draft)?.height ?? 0;
  const pick = (role: LegPartRole) => { slotRef.current = role; setError(null); setInfo(null); fileRef.current?.click(); };
  const onFile = async (files: FileList | null) => {
    const f = files?.[0]; if (!f) return;
    setBusy(true); setError(null); setInfo(null);
    try {
      const m = await importAccessoryFile(f);
      setInfo(m.note ?? null);
      const role = slotRef.current, cur = draftRef.current, prev = cur.parts.find(p => p.role === role);   // model değişirse yuvanın ölçü / taşıma / katman ayarı korunur
      const next: LegModel = { ...cur, parts: [...cur.parts.filter(p => p.role !== role), { ...(prev ?? {}), modelId: m.id, role }] };
      // İLK DOSYA: ayak yüksekliği modelin kendi boyunu alır (çizim neyse sahnede o görünür); aralık bu boyu içine alacak kadar açılır
      const own = cur.parts.length ? 0 : round1(legModelDims(next)?.height ?? 0);
      setDraft(own > 0 ? { ...next, h: own, hMin: Math.min(next.hMin ?? own, own), hMax: Math.max(next.hMax ?? own, own) } : next);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const slots = (
    <div className="flex flex-col gap-1" data-leg-slots>
      <div className="text-[10.5px] leading-snug text-stone-500 px-0.5">Load the leg as one file (Middle) or in parts: the top against the panel, the middle that stretches with the height, the foot. DWG, DXF, STL, STEP, OBJ…</div>
      {SLOTS.map(s => <SlotRow key={s.role} role={s.role} draft={draft} setDraft={setDraft} onPick={pick} busy={busy} layers={layers} open={openSlot === s.role} onToggle={() => setOpenSlot(o => (o === s.role ? null : s.role))} />)}
      {draft.parts.length > 0 && <div className="text-[10.5px] text-stone-500 px-0.5 tabular-nums">{stretchy ? 'Stretches with the height' : `Fixed height${natural ? ` · ${fmt1(natural)} mm` : ''}`}</div>}
      <input ref={fileRef} type="file" accept={ACCESSORY_ACCEPT} className="hidden" onChange={e => { void onFile(e.target.files); e.target.value = ''; }} />
      {(busy || error || info) && <div data-leg-import className={`px-0.5 text-[10.5px] ${busy ? 'text-stone-400' : error ? 'text-red-600' : 'text-stone-500'}`}>{busy ? 'Importing…' : error ?? info}</div>}
    </div>
  );
  const nH = (n: number) => (n ? `${n} hole${n === 1 ? '' : 's'} in the panel` : 'no holes');
  const steps: Array<[LegStep, string, string]> = [
    ['type', 'Type', LEG_KIND_LABEL[legKindOf(draft)]],
    ['leg', rep ? 'Leg' : 'Model', rep ? `H ${fmt1(draft.h ?? 100)} · ${(draft.rep ?? LEG_REP_DEFAULT).plate} top` : draft.parts.length ? `${draft.parts.length} part${draft.parts.length === 1 ? '' : 's'}` : 'no model yet'],
    ['holes', 'Holes', nH((draft.panelHoles ?? []).length)],
  ];
  const canSave = !busy && (rep || draft.parts.length > 0);
  const stage = <LegStage leg={draft} step={step} hint={hint} onHint={setHint} onPatch={patch} model={model} layers={layers} />;
  const guide = (
    <div className="flex flex-col gap-1.5">
      {steps.map(([id, title, sub], i) => (
        <StepBox key={id} n={i + 1} title={title} sub={step === id ? undefined : sub} open={step === id} onToggle={() => setStep(id)} tag={id} unit={id !== 'type'}>
          <div className="flex flex-col gap-1.5">
            <LegStepBody step={id} draft={draft} setDraft={setDraft} hint={hint} onHint={setHint} slots={slots} />
            {i < steps.length - 1 ? <button type="button" data-leg-next onClick={e => { stop(e); setStep(steps[i + 1][0]); }}
              className="self-end h-[26px] pl-2.5 pr-1.5 rounded-[7px] flex items-center gap-0.5 text-[11.5px] font-semibold bg-[#6b6258] text-white hover:bg-[#5c544b]">Next<ChevronRight size={13} strokeWidth={2.4} /></button>
              : <button type="button" data-leg-finish disabled={!canSave} onClick={e => { stop(e); if (canSave) onSave(); }} title={canSave ? 'Save the leg to the library and close' : 'Load a model in step 2 first'}
                className={`self-end h-[26px] pl-2 pr-2.5 rounded-[7px] flex items-center gap-1 text-[11.5px] font-semibold text-white ${canSave ? 'bg-[#ea580c] hover:bg-[#c2410c]' : 'bg-stone-300 cursor-default'}`}><Check size={13} strokeWidth={2.6} />Save</button>}
          </div>
        </StepBox>
      ))}
    </div>
  );
  return stageShell({ wide, height, root }, 'leg', stage, guide,
    <EditorBar kind="Leg" name={draft.name} placeholder={LEG_KIND_LABEL[legKindOf(draft)]} onName={v => patch({ name: v })} draft={draft} nameData="leg-name" stock={{ kind: 'leg', id: draft.id }} onSave={onSave} onDiscard={onCancel} canSave={canSave}
          saveTitle={canSave ? 'Save the leg to the library and close' : 'Load a model in step 2 first'} />);
}
/** AYAK LİSTESİ + yeni ayak (tip seçimi) · düzenleyici. Taslak dışarıda tutulur (açık taslağın modelleri budamada korunur). */
function LegsPanel({ draft, setDraft, keepModels }: { draft: LegModel | null; setDraft: (l: LegModel | null) => void; /** açık bağlayıcı taslağının modelleri (silinmez) */ keepModels: string[] }) {
  const { legModels, plinthSets, accessoryLayers } = useStoreFields('legModels', 'plinthSets', 'accessoryLayers');
  const [picking, setPicking] = useState(false), [brand, setBrand] = useState<string>('all');
  const close = async () => { setDraft(null); setPicking(false); await pruneUnusedAccessoryModels(keepModels); };
  const save = async () => {
    if (!draft) return;
    await saveLeg({ ...draft, name: draft.name.trim() || LEG_KIND_LABEL[legKindOf(draft)] });
    await close();
    syncPlinthSetsUsingPreset(null);   // model / Ø / delikler değişmiş olabilir: ayağı okuyan gövdeler yeniden çözülür
  };
  const brands = useMemo(() => { const has = new Set(legModels.map(l => l.brand ?? '')); return [...LEG_BRANDS.filter(b => has.has(b)), ...[...has].filter(b => b && !LEG_BRANDS.includes(b)).sort()]; }, [legModels]);
  if (draft) return <LegEditor draft={draft} setDraft={setDraft} layers={accessoryLayers} onSave={() => void save()} onCancel={() => void close()} />;
  const ownN = legModels.filter(l => !l.brand).length, shown = brand === 'all' ? legModels : brand === 'own' ? legModels.filter(l => !l.brand) : legModels.filter(l => l.brand === brand);
  const showKinds = picking || !legModels.length, def = defaultLeg({ legModels })?.id;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-legs>
      {picking && <NavLevel tab="accessories" depth={1} label="New leg — choose its type" onBack={() => setPicking(false)} />}
      <QbSection title="Legs" sub={legModels.length ? String(legModels.length) : undefined}
        trailing={legModels.length ? <CardAction compact icon={picking ? ArrowLeft : Plus} label={picking ? 'Back' : 'New'} title={picking ? 'Back to the list' : 'New leg'} onClick={() => setPicking(x => !x)} /> : null}>
        {showKinds ? <LegKindCards value={null} onPick={k => setDraft(newLeg(k))} /> : (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1 pb-0.5" data-leg-brands>
              {([['all', `All ${legModels.length}`], ...(ownN ? [['own', `Own ${ownN}`]] : []), ...brands.map(b => [b, b])] as Array<[string, string]>).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={brand === k} data-leg-brand-chip={k} onClick={e => { stop(e); setBrand(k); }}
                  className={`h-[24px] px-2 rounded-full text-[11px] font-semibold transition-colors ${brand === k ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50]' : 'bg-white text-stone-600 ring-1 ring-[#e0d9cf] hover:ring-[#c4bcb0]'}`}>{label}</button>
              ))}
            </div>
            {LEG_KINDS.map(kind => {
              const rows = shown.filter(l => legKindOf(l) === kind); if (!rows.length) return null;
              return (
                <React.Fragment key={kind}>
                  <div className="pt-1 px-0.5 flex items-baseline gap-1.5"><span className="text-[10px] font-semibold tracking-[0.08em] uppercase text-stone-500">{LEG_KIND_LABEL[kind]}</span>
                    <span className="text-[10px] text-stone-400">{kind === 'rep' ? 'ready picture · holes on the panel' : 'your DWG / STL · holes on the panel'}</span></div>
                  {rows.map(l => {
                    const used = legUseCount(l.id, plinthSets), edit = () => setDraft(JSON.parse(JSON.stringify(l)) as LegModel), isDef = def === l.id;
                    return (
                      <LibRow key={l.id} id={l.id} data={{ 'data-leg-row': l.id }} art={<LegArt leg={l} />} name={l.name} mark={<LegTrustMark leg={l} />}
                        sub={<>{l.code ? `${l.code} · ` : ''}{legSummary(l)}{used > 0 ? ` · in ${used} set${used === 1 ? '' : 's'}` : ''}</>}
                        inUse={isDef} onUse={() => void setDefaultLeg(l.id).then(() => syncPlinthSetsUsingPreset(null))} useTitle="Make it the leg that comes by itself with legs"
                        onEdit={edit} editTitle="Edit this leg" onCopy={() => void duplicateLeg(l.id)}
                        onDelete={() => void deleteLegModel(l.id).then(() => pruneUnusedAccessoryModels(keepModels)).then(() => syncPlinthSetsUsingPreset(null))} />
                    );
                  })}
                </React.Fragment>
              );
            })}
          </div>
        )}
      </QbSection>
    </div>
  );
}

/* ───────── AYAK DİZİLİMİ (Accessories › Leg layout) ─────────
   Ayaktan BAĞIMSIZ kayıt: kaç ayak + ayak ekseninin yandan / önden / arkadan mesafesi. Plan örnek iz (600 × 560) üstünde; yerleşince gövdenin
   gerçek izine göre çözülür (L / pahlı gövdede her köşeye). Ayak sayısı RESİMLİ kartla seçilir ("4 legs" — "Corners" köşe dolabı sanılıyordu). */
/** Üstten bakış, ön altta (turuncu çizgi): 4 köşe + 5. ayak ortada ya da önde ortada · 6 = ön ve arka orta. */
const picLegCount = (n: 4 | 5 | 6, fifth: LegFifth = 'centre') => (
  <svg viewBox="0 0 56 40" width={56} height={40} aria-hidden>
    <rect x={4} y={4} width={48} height={32} {...PAT} /><path d="M4 36h48" stroke="#ea580c" strokeWidth={1.6} />
    {[[11, 11], [45, 11], [11, 29], [45, 29], ...(n === 5 ? [fifth === 'front' ? [28, 29] : [28, 20]] : n === 6 ? [[28, 11], [28, 29]] : [])].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={3.4} fill={i > 3 ? '#ea580c' : '#d9d2c6'} stroke={i > 3 ? '#c2410c' : '#78716c'} strokeWidth={0.9} />)}
  </svg>
);
function LegLayoutEditor({ draft, setDraft, onSave, onCancel }: { draft: LegPreset; setDraft: (p: LegPreset) => void; onSave: () => void; onCancel: () => void }) {
  const { legModels, accessoryModels } = useStoreFields('legModels', 'accessoryModels');
  const [hint, setHint] = useState<string | null>(null);
  const L = presetLayout(draft), diameter = legDiameter(defaultLeg({ legModels }), { accessoryModels });
  const setLayout = (p: Partial<{ count: number; side: number; front: number; rear: number; fifth: LegFifth }>) => {
    const n = { ...L, ...p, count: ((p.count ?? L.count) as 4 | 5 | 6) };
    setDraft({ ...draft, ...n, rules: standardLegRules(n.count, n.side, n.front, n.rear, n.fifth) });
  };
  const points = useMemo(() => rectLegPoints({ ...L, diameter }, SAMPLE_W, SAMPLE_D), [L.count, L.fifth, L.side, L.front, L.rear, diameter]);   // eslint-disable-line react-hooks/exhaustive-deps
  const five = L.count === 5;
  const { num } = hintCells(hint, setHint);
  return (
    <div className="flex flex-col gap-1.5" onClick={stop} onMouseLeave={() => setHint(null)} data-leg-layout-editor>
      <EditorBar kind="Leg layout" name={draft.name} placeholder="Leg layout" onName={v => setDraft({ ...draft, name: v })} draft={draft} nameData="leg-layout-name" onSave={onSave} onDiscard={onCancel} saveTitle="Save the leg layout to the library and close" />
      <div className="flex gap-1" data-leg-counts>
        <LegPick data="4" on={L.count === 4} label="4 legs" title="One leg at every corner of the body" art={picLegCount(4)} onPick={() => setLayout({ count: 4 })} />
        <LegPick data="5" on={five && L.fifth !== 'front'} label="5 · centre" title="Every corner + one in the centre of the body" art={picLegCount(5)} onPick={() => setLayout({ count: 5, fifth: 'centre' })} />
        <LegPick data="5f" on={five && L.fifth === 'front'} label="5 · front" title="Every corner + one in the middle of the front, at the front distance (under a heavy front or a long kick)" art={picLegCount(5, 'front')} onPick={() => setLayout({ count: 5, fifth: 'front' })} />
        <LegPick data="6" on={L.count === 6} label="6 legs" title="Every corner + one in the middle of the front and of the rear (wide cabinets)" art={picLegCount(6)} onPick={() => setLayout({ count: 6 })} />
      </div>
      <LegLayoutDiagram points={points} footprint={[{ x: 0, y: 0 }, { x: SAMPLE_W, y: 0 }, { x: SAMPLE_W, y: SAMPLE_D }, { x: 0, y: SAMPLE_D }]} facing="z+" diameter={diameter} active={hint} className="w-full" />
      <div className="grid grid-cols-3 gap-x-1" style={QB_CELL_ROW}>
        {num('Side', 'ls', L.side, v => setLayout({ side: v }))}
        {num('Front', 'lf', L.front, v => setLayout({ front: v }))}
        {num('Rear', 'lr', L.rear, v => setLayout({ rear: v }))}
      </div>
      <div className="text-[10.5px] leading-snug text-stone-500 px-0.5">Measured from the edges of the body to the leg axis. The leg itself (model and holes) is chosen separately — Accessories › Legs.</div>
    </div>
  );
}
function LegLayoutsPanel() {
  const { legPresets } = useStoreFields('legPresets');
  const [draft, setDraft] = useState<LegPreset | null>(null);
  const save = async () => {
    if (!draft) return;
    await saveLegPreset({ ...draft, name: draft.name.trim() || 'Leg layout' });
    setDraft(null);
    syncPlinthSetsUsingPreset(draft.id);   // dizilimi okuyan setler: engel / damga kutuları ve delikler yenilenir
  };
  const def = defaultLegPreset({ legPresets })?.id;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-leg-layouts data-editor-scope={draft ? '' : undefined}>
      <QbSection title="Leg layouts" sub={legPresets.length ? String(legPresets.length) : undefined}
        trailing={!draft && <CardAction compact icon={Plus} label="New" title="New leg layout" onClick={() => setDraft(newLegPreset(`Leg layout ${legPresets.length + 1}`))} />}>
        {draft ? <LegLayoutEditor draft={draft} setDraft={setDraft} onSave={() => void save()} onCancel={() => setDraft(null)} />
          : !legPresets.length ? <Empty /> : (
            <div className="flex flex-col gap-1">
              {legPresets.map(p => {
                const L = presetLayout(p), isDef = def === p.id, edit = () => setDraft({ ...p });
                return (
                  <LibRow key={p.id} id={p.id} data={{ 'data-leg-layout-row': p.id }} art={picLegCount(L.count, L.fifth)} name={p.name}
                    sub={<>{legCountText(L)} · side {fmt1(L.side)} · front {fmt1(L.front)} · rear {fmt1(L.rear)}</>}
                    inUse={isDef} onUse={() => void setDefaultLegPreset(p.id).then(() => syncPlinthSetsUsingPreset(null))} useTitle="Make it the leg layout that comes by itself"
                    onEdit={edit} editTitle="Edit this leg layout" onCopy={() => void duplicateLegPreset(p.id)} onDelete={() => void deleteLegPreset(p.id).then(() => syncPlinthSetsUsingPreset(null))} />
                );
              })}
            </div>
          )}
      </QbSection>
    </div>
  );
}
/** RAY LİSTESİ + yeni ray (tip seçimi) · düzenleyici. */
function DrawerRailsPanel({ draft, setDraft }: { draft: DrawerRail | null; setDraft: (r: DrawerRail | null) => void }) {
  const { drawerRails, accessoryLayers, drawerUnits } = useStoreFields('drawerRails', 'accessoryLayers', 'drawerUnits');
  const [picking, setPicking] = useState(false);
  // MARKA SÜZGECİ (ayak / menteşe listeleriyle aynı): 100 küsur ray tek listede göz korkutuyordu. Liste, kendiliğinden gelen (yıldızlı) rayın
  // markasıyla açılır — yoksa hepsi; kullanılan ray her süzgeçte en üstte durur.
  const brandOfRail = (r: DrawerRail) => railBrandOf(r.name).brand ?? '';
  const [brand, setBrand] = useState<string>(() => { const d = useAppStore.getState().drawerRails.find(r => r.isDefault); return d ? brandOfRail(d) || 'own' : 'all'; });
  const railBrands = [...new Set(drawerRails.map(brandOfRail).filter(Boolean))];
  const ownRails = drawerRails.filter(r => !brandOfRail(r)).length;
  const shownRails = [...drawerRails.filter(r => r.isDefault), ...drawerRails.filter(r => !r.isDefault && (brand === 'all' || (brand === 'own' ? !brandOfRail(r) : brandOfRail(r) === brand)))];
  const save = async () => {
    if (!draft || !draft.sizes.length) return;
    await saveDrawerRail({ ...draft, name: draft.name.trim() || RAIL_TYPE_LABEL[draft.type] });
    setDraft(null); setPicking(false);
  };
  const cancel = () => { setDraft(null); setPicking(false); };
  if (draft) return <div data-drawer-rails data-editor-scope><DrawerRailEditor draft={draft} setDraft={setDraft} layers={accessoryLayers} onSave={() => void save()} onCancel={cancel} /></div>;
  const showTypes = picking || !drawerRails.length;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-drawer-rails>
      {picking && <NavLevel tab="accessories" depth={1} label="New rail — choose its type" onBack={() => setPicking(false)} />}
      <QbSection title="Drawer rails" sub={drawerRails.length ? String(drawerRails.length) : undefined}
        trailing={drawerRails.length ? <CardAction compact icon={picking ? ArrowLeft : Plus} label={picking ? 'Back' : 'New'} title={picking ? 'Back to the list' : 'New rail'} onClick={() => setPicking(x => !x)} /> : null}>
        {showTypes ? (
          <div className="flex flex-col gap-1.5">
            <div className="px-1 pt-0.5 text-[12px] font-semibold text-stone-800">What kind of rail is it?</div>
            <RailTypeCards value={null} onPick={t => setDraft(newDrawerRail(t))} />
            <div className="yago-hint px-1">Next comes the rail&rsquo;s own 3D picture: its lengths (250 – 550 mm to start with), how the drawer box sits on it, and the screw holes on the rail — all set on the picture.</div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {railBrands.length > 1 && (
              <div className="flex flex-wrap items-center gap-1 pb-0.5" data-rail-brands>
                {([['all', `All ${drawerRails.length}`], ...(ownRails ? [['own', `Own ${ownRails}`]] : []), ...railBrands.map(b => [b, b])] as Array<[string, string]>).map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={brand === k} data-rail-brand-chip={k} onClick={e => { stop(e); setBrand(k); }}
                    className={`h-[24px] px-2 rounded-full text-[11px] font-semibold transition-colors ${brand === k ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50]' : 'bg-white text-stone-600 ring-1 ring-[#e0d9cf] hover:ring-[#c4bcb0]'}`}>{label}</button>
                ))}
              </div>
            )}
            {shownRails.map(r => {
              const used = drawerUnits.filter(u => u.railId === r.id).length;
              return (
                <LibRow key={r.id} id={r.id} data={{ 'data-rail-row': r.id }} art={<RailTypeArt type={r.type} />} name={r.name}
                  sub={<>{RAIL_TYPE_LABEL[r.type]} · {railSummary(r)}{used ? ` · in ${used} drawer${used === 1 ? '' : 's'}` : ''}</>}
                  inUse={!!r.isDefault} onUse={() => void setDefaultDrawerRail(r.id)} onUnuse={() => void setDefaultDrawerRail(null)}
                  useTitle={r.isDefault ? 'Unmark — new drawers then start with the rail you used last' : 'Make this the rail that comes with every new drawer'}
                  onEdit={() => setDraft(normalizeRail(JSON.parse(JSON.stringify(r)) as DrawerRail))} editTitle="Edit this rail" onCopy={() => void duplicateDrawerRail(r.id)}
                  onDelete={() => void deleteDrawerRail(r.id)} deleteTitle={used ? `Delete — also removes the ${used} drawer${used === 1 ? '' : 's'} that use it` : 'Delete'} />
              );
            })}
          </div>
        )}
      </QbSection>
    </div>
  );
}

/* ═════════════════════════════════ ÇEKMECE PANELİ — KENAR ÇUBUĞUNUN SAĞINA YAPIŞIK ═════════════════════════════════
   Ayrı bir araç / düğme / kip YOK: tipi Drawer olan kapağın önizlemedeki rozetine ("+ Drawer") tıklanınca kenar çubuğunun sağ kenarından
   kayarak bir panel çıkar (store.drawerFit; `groupId` = kart). Panel kenar çubuğunun İÇİNE GİRMEZ: sol kenarı hep çubuğun sağ kenarıdır;
   çubuk büyüyüp küçüldükçe, kaydıkça, liste kaydırıldıkça panel her karede onu izler. Kapak kartı yerinde kalır ve çalışır (boşluklar orada).
     BAŞLIK  — kenar çubuğunun sekme şeridiyle aynı hizada: "Drawers" · (kurulurken) Fitting… · kapat.
     SEÇİM ŞERİDİ — yan görünüşün hemen üstünde: üstte "CHANGES APPLY TO  All N · 8.1 · 8.2 …" (değişiklik kime gidecek — tek yer), altında
                   yan yana iki seçici: 1 ray | 2 kasa. Her seçici alanını boydan boya doldurur (uzun adlar sığsın); birden çok seçenek varsa
                   tıklanınca altında resimli LİSTE açılır (yana doğru dizilmez).
     YAN GÖRÜNÜŞ — kartın ön görünüşüyle TAM HİZADA ve aynı ölçekte: her çekmecenin kesiti ön görünüşteki kapağıyla aynı satırda; derinlik
                   (rayın boylarından), A ve B her çekmecenin üstünde. Küçük ekranda panel açılınca liste kaydırılır, resim baştan görünür.
   Seçim: panel kapalıyken rozet bloğu açar; panel açıkken rozete / KAPAĞA / resimdeki çekmeceye / numarasına tık = yalnız o çekmece, "All N" =
   hepsi (Shift / Ctrl: ekle / çıkar). Sahnede ya da listede kapak seçilince de çekmecesi seçilir. Yazılan her ayar seçili
   çekmecelerde BEKLEYEN ayar olur (resimde kesikli) ve KENDİLİĞİNDEN kurulur — "Place" düğmesi yok: seçilen şey hemen dolapta. Çekmeceyi
   kaldırmak = kapağın tipini değiştirmek (kapak kartında). Ray / kasa yoksa örnekleri kendiliğinden eklenir. */
const PANEL_MS = 340;
/** Panelin yerleşimi (ekran px): kenar çubuğu · sekme şeridi · kapak kartı · ön görünüş · kolonun üst / alt kapağının ön görünüşteki yeri. */
interface PanelLayout { left: number; top: number; height: number; vw: number; headH: number; cardTop: number; prevTop: number; prevH: number; a: [number, number] | null; b: [number, number] | null }
/** Her karede ölçer (kenar çubuğu sürüklenir / kayar, liste kaydırılır, kart değişir); değer değişince yeniden çizdirir. `leaves` = hizalanacak
 *  kolonun en üst ve en alt kapağı: [yaprak, 'c' (merkez) | 'e' (kenarlar)]. */
function usePanelLayout(anchor: React.RefObject<HTMLDivElement>, leaves: React.MutableRefObject<{ top: string; bot: string } | null>): PanelLayout | null {
  const [lay, setLay] = useState<PanelLayout | null>(null);
  useEffect(() => {
    let raf = 0, last = '';
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const root = document.querySelector('[data-sidebar-root]'), wrap = anchor.current;
      if (!root || !wrap) return;
      const r = root.getBoundingClientRect(), head = root.querySelector('[data-sidebar-head]')?.getBoundingClientRect();
      const card = wrap.closest('[data-row-card]')?.getBoundingClientRect(), pv = wrap.getBoundingClientRect(), lv = leaves.current;
      const q = (id: string) => wrap.querySelector(`[data-leaf-shape="${id}"]`)?.getBoundingClientRect();
      const t = lv ? q(lv.top) : undefined, b = lv ? q(lv.bot) : undefined;
      const one = !!lv && lv.top === lv.bot;
      const n: PanelLayout = {
        left: Math.round(r.right), top: Math.round(r.top), height: Math.round(r.height), vw: window.innerWidth, headH: Math.round(head?.height ?? 40),
        cardTop: Math.round(card?.top ?? pv.top), prevTop: Math.round(pv.top), prevH: Math.round(pv.height),
        a: t ? [Math.round(one ? t.top : (t.top + t.bottom) / 2), one ? 1 : 0] : null, b: b ? [Math.round(one ? b.bottom : (b.top + b.bottom) / 2), one ? 1 : 0] : null,
      };
      const key = JSON.stringify(n);
      if (key !== last) { last = key; setLay(n); }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [anchor, leaves]);
  return lay;
}
/** RAY / KASA SEÇİCİSİ: alanını boydan boya dolduran tek düğme — resim · küçük başlık (1 RAIL · tip) · ad. Birden çok seçenek varsa tıklanınca
 *  altında LİSTE açılır: en üstte ARAMA kutusu (açılınca imleç orada — yazınca öneriler süzülür; ↑ ↓ ile gezilir, Enter seçer), altında seçenekler
 *  MARKAYA göre gruplanmış (grup başlığında marka adı rozeti; markasızlar "My rails"). Tek seçenek varsa yalnız gösterir.
 *  Not: üreticilerin logoları çizilmez — marka adı uygulamanın kendi yazısıyla, nötr bir rozette durur. */
interface FitOption { id: string; name: string; sub: string; art: React.ReactNode; group?: string | null; /** aramada ayrıca eşleşen kelimeler (Türkçe karşılıklar) */ keys?: string }
const BRAND_MINE = 'My rails';
function BrandBadge({ brand }: { brand: string }) {
  const mine = brand === BRAND_MINE;
  return (
    <span className={`shrink-0 h-[20px] min-w-[44px] px-1.5 rounded-[5px] flex items-center justify-center text-[9.5px] font-bold tracking-[0.12em] uppercase ${mine
      ? 'bg-[#f6f3ee] text-stone-500 ring-1 ring-[#e6e0d8]' : 'bg-[#6b6258] text-[#faf8f4]'}`} data-brand={brand}>{brand}</span>
  );
}
function FitSelect({ step, label, options, value, open, onOpen, onPick, empty, maxH, data, searchHint }: {
  step: number; label: string; options: FitOption[]; value: string | null | undefined; open: boolean; onOpen: (open: boolean) => void; onPick: (id: string) => void;
  empty: React.ReactNode; maxH: number; data: string; searchHint: string;
}) {
  const cur = options.find(o => o.id === value) ?? null, many = options.length > 1, grouped = options.some(o => o.group);
  const [q, setQ] = useState(''), [act, setAct] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null), listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) { setQ(''); setAct(0); requestAnimationFrame(() => inputRef.current?.focus()); } }, [open]);
  // Süzme: yazılan her kelime marka + ad + tipte geçmeli (Türkçe harf / büyük-küçük farkı yok).
  const words = searchFold(q).split(/\s+/).filter(Boolean);
  const shown = !words.length ? options : options.filter(o => { const t = searchFold(`${o.group ?? ''} ${o.name} ${o.sub} ${o.keys ?? ''}`); return words.every(w => t.includes(w)); });
  // Grup sırası: seçeneklerin geliş sırası (katalog sırası), markasızlar en sonda.
  const groups: Array<{ key: string; items: FitOption[] }> = [];
  for (const o of shown) {
    const k = grouped ? o.group ?? BRAND_MINE : '';
    const g = groups.find(x => x.key === k) ?? (groups.push({ key: k, items: [] }), groups[groups.length - 1]);
    g.items.push(o);
  }
  groups.sort((a, b) => Number(a.key === BRAND_MINE) - Number(b.key === BRAND_MINE));
  const flat = groups.flatMap(g => g.items), active = flat[Math.min(act, flat.length - 1)];
  useEffect(() => { listRef.current?.querySelector('[data-fit-active="1"]')?.scrollIntoView({ block: 'nearest' }); }, [act, q]);
  const choose = (id: string) => { onOpen(false); if (id !== value) onPick(id); };
  const head = (
    <span className="flex items-center gap-1 leading-none">
      <span className="w-[13px] h-[13px] rounded-full bg-[#6b6258] text-white text-[8.5px] font-bold flex items-center justify-center">{step}</span>
      <span className="text-[9.5px] font-semibold tracking-[0.08em] uppercase text-stone-500">{label}</span>
      {cur && <span className="min-w-0 truncate text-[10px] text-stone-400">· {cur.group ? cur.group : cur.sub}</span>}
    </span>
  );
  return (
    <div className="relative min-w-0 flex-1" data-fit-col={data}>
      {!options.length ? (
        <div className="h-[42px] rounded-[9px] bg-[#fbfaf7] ring-1 ring-[#e9e4dc] px-2 flex flex-col justify-center gap-[3px]">{head}<div className="text-[11px] leading-tight text-stone-600 truncate">{empty}</div></div>
      ) : (
        <button type="button" data-fit-select={data} aria-haspopup={many ? 'listbox' : undefined} aria-expanded={many ? open : undefined}
          title={cur ? `${cur.group ? `${cur.group} ` : ''}${cur.name} — ${cur.sub}${many ? ' · click to choose another one or search' : ''}` : `Choose the ${label.toLowerCase()}`}
          onClick={e => { stop(e); if (many) onOpen(!open); }}
          className={`w-full h-[42px] flex items-center gap-2 text-left rounded-[9px] pl-1 pr-2 bg-white transition-shadow duration-150 ${open ? 'ring-[1.5px] ring-[#ea580c]'
            : many ? 'ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0] cursor-pointer' : 'ring-1 ring-[#e9e4dc] cursor-default'}`}>
          <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 44, height: 34 }}>{cur?.art}</div>
          <div className="min-w-0 flex-1 flex flex-col gap-[3px]">
            {head}
            <div className={`text-[12px] font-semibold leading-tight truncate ${cur ? 'text-stone-900' : 'text-[#c2410c]'}`}>{cur?.name ?? 'Choose…'}</div>
          </div>
          {many && (
            <span className="shrink-0 flex items-center gap-1 text-stone-500">
              <Search size={13} strokeWidth={2.2} />
              <ChevronDown size={14} strokeWidth={2.2} className={`transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
            </span>
          )}
        </button>
      )}
      {open && many && (
        <div role="listbox" data-fit-menu={data} onClick={stop}
          className="absolute left-0 right-0 top-full mt-1 z-[5] rounded-[10px] bg-white ring-1 ring-[#d9d2c8] shadow-[0_14px_30px_-12px_rgba(40,30,20,0.45)] flex flex-col overflow-hidden"
          style={{ maxHeight: maxH }}>
          {/* ARAMA — yazınca öneriler süzülür; ↑ ↓ gezinir, Enter seçer (Esc listeyi kapatır). */}
          <div className="shrink-0 p-1 border-b border-[#efebe4]">
            <div className="h-[32px] flex items-center gap-1.5 rounded-[7px] bg-[#f8f6f2] ring-1 ring-[#e9e4dc] focus-within:ring-[#ea580c] px-2">
              <Search size={13} strokeWidth={2.2} className="shrink-0 text-stone-400" />
              <input ref={inputRef} value={q} data-fit-search={data} placeholder={searchHint} spellCheck={false} autoComplete="off"
                onChange={e => { setQ(e.target.value); setAct(0); }}
                onKeyDown={e => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setAct(i => Math.min(i + 1, Math.max(0, flat.length - 1))); }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setAct(i => Math.max(0, i - 1)); }
                  else if (e.key === 'Enter') { e.preventDefault(); if (active) choose(active.id); }
                  e.stopPropagation();
                }}
                className="min-w-0 flex-1 bg-transparent outline-none text-[12px] text-stone-900 placeholder:text-stone-400" />
              {q && <button type="button" onClick={e => { stop(e); setQ(''); setAct(0); inputRef.current?.focus(); }} className="shrink-0 text-[11px] text-stone-400 hover:text-stone-700" title="Clear">×</button>}
            </div>
          </div>
          <div ref={listRef} className="min-h-0 overflow-y-auto custom-scrollbar p-1" data-fit-results={flat.length}>
            {!flat.length && <div className="px-2 py-3 text-[11.5px] text-stone-500" data-fit-none>Nothing matches “{q}”.</div>}
            {groups.map(g => (
              <div key={g.key || 'all'} data-fit-group={g.key || undefined}>
                {g.key && (
                  <div className="sticky top-0 z-[1] flex items-center gap-1.5 px-1 pt-1.5 pb-1 bg-white">
                    <BrandBadge brand={g.key} />
                    <span className="h-px flex-1 bg-[#efebe4]" />
                    <span className="text-[10px] text-stone-400 tabular-nums">{g.items.length}</span>
                  </div>
                )}
                {g.items.map(o => {
                  const on = o.id === value, hot = o === active;
                  return (
                    <button key={o.id} type="button" role="option" aria-selected={on} data-fit-option={o.id} data-fit-active={hot ? '1' : undefined}
                      onClick={e => { stop(e); choose(o.id); }} onMouseMove={() => { const i = flat.indexOf(o); if (i !== act) setAct(i); }}
                      className={`w-full min-h-[44px] flex items-center gap-2 text-left rounded-[7px] pl-1 pr-2 py-1 ${on ? 'bg-[#fff4ec]' : hot ? 'bg-[#f6f3ee]' : ''}`}>
                      <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 44, height: 34 }}>{o.art}</div>
                      <div className="min-w-0 flex-1">
                        <div className={`text-[12px] font-semibold leading-[15px] break-words ${on ? 'text-[#9a3412]' : 'text-stone-900'}`}
                          style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{o.name}</div>
                        <div className="text-[10px] text-stone-400 leading-tight truncate">{o.sub}</div>
                      </div>
                      {on && <span className="shrink-0 w-[16px] h-[16px] rounded-full bg-[#ea580c] text-white flex items-center justify-center"><Check size={10} strokeWidth={3} /></span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
export function DrawerDoorStep({ group, label, children }: { group: DoorGroup; label?: string; children: React.ReactNode }) {
  const { drawerFit, drawerRails, drawerBoxes } = useStoreFields('drawerFit', 'drawerRails', 'drawerBoxes');
  useStoreFields('drawerUnits', 'shapes', 'doorGroups');
  const fit = drawerFit?.groupId === group.id ? drawerFit : null;
  const anchor = useRef<HTMLDivElement>(null);
  useEscapeOwner('drawer-fit', !!fit);
  // Kart kapanınca (bu bileşen sökülünce) panel de kapanır.
  useEffect(() => () => { const st = useAppStore.getState(); if (st.drawerFit?.groupId === group.id) st.setDrawerFit(null); }, [group.id]);
  // EKSİK RAY / KASA: panel açılınca (ya da kasası olmayan tipte ray seçilince) örnekleri kendiliğinden eklenir.
  const active = !!fit, planKey = fit ? JSON.stringify([fit.defaults.railId, ...Object.values(fit.plans).map(p => p.railId)]) : '';
  useEffect(() => { if (active && drawerSamplesNeeded()) void ensureDrawerSamples(); }, [active, planKey, drawerRails.length, drawerBoxes.length]);
  // KAPAK SEÇİLİNCE KASASI DA: panel açıkken sahnede ya da kapak listesinde bu kartın bir çekmece kapağı seçilirse (panel satırı) çekmecesi de
  // seçilir. (Ön görünüşteki kapağa tık bunu doğrudan yapar — Assembly `onLeaf`.)
  const row = useAppStore(s => s.selectedPanelRow);
  useEffect(() => {
    const cur = useAppStore.getState().drawerFit;
    if (!cur || cur.groupId !== group.id || typeof row !== 'string') return;
    const f = fitFrontsOf(cur).find(x => `vf-${x.vfId}` === row);
    if (f && !(cur.picks.length === 1 && cur.picks[0].leafId === f.leafId)) setFitPicks(f.key, false);
  }, [row, group.id]);
  // Kapanış kayarak olur: panel son haliyle bir süre daha çizilir.
  const [held, setHeld] = useState<DrawerFit | null>(fit);
  useEffect(() => { if (fit) { setHeld(fit); return; } const t = window.setTimeout(() => setHeld(null), PANEL_MS); return () => window.clearTimeout(t); }, [fit]);
  const shown = fit ?? held;
  // ÇEKMECE ŞERİDİ (menteşe şeridinin eşi): çekmece kapağı varsa şemanın üstünde tek satır — kaçı yerleşmiş · ray · sığmayan; "Details"
  // çekmece panelini DOĞRUDAN açar (kapağın bloğu seçili). Önizlemedeki kapakların üstünde rozet yok: kapağın arkasında kasa çizilir.
  const fronts = fitFrontsOf({ shapeId: group.shapeId, groupId: group.id, label });
  const fitted = fronts.filter(f => f.unit), bad = fitted.filter(f => !solveDrawerUnit(f.unit!).ok).length;
  const railIds = [...new Set(fitted.map(f => f.unit!.railId))], rail = railIds.length === 1 ? drawerRails.find(r => r.id === railIds[0]) : undefined;
  const railTxt = rail ? railBrandOf(rail.name).model : railIds.length > 1 ? `${railIds.length} rails` : '';
  const open = () => { if (fit) useAppStore.getState().setDrawerFit(null); else if (fronts[0]) pickDrawerFront(group.shapeId, group.id, fronts[0].leafId, false, label); };
  return <>
    {fronts.length > 0 && (
      <div className={`mb-1.5 h-[34px] rounded-[9px] pl-2 pr-1 flex items-center gap-2 transition-shadow ${fit ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4]'}`} data-drawer-bar={group.id}>
        <Icon name="drawer-box" size={16} className="shrink-0 text-stone-600" />
        <span className="yago-section shrink-0">Drawers</span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-stone-700 tabular-nums" data-drawer-bar-text
          title={fitted.length ? `${fitted.length} of ${fronts.length} drawer fronts have rails and a box${rail ? ` — ${rail.name}` : ''}` : 'No drawer is fitted behind these fronts yet'}>
          {fitted.length === 0 ? <span className="text-stone-400">not fitted yet</span> : <>
            {fitted.length} of {fronts.length} fitted{railTxt ? ` · ${railTxt}` : ''}
          </>}
        </span>
        {bad > 0 && <span className="shrink-0 h-[20px] px-1.5 rounded-full bg-red-50 text-red-700 text-[10.5px] font-semibold flex items-center" title="Some drawers do not fit — open Details to see why" data-drawer-bar-bad>! {bad}</span>}
        <button type="button" data-drawer-open aria-pressed={!!fit} onClick={e => { e.stopPropagation(); open(); }}
          title={fit ? 'Close the drawer panel' : 'Open the drawer panel beside this card: rails, boxes and their heights, with the side view'}
          className={`shrink-0 h-[26px] pl-2.5 pr-1.5 rounded-[7px] flex items-center gap-0.5 text-[11.5px] font-semibold transition-colors ${fit ? 'bg-[#ea580c] text-white' : 'bg-[#6b6258] text-white hover:bg-[#5c544b]'}`}>
          {fit ? 'Close' : 'Details'}<ChevronRight size={13} strokeWidth={2.4} className={fit ? 'rotate-180' : ''} />
        </button>
      </div>
    )}
    <div ref={anchor}>{children}</div>{shown && createPortal(<DrawerPanel fit={shown} open={!!fit} anchor={anchor} />, document.body)}
  </>;
}
/** Ön görünüşü kaydıran ilk ata (kenar çubuğunun listesi). */
function scrollParentOf(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}
function DrawerPanel({ fit, open, anchor }: { fit: DrawerFit; open: boolean; anchor: React.RefObject<HTMLDivElement> }) {
  const { drawerRails, drawerBoxes, drawerUnits, shapes, doorGroups, virtualFaces, drawerSampleBusy } = useStoreFields(
    'drawerRails', 'drawerBoxes', 'drawerUnits', 'shapes', 'doorGroups', 'virtualFaces', 'drawerSampleBusy');
  const { drawerFitHint: hint, setDrawerFitHint: setHint } = useStoreFields('drawerFitHint', 'setDrawerFitHint');
  const [errs, setErrs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // Açık liste (ray / kasa): dışarı tık ya da Esc kapatır — Esc önce listeyi kapatır, paneli değil.
  const [menu, setMenu] = useState<'rail' | 'box' | null>(null);
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => { if (!(e.target as HTMLElement | null)?.closest?.('[data-fit-col]')) setMenu(null); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); setMenu(null); } };
    document.addEventListener('pointerdown', down, true); window.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, [menu]);
  useEffect(() => { if (!open) setMenu(null); }, [open]);
  const [, setTick] = useState(0);
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);

  const S = useAppStore.getState(), st = { ...S, shapes, doorGroups, virtualFaces, drawerUnits, drawerRails, drawerBoxes, drawerFit: fit };
  const fronts = fitFrontsOf(fit, st), rows = solveDrawerFit(fit, st), side = drawerSideScene(fit, st);
  const leaves = useRef<{ top: string; bot: string } | null>(null);
  leaves.current = side && side.doors.length ? { top: side.doors[0].leafId, bot: side.doors[side.doors.length - 1].leafId } : null;
  const lay = usePanelLayout(anchor, leaves);
  // Seçim şeridinin gerçek yüksekliği (dar ekranda satırlara bölünür): yan görünüş onun hemen altından başlar.
  const optRef = useRef<HTMLDivElement>(null), [optH, setOptH] = useState(64);
  useLayoutEffect(() => {
    const el = optRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setOptH(h => (Math.abs(h - el.offsetHeight) > 1 ? el.offsetHeight : h)));
    ro.observe(el); setOptH(el.offsetHeight);
    return () => ro.disconnect();
  }, []);
  // KAYARAK ÇIKIŞ: içerik kenar çubuğunun sağ kenarından, kırpan çerçevenin içinde soldan sağa gelir.
  const [inn, setInn] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => setInn(true)); return () => cancelAnimationFrame(r); }, []);
  // YANINDA YER YOKSA (dik tutulan tablet: kenar çubuğu ekranı kaplıyor) panel çubuğun ÜSTÜNE, ekranın tamamına açılır — başlığındaki × kapatır.
  const coverAll = !!lay && lay.vw - lay.left < 300, phone = useChrome().phone;
  const visible = !!lay && lay.left > 40, out = !(open && inn && visible);
  // EKRANI VERİMLİ KULLAN: panel açılınca ön görünüş ekrana sığmıyorsa liste kaydırılır — kapağın üst ayarları (Mount, Split …) yukarı çıkar,
  // ön görünüş + yan görünüş seçim şeridinin hemen altına gelir (küçük ekranda / tablette resim baştan görünür). Açılış başına bir kez.
  const optHRef = useRef(optH); optHRef.current = optH;
  const ready0 = open && !drawerSampleBusy && !!lay;
  useEffect(() => {
    // Örnek kasa kurulurken sahne / liste geçici olarak değişir: bitince, yerleşim oturduktan sonra (kısa gecikme) ekrandan okunur.
    if (!ready0 || drawerSamplesNeeded()) return;
    const t = window.setTimeout(() => {
      const wrap = anchor.current, root = document.querySelector('[data-sidebar-root]'); if (!wrap || !root) return;
      const r = root.getBoundingClientRect(), pv = wrap.getBoundingClientRect(), headH = root.querySelector('[data-sidebar-head]')?.getBoundingClientRect().height ?? 40;
      const want = r.top + headH + 10 + optHRef.current + 10, delta = pv.top - want, sp = scrollParentOf(wrap);
      if (sp && delta > 4 && pv.bottom > r.bottom - 4) sp.scrollBy({ top: delta, behavior: 'smooth' });
    }, 420);
    return () => window.clearTimeout(t);
  }, [ready0, anchor]);   // açılış başına bir kez (örnek kasa bittikten sonra da)

  const anchorF = fitAnchor(fit, fronts), plan = anchorF ? fitPlanOf(fit, anchorF) ?? fit.defaults : null;
  const rail = plan ? drawerRails.find(r => r.id === plan.railId) : undefined;
  const boxes = rail ? drawerBoxes.filter(b => b.config.type === railBoxType(rail.type)) : [];
  const n = fit.picks.filter(p => fronts.some(f => f.leafId === p.leafId)).length;
  // ONAYLA UYGULA (Goker: ölçü yazarken her değişiklikte kurmak yavaşlatıyordu): değişiklik anında yan görünüşte ve sahnede HAYALET olarak
  // görünür; dolaba kurulum yalnız "Apply" (ya da Enter) ile. "Discard" bekleyenleri bırakır. Paneli kapatmak da bekleyenleri bırakır.
  const pendRows = rows.filter(r => r.dirty), pend = pendRows.filter(r => r.solve.ok && drawerRails.some(x => x.id === r.plan.railId) && drawerBoxes.some(x => x.id === r.plan.boxId));
  const pendKey = pend.map(r => `${r.front.leafId}:${JSON.stringify(r.plan)}`).join('|');
  const canApply = open && !busy && !drawerSampleBusy && pend.length > 0;
  const apply = useCallback(() => {
    setBusy(true);
    void placeDrawers().then(r => setErrs(r.errors), e => { console.warn('[YAGO][ÇEKMECE] yerleştirme hatası:', e); }).finally(() => setBusy(false));
  }, []);
  // Enter = Apply (yazı alanında değilken: rozetteki ölçü yazımı Enter'ı kendi kapatır)
  useEffect(() => {
    if (!canApply) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== 'Enter' || e.repeat || (t && (t.closest('input, textarea, select, [contenteditable="true"]')))) return;
      e.preventDefault(); apply();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [canApply, apply]);
  useEffect(() => { if (!pendKey) return; setErrs(e => (e.length ? [] : e)); }, [pendKey]);   // yeni ayar: eski kurulum hatası kalkar
  const working = busy || drawerSampleBusy;
  // Uyarılar / sığmama nedenleri: seçili ya da bekleyen çekmeceler; aynı durumdakiler tek satır. Yan görünüşte çizilen kolonun yerleşmeyen
  // çekmecelerinin nedeni resimde, çekmecenin üstünde yazar — burada yinelenmez (yan yana bloklarda öteki kolonlarınki burada).
  const notes: Array<{ text: string; error: boolean; who: string[] }> = [];
  const drawn = new Set((side?.drawers ?? []).filter(d => !d.ok && !!d.error).map(d => d.key));   // nedeni yan görünüşte, çekmecenin üstünde yazanlar
  for (const r of rows) {
    if (!(r.picked || r.dirty) || drawn.has(r.front.key) || !drawerRails.some(x => x.id === r.plan.railId) || !drawerBoxes.some(x => x.id === r.plan.boxId)) continue;
    const text = (r.solve.ok ? r.solve.warnings.filter(w => !/does not fit — using/.test(w)) : [r.solve.error ?? 'It does not fit']).join(' · '); if (!text) continue;
    const hit = notes.find(x => x.text === text);
    if (hit) hit.who.push(r.front.label); else notes.push({ text, error: !r.solve.ok, who: [r.front.label] });
  }

  // ── YERLEŞİM (panelin üstüne göre px) ──
  const L0 = lay ?? { left: 0, top: 0, height: 600, vw: 1200, headH: 40, cardTop: 60, prevTop: 260, prevH: 300, a: null, b: null };
  // TELEFON + tam kaplama: panel üst şeritleri de örter (ekranın en üstünden) — kısa ekranda yan görünüşe yer kalsın; kenar çubuğuna hizalama yok,
  // seçim şeridi başlığın, yan görünüş şeridin hemen altında.
  const L = coverAll && phone ? { ...L0, top: 0, height: L0.top + L0.height, prevTop: 0, prevH: Math.max(200, L0.top + L0.height - L0.headH - optH - 30) } : L0;
  const prevTop = L.prevTop - L.top, PADX = 10;
  // Genişlik: yan görünüşün ön görünüş ölçeğinde ihtiyacı kadar (en az 460, en çok 900); sağda sahne açık kalır. Dar ekranda kalan alanın tamamı.
  const kY = L.a && L.b && side && side.doors.length ? Math.abs(L.b[0] - L.a[0]) / Math.max(1, (L.a[1] ? side.doors[0].y1 : (side.doors[0].y0 + side.doors[0].y1) / 2)
    - (L.b[1] ? side.doors[side.doors.length - 1].y0 : (side.doors[side.doors.length - 1].y0 + side.doors[side.doors.length - 1].y1) / 2)) : 0.8;
  const sideNeed = side ? 80 + 12 + (side.x1 - side.x0) * kY + 8 : 560;
  // KÜÇÜK EKRAN (Goker, 14 Ara 2026: "kaplayacaksa tam kaplasın"): istenen en sığmıyorsa ya da yanında 120 px'ten ince şerit kalacaksa panel
  // kalan ekranı TAM kaplar (sağ kenara kadar).
  const availW = L.vw - L.left, wantW = Math.min(900, Math.max(460, sideNeed + 2 * PADX));
  const W = coverAll ? L.vw : Math.max(200, wantW > availW - 120 ? availW : wantW);
  // Seçim şeridi yan görünüşün hemen üstünde (ön görünüşün başladığı yerin hemen üstü); yer yoksa başlığın altına yapışır, yan görünüş aşağı kayar.
  const optTop = Math.max(L.headH + 8, prevTop - 8 - optH), sideTop = Math.max(prevTop, optTop + optH + 8), sideH = Math.max(200, L.prevH);
  // Raylar markaya göre gruplanır (adın başından): listede marka başlığı, satırda marka adı çıkarılmış model adı.
  const railOpts: FitOption[] = drawerRails.map(r => { const b = railBrandOf(r.name); const full = /full|tam|çift/i.test(r.name), part = /partial|single|kısmi|tek/i.test(r.name);
    return { id: r.id, name: b.model, group: b.brand, sub: `${r.isDefault ? '★ default · ' : ''}${RAIL_TYPE_LABEL[r.type]} · ${railSummary(r).split(' · ')[0]}`, art: <RailTypeArt type={r.type} />,
      keys: `${full ? 'tam açılım çift açılım' : ''} ${part ? 'kısmi açılım tek açılım' : ''} ${r.type === 'telescopic' ? 'teleskopik bilyalı bilyeli yandan ray telescopic ball bearing frenli ahşap' : `gizli ray frenli mandallı ${r.type === 'metal' ? 'metal yanak' : 'ahşap'}`}` }; });
  const boxOpts: FitOption[] = boxes.map(b => { const cfg = normalizeDrawerConfig(b.config); return { id: b.id, name: b.name, sub: DRAWER_KIND_LABEL[cfg.kind], art: <DrawerBoxArt cfg={cfg} /> }; });
  // Liste şeridin altına açılır; panelin gövdesinden taşmasın.
  const menuH = Math.max(120, Math.min(320, L.height - optTop - optH - 14));
  const block = side?.block ?? [], allOn = block.length > 1 && block.every(b => b.picked);
  const pill = (on: 'solid' | 'in' | 'off') => `shrink-0 h-[26px] rounded-full flex items-center justify-center gap-1 text-[11.5px] font-semibold tabular-nums transition-colors ${on === 'solid'
    ? 'bg-[#ea580c] text-white' : on === 'in' ? 'bg-[#fff1e6] text-[#c2410c] ring-1 ring-[#f6b98a]' : 'bg-white text-stone-600 ring-1 ring-[#ddd6cc] hover:text-stone-900 hover:ring-[#c4bcb0]'}`;
  const lines = [...errs.map(t => ({ t, cls: 'text-red-700', data: 'msg' })),
    ...notes.map(x => ({ t: `${x.who.join(', ')} — ${x.text}`, cls: x.error ? 'text-red-700' : 'text-[#92400e]', data: x.error ? 'error' : 'warn' }))];
  return (
    <div className="fixed z-[41] overflow-hidden pointer-events-none" style={{ left: coverAll ? 0 : L.left, top: L.top, width: W, height: L.height }} data-drawer-panel={open ? 'open' : 'closing'} data-cover={coverAll ? '' : undefined}>
      <div className="bone-skin absolute inset-0" onClick={stop}
        style={{ fontFamily: UI_FONT, background: '#f8f6f2', boxShadow: '14px 0 32px -20px rgba(40,30,20,0.4)', borderRight: '1px solid #e4dfd7',
          pointerEvents: out ? 'none' : 'auto', transform: out ? 'translateX(-102%)' : 'translateX(0)', transition: `transform ${PANEL_MS}ms cubic-bezier(.2,.8,.2,1)` }}>
        {/* BAŞLIK — kenar çubuğunun sekme şeridiyle aynı hizada ve yükseklikte */}
        <div className="absolute left-0 right-0 top-0 flex items-center gap-2 pl-3 pr-1.5 border-b border-[#e4dfd7] bg-[#fcfbf9]" style={{ height: L.headH }}>
          <span className="shrink-0 text-[13px] font-semibold text-stone-900">Drawers</span>
          {drawerSampleBusy && n > 0 && (
            <span className="shrink-0 flex items-center gap-1.5 text-[11px] text-[#c2410c]" data-fit-working>
              <span className="w-[12px] h-[12px] rounded-full border-2 border-[#f3d9c7] border-t-[#ea580c] animate-spin" />{W >= 420 ? 'Preparing…' : null}
            </span>
          )}
          {!working && n > 0 && pendRows.length > 0 && W >= 480 && (
            <span className="shrink-0 text-[11px] text-[#92400e]" data-fit-pending>{pendRows.length === 1 ? '1 change' : `${pendRows.length} changes`} · not applied</span>
          )}
          <div className="flex-1 min-w-0" />
          {/* ONAY — bekleyen değişiklik varken: Discard (yerleşmiş hale dön) · Apply N (dolaba kur; Enter) */}
          {n > 0 && pendRows.length > 0 && !busy && (
            <button type="button" data-fit-discard onClick={e => { stop(e); discardDrawerFit(); }}
              title="Discard the changes that are not applied — the drawers go back to how they are in the cabinet"
              className="shrink-0 h-[28px] px-2.5 rounded-[7px] text-[12px] font-medium text-stone-600 hover:text-stone-900 hover:bg-[#efebe4]">{W >= 360 ? 'Discard' : <RotateCcw size={14} strokeWidth={2.2} />}</button>
          )}
          {n > 0 && (pendRows.length > 0 || busy) && (
            <button type="button" data-fit-apply={pend.length} disabled={!canApply} onClick={e => { stop(e); if (canApply) apply(); }}
              title={pend.length ? `Build ${pend.length === 1 ? 'this drawer' : `these ${pend.length} drawers`} in the cabinet (Enter). Until then they are only shown.`
                : 'Nothing to build — the changed drawers do not fit (see the picture)'}
              className={`shrink-0 h-[28px] px-3 rounded-[7px] flex items-center gap-1.5 text-[12px] font-semibold tabular-nums transition-colors ${canApply
                ? 'bg-[#ea580c] hover:bg-[#c2410c] text-white shadow-[0_1px_2px_rgba(194,65,12,0.3)]' : 'bg-[#efebe4] text-stone-400 cursor-default'}`}>
              {busy ? <span className="w-[12px] h-[12px] rounded-full border-2 border-white/40 border-t-white animate-spin" /> : <Check size={13} strokeWidth={2.6} />}
              {busy ? 'Applying…' : `Apply${pend.length > 1 ? ` ${pend.length}` : ''}`}
            </button>
          )}
          <button type="button" data-fit-close title={pendRows.length ? 'Close (Esc) — changes that are not applied are dropped' : 'Close (Esc)'} onClick={e => { stop(e); S.setDrawerFit(null); }}
            className="shrink-0 w-[32px] h-[32px] rounded-[8px] flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-[#efebe4]"><X size={16} strokeWidth={2.2} /></button>
        </div>
        {/* GÖVDE — başlığın altında kırpılır; içindekiler kapak kartını izler */}
        <div className="absolute left-0 right-0 bottom-0 overflow-hidden" style={{ top: L.headH }}>
          {/* SEÇİM ŞERİDİ — yan görünüşün hemen üstünde: kime uygulanacak · 1 ray | 2 kasa (açılır liste); seçilen önizlenir, "Apply" ile kurulur (derinlik, A, B resimde) */}
          <div ref={optRef} className="absolute z-[3] rounded-[10px] bg-white ring-1 ring-[#e3ddd4] shadow-[0_1px_2px_rgba(40,30,20,0.05)] px-2 py-1.5"
            style={{ left: PADX, right: PADX, top: optTop - L.headH }} data-fit-options>
            {!n ? (
              <div className="h-[38px] flex items-center justify-center gap-2 text-[12px] text-stone-500" data-fit-nopick>
                <span className="px-2 h-[22px] rounded-full ring-1 ring-[#f97316] text-[#c2410c] text-[11px] font-semibold flex items-center">+ Drawer</span>
                Click a drawer front in the door picture
              </div>
            ) : (
              <>
                {/* KİME UYGULANACAK — toplu / tekli seçim tek yerde, adıyla: seçili olan dolu turuncu; "All" seçiliyken çekmecelerin hepsi açık turuncu. */}
                {block.length > 1 && (
                  <div className="flex items-center gap-2 mb-1.5" data-fit-tabs>
                    <span className="shrink-0 text-[9.5px] font-semibold tracking-[0.08em] uppercase text-stone-500" title="What you change below (rail, box, depth, A, B) goes to the drawers chosen here">{W >= 520 ? 'Changes apply to' : 'Apply to'}</span>
                    <div className="min-w-0 flex-1 flex items-center gap-1 overflow-x-auto custom-scrollbar py-[2px] px-[1px]">
                      <button type="button" data-fit-tab="all" aria-pressed={allOn} title="All drawers of this block together — one change goes to every one of them" onClick={e => { stop(e); setFitPicks(null, false); }}
                        className={`${pill(allOn ? 'solid' : 'off')} px-2.5`}>{allOn && <Check size={11} strokeWidth={3} />}All {block.length}{W >= 480 ? ' drawers' : ''}</button>
                      <span className="shrink-0 w-px h-[16px] bg-[#e6e0d8] mx-0.5" />
                      {block.map(b => {
                        const only = b.picked && n === 1;
                        return (
                          <button key={b.key} type="button" data-fit-tab={b.key} aria-pressed={b.picked} title={`Only ${b.label} — the same as clicking its front or its box in the picture (Shift/Ctrl+click: add or remove it)`}
                            onClick={e => { stop(e); setFitPicks(b.key, e.shiftKey || e.ctrlKey || e.metaKey); }} className={`${pill(only ? 'solid' : b.picked ? 'in' : 'off')} min-w-[34px] px-2`}>
                            {only && <Check size={11} strokeWidth={3} />}{b.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="flex items-stretch gap-2">
                  <FitSelect step={1} label="Rail" data="rails" options={railOpts} value={plan?.railId} open={menu === 'rail'} onOpen={o => setMenu(o ? 'rail' : null)} onPick={pickFitRail} maxH={menuH}
                    searchHint="Search brand, model, full / partial…"
                    empty={<span data-fit-norail>Adding a sample rail…</span>} />
                  <FitSelect step={2} label="Box" data="boxes" options={rail ? boxOpts : []} value={plan?.boxId} open={menu === 'box'} onOpen={o => setMenu(o ? 'box' : null)} onPick={pickFitBox} maxH={menuH}
                    searchHint="Search boxes…"
                    empty={!rail ? 'Choose the rail first' : <span data-fit-nobox>{drawerSampleBusy || drawerSamplesNeeded(st)
                      ? `Adding a sample ${rail.type === 'metal' ? 'metal ' : ''}box…` : `No ${railBoxType(rail.type)} box — save one under Accessories › Drawer box`}</span>} />
                  {/* GİZLİ ÇEKMECE: seçili çekmece kapaklarının arkasına, ana çekmecenin üstüne kapağa bağlı olmayan ikinci çekmece ekler / kaldırır. */}
                  {(() => {
                    const inn = fitInnerState(fit), act = inn !== 'none';
                    return (
                      <button type="button" data-fit-inner={inn} aria-pressed={act} onClick={e => { stop(e); toggleFitInner(); }}
                        title={act ? 'Inner (hidden) drawer behind this front — click to remove it' : 'Add an inner (hidden) drawer behind the same front: it sits above the drawer and is not fixed to the front. It comes with the inner-drawer rail of the chosen rail.'}
                        className={`shrink-0 w-[62px] rounded-[9px] flex flex-col items-center justify-center gap-[3px] text-[10px] font-semibold leading-none transition-colors ${act ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50]' : 'bg-white text-stone-600 ring-1 ring-[#e3ddd4] hover:ring-[#ea580c] hover:text-[#c2410c]'}`}>
                        <svg width="30" height="22" viewBox="0 0 30 22" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
                          <rect x="1.5" y="1.5" width="3" height="19" rx="0.8" fill="currentColor" fillOpacity="0.15" />
                          <path d="M4.5 12.5h22v7h-22" />
                          <path d="M9 4h17.5v6H9z" strokeDasharray={act ? undefined : '2.4 1.8'} fill={act ? 'currentColor' : 'none'} fillOpacity="0.18" />
                          {!act && <path d="M17.7 5.2v3.6M15.9 7h3.6" strokeWidth="1.4" />}
                        </svg>
                        Inner
                      </button>
                    );
                  })()}
                </div>
              </>
            )}
            {lines.length > 0 && (
              <div className="mt-1 pt-1 border-t border-[#f0ece6] flex flex-col" data-fit-results>
                {lines.slice(0, 3).map(x => <div key={x.t} className={`text-[10.5px] leading-[15px] truncate ${x.cls}`} title={x.t} data-fit-line={x.data}>{x.t}</div>)}
              </div>
            )}
          </div>
          {/* YAN GÖRÜNÜŞ — kapak kartının ön görünüşüyle tam hizada */}
          <div className="absolute" style={{ left: PADX, right: PADX, top: sideTop - L.headH, height: sideH }}>
            {side ? <DrawerSideSchematic scene={side} height={sideH} hint={hint} onHint={setHint} onPickDrawer={(k, add) => setFitPicks(k, add)}
              onEditA={setFitBoxRise} onEditB={setFitBoxHeight}
              onDepth={(k, v) => { if (!side.drawers.find(d => d.key === k)?.picked) setFitPicks(k, false); setFitMaxLength(v); }} onFix={applyDrawerFix} />
              : <div className="h-full rounded-[10px] ring-1 ring-[#e3ddd4] bg-[#faf8f5] flex items-center justify-center text-[12px] text-stone-500">No drawer front in this door.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
/** ANA EKRAN, çekmece arayüzü açıkken: kasa ana ekrana ÇİZİLMEZ — 3B tuval arayüzün içindeki sahneye taşınmıştır. Burada kullanıcının
 *  sahnesinin o anki DONMUŞ resmi durur (soluk; üstünde çalışılmaz), arayüz kapanınca sahne olduğu gibi geri gelir. */
export function DrawerWorkshopBar() {
  const { drawerBackdrop: bd, drawerEdit, drawerSampleBusy } = useStoreFields('drawerBackdrop', 'drawerEdit', 'drawerSampleBusy');
  if (!bd && !drawerEdit) return null;
  return (
    <div className="absolute inset-0 z-[2] overflow-hidden bg-[#fdfcfa]" data-drawer-backdrop onPointerDown={stop} onClick={stop}>
      {bd && <img src={bd.url} alt="" draggable={false} className="absolute max-w-none select-none" style={{ left: bd.x, top: bd.y, width: bd.w, height: bd.h, opacity: 0.55, filter: 'saturate(0.6)' }} />}
      {/* Örnek kasa kurulurken (ilk çekmece atamasında, bir kez) sahne birkaç saniye bekler. */}
      {drawerSampleBusy && !drawerEdit && (
        <div className="absolute left-1/2 top-4 -translate-x-1/2 h-[30px] px-3.5 rounded-full bg-white/95 ring-1 ring-[#ddd6cc] shadow-[0_2px_8px_-3px_rgba(40,30,20,0.2)] flex items-center gap-2" style={{ fontFamily: UI_FONT }}>
          <span className="w-[14px] h-[14px] rounded-full border-2 border-[#e3ddd4] border-t-[#ea580c] animate-spin" />
          <span className="text-[11.5px] font-medium text-stone-700">Adding a sample drawer box — your scene comes back in a moment</span>
        </div>
      )}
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
/** Gezinti şeridindeki kategori adları (raydaki düğmelerin tam adı). */
const ACC_LABEL: Record<string, string> = {
  legs: 'Legs', legLayouts: 'Leg layouts', connectors: 'Connectors', drawerBoxes: 'Drawer boxes', rails: 'Drawer rails', hinges: 'Hinges', hingeSets: 'Hinge sets', lifts: 'Lift systems', hangers: 'Hangers',
  layouts: 'Connector layouts', panelTypes: 'Panel rules', layers: 'Layers',
};
export function AccessoriesPanel() {
  const { accessoryCategory, drawerEdit } = useStoreFields('accessoryCategory', 'drawerEdit');
  const [legDraft, setLegDraft] = useState<LegModel | null>(null);
  const [connDraft, setConnDraft] = useState<Connector | null>(null);
  const [layoutDraft, setLayoutDraft] = useState<ConnectorLayoutSet | null>(null);
  const [railDraft, setRailDraft] = useState<DrawerRail | null>(null);
  const setCategory = useAppStore.getState().setAccessoryCategory;
  // Panel rules'tan açılan dizilim düzenleyicisi kapanınca (Save / Discard) geldiği yere döner — "bir üst menü" hep aynı yer.
  const [layoutFrom, setLayoutFrom] = useState<'panelTypes' | null>(null);
  useEffect(() => { if (accessoryCategory !== 'layouts') setLayoutFrom(null); }, [accessoryCategory]);
  const setLayout = (l: ConnectorLayoutSet | null) => {
    setLayoutDraft(l);
    if (!l && layoutFrom) { setCategory(layoutFrom); setLayoutFrom(null); }
  };
  // Kaydedilmemiş taslakların modelleri budamada korunur (ayak ve bağlayıcı düzenleyicisi aynı anda açık olabilir).
  const connKeep = connDraft?.parts.map(p => p.modelId) ?? [], legKeep = legDraft?.parts.map(p => p.modelId) ?? [];
  // Gezinti kökü: kategori (üst şeritte "Accessories › Connectors"); açık düzenleyici kendi seviyesini ekler (EditorBar).
  const nav = <NavLevel tab="accessories" depth={0} label={drawerEdit ? 'Drawer box' : ACC_LABEL[accessoryCategory] ?? 'Library'} />;
  const page = (() => {
    if (accessoryCategory === 'layers') return <LayersPanel />;
    if (accessoryCategory === 'drawerBoxes' || drawerEdit) return <DrawerBoxesPanel />;   // atölye açıkken şerit kasanın ayar sütunudur
    if (accessoryCategory === 'legs') return <LegsPanel draft={legDraft} setDraft={setLegDraft} keepModels={connKeep} />;
    if (accessoryCategory === 'legLayouts') return <LegLayoutsPanel />;
    if (accessoryCategory === 'rails') return <DrawerRailsPanel draft={railDraft} setDraft={setRailDraft} />;
    if (accessoryCategory === 'hinges') return <HingesPanel />;
    if (accessoryCategory === 'hingeSets') return <HingeSetsPanel />;
    if (accessoryCategory === 'lifts') return <LiftsPanel Editor={LiftEditor} />;
    if (accessoryCategory === 'hangers') return <HangersPanel Editor={HangerEditor} />;
    if (accessoryCategory === 'connectors') return <ConnectorsPanel draft={connDraft} setDraft={setConnDraft} keepModels={legKeep} />;
    if (accessoryCategory === 'layouts') return <ConnectorLayoutsPanel draft={layoutDraft} setDraft={setLayout} />;
    if (accessoryCategory === 'panelTypes') return <PanelRulesPanel onEditLayout={l => { setLayoutDraft(editableLayoutSet(l)); setCategory('layouts'); setLayoutFrom('panelTypes'); }} />;
    return null;
  })();
  return <>{nav}{page}</>;
}

/* ═════════════════════════════════ İÇ ÇEKMECE BÖLMESİ SAHNESİ (Assembly › Inner drawers) ═════════════════════════════════
   Ray düzenleyicisinin sahnesiyle aynı dil (Goker, 13 Ara 2026: "ray gibi bir sahne koy, çekmeceyi önden yandan göstererek dinamik"): seçilen
   hacim 3B olarak — dolabın yanları, altı, arkası; dikme / ilave kabin / kapamalar / L dönüşleri (bölmenin PLANI: DrawerService.bayPlan);
   çekmece önleri; seçilen rayın temsili profili ve kasa. KAPAK ve MENTEŞE ÇİZİLMEZ (Goker, 14 Ara 2026: "kapak görünümüne gerek yok, menteşe
   koymaya gerek yok"). Front · Side · 3D bakışları (Side = açıklığın ortasından kesit). Ölçüler sahnenin İÇİNDE durur, rozetine tıklanıp yazılır: sol / sağ boşluk, geri çekme, kapamanın geriliği, L dönüşü,
   ilave kabinde arka / üst / alt boşluk. Yalnız ATANMIŞ parçalar çizilir (boşluksuz yana hayalet dikme konmaz — kafa karıştırıyordu).
   Sahne koordinatı: x = önden bakışta soldan (0..w) · y = alttan · z = ÖN 0, içeri doğru eksi (ray sahnesiyle aynı: ön +z'ye bakar). */
export interface BayStageProps {
  /** hacmin eni · yüksekliği · derinliği */ w: number; h: number; depth: number; cfg: DrawerBayConfig; plan: BayPlan;
  /** seçilen ray + gelecek ölçüler (yoksa çekmece çizilmez) */ drawer: { rail: DrawerRail; est: BayDrawerEstimate; gap: number } | null;
  onPatch: (p: Partial<DrawerBayConfig>) => void;
}
const BAY_C = { part: '#fbd9bd', partLine: '#c2410c', filler: '#fde3cc', front: '#efe5d3', frontLine: '#a8987f' } as const;
type BayLook = DimLook;
/* ÖLÇÜLER — eksenine göre bakışta gösterilir (önden: enine / düşey · yandan: derinlik / düşey · 3B: hepsi). Değer kutuları sahnenin İÇİNDE
   değil iki yandaki sütunlarda durur, ince bir çizgiyle ölçüye bağlanır (Goker, 14 Ara 2026: "yazılar iç içe, kutucukları başka yere koy, çizgiyle
   ayrıştır") — sahnede yalnız ölçü çizgisi kalır. */
type BayDim = StageDim & { patch?: (v: number) => Partial<DrawerBayConfig> };
function bayStageDims({ w, h, depth, cfg, plan }: BayStageProps, look: BayLook, hint: string | null): BayDim[] {
  const cab = cfg.mode === 'cabinet', t = cfg.thickness, ff = cfg.filler === 'front' && (bayFill(cfg, true) !== 'none' || bayFill(cfg, false) !== 'none'), zu = cfg.recess + (ff ? t : 0);
  const cutX = (plan.openL + plan.openR) / 2, side = look === 'side', keepL = cfg.sides !== 'right', Z = (z: number) => -z;
  const has = (left: boolean) => baySideOn(cfg, left);
  const dims: BayDim[] = [];
  const yTop = h;
  if (has(true)) dims.push({ key: 'gapL', label: 'Left gap', value: cfg.gapL, a: [0, yTop, Z(zu)], b: [cfg.gapL, yTop, Z(zu)], off: [0, 60, 0], axis: 'x', patch: v => ({ gapL: v }) });
  if (has(false)) dims.push({ key: 'gapR', label: 'Right gap', value: cfg.gapR, a: [w - cfg.gapR, yTop, Z(zu)], b: [w, yTop, Z(zu)], off: [0, 60, 0], axis: 'x', patch: v => ({ gapR: v }) });
  const xd = side ? (keepL ? Math.min(cutX - 4, plan.openL + 40) : Math.max(cutX + 4, plan.openR - 40)) : plan.openL + (plan.openR - plan.openL) * 0.5;
  dims.push({ key: 'recess', label: cab ? 'Front gap' : 'Set back', value: cfg.recess, a: [xd, 0, 0], b: [xd, 0, Z(cfg.recess)], off: [0, -36, 0], axis: 'z', patch: v => ({ recess: v }) });
  const pz0 = zu, pz1 = depth - (cab ? cfg.backShort : 0);
  dims.push({ key: 'depth', label: 'Depth', value: Math.round((pz1 - pz0) * 10) / 10, a: [xd, 0, Z(pz0)], b: [xd, 0, Z(pz1)], off: [0, -36, 0], axis: 'z', muted: true });
  if (cab) dims.push({ key: 'backShort', label: 'Back gap', value: cfg.backShort, a: [xd, 0, Z(pz1)], b: [xd, 0, Z(depth)], off: [0, -36, 0], axis: 'z', patch: v => ({ backShort: v }) });
  // kapamanın geriliği / L dönüşü: kapamalı yanlardan biri (önce kesitte kalan yan) — değer iki yanda ortak
  const fSide = bayFill(cfg, keepL) !== 'none' ? keepL : !keepL, fG = bayFill(cfg, fSide) !== 'none' ? bayGap(cfg, fSide) : 0, fx = (v: number) => (fSide ? v : w - v);
  if (cfg.filler === 'between' && fG >= 6) dims.push({ key: 'fillerRecess', label: 'Filler back', value: cfg.fillerRecess, a: [fx(fG / 2), yTop, Z(cfg.recess)], b: [fx(fG / 2), yTop, Z(cfg.recess + cfg.fillerRecess)], off: [0, 26, 0], axis: 'z', patch: v => ({ fillerRecess: v }) });
  const ret = plan.parts.find(q => q.key === (keepL ? 'ret-L' : 'ret-R')) ?? plan.parts.find(q => q.key.startsWith('ret-'));
  if (ret) dims.push({ key: 'fillerReturn', label: 'Return', value: cfg.fillerReturn, a: [(ret.x0 + ret.x1) / 2, yTop, Z(ret.z0)], b: [(ret.x0 + ret.x1) / 2, yTop, Z(ret.z0 + cfg.fillerReturn)], off: [0, 44, 0], axis: 'z', patch: v => ({ fillerReturn: v }) });
  if (cab) {
    const xc = side ? (keepL ? Math.min(cutX - 4, plan.openL + 60) : Math.max(cutX + 4, plan.openR - 60)) : (plan.openL + plan.openR) / 2, zc = side ? Z(depth * 0.5) : Z(cfg.recess);
    dims.push({ key: 'gapTop', label: 'Gap above', value: cfg.gapTop, a: [xc, h - cfg.gapTop, zc], b: [xc, h, zc], off: [side ? 0 : 0, 0, side ? 0 : 30], axis: 'y', patch: v => ({ gapTop: v }) });
    dims.push({ key: 'gapBottom', label: 'Gap below', value: cfg.gapBottom, a: [xc, 0, zc], b: [xc, cfg.gapBottom, zc], off: [0, 0, side ? 0 : 30], axis: 'y', patch: v => ({ gapBottom: v }) });
  }
  const beyond = (x: number) => (keepL ? x > cutX + 1 : x < cutX - 1);
  return dims.filter(d => look === '3d' || (look === 'front' ? d.axis !== 'z' : d.axis !== 'x') || hint === d.key).filter(d => !(side && beyond(d.a[0]) && beyond(d.b[0])));
}
/** Ölçü çizgisi (rozetsiz): iki uzatma çizgisi + ölçü çizgisi + uç noktaları; vurguluyken turuncu. */
function DimLine({ d, on }: { d: StageDim; on: boolean }) {
  const p: Vec3 = [d.a[0] + d.off[0], d.a[1] + d.off[1], d.a[2] + d.off[2]], q: Vec3 = [d.b[0] + d.off[0], d.b[1] + d.off[1], d.b[2] + d.off[2]];
  const color = on ? '#ea580c' : d.muted ? '#a8a097' : '#78716c', w = on ? 2.2 : 1.3;
  return (
    <>
      <Line points={[d.a, p]} color={color} lineWidth={1} transparent opacity={0.55} depthTest={false} renderOrder={40} raycast={noRay} />
      <Line points={[d.b, q]} color={color} lineWidth={1} transparent opacity={0.55} depthTest={false} renderOrder={40} raycast={noRay} />
      <Line points={[p, q]} color={color} lineWidth={w} depthTest={false} renderOrder={41} raycast={noRay} />
    </>
  );
}
/** Ölçülerin ekrandaki yeri (her karede; değişince bildirir): kutuların çizgileri buraya gider. */
type DimAnchors = { w: number; h: number; at: Record<string, [number, number, boolean]> };
function DimProbe({ dims, onMove }: { dims: StageDim[]; onMove: (a: DimAnchors) => void }) {
  const camera = useThree(s => s.camera), size = useThree(s => s.size), last = useRef(''), v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    const at: DimAnchors['at'] = {};
    for (const d of dims) {
      v.set((d.a[0] + d.b[0]) / 2 + d.off[0], (d.a[1] + d.b[1]) / 2 + d.off[1], (d.a[2] + d.b[2]) / 2 + d.off[2]).project(camera);
      at[d.key] = [Math.round(((v.x + 1) / 2) * size.width), Math.round(((1 - v.y) / 2) * size.height), v.z < 1 && Math.abs(v.x) < 1.02 && Math.abs(v.y) < 1.02];
    }
    const sig = `${size.width}|${size.height}|${JSON.stringify(at)}`;
    if (sig !== last.current) { last.current = sig; onMove({ w: size.width, h: size.height, at }); }
  });
  return null;
}
function BayStageScene({ w, h, depth, cfg, plan, drawer, look }: BayStageProps & { look: BayLook }) {
  const cab = cfg.mode === 'cabinet', T = 18;
  const cutX = (plan.openL + plan.openR) / 2, side = look === 'side', keepL = cfg.sides !== 'right', see = look === '3d';
  /** Side bakışında açıklığın ortasından kesit: kesitin ötesi çizilmez. */
  const clip = (min: Vec3, max: Vec3): [Vec3, Vec3] | null => {
    if (!side) return [min, max];
    if (keepL ? min[0] >= cutX - 0.01 : max[0] <= cutX + 0.01) return null;
    return keepL ? [min, [Math.min(max[0], cutX), max[1], max[2]]] : [[Math.max(min[0], cutX), min[1], min[2]], max];
  };
  const slab = (key: string, min: Vec3, max: Vec3, color: string, line?: string, opacity = 1) => {
    const c = clip(min, max); if (!c) return null;
    return <StageSlab key={key} min={c[0]} max={c[1]} color={color} line={line} opacity={opacity} />;
  };
  const Z = (z: number) => -z;   // hacmin önünden içeri → sahne z
  // çekmece önleri (plan sınırları arasında, üst üste)
  const n = Math.max(1, cfg.count), fh = (plan.yHi - plan.yLo) / n, fz0 = Z(cfg.recess + BAY_FRONT_T), fz1 = Z(cfg.recess);
  const rp = useMemo(() => (drawer?.est.length ? railProfileNow(drawer.rail, drawer.est.length, drawer.rail) : null), [drawer?.rail, drawer?.est.length]);
  const railMats = useMemo(() => {
    if (!drawer?.est.length) return [];
    const z0 = Z(cfg.recess + BAY_FRONT_T + drawer.est.setback), out: THREE.Matrix4[] = [];
    for (let i = 0; i < n; i++) {
      const y = plan.yLo + i * fh + drawer.gap;
      out.push(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)).setPosition(plan.openL, y, z0));
      if (!side || !keepL) out.push(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)).setPosition(plan.openR, y, z0));
      if (side && !keepL) out.splice(out.length - 2, 1);
    }
    return out;
  }, [drawer, n, fh, plan.yLo, plan.openL, plan.openR, cfg.recess, side, keepL]);
  const partFill = (key: string) => (key.startsWith('fil') || key.startsWith('ret') ? BAY_C.filler : BAY_C.part);

  return (
    <>
      <ambientLight intensity={1.55} />
      <hemisphereLight args={['#ffffff', '#cfc7ba', 0.75]} />
      <directionalLight position={[0.5, 0.9, 1.3]} intensity={0.95} />
      <directionalLight position={[1.4, 0.5, -0.4]} intensity={0.6} />
      {/* dolap: iki yan · alt · arka (üst çizilmez: içi görünsün) */}
      {/* 3B'de kameraya yakın yan saydam: içi görünsün */}
      {slab('cabL', [-T, -T, Z(depth)], [0, h + T, 0], RS.cab, RS.cabLine, see && !keepL ? 0.16 : 1)}
      {slab('cabR', [w, -T, Z(depth)], [w + T, h + T, 0], RS.cab, RS.cabLine, see && keepL ? 0.16 : 1)}
      {slab('cabB', [0, -T, Z(depth)], [w, 0, 0], RS.cab, RS.cabLine)}
      {slab('cabBack', [-T, -T, Z(depth + 8)], [w + T, h + T, Z(depth)], RS.cabBack, '#cfc6b8')}
      {/* bölmenin parçaları */}
      {plan.parts.map(q => slab(q.key, [q.x0, q.y0, Z(q.z1)], [q.x1, q.y1, Z(q.z0)], partFill(q.key), BAY_C.partLine))}
      {/* çekmece önleri + kasalar */}
      {Array.from({ length: n }, (_, i) => {
        // OVERLAY: ön dikmenin (ilave kabinin yanının / altının / üstünün) kenarına basar — kapak boşluğu (3) kadar içeride biter
        const y0 = plan.yLo + i * fh, ov = cfg.front === 'overlay', cov = cfg.thickness - 3;
        const fx0 = ov && plan.openL > 0.5 ? plan.openL - cov : plan.openL + 2, fx1 = ov && plan.openR < w - 0.5 ? plan.openR + cov : plan.openR - 2;
        const fy0 = ov && cab && i === 0 ? y0 - cov : y0 + 2, fy1 = ov && cab && i === n - 1 ? y0 + fh + cov : y0 + fh - 2;
        const est = drawer?.est, by0 = y0 + (drawer ? drawer.gap + est!.lift : 0);
        return (
          <React.Fragment key={`dr${i}`}>
            {slab(`front${i}`, [fx0, fy0, fz0], [fx1, fy1, fz1], BAY_C.front, BAY_C.frontLine, see ? 0.42 : 1)}
            {est?.boxDepth ? slab(`box${i}`, [plan.openL + 13, by0, fz0 - est.boxDepth], [plan.openR - 13, by0 + Math.min(est.boxH, fh - 8), fz0], RS.box, RS.boxLine, side ? 0.35 : 0.85) : null}
          </React.Fragment>
        );
      })}
      {rp && railMats.map((m, k) => (
        <group key={`rail${k}`} matrix={m} matrixAutoUpdate={false}>
          {(['member', 'slide', 'side', 'extra'] as const).map(tone => rp.tones[tone] && (
            <mesh key={tone} geometry={rp.tones[tone]!} raycast={noRay}><MetalMat kind={tone === 'member' ? 'galv' : tone === 'slide' ? 'runner' : tone === 'side' ? 'coat' : 'plastic'} side={THREE.DoubleSide} /></mesh>
          ))}
        </group>
      ))}
      {/* parça adları (ölçülerin üstüne binmesin diye parçanın ön kenarında, orta yükseklikte) */}
      {look !== 'side' && (cab ? <StageTag at={[(plan.openL + plan.openR) / 2, plan.yHi + 16, Z(cfg.recess)]} text="extra cabinet" color={BAY_C.partLine} />
        : plan.parts.filter(q => q.key.startsWith('up-')).map(q => <StageTag key={`t-${q.key}`} at={[(q.x0 + q.x1) / 2, h * 0.35, Z(q.z0) + 4]} text="upright" color={BAY_C.partLine} />))}
    </>
  );
}
/** Ölçü kutusu (yan sütunda): adı + değeri; tık → yaz, Enter / dışarı tık = onay, Esc = vazgeç. Değer DOM'da durur (denetimsiz giriş). */
function DimValueBox({ tag, d, on, onHover, onCommit }: { tag: string; d: StageDim; on: boolean; onHover: (h: boolean) => void; onCommit?: (v: number) => void }) {
  const [edit, setEdit] = useState(false), field = useRef<HTMLInputElement | null>(null), dropped = useRef(false);
  const shown = String(Math.round(d.value * 10) / 10);
  const commit = () => {
    const raw = field.current?.value; if (!edit || raw == null || dropped.current) return;
    setEdit(false);
    const n = Number(raw.replace(',', '.'));
    if (onCommit && raw.trim() !== '' && Number.isFinite(n)) onCommit(Math.max(d.min ?? 0, Math.min(d.max ?? 1500, n)));
  };
  return (
    <div {...{ [`data-${tag}-value`]: d.key }} data-on={on ? '' : undefined} onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)}
      onClick={e => { stop(e); if (onCommit && !edit) { dropped.current = false; setEdit(true); } }} title={`${d.title ?? d.label}${onCommit ? ' — click to type a value' : ' (follows the other sizes)'}`}
      className={`h-[26px] w-full pl-2 pr-1.5 rounded-[7px] flex items-center gap-1.5 transition-colors ${onCommit ? 'cursor-text' : 'cursor-default'} ${on
        ? 'bg-[#fff4ec] ring-[1.5px] ring-[#ef8f50] shadow-[0_3px_10px_-4px_rgba(234,88,12,0.5)]' : d.muted ? 'bg-[#faf8f5] ring-1 ring-[#e9e4dd]' : 'bg-white ring-1 ring-[#ddd6cc] shadow-[0_1px_3px_rgba(40,30,20,0.08)]'}`}
      style={{ fontFamily: UI_FONT }}>
      <span className={`min-w-0 flex-1 truncate text-[10.5px] font-medium ${on ? 'text-[#9a3412]' : 'text-stone-500'}`}>{d.label}</span>
      {edit ? (
        <input ref={field} autoFocus defaultValue={shown} inputMode="decimal" onFocus={e => e.currentTarget.select()} onBlur={commit}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') commit(); else if (e.key === 'Escape') { dropped.current = true; setEdit(false); } }}
          className="w-[40px] h-[18px] rounded-[4px] bg-[#fff1e6] text-right text-[11.5px] font-semibold text-[#9a3412] tabular-nums outline-none px-1" />
      ) : <span className={`shrink-0 text-[11.5px] font-semibold tabular-nums ${d.muted ? 'text-stone-400' : on ? 'text-[#9a3412]' : 'text-stone-800'}`}>{shown}</span>}
    </div>
  );
}
/** ÖLÇÜLÜ SAHNE KABUĞU (iç çekmece · hızlı gövde ortak): [ölçü sütunu] [tuval: Front · Side · 3D + yön küpü] [ölçü sütunu]. Kutular ölçünün
 *  ekrandaki yüksekliğine göre sıralanır, üst üste binmez; her kutudan ölçüsüne ince bir çizgi gider (üzerine gelince ikisi birlikte turuncu).
 *  Sahnenin içeriği (ışık, parçalar) `children`; ölçü çizgilerini ve kutuları kabuk çizer. `card` = tuvalin üstüne binen kart (seçili parçanın
 *  seçenekleri): kart açılınca kadraj onun altına iner. */
const BAY_COL = 118, BAY_BOX_H = 26, BAY_BOX_GAP = 6, CARD_TOP = 38;
/** Kamera (Goker, 14 Ara 2026: "pan yapamayayım, bir yere kadar uzaklaştırabileyim, temsili küp tam fokuslansın, maksimum oranda sığsın" ·
 *  akşam: "kamerayı döndüremiyorum"): kaydırma YOK, sol sürükle döndürür; dolap + görünen ölçü çizgileri ekrana TAM sığar (üstte bakış
 *  düğmeleri, altta kip yazısı payı); tekerlek en çok 1.5 kat uzaklaştırır. */
const BAY_FIT: StageFit = { inset: { t: 42, b: 30, l: 10, r: 10 }, zoom: [0.3, 1.5] };
export type DimLook = 'front' | 'side' | '3d';
export interface StageDim { key: string; label: string; value: number; a: Vec3; b: Vec3; off: Vec3; axis: 'x' | 'y' | 'z'; muted?: boolean; /** yazılan değerin sınırı (yoksa 0 … 1500) */ min?: number; max?: number; /** kutunun ipucu (yoksa adı) */ title?: string }
function DimStage<D extends StageDim>({ tag, look, onLook, lookTitle, view, viewKey, refitKey = '', R, cam, dims, hint, onHint, commitOf, leftFirst, card, onMiss, cursor, fit: fit0 = BAY_FIT, children }: {
  /** öznitelik öneki: data-<tag>-stage-3d · -look · -value · -leaders */ tag: string; look: DimLook; onLook: (l: DimLook) => void; lookTitle: Record<DimLook, string>;
  view: StageView; viewKey: string; /** bkz. StageRig.refitKey */ refitKey?: string; R: number; /** kameranın ilk yeri */ cam: Vec3; dims: D[]; hint: string | null; onHint: (k: string | null) => void;
  /** ölçü yazılabiliyorsa onay işlevi */ commitOf: (d: D) => ((v: number) => void) | undefined; /** ekrandaki yeri henüz bilinmeyen ölçü sol sütunda mı */ leftFirst?: (d: D) => boolean;
  card?: React.ReactNode; /** boşluğa tık */ onMiss?: () => void; cursor?: string; /** kadraj payları (yoksa iç çekmeceninki) */ fit?: StageFit; children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null), rig = useRef<StageRigApi | null>(null), cardRef = useRef<HTMLDivElement>(null);
  const [ortho, setOrtho] = useState(false), [anchors, setAnchors] = useState<DimAnchors | null>(null), [cardH, setCardH] = useState(0);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const onWheel = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  // Kartın boyu ölçülür: kadraj kartın altında kalan alana sığar (kart dolabı örtmez).
  const hasCard = !!card;
  useLayoutEffect(() => {
    const el = cardRef.current; if (!el) { setCardH(0); return; }
    const read = () => setCardH(Math.round(el.offsetHeight));
    read();
    const ro = new ResizeObserver(read); ro.observe(el);
    return () => ro.disconnect();
  }, [hasCard]);
  const fit = useMemo<StageFit>(() => (cardH ? { ...fit0, inset: { ...fit0.inset, t: CARD_TOP + cardH + 12 } } : fit0), [cardH, fit0]);
  const BTN = 'h-[24px] px-2 rounded-[6px] text-[11px] font-semibold flex items-center gap-1 transition-colors';
  /* KUTU YERLEŞİMİ: ölçünün ekrandaki x'i tuvalin sol yarısındaysa sol sütun, değilse sağ; sütunda ölçünün y'sine göre sıralı, çakışmayacak kadar aralı. */
  const H = anchors?.h ?? 0, CW = anchors?.w ?? 0;
  const place = (left: boolean) => {
    const list = dims.map(d => ({ d, a: anchors?.at[d.key] })).filter(x => (x.a ? x.a[0] < CW / 2 : !!leftFirst?.(x.d)) === left)
      .sort((x, y) => (x.a?.[1] ?? 0) - (y.a?.[1] ?? 0));
    const out = list.map(x => ({ ...x, y: 0 }));
    let prev = (cardH ? CARD_TOP + cardH : 0) + 6 - BAY_BOX_GAP;   // kart açıksa kutular onun altından başlar
    for (const o of out) { o.y = Math.max((o.a?.[1] ?? 0) - BAY_BOX_H / 2, prev + BAY_BOX_GAP); prev = o.y + BAY_BOX_H; }
    let next = H - 6 + BAY_BOX_GAP;
    for (let i = out.length - 1; i >= 0; i--) { out[i].y = Math.min(out[i].y, next - BAY_BOX_GAP - BAY_BOX_H); next = out[i].y; }
    return out;
  };
  const cols = anchors ? { l: place(true), r: place(false) } : { l: [], r: [] };
  return (
    <div ref={box} onContextMenu={e => e.preventDefault()} className="relative w-full h-full rounded-[9px] overflow-hidden ring-1 ring-[#ddd6cc] flex"
      style={{ background: 'linear-gradient(180deg,#fdfcfa 0%,#f4f0e9 100%)', overscrollBehavior: 'contain' }} {...{ [`data-${tag}-stage-3d`]: '' }} data-look={look}>
      <div className="shrink-0" style={{ width: BAY_COL }} />
      <div className="relative min-w-0 flex-1" style={cursor ? { cursor } : undefined}>
        <Canvas flat frameloop="demand" dpr={[1, 2]} camera={{ position: cam, fov: STAGE_FOV, near: 1, far: 60000 }} gl={{ antialias: true, alpha: true }} style={{ touchAction: 'none' }} onPointerMissed={onMiss}>
          <FrameDriver />
          <StageRig api={rig} view={view} viewKey={viewKey} refitKey={`${refitKey}|${Math.round(cardH / 8)}`} R={R} onOrtho={setOrtho} fit={fit} />
          {children}
          {/* ölçü çizgileri (değerleri yandaki kutularda) */}
          {dims.map(d => <DimLine key={d.key} d={d} on={hint === d.key} />)}
          <DimProbe dims={dims} onMove={setAnchors} />
          <OrbitControls makeDefault enablePan={false} enableDamping={false} rotateSpeed={0.6}
            mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }} />
          <GizmoHelper alignment="bottom-right" margin={[52, 56]}>
            <group scale={30}><ViewCube onSnap={dir => rig.current?.snap(dir)} /></group>
          </GizmoHelper>
        </Canvas>
        <div className="absolute left-1/2 -translate-x-1/2 top-2 flex items-center gap-1.5" style={{ fontFamily: UI_FONT }} onClick={stop}>
          <div className="flex items-center p-[2px] rounded-[8px] bg-white/95 ring-1 ring-[#ddd6cc] shadow-[0_1px_3px_rgba(40,30,20,0.08)]" data-stage-looks>
            {([['front', 'Front'], ['side', 'Side'], ['3d', '3D']] as const).map(([k, label]) => (
              <button key={k} type="button" {...{ [`data-${tag}-look`]: k }} aria-pressed={look === k} onClick={e => { stop(e); onLook(k); }} title={lookTitle[k]}
                className={`${BTN} ${look === k ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold' : 'text-stone-600 hover:bg-[#f1ede6] hover:text-stone-900'}`}>{label}</button>
            ))}
          </div>
        </div>
        <div className="absolute left-2 bottom-2 flex items-center" style={HUD} title="Drag to turn · wheel to zoom · click a size box to type it">
          <span className="h-[18px] px-1.5 rounded-full bg-white/90 ring-1 ring-[#e3ddd4] font-semibold text-stone-500 flex items-center">{ortho ? 'Orthographic' : 'Perspective'}</span>
        </div>
      </div>
      <div className="shrink-0" style={{ width: BAY_COL }} />
      {/* çizgiler: kutunun iç kenarından kısa bir yatay çıkış, sonra ölçünün ortasına; ucunda nokta */}
      <svg className="absolute inset-0 pointer-events-none" width="100%" height="100%" {...{ [`data-${tag}-leaders`]: '' }}>
        {(['l', 'r'] as const).flatMap(c => cols[c].map(({ d, a, y }) => {
          if (!a || !a[2]) return null;
          const on = hint === d.key, x0 = c === 'l' ? BAY_COL - 4 : BAY_COL + CW + 4, x1 = c === 'l' ? x0 + 10 : x0 - 10, yc = y + BAY_BOX_H / 2, ax = BAY_COL + a[0], ay = a[1];
          return (
            <g key={d.key} opacity={on ? 1 : 0.85}>
              <polyline points={`${x0},${yc} ${x1},${yc} ${ax},${ay}`} fill="none" stroke={on ? '#ea580c' : '#b8afa3'} strokeWidth={on ? 1.6 : 1} />
              <circle cx={ax} cy={ay} r={on ? 3.4 : 2.6} fill={on ? '#ea580c' : '#fff'} stroke={on ? '#ea580c' : '#8f877c'} strokeWidth={1.2} />
            </g>
          );
        }))}
      </svg>
      {(['l', 'r'] as const).flatMap(c => cols[c].map(({ d, y }) => (
        <div key={d.key} className="absolute" style={{ top: y, left: c === 'l' ? 6 : undefined, right: c === 'r' ? 6 : undefined, width: BAY_COL - 10, transition: 'top 120ms ease-out' }}>
          <DimValueBox tag={tag} d={d} on={hint === d.key} onHover={v => onHint(v ? d.key : null)} onCommit={commitOf(d)} />
        </div>
      )))}
      {/* seçili parçanın kartı: bakış düğmelerinin altında, sahnenin tam eninde */}
      {card && <div ref={cardRef} className="yago-pop absolute rounded-[10px] bg-white ring-1 ring-[#d9d2c7] shadow-[0_14px_30px_-16px_rgba(40,30,20,0.40)] p-1.5" style={{ left: 6, right: 6, top: CARD_TOP, fontFamily: UI_FONT }}
        {...{ [`data-${tag}-card`]: '' }} onClick={stop} onPointerDown={stop}>{card}</div>}
    </div>
  );
}
/** İÇ ÇEKMECE SAHNESİ (kabuk: DimStage). */
const BAY_LOOK_TITLE: Record<DimLook, string> = { front: 'Seen from the front — orthographic', side: 'Cut through the middle of the drawers, seen from the side', '3d': 'Turn it in 3D — drag with the left button' };
export function BayStage(props: BayStageProps) {
  const { w, h, depth, plan } = props;
  const [look, setLook] = useState<BayLook>('3d'), [n, setN] = useState(0), [hint, setHint] = useState<string | null>(null);
  const dims = bayStageDims(props, look, hint);
  const cutX = (plan.openL + plan.openR) / 2;
  // Sığacak noktalar: dolabın dış köşeleri (yanlar · alt · arka, BayStageScene ile aynı) + görünen ölçü çizgilerinin uçları.
  const T = 18, pts: Vec3[] = [];
  for (let i = 0; i < 8; i++) pts.push([i & 1 ? w + T : -T, i & 2 ? h + T : -T, i & 4 ? -(depth + 8) : 0]);
  for (const d of dims) for (const q of [d.a, d.b]) pts.push(q, [q[0] + d.off[0], q[1] + d.off[1], q[2] + d.off[2]]);
  const view: StageView = look === 'front' ? { dir: [0, 0, 1], min: [-70, -70, 0], max: [w + 70, h + 80, 0], ortho: true, pts }
    : look === 'side' ? { dir: [props.cfg.sides === 'right' ? -1 : 1, 0, 0], min: [cutX, -80, -depth - 30], max: [cutX, h + 80, 130], ortho: true, pts }
      : { dir: [props.cfg.sides === 'right' ? -0.62 : 0.62, 0.55, 1], min: [-30, -40, -depth], max: [w + 30, h + 60, 60], ortho: false, pts };
  const viewKey = `${look}|${n}|${Math.round(w)}|${Math.round(h)}|${Math.round(depth)}|${props.cfg.sides === 'right'}`;
  return (
    <DimStage tag="bay" look={look} onLook={k => { setLook(k); setN(x => x + 1); }} lookTitle={BAY_LOOK_TITLE} view={view} viewKey={viewKey} R={Math.max(400, w, h, depth)} cam={[w, h, depth * 1.6]}
      dims={dims} hint={hint} onHint={setHint} commitOf={d => (d.patch ? v => props.onPatch(d.patch!(v)) : undefined)} leftFirst={d => d.key.endsWith('L') || d.key === 'recess'}>
      <BayStageScene {...props} look={look} />
    </DimStage>
  );
}

/* ═════════════════════════════════ HIZLI GÖVDE SAHNESİ (Assembly › QuickBodyPanel) ═════════════════════════════════
   Goker, 25 Ara 2026: "hızlı gövde arayüzünü iç çekmece gibi dinamik yap; değişiklikleri onun üzerinden yapayım — aynı ayarlar, görsel, sade".
   Dolabın kurulacak hali 3B: yanlar · üst / alt panel ya da traverse'ler · baza · ayaklar · arkalık (kutular Assembly.miniCabinetModel `real`:
   kenar çubuğundaki eski çizimle AYNI kural, gerçek ölçüde). Ölçüler iki yandaki kutularda, tıklanıp yazılır. Parçaya tık = seç (panel → uçları,
   traverse → tipi + ölçüsü); boş traverse yuvasında "+", dört ön köşede birleşim rozeti (tık = değiştir). Parça değişince eski yerinden yenisine
   KAYAR. Side = dolabın ortasından kesit. Sahne koordinatı: x soldan (0..W) · y alttan · z = ÖN 0, içeri eksi. */
const QB_C: Record<QuickStagePart['kind'], [string, string]> = {
  side: ['#ece6dc', '#7c736a'], panel: ['#e3d8c6', '#7c736a'], rail: ['#e6c294', '#a0703f'], back: ['#dcd4c7', '#a59c8f'], plinth: ['#c2bbb2', '#7c736a'], ghost: ['#f1c88f', '#c99a66'],
};
const QB_SEL: [string, string] = ['#fdba74', '#c2410c'], QB_HOT: [string, string] = ['#fde2c4', '#ea8a3c'];
/** köşe rozetleri dolabın dışında durur: yanlarda onlara pay */
const QB_FIT: StageFit = { inset: { t: 46, b: 34, l: 38, r: 38 }, zoom: [0.3, 1.5] };
const QB_LOOK_TITLE: Record<DimLook, string> = { front: 'Seen from the front — orthographic', side: 'Cut through the middle of the cabinet, seen from the side', '3d': 'Turn it in 3D — drag with the left button' };
export function QuickBodyStage({ W, H, D, parts, legs, dimsFor, sel, onSel, corners, onCorner, card }: QuickStageProps) {
  const [look, setLook] = useState<DimLook>('3d'), [n, setN] = useState(0), [hint, setHint] = useState<string | null>(null), [hot, setHot] = useState<string | null>(null);
  const dims = dimsFor(look), side = look === 'side', cutX = W / 2;
  /** Side bakışında dolabın ortasından kesit: kesitin ötesi (kameraya yakın yarı) çizilmez. */
  const clip = (min: Vec3, max: Vec3): StageBox | null => (!side ? { min, max } : min[0] >= cutX - 0.01 ? null : { min, max: [Math.min(max[0], cutX), max[1], max[2]] });
  const zBack = Math.min(-D, ...parts.map(p => p.min[2])), pts: Vec3[] = [];
  for (let i = 0; i < 8; i++) pts.push([i & 1 ? W : 0, i & 2 ? H : 0, i & 4 ? zBack : 0]);
  for (const d of dims) for (const q of [d.a, d.b]) pts.push(q, [q[0] + d.off[0], q[1] + d.off[1], q[2] + d.off[2]]);
  const view: StageView = look === 'front' ? { dir: [0, 0, 1], min: [-40, -40, 0], max: [W + 40, H + 40, 0], ortho: true, pts }
    : side ? { dir: [1, 0, 0], min: [cutX, -40, zBack - 30], max: [cutX, H + 40, 60], ortho: true, pts }
      : { dir: [0.62, 0.5, 1], min: [-30, -30, zBack], max: [W + 30, H + 40, 40], ortho: false, pts };
  const viewKey = `${look}|${n}|${Math.round(W)}|${Math.round(H)}|${Math.round(D)}`;
  const R = Math.max(400, W, H, D);
  return (
    <DimStage tag="qb" look={look} onLook={k => { setLook(k); setN(x => x + 1); }} lookTitle={QB_LOOK_TITLE} view={view} viewKey={viewKey} refitKey={dims.map(d => d.key).join()} R={R} cam={[W, H, D * 1.6]}
      dims={dims} hint={hint} onHint={setHint} commitOf={d => d.set} leftFirst={d => d.axis === 'y'} card={card} onMiss={() => onSel(null)} cursor={hot ? 'pointer' : undefined} fit={QB_FIT}>
      <ambientLight intensity={1.5} />
      <hemisphereLight args={['#ffffff', '#cfc7ba', 0.8]} />
      <directionalLight position={[0.5, 0.9, 1.3]} intensity={0.95} />
      <directionalLight position={[1.4, 0.5, -0.4]} intensity={0.55} />
      {/* zemin: taban tipi (düz · ayaklı · bazalı) ilk bakışta okunsun */}
      <StageSlab min={[-70, -6, zBack - 70]} max={[W + 70, 0, 70]} color="#f1ede6" line="#d8d0c4" />
      {parts.map(p => {
        const c = clip(p.min, p.max); if (!c) return null;
        const on = sel === p.key, hov = !on && hot === p.key && !!p.pick, ghost = p.kind === 'ghost';
        const [fill, line] = on || p.preview ? QB_SEL : hov ? QB_HOT : QB_C[p.kind];
        return <NotchSlab key={p.key} box={c} color={fill} line={line} lineWidth={on ? 1.5 : ghost ? 0.9 : 1.1} opacity={p.preview ? 0.7 : ghost ? (on ? 0.5 : hov ? 0.4 : 0.22) : p.soft ? 0.22 : 1}
          onPick={p.pick ? () => onSel(on ? null : p.key) : undefined} onHover={p.pick ? h => setHot(cur => (h ? p.key : cur === p.key ? null : cur)) : undefined} />;
      })}
      {legs.filter(l => !side || l.x < cutX).map((l, i) => (
        <mesh key={`leg${i}`} position={[l.x, l.h / 2, l.z]} raycast={noRay}><cylinderGeometry args={[l.d / 2, l.d / 2, l.h, 22]} /><meshStandardMaterial color="#6b6460" roughness={0.7} metalness={0.05} /></mesh>
      ))}
      {/* boş traverse yuvası: "+" (tık → tipini seç) */}
      {parts.filter(p => p.kind === 'ghost' && !p.preview).map(p => {
        const c = clip(p.min, p.max); if (!c) return null;
        const on = sel === p.key;
        return (
          <Html key={`add-${p.key}`} position={[(c.min[0] + c.max[0]) / 2, (c.min[1] + c.max[1]) / 2, (c.min[2] + c.max[2]) / 2]} center zIndexRange={[20, 30]}>
            <button type="button" data-qb-add={p.key} aria-pressed={on} title="No traverse here — click to add one" onClick={e => { stop(e); onSel(on ? null : p.key); }} style={{ fontFamily: UI_FONT }}
              className={`w-[24px] h-[24px] rounded-full text-[16px] font-bold leading-none flex items-center justify-center shadow-[0_1px_5px_-1px_rgba(40,30,20,0.45)] ring-[1.5px] transition-colors ${on ? 'bg-[#ea580c] text-white ring-white' : 'bg-white text-[#c2410c] ring-[#e9c9a6] hover:bg-[#fff4ec]'}`}>+</button>
          </Html>
        );
      })}
      {/* köşe birleşimleri: dört ön köşede rozet (geçen parça koyu) — tık iki parçanın yerini değiştirir */}
      {!side && corners.map(c => (
        <Html key={`c-${c.key}`} position={c.at} center zIndexRange={[20, 30]}>
          <button type="button" data-qb-corner={c.key} aria-disabled={c.locked} title={c.title} onClick={e => { stop(e); if (!c.locked) onCorner(c.key); }}
            style={{ transform: `translate(${c.key[1] === 'l' ? -18 : 18}px, ${c.key[0] === 't' ? -13 : 13}px)` }}
            className={`w-[32px] h-[26px] rounded-[7px] flex items-center justify-center bg-white ring-1 shadow-[0_1px_5px_-1px_rgba(40,30,20,0.4)] transition-colors ${c.locked ? 'ring-[#e6e0d6] cursor-default opacity-80' : 'ring-[#c9c0b3] hover:ring-[#ea580c] hover:bg-[#fff4ec]'}`}>{c.glyph}</button>
        </Html>
      ))}
    </DimStage>
  );
}

/* ═════════════════════════════════ KERTİK SAHNESİ (Assembly › NotchCard) ═════════════════════════════════
   Goker, 24 Ara 2026: "çekmece rayı, ayak ve ilave kabin gibi dinamik, tek bakışta anlaşılır" — kullanıcı okumaz, GÖRÜR: dolabın kendisi 3B,
   kolon / kiriş gri, kertik panelleri turuncu. Kamera sorulan yere uçar (NotchStep), seçenek üzerine gelince / tıklanınca parçalar yeni yerine
   KAYAR (NotchService.notchPlannedParts: motorla aynı kural); motor bitince gerçek kutular çizilir. Parçaya dokunmak onu seçer.
   Sahne koordinatı: gövde-yerel, ön hep +z'ye çevrilmiş. */
export type NotchStep = 'parts' | 'corner' | 'ends' | 'gap';
export interface NotchStageProps {
  shape: Shape; /** gösterilecek hal (önizlenen / uygulanmakta olan seçim dahil) */ notch: NotchInfo; /** henüz gövdeye uygulanmadı → hesaplanan kutular */ planned: boolean;
  step: NotchStep; sel: NotchFaceKey | null; onSel: (k: NotchFaceKey) => void; onGap: (v: number) => void; /** seçili parçanın ucundaki uzatma sahnedeki rozetten yazıldı */ onExt: (side: NotchEndSide, v: number) => void;
}
const NS = { cab: '#f4ecdc', line: '#8d8171', hot: '#e3c08c', wall: '#cdc8bf', wallLine: '#837b70', panel: '#fb923c', panelSel: '#ee6c1a', soft: '#fdd3ae', panelLine: '#9a3412', back: '#fff0e2' } as const;
type StageBox = { min: Vec3; max: Vec3 };
const UNIT_EDGES: Vec3[] = (() => {
  const c = (i: number): Vec3 => [i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5];
  return [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7].map(c);
})();
/** Kertik / hızlı gövde parçası: kutusu değişince eski halinden yenisine kayar (220 ms). `opacity` < 1 = hayalet (boş yuva, içi görünsün diye
 *  saydamlaşan panel); `onHover` = fare üzerinde (tıklanır parça vurgulanır). */
function NotchSlab({ box, color, line, onPick, onHover, opacity = 1, lineWidth = 1.8 }: { box: StageBox; color: string; line: string; onPick?: () => void; onHover?: (h: boolean) => void; opacity?: number; lineWidth?: number }) {
  const ref = useRef<THREE.Group>(null), invalidate = useThree(s => s.invalidate), move = useRef<{ t0: number; from: number[]; to: number[] } | null>(null), now = useRef<number[] | null>(null);
  const put = (v: number[]) => {
    now.current = v;
    ref.current?.position.set((v[0] + v[3]) / 2, (v[1] + v[4]) / 2, (v[2] + v[5]) / 2);
    ref.current?.scale.set(Math.max(0.1, v[3] - v[0]), Math.max(0.1, v[4] - v[1]), Math.max(0.1, v[5] - v[2]));
  };
  const key = [...box.min, ...box.max].map(round1).join(',');
  useLayoutEffect(() => {
    const to = [...box.min, ...box.max];
    if (!now.current) put(to); else move.current = { t0: performance.now(), from: now.current, to };
    invalidate();
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  useFrame(() => {
    const m = move.current; if (!m) return;
    const t = Math.min(1, (performance.now() - m.t0) / 220), e = t * t * (3 - 2 * t);
    put(m.from.map((q, i) => q + (m.to[i] - q) * e));
    if (t >= 1) move.current = null; else invalidate();
  });
  return (
    <group ref={ref}>
      <mesh raycast={onPick ? undefined : noRay} renderOrder={opacity < 1 ? 4 : 0} onClick={onPick ? e => { if (e.delta > 5) return; e.stopPropagation(); onPick(); } : undefined}
        onPointerOver={onHover ? e => { e.stopPropagation(); onHover(true); } : undefined} onPointerOut={onHover ? () => onHover(false) : undefined}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial key={opacity < 1 ? 'ghost' : 'solid'} color={color} roughness={0.85} metalness={0} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />
      </mesh>
      <Line points={UNIT_EDGES} segments color={line} lineWidth={lineWidth} transparent={opacity < 1} opacity={opacity < 1 ? Math.min(1, opacity * 3) : 1} raycast={noRay} />
    </group>
  );
}
/** Dolabın kendi paneli (gerçek ağ; delikler çizilmez). */
function NotchCabPanel({ geo, color, ghost }: { geo: THREE.BufferGeometry; color: string; ghost: boolean }) {
  return (
    <>
      <mesh geometry={geo} raycast={noRay} renderOrder={ghost ? 4 : 0}>
        <meshStandardMaterial key={ghost ? 'ghost' : 'solid'} color={color} roughness={0.95} metalness={0} side={THREE.DoubleSide} transparent={ghost} opacity={ghost ? 0.1 : 1} depthWrite={!ghost} polygonOffset polygonOffsetFactor={2} polygonOffsetUnits={2} />
      </mesh>
      <EdgeLines geo={geo} angle={20} color={NS.line} width={ghost ? 1 : 1.3} opacity={ghost ? 0.4 : 1} />
    </>
  );
}
export function NotchStage({ shape, notch: n, planned, step, sel, onSel, onGap, onExt }: NotchStageProps) {
  const { shapes, virtualFaces, backGroups } = useStoreFields('shapes', 'virtualFaces', 'backGroups');
  const box = useRef<HTMLDivElement>(null), rig = useRef<StageRigApi | null>(null), [, setOrtho] = useState(false);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const onWheel = (e: WheelEvent) => e.preventDefault();
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  const facing = bodyFrontAxis(shape).facing, [tight, setTight] = useState(() => window.innerHeight < 780);
  useEffect(() => listen(window, { resize: () => setTight(window.innerHeight < 780) }), []);
  const M = useMemo(() => {
    const ex = toFacing({ x: 1, y: 0 }, facing), ez = toFacing({ x: 0, y: 1 }, facing);
    return new THREE.Matrix4().makeBasis(new THREE.Vector3(ex.x, 0, ex.y), new THREE.Vector3(0, 1, 0), new THREE.Vector3(ez.x, 0, ez.y));
  }, [facing]);
  const st = (min: ArrayLike<number>, max: ArrayLike<number>): StageBox => {
    const b = new THREE.Box3(new THREE.Vector3(min[0], min[1], min[2]), new THREE.Vector3(max[0], max[1], max[2])).applyMatrix4(M);
    return { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
  };
  const P = shape.parameters, body = st([0, 0, 0], [P.width || 1, P.height || 1, P.depth || 1]), beam = !n.faces.some(f => f.plane === 'side');
  const void0 = notchStateOf(shape.parameters).voids.find(v => v.id === n.id), raw = void0 ? st(void0.min, void0.max) : null, cut = st(n.box.min.map(q => Math.max(0, q)), n.box.max.map((q, a) => Math.min([P.width, P.height, P.depth][a], q)));
  const mid = (b: StageBox, a: 0 | 1 | 2) => (b.min[a] + b.max[a]) / 2;
  // Kamera, kolonun uzağındaki yandan bakar: kertiğin yan paneli görünsün.
  const right = beam || mid(cut, 0) <= mid(body, 0) ? 1 : -1;

  /* KERTİK PARÇALARI: uygulanmış haldeyse gerçek kutular, önizlemede hesaplanan. */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const parts = useMemo(() => { const real = planned ? [] : notchRealParts(shape.id, n); return real.length === n.faces.length ? real : notchPlannedParts(shape, n); }, [shape, n, planned, shapes, virtualFaces, backGroups]);
  const boxes = parts.map(p => ({ ...p, box: st(p.min, p.max) })), order = notchPassOrder(n);

  /* DOLABIN PANELLERİ: gerçek ağları. Görüşü kapatan (üst · kameraya yakın yan · ön kayıt / baza · raf) saydam ya da gizli. */
  const cab = useMemo(() => childPanelsOf(shape.id, shapes).flatMap(p => {
    const vf = virtualFaces.find(f => f.id === p.parameters?.virtualFaceId), geo = outlineGeometry(p) ?? p.geometry;
    if (!vf || !geo || vf.notch || vf.doorGroupId || backGroups.some(g => !!g.notchKey && g.memberVfIds.includes(vf.id))) return [];
    geo.computeBoundingBox();
    const b = st(geo.boundingBox!.min.toArray(), geo.boundingBox!.max.toArray()), ext = [0, 1, 2].map(a => b.max[a] - b.min[a]), thin = ext.indexOf(Math.min(...ext));
    return [{ id: p.id, geo, b, thin, part: String(vf.quickBody ?? ''), inner: !!vf.interior && !vf.backGroupId }];
  }), [shape.id, shapes, virtualFaces, backGroups, M]);   // eslint-disable-line react-hooks/exhaustive-deps
  /** Köşe: kesişen iki kertik paneli ve onlara dik bakış ekseni (0 yan · 1 üst · 2 ön). */
  const pair = (() => {
    const L = order.filter(f => f.mode === 'panel');
    for (const a of L) for (const b of L) if (a.axis !== b.axis && (a.plane === 'front' || b.plane === 'front' || !L.some(f => f.plane === 'front'))) return [a, b] as const;
    return null;
  })();
  const axOf = (a: 0 | 1 | 2): 0 | 1 | 2 => (a === 1 ? 1 : a === (facing[0] === 'x' ? 0 : 2) ? 2 : 0);
  const lookAx: 0 | 1 | 2 = pair ? ([0, 1, 2].find(a => a !== axOf(pair[0].axis) && a !== axOf(pair[1].axis)) as 0 | 1 | 2) : beam ? 0 : 1;
  const flatAx: 0 | 1 | 2 | null = step === 'corner' ? lookAx : step === 'gap' ? (beam ? 0 : 1) : null;
  const seen = (c: typeof cab[number]): 'solid' | 'ghost' | 'hidden' => {
    if (flatAx !== null) return c.thin === flatAx && (flatAx === 1 ? mid(c.b, 1) > mid(cut, 1) : flatAx === 0 ? mid(c.b, 0) > mid(cut, 0) : mid(c.b, 2) > mid(cut, 2)) || c.inner ? 'hidden' : 'solid';
    if (step === 'ends') return c.inner || /^(plinth|topFront|bottomFront)/.test(c.part) || (c.thin === 2 && mid(c.b, 2) > cut.max[2]) ? 'hidden' : c.thin === 0 && !beam && mid(c.b, 0) * right > mid(cut, 0) * right && right > 0 === mid(c.b, 0) > mid(body, 0) ? 'ghost' : 'solid';
    if (c.inner || /^(topFront)/.test(c.part)) return 'ghost';
    return (c.thin === 1 && mid(c.b, 1) > mid(body, 1)) || (c.thin === 0 && (mid(c.b, 0) - mid(body, 0)) * right > 0) ? 'ghost' : 'solid';
  };
  /** "Uçlar" adımında kertiğin dayandığı paneller koyu: üst + alt (kirişte iki yan). */
  const hot = (c: typeof cab[number]) => step === 'ends' && !c.inner && c.thin === (beam ? 0 : 1) && (!c.part || /^(left|right|top|bottom)(#|$)/.test(c.part));

  /* KOLON / KİRİŞ: ham kutu; dolabın dışına kısa bir parça taşar. */
  const wall = raw ? (() => {
    const lo = [...raw.min] as Vec3, hi = [...raw.max] as Vec3, over = beam ? 0 : 1, m = flatAx === null ? 90 : 2;
    lo[over] = Math.max(lo[over], body.min[over] - (over === 1 ? 0 : m)); hi[over] = Math.min(hi[over], body.max[over] + m);
    if (flatAx === 0 && beam) hi[0] = Math.min(hi[0], body.max[0] - 40);
    return { min: lo, max: hi };
  })() : null;

  /* UÇLAR: seçili parçanın geçen uçlarındaki uzatma (dış panel yüzü ↔ parçanın ucu) ve zemin (ayaklı / bazalı dolap). */
  const lift = Math.max(0, ...n.faces.flatMap(f => notchEndsOf(shape, n, f).map(e => e.auto)));
  const selFace = n.faces.find(f => f.key === sel), selBox = boxes.find(b => b.key === sel)?.box;
  const exts = step === 'ends' && selFace && selBox ? notchEndsOf(shape, n, selFace).filter(e => e.through && e.ext > 0).map(e => {
    const local = (v: number): Vec3 => { const q: Vec3 = [0, 0, 0]; q[e.axis] = v; return q; }, k = axOf(e.axis);
    const edge = e.side === 'lo' ? (e.axis === 1 ? e.auto : 0) : [P.width, P.height, P.depth][e.axis] ?? 0;
    const p0 = st(local(edge), local(edge)).min[k], p1 = st(local(edge + (e.side === 'lo' ? -e.ext : e.ext)), local(edge + (e.side === 'lo' ? -e.ext : e.ext))).min[k];
    const at: Vec3 = [k === 1 ? (right > 0 ? selBox.max[0] : selBox.min[0]) : mid(selBox, 0), mid(selBox, 1), selBox.max[2] + 2], a: Vec3 = [...at], b: Vec3 = [...at]; a[k] = p0; b[k] = p1;
    return { e, a, b, k };
  }) : [];

  /* KADRAJ */
  const all = boxes.map(b => b.box), un = (list: StageBox[]): StageBox => ({ min: [0, 1, 2].map(a => Math.min(...list.map(b => b.min[a]))) as Vec3, max: [0, 1, 2].map(a => Math.max(...list.map(b => b.max[a]))) as Vec3 });
  const zone = un(all.length ? all : [cut]), grow = (b: StageBox, m: number): StageBox => ({ min: b.min.map(q => q - m) as Vec3, max: b.max.map(q => q + m) as Vec3 });
  const ptsOf = (b: StageBox): Vec3[] => Array.from({ length: 8 }, (_, i) => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]] as Vec3);
  const flatDir: Vec3 = flatAx === 0 ? [1, 0, 0] : flatAx === 1 ? [0, 1, 0] : [0, 0, 1];
  const focus: StageBox = (() => {
    if (step === 'corner' && pair) {
      const c: Vec3 = [mid(zone, 0), mid(zone, 1), mid(zone, 2)];
      for (const f of pair) { const b = boxes.find(q => q.key === f.key)?.box; if (b) c[axOf(f.axis)] = mid(b, axOf(f.axis)); }
      // kolon da görünsün: pencere köşeden kertiğe doğru kayar
      for (const a of [0, 1, 2] as const) if (a !== lookAx) c[a] += Math.sign(mid(cut, a) - c[a]) * 30;
      return grow({ min: c, max: c }, 84);
    }
    if (step === 'gap') return grow(raw ? un([cut, zone]) : zone, 26);
    if (step === 'ends') return grow(beam ? { min: [Math.min(body.min[0], zone.min[0]), zone.min[1], zone.min[2]], max: [Math.max(body.max[0], zone.max[0]), zone.max[1], zone.max[2]] } : un([body, zone]), 60);
    // Kısa ekranda sahne alçaktır: dolabın tamamı yerine kertiğin çevresi (parçalar ve numaralar dokunulacak büyüklükte kalsın).
    return tight ? grow(zone, 40) : grow(un([body, ...(wall ? [wall] : [])]), 0);
  })();
  const view: StageView = flatAx !== null ? { dir: flatDir, ...focus, ortho: true, pts: ptsOf(focus) }
    // Uçlar: önden ve DÜZ (paralel) bakış — geçen uç alt / üst / yan panelin arkasında kaybolmaz, ötesine taşan kısım açıkta görünür.
    // Kolonda hafif yandan (yan panel de seçilsin), kirişte hafif alttan (yatay panelin altı görünsün).
    : step === 'ends' ? { dir: beam ? [0, -0.35, 1] : [0.5 * right, 0, 1], ...focus, ortho: true, pts: ptsOf(focus) }
      : { dir: beam ? [0.95, 0.42, 1] : [0.62 * right, 0.78, 1], ...focus, ortho: false, pts: ptsOf(focus) };
  /** Uzayan uç kadrajdan taşınca kamera yeniden oturur (küçük değişimde yerinde kalır). */
  const reach = step === 'ends' ? Math.ceil(Math.max(0, ...[0, 1].map(a => Math.max(body.min[a] - zone.min[a], zone.max[a] - body.max[a]))) / 80) : 0;
  const viewKey = `${step}|${reach}|${tight}|${n.id}|${n.kind}|${right}|${[...body.max, ...cut.min, ...cut.max].map(q => Math.round(q / 40)).join(',')}`;
  const size = Math.max(...[0, 1, 2].map(a => body.max[a] - body.min[a]), 400);

  /* PAY ÖLÇÜLERİ: bakışta görünen her kertik yüzünde kolonun yüzü ↔ panel. */
  const gaps = step === 'gap' && raw ? n.faces.filter(f => axOf(f.axis) !== flatAx).flatMap(f => {
    const a = axOf(f.axis), b = boxes.find(q => q.key === f.key)?.box; if (!b) return [];
    const plus = mid(b, a) > mid(raw, a), p0 = plus ? raw.max[a] : raw.min[a], p1 = plus ? cut.max[a] : cut.min[a];
    const at: Vec3 = [mid(un([cut]), 0), mid(cut, 1), mid(cut, 2)]; if (flatAx !== null) at[flatAx] = body.max[flatAx] + 4;
    // kolonun dolabın içinde kalan boyunun ortası
    for (const k of [0, 1, 2] as const) if (k !== a && k !== flatAx) at[k] = (Math.max(raw.min[k], body.min[k]) + Math.min(raw.max[k], body.max[k])) / 2;
    const p: Vec3 = [...at], q: Vec3 = [...at]; p[a] = p0; q[a] = p1;
    return [{ key: f.key, p, q }];
  }) : [];
  return (
    <div ref={box} onContextMenu={e => e.preventDefault()} onClick={stop} className="relative w-full rounded-[9px] overflow-hidden ring-1 ring-[#ddd6cc]" data-notch-stage={step} data-planned={planned ? '' : undefined}
      style={{ height: 'clamp(130px, calc(var(--app-h, 100vh) - 600px), 300px)' /* seçenek resimleri kısa ekranda da kaydırmadan görünsün */, background: 'linear-gradient(180deg,#fdfcfa 0%,#f1ece3 100%)', overscrollBehavior: 'contain' }}>
      <Canvas flat frameloop="demand" dpr={[1, 2]} camera={{ position: [size, size, size * 1.6], fov: STAGE_FOV, near: 1, far: 60000 }} gl={{ antialias: true, alpha: true }} style={{ touchAction: 'none' }}>
        <FrameDriver />
        <StageRig api={rig} view={view} viewKey={viewKey} R={size} onOrtho={setOrtho} fit={NOTCH_FIT} />
        <hemisphereLight args={['#ffffff', '#d8cfc0', 2.1]} />
        <directionalLight position={[right * 0.9, 1.2, 1.1]} intensity={1.1} /><directionalLight position={[-right, 0.4, 0.5]} intensity={0.35} />
        <group matrix={M} matrixAutoUpdate={false}>
          {cab.map(c => { const s = seen(c); return s === 'hidden' ? null : <NotchCabPanel key={c.id} geo={c.geo} color={hot(c) ? NS.hot : NS.cab} ghost={s === 'ghost'} />; })}
        </group>
        {wall && <StageSlab min={wall.min} max={wall.max} color={NS.wall} line={NS.wallLine} />}
        {boxes.map(p => {
          // Seçili parça (panel / arkalık) ve köşede GEÇEN panel koyu, ötekiler açık turuncu — resim kartlarıyla aynı.
          const on = step === 'parts' || step === 'ends' ? sel === p.key : step === 'corner' ? pair?.[0].key === p.key : true;
          return <NotchSlab key={p.key} box={p.box} color={on ? (step === 'parts' || step === 'ends' ? NS.panelSel : NS.panel) : p.mode === 'back' ? NS.back : NS.soft} line={NS.panelLine} onPick={() => onSel(p.key)} />;
        })}
        {step === 'ends' && lift > 0 && <StageSlab min={[body.min[0] - 40, -7, body.min[2]]} max={[body.max[0] + 40, 0, body.max[2] + 20]} color="#ddd6ca" line="#b9b0a3" />}
        {/* temsilî ön ayaklar: alttaki boşluğun ayak / baza payı olduğu ilk bakışta anlaşılsın */}
        {step === 'ends' && lift > 0 && [body.min[0] + 50, body.max[0] - 90].map(x => <StageSlab key={x} min={[x, 0, body.max[2] - 90]} max={[x + 40, lift, body.max[2] - 50]} color="#a39a8d" line="#7d756a" />)}
        {exts.map(x => <SceneDim key={x.e.side} tag={`notch-ext-${x.e.side}`} label="Extend" value={x.e.ext} a={x.a} b={x.b} off={x.k === 1 ? [right * 46, 0, 0] : [0, -46, 0]} on min={0} max={x.e.max} onCommit={v => onExt(x.e.side, v)} />)}
        {(step === 'parts' || step === 'ends') && boxes.length > 1 && boxes.map(p => {
          if (step === 'ends' && p.mode === 'back') return null;
          const i = n.faces.findIndex(f => f.key === p.key) + 1, on = sel === p.key, plane = order.find(f => f.key === p.key)?.plane;
          // Numaralar üst üste binmesin: yan panelde üst kenar, önde yüzün ortası, yatayda ön kenarın bir ucu.
          const c: Vec3 = plane === 'side' ? (step === 'ends' ? [p.box.max[0], p.box.min[1] + (p.box.max[1] - p.box.min[1]) * 0.72, mid(p.box, 2)] : [mid(p.box, 0), p.box.max[1], mid(p.box, 2)]) : plane === 'horiz' ? [p.box.min[0] + (p.box.max[0] - p.box.min[0]) * 0.16, p.box.min[1], p.box.max[2]]
            : [mid(p.box, 0), p.box.min[1] + (p.box.max[1] - p.box.min[1]) * 0.45, p.box.max[2]];
          return (
            <Html key={`b-${p.key}`} position={c} center zIndexRange={[20, 30]}>
              <button type="button" data-notch-badge={p.key} aria-pressed={on} onClick={e => { stop(e); onSel(p.key); }} style={{ fontFamily: UI_FONT }}
                className={`w-[30px] h-[30px] rounded-full text-[14px] font-bold flex items-center justify-center shadow-[0_2px_8px_-2px_rgba(40,30,20,0.5)] ring-2 transition-colors ${on ? 'bg-[#ea580c] text-white ring-white' : 'bg-white text-stone-700 ring-[#d8cfc2] hover:text-[#ea580c]'}`}>{i}</button>
            </Html>
          );
        })}
        {gaps.map(g => <SceneDim key={g.key} tag={`notch-gap-${g.key}`} label="Gap" value={n.gap} a={g.p} b={g.q} off={[0, 0, 0]} on min={0} max={200} onCommit={onGap} shift={g.p[0] !== g.q[0] ? [0, -20] : [26, 0]} />)}
        {wall && step !== 'corner' && !(tight && step === 'parts') && <StageTag text={beam ? 'beam' : 'column'} color="#5f584e" at={flatAx === 1 ? [mid(wall, 0), wall.max[1] + 2, (Math.max(wall.min[2], body.min[2]) + wall.max[2]) / 2 - 20]
          : flatAx === 0 ? [wall.max[0] + 2, mid(wall, 1), mid(wall, 2)] : beam ? [mid(wall, 0), wall.max[1], mid(wall, 2)] : [mid(wall, 0), step === 'parts' ? wall.max[1] : wall.max[1] - 26, step === 'parts' ? mid(wall, 2) : wall.max[2] + 2]} />}
        <OrbitControls makeDefault enablePan={false} enableDamping={false} rotateSpeed={0.6} mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }} />
      </Canvas>
    </div>
  );
}
const NOTCH_FIT: StageFit = { inset: { t: 14, b: 14, l: 14, r: 14 }, zoom: [0.3, 1.6] };
