/* MENTEŞE ARAYÜZLERİ (çekirdek: HingeService). ÜÇ AYRI YER — her biri tek iş yapar:
   1) Accessories › Hinges      — MENTEŞENİN KENDİSİ: tür (tam bini · yarım bini · içerlek · kör köşe · kırma · robot · açılı) + iki resim:
                                   KAPAK (tas kenardan A · tas ↔ vida B · iki vida arası C) ve GÖVDE (önden D · iki delik arası E; "I" tabanda
                                   delikler yataya döner). Üstte temsili 3B model (Hinge / Holes).
   2) Accessories › Hinge sets  — KURALLAR: hangi kapak durumuna hangi menteşe + kapak boyuna göre kaç menteşe, uçlardan ne kadar içeride,
                                   hangileri FRENLİ (kapı resminde menteşeye tık). Setler çoğaltılır; yıldızlı set kapakla kendiliğinden gelir.
   3) Kapak kartı               — "Hinges" şeridi (set · adet) + kartın SAĞINDAN açılan panel: set seçimi, kapak kapak tür / menteşe / adet /
                                   yerler / frenli. Değişiklik hemen sahnede görünür; delikler arkasından kesilir (yalnız değişen paneller).
   Hepsi aynı resim dilini kullanır: turuncu dolu = frenli, içi boş = frensiz.
   DİZİLİM TAHTASI (`HingeBoard`) set düzenleyicisinde ve kapak panelinde AYNIDIR: büyük kapak resmi, menteşe kenarının dışında aralık zinciri
   (değerler çipin içinde yazılır), iki kip — Even (eşit; her menteşenin yanında ± sapma kutusu) · By gaps (aralıklar raf boşlukları gibi:
   açık / pinli / kilitli). Sette boy aralığı başına ve TEMSİLİ bir kapak boyunda; kapak panelinde o kapağın gerçek boyunda. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei/core/OrbitControls';
import { AlertTriangle, ArrowLeft, BookOpen, Check, ChevronRight, Copy, Lock, Minus, MousePointerClick, MoveHorizontal, MoveVertical, Pencil, Pin, Plus, RotateCcw, Star, Trash2, Unlock, X } from 'lucide-react';
import {
  type BackGroup, type DoorGroup, type GapSpec, type Handle, type HandleCat, type HandleHole, type Hanger, type HangerBackHole, type HangerCut, type HangerFit, type HangerKind, type HangerXRef, type Hinge, type HingeFit, type HingeHoles, type HingeKind, type HingeLayoutMode, type HingePlate, type HingeRange, type HingeSet, type Lift, type LiftFit,
  type LiftHingeMode, type LiftHole, type LiftKind, useAppStore, useStoreFields,
} from './store';
import { Icon, UI_FONT, useEscapeOwner, EditorBar, NavLevel  } from './Ui';
import { HDL_W, PANEL_SLIDE, inFocus, playPanelEntrance, useChrome } from './store';
import { occludes, solidHit } from './MaterialService';
import { setHdlOpen, useDraft } from './Draft';
import { DockBar, P, PANEL_CSS } from './DraftView';
import { CardAction, LibRow, PicPick, QbNum, QbSection, QbSwitch, unitTxt } from './Assembly';
import { fmt1, parseNum, stop } from './PanelSchematics';
import { MetalMat, type MetalKind } from './Scene';
import { round1, cloneJson as clone } from './Geometry';
import { gapMode, passiveGapIndex } from './PanelGroupService';
import { panelNameOf } from './ConnectorService';
import { DOOR_TYPE_LABEL } from './DoorService';
import {
  type HingeTone, HINGE_BRANDS, HINGE_GAP_MIN, HINGE_KINDS, HINGE_KIND_LABEL, HINGE_KIND_SUB, HINGE_MAX, HINGE_PLATE_LABEL, HINGE_PLATE_SUB, type HingeDoor, cycleDoorHingeGap, defaultHingeSet, deleteHinge,
  deleteHingeSet, duplicateHinge, duplicateHingeSet, gapsFromSpots, groupHinges, hingeMesh, hingeParts, hingePrism, hingeRangeLabel, hingeRangePlan, hingeRangeRef, hingeRep, hingeScreen,
  hingeSetSummary, hingeSetUseCount, hingeSummary, hingeTotals, hingeUseCount, hingeWithKind, newHinge, newHingeRange, newHingeSet, normalizeHinge, normalizeHingeSet, normalizeRanges,
  openHingePanel, rangeWithCount, rangeWithDev, rangeWithGap, rangeWithGapMode, rangeWithMode, rangeWithRef, resetDoorHinge, saveHinge, saveHingeSet, setDefaultHingeSet, setDoorHingeCount,
  setDoorHingeDev, setDoorHingeEnd, setDoorHingeGap, setDoorHingeKind, setDoorHingeMode, setDoorHingeModel, setDoorHingeOff, setDoorHingeSet, setDoorHingeSoft, softDefault,
  LIFT_BRANDS, LIFT_HINGE_LABEL, LIFT_HOLE_MAX, liftSided, LIFT_KINDS, LIFT_KIND_LABEL, LIFT_KIND_SUB, type LiftDoor, defaultLiftFor, deleteLift, duplicateLift, groupLifts, liftDoorType, liftSummary, liftTotals, liftTrust, LIFT_TRUST_TITLE,
  liftUseCount, liftWithKind, newLift, openLiftPanel, resetDoorLift, saveLift, setDefaultLift, setDoorLiftCount, setDoorLiftHinge, setDoorLiftModel, setDoorLiftOff, setDoorLiftSide,
  HANDLE_CATS, HANDLE_CAT_LABEL, HANDLE_HOLE_MAX, HANDLE_PICKS, HANDLE_PICK_LABEL, HANDLE_PICK_SUB, HANDLE_SCOPES, HANDLE_SCOPE_LABEL, HANDLE_SCOPE_SUB, type HandleDoor, type HandlePick, type HandleScope, type HandleStep,
  applyHandle, applyHandleToDoor, bodyHandles, defaultHandle, deleteHandle, duplicateHandle, groupHandles, handleHolesAbs, handleModelMatrix, handlePickOf, handlePlaceOf, handleRepMesh, handleScopeCount, handleSummary, handleTargetOfShape, handleWithKind, handleWithShape, newHandle,
  saveHandle, saveHandleRule, setDoorHandleCount, setGroupHandleAll,
} from './HingeService';
import { accessoryGeometryNow, deleteAccessoryModel, onAccessoryGeometry } from './AccessoryService';
import {
  HANGER_BRANDS, HANGER_HOLE_MAX, HANGER_KINDS, HANGER_KIND_LABEL, HANGER_KIND_SUB, HANGER_SPOTS, HANGER_SPOT_LABEL, HANGER_TRUST_TITLE, type BackHangers, defaultHanger, deleteHanger, duplicateHanger,
  groupHangers, hangerSpotOn, hangerSummary, hangerTotals, hangerTrust, hangerUseCount, hangerWithKind, newHanger, openHangerPanel, saveHanger, setBackHanger, setBackHangerSpot, setDefaultHanger,
} from './HangerService';

type P2 = [number, number];
const ICON_BTN = 'shrink-0 w-[24px] h-[24px] flex items-center justify-center rounded-[6px] text-stone-400 hover:text-stone-900 hover:bg-[#ece7e0] transition-colors';
const DEL_BTN = `${ICON_BTN} hover:!text-red-600 hover:!bg-red-50`;
/** Ortak renkler: ahşap (kapak / gövde) · metal · frenli turuncusu · ölçü mürekkebi. */
const HC = { door: '#f4ecdc', host: '#e7d9c0', other: '#eee4d2', line: '#9a8f80', metal: '#b3bac2', dark: '#858c94', soft: '#ea580c', ink: '#44403c', mute: '#a39b91', hole: '#292524' } as const;

