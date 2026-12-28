import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Check, X, type LucideIcon, LayoutPanelTop, Rows3, Columns3, DoorClosed, SendToBack, Footprints,
  ChevronRight, Minus, Plus, ChevronDown, Pencil, Trash2, Unlink, MoveVertical, Move, RotateCw, GripVertical, Box, Move3d, Equal,
  RotateCcw, MoveUp, MoveDown, MoveLeft, MoveRight, Container, PenLine, Ruler, Search, Star, Archive, AlertTriangle, Copy, MousePointerClick,
} from 'lucide-react';
import { type Box3, Vector3 } from 'three';
import { create as createStore } from 'zustand';
import { useTouchText } from '../Input';
import { UI_FONT, INK, TYPE, CommandPanel, CmdGroup, MoreFold, OptionNest, NavLevel, Icon, useModeGuide, type IconName } from './Ui';
import {
  stop, parseNum, DoorTypeIcon, DoorTypeArt, SplitArt, BetweenArt, BayModeArt, type Kids, fmt1, panelDims, PREVIEW_FRAME, PREVIEW_HEIGHT, PREVIEW_BG, PanelPreview2D, BackTypeIcon,
  GroupSchematic, DoorSchematic, BackSchematic, panelFrameOf,
} from './PanelSchematics';
import {
  type BackPlacement, type DoorType, type CornerKey, type Shape, type QuickBodyConfig, type QuickBodyBase, type PanelGroup,   useStoreFields, useAppStore, type VirtualFace, type DoorGroup, type BackGroup, shapeById, childPanelsOf, panelOfVf, vfOfPanel, requestRebuild,
  type QuickBodyRails, type RailKind, type RailSpec, type RailBackRel, railsOf, type CornerPostKind, cornerOf, type QuickBodyPanelKey, type PanelEdgeDir, type PanelTypeId, PANEL_EDGE_DIRS,
  type QuickBackRefKey, type ConnectorGroup, type Connector, type ConnectorLayoutSet,
  type PinRow, type ShelfClearance,
  type BayDraft, type BayFillerShape, type BayFront, type BayMode, type BaySides, type DrawerBayConfig, type BayDrawerPlan, railBoxType, useSidebarNav,
} from './store';
import {
  BACK_TYPE_TITLE, BACK_TYPE_LABEL, vfBackBound, isBackVf, confirmBackPick, backLeaves, backPieceOf, backLeafOfMember, backGroupName, setVfBackBound, backPlaneAxes,
  backMemberCount, renameBackGroup, deleteBackGroupWithMembers, solveBackGroup, backFallbackSolution, findSolvedBackNode, setBackNodeSplit,
  splitBackAtPanel, findBackNode, backSetbackOf, backGrooveClearOverridden, backGrooveClearOf, setBackThickness, setBackSetback, setBackGrooveClear,
  resetBackGrooveClear, setBackPlacement, collectBackCuts, backNearPanels, editBackSize, toggleBackSizeLock, setBackSplitGap, setBackEdgeInset,
  setBackJointIn, backLayoutSnapshot, restoreBackLayout, type BackLayoutSnap, setBackEdgeCover, setBackEdgeRel, edgeRelOf, setBackJointRel,
  backJointRelOf,
} from './BackService';
import {
  DOOR_TYPES, DOOR_TYPE_TITLE, DOOR_TYPE_LABEL, doorCanEmpty, isDoorVf, confirmDoorPick, doorMembersOf, doorGroupName, setVfDoorBound, doorMemberCount,
  renameDoorGroup, deleteDoorGroupWithMembers, doorPlacementLabel, solveDoorTree, findSolvedNode, setDoorNodeSplit, splitDoorAtPanel, doorLeaves,
  addPanelAtDoorJoint, doorJoints, doorPlaneAxes, doorNearPanels, doorSpacingTargetsInScope, clearDoorSpacing, setDoorNodeSpacing, setDoorPlacement,
  setDoorThickness, equalizeDoorGroup, doorJointParts, setDoorLeafTypes, collectDoorCuts, editDoorSize, toggleDoorSizeLock, setDoorSplitGap,
  setDoorEdgeGap, editDoorLeafSize, setDoorLeafGap, doorLayoutSnapshot, restoreDoorLayout, type DoorLayoutSnap, setDoorHalfOverlay, setDoorEdgeOverlay,
  setDoorJointRef, setDoorJointOverlay,
  doorMemberRects,
} from './DoorService';
import {
  bayDraftOf, bayFill, baySideOn, bayFrameOf, bayLayout, drawerFrontsOf, hostLeafOf, normalizeBay, pickDrawerFront, placeDrawerBay, searchFold, solveDrawerFit, solveDrawerUnit,
  bayCarcass, bayDrawerDefault, bayDrawerEstimate, railIsInner, bayDrawerOf, bayPartRows, drawerSamplesNeeded, ensureDrawerSamples, railFixedBoxH, bayGap, RAIL_TYPE_LABEL as DRAWER_RAIL_LABEL, removeDrawerBay,
} from './DrawerService';
import { doorHandleCells, doorHingeMarks, pickDoorHandlePoint } from './HingeService';
import {
  round1, localBboxOf, type ExtrudeStep, type TransformStep, updateExtrudeStep, updateTransformStep, deleteExtrudeStep, deleteTransformStep,
  type Pt, type Vec3, type LegFifth, autoLegPoints, edgeRoles, polyExtent, rectPoly, toFacing, vmid, listen, type NotchEnd, type NotchFaceKey, type NotchOpts,
} from './Geometry';
import {
  effectiveJoins, panelOrderFor, baseLiftOf, updateCavityStep, deleteCavityStep, groupName,
  confirmVolumePick, type TreeNode, findNode, treeLeaves, boxSpan, customGroupName, groupPanelType,
  renamePanelGroup, deletePanelGroupWithMembers, setGroupCount, startCavityEdit, startGroupRepick, setGroupTargetGap, equalizeGroupGaps,
  previewGroupGap, editGroupGap, toggleGroupGapLock, groupLayoutSnapshot, restoreGroupLayout, type GroupLayoutSnap, previewGroupMemberThickness,
  setGroupMemberThickness, applyQuickBody, syncQuickBodyJoins, rearCornerOf, quickBodyOf, quickBodyVfsOf, removeQuickBody, quickLegsOf, lockedCorners, railCountOf, railBackRelOf, facePartCountOf, railPassesPanel,
  panelEdgeValue, panelEdgeLimits, backRefOf, setGroupFitShape, setGroupPinRow, setGroupClearance,
  cutsActing,
} from './PanelGroupService';
import { confirmBodyPanelPlacement } from './Scene';
import type { BayStageProps, NotchStageProps, NotchStep } from './Accessories';
import {
  bodyJoints, customPanelName, edgeConnectorNames, panelNameOf, panelOrientation, panelTypeChoice, panelTypeCode, panelTypeLabel, panelTypeShort, setGroupPanelType, setVfPanelType,
  surfaceRuleOf, defaultSetOf, groupLabel, setGroupConnectorSet, setVfConnectorSet, setsOfGroup, typeGroupsOf, panelRuleSummary,
  type PanelPlane, holeFaceHint, holeFaceOptions, panelTypeDef, setGroupConnectorFlip, setVfConnectorFlip, typeFlipOf,
  EDGE_LABEL as EDGE_NAME, edgeRulesOf, panelEdgeFlip, panelEdgeSetOf, panelFlipPick, panelSetOf, setVfEdgeConnector,
  BAND_COLORS, type BandRoleSummary, bandRoles, bandTypeDef, clearVfEdgeBands, fmtBand, panelBandKey, panelBanding, setVfEdgeBand,
  baseTypeOf, isTypeCopy, bandRuleOf, notchBandOwn, notchRuleOwn, notchRulesOf, setBandRule, setNotchBand, setEdgeGroup, setNotchGroup, setTypeFlip,
  patchEdgeBandConfig, CONNECTOR_GROUPS, namedFreeRole, renamePanelType, deletePanelType, panelTypeUseCount, CONN_INK, edgeKeyOf,
  bodySetPick, connEff, inheritedSetOf, lineSummary, setBodyConnectorSet, setBrandOf, setConnectors, setDefaultLayout, isAdjustableShelfType, pinRowOf, groupClearanceOf, typeClearanceOf,
} from './ConnectorService';
import { useDraft as useSketch, setFrmOpen } from './Draft';
import { panelFormId, putForm, setTakesForm, takesForm, useForms } from './DoorForms';
import { grainFrom, panelLayerMap, useMats, usePanelLayer, type Grain } from './MaterialService';
import { beginFacePick, deleteSketch, editSketch, exitFace, sketchFeaturesOf } from './DraftView';
import {
  type PlinthSet, type PlinthFacing, confirmPlinthPick, plinthRowKey, plinthSetsOf, quickPlinthSetOf, plinthSize, plinthName, setPlinthLegs, setPlinthHeight, plinthIsBound,
  deletePlinthSetAndSync, finishPlinthEdit, startPlinthVolumeEdit, applyLegPresetToSet, applyLegToSet, plinthFacingOf,
  PLINTH_FACING_LABEL, plinthFootprint, plinthLegsAuto, plinthLegSpots, plinthLegPoints, plinthLegsOf, setPlinthLegsMode, bodyFrontAxis, plinthOwnLayout, resetPlinthLayout,
  type PlinthLegs, type LegAdjust,
} from './PlinthService';
import { clampLegHeight, defaultLeg, defaultLegPreset, legCountText, legHeightRange, legNominalHeight, legRangeText, legSummary, presetLayout, resolveLeg, resolveLegPreset } from './AccessoryService';
import { type NotchInfo, notchesOf, type NotchEndInfo, mergeNotchOpts, notchEndWord, notchEndsOf, notchFaceName, notchPassOrder, notchWith, setNotchOpts } from './NotchService';

/* ASSEMBLY — gövdenin parça listesi / ürün ağacı sekmesi. 1) şerit + satır parçaları · 2) kart blokları (ipucu hücresi, diyagramlar,
   hızlı gövde) · 3) şeritler, adım listeleri, yerleştirme · 4) parça listesi ve kartlar. Şemalar PanelSchematics.tsx'te. */

export const AXIS_COLORS: Record<string, string> = {
  'x+': '#dc2626', 'x-': '#b91c1c', 'y+': '#16a34a', 'y-': '#15803d', 'z+': '#2563eb', 'z-': '#1d4ed8', x: '#dc2626', y: '#16a34a', z: '#2563eb',
};
export const SECTION_LABEL: React.CSSProperties = TYPE.section;

// ═════════════════════════════════════════ 1. ŞERİT + LİSTE SATIRI PARÇALARI ═════════════════════════════════════════
/* ───────────── ŞERİT (DOCK) ───────────── */

/** Şerit başlık etiketi (DOOR · BACK · X …). */
export const dockAxisTag = (color: string): React.CSSProperties => ({
  flexShrink: 0, fontSize: 10, fontWeight: 700, fontFamily: UI_FONT, letterSpacing: '0.06em', color, height: 22, lineHeight: '22px', padding: '0 7px',
  borderRadius: 5, background: color === '#44403c' ? '#ece7e0' : '#f3f0ea',
});
export function DockStatus({ ready = false, text, title }: { ready?: boolean; text: string; title?: string }) {
  return (
    <div title={title} style={{
      flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 7, height: 26, padding: '0 9px', borderRadius: 6,
      background: ready ? 'rgba(22,163,74,0.07)' : 'rgba(60,50,40,0.045)', border: ready ? '1px solid rgba(22,163,74,0.22)' : '1px solid transparent',
    }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: ready ? '#16a34a' : INK.faint, flexShrink: 0 }} />
      <span style={{ fontSize: 11, fontWeight: 500, color: ready ? '#15803d' : INK.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {text}
      </span>
    </div>
  );
}
export function ExitBtn({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={e => { stop(e); onClick(); }} title="Exit" className="hover:!bg-[#ece7e0] hover:!text-stone-700" style={{
      flexShrink: 0, width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6, border: 'none',
      cursor: 'pointer', outline: 'none', background: 'transparent', color: INK.faint, transition: 'color 0.12s,background 0.12s',
    }}><X size={13} strokeWidth={2} /></button>
  );
}
export const iconBtn = (color: string): React.CSSProperties => ({
  width: 20, height: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 5, border: 'none',
  background: 'transparent', cursor: 'pointer', color, outline: 'none', padding: 0, transition: 'background 0.12s',
});

export type SegItem = { key: string; label: string; Icon?: LucideIcon; title?: string; disabled?: boolean };
/** `fit`: sütunlar içeriğe göre (uzun adlı düğme kesilmez), artan yer eşit paylaşılır. */
export function Segmented({ items, active, onPick, height = 26, fit = false }: { items: SegItem[]; active: string | null; onPick: (k: string) => void; height?: number; fit?: boolean }) {
  return (
    <div style={{
      display: 'grid', gridTemplateColumns: fit ? `repeat(${items.length}, auto)` : `repeat(${items.length}, minmax(0,1fr))`, gap: 2, padding: 2, borderRadius: 7,
      background: '#ece8e1', fontFamily: UI_FONT,
    }}>
      {items.map(({ key, label, Icon, title, disabled }) => {
        const on = active === key;
        return (
          <button key={key} type="button" title={title || label} disabled={disabled} onClick={e => { stop(e); if (!disabled) onPick(key); }}
            className={on || disabled ? '' : 'hover:!bg-white hover:!text-stone-900 hover:!shadow-[0_1px_2px_rgba(40,30,20,0.10)]'}
            style={{
              height, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, padding: '0 6px', borderRadius: 5,
              border: 'none', outline: 'none', cursor: disabled ? 'not-allowed' : 'pointer', background: on ? '#fff4ec' : 'transparent',
              boxShadow: on ? '0 0 0 1.5px #ef8f50, 0 1px 3px rgba(194,65,12,0.18)' : 'none',
              color: disabled ? '#c9c2b7' : on ? '#c2410c' : '#57534e',
              fontSize: 11, fontWeight: on ? 700 : 600, letterSpacing: '0.01em', transition: 'background 0.12s,color 0.12s,box-shadow 0.12s',
            }}>
            {Icon && <Icon size={11} strokeWidth={2.1} style={{ flexShrink: 0 }} />}
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ───────────── LİSTE SATIRI ───────────── */

/* Satır hizalama: tüm satır türleri aynı sabit sütunları kullanır; üye satırı kartta 8px içeride → sağ alan 8px dar. */
const ROW_NUM_W = 28;              // "12" ve üye "3.12" rahat sığar
export const ROW_BTN = 'w-[22px] h-[22px] shrink-0 rounded-md flex items-center justify-center transition-colors duration-150';
export const ROW_SPACER = 'w-[22px] h-[22px] shrink-0';
export const ROW_ICON = 13;
/* SATIR ARAÇLARI (Goker, 15 Ara 2026: "düğmeleri yeniden, animasyonlu tasarla · ne olduklarını başlıktan göreyim"): dört anahtar — Fit · Door ·
   Back · Turn — her biri ROW_TOOL_W enli kendi SÜTUNUNDA; sütunların adı listenin başlık satırında (PartsHead) yazar. Ardından sil + aç/kapa
   (22'şer px). Araç sütunu boş kalan satırda (kapak / arkalık üyesi) aynı ende boşluk durur — sütunlar hep hizalı. */
export const ROW_TOOL_W = 28;
export const ROW_TOOL_SPACER = 'yago-tool-sp w-[28px] h-[22px] shrink-0';
const ROW_TOOLS: Array<{ key: RowToolKind; label: string; title: string }> = [
  { key: 'fit', label: 'Fit', title: 'Fit — the panel takes the shape of its free region and extends into the cut-outs drawn on its neighbours' },
  { key: 'door', label: 'Door', title: 'Door reference — doors are built from the edges of the marked panels' },
  { key: 'back', label: 'Back', title: 'Back reference — the back panel is built from the edges of the marked panels and can be split at them' },
  { key: 'turn', label: 'Turn', title: 'Turn — the direction the panel is laid out in (its length runs the other way)' },
];
// 4 araç sütunu + sil + aç/kapa oku + 5 × 1px aralık
export const ROW_TRAIL_W = 4 * ROW_TOOL_W + 2 * 22 + 5;
/** Ölçü yazısının sütunu ("600 × 600 × 18" — sağa yaslı); dar kenar çubuğunda gizlenir. */
export const ROW_INFO_W = 104;
/* Seçili satır: sıcak kemik zemin + tek ince yumuşak turuncu çizgi; numara/rozet/ok nötr koyu taş. */
export const ROW_SEL_HEAD = 'bg-[#fbf9f6]';
/** Grup başlığı satırının tonu (Goker, 14 Ara 2026: "başlığını ayrı bir tonda hafifçe vurgula") + grubun çerçevesi ("nerede bittiği belli olsun"). */
export const ROW_HEAD_TONE = 'bg-[#eae3d7]';
export const ROW_FRAME = 'rounded-[11px] p-[3px] space-y-[2px] bg-[#f3eee6] ring-1 ring-[#dad1c4] !mt-[6px] !mb-[6px]';
export const ROW_SEL_BAR = 'pointer-events-none absolute left-0 top-[6px] bottom-[6px] w-[2px] rounded-r-full bg-orange-500/80';
export const MEMBER_INSET = 8;           // grup kartı gövdesinin yatay dolgusu (px-2)
/** Pasif/kapalı buton rengi (satır araçları). */
export const ROW_IDLE = 'text-stone-400 hover:bg-[#ece7e0] hover:text-stone-900';
type RowKind = 'body' | 'shelf' | 'divider' | 'door' | 'back' | 'legs' | 'quick' | 'plinth' | 'bay' | 'notch';
/** Kertik satırının simgesi: köşesi kertilmiş dolap (üstten) + köşedeki kolon. */
const NotchIcon = (({ size = 13, strokeWidth = 2, className }: { size?: number; strokeWidth?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d="M10.5 4H21v16H3v-8.5h7.5z" /><path d="M3 4h4.5v4.5H3z" fill="currentColor" fillOpacity={0.35} />
  </svg>
)) as unknown as LucideIcon;
const ROW_KIND_ICON: Record<RowKind, LucideIcon> = {
  body: LayoutPanelTop, shelf: Rows3, divider: Columns3, door: DoorClosed, back: SendToBack, legs: Footprints, quick: Container, plinth: Footprints, bay: Archive, notch: NotchIcon,
};
const ROW_KIND_TITLE: Record<RowKind, string> = {
  body: 'Body panel', shelf: 'Shelf', divider: 'Divider', door: 'Doors & drawers', back: 'Back panel', legs: 'Legs', quick: 'Quick body', plinth: 'Plinth leg set', bay: 'Inner drawer box',
  notch: 'Column / beam notch',
};
/* Satır kartı: düz beyaz, ince kenar; hover'da kenar koyulaşır, açıkken belirgin kenar + gölge; sürüklemede soluk. */
export const rowCardClass = (open: boolean, dragging: boolean, armed: boolean) =>
  `group/row yago-row relative flex flex-col rounded-[9px] overflow-hidden bg-white ring-1 transition-[box-shadow,opacity,transform] duration-150 ease-out
   ${open ? 'ring-[#d4cdc3] shadow-[0_1px_2px_rgba(40,30,20,0.05),0_10px_24px_-18px_rgba(40,30,20,0.30)] my-1'
     : 'ring-[#e6e1d9] hover:ring-[#c4bcb0] hover:shadow-[0_3px_8px_-3px_rgba(40,30,20,0.16)]'}
   ${dragging ? 'opacity-40 scale-[0.99]' : ''}
   ${armed && !dragging ? '!ring-orange-300 shadow-[0_6px_16px_-8px_rgba(234,88,12,0.35)] scale-[1.006]' : ''}`;
export const ROW_INPUT_CLASS = 'yago-row-note flex-1 min-w-0 h-[22px] px-[5px] text-[12px] text-stone-700 bg-transparent border border-transparent '
  + 'rounded-[5px] outline-none placeholder:text-stone-300 transition-colors';
export const ROW_DEL_CLASS = `${ROW_BTN} text-stone-400 hover:bg-red-50 hover:text-red-500`;
export const DROP_BAND = 'pointer-events-none h-[5px] mx-1 rounded-full bg-orange-400 shadow-[0_0_8px_rgba(234,88,12,0.45)]';
/** Kart gövdesi (açılınca). */
export const CARD_BODY = 'yago-expand px-2 pt-2 pb-2';
export const CARD_BODY_STYLE: React.CSSProperties = { borderTop: `1px solid ${INK.lineSoft}`, fontFamily: UI_FONT };
/** Hücre etiketi (FieldBox / HintCell / salt-okunur hücre) — ortak yazı rolü (Ui.TYPE.label). */
export const CELL_LABEL = 'yago-label';
/** Salt-okunur hücre zemini. */
export const READ_CELL = 'yago-cell is-passive min-w-0 h-full pl-2 pr-1.5 flex items-center gap-1';

/* Satır anahtarı: kendi çizimi (20 × 16 birim), durumu ÇİZİMİN KENDİSİ gösterir ve durum değişirken canlanır (LIST_CSS › .yago-tool):
   · fit  — panelin yanındaki kesikli çentik: AÇIK → panel çentiğe doğru uzar (dolar)
   · door — kapak yaprağı: AÇIK → yaprak menteşesinden aralanır, kasa kenarı (başvuru) kalınlaşır
   · back — panelin arkasındaki levha: AÇIK → levha arkadan yerine kayar
   · turn — ok: yön değişince yaylanarak 90° döner (kapalı = yatay, açık = dik)
   Kapalı = soluk çizgi · açık = turuncu çizgi + yumuşak zemin · üzerine gelince çizim bir kez kıpırdar. */
export type RowToolKind = 'fit' | 'door' | 'back' | 'turn';
type ToggleProps = { checked: boolean; disabled?: boolean; onToggle: () => void };
const ROW_TOOL_ART: Record<RowToolKind, React.ReactNode> = {
  fit: <>
    <rect className="p" x="2.5" y="3" width="9.5" height="10" rx="1.2" />
    <path className="g" d="M12.6 8.2h4.9v4.8h-4.9" strokeDasharray="1.5 1.7" />
    <rect className="t" x="11.4" y="8.2" width="6.1" height="4.8" rx="1" />
  </>,
  door: <>
    <rect className="f" x="3" y="2.5" width="14" height="11" rx="1.2" />
    <g className="l"><rect className="lf" x="3" y="2.5" width="14" height="11" rx="1.2" /><circle className="k" cx="14" cy="8" r="0.95" /></g>
  </>,
  back: <>
    <rect className="b" x="7" y="2.2" width="10.5" height="9" rx="1.2" />
    <rect className="p" x="2.5" y="5" width="10.5" height="9" rx="1.2" />
  </>,
  turn: <g className="ar"><path d="M10 13.2V3.4" /><path d="M6.4 7 10 3.2l3.6 3.8" /></g>,
};
function RowTool({ kind, checked, disabled, onToggle, title, grain }: ToggleProps & { kind: RowToolKind; title: string; grain?: Grain }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} disabled={disabled} data-row-tool={kind} data-grain={grain} onClick={e => { stop(e); if (!disabled) onToggle(); }} title={title} className="yago-tool">
      <svg viewBox="0 0 20 16" width="20" height="16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ROW_TOOL_ART[kind]}</svg>
    </button>
  );
}
/* "Yüzeyin şeklini al": AÇIK → panel serbest bölgenin tam şeklini alır (L/U/çentik) ve önce gelen komşuların çizimle (Drawing › Cut / Shape)
   açılan boşluklarına uzar; KAPALI → kardeş kenarında düz kesilir. İç panelde (raf / dikme, `interior`) yalnız çizim boşlukları. */
export const FitShapeToggle = ({ interior, ...p }: ToggleProps & { interior?: boolean }) => (
  <RowTool {...p} kind="fit" title={interior
    ? (p.checked
      ? 'Fit to face shape: ON — the panels of this group extend into the cut-outs drawn on the neighbouring panels. Click to end them at the neighbour\'s straight edge.'
      : 'Fit to face shape: OFF — the panels end at the neighbour\'s straight edge. Click to extend them into the cut-outs drawn on the neighbouring panels.')
    : (p.checked
      ? 'Fit to face shape: ON — the panel takes the full shape of its free region (L / U / notch) and extends into the cut-outs drawn on the neighbouring panels. Click to cut straight at siblings.'
      : 'Fit to face shape: OFF — the panel is cut straight at the sibling edge. Click to follow the free region\'s full shape, including cut-outs drawn on the neighbouring panels.')} />
);
export const DoorRefToggle = (p: ToggleProps) => (
  <RowTool {...p} kind="door" title={p.checked ? 'Door reference: ON — doors are built from this panel\'s edges. Click to turn it off.' : 'Door reference: OFF — click to build doors from this panel\'s edges'} />
);
/* Arkalık sınırı: arkalık adayları bu panelin kenarlarından kurulur, arkalık bu panelde (Panel ref) bölünür. */
export const BackRefToggle = (p: ToggleProps) => (
  <RowTool {...p} kind="back" title={p.checked
    ? 'Back panel reference: ON — the back panel is built from this panel\'s edges and can be split at it. Click to turn it off.' : 'Back panel reference: OFF — click to build the back panel from this panel\'s edges'} />
);
/** Panelin yönü (ok): açık = çevrilmiş. */
export const TurnToggle = ({ grain, ...p }: ToggleProps & { /** malzemenin deseni (Materials): free = yerleşimde ok önemsiz */ grain?: Grain | null }) => (
  <RowTool {...p} kind="turn" grain={grain ?? undefined} title={`${p.checked ? 'Turned — the panel is laid out the other way. Click to turn it back.' : 'Turn the panel — its length runs the other way'}${
    grain === 'matters' ? '\nGrain matters — the pattern runs along the arrow and the part is laid on the board along it.'
      : grain === 'free' ? '\nGrain free — the arrow sets the listed size and how the pattern starts; the cutting layout may turn the part.' : ''}`} />
);

export function RowTypeBadge({ kind, active, count }: { kind: RowKind; active: boolean; count?: number }) {
  const Icon = ROW_KIND_ICON[kind];
  return (
    <span title={count != null ? `${ROW_KIND_TITLE[kind]} · ${count} panel${count === 1 ? '' : 's'}` : ROW_KIND_TITLE[kind]}
      className={`relative shrink-0 w-5 h-5 rounded-[5px] flex items-center justify-center transition-colors duration-150
        ${active ? 'bg-[#ffe1cc] text-[#c2410c] ring-1 ring-[#ef8f50]' : 'bg-[#f1ede6] text-stone-500 group-hover/row:bg-[#e9e4dc] group-hover/row:text-stone-700'}`}>
      <Icon size={13} strokeWidth={2} />
      {count != null && (
        <span className={`absolute -top-[5px] -right-[6px] min-w-[13px] h-[13px] px-[3px] rounded-full text-[8.5px] font-bold tabular-nums leading-[13px] text-center ring-2 ring-white
          ${active ? 'bg-[#ea580c] text-white' : 'bg-stone-400 text-white'}`}>{count}</span>
      )}
    </span>
  );
}
/* Ölçü hücresi: sabit 59 px → 5 haneye kadar sığar, sütunlar hizalı; en fazla 1 ondalık. */
const fmtDim = (v: number | null | undefined): string => {
  if (v == null || !Number.isFinite(v)) return '—';
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};
/** Satır ölçü şeridi: [harf, değer, soluk?] üçlüsü; değer sayıysa fmtDim ile yazılır. */
export function RowCells({ cells, title }: { cells: Array<[string, number | string | null | undefined, boolean?]>; title?: string }) {
  return (
    <span onClick={stop} title={title} className="yago-row-dims shrink-0 inline-flex items-baseline leading-none tabular-nums cursor-default">
      {cells.map(([letter, v, muted], i) => (
        <React.Fragment key={letter}>
          {i > 0 && <span className="w-px h-3 bg-[#e6e0d6] mx-[4px] self-center" />}
          <span className="inline-flex items-baseline w-[59px] whitespace-nowrap overflow-hidden">
            <span className="text-[11px] font-semibold text-stone-400">{letter}</span>
            <span className={`ml-[3px] text-[12px] font-medium ${muted ? 'text-stone-500' : 'text-stone-700'}`}>{typeof v === 'string' ? v : fmtDim(v)}</span>
          </span>
        </React.Fragment>
      ))}
    </span>
  );
}
/** Satırın BİLGİ yazısı (Goker, 15 Ara 2026: "W H T yazmaya gerek yok · ölçü bilgi amaçlı, boşluklu boşluklu yazma"): sağa yaslı tek soluk yazı —
 *  parçalar arasında ince "×" (ölçü) ya da "·" (öteki bilgi). Dar kenar çubuğunda gizlenir (LIST_CSS). */
export function RowInfo({ parts, sep = '×', title }: { parts: Array<string | number | null | undefined>; sep?: '×' | '·'; title?: string }) {
  const list = parts.filter(v => v != null && v !== '').map(v => (typeof v === 'number' ? fmtDim(v) : String(v)));
  return (
    <span onClick={stop} title={title} style={{ width: ROW_INFO_W }} className="yago-row-dims shrink-0 text-right whitespace-nowrap overflow-hidden text-[11px] font-medium leading-none tabular-nums text-stone-500 cursor-default">
      {list.map((v, i) => <React.Fragment key={i}>{i > 0 && <span className="mx-[3px] text-stone-300">{sep}</span>}{v}</React.Fragment>)}
    </span>
  );
}
export const RowDims = ({ w, h, t, title }: { w?: number | null; h?: number | null; t?: number | null; tLetter?: string; title?: string }) => (
  <RowInfo title={title ?? `${fmtDim(w)} × ${fmtDim(h)} × ${fmtDim(t)} mm`} parts={[fmtDim(w), fmtDim(h), fmtDim(t)]} />
);
export const RowNum = ({ label, active, small }: { label: string; active: boolean; small?: boolean }) => (
  <span style={{ width: ROW_NUM_W }} className={`shrink-0 ${small ? 'text-[11px] tracking-[-0.02em]' : 'text-[13px]'} text-center whitespace-nowrap font-semibold tabular-nums leading-none transition-colors duration-150
    ${active ? 'text-stone-800' : 'text-stone-400 group-hover/row:text-stone-600'}`}>{label}</span>
);
/* Satır aç/kapa TEK mantık: tüm satır türlerinde başlık ya da ok tıkı aynı işi yapar (kapalı → aç + seç; açık → kapat + seçim düşer). */
export const RowChevron = ({ open, onClick, title }: { open: boolean; onClick?: (e: React.MouseEvent) => void; title?: string }) => (
  <button type="button" onClick={onClick} title={title ?? (open ? 'Collapse' : 'Expand')}
    className={`${ROW_BTN} ${open ? 'text-stone-800 bg-[#ece7e0] hover:bg-[#e3ddd4]' : ROW_IDLE}`}>
    <ChevronRight size={ROW_ICON} strokeWidth={2.1} className={`transition-transform duration-200 ${open ? 'rotate-90' : ''}`} />
  </button>
);
const cardActionCls = (on: boolean, tone: 'stone' | 'amber' = 'stone') =>
  `h-[26px] min-w-0 flex items-center justify-center gap-1.5 rounded-[7px] text-[11px] font-semibold tracking-[0.01em] transition-[background-color,color,box-shadow] duration-150
   ${on ? (tone === 'amber' ? 'bg-[#fff4ec] text-[#9a3412] ring-1 ring-orange-300' : 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold')
     : 'bg-white ring-1 ring-[#e3ddd4] text-stone-600 hover:bg-[#f6f3ee] hover:ring-[#cfc7bc] hover:text-stone-900'}`;
export function CardAction({ icon: Icon, label, active = false, tone, title, onClick, compact, iconOnly, className = '' }: {
  icon: LucideIcon | React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>; label: string; active?: boolean; tone?: 'stone' | 'amber'; title: string;
  onClick: () => void; compact?: boolean; /** başlık bandı için: yalnız ikon, 22 px kare (ad title'da) */ iconOnly?: boolean; className?: string;
}) {
  return (
    <button type="button" title={title} aria-label={label} onClick={e => { stop(e); onClick(); }}
      className={`${cardActionCls(active, tone)}${iconOnly ? ' shrink-0 !h-[22px] !w-[24px] !px-0 justify-center' : compact ? ' shrink-0 !h-[28px] px-2.5' : ''} ${className}`}>
      <Icon size={12} strokeWidth={2} className="shrink-0" />{!iconOnly && <span className="truncate">{label}</span>}
    </button>
  );
}
/** Etiketli hücre: [etiket] …… [kontrol]. `fixed` = içeriği kadar, yoksa satırı paylaşır. */
export function FieldBox({ label, title, accent, fixed, passive, className = '', lead, children }: {
  label: string; title?: string; accent?: boolean; fixed?: boolean; passive?: boolean; className?: string; /** etiketin önünde küçük resim */ lead?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <div title={title} onClick={stop}
      className={`yago-cell ${fixed ? 'shrink-0' : 'flex-1 min-w-0'} h-[28px] pl-2 pr-1 flex items-center gap-1 ${accent ? 'is-accent' : ''} ${passive ? 'is-passive' : ''} ${className}`}>
      {lead && <span className="shrink-0 flex items-center pr-0.5 text-stone-500">{lead}</span>}
      {label && <span className={`${lead ? 'min-w-0 truncate' : 'shrink-0'} ${CELL_LABEL} ${passive ? 'opacity-60' : ''}`}>{label}</span>}
      <div className="flex-1 min-w-0 flex items-center justify-end gap-0.5">{children}</div>
    </div>
  );
}
export const FIELD_INPUT: React.CSSProperties = {
  width: 40, minWidth: 0, height: 22, textAlign: 'center', border: 'none', outline: 'none', background: 'transparent', padding: 0,
  fontFamily: UI_FONT, fontSize: 12.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: INK.text,
};
/** Pasif (girilemez) değer rengi. */
export const PASSIVE_INPUT: React.CSSProperties = { color: '#b8b0a6', cursor: 'default' };
export const StepBtn = ({ title, disabled, onClick, children }: { title: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" title={title} disabled={disabled} onClick={e => { stop(e); if (!disabled) onClick(); }}
    className={`w-[20px] h-[20px] shrink-0 rounded-[5px] flex items-center justify-center transition-colors duration-150
      ${disabled ? 'text-stone-300 cursor-not-allowed' : 'text-stone-500 hover:bg-[#f3efe8] hover:text-stone-800'}`}>{children}</button>
);
/** Alan içindeki küçük temizle (×) düğmesi. */
export const ClearBtn = ({ title, label, onClick }: { title: string; label: string; onClick: () => void }) => (
  <button type="button" title={title} aria-label={label} onClick={e => { stop(e); onClick(); }}
    className="shrink-0 w-[18px] h-[18px] rounded-md flex items-center justify-center text-stone-400 hover:bg-[#f5f2ec] hover:text-stone-700 transition-colors">
    <X size={11} strokeWidth={2.4} />
  </button>
);
export const unitTxt = (u: string) => <span className="yago-unit shrink-0 pr-1">{u}</span>;

/** Yerel metin taslağı: değer dışarıdan değişince taslak düşer. */
export function useDraft(value: unknown) {
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => { setDraft(null); }, [value]);
  return [draft, setDraft] as const;
}
/** Adet girişi (1..max): Enter / blur onaylar, Esc geri alır, ↑ / ↓ adım. */
function useCountInput(value: number, max: number, onChange: (n: number) => void) {
  const [draft, setDraft] = useDraft(value);
  const commit = () => {
    if (draft == null) return;
    const n = parseInt(draft, 10);
    setDraft(null);
    if (Number.isFinite(n) && n >= 1 && n <= max && n !== value) onChange(n);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') setDraft(null);
    if (e.key === 'ArrowUp') { e.preventDefault(); if (value < max) onChange(value + 1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); if (value > 1) onChange(value - 1); }
  };
  return {
    type: 'text', inputMode: 'numeric' as const, value: draft ?? String(value), className: 'yago-field', onBlur: commit, onKeyDown, onClick: stop, 'data-commit': '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value.replace(/[^0-9]/g, '')),
  };
}
/** ADET KUTUSU: [Etiket] [−][n][+] — etiket yazılı (Columns / Rows / Quantity), ikon yok. */
export function CountBox({ label, value, title, onChange, max = 12, className, lead }: {
  icon?: LucideIcon; label: string; value: number; title: string; onChange: (n: number) => void; max?: number; className?: string; lead?: React.ReactNode;
}) {
  const input = useCountInput(value, max, onChange);
  return (
    <FieldBox label={label} title={title} className={className} lead={lead}>
      <StepBtn title="Fewer" disabled={value <= 1} onClick={() => onChange(value - 1)}><Minus size={10} strokeWidth={2.2} /></StepBtn>
      <input {...input} style={{ ...FIELD_INPUT, width: 24, flexShrink: 0 }} aria-label={label} />
      <StepBtn title="More" disabled={value >= max} onClick={() => onChange(value + 1)}><Plus size={10} strokeWidth={2.2} /></StepBtn>
    </FieldBox>
  );
}
/** BÖLME KARTI (kapak kartı › Layout — Goker, 13 Ara 2026: "dikey ve yatay bölme düğmelerden anlaşılmıyor"): büyük resim (kesim çizgileri turuncu,
 *  adet kadar) + ad + büyük − / + düğmeleri. `u` = DİKEY kesim (parçalar yan yana) · `v` = YATAY kesim (parçalar üst üste). */
export function SplitCard({ axis, value, title, onChange, max = 12 }: { axis: 'u' | 'v'; value: number; title: string; onChange: (n: number) => void; max?: number }) {
  const input = useCountInput(value, max, onChange), label = axis === 'u' ? 'Vertical split' : 'Horizontal split';
  const btn = 'h-[24px] w-[26px] shrink-0 rounded-[7px] bg-white ring-1 ring-[#ddd5ca] text-stone-700 flex items-center justify-center transition-colors '
    + 'hover:ring-[#ea580c] hover:text-[#c2410c] disabled:opacity-35 disabled:hover:ring-[#ddd5ca] disabled:hover:text-stone-700';
  return (
    <div className={`yago-cell rounded-[9px] h-full min-w-0 flex items-center gap-2 pl-2 pr-1.5 ${value > 1 ? '!shadow-[0_0_0_1.5px_#ef8f50]' : ''}`} title={title} data-split-card={axis} onClick={stop}>
      <span className="shrink-0 text-stone-500"><SplitArt axis={axis} count={Math.max(2, value)} height={34} accent /></span>
      <div className="min-w-0 flex-1 flex flex-col gap-1">
        <span className="yago-label truncate !text-stone-700 !font-semibold">{label}</span>
        <div className="flex items-center gap-1">
          <button type="button" className={btn} title="Fewer" aria-label={`${label}: fewer`} disabled={value <= 1} onClick={() => onChange(value - 1)}><Minus size={12} strokeWidth={2.4} /></button>
          <input {...input} style={{ ...FIELD_INPUT, width: 26, flexShrink: 0, fontSize: 14, fontWeight: 700, textAlign: 'center' }} aria-label={label} />
          <button type="button" className={btn} title="More" aria-label={`${label}: more`} disabled={value >= max} onClick={() => onChange(value + 1)}><Plus size={12} strokeWidth={2.4} /></button>
        </div>
      </div>
    </div>
  );
}
/** Spacing kutusu: hedef parça ölçüsü (mm); boş girilirse hedef kalkar (parçalar olduğu gibi kalır). */
export function SizeBox({ label, value, title, onChange, className, lead }: {
  icon?: LucideIcon; label: string; value: number | null; title: string; onChange: (mm: number | null) => void; className?: string; lead?: React.ReactNode;
}) {
  const [draft, setDraft] = useDraft(value);
  const commit = () => {
    if (draft == null) return;
    const t = draft.trim();
    setDraft(null);
    if (t === '') { if (value != null) onChange(null); return; }
    const v = parseNum(t);
    if (Number.isFinite(v) && v > 0 && v !== value) onChange(v);
  };
  return (
    <FieldBox label={label} title={title} accent={value != null} className={className} lead={lead}>
      <input type="text" inputMode="decimal" data-commit value={draft ?? (value != null ? String(value) : '')} placeholder="auto" onChange={e => setDraft(e.target.value)}
        onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(null); }} onClick={stop}
        className="yago-field" style={{ ...FIELD_INPUT, width: 44, textAlign: 'right', ...(value != null ? { color: INK.accentInk } : {}) }}
        aria-label={`${label} target size`} />
      {value != null
        ? <ClearBtn title="Clear the target size (the current pieces stay; change them with the count)" label={`Clear ${label} target size`}
            onClick={() => { setDraft(null); onChange(null); }} />
        : unitTxt('mm')}
    </FieldBox>
  );
}
const SELECT_CLASS = 'h-[28px] pl-2.5 pr-7 rounded-[7px] bg-white ring-1 ring-[#e3ddd4] text-[11.5px] font-semibold '
  + 'text-stone-700 appearance-none outline-none cursor-pointer hover:ring-[#cfc7bc] hover:text-stone-900 focus:ring-orange-400/60 transition-shadow duration-150';
/** Çıplak seçim kutusu (etiketli hücre içinde): çerçevesiz, sağa yaslı, ince ok. */
const BARE_SELECT = 'h-[22px] pl-1 pr-5 rounded-[5px] bg-transparent text-[12px] font-semibold text-stone-800 appearance-none outline-none cursor-pointer '
  + 'hover:bg-[#f6f3ee] focus:bg-white transition-colors duration-150';
/** Seçim kutusu: `label` verilirse etiketli hücre ([Etiket] …… [Seçim ▾]); yoksa bağımsız kutu. */
export function SelectBox<T extends string>({ value, options, title, onChange, label, className }: {
  value: T; options: Array<[T, string]>; title: string; onChange: (v: T) => void; label?: string; className?: string;
}) {
  if (label) {
    return (
      <FieldBox label={label} title={title} className={className}>
        <div className="relative min-w-0">
          <select value={value} onChange={e => onChange(e.target.value as T)} className={BARE_SELECT} style={{ fontFamily: UI_FONT }}>
            {options.map(([v, lbl]) => <option key={v} value={v}>{lbl}</option>)}
          </select>
          <ChevronDown size={11} strokeWidth={2.2} className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-stone-400" />
        </div>
      </FieldBox>
    );
  }
  return (
    <div className={`relative shrink-0 ${className ?? ''}`} onClick={stop} title={title}>
      <select value={value} onChange={e => onChange(e.target.value as T)} className={SELECT_CLASS} style={{ fontFamily: UI_FONT }}>
        {options.map(([v, lbl]) => <option key={v} value={v}>{lbl}</option>)}
      </select>
      <ChevronDown size={12} strokeWidth={2.2} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-stone-400" />
    </div>
  );
}
/** Kütüphane boşken pasif seçim kutusu (ayak / dizilim ortak). */
function EmptyLibSelect({ label, text, title }: { label?: string; text: string; title: string }) {
  const empty = (
    <div className="relative min-w-0" onClick={stop} title={title}>
      <select disabled value="" className={`${label ? BARE_SELECT : SELECT_CLASS} opacity-60 cursor-default`} style={{ fontFamily: UI_FONT }}><option value="">{text}</option></select>
      <ChevronDown size={11} strokeWidth={2.2} className={`pointer-events-none absolute ${label ? 'right-1' : 'right-2'} top-1/2 -translate-y-1/2 text-stone-300`} />
    </div>
  );
  return label ? <FieldBox label={label} title={title}>{empty}</FieldBox> : empty;
}
/** AYAK seçici (Accessories › Legs): donanımın kendisi — model + paneldeki delikler. Seçilmemiş / silinmiş → yıldızlı ayak. */
export function LegSelect({ value, onChange, label, title = 'Leg — the leg itself and its holes in the panel (Accessories › Legs)' }: {
  value: string | null | undefined; onChange: (legId: string | null) => void; label?: string; title?: string;
}) {
  const { legModels } = useStoreFields('legModels');
  if (!legModels.length) return <EmptyLibSelect label={label} text="No legs yet · Accessories tab" title="No legs in the library yet — add one in the Accessories tab (Legs › New)" />;
  const def = defaultLeg({ legModels }), cur = legModels.find(l => l.id === value) ?? def ?? legModels[0];
  const opts: Array<[string, string]> = legModels.map(l => [l.id, `${l.id === def?.id ? '★ ' : ''}${l.name} · ${legSummary(l)}`] as [string, string]);
  return <SelectBox label={label} className={label ? 'flex-1' : undefined} value={cur.id} options={opts} title={title} onChange={v => onChange(v)} />;
}
/** DİZİLİM seçici (Accessories › Leg layout): kaç ayak + kenarlardan mesafeler — ayaktan bağımsız. Seçilmemiş / silinmiş → yıldızlı dizilim. */
export function LegPresetSelect({ value, onChange, label, title = 'Leg layout — how many legs and how far from the side, the front and the rear (Accessories › Leg layout)' }: {
  value: string | null | undefined; onChange: (presetId: string | null) => void; label?: string; title?: string;
}) {
  const { legPresets } = useStoreFields('legPresets');
  if (!legPresets.length) return <EmptyLibSelect label={label} text="No leg layouts yet · Accessories tab" title="No leg layouts yet — save one in the Accessories tab (Leg layout › New)" />;
  const def = defaultLegPreset({ legPresets }), cur = legPresets.find(p => p.id === value) ?? def ?? legPresets[0];
  const opts: Array<[string, string]> = legPresets.map(p => {
    const L = presetLayout(p);
    return [p.id, `${p.id === def?.id ? '★ ' : ''}${p.name} · ${legCountText(L)} · ${fmt1(L.side)} / ${fmt1(L.front)} / ${fmt1(L.rear)}`] as [string, string];
  });
  return <SelectBox label={label} className={label ? 'flex-1' : undefined} value={cur.id} options={opts} title={title} onChange={v => onChange(v)} />;
}
export type SplitMode = 'count' | 'ref' | 'spacing';
/* YERLEŞİM (Layout) yöntemi: açılır liste yerine üç düğme — hepsi görünür, seçili olan koyu. */
const SPLIT_SEG: SegItem[] = [
  { key: 'count', label: 'By count', title: 'By count — divide the area into equal pieces: vertical split = side by side, horizontal split = stacked' },
  { key: 'spacing', label: 'By size', title: 'By size — give the size one piece should have (mm); the number of pieces follows the opening and updates when the body is resized' },
  { key: 'ref', label: 'At a panel', title: 'At a panel — click a divider or shelf (3D view or the drawing below): the area is split through its middle and the gap follows that panel' },
];
export const SplitModeBar = ({ value, onChange }: { value: SplitMode; onChange: (v: SplitMode) => void }) => (
  <Segmented items={SPLIT_SEG} active={value} height={24} onPick={k => onChange(k as SplitMode)} />
);

/** BÖLÜM BAŞLIĞI: etiket · adet · açıklama · çizgi · sağ eklenti — tüm kartlarda aynı. */
export const SectionHead = ({ label, count, hint, rule = true, right, className = 'px-1 pt-2 pb-1' }: {
  label: string; count?: number; hint?: string; /** false = şeritsiz, sade etiket (resimli kart başlığı) */ rule?: boolean; right?: React.ReactNode; className?: string;
}) => (
  // Kart içi bölüm başlığı: CmdGroup ile aynı BAŞLIK ŞERİDİ (Ui.SIDEBAR_CSS .yago-cmd-group-head).
  <div className={className}>
    <div className={`${rule ? 'yago-cmd-group-head' : 'flex items-center gap-2'} min-w-0`} title={hint}>
      <span className={rule ? 'yago-cmd-group-title' : 'yago-section'}>{label}</span>
      {count != null && <span className="text-[10.5px] font-medium tabular-nums text-[#a39b91]">{count}</span>}
      <span className="flex-1" />
      {right}
    </div>
  </div>
);

/** Liste CSS'i — kart açılış animasyonu Ui.SIDEBAR_CSS'te (.yago-expand); burada yalnız sürükleme imleci kalır. */
/* LİSTE STİLLERİ
   · DAR KENAR ÇUBUĞU (küçük ekran, yalnız liste — Ui.Sidebar `data-sb-slim`): ölçü yazısı GİZLENİR (Goker, 15 Ara 2026: "ekran daralınca ölçülere
     gerek kalmıyor · ölçüler ve düğmeler iç içe geçmişti") — satır tek satır: no · rozet · ad · araçlar. Küçük ekranda satır biraz yüksek (dokunma).
   · SATIR ANAHTARLARI (.yago-tool): bkz. RowTool. */
export const LIST_CSS = `
/* Kertik kartı: pay değeri iri okunsun (Notch › Gap) */
.bone-skin .yago-notch-ext input[type="text"].yago-field, .yago-notch-ext input.yago-field { width: 44px !important; height: 26px !important; font-size: 15px !important; font-weight: 700 !important; text-align: right !important; color: #9a3412 !important; }
.bone-skin .yago-notch-gap input[type="text"].yago-field, .yago-notch-gap input.yago-field { width: 64px !important; height: 34px !important; font-size: 20px !important; font-weight: 700 !important; text-align: right !important; color: #9a3412 !important; }
[data-sb-slim] .yago-row-dims { display: none; }
/* DAR İÇERİK (5" telefon dikey — Ui.Sidebar \`data-sb-narrow\`): araç sütunları 24 px, sürükleme tutamağı ince (parmakla: basılı tut + sürükle — Input.ts) → ada yer kalır */
[data-sb-narrow] .yago-row-dims { display: none; }
[data-sb-narrow] .yago-grip { width: 11px; margin-left: 0; }
[data-sb-narrow] .yago-tool, [data-sb-narrow] .yago-tool-sp { width: 24px; }
[data-sb-narrow] [data-list-cap] { width: 24px !important; font-size: 7.5px; letter-spacing: .02em; }
[data-sb-narrow] .yago-row-trail[data-tools] { width: ${4 * 24 + 2 * 22 + 5}px !important; }
[data-sb-narrow] .yago-row-trail:not([data-tools]) { width: auto !important; }
[data-sb-compact] .yago-row-main { padding-top: 7px; padding-bottom: 7px; }
/* DAR ÇUBUKTA AÇIK KART (liste genişliğinde kalır — panel / raf / dikme kartı): sıkışan satırlar alt alta iner, 3B araçları ikon üstte · ad altta */
[data-sb-narrow] [data-cmd-row="edit-3d"] > div { grid-template-columns: repeat(5, minmax(0, 1fr)) !important; }
[data-sb-narrow] [data-cmd-row="edit-3d"] button { flex-direction: column; height: 38px !important; gap: 3px !important; padding: 0 2px !important; font-size: 9.5px !important; }
[data-sb-narrow] [data-type-edges] { flex-wrap: wrap; }
[data-sb-narrow] [data-type-edges] > * { flex: 1 1 100% !important; }
[data-sb-narrow] [data-group-fields] { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
[data-sb-narrow] [data-group-fields] > :first-child:nth-last-child(3) { grid-column: span 2; }
.yago-tool { width: 28px; height: 22px; flex-shrink: 0; padding: 0; border: none; outline: none; border-radius: 7px; background: transparent; color: #b5aea5; cursor: pointer;
  display: flex; align-items: center; justify-content: center; transition: background-color .16s, color .16s, box-shadow .16s; }
.yago-tool:hover { background: #ece7e0; color: #44403c; }
.yago-tool[aria-checked="true"] { color: #c2410c; background: #fff3ea; box-shadow: inset 0 0 0 1px #f3cdb0; }
.yago-tool[aria-checked="true"]:hover { background: #ffe9d9; box-shadow: inset 0 0 0 1px #eaa877; }
.yago-tool:disabled { color: #e7e3dd; cursor: not-allowed; background: transparent; box-shadow: none; }
.yago-tool svg { overflow: visible; }
.yago-tool svg * { transition: transform .34s cubic-bezier(.3,1.5,.5,1), opacity .22s, fill .22s, stroke-width .22s; }
/* fit: çentik (kesikli) → açıkken panel çentiğe uzar */
.yago-tool .t { fill: currentColor; stroke: none; opacity: 0; transform: scaleX(0); transform-origin: 11.4px 10.6px; }
.yago-tool[aria-checked="true"] .t { opacity: .9; transform: scaleX(1); }
.yago-tool[aria-checked="true"] .g { opacity: 0; }
.yago-tool[data-row-tool="fit"][aria-checked="true"] .p { fill: #ffd9bf; }
/* Sahnede tıklanan yerin altındaki parçalar: turuncu çerçeve; o an seçili olan dolu turuncu tonda. */
.yago-row[data-row-pick] { box-shadow: 0 0 0 2px #f59b5f !important; margin-top: 5px; margin-bottom: 5px; }
.yago-row[data-row-pick="on"] { box-shadow: 0 0 0 2.5px #ea580c, 0 6px 16px -6px rgba(234,88,12,.5) !important; }
.yago-row[data-row-pick="under"] .yago-row-top { background: #fff8f2; }
.yago-row[data-row-pick="on"] .yago-row-top { background: #ffdfc6; }
.yago-row[data-row-pick="on"] .yago-row-main:hover { background: #ffd4b3; }
/* door: yaprak menteşesinden (sol kenar) aralanır; kasa = başvuru kenarı */
.yago-tool .f { opacity: 0; }
.yago-tool .l { transform-origin: 3px 8px; }
.yago-tool .k { fill: currentColor; stroke: none; }
.yago-tool[aria-checked="true"] .f { opacity: 1; stroke-width: 1.9; }
.yago-tool[aria-checked="true"] .l { transform: scaleX(.58) skewY(-11deg); }
.yago-tool[aria-checked="true"] .lf { fill: #ffd9bf; }
/* back: arkadaki levha yerine kayar */
.yago-tool .b { stroke-dasharray: 1.5 1.7; transform: translate(1.6px, -1.4px); opacity: .75; }
.yago-tool[data-row-tool="back"] .p { fill: #f8f6f2; }
.yago-tool[data-row-tool="back"]:hover .p { fill: #ece7e0; }
.yago-tool[aria-checked="true"] .b { stroke-dasharray: none; transform: none; opacity: 1; fill: #ffd9bf; stroke-width: 1.7; }
.yago-tool[data-row-tool="back"][aria-checked="true"] .p { fill: #fff3ea; }
/* turn: ok 90° döner (kapalı = yatay) */
.yago-tool .ar { transform-origin: 10px 8.2px; transform: rotate(90deg); stroke-width: 1.6; }
.yago-tool[aria-checked="true"] .ar { transform: rotate(0deg); }
/* desen (Materials): önemli = koyu turuncu dolu ok · önemsiz = kesik çizgili soluk ok (yerleşimde serbest) */
.yago-tool[data-grain="matters"] { color: #c2410c; }
.yago-tool[data-grain="matters"] .ar { stroke-width: 1.9; }
.yago-tool[data-grain="free"] .ar { stroke-dasharray: 2 1.8; opacity: .6; }
/* üzerine gelince bir kez kıpırdar */
@keyframes yagoToolFit { 50% { transform: scaleX(.55); opacity: .55; } }
@keyframes yagoToolFitOff { 50% { transform: translateX(-1.4px); } }
@keyframes yagoToolDoor { 45% { transform: scaleX(.72) skewY(-7deg); } }
@keyframes yagoToolDoorOn { 45% { transform: scaleX(.9) skewY(-3deg); } }
@keyframes yagoToolBack { 50% { transform: translate(0, 0); } }
@keyframes yagoToolBackOn { 50% { transform: translate(1.6px, -1.4px); } }
@keyframes yagoToolTurn { 35% { transform: rotate(64deg); } 70% { transform: rotate(100deg); } }
@keyframes yagoToolTurnOn { 35% { transform: rotate(26deg); } 70% { transform: rotate(-10deg); } }
.yago-tool:not(:disabled):hover .g { animation: yagoToolFitOff .5s ease-in-out; }
.yago-tool[aria-checked="true"]:not(:disabled):hover .t { animation: yagoToolFit .55s ease-in-out; }
.yago-tool:not(:disabled):hover .l { animation: yagoToolDoor .6s ease-in-out; }
.yago-tool[aria-checked="true"]:not(:disabled):hover .l { animation: yagoToolDoorOn .6s ease-in-out; }
.yago-tool:not(:disabled):hover .b { animation: yagoToolBack .55s ease-in-out; }
.yago-tool[aria-checked="true"]:not(:disabled):hover .b { animation: yagoToolBackOn .55s ease-in-out; }
.yago-tool:not(:disabled):hover .ar { animation: yagoToolTurn .6s ease-in-out; }
.yago-tool[aria-checked="true"]:not(:disabled):hover .ar { animation: yagoToolTurnOn .6s ease-in-out; }
@media (prefers-reduced-motion: reduce) { .yago-tool svg * { transition: none !important; animation: none !important; } }
/* başlık satırı: sütun adları araç sütunlarının tam üstünde */
.yago-list-head { position: sticky; top: -8px; z-index: 6; background: #f8f6f2; }
[data-sb-slim] .yago-row-trail:not([data-tools]) { width: auto !important; }
.yago-list-cap { font-size: 8px; line-height: 10px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: #a39b91; white-space: nowrap; user-select: none; cursor: default; }
`;
/** KAPAK / ÇEKMECE TİPİ: on tip iki sıra kartta — resim üstte (DoorTypeArt), ad altta; seçili kart koyu. Üst sıra açılan kapaklar, alt sıra
 *  katlanır · çekmece · yönsüz · sabit · boş. `disabled[tip]` = o tip şu an verilemez (değer = nedeni, ipucunda yazar). */
export function DoorTypeBar({ value, hint, disabled, onPick }: {
  value: DoorType | null; hint: string; disabled?: Partial<Record<DoorType, string>>; onPick: (t: DoorType) => void;
}) {
  // Verilemeyen tip soluk ama OKUNUR durur (yeni kullanıcı düğmeyi görsün); tıklanınca nedeni başlık satırında turuncu yazar.
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { setNote(null); }, [hint, value]);
  return (
    <div className="mb-1.5" title="Applies to the pieces selected in the drawing below (click a piece; Shift/Ctrl+click adds more; none selected = all of them)">
      <div className="px-0.5 pb-1 flex items-center gap-2 min-w-0">
        <span className="yago-section shrink-0">Door / drawer type</span>
        <span data-type-hint data-type-note={note ? "on" : undefined} title={note ? undefined : 'Click a piece in the drawing to change only that one'} className={`yago-hint min-w-0 truncate ${note ? '!text-orange-700 font-medium' : ''}`}>{note ?? hint}</span>
        <div className="flex-1 h-px bg-[#e9e4dd]" />
      </div>
      <div className="grid grid-cols-5 gap-1" style={{ fontFamily: UI_FONT }}>
        {DOOR_TYPES.map(t => {
          const on = value === t, off = disabled?.[t];
          return (
            <button key={t} type="button" data-door-type={t} aria-pressed={on} aria-disabled={!!off} title={off ? `${DOOR_TYPE_TITLE[t]} · ${off}` : DOOR_TYPE_TITLE[t]}
              onClick={e => { stop(e); if (off) setNote(off); else onPick(t); }}
              className={`h-[46px] min-w-0 flex flex-col items-center justify-center gap-[4px] rounded-[7px] ring-1 outline-none transition-[background-color,color,box-shadow] duration-150 ${
                on ? 'bg-[#ffeddf] ring-[1.5px] ring-[#ef8f50] text-[#c2410c]'
                  : off ? 'bg-[#faf8f5] ring-[#e9e4dd] text-stone-400 hover:text-stone-500'
                    : 'bg-white ring-[#e3ddd4] text-stone-600 hover:bg-[#f6f3ee] hover:ring-[#cfc7bc] hover:text-stone-900'}`}>
              <DoorTypeArt type={t} height={20} />
              <span className="max-w-full truncate px-1 text-[10.5px] font-semibold leading-none tracking-[0.01em]">{DOOR_TYPE_LABEL[t]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════ 2. KART BLOKLARI ══════════════════════════════════════════════════
/* Görsel ipucu: değer hücresi hover / odakta anahtarını yayar (onHint), diyagram o ölçüyü turuncu vurgular. Metin ipucu bilerek yok. */
type HintProps = { hintKey: string; active: boolean; onHint: (k: string | null) => void };
export function HintCell({ hintKey, active, onHint, label, accent, passive, children }: HintProps & {
  label: string; accent?: boolean; passive?: boolean; children: React.ReactNode;
}) {
  const emit = () => { if (!passive) onHint(hintKey); };
  return (
    <div onClick={stop} onMouseEnter={emit} onFocusCapture={emit} onBlurCapture={() => onHint(null)}
      onMouseLeave={e => { if (!(e.currentTarget as HTMLElement).contains(document.activeElement)) onHint(null); }}
      className={`yago-cell min-w-0 h-full pl-2 pr-1 flex items-center gap-1 ${passive ? 'is-passive' : active || accent ? 'is-accent' : ''}`}>
      <span className={`flex-1 min-w-0 truncate ${CELL_LABEL} ${passive ? 'opacity-60' : active ? '!text-orange-700' : ''}`}>{label}</span>
      {children}
    </div>
  );
}

/* ───────────── DİYAGRAM ORTAKLARI (kanal kesiti + ayak planı) ───────────── */
const O = '#ea580c', OF = '#fdba74', MUTE = '#b8aea0', TXT = '#8f877c', DARK = '#57534e';
const DiagramSvg = ({ w, h, className, children }: Kids & { w: number; h: number; className?: string }) => (
  <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet" className={`block rounded-[7px] bg-[#fbfaf7] ring-1 ring-[#e9e4dd] ${className ?? ''}`}
    aria-hidden>{children}</svg>
);
/** Ölçü çizgisi (uçları çentikli), değer yazısı, soluk not, vurgu dolgusu — `active` anahtarı turuncu. */
function diagramKit(active: string | null, { fs, noteFs, tick, wOn }: { fs: number; noteFs: number; tick: number; wOn: number }) {
  const on = (k: string) => active === k;
  const dim = (xa: number, ya: number, xb: number, yb: number, k: string) => {
    const vert = Math.abs(xb - xa) < 0.01;
    const end = (x: number, y: number) => (vert ? <line x1={x - tick} y1={y} x2={x + tick} y2={y} /> : <line x1={x} y1={y - tick} x2={x} y2={y + tick} />);
    return <g stroke={on(k) ? O : MUTE} strokeWidth={on(k) ? wOn : 0.9}><line x1={xa} y1={ya} x2={xb} y2={yb} />{end(xa, ya)}{end(xb, yb)}</g>;
  };
  const txt = (x: number, y: number, s: string, k: string, anchor: 'start' | 'middle' | 'end' = 'middle') => (
    <text x={x} y={y} fontSize={fs} fontWeight={700} fill={on(k) ? O : DARK} textAnchor={anchor} fontFamily={UI_FONT}
      style={{ fontVariantNumeric: 'tabular-nums' }}>{s}</text>
  );
  const note = (x: number, y: number, s: string, p?: React.SVGProps<SVGTextElement>) => (
    <text x={x} y={y} fontSize={noteFs} fill={TXT} fontFamily={UI_FONT} {...p}>{s}</text>
  );
  const mark = (k: string, x: number, y: number, w: number, h: number) => on(k) && <rect x={x} y={y} width={w} height={h} fill={OF} stroke={O} strokeWidth={1} />;
  return { on, dim, txt, note, mark };
}

/** Kanal kesit diyagramı (plan, ölçeksiz): arka üstte, ön altta; sınır paneli sağda. `inset` verilirse (hızlı gövde) In ölçekli. */
export function BackGrooveDiagram({ active, grooved, t, setback, front, rear, depth, inset, sideGap, sideT = 18, className }: {
  active: string | null; grooved: boolean; t: number; setback: number; front: number; rear: number; depth: number; inset?: number; className?: string;
  /** ÇAKMA: yan panelin dış yüzünden arkalığın ucuna boşluk (verilirse ölçüsüyle gösterilir) + yan panelin kalınlığı */ sideGap?: number; sideT?: number;
}) {
  const W = BACK_DIAGRAM_W, H = BACK_DIAGRAM_H, T = 15, PX0 = 132, PX1 = 164, D = 7, F = 6, R = 6;
  // Panel genişliği 32 px ≈ 18 mm; In verilmişse giriş o ölçekte (6..24 px), yoksa temsili 16
  const IN = inset == null ? 16 : Math.max(6, Math.min(24, (inset / 18) * (PX1 - PX0)));
  // Kanallı: arkalık panelin arka yüzünden S içeride, panele IN girer. Çakma: panelin arkasında, ucunu örter.
  // Yan boşluk: panel genişliğiyle orantılı, küçük değer de görünsün (en az 3 px)
  const gap = !grooved && sideGap ? Math.max(3, Math.min(1, sideGap / Math.max(1, sideT)) * (PX1 - PX0)) : 0, bx1 = PX1 - gap;
  const rear0 = grooved ? 20 : 36, S = grooved ? 26 : 0;
  const by0 = grooved ? rear0 + S : rear0 - T, by1 = by0 + T;   // arkalık parçası: by0 = arka yüzü (üst), by1 = ön yüzü (alt)
  const gx1 = PX0 + IN + D, gy0 = by0 - R, gy1 = by1 + F;        // kanal: üstte arka payı (R), altta ön payı (F)
  const { on, dim, txt, note, mark } = diagramKit(active, { fs: 10.2, noteFs: 9.2, tick: 3, wOn: 1.3 });
  const lblX = (PX0 + PX1) / 2 + 3, lblY = H - 21;
  return (
    <DiagramSvg w={W} h={H} className={className}>
      {note(8, 13, 'rear')}{note(8, H - 7, 'front ↓')}
      <line x1={6} y1={rear0} x2={PX1 + 10} y2={rear0} stroke={MUTE} strokeWidth={0.8} strokeDasharray="3 2.5" />
      <rect x={PX0} y={rear0} width={PX1 - PX0} height={H - 6 - rear0} fill="#ebe4d9" stroke="#a39a8d" strokeWidth={1} />
      {note(lblX, lblY, 'panel', { textAnchor: 'middle', transform: `rotate(-90 ${lblX} ${lblY})` })}
      {grooved && <>
        <rect x={PX0} y={gy0} width={gx1 - PX0} height={gy1 - gy0} fill="#ffffff" stroke={O} strokeOpacity={0.75} strokeWidth={0.9} strokeDasharray="2.5 2" />
        {mark('gb', PX0, gy0, gx1 - PX0, R)}
        {mark('gf', PX0, by1, gx1 - PX0, F)}
        {mark('gd', PX0 + IN, gy0, D, gy1 - gy0)}
      </>}
      <rect x={10} y={by0} width={(grooved ? PX0 + IN : bx1) - 10} height={T} fill={on('t') ? '#fed7aa' : '#f3ece2'} stroke={on('t') ? O : '#78716c'}
        strokeWidth={1.1} />
      {note(64, by0 + T / 2 + 3, 'back panel', { fill: '#78716c', textAnchor: 'middle' })}
      {dim(20, by0, 20, by1, 't')}{txt(20, by1 + 12, `T ${fmt1(t)}`, 't')}
      {grooved ? <>
        {dim(100, rear0, 100, by0, 'setback')}{txt(105, (rear0 + by0) / 2 + 3.5, `S ${fmt1(setback)}`, 'setback', 'start')}
        {txt(W - 6, gy0 + 3, `R ${fmt1(rear)}`, 'gb', 'end')}
        {txt(W - 6, gy1 + 7, `F ${fmt1(front)}`, 'gf', 'end')}
        {txt(PX0 + IN + D / 2, gy1 + 13, `D ${fmt1(depth)}`, 'gd')}
        {inset != null && <>
          {mark('in', PX0, by0, IN, T)}
          <g stroke={on('in') ? O : TXT} strokeWidth={on('in') ? 1.3 : 0.9}>
            <line x1={PX0} y1={by0 + T / 2} x2={PX0 + IN} y2={by0 + T / 2} /><line x1={PX0 + IN} y1={by0 + 3} x2={PX0 + IN} y2={by1 - 3} />
          </g>
          {txt(PX0 - 4, by1 + 12, `In ${fmt1(inset)}`, 'in', 'end')}
        </>}
      </> : sideGap == null ? note(PX1, by0 - 5, 'nailed on', { fontWeight: 700, textAnchor: 'end' }) : <>
        {/* dolabın DIŞ yüzü yukarı uzatılır; arkalığın ucu ile arası = boşluk */}
        {gap > 0 && <rect x={bx1} y={by0} width={gap} height={T} fill={on('sg') ? OF : '#ffffff'} stroke={O} strokeOpacity={0.8} strokeWidth={0.9} strokeDasharray="2.5 2" />}
        <line x1={PX1} y1={by0 - 13} x2={PX1} y2={rear0} stroke={on('sg') ? O : MUTE} strokeWidth={0.8} strokeDasharray="3 2.5" />
        {gap > 0 ? <><line x1={bx1} y1={by0 - 13} x2={bx1} y2={by0} stroke={on('sg') ? O : MUTE} strokeWidth={0.8} />{dim(bx1, by0 - 8, PX1, by0 - 8, 'sg')}</>
          : <circle cx={PX1} cy={by0 - 8} r={2} fill={on('sg') ? O : '#fff'} stroke={on('sg') ? O : MUTE} strokeWidth={1} />}
        {txt(PX1 + 6, by0 - 4.5, `Gap ${fmt1(sideGap)}`, 'sg', 'start')}
        {note(PX1 + 6, H - 7, 'outside')}
      </>}
    </DiagramSvg>
  );
}
/** Arkalık kartı kanal bloğu: 4 eşit satır (satır yüksekliği BACK_ROW_H) — diyagram yüksekliği bloğun tamamı. */
export const BACK_ROW_H = 28, BACK_ROW_GAP = 4, BACK_BLOCK_H = 4 * BACK_ROW_H + 3 * BACK_ROW_GAP;
/** Kesit diyagramı viewBox'ı: blok yüksekliğinde, GENİŞ (en-boy ≈ 1.8) — hücreler dar, diyagram geniş. */
export const BACK_DIAGRAM_W = 224, BACK_DIAGRAM_H = BACK_BLOCK_H;

/* KÜTÜPHANE SATIRI (Accessories listeleri: ayak · dizilim · bağlayıcı · ray · kasa · menteşe · set · kalkar · askı) — Goker, 24 Ara 2026:
   "liste halinde olan arayüzler çok karışık". Eski satır: küçük resim + teknik alt yazı + 3–5 etiketsiz gri ikon (uyarı · yıldız · kalem ·
   kopya · çöp) — her satırda, hepsi aynı ağırlıkta. Yeni satır KAPALIYKEN yalnız RESİM + AD (kullanılan satırda "✓ In use"). Satıra tıklanınca
   YALNIZ o satır açılır: teknik özet + YAZILI düğmeler (Use this · Edit · Copy · Delete). Aynı anda tek satır açık; çift tık doğrudan düzenler. */
const useLibRow = createStore<{ open: string | null }>(() => ({ open: null }));
const LIB_BTN = 'h-[26px] px-2 rounded-[7px] flex items-center gap-1 text-[11.5px] font-semibold transition-colors';
export function LibRow({ id, data, art, artW = 64, artH = 44, name, sub, title, inUse, onUse, onUnuse, useLabel = 'Use this', useTitle, onEdit, editTitle, onCopy, onDelete, deleteTitle, mark, note, dim }: {
  /** listede tekil kimlik (açık satırın anahtarı) */ id: string; /** data-* öznitelikleri */ data?: Record<string, string>;
  art: React.ReactNode; artW?: number; artH?: number; name: string; /** teknik özet — yalnız açık satırda */ sub?: React.ReactNode; title?: string;
  /** "kendiliğinden gelen" (varsayılan) kayıt */ inUse?: boolean; onUse?: () => void; /** işareti kaldır (varsa) */ onUnuse?: () => void; useLabel?: string; useTitle?: string;
  onEdit: () => void; editTitle?: string; onCopy?: () => void; onDelete?: () => void; deleteTitle?: string;
  /** güven rozeti vb. — açık satırda adın yanında */ mark?: React.ReactNode; /** kısa not (ör. "3 sets") */ note?: React.ReactNode; dim?: boolean;
}) {
  const key = `${Object.keys(data ?? {})[0] ?? 'row'}:${id}`, open = useLibRow(s => s.open === key);
  const toggle = () => useLibRow.setState({ open: open ? null : key });
  return (
    <div {...(data ?? {})} data-lib-row={open ? 'open' : 'closed'} className={`w-full min-w-0 rounded-[9px] transition-shadow ${open ? 'bg-[#fffaf5] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e7e1d8] hover:ring-[#c9c1b5]'} ${dim ? 'opacity-60' : ''}`}>
      <button type="button" aria-expanded={open} onClick={e => { stop(e); toggle(); }} onDoubleClick={e => { stop(e); onEdit(); }} title={title ?? name}
        className="w-full min-w-0 pl-1.5 pr-2 flex items-center gap-2.5 text-left" style={{ height: artH + 10 }}>
        <span className="shrink-0 rounded-[7px] overflow-hidden bg-[#fbfaf7] ring-1 ring-[#efebe4] flex items-center justify-center" style={{ width: artW, height: artH }}>{art}</span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-stone-800">{name}</span>
        {note != null && !inUse && <span className="shrink-0 text-[10.5px] text-stone-400 tabular-nums">{note}</span>}
        {inUse ? <span data-lib-inuse className="shrink-0 h-[20px] pl-1 pr-2 rounded-full bg-[#ea580c] text-white text-[10.5px] font-semibold flex items-center gap-0.5"><Check size={11} strokeWidth={3} />In use</span>
          : <ChevronDown size={14} strokeWidth={2.2} className={`shrink-0 text-stone-300 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />}
      </button>
      {open && (
        <div className="px-2 pb-2 flex flex-col gap-1.5" onClick={stop}>
          {(sub != null || mark != null) && <div className="flex items-center gap-1.5 min-w-0">{mark}<span className="min-w-0 flex-1 text-[11px] leading-snug text-stone-500 tabular-nums">{sub}</span></div>}
          <div className="flex flex-wrap items-center gap-1" data-lib-actions>
            {onUse && !inUse && <button type="button" data-lib-use title={useTitle ?? 'Make it the one that comes by itself'} onClick={e => { stop(e); onUse(); }}
              className={`${LIB_BTN} bg-[#ea580c] text-white hover:bg-[#c2410c]`}><Star size={12} strokeWidth={2.2} fill="#fff" />{useLabel}</button>}
            {onUnuse && inUse && <button type="button" data-lib-unuse title={useTitle ?? 'Stop using it by itself'} onClick={e => { stop(e); onUnuse(); }}
              className={`${LIB_BTN} bg-white text-stone-600 ring-1 ring-[#ddd6cb] hover:text-stone-900`}><Star size={12} strokeWidth={2} />Unmark</button>}
            <button type="button" data-lib-edit title={editTitle ?? 'Edit'} onClick={e => { stop(e); onEdit(); }}
              className={`${LIB_BTN} bg-white text-stone-700 ring-1 ring-[#ddd6cb] hover:text-stone-900 hover:ring-[#b8afa3]`}><Pencil size={12} strokeWidth={2} />Edit</button>
            {onCopy && <button type="button" data-lib-copy title="Duplicate" onClick={e => { stop(e); onCopy(); }}
              className={`${LIB_BTN} bg-white text-stone-700 ring-1 ring-[#ddd6cb] hover:text-stone-900 hover:ring-[#b8afa3]`}><Copy size={12} strokeWidth={2} />Copy</button>}
            <span className="flex-1" />
            {onDelete && <button type="button" data-lib-delete title={deleteTitle ?? 'Delete'} onClick={e => { stop(e); onDelete(); }}
              className={`${LIB_BTN} text-stone-500 hover:text-red-600 hover:bg-red-50`}><Trash2 size={12} strokeWidth={2} />Delete</button>}
          </div>
        </div>
      )}
    </div>
  );
}
/** RESİMLİ SEÇİM (yan yana kartlar: resim + ad; seçili = turuncu çerçeve). Yazıyı okumayan kullanıcı resimden seçer. */
export function PicPick<T extends string>({ value, options, onPick, data, h = 40 }: { value: T; options: Array<{ v: T; label: string; title?: string; art: React.ReactNode; /** seçilemez — nedeni (ipucunda) */ off?: string }>; onPick: (v: T) => void; data?: string; h?: number }) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }} data-seg={data}>
      {options.map(o => {
        const on = o.v === value, off = !on && !!o.off;
        return (
          <button key={o.v} type="button" data-seg-opt={o.v} aria-pressed={on} aria-disabled={off || undefined} title={off ? o.off : o.title ?? o.label} onClick={e => { stop(e); if (!on && !off) onPick(o.v); }}
            className={`flex flex-col items-center gap-1 rounded-[9px] px-1 pt-1 pb-1.5 transition-[box-shadow,background-color] duration-150 ${on ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : off ? 'bg-[#faf8f5] ring-1 ring-[#ece7df] opacity-45 cursor-default' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0]'}`}>
            <svg viewBox="0 0 56 40" height={h} aria-hidden>{o.art}</svg>
            <span className={`text-[11px] font-semibold leading-none ${on ? 'text-[#9a3412]' : 'text-stone-700'}`}>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
/** Hızlı gövde resimleri (56 × 40, önden): taban = düz · ayaklı · bazalı — arkalık (üstten kesit; ön altta) = yok · çakma · kanallı. */
const QB_INK = '#6b6258', QB_FILL = '#efe9df', QB_ACC = '#ea580c';
const qbBaseArt = (k: QuickBodyBase) => (
  <>
    <path d="M6 37h44" stroke="#b8afa3" strokeWidth={1.2} />
    {k === 'plain' && <rect x={14} y={7} width={28} height={30} fill={QB_FILL} stroke={QB_INK} strokeWidth={1.4} />}
    {k === 'legs' && <>
      <rect x={14} y={5} width={28} height={25} fill={QB_FILL} stroke={QB_INK} strokeWidth={1.4} />
      <path d="M18.5 30v7M37.5 30v7" stroke={QB_ACC} strokeWidth={3} strokeLinecap="round" />
    </>}
    {k === 'plinth' && <>
      <path d="M14 5h28v32h-2.6v-7H16.6v7H14z" fill={QB_FILL} stroke={QB_INK} strokeWidth={1.4} strokeLinejoin="round" />
      <rect x={16.6} y={30.6} width={22.8} height={6.4} fill={QB_ACC} opacity={0.85} />
    </>}
  </>
);
const qbBackArt = (k: 'none' | BackPlacement) => (
  <>
    <rect x={10} y={8} width={4.5} height={27} fill={QB_FILL} stroke={QB_INK} strokeWidth={1.2} /><rect x={41.5} y={8} width={4.5} height={27} fill={QB_FILL} stroke={QB_INK} strokeWidth={1.2} />
    {k === 'none' && <path d="M14.5 8.6h27" stroke="#b8afa3" strokeWidth={1.2} strokeDasharray="2.5 2.5" />}
    {k === 'outer' && <rect x={10} y={4.4} width={36} height={3.2} fill={QB_ACC} />}
    {k === 'inner' && <rect x={12.4} y={11.5} width={31.2} height={3.2} fill={QB_ACC} />}
    <text x={28} y={33} textAnchor="middle" fontSize={7} fontWeight={600} fill="#a39b91" fontFamily="Inter, system-ui, sans-serif">front</text>
  </>
);
/** Üst / alt yüz resmi (56 × 40, eğik): yok (kesik çerçeve) · traverse (önde + arkada iki kısa parça) · tam panel — yüzün parçası turuncu. */
const qbFaceArt = (face: 'top' | 'bottom', c: FaceChoice) => {
  const W = 30, H = 21, D = 17, T = 2.6, KX = 0.56, KY = 0.34, OX = (56 - (W + D * KX)) / 2, OY = (40 + H + D * KY) / 2;
  const P = (x: number, y: number, z: number) => `${(OX + x + z * KX).toFixed(1)},${(OY - y - z * KY).toFixed(1)}`;
  const y0 = face === 'top' ? H - T : 0, y1 = y0 + T;
  const box = (key: string, x0: number, x1: number, a: number, b: number, z0: number, z1: number, pal: [string, string, string], stroke: string) => (
    <g key={key} stroke={stroke} strokeWidth={0.8} strokeLinejoin="round">
      <polygon points={[P(x1, a, z0), P(x1, a, z1), P(x1, b, z1), P(x1, b, z0)].join(' ')} fill={pal[2]} />
      <polygon points={[P(x0, b, z0), P(x1, b, z0), P(x1, b, z1), P(x0, b, z1)].join(' ')} fill={pal[1]} />
      <polygon points={[P(x0, a, z0), P(x1, a, z0), P(x1, b, z0), P(x0, b, z0)].join(' ')} fill={pal[0]} />
    </g>
  );
  const ACC: [string, string, string] = ['#f59e58', '#fbbf8a', '#ea7a2a'], side = (key: string, x0: number) => box(key, x0, x0 + T, 0, H, 0, D, TILE_CTX, '#b8afa3');
  const part = c === 'panel' ? [box('p', T, W - T, y0, y1, 0, D, ACC, '#c2410c')]
    : c === 'rails' ? [box('r', T, W - T, y0, y1, D - 5, D, ACC, '#c2410c'), box('f', T, W - T, y0, y1, 0, 5, ACC, '#c2410c')]
      : [<polygon key="n" points={[P(T, y1, 0), P(W - T, y1, 0), P(W - T, y1, D), P(T, y1, D)].join(' ')} fill="none" stroke="#b8afa3" strokeWidth={0.9} strokeDasharray="2.4 2" strokeLinejoin="round" />];
  // ressam sırası: sol yan → (alt yüzde parça) → sağ yan → (üst yüzde parça)
  return <>{side('l', 0)}{face === 'bottom' && part}{side('r', W - T)}{face === 'top' && part}</>;
};
/* ───────────────────────────── HIZLI GÖVDE (Body) ─────────────────────────────
   Taban (Plain / Legs / Plinth), köşe birleşimleri, baza / ayak ölçüleri, arkalık. Onay → applyQuickBody. */
const QB_BASE_ITEMS: SegItem[] = [
  { key: 'plain', label: 'Plain', title: 'Sits on the floor: bottom panel at the base, any corner joints' },
  { key: 'legs', label: 'Legs', title: 'On legs: the cube is the total height — panels sit leg-height above the floor, legs underneath' },
  { key: 'plinth', label: 'Plinth', title: 'Plinth: sides reach the floor, bottom panel raised by the plinth height, kick panels front / rear' },
];
const QB_CORNER_TITLE: Record<CornerKey, string> = { tl: 'Top-left', tr: 'Top-right', bl: 'Bottom-left', br: 'Bottom-right' };
export const QB_CELL_ROW = { gridAutoRows: `${BACK_ROW_H}px`, rowGap: BACK_ROW_GAP } as const;
const qbField = (w: number, passive?: boolean): React.CSSProperties =>
  ({ ...FIELD_INPUT, width: w, flexShrink: 0, textAlign: 'right', ...(passive ? PASSIVE_INPUT : {}) });

/** Taslaklı sayı girişi: Enter / blur onaylar, Esc geri alır. */
export function QbNum({ value, onCommit, passive, w = 34, min = 0, max, autoFocus, fine }: {
  value: number; onCommit: (v: number) => void; passive?: boolean; w?: number; min?: number; max?: number;
  /** açılınca odaklan (tıkla → yaz → Enter akışı) */ autoFocus?: boolean;
  /** iki ondalık (bant kalınlığı: 0,45 mm) — varsayılan bir ondalık */ fine?: boolean;
}) {
  const [draft, setDraft] = useDraft(value);
  const rnd = (v: number) => (fine ? Math.round(v * 100) / 100 : round1(v));
  const commit = () => {
    if (draft == null) return;
    const v = parseNum(draft); setDraft(null);
    if (!Number.isFinite(v)) return;
    const c = Math.min(max ?? Infinity, Math.max(min, v));
    if (Math.abs(c - value) > 1e-6) onCommit(rnd(c));
  };
  return (
    <input type="text" inputMode="decimal" data-commit value={passive ? '—' : draft ?? (fine ? String(rnd(value)) : fmt1(value))} disabled={passive} autoFocus={autoFocus && !passive}
      onChange={e => setDraft(e.target.value)} onBlur={commit} onFocus={e => e.target.select()}
      onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(null); }} onClick={stop}
      className="yago-field" style={qbField(w, passive)} />
  );
}
/** Küçük anahtar (koyu = açık). */
export function QbSwitch({ on, onToggle, title, disabled }: { on: boolean; onToggle: () => void; title?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} title={title} disabled={disabled} onClick={e => { stop(e); if (!disabled) onToggle(); }}
      className={`relative shrink-0 w-[28px] h-[16px] rounded-full transition-colors duration-150
        ${disabled ? 'bg-[#ebe5dc] cursor-not-allowed' : on ? 'bg-[#ef9257] hover:bg-[#e9813e]' : 'bg-[#d6cfc3] hover:bg-[#c3bbae]'}`}>
      <span className={`absolute top-[2px] w-[12px] h-[12px] rounded-full bg-white shadow-[0_1px_2px_rgba(40,30,20,0.3)] transition-[left] duration-150
        ${on ? 'left-[14px]' : 'left-[2px]'}`} />
    </button>
  );
}
export function QbSelect<T extends string>({ value, options, onChange, passive, w = 44 }: {
  value: T; options: Array<{ v: T; label: string }>; onChange: (v: T) => void; passive?: boolean; w?: number;
}) {
  return (
    <select value={value} disabled={passive} onChange={e => onChange(e.target.value as T)} onClick={stop} className="yago-field appearance-none cursor-pointer"
      style={{ ...qbField(w, passive), paddingRight: 2 }}>
      {options.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
    </select>
  );
}
/** KATMAN SEÇİCİ (paneller / gruplar / yerleştirme): renk noktası + Auto (rolüne göre ya da grubundan) ya da katman yöneticisindeki katmanlar. */
export function LayerPick({ value, effective, onChange, title, autoText = 'Auto' }: {
  value: string | null; /** şu an geçerli katman (Auto iken gösterilen) */ effective: string | null; onChange: (id: string | null) => void; title: string; autoText?: string;
}) {
  const layers = useAppStore(st => st.accessoryLayers), eff = layers.find(l => l.id === (value ?? effective));
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0" title={title} onClick={stop} data-layer-pick>
      <span className="shrink-0 w-[10px] h-[10px] rounded-full ring-1 ring-black/10" style={{ background: eff?.color ?? '#d6d0c6' }} />
      <QbSelect value={value ?? ''} w={112} onChange={v => onChange(v || null)}
        options={[{ v: '', label: `${autoText}${!value && eff ? ` · ${eff.name}` : ''}` }, ...layers.map(l => ({ v: l.id, label: l.name }))]} />
    </span>
  );
}
export const ReadCell = ({ label, title, className = '', children }: Kids & { label: string; title?: string; className?: string }) => (
  <div className={`${className} ${READ_CELL}`} title={title}>
    <span className={`flex-1 min-w-0 truncate ${CELL_LABEL}`}>{label}</span>
    {children}
  </div>
);
/** Giriş kutusu yazısıyla salt-okunur değer. */
export const ReadValue = ({ color, title, className = 'whitespace-nowrap pr-1', children }: Kids & { color: string; title?: string; className?: string }) => (
  <span className={className} style={{ ...FIELD_INPUT, width: 'auto', color }} title={title}>{children}</span>
);
/** Aynı ipucu durumuna bağlı hücreler: `cell` serbest içerik, `num` QbNum (pasiflik hücre ve giriş için ortak). */
export function hintCells(hint: string | null, onHint: (k: string | null) => void) {
  const cell = (label: string, k: string, body: React.ReactNode, passive?: boolean) => (
    <HintCell label={label} hintKey={k} active={hint === k} onHint={onHint} passive={passive}>{body}</HintCell>
  );
  // Sayısal hücrede birim her zaman yazılır.
  const num = (label: string, k: string, value: number, onCommit: (v: number) => void, passive?: boolean, min?: number, unit = 'mm') =>
    cell(label, k, <><QbNum value={value} min={min} passive={passive} onCommit={onCommit} />{unit && unitTxt(unit)}</>, passive);
  return { cell, num };
}

/* Üst / alt seçimi (None · Rails · Full) temsili dolabın kayıt etiketi satırında (RailCabinet.faceSeg). */
export type FaceChoice = 'none' | 'rails' | 'panel';
/** Yüzün seçimi: panel → Full panel; kayıt var ya da Rails seçildi (iki kayıt da "None" yapılsa bile) → Rails; yoksa None. */
const faceChoiceOf = (r: QuickBodyRails, railsPicked = false): FaceChoice =>
  r.panel ? 'panel' : railCountOf(r) > 0 || railsPicked ? 'rails' : 'none';
const FACE_CHOICES: Array<{ key: FaceChoice; label: string; tip: (face: 'top' | 'bottom') => string }> = [
  { key: 'none', label: 'None', tip: f => `No ${f} panel and no traverses — the ${f} stays open` },
  { key: 'rails', label: 'Traverse', tip: f => `Short traverses instead of a full ${f} panel — front / rear, horizontal or vertical` },
  { key: 'panel', label: 'Full', tip: f => `One full ${f} panel — traverses can still be added ${f === 'top' ? 'under' : 'on'} it` },
];
/** Yüz seçiminin kutu / yüz kısıtı (ör. ayaklıda alt None): yüz → seçenek → neden. */
export type FaceChoiceDisabled = Partial<Record<'top' | 'bottom', Partial<Record<FaceChoice, string>>>>;

/* Köşeler temsili dolap üzerinde: dört ön köşede rozet; hover iki parçayı vurgular, tık değiştirir. "None" yüzün köşesinde rozet yok. */
type CornerTone = 'idle' | 'hot' | 'locked';
/** Köşe simgesi (x, y sol üst; w × h). */
function cornerGlyph(c: CornerKey, side: boolean, x: number, y: number, w: number, h: number, tone: CornerTone) {
  const T = Math.round(w * 0.24), left = c === 'tl' || c === 'bl', top = c === 'tl' || c === 'tr';
  const ox = left ? x : x + w, oy = top ? y : y + h, ix = ox + (left ? T : -T), iy = oy + (top ? T : -T);
  const vRect = { x: left ? ox : ix, y: side ? y : (top ? y + T : y), w: T, h: side ? h : h - T };
  const hRect = { x: side && left ? x + T : x, y: top ? oy : iy, w: side ? w - T : w, h: T };
  const pass = side ? vRect : hRect, butt = side ? hRect : vRect;
  const locked = tone === 'locked', hot = tone === 'hot';
  const strokeP = locked ? '#c7beb1' : hot ? O : '#6b6460';
  return (
    <g pointerEvents="none">
      <rect x={butt.x} y={butt.y} width={butt.w} height={butt.h} fill={locked ? '#f1ece4' : '#ebe4d9'} stroke={locked ? '#d9d1c5' : '#a39a8d'} strokeWidth={0.9} />
      <rect x={pass.x} y={pass.y} width={pass.w} height={pass.h} fill={locked ? '#e4ddd2' : hot ? '#fdba74' : '#d6c9b4'} stroke={strokeP} strokeWidth={1.1} />
      <line x1={side ? ix : ox} y1={side ? oy : iy} x2={ix} y2={iy} stroke={strokeP} strokeWidth={1.1} />
    </g>
  );
}
/** Köşenin kısa yazısı ("Top passes") ve açıklaması (title). */
function cornerText(c: CornerKey, side: boolean, railFace: boolean, why?: string) {
  const top = c[0] === 't', face = top ? 'top' : 'bottom', what = railFace ? 'traverses' : `${face} panel`;
  const sub = side ? 'Side passes' : railFace ? 'Traverses pass' : top ? 'Top passes' : 'Bottom passes';
  const title = `${QB_CORNER_TITLE[c]}: ${side ? `the side panel passes — the ${what} sit${railFace ? '' : 's'} between the sides`
    : `the ${what} pass${railFace ? '' : 'es'} — the side ends at ${railFace ? 'them' : 'it'}`}${why ? ` · ${why}` : ' · click to swap'}`;
  return { sub, title };
}

/* ───────── ÜST / ALT: TEMSİLİ DOLAP ─────────
   Eğik izdüşümde küçük gövde (yanlar, üst / alt panel ya da kayıtlar, baza / ayak, arkalık, köşe birleşimleri), ölçülerle orantılı.
   Kayıta / boş yuvaya / etikete tık → alttaki tek şeritte düzenlenir; değer kutusu hover'ında ölçü çizimde vurgulanır.
   Ressam sırası `miniPaintOrder`. Tam panel dolu, yalnız kayıt yuvası seçiliyken saydam.
   Bu ÇİZİMİ iç çekmecenin ilave kabini kullanır (TopBottomBlock); hızlı gövde aynı kutuları GERÇEK ölçüde 3B sahnede çizer
   (miniCabinetModel `real` → Accessories.QuickBodyStage) — parça kuralı tek yerde. */
type RailSlot = { face: 'top' | 'bottom'; pos: 'front' | 'rear' };
const slotKey = (s: RailSlot) => `${s.face}-${s.pos}`;
const RAIL_SLOTS: RailSlot[] = [{ face: 'top', pos: 'front' }, { face: 'top', pos: 'rear' }, { face: 'bottom', pos: 'front' }, { face: 'bottom', pos: 'rear' }];
type MiniBox = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
type MiniKind = 'side' | 'panel' | 'rail' | 'back' | 'plinth' | 'leg' | 'ghost';
interface MiniPart { key: string; box: MiniBox; kind: MiniKind; slot?: RailSlot; /** seçim kutusu önizlemesi (kesik turuncu) */ preview?: boolean }
const MINI_KX = 0.52, MINI_KY = 0.3, MINI_T = 7;
const clampN = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** [ön, üst, sağ] yüz dolguları. */
const MINI_FILL: Record<string, [string, string, string]> = {
  side: ['#ece6dc', '#f7f3ed', '#ddd5c8'], panel: ['#e3d8c6', '#f0e8db', '#d4c7b1'], rail: ['#e6c294', '#f1d9b5', '#d6ad78'],
  back: ['#d2cabd', '#e2dcd2', '#c3baab'], plinth: ['#c2bbb2', '#d5cfc7', '#b1a99f'], leg: ['#6b6460', '#8a837d', '#57534e'],
  sel: ['#fdba74', '#fed7aa', '#f6a35c'], hot: ['#fde2c4', '#feecd8', '#f9cf9f'],
};
const RAIL_TYPE_LABEL: Record<RailKind, string> = { horizontal: 'Horizontal', vertical: 'Vertical', none: 'None' };
const PANEL_TITLE: Record<QuickBodyPanelKey, string> = { left: 'Left side', right: 'Right side', top: 'Top panel', bottom: 'Bottom panel' };
const EDGE_LABEL: Record<PanelEdgeDir, string> = { front: 'Front', rear: 'Rear', top: 'Top', bottom: 'Bottom', left: 'Left', right: 'Right' };

/** Ressam sırası: iki kutu bir eksende ayrıksa önde olan sonra çizilir; eksenler çelişirse izdüşümler örtüşmez (kenar eklenmez). */
function miniPaintOrder(parts: MiniPart[]): MiniPart[] {
  const E = 0.01, n = parts.length, after = parts.map(() => new Set<number>());
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = parts[i].box, b = parts[j].box, v: number[] = [];
    if (a.x0 >= b.x1 - E) v.push(1); else if (b.x0 >= a.x1 - E) v.push(-1);
    if (a.y0 >= b.y1 - E) v.push(1); else if (b.y0 >= a.y1 - E) v.push(-1);
    if (a.z1 <= b.z0 + E) v.push(1); else if (b.z1 <= a.z0 + E) v.push(-1);
    if (!v.length || v.some(x => x !== v[0])) continue;
    if (v[0] > 0) after[i].add(j); else after[j].add(i);
  }
  const done = new Set<number>(), out: MiniPart[] = [];
  while (out.length < n) {
    let k = parts.findIndex((_, i) => !done.has(i) && [...after[i]].every(j => done.has(j)));
    if (k < 0) k = parts.findIndex((_, i) => !done.has(i));
    done.add(k); out.push(parts[k]);
  }
  return out;
}

/** Temsili dolabın parçaları (çizim birimi; x sağa, y yukarı, z arkaya — ön z=0). Gövde oranı sınırlanır, kalınlık abartılır. */
function miniCabinetModel(cfg: QuickBodyConfig, W: number, H: number, D: number, legsOn: boolean, shown: Record<'top' | 'bottom', boolean>,
  /** açık traverse kutusu için etiket satırının altına / üstüne eklenen boşluk (çizim birimi) */ extra = { top: 0, bottom: 0 },
  /** seçim kutusunda üzerine gelinen tip: o yuva bu tiple ÖNİZLENİR (kesik turuncu) */ preview: { slot: RailSlot; kind: RailKind } | null = null,
  /** GERÇEK ÖLÇÜ (mm; hızlı gövdenin 3B sahnesi): oran / kalınlık abartısı ve "görünür kalsın" sınırları yok, ayak çizilmez (sahne dizilimden çizer) */ real = false) {
  // Büyük önizleme: kayıt etiketleri dolabın üstünde / altında kendi satırında (dolap genişliği etiketlerle sınırlanmaz).
  const VW = 448, T = real ? cfg.thickness : MINI_T, TB = 54 + extra.top, BB = 52 + extra.bottom;   // üst / alt etiket satırları (40 yüksek) hep var (yüz seçimi orada)
  const rh = clampN(H / Math.max(1, W), 0.7, 1.7), rd = clampN(D / Math.max(1, W), 0.55, 1.1);
  const s = Math.min(280 / (1 + rd * MINI_KX), 220 / (rh + rd * MINI_KY));
  const Wd = real ? W : s, Hd = real ? H : s * rh, Dd = real ? D : s * rd;
  /** çizimde alt / üst sınır (küçük ölçü de görünsün); gerçek ölçüde değer olduğu gibi */
  const lim = (v: number, a: number, b: number) => (real ? v : clampN(v, a, b));
  const OX = (VW - (Wd + Dd * MINI_KX)) / 2, OY = TB + Hd + Dd * MINI_KY, VH = OY + 22 + BB;
  const zmm = (v: number) => (v / Math.max(1, D)) * Dd, ymm = (v: number) => (v / Math.max(1, H)) * Hd, xmm = (v: number) => (v / Math.max(1, W)) * Wd;
  /** Panel ucu (cfg.ext, etkin değer) → çizim payı: orantılı ama görünür (3..14 birim). */
  const ev = (key: QuickBodyPanelKey, dir: PanelEdgeDir) => {
    const v = panelEdgeValue(cfg, key, dir); if (Math.abs(v) < 0.01) return 0;
    const d = dir === 'front' || dir === 'rear' ? zmm(Math.abs(v)) : dir === 'top' || dir === 'bottom' ? ymm(Math.abs(v)) : xmm(Math.abs(v));
    return Math.sign(v) * lim(d, 3, 14);
  };
  /** Paneli GEÇEN dikey traverse'in ucunda panel ucu traverse'e devredilir (motor edgeCutsFor ile aynı). */
  const passEnd = (key: QuickBodyPanelKey, dir: PanelEdgeDir) => (key === 'top' || key === 'bottom') && (dir === 'front' || dir === 'rear')
    && railPassesPanel(railsOf(cfg, key), dir);
  const evp = (key: QuickBodyPanelKey, dir: PanelEdgeDir) => (passEnd(key, dir) ? 0 : ev(key, dir));
  /** Kutuya panel uçlarını uygula (ön = z0, arka = z1, üst = y1, alt = y0, sol = x0, sağ = x1; + dışa). */
  const withExt = (key: QuickBodyPanelKey, b: MiniBox): MiniBox => ({
    x0: b.x0 - ev(key, 'left'), x1: b.x1 + ev(key, 'right'), y0: b.y0 - ev(key, 'bottom'), y1: b.y1 + ev(key, 'top'),
    z0: b.z0 - evp(key, 'front'), z1: b.z1 + evp(key, 'rear'),
  });
  const liftMm = Math.min(Math.max(0, baseLiftOf(cfg)), Math.max(0, H - 3 * cfg.thickness));
  const lift = liftMm > 0 ? lim(ymm(liftMm), 10, Hd * 0.2) : 0;
  const j = effectiveJoins(cfg), b = cfg.back, grooved = b.enabled && b.placement === 'inner';
  const bT = real ? b.thickness : 4, bS = grooved ? lim(zmm(b.setback), 3, 10) : 0;
  const R = { top: railsOf(cfg, 'top'), bottom: railsOf(cfg, 'bottom') };
  const sb = (mm: number) => (mm > 0 ? (real ? mm : Math.max(3, clampN(zmm(mm), 0, Dd * 0.3))) : 0);
  /** Kayıt kutusu (yok → null); `ghost` = boş yerin hayaleti (varsayılan yatay kayıt). Panel varsa kayıt panelin iç tarafında. */
  const railBox = (slot: RailSlot, spec: RailSpec, ghost = false): MiniBox | null => {
    const top = slot.face === 'top', front = slot.pos === 'front', withPanel = R[slot.face].panel, off = withPanel ? T : 0;
    const rel = ghost ? 'groove' : railBackRelOf(cfg, slot.face);
    // Panelli yüzde panel o uçtan kısaldıysa traverse (ve boş yuvanın hayaleti) onunla içeri gelir (motor pushRails `follow`).
    const follow = withPanel ? Math.max(0, -ev(slot.face, slot.pos)) : 0;
    const kind = ghost ? 'horizontal' : spec.kind, own = (ghost ? 0 : sb(spec.setback)) + follow;
    const infront = !front && rel === 'infront';
    if (kind === 'horizontal') {
      const w = lim(zmm(ghost ? 100 : spec.size), 8, Dd * 0.42), y0 = top ? Hd - T - off : lift + off;
      const z1 = front ? own + w : Dd - own - (infront ? bS + bT : 0);
      // Panelsiz + iki kayıt da yatay + köşe 'horiz' → kayıt yanların üstünden / altından geçer (effectiveJoins yalnız o durumda 'horiz' verir).
      const cl = top ? j.tl : j.bl, cr = top ? j.tr : j.br, pass = !ghost && !withPanel;
      return { x0: pass && cl === 'horiz' ? 0 : T, x1: pass && cr === 'horiz' ? Wd : Wd - T, y0, y1: y0 + T, z0: z1 - w, z1 };
    }
    if (kind === 'vertical') {
      const o = !ghost && spec.join === 'rail' ? 0 : off;      // paneli geçen dikey kayıt kenardan başlar
      const h = lim(ymm(spec.size), 10, Hd * 0.3), y0 = top ? Hd - o - h : lift + o;
      const back = infront ? own + bS + bT : own;
      const z0 = front ? own : Dd - back - T;
      return { x0: T, x1: Wd - T, y0, y1: y0 + h, z0, z1: z0 + T };
    }
    return null;
  };
  const parts: MiniPart[] = [];
  const rails: Partial<Record<string, MiniBox>> = {};
  for (const slot of RAIL_SLOTS) {
    const r = R[slot.face];
    // Önizleme: seçim kutusunda üzerine gelinen tip o yuvada çizilir (ölçü yoksa varsayılan 100 / 80).
    const pv = preview && slotKey(preview.slot) === slotKey(slot) ? preview.kind : null;
    const spec: RailSpec = pv ? { ...r[slot.pos], kind: pv, size: r[slot.pos].kind === pv ? r[slot.pos].size : pv === 'vertical' ? 80 : 100 } : r[slot.pos];
    const bx = railBox(slot, spec);
    if (bx) { rails[slotKey(slot)] = bx; parts.push({ key: slotKey(slot), box: bx, kind: 'rail', slot, preview: !!pv }); }
    else if (shown[slot.face]) parts.push({ key: `ghost-${slotKey(slot)}`, box: railBox(slot, spec, true)!, kind: 'ghost', slot });
  }
  const topPanel = R.top.panel, botPanel = R.bottom.panel;
  const sideY0 = cfg.base === 'legs' ? lift : 0;
  const side = (key: 'left' | 'right', x0: number, horizBottom: boolean, horizTop: boolean) => parts.push({ key, kind: 'side', box: withExt(key, {
    x0, x1: x0 + T, y0: horizBottom ? lift + T : sideY0, y1: horizTop ? Hd - T : Hd, z0: 0, z1: Dd }) });
  side('left', 0, j.bl === 'horiz', j.tl === 'horiz');
  side('right', Wd - T, j.br === 'horiz', j.tr === 'horiz');
  // Panel derinliği: paneli geçen dikey kayıtların yüzünde biter.
  const panelZ = (face: 'top' | 'bottom'): [number, number] => {
    const r = R[face], f = rails[`${face}-front`], b = rails[`${face}-rear`];
    return [f && r.front.kind === 'vertical' && r.front.join === 'rail' ? f.z1 : 0, b && r.rear.kind === 'vertical' && r.rear.join === 'rail' ? b.z0 : Dd];
  };
  if (topPanel) { const [z0, z1] = panelZ('top'); parts.push({ key: 'top', kind: 'panel', box: withExt('top', { x0: j.tl === 'horiz' ? 0 : T, x1: j.tr === 'horiz' ? Wd : Wd - T, y0: Hd - T, y1: Hd, z0, z1 }) }); }
  if (botPanel) { const [z0, z1] = panelZ('bottom'); parts.push({ key: 'bottom', kind: 'panel', box: withExt('bottom', { x0: j.bl === 'horiz' ? 0 : T, x1: j.br === 'horiz' ? Wd : Wd - T, y0: lift, y1: lift + T, z0, z1 }) }); }
  // Arkalık: kanallı → arka yüzden bS içeride; çakma → gövdenin arkasında. Referans varsa arka yüz = referans parçanın arka yüzü.
  if (b.enabled) {
    const refKey = backRefOf(cfg);
    const refBox = !refKey ? undefined : refKey === 'topRear' || refKey === 'bottomRear'
      ? rails[`${refKey === 'topRear' ? 'top' : 'bottom'}-rear`] : parts.find(x => x.key === refKey)?.box;
    const rearZ = refBox ? refBox.z1 : Dd;
    // Sınır: kanal ilişkili arka kayıt varsa kayıt (panel olsa da); yoksa panel; o da yoksa gövde kenarı.
    const boundY = (face: 'top' | 'bottom'): number => {
      const r = R[face], top = face === 'top';
      const rb = rails[`${face}-rear`];
      if (rb && railBackRelOf(cfg, face) === 'groove') return top ? rb.y0 : rb.y1;
      if (r.panel && !(r.rear.kind === 'vertical' && r.rear.join === 'rail')) return top ? Hd - T : lift + T;
      return top ? Hd : 0;
    };
    const sideG = xmm(Math.min(cfg.thickness, Math.max(0, b.sideGap ?? 0)));   // çakma: yanlardan bırakılan boşluk
    parts.push(grooved
      ? { key: 'back', kind: 'back', box: { x0: T, x1: Wd - T, y0: boundY('bottom'), y1: boundY('top'), z0: rearZ - bS - bT, z1: rearZ - bS } }
      : { key: 'back', kind: 'back', box: { x0: sideG, x1: Wd - sideG, y0: R.bottom.panel || R.bottom.rear.kind !== 'none' ? lift : 0, y1: Hd, z0: rearZ, z1: rearZ + bT } });
  }
  if (cfg.base === 'plinth' && lift > 0) {
    const pf = sb(cfg.plinth.front);
    parts.push({ key: 'plinth', kind: 'plinth', box: { x0: T, x1: Wd - T, y0: 0, y1: lift, z0: pf, z1: pf + T } });
    if (cfg.plinth.rearPlinth) {
      const pr = Dd - sb(cfg.plinth.rear);
      parts.push({ key: 'rear-plinth', kind: 'plinth', box: { x0: T, x1: Wd - T, y0: 0, y1: lift, z0: pr - T, z1: pr } });
    }
  }
  if (legsOn && lift > 0 && !real) {
    for (const [i, x] of [T + 3, Wd - T - 8].entries()) for (const [k, z] of [5, Dd - 10].entries()) {
      parts.push({ key: `leg-${i}${k}`, kind: 'leg', box: { x0: x, x1: x + 5, y0: 0, y1: lift, z0: z, z1: z + 5 } });
    }
  }
  return { VW, VH, Wd, Hd, Dd, OX, OY, T, lift, parts: real ? parts : miniPaintOrder(parts), rails, R };
}

/** TEMSİLİ DOLAP çizimi: parçalar + dört köşe etiketi; tıklanan yer `onPick`, üzerine gelinen `onHover`. `hint` = şerit hücresi ipucu. */
function RailCabinet({ cfg, W, H, D, legsOn, shown, choice, choiceDisabled, onChoice, sel, hover, hint, onPick, onHover, onCorner, pop, preview }: {
  cfg: QuickBodyConfig; W: number; H: number; D: number; legsOn: boolean; sel: RailSlot | null; hint: string | null;
  /** Traverse seçim kutusu: seçili yuvanın etiketinden açılır (üstte altına, altta üstüne), dolabı örtmez. */ pop?: { slot: RailSlot; node: React.ReactNode } | null;
  /** seçim kutusunda üzerine gelinen tip — yuvada önizlenir */ preview?: { slot: RailSlot; kind: RailKind } | null;
  /** yüz seçimi (None · Rails · Full) — etiket satırının ortasındaki şerit */ choice: Record<'top' | 'bottom', FaceChoice>;
  choiceDisabled?: FaceChoiceDisabled; onChoice: (face: 'top' | 'bottom', c: FaceChoice) => void;
  /** üzerine gelinen: kayıt yuvası (`top-front` …) ya da köşe rozeti (`corner-tl` …) */ hover: string | null;
  /** yüz "None" değil → yuvaları / etiketleri / köşe rozetleri çizilir */ shown: Record<'top' | 'bottom', boolean>;
  onPick: (s: RailSlot) => void; onHover: (k: string | null) => void;
  /** köşe birleşimini değiştir */ onCorner: (c: CornerKey) => void;
}) {
  // Kutu ölçüsü (px) ve SVG ölçeği (px / birim) ölçülür → kutunun yüksekliği kadar etiket satırı açılır.
  const wrapRef = useRef<HTMLDivElement>(null), popRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1.1), [popPx, setPopPx] = useState(0);
  const popKey = pop ? slotKey(pop.slot) : '';
  useEffect(() => {
    const w = wrapRef.current; if (!w) return;
    const measure = () => { setScale(Math.max(0.3, w.clientWidth / 448)); setPopPx(popRef.current ? popRef.current.offsetHeight : 0); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(w); if (popRef.current) ro.observe(popRef.current);
    return () => ro.disconnect();
  }, [popKey]);
  const PILL_W = 104, PILL_H = 40, POP_GAP = 7;
  const popUnits = pop && popPx ? popPx / scale + 2 * POP_GAP : 0;
  const m = miniCabinetModel(cfg, W, H, D, legsOn, shown,
    { top: pop?.slot.face === 'top' ? popUnits : 0, bottom: pop?.slot.face === 'bottom' ? popUnits : 0 }, preview ?? null);
  const joins = effectiveJoins(cfg), locked = lockedCorners(cfg);
  // Rozeti üzerinde olunan köşenin parçaları: yan + yüzün paneli (panel yoksa kayıtları); geçen 'pass', duran 'butt'.
  const hotCorner = hover?.startsWith('corner-') ? (hover.slice(7) as CornerKey) : null;
  const cornerRole = (key: string): 'pass' | 'butt' | null => {
    if (!hotCorner) return null;
    const face = hotCorner[0] === 't' ? 'top' : 'bottom', sideKey = hotCorner[1] === 'l' ? 'left' : 'right';
    const facePart = m.R[face].panel ? key === face : key === `${face}-front` || key === `${face}-rear`;
    if (key !== sideKey && !facePart) return null;
    return (joins[hotCorner] === 'side') === (key === sideKey) ? 'pass' : 'butt';
  };
  const P = (x: number, y: number, z: number) => [m.OX + x + z * MINI_KX, m.OY - y - z * MINI_KY] as const;
  const pts = (list: ReadonlyArray<readonly [number, number]>) => list.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const faceSel = (s?: RailSlot) => !!s && !!sel && sel.face === s.face && sel.pos === s.pos;
  const faceHot = (s?: RailSlot) => !!s && hover === slotKey(s);
  const hexOf = (b: MiniBox) => [P(b.x0, b.y0, b.z0), P(b.x1, b.y0, b.z0), P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1), P(b.x0, b.y1, b.z0)];
  const centerOf = (b: MiniBox) => P((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
  const part = (p: MiniPart) => {
    const b = p.box, s = p.slot;
    const on = faceSel(s), hot = !on && faceHot(s);
    const clickable = !!s;
    const handlers = s ? {
      onClick: (e: React.MouseEvent) => { stop(e); onPick(s); },
      onMouseEnter: () => onHover(slotKey(s)), onMouseLeave: () => onHover(null), style: { cursor: 'pointer' as const },
    } : {};
    const Face = s?.face === 'top' ? 'Top' : 'Bottom';
    const title = s ? `${Face} ${s.pos} traverse — click to change` : undefined;
    if (p.kind === 'ghost') return null;   // boş yuvalar en üstte (slotOverlay) — panel altında kalsa da görünür
    if (p.preview) {
      // Seçim kutusu önizlemesi: yarı saydam turuncu kutu, kesik kenar
      return (
        <g key={p.key} pointerEvents="none">
          {[[P(b.x1, b.y0, b.z0), P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x1, b.y1, b.z0)], [P(b.x0, b.y1, b.z0), P(b.x1, b.y1, b.z0), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1)],
            [P(b.x0, b.y0, b.z0), P(b.x1, b.y0, b.z0), P(b.x1, b.y1, b.z0), P(b.x0, b.y1, b.z0)]].map((f, i) => (
            <polygon key={i} points={pts(f)} fill={MINI_FILL.sel[i === 0 ? 2 : i === 1 ? 1 : 0]} fillOpacity={0.75} stroke={O} strokeWidth={1.2} strokeDasharray="3 2"
              strokeLinejoin="round" />
          ))}
        </g>
      );
    }
    const role = cornerRole(p.key);
    const pal = on || role === 'pass' ? MINI_FILL.sel : hot || role === 'butt' ? MINI_FILL.hot : MINI_FILL[p.kind];
    const stroke = on || role === 'pass' ? '#c2410c' : hot || role === 'butt' ? '#ea8a3c' : p.kind === 'leg' ? '#3f3a36' : p.kind === 'rail' ? '#a0703f' : '#7c736a';
    const sw = on || role === 'pass' ? 1.1 : 0.7;
    // Tam panel normal çizilir; yalnız o yüzün kayıt yuvası seçili / hover'dayken saydam.
    const pf = p.kind === 'panel' ? (p.key as 'top' | 'bottom') : null;
    const railFocus = !!pf && (sel?.face === pf || (!!hover && hover.startsWith(`${pf}-`)));
    const seeThrough = railFocus;
    const fo = seeThrough ? 0.25 : 1;
    const faces: Array<[ReadonlyArray<readonly [number, number]>, string]> = [
      [[P(b.x1, b.y0, b.z0), P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x1, b.y1, b.z0)], pal[2]],
      [[P(b.x0, b.y1, b.z0), P(b.x1, b.y1, b.z0), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1)], pal[1]],
      [[P(b.x0, b.y0, b.z0), P(b.x1, b.y0, b.z0), P(b.x1, b.y1, b.z0), P(b.x0, b.y1, b.z0)], pal[0]],
    ];
    return (
      <g key={p.key} data-part={p.key} {...handlers}>
        {title && <title>{title}</title>}
        {faces.map(([f, fill], i) => <polygon key={i} points={pts(f)} fill={fill} fillOpacity={fo} stroke={stroke} strokeWidth={sw} strokeLinejoin="round"
          strokeOpacity={seeThrough ? 0.7 : 1} />)}
        {/* ince kayıtlar kolay tıklansın: görünmez geniş çerçeve */}
        {clickable && <polygon points={pts(hexOf(b))} fill="none" stroke="transparent" strokeWidth={8} strokeLinejoin="round" />}
      </g>
    );
  };
  // Şerit hücresi ipucu: ölçü çizgisi (kayıt üzerinde) ya da çektirme bandı (kenardan kayıta).
  const hintMark = (() => {
    if (!hint) return null;
    const mm = /^(top|bottom)-(front|rear)-(size|setback)$/.exec(hint);
    if (!mm) return null;
    const slot: RailSlot = { face: mm[1] as RailSlot['face'], pos: mm[2] as RailSlot['pos'] };
    const b = m.rails[slotKey(slot)]; if (!b) return null;
    const spec = m.R[slot.face][slot.pos], top = slot.face === 'top', front = slot.pos === 'front';
    if (mm[3] === 'size') {
      const tick = (a: readonly [number, number], dx: number, dy: number) => <line x1={a[0] - dx} y1={a[1] - dy} x2={a[0] + dx} y2={a[1] + dy} />;
      if (spec.kind === 'horizontal') {
        const x = b.x0 + 10, a = P(x, b.y1, b.z0), c = P(x, b.y1, b.z1);
        return <g stroke={O} strokeWidth={1.6} strokeLinecap="round"><line x1={a[0]} y1={a[1]} x2={c[0]} y2={c[1]} />{tick(a, 3, 0)}{tick(c, 3, 0)}</g>;
      }
      const a = P(b.x1 - 10, b.y0, b.z0), c = P(b.x1 - 10, b.y1, b.z0);
      return <g stroke={O} strokeWidth={1.6} strokeLinecap="round"><line x1={a[0]} y1={a[1]} x2={c[0]} y2={c[1]} />{tick(a, 3, 0)}{tick(c, 3, 0)}</g>;
    }
    const y = spec.kind === 'horizontal' || top ? b.y1 : b.y0;
    const [z0, z1] = front ? [0, b.z0] : [b.z1, m.Dd];
    // Çektirme 0: ölçünün alındığı kenar çizilir (kayıt o kenarda).
    if (z1 - z0 < 0.5) {
      const ze = front ? 0 : m.Dd, a = P(b.x0, y, ze), c = P(b.x1, y, ze);
      return <line x1={a[0]} y1={a[1]} x2={c[0]} y2={c[1]} stroke={O} strokeWidth={2.2} strokeLinecap="round" />;
    }
    const band = [P(b.x0, y, z0), P(b.x1, y, z0), P(b.x1, y, z1), P(b.x0, y, z1)];
    return <polygon points={pts(band)} fill={O} fillOpacity={0.35} stroke={O} strokeWidth={1} strokeDasharray="3 2" />;
  })();
  // Etiketler: dolabın ÜSTÜNDEKİ satırda üst kayıtlar, ALTINDAKİ satırda alt kayıtlar; sol = ön, sağ = arka; çizgi parçanın merkezine.
  const pill = (slot: RailSlot) => {
    const r = m.R[slot.face], left = slot.pos === 'front', top = slot.face === 'top';
    const x = left ? 4 : m.VW - 4 - PILL_W, y = top ? 6 : m.VH - 4 - PILL_H;
    const spec = r[slot.pos];
    const value = spec.kind === 'none' ? '+ Add traverse' : `${RAIL_TYPE_LABEL[spec.kind]} ${fmt1(spec.size)}`;
    const k = slotKey(slot), on = !!sel && sel.face === slot.face && sel.pos === slot.pos, hot = !on && hover === k;
    const box = m.rails[k] ?? m.parts.find(p => p.key === `ghost-${k}`)?.box;
    const anchor = box ? centerOf(box) : null;
    const ex = left ? x + PILL_W - 18 : x + 18, ey = top ? y + PILL_H : y;
    return (
      <g key={`pill-${k}`} onClick={e => { stop(e); onPick(slot); }} onMouseEnter={() => onHover(k)} onMouseLeave={() => onHover(null)} style={{ cursor: 'pointer' }}>
        <title>{`${slot.face === 'top' ? 'Top' : 'Bottom'} ${slot.pos} traverse — click to change`}</title>
        {anchor && <>
          <line x1={ex} y1={ey} x2={anchor[0]} y2={anchor[1]} stroke={on || hot ? O : spec.kind === 'none' ? '#c9b9a5' : '#b98b5a'} strokeWidth={on ? 1.2 : 0.9}
            strokeDasharray={on || spec.kind !== 'none' ? undefined : '2.5 2.5'} />
          <circle cx={anchor[0]} cy={anchor[1]} r={3} fill={on || hot ? O : spec.kind === 'none' ? '#c9b9a5' : '#a0703f'} stroke="#fff" strokeWidth={1} />
        </>}
        <rect x={x} y={y} width={PILL_W} height={PILL_H} rx={8} fill={on ? '#fff4ec' : '#ffffff'} stroke={on ? O : hot ? '#c4bcb0' : spec.kind === 'none' ? '#d6cdbf' : '#e3ddd4'}
          strokeWidth={on ? 1.4 : 1} strokeDasharray={spec.kind === 'none' && !on ? '3.5 2.5' : undefined} />
        <text x={x + 10} y={y + 14} fontSize={8.6} fontWeight={700} letterSpacing="0.07em" fill={on ? '#c2410c' : TXT} fontFamily={UI_FONT}>
          {`${slot.face === 'top' ? 'TOP' : 'BOTTOM'} ${slot.pos === 'front' ? 'FRONT' : 'REAR'}`}
        </text>
        <text x={x + 10} y={y + 28} fontSize={11} fontWeight={650} fill={on ? '#9a3412' : spec.kind === 'none' ? '#c2410c' : DARK} fontFamily={UI_FONT}
          style={{ fontVariantNumeric: 'tabular-nums' }}>{value}</text>
      </g>
    );
  };
  // Köşe rozetleri: sol köşelerde dolabın solunda, sağ köşelerde sağ yanın dış yüzünde; üstte üst kenarla, altta taban (lift) ile hizalı.
  const BW = 34, BH = 28;
  const badge = (c: CornerKey) => {
    const top = c[0] === 't', left = c[1] === 'l', face = top ? 'top' : 'bottom';
    const [cx, cy] = P(left ? 0 : m.Wd, top ? m.Hd : m.lift, 0);
    const x = left ? cx - 6 - BW : cx + 6, y = top ? cy - 2 : cy - BH + 2;
    const side = joins[c] === 'side', why = locked[c], k = `corner-${c}`, isHot = hover === k && !why;
    const { sub, title } = cornerText(c, side, !m.R[face].panel, why);
    const tx = left ? x - 5 : x + BW + 5;
    return (
      <g key={k} data-corner={c} onClick={e => { stop(e); if (!why) onCorner(c); }} onMouseEnter={() => onHover(k)} onMouseLeave={() => onHover(null)}
        style={{ cursor: why ? 'default' : 'pointer' }}>
        <title>{title}</title>
        <rect x={x} y={y} width={BW} height={BH} rx={6} fill={isHot ? '#fff4ec' : why ? '#fbfaf8' : '#ffffff'} stroke={isHot ? O : why ? '#e6e0d6' : '#c9c0b3'}
          strokeWidth={isHot ? 1.4 : 1} />
        {cornerGlyph(c, side, x + 6, y + 5, BW - 12, BH - 10, why ? 'locked' : isHot ? 'hot' : 'idle')}
        {hover === k && (
          <text x={tx} y={y + BH / 2 + 3.3} fontSize={9.6} fontWeight={700} fill={why ? '#a39b91' : '#c2410c'} textAnchor={left ? 'end' : 'start'}
            fontFamily={UI_FONT} stroke="#faf8f4" strokeWidth={3} paintOrder="stroke">{why ? `${sub} · fixed` : sub}</text>
        )}
      </g>
    );
  };
  // Yüz seçimi kutusu: başlık (TOP / BOTTOM) + üç düğme (seçili koyu dolgu); simgeler yan kesit.
  const BTN_W: Record<FaceChoice, number> = { none: 60, rails: 82, panel: 54 }, BTN_H = 21, SEG_PAD = 4;
  const faceGlyph = (face: 'top' | 'bottom', c: FaceChoice, x: number, y: number, color: string) => {
    const top = face === 'top', h = 10, w = 14, ye = top ? y + 1.4 : y + h - 1.4;
    return (
      <g stroke={color} strokeWidth={1.6} strokeLinecap="round" fill="none">
        <line x1={x + 1} y1={y} x2={x + 1} y2={y + h} /><line x1={x + w} y1={y} x2={x + w} y2={y + h} />
        {c === 'none' && <line x1={x + 1} y1={ye} x2={x + w} y2={ye} strokeDasharray="2.2 1.8" strokeWidth={1.2} />}
        {c === 'rails' && <><line x1={x + 1} y1={ye} x2={x + 5.4} y2={ye} strokeWidth={2.5} /><line x1={x + w - 4.4} y1={ye} x2={x + w} y2={ye} strokeWidth={2.5} /></>}
        {c === 'panel' && <line x1={x + 1} y1={ye} x2={x + w} y2={ye} strokeWidth={2.7} />}
      </g>
    );
  };
  const faceSeg = (face: 'top' | 'bottom') => {
    const top = face === 'top', SEG_W = 2 * SEG_PAD + BTN_W.none + BTN_W.rails + BTN_W.panel;
    const rowY = top ? 6 : m.VH - 4 - PILL_H, x0 = (m.VW - SEG_W) / 2, by = rowY + PILL_H - SEG_PAD - BTN_H;
    let bx = x0 + SEG_PAD;
    return (
      <g key={`seg-${face}`} data-faceseg={face}>
        <rect x={x0} y={rowY} width={SEG_W} height={PILL_H} rx={8} fill="#ffffff" stroke="#d9d2c7" strokeWidth={1} />
        <text x={x0 + 8} y={rowY + 13} fontSize={8.6} fontWeight={700} letterSpacing="0.07em" fill={TXT} fontFamily={UI_FONT}>{top ? 'TOP' : 'BOTTOM'}</text>
        {FACE_CHOICES.map(o => {
          const on = choice[face] === o.key, why = on ? undefined : choiceDisabled?.[face]?.[o.key];
          const x = bx, w = BTN_W[o.key]; bx += w;
          const color = why ? '#c9c2b7' : on ? '#c2410c' : '#44403c';
          return (
            <g key={o.key} data-face={face} data-choice={o.key} aria-pressed={on} aria-disabled={!!why}
              onClick={e => { stop(e); if (!on && !why) onChoice(face, o.key); }} style={{ cursor: on || why ? 'default' : 'pointer' }}>
              <title>{why ?? o.tip(face)}</title>
              <rect x={x + 1} y={by} width={w - 2} height={BTN_H} rx={6} fill={on ? '#ffeddf' : '#f6f3ee'} stroke={on ? '#ef8f50' : why ? '#ebe6df' : '#e3ddd4'}
                strokeWidth={1} className={on || why ? '' : 'yago-seg-hover'} />
              {faceGlyph(face, o.key, x + 7, by + (BTN_H - 10) / 2, color)}
              <text x={x + 26} y={by + BTN_H / 2 + 3.4} fontSize={9.8} fontWeight={650} fill={color} fontFamily={UI_FONT}>{o.label}</text>
            </g>
          );
        })}
      </g>
    );
  };
  // Yuvalar en üstte: boş yuva kesik amber kutu, dolu traverse ana hatları da kesik amber (panelin ardında da görünsün).
  const slotOverlay = (s: RailSlot) => {
    const k = slotKey(s), on = faceSel(s), hot = !on && faceHot(s);
    const rb = m.rails[k], gp = m.parts.find(x => x.key === `ghost-${k}`);
    if (rb) {
      if (on || m.parts.find(x => x.key === k)?.preview) return null;
      return <polygon key={`xr-${k}`} points={pts(hexOf(rb))} fill="none" stroke={hot ? O : '#b98b5a'} strokeWidth={hot ? 1.3 : 0.9} strokeDasharray="3 2.2"
        strokeLinejoin="round" pointerEvents="none" />;
    }
    if (!gp) return null;
    const Face = s.face === 'top' ? 'Top' : 'Bottom';
    return (
      <g key={`gh-${k}`} onClick={e => { stop(e); onPick(s); }} onMouseEnter={() => onHover(k)} onMouseLeave={() => onHover(null)} style={{ cursor: 'pointer' }}>
        <title>{`${Face} ${s.pos}: no traverse — click to add one`}</title>
        <polygon points={pts(hexOf(gp.box))} fill={on ? 'rgba(234,88,12,0.16)' : hot ? 'rgba(234,88,12,0.12)' : 'rgba(214,160,96,0.10)'}
          stroke={on || hot ? O : '#c99a66'} strokeWidth={on ? 1.5 : 1.1} strokeDasharray="3.5 2.5" strokeLinejoin="round" />
        <polygon points={pts(hexOf(gp.box))} fill="none" stroke="transparent" strokeWidth={8} strokeLinejoin="round" />
      </g>
    );
  };
  const corners = (['tl', 'tr', 'bl', 'br'] as CornerKey[]).filter(c => shown[c[0] === 't' ? 'top' : 'bottom']);
  const fl = P(m.Wd / 2, 0, 0);
  // Seçim kutusunun yeri (px): tam genişlik, üst yuvada etiket satırının altında, alt yuvada üstünde; ok etiketin ortasını gösterir.
  const popTop = pop?.slot.face === 'top', pillCx = pop ? (pop.slot.pos === 'front' ? 4 + PILL_W / 2 : m.VW - 4 - PILL_W / 2) : 0;
  return (
    <div ref={wrapRef} className="relative">
      <DiagramSvg w={m.VW} h={m.VH} className="w-full">
        <g pointerEvents="visiblePainted">{m.parts.map(part)}</g>
        <g>{RAIL_SLOTS.filter(s => shown[s.face]).map(slotOverlay)}</g>
        {hintMark}
        {corners.map(badge)}
        <text x={fl[0]} y={Math.min(m.VH - 4, fl[1] + 13)} fontSize={9} fontWeight={700} letterSpacing="0.08em" fill="#c2410c" textAnchor="middle"
          fontFamily={UI_FONT}>FRONT</text>
        {RAIL_SLOTS.filter(s => shown[s.face]).map(pill)}
        {faceSeg('top')}
        {faceSeg('bottom')}
      </DiagramSvg>
      {pop && (
        <div ref={popRef} key={slotKey(pop.slot)} className="yago-pop absolute z-[2]"
          style={{ left: 4 * scale, right: 4 * scale, ...(popTop ? { top: (6 + PILL_H + POP_GAP) * scale } : { bottom: (4 + PILL_H + POP_GAP) * scale }) }}>
          {/* etiketi gösteren ok */}
          <span className="absolute w-[11px] h-[11px] rotate-45 bg-white" style={{
            left: (pillCx - 4) * scale - 5.5, ...(popTop ? { top: -6, borderLeft: '1px solid #d9d2c7', borderTop: '1px solid #d9d2c7' }
              : { bottom: -6, borderRight: '1px solid #d9d2c7', borderBottom: '1px solid #d9d2c7' }),
          }} />
          {pop.node}
        </div>
      )}
    </div>
  );
}

/* Arka kayıt ↔ arkalık seçenek kartları: iki kart, yan kesit (ön solda, arka sağda); kanal turuncu, In gerçek değeriyle. */
function RailBackDetail({ kind, rel, bottom, inset }: { kind: RailKind; rel: RailBackRel; bottom: boolean; inset: number }) {
  const VW = 200, VH = 100, RX = 172, TY = 16, T = 16, BT = 7, BS = 9, IN = 9, RW = 92, RH = 46, CL = 1.4;
  // Alt yüz: dikeyde ayna (y' = VH − y); dikdörtgen ve yazı için ayrı yardımcı.
  const R = (x: number, y: number, w: number, h: number) => ({ x, y: bottom ? VH - y - h : y, width: w, height: h });
  const Y = (y: number) => (bottom ? VH - y : y);
  const vertical = kind === 'vertical', groove = rel === 'groove';
  const bx = RX - BS - BT;                                       // arkalığın ön yüzü (x)
  const rail = vertical
    ? (groove ? R(RX - T, TY, T, RH) : R(bx - T, TY, T, RH))
    : (groove ? R(RX - RW, TY, RW, T) : R(bx - RW, TY, RW, T));
  const railEnd = TY + (vertical ? RH : T);                      // kayıtın hacme bakan yüzü (y, aynasız)
  const backTop = groove ? railEnd - IN : TY;
  const back = R(bx, backTop, BT, VH - 4 - backTop);
  const slot = groove ? R(bx - CL, railEnd - IN - CL, BT + 2 * CL, IN + CL) : null;
  const edgeY = Y(TY), txtY = (y: number) => Y(y) + (bottom ? -3 : 3);
  const RAIL_F = '#e3d3b8', RAIL_S = '#6b6460', BACK_F = '#d3cbbf', MUTE_S = '#b8aea0';
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="xMidYMid meet" className="block w-full" aria-hidden>
      {/* gövdenin üst (alt) yüzü ve arka yüzü */}
      <line x1={6} y1={edgeY} x2={RX} y2={edgeY} stroke={MUTE_S} strokeWidth={0.9} strokeDasharray="3 2.5" />
      <line x1={RX} y1={Y(TY - 8)} x2={RX} y2={Y(VH - 2)} stroke={MUTE_S} strokeWidth={0.9} strokeDasharray="3 2.5" />
      <text x={RX + 4} y={txtY(TY + 12)} fontSize={8.6} fontWeight={700} fill="#c2410c" fontFamily={UI_FONT}>rear</text>
      <text x={8} y={Y(TY) + (bottom ? 11 : -5)} fontSize={8.6} fill={TXT} fontFamily={UI_FONT}>{bottom ? 'bottom edge' : 'top edge'}</text>
      <text x={8} y={bottom ? 10 : VH - 5} fontSize={8.6} fill={TXT} fontFamily={UI_FONT}>← front</text>
      {/* kanal (turuncu, bollaştırılmış) → arkalık → kayıt (kanal kayıtın içinde görünsün diye kayıt yarı saydam değil, kanal üstte) */}
      <rect {...back} fill={BACK_F} stroke={RAIL_S} strokeWidth={1} />
      <rect {...rail} fill={RAIL_F} stroke={RAIL_S} strokeWidth={1.2} />
      {slot && <>
        <rect {...slot} fill="#fed7aa" stroke={O} strokeWidth={1.1} />
        <rect {...R(bx, railEnd - IN, BT, IN)} fill={BACK_F} stroke={RAIL_S} strokeWidth={0.8} />
      </>}
      {/* etiketler */}
      {vertical
        ? <text x={rail.x - 5} y={rail.y + rail.height / 2 + 3} fontSize={9.5} fontWeight={700} fill={DARK} textAnchor="end" fontFamily={UI_FONT}>traverse</text>
        : <text x={rail.x + 8} y={rail.y + rail.height / 2 + 3.4} fontSize={9.5} fontWeight={700} fill={DARK} fontFamily={UI_FONT}>traverse</text>}
      <text x={bx - 5} y={txtY(VH - 12)} fontSize={9.5} fontWeight={700} fill={DARK} textAnchor="end" fontFamily={UI_FONT}>back panel</text>
      {groove ? (() => {
        // kanal etiketi: kanalın yanından sola çizgi + "groove · In 10"
        const gy = Y(railEnd - IN / 2), lx = vertical ? rail.x - 40 : bx - 46, ly = gy + (bottom ? -16 : 16);
        return <>
          <polyline points={`${bx - CL},${gy} ${bx - 14},${ly - (bottom ? -3 : 3)} ${lx + 2},${ly - (bottom ? -3 : 3)}`} fill="none" stroke={O} strokeWidth={0.9} />
          <text x={lx} y={ly + (bottom ? 0 : 0)} fontSize={9.2} fontWeight={700} fill="#c2410c" textAnchor="end" fontFamily={UI_FONT}>
            {`groove · In ${fmt1(inset)}`}
          </text>
        </>;
      })() : (
        <text x={bx + BT / 2} y={Y(TY) + (bottom ? 11 : -4)} fontSize={8.6} fontWeight={700} fill="#c2410c" textAnchor="middle" fontFamily={UI_FONT}>
          {`↕ to the ${bottom ? 'bottom' : 'top'}`}
        </text>
      )}
    </svg>
  );
}
/** Resimli iki (ya da daha çok) seçenek kartı: üstte kesit çizimi, altta yalnız başlık (açıklama title'da). */
function PictureCards<T extends string>({ head, value, opts, onPick, onPeek, right }: {
  head: string; value: T; opts: Array<{ key: T; title: string; tip: string; art: React.ReactNode }>; onPick: (k: T) => void;
  /** seçeneğin üzerine gelindi / ayrıldı (null) — sahne sonucu önceden gösterir */ onPeek?: (k: T | null) => void; /** başlığın sağı */ right?: React.ReactNode;
}) {
  return (
    <div className="pt-1">
      <SectionHead label={head} rule={false} className="pb-1 px-0.5" right={right} />
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${opts.length}, minmax(0,1fr))` }}>
        {opts.map(o => {
          const on = value === o.key;
          return (
            <button key={o.key} type="button" title={o.tip} aria-pressed={on} onClick={e => { stop(e); if (!on) onPick(o.key); }}
              onPointerEnter={onPeek ? e => { if (e.pointerType === 'mouse') onPeek(o.key); } : undefined} onPointerLeave={onPeek ? () => onPeek(null) : undefined}
              className={`relative flex flex-col justify-start text-left rounded-[9px] p-1.5 pb-2 transition-[box-shadow,background-color] duration-150 ${on
                ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] hover:shadow-[0_3px_8px_-4px_rgba(40,30,20,0.18)]'}`}
              style={{ fontFamily: UI_FONT }}>
              {on && <span className="absolute top-1.5 right-1.5 w-[16px] h-[16px] rounded-full bg-[#ea580c] text-white flex items-center justify-center"><Check size={10} strokeWidth={3} /></span>}
              <div className="rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]">{o.art}</div>
              <div className={`pt-1.5 px-0.5 text-[11.5px] font-semibold ${on ? 'text-[#9a3412]' : 'text-stone-700'}`}>{o.title}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
function RailBackCards({ kind, rel, bottom, back, onPick, head = 'Back panel at this traverse' }: {
  kind: RailKind; rel: RailBackRel; bottom: boolean; back: QuickBodyConfig['back']; onPick: (r: RailBackRel) => void; head?: string;
}) {
  return (
    <PictureCards<RailBackRel> head={head} value={rel} onPick={onPick} opts={[
      { key: 'groove', title: 'Back in a groove', art: <RailBackDetail kind={kind} rel="groove" bottom={bottom} inset={back.inset} />,
        tip: `The traverse reaches the rear face; a groove is cut into it and the back panel enters it by ${fmt1(back.inset)} mm (In)` },
      { key: 'infront', title: 'Traverse in front of back', art: <RailBackDetail kind={kind} rel="infront" bottom={bottom} inset={back.inset} />,
        tip: `The traverse is pulled forward by the back setback + thickness; the back panel runs behind it to the ${bottom ? 'bottom' : 'top'} panel or body edge` },
    ]} />
  );
}

/* Dikey kayıt ↔ tam panel: iki kart, yan kesit; geçen parça koyu. */
function RailJoinDetail({ front, bottom, passes, on }: { front: boolean; bottom: boolean; passes: boolean; on: boolean }) {
  const VW = 200, VH = 90, FX = 26, EY = 16, T = 14, RH = 46, PX1 = 186;
  const R = (x: number, y: number, w: number, h: number) => ({ x: front ? x : VW - x - w, y: bottom ? VH - y - h : y, width: w, height: h });
  const X = (x: number) => (front ? x : VW - x), Y = (y: number) => (bottom ? VH - y : y);
  const panel = passes ? R(FX + T, EY, PX1 - FX - T, T) : R(FX, EY, PX1 - FX, T);
  const rail = passes ? R(FX, EY, T, RH) : R(FX, EY + T, T, RH);
  const PASS_F = on ? '#fdba74' : '#d6c9b4', PASS_S = on ? O : '#6b6460', BUTT_F = '#ebe4d9', BUTT_S = '#a39a8d', MUTE_S = '#b8aea0';
  const [pass, butt] = passes ? [rail, panel] : [panel, rail];
  const anchor = front ? 'start' : 'end';
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="xMidYMid meet" className="block w-full" aria-hidden>
      {/* gövdenin üst (alt) ve ön (arka) kenarı */}
      <line x1={X(FX - 12)} y1={Y(EY)} x2={X(VW - 4)} y2={Y(EY)} stroke={MUTE_S} strokeWidth={0.9} strokeDasharray="3 2.5" />
      <line x1={X(FX)} y1={Y(EY - 10)} x2={X(FX)} y2={Y(VH - 4)} stroke={MUTE_S} strokeWidth={0.9} strokeDasharray="3 2.5" />
      <rect {...butt} fill={BUTT_F} stroke={BUTT_S} strokeWidth={1} />
      <rect {...pass} fill={PASS_F} stroke={PASS_S} strokeWidth={1.3} />
      {/* panelin iç ucu: kırık (devam ediyor) */}
      <line x1={X(PX1)} y1={Y(EY - 3)} x2={X(PX1)} y2={Y(EY + T + 3)} stroke="#fbfaf7" strokeWidth={3} />
      <text x={X(110)} y={Y(EY + T / 2) + 3.3} fontSize={9.5} fontWeight={700} fill={DARK} textAnchor="middle" fontFamily={UI_FONT}>
        {bottom ? 'bottom panel' : 'top panel'}
      </text>
      <text x={X(FX + T + 6)} y={Y(EY + (passes ? 0 : T) + RH / 2 + 4) + 3.3} fontSize={9.5} fontWeight={700} fill={DARK} textAnchor={anchor} fontFamily={UI_FONT}>traverse</text>
      <text x={X(FX + T + 6)} y={bottom ? 11 : VH - 6} fontSize={8.6} fontWeight={700} fill="#c2410c" textAnchor={anchor} fontFamily={UI_FONT}>
        {front ? '← front' : 'rear →'}
      </text>
    </svg>
  );
}
function RailJoinCards({ face, pos, passes, onPick }: { face: 'top' | 'bottom'; pos: 'front' | 'rear'; passes: boolean; onPick: (passes: boolean) => void }) {
  const front = pos === 'front', bottom = face === 'bottom';
  return (
    <PictureCards<'panel' | 'rail'> head={`Joint with the ${face} panel`} value={passes ? 'rail' : 'panel'} onPick={k => onPick(k === 'rail')} opts={[
      { key: 'panel', title: 'Panel passes', art: <RailJoinDetail front={front} bottom={bottom} passes={false} on={!passes} />,
        tip: `The ${face} panel runs to the ${pos} edge; the traverse sits ${bottom ? 'on' : 'under'} it` },
      { key: 'rail', title: 'Traverse passes', art: <RailJoinDetail front={front} bottom={bottom} passes on={passes} />,
        tip: `The traverse runs to the ${face} edge; the ${face} panel ends at the traverse` },
    ]} />
  );
}

/* Traverse seçim kutusu: None · Horizontal · Vertical resimli kartlar (yuvadaki traverse turuncu, hover dolapta önizler). */
const TILE_CTX: [string, string, string] = ['#f4f0ea', '#faf8f5', '#e9e3da'];
function SlotTileArt({ slot, kind, withPanel, on }: { slot: RailSlot; kind: RailKind; withPanel: boolean; on: boolean }) {
  const VW = 132, VH = 70, W = 64, H = 44, D = 36, T = 5, KX = 0.55, KY = 0.32;
  const OX = (VW - (W + D * KX)) / 2, OY = (VH + H + D * KY) / 2;
  const P = (x: number, y: number, z: number) => `${(OX + x + z * KX).toFixed(1)},${(OY - y - z * KY).toFixed(1)}`;
  const top = slot.face === 'top', front = slot.pos === 'front', off = withPanel ? T : 0, Db = D - 2;
  const parts: MiniPart[] = [
    { key: 'ctx-l', kind: 'side', box: { x0: 0, x1: T, y0: 0, y1: H, z0: 0, z1: D } },
    { key: 'ctx-r', kind: 'side', box: { x0: W - T, x1: W, y0: 0, y1: H, z0: 0, z1: D } },
    { key: 'ctx-b', kind: 'back', box: { x0: T, x1: W - T, y0: 0, y1: H, z0: Db, z1: D } },
  ];
  if (withPanel) parts.push({ key: 'ctx-p', kind: 'panel', box: { x0: T, x1: W - T, y0: top ? H - T : 0, y1: top ? H : T, z0: 0, z1: Db } });
  const hBox: MiniBox = { x0: T, x1: W - T, y0: top ? H - T - off : off, y1: top ? H - off : off + T, z0: front ? 0 : Db - 12, z1: front ? 12 : Db };
  const vH = 13, vBox: MiniBox = { x0: T, x1: W - T, y0: top ? H - off - vH : off, y1: top ? H - off : off + vH, z0: front ? 0 : Db - T, z1: front ? T : Db };
  if (kind !== 'none') parts.push({ key: 'hi', kind: 'rail', box: kind === 'horizontal' ? hBox : vBox });
  const HI: [string, string, string] = on ? MINI_FILL.sel : MINI_FILL.rail;
  const poly = (p: MiniPart) => {
    const b = p.box, hi = p.key === 'hi', pal = hi ? HI : TILE_CTX, stroke = hi ? (on ? '#c2410c' : '#a0703f') : '#c9c0b3';
    const fo = p.key === 'ctx-p' && top ? 0.45 : 1;   // üst panel yarı saydam: altındaki traverse görünsün
    return (
      <g key={p.key}>
        <polygon points={[P(b.x1, b.y0, b.z0), P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x1, b.y1, b.z0)].join(' ')} fill={pal[2]} fillOpacity={fo} stroke={stroke} strokeWidth={0.8} strokeLinejoin="round" />
        <polygon points={[P(b.x0, b.y1, b.z0), P(b.x1, b.y1, b.z0), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1)].join(' ')} fill={pal[1]} fillOpacity={fo} stroke={stroke} strokeWidth={0.8} strokeLinejoin="round" />
        <polygon points={[P(b.x0, b.y0, b.z0), P(b.x1, b.y0, b.z0), P(b.x1, b.y1, b.z0), P(b.x0, b.y1, b.z0)].join(' ')} fill={pal[0]} fillOpacity={fo} stroke={stroke} strokeWidth={0.8} strokeLinejoin="round" />
      </g>
    );
  };
  // Yok: yuvanın yeri kesik çizgiyle (her şeyin üstünde)
  const hx = (b: MiniBox) => [P(b.x0, b.y0, b.z0), P(b.x1, b.y0, b.z0), P(b.x1, b.y0, b.z1), P(b.x1, b.y1, b.z1), P(b.x0, b.y1, b.z1), P(b.x0, b.y1, b.z0)].join(' ');
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} preserveAspectRatio="xMidYMid meet" className="block w-full" aria-hidden>
      {miniPaintOrder(parts).map(poly)}
      {kind === 'none' && <polygon points={hx(hBox)} fill={on ? 'rgba(234,88,12,0.10)' : 'none'} stroke={on ? O : '#b8aea0'} strokeWidth={1} strokeDasharray="2.6 2" strokeLinejoin="round" />}
    </svg>
  );
}
const SLOT_KIND_OPTS: Array<{ key: RailKind; label: string; tip: (pos: 'front' | 'rear') => string }> = [
  { key: 'none', label: 'None', tip: pos => `No ${pos} traverse` },
  { key: 'horizontal', label: 'Horizontal', tip: () => 'Traverse lying flat — width measured front-to-back' },
  { key: 'vertical', label: 'Vertical', tip: pos => `Traverse standing on edge at the ${pos} face — height measured top-to-bottom` },
];
/** Traverse tipi kartları (None · Horizontal · Vertical): seçili turuncu; üzerine gelinen tip dolapta önizlenir (`onPeek`). */
function SlotKindCards({ slot, kind, withPanel, onPick, onPeek }: { slot: RailSlot; kind: RailKind; withPanel: boolean; onPick: (k: RailKind) => void; onPeek: (k: RailKind | null) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {SLOT_KIND_OPTS.map(o => {
        const on = kind === o.key;
        return (
          <button key={o.key} type="button" title={o.tip(slot.pos)} aria-pressed={on} data-kind={o.key}
            onClick={e => { stop(e); onPeek(null); if (!on) onPick(o.key); }}
            onMouseEnter={() => onPeek(on ? null : o.key)}
            className={`relative flex flex-col items-stretch rounded-[9px] px-1 pt-1 pb-1.5 transition-[box-shadow,background-color] duration-150 ${on
              ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-[#fbfaf8] ring-1 ring-[#e3ddd4] hover:bg-white hover:ring-[#c4bcb0] hover:shadow-[0_3px_8px_-4px_rgba(40,30,20,0.18)]'}`}>
            {on && <span className="absolute top-1 right-1 w-[15px] h-[15px] rounded-full bg-[#ea580c] text-white flex items-center justify-center"><Check size={9} strokeWidth={3} /></span>}
            <SlotTileArt slot={slot} kind={o.key} withPanel={withPanel} on={on} />
            <span className={`text-center text-[11.5px] font-semibold leading-none ${on ? 'text-[#9a3412]' : 'text-stone-700'}`}>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* Arkalık referansı çipi: açık = setback bu parçanın arka yüzünden (parça kısalınca arkalık izler). Kanallı arka kayıt kendiliğinden
   referans ("auto"); açık çipe tık → 'body', kapalıya tık → bu parça. */
const BACK_REF_LABEL: Record<QuickBackRefKey, string> = {
  left: 'left side', right: 'right side', top: 'top panel', bottom: 'bottom panel', topRear: 'top rear traverse', bottomRear: 'bottom rear traverse',
};
function BackRefChip({ cfg, part, setCfg }: { cfg: QuickBodyConfig; part: QuickBackRefKey; setCfg: (p: Partial<QuickBodyConfig>) => void }) {
  if (!cfg.back.enabled) return null;
  const on = backRefOf(cfg) === part, auto = on && cfg.backRef !== part;
  const title = on
    ? `The back panel is placed from this ${BACK_REF_LABEL[part]}'s rear face and follows it when it is shortened or moved${auto ? ' (automatic for a rear traverse the back sits in)' : ''} — click to place it from the body's rear face`
    : `Place the back panel from this ${BACK_REF_LABEL[part]}'s rear face — it follows the part when it is shortened or moved`;
  return (
    <button type="button" title={title} aria-pressed={on} data-backref={part} onClick={e => { stop(e); setCfg({ backRef: on ? 'body' : part }); }}
      className={`shrink-0 h-[24px] pl-1.5 pr-2 rounded-[6px] flex items-center gap-1.5 text-[11px] font-semibold transition-colors duration-150 ${on
        ? 'bg-[#fff4ec] text-[#c2410c] ring-1 ring-[#ea580c]' : 'bg-white text-stone-600 ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] hover:text-stone-800'}`}
      style={{ fontFamily: UI_FONT }}>
      <span className={`w-[13px] h-[13px] rounded-[3px] flex items-center justify-center ${on ? 'bg-[#ea580c] text-white' : 'ring-1 ring-inset ring-[#c9c0b3]'}`}>
        {on && <Check size={9} strokeWidth={3} />}
      </span>
      {auto ? 'Back reference · auto' : 'Back reference'}
    </button>
  );
}

/* Temsili dolap bloğu: dolap + seçilen kaydın ya da panelin düzenleme şeridi. */
function TopBottomBlock({ cfg, setCfg, W, H, D, legsOn, choice, choiceDisabled, onChoice, hint, onHint, initialSel = null }: {
  cfg: QuickBodyConfig; setCfg: (p: Partial<QuickBodyConfig>) => void; W: number; H: number; D: number; legsOn: boolean;
  choice: Record<'top' | 'bottom', FaceChoice>; choiceDisabled?: FaceChoiceDisabled; onChoice: (face: 'top' | 'bottom', c: FaceChoice) => void;
  hint: string | null; onHint: (k: string | null) => void;
  /** açılışta seçili yuva (yüz "Traverse" yapılınca ön yuvanın seçim kutusu kendiliğinden açılır) */ initialSel?: RailSlot | null;
}) {
  const [selRaw, setSel] = useState<RailSlot | null>(initialSel);
  const [previewKind, setPreviewKind] = useState<RailKind | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const shown = { top: choice.top !== 'none', bottom: choice.bottom !== 'none' };
  // Yüzü None yapılan kaydın seçimi düşer.
  const sel = selRaw && shown[selRaw.face] ? selRaw : null;
  const { cell } = hintCells(hint, onHint);
  const setFace = (face: RailSlot['face'], p: Partial<QuickBodyRails>) => setCfg({ [face]: { ...railsOf(cfg, face), ...p, mode: undefined } } as Partial<QuickBodyConfig>);
  const setRail = (face: RailSlot['face'], pos: RailSlot['pos'], p: Partial<RailSpec>) => {
    const r = railsOf(cfg, face); setFace(face, { [pos]: { ...r[pos], ...p } } as Partial<QuickBodyRails>);
  };
  const pick = (s: RailSlot) => { setPreviewKind(null); setSel(cur => (cur && slotKey(cur) === slotKey(s) ? null : s)); };
  // TRAVERSE SEÇİM KUTUSU (etiketten açılır): başlık · üç resimli kart (None · Horizontal · Vertical) · ölçü + çektirme.
  const popNode = (() => {
    if (!sel) return null;
    const r = railsOf(cfg, sel.face), Face = sel.face === 'top' ? 'Top' : 'Bottom', k = slotKey(sel);
    const pos = sel.pos, spec = r[pos], isRail = spec.kind !== 'none', front = pos === 'front';
    return (
      <div className="rounded-[10px] bg-white ring-1 ring-[#d9d2c7] shadow-[0_14px_30px_-16px_rgba(40,30,20,0.40)] p-1.5" style={{ fontFamily: UI_FONT }}
        onMouseLeave={() => setPreviewKind(null)}>
        <div className="flex items-center gap-1.5 pl-0.5 pb-1.5">
          <span style={dockAxisTag('#44403c')}>{`${Face.toUpperCase()} · ${front ? 'FRONT' : 'REAR'} TRAVERSE`}</span>
          <div className="flex-1" />
          <ExitBtn onClick={() => { setSel(null); setPreviewKind(null); }} />
        </div>
        <SlotKindCards slot={sel} kind={spec.kind} withPanel={r.panel} onPick={k => setRail(sel.face, pos, { kind: k })} onPeek={setPreviewKind} />
        {/* tip değişince hücreler yeniden kurulur → ölçü kutusu yine odaklanır (Horizontal → Vertical → yaz → Enter) */}
        {isRail && (
          <div key={`${k}-${spec.kind}`} className="mt-1.5 grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
            {cell(spec.kind === 'vertical' ? 'Height' : 'Width', `${k}-size`,
              <><QbNum autoFocus value={spec.size} min={1} w={40} onCommit={v => setRail(sel.face, pos, { size: v })} />{unitTxt('mm')}</>)}
            {cell(front ? 'Setback from front' : 'Setback from rear', `${k}-setback`,
              <><QbNum value={spec.setback} w={40} onCommit={v => setRail(sel.face, pos, { setback: v })} />{unitTxt('mm')}</>)}
          </div>
        )}
      </div>
    );
  })();
  // Seçili traverse'in ayrıntıları (dolabın altında): arkalık referansı · panelle birleşim · arkalıkla ilişki — yalnız gerekiyorsa.
  const editor = (() => {
    if (!sel) return null;
    const r = railsOf(cfg, sel.face), pos = sel.pos, spec = r[pos], isRail = spec.kind !== 'none', front = pos === 'front';
    const b = cfg.back, grooved = b.enabled && b.placement === 'inner', rel = railBackRelOf(cfg, sel.face);
    const chip = isRail && !front && rel !== 'infront' && b.enabled;
    const join = spec.kind === 'vertical' && r.panel, backCards = isRail && !front && grooved;
    if (!chip && !join && !backCards) return null;
    return (
      <div key={slotKey(sel)} className="flex flex-col gap-1 pt-1.5">
        {chip && <div className="flex justify-end"><BackRefChip cfg={cfg} part={sel.face === 'top' ? 'topRear' : 'bottomRear'} setCfg={setCfg} /></div>}
        {join && <RailJoinCards face={sel.face} pos={pos} passes={spec.join === 'rail'} onPick={p => setRail(sel.face, pos, { join: p ? 'rail' : 'panel' })} />}
        {/* Arkalık ↔ arka traverse seçimi tek yerde: "Back panel" bölümü (arkalık + arka traverse varsa orada resimli iki kart). */}
        {backCards && <div data-back-rel-hint className="text-[10.5px] text-stone-400 px-0.5 leading-snug" style={{ fontFamily: UI_FONT }}>
          Back panel: {rel === 'infront' ? 'this traverse stands in front of it' : 'enters a groove in this traverse'} — choose under <span className="font-semibold text-stone-500">Back panel</span> below.
        </div>}
      </div>
    );
  })();
  return (
    <div onMouseLeave={() => setHover(null)}>
      <RailCabinet cfg={cfg} W={W} H={H} D={D} legsOn={legsOn} shown={shown} choice={choice} choiceDisabled={choiceDisabled} onChoice={onChoice}
        sel={sel} hover={hover} hint={hint} onPick={pick}
        pop={sel && popNode ? { slot: sel, node: popNode } : null} preview={sel && previewKind ? { slot: sel, kind: previewKind } : null}
        onHover={setHover} onCorner={c => setCfg({ joins: { ...cfg.joins, [c]: cfg.joins[c] === 'side' ? 'horiz' : 'side' } })} />
      {editor}
    </div>
  );
}

type LegDims = { count: number; height: number; diameter: number; side: number; front: number; rear: number; fifth?: LegFifth };

/* ───────────── AYAK DÜZENİ DİYAGRAMI (baza seti · hızlı gövde · Aksesuar ortak) ─────────────
   İz çokgeni ön çerçevede (ön altta), ayaklar numaralı (autoLegPoints sırası); yan / ön / arka mesafeleri ölçülür. */
export function LegLayoutDiagram({ points, footprint, facing, diameter, active, className, dims = true }: {
  points: Array<Pt | null>; footprint: Pt[]; facing: PlinthFacing; diameter: number; active: string | null; className?: string;
  /** mesafe ölçüleri (yan · ön · arka) çizilsin mi */ dims?: boolean;
}) {
  const poly = footprint.map(p => toFacing(p, facing));
  const e = polyExtent(poly), W = Math.max(1, e.x1 - e.x0), D = Math.max(1, e.y1 - e.y0);
  // Yükseklik ize uyar: iz genişliği dolduracak kadar (en az 176, en çok 300 birim) — küçük kare izler artık minik çizilmez
  const VW = 448, PX0 = 58, PW = VW - PX0 - 62, PY0 = 24;
  const VH = Math.round(Math.min(300, Math.max(176, PY0 + 32 + PW * (D / W)))), PH = VH - PY0 - 32;
  const sc = Math.max(1e-6, Math.min(PW / W, PH / D));
  const w = W * sc, d = D * sc, x0 = PX0 + (PW - w) / 2, y0 = PY0 + (PH - d) / 2, x1 = x0 + w, y1 = y0 + d;
  // ön çerçeve: u sağa, v öne → ekranda ön altta (y büyür)
  const X = (u: number) => x0 + (u - e.x0) * sc, Y = (v: number) => y0 + (v - e.y0) * sc;
  const pts: Array<Pt | null> = points.map(p => (p ? toFacing(p, facing) : null));
  const r = Math.max(4, (diameter / 2) * sc), ring = Math.max(r + 3, r * 1.15 + 2);
  const path = poly.map((q, i) => `${i ? 'L' : 'M'}${X(q.x).toFixed(1)} ${Y(q.y).toFixed(1)}`).join(' ') + ' Z';
  const { on, dim, txt, note } = diagramKit(active, { fs: 10.5, noteFs: 9.4, tick: 3.5, wOn: 1.4 });
  const legOn = (i: number) => on(`leg-${i}`) || on('lc');
  const lead = (xa: number, ya: number, xb: number, yb: number) =>
    <line x1={xa} y1={ya} x2={xb} y2={yb} stroke={MUTE} strokeWidth={0.6} strokeDasharray="1.5 1.5" />;
  // Kenar kesişimi: o çizgideki (v sabit → sol/sağ; u sabit → ön/arka) gerçek çokgen kenarı
  const edgeU = (v: number, u: number, side: 'left' | 'right') => {
    const xs: number[] = [];
    for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; if ((a.y <= v && b.y > v) || (b.y <= v && a.y > v)) xs.push(a.x + ((v - a.y) * (b.x - a.x)) / (b.y - a.y)); }
    const c = side === 'left' ? xs.filter(x => x <= u + 1e-6) : xs.filter(x => x >= u - 1e-6);
    if (!c.length) return side === 'left' ? e.x0 : e.x1;
    return side === 'left' ? Math.max(...c) : Math.min(...c);
  };
  const edgeV = (u: number, v: number, side: 'front' | 'rear') => {
    const ys: number[] = [];
    for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; if ((a.x <= u && b.x > u) || (b.x <= u && a.x > u)) ys.push(a.y + ((u - a.x) * (b.y - a.y)) / (b.x - a.x)); }
    const c = side === 'front' ? ys.filter(y => y >= v - 1e-6) : ys.filter(y => y <= v + 1e-6);
    if (!c.length) return side === 'front' ? e.y1 : e.y0;
    return side === 'front' ? Math.min(...c) : Math.max(...c);
  };
  const live = pts.filter((p): p is Pt => !!p);
  const first = live[0], last = live[live.length - 1];
  return (
    <DiagramSvg w={VW} h={VH} className={className}>
      {note(10, 14, 'plan · rear at top')}{note(10, VH - 9, 'front ↓', { fill: '#c2410c', fontWeight: 700 })}
      <text x={VW - 10} y={14} fontSize={9.4} fill={TXT} fontFamily={UI_FONT} textAnchor="end" style={{ fontVariantNumeric: 'tabular-nums' }}>
        {`W ${fmt1(W)} · D ${fmt1(D)} · `}<tspan fill={on('lc') ? O : DARK} fontWeight={700}>{`${live.length} legs`}</tspan>
      </text>
      <path d={path} fill="#f3ede4" stroke="#a39a8d" strokeWidth={1} strokeLinejoin="round" />
      {/* ön kenar vurgusu: ön çerçevede v = e.y1 üzerindeki kenarlar (turuncu) */}
      {poly.map((a, i) => {
        const b = poly[(i + 1) % poly.length];
        if (Math.abs(a.y - e.y1) > 1e-6 || Math.abs(b.y - e.y1) > 1e-6) return null;
        return <line key={`f-${i}`} x1={X(a.x)} y1={Y(a.y)} x2={X(b.x)} y2={Y(b.y)} stroke="#c2410c" strokeOpacity={0.8} strokeWidth={2} strokeLinecap="round" />;
      })}
      {pts.map((p, i) => {
        if (!p) return null;
        const hi = legOn(i);
        return (
          <g key={i}>
            <circle cx={X(p.x)} cy={Y(p.y)} r={ring} fill="none" stroke={hi ? O : '#cfc7bb'} strokeWidth={0.7} strokeDasharray="1.8 1.8" />
            <circle cx={X(p.x)} cy={Y(p.y)} r={r} fill={hi ? OF : '#d9d2c6'} stroke={hi ? O : '#78716c'} strokeWidth={hi ? 1.4 : 1} />
            <text x={X(p.x)} y={Y(p.y) + 3.4} fontSize={9.5} fontWeight={700} fill={hi ? '#7c2d12' : DARK} textAnchor="middle" fontFamily={UI_FONT}>{i + 1}</text>
          </g>
        );
      })}
      {/* Ölçüler dışarıda: yan = altta (sol kenar → 1. ayak), ön = solda (1. ayak → ön kenar), arka = sağda (arka kenar → son ayak) */}
      {dims && first && (() => {
        const eu = edgeU(first.y, first.x, 'left'), ev = edgeV(first.x, first.y, 'front');
        const px = X(first.x), py = Y(first.y), ex = X(eu), ey = Y(ev);
        return <>
          {dim(ex, y1 + 11, px, y1 + 11, 'ls')}{lead(px, py, px, y1 + 14)}{lead(ex, ey, ex, y1 + 14)}
          {txt((ex + px) / 2, y1 + 23, fmt1(first.x - eu), 'ls')}
          {dim(x0 - 11, py, x0 - 11, ey, 'lf')}{lead(x0 - 14, py, px, py)}{lead(x0 - 14, ey, ex, ey)}
          {txt(x0 - 15, (py + ey) / 2 + 4, fmt1(ev - first.y), 'lf', 'end')}
        </>;
      })()}
      {dims && last && (() => {
        const ev = edgeV(last.x, last.y, 'rear');
        const px = X(last.x), py = Y(last.y), ey = Y(ev);
        return <>
          {dim(x1 + 11, ey, x1 + 11, py, 'lr')}{lead(px, py, x1 + 14, py)}{lead(px, ey, x1 + 14, ey)}
          {txt(x1 + 15, (ey + py) / 2 + 4, fmt1(last.y - ev), 'lr', 'start')}
        </>;
      })()}
    </DiagramSvg>
  );
}
/** Dikdörtgen gövde (W × D, ön = gövdenin ön yönü) için otomatik ayak noktaları — hızlı gövde / set düzenleyici önizlemesi. */
export function rectLegPoints(legs: Pick<LegDims, 'count' | 'side' | 'front' | 'rear' | 'diameter' | 'fifth'>, W: number, D: number, facing: PlinthFacing = 'z+'): Pt[] {
  const poly = rectPoly(0, 0, W, D), R = Math.max(10, legs.diameter / 2) * 1.15;
  return autoLegPoints(poly, edgeRoles(poly, facing), { count: (legs.count || 4) as 4 | 5 | 6, side: legs.side, front: legs.front, rear: legs.rear, fifth: legs.fifth }, facing, R);
}

/* Ayak düzeni hücreleri: her zaman düzenlenir; elle girilen değer sette kalır, setten gelen soluk. */
// Seçenek adı AYAK SAYISIDIR ("Corners" köşe dolabı / köşe ayağı sanılıyordu — Goker, 16 Ara 2026).
// 5 ayakta 5. ayak ortada ya da önde ortada ('5f' — Goker, 16 Ara 2026).
const LEG_COUNT_OPTS = [{ v: '4', label: '4 legs' }, { v: '5', label: '5 · + centre' }, { v: '5f', label: '5 · + front middle' }, { v: '6', label: '6 · + middles' }];
const legCountKey = (L: Pick<LegDims, 'count' | 'fifth'>): string => ((L.count || 4) === 5 && L.fifth === 'front' ? '5f' : String(L.count || 4));
const legCountFromKey = (v: string): { count: number; fifth: LegFifth } => ({ count: parseInt(v, 10), fifth: v === '5f' ? 'front' : 'centre' });
export function LegLayoutCells({ legs, heightCell, diameter, onChange, hint, onHint }: {
  legs: Pick<LegDims, 'count' | 'side' | 'front' | 'rear' | 'fifth'>;
  /** yükseklik hücresi (çağıran kurar: okunur / düzenlenir) */ heightCell: React.ReactNode; diameter: number;
  onChange: (p: Partial<Pick<LegDims, 'count' | 'side' | 'front' | 'rear' | 'fifth'>>) => void; hint: string | null; onHint: (k: string | null) => void;
}) {
  const { cell, num } = hintCells(hint, onHint);
  return (
    <div className="grid grid-cols-3 gap-x-1" style={QB_CELL_ROW} onMouseLeave={() => onHint(null)}>
      {cell('Legs', 'lc', <QbSelect value={legCountKey(legs)} options={LEG_COUNT_OPTS} w={104} onChange={v => onChange(legCountFromKey(v))} />)}
      {heightCell}
      <ReadCell label="Leg Ø" title="Leg diameter — from the leg"><ReadValue color={INK.soft}>{fmt1(diameter)}</ReadValue>{unitTxt('mm')}</ReadCell>
      {num('From side', 'ls', legs.side, v => onChange({ side: v }))}
      {num('From front', 'lf', legs.front, v => onChange({ front: v }))}
      {num('From rear', 'lr', legs.rear, v => onChange({ rear: v }))}
    </div>
  );
}
/** Ayak listesi: ayak başına Δ (side, front, açık / kapalı); her zaman görünür, yalnız Custom'da etkin. */
export function LegAdjustEditor({ count, adjust, onChange, active, onActive, passive }: {
  count: number; adjust: LegAdjust[]; onChange: (a: LegAdjust[]) => void; active: number | null; onActive: (i: number | null) => void; passive?: boolean;
}) {
  const at = (i: number): LegAdjust => adjust[i] ?? { du: 0, dv: 0 };
  const set = (i: number, patch: Partial<LegAdjust>) => {
    const next: LegAdjust[] = Array.from({ length: Math.max(count, adjust.length) }, (_, k) => ({ ...at(k) }));
    next[i] = { ...next[i], ...patch };
    onChange(next);
  };
  const cell = (k: string, label: string, title: string, body: React.ReactNode) => (
    <div key={k} title={title} className="yago-cell flex-1 min-w-0 h-full flex items-center gap-1 pl-2 pr-1" onClick={stop}>
      <span className={`shrink-0 ${CELL_LABEL}`}>{label}</span>
      <div className="flex-1 min-w-0 flex justify-end">{body}</div>
    </div>
  );
  return (
    <div className={`flex flex-col gap-1 ${passive ? 'opacity-50' : ''}`} onMouseLeave={() => onActive(null)}>
      {Array.from({ length: count }, (_, i) => {
        const a = passive ? { du: 0, dv: 0 } : at(i), on = !a.off;
        return (
          <div key={i} className={`h-[28px] flex items-center gap-1 rounded-[7px] px-1 transition-colors duration-120 ${active === i ? 'bg-[#fff4ec]' : 'hover:bg-[#f8f6f2]'} ${on ? '' : 'opacity-55'}`} onMouseEnter={() => onActive(i)}>
            <span className={`shrink-0 w-[20px] h-[20px] rounded-[5px] text-[10.5px] font-bold flex items-center justify-center tabular-nums ${active === i ? 'bg-[#ea580c] text-white' : 'bg-[#ece8e1] text-stone-600'}`}>{i + 1}</span>
            {cell('u', 'Side Δ', `Leg ${i + 1} — shift along the side (+ to the right) on top of the automatic position`, <QbNum value={a.du} min={-100000} w={44} passive={passive || !on} onCommit={v => set(i, { du: v })} />)}
            {cell('v', 'Front Δ', `Leg ${i + 1} — shift towards the front (+ forward) on top of the automatic position`, <QbNum value={a.dv} min={-100000} w={44} passive={passive || !on} onCommit={v => set(i, { dv: v })} />)}
            <QbSwitch on={on} disabled={passive} onToggle={() => set(i, { off: on })} title={on ? 'Leg on — click to remove this leg' : 'Leg removed — click to put it back'} />
          </div>
        );
      })}
      {!passive && (adjust ?? []).some(x => x && (x.du || x.dv || x.off)) && (
        <div className="flex justify-end pt-0.5">
          <CardAction compact icon={RotateCcw} label="Reset" title="Clear every leg adjustment" onClick={() => onChange([])} />
        </div>
      )}
    </div>
  );
}
/** Auto | Custom (Custom = ayak listesi etkin). */
export const LegModeSegmented = ({ custom, onPick, height = 20 }: { custom: boolean; onPick: (custom: boolean) => void; height?: number }) => (
  <Segmented height={height} active={custom ? 'custom' : 'auto'} onPick={k => onPick(k === 'custom')}
    items={[
      { key: 'auto', label: 'Auto', title: 'Legs placed automatically from the offsets' },
      { key: 'custom', label: 'Custom', title: 'Move or remove single legs (leg list)' },
    ]} />
);

/** AYAK YÜKSEKLİĞİ hücresi: ayağın ayar aralığında kalır (QbNum min / max); başlık aralığı söyler. */
function LegHeightCell({ legId, value, onCommit, hint, onHint, title }: {
  legId: string | null | undefined; value: number; onCommit: (v: number) => void; hint: string | null; onHint: (k: string | null) => void; title?: string;
}) {
  const { legModels } = useStoreFields('legModels');
  const leg = resolveLeg(legId, { ...useAppStore.getState(), legModels }), r = legHeightRange(leg);
  return (
    <div className="min-w-0 h-full" title={title ?? (r ? `Leg height — this leg can be set from ${legRangeText(leg)}` : 'Leg height')} data-leg-height>
      <HintCell label="Leg height" hintKey="lh" active={hint === 'lh'} onHint={onHint}>
        <QbNum value={clampLegHeight(leg, value)} min={r ? r.min : 1} max={r?.max} onCommit={v => onCommit(clampLegHeight(leg, v))} />{unitTxt('mm')}
      </HintCell>
    </div>
  );
}
/** Ayağın ayar aralığı notu; `h` aralığın dışındaysa (alt panelden okunan yükseklik) uyarı. */
export function LegRangeNote({ legId, h, fix }: { legId: string | null | undefined; h: number; fix?: string }) {
  const { legModels } = useStoreFields('legModels');
  const leg = resolveLeg(legId, { ...useAppStore.getState(), legModels }), r = legHeightRange(leg);
  if (!leg || !r) return null;
  const out = h < r.min - 0.05 || h > r.max + 0.05;
  return (
    <div data-leg-range={out ? 'out' : 'in'} className={`flex items-start gap-1.5 px-0.5 text-[10.5px] leading-snug ${out ? 'text-[#b45309]' : 'text-stone-500'}`}>
      {out && <AlertTriangle size={12} strokeWidth={2.2} className="shrink-0 mt-[1px]" />}
      <span>{out
        ? `${fmt1(h)} mm is outside ${leg.name}'s range ${legRangeText(leg)}${fix ? ` — ${fix}` : ''}`
        : `${leg.name} sets ${legRangeText(leg)} — the leg height stays inside this range`}</span>
    </div>
  );
}

/* Hızlı gövde ayak bloğu: AYAK seçici · DİZİLİM seçici (+ ↺) ayrı ayrı, plan diyagramı, ölçü hücreleri. */
export function LegsBlock({ legs, W, D, facing, own, presetId, legId, heightReadout, heightEditable, onChange, onPreset, onLeg, onReset, hint, onHint }: {
  legs: LegDims; W: number; D: number; facing: PlinthFacing; own: boolean; presetId: string | null | undefined; legId: string | null | undefined;
  heightReadout?: number; heightEditable?: boolean;
  onChange: (p: Partial<LegDims>) => void; onPreset: (id: string | null) => void; onLeg: (id: string | null) => void; onReset: () => void; hint: string | null; onHint: (k: string | null) => void;
}) {
  const { cell } = hintCells(hint, onHint);
  const points = useMemo(() => rectLegPoints(legs, W, D, facing), [legs.count, legs.fifth, legs.side, legs.front, legs.rear, legs.diameter, W, D, facing]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="flex flex-col gap-1.5" onMouseLeave={() => onHint(null)}>
      <div className="flex min-w-0" data-leg-pick><LegSelect label="Leg" value={legId} onChange={onLeg} /></div>
      <div className="flex items-center gap-1.5" data-leg-layout-pick>
        <div className="flex-1 min-w-0 flex"><LegPresetSelect label="Leg layout" value={presetId} onChange={onPreset} /></div>
        {own && <CardAction compact icon={RotateCcw} label="Layout values" title="Back to the leg layout's count and distances" onClick={onReset} />}
      </div>
      <LegLayoutDiagram points={points} footprint={rectPoly(0, 0, W, D)} facing={facing} diameter={legs.diameter} active={hint} className="w-full" />
      <LegLayoutCells legs={legs} diameter={legs.diameter} onChange={onChange} hint={hint} onHint={onHint}
        heightCell={heightEditable ? <LegHeightCell legId={legId} value={legs.height} onCommit={v => onChange({ height: v })} hint={hint} onHint={onHint} />
          : cell('Leg height', 'lh', <><ReadValue color={INK.muted} title="= plinth height">{fmt1(heightReadout ?? legs.height)}</ReadValue>{unitTxt('mm')}</>)} />
      <LegRangeNote legId={legId} h={clampLegHeight(resolveLeg(legId), heightReadout ?? legs.height)} />
    </div>
  );
}

/* Bölüm kutusu: gövde panelleri · ayaklar · arkalık ayrı kutularda, başlıkta bölümün ana seçimi. */
export function QbSection({ icon: Icon, title, sub, trailing, children }: Kids & { icon?: LucideIcon; title: string; sub?: string; trailing?: React.ReactNode }) {
  // Bölüm ayrımı: koyu kemik başlık bandı + simge + ince alt çizgi; bölümler arası geniş boşluk.
  return (
    <div className="rounded-[10px] ring-1 ring-[#ddd6cc] bg-white overflow-hidden shadow-[0_1px_2px_rgba(40,30,20,0.04)]">
      <div className={`flex items-center gap-2 pl-2.5 pr-1.5 h-[34px] bg-[#f1ede6] ${children ? 'border-b border-[#e3dcd1]' : ''}`}>
        {Icon && <Icon size={13} strokeWidth={1.9} className="shrink-0 text-stone-500" />}
        <span className="yago-section" style={{ color: INK.soft }}>{title}</span>
        {sub && <span className="yago-hint min-w-0 truncate">{sub}</span>}
        <div className="flex-1" />
        {trailing}
      </div>
      {/* gövde yoksa (ör. ayak / arkalık "None") yalnız başlık — açıklama notu yer kaplamaz */}
      {children ? <div className="p-1.5">{children}</div> : null}
    </div>
  );
}
const QB_BACK_ITEMS: SegItem[] = [
  { key: 'none', label: 'None', title: 'No back panel' },
  { key: 'outer', label: BACK_TYPE_LABEL.outer, title: 'Nailed onto the rear edges of the body panels' },
  { key: 'inner', label: BACK_TYPE_LABEL.inner, title: 'Sits in a groove cut into the body panels, set back from the rear' },
];

/** GÖVDENİN BAĞLAYICISI (hızlı gövde › Body): gövdedeki bütün paneller — sonradan atılan raf / dikme / panel dahil — kendi seçimi yoksa bunu
 *  kullanır. Yerleşmiş gövdede (Body satırı) seçim hemen uygulanır (yalnız bağlayıcılar yeniden kesilir, paneller yeniden kurulmaz). */
function BodyConnectors({ shape, cfg, setCfg, revise }: { shape: Shape; cfg: QuickBodyConfig; setCfg: (p: Partial<QuickBodyConfig>) => void; revise?: boolean }) {
  const { connectorLayouts } = useStoreFields('connectorLayouts');
  const groups = CONNECTOR_GROUPS.map(g => g.key).filter(g => g === 'fixed' || setsOfGroup(g, connectorLayouts).length > 0);
  const set = (g: ConnectorGroup, id: string | null | undefined) => {
    const next = { ...cfg.connectorSets }; if (id === undefined) delete next[g]; else next[g] = id;
    setCfg({ connectorSets: Object.keys(next).length ? next : undefined });
    if (revise) setBodyConnectorSet(shape.id, g, id);
  };
  return (
    <>
      <div data-body-connectors className="flex items-center gap-1" onClick={stop}>
        {groups.map(g => <ConnectorPicker key={g} wide group={g} pick={cfg.connectorSets?.[g]} label={g === 'fixed' ? 'Body connector' : 'Shelf supports'}
          scope="every panel of this body (shelves and dividers added later too) that has no choice of its own" onChange={id => set(g, id)} />)}
      </div>
    </>
  );
}
/* ───────── HIZLI GÖVDE SAHNESİ (3B; Accessories.QuickBodyStage — döngüsel içe aktarma olmasın diye AssemblyPanel `quickStage` ile verilir) ─────────
   Goker, 25 Ara 2026: "hızlı gövde arayüzünü iç çekmece gibi dinamik yap; değişiklikleri onun üzerinden yapayım — aynı ayarlar, görsel, sade".
   KURAL: kenar çubuğunda yalnız RESİMLİ SEÇİMLER (taban · üst / alt · arkalık); bütün ÖLÇÜLER dolabın 3B temsilinde, kutusuna tıklanıp yazılır.
   Sahnede seçilenler: boş traverse yuvası (+) / traverse → tipi · panel → uçları · köşe rozeti → birleşim. Her ayar TEK yerde. */
export interface QuickStagePart {
  key: string; kind: 'side' | 'panel' | 'rail' | 'back' | 'plinth' | 'ghost'; min: Vec3; max: Vec3;
  /** tıklanır (seçilir) */ pick?: boolean; /** tip kartının üzerindeyken önizleme */ preview?: boolean; /** içi görünsün diye saydam */ soft?: boolean;
}
export interface QuickStageDim {
  key: string; label: string; value: number; a: Vec3; b: Vec3; off: Vec3; axis: 'x' | 'y' | 'z'; muted?: boolean; min?: number; max?: number; title?: string;
  /** yazılınca (yoksa salt okunur) */ set?: (v: number) => void;
}
export interface QuickStageCorner { key: CornerKey; at: Vec3; glyph: React.ReactNode; title: string; locked: boolean }
export interface QuickStageProps {
  W: number; H: number; D: number; parts: QuickStagePart[]; /** ayaklar: merkez (x, z), çap, boy */ legs: Array<{ x: number; z: number; d: number; h: number }>;
  dimsFor: (look: 'front' | 'side' | '3d') => QuickStageDim[]; sel: string | null; onSel: (k: string | null) => void;
  corners: QuickStageCorner[]; onCorner: (c: CornerKey) => void; /** seçili parçanın kartı (tuvalin üstünde) */ card?: React.ReactNode;
}
export type QuickStageComponent = React.ComponentType<QuickStageProps>;
const isQuickPanelKey = (k: string | null): k is QuickBodyPanelKey => k === 'left' || k === 'right' || k === 'top' || k === 'bottom';
const SLOT_NAME: Record<string, string> = { 'top-front': 'Top front', 'top-rear': 'Top rear', 'bottom-front': 'Bottom front', 'bottom-rear': 'Bottom rear' };

/* Hızlı gövde paneli: liste üstünde ya da Body satırında (`revise`: ✓ yerinde yeniden kurar). Solda resimli seçimler, yanında 3B sahne. */
export function QuickBodyPanel({ shape, cfg, setCfg, busy, existingCount, onApply, onExit, revise, Stage }: {
  shape: Shape; cfg: QuickBodyConfig; setCfg: (p: Partial<QuickBodyConfig>) => void; busy: boolean; existingCount: number; onApply: () => void;
  onExit: () => void; revise?: boolean; Stage?: QuickStageComponent;
}) {
  const [hint, setHint] = useState<string | null>(null);
  const { cell, num } = hintCells(hint, setHint);
  const bb = localBboxOf(shape.geometry);
  const W = bb ? bb.max.x - bb.min.x : 600, H = bb ? bb.max.y - bb.min.y : 720, D = bb ? bb.max.z - bb.min.z : 560;
  const joins = effectiveJoins(cfg);
  const isPlinth = cfg.base === 'plinth', isLegs = cfg.base === 'legs';
  // Etkin ayak düzeni (kayıtlı set; Auto'da düzen setten) — kütüphane değişince yenilenir
  const { legPresets, legModels, accessoryModels } = useStoreFields('legPresets', 'legModels', 'accessoryModels');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const legsLive = useMemo(() => quickLegsOf(cfg), [cfg.base, cfg.legs, legPresets, legModels, accessoryModels]);
  const legCount = legsLive ? legsLive.count : 0;
  const legsOwn = cfg.legs.ownLayout ?? !!cfg.legs.custom;
  const topR = railsOf(cfg, 'top'), botR = railsOf(cfg, 'bottom');
  // Köşe dolabı (iki arka duvar dış köşede birleşiyor): arka köşe dikmesi adımı açılır.
  const corner = cornerOf(cfg), isCorner = !!rearCornerOf(shape);
  const panelCount = 2 + facePartCountOf(topR) + facePartCountOf(botR) + (isPlinth ? 1 + (cfg.plinth.rearPlinth ? 1 : 0) : 0) + (isCorner ? (corner.post === 'none' ? 0 : corner.post.length) : 0);
  // Üst / alt seçimi: None · Rails · Full panel. "Rails" seçildiyse iki kayıt da "None" yapılsa bile Rails kalır (yuvalar sahnede açık).
  const [railsPicked, setRailsPicked] = useState({ top: false, bottom: false });
  const choice = { top: faceChoiceOf(topR, railsPicked.top), bottom: faceChoiceOf(botR, railsPicked.bottom) };
  /* SAHNEDE SEÇİLİ PARÇA: traverse yuvası ('top-front' …) ya da gövde paneli ('left' · 'right' · 'top' · 'bottom'). Yüzü None yapılan yuvanın /
     kalkan panelin seçimi düşer. `peek` = tip kartında üzerine gelinen tip (yuvada önizlenir). */
  const [selRaw, setSel] = useState<string | null>(null), [peek, setPeek] = useState<RailKind | null>(null);
  const slotOf = (k: string | null): RailSlot | null => RAIL_SLOTS.find(s => slotKey(s) === k) ?? null;
  const sel = (() => {
    const s = slotOf(selRaw);
    if (s) return choice[s.face] !== 'none' ? selRaw : null;
    return isQuickPanelKey(selRaw) && (selRaw === 'left' || selRaw === 'right' || choice[selRaw] === 'panel') ? selRaw : null;
  })();
  const selSlot = slotOf(sel), selPanel = isQuickPanelKey(sel) ? sel : null;
  const pickChoice = (face: 'top' | 'bottom', c: FaceChoice) => {
    const r = face === 'top' ? topR : botR, off = (x: RailSpec): RailSpec => ({ ...x, kind: 'none' });
    // None → panel / traverse yok · Full → panel · Traverse → panel kalkar, yuvalar boş gelir ve ön yuvanın tip kartı sahnede açılır.
    const next: QuickBodyRails = c === 'none' ? { ...r, panel: false, front: off(r.front), rear: off(r.rear) }
      : c === 'panel' ? { ...r, panel: true, front: off(r.front), rear: off(r.rear) }
        : { ...r, panel: false };
    setCfg({ [face]: { ...next, mode: undefined } } as Partial<QuickBodyConfig>);
    setRailsPicked(p => ({ ...p, [face]: c === 'rails' }));
    setPeek(null); setSel(c === 'rails' && !railCountOf(r) ? `${face}-front` : null);
  };
  const { cyclic } = panelOrderFor(joins);
  const b = cfg.back, grooved = b.placement === 'inner';
  const setPlinth = (p: Partial<QuickBodyConfig['plinth']>) => setCfg({ plinth: { ...cfg.plinth, ...p } });
  const setLegs = (p: Partial<QuickBodyConfig['legs']>) => setCfg({ legs: { ...cfg.legs, ...p } });
  const setBack = (p: Partial<QuickBodyConfig['back']>) => setCfg({ back: { ...b, ...p } });
  const setClear = (p: Partial<QuickBodyConfig['back']['clear']>) => setBack({ clear: { ...b.clear, ...p } });
  const setFace = (face: RailSlot['face'], p: Partial<QuickBodyRails>) => setCfg({ [face]: { ...railsOf(cfg, face), ...p, mode: undefined } } as Partial<QuickBodyConfig>);
  const setRail = (s: RailSlot, p: Partial<RailSpec>) => setFace(s.face, { [s.pos]: { ...railsOf(cfg, s.face)[s.pos], ...p } } as Partial<QuickBodyRails>);
  const setExt = (k: QuickBodyPanelKey, d: PanelEdgeDir, v: number) => setCfg({ ext: { ...cfg.ext, [k]: { ...cfg.ext?.[k], [d]: v } } });
  // Taban değişince ayak: Legs → en az 4, Plinth → None, Plain → yok. Alt "None" yalnız düz tabanda (ayak / baza alt panele bağlı).
  const withBottom = (p: Partial<QuickBodyConfig>): Partial<QuickBodyConfig> => (choice.bottom === 'none' ? { ...p, bottom: { ...botR, panel: true, mode: undefined } } : p);
  const setBase = (base: QuickBodyBase) => {
    const p: Partial<QuickBodyConfig> = { base, legs: { ...cfg.legs, count: base === 'legs' ? (cfg.legs.count || 4) : 0 } };
    setCfg(base === 'plain' ? p : withBottom(p));
  };
  const noneWhy: FaceChoiceDisabled | undefined = isPlinth ? { bottom: { none: 'A plinth needs a bottom panel above it — choose Traverse or Full' } }
    : legCount > 0 ? { bottom: { none: 'Legs need a bottom to sit under — choose Traverse or Full' } } : undefined;
  const summary = `${panelCount} panels${b.enabled ? ` + ${BACK_TYPE_LABEL[b.placement].toLowerCase()} back` : ''}${legCount ? ` + ${legCount} legs` : ''}`;
  const existing = existingCount ? `${existingCount} panel${existingCount === 1 ? '' : 's'} already on the body · ` : '';
  const status = busy ? 'Building panels…' : cyclic ? 'Corner joints form a cycle — sides will pass first' : revise ? `Rebuild: ${summary}` : `${existing}${summary}`;
  const statusTitle = revise
    ? 'Re-applies these settings to the body panels placed by Quick body: the same rows are updated in place (same order, first in the list), '
      + 'parts that no longer apply are removed, the back panel and legs follow. Shelves, dividers and doors are kept; manual steps on the body panels are reset.'
    : undefined;
  const sub = (s: React.ReactNode) => <span className="yago-unit">{s}</span>;
  const backKey = b.enabled ? b.placement : 'none';
  const onOff = (on: boolean, yes: string, title: [string, string], pick: (on: boolean) => void) => (
    <div style={{ width: 128 }}><Segmented height={22} active={on ? 'on' : 'off'} items={[{ key: 'off', label: 'None', title: title[0] }, { key: 'on', label: yes, title: title[1] }]} onPick={k => pick(k === 'on')} /></div>
  );
  const legsSwitch = onOff(legCount > 0, 'Legs', ['No legs — the plinth carries the body', 'Legs under the bottom panel — choose the leg and the leg layout'],
    on => (on ? setCfg(withBottom({ legs: { ...cfg.legs, count: (cfg.legs.count || 4) as 4 | 5 | 6 },
      plinth: { ...cfg.plinth, height: clampLegHeight(resolveLeg(cfg.legs.legModelId), cfg.plinth.height) } })) : setLegs({ count: 0 })));
  const legsBlock = legsLive ? (
    <LegsBlock legs={{ ...legsLive, count: legsLive.count, diameter: legsLive.diameter, height: isPlinth ? cfg.plinth.height : cfg.legs.height }}
      W={W} D={D} facing={bodyFrontAxis(shape).facing} own={legsOwn} presetId={legsLive.presetId} legId={legsLive.legModelId} heightEditable={isLegs}
      heightReadout={isPlinth ? cfg.plinth.height : undefined} hint={hint} onHint={setHint}
      onChange={p => {
        // Mesafe / düzen elle girilince hızlı gövdenin kendi değeri olur (o anki etkin düzenin üstüne)
        const lay = ['count', 'side', 'front', 'rear', 'fifth'].some(k => k in p);
        setLegs({ ...(lay && !legsOwn ? { count: legsLive.count as 4 | 5 | 6, side: legsLive.side, front: legsLive.front, rear: legsLive.rear, fifth: legsLive.fifth } : {}),
          ...(p as Partial<QuickBodyConfig['legs']>), ...(lay ? { ownLayout: true, custom: false } : {}) });
      }}
      onPreset={id => {
        // Dizilim değişince adet + mesafeler dizilimden (ayak değişmez).
        const p = resolveLegPreset(id);
        setLegs({ presetId: p ? p.id : null, ownLayout: false, custom: false, rules: null });
      }}
      onLeg={id => {
        // Ayak değişince model + delikler ayaktan (dizilim değişmez); Legs tabanında yükseklik ayağın anma boyuna gelir,
        // bazada baza yüksekliği yeni ayağın aralığına kıstırılır.
        const l = resolveLeg(id);
        if (isPlinth && l) setCfg({ legs: { ...cfg.legs, legModelId: l.id }, plinth: { ...cfg.plinth, height: clampLegHeight(l, cfg.plinth.height) } });
        else setLegs({ legModelId: l ? l.id : null, ...(isLegs && l ? { height: legNominalHeight(l) } : {}) });
      }}
      onReset={() => setLegs({ ownLayout: false, custom: false })} />
  ) : null;

  /* ── SAHNE: parçalar (gerçek ölçü) · ayaklar · ölçüler · köşe rozetleri · seçili parçanın kartı ── */
  const stage = useBayStage();
  // Sahne dolabı hep ÖNDEN gösterir: gövdenin önü x eksenine bakıyorsa en ↔ derinlik yer değiştirir (ölçüler dolabın kendi önüne göre okunur).
  const turned = bodyFrontAxis(shape).facing[0] === 'x', SW = turned ? D : W, SD = turned ? W : D;
  // Boş yuvalar ("+"): yüz Traverse ise hep; tam panelli yüzde yalnız o panel ya da yuvası seçiliyken (sade kalsın).
  const slotsOn = (f: 'top' | 'bottom') => choice[f] === 'rails' || (choice[f] === 'panel' && (sel === f || selSlot?.face === f));
  const m = miniCabinetModel(cfg, SW, H, SD, false, { top: slotsOn('top'), bottom: slotsOn('bottom') }, undefined, selSlot && peek ? { slot: selSlot, kind: peek } : null, true);
  const boxOf = (k: string): MiniBox | undefined => m.parts.find(p => p.key === k)?.box;
  const stageParts: QuickStagePart[] = m.parts.map(p => ({
    key: p.slot ? slotKey(p.slot) : p.key, kind: p.kind as QuickStagePart['kind'], min: [p.box.x0, p.box.y0, -p.box.z1], max: [p.box.x1, p.box.y1, -p.box.z0],
    pick: !!p.slot || isQuickPanelKey(p.key), preview: p.preview,
    // yuvası seçili yüzün tam paneli saydam: altındaki / üstündeki traverse görünsün
    soft: p.kind === 'panel' && selSlot?.face === p.key,
  }));
  const stageLegs = legsLive && m.lift > 0
    ? rectLegPoints(legsLive, SW, SD, 'z+').map(p => ({ x: p.x, z: p.y - SD, d: legsLive.diameter, h: m.lift })) : [];
  const dimsFor = (look: 'front' | 'side' | '3d'): QuickStageDim[] => {
    const side = look === 'side', T = cfg.thickness, lift = m.lift, out: QuickStageDim[] = [];
    /** derinlik ölçülerinin durduğu x: Side'da kesit düzlemi, ötekilerde sağ yanın üst / alt kenarı */
    const xz = side ? SW / 2 : SW - T / 2;
    // TABAN
    if (isPlinth && lift > 0) {
      const pf = boxOf('plinth'), pr = boxOf('rear-plinth'), leg = resolveLeg(cfg.legs.legModelId), rng = legCount > 0 ? legHeightRange(leg) : null, zf = -(pf?.z0 ?? 0);
      out.push({ key: 'ph', label: 'Plinth height', value: legCount > 0 ? clampLegHeight(leg, cfg.plinth.height) : cfg.plinth.height, min: rng?.min ?? 1, max: rng?.max ?? H / 2,
        a: [SW / 2, 0, zf], b: [SW / 2, lift, zf], off: [0, 0, side ? 46 : 0], axis: 'y', set: v => setPlinth({ height: legCount > 0 ? clampLegHeight(leg, v) : v }) });
      out.push({ key: 'pf', label: 'Front plinth', title: 'Front plinth — set back from the front edge', value: cfg.plinth.front, max: SD / 2, a: [xz, 0, 0], b: [xz, 0, zf], off: [0, -40, 0], axis: 'z', set: v => setPlinth({ front: v }) });
      if (cfg.plinth.rearPlinth && pr) out.push({ key: 'pri', label: 'Rear plinth', title: 'Rear plinth — inset from the rear edge', value: cfg.plinth.rear, max: SD / 2, a: [xz, 0, -pr.z1], b: [xz, 0, -SD], off: [0, -40, 0], axis: 'z', set: v => setPlinth({ rear: v }) });
    }
    if (isLegs && lift > 0) {
      const leg = resolveLeg(cfg.legs.legModelId), rng = legHeightRange(leg);
      out.push({ key: 'lh', label: 'Leg height', value: clampLegHeight(leg, cfg.legs.height), min: rng?.min ?? 1, max: rng?.max ?? H / 2, a: [SW / 2, 0, 0], b: [SW / 2, lift, 0], off: [0, 0, side ? 46 : 0], axis: 'y',
        set: v => setLegs({ height: clampLegHeight(leg, v) }) });
    }
    // PANEL KALINLIĞI (sol yanın ön kenarında)
    out.push({ key: 't', label: 'Thickness', title: 'Panel thickness of the body panels', value: T, min: 1, max: 60, a: [0, lift + (H - lift) * 0.62, 0], b: [T, lift + (H - lift) * 0.62, 0], off: [0, 0, 0], axis: 'x', set: v => setCfg({ thickness: v }) });
    // ARKALIK (üst kenarda)
    const bk = boxOf('back');
    if (b.enabled && bk) {
      const ref = backRefOf(cfg);
      out.push({ key: 'bt', label: 'Back', title: 'Back panel thickness', value: b.thickness, min: 1, max: 40, a: [xz, H, -bk.z0], b: [xz, H, -bk.z1], off: [0, 44, 0], axis: 'z', set: v => setBack({ thickness: v }) });
      if (grooved) out.push({ key: 'bs', label: 'Back setback', title: ref ? `Back panel — set back from the ${BACK_REF_LABEL[ref]}` : 'Back panel — set back from the rear', value: b.setback, max: SD / 2,
        a: [xz, H, -bk.z1], b: [xz, H, -(bk.z1 + b.setback)], off: [0, 44, 0], axis: 'z', set: v => setBack({ setback: v }) });
    }
    // TRAVERSE'LER: ölçüsü hep; çektirmesi seçiliyken ya da sıfır değilken
    for (const s of RAIL_SLOTS) {
      const k = slotKey(s), rb = m.rails[k], spec = m.R[s.face][s.pos];
      if (!rb || spec.kind === 'none' || m.parts.find(p => p.key === k)?.preview) continue;
      const top = s.face === 'top', front = s.pos === 'front', xm = side ? SW / 2 : SW * 0.5, ye = top ? rb.y1 : rb.y0, on = sel === k;
      if (spec.kind === 'horizontal') out.push({ key: `${k}-size`, label: SLOT_NAME[k], title: `${SLOT_NAME[k]} traverse — width (front to back)`, value: spec.size, min: 1, max: SD,
        a: [xm, ye, -rb.z0], b: [xm, ye, -rb.z1], off: [0, top ? 26 : -26, 0], axis: 'z', set: v => setRail(s, { size: v }) });
      else out.push({ key: `${k}-size`, label: SLOT_NAME[k], title: `${SLOT_NAME[k]} traverse — height`, value: spec.size, min: 1, max: H,
        a: [xm, rb.y0, front ? -rb.z0 : -rb.z1], b: [xm, rb.y1, front ? -rb.z0 : -rb.z1], off: [0, 0, side ? (front ? 30 : -30) : 0], axis: 'y', set: v => setRail(s, { size: v }) });
      if (on || spec.setback > 0) out.push({ key: `${k}-setback`, label: 'Setback', title: `${SLOT_NAME[k]} traverse — set back from the ${s.pos}`, value: spec.setback, max: SD / 2,
        a: [xm, ye, front ? 0 : -SD], b: [xm, ye, front ? -rb.z0 : -rb.z1], off: [0, top ? 50 : -50, 0], axis: 'z', set: v => setRail(s, { setback: v }) });
    }
    // SEÇİLİ PANELİN UÇLARI (+ uzatır · − kısaltır): ölçü panelin olağan ucundan şimdiki ucuna
    const pb = selPanel ? boxOf(selPanel) : undefined;
    if (selPanel && pb) {
      const cx = (pb.x0 + pb.x1) / 2, cy = (pb.y0 + pb.y1) / 2, cz = -(pb.z0 + pb.z1) / 2, flat = selPanel === 'top' || selPanel === 'bottom';
      for (const d of PANEL_EDGE_DIRS[selPanel]) {
        const [lo, hi] = panelEdgeLimits(cfg, selPanel, d), v = panelEdgeValue(cfg, selPanel, d);
        // ucun şimdiki yeri (kutu ucu) ve olağan yeri (v kadar içeride)
        const end: Vec3 = d === 'front' ? [cx, cy, -pb.z0] : d === 'rear' ? [cx, cy, -pb.z1] : d === 'top' ? [cx, pb.y1, cz] : d === 'bottom' ? [cx, pb.y0, cz] : d === 'left' ? [pb.x0, cy, flat ? 0 : cz] : [pb.x1, cy, flat ? 0 : cz];
        const ax = d === 'front' || d === 'rear' ? 2 : d === 'top' || d === 'bottom' ? 1 : 0, out1 = d === 'front' || d === 'top' || d === 'right' ? 1 : -1;
        const base: Vec3 = [...end]; base[ax] -= out1 * v;
        out.push({ key: `ext-${d}`, label: EDGE_LABEL[d], title: `${PANEL_TITLE[selPanel]} — ${EDGE_LABEL[d].toLowerCase()} end: + longer · − shorter${lo === 0 ? ' (+ only)' : hi === 0 ? ' (− only)' : ''}`, value: v,
          min: Number.isFinite(lo) ? lo : -9999, max: Number.isFinite(hi) ? hi : 9999, a: base, b: end, off: [0, 0, 0], axis: (['x', 'y', 'z'] as const)[ax], set: nv => setExt(selPanel, d, nv) });
      }
    }
    // bakışta okunmayan eksen gösterilmez (önden: derinlik yok · yandan: en yok); seçili panelin uçları hep
    return out.filter(d => look === '3d' || d.key.startsWith('ext-') || (look === 'front' ? d.axis !== 'z' : d.axis !== 'x'));
  };
  const locked = lockedCorners(cfg);
  const stageCorners: QuickStageCorner[] = (['tl', 'tr', 'bl', 'br'] as CornerKey[]).filter(c => choice[c[0] === 't' ? 'top' : 'bottom'] !== 'none').map(c => {
    const top = c[0] === 't', side = joins[c] === 'side', why = locked[c];
    return { key: c, at: [c[1] === 'l' ? 0 : SW, top ? H : m.lift, 0], locked: !!why, title: cornerText(c, side, !m.R[top ? 'top' : 'bottom'].panel, why).title,
      glyph: <svg viewBox="0 0 22 16" width={22} height={16} aria-hidden>{cornerGlyph(c, side, 0.6, 0.6, 20.8, 14.8, why ? 'locked' : 'idle')}</svg> };
  });
  const closeCard = () => { setSel(null); setPeek(null); };
  // KART: başlık satırı (ad · arkalık referansı · ×) + traverse'te tip kartları, yanında (dikey + tam panel ise) panelle birleşim kartları.
  const cardHead = (name: string, part: QuickBackRefKey | null, title?: string) => (
    <div className="flex items-center gap-1.5 pl-0.5">
      <span style={dockAxisTag('#44403c')} title={title}>{name}</span>
      <div className="flex-1" />
      {part && <BackRefChip cfg={cfg} part={part} setCfg={setCfg} />}
      <ExitBtn onClick={closeCard} />
    </div>
  );
  const card = selSlot ? (() => {
    const r = railsOf(cfg, selSlot.face), spec = r[selSlot.pos], front = selSlot.pos === 'front';
    const chip = spec.kind !== 'none' && !front && railBackRelOf(cfg, selSlot.face) !== 'infront' && b.enabled;
    return (
      <div data-qb-part={slotKey(selSlot)} onMouseLeave={() => setPeek(null)}>
        {cardHead(`${selSlot.face === 'top' ? 'TOP' : 'BOTTOM'} · ${front ? 'FRONT' : 'REAR'} TRAVERSE`, chip ? (selSlot.face === 'top' ? 'topRear' : 'bottomRear') : null)}
        <div className="flex flex-wrap items-end gap-x-2.5 gap-y-1 pt-1.5">
          <div className="min-w-[230px] flex-[1_1_230px] max-w-[280px]"><SlotKindCards slot={selSlot} kind={spec.kind} withPanel={r.panel} onPick={k => setRail(selSlot, { kind: k })} onPeek={setPeek} /></div>
          {spec.kind === 'vertical' && r.panel && <div className="min-w-[200px] flex-[1_1_200px] max-w-[260px]"><RailJoinCards face={selSlot.face} pos={selSlot.pos} passes={spec.join === 'rail'} onPick={p => setRail(selSlot, { join: p ? 'rail' : 'panel' })} /></div>}
        </div>
      </div>
    );
  })() : selPanel ? <div data-qb-part={selPanel}>{cardHead(PANEL_TITLE[selPanel].toUpperCase(), selPanel, 'The four ends of this panel are on the model: + makes it longer, − shorter')}</div> : null;
  // Geniş sahnede kart sahnenin üstüne biner (kadraj altına iner); kenar çubuğuna sığdırılan küçük sahnede kart "Carcass" grubunda,
  // üst / alt seçiminin hemen altında açılır (dolap küçülmesin, seçenekler örtülmesin).
  const scene = Stage ? (
    <Stage W={SW} H={H} D={SD} parts={stageParts} legs={stageLegs} dimsFor={dimsFor} sel={sel} onSel={k => { setPeek(null); setSel(k); }} corners={stageCorners}
      onCorner={c => setCfg({ joins: { ...cfg.joins, [c]: cfg.joins[c] === 'side' ? 'horiz' : 'side' } })} card={stage ? card : undefined} />
  ) : null;

  /* KOMUT PANELİ (KENAR ÇUBUĞU STANDARDI): başlıkta [Close] [✓ Place body / Rebuild]; numaralı gruplar ne kontrol ettiklerini söyler,
     bir seçime bağlı ayarlar (Plinth → arka baza · ayaklar) o seçimin altında girintili. Ölçü yok: hepsi sahnede. */
  return (
    <div style={{ fontFamily: UI_FONT }} data-quick-body onMouseLeave={() => setHint(null)}>
      <CommandPanel data="quick-body" icon={<Icon name="body" size={20} />} kind={revise ? 'Body settings' : 'Quick body'}
        sub={revise ? 'the body panels Quick body placed — change, then Rebuild' : 'the whole carcass in one step: panels, base and back'}
        primary={{ label: revise ? 'Rebuild' : 'Place body', onClick: onApply, enabled: !busy, title: revise ? 'Rebuild the body panels with these settings (Enter)' : 'Place the body panels (Enter)' }}
        secondary={{ label: 'Close', onClick: onExit, title: revise ? 'Close without rebuilding (Esc)' : 'Close Quick body without placing (Esc)' }}
        status={{ text: status, ready: !busy && !cyclic, title: statusTitle }}>
        {/* dar ekranda (yanında sahneye yer yok) çizim burada, üstte yapışık: seçenekler altından kayar. Çok kısa ekranda (telefon, yatay)
            yapışmaz — yoksa seçeneklere yer kalmaz; çizim seçeneklerle birlikte kayar. */}
        {!stage && scene && (
          <div className="z-[5] pt-2.5 pb-2 bg-white [@media(min-height:600px)]:sticky" style={{ top: -8, boxShadow: '0 8px 10px -10px rgba(40,30,20,0.35)' }} data-qb-preview data-qb-preview-pinned>
            <div style={{ height: 'min(380px, 48vh)', minHeight: 190 }}>{scene}</div>
          </div>
        )}
        {/* 1 · TABAN — ilk soru, resimle (Goker: "ilk temel seçenek sönük kalmasın"). Yükseklik ve çektirmeler sahnede. */}
        <CmdGroup title="1 · Base" desc={isPlinth ? 'sides reach the floor, bottom raised on a plinth — sizes on the model' : isLegs ? 'raised on legs — the height includes them' : 'sits on the floor'}>
          <PicPick data="qb-base" value={cfg.base} h={46} onPick={k => setBase(k)} options={QB_BASE_ITEMS.map(it => ({ v: it.key as QuickBodyBase, label: it.label, title: it.title, art: qbBaseArt(it.key as QuickBodyBase) }))} />
          {isPlinth && <>
            <OptionNest label="Rear plinth" desc="a second kick panel at the rear — its inset is typed on the model"
              right={<span data-qb-rear-plinth>{onOff(cfg.plinth.rearPlinth, 'Plinth', ['No rear plinth', 'A rear plinth, inset from the rear edge'], on => setPlinth({ rearPlinth: on }))}</span>} />
            <OptionNest label="Legs under the plinth" desc="optional — the plinth can carry the body alone" right={legsSwitch}>
              {legCount > 0 ? legsBlock : null}
            </OptionNest>
          </>}
          {isLegs && <OptionNest label="Legs" desc="the leg (model + holes) and the leg layout (count + distances) are chosen separately">{legsBlock}</OptionNest>}
        </CmdGroup>
        {/* GÖVDE: 2. sırada ve hep açık (Goker, 24 Ara: "önemli düğme grupları kapanmasın · karkas 2. sırada"). Üst / alt resimle seçilir;
            traverse'ler, köşe birleşimleri, panel uçları ve kalınlık sahnede. */}
        <CmdGroup title="2 · Carcass" desc="top and bottom: open, traverses or a full panel · traverses, corner joints, panel ends and thickness: on the model">
          <div className="grid grid-cols-2 gap-x-2.5">
            {(['top', 'bottom'] as const).map(f => (
              <div key={f} className="min-w-0" data-qb-face={f}>
                <SectionHead label={f === 'top' ? 'Top' : 'Bottom'} rule={false} className="pb-1 px-0.5" />
                <PicPick data={`qb-${f}`} value={choice[f]} h={36} onPick={c => pickChoice(f, c)}
                  options={FACE_CHOICES.map(o => ({ v: o.key, label: o.label, title: o.tip(f), off: noneWhy?.[f]?.[o.key], art: qbFaceArt(f, o.key) }))} />
              </div>
            ))}
          </div>
          {!stage && card && <div className="yago-pop rounded-[10px] bg-white ring-1 ring-[#d9d2c7] p-1.5" data-qb-card="">{card}</div>}
          <BodyConnectors shape={shape} cfg={cfg} setCfg={setCfg} revise={revise} />
        </CmdGroup>
        {/* ARKALIK: tip resimle; kalınlık + çektirme sahnede, kanalın ince payları katta (yalnız ölçü satırı katlanır) */}
        <CmdGroup title="3 · Back panel" desc={b.enabled ? (grooved ? `in a groove, set back from the ${backRefOf(cfg) ? BACK_REF_LABEL[backRefOf(cfg)!] : 'rear'}` : 'nailed on the rear edges') : 'no back panel'}>
          <PicPick data="qb-back" value={backKey} h={46} onPick={k => setBack(k === 'none' ? { enabled: false } : { enabled: true, placement: k as BackPlacement })}
            options={QB_BACK_ITEMS.map(it => ({ v: it.key as 'none' | BackPlacement, label: it.label, title: it.title, art: qbBackArt(it.key as 'none' | BackPlacement) }))} />
          {/* ÇAKMA: kanal gösteriminin aynısı, tepeden — arkalığın ucu dolabın yanından ne kadar içeride */}
          {b.enabled && !grooved && (
            <MoreFold id="qb-groove" initial label="Seen from above" summary={`side gap ${fmt1(b.sideGap ?? 0)}`}>
              <div className="w-full flex" style={{ height: 196 }} data-qb-nailed>
                <BackGrooveDiagram active={hint && hint.startsWith('b') ? hint.slice(1) : null} grooved={false} t={b.thickness} setback={0} front={0} rear={0} depth={0}
                  sideGap={b.sideGap ?? 0} sideT={cfg.thickness} className="w-full h-full" />
              </div>
              <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW} data-qb-side-gap>
                {cell('Gap from the sides', 'bsg', <><QbNum value={b.sideGap ?? 0} max={cfg.thickness} onCommit={v => setBack({ sideGap: v })} />{unitTxt('mm')}</>)}
                <ReadCell label="On the side panel" title="How much of the side panel's rear edge the back covers">
                  <ReadValue color="#57534e">{fmt1(Math.max(0, cfg.thickness - (b.sideGap ?? 0)))}</ReadValue>{unitTxt('mm')}
                </ReadCell>
              </div>
            </MoreFold>
          )}
          {b.enabled && grooved ? <>
            <MoreFold id="qb-groove" initial label="Groove fine-tune" summary={`in ${fmt1(b.inset)} · gaps ${fmt1(b.clear.front)} / ${fmt1(b.clear.back)} / ${fmt1(b.clear.depth)}`}>
              <div className="w-full flex" style={{ height: 196 }}>
                <BackGrooveDiagram active={hint === 'bi' ? 'in' : hint && hint.startsWith('b') ? hint.slice(1) : null} grooved={grooved} t={b.thickness}
                  setback={b.setback} front={b.clear.front} rear={b.clear.back} depth={b.clear.depth} inset={b.inset} className="w-full h-full" />
              </div>
              <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
                {num('Groove entry (In)', 'bi', b.inset, v => setBack({ inset: v }))}
                {num('Groove bottom gap', 'bgd', b.clear.depth, v => setClear({ depth: v }))}
                {num('Groove gap · front', 'bgf', b.clear.front, v => setClear({ front: v }))}
                {num('Groove gap · rear', 'bgb', b.clear.back, v => setClear({ back: v }))}
                <ReadCell label="Groove width × depth" className="col-span-2">
                  <ReadValue color="#57534e" className="whitespace-nowrap">
                    {fmt1(b.thickness + b.clear.front + b.clear.back)}{sub(' × ')}{fmt1(b.inset + b.clear.depth)}
                    {sub(<> (In {fmt1(b.inset)} + {fmt1(b.clear.depth)})</>)}
                  </ReadValue>
                </ReadCell>
              </div>
            </MoreFold>
            {/* ARKALIK ↔ ARKA TRAVERSE: arkalık kanallıysa ve üstte / altta arka traverse (dik ya da yatay) varsa, arkalığın ona nasıl
                bağlanacağı burada seçilir — traverse'e kanal ya da traverse arkalığın önünde. Yüz başına bir çift resimli kart. */}
            {(['top', 'bottom'] as const).filter(f => railsOf(cfg, f).rear.kind !== 'none').map(f => {
              const r = railsOf(cfg, f);
              return (
                <OptionNest key={f} label={`At the ${f} rear traverse`} desc={`${r.rear.kind} traverse — how the back meets it`}>
                  <div data-back-rel={f}>
                    <RailBackCards head={`Back panel at the ${f} rear traverse · ${r.rear.kind}`} kind={r.rear.kind} rel={r.backRel} bottom={f === 'bottom'} back={b}
                      onPick={v => setCfg({ [f]: { ...r, backRel: v, mode: undefined } } as Partial<QuickBodyConfig>)} />
                  </div>
                </OptionNest>
              );
            })}
          </> : null}
        </CmdGroup>
        {/* KÖŞE DOLABI (iki arka duvarlı gövde): arka köşe dikmeleri — plan görünüşünde seçilir */}
        {isCorner && (
          <CmdGroup title="4 · Back corner" desc={corner.post === 'none' ? 'no corner post' : `${corner.post.length > 1 ? 'two posts' : 'one post'} · in front of the back panels`}>
            <div className="flex flex-col gap-1.5" data-corner-posts>
              <div className="grid grid-cols-5 gap-1">
                {CORNER_POSTS.map(it => {
                  const on = corner.post === it.key;
                  return (
                    <button key={it.key} type="button" data-corner-post={it.key} aria-pressed={on} title={it.title} onClick={() => setCfg({ corner: { ...corner, post: it.key } })}
                      className={`relative rounded-[8px] px-1 pt-1.5 pb-1 flex flex-col items-center gap-1 transition-colors duration-150 ${on ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#bfb7ab] hover:bg-[#faf8f5]'}`}>
                      <CornerPostArt kind={it.key} on={on} />
                      <span className={`text-[10px] leading-tight text-center ${on ? 'font-semibold text-stone-900' : 'font-medium text-stone-600'}`}>{it.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
                {num('Post width', 'cpw', corner.width, v => setCfg({ corner: { ...corner, width: v } }), corner.post === 'none', 2 * cfg.thickness)}
                <ReadCell label="Post" className={corner.post === 'none' ? 'opacity-60' : ''}>
                  <ReadValue color="#57534e" className="whitespace-nowrap">{corner.post === 'none' ? '—' : <>{fmt1(cfg.thickness)}{sub(' thick · bottom to top')}</>}</ReadValue>
                </ReadCell>
              </div>
            </div>
          </CmdGroup>
        )}
      </CommandPanel>
      {/* SAHNE (kenar çubuğunun sağında, iç çekmecedeki gibi): başlıkta gövde ölçüsü, altında 3B dolap + ölçü kutuları */}
      {stage && scene && createPortal(
        <div className="fixed z-[40] overflow-hidden pointer-events-none" style={{ left: stage.left, top: stage.top, width: stage.width, height: stage.height }} data-qb-stage>
          <div className="bone-skin absolute inset-0 flex flex-col yago-expand" onClick={stop}
            style={{ fontFamily: UI_FONT, background: '#f8f6f2', boxShadow: '14px 0 32px -20px rgba(40,30,20,0.4)', borderRight: '1px solid #e4dfd7', pointerEvents: 'auto' }}>
            <div className="shrink-0 flex items-center gap-2 pl-3 pr-3 border-b border-[#e4dfd7] bg-[#fcfbf9]" style={{ height: stage.headH }}>
              <span className="shrink-0 text-[13px] font-semibold text-stone-900">{revise ? 'Body settings' : 'Quick body'}</span>
              <span className="ml-auto shrink-0 text-[11.5px] font-medium text-stone-500 tabular-nums" title="Body width × height × depth (mm) — change it in Parameters" data-qb-size>{fmt1(W)} × {fmt1(H)} × {fmt1(D)} mm</span>
            </div>
            <div className="min-h-0 flex-1 p-3" data-qb-preview>{scene}</div>
          </div>
        </div>, document.body)}
    </div>
  );
}
/* KÖŞE DİKMESİ SEÇENEKLERİ — plan görünüşü (yukarıdan): L gövdenin dış köşesi sol üstte; uzun ince çizgiler iki arkalık (üstteki = büyük arka
   duvar "Back", soldaki = "Back 2"), kısa kalın parçalar dikmeler. İkisi de varsa hangisinin köşeden geçtiği çizimde okunur. */
const CORNER_POSTS: Array<{ key: CornerPostKind; label: string; title: string }> = [
  { key: 'none', label: 'None', title: 'No corner post — the two back panels simply meet in the corner' },
  { key: 'a', label: 'On back 1', title: 'One post on the long rear wall, in front of its back panel (Back), starting at the corner' },
  { key: 'b', label: 'On back 2', title: 'One post on the other rear wall, in front of its back panel (Back 2), starting at the corner' },
  { key: 'ab', label: 'Both · 1 passes', title: 'A post on each rear wall — the one on the long wall runs into the corner, the other ends on its face' },
  { key: 'ba', label: 'Both · 2 passes', title: 'A post on each rear wall — the one on the other wall runs into the corner, the first ends on its face' },
];
function CornerPostArt({ kind, on }: { kind: CornerPostKind; on: boolean }) {
  const line = '#a59b8e', ink = on ? '#ea580c' : '#2b2622', back = '#cfc6b8';
  const a = kind === 'a' || kind === 'ab' || kind === 'ba', b = kind === 'b' || kind === 'ab' || kind === 'ba';
  // Dikmeler arkalıkların önünde (x / y 9'dan): geçen 16 boy köşeden, öteki onun ön yüzünden.
  const aX = kind === 'ba' ? 15 : 9, bY = kind === 'ab' ? 15 : 9;
  return (
    <svg viewBox="0 0 56 56" width={48} height={48} aria-hidden>
      <path d="M3 3 H53 V27 H27 V53 H3 Z" fill="#fbfaf7" stroke={line} strokeWidth={1} strokeLinejoin="round" />
      <rect x={5} y={5} width={46} height={2.4} fill={back} /><rect x={5} y={7.4} width={2.4} height={43.6} fill={back} />
      {a && <rect x={aX} y={9} width={16} height={6} rx={0.6} fill={ink} />}
      {b && <rect x={9} y={bY} width={6} height={16} rx={0.6} fill={ink} />}
    </svg>
  );
}

/* ───────────────────────────── KERTİK (Notch) ─────────────────────────────
   Kolon / kiriş kertiğinin kartı (parça listesindeki "Notch" satırı açılınca). Kertik otomatik kurulur; kart yalnız SEÇENEKLERİ sorar.
   Ray / ayak / iç çekmece kartlarının dili (Goker, 24 Ara 2026: "dinamik, tek bakışta anlaşılır, kullanıcılarım eğitimsiz"):
   · üstte SAHNE — dolabın kendisi 3B, kolon gri, kertik panelleri turuncu (Accessories.NotchStage; döngüsel içe aktarma olmasın diye dışarıdan verilir)
   · altında en çok dört RESİM DÜĞMESİ: panel mi arkalık mı · köşe · uçlar · pay — her biri ŞİMDİKİ halin resmi; basınca kamera oraya uçar
   · onun altında tek soru, iki büyük resim. Üzerine gelince sahne sonucu gösterir, basınca uygulanır. */
const NOTCH_INK = { pass: O, passFill: OF, off: '#6b6460', offFill: '#d6c9b4', butt: '#a39a8d', buttFill: '#ebe4d9', wall: '#8f877c' };
/* Seçenek resimleri (temsili, 160 × 84): geçen / seçili parça turuncu, dayanan açık; kolon / kiriş taralı. `flip` = kolon dolabın sağında. */
const NotchArtSvg = ({ flip, children }: Kids & { flip?: boolean }) => (
  <svg viewBox="0 0 160 84" preserveAspectRatio="xMidYMid meet" className="block w-full h-full" style={{ maxHeight: 'clamp(56px, 13.5vh, 118px)' }} aria-hidden>
    <defs>
      <pattern id="yago-notch-hatch-art" patternUnits="userSpaceOnUse" width={6} height={6} patternTransform="rotate(45)">
        <rect width={6} height={6} fill="#ece6dc" /><line x1={0} y1={0} x2={0} y2={6} stroke="#b3aa9d" strokeWidth={2} />
      </pattern>
    </defs>
    <g transform={flip ? 'translate(160 0) scale(-1 1)' : undefined}>{children}</g>
  </svg>
);
const notchPass = (on: boolean) => ({ fill: on ? NOTCH_INK.passFill : NOTCH_INK.offFill, stroke: on ? NOTCH_INK.pass : NOTCH_INK.off, strokeWidth: 1.6 });
const NOTCH_BUTT = { fill: NOTCH_INK.buttFill, stroke: NOTCH_INK.butt, strokeWidth: 1.2 };
const NOTCH_WALL = { fill: 'url(#yago-notch-hatch-art)', stroke: NOTCH_INK.wall, strokeWidth: 1.2 };
const notchR = ([x, y, width, height]: number[]) => ({ x, y, width, height });
interface NotchArtProps { section: boolean; on: boolean; flip?: boolean }
/** Köşe: `front` = ön panel geçer. Üstten (kolon sol-arkada) ya da kesit (kiriş sağ-üstte, ön solda). */
function NotchJoinArt({ section, front, on, flip }: NotchArtProps & { front: boolean }) {
  const [wall, side, face] = section
    ? [[70, 4, 86, 40], front ? [66, 50, 90, 16] : [48, 50, 108, 16], front ? [48, 4, 16, 62] : [48, 4, 16, 44]]
    : [[4, 4, 88, 40], front ? [98, 4, 16, 44] : [98, 4, 16, 62], front ? [4, 50, 110, 16] : [4, 50, 92, 16]];
  const [pass, butt] = front ? [face, side] : [side, face];
  return <NotchArtSvg flip={flip && !section}><rect {...notchR(wall)} {...NOTCH_WALL} /><rect {...notchR(butt)} {...NOTCH_BUTT} /><rect {...notchR(pass)} {...notchPass(on)} /></NotchArtSvg>;
}
/** Düğmedeki özet: seçili kertik panelinin iki ucu (kolonda alt / üst, kirişte sol / sağ; önden) — her uç arada ya da geçer. */
function NotchSpanArt({ section, lo, hi, on }: NotchArtProps & { lo: boolean; hi: boolean }) {
  const cutBar = (b: number[], x: number, w: number) => [[b[0], b[1], x - 1 - b[0], b[3]], [x + w + 1, b[1], b[0] + b[2] - x - w - 1, b[3]]], cutPost = (b: number[], y: number, h: number) => [[b[0], b[1], b[2], y - 1 - b[1]], [b[0], y + h + 1, b[2], b[1] + b[3] - y - h - 1]];
  const top = [8, 12, 144, 13], bottom = [8, 59, 144, 13], left = [14, 4, 13, 76], right = [133, 4, 13, 76];
  const bars = section ? [...(lo ? cutPost(left, 34, 16) : [left]), ...(hi ? cutPost(right, 34, 16) : [right])] : [...(hi ? cutBar(top, 72, 16) : [top]), ...(lo ? cutBar(bottom, 72, 16) : [bottom])];
  const a = section ? (lo ? 3 : 27) : (hi ? 3 : 25), b = section ? (hi ? 157 : 133) : (lo ? 81 : 59);
  return <NotchArtSvg>{bars.map((q, k) => <rect key={k} {...notchR(q)} {...NOTCH_BUTT} />)}<rect {...notchR(section ? [a, 34, b - a, 16] : [72, a, 16, b - a])} {...notchPass(on)} /></NotchArtSvg>;
}
type NotchEndAt = 'top' | 'bottom' | 'left' | 'right';
/** TEK UÇ (yakından): kertik paneli dolabın alt / üst / yan panelinde bitiyor mu, geçiyor mu; geçiyorsa ne kadar öteye iniyor. `drop` 0..1 =
 *  uzatmanın payı (altta ayak / baza yüksekliğine göre: 1 = zemine değer). Resim alt uç için çizilir, öteki yönler döndürülür. */
function NotchEndArt({ at, through, drop, floor, on }: { at: NotchEndAt; through: boolean; drop: number; floor: boolean; on: boolean }) {
  const turn = at === 'top' ? 'translate(0 84) scale(1 -1)' : at === 'bottom' ? undefined : `rotate(${at === 'left' ? 90 : -90} 50 42) translate(50 42) scale(0.8) translate(-50 -42)`;
  const end = through ? 46 + 27 * Math.max(0, Math.min(1, drop)) : 32;
  return (
    <svg viewBox="0 0 100 84" preserveAspectRatio="xMidYMid meet" className="block w-full h-full" aria-hidden>
      <g transform={turn}>
        {floor && <><path d="M2 74.5h96" stroke={NOTCH_INK.wall} strokeWidth={1.6} /><rect x={2} y={75} width={96} height={7} {...NOTCH_WALL} stroke="none" />
          {[13, 79].map(x => <path key={x} d={`M${x + 1} 47h6v20h-6zM${x - 2} 67h12v6h-12z`} fill="#8f877c" />)}</>}
        {through ? <><rect x={6} y={33} width={34} height={13} {...NOTCH_BUTT} /><rect x={60} y={33} width={34} height={13} {...NOTCH_BUTT} /></> : <rect x={6} y={33} width={88} height={13} {...NOTCH_BUTT} />}
        <rect x={41.5} y={2} width={17} height={end - 2} {...notchPass(on)} />
      </g>
    </svg>
  );
}
/** Kertik yüzünde PANEL mi ARKALIK mı (üstten): arkalık ince, iki yandaki panelin kanalına girer. */
function NotchPartArt({ back, on }: { back: boolean; on: boolean }) {
  return (
    <NotchArtSvg>
      <rect x={38} y={4} width={84} height={34} {...NOTCH_WALL} />
      <rect x={18} y={4} width={15} height={72} {...NOTCH_BUTT} /><rect x={127} y={4} width={15} height={72} {...NOTCH_BUTT} />
      {back ? <rect x={26} y={52} width={108} height={6} {...notchPass(on)} /> : <rect x={33} y={44} width={94} height={17} {...notchPass(on)} />}
    </NotchArtSvg>
  );
}
/** Pay: kolon ↔ kertik paneli arası (turuncu ölçü + şimdiki değer). */
const NotchGapArt = ({ gap }: { gap: number }) => (
  <NotchArtSvg>
    <rect x={4} y={6} width={52} height={72} {...NOTCH_WALL} /><rect x={136} y={6} width={17} height={72} {...notchPass(true)} />
    <path d="M56 62h80M56 54v16M136 54v16" stroke="#c2410c" strokeWidth={2.4} fill="none" />
    <text x={96} y={44} fontSize={34} fontWeight={700} fill="#c2410c" textAnchor="middle" fontFamily={UI_FONT}>{fmt1(gap)}</text>
  </NotchArtSvg>
);
const NOTCH_END_ORDER: Record<NotchEndAt, number> = { top: 0, left: 0, bottom: 1, right: 1 };
const NOTCH_END_WORD: Record<NotchEndAt, { title: string; way: string; Icon: typeof MoveUp }> = {
  top: { title: 'Top', way: 'up', Icon: MoveUp }, bottom: { title: 'Bottom', way: 'down', Icon: MoveDown },
  left: { title: 'Left', way: 'left', Icon: MoveLeft }, right: { title: 'Right', way: 'right', Icon: MoveRight },
};
/** Bir uç: iki küçük resim (arada / geçer) + ok yönünde uzatma. Uzatma ayak / bazada kendiliğinden gelir ("Auto"), elle değişince Auto'ya dönülebilir. */
function NotchEndBlock({ e, at, onThrough, onExt, onPeek }: {
  e: NotchEndInfo; at: NotchEndAt; onThrough: (v: boolean) => void; /** undefined = otomatik */ onExt: (v: number | undefined, delay?: number) => void; onPeek: (v: boolean | null) => void;
}) {
  const W = NOTCH_END_WORD[at], floor = e.auto > 0, drop = floor ? e.ext / e.auto : e.ext > 0 ? 0.25 + Math.min(0.75, e.ext / 120) : 0;
  const BTN = 'w-[34px] h-[34px] shrink-0 rounded-[8px] bg-white ring-1 ring-[#ddd6cc] text-stone-700 flex items-center justify-center hover:ring-[#ef8f50] hover:text-[#ea580c] active:bg-[#fff1e6] transition-colors';
  return (
    <div className="min-w-0 rounded-[10px] bg-[#faf8f4] ring-1 ring-[#e3ddd4] p-1.5" style={{ fontFamily: UI_FONT }} data-notch-end={at}>
      <div className="h-[24px] flex items-center gap-1 px-0.5 pb-1 text-[11.5px] font-semibold text-stone-700"><W.Icon size={13} strokeWidth={2.4} className="text-[#ea580c]" />{W.title}<span className="flex-1" />
        {e.through && (floor || !e.isAuto) && (
          <button type="button" data-notch-ext-auto aria-pressed={e.isAuto} onClick={ev => { stop(ev); if (!e.isAuto) onExt(undefined); }} title={floor ? 'Automatic: follows the leg / plinth height, down to the floor' : 'Automatic: ends flush with the cabinet panel'}
            className={`h-[20px] px-2.5 rounded-full text-[10.5px] font-semibold flex items-center gap-1 transition-colors ${e.isAuto ? 'bg-[#ea580c] text-white' : 'bg-white text-stone-600 ring-1 ring-[#d8cfc2] hover:ring-[#ef8f50] hover:text-[#ea580c]'}`}>
            {e.isAuto ? <Check size={11} strokeWidth={3} /> : <RotateCcw size={11} strokeWidth={2.6} />}Auto{e.isAuto ? '' : ` ${fmt1(e.auto)}`}</button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-1">
        {[false, true].map(v => {
          const on = e.through === v;
          return (
            <button key={String(v)} type="button" data-notch-through={v ? 'yes' : 'no'} aria-pressed={on} onClick={ev => { stop(ev); if (!on) onThrough(v); }}
              onPointerEnter={ev => { if (ev.pointerType === 'mouse') onPeek(v); }} onPointerLeave={() => onPeek(null)}
              title={v ? `The notch panel passes the ${at} panel of the cabinet` : `The notch panel stops at the ${at} panel of the cabinet`}
              className={`relative min-w-0 rounded-[8px] px-1 pt-1 pb-1 flex flex-col items-center gap-0.5 transition-[box-shadow,background-color] duration-150 ${on ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0]'}`}>
              <span className="block w-full" style={{ height: 'clamp(42px, calc(var(--app-h, 100vh) * 0.086), 82px)' }}><NotchEndArt at={at} through={v} drop={v ? drop : 0} floor={floor} on={on} /></span>
              <span className={`max-w-full truncate text-[10.5px] font-semibold ${on ? 'text-[#9a3412]' : 'text-stone-600'}`}>{v ? 'Runs through' : 'In between'}</span>
            </button>
          );
        })}
      </div>
      <div className={`flex items-center gap-1 pt-1.5 transition-opacity ${e.through ? '' : 'opacity-45'}`} title={`How far the notch panel goes on ${W.way}, past the ${at} panel`}>
        <button type="button" data-notch-ext-minus className={BTN} disabled={!e.through} onClick={ev => { stop(ev); onExt(e.ext - 5, 650); }}><Minus size={17} strokeWidth={2.6} /></button>
        <div className={`flex-1 min-w-0 h-[34px] rounded-[8px] bg-white ring-1 flex items-center justify-center gap-0.5 yago-notch-ext ${e.through ? 'ring-[#ef8f50]' : 'ring-[#ddd6cc]'}`}>
          <W.Icon size={13} strokeWidth={2.4} className="shrink-0 text-[#ea580c]" /><QbNum key={`${e.through}`} value={e.through ? e.ext : 0} onCommit={v => onExt(v)} w={40} min={0} max={e.max} />{unitTxt('mm')}
        </div>
        <button type="button" data-notch-ext-plus className={BTN} onClick={ev => { stop(ev); if (e.through) onExt(e.ext + 5, 650); else onThrough(true); }}><Plus size={17} strokeWidth={2.6} /></button>
      </div>
    </div>
  );
}
export type NotchStageComponent = React.ComponentType<NotchStageProps>;
export function NotchCard({ shape, notch, Stage }: { shape: Shape; notch: NotchInfo; Stage?: NotchStageComponent }) {
  const [step0, setStep] = useState<NotchStep>('parts'), [sel0, setSel] = useState<NotchFaceKey | null>(null);
  /** `peek` = üzerine gelinen seçenek (yalnız sahne) · `wait` = tıklanan, motorun uygulamakta olduğu seçim (kart hemen onu gösterir). */
  const [peek, setPeek] = useState<Partial<NotchOpts> | null>(null), [wait, setWait] = useState<Partial<NotchOpts> | null>(null);
  const job = useRef<{ t: ReturnType<typeof setTimeout>; run: () => void } | null>(null), alive = useRef(true);
  // Kart kapanırken bekleyen seçim yarıda kalmasın: hemen uygulanır.
  useEffect(() => { alive.current = true; return () => { alive.current = false; const j = job.current; if (j) { clearTimeout(j.t); j.run(); } }; }, []);
    /** Önce sahnede parça yeni yerine kayar, sonra motor çalışır (motor ana iş parçacığını tutar, hareket takılmasın). */
  const pick = (p: Partial<NotchOpts>, delay = 260) => {
    const next: Partial<NotchOpts> = mergeNotchOpts(wait ?? {}, p);
    setPeek(null); setWait(next);
    if (job.current) clearTimeout(job.current.t);
    const run = () => { job.current = null; void setNotchOpts(shape.id, notch.id, next).finally(() => { if (alive.current && !job.current) setWait(null); }); };
    job.current = { t: setTimeout(run, delay), run };
  };
  const now = useMemo(() => (wait ? notchWith(shape, notch.id, mergeNotchOpts(notch.opts, wait)) ?? notch : notch), [shape, notch, wait]);
  const shown = useMemo(() => (peek ? notchWith(shape, notch.id, mergeNotchOpts(now.opts, peek)) ?? now : now), [shape, notch.id, now, peek]);
  const section = !now.faces.some(f => f.plane === 'side'), word = now.kind === 'beam' ? 'beam' : 'column', order = notchPassOrder(now);
  // Köşe resminin yönü sahnedekiyle aynı: gösterilen yan panel kolonun solundaysa resim aynalanır.
  const sideFace = order.find(f => f.plane === 'side' && f.mode === 'panel'), flip = !!sideFace && toFacing(sideFace.axis === 0 ? { x: sideFace.sign, y: 0 } : { x: 0, y: sideFace.sign }, bodyFrontAxis(shape).facing).x < 0;
  // Köşe: farklı eksende en az iki kertik PANELİ varsa sorulur (arkalık hep panele dayanır). Ön yüz yoksa "ön" kartı yatay paneli gösterir.
  const corner = now.faces.some(a => a.mode === 'panel' && now.faces.some(b => b.mode === 'panel' && a.axis !== b.axis));
  // Uçlar panel panel sorulur; arkalığa çevrilen yüzün ucu yok (kanala girer).
  const withEnds = now.faces.filter(f => notchEndsOf(shape, now, f).length);
  const step: NotchStep = (step0 === 'corner' && !corner) || (step0 === 'ends' && !withEnds.length) ? 'parts' : step0;
  // Parçaların numarası sabittir (seçim değişince sıra oynamaz); ilk açılışta öndeki parça seçili — sahnede en iyi o görünür.
  const list = now.faces, ask = step === 'ends' ? withEnds : list;
  const cur = ask.find(f => f.key === sel0) ?? ask.find(f => f.plane === 'front') ?? ask[0], at = Math.max(0, list.indexOf(cur));
  const first = notchFaceName(now.kind, now.faces.some(f => f.plane === 'side') ? 'side' : 'horiz'), front = notchFaceName(now.kind, now.faces.some(f => f.plane === 'front') ? 'front' : 'horiz');
  const frontPasses = !!now.opts.frontPasses, ends = cur ? notchEndsOf(shape, now, cur) : [], endCur = ends.length ? ends : withEnds.length ? notchEndsOf(shape, now, withEnds[0]) : [];
  const facing = bodyFrontAxis(shape).facing;
  /** ucun ekrandaki yeri: kolonda alt / üst; kirişte dolabın önünden bakınca sol / sağ */
  const endAt = (e: NotchEndInfo): NotchEndAt => (e.axis === 1 ? (e.side === 'lo' ? 'bottom' : 'top')
    : toFacing(e.axis === 0 ? { x: e.side === 'lo' ? -1 : 1, y: 0 } : { x: 0, y: e.side === 'lo' ? -1 : 1 }, facing).x < 0 ? 'left' : 'right');
  const setEnd = (e: NotchEndInfo, v: NotchEnd, delay?: number) => cur && pick({ ends: { [cur.key]: { [e.side]: v } } }, delay);
  const setExt = (e: NotchEndInfo, v: number | undefined, delay?: number) => setEnd(e, { through: true, ext: v === undefined ? undefined : Math.max(0, Math.min(e.max, Math.round(v * 10) / 10)) }, delay);
  const steps: Array<{ k: NotchStep; label: string; art: React.ReactNode }> = [
    { k: 'parts', label: 'Panel / back', art: <NotchPartArt back={cur?.mode === 'back'} on /> },
    ...(corner ? [{ k: 'corner' as const, label: 'Corner', art: <NotchJoinArt section={section} front={frontPasses} on flip={flip} /> }] : []),
    ...(withEnds.length ? [{ k: 'ends' as const, label: section ? 'Sides' : 'Top · bottom', art: <NotchSpanArt section={section} on
      lo={!!endCur.find(e => (section ? endAt(e) === 'left' : e.side === 'lo'))?.through} hi={!!endCur.find(e => (section ? endAt(e) === 'right' : e.side === 'hi'))?.through} /> }] : []),
    { k: 'gap', label: 'Gap', art: <NotchGapArt gap={now.gap} /> },
  ];
  const setGap = (v: number, delay?: number) => pick({ gap: Math.max(0, Math.min(200, Math.round(v * 10) / 10)) }, delay);
  const partName = cur ? (list.length > 1 ? `${at + 1} · ${notchFaceName(now.kind, cur.plane)}` : notchFaceName(now.kind, cur.plane)) : '';
  /** Hangi kertik paneli: sahnedekiyle aynı numaralar. */
  const chips = ask.length > 1 ? <span className="flex items-center gap-1">{ask.map(f => (
    <button key={f.key} type="button" data-notch-pick={f.key} aria-pressed={f === cur} onClick={e => { stop(e); setPeek(null); setSel(f.key); }} title={notchFaceName(now.kind, f.plane)}
      className={`w-[26px] h-[26px] rounded-full text-[12.5px] font-bold transition-colors ${f === cur ? 'bg-[#ea580c] text-white' : 'bg-white text-stone-600 ring-1 ring-[#d8cfc2] hover:ring-[#ef8f50]'}`}>{list.indexOf(f) + 1}</button>
  ))}</span> : undefined;
  const GAP_BTN = 'w-[54px] h-[46px] shrink-0 rounded-[10px] bg-white ring-1 ring-[#ddd6cc] text-stone-700 flex items-center justify-center hover:ring-[#ef8f50] hover:text-[#ea580c] active:bg-[#fff1e6] transition-colors';
  return (
    <div className={CARD_BODY} style={CARD_BODY_STYLE} onClick={stop} data-notch-card={notch.id}>
      {Stage && <Stage shape={shape} notch={shown} planned={!!wait || !!peek} step={step} sel={cur?.key ?? null} onGap={v => setGap(v)}
        onSel={k => { setSel(k); if (step !== 'ends' || !withEnds.some(f => f.key === k)) setStep('parts'); }} onExt={(side, v) => { const e = ends.find(q => q.side === side); if (e) setExt(e, v); }} />}
      <div className="grid gap-1.5 pt-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0,1fr))`, fontFamily: UI_FONT }}>
        {steps.map(s => {
          const on = step === s.k;
          return (
            <button key={s.k} type="button" data-notch-step={s.k} aria-pressed={on} onClick={e => { stop(e); setPeek(null); setStep(s.k); }}
              className={`relative min-w-0 rounded-[9px] px-1 pt-1.5 pb-1 flex flex-col items-center gap-1 transition-[box-shadow,background-color] duration-150 ${on
                ? 'bg-[#fff1e6] ring-[1.5px] ring-[#ea580c]' : 'bg-[#faf8f4] ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] hover:bg-white'}`}>
              <span className="block w-full h-[38px]">{s.art}</span>
              <span className={`max-w-full truncate text-[10.5px] font-semibold ${on ? 'text-[#9a3412]' : 'text-stone-600'}`}>{s.label}</span>
              {on && <span className="absolute left-1/2 -bottom-[7px] -translate-x-1/2 w-0 h-0" style={{ borderLeft: '6px solid transparent', borderRight: '6px solid transparent', borderTop: '6px solid #ea580c' }} />}
            </button>
          );
        })}
      </div>
      <div className="pt-1.5" data-notch-ask={step}>
        {step === 'parts' && cur && (
          <PictureCards<'panel' | 'back'> head={partName} value={cur.mode} right={chips}
            onPick={m => pick({ parts: { [cur.key]: m } })} onPeek={m => setPeek(m && m !== cur.mode ? { parts: { [cur.key]: m } } : null)}
            opts={[
              { key: 'panel', title: 'Panel', art: <NotchPartArt back={false} on={cur.mode === 'panel'} />, tip: `A full panel covers the ${word} here` },
              { key: 'back', title: 'Back', art: <NotchPartArt back on={cur.mode === 'back'} />, tip: `A thin back panel covers the ${word} here instead of a panel` },
            ]} />
        )}
        {step === 'corner' && (
          <PictureCards<'first' | 'front'> head="Which panel is longer?" value={frontPasses ? 'front' : 'first'} onPick={k => pick({ frontPasses: k === 'front' })}
            onPeek={k => setPeek(k && (k === 'front') !== frontPasses ? { frontPasses: k === 'front' } : null)} opts={[
              { key: 'first', title: first, art: <NotchJoinArt section={section} front={false} on={!frontPasses} flip={flip} />, tip: `The ${first.toLowerCase()} panel runs past the corner; the other panel butts against it` },
              { key: 'front', title: front, art: <NotchJoinArt section={section} front on={frontPasses} flip={flip} />, tip: `The ${front.toLowerCase()} panel runs past the corner; the other panel butts against it` },
            ]} />
        )}
        {step === 'ends' && cur && (
          <div className="pt-1">
            <SectionHead label={partName} rule={false} className="pb-1 px-0.5" right={chips} />
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${ends.length}, minmax(0,1fr))` }}>
              {[...ends].sort((a, b) => NOTCH_END_ORDER[endAt(a)] - NOTCH_END_ORDER[endAt(b)]).map(e => (
                <NotchEndBlock key={e.side} e={e} at={endAt(e)} onThrough={v => setEnd(e, { through: v })} onExt={(v, d) => setExt(e, v, d)}
                  onPeek={v => setPeek(v !== null && v !== e.through ? { ends: { [cur.key]: { [e.side]: { through: v } } } } : null)} />
              ))}
            </div>
          </div>
        )}
        {step === 'gap' && (
          <div className="pt-1">
            <SectionHead label={`Gap to the ${word}`} rule={false} className="pb-1 px-0.5" />
            <div className="flex items-center gap-2 rounded-[10px] bg-[#fff7f0] ring-1 ring-[#f3c9a8] p-2" style={{ fontFamily: UI_FONT }}>
              <button type="button" data-notch-gap-minus className={GAP_BTN} title="5 mm less" onClick={e => { stop(e); setGap(now.gap - 5, 650); }}><Minus size={22} strokeWidth={2.6} /></button>
              <div className="flex-1 min-w-0 h-[46px] rounded-[10px] bg-white ring-1 ring-[#ef8f50] flex items-center justify-center gap-1 yago-notch-gap" title={`Free space left between the ${word} and the notch panels — walls are never straight. Click to type.`}>
                <QbNum value={now.gap} onCommit={v => setGap(v)} w={52} min={0} max={200} />{unitTxt('mm')}
              </div>
              <button type="button" data-notch-gap-plus className={GAP_BTN} title="5 mm more" onClick={e => { stop(e); setGap(now.gap + 5, 650); }}><Plus size={22} strokeWidth={2.6} /></button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════ 3. ŞERİTLER + ADIMLAR ═══════════════════════════════════════════════
/* PANEL EDİTÖRÜ PARÇALARI — şeritler, adımlar, yerleştirme, satır ve kapak derzi parçaları. Şeritler store'u okur; taslaklar AssemblyPanel'de. */

type Ax = 'u' | 'v';

/* Extrude araçlarının hepsi sahnededir (Scene › SceneExtrudeTool): panel kenarları, raf / dikme hacmi (Volume), baza seti. Burada yalnız
   aracı açan düğmeler ve adım listeleri var. */

/* ───────────── İŞLEM ADIMLARI ───────────── */

export type StepEdit = { id: string; v: string } | null;
type StepEditProps = { edit: StepEdit; setEdit: (e: StepEdit) => void };
type StepItem = {
  id: string; badge: { label: string; bg: string; color: string }; axis: string; axisColor: string; value: number; unit?: string; tag?: string;
  editable: boolean; save: (v: number) => void; remove: () => void;
  /** Çizim adımı: değer yerine metin · ✎ çizimi düzenlemeye açar (satır içi sayı girişi yok) · uygulanamadıysa neden · düzenleniyor mu. */
  text?: string; onEdit?: () => void; error?: string; live?: boolean; title?: string;
};
const STEP_BADGE: Record<string, StepItem['badge']> = {
  move: { label: 'Move', bg: 'rgba(22,163,74,0.08)', color: '#15803d' },
  rotate: { label: 'Rotate', bg: 'rgba(37,99,235,0.08)', color: '#1d4ed8' },
  extrude: { label: 'Ext', bg: 'rgba(217,119,6,0.09)', color: '#b45309' },
  dims: { label: 'Dim', bg: 'rgba(13,148,136,0.10)', color: '#0f766e' },   // Dimensions edit adımı (düzlem kaydırma)
};
const VOL_BADGE = { label: 'Vol', bg: 'rgba(14,116,144,0.09)', color: '#0e7490' };
const SKETCH_BADGE: Record<'cut' | 'shape', StepItem['badge']> = {
  cut: { label: 'Cut', bg: 'rgba(225,29,72,0.08)', color: '#be123c' },
  shape: { label: 'Shape', bg: 'rgba(124,58,237,0.09)', color: '#6d28d9' },
};
const ANCHOR_TXT = (a: [number, number]) => (a[0] === 0.5 && a[1] === 0.5 ? 'centre'
  : `${a[1] === 1 ? 'top' : a[1] === 0 ? 'bottom' : 'middle'} ${a[0] === 0 ? 'left' : a[0] === 1 ? 'right' : 'centre'}`);
/** Çizim adımları: ✎ yüzünde düzenler, çöp siler. Katıya öteki adımlardan sonra uygulandığından listede sonda. */
function sketchStepItems(target: Shape, liveId: string | null): StepItem[] {
  const errs: Record<string, string> = target.parameters?.sketchErrors || {};
  return sketchFeaturesOf(target).map(f => {
    const ax = 'xyz'[domAxis(f.n)], str = f.stretch[0] || f.stretch[1] ? ` · stretch ${f.stretch[0] ? 'X' : ''}${f.stretch[1] ? 'Y' : ''}` : '';
    return {
      id: f.id, badge: SKETCH_BADGE[f.op], axis: ax.toUpperCase(), axisColor: AXIS_COLORS[ax] || '#57534e', value: f.depth ?? 0,
      text: f.op === 'shape' ? 'Outline' : f.depth == null ? 'Through' : `${fmt1(f.depth)} deep`, editable: true, save: () => { /* satır içi değer yok */ },
      onEdit: () => { void editSketch(target.id, f.id); }, remove: () => { void deleteSketch(target.id, f.id); },
      error: errs[f.id], live: liveId === f.id, tag: f.mode === 'points' ? 'P' : undefined,
      title: f.mode === 'points'
        ? f.dims?.some(d => d?.some(Boolean))
          ? `${f.name} — parametric: dimensioned edges follow the body's parameters${f.fit ? ' and the body follows the outline' : ''}. Pencil: edit the drawing.`
          : `${f.name} — parametric: every point is tied to an edge, a ratio or a formula. Pencil: edit the drawing.`
        : `${f.name} — anchored to the ${ANCHOR_TXT(f.anchor)} of the face${str}. Pencil: edit the drawing.`,
    };
  });
}

/** Adım listesi: sıra · tür · eksen · değer (✎ → ✓ / ✗) · F/D/R · sil. */
function StepList({ label, maxHeight, steps, edit, setEdit }: StepEditProps & { label: string; maxHeight: number; steps: StepItem[] }) {
  const tag = (txt: string) => <span className="shrink-0 text-[10px] font-semibold px-1.5 h-[18px] leading-[18px] rounded-[5px] bg-[#ece8e1] text-stone-600">{txt}</span>;
  const save = (s: StepItem) => { const v = parseFloat(edit?.v ?? ''); if (!isNaN(v)) s.save(v); };
  return (
    <div className="shrink-0 mt-2" style={{ fontFamily: UI_FONT }}>
      <SectionHead label={label} count={steps.length} className="px-1 pb-1.5" />
      <div className="overflow-y-auto" style={{ maxHeight }}>
        <div className="flex flex-col gap-[2px] p-px">
          {steps.map((s, idx) => (
            <div key={s.id} title={s.title} className={`group/step yago-cell flex items-center gap-1.5 pl-1.5 pr-1 h-[30px]${s.live ? ' is-accent' : ''}`}>
              <span className="shrink-0 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#ece8e1] text-[10.5px] font-semibold text-stone-600 tabular-nums leading-none">{idx + 1}</span>
              <span className="shrink-0 text-[10.5px] font-semibold px-1.5 h-[18px] leading-[18px] rounded-[5px]" style={{ background: s.badge.bg, color: s.badge.color }}>{s.badge.label}</span>
              <span className="shrink-0 min-w-[24px] text-center text-[10.5px] font-bold px-1 h-[18px] leading-[18px] rounded-[5px] bg-[#f5f2ec]" style={{ color: s.axisColor }}>{s.axis}</span>
              {edit?.id === s.id ? (
                <>
                  <input type="text" inputMode="numeric" autoFocus value={edit.v}
                    onChange={e => setEdit({ id: s.id, v: e.target.value })}
                    onKeyDown={e => { if (e.key === 'Escape') setEdit(null); else if (e.key === 'Enter') save(s); }}
                    className="yago-field flex-1 min-w-0 !text-center" />
                  <button onClick={() => save(s)} style={iconBtn('#5b5346')}><Check size={11} /></button>
                  <button onClick={() => setEdit(null)} style={iconBtn('#a8a29e')}><X size={11} /></button>
                </>
              ) : (
                <>
                  <span className="flex-1 min-w-0 truncate pl-1 yago-value">{s.live ? 'Editing…' : s.text ?? <>{s.value}{s.unit}</>}</span>
                  {s.error && (
                    <span title={`Could not be applied: ${s.error}`}
                      className="shrink-0 text-[10px] font-bold px-1.5 h-[18px] leading-[18px] rounded-[5px] bg-red-50 text-red-600">!</span>
                  )}
                  {s.tag && tag(s.tag)}
                  {s.editable && (
                    <button onClick={() => (s.onEdit ? s.onEdit() : setEdit({ id: s.id, v: String(s.value) }))} style={iconBtn('#a8a29e')}
                      className="hover:!bg-[#f3efe8] hover:!text-stone-700"><Pencil size={10.5} strokeWidth={1.9} /></button>
                  )}
                  <button onClick={s.remove} style={iconBtn('#a8a29e')}
                    className="hover:!bg-red-50 hover:!text-red-500"><Trash2 size={10.5} strokeWidth={1.9} /></button>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
/** Panel adımları (extrude + taşı / döndür, zaman sırasıyla). Ref adımlarında donmuş value değil, çözülen gerçek miktar gösterilir. */
export function PanelSteps({ panel, ...edit }: StepEditProps & { panel?: Shape }) {
  const liveId = useSketch(s => s.session?.featureId ?? null);
  const ext: ExtrudeStep[] = panel?.parameters?.extrudeSteps || [], tr: TransformStep[] = panel?.parameters?.transformSteps || [];
  // Çizim SONRASI extrude adımları (çizimin açtığı yüzlere): motor sırasıyla — çizim adımlarından sonra listelenir.
  const post: ExtrudeStep[] = panel?.parameters?.postExtrudeSteps || [];
  const sk = panel ? sketchStepItems(panel, liveId) : [];
  if (!panel || (!ext.length && !tr.length && !sk.length && !post.length)) return null;
  const { updateShape } = useAppStore.getState();
  const item = (s: { id: string; timestamp: number; plane?: boolean }, type: string, axis: string, value: number, isRef: boolean, tag: string | undefined) => {
    const isExt = type === 'extrude';
    return {
      ts: s.timestamp, id: s.id, badge: (isExt && s.plane ? STEP_BADGE.dims : STEP_BADGE[type]) || STEP_BADGE.move, axis: axis.toUpperCase(),
      axisColor: AXIS_COLORS[axis] || '#57534e', value, unit: type === 'rotate' ? '°' : '', tag, editable: !((isExt || type === 'rotate') && isRef),
      save: async (v: number) => { await (isExt ? updateExtrudeStep : updateTransformStep)(panel, s.id, v, updateShape); edit.setEdit(null); },
      remove: () => { void (isExt ? deleteExtrudeStep : deleteTransformStep)(panel, s.id, updateShape); },
    };
  };
  const steps = [
    ...ext.map(s => item(s, 'extrude', s.axisLabel, s.resolvedValue != null ? s.resolvedValue : s.value, !!s.refShapeId,
      s.isFixed !== undefined ? (s.refShapeId ? 'R' : s.outer ? 'A' : s.isFixed ? 'F' : 'D') : undefined)),
    ...tr.map(s => item(s, s.type, s.axis, s.type === 'rotate' && typeof s.resolvedValue === 'number' ? s.resolvedValue : s.value,
      !!s.refTargetPanelId, s.refTargetPanelId ? 'R' : undefined)),
  ].sort((a, b) => a.ts - b.ts);
  const postItems = post.map(s => item(s, 'extrude', s.axisLabel, s.resolvedValue != null ? s.resolvedValue : s.value, !!s.refShapeId,
    s.refShapeId ? 'R' : s.isFixed ? 'F' : 'D')).sort((a, b) => a.ts - b.ts);
  return <StepList label="Steps" maxHeight={200} steps={[...steps, ...sk, ...postItems]} {...edit} />;
}
/** Gövde adımları: gövde yüzüne uygulanan çizim kesimleri (liste başında; gövdede panel olmasa da görünür). */
export function BodySketchSteps({ shape, ...edit }: StepEditProps & { shape: Shape }) {
  const liveId = useSketch(s => s.session?.featureId ?? null);
  const steps = sketchStepItems(shape, liveId);
  if (!steps.length) return null;
  return <div className="px-0.5 pb-1.5"><StepList label="Body steps" maxHeight={160} steps={steps} {...edit} /></div>;
}
/** Hacim (cavity) adımları. */
export function VolumeSteps({ group: g, ...edit }: StepEditProps & { group: PanelGroup }) {
  const steps = g.cavitySteps || [];
  if (!steps.length) return null;
  const items: StepItem[] = [...steps].sort((a, b) => a.timestamp - b.timestamp).map(st => {
    const isRef = !!st.refShapeId, ax = st.axisLabel.toLowerCase();
    return {
      id: st.id, badge: VOL_BADGE, axis: st.axisLabel.toUpperCase(), axisColor: AXIS_COLORS[ax] || AXIS_COLORS[ax[0]] || '#57534e',
      value: isRef && st.resolvedValue != null ? st.resolvedValue : st.value, tag: isRef ? 'R' : st.isFixed ? 'F' : 'D', editable: !isRef,
      save: v => { void updateCavityStep(g.id, st.id, v); edit.setEdit(null); }, remove: () => { void deleteCavityStep(g.id, st.id); },
    };
  });
  return <StepList label="Volume steps" maxHeight={160} steps={items} {...edit} />;
}

/* ───────────── YERLEŞTİRME ŞERİTLERİ ───────────── */

const rectTxt = (r: { u0: number; u1: number; v0: number; v1: number }) => `${Math.round(r.u1 - r.u0)}×${Math.round(r.v1 - r.v0)}`;

/* ───────── AD = ROL ───────── */
export type RoleChoice = { current: PanelTypeId; auto: PanelTypeId; options: PanelTypeId[] };
/** AÇILIR LİSTE (rol listesi · tablo hücresi): kenar çubuğunun içine (sabit şeritte) ya da sayfaya eklenir — satır kartlarının taşma kırpmasından
 *  etkilenmez; düğmenin altında (yer yoksa üstünde) açılır. Dışarı tık, Esc ya da kaydırma kapatır. `cap` = liste en çok bu kadar uzar. */
function usePopMenu(W: number, rows: number, alignRight: boolean, gap: number, cap = Infinity) {
  const [at, setAt] = useState<{ host: HTMLElement; left: number; top: number; maxH: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const open = () => {
    const b = btn.current; if (!b) return;
    // Sabit şerit `transform` taşır → içindeki `fixed` öğe şeride göre konumlanır; şeridin dışına eklenirse şerit "dışarı tık" sayıp kapanır.
    const dock = b.closest('[data-yago-dock]') as HTMLElement | null, host = dock ?? document.body, base = dock?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const r = b.getBoundingClientRect(), need = Math.min(rows * 24 + 8, cap), below = window.innerHeight - r.bottom - 8, up = below < need && r.top > below;
    setAt({ host, left: Math.max(4, Math.min(alignRight ? r.right - W : r.left, window.innerWidth - W - 4)) - base.left,
      top: (up ? r.top - gap - Math.min(need, r.top - 8) : r.bottom + gap) - base.top, maxH: Math.max(96, Math.min(cap, up ? r.top - 8 : below)) });
  };
  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => { if (!menu.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setAt(null); } };
    return listen(window, { pointerdown: close, wheel: close, keydown: key }, true);
  }, [at]);
  const panel = (attrs: Record<string, unknown>, children: React.ReactNode) => at && createPortal(
    <div ref={menu} {...attrs} onClick={stop} onPointerDown={stop} className="fixed z-[80] py-1 rounded-[8px] bg-white ring-1 ring-[#ddd6cc] shadow-[0_6px_18px_rgba(40,30,20,0.14)] overflow-y-auto"
      style={{ left: at.left, top: at.top, width: W, maxHeight: at.maxH, fontFamily: UI_FONT }}>{children}</div>, at.host);
  return { at, setAt, btn, open, panel };
}
const menuItemClass = (on: boolean) => `w-full h-[24px] pl-2 pr-2.5 flex items-center gap-1.5 text-left text-[11px] transition-colors duration-100 hover:bg-[#f6f3ee] ${on ? 'font-semibold text-stone-900' : 'font-medium text-stone-600'}`;
const MenuCheck = ({ on }: { on: boolean }) => <Check size={11} strokeWidth={2.4} className={`shrink-0 ${on ? 'text-orange-600' : 'opacity-0'}`} />;
/** ROL LİSTESİ (açılır, usePopMenu): küçük, arayüzün kendi yazısıyla — tarayıcının iri yerel listesi yerine. Geçerli rol işaretli, otomatik
 *  olanın yanında "auto". */
function RoleMenu({ roles, manual, onPick }: { roles: RoleChoice; manual: boolean; onPick: (t: PanelTypeId) => void }) {
  const { at, setAt, btn, open, panel } = usePopMenu(176, roles.options.length, true, 4, 248);
  return (
    <>
      <button ref={btn} type="button" aria-label="Panel role" data-role-menu-btn onClick={e => { stop(e); if (at) setAt(null); else open(); }}
        title={`Role: ${panelTypeLabel(roles.current)}${manual ? ' (set by hand)' : ''} — ${roles.options.length} roles offered here. Picking one sets the role and the name.`}
        className={`shrink-0 w-[16px] -ml-[6px] -mr-[2px] h-[22px] rounded-[5px] flex items-center justify-center hover:bg-[#f3efe8] hover:text-stone-800 transition-colors duration-150
          ${at ? 'bg-[#f3efe8] text-stone-800' : manual ? 'text-orange-600' : 'text-stone-400'}`}>
        <ChevronDown size={12} strokeWidth={2.2} className={`transition-transform duration-150 ${at ? 'rotate-180' : ''}`} />
      </button>
      {panel({ 'data-role-menu': true }, roles.options.map(t => {
        const on = t === roles.current;
        return (
          <button key={t} type="button" data-role={t} onClick={() => { setAt(null); if (!on) onPick(t); }} title={`${panelTypeLabel(t)} · ${panelRuleSummary(t)}`} className={menuItemClass(on)}>
            <MenuCheck on={on} />
            <span className="flex-1 min-w-0 truncate">{panelTypeShort(t)}</span>
            {t === roles.auto && <span className="shrink-0 text-[9.5px] font-medium text-stone-400">auto</span>}
          </button>
        );
      }))}
    </>
  );
}
/** AD ALANI: elle ad yoksa ROLÜN adı yazılı gelir (gerçek değer — soluk ipucu değil); yazılan ad elle ad olur, silinince rolün adına döner.
 *  Yüzeyde alternatif rol varsa sağdaki okla açılır liste gelir: seçilen rol panele verilir, ad da onu izler. */
export function RoleNameField({ name, auto, roles, onName, onRole, title, inputClass = '', inputStyle, autoFocus, onKeyDown, manual, noMenu }: {
  /** elle yazılmış ad (yoksa boş) */ name: string; /** ad yokken yazılan: rolün adı */ auto: string; roles?: RoleChoice | null;
  onName: (v: string) => void; onRole?: (t: PanelTypeId) => void; title: string; inputClass?: string; inputStyle?: React.CSSProperties;
  autoFocus?: boolean; onKeyDown?: (e: React.KeyboardEvent) => void; /** rol elle seçilmiş (otomatikten farklı): ok turuncu */ manual?: boolean;
  /** rol listesi başka yerde açık duruyor (yerleştirme şeridindeki çipler): ok çizilmez */ noMenu?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // Alan odaktayken rol değişirse (3B'de başka yüze tıklandı) ve henüz ad yazılmadıysa yazı yeni rolün adına döner.
  const prevAuto = useRef(auto);
  useEffect(() => { const was = prevAuto.current; prevAuto.current = auto; setDraft(d => (d != null && d === was ? auto : d)); }, [auto]);
  const many = !!roles && roles.options.length > 1 && !!onRole && !noMenu;
  return (
    <div className="relative flex-1 min-w-0 flex items-center" onClick={stop}>
      <input type="text" value={draft ?? (name || auto)} placeholder={auto} spellCheck={false} autoFocus={autoFocus} title={title}
        onFocus={e => { setDraft(name || auto); e.target.select(); }} onBlur={() => setDraft(null)} onKeyDown={onKeyDown}
        onChange={e => { const v = e.target.value; setDraft(v); onName(v.trim() === auto ? '' : v); }}
        className={inputClass} style={{ textOverflow: 'ellipsis', ...inputStyle }} />
      {many && <RoleMenu roles={roles!} manual={!!manual} onPick={t => { setDraft(null); onRole!(t); }} />}
    </div>
  );
}

/* ORTAK YERLEŞTİRME KOMUTU (KENAR ÇUBUĞU STANDARDI → CommandPanel): başlıkta aracın adı ve [Close] [✓ Place]; altında numaralı adımlar
   (durum çubuğuyla aynı yönerge) ve seçili olan; altında seçenek grupları — ad + rol, bağlayıcı, aracın kendi ayarları (`lead` / `extra`).
   Enter / sahnede sağ tık = Place, Esc = Close. `roles` verilirse (panel / raf / dikme) ad alanı ROLÜN adıyla dolu gelir. */
function PlacementDock({ icon, kind, sub, defaultName, showName = true, ready, status, onConfirm, onExit, confirmLabel = 'Place', confirmTitle, lead, extra, roles, shapeId }: {
  icon: IconName; kind: string; sub: string; defaultName: string; showName?: boolean; ready: boolean; status: string;
  /** gövde: yerleştirilecek panelin bağlayıcısı seçilmezse gövdeninkini alır (şeritte "Body · …") */ shapeId?: string;
  onConfirm: () => void; onExit: () => void; confirmLabel?: string; confirmTitle: string;
  /** adın ÜSTÜNDEKİ seçenek grubu (kapak / arkalık montajı, baza yüksekliği) */ lead?: React.ReactNode;
  /** adın / bağlayıcının ALTINDAKİ seçenek grupları (hareketli raf boşlukları + pim delikleri) */ extra?: React.ReactNode;
  /** O yüzeyde sunulan roller + otomatik olanı (Accessories › Panel rules). */ roles?: { options: PanelTypeId[]; auto: PanelTypeId } | null;
}) {
  const { placementName: name, placementPanelType: picked } = useStoreFields('placementName', 'placementPanelType');
  const { setPlacementName, setPlacementPanelType } = useAppStore.getState();
  const current = roles ? (picked && roles.options.includes(picked) ? picked : roles.auto) : null;
  const autoName = current ? panelTypeLabel(current) : defaultName;
  /** Serbest panel: yazılan ad ROLÜN adı olur (yeni rol) — bandı ve bağlayıcısı yerleşince satırında tanımlanır. */
  const free = current === 'free';
  const guide = useModeGuide(), tt = useTouchText();
  return (
    <CommandPanel data={kind} icon={<Icon name={icon} size={20} />} kind={kind} sub={sub} status={{ text: status, ready }}
      primary={{ label: confirmLabel, onClick: onConfirm, enabled: ready, title: ready ? `${confirmTitle} — Enter, or right-click in the 3D view` : 'Pick a place in the 3D view first' }}
      secondary={{ label: 'Close', onClick: onExit, title: 'Close this tool without placing anything (Esc)' }}>
      {/* İLK BAKIŞTA TEK İŞ (Goker, 24 Ara 2026): panelin başında ne yapılacağı resimli tek satırda — "sahnede tıkla" → "hazır, Place". Ad · bağlayıcı ·
          katman çoğu yerleştirmede olduğu gibi kalır → kapalı katlama (bir kez açan ustada açık kalır; adsız serbest panelde kendiliğinden açık). */}
      <div data-place-hint={ready ? 'ready' : 'pick'} className={`mt-2 px-2.5 py-2 rounded-[10px] flex items-center gap-2.5 ring-1 ${ready ? 'bg-[#eaf7ee] ring-[#b7e2c4]' : 'bg-[#fff5ec] ring-[#f6cfae]'}`}>
        <span className={`shrink-0 w-[30px] h-[30px] rounded-full bg-white flex items-center justify-center ring-1 ${ready ? 'ring-[#b7e2c4] text-[#15803d]' : 'ring-[#f6cfae] text-[#ea580c]'}`}>
          {ready ? <Check size={16} strokeWidth={3} /> : <MousePointerClick size={16} strokeWidth={2.2} />}
        </span>
        <span className="min-w-0 flex-1 text-[12.5px] font-semibold leading-snug text-stone-800">
          {ready ? <>{status} — press <span className="text-[#15803d]">{confirmLabel}</span></> : tt(guide?.text || status)}
        </span>
      </div>
      {lead}
      {showName && roles && current && roles.options.length > 1 && (
        <div className="pt-2"><RoleChips options={roles.options} auto={roles.auto} current={current} onPick={t => { setPlacementPanelType(t === roles.auto ? null : t); setPlacementName(''); }} /></div>
      )}
      <div className="pt-2">
      <MoreFold id="place-more" label={showName ? 'Name & options' : 'Options'} summary={showName ? (name.trim() || autoName) : undefined} force={showName && free && !name.trim()}>
      {showName && (
        <div className="flex flex-col gap-1.5">
          <FieldBox label="Name" accent={free && !name.trim()} title={free ? 'Name this free panel — the name becomes a role of its own; its edge bands and connectors are set on its row right after placing'
            : roles ? `Name of the new panel — filled with its role (${autoName}); type to give it your own name` : `Name of the new ${defaultName.toLowerCase()} (empty = ${defaultName})`}>
            <RoleNameField noMenu name={name} auto={autoName} roles={roles && current ? { ...roles, current } : null} autoFocus title="Name"
              onName={setPlacementName} onRole={t => { setPlacementPanelType(t === roles?.auto ? null : t); setPlacementName(''); }}
              onKeyDown={e => { if (e.key === 'Enter' && ready) onConfirm(); if (e.key === 'Escape') onExit(); }}
              inputClass="yago-field yago-field-text" inputStyle={{ ...FIELD_INPUT, flex: 1, width: 'auto', textAlign: 'left', fontFamily: UI_FONT }} />
          </FieldBox>
        </div>
      )}
      {showName && roles && current && <PlacementConnectors type={current} shapeId={shapeId} />}
      <PlacementLayer />
      </MoreFold>
      </div>
      {extra}
    </CommandPanel>
  );
}
/** Panel satırının kartında KATMAN: elle seçilen panele yazılır; Auto = grubunun ya da rolünün katmanı. */
function PanelLayerRow({ vf }: { vf: VirtualFace }) {
  const own = useAppStore(st => st.objectLayers[`vf:${vf.id}`] ?? null), eff = usePanelLayer(vf.id);
  const grp = vf.groupId ?? vf.doorGroupId ?? vf.backGroupId;
  return (
    <div data-panel-layer className="pt-1.5 flex items-center gap-2" onClick={stop}>
      <span className={`shrink-0 pl-0.5 ${CELL_LABEL}`}>Layer</span>
      <LayerPick value={own} effective={eff} autoText={grp ? 'Group' : 'Auto'} onChange={id => useAppStore.getState().setObjectLayer(`vf:${vf.id}`, id)}
        title={`Layer of this panel — ${grp ? 'Group: the layer of its group' : 'Auto: doors and drawers → Door, the rest → Body'} (materials can be assigned per layer)`} />
    </div>
  );
}
/** Panel kartında KAPAK FORMU (Goker, 28 Ara 2026: "bütün panellerde form alabilir seçeneği olsun, door panel tipinde default seçili gelmeli"):
 *  panel form alabilir mi (kapak / çekmece önünde açık gelir) + taşıdığı form. Formu seçmek kataloğun işi (sol yuva › Door forms). */
function PanelFormRow({ panel }: { panel: Shape | undefined }) {
  const on = useAppStore(st => (panel ? takesForm(panel, st) : false)), fid = panelFormId(panel), name = useForms(s => (fid ? s.forms.find(f => f.id === fid)?.name ?? null : null));
  if (!panel) return null;
  return (
    <div data-panel-form className="pt-1.5 flex items-center gap-2" onClick={stop}>
      <span className={`shrink-0 pl-0.5 ${CELL_LABEL}`}>Door form</span>
      <button type="button" role="switch" aria-checked={on} data-panel-form-switch onClick={() => setTakesForm(panel.id, !on)}
        title={on ? 'This panel can take a door form — click to turn it off (a form it carries is not drawn)' : 'This panel does not take a door form — click to let it take one from the Door forms catalog'}
        className={`relative shrink-0 w-[30px] h-[17px] rounded-full transition-colors ${on ? 'bg-orange-600' : 'bg-[#d6d1c8]'}`}>
        <span className={`absolute top-[2px] left-[2px] w-[13px] h-[13px] rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[13px]' : ''}`} />
      </button>
      {on && <button type="button" className="min-w-0 truncate text-[11.5px] font-medium text-stone-600 hover:text-orange-700" title="Open the Door forms catalog" onClick={() => setFrmOpen(true)}>{name ?? 'Plain — pick one in Door forms'}</button>}
      {on && fid && <button type="button" className="shrink-0 text-[11px] text-stone-400 hover:text-red-700" title="Take the form off this panel" onClick={() => putForm([panel.id], null)}>✕</button>}
    </div>
  );
}
/** Kapak kartında KAPAK FORMU: kartın kapaklarının taşıdığı form (hepsi aynıysa adı). Seçmek kataloğun işi; ✕ hepsinden kaldırır. */
function GroupFormRow({ id }: { id: string }) {
  const key = useAppStore(st => {
    const g = st.doorGroups.find(x => x.id === id); if (!g || g.bay) return null;
    return st.shapes.filter(p => p.type === 'panel' && g.memberVfIds.includes(String(p.parameters?.virtualFaceId ?? '')) && takesForm(p, st)).map(p => `${p.id}:${panelFormId(p) ?? ''}`).join('|');
  });
  const forms = useForms(s => s.forms);
  if (!key) return null;
  const rows = key.split('|').map(x => x.split(':')), fids = [...new Set(rows.map(r => r[1]))], name = fids.length > 1 ? 'Mixed' : fids[0] ? forms.find(f => f.id === fids[0])?.name ?? 'Plain' : 'Plain';
  return (
    <div data-group-form className="pb-1.5 flex items-center gap-2" onClick={stop}>
      <span className={`shrink-0 pl-0.5 ${CELL_LABEL}`}>Door form</span>
      <button type="button" className="min-w-0 truncate text-[11.5px] font-medium text-stone-600 hover:text-orange-700" title="Open the Door forms catalog to pick a form for these fronts" onClick={() => setFrmOpen(true)}>{name}</button>
      {fids.some(Boolean) && <button type="button" className="shrink-0 text-[11px] text-stone-400 hover:text-red-700" title="Take the form off these fronts" onClick={() => putForm(rows.map(r => r[0]), null)}>✕</button>}
    </div>
  );
}
/** Grup kartında KATMAN (raf / dikme · kapak · arkalık): bütün üyeler bu katmanda. */
function GroupLayerRow({ id }: { id: string }) {
  const own = useAppStore(st => st.objectLayers[`grp:${id}`] ?? null);
  const eff = useAppStore(st => { const f = st.virtualFaces.find(v => v.groupId === id || v.doorGroupId === id || v.backGroupId === id); return f ? panelLayerMap(st).get(f.id) ?? null : null; });
  return (
    <div data-group-layer className="pb-1.5 flex items-center gap-2" onClick={stop}>
      <span className={`shrink-0 pl-0.5 ${CELL_LABEL}`}>Layer</span>
      <LayerPick value={own} effective={eff} onChange={l => useAppStore.getState().setObjectLayer(`grp:${id}`, l)}
        title="Layer of every panel in this group — Auto: doors and drawers → Door, the rest → Body" />
    </div>
  );
}
/** YERLEŞTİRİRKEN KATMAN: yeni panel / grup bu katmana yerleşir (Auto = rolüne göre: kapak / çekmece → Door, diğerleri → Body). Seçim sonraki
 *  yerleştirmelerde de kalır; malzeme "katmana ata" bu katmanla çalışır. */
function PlacementLayer() {
  const cur = useAppStore(st => st.placementLayerId), layers = useAppStore(st => st.accessoryLayers);
  const ok = cur && layers.some(l => l.id === cur) ? cur : null;
  return (
    <div data-place-layer className="pt-1.5 flex items-center gap-2" onClick={stop}>
      <span className={`shrink-0 pl-0.5 ${CELL_LABEL}`}>Layer</span>
      <LayerPick value={ok} effective={null} autoText="Auto by role" onChange={id => useAppStore.getState().setPlacementLayerId(id)}
        title="Layer of the panels you place — Auto: doors and drawers go to Door, the rest to Body (layers: Accessories › Layers)" />
    </div>
  );
}
/** YERLEŞTİRİRKEN BAĞLAYICI: seçilen rolün bağlayıcılı kenar grupları için seçici (resimli liste). Seçim yerleşen panele / gruba yazılır ve
 *  sonraki yerleştirmelerde de kalır (× ile gövdenin / varsayılanın seçimine dönülür). Rolün bağlayıcılı kenarı yoksa grup yok. */
function PlacementConnectors({ type, shapeId }: { type: PanelTypeId; shapeId?: string }) {
  const { placementConnectorSets: picks } = useStoreFields('placementConnectorSets', 'panelTypeConfig', 'connectorLayouts', 'shapes');
  const groups = typeGroupsOf(type);
  if (!groups.length) return null;
  return (
    <div data-place-connectors className="pt-1.5 flex items-center gap-1" onClick={stop}>
      {groups.map(g => <ConnectorPicker key={g} wide group={g} pick={picks[g]} inherit={bodyInherit(shapeId, g)} scope="the panel you place"
        onChange={id => useAppStore.getState().setPlacementConnectorSet(g, id)} />)}
    </div>
  );
}
/** YERLEŞTİRİRKEN ROL SEÇİMİ: o yüzeyde / araçta sunulan bütün roller (Accessories › Panel rules'taki kopyalar dahil — "Fixed shelf 2") küçük,
 *  yalın çipler olarak durur; rolün kuralı ipucunda. */
function RoleChips({ options, auto, current, onPick }: { options: PanelTypeId[]; auto: PanelTypeId; current: PanelTypeId; onPick: (t: PanelTypeId) => void }) {
  useStoreFields('panelTypeConfig', 'edgeBandConfig');
  return (
    <div data-role-chips className="flex items-center flex-wrap gap-[3px]" onClick={stop}>
      <span className={`shrink-0 pl-0.5 pr-1 ${CELL_LABEL}`} title="The role (panel type) the new panel gets — its edge bands and connectors come from this role (Accessories › Panel rules)">Role</span>
      {options.map(t => {
        const on = t === current;
        return (
          <button key={t} type="button" data-role={t} aria-pressed={on} onClick={() => onPick(t)} title={`${panelTypeLabel(t)}${t === auto ? ' — automatic for this place' : ''} · ${panelRuleSummary(t)}`}
            className={`shrink-0 h-[22px] px-2 rounded-[6px] text-[10.5px] whitespace-nowrap flex items-center gap-1 transition-colors duration-150
              ${on ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold font-semibold' : 'text-stone-600 font-medium ring-1 ring-[#e3ddd4] bg-white hover:text-stone-900 hover:ring-[#c9c1b5]'}`}>
            {panelTypeLabel(t)}{t === auto && <span className={on ? 'text-white/60' : 'text-stone-400'}>· auto</span>}
          </button>
        );
      })}
    </div>
  );
}
/* ───────── PANEL TİPİ (ConnectorService) ───────── */
/** Satırdaki tip kodu (LS · TP · FS …): otomatik = soluk, elle seçilmiş = turuncu. Tipsiz satırda (kapak) boş. */
function PanelTypeTag({ vf }: { vf: VirtualFace }) {
  const c = panelTypeChoice(vf);
  if (!c) return null;
  return (
    <span title={`${panelTypeLabel(c.current)}${c.manual ? ' — set by hand' : ' — automatic (from its position)'}`}
      className={`shrink-0 w-[24px] text-center text-[9px] font-bold tracking-[0.03em] select-none ${c.manual ? 'text-orange-600' : 'text-stone-400'}`}>{panelTypeCode(c.current)}</span>
  );
}
const EDGE_ORDER: PanelEdgeDir[] = ['top', 'bottom', 'front', 'rear', 'left', 'right'];
const SET_DEFAULT = '', SET_NONE = '__none';
/** PANELİN BAĞLAYICI SETİ (grup başına): yalnız o grubun setleri listelenir — Fixed kenarlar için Fixed setler, Movable kenarlar için Movable
 *  setler. "Default" = grubun varsayılan seti (Accessories › Layout'ta yıldızlı); "None" = bu panelde o grubun bağlayıcısı atılmaz. */
/** Panel / grup satırındaki bağlayıcı seçimi (bkz. ConnectorPicker). */
export function ConnectorSetSelect({ group, pick, onChange, scope = 'this panel', inherit }: {
  group: ConnectorGroup; pick: string | null | undefined; onChange: (id: string | null | undefined) => void; scope?: string; inherit?: ConnInherit;
}) {
  return <ConnectorPicker group={group} pick={pick} onChange={onChange} scope={scope} inherit={inherit} />;
}
/* ───────── BAĞLAYICI SEÇİCİ ─────────
   Panelin / raf-dikme grubunun / gövdenin / yerleştirilecek panelin bağlayıcısı tek tip seçiciden seçilir: kutuda bağlayıcının küçük PLAN
   RESMİ (B yüzündeki yuva / delikler, ucundaki mil, karşı paneldeki delik) + adı; tık → aranabilir, markaya göre gruplu RESİMLİ liste.
   Listenin başı "seçim yok" (Body / Default · …: gövdenin seçimi ya da yıldızlı set gelir), sonu "None" (bu kenarlarda bağlayıcı yok).
   Satırdaki YILDIZ = o grubun varsayılan seti: her yeni panelle gelir (menteşe setindeki gibi; Accessories › Connector layout'taki yıldızın aynısı). */
/** Bağlayıcının plan resmi (yukarıdan): solda karşı panel A (koyu çizgi = birleşim), sağa doğru B. B yüzündeki yuva / delikler turuncu dolu,
 *  B ucundaki ve A yüzündeki delikler (görünmez) kesikli. Ölçek sabit (mm): resimler birbiriyle kıyaslanabilir. */
export function ConnGlyph({ conn, w = 44, h = 32 }: { conn: Connector | undefined; w?: number; h?: number }) {
  const c = conn ? connEff(conn) : undefined;
  const sw = (n: number) => Math.max(0.8, n);
  return (
    <svg width={w} height={h} viewBox="-9 -15 56 30" style={{ display: 'block' }} aria-hidden>
      <rect x={-14} y={-17} width={14} height={34} fill="#ebe5db" />
      <rect x={0} y={-17} width={50} height={34} fill="#f7f3ec" />
      <line x1={0} y1={-17} x2={0} y2={17} stroke="#78716c" strokeWidth={0.9} />
      {c?.ops.filter(o => o.surface === 'bFace').map(o => o.shapes.map((sh, i) => {
        const k = `${o.id}-${i}`, flange = !!o.flange, fill = flange ? 'none' : '#f3b98a', stroke = flange ? '#c2410c' : '#c2410c';
        if (sh.t === 'line') return <line key={k} x1={sh.a.y} y1={sh.a.x} x2={sh.b.y} y2={sh.b.x} stroke={flange ? '#fde4d0' : '#f3b98a'} strokeWidth={sw(o.width)} strokeLinecap="round" />;
        if (sh.t === 'circle') return <circle key={k} cx={sh.c.y} cy={sh.c.x} r={sh.r} fill={fill} stroke={stroke} strokeWidth={0.5} strokeDasharray={flange ? '1.2 1' : undefined} />;
        return <polygon key={k} points={sh.v.map(q => `${q.y},${q.x}`).join(' ')} fill={fill} stroke={stroke} strokeWidth={0.5} strokeDasharray={flange ? '1.2 1' : undefined} />;
      }))}
      {c?.holes.map(hh => (hh.surface === 'bFace'
        ? <circle key={hh.id} cx={hh.across} cy={hh.along} r={hh.diameter / 2} fill="#f3b98a" stroke="#c2410c" strokeWidth={0.5} />
        : hh.surface === 'bEdge'
          ? <rect key={hh.id} x={0} y={hh.along - hh.diameter / 2} width={Math.min(hh.depth, 50)} height={hh.diameter} fill="none" stroke="#a8a29e" strokeWidth={0.5} strokeDasharray="1.4 1" />
          : <rect key={hh.id} x={-Math.min(hh.depth, 14)} y={hh.along - hh.diameter / 2} width={Math.min(hh.depth, 14)} height={hh.diameter} fill="none" stroke="#a8a29e" strokeWidth={0.5} strokeDasharray="1.4 1" />))}
    </svg>
  );
}
const PICK_INHERIT = '__inherit', PICK_NONE = '__none';
/** Gövdedeki yeni panelin / grubun seçimi yokken alacağı: gövdenin seçimi, o da yoksa yıldızlı set. */
function bodyInherit(shapeId: string | null | undefined, group: ConnectorGroup): ConnInherit {
  const st = useAppStore.getState(), b = bodySetPick(shapeId, group, st), def = defaultSetOf(group, st.connectorLayouts);
  if (b === undefined) return { set: def, from: 'default' };
  if (b === null) return { set: undefined, from: 'body', none: true };
  return { set: setsOfGroup(group, st.connectorLayouts).find(x => x.id === b) ?? def, from: 'body' };
}
const FROM_LABEL = { group: 'Group', body: 'Body', default: 'Default' } as const;
/** Seçim yokken ne gelir: verilmezse grubun varsayılan seti. */
interface ConnInherit { set: ConnectorLayoutSet | undefined; from: 'group' | 'body' | 'default'; none?: boolean }
export function ConnectorPicker({ group, pick, onChange, scope = 'this panel', inherit, label, wide }: {
  group: ConnectorGroup; pick: string | null | undefined; onChange: (id: string | null | undefined) => void; scope?: string;
  inherit?: ConnInherit; /** kutunun etiketi (yoksa "Connector" / "Movable") */ label?: string; /** satırı boydan boya doldurur */ wide?: boolean;
}) {
  const { connectorLayouts, connectors } = useStoreFields('connectorLayouts', 'connectors');
  const list = setsOfGroup(group, connectorLayouts), def = defaultSetOf(group, connectorLayouts);
  const inh: ConnInherit = inherit ?? { set: def, from: 'default' };
  const chosen = pick === null ? null : pick ? list.find(x => x.id === pick) : undefined;
  const shown = pick === null ? undefined : chosen ?? (inh.none ? undefined : inh.set), manual = pick !== undefined && (pick === null || !!chosen);
  const firstConn = (s: ConnectorLayoutSet | undefined) => (s ? setConnectors(s)[0] : undefined);
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), [act, setAct] = useState(0);
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), listRef = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; width: number; maxH: number; up: boolean } | null>(null);
  const place = () => {
    const r = btn.current?.getBoundingClientRect(); if (!r) return;
    const width = Math.max(r.width, 330), left = Math.min(Math.max(6, r.left), window.innerWidth - width - 6);
    const below = window.innerHeight - r.bottom - 8, above = r.top - 8, up = below < 300 && above > below;
    setAt({ left, top: up ? r.top - 4 : r.bottom + 4, width, maxH: Math.min(520, Math.max(180, up ? above : below)), up });
  };
  useEffect(() => {
    if (!open) return;
    setQ(''); setAct(0); place();
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false); };
    const move = () => place();
    window.addEventListener('pointerdown', down, true); window.addEventListener('resize', move); window.addEventListener('scroll', move, true);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('resize', move); window.removeEventListener('scroll', move, true); };
  }, [open]);
  // Liste çizilince arama kutusuna odak (yazılan harfler komut satırına gitmesin).
  const shownPop = open && !!at;
  useEffect(() => { if (shownPop) input.current?.focus(); }, [shownPop]);
  const name = groupLabel(group);
  // Satırlar: marka başlıklarıyla (katalog sırası; markasız = kullanıcının setleri, en sonda) — aramada ad + marka + bağlayıcı adları.
  const words = searchFold(q).split(/\s+/).filter(Boolean);
  const rows = list.map(s => {
    const cs = setConnectors(s), brand = setBrandOf(s) ?? 'My sets', names = cs.map(c => c.name);
    const sub = [...(names.length === 1 && names[0] === s.name ? [] : [names.join(' + ') || 'no connector']), ...(s.lines[0] ? [lineSummary(s.lines[0])] : [])].join(' · ');
    return { s, conn: cs[0], brand, sub, text: searchFold(`${brand} ${s.name} ${names.join(' ')} ${cs.map(c => c.code ?? '').join(' ')}`) };
  }).filter(r => words.every(w => r.text.includes(w)));
  const brands: string[] = [];
  for (const r of rows) if (!brands.includes(r.brand)) brands.push(r.brand);
  brands.sort((a, b) => Number(a === 'My sets') - Number(b === 'My sets'));
  const flat: Array<{ key: string; value: string | null | undefined }> = [
    ...(words.length ? [] : [{ key: PICK_INHERIT, value: undefined }]),
    ...brands.flatMap(b => rows.filter(r => r.brand === b).map(r => ({ key: r.s.id, value: r.s.id as string | null | undefined }))),
    ...(words.length ? [] : [{ key: PICK_NONE, value: null }]),
  ];
  const cur = pick === null ? PICK_NONE : chosen ? chosen.id : PICK_INHERIT, active = flat[Math.min(act, flat.length - 1)]?.key;
  useEffect(() => { listRef.current?.querySelector('[data-conn-active="1"]')?.scrollIntoView({ block: 'nearest' }); }, [act, q]);
  const choose = (v: string | null | undefined) => { setOpen(false); onChange(v); };
  const inhTxt = inh.none ? 'none' : inh.set?.name ?? `no ${name.toLowerCase()} set yet`;
  const rowCls = (key: string) => `w-full min-w-0 flex items-center gap-2 pl-1 pr-1.5 py-[3px] rounded-[7px] text-left transition-colors duration-100 ${key === active ? 'bg-[#f3efe8]' : 'hover:bg-[#f7f4ef]'}`;
  const tick = (key: string) => <span className="shrink-0 w-[14px] flex justify-center">{key === cur && <Check size={13} strokeWidth={2.6} className="text-[#ea580c]" />}</span>;
  const art = (conn: Connector | undefined, none = false) => (
    <span className="shrink-0 rounded-[5px] overflow-hidden ring-1 ring-[#e9e4dc] bg-[#fbfaf7] flex items-center justify-center" style={{ width: 44, height: 32 }}>
      {none ? <X size={14} strokeWidth={2} className="text-stone-400" /> : <ConnGlyph conn={conn} />}
    </span>
  );
  const popup = open && at && createPortal(
    <div ref={pop} data-conn-picker-pop={group} onClick={stop} onPointerDown={e => e.stopPropagation()}
      className="fixed z-[1000] rounded-[11px] bg-white shadow-[0_10px_34px_rgba(41,37,36,0.20)] ring-1 ring-[#e3ddd4] flex flex-col overflow-hidden"
      style={{ left: at.left, width: at.width, maxHeight: at.maxH, fontFamily: UI_FONT, ...(at.up ? { bottom: window.innerHeight - at.top } : { top: at.top }) }}>
      <div className="shrink-0 p-1.5 border-b border-[#efebe5] flex items-center gap-1.5">
        <Search size={13} strokeWidth={2.2} className="shrink-0 ml-1 text-stone-400" />
        <input ref={input} value={q} onChange={e => { setQ(e.target.value); setAct(0); }} placeholder={`Search ${name.toLowerCase()} connectors — name, brand, code`}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setAct(a => Math.min(flat.length - 1, a + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setAct(a => Math.max(0, a - 1)); }
            else if (e.key === 'Enter') { const f = flat[Math.min(act, flat.length - 1)]; if (f) choose(f.value); }
            else if (e.key === 'Escape') setOpen(false);
          }}
          className="flex-1 min-w-0 h-[26px] bg-transparent outline-none text-[12px] text-stone-800 placeholder:text-stone-400" />
      </div>
      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto p-1 flex flex-col gap-[1px]">
        {!words.length && (
          <button type="button" data-conn-pick={PICK_INHERIT} data-conn-active={active === PICK_INHERIT ? '1' : '0'} className={rowCls(PICK_INHERIT)} onClick={() => choose(undefined)}
            title={inh.from === 'default' ? 'No choice of its own — the starred (default) set comes' : `No choice of its own — follows the ${FROM_LABEL[inh.from].toLowerCase()}`}>
            {tick(PICK_INHERIT)}{art(firstConn(inh.set), inh.none)}
            <span className="min-w-0 flex-1 flex flex-col">
              <span className="truncate text-[12px] font-semibold text-stone-800">{FROM_LABEL[inh.from]} <span className="font-medium text-stone-500">· {inhTxt}</span></span>
              <span className="truncate text-[10.5px] text-stone-400">{inh.from === 'default' ? 'comes by itself — change it with the star' : `what the ${FROM_LABEL[inh.from].toLowerCase()} uses`}</span>
            </span>
          </button>
        )}
        {brands.map(b => (
          <React.Fragment key={b}>
            <div className="sticky top-0 z-[1] bg-white/95 px-2 pt-1.5 pb-0.5 text-[9.5px] font-bold tracking-[0.12em] uppercase text-stone-400">{b}</div>
            {rows.filter(r => r.brand === b).map(r => {
              const isDef = def?.id === r.s.id;
              return (
                <div key={r.s.id} className="relative">
                  <button type="button" data-conn-pick={r.s.id} data-conn-active={active === r.s.id ? '1' : '0'} className={`${rowCls(r.s.id)} pr-9`} onClick={() => choose(r.s.id)}
                    title={`${r.s.name}${r.conn?.note ? ` — ${r.conn.note}` : ''}`}>
                    {tick(r.s.id)}{art(r.conn)}
                    <span className="min-w-0 flex-1 flex flex-col">
                      <span className="truncate text-[12px] font-semibold text-stone-800">{r.s.name}</span>
                      <span className="truncate text-[10.5px] text-stone-400">{r.sub}</span>
                    </span>
                  </button>
                  <button type="button" data-conn-star={isDef ? '1' : '0'} onClick={e => { stop(e); if (!isDef) void setDefaultLayout(r.s.id); }}
                    title={isDef ? `The default ${name.toLowerCase()} set — comes with every new panel that has no choice of its own` : `Make this the default ${name.toLowerCase()} set (comes with every new panel)`}
                    className={`absolute right-1 top-1/2 -translate-y-1/2 w-[26px] h-[26px] rounded-[7px] flex items-center justify-center ${isDef ? 'text-[#ea580c]' : 'text-stone-300 hover:text-stone-600 hover:bg-[#ece7e0]'}`}>
                    <Star size={14} strokeWidth={2} fill={isDef ? '#ea580c' : 'none'} />
                  </button>
                </div>
              );
            })}
          </React.Fragment>
        ))}
        {!rows.length && <div className="yago-hint px-2 py-2">{list.length ? 'Nothing matches — try another word.' : `No ${name.toLowerCase()} set yet — make one under Accessories › Connector layout.`}</div>}
        {!words.length && (
          <button type="button" data-conn-pick={PICK_NONE} data-conn-active={active === PICK_NONE ? '1' : '0'} className={`${rowCls(PICK_NONE)} mt-1 border-t border-[#f1ede7] rounded-t-none`} onClick={() => choose(null)}
            title={`No ${name.toLowerCase()} connectors on ${scope}`}>
            {tick(PICK_NONE)}{art(undefined, true)}
            <span className="min-w-0 flex-1 flex flex-col">
              <span className="truncate text-[12px] font-semibold text-stone-800">None</span>
              <span className="truncate text-[10.5px] text-stone-400">no {name.toLowerCase()} connectors here</span>
            </span>
          </button>
        )}
      </div>
    </div>, document.body);
  void connectors;
  return (
    <>
      <button ref={btn} type="button" data-conn-picker={group} aria-haspopup="listbox" aria-expanded={open} onClick={e => { stop(e); setOpen(o => !o); }}
        title={`${label ?? (group === 'fixed' ? 'Connector' : `${name} connector`)} on ${scope} — ${manual ? (pick === null ? 'none (set by hand)' : `${chosen?.name} (set by hand)`) : `${FROM_LABEL[inh.from].toLowerCase()}: ${inhTxt}`}. Click to choose from the list (search, brands, pictures); the star makes a set the default.`}
        className={`${wide ? 'flex-1' : ''} min-w-0 h-[34px] pl-[3px] pr-1.5 rounded-[8px] flex items-center gap-1.5 bg-white text-left transition-shadow duration-150
          ${open ? 'ring-[1.5px] ring-[#ea580c]' : manual ? 'ring-1 ring-[#f3c7a5] hover:ring-[#ea9a62]' : 'ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0]'}`}>
        <span className="shrink-0 rounded-[5px] overflow-hidden bg-[#fbfaf7]" style={{ width: 38, height: 28 }}>
          {pick === null || (!manual && inh.none) ? <span className="w-full h-full flex items-center justify-center"><X size={13} strokeWidth={2} className="text-stone-400" /></span> : <ConnGlyph conn={firstConn(shown)} w={38} h={28} />}
        </span>
        <span className="min-w-0 flex-1 flex flex-col leading-none gap-[3px]">
          <span className="text-[9px] font-semibold tracking-[0.08em] uppercase text-stone-400 whitespace-nowrap">
            {label ?? (group === 'fixed' ? 'Connector' : name)}{!manual && <span className="normal-case tracking-normal font-medium"> · {FROM_LABEL[inh.from].toLowerCase()}</span>}
          </span>
          <span className={`truncate text-[11.5px] font-semibold ${manual ? 'text-[#9a3412]' : 'text-stone-700'}`}>{pick === null ? 'None' : shown?.name ?? (inh.none ? 'None' : '—')}</span>
        </span>
        {manual && <span role="button" tabIndex={-1} title={`Back to the ${FROM_LABEL[inh.from].toLowerCase()} (${inhTxt})`} onClick={e => { stop(e); onChange(undefined); }}
          className="shrink-0 w-[18px] h-[18px] rounded-[5px] flex items-center justify-center text-stone-400 hover:text-stone-700 hover:bg-[#f1ede6]"><X size={11} strokeWidth={2.2} /></span>}
        <ChevronDown size={13} strokeWidth={2.2} className={`shrink-0 text-stone-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>
      {popup}
    </>
  );
}
/** PANELİN DELİK YÜZÜ: bağlayıcıların yüz delikleri (ör. kam yuvası) panelin hangi geniş yüzüne delinecek. Tipin ayarını (Accessories › Panel rules)
 *  gösterir; öteki yüze tık = bu panel için TERSİNE çevir (turuncu çerçeve + geri al düğmesi). Tipin kenarları karışıksa hiçbiri seçili görünmez. */
export function HoleFaceSelect({ type, plane, pick, onChange, scope = 'this panel' }: {
  type: PanelTypeId; plane: Exclude<PanelPlane, 'any'>; pick: boolean | undefined; onChange: (flip: boolean | undefined) => void; scope?: string;
}) {
  const { panelTypeConfig } = useStoreFields('panelTypeConfig');
  const faces = holeFaceOptions(type, plane), fromType = typeFlipOf(type, panelTypeConfig), eff = pick ?? fromType;
  return (
    <div data-hole-face="panel" className={`yago-cell flex-1 min-w-0 h-[28px] pl-2 pr-1 flex items-center gap-1.5 ${pick !== undefined ? 'is-accent' : ''}`} onClick={stop}
      title={`Which wide face of ${scope} gets the connectors' face holes (e.g. the cam housing). ${pick !== undefined ? 'Reversed by hand for ' + scope + '.' : 'Follows the panel type (Accessories › Panel rules) — click the other face to reverse it for ' + scope + '.'} ${holeFaceHint(type, plane)}`}>
      <span className={`shrink-0 ${CELL_LABEL}`}>Holes on</span>
      <div className="flex-1 min-w-0">
        <Segmented items={faces.map(f => ({ key: f.flip ? 'flip' : 'def', label: f.label }))} active={eff == null ? null : eff ? 'flip' : 'def'} height={20}
          onPick={k => { const flip = k === 'flip'; onChange(flip === fromType ? undefined : flip); }} />
      </div>
      {pick !== undefined && <ClearBtn title="Back to the panel type's setting" label="Reset hole face" onClick={() => onChange(undefined)} />}
    </div>
  );
}
const clampPx = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), v));
/* ───────── KENAR BANDI (ConnectorService › 8) ───────── */
/** Bant işareti (küçük dikdörtgen): bantlı = bant rengi (mavi) · ham = kahverengi · birleşim = kesikli kahverengi çerçeve · karışık = yarı yarıya. */
export function BandSwatch({ state, w = 12, h = 7 }: { state: 'band' | 'raw' | 'joint' | 'mixed'; w?: number; h?: number }) {
  const style: React.CSSProperties = state === 'band' ? { background: BAND_COLORS.band }
    : state === 'joint' ? { background: BAND_COLORS.rawSoft, border: `1px dashed ${BAND_COLORS.rawEdge}` }
    : state === 'mixed' ? { background: `linear-gradient(90deg, ${BAND_COLORS.band} 50%, ${BAND_COLORS.raw} 50%)` }
    : { background: BAND_COLORS.raw, border: `1px solid ${BAND_COLORS.rawEdge}` };
  return <span className="shrink-0 inline-block rounded-[2px]" style={{ width: w, height: h, boxSizing: 'border-box', ...style }} />;
}
const roleBandState = (r: Pick<BandRoleSummary, 'band' | 'joint'>): 'band' | 'raw' | 'joint' | 'mixed' =>
  (r.band === null ? 'mixed' : r.band > 0 ? 'band' : r.joint === 'all' ? 'joint' : 'raw');
const roleBandText = (r: Pick<BandRoleSummary, 'band' | 'joint'>): string =>
  (r.band === null ? 'mixed' : r.band > 0 ? `${fmtBand(r.band)} mm` : r.joint === 'all' ? 'joint' : 'raw');
/** Bant kalınlığı seçimi: "kural" (varsa) · bantsız · hazır kalınlıklar · elle değer. `value` undefined = kuralı izle. */
export function BandPicker({ value, presets, ruleText, noNone, onChange }: {
  value: number | undefined; presets: number[]; /** verilirse başta "kuralı izle" çipi çıkar */ ruleText?: string;
  /** "None" çipi çıkmaz (kalınlık seçimi: bantsız anlamsız) */ noNone?: boolean; onChange: (mm: number | undefined) => void;
}) {
  const custom = value !== undefined && value > 0 && !presets.includes(value);
  const chip = (on: boolean) => `shrink-0 h-[22px] px-1.5 rounded-[6px] text-[10.5px] font-semibold tabular-nums whitespace-nowrap flex items-center gap-1 transition-colors duration-150
    ${on ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold' : 'bg-white text-stone-600 ring-1 ring-[#e3ddd4] hover:ring-[#bfb7ab] hover:text-stone-900'}`;
  return (
    <div className="flex flex-wrap items-center gap-1" onClick={stop}>
      {ruleText !== undefined && (
        <button type="button" data-band-pick="rule" className={chip(value === undefined)} onClick={() => onChange(undefined)}
          title="Follow the rule of the panel type (Accessories › Panel rules) and the joint rule">{ruleText}</button>
      )}
      {!noNone && (
        <button type="button" data-band-pick="0" className={chip(value === 0)} onClick={() => onChange(0)} title="No band on this edge — raw board edge">
          <BandSwatch state="raw" w={9} h={6} />None
        </button>
      )}
      {presets.map(t => (
        <button key={t} type="button" data-band-pick={t} className={chip(value === t)} onClick={() => onChange(t)} title={`${fmtBand(t)} mm edge band`}>{fmtBand(t)}</button>
      ))}
      <div className={`yago-cell shrink-0 h-[22px] pl-1.5 pr-1 flex items-center gap-0.5 ${custom ? 'is-accent' : ''}`} title="Type any band thickness (mm)">
        <QbNum fine value={custom ? value! : 0} w={30} min={0} max={10} onCommit={v => onChange(v > 0 ? v : 0)} />{unitTxt('mm')}
      </div>
    </div>
  );
}
/* ───────── KENAR TABLOSU (rolün kuralları: bant · bağlayıcı · delik yüzü) ─────────
   Tek tablo iki yerde: Accessories › Panel rules (temsili dolaptaki rol) ve Assembly'de ADLANDIRILMIŞ serbest panelin satırı. Satır = kenar
   (rol; çentik kenarı ayrı satır: "Rear · notch"), sütun = ayar. Hücre yalın yazıdır (ayar yoksa "—"); tık → küçük liste. Her seçim anında
   role yazılır (ConnectorService). Çentik satırı ayarlanmadıkça o roldeki ana kenarı izler ("as Rear"). */
/** Bağlayıcı işareti (yazı içinde): sabit = dolu nokta · hareketli = halka. */
export const ConnMark = ({ group, color = CONN_INK, size = 7 }: { group: ConnectorGroup; color?: string; size?: number }) => (
  <span className="shrink-0 inline-block rounded-full" style={{ width: size, height: size, boxSizing: 'border-box', ...(group === 'fixed' ? { background: color } : { border: `1.5px solid ${color}` }) }} />
);
/** Bant işareti (yazı içinde): kısa kalın koyu çizgi. */
export const BandMark = ({ color = '#2b2622', w = 10 }: { color?: string; w?: number }) => <span className="shrink-0 inline-block rounded-full" style={{ width: w, height: 2.5, background: color }} />;
export interface EdgeRuleRow { role: PanelEdgeDir; notch: boolean }
export type CellItem = { key: string; label: string; mark?: React.ReactNode; line?: boolean };
/** TABLO HÜCRESİ: değer yalın yazı; tık → küçük liste (usePopMenu). */
export function CellMenu({ tag, value, items, title, onPick, onOpen, children }: {
  tag: string; /** geçerli seçeneğin anahtarı (listede işaretlenir; karışıksa boş) */ value: string; items: CellItem[]; title: string; onPick: (k: string) => void;
  /** liste açılırken (satırını seçmek için) */ onOpen?: () => void; children: React.ReactNode;
}) {
  const { at, setAt, btn, open, panel } = usePopMenu(158, items.length, false, 3);
  return (
    <>
      <button ref={btn} type="button" data-cell={tag} data-value={value} aria-expanded={!!at} title={title} onClick={e => { stop(e); if (at) setAt(null); else { onOpen?.(); open(); } }}
        className={`group/cell w-full min-w-0 h-[24px] pl-1.5 pr-1 rounded-[6px] flex items-center gap-1.5 text-left text-[11.5px] font-medium text-stone-800 transition-colors duration-150
          ${at ? 'bg-[#f1ede6]' : 'hover:bg-[#f3efe8]'}`}>
        <span className="flex-1 min-w-0 flex items-center gap-1.5 truncate">{children}</span>
        <ChevronDown size={11} strokeWidth={2.2} className={`shrink-0 text-stone-400 transition-all duration-150 ${at ? 'rotate-180 opacity-100' : 'opacity-0 group-hover/cell:opacity-100'}`} />
      </button>
      {panel({ 'data-cell-menu': tag }, items.map(i => {
        const on = i.key === value;
        return (
          <React.Fragment key={i.key}>
            {i.line && <div className="my-1 h-px bg-[#eee9e1]" />}
            <button type="button" data-cell-opt={i.key} onClick={() => { setAt(null); if (!on) onPick(i.key); }} className={menuItemClass(on)}>
              <MenuCheck on={on} />{i.mark}<span className="flex-1 min-w-0 truncate">{i.label}</span>
            </button>
          </React.Fragment>
        );
      }))}
    </>
  );
}
const RULE_GRID = 'grid grid-cols-[minmax(92px,1.05fr)_minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,1.15fr)] items-center gap-x-1';
const DASH = <span className="text-stone-300">—</span>;
/** KENAR TABLOSU. `rows` = rolün kenarları (ana + çentik); `cur` / `onPick` = seçili satır (kenar parçada vurgulanır); `all` = en üstte bütün
 *  ana kenarlara birden yazan satır. */
export function EdgeRuleTable({ type, plane, rows, cur = null, onPick, onHover, all = true }: {
  type: PanelTypeId; plane: Exclude<PanelPlane, 'any'>; rows: EdgeRuleRow[]; cur?: string | null;
  onPick?: (key: string | null) => void; onHover?: (key: string | null) => void; all?: boolean;
}) {
  const { panelTypeConfig: cfg, edgeBandConfig: bandCfg } = useStoreFields('panelTypeConfig', 'edgeBandConfig');
  const faces = holeFaceOptions(type, plane), faceName = (flip: boolean) => faces.find(f => f.flip === flip)?.label ?? '';
  const main = rows.filter(r => !r.notch).map(r => r.role);
  /** Satırın geçerli değerleri; çentikte `own*` = kendi kaydı var mı (yoksa ana kenarı izliyor). */
  const view = (r: EdgeRuleRow) => {
    const rule = (r.notch ? notchRulesOf(type, r.role, cfg) : edgeRulesOf(type, r.role, cfg))[0];
    return {
      band: bandRuleOf(type, r.role, bandCfg, r.notch), group: rule?.group, flip: !!rule?.flipFace,
      ownBand: !r.notch || notchBandOwn(type, r.role, bandCfg) !== undefined, ownConn: !r.notch || !!notchRuleOwn(type, r.role, cfg),
    };
  };
  const bandItems = (v: number | null, same?: string): CellItem[] => {
    const list = v != null && v > 0 && !bandCfg.presets.includes(v) ? [...bandCfg.presets, v].sort((a, b) => a - b) : bandCfg.presets;
    return [...(same ? [{ key: 'same', label: same }] : []), { key: '0', label: 'None', line: !!same }, ...list.map(t => ({ key: String(t), label: `${fmtBand(t)} mm`, mark: <BandMark w={9} /> }))];
  };
  const groupItems = (same?: string): CellItem[] => [...(same ? [{ key: 'same', label: same }] : []), { key: 'none', label: 'None', line: !!same },
    ...CONNECTOR_GROUPS.map(g => ({ key: g.key as string, label: g.label, mark: <ConnMark group={g.key} size={6} /> }))];
  const faceItems: CellItem[] = faces.map(f => ({ key: f.flip ? 'flip' : 'def', label: f.label }));
  const setBand = (roles: PanelEdgeDir | PanelEdgeDir[], mm: number) => {
    void setBandRule(type, roles, mm).then(() => { if (mm > 0 && mm !== useAppStore.getState().edgeBandConfig.brush) void patchEdgeBandConfig({ brush: mm }); });
  };
  const bandTxt = (mm: number) => (mm > 0 ? <><BandMark w={9} /><span className="tabular-nums">{fmtBand(mm)} mm</span></> : DASH);
  const groupTxt = (g: ConnectorGroup | undefined) => (g ? <><ConnMark group={g} size={6} />{groupLabel(g)}</> : DASH);
  const asTxt = (role: PanelEdgeDir) => <span className="text-stone-400">as {EDGE_NAME[role]}</span>;
  // "All edges": ana kenarların ortak değeri (karışıksa boş).
  const views = rows.filter(r => !r.notch).map(view);
  const same = <T,>(f: (v: ReturnType<typeof view>) => T): T | null => (views.length && views.every(v => f(v) === f(views[0])) ? f(views[0]) : null);
  const allBand = same(v => v.band), allGroup = same(v => v.group ?? 'none'), withConn = views.filter(v => !!v.group), allFlip = withConn.length && withConn.every(v => v.flip === withConn[0].flip) ? withConn[0].flip : null;
  const mixed = <span className="text-stone-400">mixed</span>;
  const rowClass = (on: boolean) => `${RULE_GRID} relative h-[28px] pl-2.5 pr-1.5 border-t border-[#f1ece4] transition-colors duration-150 ${on ? 'bg-[#fff8f2]' : 'hover:bg-[#faf8f5]'}`;
  return (
    <div data-edge-table={type} style={{ fontFamily: UI_FONT }} onClick={stop}>
      <div className={`${RULE_GRID} h-[22px] pl-2.5 pr-1.5`}>
        <span className="yago-label">Edge</span><span className="yago-label pl-1.5">Band</span><span className="yago-label pl-1.5">Connectors</span><span className="yago-label pl-1.5">Holes on</span>
      </div>
      {all && main.length > 1 && (
        <div data-edge-row="all" className={rowClass(false)}>
          <span className="text-[11.5px] font-semibold text-stone-500">All edges</span>
          <CellMenu tag="band" value={allBand == null ? '' : String(allBand)} items={bandItems(allBand)} title="Edge band on every edge of this panel" onPick={k => setBand(main, Number(k))}>{allBand == null ? mixed : bandTxt(allBand)}</CellMenu>
          <CellMenu tag="group" value={allGroup ?? ''} items={groupItems()} title="Connectors on every edge of this panel — placed only where the edge butts against another panel"
            onPick={k => void setEdgeGroup(type, main, k === 'none' ? null : (k as ConnectorGroup))}>{allGroup == null ? mixed : groupTxt(allGroup === 'none' ? undefined : (allGroup as ConnectorGroup))}</CellMenu>
          {withConn.length > 0
            ? <CellMenu tag="face" value={allFlip == null ? '' : allFlip ? 'flip' : 'def'} items={faceItems} title={`Which wide face gets the face holes of every edge. ${holeFaceHint(type, plane)}`}
              onPick={k => void setTypeFlip(type, k === 'flip')}>{allFlip == null ? mixed : faceName(allFlip)}</CellMenu>
            : <span />}
        </div>
      )}
      {rows.map(r => {
        const key = edgeKeyOf(r), v = view(r), on = cur === key, lead = EDGE_NAME[r.role], pickRow = () => { if (!on) onPick?.(key); };
        const pickGroup = (k: string) => {
          if (r.notch) void setNotchGroup(type, r.role, k === 'same' ? undefined : k === 'none' ? null : (k as ConnectorGroup));
          else void setEdgeGroup(type, r.role, k === 'none' ? null : (k as ConnectorGroup));
        };
        const pickFace = (k: string) => { if (!v.group) return; if (r.notch) void setNotchGroup(type, r.role, v.group, k === 'flip'); else void setEdgeGroup(type, r.role, v.group, k === 'flip'); };
        return (
          <div key={key} data-edge-row={key} data-band={v.band} data-group={v.group ?? ''} data-flip={v.flip ? '1' : '0'} className={`${rowClass(on)} cursor-pointer`}
            onClick={() => onPick?.(on ? null : key)} onMouseEnter={() => onHover?.(key)} onMouseLeave={() => onHover?.(null)}>
            {on && <span className="absolute left-0 top-[5px] bottom-[5px] w-[2px] rounded-full bg-[#ea580c]" />}
            <span className="min-w-0 truncate text-[11.5px] font-semibold text-stone-800">{lead}{r.notch && <span className="ml-1.5 font-medium text-stone-400">notch</span>}</span>
            <CellMenu tag="band" onOpen={pickRow} value={r.notch && !v.ownBand ? 'same' : String(v.band)} items={bandItems(v.band, r.notch ? `Same as ${lead}` : undefined)}
              title={r.notch ? `Edge band of the notch edge facing ${lead.toLowerCase()} — follows the ${lead.toLowerCase()} edge until you set it` : `Edge band of the ${lead.toLowerCase()} edge — where two panels join the edge still stays raw`}
              onPick={k => { if (r.notch) void setNotchBand(type, r.role, k === 'same' ? undefined : Number(k)); else setBand(r.role, Number(k)); }}>
              {r.notch && !v.ownBand ? asTxt(r.role) : bandTxt(v.band)}</CellMenu>
            <CellMenu tag="group" onOpen={pickRow} value={r.notch && !v.ownConn ? 'same' : v.group ?? 'none'} items={groupItems(r.notch ? `Same as ${lead}` : undefined)}
              title={r.notch ? `Connectors where the notch edge facing ${lead.toLowerCase()} butts against another panel — follows the ${lead.toLowerCase()} edge until you set it` : `Connectors where the ${lead.toLowerCase()} edge butts against the face of another panel`}
              onPick={pickGroup}>{r.notch && !v.ownConn ? asTxt(r.role) : groupTxt(v.group)}</CellMenu>
            {v.group
              ? <CellMenu tag="face" onOpen={pickRow} value={v.flip ? 'flip' : 'def'} items={faceItems} title={`Which wide face gets the face holes of this edge. ${holeFaceHint(type, plane)}`} onPick={pickFace}>
                <span className={r.notch && !v.ownConn ? 'text-stone-400' : ''}>{faceName(v.flip)}</span></CellMenu>
              : <span />}
          </div>
        );
      })}
    </div>
  );
}
/** Serbest panelde AD sorulacak panel (Type listesinden / satırdaki rol listesinden az önce "Free panel" seçildi): ad alanı odağı alır. */
let _freeAsk: string | null = null;
const askFreeName = (vfId: string, type: PanelTypeId | null): void => { if (type === 'free') _freeAsk = vfId; };
/** SERBEST PANELE AD: yazılan adla yeni bir rol oluşur ("Free panel"in kopyası), panele verilir; kenar tablosu hemen altında açılır. */
function FreeRoleName({ vf }: { vf: VirtualFace }) {
  const [name, setName] = useState(() => customPanelName(vf));
  const focus = useRef(_freeAsk === vf.id);
  useEffect(() => { if (_freeAsk === vf.id) _freeAsk = null; }, [vf.id]);
  const create = () => {
    if (!name.trim()) return;
    void namedFreeRole(name).then(id => {
      if (!id) return;
      setVfPanelType(vf.id, id);
      if (customPanelName(vf)) useAppStore.getState().updateVirtualFace(vf.id, { description: '' });
    });
  };
  return (
    <div className="mt-1 flex flex-col gap-1" data-free-name onClick={stop}>
      <div className="flex items-center gap-1">
        <FieldBox label="Name" accent title="Name this free panel — the name becomes a role with its own edge bands and connectors, offered again wherever a free panel can go">
          <input type="text" value={name} autoFocus={focus.current} spellCheck={false} placeholder="Name this free panel" onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') create(); }} className="yago-field yago-field-text" style={{ ...FIELD_INPUT, flex: 1, width: 'auto', textAlign: 'left', fontFamily: UI_FONT }} />
        </FieldBox>
        <button type="button" data-free-create disabled={!name.trim()} onClick={create} title="Create the role and set its edge bands and connectors right here"
          className="shrink-0 h-[28px] px-3 rounded-[7px] bg-[#6b6258] hover:bg-[#5c544b] disabled:bg-[#e8e3dc] disabled:text-[#a39b91] text-white text-[11px] font-semibold transition-colors">Set edges</button>
      </div>
      <span className="yago-hint px-1">A free panel has no rules of its own. Give it a name to set its edge bands and connectors right here.</span>
    </div>
  );
}
/** ADLANDIRILMIŞ SERBEST ROL (panel satırında): ad + sil + kenar tablosu — kural ROLE yazılır, o rolü taşıyan bütün paneller izler. */
function FreeRoleRules({ type, panel }: { type: PanelTypeId; panel: Shape | undefined }) {
  useStoreFields('panelTypeConfig', 'virtualFaces', 'panelGroups');
  const bandKey = useAppStore(s => panelBandKey(panel?.id, s));
  const label = panelTypeLabel(type), uses = panelTypeUseCount(type);
  const [draft, setDraft] = useDraft(label);
  const [ask, setAsk] = useState(false);
  const o = panelOrientation(panel);
  // Kenarlar: panelin gerçek kenar yüzlerinden (çentikler dahil); bant hesabı yoksa kutunun dört kenarından.
  const rows = useMemo<EdgeRuleRow[]>(() => {
    const seen = new Set<string>(), out: EdgeRuleRow[] = [];
    const add = (r: EdgeRuleRow) => { const k = edgeKeyOf(r); if (!seen.has(k)) { seen.add(k); out.push(r); } };
    for (const e of panelBanding(panel?.id)?.edges ?? []) if (!e.curved) add({ role: e.role, notch: e.notch });
    for (const e of o?.edges ?? []) add({ role: e.role, notch: false });
    return out.sort((a, b) => Number(a.notch) - Number(b.notch) || EDGE_ORDER.indexOf(a.role) - EDGE_ORDER.indexOf(b.role));
  }, [bandKey, o?.plane, panel?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => { if (draft != null && draft.trim() && draft.trim() !== label) void renamePanelType(type, draft); setDraft(null); };
  return (
    <div className="mt-1 rounded-[9px] bg-white ring-1 ring-[#e3ddd4] overflow-hidden" data-free-rules={type} onClick={stop}>
      <div className="flex items-center gap-1 pl-1 pr-1 pt-1">
        <FieldBox label="Role" title="Name of this role — every panel that carries it follows these edge bands and connectors">
          <input type="text" data-commit value={draft ?? label} spellCheck={false} onChange={e => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); } }}
            className="yago-field yago-field-text" style={{ ...FIELD_INPUT, flex: 1, width: 'auto', textAlign: 'left', fontFamily: UI_FONT }} />
        </FieldBox>
        <span className="shrink-0 px-1 text-[10.5px] text-stone-400 tabular-nums" title="Panels that carry this role">{uses} panel{uses === 1 ? '' : 's'}</span>
        <button type="button" data-free-delete title={`Delete the role “${label}” — its panels go back to a plain free panel`} onClick={() => setAsk(a => !a)}
          className={`shrink-0 w-[24px] h-[24px] flex items-center justify-center rounded-[6px] transition-colors ${ask ? 'text-red-600 bg-red-50' : 'text-stone-400 hover:text-red-600 hover:bg-red-50'}`}><Trash2 size={12} strokeWidth={1.9} /></button>
      </div>
      {ask && (
        <div className="mx-1 mt-1 rounded-[7px] bg-[#faf8f5] ring-1 ring-[#e3ddd4] px-2 py-1 flex items-center gap-2">
          <span className="flex-1 min-w-0 text-[11px] text-stone-600">Delete <b className="font-semibold text-stone-800">{label}</b>? {uses > 1 ? `${uses} panels carry it.` : ''}</span>
          <button type="button" onClick={() => { setAsk(false); void deletePanelType(type); }} className="shrink-0 h-[22px] px-2 rounded-[6px] bg-red-600 hover:bg-red-700 text-white text-[10.5px] font-semibold">Delete</button>
          <button type="button" onClick={() => setAsk(false)} className="shrink-0 h-[22px] px-2 rounded-[6px] text-[10.5px] font-medium text-stone-600 ring-1 ring-[#e3ddd4] bg-white hover:bg-[#f6f3ee]">Keep</button>
        </div>
      )}
      {o && rows.length > 0
        ? <div className="pt-1 pb-0.5"><EdgeRuleTable type={type} plane={o.plane} rows={rows} /></div>
        : <div className="yago-hint px-2 py-1.5">Edges of a curved panel are set on the preview below.</div>}
      <div className="yago-hint px-2.5 pb-1.5 pt-0.5">Saved to the role — a single edge of this panel alone can still be changed on the preview below.</div>
    </div>
  );
}
/** PANEL ÖNİZLEMESİ + KENAR BANDI + BAĞLAYICI (önizlemenin üstünde):
 *  · her kalınlık yüzünün TAM ÜSTÜNDE ince BANT ÇİZGİSİ (panelden boşluksuz; bakılan geniş yüzün kenarında): bantlı = bant rengi (mavi) ·
 *    ham = kahverengi · birleşim (başka panele dayanan) = kesikli kahverengi.
 *  · BAĞLAYICI = kenardan içeri kısa ince çizgi (bu panelin kenarındaki; çelik mavisi) · yüzüne dayanan başka panelin bağlayıcısı küçük soluk
 *    halka. Kenardaki işarete TIK → o kenarın bağlayıcı menüsü (set · yok · delik yüzü); üzerine gelince kenarın bütün işaretleri yanar.
 *  · her kenar ROLÜNÜN ortasında bir etiket (rol · bant · bağlayıcı adedi); etikete tık → o KENARIN kartı: bant (kural / yok / kalınlık) +
 *    bağlayıcı delik yüzü ve seti. Elle seçim turuncu görünür.
 *  · sol altta "All edges · holes on": panelin BÜTÜN bağlayıcılarının delik yüzü. Sağ üstte gösterge + kesim ölçüsü.
 *  Seçimler anında gerçek panele işlenir. */
function PanelEdgePreview({ vf, panel, arrowRotated }: { vf: VirtualFace; panel: Shape; arrowRotated: boolean }) {
  useStoreFields('panelTypeConfig', 'connectors', 'connectorLayouts', 'panelGroups', 'edgeBandConfig');
  const bandKey = useAppStore(s => panelBandKey(panel.id, s));
  const [openEdge, setOpenEdge] = useState<PanelEdgeDir | null>(null);
  /** Açık kart yalnız bağlayıcıyı mı gösteriyor (bağlayıcı işaretine tıklandı) · üzerine gelinen bağlayıcının kenarı. */
  const [connOnly, setConnOnly] = useState(false);
  const [hotRole, setHotRole] = useState<PanelEdgeDir | null>(null);
  const st = useAppStore.getState(), type = panelTypeChoice(vf)?.current ?? null, o = panelOrientation(panel), fr = panelFrameOf(panel);
  const banding = panelBanding(panel.id, st), roles = bandRoles(banding), cfg = st.edgeBandConfig;
  const toFrame = (p: [number, number, number]): [number, number, number] => { const q = new Vector3(p[0], p[1], p[2]).applyQuaternion(fr!.inv); return [q.x, q.y, q.z]; };
  // Bağlayıcılı kenarlar (tipin kuralından).
  const conns = type && o && fr ? o.edges.flatMap(e => {
    // Ana kenarın kuralı; yoksa o roldeki çentiğin kendi kuralı (yalnız çentikte bağlayıcı olan kenar da değiştirilebilsin).
    const rule = edgeRulesOf(type, e.role)[0] ?? notchRulesOf(type, e.role)[0]; if (!rule?.group) return [];
    return [{
      role: e.role, group: rule.group, own: vf.connectorEdges?.[e.role] ?? {},
      flip: panelEdgeFlip(vf, e.role, !!rule.flipFace, st), panelFlip: panelFlipPick(vf, st) ?? !!rule.flipFace,
      set: panelEdgeSetOf(vf, e.role, rule.group, st), panelSet: panelSetOf(vf, rule.group, st),
    }];
  }) : [];
  if (!fr || (!roles.length && !conns.length)) return <PanelPreview2D shape={panel} arrowRotated={arrowRotated} />;
  const faces = type && o ? holeFaceOptions(type, o.plane) : null, faceName = (flip: boolean) => faces?.find(f => f.flip === flip)?.label ?? '';
  const faceItems = (faces ?? []).map(f => ({ key: f.flip ? 'flip' : 'def', label: f.label }));
  const allFlip = conns.length && conns.every(e => e.flip === conns[0].flip) ? conns[0].flip : null;
  const manualFlip = vf.connectorFlip !== undefined || conns.some(e => e.own.flip !== undefined);
  const joints = bodyJoints(vf.shapeId, st), mine = joints.filter(j => j.bId === panel.id), onFace = joints.filter(j => j.aId === panel.id);
  const placed = (role: PanelEdgeDir) => mine.filter(j => j.key.split('|')[1] === role).reduce((n, j) => n + j.positions.length, 0);
  // Etiketler: bantlı / bağlayıcılı her rol; çapası o role bakan yüzlerin ortak dış yönü (panelin kendi çerçevesinde).
  const chipRoles = [...new Set([...roles.map(r => r.role), ...conns.map(c => c.role)])];
  const anchors: Record<string, [number, number, number]> = {};
  for (const role of chipRoles) {
    const r = roles.find(x => x.role === role), d = new Vector3();
    if (r) for (const e of r.edges) d.add(new Vector3(e.out[0], e.out[1], e.out[2]));
    else { const oe = o?.edges.find(e => e.role === role); if (oe) d.set(oe.dir[0], oe.dir[1], oe.dir[2]); }
    if (d.lengthSq() < 1e-6) continue;
    d.normalize().applyQuaternion(fr.inv);
    anchors[role] = [Math.abs(d.x) > 0.999 ? Math.sign(d.x) : d.x, Math.abs(d.y) > 0.999 ? Math.sign(d.y) : d.y, Math.abs(d.z) > 0.999 ? Math.sign(d.z) : d.z];
  }
  // İşaretler: kenar şeridinin uçları + dış yönü, bağlayıcı noktaları.
  const marks: Record<string, [number, number, number]> = {};
  const strips = (banding?.edges ?? []).filter(e => !e.curved && e.length > 0.5);
  // Çizgi kenarın orta çizgisinde değil, BAKILAN geniş yüzün kenarındadır (panelin görünen çevresiyle üst üste): kalınlığın iki ucu da işaretlenir,
  // hangisinin bakılan yüz olduğu önizlemenin bakış yönünden seçilir.
  const thinF = banding?.thin ? toFrame([banding.thin.x, banding.thin.y, banding.thin.z]) : null;
  for (const e of strips) {
    const h = banding?.thin ? e.width / 2 : 0, T = banding?.thin ?? { x: 0, y: 0, z: 0 };
    for (const [tag, k] of [['+', h], ['-', -h]] as const) {
      marks[`${e.key}|a${tag}`] = toFrame([e.a[0] + T.x * k, e.a[1] + T.y * k, e.a[2] + T.z * k]);
      marks[`${e.key}|b${tag}`] = toFrame([e.b[0] + T.x * k, e.b[1] + T.y * k, e.b[2] + T.z * k]);
    }
    marks[`${e.key}|o`] = toFrame([(e.a[0] + e.b[0]) / 2 + e.out[0] * 40, (e.a[1] + e.b[1]) / 2 + e.out[1] * 40, (e.a[2] + e.b[2]) / 2 + e.out[2] * 40]);
    marks[`${e.key}|m`] = toFrame(vmid(e.a, e.b));
  }
  // Bağlayıcı işaretleri: bu panelin kenarındakiler (kenar noktası + panelin içine doğru ikinci nokta → çizginin ekran yönü) ve yüzündekiler.
  const ticks: Array<{ key: string; role: PanelEdgeDir }> = [], rings: string[] = [];
  mine.forEach((j, ji) => j.positions.forEach((s, k) => {
    const key = `c${ji}|${k}`, p: [number, number, number] = [j.o[0] + j.along[0] * s, j.o[1] + j.along[1] * s, j.o[2] + j.along[2] * s];
    marks[key] = toFrame(p); marks[`${key}|i`] = toFrame([p[0] + j.nIn[0] * 24, p[1] + j.nIn[1] * 24, p[2] + j.nIn[2] * 24]);
    ticks.push({ key, role: j.key.split('|')[1] as PanelEdgeDir });
  }));
  onFace.forEach((j, ji) => j.positions.forEach((s, k) => {
    const key = `f${ji}|${k}`;
    marks[key] = toFrame([j.o[0] + j.along[0] * s, j.o[1] + j.along[1] * s, j.o[2] + j.along[2] * s]);
    rings.push(key);
  }));
  const openConn = (role: PanelEdgeDir) => { setConnOnly(true); setOpenEdge(role); };
  // Bakılan yüzün adı: bir birleşimin işlenen yüzü (`t`) ile o kenarın yüz seçiminden okunur (bağlayıcı atılmamışsa yazılmaz).
  const joint = mine[0], jointEdge = joint ? conns.find(e => e.role === joint.key.split('|')[1]) : undefined;
  const seen = (view: [number, number, number]): string | null => {
    if (!joint || !jointEdge) return null;
    const v = new Vector3(view[0], view[1], view[2]).applyQuaternion(fr.inv.clone().invert());
    return faceName(v.x * joint.t[0] + v.y * joint.t[1] + v.z * joint.t[2] > 0 ? jointEdge.flip : !jointEdge.flip);
  };
  const cur = openEdge && chipRoles.includes(openEdge) ? openEdge : null;
  const curBand = roles.find(r => r.role === cur), curConn = conns.find(c => c.role === cur);
  const hasOwnBand = !!vf.edgeBands && Object.keys(vf.edgeBands).length > 0;
  const dimsTxt = (d: [number, number]) => (arrowRotated ? `${fmt1(d[1])} × ${fmt1(d[0])}` : `${fmt1(d[0])} × ${fmt1(d[1])}`);
  const cutDiffers = !!banding?.cut && !!banding.size && (banding.cut[0] !== banding.size[0] || banding.cut[1] !== banding.size[1]);
  return (
    <PanelPreview2D shape={panel} arrowRotated={arrowRotated} anchors={anchors} marks={marks} paintKey={bandKey} overlay={(pts, size, view, dims) => {
      const chipText = (role: PanelEdgeDir) => { const r = roles.find(x => x.role === role); return r ? roleBandText(r) : ''; };
      // Bakılan geniş yüz kalınlık yönünün hangi ucunda: çizgi uçları o uçtan okunur.
      const side = thinF && view[0] * thinF[0] + view[1] * thinF[1] + view[2] * thinF[2] < 0 ? '-' : '+';
      const ends = (key: string) => ({ a: pts[`${key}|a${side}`], b: pts[`${key}|b${side}`], q: pts[`${key}|o`], m: pts[`${key}|m`] });
      // Etiket yeri: o rolün en uzun şeridi boyunca, şeridin DIŞINDA; ölçü kutucuklarına ve önceki etiketlere çarpmayan ilk aday (orta, sonra uçlara doğru).
      const taken = dims.map(d => ({ ...d })), spots: Partial<Record<PanelEdgeDir, { x: number; y: number }>> = {};
      for (const role of chipRoles) {
        const hw = ((EDGE_NAME[role].length + chipText(role).length) * 5.7 + (conns.some(c => c.role === role) ? 62 : 40)) / 2, hh = 10;
        const fit = (x: number, y: number) => ({ x: clampPx(x, hw + 6, size.w - hw - 6), y: clampPx(y, 46, size.h - 48) });
        const e = roles.find(x => x.role === role)?.edges.filter(x => !x.curved).sort((x, y) => y.length - x.length)[0];
        const { a, b, q, m } = e ? ends(e.key) : { a: undefined, b: undefined, q: undefined, m: undefined };
        let cands: Array<{ x: number; y: number }> = [];
        if (a && b && q && m) {
          const ol = Math.hypot(q.x - m.x, q.y - m.y) || 1, ox = (q.x - m.x) / ol, oy = (q.y - m.y) / ol;
          const off = Math.abs(ox) * hw + Math.abs(oy) * hh + 14;
          // Kısa kenarda boy boyunca kaçacak yer yoktur: ikinci halka (daha dışarıda) denenir.
          cands = [0, 26].flatMap(more => [0.5, 0.3, 0.7, 0.16, 0.84].map(t => fit(a.x + (b.x - a.x) * t + ox * (off + more), a.y + (b.y - a.y) * t + oy * (off + more))));
        } else { const p = pts[role]; if (p) cands = [fit(p.x + p.ox * 34, p.y + p.oy * 24)]; }
        if (!cands.length) continue;
        const free = cands.find(c => !taken.some(t => Math.abs(t.x - c.x) < t.hw + hw + 3 && Math.abs(t.y - c.y) < t.hh + hh + 3)) ?? cands[0];
        spots[role] = free; taken.push({ x: free.x, y: free.y, hw, hh });
      }
      const at = (role: PanelEdgeDir) => spots[role] ?? null;
      const cp = cur ? at(cur) : null, POP_W = 332, looking = seen(view);
      return (
        <>
          {/* Bant şeritleri + bağlayıcı noktaları */}
          <svg className="absolute inset-0 w-full h-full" viewBox={`0 0 ${size.w} ${size.h}`} style={{ pointerEvents: 'none', overflow: 'visible' }}>
            {strips.map(e => {
              const { a, b } = ends(e.key); if (!a || !b) return null;
              if (Math.hypot(b.x - a.x, b.y - a.y) < 3) return null;
              const on = e.band > 0, sel = e.role === cur, L = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
              return (
                <g key={e.key} data-band-strip={e.key} data-band={e.band} data-band-source={e.source}>
                  {sel && <line {...L} stroke={on ? BAND_COLORS.band : BAND_COLORS.raw} strokeOpacity={0.22} strokeWidth={9} strokeLinecap="round" />}
                  <line {...L} stroke={on ? BAND_COLORS.band : BAND_COLORS.raw} strokeWidth={on ? 3 : 2} strokeLinecap={e.joint && !on ? 'butt' : 'round'}
                    strokeDasharray={e.joint && !on ? '2.5 2.5' : undefined} />
                </g>
              );
            })}
            {rings.map(key => { const p = pts[key]; return p ? <circle key={key} cx={p.x} cy={p.y} r={2} fill="none" stroke={CONN_INK} strokeOpacity={0.5} strokeWidth={1.1} /> : null; })}
            {ticks.map(t => {
              const p = pts[t.key], q = pts[`${t.key}|i`]; if (!p || !q) return null;
              const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy); if (l < 0.5) return null;
              const hot = t.role === hotRole || (connOnly && t.role === cur), ux = dx / l, uy = dy / l, canPick = conns.some(c => c.role === t.role);
              return (
                <g key={t.key} data-conn-mark={t.role}>
                  {/* Açık renkli alt çizgi: işaret koyu (ham) kenarın üstünde de okunur */}
                  <line x1={p.x} y1={p.y} x2={p.x + ux * 10} y2={p.y + uy * 10} stroke="#fbfaf7" strokeOpacity={0.9} strokeWidth={4} strokeLinecap="round" />
                  <line x1={p.x} y1={p.y} x2={p.x + ux * 10} y2={p.y + uy * 10} stroke={hot ? '#ea580c' : CONN_INK} strokeWidth={hot ? 2.3 : 1.7} strokeLinecap="round" />
                  {canPick && (
                    <circle cx={p.x + ux * 5} cy={p.y + uy * 5} r={9} fill="transparent" style={{ pointerEvents: 'auto', cursor: 'pointer' }} onPointerDown={stop}
                      onMouseEnter={() => setHotRole(t.role)} onMouseLeave={() => setHotRole(h => (h === t.role ? null : h))}
                      onClick={ev => { stop(ev); if (connOnly && cur === t.role) setOpenEdge(null); else openConn(t.role); }}>
                      <title>{`Connector on the ${EDGE_NAME[t.role].toLowerCase()} edge — click to change the connectors of this edge`}</title>
                    </circle>
                  )}
                </g>
              );
            })}
          </svg>
          {looking && <span data-view-face className="absolute left-2.5 top-2 text-[9px] font-semibold uppercase tracking-[0.08em] text-stone-400"
            title="The wide face of the panel this preview shows — face holes drilled into the other face are not visible here">Viewing · {looking}</span>}
          {/* Sağ üst: gösterge + kesim ölçüsü */}
          <div className="absolute right-2 top-1.5 flex flex-col items-end gap-[3px]" style={{ fontFamily: UI_FONT }}>
            <div className="flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.07em] text-stone-500"
              title="Edge banding — a banded edge is drawn in blue right on the edge, an edge without a band in raw-board brown, an edge that butts against another panel (no band) dashed. In the 3D view banded edges take the surface colour">
              <span className="flex items-center gap-1"><BandSwatch state="band" />Band</span>
              <span className="flex items-center gap-1"><BandSwatch state="raw" />Raw</span>
              <span className="flex items-center gap-1"><BandSwatch state="joint" />Joint</span>
              {ticks.length + rings.length > 0 && <span className="flex items-center gap-1" title="A connector — click one to change the connectors of that edge"><span className="inline-block w-[1.6px] h-[8px] rounded-full" style={{ background: CONN_INK }} />Connector</span>}
            </div>
            {banding?.cut && (
              <span data-band-cut className={`text-[9.5px] font-semibold tabular-nums ${cutDiffers ? 'text-stone-700' : 'text-stone-400'}`}
                title={cutDiffers ? `Cut size = finished size ${dimsTxt(banding.size!)} minus the band thickness on the outer edges (Accessories › Panel rules › Edge band options)` : 'Cut size equals the finished size (no band is deducted)'}>
                CUT {dimsTxt(banding.cut)}</span>
            )}
          </div>
          {chipRoles.map(role => {
            const p = at(role); if (!p) return null;
            const r = roles.find(x => x.role === role), c = conns.find(x => x.role === role);
            const on = role === cur, own = (r?.own !== undefined) || c?.own.flip !== undefined || c?.own.set !== undefined, n = c ? placed(role) : 0;
            return (
              <button key={role} type="button" data-edge-chip={role} onPointerDown={stop} onClick={ev => { stop(ev); setConnOnly(false); setOpenEdge(x => (x === role && !connOnly ? null : role)); }}
                title={`${EDGE_NAME[role]} edge — ${r ? (r.band === null ? 'partly banded' : r.band > 0 ? `${fmtBand(r.band)} mm band` : r.joint === 'all' ? `joined to ${r.jointWith.join(' + ') || 'another panel'}: no band` : 'no band (raw edge)') : 'no edge face'}${c ? ` · ${c.set ? `${n} connector${n === 1 ? '' : 's'}, holes on the ${faceName(c.flip).toLowerCase()}` : 'no connectors'}` : ''}${own ? ' · set by hand' : ''}. Click to change this edge.`}
                className={`absolute h-[20px] pl-1.5 pr-2 rounded-full text-[9.5px] font-bold whitespace-nowrap flex items-center gap-1 transition-colors duration-150 shadow-[0_1px_3px_rgba(40,30,20,0.14)]
                  ${on ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold' : own ? 'bg-[#fff4ec] text-[#c2410c] ring-1 ring-[#f3c7a5] hover:bg-white' : 'bg-white text-stone-700 ring-1 ring-[#cfc7bc] hover:ring-[#a89f92]'}`}
                style={{ left: p.x, top: p.y, transform: 'translate(-50%, -50%)', pointerEvents: 'auto', fontFamily: UI_FONT }}>
                {r && <BandSwatch state={roleBandState(r)} />}
                <span className="tracking-[0.07em]">{EDGE_NAME[role].toUpperCase()}</span>
                {r && <span className={`font-semibold tabular-nums ${on ? 'text-stone-300' : own ? '' : 'text-stone-500'}`}>{roleBandText(r)}</span>}
                {c && <span className={`flex items-center gap-[3px] font-semibold tabular-nums ${on ? 'text-stone-300' : own ? '' : 'text-stone-500'}`}>
                  <span className="inline-block w-[1.6px] h-[8px] rounded-full" style={{ background: on ? '#d6d3d1' : c.set ? CONN_INK : '#c9c2b7' }} />{c.set ? n : '–'}</span>}
              </button>
            );
          })}
          {conns.length > 0 && type && o && (
            <div data-all-face className={`absolute left-2 bottom-2 yago-cell h-[28px] pl-2 pr-1 flex items-center gap-1.5 ${manualFlip ? 'is-accent' : ''}`} style={{ pointerEvents: 'auto', background: '#fff' }}
              onPointerDown={stop} onClick={stop}
              title={`Which wide face of this panel gets the connectors' face holes (e.g. the cam housing) — on ALL its edges. Click the other face to turn them all over. ${holeFaceHint(type, o.plane)}`}>
              <span className={`shrink-0 ${CELL_LABEL}`}>All edges · holes on</span>
              <div className="w-[176px]">
                <Segmented items={faceItems} active={allFlip == null ? null : allFlip ? 'flip' : 'def'} height={20}
                  onPick={k => { const flip = k === 'flip'; setVfConnectorFlip(vf.id, flip === typeFlipOf(type) ? undefined : flip); }} />
              </div>
              {manualFlip && <ClearBtn title="Back to the panel type's setting on every edge" label="Reset hole faces" onClick={() => setVfConnectorFlip(vf.id, undefined)} />}
            </div>
          )}
          {hasOwnBand && (
            <button type="button" data-band-reset onPointerDown={stop} onClick={ev => { stop(ev); clearVfEdgeBands(vf.id); }}
              title="Remove this panel's own edge-band choices — every edge follows the panel type's rule and the joint rule again"
              className="absolute right-2 bottom-2 h-[24px] px-2 rounded-[7px] bg-[#fff4ec] text-[#c2410c] ring-1 ring-[#f3c7a5] hover:bg-white text-[10.5px] font-semibold flex items-center gap-1"
              style={{ pointerEvents: 'auto', fontFamily: UI_FONT }}><RotateCcw size={11} strokeWidth={2.2} />Bands as rule</button>
          )}
          {cur && cp && (
            <div data-edge-pop={cur} onPointerDown={stop} onClick={stop} className="absolute rounded-[10px] bg-white ring-1 ring-[#d6cfc3] p-1.5 flex flex-col gap-1 shadow-[0_10px_28px_-10px_rgba(40,30,20,0.4)]"
              style={{ left: clampPx(cp.x - POP_W / 2, 6, size.w - POP_W - 6), width: POP_W, pointerEvents: 'auto', fontFamily: UI_FONT, ...(cp.y < size.h * 0.5 ? { top: cp.y + 15 } : { bottom: size.h - cp.y + 15 }) }}>
              <div className="flex items-center gap-1.5 h-[20px] pl-1">
                <span className="shrink-0 whitespace-nowrap text-[9.5px] font-bold tracking-[0.07em] text-stone-800">{EDGE_NAME[cur].toUpperCase()} EDGE{connOnly && curConn ? ' · CONNECTORS' : ''}</span>
                <span className="yago-hint truncate">{!connOnly && curBand ? `${fmt1(curBand.length)} mm · ` : ''}this panel only</span>
                <span className="flex-1 min-w-0" />
                <ClearBtn title="Close" label="Close edge settings" onClick={() => setOpenEdge(null)} />
              </div>
              {curBand && !(connOnly && curConn) && (
                <>
                  <div className="pl-0.5" title="Edge band of this edge on this panel: follow the rule, no band, or a thickness">
                    <BandPicker value={curBand.own} presets={cfg.presets} ruleText={`Rule · ${curBand.rule > 0 ? `${fmtBand(curBand.rule)} mm` : 'none'}`}
                      onChange={mm => setVfEdgeBand(vf.id, cur, mm)} />
                  </div>
                  <div className="yago-hint pl-1" data-band-why>
                    {curBand.own !== undefined ? <>Set by hand for this panel — the rule{curBand.joint !== 'none' ? ' and the joint rule are' : ' is'} ignored on this edge.</>
                      : curBand.joint === 'all' ? <>Joined to <b className="font-semibold text-stone-700">{curBand.jointWith.join(' + ') || 'another panel'}</b> — no band here: a joint overrides the rule{curBand.rule > 0 ? ` (${fmtBand(curBand.rule)} mm)` : ''}. Pick a thickness to band it anyway.</>
                      : curBand.joint === 'some' ? <>Part of this edge is joined to <b className="font-semibold text-stone-700">{curBand.jointWith.join(' + ') || 'another panel'}</b> and gets no band; the rest follows the rule.</>
                      : curBand.rule > 0 ? <>From the rule of <b className="font-semibold text-stone-700">{bandTypeDef(banding?.type)?.label ?? 'this panel type'}</b> › {EDGE_NAME[cur]} edge.</>
                      : <>The rule of <b className="font-semibold text-stone-700">{bandTypeDef(banding?.type)?.label ?? 'this panel type'}</b> puts no band on this edge.</>}
                  </div>
                </>
              )}
              {curConn && (
                <>
                  {/* Bu kenarın bağlayıcısı: panelinkiyle aynı · grubun başka bir seti · yok — tek tıkla */}
                  <div className="flex flex-col" data-conn-sets>
                    {(() => {
                      const pick = curConn.own.set === null ? SET_NONE : curConn.own.set && curConn.set?.id === curConn.own.set ? curConn.own.set : SET_DEFAULT;
                      const opts: Array<{ id: string; label: string; sub?: string }> = [
                        { id: SET_DEFAULT, label: 'Same as the panel', sub: curConn.panelSet?.name ?? 'none' },
                        ...setsOfGroup(curConn.group, st.connectorLayouts).map(x => ({ id: x.id, label: x.name })),
                        { id: SET_NONE, label: 'No connectors on this edge' },
                      ];
                      return opts.map(o2 => {
                        const sel = o2.id === pick;
                        return (
                          <button key={o2.id || 'default'} type="button" data-conn-set={o2.id || 'default'} aria-pressed={sel}
                            onClick={() => { if (!sel) setVfEdgeConnector(vf.id, cur, { set: o2.id === SET_NONE ? null : o2.id === SET_DEFAULT ? undefined : o2.id }); }}
                            title={o2.id === SET_DEFAULT ? `Follow the panel's ${groupLabel(curConn.group)} set` : o2.id === SET_NONE ? `No connectors on the ${EDGE_NAME[cur].toLowerCase()} edge of this panel` : `Use the connector set “${o2.label}” on the ${EDGE_NAME[cur].toLowerCase()} edge of this panel`}
                            className={`h-[24px] pl-1.5 pr-2 rounded-[6px] flex items-center gap-1.5 text-left text-[11px] transition-colors duration-100 hover:bg-[#f6f3ee] ${sel ? 'font-semibold text-stone-900' : 'font-medium text-stone-600'}`}>
                            <Check size={11} strokeWidth={2.4} className={`shrink-0 ${sel ? 'text-orange-600' : 'opacity-0'}`} />
                            <span className="min-w-0 truncate">{o2.label}</span>
                            {o2.sub && <span className="shrink-0 text-[10px] font-medium text-stone-400">· {o2.sub}</span>}
                          </button>
                        );
                      });
                    })()}
                  </div>
                  <div className={`yago-cell h-[28px] pl-2 pr-1 flex items-center gap-1.5 ${curConn.own.flip !== undefined ? 'is-accent' : ''}`}
                    title={`Which wide face gets the face holes of the ${EDGE_NAME[cur].toLowerCase()} edge. The rest of the panel: ${faceName(curConn.panelFlip).toLowerCase()}.`}>
                    <span className={`shrink-0 ${CELL_LABEL}`}>Holes on</span>
                    <div className="flex-1 min-w-0">
                      <Segmented items={faceItems} active={curConn.flip ? 'flip' : 'def'} height={20}
                        onPick={k => { const flip = k === 'flip'; setVfEdgeConnector(vf.id, cur, { flip: flip === curConn.panelFlip ? undefined : flip }); }} />
                    </div>
                  </div>
                  {(curConn.own.flip !== undefined || curConn.own.set !== undefined) && (
                    <button type="button" onClick={() => setVfEdgeConnector(vf.id, cur, { flip: undefined, set: undefined })}
                      className="self-end h-[20px] px-2 rounded-full text-[10px] font-semibold text-stone-500 hover:text-stone-900 hover:bg-[#f1ede6] transition-colors">Connectors same as the rest of the panel</button>
                  )}
                </>
              )}
            </div>
          )}
        </>
      );
    }} />
  );
}
/** Açık panel satırında: tip seçimi (yalnız o yüzeyde sunulan tipler) + panelin kenar rolleri (bağlayıcılı kenar turuncu, adetle) + panelin
 *  bağlayıcı seti (grup başına, bütün kenarları). Kenar bandı, delik yüzü ve kenar-özel seçimler önizlemenin üstünde (PanelEdgePreview). */
function PanelTypeStrip({ vf, panel }: { vf: VirtualFace; panel: Shape | undefined }) {
  // Kural / dizilim / bağlayıcı değişince satır yenilensin.
  useStoreFields('panelTypeConfig', 'connectors', 'connectorLayouts');
  useAppStore(s => panelBandKey(panel?.id, s));
  const c = panelTypeChoice(vf);
  if (!c) return null;
  const o = panelOrientation(panel), bands = bandRoles(panelBanding(panel?.id));
  // Kenara GERÇEKTEN atılan bağlayıcı sayısı: bu panelin o kenarıyla dayandığı birleşimlerden.
  const joints = panel ? bodyJoints(vf.shapeId).filter(j => j.bId === panel.id) : [];
  const placed = (role: PanelEdgeDir) => joints.filter(j => j.key.split('|')[1] === role).reduce((n, j) => n + j.positions.length, 0);
  const opts = c.options.map(t => [t, t === c.auto ? `${panelTypeLabel(t)} · auto` : panelTypeLabel(t)] as [PanelTypeId, string]);
  const edges = o ? [...o.edges].sort((a, b) => EDGE_ORDER.indexOf(a.role) - EDGE_ORDER.indexOf(b.role)) : [];
  // Tipin kenarlarında geçen gruplar: her biri için bu panelin seti seçilir.
  const groups = typeGroupsOf(c.current);
  return (
    <>
    <div className="flex items-center gap-1" data-type-edges onClick={stop}>
      <SelectBox label="Type" className={c.manual ? 'is-accent' : ''} value={c.current} options={opts} onChange={t => { askFreeName(vf.id, t); setVfPanelType(vf.id, t); }}
        title={`Panel type — only the types offered on this face (Accessories › Panel rules). ${c.manual ? `Set by hand; automatic would be ${panelTypeLabel(c.auto)}.` : 'Automatic: follows the panel\'s position.'}`} />
      {o && (
        <div className="yago-cell is-passive shrink-0 h-[28px] pl-2 pr-1 flex items-center gap-1.5"
          title="Edges of this panel named by the body's face roles — connectors and edge banding are applied by these names. The mark shows the edge band (blue = banded, brown = raw board, dashed = joined to another panel); the number is the connectors placed on that edge">
          <span className="yago-label shrink-0">Edges</span>
          <div className="flex items-center gap-[3px]">
            {edges.map((e, i) => {
              // Kenarın bağlayıcıları (atanmış dizilimin satırlarından): adlar + gerçekten atılan toplam adet.
              const names = edgeConnectorNames(vf, c.current, e.role);
              const has = names.length > 0, n = has ? placed(e.role) : 0, list = names.join(' + ');
              const br = bands.find(x => x.role === e.role);
              const bandTip = br ? (br.band === null ? ' · partly banded' : br.band > 0 ? ` · ${fmtBand(br.band)} mm band` : br.joint === 'all' ? ' · joint: no band' : ' · no band') : '';
              return (
                <span key={i} data-edge-band={e.role} title={`${EDGE_LABEL[e.role]} edge · ${fmt1(e.length)} mm${bandTip}${has ? (n ? ` · ${n} × ${list}` : ` · ${list} — nothing placed: this edge does not butt against a panel face`) : ' · no connector'}`}
                  className={`h-[18px] px-[5px] rounded-[5px] text-[9.5px] font-semibold flex items-center gap-[3px] ring-1
                    ${has ? 'bg-[#fff4ec] text-[#c2410c] ring-[#f3c7a5]' : 'bg-white text-stone-500 ring-[#e3ddd4]'}`}>
                  {br && <BandSwatch state={roleBandState(br)} w={9} h={6} />}{EDGE_LABEL[e.role]}{has && <span className="tabular-nums font-bold">{n}</span>}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
    {/* SERBEST PANEL: adı yoksa ad sorulur; adlandırılınca (kendi rolü) bandı ve bağlayıcısı hemen burada, tabloda tanımlanır. */}
    {c.current === 'free' && <FreeRoleName key={vf.id} vf={vf} />}
    {isTypeCopy(c.current) && baseTypeOf(c.current) === 'free' && <FreeRoleRules key={c.current} type={c.current} panel={panel} />}
    {groups.length > 0 && (
      <div className="flex items-center flex-wrap gap-1 mt-1" onClick={stop}>
        {groups.map(g => <ConnectorSetSelect key={g} group={g} pick={vf.connectorSets?.[g]} inherit={inheritedSetOf(vf, g)} onChange={id => setVfConnectorSet(vf.id, g, id)} />)}
      </div>
    )}
    </>
  );
}
/* ───────── HAREKETLİ RAF · PİM DELİĞİ SIRASI ─────────
   İki tip (Goker, 12 Ara 2026): "Around each shelf" = her rafın kendi pim deliğinden yukarı / aşağı kaç delik, aralık · "Full row" = hacmin
   üstünden ve altından pay, arası aralıkla tam sıra — raflar yalnız bu deliklere oturur. Solda yan panelin resmi: delikler, raf, paylar. */
const PIN_MODES: SegItem[] = [
  { key: 'count', label: 'Around each shelf', title: 'Every shelf gets its own pin hole plus the holes you set above and below it' },
  { key: 'span', label: 'Full row', title: 'One row of holes over the whole volume, with a margin at the top and bottom — the shelves sit only on these holes' },
];
function PinRowArt({ row }: { row: PinRow }) {
  const W = 50, H = 84, top = 6, bot = H - 6, x0 = 14, x1 = 22;
  const span = row.mode === 'span', pitch = Math.max(5, row.pitch);
  // Resim ölçeği: tam sırada hacim 700 mm sayılır; çevresinde: raf ortada, aralık resimde sabit (okunur).
  const k = span ? (bot - top) / 700 : 0, shelfY = span ? null : (top + bot) / 2;
  const holes: number[] = span
    ? Array.from({ length: 200 }, (_, n) => bot - row.bottom * k - n * pitch * k).filter(y => y >= top + row.top * k - 0.01).slice(0, 60)
    : [...Array.from({ length: Math.min(6, Math.max(0, Math.round(row.up))) }, (_, n) => shelfY! + 4 - (n + 1) * 8.5),
       shelfY! + 4, ...Array.from({ length: Math.min(6, Math.max(0, Math.round(row.down))) }, (_, n) => shelfY! + 4 + (n + 1) * 8.5)];
  const shelfAt = span ? holes[Math.floor(holes.length / 2)] - 4 : shelfY!;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ display: 'block', flexShrink: 0 }}>
      <rect x={4} y={top - 4} width={10} height={bot - top + 8} rx={1.5} fill="#ebe5db" />
      <line x1={x0} y1={top - 4} x2={x0} y2={bot + 4} stroke="#a8a29e" strokeWidth={0.8} />
      {span && <>
        <line x1={x0} y1={top} x2={W - 2} y2={top} stroke="#78716c" strokeWidth={0.9} />
        <line x1={x0} y1={bot} x2={W - 2} y2={bot} stroke="#78716c" strokeWidth={0.9} />
      </>}
      {holes.map((y, n) => <circle key={n} cx={9} cy={y} r={span ? 1.2 : 1.5} fill={Math.abs(y - (shelfAt + 4)) < 0.5 ? '#ea580c' : '#fff'} stroke="#78716c" strokeWidth={0.7} />)}
      <rect x={x0} y={shelfAt - 3} width={W - x0 - 2} height={3.2} rx={0.6} fill="#f3b98a" stroke="#c2410c" strokeWidth={0.6} />
      <rect x={x0} y={shelfAt + 0.4} width={x1 - x0 - 2} height={2.4} rx={1.1} fill="#a8a29e" />
    </svg>
  );
}
/** HAREKETLİ RAF BOŞLUKLARI: önden kısalma ve iki yandan kısalma (şeritte, grup kartında ve Panel rules'ta rolün varsayılanı). Solda rafın
 *  üstten resmi: gövde, raf (turuncu), önde ve yanlarda boşluk. */
export function ClearanceRow({ value, onChange, title }: { value: ShelfClearance; onChange: (patch: Partial<ShelfClearance>) => void; title?: string }) {
  const W = 50, H = 34;
  return (
    <div data-shelf-clearance className="flex-1 min-w-0 flex items-stretch gap-1.5" style={{ fontFamily: UI_FONT }} title={title}>
      <div className="yago-cell shrink-0 px-1 flex items-center justify-center" title="Seen from above: the shelf (orange) set back from the front and the sides">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden style={{ display: 'block' }}>
          <rect x={3} y={3} width={4} height={28} fill="#ebe5db" /><rect x={W - 7} y={3} width={4} height={28} fill="#ebe5db" />
          <rect x={3} y={3} width={W - 6} height={3} fill="#ebe5db" />
          <line x1={2} y1={31} x2={W - 2} y2={31} stroke="#a8a29e" strokeWidth={0.8} strokeDasharray="2 2" />
          <rect x={9} y={7} width={W - 18} height={18} rx={0.8} fill="#f3b98a" stroke="#c2410c" strokeWidth={0.7} />
          <line x1={W / 2} y1={25.5} x2={W / 2} y2={30.5} stroke="#c2410c" strokeWidth={0.9} />
        </svg>
      </div>
      <div className="flex-1 min-w-0 grid grid-cols-2 gap-x-1 items-center" style={QB_CELL_ROW}>
        <FieldBox label="Front gap" accent title="How far the shelf front sits back from the front of the body (mm) — a front-hook pin follows it">
          <QbNum value={value.front} min={0} w={34} onCommit={v => onChange({ front: Math.max(0, v) })} />{unitTxt('mm')}</FieldBox>
        <FieldBox label="Side gap" title="Gap between the shelf and each side panel (mm) — the pins still reach the side panel">
          <QbNum value={value.side} min={0} w={30} fine onCommit={v => onChange({ side: Math.max(0, v) })} />{unitTxt('mm')}</FieldBox>
      </div>
    </div>
  );
}
/** Pim sırası ayarı (yerleştirme şeridinde ve hareketli raf grubunun kartında). */
export function PinRowEditor({ row, onChange }: { row: PinRow; onChange: (patch: Partial<PinRow>) => void }) {
  const span = row.mode === 'span';
  const n = (v: number) => Math.max(0, Math.min(40, Math.round(v)));
  return (
    <div data-pin-row className="flex-1 min-w-0 flex items-stretch gap-1.5" style={{ fontFamily: UI_FONT }}>
      <div className="yago-cell shrink-0 px-1 flex items-center justify-center" title="Side panel seen from the front: the shelf (orange) on its pin, the extra holes above and below">
        <PinRowArt row={row} />
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <Segmented items={PIN_MODES} active={row.mode} onPick={k => onChange({ mode: k as PinRow['mode'] })} />
        <div className="grid grid-cols-3 gap-x-1" style={QB_CELL_ROW}>
          {span ? <>
            <FieldBox label="Top" title="Margin from the top of the volume to the first hole (mm)"><QbNum value={row.top} min={0} w={34} onCommit={v => onChange({ top: v })} />{unitTxt('mm')}</FieldBox>
            <FieldBox label="Bottom" title="Margin from the bottom of the volume to the first hole (mm)"><QbNum value={row.bottom} min={0} w={34} onCommit={v => onChange({ bottom: v })} />{unitTxt('mm')}</FieldBox>
          </> : <>
            <FieldBox label="Up" title="Extra holes above every shelf's own pin hole"><QbNum value={row.up} min={0} max={40} w={26} onCommit={v => onChange({ up: n(v) })} /></FieldBox>
            <FieldBox label="Down" title="Extra holes below every shelf's own pin hole"><QbNum value={row.down} min={0} max={40} w={26} onCommit={v => onChange({ down: n(v) })} /></FieldBox>
          </>}
          <FieldBox label="Pitch" accent title="Distance between two holes of the row (mm) — 32 is the system-32 line"><QbNum value={row.pitch} min={5} w={30} onCommit={v => onChange({ pitch: Math.max(5, v) })} />{unitTxt('mm')}</FieldBox>
        </div>
      </div>
    </div>
  );
}

/* ───────── İÇ ÇEKMECE BÖLMESİ SİHİRBAZI (raydaki "Inner drawers" → hacim seçilince açılır) ─────────
   Menteşeli kapağın arkasındaki hacme çekmece: ÜSTTE canlı önizleme (üstten kesit + önden), altında üç grup — menteşe payını neyin vereceği
   (sol / sağ / iki dikme · ilave kabin) ve ölçüleri · kapama · çekmece adedi ve ne kadar geride duracağı. "Place" hepsini kurar
   (DrawerService.placeDrawerBay), kartı ve çekmece panelini açar. Yazı yok: her seçenek resimli, ayrıntı ipucunda. */
const BAY_MODES: Array<{ key: BayMode; label: string; title: string }> = [
  { key: 'upright', label: 'Upright', title: 'An upright on each side that has a gap: the rail on that side is fixed to it instead of the cabinet side' },
  { key: 'cabinet', label: 'Extra cabinet', title: 'A complete inner cabinet (two sides + top / bottom) set into the volume; the drawers run inside it' },
];
/** BOŞLUĞUN YANI — menteşe payından ayrı seçilir (Goker, 14 Ara 2026). */
const BAY_SIDES: Array<{ key: BaySides; label: string; title: string }> = [
  { key: 'left', label: 'Left', title: 'A gap on the left only (hinge on the left)' },
  { key: 'right', label: 'Right', title: 'A gap on the right only (hinge on the right)' },
  { key: 'both', label: 'Both', title: 'A gap on both sides — double doors, or drawers kept centred' },
  { key: 'none', label: 'None', title: 'No gap: the drawers run against the cabinet sides (an extra cabinet then stands right against them)' },
];
/** Hacmin önündeki menteşeli kapağın menteşe yanı (önden bakışa göre): tip seçimi bununla başlar, önizleme kapağı o yanda açık çizer. */
function bayHingeSide(draft: BayDraft): 'left' | 'right' | 'both' | null {
  const st = useAppStore.getState(), fr = bayFrameOf(draft.pick); if (!fr) return null;
  const V = draft.pick.bbox, yc = (V.min[1] + V.max[1]) / 2;
  for (const g of st.doorGroups) {
    if (g.shapeId !== draft.shapeId || g.axis !== fr.d || g.side !== fr.front || g.bay || g.id === draft.editOf) continue;
    let ms: ReturnType<typeof doorMemberRects> = [];
    try { ms = doorMemberRects(solveDoorTree(g)).filter(m => m.v0 <= yc && m.v1 >= yc && m.u1 > V.min[fr.u] + 20 && m.u0 < V.max[fr.u] - 20); } catch { continue; }
    const kinds = new Set(ms.map(m => m.type));
    if (kinds.has('double') || (kinds.has('left') && kinds.has('right'))) return 'both';
    if (kinds.has('left')) return 'left';
    if (kinds.has('right')) return 'right';
  }
  return null;
}
/** Rayın kısa açıklaması (seçim kutusunun altında): tip · boylar. */
const railNote = (r: { type: keyof typeof DRAWER_RAIL_LABEL; sizes: Array<{ length: number }> }): string => {
  const L = r.sizes.map(z => z.length).sort((a, b) => a - b);
  return `${DRAWER_RAIL_LABEL[r.type]}${L.length ? ` · ${L[0]}–${L[L.length - 1]} mm` : ''}`;
};
/** Sihirbazın 3B sahnesi (Accessories.BayStage) — döngüsel içe aktarma olmasın diye dışarıdan verilir (AssemblyPanel `bayStage`). */
export type BayStageComponent = React.ComponentType<BayStageProps>;
export function BayWizard({ draft, Stage }: { draft: BayDraft; Stage?: BayStageComponent }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [hint, setHint] = useState<string | null>(null);
  const { drawerRails, drawerBoxes } = useStoreFields('drawerRails', 'drawerBoxes');
  const cfg = normalizeBay(draft.config), lay = bayLayout(draft.pick, cfg), fr = lay?.frame ?? null;
  const hinge = useMemo(() => bayHingeSide(draft), [draft]);
  const patch = (p: Partial<DrawerBayConfig>) => {
    setErr(null);
    useAppStore.setState(s => (s.bayDraft ? { bayDraft: { ...s.bayDraft, config: normalizeBay({ ...s.bayDraft.config, ...p }) } } : s));
  };
  /** Çekmece ayarı (ray · kasa · A · B · boy): dokunulunca yeniden düzenlemede eski çekmecelerin ayarı yerine bu geçer. */
  const patchDrawer = (p: Partial<BayDrawerPlan>, touched = true) => {
    setErr(null);
    useAppStore.setState(s => (s.bayDraft ? { bayDraft: { ...s.bayDraft, drawerTouched: s.bayDraft.drawerTouched || touched,
      config: normalizeBay({ ...s.bayDraft.config, drawer: { ...(s.bayDraft.config.drawer ?? bayDrawerDefault()), ...p } }) } } : s));
  };
  // İlk açılışta boşluğun yanı menteşe yanından gelir (yeniden düzenlemede dokunulmaz).
  const autoKey = useRef<string | null>(null);
  useEffect(() => {
    if (draft.editOf || autoKey.current === draft.pick.key) return;
    autoKey.current = draft.pick.key;
    if (hinge && normalizeBay(draft.config).sides !== hinge) {
      useAppStore.setState(s => (s.bayDraft ? { bayDraft: { ...s.bayDraft, config: normalizeBay({ ...s.bayDraft.config, sides: hinge }) } } : s));
    }
  }, [draft, hinge]);
  // Çekmece: kütüphane boşsa örnek ray / kasa eklenir (çekmece panelindeki gibi); ayar henüz seçilmemişse ya da rayı silinmişse başlangıç ayarı gelir.
  useEffect(() => { if (drawerSamplesNeeded()) void ensureDrawerSamples(); }, [drawerRails.length, drawerBoxes.length]);
  // İÇ ÇEKMECE = hacmin içine, kapağın arkasına yerleşen NORMAL çekmece (Goker, 14 Ara 2026) — gizli (kiler) ray / kiler kasası değil: yeni
  // taslak öyle bir ayarla başladıysa (eski kayıt, son kullanılan) normal başlangıca döner; yerleşmiş bölmenin düzenlemesine dokunulmaz.
  useEffect(() => {
    const d = useAppStore.getState().bayDraft, cur = d?.config.drawer, def = bayDrawerDefault();
    const curRail = cur?.railId ? drawerRails.find(r => r.id === cur.railId) : undefined, curBox = cur?.boxId ? drawerBoxes.find(b => b.id === cur.boxId) : undefined;
    const hidden = !d?.editOf && (railIsInner(curRail) || curBox?.config.kind === 'pantry');
    if (def.railId && (cur == null || hidden || (cur.railId != null && !curRail))) patchDrawer(def, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.pick.key, drawerRails.length, drawerBoxes.length]);
  const close = () => useAppStore.getState().setBayDraft(null);
  const place = async () => {
    const d = useAppStore.getState().bayDraft;
    if (busy || !d || !lay || lay.error) return;
    setBusy(true); setErr(null);
    const res = await placeDrawerBay(d);
    setBusy(false);
    if (res.ok) close(); else setErr(res.error ?? 'Could not place the inner drawers');
  };
  const V = draft.pick.bbox, w = fr ? V.max[fr.u] - V.min[fr.u] : 0, h = V.max[1] - V.min[1], depth = fr ? V.max[fr.d] - V.min[fr.d] : 0;
  const cab = cfg.mode === 'cabinet', problem = err ?? lay?.error ?? null;
  const card = (on: boolean) => `min-w-0 rounded-[9px] flex flex-col items-center justify-center gap-1 py-1.5 px-1 transition-colors ${on
    ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50] font-semibold' : 'bg-white text-stone-600 ring-1 ring-[#e3ddd4] hover:ring-[#bfb7ab] hover:text-stone-900'}`;
  // İLAVE KABİNİN KARKASI: hızlı gövdenin temsili dolabı (üst / alt: None · Traverse · Full, kayıt yuvaları, köşe birleşimleri) aynı bileşenle.
  const carcass = bayCarcass(cfg);
  const [railsPicked, setRailsPicked] = useState({ top: false, bottom: false }), [openSlot, setOpenSlot] = useState<RailSlot | null>(null);
  useEffect(() => { if (openSlot) setOpenSlot(null); }, [openSlot]);
  const choice = { top: faceChoiceOf(cfg.top, railsPicked.top), bottom: faceChoiceOf(cfg.bottom, railsPicked.bottom) };
  const pickChoice = (face: 'top' | 'bottom', c: FaceChoice) => {
    const r = cfg[face], off = (x: RailSpec): RailSpec => ({ ...x, kind: 'none' });
    patch({ [face]: c === 'none' ? { ...r, panel: false, front: off(r.front), rear: off(r.rear) } : c === 'panel' ? { ...r, panel: true, front: off(r.front), rear: off(r.rear) } : { ...r, panel: false } } as Partial<DrawerBayConfig>);
    setRailsPicked(q => ({ ...q, [face]: c === 'rails' }));
    setOpenSlot(c === 'rails' && !railCountOf(r) ? { face, pos: 'front' } : null);
  };
  const setCarcass = (q: Partial<QuickBodyConfig>) => patch({ ...(q.top ? { top: q.top } : {}), ...(q.bottom ? { bottom: q.bottom } : {}), ...(q.joins ? { joins: q.joins } : {}) });
  // ÇEKMECE: ray → kasa → (kasa seçilince) A · B · en uzun ray boyu. Yan görünüş gelecek ray boyunu ve kasa derinliğini çizer.
  const dp = bayDrawerOf(cfg), rail = dp?.rail ?? null, plan = cfg.drawer, n = Math.max(1, cfg.count);
  const frontH = lay ? (lay.y1 - lay.y0) / n - 4 : 0, est = bayDrawerEstimate(cfg, depth, frontH);
  const railPick = plan?.railId ? drawerRails.find(r => r.id === plan.railId) ?? null : null;
  const boxes = railPick ? drawerBoxes.filter(x => x.config.type === railBoxType(railPick.type) && (x.config.kind !== 'pantry' || x.id === plan?.boxId)) : [];
  const railList = drawerRails.filter(r => !railIsInner(r) || r.id === plan?.railId);   // gizli raylar listede yok (seçili eski kayıt hariç)
  const fixedH = rail ? railFixedBoxH(rail) : null;
  // SAHNE: 3B sahne kenar çubuğunun SAĞINDA geniş panelde (çekmece paneli gibi); ölçüler sahnenin içinde, rozete tıklanıp yazılır. Dar ekranda
  // (yanında yer yoksa) sahne sihirbazın içinde, en üstte durur.
  const stage = useBayStage();
  // PARÇA LİSTESİ (yalnız adlar): yeniden düzenlemede son kurulanla karşılaştırılır (yeni · değişti · yeri değişti · kalktı); yalnız değişen paneller revize olur.
  const oldBoxes = draft.editOf ? useAppStore.getState().doorGroups.find(x => x.id === draft.editOf)?.bay?.partBoxes ?? null : null;
  const rows = lay ? bayPartRows(lay.plan, oldBoxes) : [], edit = !!draft.editOf && !!oldBoxes;
  const nChanged = rows.filter(x => x.status !== 'same').length;
  const scene = lay && fr && Stage ? (
    <Stage w={w} h={h} depth={depth} cfg={cfg} plan={lay.plan} drawer={dp && est && plan ? { rail: dp.rail, est, gap: plan.gap } : null} onPatch={patch} />
  ) : null;
  const CHIP: Record<string, string> = { new: 'bg-[#ffeddf] text-[#c2410c] ring-1 ring-[#f3b48a]', changed: 'bg-[#ea580c] text-white', moved: 'bg-[#fff4ec] text-[#c2410c] ring-1 ring-[#f3b48a]', removed: 'bg-stone-200 text-stone-600' };
  /** `pinHead`: yandaki sahnede liste kendi içinde kayar — başlık (adet / değişiklik sayısı) üstte kalır. */
  const partsOf = (pinHead: boolean) => (
    <div data-bay-parts>
      <div className={`flex items-center gap-2 px-1 pb-1 ${pinHead ? 'sticky top-0 z-[1] bg-[#f8f6f2]' : ''}`} data-bay-parts-head>
        <span className="yago-section">Parts</span><span className="text-[11px] text-stone-400 tabular-nums">{rows.filter(x => x.status !== 'removed').length}</span>
        {edit && <span className={`ml-auto text-[11px] font-semibold ${nChanged ? 'text-[#c2410c]' : 'text-stone-400'}`} data-bay-changes>{nChanged ? `${nChanged} change${nChanged === 1 ? '' : 's'}` : 'no change'}</span>}
      </div>
      <div className="rounded-[9px] bg-white ring-1 ring-[#e3ddd4] overflow-hidden">
        {rows.map((x, k) => (
          <div key={x.key} data-bay-part={x.key} data-status={x.status} className={`h-[24px] px-2 flex items-center gap-2 text-[11.5px] ${k ? 'border-t border-[#f0ebe4]' : ''} ${x.status === 'removed' ? 'text-stone-400' : 'text-stone-700'}`}>
            <span className={`min-w-0 flex-1 truncate ${x.status === 'removed' ? 'line-through' : ''}`}>{x.name}</span>
            {edit && x.status !== 'same' && <span className={`shrink-0 h-[15px] px-1.5 rounded-full text-[9.5px] font-semibold uppercase tracking-[0.04em] flex items-center ${CHIP[x.status]}`}>{x.status}</span>}
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <div style={{ fontFamily: UI_FONT }} data-bay-wizard onMouseLeave={() => setHint(null)}>
      <NavLevel tab="assembly" depth={1} label="Inner drawers" onBack={close} />
      <CommandPanel data="inner-drawers" icon={<Icon name="drawer-box" size={20} />} kind={draft.editOf ? 'Inner drawers · edit' : 'Inner drawers'}
        sub="drawers inside a volume behind a hinged door — an upright or an extra cabinet keeps them clear of the hinge"
        primary={{ label: busy ? (edit ? 'Updating…' : 'Placing…') : edit ? 'Update' : 'Place', onClick: () => { void place(); }, enabled: !busy && !!lay && !lay.error,
          title: edit ? 'Update the panels that changed — the others stay as they are (Enter)' : `Place the ${cab ? 'extra cabinet' : 'uprights'}, filler and drawer fronts${dp ? ' — the drawers come with them' : ''} (Enter)` }}
        secondary={{ label: 'Close', onClick: close, title: 'Close without placing (Esc)' }}
        status={{ text: problem ?? (edit ? (nChanged ? `${nChanged} panel${nChanged === 1 ? '' : 's'} will change` : 'No change') : 'Ready'), ready: !problem }}>
        {/* dar ekranda çizim burada (yanda sahneye yer yok). SAHNE SABİT (Goker, 14 Ara 2026: "sahne sabit kalsın, altındaki yazılar kaysın"):
            kenar çubuğu kaydırılırken çizim üstte yapışık kalır, seçenekler altından geçer; kısa ekranda yüksekliğin en çok %46'sı. */}
        {!stage && scene && (
          // top −8: kenar çubuğunun kaydırma kutusunun üst dolgusu (8 px) — yoksa kayan yazılar çizimin üstündeki şeritten görünür
          <div className="yago-pin sticky z-[5] pt-2.5 pb-2 bg-white" style={{ top: -8, boxShadow: '0 8px 10px -10px rgba(40,30,20,0.35)' }} data-bay-preview data-bay-preview-pinned>
            <div style={{ height: 'min(360px, 46vh)' }}>{scene}</div>
          </div>
        )}
        {problem && <div className="mt-2 h-[24px] px-2 rounded-[7px] bg-red-50 text-red-700 text-[11.5px] font-semibold flex items-center" data-bay-error>{problem}</div>}
        {/* 1 · ÇEKMECE: ray + kasa EN BAŞTA; kasa seçilince A · B · en uzun ray boyu açılır */}
        <CmdGroup title="1 · Drawers" desc="the rail and the drawer box first — Place builds the drawers too; each one can still be changed on the card afterwards">
          {/* ÖNLER: Overlay (dikmelerin / ilave kabinin önüne basar — varsayılan) · Inset (aralarına girer) */}
          <div className="flex mb-1" style={QB_CELL_ROW} data-bay-front>
            <FieldBox label="Fronts" className="flex-1" title="Overlay: the drawer fronts cover the front edges of the uprights (or of the extra cabinet) · Inset: they sit between them">
              <div className="flex-1 min-w-0"><Segmented height={20} active={cfg.front} onPick={k => patch({ front: k as BayFront })} items={[
                { key: 'overlay', label: 'Overlay', title: 'The fronts cover the front edges of the uprights / the extra cabinet — the uprights stand back by the front thickness' },
                { key: 'inset', label: 'Inset', title: 'The fronts sit between the uprights / inside the extra cabinet, flush with their front edges' },
              ]} /></div>
            </FieldBox>
          </div>
          {/* Ray tek başına TAM SATIR (adı sığsın), altında kısa açıklaması; kasa + adet bir satırda */}
          <div className="flex" style={QB_CELL_ROW} data-bay-drawers>
            <div className="min-w-0 flex flex-1" data-bay-rail>
              <SelectBox label="Rail" className="flex-1" value={railPick?.id ?? ''} title="Drawer rail for every drawer — None: only the fronts are placed, the drawers are added from the card"
                options={[['', 'None'], ...railList.map(r => [r.id, `${r.isDefault ? '★ ' : ''}${r.name}`] as [string, string])]}
                onChange={v => { const r = drawerRails.find(x => x.id === v); patchDrawer(r ? { railId: r.id, boxId: (drawerBoxes.find(x => x.config.type === railBoxType(r.type) && x.config.kind === 'standard') ?? drawerBoxes.find(x => x.config.type === railBoxType(r.type) && x.config.kind !== 'pantry'))?.id ?? null, maxLength: null, boxHeight: null } : { railId: null, boxId: null }); }} />
            </div>
          </div>
          {railPick && <div className="px-1 pt-0.5 text-[10.5px] text-stone-400 truncate" data-bay-rail-note title={railNote(railPick)}>{railNote(railPick)}</div>}
          <div className="grid grid-cols-2 gap-x-1 mt-1" style={QB_CELL_ROW}>
            <div className="min-w-0 flex" data-bay-box>
              {railPick && boxes.length
                ? <SelectBox label="Box" className="flex-1" value={dp?.box.id ?? boxes[0].id} title="Drawer box (same type as the rail)" options={boxes.map(x => [x.id, x.name] as [string, string])} onChange={v => patchDrawer({ boxId: v, boxHeight: null })} />
                : <ReadCell label="Box" className="flex-1" title={railPick ? 'A sample box of this type is being added' : 'Choose the rail first'}><span className="text-[11.5px] text-stone-400">{railPick ? 'adding a sample box…' : '—'}</span></ReadCell>}
            </div>
            <CountBox label="Count" value={cfg.count} title="Number of drawers, one above the other — sizes and types can be changed on the card afterwards" onChange={v => patch({ count: v })} />
          </div>
          {dp && plan && (
          <div className="grid grid-cols-3 gap-x-1 mt-1" style={QB_CELL_ROW} data-bay-drawer-row>
            <>
              <FieldBox label="A" title="Gap under the rail: from the panel under the drawer, or from the bottom edge of the front where there is no panel">
                <span data-bay-drawer-set className="contents"><QbNum value={plan.gap} min={0} max={400} w={34} onCommit={v => patchDrawer({ gap: v })} /></span></FieldBox>
              {fixedH != null
                ? <ReadCell label="B" title="Box height — fixed by this rail set"><span className="text-[11.5px] font-semibold text-stone-600 tabular-nums">{fmt1(fixedH)}</span>{unitTxt('mm')}</ReadCell>
                : <FieldBox label="B" title="Box height — it is shortened by itself where the front is lower">
                  <QbNum value={plan.boxHeight ?? dp.box.size.h} min={30} max={600} w={38} onCommit={v => patchDrawer({ boxHeight: v })} /></FieldBox>}
              <SelectBox label="Up to" value={plan.maxLength != null && dp.rail.sizes.some(z => z.length === plan.maxLength) ? String(plan.maxLength) : ''}
                title={`Longest rail length to start from — a shorter one is taken by itself where it does not fit${est?.length ? ` (now ${fmt1(est.length)}, box depth ${fmt1(est.boxDepth ?? 0)})` : ''}`}
                options={[['', 'Longest'], ...[...dp.rail.sizes].sort((x, y) => y.length - x.length).map(z => [String(z.length), String(z.length)] as [string, string])]}
                onChange={v => patchDrawer({ maxLength: v ? Number(v) : null })} />
            </>
          </div>
          )}
        </CmdGroup>
        <CmdGroup title="2 · Type" desc="an upright on each gap side, or a complete inner cabinet">
          <div className="grid grid-cols-2 gap-1" data-bay-modes>
            {BAY_MODES.map(m => (
              <button key={m.key} type="button" data-bay-mode={m.key} aria-pressed={cfg.mode === m.key} title={m.title} className={card(cfg.mode === m.key)} onClick={e => { stop(e); patch({ mode: m.key }); }}>
                <BayModeArt mode={m.key} sides={cfg.sides} />
                <span className="text-[10.5px] leading-none truncate max-w-full">{m.label}</span>
              </button>
            ))}
          </div>
        </CmdGroup>
        {/* 3 · BOŞLUK: hangi yanda (menteşe payından ayrı) — ölçüleri sahnede */}
        <CmdGroup title="3 · Gap" desc="which side of the drawers gets the gap — its size is typed on the scene"
          right={<div className="w-[236px]" data-bay-sides><Segmented height={22} active={cfg.sides} onPick={k => patch({ sides: k as BaySides })} items={BAY_SIDES.map(x => ({ key: x.key, label: x.label, title: x.title }))} /></div>}>
          {null}
        </CmdGroup>
        {cab && (
          <CmdGroup title="4 · Carcass" desc="the extra cabinet's top and bottom, like Quick body: full panel or traverses (front / rear, size, setback) and the corner joints — click the picture">
            <div data-bay-carcass>
              <TopBottomBlock key={`${choice.top}-${choice.bottom}`} cfg={carcass} setCfg={setCarcass} W={Math.max(100, w - bayGap(cfg, true) - bayGap(cfg, false))} H={Math.max(100, h - cfg.gapTop - cfg.gapBottom)}
                D={Math.max(100, depth - cfg.recess - cfg.backShort)} legsOn={false} choice={choice} onChoice={pickChoice} hint={hint} onHint={setHint} initialSel={openSlot} />
            </div>
          </CmdGroup>
        )}
        {/* KAPAMA HER YANDA AYRI (Goker, 14 Ara 2026: "bir yer kapamasız, sadece boşluk olabilir · sağ L sol düz olabilir"): boşluklu her yan için
            None (yalnız boşluk) · Flat · L; kapamalı yan varsa yeri, L'li yan varsa L'nin yönü (ikisi bütün kapamalarda ortak). */}
        {(() => {
          const gapSides = ([true, false] as const).filter(l => baySideOn(cfg, l));
          const anyFill = gapSides.some(l => bayFill(cfg, l) !== 'none'), anyL = gapSides.some(l => bayFill(cfg, l) === 'L');
          return (
            <CmdGroup title={`${cab ? 5 : 4} · Filler`} desc={gapSides.length ? 'for each gap side: just the gap, a flat filler or an L' : 'no gap — nothing to close'}>
              {gapSides.length > 0 && (
                <div className="grid grid-cols-2 gap-x-1" style={QB_CELL_ROW}>
                  {gapSides.map(l => (
                    <FieldBox key={l ? 'L' : 'R'} label={l ? 'Left' : 'Right'} title={`${l ? 'Left' : 'Right'} gap — None: the gap stays open · Flat: one strip · L: the strip plus a return piece behind it`}>
                      <div className="flex-1 min-w-0" data-bay-filler-side={l ? 'left' : 'right'}><Segmented height={20} active={l ? cfg.fillerL : cfg.fillerR}
                        onPick={k => patch(l ? { fillerL: k as BayFillerShape } : { fillerR: k as BayFillerShape })}
                        items={[{ key: 'none', label: 'None', title: 'No filler — just the gap' }, { key: 'flat', label: 'Flat', title: 'One flat strip closes the gap' }, { key: 'L', label: 'L', title: 'A flat strip plus a return piece behind it' }]} /></div>
                    </FieldBox>
                  ))}
                  {gapSides.length === 1 && <div />}
                  {anyFill && (
                    <FieldBox label="Place" title="Between: the filler goes into the gap · Flush: in line with the drawer fronts, also covering the edge of the upright">
                      <div className="flex-1 min-w-0" data-bay-filler-at><Segmented height={20} active={cfg.filler} onPick={k => patch({ filler: k as DrawerBayConfig['filler'] })} items={[
                        { key: 'between', label: 'Between', title: 'The filler goes into the gap, between the upright and the cabinet side' },
                        { key: 'front', label: 'Flush', title: cfg.front === 'overlay' ? 'Overlay fronts already cover the edge of the upright — Flush is for inset fronts' : 'The filler lies in line with the drawer fronts and also covers the edge of the upright', disabled: cab || cfg.front === 'overlay' },
                      ]} /></div>
                    </FieldBox>
                  )}
                  {anyL && (
                    <FieldBox label="L towards" title="Which way the L turns: its return piece stands against the upright of the drawers, or on the other side against the cabinet side">
                      <div className="flex-1 min-w-0" data-bay-return-at><Segmented height={20} active={cfg.fillerReturnAt} onPick={k => patch({ fillerReturnAt: k as 'side' | 'upright' })} items={[
                        { key: 'upright', label: cab ? 'Cabinet' : 'Upright', title: `The return piece stands against the ${cab ? 'extra cabinet' : 'upright'} — the L opens towards the cabinet side` },
                        { key: 'side', label: 'Side panel', title: 'The return piece stands against the side panel of the cabinet — the L opens towards the drawers' },
                      ]} /></div>
                    </FieldBox>
                  )}
                </div>
              )}
            </CmdGroup>
          );
        })()}
        {!stage && <div className="pt-3">{partsOf(false)}</div>}
      </CommandPanel>
      {/* SAHNE (kenar çubuğunun sağında): çizim + değer kutuları + parça listesi */}
      {stage && createPortal(
        <div className="fixed z-[40] overflow-hidden pointer-events-none" style={{ left: stage.left, top: stage.top, width: stage.width, height: stage.height }} data-bay-stage>
          <div className="bone-skin absolute inset-0 flex flex-col yago-expand" onClick={stop}
            style={{ fontFamily: UI_FONT, background: '#f8f6f2', boxShadow: '14px 0 32px -20px rgba(40,30,20,0.4)', borderRight: '1px solid #e4dfd7', pointerEvents: 'auto' }}>
            <div className="shrink-0 flex items-center gap-2 pl-3 pr-2 border-b border-[#e4dfd7] bg-[#fcfbf9]" style={{ height: stage.headH }}>
              <span className="shrink-0 text-[13px] font-semibold text-stone-900">Inner drawers</span>
              {problem && <span className="ml-auto shrink-0 text-[11.5px] font-semibold text-red-700" data-bay-stage-error>{problem}</span>}
            </div>
            {/* SAHNE SABİT: liste payı içerikten bağımsız (yüksekliğin %24'ü) — parça eklenip çıktıkça çizim boyu değişmez; sığmayan satırlar
                listenin kendi kaydırma çubuğuyla kayar. */}
            <div className="min-h-0 flex-1 px-3 pt-3 pb-3 flex flex-col gap-3">
              <div className="min-h-0 flex-1" data-bay-preview>{scene}</div>
              <div className="min-h-0 overflow-y-auto custom-scrollbar pr-1" style={{ flex: '0 0 24%' }} data-bay-parts-scroll>{partsOf(true)}</div>
            </div>
          </div>
        </div>, document.body)}
    </div>
  );
}
/** Sihirbazın SAHNESİNİN yeri: kenar çubuğunun hemen sağı, çubuk boyunca; çubuk genişleyip daraldıkça izler. Yanında en az 460 px yoksa null
 *  (çizim sihirbazın içinde çizilir). */
function useBayStage(): { left: number; top: number; height: number; width: number; headH: number } | null {
  const [L, setL] = useState<{ left: number; top: number; height: number; width: number; headH: number } | null>(null);
  useEffect(() => {
    const read = () => {
      const root = document.querySelector('[data-sidebar-root]');
      if (!root) { setL(null); return; }
      const r = root.getBoundingClientRect(), headH = root.querySelector('[data-sidebar-head]')?.getBoundingClientRect().height ?? 40;
      // EN DAR SAHNE (Goker, 14 Ara 2026 akşam: "çok geniş kalmış, düğmeleri sıkıntıya sokmayacak şekilde en dar"): iki değer sütunu
      // (2 × 118) + çizim ~300 (üstte Front · Side · 3D, altta Perspective + yön küpü sığar) + iç pay 24 = 560 px.
      // KÜÇÜK EKRAN ("kaplayacaksa tam kaplasın"): yanında 560 + 120 yoksa sahne kalan ekranı TAM kaplar (ince şerit bırakmaz); 460'tan azsa
      // sahne sihirbazın içinde çizilir.
      const avail = window.innerWidth - r.right, width = Math.round(avail >= 680 ? 560 : avail);
      const next = width >= 460 ? { left: Math.round(r.right), top: Math.round(r.top), height: Math.round(r.height), width, headH: Math.round(headH) } : null;
      setL(cur => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
    };
    read();
    const root = document.querySelector('[data-sidebar-root]'), ro = new ResizeObserver(read);
    if (root) ro.observe(root);
    window.addEventListener('resize', read);
    return () => { ro.disconnect(); window.removeEventListener('resize', read); };
  }, []);
  return L;
}

/** Liste üstüne yapışık yerleştirme şeritleri: panel yüzü · raf/dikme hacmi (ya da grubu yeniden konumlama) · kapak · arkalık. */
export function PlacementDocks({ shape, bayStage }: { shape: Shape | undefined; bayStage?: BayStageComponent }) {
  const {
    virtualFaces, panelGroups, raycastMode, raycastPendingVf, volumePickMode, volumePickGroupId, volumePickCandidates, volumePickIndex,
    doorPickMode, doorPickCandidates, doorPickIndex, doorPickPlacement, backPickMode, backPickCandidates, backPickIndex, backPickPlacement,
    plinthPickMode, plinthPickCandidates, plinthPickIndex, plinthPickHeight, plinthPickPresetId, plinthPickLegId, volumePickAdjustable, placementPinRow, placementClearance, placementPanelType, panelTypeConfig,
    volumePickBay, bayDraft,
  } = useStoreFields('virtualFaces', 'panelGroups', 'raycastMode', 'raycastPendingVf', 'volumePickMode', 'volumePickGroupId', 'volumePickAdjustable', 'placementPinRow', 'volumePickBay', 'bayDraft',
    'placementClearance', 'placementPanelType', 'panelTypeConfig', 'volumePickCandidates',
    'volumePickIndex', 'doorPickMode', 'doorPickCandidates', 'doorPickIndex', 'doorPickPlacement', 'backPickMode', 'backPickCandidates', 'backPickIndex',
    'backPickPlacement', 'plinthPickMode', 'plinthPickCandidates', 'plinthPickIndex', 'plinthPickHeight', 'plinthPickPresetId', 'plinthPickLegId');
  const { setRaycastMode, setVolumePickMode, setDoorPickMode, setDoorPickPlacement, setBackPickMode, setBackPickPlacement, setPlinthPickMode, setPlinthPickHeight } =
    useAppStore.getState();
  const noShape = 'Select a body first';
  // Ayak seti yerleşiminde yükseklik seçili ayağın ayar aralığında kalır (önizleme de aynı boyla).
  useEffect(() => {
    if (!plinthPickMode) return;
    const h = clampLegHeight(resolveLeg(plinthPickLegId), plinthPickHeight);
    if (Math.abs(h - plinthPickHeight) > 0.05) setPlinthPickHeight(h);
  }, [plinthPickMode, plinthPickLegId, plinthPickHeight, setPlinthPickHeight]);
  const boundCount = (bound: (f: VirtualFace) => boolean) => (shape ? virtualFaces.filter(f => f.shapeId === shape.id && bound(f)).length : 0);

  const raycast = () => {
    const ready = !!shape && !!raycastPendingVf;
    const stackBase = virtualFaces.find(f => f.id === raycastPendingVf?.stackBaseVfId);
    return (
      <PlacementDock icon="panel" kind="Panel" sub="a body panel that fills the face you click" defaultName="Panel" ready={ready} confirmTitle="Place the panel" shapeId={shape?.id}
        status={!shape ? noShape : ready ? (stackBase ? `In front of ${panelNameOf(stackBase)} (on its inner face)` : 'Face selected') : 'Nothing picked yet'}
        roles={raycastPendingVf ? panelTypeChoice({ ...raycastPendingVf, panelType: undefined }) : null}
        onConfirm={() => confirmBodyPanelPlacement(useAppStore.getState().raycastPendingVf)} onExit={() => setRaycastMode(false)} />
    );
  };
  const volume = (mode: 'shelf' | 'divider') => {
    const n = volumePickCandidates.length, ready = !!shape && n > 0, cur = volumePickCandidates[volumePickIndex];
    const reloc = volumePickGroupId ? panelGroups.find(g => g.id === volumePickGroupId) : undefined;
    const adj = mode === 'shelf' && volumePickAdjustable && !reloc;
    // İç çekmece bölmesi: hacim seçilir, "Next" sihirbazı açar (ad / rol sorulmaz).
    if (volumePickBay && !reloc) return (
      <PlacementDock icon="drawer-box" kind="Inner drawers" sub="click the volume behind the hinged door — the options come next" defaultName="Inner drawers" showName={false} ready={ready}
        shapeId={shape?.id} confirmLabel="Next" confirmTitle="Use this volume — the options and the preview open" roles={null}
        status={!shape ? noShape : n === 0 ? 'Nothing picked yet' : `Volume ${volumePickIndex + 1} of ${n}`}
        onConfirm={() => { if (ready && shape) confirmVolumePick(shape.id, mode, volumePickCandidates[volumePickIndex]); }} onExit={() => setVolumePickMode(null)} />
    );
    const kind = mode === 'shelf' ? (adj ? 'Adjustable shelf' : 'Shelf') : 'Divider';
    // Raf rolleri araca göre ayrılır: Shelf = sabit raflar (ve kopyaları) · Adjustable shelf = hareketli raflar (ve kopyaları).
    const roleOpts = (() => {
      const r = surfaceRuleOf(mode);
      if (mode !== 'shelf') return { options: r.allowed, auto: r.def };
      const options = r.allowed.filter(t => isAdjustableShelfType(t) === adj);
      const auto = isAdjustableShelfType(r.def) === adj ? r.def : adj ? 'adjustableShelf' : 'fixedShelf';
      return { options: options.length ? options : [auto], auto };
    })();
    const role = placementPanelType && isAdjustableShelfType(placementPanelType) ? placementPanelType : 'adjustableShelf';
    return (
      <PlacementDock icon={mode === 'divider' ? 'divider' : adj ? 'shelf-adj' : 'shelf'} kind={reloc ? `Relocate · ${groupName(reloc)}` : kind}
        sub={reloc ? 'moves the whole group to another volume — count, thicknesses and order stay'
          : mode === 'divider' ? 'an upright panel inside a volume of the body' : adj ? 'rests on shelf pins — holes from the pin row below' : 'a fixed shelf inside a volume of the body'}
        defaultName={kind} showName={!reloc} ready={ready} shapeId={shape?.id} confirmLabel={reloc ? 'Relocate' : 'Place'}
        extra={adj ? <>
          <CmdGroup title="Gaps & pin holes" desc={`gaps from the ${panelTypeLabel(role)} default — this placement only · pin holes: extra holes for moving the shelf later`}>
            <div onClick={stop} className="flex flex-col gap-1.5">
              <ClearanceRow value={{ ...typeClearanceOf(role, panelTypeConfig), ...placementClearance }} onChange={useAppStore.getState().setPlacementClearance}
                title={`Starts from the default of ${panelTypeLabel(role)} (Accessories › Panel rules); changing it here affects only this placement`} />
              <PinRowEditor row={placementPinRow} onChange={useAppStore.getState().setPlacementPinRow} />
            </div>
          </CmdGroup>
        </> : undefined}
        status={!shape ? noShape
          : n === 0 ? (reloc ? 'Nothing picked yet — only panels before this group bound the new volume' : 'Nothing picked yet')
          : `Volume ${volumePickIndex + 1} of ${n} · ${cur?.shape === 'box' ? 'box' : 'shaped'}${cur?.fit ? ' · follows drawn cut-outs' : ''}`}
        roles={reloc ? null : roleOpts}
        onConfirm={() => { if (ready && shape) confirmVolumePick(shape.id, mode, volumePickCandidates[volumePickIndex]); }}
        onExit={() => setVolumePickMode(null)} confirmTitle={reloc ? 'Move the group to this volume' : `Place the ${kind.toLowerCase()}`} />
    );
  };
  const door = () => {
    const n = doorPickCandidates.length, ready = !!shape && n > 0, cur = doorPickCandidates[doorPickIndex];
    const boundN = boundCount(f => !!f.doorBound && !isDoorVf(f));
    return (
      <PlacementDock icon="door" kind="Doors & drawers" sub="covers the opening you click — split it on its card"
        defaultName="Door" ready={ready} confirmTitle="Place the doors / drawers"
        lead={<div className="pt-3"><FieldBox label="Mount"><div className="flex-1 min-w-0"><Segmented height={22} active={doorPickPlacement} onPick={k => setDoorPickPlacement(k as 'outer' | 'inner')} items={[
            { key: 'outer', label: 'Outer', title: 'Outer door — over the reference panels, in front of them' },
            { key: 'inner', label: 'Inner', title: 'Inner (inset) door — between the reference panels, flush with their front' },
          ]} /></div></FieldBox></div>}
        status={!shape ? noShape
          : n === 0 ? (boundN ? `Nothing picked yet · ${boundN} panel${boundN === 1 ? '' : 's'} marked as door reference` : 'Nothing picked yet · no door references — the body edges bound the door')
          : `Area ${doorPickIndex + 1} of ${n} · ${rectTxt(doorPickPlacement === 'inner' ? cur.inner : cur.outer)}${cur.rot ? ' · angled (follows the reference)' : ''}`}
        onConfirm={() => { if (ready && shape) confirmDoorPick(shape.id, doorPickCandidates[doorPickIndex]); }} onExit={() => setDoorPickMode(false)} />
    );
  };
  // ARKALIK (BackService): tıklama hangi yüzden gelse arka yüze taşınır; tip = Nailed / Grooved.
  const back = () => {
    const n = backPickCandidates.length, ready = !!shape && n > 0, cur = backPickCandidates[backPickIndex];
    const boundN = boundCount(f => vfBackBound(f) && !isBackVf(f));
    return (
      <PlacementDock icon="back" kind="Back panel" sub="fills the rear opening of the body you click" defaultName="Back" ready={ready} confirmTitle="Place the back panel"
        lead={<div className="pt-3"><FieldBox label="Mount"><div className="flex-1 min-w-0"><Segmented height={22} active={backPickPlacement} onPick={k => setBackPickPlacement(k as BackPlacement)} items={[
            { key: 'outer', label: BACK_TYPE_LABEL.outer, title: BACK_TYPE_TITLE.outer }, { key: 'inner', label: BACK_TYPE_LABEL.inner, title: BACK_TYPE_TITLE.inner },
          ]} /></div></FieldBox></div>}
        status={!shape ? noShape
          : n === 0 ? (boundN ? `Nothing picked yet · ${boundN} panel${boundN === 1 ? '' : 's'} marked as back reference`
            : 'Nothing picked yet · no back references — the body edges bound the back (rear face: Parameters › Faces)')
          : `Back ${backPickIndex + 1} of ${n} · rear face ${PLINTH_FACING_LABEL[`${['x', 'y', 'z'][cur.axis]}${cur.side > 0 ? '+' : '-'}`]} · ${rectTxt(backPickPlacement === 'inner' ? cur.inner : cur.outer)}`}
        onConfirm={() => { if (ready && shape) confirmBackPick(shape.id, backPickCandidates[backPickIndex]); }} onExit={() => setBackPickMode(false)} />
    );
  };
  // BAZA AYAĞI SETİ (PlinthService): aday hacim yüksekliği komutta (varsayılan 100); tık döner, sağ tık / Place yerleştirir.
  const plinth = () => {
    const n = plinthPickCandidates.length, ready = !!shape && n > 0, cur = plinthPickCandidates[plinthPickIndex];
    const { setPlinthPickPresetId, setPlinthPickLegId } = useAppStore.getState();
    return (
      <PlacementDock icon="plinth" kind="Plinth leg set" sub="legs under the body — they follow its faces" defaultName="Plinth" ready={ready}
        confirmTitle="Place the plinth leg set"
        lead={<div className="pt-3">
          <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.6fr)] gap-x-1" style={QB_CELL_ROW}>
            <FieldBox label="Height" title="Height of the set inside the body (mm), from the floor up — a raised bottom panel also offers the gap under it">
              <QbNum value={clampLegHeight(resolveLeg(plinthPickLegId), plinthPickHeight)} min={legHeightRange(resolveLeg(plinthPickLegId))?.min ?? 1} max={legHeightRange(resolveLeg(plinthPickLegId))?.max} w={40}
                onCommit={v => setPlinthPickHeight(clampLegHeight(resolveLeg(plinthPickLegId), v))} />{unitTxt('mm')}</FieldBox>
            <div className="min-w-0 flex"><LegSelect label="Leg" value={plinthPickLegId} onChange={id => { setPlinthPickLegId(id); const l = resolveLeg(id); if (l) setPlinthPickHeight(legNominalHeight(l)); }} /></div>
          </div>
          <div className="flex min-w-0 pt-1"><LegPresetSelect label="Leg layout" value={plinthPickPresetId} onChange={setPlinthPickPresetId} /></div>
        </div>}
        status={!shape ? noShape
          : n === 0 ? 'Nothing picked yet'
          : `${plinthPickIndex + 1} of ${n} · ${cur.label} · ${fmt1(cur.box.max[0] - cur.box.min[0])} × ${fmt1(cur.box.max[1] - cur.box.min[1])} × ${fmt1(cur.box.max[2] - cur.box.min[2])}`}
        onConfirm={() => { if (ready && shape) confirmPlinthPick(shape.id, plinthPickCandidates[plinthPickIndex], useAppStore.getState().placementName); }}
        onExit={() => setPlinthPickMode(false)} />
    );
  };
  return <>{bayDraft && <BayWizard draft={bayDraft} Stage={bayStage} />}{raycastMode && raycast()}{volumePickMode && volume(volumePickMode)}{doorPickMode && door()}{backPickMode && back()}{plinthPickMode && plinth()}</>;
}

/* ───────────── SATIR PARÇALARI ───────────── */

export const RowDelBtn = ({ title, onClick }: { title: string; onClick: () => void }) => (
  <button onClick={e => { stop(e); onClick(); }} title={title} className={ROW_DEL_CLASS}><Trash2 size={ROW_ICON - 1} strokeWidth={1.9} /></button>
);
/** Üye etiketi "satır.sıra": sıra = üyenin listedeki yeri; listede yoksa geometrik sıra (i). */
export const memberLabel = (label: string, members: VirtualFace[], vfId: string | undefined, i: number) => {
  const mi = members.findIndex(m => m.id === vfId);
  return `${label}.${(mi >= 0 ? mi : i) + 1}`;
};
/* Şema sırası = geometrik sıra (memberVfIds); numara = listedeki sıra (members) — ikisi farklı olabilir. */
export const memberLabels = (label: string, members: VirtualFace[], ids: string[]) => ids.map((id, i) => memberLabel(label, members, id, i));

/* ───────────── KAPAK DERZİ ───────────── */

/** Kapak derzine bağlı raf/dikme rozeti (grup kartı) + bağı çözme düğmesi. */
export function DoorBondBadge({ g, onUnbind }: { g: PanelGroup; onUnbind: () => void }) {
  const b = g.doorBond;
  if (!b) return null;
  const how = b.align === 'center' ? 'Half overlay — centered on the joint'
    : b.align === 'min' ? 'Full overlay of the lower / left door' : 'Full overlay of the upper / right door';
  return (
    <span className="shrink-0 h-[28px] pl-2 pr-1 inline-flex items-center gap-1 rounded-[7px] bg-[#fff4ec] ring-1 ring-orange-200 text-[10.5px] font-semibold text-[#c2410c]"
      title={`Bound to a door joint (${how}): this ${g.kind} follows the doors — when the door sizes change it moves with the joint. `
        + 'Editing its gap here moves the door joint instead. Unbind to free it (it stays where it is).'}>
      <DoorClosed size={12} strokeWidth={2} /><span>Door joint</span>
      <button type="button" onClick={e => { stop(e); onUnbind(); }}
        title="Unbind from the door joint — the panel stays where it is (to delete the panel use the trash button in the row header, or Remove in the door card)"
        className="w-[18px] h-[18px] rounded-md flex items-center justify-center text-orange-500 hover:bg-orange-100 hover:text-orange-800 transition-colors">
        <Unlink size={11} strokeWidth={2.2} />
      </button>
    </span>
  );
}

/** Kapak kartı "Add between" bölümü: iki kapağın / çekmecenin arasındaki derzin arkasına DİKME (yan yana ikisinin arasına) ya da RAF (üst üste
 *  ikisinin arasına) ekleme kipi — yalnız dış kapakta. İki kart: resim (BetweenArt: iki kapak + aradaki panel) · ad · tek satır açıklama.
 *  (Çekmece buradan eklenmez: tipi Drawer olan kapağın üstündeki rozete tıklanır.) */
export function JointPanelBar({ outer, pick, joints, added, freeParts, onToggle }: {
  outer: boolean; pick: Ax | null; joints: Record<Ax, number>; added: number; freeParts: number; onToggle: (ax: Ax) => void;
}) {
  const what = (ax: Ax) => (ax === 'u' ? 'divider' : 'shelf');
  const dir = (ax: Ax) => (ax === 'u' ? 'upright' : 'level');
  const pair = (ax: Ax) => (ax === 'u' ? 'side by side' : 'stacked');
  const usable = (ax: Ax) => outer && joints[ax] > 0;
  const sub = (ax: Ax) => (!outer ? 'outer mount only' : joints[ax] ? (ax === 'u' ? 'between left and right' : 'between upper and lower') : `needs two ${pair(ax)}`);
  const title = (ax: Ax) => (!outer ? `Add a ${what(ax)} between two doors — outer mount only (inner doors sit between the panels).`
    : joints[ax] ? `Add a ${what(ax)} between two ${pair(ax)} doors or drawers: click a gap in the drawing below (${joints[ax]} available). `
      + `The ${what(ax)} is created behind that gap, listed after this row, and follows the gap when the doors change.`
    : `No two pieces ${pair(ax)} yet — set "${ax === 'u' ? 'Vertical split' : 'Horizontal split'}" to 2 or more in Layout first.`);
  const rm = added ? ' · ✕ Remove to delete' : '';
  return (
    <div className="mb-1.5">
      <SectionHead label="Add between" rule={false} hint="a panel behind the gap of two doors or drawers" className="px-0.5 pt-1 pb-1" />
      <div className="grid grid-cols-2 gap-1" style={{ fontFamily: UI_FONT }}>
        {(['u', 'v'] as Ax[]).map(ax => {
          const on = pick === ax, ok = usable(ax);
          return (
            <button key={ax} type="button" data-between={what(ax)} aria-pressed={on} title={title(ax)} onClick={e => { stop(e); onToggle(ax); }}
              className={`h-[42px] min-w-0 flex items-center gap-2.5 pl-2.5 pr-2 rounded-[7px] ring-1 text-left outline-none transition-[background-color,color,box-shadow] duration-150 ${
                on ? 'bg-[#fff4ec] ring-orange-300 text-[#9a3412]'
                  : ok ? 'bg-white ring-[#e3ddd4] text-stone-600 hover:bg-[#f6f3ee] hover:ring-[#cfc7bc] hover:text-stone-900'
                    : 'bg-[#faf8f5] ring-[#ece7e0] text-stone-400 hover:ring-[#d9d2c8]'}`}>
              <BetweenArt axis={ax} accent={ok || on ? undefined : null} />
              <span className="min-w-0 flex-1 flex flex-col gap-[3px]">
                <span className="truncate text-[11.5px] font-semibold leading-none tracking-[0.01em]">{ax === 'u' ? 'Divider' : 'Shelf'}</span>
                <span className={`truncate text-[10.5px] font-normal leading-none ${on ? 'text-orange-700/80' : 'text-[#a39b91]'}`}>{sub(ax)}</span>
              </span>
              {on ? <X size={12} strokeWidth={2.2} className="shrink-0 opacity-70" /> : ok && <Plus size={12} strokeWidth={2.2} className="shrink-0 text-stone-400" />}
            </button>
          );
        })}
      </div>
      {pick && (
        <div className="mt-1 flex">
          <DockStatus ready={outer && freeParts > 0}
            text={!outer ? 'Outer mount only'
              : !joints[pick] ? `No two pieces ${pair(pick)} — split in Layout first`
              : freeParts ? `Click a highlighted gap below to add the ${what(pick)} (Shift: all)${rm}`
              : `Every ${dir(pick)} gap already has a ${what(pick)}${rm}`}
            title={'The highlighted gaps between doors are the places you can put the panel — a gap crossed by a divider / shelf is split into parts, '
              + 'each part takes its own panel (its own row in the list). A panel already added between doors shows ✕ Remove. Esc cancels.'} />
        </div>
      )}
    </div>
  );
}

/* ───────────── ŞEMA BÖLGE SEÇİMİ (kapak / arkalık) ───────────── */

export type NodeSel = { id: string; nodes: string[] } | null;
/** Verilen düğümlerin yaprak id'leri (sırayla; tekrar edebilir). */
export const leafIdsUnder = (tree: TreeNode, ids: string[]) =>
  ids.flatMap(id => { const n = findNode(tree, id); return n ? treeLeaves(n).map(l => l.id) : []; });

/** Kapak ve arkalık kartının ortak bölge seçimi + bölmesi; yalnız ağaç, servis ve adlar farklı (`whole` / `one`: tüm alan / tek parça). */
export function regionTools<N extends TreeNode>(o: {
  gid: string; tree: N; sel: NodeSel; setSel: (s: NodeSel) => void; depthOf: (id: string) => number | undefined;
  split: (gid: string, nodeId: string, ax: Ax, n: number) => string | null; splitAt: (gid: string, vfId: string) => string[];
  live: () => N | undefined; endRefPick: () => void; whole: string; one: string;
}) {
  const { gid, tree, setSel } = o;
  const picked = o.sel?.id === gid ? o.sel.nodes.filter(id => !!findNode(tree, id)) : [];
  const primaryId = picked[picked.length - 1] as string | undefined;
  const primary = primaryId ? findNode(tree, primaryId) : null;
  const splitNode = primary ?? tree;
  const scope = picked.length ? picked : [tree.id];
  const select = (ids: string[]) => setSel(ids.length ? { id: gid, nodes: ids } : null);
  const regionName = !primary ? o.whole
    : primary.kind === 'leaf' ? o.one : `the selected region (${primary.axis === 'u' ? 'V' : 'H'} ×${primary.children.length})`;
  return {
    picked, splitNode, scope, select, regionName,
    countOf: (ax: Ax) => (splitNode.kind === 'split' && splitNode.axis === ax ? splitNode.children.length : 1),
    // Sonuç bölge seçili kalır (ardışık ayar).
    setCount: (ax: Ax, n: number) => select(scope.map(id => o.split(gid, id, ax, n)).filter((x): x is string => !!x)),
    countTitle: (ax: Ax) => `${ax === 'u' ? 'Split V — pieces side by side' : 'Split H — pieces stacked'} in ${regionName}. `
      + `Type or step the number of pieces (1 = not split on this axis). ${splitNode.kind === 'split' && splitNode.axis !== ax
        ? 'This region is already split the other way: splitting here keeps that split in every new piece (e.g. V ×2 then H ×2 = 2 rows × 2 columns).' : ''}`
      + (picked.length > 1 ? ` Applies to ${picked.length} selected regions.` : ''),
    // Seçili düğüm yoldaysa bir seviye iner; yaprak tekrar tıklanırsa seçim kalkar; yolda değilse kök. Shift: aynı derinlikte çoklu seçim.
    onPathClick: (path: string[], additive: boolean) => {
      if (!path.length) return;
      if (!additive) {
        const i = primaryId ? path.indexOf(primaryId) : -1;
        setSel(i < 0 ? { id: gid, nodes: [path[0]] } : i >= path.length - 1 ? null : { id: gid, nodes: [path[i + 1]] });
        return;
      }
      const depth = primaryId ? (o.depthOf(primaryId) ?? path.length - 1) : path.length - 1;
      const node = path[Math.min(depth, path.length - 1)];
      select(picked.includes(node) ? picked.filter(x => x !== node) : [...picked, node]);
    },
    onRefPick: (vfId: string) => { const ids = o.splitAt(gid, vfId); if (ids.length) { o.endRefPick(); setSel({ id: gid, nodes: ids }); } },
    // Sonradan konan sınır levhası: levhanın ortasından bölünür (Half) ve sol/üst parça seçilir → aynı rozet Full/Half/None döner.
    onSplitAtPanel: (vfId: string) => {
      const ids = o.splitAt(gid, vfId);
      if (!ids.length) return;
      const live = o.live();
      const sp = live ? findNode(live, ids[0]) : null;
      const leafId = sp && sp.kind === 'split' ? sp.children[0]?.id : undefined;
      useAppStore.getState().setSelectedPanelRow(null);
      setSel({ id: gid, nodes: leafId ? [leafId] : ids });
    },
  };
}

// ════════════════════════════════════════════ 4. PANEL LİSTESİ VE KARTLAR ════════════════════════════════════════════
/* PANEL EDİTÖRÜ — sol çubuktaki parça listesi, satır önizlemesi ve liste durumu; mantık servislere delege, burada yalnız arayüz durumu. */

/* 3B KOMUTU (KENAR ÇUBUĞU STANDARDI → CommandPanel): Extrude · Dimensions edit · Move · Rotate · Sketch · Volume açıkken kenar çubuğunun
   başında aynı başlık — ne · hangi parça · adımlar + şimdi ne yapılacak (sahnenin yayınladığı yönerge, durum çubuğuyla aynı) · [✓ Done].
   Değişiklikler sahnede anında uygulanır: Done yalnız aracı kapatır; Esc bir adım geri alır (sahne). */
function SceneCommandDock() {
  const s = useStoreFields('sceneExtrudePanelId', 'sceneExtrudePlane', 'faceExtrudeMode', 'faceExtrudeCavityGroupId', 'faceExtrudePlinthId', 'panelMoveMode',
    'panelMoveTargetPanelId', 'panelRotateMode', 'panelRotateTargetPanelId', 'sceneExStatus', 'shapes', 'panelGroups', 'virtualFaces');
  const sketchId = useSketch(st => st.isolate?.targetId ?? null);
  const st = useAppStore.getState();
  const nameOf = (id: string | null | undefined) => {
    const p = shapeById(id, s.shapes), vf = p ? vfOfPanel(p, s.virtualFaces) : undefined;
    return vf ? panelNameOf(vf) : 'the panel';
  };
  const sketchPanel = sketchId ? shapeById(sketchId, s.shapes) : undefined;
  const cmd: { kind: string; icon: LucideIcon; sub: string; exit: () => void; hint: string } | null =
    sketchPanel?.type === 'panel' ? { kind: 'Sketch', icon: PenLine, sub: `drawing on ${nameOf(sketchPanel.id)}`, exit: () => { void exitFace(); },
      hint: 'Draw on the face — the drawing tools are in the Sketch panel on the right; cut it out or give the panel that shape there' }
    : s.sceneExtrudePanelId ? { kind: s.sceneExtrudePlane ? 'Dimensions edit' : 'Extrude', icon: s.sceneExtrudePlane ? Ruler : MoveVertical,
      sub: `${nameOf(s.sceneExtrudePanelId)} — arrows on its edges in the 3D view`, exit: () => { st.setFaceExtrudeMode(false); st.setSceneExtrudePanelId(null); },
      hint: 'Click an arrow on an edge of the panel in the 3D view, then type the value' }
    : s.faceExtrudeMode && s.faceExtrudeCavityGroupId ? { kind: 'Volume', icon: Box,
      sub: `of ${(() => { const g = s.panelGroups.find(x => x.id === s.faceExtrudeCavityGroupId); return g ? groupName(g) : 'the group'; })()} — arrows on its faces`,
      exit: () => st.setFaceExtrudeMode(false), hint: 'Click an arrow on a face of the volume in the 3D view, then type the value' }
    : s.faceExtrudeMode && s.faceExtrudePlinthId ? { kind: 'Volume', icon: Box, sub: 'of the plinth leg set — arrows on its faces', exit: () => st.setFaceExtrudeMode(false),
      hint: 'Click an arrow on a face of the set in the 3D view, then type the value' }
    : s.panelMoveMode ? { kind: 'Move', icon: Move, sub: `${nameOf(s.panelMoveTargetPanelId)} — arrows and corner points in the 3D view`,
      exit: () => { st.setPanelMoveAxis(null); st.setPanelMoveMode(false); }, hint: 'Click an arrow to move along it, or a corner point to move by reference' }
    : s.panelRotateMode ? { kind: 'Rotate', icon: RotateCw, sub: `${nameOf(s.panelRotateTargetPanelId)} — pivot points and rings in the 3D view`,
      exit: () => { st.setPanelRotateAxis(null); st.setPanelRotateMode(false); }, hint: 'Click the point the panel turns around' }
    : null;
  if (!cmd) return null;
  const guide = s.sceneExStatus ?? { label: cmd.kind, type: null, text: cmd.hint, keys: [{ k: 'Esc', t: 'step back' }] };
  return (
    <CommandPanel sticky data={`scene-${cmd.kind}`} icon={<cmd.icon size={17} strokeWidth={2} />} kind={cmd.kind} sub={cmd.sub} guide={guide}
      primary={{ label: 'Done', onClick: cmd.exit, title: 'Finish — changes are already applied in the 3D view (Esc steps back one step)' }} />
  );
}
/** Gezinti kökü: gövdenin ölçüsüyle ("Body 600 × 720 × 560"). */
const bodyLabel = (s: Shape) => {
  const p = s.parameters ?? {};
  return p.width && p.height && p.depth ? `Body ${fmt1(p.width)} × ${fmt1(p.height)} × ${fmt1(p.depth)}` : 'Body';
};
/** PARÇA LİSTESİ BAŞLIĞI: yalnız ad + adet (satır araçlarının anlamı kendi ipuçlarında). */
/** Listenin BAŞLIK SATIRI: solda "Parts N", sağda SÜTUN ADLARI — Size (ölçü yazısı; dar çubukta yok) · Fit · Door · Back · Turn; her ad kendi
 *  araç sütununun tam üstünde, ipucunda ne işe yaradığı. Liste kayarken üstte yapışık kalır. */
function PartsHead({ count }: { count: number }) {
  return (
    <div data-parts-head className="yago-list-head pl-1 pr-[5px] pt-1.5 pb-1.5 flex items-center" style={{ fontFamily: UI_FONT }}>
      <span className="flex items-center gap-2" title="Earlier parts press later ones — drag the ⋮⋮ grip to change the order">
        <span className="yago-section">Parts</span><span className="text-[10.5px] font-medium tabular-nums text-[#a39b91]">{count}</span>
      </span>
      <span className="flex-1" />
      <span className="yago-list-cap yago-row-dims text-right" style={{ width: ROW_INFO_W, marginRight: 4 }} title="Size of the part: length × width × thickness (mm)">Size</span>
      <span className="flex items-center gap-[1px]" data-list-caps>
        {ROW_TOOLS.map(t => <span key={t.key} data-list-cap={t.key} className="yago-list-cap text-center" style={{ width: ROW_TOOL_W }} title={t.title}>{t.label}</span>)}
        <span style={{ width: 2 * 22 + 1 }} />
      </span>
    </div>
  );
}
/** Parça listesindeki satır sayısı: grup / kapak / arkalık / baza seti tek satır, hızlı gövdenin Body satırı dahil. */
const partRowCount = (shape: Shape, vfs: VirtualFace[]) => {
  const own = vfs.filter(vf => vf.shapeId === shape.id);
  const keys = new Set(own.map(vf => (vf.plinthId ? `p-${vf.plinthId}` : vf.groupId || vf.doorGroupId || vf.backGroupId || vf.id)));
  return keys.size + (quickBodyVfsOf(shape.id, own).length && quickBodyOf(shape) ? 1 : 0);
};
/** Odaklanan satırın kırıntı adı ("3 · Left side"). */
const rowNavLabel = (num: string, name: string) => `${num} · ${name}`;

/* Sıralama tutamacı imleci: tarayıcının beyaz grab eli kemik zeminde kayboluyor → koyu dolgulu özel imleç. */
const GRIP_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'>" +
  "<path d='M12 1.8 L15.8 5.6 H13.3 V10.7 H18.4 V8.2 L22.2 12 L18.4 15.8 V13.3 H13.3 V18.4 H15.8 L12 22.2 L8.2 18.4 H10.7 V13.3 H5.6 V15.8 " +
  "L1.8 12 L5.6 8.2 V10.7 H10.7 V5.6 H8.2 Z' fill='#292524' stroke='#ffffff' stroke-width='1.4' stroke-linejoin='round'/></svg>"
)}") 12 12, move`;

type VfOpts = { member?: boolean; group?: PanelGroup; door?: DoorGroup; back?: BackGroup };
type BackField = 't' | 'setback' | 'gf' | 'gb' | 'gd';
const GROOVE_KEY = { gf: 'front', gb: 'back', gd: 'depth' } as const;

/** Seçili satır bir VF satırıysa ('vf-<id>') VF id'si. */
const rowVfId = (row: number | string | null) => (typeof row === 'string' && row.startsWith('vf-') ? row.slice(3) : null);
/** Kertik satırının anahtarı (selectedPanelRow): gövde + mekândaki kolon / kiriş kimliği. */
const notchRowKey = (sid: string, id: string) => `notch-${sid}-${id}`;
/** VF'nin grubu (raf/dikme · kapak · arkalık). */
const groupOf = (vf: VirtualFace | undefined) => vf?.groupId || vf?.doorGroupId || vf?.backGroupId;
const missing = (id: string | null, list: Array<{ id: string }>) => !!id && !list.some(g => g.id === id);
/** Normalin baskın ekseni (0 / 1 / 2). */
const domAxis = (n: number[]) => { const a = n.map(Math.abs); return a.indexOf(Math.max(...a)); };

/** Anahtarlı satırı görünür alana kaydırır (render sonrası 60 ms). */
function useScrollIntoView(rows: React.MutableRefObject<Map<number | string, HTMLDivElement>>, key: number | string | null) {
  useEffect(() => {
    if (key === null) return;
    const t = window.setTimeout(() => rows.current.get(key)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
    return () => window.clearTimeout(t);
  }, [key]);
}

export function AssemblyPanel({ drawerStep: DrawerStep, hingeStep: HingeStep, hangerStep: HangerStep, bayStage, notchStage, quickStage }: {
  /** Kapak kartının çekmece adımı (Accessories.DrawerDoorStep): şemayı sarar, kartın sağında çekmece panelini açar. Döngüsel içe aktarma olmasın diye dışarıdan verilir. */
  drawerStep?: React.ComponentType<{ group: DoorGroup; label?: string; children: React.ReactNode }>;
  /** Kapak kartının menteşe adımı (Hinges.HingeDoorStep): şemanın üstüne menteşe şeridini koyar, kartın sağında menteşe panelini açar. */
  hingeStep?: React.ComponentType<{ group: DoorGroup; label?: string; leafIds?: string[]; children: React.ReactNode }>;
  /** Arkalık kartının askı adımı (Hinges.HangerBackStep): kartın başına "Hang" şeridini koyar, kartın sağında askı panelini açar. */
  hangerStep?: React.ComponentType<{ group: BackGroup; label?: string }>;
  /** İç çekmece sihirbazının 3B sahnesi (Accessories.BayStage). */
  bayStage?: BayStageComponent;
  /** Kertik kartının 3B sahnesi (Accessories.NotchStage). */
  notchStage?: NotchStageComponent;
  /** Hızlı gövdenin 3B sahnesi (Accessories.QuickBodyStage). */
  quickStage?: QuickStageComponent;
} = {}) {
  const {
    selectedShapeId, shapes, selectedPanelRow, panelPick, virtualFaces, panelGroups, selectedPanelGroupId, volumePickMode, volumePickGroupId,
    faceExtrudeMode, faceExtrudeTargetPanelId, faceExtrudeCavityGroupId,
    panelMoveMode, panelMoveTargetPanelId, panelRotateMode, panelRotateTargetPanelId,
    doorGroups, selectedDoorGroupId, doorRefPickGroupId, backGroups, selectedBackGroupId, backRefPickGroupId, quickBodyMode, quickBodyConfig, quickBodyBusy,
    plinthSets, faceExtrudePlinthId, raycastMode, doorPickMode, backPickMode, plinthPickMode, sceneExtrudePanelId, sceneExtrudePlane,
  } = useStoreFields(
    'selectedShapeId', 'shapes', 'selectedPanelRow', 'panelPick', 'virtualFaces', 'panelGroups', 'selectedPanelGroupId', 'volumePickMode', 'volumePickGroupId',
    'faceExtrudeMode', 'faceExtrudeTargetPanelId', 'faceExtrudeCavityGroupId',
    'panelMoveMode', 'panelMoveTargetPanelId', 'panelRotateMode', 'panelRotateTargetPanelId',
    'doorGroups', 'selectedDoorGroupId', 'doorRefPickGroupId', 'backGroups', 'selectedBackGroupId', 'backRefPickGroupId', 'quickBodyMode', 'quickBodyConfig',
    'quickBodyBusy', 'plinthSets', 'faceExtrudePlinthId', 'raycastMode', 'doorPickMode', 'backPickMode', 'plinthPickMode', 'sceneExtrudePanelId', 'sceneExtrudePlane',
  );
  // Çekmece paneli kapak kartının yanında açılır (çekmece kapağının rozetiyle): gövde değişir, kapak grubu silinir ya da başka kapak kartına
  // geçilirse kapanır. Kartın içinde çalışmak (bölge seçmek, boşluk yazmak, üye satırı açmak) paneli kapatmaz.
  const { drawerFit, drawerUnits, drawerSampleBusy, bayDraft: bayEditing } = useStoreFields('drawerFit', 'drawerUnits', 'drawerSampleBusy', 'bayDraft');
  useStoreFields('drawerRails', 'drawerBoxes');   // rozetlerdeki ray boyu bunlara bağlı
  useEffect(() => {
    if (drawerFit && (selectedShapeId !== drawerFit.shapeId || !doorGroups.some(g => g.id === drawerFit.groupId) || (selectedDoorGroupId && selectedDoorGroupId !== drawerFit.groupId)))
      useAppStore.getState().setDrawerFit(null);
  }, [drawerFit, selectedDoorGroupId, selectedShapeId, doorGroups]);
  // Menteşe paneli de kapak kartının yanında açılır ("Hinges" şeridi): aynı koşullarda kapanır. Şemadaki menteşe noktaları kütüphaneye bağlı.
  const { hingeFit } = useStoreFields('hingeFit', 'hinges', 'hingeSets');
  useStoreFields('handles', 'handlePlaces', 'accessoryModels');   // kapak şemasındaki kulplar ve kulp noktaları bunlara bağlı
  useEffect(() => {
    if (hingeFit && (selectedShapeId !== hingeFit.shapeId || !doorGroups.some(g => g.id === hingeFit.groupId) || (selectedDoorGroupId && selectedDoorGroupId !== hingeFit.groupId)))
      useAppStore.getState().setHingeFit(null);
  }, [hingeFit, selectedDoorGroupId, selectedShapeId, doorGroups]);
  // Askı paneli arkalık kartının yanında açılır ("Hang" şeridi): gövde / kart değişince kapanır.
  const { hangerFit } = useStoreFields('hangerFit');
  useEffect(() => {
    if (hangerFit && (selectedShapeId !== hangerFit.shapeId || !backGroups.some(g => g.id === hangerFit.groupId) || (selectedBackGroupId && selectedBackGroupId !== hangerFit.groupId)))
      useAppStore.getState().setHangerFit(null);
  }, [hangerFit, selectedBackGroupId, selectedShapeId, backGroups]);
  // Roller (ad = rol, satırdaki rol listesi) kütüphaneden okunur: rol kopyası eklenince / adı değişince / yüzey varsayılanı değişince liste yenilensin.
  useStoreFields('panelTypeConfig');
  // Eylemler sabittir (store kurulurken tanımlanır) → abonelik gerekmez.
  const {
    updateShape, deleteShape, setSelectedPanelRow, updateVirtualFace, deleteVirtualFace, reorderVirtualFaceGroup, updatePanelGroup,
    setFaceExtrudeMode, setFaceExtrudeTargetPanelId, setFaceExtrudeSelectedFace, setFaceExtrudeRefCandidate,
    setPanelMoveMode, setPanelMoveTargetPanelId, setPanelMoveAxis, setPanelRotateMode, setPanelRotateTargetPanelId, setPanelRotateAxis,
    setSelectedPanelGroupId, setVolumePickMode, setSelectedDoorGroupId, setDoorRefPickGroupId, setDoorPickMode,
    setSelectedBackGroupId, setBackRefPickGroupId, setBackPickMode, setQuickBodyMode, setQuickBodyConfig, setQuickBodyBusy,
  } = useAppStore.getState();

  // Şema bölge seçimi (düğüm id'leri): her tık bir seviye iner; üye/3B seçimiyle bağı YOK.
  const [doorNodeSel, setDoorNodeSel] = useState<NodeSel>(null);
  const [doorSplitMode, setDoorSplitMode] = useState<{ id: string; mode: 'count' | 'spacing' } | null>(null);
  const [doorAddPick, setDoorAddPick] = useState<{ id: string; axis: 'u' | 'v' } | null>(null);
  // Arkalık kartı: şema bölge seçimi (Panel ref modu store'da: backRefPickGroupId).
  const [backNodeSel, setBackNodeSel] = useState<NodeSel>(null);
  /** Kenar bollaştırma kapsamı: seçili kenarın (sınır / derz paneli VF'si) kendi kanal payı düzenlenir; null → grup değeri. */
  const [backClearEdge, setBackClearEdge] = useState<{ id: string; vfId: string } | null>(null);
  /** Görsel ipucu: arkalık kartında üzerine gelinen / odaklanan değer (kesit diyagramı + şema vurgusu). */
  const [backHint, setBackHint] = useState<{ id: string; key: string } | null>(null);
  /** Kalıcı Legs satırının plan diyagramı ipucu. */
  const [legsHint, setLegsHint] = useState<string | null>(null);
  /** Body satırı: gövdede saklı hızlı gövde ayarlarının düzenleme taslağı (satır kapanınca / ✓ sonrası düşer → saklı ayar görünür). */
  const [quickDraft, setQuickDraft] = useState<{ sid: string; cfg: QuickBodyConfig } | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [armedRowKey, setArmedRowKey] = useState<string | null>(null);
  /** Kart alanlarının yerel metin taslağı; anahtar = grup id : alan (: kenar kapsamı). */
  const [fieldDraft, setFieldDraft] = useState<{ key: string; v: string } | null>(null);
  // Tek açık kart: seçilen satırın kartı açılır, diğerleri kapanır; üye editörü kapanınca grup kartı açık kalır.
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  /** Yerleştirme komutu açıkken parça listesi görünsün mü (varsayılan katlı; oturum boyunca hatırlanır). */
  const [partsInCmd, setPartsInCmd] = useState(false);
  const [stepEdit, setStepEdit] = useState<StepEdit>(null);
  const draftIso = useSketch(st => st.isolate);   // çizim yüzü bu gövdenin bir paneliyse o panelin Sketch düğmesi etkin görünür
  const rowRefs = useRef<Map<number | string, HTMLDivElement>>(new Map());
  const rowKeysRef = useRef<{ sid: string | null; keys: Set<string> } | null>(null);

  // Şemada seçili parçalar 3B'de vurgulanır (store.backFocusVfIds); tüm alan seçiliyse ya da seçim yoksa boş → grup vurgusu.
  useEffect(() => {
    const st = useAppStore.getState();
    const g = backNodeSel ? backGroups.find(x => x.id === backNodeSel.id) : undefined;
    if (!g || !backNodeSel || selectedBackGroupId !== g.id) { st.setBackFocusVfIds([]); return; }
    const leaves = backLeaves(g.tree).map(l => l.id);
    const want = new Set(leafIdsUnder(g.tree, backNodeSel.nodes));
    const ids = leaves.flatMap((id, i) => (want.has(id) && g.memberVfIds[i] ? [g.memberVfIds[i]] : []));
    st.setBackFocusVfIds(ids.length === leaves.length ? [] : ids);
  }, [backNodeSel, backGroups, selectedBackGroupId]);

  const openCard = (id: string) => setOpenCardId(id);
  /** Store'daki grup seçimlerinden (raf/dikme · kapak · arkalık) koşulu tutanı düşürür; çağrı sırası sabit. */
  const dropGroupSel = (drop: (id: string, groups: Array<{ id: string; shapeId: string }>) => boolean) => {
    const st = useAppStore.getState();
    if (st.selectedPanelGroupId && drop(st.selectedPanelGroupId, st.panelGroups)) setSelectedPanelGroupId(null);
    if (st.selectedDoorGroupId && drop(st.selectedDoorGroupId, st.doorGroups)) setSelectedDoorGroupId(null);
    if (st.selectedBackGroupId && drop(st.selectedBackGroupId, st.backGroups)) setSelectedBackGroupId(null);
  };
  const dropRefPick = (drop: (id: string) => boolean) => {
    const st = useAppStore.getState();
    if (st.doorRefPickGroupId && drop(st.doorRefPickGroupId)) setDoorRefPickGroupId(null);
    if (st.backRefPickGroupId && drop(st.backRefPickGroupId)) setBackRefPickGroupId(null);
  };
  const closeCard = (id: string, memberIds: string[]) => {
    setOpenCardId(cur => (cur === id ? null : cur));
    dropGroupSel(x => x === id);
    const row = rowVfId(useAppStore.getState().selectedPanelRow);
    if (row && memberIds.includes(row)) setSelectedPanelRow(null);
    dropRefPick(x => x === id);
    const off = <T extends { id: string } | null>(p: T) => (p?.id === id ? null : p);
    setDoorNodeSel(off); setDoorAddPick(off); setBackNodeSel(off);
  };

  const selectedShape = shapeById(selectedShapeId, shapes);
  const selVf = rowVfId(selectedPanelRow);
  const vfById = (id: string | null | undefined) => virtualFaces.find(f => f.id === id);
  const activePanelId = useMemo(() => {
    if (!selectedShape || selectedPanelRow === null) return null;
    if (typeof selectedPanelRow === 'number') {
      return childPanelsOf(selectedShape.id, shapes).find(s => s.parameters?.faceIndex === selectedPanelRow)?.id || null;
    }
    return panelOfVf(rowVfId(selectedPanelRow) ?? undefined, shapes)?.id || null;
  }, [selectedShape, selectedPanelRow, shapes]);
  const activePanel = shapeById(activePanelId, shapes);
  const activeDims = panelDims(activePanel);

  useEffect(() => {
    // Seçimin kartı açılır (akordeon); grup dışı bir satır (gövde paneli · Body · baza seti) seçilince grup kartları kapanır.
    if (panelPick) { setOpenCardId(null); return; }   // sahnede parçalar geziliyor: liste açık kalır
    const gid = groupOf(vfById(selVf)) || selectedPanelGroupId || selectedDoorGroupId || selectedBackGroupId || null;
    if (gid) setOpenCardId(gid);
    else if (selectedPanelRow !== null) setOpenCardId(null);
  }, [selectedPanelRow, selectedPanelGroupId, selectedDoorGroupId, selectedBackGroupId, virtualFaces, !panelPick]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Kapak / arkalık kartından TÜMDEN çıkılınca (kart kapandı, başka satır / araç açıldı) şemadaki parça seçimi düşer; kart açıkken kalır.
  // Yoksa seçim gizlice saklanır, kart yeniden açılınca eski parça seçili gelirdi.
  const selVfGroup = groupOf(vfById(selVf)) || null;
  useEffect(() => {
    const live = new Set([openCardId, selVfGroup, selectedDoorGroupId, selectedBackGroupId].filter(Boolean));
    const drop = (p: NodeSel) => (p && !live.has(p.id) ? null : p);
    setDoorNodeSel(drop); setBackNodeSel(drop);
  }, [openCardId, selVfGroup, selectedDoorGroupId, selectedBackGroupId]);
  // YERLEŞTİRME ARACI AÇILINCA (panel · raf · dikme · kapak · arkalık · baza · hızlı gövde) açık kart / seçim kapanır: yalnız şerit görünür.
  const bayOpen = useAppStore(st => !!st.bayDraft);
  const pickActive = raycastMode || (!!volumePickMode && !volumePickGroupId) || doorPickMode || backPickMode || plinthPickMode || quickBodyMode || bayOpen;
  // KERTİK: seçili gövdede YENİ bir kertik oluşunca (dolap kolona / kirişe girdi) kartı bir kez kendiliğinden açılır — birleşim seçenekleri o an
  // sorulur. Yalnız bu sekme görünürken ve açık bir komut yokken; mekân çizilirken (Space paneli) açılmaz, satır listede bekler.
  const notchIdKey = useMemo(() => notchesOf(selectedShape).map(n => n.id).join('|'), [selectedShape]);
  const notchSeen = useRef<{ sid: string | null; ids: string }>({ sid: null, ids: '' });
  useEffect(() => {
    const was = notchSeen.current;
    notchSeen.current = { sid: selectedShapeId, ids: notchIdKey };
    if (was.sid !== selectedShapeId || !selectedShapeId || !notchIdKey) return;
    const old = new Set(was.ids.split('|')), fresh = notchIdKey.split('|').find(id => !old.has(id));
    const nav = useSidebarNav.getState();
    if (!fresh || pickActive || !nav.visible || nav.tab !== 'assembly' || useSketch.getState().spaceOpen) return;
    dropGroupSel(() => true); setOpenCardId(null); setQuickDraft(null);
    setSelectedPanelRow(notchRowKey(selectedShapeId, fresh), selectedShapeId);
  }, [notchIdKey, selectedShapeId]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pickActive) return;
    if (useAppStore.getState().selectedPanelRow !== null) setSelectedPanelRow(null);
    dropGroupSel(() => true);
    setOpenCardId(null);
  }, [pickActive]);

  // Yeni panel / grup yerleşince öteki satırların önizlemeleri kapanır (anahtar = grup id ya da VF id). Yeni kapak / arkalık seçili gelir.
  useEffect(() => {
    const keyOf = (vf: VirtualFace) => groupOf(vf) || vf.id;
    const keys = new Set(virtualFaces.filter(vf => vf.shapeId === selectedShapeId).map(keyOf));
    const prev = rowKeysRef.current;
    rowKeysRef.current = { sid: selectedShapeId, keys };
    if (!prev || prev.sid !== selectedShapeId) return;
    const fresh = new Set([...keys].filter(k => !prev.keys.has(k)));
    if (!fresh.size) return;
    const st = useAppStore.getState();
    // Kapaktan eklenen raf / dikme: kapak kartı açık kalır, yeni gruplar arka planda listeye girer.
    const addedFrom = (id: string) => [...fresh].every(k => st.panelGroups.some(pg => pg.id === k && pg.doorBond?.doorGroupId === id));
    setOpenCardId(cur => (cur && (fresh.has(cur) || addedFrom(cur)) ? cur : null));
    // Body / Notch satırı açıkken yeniden kurulan parçalar "yeni" sayılmaz (satır açık kalır).
    if (st.selectedPanelRow !== null && !/^(quick|notch)-/.test(String(st.selectedPanelRow))) {
      const row = String(st.selectedPanelRow);
      // Baza seti satırı: yer tutucu VF'si yeni ise (set az önce yerleşti) seçim kalır.
      const vf = row.startsWith('plinth-') ? st.virtualFaces.find(f => f.plinthId === row.slice('plinth-'.length)) : st.virtualFaces.find(f => f.id === rowVfId(st.selectedPanelRow));
      if (!vf || !fresh.has(keyOf(vf))) setSelectedPanelRow(null);
    }
    const stale = (id: string) => !fresh.has(id) && !addedFrom(id);
    dropGroupSel(stale); dropRefPick(stale);
    const keep = <T extends { id: string } | null>(p: T) => (p && stale(p.id) ? null : p);
    setDoorNodeSel(keep); setDoorAddPick(keep); setBackNodeSel(keep); setBackClearEdge(keep);
  }, [virtualFaces, selectedShapeId]);

  useEffect(() => {
    if (selectedShapeId !== useAppStore.getState().selectedPanelRowParentId) setSelectedPanelRow(null);
    dropGroupSel((id, groups) => !groups.some(g => g.id === id && g.shapeId === selectedShapeId));
    const st = useAppStore.getState();
    if (st.volumePickMode) setVolumePickMode(null);
    if (st.doorPickMode) setDoorPickMode(false);
    if (st.backPickMode) setBackPickMode(false);
    if (st.plinthPickMode) st.setPlinthPickMode(false);
    if (st.quickBodyMode) setQuickBodyMode(false);
    setOpenCardId(null);
  }, [selectedShapeId]);
  // Hızlı gövde açılınca saklı ayarlar taslağa yüklenir; paneller yerleşmişse yapılandırma Body satırından.
  useEffect(() => {
    if (!quickBodyMode || !selectedShape) return;
    if (quickBodyVfsOf(selectedShape.id, useAppStore.getState().virtualFaces).length) { setQuickBodyMode(false); return; }
    const saved = quickBodyOf(selectedShape);
    if (saved) setQuickBodyConfig(JSON.parse(JSON.stringify(saved)) as QuickBodyConfig);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickBodyMode, selectedShapeId]);
  // Silinen kapak / arkalık grubunun seçimi ve Panel ref kipi düşer.
  useEffect(() => {
    if (missing(selectedDoorGroupId, doorGroups)) setSelectedDoorGroupId(null);
    if (missing(doorRefPickGroupId, doorGroups)) setDoorRefPickGroupId(null);
    if (missing(selectedBackGroupId, backGroups)) setSelectedBackGroupId(null);
    if (missing(backRefPickGroupId, backGroups)) setBackRefPickGroupId(null);
  }, [doorGroups, selectedDoorGroupId, doorRefPickGroupId, backGroups, selectedBackGroupId, backRefPickGroupId]);
  useEffect(() => {
    if (!doorRefPickGroupId && !doorAddPick && !backRefPickGroupId) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setDoorRefPickGroupId(null); setDoorAddPick(null); setBackRefPickGroupId(null); } };
    return listen(window, { keydown: onKey });
  }, [doorRefPickGroupId, doorAddPick, backRefPickGroupId]);

  useEffect(() => {
    if (!faceExtrudeMode || faceExtrudeCavityGroupId || !activePanelId || activePanelId === faceExtrudeTargetPanelId) return;
    setFaceExtrudeTargetPanelId(activePanelId); setFaceExtrudeSelectedFace(null);
  }, [faceExtrudeMode, faceExtrudeCavityGroupId, activePanelId, faceExtrudeTargetPanelId]);
  useEffect(() => {
    if (!panelMoveMode || !activePanelId || activePanelId === panelMoveTargetPanelId) return;
    setPanelMoveTargetPanelId(activePanelId); setPanelMoveAxis(null);
  }, [panelMoveMode, activePanelId, panelMoveTargetPanelId]);

  // Garanti çıkış: yalnız "açık satırın paneli === hedef" iken; rebuild sırasında anlık null çıkış sayılmaz.
  const uiLeftPanel = (targetId: string | null) => selectedPanelRow === null || (!!activePanelId && targetId !== activePanelId);
  // Hacim düzenlemenin geçerlilik koşulu: grup bu gövdede ve kartı AÇIK (tümü seçili ya da bir üye satırı açık).
  const groupLive = (gid: string) => panelGroups.some(g => g.id === gid && g.shapeId === selectedShapeId)
    && (selectedPanelGroupId === gid || virtualFaces.some(f => f.groupId === gid && f.id === selVf));
  useEffect(() => {
    if (volumePickMode && volumePickGroupId && !groupLive(volumePickGroupId)) setVolumePickMode(null);
  }, [volumePickMode, volumePickGroupId, panelGroups, selectedShapeId, selectedPanelGroupId, selectedPanelRow, virtualFaces]);
  useEffect(() => {
    const stopExtrude = () => { setFaceExtrudeSelectedFace(null); setFaceExtrudeRefCandidate(null); setFaceExtrudeMode(false); };
    if (faceExtrudeMode && faceExtrudeCavityGroupId) { if (!groupLive(faceExtrudeCavityGroupId)) stopExtrude(); return; }
    if (faceExtrudeMode && faceExtrudePlinthId) {
      if (!plinthSets.some(x => x.id === faceExtrudePlinthId) || selectedPanelRow !== plinthRowKey(faceExtrudePlinthId)) stopExtrude();
      return;
    }
    if (faceExtrudeMode && uiLeftPanel(faceExtrudeTargetPanelId)) stopExtrude();
    // Sahne extrude aracı satırın panelinde açılır; satır kapanınca / başka panele geçilince kapanır.
    if (sceneExtrudePanelId && uiLeftPanel(sceneExtrudePanelId)) useAppStore.getState().setSceneExtrudePanelId(null);
    if (panelMoveMode && uiLeftPanel(panelMoveTargetPanelId)) { setPanelMoveAxis(null); setPanelMoveMode(false); }
    if (panelRotateMode && uiLeftPanel(panelRotateTargetPanelId)) { setPanelRotateAxis(null); setPanelRotateMode(false); }
  }, [activePanelId, selectedPanelRow, selectedShapeId, selectedPanelGroupId, panelGroups, faceExtrudeMode, faceExtrudeTargetPanelId, faceExtrudeCavityGroupId,
    faceExtrudePlinthId, plinthSets, panelMoveMode, panelMoveTargetPanelId, panelRotateMode, panelRotateTargetPanelId, sceneExtrudePanelId]);


  useScrollIntoView(rowRefs, selectedPanelRow);
  // Sahnede gezilen parça grup üyesiyse satırı grubun kartıdır.
  const pickGroup = panelPick ? groupOf(vfById(panelPick.ids[panelPick.at])) : null;
  useScrollIntoView(rowRefs, pickGroup ? `grp-${pickGroup}` : null);
  useScrollIntoView(rowRefs, selectedPanelGroupId ? `grp-${selectedPanelGroupId}` : null);

  // showOutlines yalnız KULLANICI TERCİHİDİR — burada yazılmaz; yerleştirmedeki geçici görünürlük ShapeWithTransform'da.

  const toggleArrow = (p: Shape | undefined) => { if (p) updateShape(p.id, { parameters: { ...p.parameters, arrowRotated: !p.parameters?.arrowRotated } }); };
  // Malzeme deseni (Materials): ok sütunu desenin önemli / önemsiz olduğunu gösterir.
  const matLib = useMats(st => st.mats), matAssign = useMats(st => st.assign);
  const grainOfVf = (id: string) => grainFrom({ mats: matLib, assign: matAssign }, id);
  // fitFaceShape'i computeFreeRegionLocal yalnız regen'de okur → tam rebuild gerekir.
  const toggleFitShape = async (vf: VirtualFace) => {
    updateVirtualFace(vf.id, { fitFaceShape: !vf.fitFaceShape });
    try { await requestRebuild(vf.shapeId); } catch (e) { console.error('[YAGO][YÜZ-ŞEKLİ] rebuild hatası:', e); }
  };
  /** Taslaklı kart girişi: Enter / blur onaylar (taslak düşer, commit görünen metni alır), Esc geri alır. */
  const draftInput = (key: string, shown: string, commit: (raw: string) => void) => {
    const value = fieldDraft?.key === key ? fieldDraft.v : shown;
    const done = () => { setFieldDraft(null); commit(value); };
    return {
      type: 'text', value, className: 'yago-field', onClick: stop, onBlur: done, 'data-commit': '',
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => setFieldDraft({ key, v: e.target.value }),
      onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') done(); if (e.key === 'Escape') setFieldDraft(null); },
    };
  };

  /* Şerit önizlemenin ÜSTÜNDE olmalı (altındayken 500px önizlemenin altında kalıp görünmüyordu). */
  const renderExpandedBody = (vf: VirtualFace, vp: Shape | undefined) => {
    // Extrude / Move / Rotate düğmeleri yalnız sahne aracını açar / kapatır; tip seçimi, değer ve önizleme sahnede (Scene.PanelSceneExtrude,
    // PanelMoveGizmo, PanelRotateGizmo). Extrude `sceneExtrudePanelId` ile, Move / Rotate kendi mod bayraklarıyla açılır. Haritadaki extrude girdisi yalnız "başka araç açılınca seçili kenar düşsün" diye durur.
    const tools = {
      extrude: [faceExtrudeMode, faceExtrudeTargetPanelId, setFaceExtrudeMode, setFaceExtrudeTargetPanelId],
      move: [panelMoveMode, panelMoveTargetPanelId, setPanelMoveMode, setPanelMoveTargetPanelId],
      rotate: [panelRotateMode, panelRotateTargetPanelId, setPanelRotateMode, setPanelRotateTargetPanelId],
    } as const;
    type Tool = keyof typeof tools;
    // Sketch: Drawing panelinin yüz seçimi yalnız BU panelde açılır; panel çizim yüzüyken düğme etkin görünür (tekrar tık → zemine dön).
    const sketching = !!vp && draftIso?.targetId === vp.id;
    const sceneEx = !!vp && sceneExtrudePanelId === vp.id;
    const sceneDims = sceneEx && sceneExtrudePlane;
    const tool = sketching ? 'sketch' : sceneEx ? (sceneDims ? 'dims' : 'extrude') : (['move', 'rotate'] as Tool[]).find(k => tools[k][0] && tools[k][1] === vp?.id) ?? null;
    const setSceneEx = useAppStore.getState().setSceneExtrudePanelId;
    // Aynı araca tık → kapanır; başka araca → açık olan kapanır, yenisi bu panelde açılır.
    const pickTool = (k: string) => {
      if (!vp) return;
      if (k === 'extrude' || k === 'dims') {   // aynı oklar, iki kip: Extrude (yüz dik uzar) · Dimensions edit (düzlem kayar, komşular uzar)
        if (sketching) void exitFace();
        for (const [on, , off] of Object.values(tools)) if (on) off(false);
        if (k === tool) setSceneEx(null); else setSceneEx(vp.id, k === 'dims');
        return;
      }
      setSceneEx(null);
      if (k === 'sketch') {
        for (const [on, , off] of Object.values(tools)) if (on) off(false);
        if (sketching) void exitFace(); else beginFacePick(vp.id);
        return;
      }
      if (sketching) void exitFace();
      const [, , setMode, setTarget] = tools[k as Tool];
      if (k === tool) return setMode(false);
      for (const [on, , off] of Object.values(tools)) if (on) off(false);
      setTarget(vp.id); setMode(true);
    };
    const dis = !vf.hasPanel;
    return (
      <div className={CARD_BODY} style={{ borderTop: CARD_BODY_STYLE.borderTop }} onClick={stop}>
        {/* KART GRUPLARI (KENAR ÇUBUĞU STANDARDI): 3B araçları · kurallar · önizleme — her grup ne yaptığını söyler. Açılan 3B aracı kenar
            çubuğunun başında komut başlığıyla görünür (SceneCommandDock: adımlar + Done). */}
        <section className="yago-cmd-group" data-cmd-row="edit-3d" title={tool ? 'Tool open — its steps are in the status bar' : 'Pick a tool, then work on the panel in the 3D view'}>
        <Segmented fit active={tool} onPick={pickTool} items={[
          { key: 'extrude', label: 'Extrude', Icon: MoveVertical, title: 'Extrude — arrows appear on the panel edges in the 3D view', disabled: dis },
          { key: 'dims', label: 'Dimensions edit', Icon: Ruler, title: 'Dimensions edit — the same arrows, but the edge moves as a plane: neighbouring edges stretch or shorten up to it, no new faces (Dyn / Fixed / Ref)', disabled: dis },
          { key: 'move', label: 'Move', Icon: Move, title: 'Move — arrows and corner points appear on the panel in the 3D view', disabled: dis },
          { key: 'rotate', label: 'Rotate', Icon: RotateCw, title: 'Rotate — pivot points and axis rings appear on the panel in the 3D view', disabled: dis },
          { key: 'sketch', label: 'Sketch', Icon: PenLine, title: 'Draw on a face of this panel, then cut it out or give the panel that shape', disabled: dis },
        ]} />
        </section>
        <PanelLayerRow vf={vf} />
        <PanelFormRow panel={vp} />
        {/* Kurallar + kesim önizlemesi kapalı başlar: panel kartında ilk bakışta yalnız 3B araçları (Extrude · Dimensions edit · Move · Rotate · Sketch). */}
        <CmdGroup title={panelTypeChoice(vf) ? 'Rules & preview' : 'Preview'}
          desc={`${panelTypeChoice(vf) ? 'its role decides edge bands and connectors — numbers: connectors on that edge · ' : ''}the panel as it will be cut — click an edge label to change that edge`}>
          {panelTypeChoice(vf) && <div className="mb-1.5"><PanelTypeStrip vf={vf} panel={vp} /></div>}
          <div className={PREVIEW_FRAME} style={{ height: PREVIEW_HEIGHT, background: PREVIEW_BG }}>
            {activeDims && activePanel
              ? <PanelEdgePreview key={activePanel.id} vf={vf} panel={activePanel} arrowRotated={!!activePanel.parameters?.arrowRotated} />
              : <div className="absolute inset-0 flex items-center justify-center"><span className="text-xs text-stone-400">No panel</span></div>}
          </div>
        </CmdGroup>
        <PanelSteps panel={activePanel} edit={stepEdit} setEdit={setStepEdit} />
      </div>
    );
  };

  /* ───────────── PANEL LİSTESİ ───────────── */

  /** Liste yerine AÇIK bir satır / kart gösteriliyor (odak görünümü). `focusWide` = açık kart geniş alan ister (kapak · arkalık kartı ·
   *  hızlı gövde ayarları); panel / raf / dikme / baza kartları liste genişliğinde kalır. */
  let focusWide = false;
  const renderFaceList = () => {
    if (!selectedShape?.geometry) return null;
    const sid = selectedShape.id;
    const svf = virtualFaces.filter(vf => vf.shapeId === sid);
    const bodySets = plinthSetsOf(sid, plinthSets);
    // Gövde adımları (gövde yüzüne uygulanan çizim kesimleri): liste başında; odak görünümünde gizli.
    const bodySteps = sketchFeaturesOf(selectedShape).length
      ? <BodySketchSteps key="body-steps" shape={selectedShape} edit={stepEdit} setEdit={setStepEdit} /> : null;
    if (!svf.length && !bodySets.length) return quickBodyMode ? bodySteps : [
      bodySteps,
      <div key="no-faces" data-start-card className="mx-0.5 mt-1 rounded-[10px] bg-white ring-1 ring-[#e3ddd4] p-3 flex flex-col gap-2.5" style={{ fontFamily: UI_FONT }}>
        <div className="flex items-center gap-2.5">
          <span className="shrink-0 w-9 h-9 rounded-[9px] bg-[#fff4ec] text-[#c2410c] flex items-center justify-center ring-1 ring-orange-200"><Icon name="body" size={22} /></span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-stone-800">No parts yet</div>
          </div>
        </div>
        <button type="button" data-start-quick onClick={() => setQuickBodyMode(true)}
          className="yago-btn yago-btn-primary self-start" title="Quick body — side, top and bottom panels, base and back in one step">Start with Quick body</button>
      </div>,
    ];

    // Düz liste: her VF store sırasıyla bir satır (numara = basan / basılan önceliği); grup üyeleri tek kart olarak ilk üyenin yerinde.
    type Row = { kind: 'vf'; vf: VirtualFace } | { kind: 'group'; group: PanelGroup; members: VirtualFace[] }
      | { kind: 'door'; group: DoorGroup; members: VirtualFace[] } | { kind: 'back'; group: BackGroup; members: VirtualFace[] }
      | { kind: 'plinth'; set: PlinthSet; vf: VirtualFace };
    const rows: Row[] = [];
    const seenGroups = new Set<string>();
    for (const vf of svf) {
      // Baza seti yer tutucusu: setin satırı VF sırasındaki yerinde (sürüklenerek sıralanır).
      if (vf.plinthId) { const ps = bodySets.find(x => x.id === vf.plinthId); if (ps) rows.push({ kind: 'plinth', set: ps, vf }); continue; }
      const g = vf.groupId ? panelGroups.find(x => x.id === vf.groupId) : undefined;
      const dg = vf.doorGroupId ? doorGroups.find(x => x.id === vf.doorGroupId) : undefined;
      const bg = vf.backGroupId ? backGroups.find(x => x.id === vf.backGroupId) : undefined;
      const grp = g ?? dg ?? bg;
      if (!grp) { rows.push({ kind: 'vf', vf }); continue; }
      if (seenGroups.has(grp.id)) continue;
      seenGroups.add(grp.id);
      rows.push(g ? { kind: 'group', group: g, members: svf.filter(m => m.groupId === g.id) }
        : dg ? { kind: 'door', group: dg, members: svf.filter(m => m.doorGroupId === dg.id) }
        : { kind: 'back', group: bg!, members: svf.filter(m => m.backGroupId === bg!.id) });
    }
    const idsOf = (r: Row) => (r.kind === 'vf' || r.kind === 'plinth' ? [r.vf.id] : r.members.map(m => m.id));
    const rowKeyOf = (r: Row) => (r.kind === 'vf' ? r.vf.id : r.kind === 'plinth' ? plinthRowKey(r.set.id) : `grp-${r.group.id}`);
    const clearDrag = () => { setDragIndex(null); setDropIndex(null); };
    // ODAK ANAHTARI: açık olan tek satır (aşağıda ODAK GÖRÜNÜMÜ) — tutamaç odakta çizilmez (sıralama yalnız listede).
    const focusKey = (() => {
      if (panelPick) return null;   // sahnede tıklanan yerin altındakiler geziliyor: bütün liste görünür, adaylar çerçeveli
      if (selectedPanelRow !== null) {
        const r = String(selectedPanelRow);
        if (r.startsWith('quick-') || r.startsWith('plinth-') || r.startsWith('notch-')) return r;
        const vf = svf.find(f => f.id === rowVfId(selectedPanelRow));
        if (vf) { const gid = groupOf(vf); return gid ? `grp-${gid}` : vf.id; }
      }
      const gid = openCardId || selectedPanelGroupId || selectedDoorGroupId || selectedBackGroupId;
      return gid && rows.some(r => rowKeyOf(r) === `grp-${gid}`) ? `grp-${gid}` : null;
    })();

    const deletePanelAndFace = async (vfId: string) => {
      const p = panelOfVf(vfId, shapes);
      if (p) deleteShape(p.id);
      deleteVirtualFace(vfId);
      if (selVf === vfId) setSelectedPanelRow(null);
      // Panel silindiyse rebuild'i App izleyicisi tetikler; yalnız paneli olmayan VF için burada.
      if (!p) { try { await requestRebuild(sid); } catch (e) { console.error('Silme sonrası rebuild hatası:', e); } }
    };
    // reorderVirtualFaceGroup zaten rebuild tetikler; ikincisi bilinçli: ref-dönüş açıları geçişler arasında yakınsar.
    const doReorder = async (draggedIds: string[], targetId: string | null) => {
      clearDrag();
      reorderVirtualFaceGroup(sid, draggedIds, targetId);
      // HIZLI GÖVDE: sıra = birleşim → köşe ayarı yeni sıradan okunur (köşe kareleri ve sonraki revizyon gerçek sırayı görür).
      if (syncQuickBodyJoins(sid)) {
        const j = quickBodyOf(shapeById(sid))?.joins;
        if (j) setQuickDraft(d => (d && d.sid === sid ? { ...d, cfg: { ...d.cfg, joins: j } } : d));
      }
      await requestRebuild(sid);
    };
    // Bırakma HER ZAMAN üzerine gelinen satırın ALTINA; store insert-BEFORE çalıştığı için hedef = sonraki satırın ilk VF'si.
    const onRowDropBelow = async (draggedRowIdx: number, hoveredRowIdx: number) => {
      if (draggedRowIdx === hoveredRowIdx) return clearDrag();
      const next = rows[hoveredRowIdx + 1];
      if (next && rowKeyOf(next) === rowKeyOf(rows[draggedRowIdx])) return clearDrag();
      await doReorder(idsOf(rows[draggedRowIdx]), next ? idsOf(next)[0] : null);
    };
    const grip = (rowKey: string, rowIdx: number, title: string) => (focusKey ? <span className="yago-grip shrink-0 w-[14px] ml-[2px] self-stretch" /> : (
      <span draggable
        onMouseDown={() => setArmedRowKey(rowKey)} onMouseUp={() => setArmedRowKey(null)}
        onMouseLeave={() => { if (dragIndex === null) setArmedRowKey(null); }}
        onDragStart={e => { stop(e); setDragIndex(rowIdx); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', rowKey); }}
        onDragEnd={() => { clearDrag(); setArmedRowKey(null); }}
        onClick={stop} style={{ cursor: GRIP_CURSOR }} title={title}
        className={`yago-grip shrink-0 w-[14px] ml-[2px] self-stretch flex items-center justify-center transition-colors duration-150
          ${armedRowKey === rowKey ? 'text-orange-500' : 'text-stone-300/70 group-hover/row:text-stone-400 hover:!text-orange-500'}`}>
        <GripVertical size={13} strokeWidth={1.75} />
      </span>
    ));
    const rowRef = (k: string) => (el: HTMLDivElement | null) => { if (el) rowRefs.current.set(k, el); else rowRefs.current.delete(k); };
    // Tek açık: bir satır açılırken öteki her şey kapanır (seçimler, kart, Body taslağı); üye satırı grup kartını kapatmaz.
    const soloRow = (key: string, inCard?: string) => {
      if (!inCard) { dropGroupSel(() => true); setOpenCardId(null); }
      else dropGroupSel(x => x !== inCard);
      dropRefPick(() => true); setQuickDraft(null);
      setSelectedPanelRow(key, sid);
    };
    /** Odağı tümden kapat: liste yeniden dolar. */
    const closeFocus = () => {
      if (useAppStore.getState().selectedPanelRow !== null) setSelectedPanelRow(null);
      setQuickDraft(null); dropGroupSel(() => true); dropRefPick(() => true); setOpenCardId(null);
      setDoorNodeSel(null); setDoorAddPick(null); setBackNodeSel(null); setBackClearEdge(null);
    };
    // Satır başlığı / ok: kapalı → aç + seç (tek açık); açık → kapat (seçim düşer).
    const rowToggle = (key: string, sel: boolean, inCard?: string) => (e: React.MouseEvent) => {
      stop(e); if (sel && !panelPick) setSelectedPanelRow(null); else soloRow(key, inCard);
    };
    const selIdx = (ids: string[]) => ids.findIndex(id => id === selVf);

    /** Ortak satır iskeleti (VF · ayaklar · grup kartı): tutamaç · no · rozet · ad · ölçüler · araçlar · aç/kapa + açıkken gövde. */
    const rowShell = (o: {
      key: string; refKey?: string; open: boolean; sel: boolean; dragging?: boolean; armed?: boolean; lead: React.ReactNode;
      onToggle: (e: React.MouseEvent) => void; title?: string; num: string; small?: boolean; kind: RowKind; count?: number;
      name: React.ReactNode; dims: React.ReactNode; trail: React.ReactNode; trailW?: number; body: () => React.ReactNode;
      /** GRUP BAŞLIĞI (Body · Inner drawer box): başlık şeridi ayrı, hafif koyu kemik tonda — altındaki parçalar aynı çerçevenin içinde */ head?: boolean;
      /** satırda araç anahtarları (Fit · Door · Back · Turn) var: sağ alan sütun eninde kalır; yoksa dar çubukta yalnız sil + ok kadar yer tutar */ tools?: boolean;
      /** satırın parçaları (VF kimlikleri): sahnede tıklanan yerin altındaysa satır turuncu çerçevelenir */ ids?: string[];
    }) => {
      const pick = !panelPick || !o.ids ? null : o.ids.includes(panelPick.ids[panelPick.at]) ? 'on' : panelPick.ids.some(id => o.ids!.includes(id)) ? 'under' : null;
      return (
      <div key={o.key} ref={o.refKey ? rowRef(o.refKey) : undefined} data-row-card={o.key} data-row-head={o.head ? '' : undefined} data-row-pick={pick ?? undefined}
        className={`${rowCardClass(o.open, !!o.dragging, !!o.armed)} ${o.head ? '!ring-[#d3c9ba]' : ''}`}>
        <div className={`yago-row-top relative flex items-stretch ${o.head ? ROW_HEAD_TONE : o.sel ? ROW_SEL_HEAD : ''}`}>
          {o.sel && <span className={ROW_SEL_BAR} />}
          {o.lead}
          <div onClick={o.onToggle} className={`yago-row-main flex-1 min-w-0 relative flex items-center gap-1 pl-0 pr-0.5 py-[4px] cursor-pointer transition-colors duration-150 ${o.head ? 'hover:bg-[#e2d9cb]' : 'hover:bg-[#f7f5f1]'}`} title={o.title}>
            <RowNum label={o.num} active={o.sel} small={o.small} />
            <RowTypeBadge kind={o.kind} active={o.open} count={o.count} />
            {o.name}
            {o.dims}
            <div className="yago-row-trail flex items-center justify-end gap-[1px] shrink-0" data-tools={o.tools ? '' : undefined} style={{ width: o.trailW ?? ROW_TRAIL_W }} onClick={stop}>
              {o.trail}
              <RowChevron open={o.open} onClick={o.onToggle} />
            </div>
          </div>
        </div>
        {o.open && o.body()}
      </div>
      );
    };

    /* Baza ayağı seti satırı: VF değil, bağımsız set ("P"); seçilince 3D'de set okları. Kart: ayak düzeni + yükseklik + ok değeri / modu. */
    const plinthRow = (set: PlinthSet, rowIdx: number, label: string) => {
      const key = plinthRowKey(set.id), sel = selectedPanelRow === key;
      const [W, H, D] = plinthSize(set, shapes), bound = plinthIsBound(set), legCount = plinthLegSpots(set, shapes).length;
      return rowShell({
        key, refKey: key, open: sel, sel, dragging: dragIndex === rowIdx, armed: armedRowKey === key,
        lead: grip(key, rowIdx, 'Drag to reorder — earlier set presses later panels; a later set sits between earlier panels'), onToggle: rowToggle(key, sel),
        num: label, kind: 'plinth', count: legCount,
        name: <span title={`Plinth leg set — ${fmt1(W)} × ${fmt1(H)} × ${fmt1(D)} · feet stand on the body floor · ${bound ? 'height follows the bottom panel' : 'Volume: pick a face in the 3D view and set its size'}`}
          className="flex-1 min-w-0 h-[22px] px-[5px] flex items-center text-[11.5px] font-medium text-stone-700 truncate select-none">{plinthName(set)}</span>,
        dims: <RowInfo sep="·" title={`${legCount} legs · height ${fmt1(H)}${bound ? ' (from the bottom panel)' : ''} · set ${fmt1(W)} × ${fmt1(D)}`}
          parts={[`${legCount} leg${legCount === 1 ? '' : 's'}`, `${fmt1(H)} high`]} />,
        trail: <RowDelBtn title="Remove plinth leg set" onClick={() => { finishPlinthEdit(); deletePlinthSetAndSync(set.id); }} />,
        body: () => {
          const editingVol = faceExtrudeMode && faceExtrudePlinthId === set.id;
          return (
            <div className={CARD_BODY} style={CARD_BODY_STYLE} onClick={stop}>
              {/* Gruplar (KENAR ÇUBUĞU STANDARDI): yer (hacim) · ayak seti (düzen + ölçüler) · ayaklar (Auto / Custom). Kapatmak: ‹ / Esc. */}
              {/* Ayak seti: yalnız kayıtlı setler; mesafe hücreleri her zaman düzenlenir (↺); Auto | Custom yalnız ayak listesi. */}
              {(() => {
                const L = plinthLegsOf(set.legs), auto = plinthLegsAuto(set.legs), own = plinthOwnLayout(set.legs);
                const fp = plinthFootprint(set), facing = plinthFacingOf(set), all = plinthLegPoints(set);
                const activeLeg = legsHint && legsHint.startsWith('leg-') ? parseInt(legsHint.slice(4), 10) : null;
                return <>
                  <CmdGroup title="Leg and layout" desc={`${own ? 'count / distances changed here — Layout values goes back to the layout' : 'the leg itself and where the legs stand — two separate choices'} · Volume: the space the legs stand in`}
                    right={<div className="flex items-center gap-1">
                      {own && <CardAction compact icon={RotateCcw} label="Layout values" title="Back to the leg layout's count and distances" onClick={() => resetPlinthLayout(set.id)} />}
                      <CardAction compact icon={Box} label="Volume" active={editingVol} title="Volume — arrows appear on the faces of the set in the 3D view (Fixed size / Dyn offset)"
                        onClick={() => { if (editingVol) setFaceExtrudeMode(false); else startPlinthVolumeEdit(set.id); }} />
                    </div>}>
                    <div className="flex min-w-0" data-leg-pick><LegSelect label="Leg" value={L.legModelId} onChange={id => applyLegToSet(set.id, id)} /></div>
                    <div className="flex min-w-0" data-leg-layout-pick><LegPresetSelect label="Leg layout" value={L.presetId} onChange={id => applyLegPresetToSet(set.id, id)} /></div>
                    <LegLayoutDiagram points={all.map(p => (p.off ? null : { x: p.x, y: p.z }))} footprint={fp} facing={facing} diameter={L.diameter}
                      active={legsHint} className="w-full" />
                    <LegLayoutCells legs={L} diameter={L.diameter} onChange={p => setPlinthLegs(set.id, p as Partial<PlinthLegs>)} hint={legsHint} onHint={setLegsHint}
                      heightCell={bound
                        ? <ReadCell label="Leg height" title="Read from the bottom panel's underside"><ReadValue color={INK.soft}>{fmt1(H)}</ReadValue>{unitTxt('mm')}</ReadCell>
                        : <LegHeightCell legId={L.legModelId} value={H} onCommit={v => setPlinthHeight(set.id, v)} hint={legsHint} onHint={setLegsHint} />} />
                    <LegRangeNote legId={L.legModelId} h={H} fix={bound ? 'move the bottom panel or choose another leg' : undefined} />
                  </CmdGroup>
                  <CmdGroup title="Legs" desc={auto ? 'Auto — every leg from the layout' : 'Custom — turn single legs off or move them'}
                    right={<LegModeSegmented custom={!auto} onPick={c => setPlinthLegsMode(set.id, c ? 'custom' : 'auto')} />}>
                    <LegAdjustEditor count={all.length} adjust={set.legs.adjust ?? []} passive={auto} onChange={a => setPlinthLegs(set.id, { adjust: a })}
                      active={activeLeg} onActive={i => setLegsHint(i == null ? null : `leg-${i}`)} />
                  </CmdGroup>
                </>;
              })()}
            </div>
          );
        },
      });
    };

    /* Body satırı: hızlı gövde ayarları, her zaman en başta ("B"). ✓ yerinde yeniden kurar; × kurulan her şeyi kaldırır (ayarlar kalır). */
    const quickRow = (saved: QuickBodyConfig, parts: number) => {
      const key = `quick-${sid}`, sel = selectedPanelRow === key;
      const draft = sel && quickDraft?.sid === sid ? quickDraft.cfg : saved;
      const baseLabel = { plain: 'Plain', legs: 'Legs', plinth: 'Plinth' }[saved.base];
      // Üst / alt: kayıtlı yüz "top rails", boş yüz "no top" (None).
      const railsTxt = (['top', 'bottom'] as const).map(f => {
        const r = railsOf(saved, f);
        return railCountOf(r) ? ` · ${f} traverses` : r.panel ? '' : ` · no ${f}`;
      }).join('');
      const backTxt = `${saved.back.enabled ? `${BACK_TYPE_LABEL[saved.back.placement].toLowerCase()} back` : 'no back'}${railsTxt}`;
      const legs = quickLegsOf(saved)?.count ?? 0;
      const toggle = (e: React.MouseEvent) => { stop(e); if (sel) { setQuickDraft(null); setSelectedPanelRow(null); } else soloRow(key); };
      return rowShell({
        key, open: sel, sel, head: true, lead: <span className="shrink-0 w-[14px] ml-[2px] self-stretch" />, onToggle: toggle,
        num: 'B', kind: 'quick', count: parts,
        name: <span title="Quick body settings — the panels it placed are inside this frame. Open to revise the base, corner joints, thickness, plinth, legs and back, then ✓ to rebuild."
          className="flex-1 min-w-0 h-[22px] px-[5px] flex items-center gap-1.5 text-[11.5px] font-semibold text-stone-800 truncate select-none">
          Body<span className="min-w-0 truncate text-[10.5px] font-medium text-stone-500">· {baseLabel} · {backTxt}</span>
        </span>,
        dims: <RowInfo sep="·" title={`${parts} body panels · panel thickness ${fmt1(saved.thickness)} · ${legs ? `${legs} legs` : 'no legs'}`}
          parts={[`${fmt1(saved.thickness)} mm`, legs ? `${legs} legs` : null]} />,
        trail: <RowDelBtn title="Remove everything Quick body placed: body panels, plinth, legs and its back panel (the settings are kept)"
          onClick={() => { if (sel) setSelectedPanelRow(null); setQuickDraft(null); removeQuickBody(sid); }} />,
        body: () => (
          <div className="yago-expand" style={{ borderTop: '1px solid #efebe5' }} onClick={stop}>
            <QuickBodyPanel revise shape={selectedShape} cfg={draft} setCfg={p => setQuickDraft({ sid, cfg: { ...draft, ...p } })} busy={quickBodyBusy}
              existingCount={0} onApply={() => { void onQuickBodyApply(draft, true); }} onExit={() => setSelectedPanelRow(null)} Stage={quickStage} />
          </div>
        ),
      });
    };

    /* Notch satırı: kolon / kiriş kertiği ("N") — kertik panelleri bu başlığın çerçevesinde. Kertik otomatik kurulur, satır yalnız seçenekleri
       açar (köşe birleşimi · arada / boydan boya · panel / arkalık · pay); her seçim anında uygulanır. Silinmez: kolon / kiriş gidince kalkar. */
    const notchRow = (n: NotchInfo) => {
      const key = notchRowKey(sid, n.id), sel = selectedPanelRow === key;
      const count = svf.filter(f => f.notch?.id === n.id).length + backGroups.filter(g => g.shapeId === sid && !!g.notchKey?.startsWith(`${n.id}:`)).length;
      const toggle = (e: React.MouseEvent) => { stop(e); if (sel) setSelectedPanelRow(null); else soloRow(key); };
      const what = n.kind === 'beam' ? 'Beam' : 'Column';
      return rowShell({
        key, refKey: key, open: sel, sel, head: true, lead: <span className="shrink-0 w-[14px] ml-[2px] self-stretch" />, onToggle: toggle,
        num: 'N', kind: 'notch', count,
        name: <span title={`${what} notch — the cabinet is cut around the ${what.toLowerCase()} and boxed with panels automatically. Open to choose the corner joint, between / through, panel or back, and the gap.`}
          className="flex-1 min-w-0 h-[22px] px-[5px] flex items-center gap-1.5 text-[11.5px] font-semibold text-stone-800 truncate select-none">
          {what} notch<span className="min-w-0 truncate text-[10.5px] font-medium text-stone-500">· {notchEndWord(selectedShape, n)}</span>
        </span>,
        dims: <RowInfo sep="·" title={`Gap to the ${what.toLowerCase()} ${fmt1(n.gap)} mm · panel thickness ${fmt1(n.t)} mm`} parts={[`gap ${fmt1(n.gap)}`]} />,
        trail: <span className={ROW_SPACER} />,
        body: () => <NotchCard shape={selectedShape} notch={n} Stage={notchStage} />,
      });
    };

    const vfRow = (vf: VirtualFace, rowIdx: number, label: string, { member, group, door, back }: VfOpts) => {
      const vp = panelOfVf(vf.id, shapes), ar = vp?.parameters?.arrowRotated || false, sel = selVf === vf.id, dims = panelDims(vp);
      const doorMember = door ? doorMembersOf(door)[door.memberVfIds.indexOf(vf.id)] : undefined;
      const backPiece = back ? backPieceOf(back, backLeafOfMember(back, back.memberVfIds.indexOf(vf.id))) : undefined;   // parça başına tip
      const noPanel = !vf.hasPanel, slab = door || back;
      const memberTitle = backPiece
        ? `${BACK_TYPE_TITLE[backPiece.placement]}${backPiece.placement === 'inner' ? ` · setback ${backPiece.setback} mm` : ''} — name comes from the group `
          + "(edit it on the group row); select this row to change only this piece's type / setback"
        : door && doorMember ? `${DOOR_TYPE_TITLE[doorMember.type]}${doorMember.leafCount === 2 ? ` · leaf ${doorMember.leaf + 1}/2` : ''}`
          + ' — name comes from the group (edit it on the group row)'
        : 'Name comes from the group (edit it on the group row)';
      return rowShell({
        key: vf.id, refKey: `vf-${vf.id}`, ids: [vf.id], open: sel && !panelPick, sel, dragging: !member && dragIndex === rowIdx, armed: armedRowKey === vf.id,
        lead: member ? <span className="shrink-0 w-[6px] ml-[2px] self-stretch" /> : grip(vf.id, rowIdx, 'Drag to reorder'),
        onToggle: rowToggle(`vf-${vf.id}`, sel, member ? (group ?? door ?? back)?.id : undefined), num: label, small: member,
        kind: group ? group.kind : door ? 'door' : back ? 'back' : 'body',
        name: member && (group || slab) ? (
          <span title={memberTitle}
            className="flex-1 min-w-0 h-[22px] px-[5px] flex items-center gap-1.5 text-[11.5px] font-medium text-stone-500 truncate cursor-default select-none">
            {backPiece && <span className="shrink-0 text-stone-400"><BackTypeIcon type={backPiece.placement} size={11} strokeWidth={1.4} /></span>}
            {door && doorMember && <span className="shrink-0 text-stone-400"><DoorTypeIcon type={doorMember.type} size={11} strokeWidth={1.4} /></span>}
            <span className="truncate">{group ? groupName(group) : door ? doorGroupName(door) : backGroupName(back!)}</span>
            {door && doorMember?.leafCount === 2 && (
              <span className="shrink-0 text-[10px] font-semibold text-stone-400 tabular-nums">{doorMember.leaf + 1}/2</span>
            )}
            <span className="flex-1" /><PanelTypeTag vf={vf} />
          </span>
        ) : (
          <>
            {(() => {
              const c = panelTypeChoice(vf);
              return (
                <RoleNameField name={c ? customPanelName(vf) : vf.description || ''} auto={c ? panelTypeLabel(c.current) : 'Panel'} roles={c}
                  title={c ? `Panel name — follows the panel's role (${panelTypeLabel(c.current)}) until you type your own` : 'Panel name'}
                  onName={v => updateVirtualFace(vf.id, { description: v })}
                  onRole={t => { askFreeName(vf.id, t); setVfPanelType(vf.id, t); if (customPanelName(vf)) updateVirtualFace(vf.id, { description: '' }); if (t === 'free' && !sel) soloRow(`vf-${vf.id}`); }}
                  manual={c?.manual} inputClass={`${ROW_INPUT_CLASS} font-medium`} />
              );
            })()}
            {/* Ad rolün kendisiyken kod yazılmaz; elle ad varsa rol kodu yanında kalır. */}
            {customPanelName(vf) && <PanelTypeTag vf={vf} />}
          </>
        ),
        dims: <RowDims w={dims?.primary} h={dims?.secondary} t={dims?.thickness} tLetter="T" />,
        trailW: member ? ROW_TRAIL_W - MEMBER_INSET : ROW_TRAIL_W, tools: true,
        trail: <>
          {/* Raf / dikme üyesinde anahtar GRUBUNDUR (bütün üyeler birlikte): komşu panellerin çizim boşluklarına uzanır. Kapak / arkalıkta yok. */}
          {!member ? <FitShapeToggle checked={!!vf.fitFaceShape} disabled={noPanel} onToggle={() => { void toggleFitShape(vf); }} />
            : group ? <FitShapeToggle interior checked={!!vf.fitFaceShape} disabled={noPanel} onToggle={() => { void setGroupFitShape(group.id, !vf.fitFaceShape); }} /> : null}
          {slab ? <span className={ROW_TOOL_SPACER} />
            : <DoorRefToggle checked={!!vf.doorBound} disabled={noPanel} onToggle={() => setVfDoorBound(vf.id, !vf.doorBound)} />}
          {slab ? <span className={ROW_TOOL_SPACER} />
            : <BackRefToggle checked={vfBackBound(vf)} disabled={noPanel} onToggle={() => setVfBackBound(vf.id, !vfBackBound(vf))} />}
          <TurnToggle checked={!!ar} disabled={noPanel} grain={grainOfVf(vf.id)} onToggle={() => toggleArrow(vp)} />
          {member ? <span className={ROW_SPACER} /> : <RowDelBtn title="Delete panel" onClick={() => { void deletePanelAndFace(vf.id); }} />}
        </>,
        body: () => renderExpandedBody(vf, vp),
      });
    };

    /** Grup kartı (raf/dikme · kapak · arkalık): açık = yerel açık kart ∨ tümü seçili ∨ üye satırı seçili; gövde + üye listesi. */
    const cardShell = (id: string, members: VirtualFace[], rowIdx: number, label: string, o: {
      selected: string | null; select: (id: string) => void; kind: RowKind; count: number; name: string; placeholder: string; plural: string;
      /** raf / dikme: ad rolü izler, alternatif roller ad alanının açılır listesinde */ roles?: RoleChoice; onRole?: (t: PanelTypeId) => void;
      rename: (v: string) => void; remove: () => void; dims: React.ReactNode; section: string; member: VfOpts; body: () => React.ReactNode;
    }) => {
      const rowKey = `grp-${id}`, selAll = o.selected === id;
      const open = !panelPick && (openCardId === id || selAll || members.some(m => m.id === selVf));
      const toggle = (e: React.MouseEvent) => {
        stop(e);
        if (open) { closeCard(id, members.map(m => m.id)); return; }
        // Çerçeveli grup satırı: sahnede gösterilen üyesiyle açılır.
        const hit = panelPick && (members.find(m => m.id === selVf) ?? members.find(m => panelPick.ids.includes(m.id)));
        if (hit) { soloRow(`vf-${hit.id}`, id); return; }
        // Tek açık: başka satırın seçimi / öteki kartlar / Body taslağı kapanır.
        const row = useAppStore.getState().selectedPanelRow;
        if (row !== null && !members.some(m => `vf-${m.id}` === row)) setSelectedPanelRow(null);
        dropGroupSel(x => x !== id); dropRefPick(x => x !== id); setQuickDraft(null);
        o.select(id); openCard(id);
      };
      return rowShell({
        key: rowKey, refKey: rowKey, ids: members.map(m => m.id), open, sel: selAll, dragging: dragIndex === rowIdx, armed: armedRowKey === rowKey,
        lead: grip(rowKey, rowIdx, 'Drag to reorder (whole group)'), onToggle: toggle,
        title: open ? 'Collapse' : `Expand — selects all ${o.plural} in this group`, num: label, kind: o.kind, count: o.count, dims: o.dims,
        name: o.roles
          ? <RoleNameField name={o.name} auto={o.placeholder} roles={o.roles} onName={o.rename} onRole={o.onRole} manual={o.roles.current !== o.roles.auto}
            inputClass={`${ROW_INPUT_CLASS} font-semibold`}
            title={`Group name (applies to all its ${o.plural}) — follows the role (${o.placeholder}) until you type your own`} />
          : <input type="text" value={o.name} onClick={stop} onChange={e => o.rename(e.target.value)} placeholder={o.placeholder}
            title={`Group name (applies to all its ${o.plural})`} className={`${ROW_INPUT_CLASS} font-semibold`} />,
        trail: <RowDelBtn title={`Delete group (all ${o.plural})`} onClick={o.remove} />,
        body: () => (
          <div className={CARD_BODY} style={CARD_BODY_STYLE} onClick={stop}>
            {(() => {
              const mi = members.findIndex(m => m.id === selVf);
              return mi >= 0 ? <NavLevel tab="assembly" depth={2} label={rowNavLabel(`${label}.${mi + 1}`, o.name || o.placeholder)} onBack={() => setSelectedPanelRow(null)} /> : null;
            })()}
            <GroupLayerRow id={id} />
            <GroupFormRow id={id} />
            {o.body()}
            <SectionHead label={o.section} count={members.length} hint="click one to change only that piece" />
            <div className="flex flex-col gap-[2px]">
              {members.map((m, mi) => vfRow(m, rowIdx, `${label}.${mi + 1}`, { member: true, ...o.member }))}
            </div>
          </div>
        ),
      });
    };

    const groupCard = (g: PanelGroup, members: VirtualFace[], rowIdx: number, label: string) => {
      const [w, h, d] = [0, 1, 2].map(a => round1(boxSpan(g.cavity, a)));
      return cardShell(g.id, members, rowIdx, label, {
        selected: selectedPanelGroupId, select: setSelectedPanelGroupId, kind: g.kind, count: g.count, name: customGroupName(g),
        placeholder: panelTypeLabel(groupPanelType(g)), plural: 'panels', section: 'Panels', member: { group: g },
        roles: (() => { const r = surfaceRuleOf(g.kind === 'divider' ? 'divider' : 'shelf'); return { current: groupPanelType(g), auto: r.def, options: [...new Set([...(g.panelType ? [g.panelType] : []), ...r.allowed])] }; })(),
        onRole: t => { setGroupPanelType(g.id, t === surfaceRuleOf(g.kind === 'divider' ? 'divider' : 'shelf').def ? null : t); if (customGroupName(g)) renamePanelGroup(g.id, ''); },
        rename: v => renamePanelGroup(g.id, v), remove: () => deletePanelGroupWithMembers(g.id),
        dims: <RowDims w={w} h={h} t={d} tLetter="D" title="Cavity width · height · depth" />,
        body: () => {
          const editingVol = faceExtrudeMode && faceExtrudeCavityGroupId === g.id;
          const relocating = !!volumePickMode && volumePickGroupId === g.id;
          const autoGap = g.targetGap != null && g.targetGap > 0;
          const applyCount = (n: number) => { setFieldDraft(null); if (!isNaN(n) && n >= 1 && n !== g.count) void setGroupCount(g.id, n); };
          const mvf = g.memberVfIds.map(vfById);
          const groupTypes = surfaceRuleOf(g.kind === 'divider' ? 'divider' : 'shelf');
          return <>
            {/* Sabit raf / raf / dikme kartı (KENAR ÇUBUĞU STANDARDI): TEK başlık. Bantta Volume · Relocate · Equalize (yalnız ikon);
                altında tip · adet · aralık, bağlayıcı + delik yüzü aynı satırda, (hareketli rafta) boşluk + pim delikleri, sonra çizim. */}
            <CmdGroup title="Layout"
              desc={`${autoGap ? 'the count follows the spacing as the volume changes' : 'how many panels, their role and how they are fixed'} · drawing: type a gap to move a panel · the lock keeps a gap when the volume changes`}
              right={<div className="flex items-center gap-1">
                <DoorBondBadge g={g} onUnbind={() => updatePanelGroup(g.id, { doorBond: undefined })} />
                <CardAction iconOnly icon={Box} label="Volume" active={editingVol}
                  title="Volume — arrows appear on the faces of the volume in the 3D view (Dyn / Fixed / Ref)"
                  onClick={() => { if (editingVol) setFaceExtrudeMode(false); else startCavityEdit(g.id); }} />
                <CardAction iconOnly icon={Move3d} label="Relocate" active={relocating}
                  title="Relocate — pick a new volume for this group in the 3D view (count, thicknesses and list order are kept)"
                  onClick={() => { if (relocating) setVolumePickMode(null); else startGroupRepick(g.id); }} />
                <CardAction iconOnly icon={Equal} label="Equalize" title="Equalize gaps (unlock all)" onClick={() => { void equalizeGroupGaps(g.id); }} />
              </div>}>
              <div className={`grid ${groupTypes.allowed.length > 1 || g.panelType ? 'grid-cols-3' : 'grid-cols-2'} gap-x-1`} style={QB_CELL_ROW} data-group-fields>
                {(groupTypes.allowed.length > 1 || g.panelType) && (
                  <SelectBox label="Type" className={g.panelType ? 'is-accent' : ''} value={g.panelType ?? groupTypes.def}
                    options={[...new Set([...(g.panelType ? [g.panelType] : []), ...groupTypes.allowed])].map(t => [t, panelTypeShort(t)] as [PanelTypeId, string])}
                    title="Panel type of every member of this group — the types offered by this tool (Accessories › Panel rules)"
                    onChange={t => setGroupPanelType(g.id, t === groupTypes.def ? null : t)} />
                )}
                <FieldBox label="Quantity" title="Number of panels in this group">
                  <StepBtn title="Fewer" disabled={g.count <= 1} onClick={() => applyCount(g.count - 1)}><Minus size={11} strokeWidth={2.2} /></StepBtn>
                  <input {...draftInput(`${g.id}:count`, String(g.count), raw => applyCount(parseInt(raw, 10)))} inputMode="numeric"
                    style={{ ...FIELD_INPUT, width: 26 }} />
                  <StepBtn title="More" onClick={() => applyCount(g.count + 1)}><Plus size={11} strokeWidth={2.2} /></StepBtn>
                </FieldBox>
                <FieldBox label="Spacing" accent={autoGap}
                  title={autoGap ? `Target spacing ${g.targetGap} mm — the count follows the volume size. Clear to stop.`
                    : 'Target spacing (mm): the count is set to match it and follows the volume size'}>
                  <input {...draftInput(`${g.id}:gap`, autoGap ? String(g.targetGap) : '', raw => {
                    const v = parseNum(raw), next = Number.isFinite(v) && v > 0 ? round1(v) : null;
                    if (next !== (autoGap ? g.targetGap : null)) void setGroupTargetGap(g.id, next);
                  })} inputMode="decimal" placeholder="auto"
                    style={{ ...FIELD_INPUT, width: 44, textAlign: 'right', ...(autoGap ? { color: INK.accentInk } : {}) }} />
                  {autoGap ? (
                    <ClearBtn title="Clear the target spacing (the current count stays)" label="Clear target spacing"
                      onClick={() => { setFieldDraft(null); void setGroupTargetGap(g.id, null); }} />
                  ) : unitTxt('mm')}
                </FieldBox>
              </div>
              {/* Bağlayıcı seti + delik yüzü çoğu rafta / dikmede tipten gelir → kapalı katlama (elle değiştirilmişse açık). */}
              {typeGroupsOf(groupPanelType(g)).length > 0 && (
                <div className="mt-1.5">
                <div className="flex items-center flex-wrap gap-1">
                  {typeGroupsOf(groupPanelType(g)).map(cg => <ConnectorSetSelect key={cg} group={cg} pick={g.connectorSets?.[cg]} inherit={bodyInherit(g.shapeId, cg)} scope={`every ${g.kind === 'divider' ? 'divider' : 'shelf'} of this group`}
                    onChange={id => setGroupConnectorSet(g.id, cg, id)} />)}
                  <div className="flex flex-1 min-w-[210px]">
                    <HoleFaceSelect type={groupPanelType(g)} plane={panelTypeDef(groupPanelType(g))?.plane === 'side' ? 'side' : 'horizontal'} pick={g.connectorFlip}
                      scope={`every ${g.kind === 'divider' ? 'divider' : 'shelf'} of this group`} onChange={flip => setGroupConnectorFlip(g.id, flip)} /></div>
                </div>
                </div>
              )}
              {pinRowOf(g) && <div className="flex flex-col gap-1.5 mt-1.5">
                <div data-pin-row-card title={g.clearance ? 'Gaps of this group' : `Gaps from the ${panelTypeLabel(groupPanelType(g) ?? 'adjustableShelf')} default`}>
                  <ClearanceRow value={groupClearanceOf(g)!} onChange={patch => { void setGroupClearance(g.id, patch); }} /></div>
                <PinRowEditor row={pinRowOf(g)!} onChange={patch => { void setGroupPinRow(g.id, patch); }} />
              </div>}
              <div className="mt-1.5" data-group-drawing title="Type a gap to move a panel · the lock keeps a gap when the volume changes">
            <GroupSchematic group={g} selectedIndex={selIdx(g.memberVfIds)} memberLabels={memberLabels(label, members, g.memberVfIds)}
              onEditGap={(k, v, pv) => { if (pv) previewGroupGap(g.id, k, v); else void editGroupGap(g.id, k, v); }}
              onToggleLock={k => toggleGroupGapLock(g.id, k)}
              onEditBegin={() => groupLayoutSnapshot(g.id)} onEditCancel={snap => restoreGroupLayout(g.id, snap as GroupLayoutSnap | null)}
              doorRefs={mvf.map(f => !!f?.doorBound)} backRefs={mvf.map(f => vfBackBound(f))}
              onToggleBackRef={i => { const f = mvf[i]; if (f) setVfBackBound(f.id, !vfBackBound(f)); }}
              onEditThickness={(i, v, pv) => { if (pv) previewGroupMemberThickness(g.id, i, v); else void setGroupMemberThickness(g.id, i, v); }}
              onSelectMember={i => { const id = g.memberVfIds[i]; if (id) setSelectedPanelRow(`vf-${id}`, sid); }}
              onToggleDoorRef={i => { const f = mvf[i]; if (f) setVfDoorBound(f.id, !f.doorBound); }} />
              </div>
            </CmdGroup>
            <VolumeSteps group={g} edit={stepEdit} setEdit={setStepEdit} />
          </>;
        },
      });
    };

    const doorCard = (g: DoorGroup, members: VirtualFace[], rowIdx: number, label: string) => cardShell(g.id, members, rowIdx, label, {
      selected: selectedDoorGroupId, select: setSelectedDoorGroupId, kind: 'door', count: doorMemberCount(g), name: doorGroupName(g), placeholder: 'Door',
      plural: 'doors / drawers', section: 'Doors & drawers', member: { door: g }, rename: v => renameDoorGroup(g.id, v), remove: () => deleteDoorGroupWithMembers(g.id),
      dims: <RowDims w={round1(g.rect.u1 - g.rect.u0)} h={round1(g.rect.v1 - g.rect.v0)} t={g.thickness} tLetter="T"
        title={`Door area width · height · thickness (${doorPlacementLabel(g.placement).toLowerCase()} door)`} />,
      body: () => {
        const parent = shapeById(g.shapeId, shapes);   // pahalı: kesimler yalnız kart açıkken çözülür
        const solvedTree = solveDoorTree(g);
        const rg = regionTools({
          gid: g.id, tree: g.tree, sel: doorNodeSel, setSel: setDoorNodeSel, depthOf: id => findSolvedNode(solvedTree, id)?.depth,
          split: setDoorNodeSplit, splitAt: splitDoorAtPanel, live: () => useAppStore.getState().doorGroups.find(x => x.id === g.id)?.tree,
          endRefPick: () => setDoorRefPickGroupId(null), whole: 'the whole area', one: 'the selected piece',
        });
        const leaves = doorLeaves(g.tree), allLeafIds = leaves.map(l => l.id);
        const typeTargets = rg.picked.length ? [...new Set(leafIdsUnder(g.tree, rg.picked))] : allLeafIds;
        const typeOf = (id: string) => leaves.find(l => l.id === id)?.type ?? 'left';
        const commonType = typeTargets.length && typeTargets.every(id => typeOf(id) === typeOf(typeTargets[0])) ? typeOf(typeTargets[0]) : null;
        // Şemada ilk tık en dış bölgeyi (çoğu zaman tüm alanı) seçer, ikinci tık parçayı: ipucu o an ne seçili olduğunu ve sonraki adımı söyler.
        // Kısa kapsam etiketi (açıklama yok): tek parça → boş · hepsi → "All n" · seçim → "a of n".
        const typeHint = allLeafIds.length === 1 ? ''
          : !rg.picked.length || typeTargets.length === allLeafIds.length ? `All ${allLeafIds.length}`
          : `${typeTargets.length} of ${allLeafIds.length}`;
        const refMode = doorRefPickGroupId === g.id;
        const splitMode: SplitMode = refMode ? 'ref' : doorSplitMode?.id === g.id ? doorSplitMode.mode : 'count';
        // ÇEKMECE: çekmece kapağının rozeti kartın SAĞINDA çekmece panelini açar; kart o sırada her zamanki gibi çalışır (boşluk, bölme, tip).
        const fit = drawerFit?.groupId === g.id ? drawerFit : null;
        const pickSplitMode = (m: SplitMode) => {
          if (m === 'ref') { setDoorAddPick(null); setDoorRefPickGroupId(g.id); return; }
          if (refMode) setDoorRefPickGroupId(null);
          setDoorSplitMode({ id: g.id, mode: m });
        };
        const addPick = doorAddPick?.id === g.id ? doorAddPick.axis : null;
        const toggleAddPick = (axis: 'u' | 'v') => {
          if (addPick === axis) { setDoorAddPick(null); return; }
          if (refMode) setDoorRefPickGroupId(null);
          setDoorAddPick({ id: g.id, axis });
        };
        // Her parça kendi grubu (listede kendi kartı); yeni kart bilinçli olarak otomatik AÇILMAZ/seçilmez — kapak kartı açık kalır.
        const onAddPick = (splitId: string, k: number, ats: number[]) => {
          if (!ats.map(at => addPanelAtDoorJoint(g.id, splitId, k, at)).some(pg => !!pg)) return;
          setDoorAddPick(null);
          setSelectedDoorGroupId(g.id);
          openCard(g.id);
        };
        const joints = doorJoints(solvedTree);
        const planeAx = doorPlaneAxes(g.axis);
        // addObstacles yalnız araya ekleme modunda: işaretsiz dikme/raflar da derzi keser.
        const nearPanels = parent ? doorNearPanels(g, parent, shapes, virtualFaces, panelGroups) : [];
        const addObstacles = parent && addPick ? doorNearPanels(g, parent, shapes, virtualFaces, panelGroups, undefined, true) : undefined;
        // Spacing: yoksa kapsamdaki ilk hedef gösterilir (iptal edilebilsin); iptal kapsamdaki o eksenli TÜM hedefleri kaldırır.
        const sizeOf = (ax: 'u' | 'v') => {
          const n = rg.splitNode;
          if (n.kind === 'split' && n.axis === ax && n.targetSize) return n.targetSize;
          return doorSpacingTargetsInScope(g.tree, rg.scope, ax)[0]?.targetSize ?? null;
        };
        const setSize = (ax: 'u' | 'v', mm: number | null) => {
          if (mm == null) { clearDoorSpacing(g.id, rg.scope, ax); return; }
          rg.select(rg.scope.map(id => setDoorNodeSpacing(g.id, id, ax, mm)).filter((x): x is string => !!x));
        };
        const sizeTitle = (ax: 'u' | 'v') => `${ax === 'u' ? 'Width' : 'Height'} one piece should have (mm) in ${rg.regionName}: `
          + 'the number of pieces is derived from the region length (nearest fit, equal pieces) and re-derived when the body resizes. '
          + 'Clear it (× or empty + Enter) to cancel the target — the current pieces stay.';
        const splitScope = rg.regionName;
        const drawerPick = {
          picked: fit ? fit.picks.map(p => p.leafId) : [],
          inner: drawerFrontsOf(g.shapeId).filter(f => f.groupId === g.id && f.inner).map(f => hostLeafOf(f.leafId)),
          placed: Object.fromEntries(drawerUnits.filter(u => u.doorGroupId === g.id).map(u => { const sv = solveDrawerUnit(u); return [u.leafId, sv.ok ? `Rail ${fmt1(sv.length)}` : 'Does not fit']; })),
          onPick: (leafId: string, add: boolean) => pickDrawerFront(g.shapeId, g.id, leafId, add, label),
          // Panel açıkken kapağın kendisine tık da çekmecesini seçer (kapak + kasa birlikte); kapalıyken kapak her zamanki gibi yalnız kapaktır.
          onLeaf: fit ? (leafId: string, add: boolean) => pickDrawerFront(g.shapeId, g.id, leafId, add, label) : undefined,
          blocked: fit ? Object.fromEntries(solveDrawerFit(fit).filter(r => !r.solve.ok && !!r.solve.error && !!r.plan.railId && !!r.plan.boxId).map(r => [r.front.leafId, r.solve.error as string])) : {},
        };
        return <>
          {/* Gruplar (KENAR ÇUBUĞU STANDARDI): kapaklar (montaj · kalınlık) · Layout (yöntem + resimli hücreler + eşitle) · tip · araya panel · çizim. */}
          <CmdGroup title="Doors & layout" right={g.bay ? <CardAction compact icon={PenLine} label="Bay" data-bay-edit
            title="Inner-drawer bay — change the uprights, the filler or the number of drawers (the drawers are rebuilt)"
            onClick={() => { const d = bayDraftOf(g.id); if (d) useAppStore.getState().setBayDraft(d); }} /> : undefined} desc={`${g.placement === 'outer' ? 'over the reference panels' : 'between the reference panels'} · layout: ${splitMode === 'count' ? `divide ${splitScope} into equal pieces` : splitMode === 'spacing' ? `size of one piece in ${splitScope} — the count follows` : 'split at a divider or shelf — the gap follows that panel'}`}>
          <div className="grid grid-cols-2 gap-x-1 mb-0.5" style={QB_CELL_ROW}>
            {/* Montaj: arkalık kartı ve yerleştirme komutuyla aynı dil — iki seçenek görünür düğme (açılır liste değil). */}
            <FieldBox label="Mount" title="Outer = over the reference panels, in front of them · Inner (inset) = between them, flush with their front">
              <div className="flex-1 min-w-0">
                <Segmented height={22} active={g.placement} onPick={k => { void setDoorPlacement(g.id, k as 'outer' | 'inner'); }} items={[
                  { key: 'outer', label: 'Outer', title: 'Outer door — over the reference panels, in front of them' },
                  { key: 'inner', label: 'Inner', title: 'Inner (inset) door — between the reference panels, flush with their front' },
                ]} />
              </div>
            </FieldBox>
            <FieldBox label="Thickness" title="Door thickness (mm)">
              <input {...draftInput(`${g.id}:t`, String(g.thickness), raw => {
                const v = parseNum(raw);
                if (Number.isFinite(v)) void setDoorThickness(g.id, v);
              })}
                inputMode="decimal" style={{ ...FIELD_INPUT, width: 34, textAlign: 'right' }} />
              {unitTxt('mm')}
            </FieldBox>
          </div>
          </CmdGroup>
          <div className="mt-1 mb-1"><SplitModeBar value={splitMode} onChange={pickSplitMode} /></div>
          <div className="grid gap-1 mb-2" data-door-layout style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) auto', gridAutoRows: splitMode === 'count' ? '58px' : '32px' }}>
            {splitMode === 'count' && <>
              <SplitCard axis="u" value={rg.countOf('u')} title={rg.countTitle('u')} onChange={n => rg.setCount('u', n)} />
              <SplitCard axis="v" value={rg.countOf('v')} title={rg.countTitle('v')} onChange={n => rg.setCount('v', n)} />
            </>}
            {splitMode === 'spacing' && <>
              <SizeBox label="Width each" className="!h-full" lead={<SplitArt axis="u" count={2} mark />} value={sizeOf('u')} title={sizeTitle('u')} onChange={mm => setSize('u', mm)} />
              <SizeBox label="Height each" className="!h-full" lead={<SplitArt axis="v" count={2} mark />} value={sizeOf('v')} title={sizeTitle('v')} onChange={mm => setSize('v', mm)} />
            </>}
            {splitMode === 'ref' && (
              <div className="col-span-2 min-w-0 flex items-center">
                <DockStatus ready text="Click a divider or shelf in the 3D view or the drawing below"
                  title={'Door-reference dividers and shelves glow amber in the 3D view (doors go transparent); click one in the 3D view or its band in the '
                    + "schematic. The door splits through the panel's middle and the joint is bound to the panel: when the panel moves, the doors follow. "
                    + 'Esc / another mode cancels.'} />
              </div>
            )}
            <CardAction icon={Equal} label="Equalize" className="!h-full px-3" title="Make all pieces the same size again (unlocks every size)" onClick={() => { void equalizeDoorGroup(g.id); }} />
          </div>
          {/* Tip değişince seçim KALIR (yaprak kimliği aynı): kullanıcı ardından başka tip seçerse yine yalnız o parça değişir, tüm kapaklar değil. */}
          <DoorTypeBar value={commonType} hint={typeHint} onPick={t => { void setDoorLeafTypes(g.id, typeTargets, t); }}
            disabled={doorCanEmpty(g, typeTargets) ? undefined : { empty: allLeafIds.length > 1 ? 'pick one piece first — one door or drawer must stay' : 'one door or drawer must stay — split the area first' }} />
          <JointPanelBar outer={g.placement === 'outer'} pick={addPick} onToggle={toggleAddPick}
            joints={{ u: joints.filter(j => j.axis === 'u').length, v: joints.filter(j => j.axis === 'v').length }}
            added={addPick ? panelGroups.filter(pg => pg.doorBond?.doorGroupId === g.id && pg.axis === planeAx[addPick]).length : 0}
            freeParts={addPick ? doorJointParts(joints, addObstacles ?? nearPanels, addPick).reduce((a, p) => a + p.free.length, 0) : 0} />
          {(() => {
            // Çekmece kapaklarının üstünde rozet durur; rozete tık çekmece panelini açar / çekmeceyi seçer (DrawerStep), başka yere tık bölge seçer.
            const schem = (
          <DoorSchematic group={g} selectedIndex={selIdx(g.memberVfIds)} selectedNodes={rg.picked} drawerPick={drawerPick} hingeMarks={doorHingeMarks(g)} handleCells={doorHandleCells(g)} onHandlePoint={(key, pt) => pickDoorHandlePoint(g.id, key, pt as Parameters<typeof pickDoorHandlePoint>[2])}
            memberLabels={memberLabels(label, members, g.memberVfIds)} cuts={parent ? cutsActing(g, collectDoorCuts(parent, shapes, virtualFaces)) : []}
            nearPanels={nearPanels} addObstacles={addObstacles}
            refPick={refMode} onRefPick={rg.onRefPick} onSplitAtPanel={rg.onSplitAtPanel}
            addPick={addPick} onAddPick={onAddPick} onRemovePick={pgId => { deletePanelGroupWithMembers(pgId); }}
            onEditSize={(sid, k, v, pv) => { void editDoorSize(g.id, sid, k, v, { preview: pv }); }}
            onToggleLock={(sid, k) => toggleDoorSizeLock(g.id, sid, k)}
            onEditSplitGap={(sid, k, v, pv) => { void setDoorSplitGap(g.id, sid, k, v, { preview: pv }); }}
            onEditEdgeGap={(edge, v, pv) => { void setDoorEdgeGap(g.id, edge, v, { preview: pv }); }}
            onEditLeaf={(lid, k, v, pv) => { void editDoorLeafSize(g.id, lid, k, v, { preview: pv }); }}
            onEditLeafGap={(lid, v, pv) => { void setDoorLeafGap(g.id, lid, v, { preview: pv }); }}
            onEditBegin={() => doorLayoutSnapshot(g.id)} onEditCancel={snap => restoreDoorLayout(g.id, snap as DoorLayoutSnap | null)}
            onToggleHalfOverlay={(edge, on) => { void setDoorHalfOverlay(g.id, edge, on); }}
            onEdgeOverlay={(edge, mode) => { void setDoorEdgeOverlay(g.id, edge, mode); }}
            onAlignJoint={(sid, k, vfId, a) => { void setDoorJointRef(g.id, sid, k, vfId, a); }}
            onJointOverlay={(sid, k, vfId, a) => { void setDoorJointOverlay(g.id, sid, k, vfId, a); }}
            onPathClick={rg.onPathClick} />
            );
            const withDrawers = DrawerStep ? <DrawerStep group={g} label={label}>{schem}</DrawerStep> : schem;
            // MENTEŞE: şemanın üstünde tek satırlık şerit (set · adet); "Details" kartın sağında menteşe panelini açar.
            return HingeStep ? <HingeStep group={g} label={label} leafIds={typeTargets}>{withDrawers}</HingeStep> : withDrawers;
          })()}
        </>;
      },
    });

    // Arkalık kartı: kanal bloğu, şema ve üyeler. Bölge seçimi kartın durumu; Panel ref modu store'da.
    const backCard = (g: BackGroup, members: VirtualFace[], rowIdx: number, label: string) => {
      // Satır W / H = parçaların gerçek dış ölçüsü (kanala giriş dahil); henüz üretilmemişse açıklık dikdörtgeni.
      const boxes = members.map(m => localBboxOf(panelOfVf(m.id, shapes)?.geometry)).filter((b): b is Box3 => !!b);
      const ext = boxes.length ? boxes.reduce((acc, b) => acc.union(b), boxes[0].clone()) : null;
      const kinds = new Set(backLeaves(g.tree).map(l => backPieceOf(g, l).placement));
      const typeTxt = kinds.size > 1 ? 'mixed nailed / grooved pieces' : `${BACK_TYPE_LABEL[[...kinds][0] ?? g.placement].toLowerCase()} back panel`;
      return cardShell(g.id, members, rowIdx, label, {
        selected: selectedBackGroupId, select: setSelectedBackGroupId, kind: 'back', count: backMemberCount(g), name: backGroupName(g),
        placeholder: 'Back', plural: 'back panels', section: 'Back panels', member: { back: g },
        rename: v => renameBackGroup(g.id, v), remove: () => deleteBackGroupWithMembers(g.id),
        dims: (() => {
          // Dış ölçü arkalığın DÜZLEM eksenlerinde (u/v): X yüzündeki arkalıkta u = Z (eski kod x/y okuyup kalınlığı W sanıyordu)
          const { u, v } = backPlaneAxes(g.axis);
          const span = (a: 0 | 1 | 2) => (ext ? ext.max.getComponent(a) - ext.min.getComponent(a) : 0);
          return <RowDims w={round1(ext ? span(u) : g.rect.u1 - g.rect.u0)} h={round1(ext ? span(v) : g.rect.v1 - g.rect.v0)}
            t={g.thickness} tLetter="T" title={`Back panel overall width · height (groove entry included) · thickness (${typeTxt})`} />;
        })(),
        body: () => {
          const parent = shapeById(g.shapeId, shapes);   // pahalı: kesimler / çözüm yalnız kart açıkken
          // Çözüm: iç dikdörtgen + parça dikdörtgenleri (her parça kendi tip / setback / inset / bini değerleriyle). Gövde yoksa kenar bilgisiz.
          const sol = (parent && solveBackGroup(g, parent, shapes)) || backFallbackSolution(g);
          const rg = regionTools({
            gid: g.id, tree: g.tree, sel: backNodeSel, setSel: setBackNodeSel, depthOf: id => findSolvedBackNode(sol.solved, id)?.depth,
            split: setBackNodeSplit, splitAt: splitBackAtPanel, live: () => useAppStore.getState().backGroups.find(x => x.id === g.id)?.tree,
            endRefPick: () => setBackRefPickGroupId(null), whole: 'whole back area', one: 'the selected piece',
          });
          const selMemberIdx = selIdx(g.memberVfIds);
          const leaves = backLeaves(g.tree);
          // Hedef parçalar (tip / setback): seçili bölgelerin yaprakları, yoksa seçili üye, yoksa tümü (grup varsayılanı).
          const memberLeaf = selMemberIdx >= 0 ? backLeafOfMember(g, selMemberIdx) : undefined;
          const scoped = rg.picked.length > 0 || !!memberLeaf;
          const targetLeafIds = rg.picked.length ? leafIdsUnder(g.tree, rg.picked) : memberLeaf ? [memberLeaf.id] : leaves.map(l => l.id);
          const targetPieces = targetLeafIds.map(id => { const n = findBackNode(g.tree, id); return backPieceOf(g, n && n.kind === 'leaf' ? n : null); });
          const commonPlacement: BackPlacement | null =
            targetPieces.length && targetPieces.every(p => p.placement === targetPieces[0].placement) ? targetPieces[0].placement : null;
          const grooved = targetPieces.filter(p => p.placement === 'inner');
          const isGrooved = grooved.length > 0;   // hedef parçalarda kanallı var → kanal bloğu etkin; yoksa çakma görünümü, paylar pasif
          const setbackVal = grooved.length ? grooved[0].setback : backSetbackOf(g);
          const setbackMixed = grooved.some(p => Math.abs(p.setback - setbackVal) > 0.05);
          const pieceLabel = (leafId: string) => {
            const li = leaves.findIndex(l => l.id === leafId);
            return memberLabel(label, members, g.memberVfIds[li], li);
          };
          const typeHint = !scoped ? 'All pieces' : targetLeafIds.length === 1 ? `Piece ${pieceLabel(targetLeafIds[0])}` : `${targetLeafIds.length} pieces`;
          // KANAL PAYI kapsamı: şemada bir kenarın "±" rozeti seçiliyse yalnız o kenar, değilse grup değeri (aynı satırda).
          const clearF = backClearEdge?.id === g.id ? vfById(backClearEdge.vfId) : undefined;
          const clearVf = clearF?.id, clearName = clearF ? panelNameOf(clearF) : '';
          const clearOwn = !!clearVf && backGrooveClearOverridden(g, clearVf);
          const gc = backGrooveClearOf(g, clearVf);
          const commit = (field: BackField) => (raw: string) => {
            const v = parseNum(raw);
            if (!Number.isFinite(v)) return;
            if (field === 't') void setBackThickness(g.id, v);
            else if (field === 'setback') void setBackSetback(g.id, v, scoped ? targetLeafIds : []);
            else void setBackGrooveClear(g.id, { [GROOVE_KEY[field]]: v }, clearVf);
          };
          // Görsel ipucu: üzerine gelinen değerin anahtarı → kesit diyagramı + şema vurgusu.
          const hintKey = backHint?.id === g.id ? backHint.key : null;
          const onHint = (k: string | null) => setBackHint(k ? { id: g.id, key: k } : null);
          const cell = (name: string, field: BackField, value: number, o: { accent?: boolean; passive?: boolean; mixed?: boolean } = {}) => (
            <HintCell label={name} hintKey={field} active={hintKey === field} onHint={onHint} accent={o.accent} passive={o.passive}>
              <input {...draftInput(`${g.id}:${field}:${clearVf ?? ''}`, String(value), commit(field))} {...(o.passive ? { value: '0' } : {})}
                inputMode="decimal" placeholder={o.mixed ? '…' : undefined} disabled={o.passive}
                style={{
                  ...FIELD_INPUT, width: 30, flexShrink: 0, textAlign: 'right', ...(o.mixed ? { color: INK.accentInk } : {}), ...(o.passive ? PASSIVE_INPUT : {}),
                }} />
              {unitTxt('mm')}
            </HintCell>
          );
          const pas = { accent: !!clearVf, passive: !isGrooved };
          return <>
            {HangerStep && !g.drawerBottom && <HangerStep group={g} label={label} />}
            {/* Montaj satırı (kapak kartıyla aynı dil): Mount = Nailed | Grooved + hangi parçalara uygulandığı. */}
            <CmdGroup title="Mount & groove" desc={`mount applies to the pieces selected in the drawing — none selected = all · ${isGrooved ? 'hover a value to see it on the section' : 'nailed back — no groove'} · columns / rows split the back`}>
            <div className="grid grid-cols-3 gap-x-1 mb-0.5" style={QB_CELL_ROW}>
              <FieldBox label="Mount" className="col-span-2"
                title="Nailed = on the rear edges of the body panels · Grooved = in a groove cut into them, set back from the rear. Applies to the pieces selected in the schematic (none = all).">
                <div className="flex-1 min-w-0">
                  <Segmented height={22} active={commonPlacement} onPick={k => { void setBackPlacement(g.id, k as BackPlacement, scoped ? targetLeafIds : []); }}
                    items={[{ key: 'outer', label: BACK_TYPE_LABEL.outer, title: BACK_TYPE_TITLE.outer }, { key: 'inner', label: BACK_TYPE_LABEL.inner, title: BACK_TYPE_TITLE.inner }]} />
                </div>
              </FieldBox>
              <ReadCell label="Pieces" title="Which pieces the mount and setback apply to — click pieces in the schematic to narrow it down">
                <span className="truncate text-[11.5px] font-semibold text-stone-600 pr-1">{typeHint}</span>
              </ReadCell>
            </div>
            <div className="mb-0.5 flex gap-1.5" style={{ height: BACK_BLOCK_H }} onMouseLeave={() => setBackHint(null)}>
              <div className="relative shrink-0 h-full" style={{ width: `min(${BACK_DIAGRAM_W}px, 37%)` }}>
                <BackGrooveDiagram active={hintKey} grooved={isGrooved} t={g.thickness} setback={isGrooved ? setbackVal : 0} front={gc.front} rear={gc.back}
                  depth={gc.depth} className="w-full h-full" />
                {/* Kenar kapsamı (şemadaki ± rozeti): yalnız bir kenar seçiliyken. */}
                {clearVf && (
                  <div className="absolute bottom-1 right-1 flex items-center gap-[2px]">
                    <button type="button" onClick={e => { stop(e); setBackClearEdge(null); }}
                      className="h-[18px] pl-1.5 pr-1 rounded-full flex items-center gap-[2px] bg-[#fff4ec] ring-1 ring-orange-300 text-[#c2410c] text-[10px] font-semibold hover:bg-orange-100 max-w-[110px]">
                      <span className="truncate">{clearName}</span><X size={9} strokeWidth={2.6} className="shrink-0" /></button>
                    {clearOwn && (
                      <button type="button" onClick={e => { stop(e); void resetBackGrooveClear(g.id, clearVf); }}
                        className="w-[18px] h-[18px] rounded-full flex items-center justify-center bg-[#fff4ec] ring-1 ring-orange-300 text-[#c2410c] hover:bg-orange-100">
                        <RotateCcw size={9} strokeWidth={2.4} />
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0 grid grid-cols-2 gap-x-1" style={{ gridTemplateRows: 'repeat(4, minmax(0, 1fr))', rowGap: BACK_ROW_GAP }}>
                {cell('Thickness', 't', g.thickness)}
                {cell('Setback', 'setback', setbackVal, { accent: scoped && isGrooved, passive: !isGrooved, mixed: setbackMixed })}
                {cell('Front gap', 'gf', gc.front, pas)}
                {cell('Rear gap', 'gb', gc.back, pas)}
                {cell('Bottom gap', 'gd', gc.depth, pas)}
                <div className={`${READ_CELL} ${isGrooved ? '' : 'opacity-60'}`} title="Groove width × depth (In = entry into the panel, set per edge in the schematic)">
                  <span className={`flex-1 min-w-0 truncate ${CELL_LABEL}`}>Groove</span>
                  <span className="whitespace-nowrap pr-1" style={{ ...FIELD_INPUT, width: 'auto', color: INK.soft }}>
                    {isGrooved ? <>
                      {fmt1(g.thickness + gc.front + gc.back)}
                      <span className="yago-unit"> × In + {fmt1(gc.depth)}</span>
                    </> : '—'}
                  </span>
                </div>
                <CountBox label="Columns" value={rg.countOf('u')} title={rg.countTitle('u')} onChange={n => rg.setCount('u', n)} />
                <CountBox label="Rows" value={rg.countOf('v')} title={rg.countTitle('v')} onChange={n => rg.setCount('v', n)} />
              </div>
            </div>
            </CmdGroup>
            <SectionHead label="Drawing" hint="click a piece to change only it · type a size to move a joint" className="px-0.5 pt-2.5 pb-1" />
            <BackSchematic group={g} solution={sol} selectedIndex={selMemberIdx} selectedNodes={rg.picked}
              memberLabels={memberLabels(label, members, g.memberVfIds)}
              cuts={parent ? cutsActing(g, collectBackCuts(parent, shapes, virtualFaces)) : []}
              nearPanels={parent ? backNearPanels(g, parent, shapes, virtualFaces, panelGroups) : []}
              refPick={backRefPickGroupId === g.id} onRefPick={rg.onRefPick} onSplitAtPanel={rg.onSplitAtPanel}
              onEditSize={(sid, k, v, pv) => { void editBackSize(g.id, sid, k, v, { preview: pv }); }}
              onToggleLock={(sid, k) => toggleBackSizeLock(g.id, sid, k)}
              onEditSplitGap={(sid, k, v, pv) => { void setBackSplitGap(g.id, sid, k, v, { preview: pv }); }}
              onEditInset={(edge, mm, ids, pv) => { void setBackEdgeInset(g.id, edge, mm, ids, { preview: pv }); }}
              onEditJointIn={(edge, mm, ids, pv) => { void setBackJointIn(g.id, edge, mm, ids, { preview: pv }); }}
              onEditBegin={() => backLayoutSnapshot(g.id)} onEditCancel={snap => restoreBackLayout(g.id, snap as BackLayoutSnap | null)}
              onEditCover={(edge, mm, ids, pv) => { void setBackEdgeCover(g.id, edge, mm, ids, { preview: pv }); }}
              onToggleEdgeRel={edge => { void setBackEdgeRel(g.id, edge, edgeRelOf(g, edge) === 'nail' ? 'groove' : 'nail'); }}
              onToggleJointRel={(sid, k) => { void setBackJointRel(g.id, sid, k, backJointRelOf(g.tree, sid, k) === 'nail' ? 'groove' : 'nail'); }}
              clearVfId={clearVf} onPickClearEdge={vfId => setBackClearEdge(clearVf === vfId ? null : { id: g.id, vfId })}
              grooveHint={hintKey === 'gf' || hintKey === 'gb' || hintKey === 'gd' ? hintKey : null}
              onPathClick={rg.onPathClick} />
          </>;
        },
      });
    };

    /* İÇ ÇEKMECE KUTUSU satırı (Goker, 14 Ara 2026: "quick body gibi ayrı bir adım"): bölmenin parçalarının hemen önünde; tıklayınca bölmenin
       sihirbazı (ayar + 3B sahne) açılır, Update yalnız değişen panelleri revize eder. × = bölmenin hepsi (parçalar, önler, çekmeceler). */
    const bayRow = (door: DoorGroup) => {
      const b = door.bay!, cfg = normalizeBay(b.config), key = `bay-${door.id}`, sel = bayEditing?.editOf === door.id;
      const parts = (b.partGroupIds ?? []).filter(id => panelGroups.some(g => g.id === id)).length, drawers = drawerUnits.filter(u => u.doorGroupId === door.id).length;
      const sideTxt = { left: 'left gap', right: 'right gap', both: 'gaps both sides', none: 'no gap' }[cfg.sides];
      const fills = [bayFill(cfg, true), bayFill(cfg, false)].filter(x => x !== 'none').map(x => (x === 'L' ? 'L' : 'flat'));
      const sub = `${cfg.mode === 'cabinet' ? 'extra cabinet' : 'upright'} · ${sideTxt}${fills.length ? ` · ${fills.join(' + ')} filler` : ''}`;
      const toggle = (e: React.MouseEvent) => { stop(e); useAppStore.getState().setBayDraft(sel ? null : bayDraftOf(door.id)); };
      const gapCell = (left: boolean): string => (bayGap(cfg, left) ? String(bayGap(cfg, left)) : '—');
      return rowShell({
        key, open: false, sel, head: true, lead: <span className="shrink-0 w-[14px] ml-[2px] self-stretch" />, onToggle: toggle,
        title: `Inner drawer box · ${sub} — its parts are inside this frame; open its settings and the 3D scene; Update revises only the panels that change`,
        num: 'I', kind: 'bay', count: parts,
        name: <span className="flex-1 min-w-0 h-[22px] px-[5px] flex items-center gap-1.5 text-[11.5px] font-semibold text-stone-800 truncate select-none" data-bay-row={door.id}>
          Inner drawer box<span className="min-w-0 truncate text-[10.5px] font-medium text-stone-500">· {sub}</span>
        </span>,
        // tek hücre (çekmece adedi): boşluklar başlığın yanındaki özet yazıda — ad kesilmesin
        dims: <RowInfo sep="·" title={`${drawers || cfg.count} drawer${(drawers || cfg.count) === 1 ? '' : 's'} · left gap ${gapCell(true)} · right gap ${gapCell(false)}`} parts={[`${drawers || cfg.count} drawer${(drawers || cfg.count) === 1 ? '' : 's'}`]} />,
        trail: <RowDelBtn title="Remove the whole inner drawer box: its uprights / cabinet, fillers, drawer fronts and drawers"
          onClick={() => { if (sel) useAppStore.getState().setBayDraft(null); void removeDrawerBay(door.id); }} />,
        body: () => null,
      });
    };
    const bayOfRow = (row: Row): DoorGroup | null => {
      if (row.kind !== 'group' && row.kind !== 'door') return null;
      const id = row.group.id;
      return doorGroups.find(d => d.bay && d.shapeId === sid && (d.id === id || (d.bay.partGroupIds ?? []).includes(id))) ?? null;
    };
    const renderRow = (row: Row, rowIdx: number) => {
      const label = String(rowIdx + 1);
      return row.kind === 'vf' ? vfRow(row.vf, rowIdx, label, {})
        : row.kind === 'plinth' ? plinthRow(row.set, rowIdx, label)
        : row.kind === 'door' ? doorCard(row.group, row.members, rowIdx, label)
        : row.kind === 'back' ? backCard(row.group, row.members, rowIdx, label)
        : groupCard(row.group, row.members, rowIdx, label);
    };
    const quickParts = quickBodyVfsOf(sid, svf).length, quickSaved = quickBodyOf(selectedShape);
    const notchList = notchesOf(selectedShape);

    // ODAK GÖRÜNÜMÜ: açık olan tek şey listenin yerine; nerede olunduğu ve geri dönüş üstteki gezinti şeridinde (‹ / Esc → listeye).
    // Kapanınca satırlar sırayla belirir (yago-row-in).
    if (focusKey) {
      const idx = rows.findIndex(r => rowKeyOf(r) === focusKey);
      const focusNotch = focusKey.startsWith('notch-') ? notchList.find(n => notchRowKey(sid, n.id) === focusKey) ?? null : null;
      const focused = focusKey.startsWith('quick-') ? (quickParts && quickSaved ? quickRow(quickSaved, quickParts) : null) : focusNotch ? notchRow(focusNotch)
        : idx >= 0 ? renderRow(rows[idx], idx) : null;
      if (focused) {
        const r = idx >= 0 ? rows[idx] : null;
        focusWide = !r || r.kind === 'door' || r.kind === 'back';
        const name = focusNotch ? `${focusNotch.kind === 'beam' ? 'Beam' : 'Column'} notch` : !r ? 'Body settings' : r.kind === 'vf' ? panelNameOf(r.vf) : r.kind === 'plinth' ? plinthName(r.set)
          : r.kind === 'group' ? groupName(r.group) : r.kind === 'door' ? doorGroupName(r.group) : backGroupName(r.group);
        return [
          <NavLevel key="nav-focus" tab="assembly" depth={1} label={r ? rowNavLabel(String(idx + 1), name) : name} onBack={closeFocus} />,
          <div key={`focus-${focusKey}`} className="yago-expand">{focused}</div>,
        ];
      }
    }

    /* GRUP ÇERÇEVELERİ (Goker, 14 Ara 2026): hızlı gövdenin yerleştirdiği parçalar "Body" başlığıyla, iç çekmece kutusunun parçaları kendi
       başlığıyla TEK ÇERÇEVEDE — grubun nerede bittiği çerçevenin altından belli. Sıra elle değişip grup bölünürse her parça kendi çerçevesinde
       (başlık yalnız ilkinde). Sürükle-bırak aynen çalışır: çerçeve yalnız görünüştür, satırların sırası / bırakma alanları değişmez. */
    const quickSet = quickPlinthSetOf(sid, plinthSets)?.id ?? null, hasQuick = !!(quickParts && quickSaved);
    const segOf = (row: Row): string | null => {
      const bay = bayOfRow(row); if (bay) return `bay-${bay.id}`;
      // kertik panelleri (ve "arkalık" seçilen yüzün arkalığı) kendi kertiğinin çerçevesinde
      const nk = row.kind === 'vf' ? row.vf.notch?.id : row.kind === 'back' ? notchList.find(n => !!row.group.notchKey?.startsWith(`${n.id}:`))?.id : undefined;
      if (nk && notchList.some(n => n.id === nk)) return `notch-${nk}`;
      if (!hasQuick) return null;
      return (row.kind === 'vf' && row.vf.quickBody) || (row.kind === 'back' && row.group.quickBody) || (row.kind === 'plinth' && row.set.id === quickSet) ? 'quick' : null;
    };
    const runs: Array<{ seg: string | null; nodes: React.ReactElement[] }> = [], headDone = new Set<string>();
    const elements = { push: (seg: string | null, node: React.ReactElement) => { const last = runs[runs.length - 1]; if (last && last.seg === seg) last.nodes.push(node); else runs.push({ seg, nodes: [node] }); } };
    rows.forEach((row, rowIdx) => {
      const draggingThis = dragIndex === rowIdx, dropHere = dropIndex === rowIdx, seg = segOf(row);
      // grubun başlık satırı: parçalarından ilkinin hemen önünde (bir kez), aynı çerçevede
      if (seg && !headDone.has(seg)) {
        headDone.add(seg);
        const bay = bayOfRow(row);
        const nh = seg.startsWith('notch-') ? notchList.find(n => `notch-${n.id}` === seg) : undefined;
        elements.push(seg, bay ? <div key={`wrap-bay-${bay.id}`} className="yago-row-in">{bayRow(bay)}</div>
          : nh ? <div key={`wrap-${seg}`} className="yago-row-in">{notchRow(nh)}</div>
          : <div key="wrap-quick" className="yago-row-in">{quickRow(quickSaved!, quickParts)}</div>);
      }
      elements.push(seg, 
        // çerçevesiz satır çerçevedekilerle aynı hizada (çerçevenin 3 px iç payı kadar içeride) → araç sütunları başlık satırıyla hep hizalı
        <div key={`wrap-${rowKeyOf(row)}`} className={`yago-row-in ${seg ? '' : 'mx-[3px]'} ${dropHere ? 'rounded-[10px] ring-1 ring-amber-300 bg-[#fffbf0]' : ''}`}
          style={{ animationDelay: `${Math.min(rowIdx + 1, 14) * 22}ms` }}
          onDragOver={e => {
            if (dragIndex === null || draggingThis) return;
            e.preventDefault(); e.dataTransfer.dropEffect = 'move';
            if (dropIndex !== rowIdx) setDropIndex(rowIdx);
          }}
          onDrop={e => { e.preventDefault(); if (dragIndex !== null) void onRowDropBelow(dragIndex, rowIdx); }}>
          {renderRow(row, rowIdx)}
        </div>
      );
      if (dropHere && !draggingThis) elements.push(seg, <div key={`${rowKeyOf(row)}-drop-ind`} className={`${DROP_BAND} -my-0.5`} />);
    });
    const out: React.ReactElement[] = runs.flatMap((r, i) => (r.seg
      ? [<div key={`frame-${r.seg}-${i}`} data-row-frame={r.seg.startsWith('bay-') ? 'bay' : r.seg.startsWith('notch-') ? 'notch' : 'quick'} className={ROW_FRAME}>{r.nodes}</div>] : r.nodes));
    // Bırakma hep satırın ALTINA olduğundan en üste taşıma için ayrı bırakma alanı gerekir.
    if (dragIndex !== null && dragIndex !== 0 && rows.length > 0) {
      out.unshift(
        <div key="drop-top" className="h-4 -mb-1 flex items-center"
          onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dropIndex !== -2) setDropIndex(-2); }}
          onDrop={e => { e.preventDefault(); if (dragIndex !== null) void doReorder(idsOf(rows[dragIndex]), idsOf(rows[0])[0]); }}>
          {dropIndex === -2 && <div className={`${DROP_BAND} w-full`} />}
        </div>
      );
    }
    // (paneli olmayan kertiğin — boş küp, bütün yüzleri kaldırılmış — başlığı da en başta durur: seçenekleri yine oradan açılır)
    for (const n of [...notchList].reverse()) if (!headDone.has(`notch-${n.id}`)) out.unshift(<div key={`wrap-notch-${n.id}`} className="yago-row-in mx-[3px]">{notchRow(n)}</div>);
    // (hızlı gövdenin hiçbir parçası listede yoksa başlığı yine en başta durur)
    if (hasQuick && !headDone.has('quick')) out.unshift(<div key="wrap-quick" className="yago-row-in">{quickRow(quickSaved!, quickParts)}</div>);
    out.unshift(<PartsHead key="parts-head" count={rows.length + (hasQuick ? 1 : 0)} />);
    if (bodySteps) out.unshift(bodySteps);
    return out;
  };

  /* Hızlı gövde: liste üstünde ya da Body satırında; onay → servis, bitince mod kapanır. */
  const onQuickBodyApply = async (cfg: QuickBodyConfig, revise = false) => {
    if (!selectedShape || quickBodyBusy) return;
    setQuickBodyBusy(true);
    try {
      await applyQuickBody(selectedShape.id, cfg);
      // Onaydan sonra satır / şerit kapanır.
      if (revise) { setQuickDraft(null); setSelectedPanelRow(null); } else setQuickBodyMode(false);
    } catch (e) { console.error('[YAGO][HIZLI-GÖVDE] hata:', e); }
    finally { setQuickBodyBusy(false); }
  };

  const faceList = selectedShape && (!pickActive || partsInCmd) ? renderFaceList() : null;
  /* DAR KİP (küçük ekran): kenar çubuğu PARÇA LİSTESİNİN genişliğinde kalır (Goker, 15 Ara 2026: "panel, raf ve dikme atarken sol bar gereksiz
     genişliyor; mümkün oldukça arayüz genişliğini panel listesindeki gibi tut"). Panel / raf / dikme / kapak / arkalık / baza yerleştirmesi ve
     panel · raf · dikme · baza kartları dar kalır; yalnız geniş alan isteyenler genişler: hızlı gövde, iç çekmece sihirbazı, kapak ve arkalık
     kartları (resimli seçenek kartları), çekmece atölyesi. */
  const slimList = !!selectedShape && !quickBodyMode && !bayOpen && !focusWide && !drawerSampleBusy;
  useEffect(() => { useSidebarNav.setState({ slim: slimList }); }, [slimList]);
  useEffect(() => () => useSidebarNav.setState({ slim: false }), []);
  return (
    <div className="relative flex flex-col h-full min-h-0">
      <style>{LIST_CSS}</style>
      {/* Örnek kasa kurulurken (birkaç saniye) sahne kenara alınır: liste o sırada örnek kasanın panellerini gösterirdi — üstü örtülür. */}
      {drawerSampleBusy && (
        <div className="absolute inset-0 z-10 bg-[#f8f6f2] flex items-start justify-center pt-16" data-sample-busy>
          <div className="text-center">
            <div className="mx-auto mb-2 w-6 h-6 rounded-full border-2 border-[#e3ddd4] border-t-[#ea580c] animate-spin" />
            <div className="text-[12.5px] font-semibold text-stone-800">Adding a sample rail and drawer box…</div>
            <div className="text-[11px] text-stone-500 mt-0.5">once — they stay in Accessories</div>
          </div>
        </div>
      )}
      {selectedShape && <NavLevel tab="assembly" depth={0} label={bodyLabel(selectedShape)} />}
      <SceneCommandDock />
      <PlacementDocks shape={selectedShape} bayStage={bayStage} />
      {selectedShape ? (
        // Kaydırma kenar çubuğunun kendisinde: burada kaydırma kabı OLMAMALI — yoksa komut başlığı (sticky) yapışmaz.
        <div className="flex-1 min-h-0">
          {quickBodyMode && (
            <QuickBodyPanel shape={selectedShape} cfg={quickBodyConfig} setCfg={setQuickBodyConfig} busy={quickBodyBusy}
              existingCount={virtualFaces.filter(vf => vf.shapeId === selectedShape.id && !vf.interior).length}
              onApply={() => { void onQuickBodyApply(useAppStore.getState().quickBodyConfig); }} onExit={() => setQuickBodyMode(false)} Stage={quickStage} />
          )}
          {/* Bir yerleştirme komutu açıkken kenar çubuğu O KOMUTTUR: parça listesi katlanır (tek tıkla açılır); yerleşince / kapanınca geri gelir. */}
          {pickActive && partRowCount(selectedShape, virtualFaces) > 0 && (
            <button type="button" data-parts-fold aria-expanded={partsInCmd} onClick={() => setPartsInCmd(v => !v)} title={partsInCmd ? 'Hide the parts list' : 'Show the parts list while the tool is open'}
              className="w-full h-[30px] mt-1 px-2 rounded-[8px] flex items-center gap-2 text-left hover:bg-[#f1ede6] transition-colors" style={{ fontFamily: UI_FONT }}>
              <ChevronRight size={13} strokeWidth={2.2} className={`shrink-0 text-stone-500 transition-transform duration-200 ${partsInCmd ? 'rotate-90' : ''}`} />
              <span className="yago-section">Parts of this body</span>
              <span className="text-[10.5px] font-medium tabular-nums text-[#a39b91]">{partRowCount(selectedShape, virtualFaces)}</span>
            </button>
          )}
          {(!pickActive || partsInCmd) && <div className="px-0.5 pb-2 space-y-[2px]">{faceList}</div>}
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center"><div className="text-center text-stone-400 text-xs py-4">No shape selected</div></div>
      )}
    </div>
  );
}