// ═════════════════════════════════════════ ORTAK PARÇALAR ═════════════════════════════════════════
const LetterBadge = ({ letter, on }: { letter: string; on?: boolean }) => (
  <span className={`shrink-0 w-[16px] h-[16px] rounded-full flex items-center justify-center text-[9.5px] font-bold ${on ? 'bg-[#ea580c] text-white' : 'bg-[#44403c] text-white'}`}>{letter}</span>
);
/** Değer hücresi: [harf] etiket …… değer mm. Üzerine gelince / yazarken resimdeki aynı harfli ölçü yanar. */
function Cell({ letter, label, k, hint, onHint, title, children }: { letter?: string; label: string; k?: string; hint?: string | null; onHint?: (k: string | null) => void; title?: string; children: React.ReactNode }) {
  const on = !!k && hint === k, set = (v: string | null) => { if (k && onHint) onHint(v); };
  return (
    <div title={title} onMouseEnter={() => set(k ?? null)} onMouseLeave={() => set(null)} onFocus={() => set(k ?? null)} onBlur={() => set(null)} onClick={stop}
      className={`yago-cell min-w-0 h-[28px] pl-1.5 pr-1 flex items-center gap-1.5 ${on ? 'is-accent' : ''}`}>
      {letter && <LetterBadge letter={letter} on={on} />}
      <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-stone-600">{label}</span>
      {children}
    </div>
  );
}
const Mm = ({ value, onCommit, min = 0, max, w = 40 }: { value: number; onCommit: (v: number) => void; min?: number; max?: number; w?: number }) => (
  <><QbNum value={value} min={min} max={max} w={w} onCommit={onCommit} />{unitTxt('mm')}</>
);
/** Küçük artır / azalt kutusu. */
function Stepper({ value, min, max, onChange, title }: { value: number; min: number; max: number; onChange: (n: number) => void; title: string }) {
  const btn = (d: number, I: typeof Plus, t: string) => (
    <button type="button" title={t} disabled={value + d < min || value + d > max} onClick={e => { stop(e); onChange(value + d); }}
      className="w-[22px] h-[22px] rounded-[6px] flex items-center justify-center text-stone-600 hover:bg-[#f1ede6] hover:text-stone-900 disabled:text-stone-300 disabled:hover:bg-transparent"><I size={12} strokeWidth={2.4} /></button>
  );
  return (
    <div title={title} className="shrink-0 h-[26px] rounded-[7px] bg-white ring-1 ring-[#e3ddd4] flex items-center px-0.5 gap-0.5" data-stepper={value}>
      {btn(-1, Minus, 'One fewer')}<span className="w-[18px] text-center text-[12.5px] font-semibold tabular-nums text-stone-900">{value}</span>{btn(1, Plus, 'One more')}
    </div>
  );
}
/** Açılır liste (yerli select; dokunmatik ekranda da rahat). */
function Choice<T extends string>({ value, options, onChange, title, data }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; title?: string; data?: string }) {
  return (
    <select value={value} title={title} data-hinge-pick={data} onChange={e => onChange(e.target.value as T)} onClick={stop}
      className="min-w-0 w-full h-[30px] rounded-[7px] bg-white ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0] focus:ring-[#ea580c] outline-none px-2 text-[12px] font-semibold text-stone-900 cursor-pointer">
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}
/** Frenli / frensiz işareti (bütün arayüzlerde aynı): turuncu dolu = frenli · içi boş = frensiz. */
const SoftDot = ({ on, r = 5 }: { on: boolean; r?: number }) => (
  <svg width={r * 2 + 2} height={r * 2 + 2} viewBox={`${-r - 1} ${-r - 1} ${r * 2 + 2} ${r * 2 + 2}`} className="shrink-0"><circle r={r} fill={on ? HC.soft : '#fff'} stroke={on ? '#c2410c' : '#8a8378'} strokeWidth={1.4} /></svg>
);
const SoftLegend = () => (
  <div className="flex items-center gap-3 text-[10.5px] text-stone-500">
    <span className="flex items-center gap-1"><SoftDot on />soft-close</span>
    <span className="flex items-center gap-1"><SoftDot on={false} />plain</span>
  </div>
);

/* ───────── DİZİLİM TAHTASI (set düzenleyicisi + kapak paneli) ─────────
   Büyük kapak resmi (önden): menteşeler kenarında numaralı (tık = frenli ↔ frensiz), kenarın DIŞINDA aralık zinciri. Değerler çiplerin içinde yazılır:
     Even    — uç çipleri yazılır (uç mesafesi), aradakiler "eşit" (gri); her menteşenin yanında ± SAPMA kutusu (eşit yerinden kaç mm kaydı;
               sapmalı menteşenin eşit yeri kesikli halkayla görünür).
     By gaps — her aralık yazılır + kip düğmesi: açık → pinli → kilitli (raf boşluklarıyla aynı kural ve aynı simgeler); kalanı toplayan tek
               açık aralık gri ve yazılamaz.
   Çipler HTML'dir (resmin üstünde, piksel konumlu): dar aralıklarda birbirine binmemesi için kenar boyunca aralanır, ince çizgiyle yerine bağlanır. */
interface BoardItem { i: number; at: number; soft: boolean; ok?: boolean; note?: string | null; dev: number; base: number }
const CHIP_H = 22, GAP_W = 72, GAP_W_EVEN = 52, DEV_W = 50;
/** Sıralı merkezleri en az `min` aralıkla [lo, hi] içine yerleştirir (ileri ve geri geçişin ortalaması: itme iki yana dağılır). */
function spread(c: number[], min: number, lo: number, hi: number): number[] {
  const n = c.length; if (!n) return [];
  const m = n > 1 ? Math.min(min, (hi - lo) / (n - 1)) : 0, cl = (v: number) => Math.max(lo, Math.min(hi, v));
  const f = c.map(cl), b = c.map(cl);
  for (let i = 1; i < n; i++) f[i] = Math.max(f[i], f[i - 1] + m);
  if (f[n - 1] > hi) { f[n - 1] = hi; for (let i = n - 2; i >= 0; i--) f[i] = Math.min(f[i], f[i + 1] - m); }
  for (let i = n - 2; i >= 0; i--) b[i] = Math.min(b[i], b[i + 1] - m);
  if (b[0] < lo) { b[0] = lo; for (let i = 1; i < n; i++) b[i] = Math.max(b[i], b[i - 1] + m); }
  return f.map((v, i) => (v + b[i]) / 2);
}
/** Çip içi sayı girişi: Enter / odaktan çıkınca onaylar, Esc geri alır. `signed` = artıyı da yazar (+10). */
function ChipNum({ value, onCommit, w, min, max, signed, title }: { value: number; onCommit: (v: number) => void; w: number; min: number; max: number; signed?: boolean; title?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => { setDraft(null); }, [value]);
  const commit = () => {
    if (draft == null) return;
    const v = parseNum(draft); setDraft(null);
    if (!Number.isFinite(v)) return;
    const c = round1(Math.min(max, Math.max(min, v)));
    if (Math.abs(c - value) > 1e-6) onCommit(c);
  };
  return (
    <input type="text" inputMode="decimal" data-commit title={title} value={draft ?? `${signed && value > 0 ? '+' : ''}${fmt1(value)}`} onChange={e => setDraft(e.target.value)} onBlur={commit}
      onFocus={e => e.target.select()} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setDraft(null); }} onClick={stop}
      className="yago-field yago-chip-num" style={{ width: w, minWidth: 0, flexShrink: 0, border: 'none', outline: 'none' }} />
  );
}
const GAP_TONE = {
  open: 'bg-white text-stone-800 ring-[#d6cfc3] hover:ring-[#b9b0a3] focus-within:ring-[#ea580c]',
  hold: 'bg-[#fff7ed] text-[#9a3412] ring-[#fbbf24] focus-within:ring-[#ea580c]',
  locked: 'bg-[#fff7ed] text-[#c2410c] ring-[#f97316] focus-within:ring-[#ea580c]',
  passive: 'bg-[#f5f3ef] text-[#a8a29e] ring-[#e2dcd2]',
} as const;
const GAP_MODE_TITLE = {
  open: 'Open — takes up what the other gaps leave and grows with the door. Click: pin',
  hold: 'Pinned — keeps its value when other gaps are typed, still grows with the door (by ratio). Click: lock',
  locked: 'Locked — stays this value on every door height. Click: open',
} as const;
/** Aralık kipi düğmesi — raf boşluklarındaki kilit rozetiyle aynı dil: açık (kilit açık) · pinli (raptiye) · kilitli (turuncu kilit). */
function GapModeBtn({ mode, onClick, k }: { mode: 'open' | 'hold' | 'locked'; onClick: () => void; k: number }) {
  const I = mode === 'locked' ? Lock : mode === 'hold' ? Pin : Unlock;
  return (
    <button type="button" data-gap-lock={k} title={GAP_MODE_TITLE[mode]} onClick={e => { stop(e); onClick(); }}
      className={`shrink-0 w-[18px] h-[18px] rounded-full flex items-center justify-center transition-transform hover:scale-110 ${mode === 'locked' ? 'bg-[#ea580c] text-white'
        : mode === 'hold' ? 'bg-white text-[#9a3412] ring-1 ring-[#f59e0b]' : 'bg-white text-[#8c8378] ring-1 ring-[#d6cfc3] hover:text-stone-700'}`}>
      <I size={10} strokeWidth={2.4} />
    </button>
  );
}
function HingeBoard({ length, width, side, flip = false, items, mode, gaps, ends, maxLen, minWide = 104, maxWide = 170, caption, onSoft, onDev, onGap, onGapMode, onEnd, name }: {
  /** kenar boyu · kapak genişliği (mm) */ length: number; width: number; /** menteşe kenarı ekranda nerede · yatay kenarda ölçü ters mi akıyor */ side: 'L' | 'R' | 'T' | 'B'; flip?: boolean;
  items: BoardItem[]; mode: HingeLayoutMode; /** zincir: alt (sol) uçtan üst (sağ) uca */ gaps: GapSpec[]; /** uç adları: [alt / sol, üst / sağ] */ ends: [string, string];
  /** kenarın ekrandaki boyu (px) · kapak genişliğinin sınırları (px) */ maxLen: number; minWide?: number; maxWide?: number; caption?: string; name: string;
  onSoft: (i: number) => void; onDev: (i: number, v: number) => void; onGap: (k: number, v: number) => void; onGapMode: (k: number) => void; onEnd: (e: 0 | 1, v: number) => void;
}) {
  const vert = side === 'L' || side === 'R', out = side === 'L' || side === 'T' ? -1 : 1, byGaps = mode === 'gaps';
  const k = maxLen / Math.max(1, length), wide = Math.max(minWide, Math.min(maxWide, width * k)), gw = byGaps ? GAP_W : GAP_W_EVEN;
  const sorted = [...items].sort((a, b) => a.at - b.at), pts = [0, ...sorted.map(i => i.at), length], n = pts.length - 1;
  // Yatay kenarda çipler yan yana sığmıyorsa iki sıraya şaşırtılır.
  const SIDE = 36, rows = !vert && n * (gw + 4) > maxLen + SIDE ? 2 : 1;
  const padOut = vert ? 20 + gw + 4 : 20 + rows * (CHIP_H + 4), W = vert ? padOut + wide + 10 : maxLen + 2 * SIDE, H = vert ? 14 + maxLen + 24 : padOut + wide + 12;
  const edge = out < 0 ? padOut : (vert ? 10 : 12) + wide;
  const A = (at: number) => (vert ? 14 + maxLen - at * k : flip ? SIDE + maxLen - at * k : SIDE + at * k);
  const P = (a: number, c: number): P2 => (vert ? [c, a] : [a, c]);
  const cc = edge + out * 12, val = (i: number) => gaps[i]?.value ?? pts[i + 1] - pts[i];
  // Aralık çipleri: parçanın ortasında; dar aralıklarda aralanır (yatayda sıra başına ayrı).
  const mid = pts.slice(1).map((v, i) => (A(pts[i]) + A(v)) / 2), order = mid.map((_, i) => i).sort((a, b) => mid[a] - mid[b]);
  const chipAt: number[] = [], chipRow: number[] = [];
  for (let r = 0; r < rows; r++) {
    const idx = order.filter((_, j) => j % rows === r), pos = vert ? spread(idx.map(i => mid[i]), CHIP_H + 3, CHIP_H / 2 + 1, H - CHIP_H / 2 - 1) : spread(idx.map(i => mid[i]), gw + 4, gw / 2 + 1, W - gw / 2 - 1);
    idx.forEach((i, j) => { chipAt[i] = pos[j]; chipRow[i] = r; });
  }
  const chipCross = (i: number) => (vert ? edge + out * (20 + gw / 2) : edge + out * (20 + CHIP_H / 2 + chipRow[i] * (CHIP_H + 4)));
  // Sapma kutuları: menteşenin hizasında, kapağın İÇİNDE.
  const hOrd = sorted.map((_, i) => i).sort((a, b) => A(sorted[a].at) - A(sorted[b].at));
  const devPos = vert ? spread(hOrd.map(i => A(sorted[i].at)), CHIP_H + 1, 14 + 11, 14 + maxLen - 11) : spread(hOrd.map(i => A(sorted[i].at)), DEV_W + 4, SIDE + DEV_W / 2 + 2, SIDE + maxLen - DEV_W / 2 - 2);
  const devAt: number[] = []; hOrd.forEach((i, j) => { devAt[i] = devPos[j]; });
  const devCross = edge - out * (vert ? 20 + DEV_W / 2 : 30);
  const passive = byGaps ? passiveGapIndex(gaps, gaps.length) : -1;
  const door = vert ? { x: Math.min(edge, edge - out * wide), y: 14, w: wide, h: maxLen } : { x: SIDE, y: Math.min(edge, edge - out * wide), w: maxLen, h: wide };
  const far = edge - out * wide, L = (a: P2, b: P2, key: string, stroke: string, sw = 0.9, dash?: string) => <line key={key} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />;
  const Dev = vert ? MoveVertical : MoveHorizontal;
  return (
    <div className="relative shrink-0 select-none" style={{ width: W, height: H, fontFamily: UI_FONT }} data-hinge-board={name} data-board-mode={mode}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute inset-0">
        <rect x={door.x} y={door.y} width={door.w} height={door.h} rx={2.5} fill={HC.door} stroke={HC.line} strokeWidth={1.2} />
        {/* kulp: menteşenin karşı kenarında */}
        {L(P((A(0) + A(length)) / 2 - 16, far + out * 9), P((A(0) + A(length)) / 2 + 16, far + out * 9), 'pull', HC.line, 2.6)}
        {caption && (vert ? <text x={door.x + door.w / 2} y={14 + maxLen + 16} textAnchor="middle" fontSize={10.5} fill={HC.mute} style={{ fontVariantNumeric: 'tabular-nums' }}>{caption}</text>
          : <text x={SIDE + maxLen / 2} y={far + out * 24 + 3.5} textAnchor="middle" fontSize={10.5} fill={HC.mute} style={{ fontVariantNumeric: 'tabular-nums' }}>{caption}</text>)}
        {/* zincir: parça çizgileri (kilitli turuncu) · çentikler · menteşeden zincire kılavuz · çipe bağ */}
        {pts.map((v, i) => <React.Fragment key={`t${i}`}>
          {L(P(A(v), cc - 4), P(A(v), cc + 4), 'tk', HC.mute, 1)}
          {i > 0 && i < n && L(P(A(v), edge + out * 9), P(A(v), cc), 'ex', '#d3ccc2', 0.8)}
        </React.Fragment>)}
        {mid.map((m, i) => {
          const lk = byGaps && gaps[i]?.locked, near = chipCross(i) - out * (vert ? gw / 2 : CHIP_H / 2);
          return <React.Fragment key={`g${i}`}>
            {L(P(A(pts[i]), cc), P(A(pts[i + 1]), cc), 'sg', lk ? '#f59e0b' : HC.mute, lk ? 1.5 : 0.9)}
            {L(P(m, cc), P(chipAt[i], near), 'ld', lk ? '#f59e0b' : '#cfc7bc', 0.8)}
          </React.Fragment>;
        })}
        {/* sapmalı menteşenin EŞİT yeri: kesikli halka + oraya ince bağ */}
        {!byGaps && sorted.filter(it => Math.abs(it.at - it.base) > 0.5).map(it => <g key={`b${it.i}`} data-hinge-ghost={it.i}>
          {L(P(A(it.base), edge), P(A(it.at), edge), 'gl', HC.soft, 1.2, '2.5 2.5')}
          <circle cx={P(A(it.base), edge)[0]} cy={P(A(it.base), edge)[1]} r={6.5} fill="#fffdf9" stroke={HC.mute} strokeWidth={1} strokeDasharray="2.4 2" />
        </g>)}
        {sorted.map(it => {
          const [cx, cy] = P(A(it.at), edge), [ix, iy] = P(A(it.at), edge - out * 8), bad = it.ok === false;
          return (
            <g key={it.i} data-door-hinge={it.i} data-soft={it.soft ? '1' : '0'} onClick={e => { stop(e); onSoft(it.i); }} style={{ cursor: 'pointer' }}>
              <title>{`Hinge ${it.i + 1}: ${it.soft ? 'soft-close' : 'plain'}${it.note ? ` — ${it.note}` : ''} — click to switch`}</title>
              <rect x={ix - 7} y={iy - 7} width={14} height={14} rx={2} fill={bad ? '#fecaca' : HC.metal} stroke={bad ? '#dc2626' : '#4b5158'} strokeWidth={0.8} />
              <circle cx={cx} cy={cy} r={8.5} fill={it.soft ? HC.soft : '#fff'} stroke={bad ? '#dc2626' : it.soft ? '#c2410c' : '#8a8378'} strokeWidth={1.5} />
              <text x={cx} y={cy + 3.6} textAnchor="middle" fontSize={10} fontWeight={700} fill={it.soft ? '#fff' : HC.ink}>{it.i + 1}</text>
            </g>
          );
        })}
      </svg>
      {mid.map((_, i) => {
        const [x, y] = P(chipAt[i], chipCross(i)), v = val(i), end = i === 0 ? 0 : i === n - 1 ? 1 : -1;
        const gm = byGaps ? (passive === i ? 'passive' : gapMode(gaps[i])) : end >= 0 ? 'open' : 'passive';
        const what = end === 0 ? `from the ${ends[0]} of the door to hinge ${sorted[0] ? sorted[0].i + 1 : 1}` : end === 1 ? `from hinge ${sorted[n - 2] ? sorted[n - 2].i + 1 : n - 1} to the ${ends[1]} of the door`
          : `between hinge ${sorted[i - 1].i + 1} and hinge ${sorted[i].i + 1}`;
        return (
          <div key={`c${i}`} className="absolute" style={{ left: x, top: y, transform: 'translate(-50%, -50%)' }} data-hinge-gap={i} data-gap-mode={gm} data-gap-value={fmt1(v)}>
            <div className={`rounded-full ring-1 flex items-center justify-center gap-[2px] pl-[3px] pr-[2px] tabular-nums transition-shadow ${GAP_TONE[gm]}`} style={{ height: CHIP_H, width: gw }}>
              {gm === 'passive' ? <span className="flex-1 text-center text-[11.5px] font-semibold cursor-default"
                title={byGaps ? `Gap ${what} — takes the rest (every other gap is pinned or locked); open one to type here` : `Gap ${what} — the hinges in between are spread evenly; move one with its ± box, or switch to By gaps to type the gaps`}>{fmt1(v)}</span>
                : <ChipNum value={v} w={byGaps ? 46 : 44} min={HINGE_GAP_MIN} max={Math.max(HINGE_GAP_MIN, length - HINGE_GAP_MIN)} onCommit={nv => (byGaps ? onGap(i, nv) : onEnd(end as 0 | 1, nv))}
                  title={`Gap ${what} (mm) — type a value`} />}
              {byGaps && gm !== 'passive' && <GapModeBtn mode={gm} k={i} onClick={() => onGapMode(i)} />}
            </div>
          </div>
        );
      })}
      {!byGaps && sorted.map((it, i) => {
        const [x, y] = P(devAt[i], devCross), on = Math.abs(it.dev) > 0.05, lim = Math.max(0, length - 20);
        return (
          <div key={`d${it.i}`} className="absolute" style={{ left: x, top: y, transform: 'translate(-50%, -50%)' }} data-hinge-dev={it.i} data-dev-value={fmt1(it.dev)}>
            <div className={`rounded-[6px] ring-1 flex items-center pl-[3px] tabular-nums transition-shadow focus-within:ring-[#ea580c] ${on ? 'bg-[#fff7ed] text-[#c2410c] ring-[#f97316]' : 'bg-white/90 text-stone-400 ring-[#e2dcd2] hover:text-stone-700 hover:ring-[#b9b0a3]'}`}
              style={{ height: 20, width: DEV_W }}>
              <Dev size={10} strokeWidth={2.2} className="shrink-0 opacity-70" />
              <ChipNum value={it.dev} signed w={DEV_W - 15} min={20 - it.base} max={lim - it.base} onCommit={v => onDev(it.i, v)}
                title={`Hinge ${it.i + 1}: offset from its even place (mm) — + towards the ${ends[1]}, − towards the ${ends[0]}; 0 = back to even`} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
/** Kip seçimi: Even (eşit + sapma) · By gaps (aralıklar + kilit). */
function LayoutSeg({ mode, onPick }: { mode: HingeLayoutMode; onPick: (m: HingeLayoutMode) => void }) {
  const art = (m: HingeLayoutMode, on: boolean) => {
    const c = on ? '#ea580c' : '#78716c', ys = m === 'even' ? [4, 12, 20] : [4, 9, 20];
    return (
      <svg width={18} height={24} viewBox="0 0 18 24" aria-hidden>
        <path d="M5 1v22" stroke={c} strokeWidth={1.2} />
        {ys.map(y => <circle key={y} cx={5} cy={y} r={2.6} fill={on ? '#ea580c' : '#fff'} stroke={c} strokeWidth={1.2} />)}
        {m === 'even' ? <path d="M11 8h5M11 16h5M11 6.5v3M16 6.5v3M11 14.5v3M16 14.5v3" stroke={c} strokeWidth={1} /> : <><rect x={10.5} y={12.5} width={6} height={5} rx={1} fill={c} /><path d="M11.8 12.5v-1.6a1.7 1.7 0 013.4 0v1.6" stroke={c} strokeWidth={1.1} fill="none" /></>}
      </svg>
    );
  };
  const opt = (m: HingeLayoutMode, label: string, sub: string, title: string) => {
    const on = mode === m;
    return (
      <button type="button" data-hinge-mode={m} aria-pressed={on} title={title} onClick={e => { stop(e); if (!on) onPick(m); }}
        className={`min-w-0 flex-1 h-[40px] rounded-[8px] pl-1.5 pr-1 flex items-center gap-1.5 text-left transition-[box-shadow,background-color] duration-150 ${on ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0]'}`}>
        {art(m, on)}
        <span className="min-w-0"><span className={`block truncate text-[11.5px] font-semibold leading-tight ${on ? 'text-[#9a3412]' : 'text-stone-800'}`}>{label}</span>
          <span className="block truncate text-[9.5px] leading-tight text-stone-500">{sub}</span></span>
      </button>
    );
  };
  return (
    <div className="flex items-stretch gap-1" data-hinge-modes>
      {opt('even', 'Even', '± offset each', 'Even: the end hinges sit at their distance from the ends, the ones in between are spread evenly — then any hinge can be moved up or down with its ± box')}
      {opt('gaps', 'By gaps', 'lock · pin', 'By gaps: type the gaps between the hinges. Locked gaps keep their value on every door height, pinned and open ones grow with the door — the same rule as shelf gaps')}
    </div>
  );
}
/** Kipin tek bakışta açıklaması: Even'da sapma kutusu, By gaps'te üç aralık kipi (simgeleriyle). */
function LayoutHelp({ mode, vert = true }: { mode: HingeLayoutMode; vert?: boolean }) {
  const Dev = vert ? MoveVertical : MoveHorizontal, row = 'flex items-center gap-1.5 text-[10.5px] leading-[1.25] text-stone-500';
  if (mode === 'even') return (
    <div className="flex flex-col gap-1" data-hinge-help="even">
      <div className={row}><span className="shrink-0 h-[16px] px-[3px] rounded-[5px] ring-1 ring-[#e2dcd2] bg-white flex items-center gap-[2px] text-stone-500 text-[9.5px] font-semibold"><Dev size={9} strokeWidth={2.2} />0</span>moves that hinge off its even place: + {vert ? 'up' : 'right'}, − {vert ? 'down' : 'left'}</div>
      <div className={row}><span className="shrink-0 w-[13px] h-[13px] rounded-full border border-dashed border-[#a39b91]" />its even place</div>
    </div>
  );
  const ico = (I: typeof Lock, cls: string) => <span className={`shrink-0 w-[16px] h-[16px] rounded-full flex items-center justify-center ${cls}`}><I size={9} strokeWidth={2.4} /></span>;
  return (
    <div className="flex flex-col gap-1" data-hinge-help="gaps">
      <div className={row}>{ico(Lock, 'bg-[#ea580c] text-white')}<span><b className="font-semibold text-stone-700">locked</b> — fixed at any door size</span></div>
      <div className={row}>{ico(Pin, 'bg-white text-[#9a3412] ring-1 ring-[#f59e0b]')}<span><b className="font-semibold text-stone-700">pinned</b> — grows with the door</span></div>
      <div className={row}>{ico(Unlock, 'bg-white text-[#8c8378] ring-1 ring-[#d6cfc3]')}<span><b className="font-semibold text-stone-700">open</b> — takes the rest</span></div>
    </div>
  );
}

/* ───────── TÜR RESMİ: üstten kesit (plan) — kapak altta, bağlandığı parça solda, dolabın içi yukarıda; menteşe gerçek parça tarifinden. ───────── */
const pts = (poly: P2[]) => poly.map(([x, z]) => `${fmt1(-x)},${fmt1(-z)}`).join(' ');
const ART_VIEW: Record<HingeKind, string> = {
  full: '-64 -84 112 112', half: '-74 -84 112 112', inset: '-70 -84 112 112', wide: '-70 -86 116 116',
  blind: '-118 -52 150 82', fold: '-82 -34 122 130', angled: '-112 -88 150 118',
};
export function HingeArt({ hinge, kind, soft = false, className = 'w-full h-full' }: { hinge?: Hinge; kind?: HingeKind; soft?: boolean; className?: string }) {
  const h = useMemo(() => hinge ?? normalizeHinge({ id: 'art', kind: kind ?? 'full' }), [hinge, kind]);
  const rep = hingeRep(h, soft), parts = hingeParts(h, rep.ctx), sw = 0.9;
  return (
    <svg viewBox={ART_VIEW[h.kind]} className={className} preserveAspectRatio="xMidYMid meet" aria-hidden>
      {/* yarım bini: dikmenin öbür yarısını örten komşu kapak (soluk) */}
      {h.kind === 'half' && <polygon points={pts([[h.cupEdge + 3, -rep.T], [h.cupEdge + 90, -rep.T], [h.cupEdge + 90, 0], [h.cupEdge + 3, 0]])} fill="#faf6ee" stroke={HC.line} strokeWidth={sw * 0.8} strokeDasharray="2.4 2" />}
      <polygon points={pts(rep.host)} fill={rep.hostIsDoor ? HC.door : HC.host} stroke={HC.line} strokeWidth={sw} strokeLinejoin="round" />
      <polygon points={pts(rep.door)} fill={HC.door} stroke={HC.line} strokeWidth={sw} strokeLinejoin="round" />
      {parts.map(p => <polygon key={p.key} points={pts(p.poly)} fill={p.tone === 'soft' ? HC.soft : p.tone === 'dark' ? HC.dark : HC.metal} stroke="#4b5158" strokeWidth={0.6} strokeLinejoin="round" />)}
    </svg>
  );
}
function KindCards({ value, onPick }: { value: HingeKind | null; onPick: (k: HingeKind) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1.5" data-hinge-kinds>
      {HINGE_KINDS.map(k => {
        const on = value === k;
        return (
          <button key={k} type="button" data-hinge-kind={k} aria-pressed={on} title={`${HINGE_KIND_LABEL[k]} — ${HINGE_KIND_SUB[k]}`} onClick={e => { stop(e); if (!on) onPick(k); }}
            className={`relative flex items-center gap-2 text-left rounded-[9px] p-1.5 transition-[box-shadow,background-color] duration-150 ${on
              ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] hover:shadow-[0_3px_8px_-4px_rgba(40,30,20,0.18)]'}`} style={{ fontFamily: UI_FONT }}>
            {on && <span className="absolute top-1.5 right-1.5 w-[16px] h-[16px] rounded-full bg-[#ea580c] text-white flex items-center justify-center"><Check size={10} strokeWidth={3} /></span>}
            <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 74, height: 58 }}><HingeArt kind={k} /></div>
            <div className="min-w-0">
              <div className={`text-[12px] font-semibold ${on ? 'text-[#9a3412]' : 'text-stone-800'}`}>{HINGE_KIND_LABEL[k]}</div>
              <div className="text-[10.5px] leading-[1.3] text-stone-500">{HINGE_KIND_SUB[k]}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ═════════════════════════════════════════ 1. MENTEŞE AYARI ═════════════════════════════════════════
/* ───────── Temsili 3B model: kapak + bağlandığı parça + menteşe (Hinge) ya da yalnız delikler (Holes). Sürükleyince döner. ───────── */
const STAGE_CAM: Record<'side' | 'back' | 'corner', { at: [number, number, number]; from: [number, number, number]; zoom: number }> = {
  side: { at: [2, 0, 34], from: [-0.85, 0.42, 1], zoom: 1.55 }, back: { at: [44, 0, 8], from: [-0.3, 0.45, 1], zoom: 1.5 }, corner: { at: [30, 0, -30], from: [1, 0.45, 0.8], zoom: 1.45 },
};
const STAGE_MAT: Record<HingeTone, MetalKind> = { metal: 'nickel', dark: 'satin', screw: 'zinc', soft: 'damper' };
const STAGE_ANGLED = { at: [34, 0, 34] as [number, number, number], from: [-0.3, 1, 0.7] as [number, number, number], zoom: 1.4 };
function HingeStage({ hinge, soft, holes }: { hinge: Hinge; soft: boolean; holes: boolean }) {
  const rep = useMemo(() => hingeRep(hinge, soft), [hinge, soft]), mesh = hingeMesh(hinge, rep.ctx), H = 92;
  const geo = useMemo(() => ({ door: hingePrism(rep.door, -H, H), host: hingePrism(rep.host, -H, H) }), [rep]);
  useEffect(() => () => { geo.door.dispose(); geo.host.dispose(); }, [geo]);
  const cam = hinge.kind === 'angled' ? STAGE_ANGLED : STAGE_CAM[rep.ctx.mode], c = rep.ctx;
  // Delikler: kapakta tas + iki vida (iç yüzde), bağlandığı parçada taban delikleri (yüzünde).
  const P = (s: number): P2 => [c.F[0] + c.d[0] * s, c.F[1] + c.d[1] * s];
  const body: Array<{ p: P2; y: number }> = hinge.plate === 'cross' ? [{ p: P(hinge.bodyFront), y: -hinge.bodyGap / 2 }, { p: P(hinge.bodyFront), y: hinge.bodyGap / 2 }]
    : [{ p: P(hinge.bodyFront), y: 0 }, { p: P(hinge.bodyFront + hinge.bodyGap), y: 0 }];
  const faceQ = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(c.n[0], 0, c.n[1])), [c.n]);
  const disc = (key: string, pos: [number, number, number], r: number, q?: THREE.Quaternion) => (
    <mesh key={key} position={pos} quaternion={q}><circleGeometry args={[Math.max(1.2, r), 28]} /><meshBasicMaterial color={HC.hole} side={THREE.DoubleSide} transparent opacity={holes ? 1 : 0.55} /></mesh>
  );
  // Menteşe sahnedeki gibi gerçek malzemesiyle (nikel · döküm · çinko); "Holes" görünüşünde soluk, delikler okunsun.
  const tone = (t: HingeTone, color: string) => (holes
    ? <meshStandardMaterial color={color} roughness={0.45} metalness={0} side={THREE.DoubleSide} transparent opacity={0.14} depthWrite={false} />
    : <MetalMat kind={STAGE_MAT[t]} side={THREE.DoubleSide} />);
  return (
    <Canvas flat orthographic frameloop="demand" dpr={[1, 2]} gl={{ antialias: true, alpha: true }} key={`${rep.ctx.mode}${hinge.kind === 'angled' ? 'a' : ''}`} style={{ touchAction: 'none' }} data-hinge-stage={rep.ctx.mode}
      camera={{ position: [cam.at[0] + cam.from[0] * 400, cam.at[1] + cam.from[1] * 400, cam.at[2] + cam.from[2] * 400], zoom: cam.zoom, near: -3000, far: 3000 }}>
      {/* Yumuşak, neredeyse gölgesiz ışık (çizim dili) */}
      <hemisphereLight args={['#ffffff', '#f4ede1', 2.5]} />
      <directionalLight position={[-260, 320, 300]} intensity={0.55} />
      <directionalLight position={[260, 140, -120]} intensity={0.25} />
      <mesh geometry={geo.host}><meshStandardMaterial color={rep.hostIsDoor ? HC.door : HC.host} roughness={0.9} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={geo.door}><meshStandardMaterial color={HC.door} roughness={0.9} side={THREE.DoubleSide} /></mesh>
      <lineSegments><edgesGeometry args={[geo.host, 30]} /><lineBasicMaterial color={HC.line} /></lineSegments>
      <lineSegments><edgesGeometry args={[geo.door, 30]} /><lineBasicMaterial color={HC.line} /></lineSegments>
      {mesh.metal && <mesh geometry={mesh.metal}>{tone('metal', HC.metal)}</mesh>}
      {mesh.dark && <mesh geometry={mesh.dark}>{tone('dark', HC.dark)}</mesh>}
      {mesh.screw && <mesh geometry={mesh.screw}>{tone('screw', HC.metal)}</mesh>}
      {mesh.soft && <mesh geometry={mesh.soft}>{tone('soft', HC.soft)}</mesh>}
      {holes && <>
        {disc('cup', [0, 0, 0.3], hinge.cupD / 2)}
        {hinge.screwD > 0 && [-1, 1].map(s => disc(`s${s}`, [-hinge.screwOff, (s * hinge.screwGap) / 2, 0.3], hinge.screwD / 2))}
        {body.map((b, i) => disc(`b${i}`, [b.p[0] + c.n[0] * 0.3, b.y, b.p[1] + c.n[1] * 0.3], hinge.bodyD / 2, faceQ))}
      </>}
      <OrbitControls makeDefault target={cam.at} enablePan={false} minZoom={1.2} maxZoom={7} />
    </Canvas>
  );
}

/* ───────── İki delik resmi: harfler hücrelerdeki harflerle aynı. ───────── */
const INK = (on: boolean) => (on ? HC.soft : HC.ink);
/** Ölçü çizgisi: a → b, uçlarda çentik. Harf rozeti + değer çizginin DIŞINDA durur (yatayda sağ ucun ardında, düşeyde çizginin sağında) —
 *  kısa ölçüde de çizginin üstüne binmez. */
function DimLine({ a, b, letter, value, on }: { a: P2; b: P2; letter: string; value: number; on: boolean }) {
  const horiz = Math.abs(a[1] - b[1]) < 0.5, col = INK(on), t = 4;
  const tick = (p: P2) => (horiz ? <line x1={p[0]} y1={p[1] - t} x2={p[0]} y2={p[1] + t} /> : <line x1={p[0] - t} y1={p[1]} x2={p[0] + t} y2={p[1]} />);
  const bx = horiz ? Math.max(a[0], b[0]) + 14 : a[0] + 14, by = horiz ? a[1] : (a[1] + b[1]) / 2;
  return (
    <g stroke={col} strokeWidth={on ? 1.6 : 1.1} fill="none" data-dim={letter}>
      <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />{tick(a)}{tick(b)}
      <g stroke="none">
        <circle cx={bx} cy={by} r={8} fill={on ? HC.soft : '#44403c'} />
        <text x={bx} y={by + 3.4} textAnchor="middle" fontSize={10} fontWeight={700} fill="#fff" style={{ fontFamily: UI_FONT }}>{letter}</text>
        <text x={bx + 12} y={by + 3.8} fontSize={11} fontWeight={600} fill={col} style={{ fontFamily: UI_FONT, fontVariantNumeric: 'tabular-nums' }}>{fmt1(value)}</text>
      </g>
    </g>
  );
}
const HoleMark = ({ x, y, r, big }: { x: number; y: number; r: number; big?: boolean }) => (
  <g>
    <circle cx={x} cy={y} r={Math.max(2.2, r)} fill={big ? '#fffdf9' : HC.hole} stroke={HC.hole} strokeWidth={big ? 1.5 : 0} />
    {big && <path d={`M${x - 5} ${y}h10M${x} ${y - 5}v10`} stroke={HC.hole} strokeWidth={0.9} />}
  </g>
);
/** KAPAK — iç yüzünden bakış: menteşe kenarı solda. A = tas merkezi kenardan · B = tas ↔ vida hattı · C = iki vida arası. */
function DoorHoleDiagram({ h, hint }: { h: Hinge; hint: string | null }) {
  const W = 232, H = 188, x0 = 34, cy = 92, k = Math.min(2.25, 168 / (h.cupEdge + Math.max(0, h.screwOff) + 26), 150 / (Math.max(h.cupD, h.screwGap) + 12));
  const cx = x0 + h.cupEdge * k, sx = x0 + (h.cupEdge + h.screwOff) * k, dy = (h.screwGap / 2) * k, r = (h.cupD / 2) * k;
  const yA = Math.min(H - 30, cy + Math.max(r, dy) + 18), yB = Math.max(13, cy - Math.max(r, dy) - 16), xC = Math.min(W - 54, Math.max(sx, cx + r) + 20);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ fontFamily: UI_FONT }} data-hinge-diagram="door">
      <rect x={x0} y={6} width={W - x0 - 4} height={H - 12} fill={HC.door} stroke={HC.line} strokeWidth={1} />
      <line x1={x0} y1={6} x2={x0} y2={H - 6} stroke={HC.ink} strokeWidth={2.4} />
      <text x={x0 - 7} y={cy} textAnchor="middle" fontSize={9.5} fontWeight={600} fill={HC.mute} transform={`rotate(-90 ${x0 - 7} ${cy})`} letterSpacing="0.08em">DOOR EDGE</text>
      <text x={W - 10} y={H - 13} textAnchor="end" fontSize={9.5} fontWeight={600} fill={HC.mute} letterSpacing="0.08em">INSIDE OF THE DOOR</text>
      <HoleMark x={cx} y={cy} r={r} big />
      {h.screwD > 0 && <><HoleMark x={sx} y={cy - dy} r={(h.screwD / 2) * k} /><HoleMark x={sx} y={cy + dy} r={(h.screwD / 2) * k} /></>}
      <DimLine a={[x0, yA]} b={[cx, yA]} letter="A" value={h.cupEdge} on={hint === 'A'} />
      {h.screwD > 0 && Math.abs(sx - cx) > 3 && <DimLine a={[Math.min(cx, sx), yB]} b={[Math.max(cx, sx), yB]} letter="B" value={h.screwOff} on={hint === 'B'} />}
      {h.screwD > 0 && <DimLine a={[xC, cy - dy]} b={[xC, cy + dy]} letter="C" value={h.screwGap} on={hint === 'C'} />}
      {/* kılavuz çizgileri */}
      <g stroke={HC.mute} strokeWidth={0.7} strokeDasharray="2.5 2.5">
        <line x1={cx} y1={cy + 6} x2={cx} y2={yA} />
        {h.screwD > 0 && <><line x1={sx} y1={cy - dy} x2={xC} y2={cy - dy} /><line x1={sx} y1={cy + dy} x2={xC} y2={cy + dy} /></>}
      </g>
    </svg>
  );
}
const REF_LABEL: Record<HingeKind, string> = { full: 'FRONT EDGE', half: 'FRONT EDGE', wide: 'FRONT EDGE', angled: 'FRONT EDGE', inset: 'BACK OF THE DOOR', blind: 'EDGE OF THE BLIND PANEL', fold: 'END OF THE OTHER DOOR' };
const REF_CELL: Record<HingeKind, string> = { full: 'From the front', half: 'From the front', wide: 'From the front', angled: 'From the front', inset: 'Behind the door', blind: 'From the panel edge', fold: 'From the door end' };
const HOST_LABEL: Record<HingeKind, string> = { full: 'SIDE PANEL', half: 'DIVIDER', wide: 'SIDE PANEL', angled: 'SIDE PANEL', inset: 'SIDE PANEL', blind: 'BLIND PANEL · BACK', fold: 'OTHER DOOR · INSIDE' };
/** GÖVDE — tabanın oturduğu yüze bakış: başvuru çizgisi (ön kenar) solda. D = ilk deliğin önden mesafesi · E = iki delik arası
 *  (kanatlı tabanda üst üste, "I" tabanda art arda). İçerlekte D kapağın arka yüzünden ölçülür (kapak önde taralı). */
function BodyHoleDiagram({ h, hint }: { h: Hinge; hint: string | null }) {
  const W = 232, H = 188, cy = 92, T = 18, inline = h.plate === 'inline';
  const k = Math.min(2.25, 150 / (h.bodyFront + (inline ? h.bodyGap : 0) + 26), 120 / ((inline ? 0 : h.bodyGap) + 30));
  const x0 = h.kind === 'inset' ? 30 + T * k : 40, X = (mm: number) => x0 + mm * k;
  const holes: P2[] = inline ? [[X(h.bodyFront), cy], [X(h.bodyFront + h.bodyGap), cy]] : [[X(h.bodyFront), cy - (h.bodyGap / 2) * k], [X(h.bodyFront), cy + (h.bodyGap / 2) * k]];
  const R = (a: number, b: number, hy: number) => `M${X(a)} ${cy - hy * k}H${X(b)}V${cy + hy * k}H${X(a)}Z`;
  const plate = inline ? R(h.bodyFront - 11, h.bodyFront + h.bodyGap + 11, 9) : `${R(h.bodyFront - 21, h.bodyFront + 22, 8.5)}${R(h.bodyFront - 13, h.bodyFront + 13, h.bodyGap / 2 + 10.5)}`;
  const yD = Math.min(H - 30, cy + (inline ? 9 : h.bodyGap / 2 + 10.5) * k + 18), xE = Math.min(W - 54, X(h.bodyFront + (inline ? 0 : 22)) + 22);
  const left = h.kind === 'inset' ? x0 - T * k : x0;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ fontFamily: UI_FONT }} data-hinge-diagram="body">
      <rect x={left} y={6} width={W - left - 4} height={H - 12} fill={h.kind === 'fold' ? HC.door : HC.host} stroke={HC.line} strokeWidth={1} />
      {/* kapak (kenarından): bindirmede panelin önünde, içerlekte panelin içinde (taralı) */}
      {(h.kind === 'inset' ? <rect x={left} y={6} width={T * k} height={H - 12} fill="url(#hingeHatch)" stroke={HC.line} strokeWidth={1} />
        : h.kind !== 'blind' && h.kind !== 'fold' && <rect x={x0 - 3 - Math.min(T * k, x0 - 8)} y={6} width={Math.min(T * k, x0 - 8)} height={H - 12} fill={HC.door} stroke={HC.line} strokeWidth={1} />)}
      <defs><pattern id="hingeHatch" width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width={6} height={6} fill={HC.door} /><line x1={0} y1={0} x2={0} y2={6} stroke={HC.line} strokeWidth={1} /></pattern></defs>
      <line x1={x0} y1={6} x2={x0} y2={H - 6} stroke={HC.ink} strokeWidth={2.4} />
      <text x={x0 + 8} y={19} fontSize={9} fontWeight={600} fill={HC.mute} letterSpacing="0.07em">← {REF_LABEL[h.kind]}</text>
      <text x={W - 10} y={H - 13} textAnchor="end" fontSize={9.5} fontWeight={600} fill={HC.mute} letterSpacing="0.08em">{HOST_LABEL[h.kind]}</text>
      <path d={plate} fill="rgba(107,114,122,0.14)" stroke={HC.dark} strokeWidth={0.9} strokeDasharray="3 2.4" fillRule="nonzero" />
      {holes.map((p, i) => <HoleMark key={i} x={p[0]} y={p[1]} r={(h.bodyD / 2) * k} />)}
      <DimLine a={[x0, yD]} b={[holes[0][0], yD]} letter="D" value={h.bodyFront} on={hint === 'D'} />
      {inline ? <DimLine a={[holes[0][0], cy - 26]} b={[holes[1][0], cy - 26]} letter="E" value={h.bodyGap} on={hint === 'E'} />
        : <DimLine a={[xE, holes[0][1]]} b={[xE, holes[1][1]]} letter="E" value={h.bodyGap} on={hint === 'E'} />}
      <g stroke={HC.mute} strokeWidth={0.7} strokeDasharray="2.5 2.5">
        <line x1={holes[0][0]} y1={holes[inline ? 0 : 1][1]} x2={holes[0][0]} y2={yD} />
        {inline ? <><line x1={holes[0][0]} y1={cy} x2={holes[0][0]} y2={cy - 26} /><line x1={holes[1][0]} y1={cy} x2={holes[1][0]} y2={cy - 26} /></>
          : <><line x1={holes[0][0]} y1={holes[0][1]} x2={xE} y2={holes[0][1]} /><line x1={holes[1][0]} y1={holes[1][1]} x2={xE} y2={holes[1][1]} /></>}
      </g>
    </svg>
  );
}
/** Taban tipi kartı: kanatlı (delikler üst üste) · "I" (delikler art arda). */
function PlateCards({ value, onPick }: { value: HingePlate; onPick: (p: HingePlate) => void }) {
  const art = (p: HingePlate) => (
    <svg viewBox="0 0 44 30" width={44} height={30} aria-hidden>
      {p === 'cross' ? <path d="M8 11h28v8H8zM16 3h12v24H16z" fill="rgba(107,114,122,0.18)" stroke={HC.dark} strokeWidth={1} /> : <rect x={5} y={10} width={34} height={10} rx={1} fill="rgba(107,114,122,0.18)" stroke={HC.dark} strokeWidth={1} />}
      {(p === 'cross' ? [[22, 7], [22, 23]] : [[13, 15], [31, 15]]).map(([x, y], i) => <circle key={i} cx={x} cy={y} r={2.4} fill={HC.hole} />)}
    </svg>
  );
  return (
    <div className="grid grid-cols-2 gap-1" data-hinge-plates>
      {(['cross', 'inline'] as const).map(p => {
        const on = value === p;
        return (
          <button key={p} type="button" data-hinge-plate={p} aria-pressed={on} title={`${HINGE_PLATE_LABEL[p]} — ${HINGE_PLATE_SUB[p]}`} onClick={e => { stop(e); onPick(p); }}
            className={`flex items-center gap-1.5 rounded-[8px] p-1 text-left ${on ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0]'}`}>
            {art(p)}
            <span className="min-w-0"><span className={`block text-[11.5px] font-semibold leading-tight ${on ? 'text-[#9a3412]' : 'text-stone-800'}`}>{HINGE_PLATE_LABEL[p]}</span>
              <span className="block text-[9.5px] leading-tight text-stone-500">{p === 'cross' ? 'holes stacked' : 'holes in a row'}</span></span>
          </button>
        );
      })}
    </div>
  );
}
const SEG = (on: boolean) => `h-[24px] px-2.5 rounded-[6px] text-[11px] font-semibold transition-colors ${on ? 'bg-[#fff4ec] text-[#c2410c] font-bold shadow-[0_0_0_1.5px_#ef8f50,0_1px_3px_rgba(194,65,12,0.18)]' : 'text-stone-600 hover:text-stone-900 hover:bg-[#ece7e0]'}`;

function HingeEditor({ draft, setDraft, onSave, onCancel }: { draft: Hinge; setDraft: (h: Hinge) => void; onSave: () => void; onCancel: () => void }) {
  const [hint, setHint] = useState<string | null>(null), [kinds, setKinds] = useState(false), [holes, setHoles] = useState(false), [soft, setSoft] = useState(true);
  const set = (p: Partial<Hinge>) => setDraft({ ...draft, ...p }), cell = { hint, onHint: setHint };
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-hinge-editor data-editor-scope>
      <EditorBar kind="Hinge" name={draft.name} placeholder={HINGE_KIND_LABEL[draft.kind]} onName={v => set({ name: v })} draft={draft} nameData="hinge-name" stock={{ kind: 'hinge', id: draft.id }}
        onSave={onSave} onDiscard={onCancel} saveTitle="Save the hinge to the library and close"
        extra={<div className="grid grid-cols-[132px_minmax(0,1fr)] gap-1">
          <label className="yago-cell h-[28px] pl-2 pr-1 flex items-center gap-1.5" title="Maker of the hinge — the hinge list can be filtered by it">
            <span className="yago-label shrink-0">Brand</span>
            <input value={draft.brand ?? ''} onChange={e => set({ brand: e.target.value || undefined })} onClick={stop} placeholder="—" spellCheck={false} list="yago-hinge-brands"
              className="yago-field yago-field-text" style={{ flex: 1, minWidth: 0, width: 'auto' }} data-hinge-brand />
          </label>
          <datalist id="yago-hinge-brands">{HINGE_BRANDS.map(b => <option key={b} value={b} />)}</datalist>
          <label className="yago-cell h-[28px] pl-2 pr-1 flex items-center gap-1.5" title="The maker's order number / part number">
            <span className="yago-label shrink-0">Code</span>
            <input value={draft.code ?? ''} onChange={e => set({ code: e.target.value || undefined })} onClick={stop} placeholder="—" spellCheck={false}
              className="yago-field yago-field-text" style={{ flex: 1, minWidth: 0, width: 'auto' }} data-hinge-code />
          </label>
        </div>} />
      <QbSection title="Type" sub={HINGE_KIND_LABEL[draft.kind]}>
        <div className="flex flex-col gap-1.5">
          {draft.note && <div className="flex items-start gap-1.5 rounded-[8px] bg-[#f6f3ee] ring-1 ring-[#ece6dc] px-2 py-1.5 text-[10.5px] leading-[1.35] text-stone-600" data-hinge-note>
            <BookOpen size={12} strokeWidth={2} className="shrink-0 mt-[1px] text-stone-400" /><span>{draft.note}</span></div>}
          {/* Tür: seçili olan tek satırda; "Change" yedi türü açar (tür değişince o türün tipik ölçüleri gelir). */}
          {kinds ? <KindCards value={draft.kind} onPick={k => { setDraft(hingeWithKind(draft, k)); setKinds(false); }} /> : (
            <div className="flex items-center gap-2 rounded-[9px] bg-white ring-1 ring-[#e3ddd4] p-1.5">
              <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 74, height: 58 }}><HingeArt hinge={draft} soft={soft} /></div>
              <div className="min-w-0 flex-1"><div className="text-[12px] font-semibold text-stone-800">{HINGE_KIND_LABEL[draft.kind]}</div><div className="text-[10.5px] leading-[1.3] text-stone-500">{HINGE_KIND_SUB[draft.kind]}</div></div>
              <CardAction compact icon={Pencil} label="Change type" title="Choose another hinge type — the typical measures of that type are filled in" onClick={() => setKinds(true)} />
            </div>
          )}
        </div>
      </QbSection>
      <QbSection title="How it sits" sub="drag to turn" trailing={<div className="flex items-center gap-1.5">
        <button type="button" title="Show the soft-close damper on the picture (soft-close or plain is chosen in the hinge set, hinge by hinge — the holes are the same)"
          onClick={e => { stop(e); setSoft(v => !v); }} className="h-[24px] px-2 rounded-[6px] flex items-center gap-1.5 text-[11px] font-medium text-stone-600 hover:bg-[#e9e4dc]"><SoftDot on={soft} r={4.5} />{soft ? 'soft-close' : 'plain'}</button>
        <div className="flex items-center gap-0.5 p-0.5 rounded-[8px] bg-[#e6e0d7]">
          <button type="button" className={SEG(!holes)} data-hinge-view="hinge" onClick={e => { stop(e); setHoles(false); }}>Hinge</button>
          <button type="button" className={SEG(holes)} data-hinge-view="holes" onClick={e => { stop(e); setHoles(true); }}>Holes</button>
        </div>
      </div>}>
        <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] overflow-hidden" style={{ height: 236 }}><HingeStage hinge={draft} soft={soft} holes={holes} /></div>
      </QbSection>
      {/* İki delik resmi: resim ÜSTTE tam genişlikte (büyük), değer hücreleri altında — harfler aynı. */}
      <QbSection title="1 · Door" sub="the cup and its two screws">
        <div className="flex flex-col gap-1.5">
          <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1.5 flex justify-center"><div className="w-full" style={{ maxWidth: 372 }}><DoorHoleDiagram h={draft} hint={hint} /></div></div>
          <div className="grid grid-cols-3 gap-1">
            <Cell letter="A" label="From edge" k="A" {...cell} title="Centre of the cup hole, measured from the hinge edge of the door"><Mm value={draft.cupEdge} min={5} w={38} onCommit={v => set({ cupEdge: v })} /></Cell>
            <Cell letter="B" label="To screws" k="B" {...cell} title="From the cup centre to the line of the two screw holes, towards the inside of the door (0 = in line with the cup centre)"><Mm value={draft.screwOff} min={-60} w={38} onCommit={v => set({ screwOff: v })} /></Cell>
            <Cell letter="C" label="Screws" k="C" {...cell} title="Distance between the two screw holes"><Mm value={draft.screwGap} w={38} onCommit={v => set({ screwGap: v })} /></Cell>
          </div>
          <div className="grid grid-cols-4 gap-1">
            <Cell label="Cup Ø" title="Diameter of the cup hole"><QbNum value={draft.cupD} min={5} w={34} onCommit={v => set({ cupD: v })} /></Cell>
            <Cell label="Depth" title="Depth of the cup hole"><QbNum value={draft.cupDepth} min={0.5} w={34} onCommit={v => set({ cupDepth: v })} /></Cell>
            <Cell label="Screw Ø" title="Diameter of the screw holes (0 = no screw holes)"><QbNum value={draft.screwD} w={30} onCommit={v => set({ screwD: v })} /></Cell>
            <Cell label="Depth" title="Depth of the screw holes"><QbNum value={draft.screwDepth} w={34} onCommit={v => set({ screwDepth: v })} /></Cell>
          </div>
        </div>
      </QbSection>
      <QbSection title="2 · Cabinet" sub="the mounting plate">
        <div className="flex flex-col gap-1.5">
          <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1.5 flex justify-center"><div className="w-full" style={{ maxWidth: 372 }}><BodyHoleDiagram h={draft} hint={hint} /></div></div>
          <PlateCards value={draft.plate} onPick={p => set({ plate: p })} />
          <div className="grid grid-cols-2 gap-1">
            <Cell letter="D" label={REF_CELL[draft.kind]} k="D" {...cell} title={`First hole, measured from the ${REF_LABEL[draft.kind].toLowerCase()} into the cabinet`}><Mm value={draft.bodyFront} onCommit={v => set({ bodyFront: v })} /></Cell>
            <Cell letter="E" label="Between holes" k="E" {...cell} title={draft.plate === 'cross' ? 'Distance between the two holes (one above the other)' : 'Distance between the two holes (in a row, front to back)'}><Mm value={draft.bodyGap} onCommit={v => set({ bodyGap: v })} /></Cell>
            <Cell label="Hole Ø" title="Diameter of the mounting-plate holes"><Mm value={draft.bodyD} min={0.5} w={40} onCommit={v => set({ bodyD: v })} /></Cell>
            <Cell label="Depth" title="Depth of the mounting-plate holes"><Mm value={draft.bodyDepth} min={0.5} w={40} onCommit={v => set({ bodyDepth: v })} /></Cell>
          </div>
        </div>
      </QbSection>
    </div>
  );
}
export function HingesPanel() {
  const { hinges, hingeSets } = useStoreFields('hinges', 'hingeSets');
  const [draft, setDraft] = useState<Hinge | null>(null), [picking, setPicking] = useState(false), [brand, setBrand] = useState<string>('all');
  const save = async () => { if (!draft) return; await saveHinge({ ...draft, name: draft.name.trim() || HINGE_KIND_LABEL[draft.kind] }); setDraft(null); setPicking(false); };
  // Marka süzgeci: hazır markalar katalog sırasıyla, sonra listede olan başka markalar; "Own" = markasız (kullanıcının kendi) menteşeler.
  const brands = useMemo(() => {
    const has = new Set(hinges.map(h => h.brand ?? ''));
    return [...HINGE_BRANDS.filter(b => has.has(b)), ...[...has].filter(b => b && !HINGE_BRANDS.includes(b)).sort()];
  }, [hinges]);
  const ownN = hinges.filter(h => !h.brand).length;
  const shown = (brand === 'all' ? hinges : brand === 'own' ? hinges.filter(h => !h.brand) : hinges.filter(h => h.brand === brand))
    .slice().sort((a, b) => HINGE_KINDS.indexOf(a.kind) - HINGE_KINDS.indexOf(b.kind) || 0);
  const listed = brand === 'all' ? hinges : shown;
  if (draft) return <HingeEditor draft={draft} setDraft={setDraft} onSave={() => void save()} onCancel={() => { setDraft(null); setPicking(false); }} />;
  const showKinds = picking || !hinges.length;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-hinges>
      {picking && <NavLevel tab="accessories" depth={1} label="New hinge — choose its type" onBack={() => setPicking(false)} />}
      <QbSection title="Hinges" sub={hinges.length ? String(hinges.length) : undefined}
        trailing={hinges.length ? <CardAction compact icon={picking ? ArrowLeft : Plus} label={picking ? 'Back' : 'New'} title={picking ? 'Back to the list' : 'New hinge'} onClick={() => setPicking(x => !x)} /> : null}>
        {showKinds ? (
          <div className="flex flex-col gap-1.5">
            <div className="px-1 pt-0.5 text-[12px] font-semibold text-stone-800">What kind of hinge is it?</div>
            <KindCards value={null} onPick={k => setDraft(newHinge(k))} />
            <div className="yago-hint px-1">Next come two pictures: the cup and screw holes in the door, and the mounting-plate holes in the cabinet. Which hinge goes on which door, how many and which are soft-close is set under Hinge sets.</div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1 pb-0.5" data-hinge-brands>
              {([['all', `All ${hinges.length}`], ...(ownN ? [['own', `Own ${ownN}`]] : []), ...brands.map(b => [b, b])] as Array<[string, string]>).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={brand === k} data-hinge-brand-chip={k} onClick={e => { stop(e); setBrand(k); }}
                  title={k === 'all' ? 'Every hinge in the library' : k === 'own' ? 'Hinges you made yourself (no brand)' : `${k} hinges from the catalogue`}
                  className={`h-[24px] px-2 rounded-full text-[11px] font-semibold transition-colors ${brand === k ? 'bg-[#2b2622] text-white' : 'bg-white text-stone-600 ring-1 ring-[#e0d9cf] hover:ring-[#c4bcb0]'}`}>{label}</button>
              ))}
            </div>
            {listed.map(h => {
              const used = hingeUseCount(h.id, hingeSets), edit = () => setDraft(clone(h));
              return (
                <LibRow key={h.id} id={h.id} data={{ 'data-hinge-row': h.id }} art={<HingeArt hinge={h} />} name={h.name}
                  sub={<>{HINGE_KIND_LABEL[h.kind]}{h.code ? ` · ${h.code}` : ''} · {hingeSummary(h)}{used > 0 ? ` · in ${used} set${used === 1 ? '' : 's'}` : ''}</>}
                  onEdit={edit} editTitle="Edit this hinge" onCopy={() => void duplicateHinge(h.id)}
                  onDelete={() => void deleteHinge(h.id)} deleteTitle={used ? `Delete — ${used} set${used === 1 ? '' : 's'} will have no hinge for this door type` : 'Delete'} />
              );
            })}
          </div>
        )}
      </QbSection>
    </div>
  );
}

// ═════════════════════════════════════════ 2. MENTEŞE SETLERİ ═════════════════════════════════════════
/** Adet değişince frenli dizisi: uçlardaki menteşeler ayarını korur, araya yeni gelen frensiz başlar. */
const resizeSoft = (soft: boolean[], n: number): boolean[] =>
  Array.from({ length: n }, (_, j) => (j === 0 ? soft[0] ?? true : j === n - 1 ? soft[soft.length - 1] ?? true : j < soft.length - 1 ? soft[j] : false));
/** Boy aralığının kartı: o boydaki temsili kapak, menteşeleri diziliminin verdiği yerlerde. Karta tık = aşağıdaki büyük tahtada o boy açılır.
 *  Menteşeye tık = frenli ↔ frensiz. Altında adet. */
function RangeDoor({ range, label, repLen, maxLen, spots, on, onPick, onSoft, onCount, onLimit, onRemove }: {
  range: HingeRange; label: string; /** çizilen temsili boy */ repLen: number; maxLen: number; /** menteşe yerleri (temsili boyda) */ spots: number[]; on: boolean; onPick: () => void;
  onSoft: (i: number) => void; onCount: (n: number) => void; /** sınırı değiştir (sınırsız aralıkta yok) */ onLimit?: (v: number) => void; onRemove?: () => void;
}) {
  const VH = 132, w = 38, h = 34 + (VH - 44) * Math.min(1, repLen / maxLen), x0 = 23, y1 = VH - 5, y0 = y1 - h;
  const custom = range.mode === 'gaps' ? 'by gaps' : range.dev?.some(Boolean) ? 'offset' : null;
  return (
    <div className={`shrink-0 w-[88px] flex flex-col items-center gap-1 rounded-[9px] px-1 pt-1 pb-1.5 cursor-pointer transition-[box-shadow,background-color] duration-150 ${on ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]'
      : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0]'}`} data-hinge-range={range.upTo || 'rest'} data-range-on={on ? '1' : '0'} onClick={e => { stop(e); onPick(); }}
      title={`${label} — click to set where its hinges sit, below`}>
      <div className="w-full h-[16px] flex items-center justify-between pl-0.5">
        <span className={`text-[10px] font-medium ${on ? 'text-[#9a3412]' : 'text-stone-500'}`}>{onLimit ? 'door up to' : 'taller doors'}</span>
        {onRemove && <button type="button" title="Remove this height — its doors fall into the next one" onClick={e => { stop(e); onRemove(); }} className="w-[16px] h-[16px] rounded flex items-center justify-center text-stone-400 hover:text-red-600 hover:bg-red-50"><X size={11} strokeWidth={2.4} /></button>}
      </div>
      {onLimit ? <div className="w-full h-[24px] flex items-center justify-end rounded-[6px] bg-white ring-1 ring-[#e3ddd4] focus-within:ring-[#ea580c] pr-0.5" onClick={stop}><QbNum value={range.upTo} min={100} max={9999} w={46} onCommit={onLimit} />{unitTxt('mm')}</div>
        : <div className="w-full h-[24px] flex items-center justify-center rounded-[6px] bg-[#f6f3ee] text-[10.5px] text-stone-500">no limit</div>}
      <svg viewBox={`0 0 ${w + 36} ${VH}`} width={w + 36} height={VH} style={{ fontFamily: UI_FONT }}>
        <line x1={4} y1={y1} x2={w + 32} y2={y1} stroke="#d9d2c7" strokeWidth={1} />
        <rect x={x0} y={y0} width={w} height={h} rx={1.5} fill={HC.door} stroke={HC.line} strokeWidth={1.1} />
        <path d={`M${x0 + w - 5} ${y0 + h / 2 - 8}v16`} stroke={HC.line} strokeWidth={2} strokeLinecap="round" />
        {spots.map((at, i) => {
          const y = y1 - (at / repLen) * h, soft = !!range.soft[i];
          return (
            <g key={i} data-range-hinge={i} data-soft={soft ? '1' : '0'} onClick={e => { stop(e); onSoft(i); }} style={{ cursor: 'pointer' }}>
              <title>{`Hinge ${i + 1}: ${soft ? 'soft-close' : 'plain'} — click to switch`}</title>
              <rect x={x0 - 12} y={y - 8} width={24} height={16} fill="transparent" />
              <rect x={x0 - 1.5} y={y - 4.5} width={8} height={9} rx={1.5} fill={HC.metal} stroke="#4b5158" strokeWidth={0.7} />
              <circle cx={x0 - 6} cy={y} r={5} fill={soft ? HC.soft : '#fff'} stroke={soft ? '#c2410c' : '#8a8378'} strokeWidth={1.4} />
            </g>
          );
        })}
      </svg>
      <div onClick={stop}><Stepper value={range.count} min={1} max={HINGE_MAX} onChange={onCount} title={`Hinges on a door of this height (${label})`} /></div>
      <span className={`h-[12px] text-[9.5px] font-semibold leading-none ${custom ? 'text-[#c2410c]' : 'text-stone-400'}`}>{custom ?? 'even'}</span>
    </div>
  );
}
function HingeSetEditor({ draft, setDraft, onSave, onCancel }: { draft: HingeSet; setDraft: (s: HingeSet) => void; onSave: () => void; onCancel: () => void }) {
  const { hinges } = useStoreFields('hinges');
  const set = (p: Partial<HingeSet>) => setDraft({ ...draft, ...p }), R = draft.ranges;
  const [selId, setSelId] = useState<string | null>(null);
  const setRange = (id: string, fn: (r: HingeRange, ref: number) => HingeRange) => set({ ranges: normalizeRanges(R.map((r, i) => (r.id === id ? fn(r, hingeRangeRef(R, i)) : r))) });
  const maxLen = Math.max(2400, ...R.map(r => r.upTo)) + 300;
  // Yeni boy: KÜÇÜKTEN BÜYÜĞE — son sınırın üstüne eklenir (son sınır + 400), adedi "taller" aralığınınki; "taller" bir menteşe artar (dizilimi düz eşit başlar).
  const addRange = () => {
    const lim = R.filter(r => r.upTo > 0), rest = R[R.length - 1], from = lim.length ? lim[lim.length - 1].upTo : 500, n = Math.min(HINGE_MAX, rest.count + 1);
    const added = newHingeRange(from + 400, rest.count);
    set({ ranges: normalizeRanges([...lim, added, { id: rest.id, upTo: 0, count: n, soft: softDefault(n) }]) });
    setSelId(added.id);
  };
  const allSoft = (on: boolean) => set({ ranges: R.map(r => ({ ...r, soft: r.soft.map(() => on) })) });
  const softState = R.every(r => r.soft.every(Boolean)) ? 'all' : R.every(r => !r.soft.some(Boolean)) ? 'none' : 'mixed';
  // BÜYÜK TAHTA: seçili boyun dizilimi, temsili (önizleme) boyunda.
  const si = Math.max(0, R.findIndex(r => r.id === selId)), sel = R[si], ref = hingeRangeRef(R, si), plan = hingeRangePlan(draft, sel, ref);
  const from = si > 0 ? R[si - 1].upTo : 0, byGaps = plan.mode === 'gaps', changed = byGaps || !!sel.dev?.some(Boolean);
  // Tahtadaki kapak, önizleme boyu aralığın üst sınırındayken tam boy çizilir; boy küçüldükçe kısalır (en çok %55'e kadar — çipler sığsın).
  const BOARD_SET = 348, boardTop = sel.upTo > 0 ? sel.upTo : Math.max(ref, from + 800);
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-hinge-set-editor data-editor-scope>
      <EditorBar kind="Hinge set" name={draft.name} placeholder="Hinge set" onName={v => set({ name: v })} draft={draft} nameData="hinge-set-name"
        onSave={onSave} onDiscard={onCancel} saveTitle="Save the hinge set and close"
        extra={<div className="flex items-center gap-2 min-w-0">
          <button type="button" aria-pressed={!!draft.isDefault} data-hinge-set-default onClick={e => { stop(e); set({ isDefault: !draft.isDefault }); }}
            title="The default set: every new door gets its hinges from it by itself. Only one set is the default."
            className={`shrink-0 h-[28px] px-2.5 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-semibold ${draft.isDefault ? 'bg-[#fff4ec] text-[#9a3412] ring-1 ring-orange-300' : 'bg-white text-stone-600 ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0]'}`}>
            <Star size={13} strokeWidth={2} fill={draft.isDefault ? '#ea580c' : 'none'} className={draft.isDefault ? 'text-[#ea580c]' : ''} />{draft.isDefault ? 'Comes with new doors' : 'Make default'}
          </button>
        </div>} />
      <QbSection title="1 · Which hinge" sub="for each way a door can sit">
        <div className="flex flex-col gap-1">
          {HINGE_KINDS.map(k => {
            const list = hinges.filter(h => h.kind === k), cur = draft.byKind[k] && hinges.some(h => h.id === draft.byKind[k]) ? draft.byKind[k]! : '';
            return (
              <div key={k} data-set-kind={k} className="yago-cell min-w-0 h-[46px] pl-1 pr-1.5 flex items-center gap-2">
                <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 50, height: 38 }}><HingeArt hinge={hinges.find(h => h.id === cur)} kind={k} /></div>
                <div className="min-w-0 w-[150px] shrink-0"><div className="truncate text-[12px] font-semibold text-stone-800">{HINGE_KIND_LABEL[k]}</div><div className="truncate text-[10px] text-stone-500" title={HINGE_KIND_SUB[k]}>{HINGE_KIND_SUB[k]}</div></div>
                <div className="min-w-0 flex-1">
                  {list.length ? <Choice value={cur} data={k} options={[['', '— no hinge —'], ...list.map(h => [h.id, h.name] as [string, string])]} onChange={id => set({ byKind: { ...draft.byKind, [k]: id || null } })}
                    title={`The hinge used on ${HINGE_KIND_LABEL[k].toLowerCase()} doors`} />
                    : <span className="text-[11px] text-stone-400">no hinge of this type yet — add one under Hinges</span>}
                </div>
              </div>
            );
          })}
        </div>
      </QbSection>
      <QbSection title="2 · How many" sub="by door height — click a height to lay it out" trailing={<SoftLegend />}>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-stretch gap-1.5 overflow-x-auto custom-scrollbar pt-[2px] px-[2px] pb-1" data-hinge-ranges>
            {R.map((r, i) => {
              const rep = hingeRangeRef(R, i);
              return <RangeDoor key={r.id} range={r} label={hingeRangeLabel(R, i)} repLen={rep} maxLen={maxLen} spots={hingeRangePlan(draft, r, rep).ats} on={i === si} onPick={() => setSelId(r.id)}
                onSoft={k => setRange(r.id, x => ({ ...x, soft: x.soft.map((v, j) => (j === k ? !v : v)) }))}
                onCount={n => setRange(r.id, (x, rf) => rangeWithCount(draft, x, rf, n, resizeSoft(x.soft, n)))}
                onLimit={r.upTo > 0 ? v => setRange(r.id, x => ({ ...x, upTo: Math.round(v), ref: undefined })) : undefined}
                onRemove={r.upTo > 0 && R.length > 1 ? () => set({ ranges: normalizeRanges(R.filter(x => x.id !== r.id)) }) : undefined} />;
            })}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <CardAction compact icon={Plus} label="Add a height" title="Add a taller door height — it starts where the last one ends" onClick={addRange} className="mr-auto" />
            <span className="text-[11px] text-stone-500">Soft-close on</span>
            <div className="flex items-center gap-0.5 p-0.5 rounded-[8px] bg-[#e6e0d7]">
              <button type="button" className={SEG(softState === 'all')} data-soft-all onClick={e => { stop(e); allSoft(true); }} title="Every hinge soft-close">every hinge</button>
              <button type="button" className={SEG(softState === 'none')} data-soft-none onClick={e => { stop(e); allSoft(false); }} title="No soft-close hinge">none</button>
              <span className={`${SEG(softState === 'mixed')} cursor-default`} title="Chosen hinge by hinge on the doors above">hinge by hinge</span>
            </div>
          </div>
        </div>
      </QbSection>
      <QbSection title="3 · Where they sit" sub={`${hingeRangeLabel(R, si)} · ${sel.count} hinge${sel.count === 1 ? '' : 's'}`}
        trailing={changed ? <CardAction compact icon={RotateCcw} label="Even again" title="Drop the offsets / gaps of this height — its hinges are spread evenly again"
          onClick={() => setRange(sel.id, x => ({ ...x, mode: undefined, gaps: undefined, dev: undefined }))} /> : null}>
        <div className="flex items-start gap-2" data-hinge-layout={sel.upTo || 'rest'}>
          <div className="shrink-0 rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1 flex items-end" style={{ height: BOARD_SET + 46 }}>
            <HingeBoard name="set" length={ref} width={ref * 0.3} side="L" maxLen={Math.round(BOARD_SET * Math.max(0.55, Math.min(1, ref / boardTop)))} minWide={112} maxWide={112} mode={plan.mode} ends={['bottom', 'top']} caption={`preview · ${fmt1(ref)} mm high`}
              gaps={plan.gaps ?? gapsFromSpots(ref, plan.ats).map(g => ({ value: g.value, locked: false }))}
              items={plan.ats.map((at, i) => ({ i, at, soft: !!sel.soft[i], dev: plan.dev[i], base: plan.base[i] }))}
              onSoft={k => setRange(sel.id, x => ({ ...x, soft: x.soft.map((v, j) => (j === k ? !v : v)) }))}
              onDev={(i, v) => setRange(sel.id, x => rangeWithDev(x, i, v))}
              onGap={(k, v) => setRange(sel.id, (x, rf) => rangeWithGap(x, rf, k, v))}
              onGapMode={k => setRange(sel.id, (x, rf) => rangeWithGapMode(x, rf, k))}
              onEnd={(e, v) => set(e ? { top: Math.min(1000, v) } : { bottom: Math.min(1000, v) })} />
          </div>
          <div className="min-w-0 flex-1 flex flex-col gap-1.5">
            <LayoutSeg mode={plan.mode} onPick={m => setRange(sel.id, (x, rf) => rangeWithMode(draft, x, rf, m))} />
            <Cell label="Preview height" title="A representative door height for this picture: the gaps are shown as they come out on a door this high. Real doors of this height range are laid out by the same rule at their own height.">
              <span data-hinge-ref className="flex items-center"><Mm value={ref} min={Math.max(100, from + 1)} max={sel.upTo > 0 ? sel.upTo : 9999} w={44} onCommit={v => setRange(sel.id, x => rangeWithRef(x, Math.round(v)))} /></span>
            </Cell>
            {!byGaps && <>
              <Cell label="From the top" title="Centre of the top hinge, measured from the top end of the door — the same on every height of this set that is laid out Even. The hinges in between are spread evenly."><Mm value={draft.top} min={20} max={1000} onCommit={v => set({ top: v })} /></Cell>
              <Cell label="From the bottom" title="Centre of the bottom hinge, measured from the bottom end of the door — the same on every height of this set that is laid out Even"><Mm value={draft.bottom} min={20} max={1000} onCommit={v => set({ bottom: v })} /></Cell>
            </>}
            <LayoutHelp mode={plan.mode} />
            <div className="yago-hint">{byGaps ? 'Doors of other heights keep the locked gaps and stretch the rest.' : 'Doors of other heights keep the end distances and the offsets.'}</div>
          </div>
        </div>
        <div className="yago-hint px-0.5 pt-1.5">A flap (lift-up / drop-down door) uses the same rule along its hinged edge: its width counts as the height.</div>
      </QbSection>
    </div>
  );
}
export function HingeSetsPanel() {
  const { hingeSets, hinges, doorGroups } = useStoreFields('hingeSets', 'hinges', 'doorGroups');
  const [draft, setDraft] = useState<HingeSet | null>(null);
  const save = async () => { if (!draft) return; await saveHingeSet({ ...draft, name: draft.name.trim() || 'Hinge set' }); setDraft(null); };
  if (draft) return <HingeSetEditor draft={draft} setDraft={setDraft} onSave={() => void save()} onCancel={() => setDraft(null)} />;
  const def = defaultHingeSet({ hingeSets });
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-hinge-sets>
      <QbSection title="Hinge sets" sub={hingeSets.length ? String(hingeSets.length) : undefined}
        trailing={<CardAction compact icon={Plus} label="New" title="New hinge set" onClick={() => setDraft(normalizeHingeSet({ ...newHingeSet(), isDefault: !hingeSets.length }))} />}>
        {!hingeSets.length ? <div className="yago-hint px-1 py-0.5">No set yet — doors get no hinges until there is one.</div> : (
          <div className="flex flex-col gap-1">
            {hingeSets.map(s => {
              const isDef = def?.id === s.id, used = hingeSetUseCount(s.id, doorGroups), edit = () => setDraft(clone(s));
              return (
                <LibRow key={s.id} id={s.id} data={{ 'data-hinge-set-row': s.id }} art={<Icon name="hinge-set" size={26} className="text-stone-500" />} artW={44} name={s.name}
                  sub={<>{hingeSetSummary(s, hinges)}{used ? ` · chosen on ${used} door card${used === 1 ? '' : 's'}` : ''}</>}
                  inUse={isDef} onUse={() => void setDefaultHingeSet(s.id)} useTitle="Make this the default set (comes with every new door)"
                  onEdit={edit} editTitle="Edit this set" onCopy={() => void duplicateHingeSet(s.id)}
                  onDelete={() => void deleteHingeSet(s.id)} deleteTitle={used ? `Delete — the ${used} door card${used === 1 ? '' : 's'} that chose it go back to the default set` : 'Delete'} />
              );
            })}
          </div>
        )}
      </QbSection>
    </div>
  );
}

// ═════════════════════════════════════════ 3. KAPAK KARTI: şerit + kartın sağından açılan menteşe paneli ═════════════════════════════════════════
const PANEL_MS = 320, PANEL_W = 556;
const doorTag = (fit: Pick<HingeFit, 'label'> | null, d: Pick<HingeDoor, 'num'>) => (fit?.label ? `${fit.label}.${d.num}` : `Door ${d.num}`);
/** Kenar çubuğunun ekrandaki yeri (her karede ölçülür: çubuk sürüklenir, genişler, kapanır). */
function useSidebarBox(): { left: number; top: number; height: number; headH: number; vw: number } | null {
  const [box, setBox] = useState<{ left: number; top: number; height: number; headH: number; vw: number } | null>(null);
  useEffect(() => {
    let raf = 0, last = '';
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const root = document.querySelector('[data-sidebar-root]'); if (!root) return;
      const r = root.getBoundingClientRect(), head = root.querySelector('[data-sidebar-head]')?.getBoundingClientRect();
      const n = { left: Math.round(r.right), top: Math.round(r.top), height: Math.round(r.height), headH: Math.round(head?.height ?? 40), vw: window.innerWidth }, key = JSON.stringify(n);
      if (key !== last) { last = key; setBox(n); }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return box;
}
const PANEL_LABEL = 'text-[9.5px] font-semibold tracking-[0.08em] uppercase text-stone-500';
function HingePanel({ fit, open }: { fit: HingeFit; open: boolean }) {
  const { doorGroups, hinges, hingeSets, virtualFaces } = useStoreFields('doorGroups', 'hinges', 'hingeSets', 'virtualFaces');
  useStoreFields('shapes');
  const box = useSidebarBox();
  const [inn, setInn] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => setInn(true)); return () => cancelAnimationFrame(r); }, []);
  const st = useAppStore.getState(), g = doorGroups.find(x => x.id === fit.groupId);
  const doors = g ? groupHinges(g, st) : [], cur = doors.find(d => d.key === fit.pick) ?? doors[0] ?? null, def = defaultHingeSet({ hingeSets });
  const L0 = box ?? { left: 0, top: 0, height: 600, headH: 40, vw: 1200 }, coverAll = !!box && L0.vw - L0.left < 300, phone = useChrome().phone;
  // TELEFON + tam kaplama: üst şeritleri de örter (ekranın en üstünden)
  const L = coverAll && phone ? { ...L0, top: 0, height: L0.top + L0.height } : L0;
  // küçük ekranda kalan ekranı TAM kaplar (ince şerit bırakmaz); yanında yer yoksa (dik tablet) çubuğun üstüne, ekranın tamamına açılır
  const W = coverAll ? L.vw : Math.max(220, PANEL_W > L.vw - L.left - 120 ? L.vw - L.left : PANEL_W);
  const visible = !!box && L.left > 40, out = !(open && inn && visible);
  const pick = (key: string) => st.setHingeFit({ ...fit, pick: key });
  const totals = hingeTotals(doors), setVal = g ? (g.hingeSetId === null ? 'none' : g.hingeSetId && hingeSets.some(s => s.id === g.hingeSetId) ? g.hingeSetId : '') : '';
  const scr = cur && g ? hingeScreen(g, cur) : null, vert = !scr || scr.side === 'L' || scr.side === 'R';
  // "from top / bottom" (düşey kenar) · "from left / right" (yatay kenar; aynalı yüzde uçlar yer değiştirir)
  const endName = (e: 0 | 1) => (vert ? (e ? 'top' : 'bottom') : (e === 1) !== !!scr?.flip ? 'right' : 'left');
  const host = cur?.mount ? virtualFaces.find(f => f.id === cur.mount!.vfId) : undefined;
  const hostTxt = cur?.mount ? `${panelNameOf(host, st) || (cur.mount.door ? 'another door' : 'panel')}${cur.mount.mode === 'side' ? (cur.mount.ov < 0.5 ? ' · door inside' : ` · covers ${fmt1(cur.mount.ov)} of ${fmt1(cur.mount.t)} mm`) : cur.mount.mode === 'back' ? ' · on its back' : ' · door to door'}` : null;
  const setHinge = cur?.set?.byKind[cur.kind] ? hinges.find(h => h.id === cur.set!.byKind[cur.kind]) : undefined;
  // Tahta: düşey kenarda panelin boyuna göre büyür (kontroller yanında); yatay kenarda (kalkar / düşer kapak) panelin enine yayılır, kontroller altında.
  const side = W >= 430 && vert, boardLen = vert ? Math.max(260, Math.min(470, L.height - L.headH - 250)) : Math.max(200, W - 20 - 16 - 12 - 76);
  return (
    <div className="fixed z-[41] overflow-hidden pointer-events-none" style={{ left: coverAll ? 0 : L.left, top: L.top, width: W, height: L.height }} data-hinge-panel={open ? 'open' : 'closing'} data-cover={coverAll ? '' : undefined}>
      <div className="bone-skin absolute inset-0 flex flex-col" onClick={stop}
        style={{ fontFamily: UI_FONT, background: '#f8f6f2', boxShadow: '14px 0 32px -20px rgba(40,30,20,0.4)', borderRight: '1px solid #e4dfd7',
          pointerEvents: out ? 'none' : 'auto', transform: out ? 'translateX(-102%)' : 'translateX(0)', transition: `transform ${PANEL_MS}ms cubic-bezier(.2,.8,.2,1)` }}>
        <div className="shrink-0 flex items-center gap-2 pl-3 pr-1.5 border-b border-[#e4dfd7] bg-[#fcfbf9]" style={{ height: L.headH }}>
          <span className="shrink-0 text-[13px] font-semibold text-stone-900">Hinges</span>
          {totals.n > 0 && <span className="min-w-0 truncate text-[11px] text-stone-500 tabular-nums" data-hinge-total>{totals.n} hinge{totals.n === 1 ? '' : 's'} on {totals.doors} door{totals.doors === 1 ? '' : 's'} · {totals.soft} soft-close</span>}
          <div className="flex-1 min-w-0" />
          <button type="button" data-hinge-close title="Close (Esc)" onClick={e => { stop(e); st.setHingeFit(null); }}
            className="shrink-0 w-[32px] h-[32px] rounded-[8px] flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-[#efebe4]"><X size={16} strokeWidth={2.2} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar p-2.5 flex flex-col gap-2.5">
          {/* 1 — SET: kartın bütün kapakları */}
          <div className="rounded-[10px] bg-white ring-1 ring-[#e3ddd4] p-2 flex flex-col gap-1.5" data-hinge-set-block>
            <div className="flex items-center gap-1.5"><LetterBadge letter="1" /><span className={PANEL_LABEL}>Hinge set</span><span className="min-w-0 truncate text-[10.5px] text-stone-400">for every door of this card</span></div>
            <Choice value={setVal} data="set" onChange={v => g && setDoorHingeSet(g.id, v === 'none' ? null : v || undefined)}
              options={[['', def ? `★ Default — ${def.name}` : 'Default — no set yet'], ...hingeSets.filter(s => s.id !== def?.id).map(s => [s.id, s.name] as [string, string]), ['none', 'No hinges on these doors']]}
              title="Which set of rules hangs these doors: the hinge for each door, how many, which are soft-close. Sets are made under Accessories › Hinge sets." />
          </div>
          {!doors.length ? <div className="rounded-[10px] ring-1 ring-[#e3ddd4] bg-[#faf8f5] p-4 text-center text-[12px] text-stone-500">No hinged door on this card — drawers, fixed and plain fronts take no hinges.</div> : cur && g && (
            <div className="rounded-[10px] bg-white ring-1 ring-[#e3ddd4] p-2 flex flex-col gap-2" data-hinge-door-block>
              {/* 2 — KAPAK */}
              <div className="flex items-center gap-1.5">
                <LetterBadge letter="2" /><span className={PANEL_LABEL}>Door</span>
                <div className="min-w-0 flex-1 flex items-center gap-1 overflow-x-auto custom-scrollbar py-[2px] px-[1px]">
                  {doors.map(d => {
                    const on = d.key === cur.key, bad = !d.off && (!!d.error || d.notes.length > 0);
                    return (
                      <button key={d.key} type="button" data-hinge-tab={d.key} aria-pressed={on} onClick={e => { stop(e); pick(d.key); }}
                        title={`${doorTag(fit, d)} · ${DOOR_TYPE_LABEL[d.type]} · ${d.off ? 'no hinges' : `${d.items.length} hinge${d.items.length === 1 ? '' : 's'}`}${d.custom ? ' · changed by hand' : ''}`}
                        className={`shrink-0 h-[26px] px-2 rounded-full flex items-center gap-1 text-[11.5px] font-semibold tabular-nums transition-colors ${on ? 'bg-[#ea580c] text-white'
                          : 'bg-white text-stone-600 ring-1 ring-[#ddd6cc] hover:text-stone-900 hover:ring-[#c4bcb0]'}`}>
                        {doorTag(fit, d)}{d.custom && <span className={`w-[5px] h-[5px] rounded-full ${on ? 'bg-white' : 'bg-[#ea580c]'}`} />}{bad && <span className={on ? 'text-white' : 'text-red-600'}>!</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className={side ? 'flex items-start gap-2.5' : 'flex flex-col gap-2'}>
                <div className={`rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1.5 flex flex-col items-center gap-1 ${side ? 'shrink-0' : 'overflow-x-auto custom-scrollbar'}`}>
                  {cur.off ? <div className="h-[120px] w-[200px] flex items-center justify-center text-[11.5px] text-stone-400">no hinges</div>
                    : <HingeBoard name={cur.key} length={cur.length} width={cur.width} side={scr?.side ?? 'L'} flip={!!scr?.flip} maxLen={boardLen} maxWide={vert ? 168 : 150} minWide={vert ? 104 : 92}
                      mode={cur.layout.mode} gaps={cur.layout.gaps} ends={[endName(0), endName(1)]} caption={vert ? `${fmt1(cur.width)} × ${fmt1(cur.length)}` : `${fmt1(cur.length)} × ${fmt1(cur.width)}`}
                      items={cur.items.map(it => ({ i: it.i, at: it.at, soft: it.soft, ok: it.ok, note: it.note, dev: it.dev, base: it.base }))}
                      onSoft={i => setDoorHingeSoft(cur, i, !cur.items[i].soft)} onDev={(i, v) => setDoorHingeDev(cur, i, v)} onGap={(k, v) => setDoorHingeGap(cur, k, v)}
                      onGapMode={k => cycleDoorHingeGap(cur, k)} onEnd={(e, v) => setDoorHingeEnd(cur, e, v)} />}
                  <SoftLegend />
                </div>
                <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-stone-900">{doorTag(fit, cur)} · {DOOR_TYPE_LABEL[cur.type]}</span>
                    <span className="shrink-0 text-[10.5px] text-stone-500">hinges</span>
                    <QbSwitch on={!cur.off} onToggle={() => setDoorHingeOff(cur, !cur.off)} title={cur.byLift === 'none' ? 'The lift system of this door carries it — no hinges' : cur.off ? 'Put hinges on this door' : 'No hinges on this door'} disabled={g.hingeSetId === null || cur.byLift === 'none'} />
                  </div>
                  {cur.byLift && <div className="text-[10.5px] text-[#9a3412]" data-hinge-by-lift={cur.byLift}>{cur.byLift === 'none' ? 'no hinges — the lift system carries this door' : 'hinge holes come from the lift system of this door'}</div>}
                  {/* Sıra: önce kaç menteşe + frenli mi, sonra oturuş tipi · menteşe modeli · dizilim (hepsi açık). */}
                  {/* Menteşe konamıyorsa nedeni EN ÜSTTE (şemanın altında kalıp görünmüyordu); kapak açılamıyorsa (hiç menteşe yok) ayarlar da gizlenir. */}
                  {!cur.off && cur.error && <div className="rounded-[8px] bg-red-50 ring-1 ring-red-200 px-2 py-1.5 text-[11.5px] leading-[15px] text-red-700" data-hinge-error>{cur.error}</div>}
                  {!cur.off && !(cur.error && !cur.items.length) && <>
                    <div className="flex items-center gap-1.5">
                      <span className={`${PANEL_LABEL} flex-1`}>How many</span>
                      <Stepper value={cur.items.length} min={1} max={HINGE_MAX} onChange={n => setDoorHingeCount(cur, n)} title={`Hinges on this door (${fmt1(cur.length)} mm ${vert ? 'high' : 'wide'})`} />
                    </div>
                    <div className="flex items-center gap-1 text-[10.5px] text-stone-500">
                      <span className="flex-1">soft-close: click a hinge</span>
                      <button type="button" data-door-soft-all onClick={e => { stop(e); setDoorHingeSoft(cur, 'all', true); }} className="h-[20px] px-1.5 rounded hover:bg-[#ece7e0] font-medium text-stone-600">all</button>
                      <button type="button" data-door-soft-none onClick={e => { stop(e); setDoorHingeSoft(cur, 'all', false); }} className="h-[20px] px-1.5 rounded hover:bg-[#ece7e0] font-medium text-stone-600">none</button>
                    </div>
                    <div>
                      <div className={`${PANEL_LABEL} pb-0.5`}>How the door sits</div>
                      <Choice value={cur.spec?.kind ?? ''} data="kind" onChange={v => setDoorHingeKind(cur, (v || null) as HingeKind | null)}
                        options={[['', `Auto — ${cur.autoKind ? HINGE_KIND_LABEL[cur.autoKind] : 'not found'}`], ...HINGE_KINDS.map(k => [k, HINGE_KIND_LABEL[k]] as [string, string])]}
                        title="Auto reads it from the cabinet: how far the door covers the panel it hangs on. Wide angle, angled and bi-fold are chosen here." />
                      {hostTxt && <div className="pt-0.5 text-[10.5px] text-stone-500 truncate" title={`Hangs on: ${hostTxt}`} data-hinge-host>on {hostTxt}</div>}
                    </div>
                    <div>
                      <div className={`${PANEL_LABEL} pb-0.5`}>Hinge</div>
                      <Choice value={cur.spec?.hingeId && hinges.some(h => h.id === cur.spec!.hingeId) ? cur.spec.hingeId : ''} data="hinge" onChange={v => setDoorHingeModel(cur, v || null)}
                        options={[['', `From the set — ${setHinge?.name ?? 'none'}`], ...hinges.filter(h => h.kind === cur.kind || h.id === cur.spec?.hingeId).map(h => [h.id, h.name] as [string, string])]}
                        title="The hinge on this door: the one the set gives for this way of sitting, or another one of the same type" />
                    </div>
                    <div className="flex flex-col gap-1" data-hinge-where>
                      <div className="flex items-center gap-1.5">
                        <span className={`${PANEL_LABEL} flex-1`}>Where they sit</span>
                        <span className="text-[10px] text-stone-400" title={cur.layout.own ? 'This door has its own layout' : 'The layout the set gives for a door of this height'}>{cur.layout.own ? 'this door only' : 'from the set'}</span>
                      </div>
                      <LayoutSeg mode={cur.layout.mode} onPick={m => setDoorHingeMode(cur, m)} />
                      <LayoutHelp mode={cur.layout.mode} vert={vert} />
                    </div>
                  </>}
                  {cur.custom && (
                    <button type="button" data-hinge-reset onClick={e => { stop(e); resetDoorHinge(cur); }} title="Drop what was changed by hand on this door — type, hinge, count, layout and soft-close come from the set again"
                      className="self-start h-[26px] px-2 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-semibold text-[#9a3412] bg-[#fff4ec] ring-1 ring-orange-200 hover:ring-orange-300"><RotateCcw size={12} strokeWidth={2.2} />Back to the set</button>
                  )}
                </div>
              </div>
              {!cur.off && !cur.error && (cur.notes.length > 0 || cur.infos.length > 0) && (
                <div className="flex flex-col gap-0.5" data-hinge-notes>
                  {!cur.error && cur.notes.map(n => <div key={n} className="text-[11px] leading-[15px] text-[#92400e]" data-hinge-note>{n}</div>)}
                  {!cur.error && cur.infos.map(n => <div key={n} className="text-[11px] leading-[15px] text-stone-500" data-hinge-info>{n}</div>)}
                </div>
              )}
            </div>
          )}
          <div className="yago-hint px-0.5">What you change here is for this door only and shows at once; the holes are cut right after. The lasting rule — for every door — is the hinge set (Accessories › Hinge sets).</div>
        </div>
      </div>
    </div>
  );
}
/** KAPAK KARTININ MENTEŞE ADIMI: şemanın üstünde tek satırlık şerit (set · adet · frenli · uyarı) + "Hinges" düğmesi; düğme kartın SAĞINDAN
 *  menteşe panelini açar. Menteşeler kapakla birlikte varsayılan setten kendiliğinden gelir — panel yalnız değiştirmek / ayrıntı vermek içindir. */
export function HingeDoorStep({ group, label, leafIds, children }: { group: DoorGroup; label?: string; /** kartta seçili bölgenin yaprakları (kulp sayısı onlara yazılır) */ leafIds?: string[]; children: React.ReactNode }) {
  const { hingeFit, hingeSets } = useStoreFields('hingeFit', 'hingeSets');
  useStoreFields('shapes', 'hinges', 'doorGroups');
  const fit = hingeFit?.groupId === group.id ? hingeFit : null;
  useEscapeOwner('hinge-fit', !!fit);
  // Kart kapanınca (bu bileşen sökülünce) panel de kapanır.
  useEffect(() => () => { const st = useAppStore.getState(); if (st.hingeFit?.groupId === group.id) st.setHingeFit(null); }, [group.id]);
  const [held, setHeld] = useState<HingeFit | null>(fit);
  useEffect(() => { if (fit) { setHeld(fit); return; } const t = window.setTimeout(() => setHeld(null), PANEL_MS); return () => window.clearTimeout(t); }, [fit]);
  const shown = fit ?? held, doors = groupHinges(group), totals = hingeTotals(doors);
  const set = group.hingeSetId === null ? null : (group.hingeSetId ? hingeSets.find(s => s.id === group.hingeSetId) : undefined) ?? defaultHingeSet({ hingeSets });
  const isDef = !!set && !(group.hingeSetId && hingeSets.some(s => s.id === group.hingeSetId));
  const bad = doors.filter(d => !d.off && (d.error || d.notes.length)).length, custom = doors.filter(d => d.custom).length;
  return (
    <>
      {doors.length > 0 && (
        <div className={`mb-1.5 h-[34px] rounded-[9px] pl-2 pr-1 flex items-center gap-2 transition-shadow ${fit ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4]'}`} data-hinge-bar={group.id}>
          <Icon name="hinge" size={16} className="shrink-0 text-stone-600" />
          <span className="yago-section shrink-0">Hinges</span>
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-stone-700 tabular-nums" data-hinge-bar-text
            title={group.hingeSetId === null ? 'These doors get no hinges' : `Set: ${set?.name ?? 'none'}${isDef ? ' (default)' : ''}`}>
            {group.hingeSetId === null ? <span className="text-stone-400">none on these doors</span> : !set ? <span className="text-red-700">no hinge set yet</span> : <>
              {isDef && <Star size={10} strokeWidth={2} fill="#ea580c" className="inline -mt-0.5 mr-1 text-[#ea580c]" />}{set.name} · {totals.n} hinge{totals.n === 1 ? '' : 's'}{totals.n ? ` · ${totals.soft} soft-close` : ''}
              {custom > 0 && <span className="text-[#c2410c]"> · {custom} by hand</span>}
            </>}
          </span>
          {bad > 0 && <span className="shrink-0 h-[20px] px-1.5 rounded-full bg-red-50 text-red-700 text-[10.5px] font-semibold flex items-center" title="Some hinges cannot be placed — open Hinges to see why" data-hinge-bar-bad>! {bad}</span>}
          <button type="button" data-hinge-open aria-pressed={!!fit} onClick={e => { stop(e); if (fit) useAppStore.getState().setHingeFit(null); else openHingePanel(group, label); }}
            title={fit ? 'Close the hinge panel' : 'Open the hinge panel beside this card: choose the set, or change the hinges door by door'}
            className={`shrink-0 h-[26px] pl-2.5 pr-1.5 rounded-[7px] flex items-center gap-0.5 text-[11.5px] font-semibold transition-colors ${fit ? 'bg-[#ea580c] text-white' : 'bg-[#6b6258] text-white hover:bg-[#5c544b]'}`}>
            {fit ? 'Close' : 'Details'}<ChevronRight size={13} strokeWidth={2.4} className={fit ? 'rotate-180' : ''} />
          </button>
        </div>
      )}
      <LiftDoorBar group={group} label={label} />
      <HandleDoorRow group={group} leafIds={leafIds} />
      {children}
      {shown && createPortal(<HingePanel fit={shown} open={!!fit} />, document.body)}
    </>
  );
}

// ═════════════════════════════════════════ 4. KALKAR KAPAK MEKANİZMALARI ═════════════════════════════════════════
/* Çekirdek: HingeService › 7. İKİ YER:
   a) Accessories › Lift systems — MEKANİZMANIN KENDİSİ: tip (katlanarak kalkar · piston / makas · tek kalkar) + delikler: YAN PANEL (önden · üstten ·
      Ø · derinlik), KAPAK (katlanırda ÜST ve ALT kapak ayrı ayrı) + menteşe (yalnız katlanırda sorulur: yok · setten · kendi delikleri) + kaç
      mekanizma (hangi genişlikten sonra iki; tekken sol / sağ). Yıldızlı mekanizma o tip kapakla kendiliğinden gelir.
   b) Kapak kartı — "Lift" şeridi + kartın SAĞINDAN açılan panel: mekanizma, adet / yan, (katlanırda) menteşe — kapak kapak. */
function Seg<T extends string>({ value, options, onPick, data }: { value: T; options: Array<[T, string, string?]>; onPick: (v: T) => void; data?: string }) {
  return (
    <div className="flex items-center gap-0.5 p-0.5 rounded-[8px] bg-[#e6e0d7] self-start max-w-full overflow-x-auto" data-seg={data}>
      {options.map(([v, l, t]) => <button key={v} type="button" title={t} aria-pressed={value === v} data-seg-opt={v} className={`shrink-0 ${SEG(value === v)}`} onClick={e => { stop(e); if (value !== v) onPick(v); }}>{l}</button>)}
    </div>
  );
}
/** TİP RESMİ: üst dolabın yandan kesiti — ön solda; kapak açık halde, mekanizma turuncu; kapalı kapak kesik çizgiyle. */
function LiftArt({ kind, className = 'w-full h-full' }: { kind: LiftKind; className?: string }) {
  const sw = 1.1, wood = { fill: HC.host, stroke: HC.line, strokeWidth: sw, strokeLinejoin: 'round' as const }, leaf = { stroke: '#7c6f5d', strokeWidth: 3.2, strokeLinecap: 'round' as const };
  return (
    <svg viewBox="0 0 96 72" className={className} preserveAspectRatio="xMidYMid meet" aria-hidden>
      <rect x={42} y={16} width={48} height={48} fill="#fbf7ef" stroke={HC.line} strokeWidth={sw} />
      <rect x={42} y={16} width={48} height={4} {...wood} /><rect x={42} y={60} width={48} height={4} {...wood} /><rect x={86} y={16} width={4} height={48} {...wood} />
      <line x1={40} y1={16} x2={40} y2={64} stroke={HC.mute} strokeWidth={1} strokeDasharray="2.5 2.5" />
      {kind === 'fold' && <>
        <line x1={40} y1={16} x2={17} y2={9} {...leaf} /><line x1={17} y1={9} x2={33} y2={27} {...leaf} />
        <rect x={50} y={30} width={22} height={13} rx={2} fill={HC.metal} stroke="#4b5158" strokeWidth={0.7} />
        <line x1={52} y1={34} x2={27} y2={20} stroke={HC.soft} strokeWidth={2.4} strokeLinecap="round" />
        <circle cx={40} cy={16} r={2.2} fill="#fff" stroke={HC.ink} strokeWidth={1} /><circle cx={17} cy={9} r={2.2} fill="#fff" stroke={HC.ink} strokeWidth={1} />
      </>}
      {kind === 'stay' && <>
        <line x1={40} y1={16} x2={7} y2={8} {...leaf} />
        <line x1={58} y1={34} x2={41} y2={24} stroke={HC.dark} strokeWidth={4} strokeLinecap="round" /><line x1={41} y1={24} x2={24} y2={13.5} stroke={HC.soft} strokeWidth={1.8} strokeLinecap="round" />
        <circle cx={58} cy={34} r={2} fill={HC.ink} /><circle cx={40} cy={16} r={2.4} fill="#fff" stroke={HC.ink} strokeWidth={1} />
      </>}
      {kind === 'scissor' && <>
        <line x1={40} y1={16} x2={7} y2={8} {...leaf} />
        <rect x={52} y={24} width={18} height={11} rx={2.5} fill={HC.metal} stroke="#4b5158" strokeWidth={0.7} />
        <path d="M55 31 36 33 23 13" fill="none" stroke={HC.soft} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={36} cy={33} r={2} fill="#fff" stroke={HC.ink} strokeWidth={1} /><circle cx={40} cy={16} r={2.4} fill="#fff" stroke={HC.ink} strokeWidth={1} />
      </>}
      {kind === 'lift' && <>
        <line x1={37} y1={11} x2={5} y2={3} {...leaf} />
        <rect x={47} y={25} width={24} height={18} rx={2.5} fill={HC.metal} stroke="#4b5158" strokeWidth={0.7} />
        <path d="M52 34 38 20 22 8" fill="none" stroke={HC.soft} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={52} cy={34} r={2} fill={HC.ink} />
      </>}
    </svg>
  );
}
/** TİP KARTLARI (kalkar · askı · ayak düzenleyicilerinin ilk adımı): büyük resim + ad, açıklama ipucunda — okumadan seçilsin. `tag` = data-* adı
 *  ("lift" → data-lift-kinds / data-lift-kind); `note` verilirse adın altında tek satır. */
export function KindGrid<T extends string>({ tag, kinds, value, onPick, label, sub, art, note }: {
  tag: string; kinds: readonly T[]; value: T | null; onPick: (k: T) => void; label: Record<T, string>; sub: Record<T, string>; art: (k: T) => React.ReactNode; note?: (k: T) => string;
}) {
  return (
    <div className="grid grid-cols-2 gap-1.5" {...{ [`data-${tag}-kinds`]: true }}>
      {kinds.map(k => {
        const on = value === k;
        return (
          <button key={k} type="button" {...{ [`data-${tag}-kind`]: k }} aria-pressed={on} title={`${label[k]} — ${sub[k]}`} onClick={e => { stop(e); if (!on) onPick(k); }}
            className={`relative flex flex-col items-center gap-1 rounded-[10px] p-1.5 transition-[box-shadow,background-color] duration-150 ${on
              ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] hover:shadow-[0_3px_8px_-4px_rgba(40,30,20,0.18)]'}`} style={{ fontFamily: UI_FONT }}>
            {on && <span className="absolute top-1.5 right-1.5 w-[16px] h-[16px] rounded-full bg-[#ea580c] text-white flex items-center justify-center"><Check size={10} strokeWidth={3} /></span>}
            <div className="w-full rounded-[7px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ height: 84 }}>{art(k)}</div>
            <span className={`text-[12px] font-semibold leading-tight ${on ? 'text-[#9a3412]' : 'text-stone-800'}`}>{label[k]}</span>
            {note && <span className="text-[10px] leading-tight text-stone-500 text-center">{note(k)}</span>}
          </button>
        );
      })}
    </div>
  );
}
const LiftKindCards = ({ value, onPick }: { value: LiftKind | null; onPick: (k: LiftKind) => void }) =>
  <KindGrid tag="lift" kinds={LIFT_KINDS} value={value} onPick={onPick} label={LIFT_KIND_LABEL} sub={LIFT_KIND_SUB} art={k => <LiftArt kind={k} />} />;
const HangerKindCards = ({ value, onPick }: { value: HangerKind | null; onPick: (k: HangerKind) => void }) =>
  <KindGrid tag="hanger" kinds={HANGER_KINDS} value={value} onPick={onPick} label={HANGER_KIND_LABEL} sub={HANGER_KIND_SUB} art={k => <HangerArt kind={k} />} />;
/** TİP ADIMININ ALT SATIRI (kalkar · askı · ayak): "Default" yıldızı + güven işareti + "More" (marka / kod / sınırlar açılır). */
export function DefaultMoreRow({ tag, on, onToggle, title, trust, more, onMore }: { tag: string; on: boolean; onToggle: () => void; title: string; trust: React.ReactNode; more: boolean; onMore: () => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" {...{ [`data-${tag}-default`]: true }} aria-pressed={on} onClick={e => { stop(e); onToggle(); }} title={title}
        className={`h-[28px] px-2.5 rounded-[8px] flex items-center gap-1.5 text-[11.5px] font-semibold ${on ? 'bg-[#fff7f0] text-[#9a3412] ring-[1.5px] ring-[#ea580c]' : 'bg-white text-stone-600 ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0]'}`}>
        <Star size={13} strokeWidth={2} fill={on ? '#ea580c' : 'none'} className={on ? 'text-[#ea580c]' : 'text-stone-400'} />Default</button>
      {trust}
      <span className="flex-1" />
      <button type="button" {...{ [`data-${tag}-more`]: true }} aria-expanded={more} onClick={e => { stop(e); onMore(); }} className="h-[28px] px-2 rounded-[8px] flex items-center gap-1 text-[11.5px] font-medium text-stone-500 hover:bg-[#ece7e0]">More<ChevronRight size={12} strokeWidth={2.2} className={more ? 'rotate-90' : ''} /></button>
    </div>
  );
}
/** Düzenleyici hücreleri (kalkar · askı · ayak adımları): etiketli metin kutusu · sağa yaslı sayı kutusu. */
export function textCell(label: string, v: string | undefined, on: (x: string | undefined) => void) {
  return (
    <label className="yago-cell h-[28px] pl-2 pr-1 flex items-center gap-1.5"><span className="yago-label shrink-0">{label}</span>
      <input value={v ?? ''} onChange={e => on(e.target.value || undefined)} onClick={stop} placeholder="—" spellCheck={false} className="yago-field yago-field-text" style={{ flex: 1, minWidth: 0, width: 'auto' }} /></label>
  );
}
export function numCell(v: number, on: (x: number) => void, min: number, title: string) {
  return <div className="yago-cell h-[28px] px-1 flex items-center justify-end" title={title}><QbNum value={v} min={min} w={44} onCommit={on} /></div>;
}
/** RESİMLİ SEÇİM (yazı okumadan seçilsin): küçük çizim + tek kelime; seçili olan turuncu çerçeveli. */
/* Küçük çizimler (56 × 40): ahşap = kapak / panel, turuncu = ölçü / mekanizma. */
const PW = { fill: HC.door, stroke: HC.line, strokeWidth: 1 }, PO = { stroke: HC.soft, strokeWidth: 1.6, fill: 'none', strokeLinecap: 'round' as const };
const picRef = (cab: boolean) => <>
  {cab ? <path d="M6 4h44v6H12v26H6z" fill={HC.host} stroke={HC.line} strokeWidth={1} /> : <rect x={9} y={7} width={41} height={29} {...PW} />}
  <circle cx={30} cy={25} r={3} fill={HC.hole} /><path d={cab ? 'M12 25h15M30 10v12' : 'M9 25h18M30 7v15'} {...PO} />
</>;
const picFrom = (top: boolean) => <><rect x={10} y={5} width={36} height={30} {...PW} /><circle cx={28} cy={top ? 17 : 23} r={3} fill={HC.hole} /><path d={top ? 'M28 5v9M24 9l4-4 4 4' : 'M28 35v-9M24 31l4 4 4-4'} {...PO} /></>;
const picHinge = (m: LiftHingeMode) => <>
  <rect x={8} y={12} width={40} height={24} {...PW} />
  {m === 'none' ? <path d="M21 5l14 14M35 5 21 19" stroke="#b91c1c" strokeWidth={2} strokeLinecap="round" />
    : <>{[16, 40].map(x => <g key={x}><circle cx={x} cy={17} r={4} fill="#fff" stroke={HC.ink} strokeWidth={1.2} /><rect x={x - 3} y={6} width={6} height={7} rx={1} fill={HC.metal} stroke="#4b5158" strokeWidth={0.7} /></g>)}
      {m === 'own' && <path d="M22 27h12M22 24v6M34 24v6" {...PO} />}</>}
</>;
const picCount = (l: boolean, r: boolean) => <>
  <rect x={12} y={5} width={32} height={30} {...PW} />
  {[[5, l], [45, r]].map(([x, on]) => <g key={String(x)}><rect x={x as number} y={5} width={6} height={30} fill={HC.host} stroke={HC.line} strokeWidth={0.8} />
    {on ? <rect x={(x as number) - 1.5} y={8} width={9} height={13} rx={2} fill={HC.soft} stroke="#c2410c" strokeWidth={1} /> : null}</g>)}
</>;
/** Kapağın üst panele oturuşu (yandan kesit): üst panel + kapak; yarım binide kapak panelin yarısını örter, içte panelin altında durur. */
const picSeat = (inset: boolean) => <>
  <rect x={14} y={8} width={36} height={8} fill={HC.host} stroke={HC.line} strokeWidth={0.9} />
  <rect x={inset ? 15 : 6} y={inset ? 18 : 12} width={7} height={inset ? 18 : 24} {...PW} />
  <path d="M34 20v10M30 26l4 4 4-4" {...PO} />
</>;
/** GÜVEN ROZETİ (yazı okumayan kullanıcı için tek bakışta): yeşil ✓ = üreticinin 3B modeli + katalog tutuyor · sarı ! = delmeden önce şablonla
 *  karşılaştır (dolu ! = delik yerleri temsili). Kullanıcının kendi kaydında rozet yoktur. */
export function LiftTrustMark({ lift, size = 20 }: { lift: Pick<Lift, 'id' | 'updatedAt'>; size?: number }) {
  const t = liftTrust(lift); if (t == null) return null;
  const cls = t === 2 ? 'bg-[#e7f6ec] text-[#15803d] ring-[#b7e2c4]' : t === 1 ? 'bg-[#fff8e6] text-[#b45309] ring-[#f3d9a0]' : 'bg-[#f59e0b] text-white ring-[#d97706]';
  return <span data-lift-trust={t} title={LIFT_TRUST_TITLE[t]} className={`shrink-0 rounded-full ring-1 flex items-center justify-center ${cls}`} style={{ width: size, height: size }}>
    {t === 2 ? <Check size={size * 0.62} strokeWidth={3} /> : <AlertTriangle size={size * 0.6} strokeWidth={2.4} />}</span>;
}
/** DELİK LİSTESİ: her satır bir delik — X · Y · Ø · derinlik; "+" yeni delik ekler (sonuncunun 32 mm ötesine). */
function HoleRows({ holes, onChange, xLabel, yLabel, hint, onHint, data, seed }: {
  holes: LiftHole[]; onChange: (list: LiftHole[]) => void; xLabel: string; yLabel: string; hint: string | null; onHint: (id: string | null) => void; data: string; seed: Omit<LiftHole, 'id'>;
}) {
  const set = (i: number, p: Partial<LiftHole>) => onChange(holes.map((h, k) => (k === i ? { ...h, ...p } : h)));
  const add = () => { const l = holes[holes.length - 1]; onChange([...holes, { ...(l ? { ...l, y: round1(l.y + 32) } : seed), id: `lh-${Date.now().toString(36)}${holes.length}` }]); };
  const cols = 'grid grid-cols-[18px_repeat(4,minmax(0,1fr))_24px] gap-1 items-center';
  const num = numCell;
  return (
    <div className="flex flex-col gap-1" data-lift-holes={data}>
      {holes.length > 0 && <div className={`${cols} px-0.5 text-[9.5px] font-semibold tracking-[0.06em] uppercase text-stone-500`}><span /><span className="truncate text-right pr-1">{xLabel}</span><span className="truncate text-right pr-1">{yLabel}</span><span className="text-right pr-1">Ø</span><span className="text-right pr-1">Depth</span><span /></div>}
      {holes.map((h, i) => (
        <div key={h.id} className={cols} data-lift-hole={i + 1} onMouseEnter={() => onHint(h.id)} onMouseLeave={() => onHint(null)} onFocus={() => onHint(h.id)}>
          <LetterBadge letter={String(i + 1)} on={hint === h.id} />
          {num(h.x, v => set(i, { x: v }), -200, `Hole ${i + 1}: ${xLabel.toLowerCase()} (mm)`)}
          {num(h.y, v => set(i, { y: v }), -2000, `Hole ${i + 1}: ${yLabel.toLowerCase()} (mm)`)}
          {num(h.d, v => set(i, { d: v }), 0.5, 'Diameter (mm)')}
          {num(h.depth, v => set(i, { depth: v }), 0.5, 'Depth (mm)')}
          <button type="button" title="Remove this hole" onClick={e => { stop(e); onChange(holes.filter((_, k) => k !== i)); }} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
        </div>
      ))}
      {holes.length < LIFT_HOLE_MAX && <button type="button" data-lift-add onClick={e => { stop(e); add(); }} title="Add a hole"
        className="self-start h-[26px] pl-1.5 pr-2.5 rounded-[7px] flex items-center gap-1 text-[11.5px] font-semibold text-stone-700 bg-white ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0]"><Plus size={13} strokeWidth={2.2} />Add a hole</button>}
    </div>
  );
}
/** Mekanizmanın KENDİ menteşesi (katlanır): iki delik resmi + değerler — menteşe düzenleyicisindekiyle aynı harfler. */
function OwnHingeBlock({ kind, value, onChange }: { kind: 'full' | 'fold'; value: HingeHoles; onChange: (v: HingeHoles) => void }) {
  const [hint, setHint] = useState<string | null>(null), h = useMemo(() => normalizeHinge({ id: 'own', kind, ...value }), [kind, value]);
  const set = (p: Partial<HingeHoles>) => onChange({ ...value, ...p }), cell = { hint, onHint: setHint };
  return (
    <div className="flex flex-col gap-1.5" data-lift-own-hinge={kind}>
      <div className="grid grid-cols-2 gap-1.5">
        <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1"><DoorHoleDiagram h={h} hint={hint} /></div>
        <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1"><BodyHoleDiagram h={h} hint={hint} /></div>
      </div>
      <div className="grid grid-cols-2 gap-1">
        <Cell letter="A" label="From edge" k="A" {...cell} title="Centre of the cup hole from the hinge edge of the door"><Mm value={value.cupEdge} min={5} w={36} onCommit={v => set({ cupEdge: v })} /></Cell>
        <Cell letter="B" label="To screws" k="B" {...cell} title="From the cup centre to the line of the two screw holes"><Mm value={value.screwOff} min={-60} w={36} onCommit={v => set({ screwOff: v })} /></Cell>
        <Cell letter="C" label="Screws" k="C" {...cell} title="Distance between the two screw holes"><Mm value={value.screwGap} w={36} onCommit={v => set({ screwGap: v })} /></Cell>
        <Cell label="Cup Ø" title="Diameter of the cup hole"><QbNum value={value.cupD} min={5} w={34} onCommit={v => set({ cupD: v })} /></Cell>
        <Cell label="Cup depth" title="Depth of the cup hole"><QbNum value={value.cupDepth} min={0.5} w={34} onCommit={v => set({ cupDepth: v })} /></Cell>
        <Cell label="Screw Ø" title="Diameter of the screw holes (0 = none)"><QbNum value={value.screwD} w={30} onCommit={v => set({ screwD: v })} /></Cell>
      </div>
      <PlateCards value={value.plate} onPick={p => set({ plate: p })} />
      <div className="grid grid-cols-2 gap-1">
        <Cell letter="D" label={kind === 'fold' ? 'From the door end' : 'From the front'} k="D" {...cell} title="First mounting-plate hole, measured into the panel it sits on"><Mm value={value.bodyFront} onCommit={v => set({ bodyFront: v })} /></Cell>
        <Cell letter="E" label="Between holes" k="E" {...cell} title="Distance between the two mounting-plate holes"><Mm value={value.bodyGap} onCommit={v => set({ bodyGap: v })} /></Cell>
        <Cell label="Hole Ø" title="Diameter of the mounting-plate holes"><Mm value={value.bodyD} min={0.5} w={40} onCommit={v => set({ bodyD: v })} /></Cell>
        <Cell label="Depth" title="Depth of the mounting-plate holes"><Mm value={value.bodyDepth} min={0.5} w={40} onCommit={v => set({ bodyDepth: v })} /></Cell>
      </div>
    </div>
  );
}
const DOOR_SEED: Omit<LiftHole, 'id'> = { x: 20, y: 60, d: 3, depth: 10 }, BODY_SEED: Omit<LiftHole, 'id'> = { x: 37, y: 60, d: 5, depth: 12 };
/** ADIMIN AYARLARI (Accessories.LiftEditor'ın kılavuz sütununda, 3B sahnenin yanında): her adım tek iş. Sahne o adımın yerine bakar; değerler
 *  hem burada hem sahnedeki ölçü rozetlerinde yazılır. */
export type LiftStep = 'type' | 'body' | 'door' | 'door2' | 'hinge' | 'count';
export function LiftStepBody({ step, draft, setDraft, hint, onHint }: { step: LiftStep; draft: Lift; setDraft: (l: Lift) => void; hint: string | null; onHint: (id: string | null) => void }) {
  // SADE: her adımda resimli seçim + delik listesi; açıklama yazısı yok (ipuçları düğmelerin üstüne gelince). Az kullanılanlar "More"da.
  const [which, setWhich] = useState<'top' | 'mid'>('top'), [more, setMore] = useState(false);
  const set = (p: Partial<Lift>) => setDraft({ ...draft, ...p }), fold = draft.kind === 'fold';
  const text = textCell;
  if (step === 'type') return (
    <div className="flex flex-col gap-1.5">
      <LiftKindCards value={draft.kind} onPick={k => setDraft(liftWithKind(draft, k))} />
      <DefaultMoreRow tag="lift" on={!!draft.isDefault} onToggle={() => set({ isDefault: !draft.isDefault })} title={`Comes by itself with every new ${fold ? 'bi-fold' : 'lift-up'} door`} trust={<LiftTrustMark lift={draft} size={22} />} more={more} onMore={() => setMore(v => !v)} />
      {more && <>
        <div className="grid grid-cols-2 gap-1">{text('Brand', draft.brand, v => set({ brand: v }))}{text('Code', draft.code, v => set({ code: v }))}</div>
        <div className="grid grid-cols-3 gap-1" title="The maker's limits — the door card warns outside them (0 = no limit)">
          <Cell label="Min height"><QbNum value={draft.minH} max={5000} w={40} onCommit={v => set({ minH: Math.round(v) })} /></Cell>
          <Cell label="Max height"><QbNum value={draft.maxH} max={5000} w={40} onCommit={v => set({ maxH: Math.round(v) })} /></Cell>
          <Cell label="Max width"><QbNum value={draft.maxW} max={6000} w={40} onCommit={v => set({ maxW: Math.round(v) })} /></Cell>
        </div>
        {draft.note && <div className="flex items-start gap-1.5 rounded-[8px] bg-[#f6f3ee] ring-1 ring-[#ece6dc] px-2 py-1.5 text-[10.5px] leading-[1.35] text-stone-600" data-lift-note>
          <BookOpen size={12} strokeWidth={2} className="shrink-0 mt-[1px] text-stone-400" /><span>{draft.note}</span></div>}
      </>}
    </div>
  );
  if (step === 'body') return (
    <div className="flex flex-col gap-1.5">
      <HoleRows data="body" holes={draft.body} onChange={l => set({ body: l })} xLabel="Front" yLabel="Top" hint={hint} onHint={onHint} seed={BODY_SEED} />
      {liftSided(draft.kind) && <div className="grid grid-cols-2 gap-1" data-lift-seat-add>
        {([['halfAdd', 'Half', false, 'Half overlay door: the mechanism sits this much lower (the crank of the hinge arm — Blum 9.5)'], ['insetAdd', 'Inset', true, 'Inset door: the mechanism sits this much lower (Blum 18)']] as Array<['halfAdd' | 'insetAdd', string, boolean, string]>).map(([k, label, inset, title]) => (
          <div key={k} className="yago-cell h-[34px] pl-1 pr-1 flex items-center gap-1" title={title} data-lift-add-cell={k}>
            <svg viewBox="0 0 56 40" height={26} aria-hidden>{picSeat(inset)}</svg>
            <span className="flex-1 min-w-0 truncate text-[11.5px] font-semibold text-stone-700">{label} +</span>
            <Mm value={draft[k]} min={0} max={60} w={36} onCommit={v => set({ [k]: Math.round(v * 10) / 10 } as Partial<Lift>)} />
          </div>
        ))}
      </div>}
    </div>
  );
  if (step === 'door') return (
    <div className="flex flex-col gap-1.5">
      <PicPick value={draft.xRef} data="lift-ref" onPick={v => set({ xRef: v, yRef: v })} options={[
        { v: 'cabinet', label: 'From cabinet', title: 'Measured from the inside corner of the cabinet (side panel and top panel) — stays in line with the mechanism whatever the overlay', art: picRef(true) },
        { v: 'door', label: 'From door', title: 'Measured from the edges of the door itself', art: picRef(false) }]} />
      <HoleRows data="door" holes={draft.door} onChange={l => set({ door: l })} xLabel="Side" yLabel="Top" hint={hint} onHint={onHint} seed={DOOR_SEED} />
    </div>
  );
  if (step === 'door2') return (
    <div className="flex flex-col gap-1.5">
      <PicPick value={draft.door2From} data="lift-door2-from" onPick={v => set({ door2From: v })} options={[
        { v: 'top', label: 'From top', title: 'Measured down from the top edge of the lower door (the fold line)', art: picFrom(true) },
        { v: 'bottom', label: 'From bottom', title: 'Measured up from the bottom edge of the lower door', art: picFrom(false) }]} />
      <HoleRows data="door2" holes={draft.door2} onChange={l => set({ door2: l })} xLabel="Side" yLabel={draft.door2From === 'bottom' ? 'Bottom' : 'Top'} hint={hint} onHint={onHint} seed={{ ...DOOR_SEED, x: 30, y: 45 }} />
    </div>
  );
  if (step === 'hinge') return (
    <div className="flex flex-col gap-1.5" data-lift-hinge={draft.hinge}>
      <PicPick value={draft.hinge} data="lift-hinge" onPick={v => set({ hinge: v })} options={[
        { v: 'none', label: 'None', title: 'This model needs no hinges: neither door gets hinge holes', art: picHinge('none') },
        { v: 'set', label: 'Hinge set', title: 'Hinges come from the hinge set, by how the door sits', art: picHinge('set') },
        { v: 'own', label: 'Own', title: 'This model has its own hinges: enter their holes — top hinge and centre hinge', art: picHinge('own') }]} />
      {draft.hinge === 'own' && <>
        <Seg value={which} data="lift-hinge-which" onPick={setWhich} options={[['top', 'Top hinge', 'Upper door ↔ top panel'], ['mid', 'Centre hinge', 'Lower door ↔ upper door']]} />
        {which === 'top' ? <OwnHingeBlock kind="full" value={draft.topHinge} onChange={v => set({ topHinge: v })} /> : <OwnHingeBlock kind="fold" value={draft.midHinge} onChange={v => set({ midHinge: v })} />}
      </>}
    </div>
  );
  // YAN + KURAL (yalnız piston / makas): tek mekanizma hangi yanda + ikincisi hangi kapak genişliğinden itibaren.
  return (
    <div className="flex flex-col gap-1.5" data-lift-count>
      <PicPick value={draft.single} data="lift-side" onPick={v => set({ single: v })} options={[
        { v: 'left', label: 'Left', title: 'On narrow doors a single mechanism sits on the left (seen from the front)', art: picCount(true, false) },
        { v: 'right', label: 'Right', title: 'On narrow doors a single mechanism sits on the right (seen from the front)', art: picCount(false, true) }]} />
      <div className="yago-cell h-[34px] pl-1.5 pr-1 flex items-center gap-1.5" title="Doors at least this wide get a second mechanism on the other side" data-lift-two-from>
        <svg viewBox="0 0 56 40" height={26} aria-hidden>{picCount(true, true)}</svg>
        <span className="flex-1 text-[11.5px] font-semibold text-stone-700">Both from</span>
        <Mm value={draft.twoFrom} min={1} max={5000} w={50} onCommit={v => set({ twoFrom: Math.max(1, Math.round(v)) })} />
      </div>
    </div>
  );
}
/** Düzenleyici dışarıdan verilir (Accessories.LiftEditor — 3B sahneli; sahne altyapısı orada, döngüsel içe aktarma olmasın). */
export type LiftEditorProps = { draft: Lift; setDraft: (l: Lift) => void; onSave: () => void; onCancel: () => void };
export function LiftsPanel({ Editor }: { Editor: React.ComponentType<LiftEditorProps> }) {
  const { lifts, doorGroups } = useStoreFields('lifts', 'doorGroups');
  const [draft, setDraft] = useState<Lift | null>(null), [picking, setPicking] = useState(false), [brand, setBrand] = useState<string>('all');
  const save = async () => { if (!draft) return; await saveLift({ ...draft, name: draft.name.trim() || LIFT_KIND_LABEL[draft.kind] }); setDraft(null); setPicking(false); };
  const brands = useMemo(() => { const has = new Set(lifts.map(l => l.brand ?? '')); return [...LIFT_BRANDS.filter(b => has.has(b)), ...[...has].filter(b => b && !LIFT_BRANDS.includes(b)).sort()]; }, [lifts]);
  if (draft) return <Editor draft={draft} setDraft={setDraft} onSave={() => void save()} onCancel={() => { setDraft(null); setPicking(false); }} />;
  const ownN = lifts.filter(l => !l.brand).length, shown = brand === 'all' ? lifts : brand === 'own' ? lifts.filter(l => !l.brand) : lifts.filter(l => l.brand === brand);
  const showKinds = picking || !lifts.length;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-lifts>
      {picking && <NavLevel tab="accessories" depth={1} label="New lift system — choose its type" onBack={() => setPicking(false)} />}
      <QbSection title="Lift systems" sub={lifts.length ? String(lifts.length) : undefined}
        trailing={lifts.length ? <CardAction compact icon={picking ? ArrowLeft : Plus} label={picking ? 'Back' : 'New'} title={picking ? 'Back to the list' : 'New lift system'} onClick={() => setPicking(x => !x)} /> : null}>
        {showKinds ? <LiftKindCards value={null} onPick={k => setDraft(newLift(k))} /> : (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1 pb-0.5" data-lift-brands>
              {([['all', `All ${lifts.length}`], ...(ownN ? [['own', `Own ${ownN}`]] : []), ...brands.map(b => [b, b])] as Array<[string, string]>).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={brand === k} data-lift-brand-chip={k} onClick={e => { stop(e); setBrand(k); }}
                  className={`h-[24px] px-2 rounded-full text-[11px] font-semibold transition-colors ${brand === k ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50]' : 'bg-white text-stone-600 ring-1 ring-[#e0d9cf] hover:ring-[#c4bcb0]'}`}>{label}</button>
              ))}
            </div>
            {LIFT_KINDS.map(kind => {
              const rows = shown.filter(l => l.kind === kind); if (!rows.length) return null;
              return (
                <React.Fragment key={kind}>
                  <div className="pt-1 px-0.5 flex items-baseline gap-1.5"><span className="text-[10px] font-semibold tracking-[0.08em] uppercase text-stone-500">{LIFT_KIND_LABEL[kind]}</span>
                    <span className="text-[10px] text-stone-400">{kind === 'fold' ? 'bi-fold doors' : kind === 'lift' ? 'lift-up doors · no hinges' : 'lift-up doors · with hinges'}</span></div>
                  {rows.map(l => {
                    const used = liftUseCount(l.id, doorGroups), edit = () => setDraft(clone(l)), def = defaultLiftFor(liftDoorType(l.kind), { lifts })?.id === l.id;
                    return (
                      <LibRow key={l.id} id={l.id} data={{ 'data-lift-row': l.id }} art={<LiftArt kind={l.kind} />} name={l.name} mark={<LiftTrustMark lift={l} />}
                        sub={<>{l.code ? `${l.code} · ` : ''}{liftSummary(l)}{used > 0 ? ` · on ${used} door${used === 1 ? '' : 's'}` : ''}</>}
                        inUse={def} onUse={() => void setDefaultLift(l.id)} useTitle={`Make it the default for ${kind === 'fold' ? 'bi-fold' : 'lift-up'} doors`}
                        onEdit={edit} editTitle="Edit this lift system" onCopy={() => void duplicateLift(l.id)} onDelete={() => void deleteLift(l.id)} />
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

/* ───────── KAPAK KARTI: kalkar şeridi + sağdan açılan panel ───────── */
const liftTag = (fit: Pick<LiftFit, 'label'> | null, d: Pick<LiftDoor, 'num'>) => (fit?.label ? `${fit.label}.${d.num}` : `Door ${d.num}`);
/** ÖNDEN BAKIŞ: kapak(lar) + iki yanda yan panel; mekanizmanın durduğu yan turuncu, boş yan kesikli (tık = tek mekanizmayı o yana al). Kapaktaki
 *  delikler nokta olarak görünür. */
function LiftBoard({ d, onSide }: { d: LiftDoor; onSide: (s: 'left' | 'right') => void }) {
  const W = 300, pad = 34, k = Math.min((W - pad * 2) / Math.max(1, d.width), 210 / Math.max(1, d.height)), dw = d.width * k, dh = d.height * k, H = dh + 30, x0 = (W - dw) / 2, y0 = 14;
  const lo = Math.min(...d.boxes.map(b => b.min[d.ea])), hi = Math.max(...d.boxes.map(b => b.max[d.ea])), top = Math.max(...d.boxes.map(b => b.max[d.wa]));
  const SX = (c: number) => x0 + (d.leftSign < 0 ? c - lo : hi - c) * k, SY = (c: number) => y0 + (top - c) * k;
  const active = new Set(d.spots.filter(s => s.ok).map(s => s.end)), single = d.count === 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ fontFamily: UI_FONT, maxWidth: 360 }} data-lift-board={d.key}>
      {d.boxes.map((b, i) => {
        const xa = SX(b.min[d.ea]), xb = SX(b.max[d.ea]);
        return <rect key={i} x={Math.min(xa, xb)} y={SY(b.max[d.wa])} width={Math.abs(xb - xa)} height={(b.max[d.wa] - b.min[d.wa]) * k} fill={HC.door} stroke={HC.line} strokeWidth={1.1} />;
      })}
      {d.type === 'fold' && d.boxes.length > 1 && <text x={W / 2} y={SY(d.boxes[0].min[d.wa]) - 5} textAnchor="middle" fontSize={9} fontWeight={600} fill={HC.mute} letterSpacing="0.08em">UPPER</text>}
      {d.type === 'fold' && d.boxes.length > 1 && <text x={W / 2} y={SY(d.boxes[1].min[d.wa]) - 5} textAnchor="middle" fontSize={9} fontWeight={600} fill={HC.mute} letterSpacing="0.08em">LOWER</text>}
      {(['left', 'right'] as const).map(end => {
        const on = active.has(end), x = end === 'left' ? x0 - 20 : x0 + dw + 4, can = single && !on && !d.off;
        return (
          <g key={end} data-lift-end={end} data-on={on ? '' : undefined} onClick={e => { stop(e); if (can) onSide(end); }} style={{ cursor: can ? 'pointer' : 'default' }}>
            <rect x={x} y={y0} width={16} height={dh} fill={HC.host} stroke={HC.line} strokeWidth={1} />
            <rect x={x - 3} y={y0 + 6} width={22} height={Math.min(46, dh * 0.4)} rx={4} fill={on ? HC.soft : '#fff'} fillOpacity={on ? 1 : 0.9} stroke={on ? '#c2410c' : HC.mute} strokeWidth={1.2} strokeDasharray={on ? undefined : '3 2.5'} />
            <text x={x + 8} y={y0 + dh + 12} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={on ? '#c2410c' : HC.mute}>{end === 'left' ? 'L' : 'R'}</text>
          </g>
        );
      })}
      {d.spots.flatMap(s => s.door.map(h => <circle key={h.id} cx={SX(h.center[d.ea])} cy={SY(h.center[d.wa])} r={Math.max(2.2, (h.d / 2) * k)} fill={h.ok ? HC.hole : '#dc2626'} />))}
    </svg>
  );
}
function LiftPanel({ fit, open }: { fit: LiftFit; open: boolean }) {
  const { doorGroups, lifts } = useStoreFields('doorGroups', 'lifts');
  useStoreFields('shapes');
  const box = useSidebarBox(), [inn, setInn] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => setInn(true)); return () => cancelAnimationFrame(r); }, []);
  const st = useAppStore.getState(), g = doorGroups.find(x => x.id === fit.groupId), doors = g ? groupLifts(g, st) : [], cur = doors.find(d => d.key === fit.pick) ?? doors[0] ?? null;
  const L0 = box ?? { left: 0, top: 0, height: 600, headH: 40, vw: 1200 }, coverAll = !!box && L0.vw - L0.left < 300, phone = useChrome().phone;
  const L = coverAll && phone ? { ...L0, top: 0, height: L0.top + L0.height } : L0, PW = 470;
  const W = coverAll ? L.vw : Math.max(220, PW > L.vw - L.left - 120 ? L.vw - L.left : PW), out = !(open && inn && !!box && L.left > 40);
  const totals = liftTotals(doors), pool = cur ? lifts.filter(l => liftDoorType(l.kind) === cur.type) : [], def = cur ? defaultLiftFor(cur.type, { lifts }) : null, lift = cur?.lift ?? null;
  const kindTxt = (l: Lift) => (l.kind === 'fold' ? '' : ` · ${LIFT_KIND_LABEL[l.kind].toLowerCase()}`);
  return (
    <div className="fixed z-[41] overflow-hidden pointer-events-none" style={{ left: coverAll ? 0 : L.left, top: L.top, width: W, height: L.height }} data-lift-panel={open ? 'open' : 'closing'}>
      <div className="bone-skin absolute inset-0 flex flex-col" onClick={stop}
        style={{ fontFamily: UI_FONT, background: '#f8f6f2', boxShadow: '14px 0 32px -20px rgba(40,30,20,0.4)', borderRight: '1px solid #e4dfd7',
          pointerEvents: out ? 'none' : 'auto', transform: out ? 'translateX(-102%)' : 'translateX(0)', transition: `transform ${PANEL_MS}ms cubic-bezier(.2,.8,.2,1)` }}>
        <div className="shrink-0 flex items-center gap-2 pl-3 pr-1.5 border-b border-[#e4dfd7] bg-[#fcfbf9]" style={{ height: L.headH }}>
          <span className="shrink-0 text-[13px] font-semibold text-stone-900">Lift systems</span>
          {totals.n > 0 && <span className="min-w-0 truncate text-[11px] text-stone-500 tabular-nums" data-lift-total>{totals.n} mechanism{totals.n === 1 ? '' : 's'} on {totals.doors} door{totals.doors === 1 ? '' : 's'}</span>}
          <div className="flex-1 min-w-0" />
          <button type="button" data-lift-close title="Close (Esc)" onClick={e => { stop(e); st.setLiftFit(null); }}
            className="shrink-0 w-[32px] h-[32px] rounded-[8px] flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-[#efebe4]"><X size={16} strokeWidth={2.2} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar p-2.5 flex flex-col gap-2.5">
          {!cur ? <div className="rounded-[10px] ring-1 ring-[#e3ddd4] bg-[#faf8f5] p-4 text-center text-[12px] text-stone-500">No lift-up or bi-fold door on this card</div> : (
            <div className="rounded-[10px] bg-white ring-1 ring-[#e3ddd4] p-2 flex flex-col gap-2" data-lift-door-block>
              {doors.length > 1 && (
                <div className="flex items-center gap-1 overflow-x-auto custom-scrollbar py-[2px] px-[1px]">
                  {doors.map(d => {
                    const on = d.key === cur.key, bad = !d.off && (!!d.error || d.notes.length > 0);
                    return (
                      <button key={d.key} type="button" data-lift-tab={d.key} aria-pressed={on} onClick={e => { stop(e); st.setLiftFit({ ...fit, pick: d.key }); }}
                        className={`shrink-0 h-[26px] px-2 rounded-full flex items-center gap-1 text-[11.5px] font-semibold tabular-nums transition-colors ${on ? 'bg-[#ea580c] text-white' : 'bg-white text-stone-600 ring-1 ring-[#ddd6cc] hover:text-stone-900 hover:ring-[#c4bcb0]'}`}>
                        {liftTag(fit, d)}{d.custom && <span className={`w-[5px] h-[5px] rounded-full ${on ? 'bg-white' : 'bg-[#ea580c]'}`} />}{bad && <span className={on ? 'text-white' : 'text-red-600'}>!</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex items-center gap-2">
                <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 62, height: 46 }}><LiftArt kind={lift?.kind ?? (cur.type === 'fold' ? 'fold' : 'stay')} /></div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-semibold text-stone-900">{liftTag(fit, cur)} · {DOOR_TYPE_LABEL[cur.type]}</div>
                  <div className="truncate text-[10.5px] text-stone-500 tabular-nums">{fmt1(cur.width)} × {fmt1(cur.height)} mm · cabinet {fmt1(cur.cabinetH)} high{cur.kAdd > 0 ? ` · ${cur.seat === 'inset' ? 'inset' : 'half overlay'} +${fmt1(cur.kAdd)}` : ''}</div>
                </div>
                <span className="shrink-0 text-[10.5px] text-stone-500">lift</span>
                <QbSwitch on={!cur.off} onToggle={() => setDoorLiftOff(cur, !cur.off)} title={cur.off ? 'Put a lift system on this door' : 'No lift system on this door'} />
              </div>
              {!cur.off && <>
                <div>
                  <div className={`${PANEL_LABEL} pb-0.5 flex items-center gap-1.5`}>System{lift && <LiftTrustMark lift={lift} size={16} />}</div>
                  <Choice value={cur.spec?.liftId && pool.some(l => l.id === cur.spec!.liftId) ? cur.spec.liftId : ''} data="lift" onChange={v => setDoorLiftModel(cur, v || null)}
                    options={[['', def ? `★ Default — ${def.name}${kindTxt(def)}` : 'Default — none yet'], ...pool.filter(l => l.id !== def?.id).map(l => [l.id, `${l.name}${kindTxt(l)}`] as [string, string])]}
                    title="The lift system on this door. The starred one comes by itself; systems are made under Accessories › Lift systems." />
                </div>
                {lift && <>
                  <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1.5 flex justify-center"><LiftBoard d={cur} onSide={s => setDoorLiftSide(cur, s)} /></div>
                  {liftSided(lift.kind) && (
                  <div className="flex flex-wrap items-center gap-1.5" data-lift-howmany>
                      <span className={`${PANEL_LABEL} flex-1`}>How many</span>
                      <Seg value={cur.spec?.count == null ? 'auto' : String(cur.spec.count) as 'auto' | '1' | '2'} data="door-lift-count" onPick={v => setDoorLiftCount(cur, v === 'auto' ? null : Number(v) as 1 | 2)}
                        options={[['auto', `Auto · ${cur.autoCount}`, `From the system: one (${lift.single}) up to ${lift.twoFrom} mm wide, then two`], ['1', 'One'], ['2', 'Two']]} />
                      {cur.count === 1 && <Seg value={cur.side} data="door-lift-side" onPick={v => setDoorLiftSide(cur, v)} options={[['left', 'Left', 'Seen from the front'], ['right', 'Right', 'Seen from the front']]} />}
                    </div>
                  )}
                  <div className="flex flex-col gap-0.5" data-lift-hinges={cur.hingeMode}>
                    <span className={PANEL_LABEL}>Hinges</span>
                    {lift.kind === 'fold' ? (
                      <Choice value={(cur.spec?.hinge ?? '') as '' | LiftHingeMode} data="lift-hinge" onChange={v => setDoorLiftHinge(cur, (v || null) as LiftHingeMode | null)}
                        options={[['', `From the system — ${LIFT_HINGE_LABEL[lift.hinge].toLowerCase()}`], ['none', 'No hinges on this door'], ['set', 'From the hinge set'], ['own', "The system's own holes"]]}
                        title="Some bi-fold lifts need no hinges; others use the hinge set or bring their own hinges" />
                    ) : <div className="text-[11.5px] text-stone-600">{lift.kind === 'lift' ? 'none — the mechanism carries the door' : 'from the hinge set'}</div>}
                  </div>
                </>}
                {cur.custom && (
                  <button type="button" data-lift-reset onClick={e => { stop(e); resetDoorLift(cur); }} title="Drop what was changed by hand on this door — system, count, side and hinges come from the default again"
                    className="self-start h-[26px] px-2 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-semibold text-[#9a3412] bg-[#fff4ec] ring-1 ring-orange-200 hover:ring-orange-300"><RotateCcw size={12} strokeWidth={2.2} />Back to the default</button>
                )}
              </>}
              {!cur.off && (cur.error || cur.notes.length > 0) && (
                <div className="flex flex-col gap-0.5" data-lift-notes>
                  {cur.error && <div className="text-[11px] leading-[15px] text-red-700" data-lift-error>{cur.error}</div>}
                  {!cur.error && cur.notes.map(n => <div key={n} className="text-[11px] leading-[15px] text-[#92400e]" data-lift-note-line>{n}</div>)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
/** Kapak kartının KALKAR şeridi (kalkar / katlanır kapak varsa): mekanizma · adet · uyarı + "Details" — kartın sağından kalkar panelini açar. */
function LiftDoorBar({ group, label }: { group: DoorGroup; label?: string }) {
  const { liftFit } = useStoreFields('liftFit');
  useStoreFields('shapes', 'lifts', 'doorGroups');
  const fit = liftFit?.groupId === group.id ? liftFit : null;
  useEscapeOwner('lift-fit', !!fit);
  useEffect(() => () => { const st = useAppStore.getState(); if (st.liftFit?.groupId === group.id) st.setLiftFit(null); }, [group.id]);
  const [held, setHeld] = useState<LiftFit | null>(fit);
  useEffect(() => { if (fit) { setHeld(fit); return; } const t = window.setTimeout(() => setHeld(null), PANEL_MS); return () => window.clearTimeout(t); }, [fit]);
  const shown = fit ?? held, doors = groupLifts(group), totals = liftTotals(doors);
  if (!doors.length) return null;
  const names = [...new Set(doors.filter(d => !d.off && d.lift).map(d => d.lift!.name))], custom = doors.filter(d => d.custom).length;
  return (
    <>
      <div className={`mb-1.5 h-[34px] rounded-[9px] pl-2 pr-1 flex items-center gap-2 transition-shadow ${fit ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4]'}`} data-lift-bar={group.id}>
        <Icon name="lift" size={16} className="shrink-0 text-stone-600" />
        <span className="yago-section shrink-0">Lift</span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-stone-700 tabular-nums" data-lift-bar-text title={names.join(' · ')}>
          {!names.length ? <span className="text-stone-400">{doors.every(d => d.off) ? 'none on these doors' : 'no lift system yet'}</span>
            : <>{names[0]}{names.length > 1 ? ` + ${names.length - 1}` : ''} · {totals.n} mechanism{totals.n === 1 ? '' : 's'}{custom > 0 && <span className="text-[#c2410c]"> · {custom} by hand</span>}</>}
        </span>
        {totals.bad > 0 && <span className="shrink-0 h-[20px] px-1.5 rounded-full bg-red-50 text-red-700 text-[10.5px] font-semibold flex items-center" title="Open Details to see what does not fit" data-lift-bar-bad>! {totals.bad}</span>}
        <button type="button" data-lift-open aria-pressed={!!fit} onClick={e => { stop(e); if (fit) useAppStore.getState().setLiftFit(null); else openLiftPanel(group, label); }}
          title={fit ? 'Close the lift panel' : 'Open the lift panel beside this card: system, how many, which side, hinges'}
          className={`shrink-0 h-[26px] pl-2.5 pr-1.5 rounded-[7px] flex items-center gap-0.5 text-[11.5px] font-semibold transition-colors ${fit ? 'bg-[#ea580c] text-white' : 'bg-[#6b6258] text-white hover:bg-[#5c544b]'}`}>
          {fit ? 'Close' : 'Details'}<ChevronRight size={13} strokeWidth={2.4} className={fit ? 'rotate-180' : ''} />
        </button>
      </div>
      {shown && createPortal(<LiftPanel fit={shown} open={!!fit} />, document.body)}
    </>
  );
}

// ═════════════════════════════════════════ 5. ASKI APARATLARI ═════════════════════════════════════════
/* Çekirdek: HangerService. İKİ YER:
   a) Accessories › Hangers — APARATIN KENDİSİ: tip (iç · dış / gizli) + YAN PANEL delikleri (arkalıktan ya da arka kenardan · üstten · Ø · derinlik) +
      ARKALIK (yok · kertik: en × yükseklik · delikler: yandan · üstten · Ø · oval boyu). Yıldızlı aparat dolap asılınca kendiliğinden gelir.
      Düzenleyici 3B sahnelidir (Accessories.HangerEditor); adımların ayarları burada (`HangerStepBody`).
   b) Arkalık kartı — "Hang" şeridi + kartın SAĞINDAN açılan panel: aparat, hangi köşeler (üst sol / sağ varsayılan; alt köşeler isteğe bağlı),
      üsttekiler ne kadar aşağı, alttakiler ne kadar yukarı — önden bakış resminde köşeye tıklanır. */
/** TİP RESMİ: dolabın arka köşesine ÜSTTEN bakış — duvar üstte (taralı), yan panel solda, arkalık yatay ince şerit; aparat turuncu. */
function HangerArt({ kind, className = 'w-full h-full' }: { kind: HangerKind; className?: string }) {
  const sw = 1.1, wood = { fill: HC.host, stroke: HC.line, strokeWidth: sw, strokeLinejoin: 'round' as const }, inner = kind === 'inner';
  return (
    <svg viewBox="0 0 96 72" className={className} preserveAspectRatio="xMidYMid meet" aria-hidden>
      <rect x={6} y={5} width={84} height={8} fill="#e7e2da" /><path d="M6 13h84" stroke={HC.line} strokeWidth={sw} />
      {[10, 22, 34, 46, 58, 70, 82].map(x => <path key={x} d={`M${x} 13l6-8`} stroke={HC.mute} strokeWidth={0.8} />)}
      <rect x={24} y={30} width={66} height={36} fill="#fbf7ef" />
      <rect x={14} y={13} width={10} height={53} {...wood} />
      {inner ? <><rect x={42} y={26} width={48} height={4} {...wood} /><rect x={20} y={26} width={5} height={4} {...wood} /></> : <rect x={20} y={26} width={70} height={4} {...wood} />}
      {inner ? <>
        <rect x={25} y={30} width={15} height={30} rx={2} fill="#fff" stroke="#c2410c" strokeWidth={1.4} />
        <path d="M32.5 44V17.5h8v4" fill="none" stroke={HC.soft} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={32.5} cy={38} r={1.6} fill={HC.hole} /><circle cx={32.5} cy={52} r={1.6} fill={HC.hole} />
      </> : <>
        <rect x={24.5} y={15.5} width={24} height={9} rx={1.5} fill={HC.soft} stroke="#c2410c" strokeWidth={1} />
        <path d="M17 20h8" stroke={HC.dark} strokeWidth={3.4} strokeLinecap="round" />
        <path d="M36.5 26v4" stroke="#fbf7ef" strokeWidth={5} /><path d="M36.5 38v-9M33 33l3.5-4 3.5 4" fill="none" stroke={HC.ink} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" />
      </>}
    </svg>
  );
}
/* Küçük çizimler (56 × 40). Yan panel: iç yüze bakış — arka kenar SAĞDA (sahnedeki gibi), arkalık dik ince şerit. Arkalık: önden bakış, yan panel solda. */
const picHX = (ref: HangerXRef, kind: HangerKind) => {
  const bx = 41, hx = kind === 'inner' ? 22 : 47;
  return <>
    <rect x={6} y={6} width={46} height={30} {...PW} /><rect x={bx} y={6} width={3} height={30} fill={HC.host} stroke={HC.line} strokeWidth={0.8} />
    <circle cx={hx} cy={20} r={3} fill={HC.hole} />
    {ref === 'back' ? <path d={kind === 'inner' ? `M${bx} 20H${hx + 3}` : `M${bx + 3} 20h1.5`} {...PO} strokeWidth={kind === 'inner' ? 1.6 : 2.4} /> : <path d={`M52 28H${hx}M${hx} 28v-5`} {...PO} />}
    <path d={ref === 'back' ? `M${bx + 1.5} 3v4` : 'M52 3v4'} stroke={HC.soft} strokeWidth={2.4} strokeLinecap="round" />
  </>;
};
const picCut = (c: HangerCut) => <>
  <rect x={4} y={4} width={6} height={32} fill={HC.host} stroke={HC.line} strokeWidth={0.8} /><rect x={4} y={4} width={48} height={5} fill={HC.host} stroke={HC.line} strokeWidth={0.8} />
  <path d={c === 'notch' ? 'M22 9h30v27H10V20h12z' : 'M10 9h42v27H10z'} {...PW} />
  {c === 'notch' && <path d="M10 20h12V9" {...PO} />}
  {c === 'holes' && <><circle cx={19} cy={17} r={3.2} fill="#fff" stroke={HC.soft} strokeWidth={1.6} /><circle cx={19} cy={28} r={3.2} fill="#fff" stroke={HC.soft} strokeWidth={1.6} /></>}
</>;
const picSlide = (down: boolean) => <>
  <rect x={6} y={4} width={6} height={32} fill={HC.host} stroke={HC.line} strokeWidth={0.8} /><rect x={12} y={4} width={38} height={32} {...PW} />
  <rect x={12} y={down ? 15 : 13} width={9} height={12} rx={1.5} fill={HC.soft} stroke="#c2410c" strokeWidth={1} />
  <path d={down ? 'M32 6v14M28 16l4 4 4-4' : 'M32 34V20M28 24l4-4 4 4'} {...PO} />
</>;
export function HangerTrustMark({ hanger, size = 20 }: { hanger: Pick<Hanger, 'id' | 'updatedAt'>; size?: number }) {
  const t = hangerTrust(hanger); if (t == null) return null;
  const cls = t === 2 ? 'bg-[#e7f6ec] text-[#15803d] ring-[#b7e2c4]' : t === 1 ? 'bg-[#fff8e6] text-[#b45309] ring-[#f3d9a0]' : 'bg-[#f59e0b] text-white ring-[#d97706]';
  return <span data-hanger-trust={t} title={HANGER_TRUST_TITLE[t]} className={`shrink-0 rounded-full ring-1 flex items-center justify-center ${cls}`} style={{ width: size, height: size }}>
    {t === 2 ? <Check size={size * 0.62} strokeWidth={3} /> : <AlertTriangle size={size * 0.6} strokeWidth={2.4} />}</span>;
}
/** ARKALIK DELİKLERİ: her satır bir delik — yandan · üstten · Ø · boy (boy > Ø ise dik oval delik); "+" yeni delik ekler (sonuncunun 50 mm altına). */
function BackHoleRows({ holes, onChange, hint, onHint }: { holes: HangerBackHole[]; onChange: (list: HangerBackHole[]) => void; hint: string | null; onHint: (id: string | null) => void }) {
  const set = (i: number, p: Partial<HangerBackHole>) => onChange(holes.map((h, k) => (k === i ? { ...h, ...p } : h)));
  const add = () => { const l = holes[holes.length - 1]; onChange([...holes, { ...(l ? { ...l, y: round1(l.y + 50) } : { x: 19, y: 60, d: 15, len: 0 }), id: `hb-${Date.now().toString(36)}${holes.length}` }]); };
  const cols = 'grid grid-cols-[18px_repeat(4,minmax(0,1fr))_24px] gap-1 items-center';
  const num = numCell;
  return (
    <div className="flex flex-col gap-1" data-hanger-holes="back">
      {holes.length > 0 && <div className={`${cols} px-0.5 text-[9.5px] font-semibold tracking-[0.06em] uppercase text-stone-500`}><span /><span className="truncate text-right pr-1">Side</span><span className="truncate text-right pr-1">Top</span><span className="text-right pr-1">Ø</span><span className="text-right pr-1" title="0 = a round hole · longer than Ø = an upright oval hole of this length">Oval</span><span /></div>}
      {holes.map((h, i) => (
        <div key={h.id} className={cols} data-hanger-hole={i + 1} onMouseEnter={() => onHint(h.id)} onMouseLeave={() => onHint(null)} onFocus={() => onHint(h.id)}>
          <LetterBadge letter={String(i + 1)} on={hint === h.id} />
          {num(h.x, v => set(i, { x: v }), -100, `Hole ${i + 1}: from the inside of the cabinet side (mm)`)}
          {num(h.y, v => set(i, { y: v }), -500, `Hole ${i + 1}: below the top panel (mm)`)}
          {num(h.d, v => set(i, { d: v }), 0.5, 'Diameter — the width of an oval hole (mm)')}
          {num(h.len, v => set(i, { len: v > h.d ? v : 0 }), 0, 'Oval hole: its full height (mm) — 0 = round')}
          <button type="button" title="Remove this hole" onClick={e => { stop(e); onChange(holes.filter((_, k) => k !== i)); }} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
        </div>
      ))}
      {holes.length < HANGER_HOLE_MAX && <button type="button" data-hanger-add onClick={e => { stop(e); add(); }} title="Add a hole in the back panel"
        className="self-start h-[26px] pl-1.5 pr-2.5 rounded-[7px] flex items-center gap-1 text-[11.5px] font-semibold text-stone-700 bg-white ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0]"><Plus size={13} strokeWidth={2.2} />Add a hole</button>}
    </div>
  );
}
/** ADIMIN AYARLARI (Accessories.HangerEditor'ın kılavuz sütununda, 3B sahnenin yanında): her adım tek iş; değerler sahnedeki rozetlerde de yazılır. */
export type HangerStep = 'type' | 'side' | 'back';
export function HangerStepBody({ step, draft, setDraft, hint, onHint }: { step: HangerStep; draft: Hanger; setDraft: (h: Hanger) => void; hint: string | null; onHint: (id: string | null) => void }) {
  const [more, setMore] = useState(false);
  const set = (p: Partial<Hanger>) => setDraft({ ...draft, ...p }), inner = draft.kind === 'inner';
  const text = textCell;
  if (step === 'type') return (
    <div className="flex flex-col gap-1.5">
      <HangerKindCards value={draft.kind} onPick={k => setDraft(hangerWithKind(draft, k))} />
      <DefaultMoreRow tag="hanger" on={!!draft.isDefault} onToggle={() => set({ isDefault: !draft.isDefault })} title="Comes by itself when a cabinet is hung" trust={<HangerTrustMark hanger={draft} size={22} />} more={more} onMore={() => setMore(v => !v)} />
      {more && <>
        <div className="grid grid-cols-2 gap-1">{text('Brand', draft.brand, v => set({ brand: v }))}{text('Code', draft.code, v => set({ code: v }))}</div>
        <div className="grid grid-cols-2 gap-1">
          <Cell label="Hanger height" title="How tall the hanger is — a hanger in a bottom corner sits on the bottom panel with this height"><Mm value={draft.size[1]} min={10} max={600} w={40} onCommit={v => set({ size: [draft.size[0], round1(v), draft.size[2]] })} /></Cell>
          {!inner && <Cell label="Behind back, min" title="The least space the hanger needs behind the back panel — the back card warns when there is less (0 = no check)"><Mm value={draft.minGap} min={0} max={100} w={36} onCommit={v => set({ minGap: round1(v) })} /></Cell>}
        </div>
        {draft.note && <div className="flex items-start gap-1.5 rounded-[8px] bg-[#f6f3ee] ring-1 ring-[#ece6dc] px-2 py-1.5 text-[10.5px] leading-[1.35] text-stone-600" data-hanger-note>
          <BookOpen size={12} strokeWidth={2} className="shrink-0 mt-[1px] text-stone-400" /><span>{draft.note}</span></div>}
      </>}
    </div>
  );
  if (step === 'side') return (
    <div className="flex flex-col gap-1.5">
      <PicPick value={draft.xRef} data="hanger-ref" onPick={v => set({ xRef: v })} options={[
        { v: 'back', label: 'From back panel', title: inner ? 'Measured forward from the front face of the back panel — the hanger leans on the back panel wherever it sits' : 'Measured back from the rear face of the back panel — the hanger leans on the back panel wherever it sits', art: picHX('back', draft.kind) },
        { v: 'edge', label: 'From rear edge', title: 'Measured in from the rear edge of the cabinet side', art: picHX('edge', draft.kind) }]} />
      <HoleRows data="hanger-side" holes={draft.side} onChange={l => set({ side: l.slice(0, HANGER_HOLE_MAX) })} xLabel={draft.xRef === 'back' ? 'Back' : 'Edge'} yLabel="Top" hint={hint} onHint={onHint} seed={inner ? { x: 20, y: 30, d: 3, depth: 10 } : { x: 5, y: 60, d: 10, depth: 12.5 }} />
    </div>
  );
  return (
    <div className="flex flex-col gap-1.5" data-hanger-cut={draft.cut}>
      <PicPick value={draft.cut} data="hanger-cut" onPick={v => set({ cut: v })} options={[
        { v: 'none', label: 'Nothing', title: 'The back panel is left as it is', art: picCut('none') },
        { v: 'notch', label: 'Notch', title: 'The corner of the back panel is cut away so the hook can pass', art: picCut('notch') },
        { v: 'holes', label: 'Holes', title: 'Holes in the back panel — to reach the adjusting screws of a concealed hanger, or for its cover cap', art: picCut('holes') }]} />
      {draft.cut === 'notch' && <div className="grid grid-cols-2 gap-1" data-hanger-notch>
        <Cell letter="W" label="Width" k="notchW" hint={hint} onHint={onHint} title="How wide the notch is, from the inside of the cabinet side"><Mm value={draft.notchW} min={1} max={600} w={40} onCommit={v => set({ notchW: round1(v) })} /></Cell>
        <Cell letter="H" label="Height" k="notchH" hint={hint} onHint={onHint} title="How high the notch is, from under the top panel"><Mm value={draft.notchH} min={1} max={1500} w={40} onCommit={v => set({ notchH: round1(v) })} /></Cell>
      </div>}
      {draft.cut === 'holes' && <BackHoleRows holes={draft.backHoles} onChange={l => set({ backHoles: l })} hint={hint} onHint={onHint} />}
    </div>
  );
}
/** Düzenleyici dışarıdan verilir (Accessories.HangerEditor — 3B sahneli; sahne altyapısı orada, döngüsel içe aktarma olmasın). */
export type HangerEditorProps = { draft: Hanger; setDraft: (h: Hanger) => void; onSave: () => void; onCancel: () => void };
export function HangersPanel({ Editor }: { Editor: React.ComponentType<HangerEditorProps> }) {
  const { hangers, backGroups } = useStoreFields('hangers', 'backGroups');
  const [draft, setDraft] = useState<Hanger | null>(null), [picking, setPicking] = useState(false), [brand, setBrand] = useState<string>('all');
  const save = async () => { if (!draft) return; await saveHanger({ ...draft, name: draft.name.trim() || HANGER_KIND_LABEL[draft.kind] }); setDraft(null); setPicking(false); };
  const brands = useMemo(() => { const has = new Set(hangers.map(h => h.brand ?? '')); return [...HANGER_BRANDS.filter(b => has.has(b)), ...[...has].filter(b => b && !HANGER_BRANDS.includes(b)).sort()]; }, [hangers]);
  if (draft) return <Editor draft={draft} setDraft={setDraft} onSave={() => void save()} onCancel={() => { setDraft(null); setPicking(false); }} />;
  const ownN = hangers.filter(h => !h.brand).length, shown = brand === 'all' ? hangers : brand === 'own' ? hangers.filter(h => !h.brand) : hangers.filter(h => h.brand === brand);
  const showKinds = picking || !hangers.length, def = defaultHanger({ hangers })?.id;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-hangers>
      {picking && <NavLevel tab="accessories" depth={1} label="New hanger — choose its type" onBack={() => setPicking(false)} />}
      <QbSection title="Hangers" sub={hangers.length ? String(hangers.length) : undefined}
        trailing={hangers.length ? <CardAction compact icon={picking ? ArrowLeft : Plus} label={picking ? 'Back' : 'New'} title={picking ? 'Back to the list' : 'New hanger'} onClick={() => setPicking(x => !x)} /> : null}>
        {showKinds ? <HangerKindCards value={null} onPick={k => setDraft(newHanger(k))} /> : (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1 pb-0.5" data-hanger-brands>
              {([['all', `All ${hangers.length}`], ...(ownN ? [['own', `Own ${ownN}`]] : []), ...brands.map(b => [b, b])] as Array<[string, string]>).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={brand === k} data-hanger-brand-chip={k} onClick={e => { stop(e); setBrand(k); }}
                  className={`h-[24px] px-2 rounded-full text-[11px] font-semibold transition-colors ${brand === k ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50]' : 'bg-white text-stone-600 ring-1 ring-[#e0d9cf] hover:ring-[#c4bcb0]'}`}>{label}</button>
              ))}
            </div>
            {HANGER_KINDS.map(kind => {
              const rows = shown.filter(h => h.kind === kind); if (!rows.length) return null;
              return (
                <React.Fragment key={kind}>
                  <div className="pt-1 px-0.5 flex items-baseline gap-1.5"><span className="text-[10px] font-semibold tracking-[0.08em] uppercase text-stone-500">{HANGER_KIND_LABEL[kind]}</span>
                    <span className="text-[10px] text-stone-400">{kind === 'inner' ? 'in front of the back panel · notch' : 'behind the back panel · holes'}</span></div>
                  {rows.map(h => {
                    const used = hangerUseCount(h.id, backGroups), edit = () => setDraft(clone(h)), isDef = def === h.id;
                    return (
                      <LibRow key={h.id} id={h.id} data={{ 'data-hanger-row': h.id }} art={<HangerArt kind={h.kind} />} name={h.name} mark={<HangerTrustMark hanger={h} />}
                        sub={<>{h.code ? `${h.code} · ` : ''}{hangerSummary(h)}{used > 0 ? ` · on ${used} cabinet${used === 1 ? '' : 's'}` : ''}</>}
                        inUse={isDef} onUse={() => void setDefaultHanger(h.id)} useTitle="Make it the hanger that comes by itself when a cabinet is hung"
                        onEdit={edit} editTitle="Edit this hanger" onCopy={() => void duplicateHanger(h.id)} onDelete={() => void deleteHanger(h.id)} />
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

/* ───────── ARKALIK KARTI: askı şeridi + sağdan açılan panel ───────── */
/** ÖNDEN BAKIŞ (dolabın içinden arkalığa): iki yanda yan panel, üstte / altta üst ve alt panel, ortada arkalık. Dört köşe = dört yuva: aparat
 *  olan köşe turuncu, boş köşe kesikli — TIKLA = o köşeye aparat koy / kaldır. Kertik ve arkalık delikleri yerinde görünür. */
function HangerBoard({ b, group }: { b: BackHangers; group: BackGroup }) {
  const W = 320, pad = 30, ea = b.ea, lo = b.faces.left != null && b.faces.right != null ? Math.min(b.faces.left, b.faces.right) : b.box.min[ea], hi = b.faces.left != null && b.faces.right != null ? Math.max(b.faces.left, b.faces.right) : b.box.max[ea];
  const top = b.roof ?? b.box.max[1], bot = b.floor ?? b.box.min[1], w = Math.max(1, hi - lo), h = Math.max(1, top - bot);
  const k = Math.min((W - pad * 2) / w, 250 / h), dw = w * k, dh = h * k, H = dh + 44, x0 = (W - dw) / 2, y0 = 20;
  const SX = (c: number) => x0 + (b.leftSign < 0 ? c - lo : hi - c) * k, SY = (c: number) => y0 + (top - c) * k;
  const hg = b.hanger, gw = Math.max(11, (hg?.size[2] ?? 20) * k), gh = Math.max(14, (hg?.size[1] ?? 40) * k), drop = group.hanger?.drop ?? 0, rise = group.hanger?.rise ?? 0;
  const slotY = (row: 'top' | 'bottom') => (row === 'top' ? y0 + Math.min(drop * k, dh - gh) : y0 + Math.max(0, dh - gh - rise * k));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ fontFamily: UI_FONT, maxWidth: 380 }} data-hanger-board={b.groupId}>
      <rect x={x0} y={y0} width={dw} height={dh} fill={HC.door} stroke={HC.line} strokeWidth={1.1} />
      {b.roof != null && <rect x={x0 - 12} y={y0 - 12} width={dw + 24} height={12} fill={HC.host} stroke={HC.line} strokeWidth={1} />}
      {b.floor != null && <rect x={x0 - 12} y={y0 + dh} width={dw + 24} height={12} fill={HC.host} stroke={HC.line} strokeWidth={1} />}
      {(['left', 'right'] as const).map(end => b.faces[end] != null && <rect key={end} x={end === 'left' ? x0 - 12 : x0 + dw} y={y0 - (b.roof != null ? 12 : 0)} width={12} height={dh + (b.roof != null ? 12 : 0) + (b.floor != null ? 12 : 0)} fill={HC.host} stroke={HC.line} strokeWidth={1} />)}
      {HANGER_SPOTS.map(key => {
        const end = key[1] === 'l' ? 'left' : 'right', row = key[0] === 't' ? 'top' : 'bottom', on = hangerSpotOn(group.hanger, key), can = b.faces[end] != null;
        const x = end === 'left' ? x0 + 1.5 : x0 + dw - gw - 1.5, y = slotY(row);
        return (
          <g key={key} data-hanger-slot={key} data-on={on ? '' : undefined} onClick={e => { stop(e); if (can) setBackHangerSpot(group, key, !on); }} style={{ cursor: can ? 'pointer' : 'not-allowed' }}>
            <title>{on ? `Remove the ${HANGER_SPOT_LABEL[key]} hanger` : can ? `Put a hanger in the ${HANGER_SPOT_LABEL[key]} corner` : `No side panel at the ${end} end`}</title>
            <rect x={x - 5} y={y - 4} width={gw + 10} height={gh + 8} fill="transparent" />
            <rect x={x} y={y} width={gw} height={gh} rx={3} fill={on ? HC.soft : '#fff'} fillOpacity={on ? 0.92 : 0.75} stroke={on ? '#c2410c' : HC.mute} strokeWidth={1.3} strokeDasharray={on ? undefined : '3 2.5'} />
            {!on && can && <path d={`M${x + gw / 2 - 3.5} ${y + gh / 2}h7M${x + gw / 2} ${y + gh / 2 - 3.5}v7`} stroke={HC.mute} strokeWidth={1.4} strokeLinecap="round" />}
          </g>
        );
      })}
      {/* kertik + arkalık delikleri (gerçek yerlerinde) — yuvanın ÜSTÜNDE çizilir, tıklamayı kesmez */}
      <g pointerEvents="none">
      {b.spots.map(s => s.notch && (() => { const xa = SX(s.notch[0]), xb = SX(s.notch[1]), ya = SY(s.notch[3]), yb = SY(s.notch[2]); return <rect key={`n${s.key}`} x={Math.min(xa, xb)} y={Math.min(ya, yb)} width={Math.abs(xb - xa)} height={Math.abs(yb - ya)} fill="#fbf7ef" fillOpacity={0.9} stroke={HC.ink} strokeWidth={1} data-hanger-notch-at={s.key} />; })())}
      {b.spots.flatMap(s => s.back.map(x => <circle key={x.id} cx={SX(x.center[ea])} cy={SY(x.center[1])} r={Math.max(2, (x.d / 2) * k)} fill={x.ok ? '#fbf7ef' : '#fecaca'} stroke={x.ok ? HC.ink : '#dc2626'} strokeWidth={1} />))}
      {b.spots.flatMap(s => s.side.map(x => <circle key={x.id} cx={s.end === 'left' ? x0 - 6 : x0 + dw + 6} cy={SY(x.center[1])} r={2} fill={x.ok ? HC.hole : '#dc2626'} />))}
      </g>
      {drop > 0 && (hangerSpotOn(group.hanger, 'tl') || hangerSpotOn(group.hanger, 'tr')) && <g pointerEvents="none"><path d={`M${W / 2} ${y0}v${Math.max(6, slotY('top') - y0)}`} stroke={HC.soft} strokeWidth={1.4} /><text x={W / 2 + 5} y={y0 + Math.max(10, (slotY('top') - y0) / 2 + 3)} fontSize={10} fontWeight={700} fill="#c2410c">{fmt1(drop)}</text></g>}
      <text x={x0 - 6} y={H - 4} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={HC.mute}>L</text><text x={x0 + dw + 6} y={H - 4} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={HC.mute}>R</text>
      <text x={W / 2} y={H - 4} textAnchor="middle" fontSize={9.5} fill={HC.mute}>seen from the front · click a corner</text>
    </svg>
  );
}
const HANGER_PANEL_W = 430;
function HangerPanel({ fit, open }: { fit: HangerFit; open: boolean }) {
  const { backGroups, hangers } = useStoreFields('backGroups', 'hangers');
  useStoreFields('shapes');
  const box = useSidebarBox(), [inn, setInn] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => setInn(true)); return () => cancelAnimationFrame(r); }, []);
  const st = useAppStore.getState(), g = backGroups.find(x => x.id === fit.groupId), b = g ? groupHangers(g, st) : null;
  const L0 = box ?? { left: 0, top: 0, height: 600, headH: 40, vw: 1200 }, coverAll = !!box && L0.vw - L0.left < 300, phone = useChrome().phone;
  const L = coverAll && phone ? { ...L0, top: 0, height: L0.top + L0.height } : L0;
  const W = coverAll ? L.vw : Math.max(220, HANGER_PANEL_W > L.vw - L.left - 120 ? L.vw - L.left : HANGER_PANEL_W), out = !(open && inn && !!box && L.left > 40);
  const def = defaultHanger({ hangers }), hg = b?.hanger ?? null, spec = g?.hanger, totals = hangerTotals(b);
  const kindTxt = (h: Hanger) => ` · ${h.kind === 'inner' ? 'inside' : 'concealed'}`;
  const topOn = hangerSpotOn(spec, 'tl') || hangerSpotOn(spec, 'tr'), botOn = hangerSpotOn(spec, 'bl') || hangerSpotOn(spec, 'br');
  return (
    <div className="fixed z-[41] overflow-hidden pointer-events-none" style={{ left: coverAll ? 0 : L.left, top: L.top, width: W, height: L.height }} data-hanger-panel={open ? 'open' : 'closing'}>
      <div className="bone-skin absolute inset-0 flex flex-col" onClick={stop}
        style={{ fontFamily: UI_FONT, background: '#f8f6f2', boxShadow: '14px 0 32px -20px rgba(40,30,20,0.4)', borderRight: '1px solid #e4dfd7',
          pointerEvents: out ? 'none' : 'auto', transform: out ? 'translateX(-102%)' : 'translateX(0)', transition: `transform ${PANEL_MS}ms cubic-bezier(.2,.8,.2,1)` }}>
        <div className="shrink-0 flex items-center gap-2 pl-3 pr-1.5 border-b border-[#e4dfd7] bg-[#fcfbf9]" style={{ height: L.headH }}>
          <span className="shrink-0 text-[13px] font-semibold text-stone-900">Hangers</span>
          {totals.n > 0 && <span className="min-w-0 truncate text-[11px] text-stone-500 tabular-nums" data-hanger-total>{totals.n} hanger{totals.n === 1 ? '' : 's'}{fit.label ? ` · back ${fit.label}` : ''}</span>}
          <div className="flex-1 min-w-0" />
          <button type="button" data-hanger-close title="Close (Esc)" onClick={e => { stop(e); st.setHangerFit(null); }}
            className="shrink-0 w-[32px] h-[32px] rounded-[8px] flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-[#efebe4]"><X size={16} strokeWidth={2.2} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar p-2.5 flex flex-col gap-2.5">
          {!g || !b ? <div className="rounded-[10px] ring-1 ring-[#e3ddd4] bg-[#faf8f5] p-4 text-center text-[12px] text-stone-500">This back panel is gone</div> : (
            <div className="rounded-[10px] bg-white ring-1 ring-[#e3ddd4] p-2 flex flex-col gap-2" data-hanger-block>
              <div className="flex items-center gap-2">
                <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 62, height: 46 }}><HangerArt kind={hg?.kind ?? def?.kind ?? 'inner'} /></div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-semibold text-stone-900">{b.on ? hg?.name ?? 'No hanger yet' : 'Not hung'}</div>
                  <div className="truncate text-[10.5px] text-stone-500 tabular-nums">{b.nailed ? 'nailed back panel' : `${fmt1(b.gap)} mm behind the back panel`}</div>
                </div>
                <span className="shrink-0 text-[10.5px] text-stone-500">hang</span>
                <QbSwitch on={b.on} onToggle={() => setBackHanger(g.id, b.on ? null : {})} title={b.on ? 'Take the hangers off this cabinet' : 'Hang this cabinet — the default hanger comes in the two top corners'} />
              </div>
              {b.on && <>
                <div>
                  <div className={`${PANEL_LABEL} pb-0.5 flex items-center gap-1.5`}>Hanger{hg && <HangerTrustMark hanger={hg} size={16} />}</div>
                  <Choice value={spec?.hangerId && hangers.some(h => h.id === spec.hangerId) ? spec.hangerId : ''} data="hanger" onChange={v => setBackHanger(g.id, { hangerId: v || undefined })}
                    options={[['', def ? `★ Default — ${def.name}${kindTxt(def)}` : 'Default — none yet'], ...hangers.filter(h => h.id !== def?.id).map(h => [h.id, `${h.name}${kindTxt(h)}`] as [string, string])]}
                    title="The hanger on this cabinet. The starred one comes by itself; hangers are made under Accessories › Hangers." />
                </div>
                {hg && <>
                  <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1.5 flex justify-center"><HangerBoard b={b} group={g} /></div>
                  <div className="grid grid-cols-2 gap-1" data-hanger-slide>
                    <div className={`yago-cell h-[34px] pl-1 pr-1 flex items-center gap-1 ${topOn ? '' : 'opacity-45'}`} title="Slide the TOP hangers down by this much — holes, notch and hanger move together (0 = right under the top panel)" data-hanger-drop>
                      <svg viewBox="0 0 56 40" height={26} aria-hidden>{picSlide(true)}</svg>
                      <span className="flex-1 min-w-0 truncate text-[11.5px] font-semibold text-stone-700">Down</span>
                      <Mm value={spec?.drop ?? 0} min={0} max={5000} w={40} onCommit={v => setBackHanger(g.id, { drop: v > 0.05 ? round1(v) : undefined })} />
                    </div>
                    <div className={`yago-cell h-[34px] pl-1 pr-1 flex items-center gap-1 ${botOn ? '' : 'opacity-45'}`} title="Lift the BOTTOM hangers up by this much (0 = sitting on the bottom panel)" data-hanger-rise>
                      <svg viewBox="0 0 56 40" height={26} aria-hidden>{picSlide(false)}</svg>
                      <span className="flex-1 min-w-0 truncate text-[11.5px] font-semibold text-stone-700">Up</span>
                      <Mm value={spec?.rise ?? 0} min={0} max={5000} w={40} onCommit={v => setBackHanger(g.id, { rise: v > 0.05 ? round1(v) : undefined })} />
                    </div>
                  </div>
                </>}
                {b.custom && (
                  <button type="button" data-hanger-reset onClick={e => { stop(e); setBackHanger(g.id, { hangerId: undefined, tl: undefined, tr: undefined, bl: undefined, br: undefined, drop: undefined, rise: undefined }); }}
                    title="Drop what was changed by hand — the default hanger in the two top corners again"
                    className="self-start h-[26px] px-2 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-semibold text-[#9a3412] bg-[#fff4ec] ring-1 ring-orange-200 hover:ring-orange-300"><RotateCcw size={12} strokeWidth={2.2} />Back to the default</button>
                )}
                {(b.error || b.notes.length > 0) && (
                  <div className="flex flex-col gap-0.5" data-hanger-notes>
                    {b.error && <div className="text-[11px] leading-[15px] text-red-700" data-hanger-error>{b.error}</div>}
                    {!b.error && b.notes.map(n => <div key={n} className="text-[11px] leading-[15px] text-[#92400e]" data-hanger-note-line>{n}</div>)}
                  </div>
                )}
              </>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
/** Arkalık kartının ASKI şeridi: dolap asılı mı · hangi aparat · kaç tane · uyarı + "Hang" / "Details" — kartın sağından askı panelini açar
 *  ("Hang" dolabı varsayılan aparatla üst iki köşeye asar). */
export function HangerBackStep({ group, label }: { group: BackGroup; label?: string }) {
  const { hangerFit } = useStoreFields('hangerFit');
  useStoreFields('shapes', 'hangers', 'backGroups');
  const fit = hangerFit?.groupId === group.id ? hangerFit : null;
  useEscapeOwner('hanger-fit', !!fit);
  useEffect(() => () => { const st = useAppStore.getState(); if (st.hangerFit?.groupId === group.id) st.setHangerFit(null); }, [group.id]);
  const [held, setHeld] = useState<HangerFit | null>(fit);
  useEffect(() => { if (fit) { setHeld(fit); return; } const t = window.setTimeout(() => setHeld(null), PANEL_MS); return () => window.clearTimeout(t); }, [fit]);
  const shown = fit ?? held, b = groupHangers(group), totals = hangerTotals(b), on = !!group.hanger;
  return (
    <>
      <div className={`mb-1.5 h-[34px] rounded-[9px] pl-2 pr-1 flex items-center gap-2 transition-shadow ${fit ? 'bg-[#fff7f0] ring-[1.5px] ring-[#ea580c]' : 'bg-white ring-1 ring-[#e3ddd4]'}`} data-hanger-bar={group.id}>
        <Icon name="hanger" size={16} className="shrink-0 text-stone-600" />
        <span className="yago-section shrink-0">Hang</span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-stone-700 tabular-nums" data-hanger-bar-text title={b?.hanger?.name}>
          {!on ? <span className="text-stone-400">not hung on the wall</span> : !b?.hanger ? <span className="text-red-700">no hanger yet</span>
            : <>{!group.hanger?.hangerId && <Star size={10} strokeWidth={2} fill="#ea580c" className="inline -mt-0.5 mr-1 text-[#ea580c]" />}{b.hanger.name} · {totals.n} hanger{totals.n === 1 ? '' : 's'}</>}
        </span>
        {on && totals.bad > 0 && <span className="shrink-0 h-[20px] px-1.5 rounded-full bg-red-50 text-red-700 text-[10.5px] font-semibold flex items-center" title="Open Details to see what does not fit" data-hanger-bar-bad>! {totals.bad}</span>}
        <button type="button" data-hanger-open aria-pressed={!!fit} onClick={e => { stop(e); if (fit) useAppStore.getState().setHangerFit(null); else openHangerPanel(group, label); }}
          title={fit ? 'Close the hanger panel' : on ? 'Open the hanger panel beside this card: hanger, corners, slide' : 'Hang this cabinet: the default hanger goes into the two top corners, and the hanger panel opens beside this card'}
          className={`shrink-0 h-[26px] pl-2.5 pr-1.5 rounded-[7px] flex items-center gap-0.5 text-[11.5px] font-semibold transition-colors ${fit ? 'bg-[#ea580c] text-white' : 'bg-[#6b6258] text-white hover:bg-[#5c544b]'}`}>
          {fit ? 'Close' : on ? 'Details' : 'Hang'}<ChevronRight size={13} strokeWidth={2.4} className={fit ? 'rotate-180' : ''} />
        </button>
      </div>
      {shown && createPortal(<HangerPanel fit={shown} open={!!fit} />, document.body)}
    </>
  );
}

// ═════════════════════════════════════════ KULPLAR ═════════════════════════════════════════
/* İki yer (çekirdek HingeService › KULPLAR):
   1) "Handles" sekmesi (sol yuva; Space · Materials · Catalog gibi) — KULP KATALOĞU: küçük resimli kartlar. Altta NEREYE seçilir (tıkladığım
      kapaklar · modül · alt dolaplar · üst dolaplar · bütün sahne); karta ÇİFT TIK kulbu oraya takar. Yeni kulp, model yükleme (DWG · STL …),
      delikler ve kenar payları da buradadır ("Edit" düğmesi → düzenleyici Accessories.HandleEditor — 3B sahneli).
   2) Kapak kartı — "Handles" satırı (kaç tane: 0 · 1 · 2 · bütün noktalar) + kapağın ÖNDEN GÖRÜNÜŞÜNDE yedi nokta: açık noktaya tık
      = kulp oraya (PanelSchematics.DoorSchematic çizer). Kart modeli seçmez ve kataloğa götürmez; model seçilmemişken de yer ve sayı ayarlanır. */
/** Kulp resmi (yeni kulp tipi seçimi · model yüklenmemiş kart): kapak parçası + kulp. */
export function HandleArt({ pick, className = 'w-full h-full' }: { pick: HandlePick; className?: string }) {
  return (
    <svg viewBox="0 0 56 40" className={className}>
      <rect x={6} y={4} width={44} height={32} rx={1.5} fill={HC.door} stroke={HC.line} strokeWidth={1} />
      {pick === 'bar' && <><path d="M13 20h30" stroke={HC.dark} strokeWidth={3.6} strokeLinecap="round" /><path d="M13 19.2h30" stroke="#e6eaee" strokeWidth={1} strokeLinecap="round" /><circle cx={19} cy={20} r={1.2} fill={HC.hole} /><circle cx={37} cy={20} r={1.2} fill={HC.hole} /></>}
      {pick === 'bridge' && <><path d="M17 24v-6h22v6" fill="none" stroke={HC.dark} strokeWidth={3} strokeLinejoin="miter" /><circle cx={17} cy={24} r={1.2} fill={HC.hole} /><circle cx={39} cy={24} r={1.2} fill={HC.hole} /></>}
      {pick === 'knob' && <><circle cx={28} cy={20} r={6.5} fill={HC.metal} stroke={HC.dark} strokeWidth={1.2} /><circle cx={28} cy={20} r={1.3} fill={HC.hole} /></>}
      {pick === 'model' && <><rect x={14} y={14} width={28} height={12} rx={3} fill="#fff" fillOpacity={0.7} stroke={HC.soft} strokeWidth={1.2} strokeDasharray="3 2" /><text x={28} y={22.6} textAnchor="middle" fontSize={6.5} fontWeight={700} fill="#c2410c" letterSpacing="0.06em">DWG</text></>}
    </svg>
  );
}
function Pills<T extends string>({ value, options, onPick, data }: { value: T; options: Array<[T, string, string?]>; onPick: (v: T) => void; data: string }) {
  return (
    <div className={options.length > 3 ? 'grid grid-cols-2 gap-1' : 'flex gap-1'} data-handle-pills={data}>
      {options.map(([v, l, t]) => (
        <button key={v} type="button" aria-pressed={v === value} data-pill={v} title={t ?? l} onClick={e => { stop(e); if (v !== value) onPick(v); }}
          className={`flex-1 min-w-0 h-[26px] px-1.5 rounded-[7px] text-[11.5px] font-semibold truncate transition-colors ${v === value ? 'bg-[#fff7f0] text-[#9a3412] ring-[1.5px] ring-[#ea580c]' : 'bg-white text-stone-600 ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0]'}`}>{l}</button>
      ))}
    </div>
  );
}
/* ───────── KATALOG RESMİ: kulpun kendi geometrisinden küçük gölgeli görünüş (ressam sıralaması; kulp başına bir kez çizilir) ───────── */
const _thumbs = new Map<string, string>();
function handleThumbUrl(h: Handle): string | null {
  const own = h.kind === 'model' ? (h.modelId ? accessoryGeometryNow(h.modelId) : null) : null, geo = h.kind === 'model' ? own?.geo : handleRepMesh(h);
  if (!geo) return null;
  const key = JSON.stringify([h.kind, h.shape, h.size, h.modelId, h.out, !!h.flip, !!h.swap]), hit = _thumbs.get(key);
  if (hit) return hit;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined; if (!pos) return null;
  const idx = geo.getIndex(), nTri = Math.floor((idx ? idx.count : pos.count) / 3), step = Math.max(1, Math.ceil(nTri / 30000)), M = own ? handleModelMatrix(h, own.size) : null;
  // bakış: önden, biraz sağdan ve üstten (kulp çerçevesi: x boy · y en · z kapaktan dışarı)
  const a = 0.5, b = 0.42, R = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), V = new THREE.Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)), U = new THREE.Vector3().crossVectors(V, R);
  const Lg = new THREE.Vector3().copy(V).addScaledVector(U, 0.7).addScaledVector(R, -0.35).normalize();
  const tris: Array<[number, number, number, number, number, number, number, number]> = [], p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let t = 0; t < nTri; t += step) {
    for (let k = 0; k < 3; k++) { p[k].fromBufferAttribute(pos, idx ? idx.getX(t * 3 + k) : t * 3 + k); if (M) p[k].applyMatrix4(M); }
    const n = e1.subVectors(p[1], p[0]).cross(e2.subVectors(p[2], p[0]));
    if (n.lengthSq() < 1e-12) continue;
    n.normalize(); if (n.dot(V) < 0) n.negate();
    const q = p.map(v => [v.dot(R), v.dot(U)]), depth = (p[0].dot(V) + p[1].dot(V) + p[2].dot(V)) / 3;
    for (const [x, y] of q) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    tris.push([q[0][0], q[0][1], q[1][0], q[1][1], q[2][0], q[2][1], depth, 0.42 + 0.58 * Math.max(0, n.dot(Lg))]);
  }
  if (!tris.length || typeof document === 'undefined') return null;
  const W = 192, H = 112, pad = 14, s = Math.min((W - 2 * pad) / Math.max(1e-3, x1 - x0), (H - 2 * pad) / Math.max(1e-3, y1 - y0));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'); if (!ctx) return null;
  const X = (x: number) => W / 2 + (x - (x0 + x1) / 2) * s, Y = (y: number) => H / 2 - (y - (y0 + y1) / 2) * s;
  tris.sort((m, n) => m[6] - n[6]);
  ctx.lineWidth = 0.7; ctx.lineJoin = 'round';
  for (const t of tris) {
    const c = `rgb(${Math.round(176 * t[7] + 30)},${Math.round(180 * t[7] + 30)},${Math.round(186 * t[7] + 32)})`;
    ctx.fillStyle = c; ctx.strokeStyle = c;
    ctx.beginPath(); ctx.moveTo(X(t[0]), Y(t[1])); ctx.lineTo(X(t[2]), Y(t[3])); ctx.lineTo(X(t[4]), Y(t[5])); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  const url = cv.toDataURL('image/png');
  _thumbs.set(key, url);
  return url;
}
/** Katalog kartının resmi; model henüz yüklenmediyse çizim. */
function HandleThumb({ handle }: { handle: Handle }) {
  const url = handleThumbUrl(handle);
  return url ? <img src={url} alt="" draggable={false} className="w-full h-full object-contain select-none" data-handle-thumb /> : <HandleArt pick={handlePickOf(handle)} />;
}

/* ───────── "Handles" sekmesi ───────── */
/** Sık kullanılan delik aksları (mm). */
const HANDLE_SPANS = [64, 96, 128, 160, 192, 224, 256, 320];
/** DELİK SATIRLARI: 1. delik kulpun ORTASINDAN (boyunca · enine), sonraki delikler 1. DELİKTEN ölçülür. */
function HandleHoleRows({ holes, onChange, hint, onHint }: { holes: HandleHole[]; onChange: (list: HandleHole[]) => void; hint: string | null; onHint: (id: string | null) => void }) {
  const set = (i: number, p: Partial<HandleHole>) => onChange(holes.map((h, k) => (k === i ? { ...h, ...p } : h)));
  const add = () => { const l = holes[holes.length - 1]; onChange([...holes, { id: `hh-${Date.now().toString(36)}-${holes.length}`, x: holes.length ? round1((holes.length > 1 ? l.x : 0) + 32) : 0, y: 0, d: l?.d ?? 5, depth: l?.depth ?? 0 }]); };
  const cols = 'grid grid-cols-[18px_repeat(4,minmax(0,1fr))_24px] gap-1 items-center';
  return (
    <div className="flex flex-col gap-1" data-handle-holes>
      {holes.length > 0 && <div className={`${cols} px-0.5 text-[9.5px] font-semibold tracking-[0.06em] uppercase text-stone-500`}><span />
        <span className="truncate text-right pr-1" title="Along the length of the handle">Along</span><span className="truncate text-right pr-1" title="Across the handle">Across</span>
        <span className="text-right pr-1">Ø</span><span className="text-right pr-1" title="0 = through the door">Depth</span><span /></div>}
      {holes.map((h, i) => (
        <React.Fragment key={h.id}>
          <div className={cols} data-handle-hole={i + 1} onMouseEnter={() => onHint(h.id)} onFocus={() => onHint(h.id)}>
            <LetterBadge letter={String(i + 1)} on={hint === h.id} />
            {numCell(h.x, v => set(i, { x: v }), -3000, i ? `Hole ${i + 1}: from hole 1, along the handle (mm) — minus = the other way` : 'Hole 1: from the middle of the handle, along its length (mm) — minus = toward the other end')}
            {numCell(h.y, v => set(i, { y: v }), -3000, i ? `Hole ${i + 1}: from hole 1, across the handle (mm)` : 'Hole 1: from the middle of the handle, across it (mm)')}
            {numCell(h.d, v => set(i, { d: v }), 0.5, 'Diameter (mm)')}
            {numCell(h.depth, v => set(i, { depth: v }), 0, 'Depth from the face the handle sits on (mm) — 0 = through the door')}
            <button type="button" title={i === 0 && holes.length > 1 ? 'Remove hole 1 — hole 2 becomes the reference' : 'Remove this hole'} onClick={e => {
              stop(e);
              // 1. delik silinince 2. delik başvuru olur: yeri kulpun ortasına göre yeniden yazılır, öbürleri ona göre
              const abs = handleHolesAbs({ holes }), rest = abs.filter((_, k) => k !== i), f = rest[0];
              onChange(rest.map((x, k) => (k === 0 ? x : { ...x, x: round1(x.x - f.x), y: round1(x.y - f.y) })));
            }} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
          </div>
          {i === 0 && <div className="pl-[22px] -mt-0.5 text-[10px] leading-tight text-stone-500" data-handle-ref-note>{holes.length > 1 ? 'hole 1 — from the middle of the handle · the others from hole 1' : 'from the middle of the handle'}</div>}
        </React.Fragment>
      ))}
      {holes.length < HANDLE_HOLE_MAX && <button type="button" data-handle-add onClick={e => { stop(e); add(); }} title={holes.length ? 'Add a hole — measured from hole 1' : 'Add the first hole — the reference for the others'}
        className="self-start h-[26px] pl-1.5 pr-2.5 rounded-[7px] flex items-center gap-1 text-[11.5px] font-semibold text-stone-700 bg-white ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0]"><Plus size={13} strokeWidth={2.2} />Add a hole</button>}
    </div>
  );
}
/** ADIMIN AYARLARI (Accessories.HandleEditor'ın kılavuz sütununda, 3B sahnenin yanında). `slots` = kendi modelinde dosya yükleme + duruş (sahne
 *  altyapısıyla birlikte düzenleyicide). */
export function HandleStepBody({ step, draft, setDraft, hint, onHint, slots }: { step: HandleStep; draft: Handle; setDraft: (h: Handle) => void; hint: string | null; onHint: (id: string | null) => void; slots: React.ReactNode }) {
  const set = (p: Partial<Handle>) => setDraft({ ...draft, ...p }), pick = handlePickOf(draft), sz = draft.size;
  const setSize = (i: 0 | 1 | 2, v: number) => { const n: [number, number, number] = [...sz]; n[i] = round1(v); if (draft.shape === 'knob' && i < 2) { n[0] = round1(v); n[1] = round1(v); } set({ size: n }); };
  if (step === 'type') return (
    <div className="flex flex-col gap-1.5">
      {/* önce asıl iş (ölçü ya da dosya); tip değişimi altta */}
      {draft.kind === 'rep' ? (
        <div className="grid grid-cols-3 gap-1" data-handle-sizes>
          <Cell letter="L" label={draft.shape === 'knob' ? 'Ø' : 'Length'} k="L" hint={hint} onHint={onHint} title={draft.shape === 'knob' ? 'Diameter of the knob (mm)' : 'Length of the handle, end to end (mm)'}><QbNum value={sz[0]} min={4} w={40} onCommit={v => setSize(0, v)} /></Cell>
          {draft.shape !== 'knob' && <Cell letter="W" label="Width" k="W" hint={hint} onHint={onHint} title="Width of the handle — the bar diameter (mm)"><QbNum value={sz[1]} min={2} w={40} onCommit={v => setSize(1, v)} /></Cell>}
          <Cell letter="P" label="Stands out" k="P" hint={hint} onHint={onHint} title="How far the handle stands out from the door (mm)"><QbNum value={sz[2]} min={2} w={40} onCommit={v => setSize(2, v)} /></Cell>
        </div>
      ) : slots}
      <div className="grid grid-cols-2 gap-1">{textCell('Brand', draft.brand, v => set({ brand: v }))}{textCell('Code', draft.code, v => set({ code: v }))}</div>
      <div className={`${PANEL_LABEL} pt-1`}>Type</div>
      <KindGrid tag="handle" kinds={HANDLE_PICKS} value={pick} label={HANDLE_PICK_LABEL} sub={HANDLE_PICK_SUB} art={k => <HandleArt pick={k} />}
        onPick={k => setDraft(k === 'model' ? handleWithKind(draft, 'model') : handleWithShape(handleWithKind(draft, 'rep'), k))} />
    </div>
  );
  const holes = draft.holes, span = holes.length === 2 && holes[1].y === 0 && holes[0].y === 0 ? Math.abs(holes[1].x) : 0;
  const setSpan = (c: number) => { const f = holes[0]; set({ holes: [{ id: f?.id ?? 'hh-a', x: round1(-c / 2), y: 0, d: f?.d ?? 5, depth: f?.depth ?? 0 }, { id: holes[1]?.id ?? 'hh-b', x: c, y: 0, d: f?.d ?? 5, depth: f?.depth ?? 0 }] }); };
  return (
    <div className="flex flex-col gap-1.5" data-handle-holes-step>
      {/* SIK AKSLAR: iki deliği kulpun ortasına göre simetrik koyar (1. delik −aks / 2, 2. delik 1.den aks kadar) */}
      <div><div className={`${PANEL_LABEL} pb-0.5`}>Two holes · centre to centre</div>
        <div className="flex flex-wrap gap-1" data-handle-spans>
          {HANDLE_SPANS.map(c => <button key={c} type="button" aria-pressed={span === c} data-handle-span={c} onClick={e => { stop(e); setSpan(c); }} title={`Two holes ${c} mm apart, centred on the handle`}
            className={`h-[24px] px-2 rounded-full text-[11px] font-semibold tabular-nums transition-colors ${span === c ? 'bg-[#ffeddf] text-[#c2410c] ring-[1.5px] ring-[#ef8f50]' : 'bg-white text-stone-600 ring-1 ring-[#e0d9cf] hover:ring-[#c4bcb0]'}`}>{c}</button>)}
        </div></div>
      <HandleHoleRows holes={holes} onChange={l => set({ holes: l.slice(0, HANDLE_HOLE_MAX) })} hint={hint} onHint={onHint} />
    </div>
  );
}
/** Düzenleyici dışarıdan verilir (Accessories.HandleEditor — 3B sahneli; sahne altyapısı orada, döngüsel içe aktarma olmasın). */
export type HandleEditorProps = { draft: Handle; setDraft: (h: Handle) => void; onSave: () => void };
const HDL_ICON = <svg viewBox="0 0 16 16" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4.2 13V5.6a3.8 3.8 0 0 1 7.6 0V13" /><path d="M2.6 13h3.2M10.2 13h3.2" /></svg>;
const HDL_CSS = `
  .hd-card{position:relative;min-width:0;padding:5px 5px 6px;border:none;border-radius:10px;background:#fff;box-shadow:0 0 0 1px #e3ddd4;cursor:pointer;display:flex;flex-direction:column;gap:3px;
    transition:box-shadow .15s ease,background .15s ease,transform .15s ease}
  .hd-card:hover{box-shadow:0 0 0 1px #c4bcb0,0 2px 6px -2px rgba(40,30,20,.18)}
  .hd-card.on{background:#fffaf5;box-shadow:0 0 0 2px #ea580c,0 3px 10px -4px rgba(234,88,12,.45)}
  .hd-card .hd-pic{height:62px;border-radius:7px;background:linear-gradient(180deg,#fbfaf7,#f1ede6);display:flex;align-items:center;justify-content:center;overflow:hidden}
  .hd-card .hd-name{font:600 11px ${UI_FONT};color:#44403c;line-height:1.2;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .hd-card.on .hd-name{color:#9a3412}
  .hd-card .hd-tag{position:absolute;top:8px;left:8px;height:15px;padding:0 5px;border-radius:99px;background:#ea580c;color:#fff;font:700 8.5px ${UI_FONT};letter-spacing:.06em;text-transform:uppercase;display:flex;align-items:center}
  .hd-card .hd-n{position:absolute;top:8px;right:8px;height:15px;min-width:15px;padding:0 4px;border-radius:99px;background:#57534e;color:#fff;font:700 9px ${UI_FONT};display:flex;align-items:center;justify-content:center}
  .hd-card.armed{background:#fff4ea;box-shadow:0 0 0 2px #ea580c,0 0 0 5px rgba(234,88,12,.18)}
  .hd-sc{height:32px;padding:0 9px 0 11px;border:none;border-radius:8px;background:#fff;box-shadow:0 0 0 1px #ddd6cc;cursor:pointer;display:flex;align-items:center;gap:6px;min-width:0;
    font:600 12px ${UI_FONT};color:#57534e;transition:box-shadow .15s ease,background .15s ease,color .15s ease}
  .hd-sc:hover:not(:disabled):not(.on){box-shadow:0 0 0 1px #c4bcb0;color:#292524}
  .hd-sc.on{background:#fff7f0;color:#9a3412;box-shadow:0 0 0 1.5px #ea580c}
  .hd-sc:disabled{cursor:default;color:#b8b0a6;background:#f6f3ee;box-shadow:0 0 0 1px #ebe6df}
  .hd-sc.ok{background:#e7f6ec;color:#15803d;box-shadow:0 0 0 1.5px #86cf9f}
  .hd-sc b{margin-left:auto;display:flex;align-items:center;font:700 11px ${UI_FONT};font-variant-numeric:tabular-nums;opacity:.75}
  .hd-go{height:36px;border:none;border-radius:9px;background:#6b6258;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;font:600 12.5px ${UI_FONT};transition:background .15s ease}
  .hd-go:hover:not(:disabled){background:#5c544b}
  .hd-go:disabled{background:#d6d0c7;cursor:default}
  .hd-arm{height:36px;padding:0 4px 0 11px;border-radius:9px;background:#fff4ea;box-shadow:0 0 0 1.5px #ea580c;color:#9a3412;display:flex;align-items:center;gap:7px;font:600 12px ${UI_FONT}}
  .hd-arm button{height:28px;padding:0 11px;border:none;border-radius:7px;background:#ea580c;color:#fff;cursor:pointer;font:600 11.5px ${UI_FONT}}
  .hd-arm button:hover{background:#c2410c}
`;
/** KULP KATALOĞU (sol yuvanın "Handles" sekmesi). KAPSAM bir kiptir (altta, bir kez seçilir, hatırlanır): Fronts I click · Module · Base cabinets ·
 *  Wall cabinets · Whole scene. ÇİFT TIK (ya da "Put on") kulbu o kapsama takar; "Fronts I click"te (ve modül seçili değilken "Module"de) kulp ele
 *  alınır ve sahnede tıklanan kapağa / modüle takılır (`HandlePaintLayer`; Esc bırakır). Delik / model ayrıntıları yalnız "Edit" düğmesinden. */
const HDL_SCOPE_KEY = 'yago.handle.scope';
const readHandleScope = (): HandleScope => { try { const v = localStorage.getItem(HDL_SCOPE_KEY) as HandleScope | null; return v && HANDLE_SCOPES.includes(v) ? v : 'fronts'; } catch { return 'fronts'; } };
export function HandlesDock({ Editor }: { Editor: React.ComponentType<HandleEditorProps> }) {
  const open = useDraft(s => s.hdlOpen), drawer = useAppStore(s => !!s.drawerEdit), chromeBottom = useChrome().bottom;
  const { handles, handlePlaces, doorGroups, shapes, accessoryModels, handlePaint: paint } = useStoreFields('handles', 'handlePlaces', 'doorGroups', 'shapes', 'accessoryModels', 'handlePaint');
  useStoreFields('selectedShapeId');   // "Module" kapsamının sayısı buna bağlı
  const [sel, setSel] = useState<string | null | undefined>(undefined), [draft, setDraft] = useState<Handle | null>(null), [picking, setPicking] = useState(false);
  const [scope, setScopeState] = useState<HandleScope>(readHandleScope), [done, setDone] = useState<HandleScope | null>(null), [, setTick] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null), was = useRef(open), orig = useRef<string | null>(null);
  const stopPaint = () => { if (useAppStore.getState().handlePaint) useAppStore.getState().setHandlePaint(null); };
  useEffect(() => onAccessoryGeometry(() => setTick(t => t + 1)), []);
  useEffect(() => { if (open && !was.current) playPanelEntrance(rootRef.current); if (!open) { setPicking(false); stopPaint(); } was.current = open; }, [open]);
  useEffect(() => { if (drawer && open) setHdlOpen(false); }, [drawer, open]);
  useEffect(() => { if (!done) return; const t = window.setTimeout(() => setDone(null), 1400); return () => window.clearTimeout(t); }, [done]);
  // Esc: önce elde tutulan kulbu bırak (sahne / kenar çubuğu aynı basışı kullanmasın).
  useEffect(() => {
    if (!paint) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== 'Escape' || (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA'))) return;
      stopPaint(); e.stopImmediatePropagation(); e.preventDefault();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [paint]);
  // kulp başına kaç tane takılı (kartın köşesindeki sayı)
  const used = useMemo(() => {
    const m = new Map<string, number>();
    for (const id of new Set(doorGroups.map(g => g.shapeId))) for (const d of bodyHandles(id)) if (d.handle && d.spots.length) m.set(d.handle.id, (m.get(d.handle.id) ?? 0) + d.spots.length);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doorGroups, shapes, handles, handlePlaces, accessoryModels]);
  if (drawer) return null;
  const scene = defaultHandle({ handles }), cur = sel === undefined ? scene ?? handles[0] ?? null : sel === null ? null : handles.find(h => h.id === sel) ?? null;
  const place = handlePlaceOf({ handlePlaces });
  /** Kullanılmayan modeli siler (yalnız bu kulpunkini: başka düzenleyicilerin taslaklarına dokunmaz). */
  const dropModel = async (modelId: string | null | undefined) => {
    const st = useAppStore.getState();
    if (modelId && !st.handles.some(h => h.modelId === modelId) && !st.legModels.some(l => l.parts.some(p => p.modelId === modelId)) && !st.connectors.some(c => c.parts.some(p => p.modelId === modelId))) await deleteAccessoryModel(modelId);
  };
  const edit = (h: Handle) => { stopPaint(); orig.current = handles.find(x => x.id === h.id)?.modelId ?? null; setPicking(false); setDraft(h); };
  const save = async () => {
    if (!draft) return;
    const d = draft; await saveHandle({ ...d, name: d.name.trim() || HANDLE_PICK_LABEL[handlePickOf(d)] });
    setDraft(null); setSel(d.id);
    if (orig.current !== d.modelId) await dropModel(orig.current);
  };
  const cancel = async () => { const d = draft; setDraft(null); if (d && d.modelId !== orig.current) await dropModel(d.modelId); };
  const remove = async (h: Handle) => { stopPaint(); await deleteHandle(h.id); setSel(undefined); await dropModel(h.modelId); };
  const setScope = (s: HandleScope) => { stopPaint(); setScopeState(s); try { localStorage.setItem(HDL_SCOPE_KEY, s); } catch { /* yok */ } };
  // bu kapsam sahnede tıklayarak mı çalışır: kapaklar hep; modül, seçili modül yoksa
  const moduleN = handleScopeCount('module'), byClick = scope === 'fronts' || (scope === 'module' && !moduleN);
  /** YERLEŞTİR (çift tık · "Put on"): tıklamalı kapsamda kulbu ele alır, öbürlerinde hemen takar. */
  const put = async (h: Handle | null) => {
    setSel(h?.id ?? null);
    const st = useAppStore.getState();
    if (byClick) { st.setHandlePaint({ id: h?.id ?? null, scope: scope === 'module' ? 'module' : 'fronts' }); return; }
    st.setHandlePaint(null);
    await applyHandle(scope, h?.id ?? null); setDone(scope);
  };
  const pickCard = (h: Handle | null) => { setSel(h?.id ?? null); if (paint) useAppStore.getState().setHandlePaint({ ...paint, id: h?.id ?? null }); };   // elde kulp varken başka karta tık = eldeki değişir
  const canSave = !!draft && (draft.kind !== 'model' || !!draft.modelId);
  const scopeN = (sc: HandleScope) => (sc === 'fronts' ? null : sc === 'module' ? (moduleN || null) : handleScopeCount(sc));
  const card = (h: Handle | null) => {
    const on = (cur?.id ?? null) === (h?.id ?? null) && (h !== null || sel === null), n = h ? used.get(h.id) ?? 0 : 0, armed = !!paint && paint.id === (h?.id ?? null);
    return (
      <button key={h?.id ?? 'none'} type="button" className={`hd-card${on ? ' on' : ''}${armed ? ' armed' : ''}`} aria-pressed={on} data-handle-card={h?.id ?? 'none'} data-armed={armed || undefined}
        onClick={() => pickCard(h)} onDoubleClick={() => void put(h)}
        title={h ? `${h.name} — ${handleSummary(h, accessoryModels)}${n ? ` · ${n} in the scene` : ''}\nDouble-click to put it on: ${HANDLE_SCOPE_LABEL[scope]}` : `No model — double-click to take the handle model off: ${HANDLE_SCOPE_LABEL[scope]}`}>
        <span className="hd-pic">{h ? <HandleThumb handle={h} /> : <svg viewBox="0 0 56 40" className="w-full h-full"><rect x={14} y={8} width={28} height={24} rx={2} fill="none" stroke="#cfc7bb" strokeWidth={1.2} strokeDasharray="3 2.5" /><path d="M20 28L36 12" stroke="#cfc7bb" strokeWidth={1.4} strokeLinecap="round" /></svg>}</span>
        <span className="hd-name">{h ? h.name : 'No model'}</span>
        {armed ? <span className="hd-tag" title="In hand — click in the scene"><MousePointerClick size={10} strokeWidth={2.6} /></span>
          : h && scene?.id === h.id ? <span className="hd-tag" title="The handle of the scene: new doors get it by themselves">Scene</span> : null}
        {n > 0 && <span className="hd-n" title={`${n} of these in the scene`}>{n}</span>}
      </button>
    );
  };
  const rule = (cat: HandleCat) => {
    const r = place.rules[cat];
    return (
      <div key={cat} className="flex flex-col gap-1" data-handle-rule={cat}>
        <div className={PANEL_LABEL}>{HANDLE_CAT_LABEL[cat]}</div>
        {cat === 'door' && <Pills data={`orient-${cat}`} value={r.orient} onPick={v => void saveHandleRule(cat, { orient: v })}
          options={[['auto', 'Auto', 'Upright at the side of the door, lying at its top / bottom middle'], ['v', 'Upright', 'Always standing upright'], ['h', 'Lying', 'Always lying flat']]} />}
        <div className="grid grid-cols-2 gap-1">
          <Cell label="From the side" title="From the left / right edge of the front to the nearest side of the handle (mm)"><Mm value={r.edgeGap} min={0} max={3000} onCommit={v => void saveHandleRule(cat, { edgeGap: round1(v) })} /></Cell>
          <Cell label="Top / bottom" title="From the top / bottom edge of the front to the nearest side of the handle (mm)"><Mm value={r.endGap} min={0} max={3000} onCommit={v => void saveHandleRule(cat, { endGap: round1(v) })} /></Cell>
        </div>
      </div>
    );
  };
  const body = draft ? (
    <div className="flex-1 min-h-0 flex flex-col" data-handle-editor data-editor-scope>
      <Editor draft={draft} setDraft={setDraft} onSave={() => void save()} />
    </div>
  ) : picking || !handles.length ? (
    <div className="bone-skin custom-scrollbar flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5" data-handle-new>
      <div className="shrink-0"><QbSection title="New handle" sub="choose how it starts">
        <KindGrid tag="handle" kinds={HANDLE_PICKS} value={null} label={HANDLE_PICK_LABEL} sub={HANDLE_PICK_SUB} art={k => <HandleArt pick={k} />} onPick={k => edit(k === 'model' ? newHandle('model') : newHandle('rep', k))} />
      </QbSection></div>
    </div>
  ) : (
    <>
      <div className="bone-skin custom-scrollbar flex-1 min-h-0 overflow-y-auto flex flex-col gap-2" data-handle-list>
        <div className="shrink-0 grid grid-cols-3 gap-1.5 px-0.5 pt-0.5" data-handle-grid>{card(null)}{handles.map(card)}</div>
        <div className="shrink-0"><QbSection title="Distance from the edges" sub="for every handle">
          <div className="flex flex-col gap-2">{HANDLE_CATS.map(rule)}</div>
        </QbSection></div>
        <div className="shrink-0 px-1 pb-1 text-[10.5px] leading-snug text-stone-500">Here you choose the model only. Whether a front gets a handle, how many (0 · 1 · 2) and where is set on the door card in Edit: click a point on the front view.</div>
      </div>
      {/* SEÇİLİ KULP: ad + Edit / kopyala / sil · NEREYE (kapsam kipi) · yerleştir (çift tıkla aynı) */}
      <div className="shrink-0 border-t border-[#e3dcd1] bg-[#f6f3ee] px-2 pt-2 pb-2.5 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-handle-put={cur?.id ?? 'none'}>
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12.5px] font-semibold text-stone-800" data-handle-cur>{cur ? cur.name : 'No model'}</span>
            <span className="block truncate text-[10.5px] text-stone-500 tabular-nums">{cur ? handleSummary(cur, accessoryModels) : 'takes the model off — nothing is drilled there'}</span>
          </span>
          {cur && <>
            <button type="button" className="yd-btn sec" title="Edit this handle: model, size, holes" data-handle-edit onClick={() => edit(clone(cur))}><Pencil size={13} strokeWidth={2.2} />Edit</button>
            <button type="button" className="yd-ib" title="Make a copy" data-handle-copy onClick={() => void duplicateHandle(cur.id)}><Copy size={15} strokeWidth={2} /></button>
            <button type="button" className="yd-ib" title={used.get(cur.id) ? 'Delete — the fronts that carry it lose their handle' : 'Delete this handle'} data-handle-delete onClick={() => void remove(cur)}><Trash2 size={15} strokeWidth={2} /></button>
          </>}
        </div>
        <div className={`${PANEL_LABEL} flex items-baseline gap-1.5`}><span>{cur ? 'Put it on' : 'Take the model off'}</span><span className="normal-case tracking-normal font-normal text-stone-400">double-click a handle</span></div>
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" data-handle-scopes={scope}>
          {HANDLE_SCOPES.map(sc => {
            const n = scopeN(sc), off = n === 0, on = scope === sc, ok = done === sc;
            return (
              <button key={sc} type="button" role="radio" aria-checked={on} disabled={off && !on} data-handle-scope={sc} title={off ? `${HANDLE_SCOPE_SUB[sc]} — nothing there now` : HANDLE_SCOPE_SUB[sc]} onClick={() => setScope(sc)}
                className={`hd-sc${on ? ' on' : ''}${ok ? ' ok' : ''}${sc === 'scene' ? ' col-span-2' : ''}`}>
                {ok && <Check size={13} strokeWidth={2.8} />}<span className="truncate">{HANDLE_SCOPE_LABEL[sc]}</span>
                <b>{n === null ? <MousePointerClick size={13} strokeWidth={2.2} /> : n}</b>
              </button>
            );
          })}
        </div>
        {paint ? (
          <div className="hd-arm" data-handle-armed={paint.scope}>
            <MousePointerClick size={14} strokeWidth={2.3} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{paint.scope === 'module' ? 'Click a module in the scene' : 'Click the fronts in the scene'}</span>
            <button type="button" onClick={stopPaint} title="Stop (Esc)" data-handle-stop>Stop</button>
          </div>
        ) : (
          <button type="button" className="hd-go" disabled={!byClick && !scopeN(scope)} data-handle-go onClick={() => void put(cur)}
            title={byClick ? `Then click ${scope === 'module' ? 'a module' : 'the fronts'} in the scene — same as double-clicking the handle` : `${HANDLE_SCOPE_SUB[scope]} — same as double-clicking the handle`}>
            {cur ? 'Put on' : 'Take off'}<ChevronRight size={14} strokeWidth={2.4} />
          </button>
        )}
      </div>
    </>
  );
  return (
    <div ref={rootRef} className="dp-root" data-handles-panel="" style={{
      position: 'absolute', top: 0, left: 0, bottom: chromeBottom, width: HDL_W, zIndex: open ? 37 : 34, pointerEvents: 'none',
      transform: open ? 'translateX(0)' : `translateX(-${HDL_W}px)`, transition: `transform ${PANEL_SLIDE}`,
    }}>
      <style>{PANEL_CSS}{HDL_CSS}</style>
      <div style={{
        position: 'relative', display: 'flex', flexDirection: 'column', height: '100%', background: P.bg, borderRight: `1px solid ${P.border}`, pointerEvents: 'auto',
        boxShadow: open ? '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)' : 'none', visibility: open ? 'visible' : 'hidden',
        transition: open ? undefined : 'visibility 0s linear 0.72s',
      }}>
        <DockBar icon={HDL_ICON} name={draft ? 'Handle' : picking ? 'New handle' : 'Handles'} note={draft || picking ? null : handles.length} title="Choose where below, then double-click a handle to put it on"
          onClose={draft || picking ? undefined : () => setHdlOpen(false)}>
          {draft ? <>
            <button className="yd-btn sec" onClick={() => void cancel()} title="Close without saving" data-handle-cancel><X size={13} strokeWidth={2.4} />Cancel</button>
            <button className="yd-btn pri" onClick={() => void save()} disabled={!canSave} title={canSave ? 'Save the handle to the catalog' : 'Load a model file first'} data-handle-save><Check size={14} strokeWidth={2.6} />Save</button>
          </> : picking ? <button className="yd-btn sec" onClick={() => setPicking(false)} title="Back to the catalog" data-handle-back><ArrowLeft size={13} strokeWidth={2.4} />Back</button>
            : handles.length ? <button className="yd-btn sec" onClick={() => { stopPaint(); setPicking(true); }} title="Add a handle: a sample shape, or your own DWG / STL model" data-handle-add><Plus size={13} strokeWidth={2.4} />New</button> : null}
        </DockBar>
        {open || was.current ? body : null}
      </div>
    </div>
  );
}

/* ───────── SAHNEDE TIKLAYARAK TAKMA ───────── */
/* Tuvalin üstünde (R3F içinde; Materials.MaterialPaintLayer ile aynı düzen): elde kulp varken (`store.handlePaint`) imlecin altındaki kapak bulunur
   (önündeki katı engeller). SOL TIK BIRAKILINCA takılır (5 px'ten çok sürüklenirse görünüm döndürmedir); ardından gelen click / çift tık yutulur →
   seçim ve düzenleme tetiklenmez. "module" kapsamında modülün herhangi bir parçasına tık bütün önlerine takar. */
export function HandlePaintLayer(): null {
  const gl = useThree(s => s.gl), camera = useThree(s => s.camera), scene = useThree(s => s.scene);
  const paint = useAppStore(s => s.handlePaint);
  const live = useRef({ camera, scene }); live.current = { camera, scene };
  useEffect(() => {
    if (!paint) return;
    const el = gl.domElement, rc = new THREE.Raycaster(), ndc = new THREE.Vector2();
    type Hit = { door: HandleDoor | null; bodyId: string; label: string };
    let raf = 0, last: PointerEvent | null = null, down: { x: number; y: number } | null = null, hover: Hit | null = null, eatClick = false, said: string | null = null;
    const hitAt = (e: { clientX: number; clientY: number }): Hit | null => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rc.setFromCamera(ndc, live.current.camera);
      for (const h of rc.intersectObjects(live.current.scene.children, true)) {
        if (!solidHit(h.object) || !inFocus(h.object)) continue;
        let id: string | null = null;
        for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (o.name?.startsWith('shape-')) { id = o.name.slice(6); break; }
        const t = id ? handleTargetOfShape(id) : null;
        if (t && (paint.scope === 'module' || t.door)) return t;
        if (occludes(h.object)) return null;   // kapak olmayan katı (yan panel, ayak …) arkasındaki kapağı örter
      }
      return null;
    };
    const status = () => {
      const st = useAppStore.getState(), h = paint.id ? st.handles.find(x => x.id === paint.id) : null, name = h?.name ?? 'No model';
      st.setSceneExStatus({
        label: `${name} · ${paint.scope === 'module' ? 'Module' : 'Fronts'}`, type: null,
        text: paint.scope === 'module' ? (paint.id ? 'Click a module to put the handle on all its fronts' : 'Click a module to take the handle model off') : paint.id ? 'Click a front to put the handle on' : 'Click a front to take the handle model off',
        note: said ?? hover?.label ?? null, keys: [{ k: 'Click', t: 'apply' }, { k: 'Esc', t: 'stop' }],
      });
    };
    const refresh = () => { el.style.cursor = hover ? 'pointer' : ''; status(); };
    const move = (e: PointerEvent) => {
      if (e.target !== el) { if (hover) { hover = null; refresh(); } return; }
      last = e;
      if (e.buttons || raf) return;   // görünüm döndürülürken arama yok
      raf = requestAnimationFrame(() => {
        raf = 0; if (!last) return;
        const t = hitAt(last), k = (x: Hit | null) => (x ? `${x.bodyId}|${x.door?.key ?? ''}|${x.door?.groupId ?? ''}` : '');
        if (k(t) !== k(hover)) { hover = t; said = null; refresh(); }
      });
    };
    const pdown = (e: PointerEvent) => { down = e.target === el && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const pup = (e: PointerEvent) => {
      const d = down; down = null;
      if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      const t = hitAt(e); if (!t) return;
      eatClick = true; setTimeout(() => { eatClick = false; }, 400);
      if (paint.scope === 'module') { void applyHandle('module', paint.id, t.bodyId).then(n => { said = `✓ ${n} front${n === 1 ? '' : 's'}`; status(); }); return; }
      if (!t.door) return;
      applyHandleToDoor(t.door, paint.id);
      said = !paint.id ? `✓ ${t.label} — model off` : t.door.spec?.n === 0 ? `${t.label} is set to 0 handles on its door card` : `✓ ${t.label}`;
      status();
    };
    const click = (e: MouseEvent) => { if (eatClick && e.target === el) { eatClick = false; e.stopPropagation(); e.preventDefault(); } };
    const eat = (e: MouseEvent) => { if (e.target === el && hitAt(e)) { e.stopPropagation(); e.preventDefault(); } };
    const L: Array<[string, EventListener]> = [['pointermove', move as EventListener], ['pointerdown', pdown as EventListener], ['pointerup', pup as EventListener],
      ['click', click as EventListener], ['dblclick', eat as EventListener]];
    for (const [n, f] of L) window.addEventListener(n, f, true);
    refresh();
    return () => {
      for (const [n, f] of L) window.removeEventListener(n, f, true);
      cancelAnimationFrame(raf);
      el.style.cursor = '';
      useAppStore.getState().setSceneExStatus(null);
    };
  }, [paint, gl]);
  return null;
}

/* ───────── KAPAK KARTI: kulp satırı (yer şemada seçilir) ───────── */
/** Kartın "Handles" satırı — modül yalnız VAR MI / KAÇ TANE / NEREDE'yi bilir: `0 1 2` (bölge seçiliyse yalnız o kapaklara; 0 = kulpsuz) + kilit
 *  (bütün noktalar). Yer şemadaki noktalardan seçilir. MODEL burada seçilmez: sol yuvadaki "Handles" sekmesinden takılır (satır yalnız adını yazar). */
function HandleDoorRow({ group, leafIds }: { group: DoorGroup; leafIds?: string[] }) {
  useStoreFields('shapes', 'handles', 'handlePlaces', 'doorGroups', 'accessoryModels');
  const doors = groupHandles(group);
  if (!doors.length) return null;
  const part = !!leafIds && leafIds.length > 0 && doors.some(d => !leafIds.includes(d.leafId)), mine = part ? doors.filter(d => leafIds!.includes(d.leafId)) : doors;
  const names = [...new Set(doors.filter(d => d.handle && d.n > 0).map(d => d.handle!.name))], total = doors.reduce((a, d) => a + d.spots.length, 0);
  const bad = doors.filter(d => d.handle && (d.error || d.spots.some(s => s.error))).length;
  // sayı düğmeleri seçili kapakların ortak sayısını gösterir (farklıysa hiçbiri basılı değil)
  const want = (d: HandleDoor): 0 | 1 | 2 => (d.spec?.n === 0 ? 0 : d.spec?.n === 2 ? 2 : 1), common = mine.length && mine.every(d => want(d) === want(mine[0])) ? want(mine[0]) : null;
  return (
    <div className="mb-1.5 h-[34px] rounded-[9px] pl-2 pr-1 flex items-center gap-1.5 bg-white ring-1 ring-[#e3ddd4]" data-handle-bar={group.id}>
      <Icon name="handle" size={16} className="shrink-0 text-stone-600" />
      <span className="yago-section shrink-0">Handles</span>
      <span className="min-w-0 flex-1 truncate text-[11.5px] text-stone-700 tabular-nums" data-handle-bar-text
        title={!total ? 'These fronts get no handle' : names.length ? `${names.join(' · ')} — click a point on the front view below to move a handle` : 'The place is set here; the model is put on from the Handles tab at the left'}>
        {!total ? <span className="text-stone-400">none</span> : <>{total} handle{total === 1 ? '' : 's'}{names.length ? <> · {names[0]}{names.length > 1 ? ` + ${names.length - 1}` : ''}</> : <span className="text-stone-400"> · no model yet</span>}</>}
      </span>
      {bad > 0 && <span className="shrink-0 h-[20px] px-1.5 rounded-full bg-red-50 text-red-700 text-[10.5px] font-semibold flex items-center" title="A handle does not fit at its point — pick another point or a smaller handle" data-handle-bar-bad>! {bad}</span>}
      <div className="shrink-0 flex items-center gap-0.5 p-0.5 rounded-[8px] bg-[#e6e0d7]" data-handle-count title={part ? 'How many handles on the selected fronts' : 'How many handles on each front'}>
        {([0, 1, 2] as const).map(n => <button key={n} type="button" aria-pressed={common === n} data-handle-n={n} onClick={e => { stop(e); setDoorHandleCount(group, part ? leafIds! : null, n); }}
          title={n === 0 ? 'No handle' : n === 1 ? 'One handle' : 'Two handles — click two points on the front view'}
          className={`w-[26px] h-[24px] rounded-[6px] text-[11.5px] font-bold tabular-nums transition-colors ${common === n ? 'bg-white text-[#c2410c] shadow-[0_1px_2px_rgba(40,30,20,0.18)]' : 'text-stone-600 hover:text-stone-900'}`}>{n}</button>)}
      </div>
      <button type="button" aria-pressed={!!group.handleAll} data-handle-all onClick={e => { stop(e); setGroupHandleAll(group.id, !group.handleAll); }}
        title={group.handleAll ? 'Every point is open — press to close the points at the hinge side again' : 'The points at the hinge side are closed — press to open every point'}
        className={`shrink-0 w-[28px] h-[28px] rounded-[7px] flex items-center justify-center transition-colors ${group.handleAll ? 'bg-[#fff7f0] text-[#c2410c] ring-[1.5px] ring-[#ea580c]' : 'bg-white text-stone-500 ring-1 ring-[#ddd6cb] hover:text-stone-800'}`}>
        {group.handleAll ? <Unlock size={13} strokeWidth={2.2} /> : <Lock size={13} strokeWidth={2.2} />}</button>
    </div>
  );
}
