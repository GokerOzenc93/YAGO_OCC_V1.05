import React, { useRef, useState, useEffect, useMemo } from 'react';
import { Lock, Pin, Unlock } from 'lucide-react';
import * as THREE from 'three';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import {
  round1, localBboxOf, axisDirToVec, largestFaceNormal, isFlatNormal, clipPolyToConvex, polyArea, getFacesAndGroups, swingPoints, SWING_APEX,
} from './Geometry';
import { UI_FONT } from './Ui';
import {
  type DoorType, type BackPlacement, type Shape, type CavityBox, type PanelGroup, type DoorAlign, type DoorGroup, type BackGroup, type BackEdgeRel,
} from '../store';
import {
  passiveGapIndex, memberThicknessesOf, groupFacing, panelStarts, traceMaskLoops, boxSpan, gapMode, type EdgeKey, type SolvedNode, treeLeaves,
  type SplitOf, findParent,
} from './PanelGroupService';
import {
  type DoorNodeSolved, type DoorCut, type DoorNearPanel, type DoorEdgeKey, type EdgeOverlayMode, edgeGapsOf, solveDoorTree, applyDoorCuts,
  doorMemberRects, doorEmptyRects, doorCutBands, findSolvedNode, doorJoints, type DoorJoint, JOINT_NEAR, jointOverlayState, canSplitDoorAtPanel, doorCutOutline,
  passiveSizeIndex, doorSizeMode, doorLeafAxis, DOOR_TYPE_LABEL, doorJointParts,
} from './DoorService';
import {
  type BackNodeSolved, type BackSolution, type BackCut, type BackNearPanel, type BackEdgeKey, findBackNode, backPieceOf, backLeaves,
  findSolvedBackNode, edgeRelOf, backCutBands, canSplitBackAtPanel, backJointRelOf, backCutOutline, backSizeBoundByJoint, passiveBackSizeIndex,
  backSizeMode, backGrooveClearOverridden, backGrooveClearOf, BACK_REL_LABEL, BACK_TYPE_LABEL,
} from './BackService';
import type { DrawerSideRect, DrawerSideScene } from './DrawerService';

/* PANEL ŞEMALARI — 1) şema kiti · 2) panel önizlemesi + raf / dikme şeması · 3) kapak / arkalık ortak çekirdeği · 4) kapak · 5) arkalık ·
   6) çekmece yan görünüşü (kapak kartında çekmece yerleştirirken ön görünüşün döndüğü kesit). */

// ════════════════════════════════════════════════════ 1. ŞEMA KİTİ ════════════════════════════════════════════════════
/* ŞEMA KİTİ — görsel dil (pill / kilit / rozet), kancalar, tip ikonları, kapak açılım çizimi. */

export const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

export type Pt = { x: number; y: number };
/** Ondalık giriş: virgül de kabul edilir. */
export const parseNum = (s: string) => parseFloat(s.replace(',', '.'));
export const fmt1 = (v: number) => String(round1(v));

/* ───────────── ŞEMA GÖRSEL DİLİ ───────────── */

/* Önizleme yazı ölçeği — kapak / arkalık / raf-dikme şemaları ve panel önizlemesi aynı ölçek. */
export const schemFs = (w: number) => Math.max(10.5, Math.min(14, w * 0.0285));
export const schemFsT = (fs: number) => Math.max(9.5, fs * 0.88);
/** Bant rozetleri (Full / Half / Split here / Groove / In …). */
export const chipFs = (fsT: number) => fsT * 0.86;
/* Rozet dili: beyaz = seçenek, koyu taş = açık / seçili, turuncu çerçeve = seçili parçayı değiştirir, kırmızı = kaldır. */
/* Önizleme dili: düz kâğıt zemin, gölgesiz düz parçalar, ince ölçü çizgileri; turuncu yalnız seçim (gradyan id'leri korunur). */
export const CHIP = {
  base: { fill: '#ffffff', stroke: '#d3ccc2', text: '#57534e' },
  on: { fill: '#292524', stroke: '#292524', text: '#ffffff' },
  accent: { fill: '#fff4ec', stroke: '#ea580c', text: '#c2410c' },
  danger: { fill: '#fef2f2', stroke: '#ef4444', text: '#b91c1c' },
} as const;
export type ChipTone = { fill: string; stroke: string; text: string };
export const CHIP_SHADOW = 'none';
export const pillSize = (txt: string, fs: number) => ({ pw: Math.max(txt.length * fs * 0.6 + 10, 26), ph: fs + 6 });
export const DIM_LINE = '#9a928a';
export const DIM_EXT = '#d3ccc2';
export const SOFT = {
  area: '#ffffff', areaStroke: '#ddd7ce',
  part0: '#f0ebe3', part1: '#f0ebe3', partStroke: '#a69d91',
  sel0: '#f7efe5', sel1: '#f7efe5', selStroke: '#d9a57a',
  on0: '#fdeadb', on1: '#fdeadb', onStroke: '#ea580c',
  label: '#8f877c', shadow: 'none',
  pillStroke: '#ddd7ce', pillShadow: 'none',
};
export const PREVIEW_BG = '#faf8f5';
export const PREVIEW_FRAME = 'relative rounded-[9px] ring-1 ring-[#e3ddd4] overflow-hidden';
export const PREVIEW_HEIGHT = 500;
export const SCHEMATIC_CSS = [
  '.yago-gap .lockbtn{transition:transform .12s;transform-box:fill-box;transform-origin:center}.yago-gap .lockbtn:hover{transform:scale(1.12)}',
  '.yago-band .chip{opacity:0;transition:opacity .15s}.yago-band.on .chip,.yago-band:hover .chip{opacity:1}',
  '.yago-band .hit{transition:fill .12s}.yago-band:hover .hit{fill:rgba(234,88,12,0.10)}.yago-band.pnl:hover .hit{fill:transparent}',
  '.yago-band .hov{opacity:0;transition:opacity .12s;pointer-events:none}.yago-band:hover .hov{opacity:1}',
  '@keyframes yagoHintPulse{0%,100%{opacity:1}50%{opacity:.45}}.yago-hint-pulse{animation:yagoHintPulse 1.1s ease-in-out infinite}',
  '.yago-badge .chip rect{transition:stroke-width .12s,filter .12s}.yago-badge:hover .chip rect{stroke-width:1.6;filter:brightness(.96)}',
  '.yago-side-pick{cursor:pointer}.yago-side-pick:hover{filter:brightness(.95)}',
].join('');

export function DimArrows({ a, b, asz, color }: { a: Pt; b: Pt; asz: number; color: string }) {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L, px = -uy, py = ux;
  const k = 0.42, f = (n: number) => n.toFixed(1);
  const head = (x: number, y: number, sx: number, sy: number) =>
    `M${f(x + sx * asz + px * asz * k)},${f(y + sy * asz + py * asz * k)} L${f(x)},${f(y)} L${f(x + sx * asz - px * asz * k)},${f(y + sy * asz - py * asz * k)}`;
  return (
    <>
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={0.8} />
      <path d={`${head(a.x, a.y, ux, uy)} ${head(b.x, b.y, -ux, -uy)}`} fill="none" stroke={color} strokeWidth={0.9}
        strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
}
export function DimPill({ cx, cy, txt, fs, fill = '#ffffff', stroke = SOFT.pillStroke, strokeWidth = 0.7, color = '#57534e', hideText, onClick, title }: {
  cx: number; cy: number; txt: string; fs: number; fill?: string; stroke?: string; strokeWidth?: number; color?: string;
  hideText?: boolean; onClick?: (e: React.MouseEvent) => void; title?: string;
}) {
  const { pw, ph } = pillSize(txt, fs);
  return (
    <>
      <rect x={cx - pw / 2} y={cy - ph / 2} width={pw} height={ph} rx={ph / 2} fill={fill} stroke={stroke} strokeWidth={strokeWidth}
        style={{ filter: SOFT.pillShadow, ...(onClick ? { cursor: 'text' } : {}) }} onClick={onClick}>{title && <title>{title}</title>}</rect>
      {!hideText && (
        <text x={cx} y={cy + fs * 0.36} textAnchor="middle" fontSize={fs} fontWeight={600} fill={color} fontFamily={UI_FONT}
          style={{ fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' }}>{txt}</text>
      )}
    </>
  );
}
/** Pasif ölçü (diğerleri pinli/kilitli, kalanı toplar): girilemez, rozetsiz. */
export const PassivePill = (p: { cx: number; cy: number; txt: string; fs: number; title: string }) => (
  <DimPill {...p} fill="#f5f3ef" stroke="#d6cfc3" strokeWidth={0.9} color="#a8a29e" hideText={false} />
);
export const LOCK_R = 9;
/* Kilit rozeti pill'in ucuna 2px biner → hangi ölçüye ait olduğu belli olur. */
export const LOCK_OFF = LOCK_R - 2;
export const LOCK_EXT = LOCK_OFF + LOCK_R + 2;
/** `holdIcon`: ölçünün 'tut' modu — girilmiş değer raptiye ikonuyla gösterilir. */
export function LockBadge({ cx, cy, locked, edited, onClick, title, holdIcon }: {
  cx: number; cy: number; locked: boolean; edited?: boolean; onClick: () => void; title?: string; holdIcon?: boolean;
}) {
  const fill = locked ? '#ea580c' : edited ? '#fff7ed' : '#ffffff';
  const stroke = locked ? '#c2410c' : edited ? '#f59e0b' : '#d6cfc3';
  const ico = locked ? '#ffffff' : edited ? '#9a3412' : '#8c8378';
  const sz = 10, at = { x: cx - sz / 2, y: cy - sz / 2, size: sz, color: ico };
  return (
    <g className="lockbtn" style={{ cursor: 'pointer' }} onClick={e => { e.stopPropagation(); onClick(); }}>
      <circle cx={cx} cy={cy} r={LOCK_R} fill={fill} stroke={stroke} strokeWidth={locked ? 1 : 0.9} style={{ filter: SOFT.pillShadow }} />
      {locked ? <Lock {...at} strokeWidth={2.4} /> : edited && holdIcon ? <Pin {...at} strokeWidth={2.3} /> : <Unlock {...at} strokeWidth={2.1} />}
      <title>{title ?? (locked ? 'Locked — stays fixed on resize. Click to unlock (follows resize)'
        : edited ? 'Entered value — click to lock it (stays fixed on resize)' : 'Click to lock (stays fixed on resize)')}</title>
    </g>
  );
}
/** Şema rozeti (CHIP tonlarıyla). `rot` verilirse (derece) rozet kendi merkezinde döner. */
export function Chip({ cx, cy, txt, fs, tone, rot, className }: {
  cx: number; cy: number; txt: string; fs: number; tone: ChipTone; rot?: number | string; className?: string;
}) {
  const { pw, ph } = pillSize(txt, fs);
  return (
    <g className={className} transform={rot ? `rotate(${rot} ${cx} ${cy})` : undefined}>
      <rect x={cx - pw / 2} y={cy - ph / 2} width={pw} height={ph} rx={ph / 2} fill={tone.fill} stroke={tone.stroke} strokeWidth={0.8} />
      <text x={cx} y={cy + fs * 0.36} textAnchor="middle" fontSize={fs} fontWeight={600} letterSpacing="0.02em" fill={tone.text}
        fontFamily={UI_FONT}>{txt}</text>
    </g>
  );
}
/** Dikey gradyan (üst → alt). */
export const VGrad = ({ id, from, to }: { id: string; from: string; to: string }) => (
  <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={from} /><stop offset="1" stopColor={to} /></linearGradient>
);
/** Parça gradyanları — her SVG kendi id'siyle bir kez tanımlar (aynı sayfada id çakışmasın). */
export function SoftDefs({ id }: { id: string }) {
  return (
    <defs>
      <VGrad id={`${id}-part`} from={SOFT.part0} to={SOFT.part1} />
      <VGrad id={`${id}-on`} from={SOFT.on0} to={SOFT.on1} />
    </defs>
  );
}
/** SVG id'si için grup id'sinden güvenli önek. */
export const svgId = (prefix: string, id: string) => `${prefix}-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;

/* ───────────── ŞEMA KANCALARI ───────────── */

/** Kabın genişliği (ResizeObserver). */
export function useElementWidth(initial = 300) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(es => { const w = es[0].contentRect.width; if (w > 0) setWidth(Math.round(w)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}
/** Şema değer düzenleme oturumu: başta kayıt alınır (onBegin), Esc kaydı geri yükler (onCancel) ve sonraki blur onayını iptal eder. */
export function useEditSession<E>(onBegin?: () => unknown, onCancel?: (snap: unknown) => void) {
  const [editing, setEditing] = useState<E | null>(null);
  const snapRef = useRef<unknown>(undefined);
  const cancelledRef = useRef(false);
  return {
    editing, setEditing,
    begin: (e: E) => { snapRef.current = onBegin?.(); cancelledRef.current = false; setEditing(e); },
    cancel: () => { cancelledRef.current = true; onCancel?.(snapRef.current); setEditing(null); },
    /** Esc sonrası gelen blur mu? (true → onay yapılmaz) */
    wasCancelled: () => { if (!cancelledRef.current) return false; cancelledRef.current = false; return true; },
    /** Geçersiz giriş: canlı önizleme kayda geri alınır. */
    revert: () => onCancel?.(snapRef.current),
  };
}
/** Pill'in üzerinde açılan değer kutusu: Enter / blur onaylar, Esc iptal eder. */
export function PillEditInput({ at, fs, value, onChange, onCommit, onCancel }: {
  at: { cx: number; cy: number; pw: number; ph: number }; fs: number; value: string;
  onChange: (v: string) => void; onCommit: () => void; onCancel: () => void;
}) {
  return (
    <input autoFocus type="text" inputMode="decimal" value={value}
      onChange={e => onChange(e.target.value)}
      onBlur={onCommit}
      onKeyDown={e => { if (e.key === 'Enter') onCommit(); if (e.key === 'Escape') onCancel(); }}
      onClick={stop}
      style={{
        position: 'absolute', left: at.cx - at.pw / 2 - 4, top: at.cy - at.ph / 2 - 2, width: at.pw + 8, height: at.ph + 4, textAlign: 'center',
        fontFamily: UI_FONT, fontSize: fs, fontWeight: 600, color: '#1c1917', fontVariantNumeric: 'tabular-nums',
        background: '#fff', border: '1px solid #f97316', borderRadius: 99, outline: 'none', boxShadow: '0 0 0 2px rgba(249,115,22,0.12)', padding: 0,
      }} />
  );
}

/* Açılış işareti: menteşe kenarının köşelerinden KULP kenarının ortasına kesikli çizgi; sivri uç kulp tarafı (Geometry.SWING_APEX). */
export type Hinge = 'L' | 'R' | 'T' | 'B';
const APEX_SIDE: Record<Hinge, Hinge> = SWING_APEX === 'handle' ? { L: 'R', R: 'L', T: 'B', B: 'T' } : { L: 'L', R: 'R', T: 'T', B: 'B' };
const vPath = (...v: number[]) => { const s = v.map(n => n.toFixed(1)); return `M${s[0]},${s[1]} L${s[2]},${s[3]} L${s[4]},${s[5]}`; };
export const swingPath = (x0: number, y0: number, x1: number, y1: number, hinge: Hinge) => {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, h = APEX_SIDE[hinge];   // h = tepenin durduğu kenar
  return h === 'L' ? vPath(x1, y0, x0, cy, x1, y1) : h === 'R' ? vPath(x0, y0, x1, cy, x0, y1)
    : h === 'T' ? vPath(x0, y1, cx, y0, x1, y1) : vPath(x0, y0, cx, y1, x1, y0);
};
const HINGE_DIR: Record<Hinge, Pt> = { L: { x: -1, y: 0 }, R: { x: 1, y: 0 }, T: { x: 0, y: -1 }, B: { x: 0, y: 1 } };
/** Çokgen kapakta açılış işareti (Geometry.swingPoints). */
export const swingPathPoly = (pts: Pt[], h: Hinge, ins: number): string | null => {
  const s = swingPoints(pts, HINGE_DIR[h], ins);
  return s ? vPath(s[0].x, s[0].y, s[1].x, s[1].y, s[2].x, s[2].y) : null;
};
/** Kanat sırası: double sol→sağ (bakan kişiye göre), fold üst→alt. */
const LEAF_HINGES: Partial<Record<DoorType, Hinge[]>> = { left: ['L'], right: ['R'], up: ['T'], down: ['B'], double: ['L', 'R'], fold: ['T', 'T'] };
export const leafHinges = (t: DoorType): Hinge[] => LEAF_HINGES[t] ?? [];

export type Kids = { children: React.ReactNode };
type TypeIconProps = { size?: number; strokeWidth?: number };
/** Tip ikonlarının ortak 20×16 çerçevesi. */
const TypeSvg = ({ size, strokeWidth, children }: Kids & { size: number; strokeWidth: number }) => (
  <svg width={size * 20 / 16} height={size} viewBox="0 0 20 16" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin="round"
    strokeLinecap="round" style={{ flexShrink: 0, display: 'block' }} aria-hidden>{children}</svg>
);
export function DoorTypeIcon({ type, size = 14, strokeWidth = 1.25 }: TypeIconProps & { type: DoorType }) {
  const W = 20, H = 16, p = 1, g = 1.2, hinges = leafHinges(type);
  const leaves: Array<[number, number, number, number]> =
    type === 'double' ? [[p, p, W / 2 - g / 2, H - p], [W / 2 + g / 2, p, W - p, H - p]]
      : type === 'fold' ? [[p, p, W - p, H / 2 - g / 2], [p, H / 2 + g / 2, W - p, H - p]]
        : [[p, p, W - p, H - p]];
  return (
    <TypeSvg size={size} strokeWidth={strokeWidth}>
      {leaves.map(([x0, y0, x1, y1], i) => (
        <g key={i}>
          {/* boş bölme: kesik çizgili çerçeve (yerinde panel yok) · yönsüz kapak: yalnız dolu levha */}
          <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={0.6} {...(type === 'empty' ? { strokeDasharray: '2 1.6' } : type === 'plain' ? { fill: 'currentColor', fillOpacity: 0.16 } : {})} />
          {hinges[i] && <path d={swingPath(x0 + 1.6, y0 + 1.6, x1 - 1.6, y1 - 1.6, hinges[i])} strokeDasharray="1.8 1.3" strokeWidth={strokeWidth * 0.85} />}
        </g>
      ))}
      {type === 'drawer' && <line x1={W / 2 - 3.5} y1={H / 2 - 1.5} x2={W / 2 + 3.5} y2={H / 2 - 1.5} strokeWidth={strokeWidth * 1.5} />}
      {type === 'fixed' && [[4, 4], [W - 4, 4], [4, H - 4], [W - 4, H - 4]]
        .map(([x, y], i) => <circle key={i} cx={x} cy={y} r={0.9} fill="currentColor" stroke="none" />)}
    </TypeSvg>
  );
}

/* ───────── KART RESİMLERİ (kapak kartı): tipi / bölmeyi / araya konan paneli İLK BAKIŞTA anlatan küçük çizimler ─────────
   Hepsi `currentColor` ile çizilir (seçili kartta beyaz); yalnız "araya eklenen panel" vurgu rengindedir. */
const ART = { fill: 0.12, sw: 1.25 };
/** Kapak / çekmece tipi (32 × 24): levha(lar) hafif dolu · kesikli açılış işareti (sivri uç menteşede) · menteşe çentikleri · kulp.
 *  Çekmece: yatay kulp · sabit: dört vida · yönsüz: yalnız levha · boş: kesik çizgili çerçeve, içi boş. */
export function DoorTypeArt({ type, height = 24 }: { type: DoorType; height?: number }) {
  const W = 32, H = 24, p = 1.5, g = 1.6, hinges = leafHinges(type), sw = ART.sw;
  const leaves: Array<[number, number, number, number]> =
    type === 'double' ? [[p, p, W / 2 - g / 2, H - p], [W / 2 + g / 2, p, W - p, H - p]]
      : type === 'fold' ? [[p, p, W - p, H / 2 - g / 2], [p, H / 2 + g / 2, W - p, H - p]]
        : [[p, p, W - p, H - p]];
  // kulp: menteşenin karşı kenarında kısa kalın çizgi · menteşe: menteşe kenarında iki dolu çentik
  const handle = (x0: number, y0: number, x1: number, y1: number, h: Hinge) => {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, k = 2.6, d = 3.1;
    return h === 'L' ? [x1 - d, cy - k, x1 - d, cy + k] : h === 'R' ? [x0 + d, cy - k, x0 + d, cy + k] : h === 'T' ? [cx - k, y1 - d, cx + k, y1 - d] : [cx - k, y0 + d, cx + k, y0 + d];
  };
  const ticks = (x0: number, y0: number, x1: number, y1: number, h: Hinge): Array<[number, number, number, number]> => {
    const a = 3.4, t = 1.5, l = 2.8;
    return h === 'L' ? [[x0 - t / 2, y0 + a, t, l], [x0 - t / 2, y1 - a - l, t, l]] : h === 'R' ? [[x1 - t / 2, y0 + a, t, l], [x1 - t / 2, y1 - a - l, t, l]]
      : h === 'T' ? [[x0 + a + 1, y0 - t / 2, l, t], [x1 - a - 1 - l, y0 - t / 2, l, t]] : [[x0 + a + 1, y1 - t / 2, l, t], [x1 - a - 1 - l, y1 - t / 2, l, t]];
  };
  return (
    <svg width={height * W / H} height={height} viewBox={`0 0 ${W} ${H}`} fill="none" stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" strokeLinecap="round"
      style={{ flexShrink: 0, display: 'block' }} aria-hidden>
      {leaves.map(([x0, y0, x1, y1], i) => {
        const h = hinges[i], hd = h && !(type === 'fold' && i === 0) ? handle(x0, y0, x1, y1, h) : null;   // katlanırda kulp yalnız alt kanatta
        return (
          <g key={i}>
            <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={1} {...(type === 'empty' ? { strokeDasharray: '2.6 2.2' } : { fill: 'currentColor', fillOpacity: ART.fill })} />
            {h && <path d={swingPath(x0 + 2.2, y0 + 2.2, x1 - 2.2, y1 - 2.2, h)} strokeDasharray="2 1.7" strokeWidth={sw * 0.75} opacity={0.75} />}
            {h && ticks(x0, y0, x1, y1, h).map(([x, y, w, hh], k) => <rect key={k} x={x} y={y} width={w} height={hh} rx={0.4} fill="currentColor" stroke="none" />)}
            {hd && <line x1={hd[0]} y1={hd[1]} x2={hd[2]} y2={hd[3]} strokeWidth={sw * 1.7} />}
          </g>
        );
      })}
      {type === 'drawer' && <line x1={W / 2 - 5} y1={H / 2 - 2.5} x2={W / 2 + 5} y2={H / 2 - 2.5} strokeWidth={sw * 1.7} />}
      {type === 'fixed' && [[5.2, 5.2], [W - 5.2, 5.2], [5.2, H - 5.2], [W - 5.2, H - 5.2]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.15} fill="currentColor" stroke="none" />)}
    </svg>
  );
}
/** Bölme resmi (26 × 20): alan `count` parçaya bölünmüş — 'u' yan yana (dikey çizgiler), 'v' üst üste (yatay çizgiler). Sayı arttıkça çizgi artar
 *  (en çok 6 parça çizilir). `mark` = hedef ölçü kipi: tek parçanın genişliği / yüksekliği ok ile gösterilir. */
export function SplitArt({ axis, count, mark = false, height = 20, accent = false }: { axis: 'u' | 'v'; count: number; mark?: boolean; height?: number; /** kesim çizgileri turuncu + kalın (büyük bölme kartı) */ accent?: boolean }) {
  const W = 26, H = 20, p = 1.5, n = Math.max(1, Math.min(6, Math.round(count))), u = axis === 'u', L = (u ? W : H) - 2 * p;
  const at = (i: number) => (mark && i === 1 ? p + L * 0.64 : p + (L * i) / n);   // ölçü kipinde ilk parça geniş çizilir: ok sığsın
  return (
    <svg width={height * W / H} height={height} viewBox={`0 0 ${W} ${H}`} fill="none" stroke="currentColor" strokeWidth={ART.sw} strokeLinejoin="round" strokeLinecap="round"
      style={{ flexShrink: 0, display: 'block' }} aria-hidden>
      <rect x={p} y={p} width={W - 2 * p} height={H - 2 * p} rx={1} fill="currentColor" fillOpacity={ART.fill} />
      <g {...(accent ? { stroke: '#ea580c', strokeWidth: ART.sw * 1.35 } : {})}>
        {Array.from({ length: n - 1 }, (_, i) => (u ? <line key={i} x1={at(i + 1)} y1={p - (accent ? 1 : 0)} x2={at(i + 1)} y2={H - p + (accent ? 1 : 0)} />
          : <line key={i} x1={p - (accent ? 1 : 0)} y1={at(i + 1)} x2={W - p + (accent ? 1 : 0)} y2={at(i + 1)} />))}
      </g>
      {mark && (u
        ? <path d={`M${at(0) + 2} ${H / 2}H${at(1) - 2}M${at(0) + 3.6} ${H / 2 - 1.6}l-1.6 1.6 1.6 1.6M${at(1) - 3.6} ${H / 2 - 1.6}l1.6 1.6-1.6 1.6`} strokeWidth={ART.sw * 0.8} />
        : <path d={`M${W / 2} ${at(0) + 2}V${at(1) - 2}M${W / 2 - 1.6} ${at(0) + 3.6}l1.6-1.6 1.6 1.6M${W / 2 - 1.6} ${at(1) - 3.6}l1.6 1.6 1.6-1.6`} strokeWidth={ART.sw * 0.8} />)}
    </svg>
  );
}
/* ───────── İÇ ÇEKMECE BÖLMESİ resimleri (Assembly › Inner drawers sihirbazı) ─────────
   BayArt = ayarı CANLI gösteren önizleme: solda ÜSTTEN KESİT (dolabın yanları, açık kapak + menteşe, dikme, kapama, çekmece önü ve kasası —
   derinliğin yalnız ön kısmı, arkası kırık çizgiyle kesilir), sağda ÖNDEN görünüş (dikmeler, ilave kabinin üstü / altı, çekmece önleri).
   Ölçüler mm; `left` / `right` = ÖNDEN bakışa göre dikme olan yanlar. Menteşe payı (dikmenin iç yüzü ↔ yan panel) 25 mm'den azsa kırmızı. */
export interface BayArtCfg {
  mode: 'left' | 'right' | 'both' | 'cabinet'; recess: number; gap: number; backShort: number; thickness: number; filler: 'none' | 'between' | 'front'; fillerShape: 'flat' | 'L';
  fillerRecess: number; fillerReturn: number; fillerReturnAt: 'side' | 'upright'; gapTop: number; gapBottom: number; count: number;
}
/** İlave kabinin parçaları (DrawerService.bayCabinetParts) — önden ve yandan görünüş bunları çizer. */
export interface BayArtCab { parts: Array<{ key: string; orient: 'shelf' | 'cross' | 'side'; x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }>; yLo: number; yHi: number }
/** Seçilen ray + kasayla gelecek çekmece (DrawerService.bayDrawerEstimate + A): yan görünüşte ray ve kasa ölçüsüyle çizilir. */
export interface BayArtDrawer { length: number | null; boxDepth: number | null; boxH: number; lift: number; setback: number; railH: number; gap: number }
const BAY = { panel: '#e9e2d6', panelLine: '#958a7c', part: '#ffd3b3', partLine: '#ea580c', filler: '#fff1e6', front: '#d6cdbf', frontLine: '#7d7366', box: '#a39889', hinge: '#6b7280', bad: '#dc2626', dim: '#c2410c' };
export const BAY_HINGE_NEED = 25;
/** Çizimin ÜZERİNDE düzenlenen ölçüler (değer kutusu çizimde, ölçtüğü yerin yanında — çekmece panelindeki A / B kutuları gibi). */
export type BayPillKey = 'gap' | 'thickness' | 'recess' | 'fillerRecess' | 'fillerReturn' | 'backShort' | 'gapTop' | 'gapBottom';
export function BayArt({ w, h, depth, cfg, cabinet, drawer, left, right, hinge, width, pill, onSide }: {
  /** hacmin genişliği · yüksekliği · derinliği */ w: number; h: number; depth: number; cfg: BayArtCfg; cabinet: BayArtCab | null; drawer: BayArtDrawer | null; left: boolean; right: boolean;
  /** öndeki kapağın menteşe yanı (bilinmiyorsa dikme olan yanlar) */ hinge: 'left' | 'right' | 'both' | null; width: number;
  /** değer kutusu (verilirse ölçüler çizimin üzerinde düzenlenir; düz yazı yerine kutu çizilir) */ pill?: (key: BayPillKey) => React.ReactNode;
  /** dikmeye / boş yana tık: o yana dikme ekle ya da kaldır (ilave kabinde yok) */ onSide?: (left: boolean) => void;
}) {
  const T = 18, t = cfg.thickness, G = cfg.gap, cab = cfg.mode === 'cabinet', ff = cfg.filler === 'front', zu = cfg.recess + (ff ? t : 0);
  const planW = Math.round(width * 0.66), frontW = width - planW - 10, DSHOW = Math.min(depth, 250), DOOR = 105;
  const k = (planW - 8) / (w + 2 * T), H = Math.round((DSHOW + DOOR + 26) * k) + 6;
  const X = (x: number) => 4 + (x + T) * k, Y = (z: number) => 3 + (DSHOW - z) * k + 12 * k;   // z = önden içeri (0 = hacmin önü); ön aşağıda
  const R = (x0: number, x1: number, z0: number, z1: number, more: React.SVGProps<SVGRectElement>) =>
    <rect x={X(Math.min(x0, x1))} y={Y(Math.max(z0, z1))} width={Math.max(0.6, Math.abs(x1 - x0) * k)} height={Math.max(0.6, Math.abs(z1 - z0) * k)} {...more} />;
  const openL = left ? G + t : 0, openR = w - (right ? G + t : 0), clearL = openL, clearR = w - openR;
  const hl = hinge === 'left' || hinge === 'both' || (hinge == null && left), hr = hinge === 'right' || hinge === 'both' || (hinge == null && right);
  const badL = hl && clearL < BAY_HINGE_NEED, badR = hr && clearR < BAY_HINGE_NEED;
  const fb = ff ? cfg.recess : cfg.recess + cfg.fillerRecess;   // kapamanın ön yüzü
  const rz = ff ? zu : fb + t, rx = cfg.fillerReturnAt === 'upright' ? Math.max(0, G - t) : 0;   // L dönüşü: düz parçanın arkasında, yan panele ya da dikmeye yaslı
  const strip = cfg.filler !== 'none' && (ff || G >= 6), ret = cfg.filler !== 'none' && cfg.fillerShape === 'L' && G >= t + 2;
  const side = (L: boolean) => {
    const wall = L ? 0 : w, s = L ? 1 : -1, on = L ? left : right, hg = L ? hl : hr, bad = L ? badL : badR, x = (v: number) => wall + s * v;
    return (
      <g key={L ? 'L' : 'R'}>
        {/* dolabın yanı */}
        {R(x(-T), x(0), 0, DSHOW, { fill: BAY.panel, stroke: BAY.panelLine, strokeWidth: 0.8 })}
        {/* açık kapak (menteşeli yanda): 90° açık, iç yüzü açıklığa biraz girer; menteşe gövdesi yan panelin iç yüzünde */}
        {hg && <>
          {R(x(-T + 3), x(3), -DOOR, -3, { fill: '#f4efe7', stroke: BAY.panelLine, strokeWidth: 0.8, rx: 1 })}
          {R(x(0), x(14), 4, 62, { fill: bad ? '#fecaca' : '#d9dde3', stroke: bad ? BAY.bad : BAY.hinge, strokeWidth: 0.8, rx: 1.2 })}
          <path d={`M${X(x(3))} ${Y(-3)} Q${X(x(BAY_HINGE_NEED))} ${Y(-3)} ${X(x(BAY_HINGE_NEED))} ${Y(18)}`} fill="none" stroke={bad ? BAY.bad : BAY.hinge} strokeWidth={0.7} strokeDasharray="2 1.6" />
        </>}
        {on && <>
          {/* dikme */}
          {R(x(G), x(G + t), zu, DSHOW + 4, { fill: BAY.part, stroke: BAY.partLine, strokeWidth: 0.9, 'data-bay-upright': L ? 'left' : 'right' } as React.SVGProps<SVGRectElement>)}
          {/* kapama + L dönüşü */}
          {strip && R(x(0), x(ff ? G + t : G), fb, fb + t, { fill: BAY.filler, stroke: BAY.partLine, strokeWidth: 0.9 })}
          {ret && R(x(rx), x(rx + t), rz, rz + cfg.fillerReturn, { fill: BAY.filler, stroke: BAY.partLine, strokeWidth: 0.9, 'data-bay-return': cfg.fillerReturnAt } as React.SVGProps<SVGRectElement>)}
          {/* boşluk ölçüsü (kutu yoksa düz yazı) */}
          {!pill && G * k > 13 && <text x={X(x(G / 2))} y={Y(DSHOW * 0.62)} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={BAY.dim} style={NUM_TXT}>{fmt1(G)}</text>}
        </>}
      </g>
    );
  };
  /** Tıklanan katman (çekmece kasasının çizgisinin ÜSTÜNDE): boş yanda "dikme ekle" hayaleti, dikmenin üstünde "kaldır" alanı. */
  const hit = (L: boolean) => {
    const wall = L ? 0 : w, s = L ? 1 : -1, on = L ? left : right, x = (v: number) => wall + s * v;
    const canToggle = !!onSide && !cab && (on ? left && right : true);
    return (
      <g key={L ? 'hL' : 'hR'}>
        {/* boş yan: dikme eklenebilir (kesik hayalet + artı) */}
        {!on && canToggle && <g data-bay-add={L ? 'left' : 'right'} style={{ cursor: 'pointer' }} onClick={e => { e.stopPropagation(); onSide!(L); }}>
          <title>Add an upright on this side</title>
          {R(x(G), x(G + t), zu, DSHOW + 4, { fill: 'rgba(234,88,12,0.06)', stroke: BAY.partLine, strokeWidth: 0.9, strokeDasharray: '3 2.4' })}
          <circle cx={X(x(G + t / 2))} cy={Y(DSHOW * 0.5)} r={8} fill="#fff" stroke={BAY.partLine} strokeWidth={1} />
          <path d={`M${X(x(G + t / 2)) - 3.6} ${Y(DSHOW * 0.5)}h7.2M${X(x(G + t / 2))} ${Y(DSHOW * 0.5) - 3.6}v7.2`} stroke={BAY.partLine} strokeWidth={1.5} strokeLinecap="round" />
        </g>}
        {/* dikmeye tık: kaldır (öteki yanda da dikme varken) */}
        {on && canToggle && <g data-bay-drop={L ? 'left' : 'right'} style={{ cursor: 'pointer' }} onClick={e => { e.stopPropagation(); onSide!(L); }}>
          <title>Remove this upright</title>
          {R(x(G) - s * 3, x(G + t) + s * 3, zu, DSHOW + 4, { fill: 'transparent', stroke: 'none' })}
        </g>}
      </g>
    );
  };
  // önden görünüş
  const fk = Math.min((frontW - 6) / (w + 2 * T), (H - 22) / (h + 2 * T)), fx0 = planW + 10 + (frontW - (w + 2 * T) * fk) / 2, fy0 = 6 + ((H - 22) - (h + 2 * T) * fk) / 2;
  const FX = (x: number) => fx0 + (x + T) * fk, FY = (y: number) => fy0 + (h + T - y) * fk;
  const FR = (x0: number, x1: number, y0: number, y1: number, more: React.SVGProps<SVGRectElement>) =>
    <rect x={FX(x0)} y={FY(y1)} width={Math.max(0.6, (x1 - x0) * fk)} height={Math.max(0.6, (y1 - y0) * fk)} {...more} />;
  const fy0v = cabinet ? cabinet.yLo : 0, fy1v = cabinet ? cabinet.yHi : h, n = Math.max(1, cfg.count), fh = (fy1v - fy0v) / n;
  /* YANDAN KESİT (alt satır; ön solda): menteşeli kapak · dikme / ilave kabin (ölçü okuyla DERİNLİĞİ, önden / arkadan boşluğu) · çekmece önü ·
     seçilen rayla gelecek ray ve kasa. Yükseklikte yalnız en alttaki çekmecenin alt kısmı gösterilir. */
  const SP = 14, sk = (width - 2 * SP - 26) / (depth + 2 * T + 6), SH = Math.min(fh, 104), sTop = H + 6, sBase = sTop + SH * sk + 6, HS = Math.round(sBase + 34);
  const SX = (z: number) => SP + (z + T + 6) * sk, SY = (y: number) => sBase - y * sk;
  const SR = (z0: number, z1: number, y0: number, y1: number, more: React.SVGProps<SVGRectElement>) =>
    <rect x={SX(z0)} y={SY(Math.min(SH, y1))} width={Math.max(0.6, (z1 - z0) * sk)} height={Math.max(0.6, (Math.min(SH, y1) - y0) * sk)} {...more} />;
  const pz0 = zu, pz1 = depth - cfg.backShort, fz1 = cfg.recess + T;
  const floor = cab && cabinet ? cabinet.parts.filter(q => q.orient !== 'side' && q.y1 <= cabinet.yLo + 0.5) : [];
  const dimLine = (z0: number, z1: number, label: string | null, key: string, strong = false) => {
    const y = sBase + 13, a = 3.4, x0 = SX(z0), x1 = SX(z1), wide = x1 - x0 > 2 * a + 4;
    return (
      <g key={key} data-bay-dim={key}>
        <line x1={x0} y1={sBase + 3} x2={x0} y2={y + 4} stroke={BAY.dim} strokeWidth={0.6} /><line x1={x1} y1={sBase + 3} x2={x1} y2={y + 4} stroke={BAY.dim} strokeWidth={0.6} />
        <line x1={x0} y1={y} x2={x1} y2={y} stroke={BAY.dim} strokeWidth={strong ? 1.1 : 0.8} />
        {wide && <path d={`M${x0} ${y}l${a} ${-a * 0.62}v${a * 1.24}zM${x1} ${y}l${-a} ${-a * 0.62}v${a * 1.24}z`} fill={BAY.dim} />}
        {label != null && <text x={(x0 + x1) / 2} y={y + 12} textAnchor="middle" fontSize={strong ? 10.5 : 9.5} fontWeight={700} fill={BAY.dim} style={NUM_TXT}>{label}</text>}
      </g>
    );
  };
  const bz0 = fz1, by0 = drawer ? drawer.gap + drawer.lift : 0;
  /* DEĞER KUTULARI: dikmenin iç yanında, derinlik boyunca sıralı (dönüş · kalınlık · boşluk) — her kutudan ölçtüğü yere ince bir çizgi gider.
     Kutular dikme olan yanda (iki yanda da varsa solda) durur; ölçüler iki yan için ortaktır. */
  const cs = left || !right, cw = cs ? 0 : w, sg = cs ? 1 : -1, cx = (v: number) => cw + sg * v, anyUp = left || right;
  const px = X(cx(G + t)) + sg * 7;   // kutuların dikmeye bakan kenarı
  const rows = { fillerReturn: Y(Math.min(DSHOW * 0.3, Math.max(rz + 26, rz + Math.min(cfg.fillerReturn, 90) / 2))), thickness: Y(DSHOW * 0.56), gap: Y(DSHOW * 0.82) };
  const arrowH = (x0: number, x1: number, y: number) => {
    const a = 3, lo = Math.min(x0, x1), hi = Math.max(x0, x1), inside = hi - lo > 2 * a + 3;
    return <g>
      <line x1={lo} y1={y - 4} x2={lo} y2={y + 4} stroke={BAY.dim} strokeWidth={0.7} /><line x1={hi} y1={y - 4} x2={hi} y2={y + 4} stroke={BAY.dim} strokeWidth={0.7} />
      <line x1={inside ? lo : lo - 7} y1={y} x2={inside ? hi : hi + 7} y2={y} stroke={BAY.dim} strokeWidth={0.9} />
      {inside ? <path d={`M${lo} ${y}l${a} ${-a * 0.62}v${a * 1.24}zM${hi} ${y}l${-a} ${-a * 0.62}v${a * 1.24}z`} fill={BAY.dim} />
        : <path d={`M${lo} ${y}l${-a} ${-a * 0.62}v${a * 1.24}zM${hi} ${y}l${a} ${-a * 0.62}v${a * 1.24}z`} fill={BAY.dim} />}
    </g>;
  };
  const lead = (x0: number, y: number) => <line x1={x0} y1={y} x2={px} y2={y} stroke={BAY.dim} strokeWidth={0.7} strokeDasharray="2 2" />;
  const at = (key: BayPillKey, x: number, y: number, align: 'left' | 'center' | 'right') => pill && (
    <div key={key} data-bay-pill={key} style={{ position: 'absolute', left: `${(x / width) * 100}%`, top: `${(y / HS) * 100}%`,
      transform: `translate(${align === 'left' ? '0' : align === 'center' ? '-50%' : '-100%'}, -50%)` }}>{pill(key)}</div>
  );
  const sideAlign = sg > 0 ? 'left' : 'right';
  return (
    <div style={{ position: 'relative' }} data-bay-art-wrap>
    <svg viewBox={`0 0 ${width} ${HS}`} style={{ display: 'block', width: '100%', height: 'auto', fontFamily: UI_FONT }} data-bay-art={cfg.mode} data-bay-bad={badL || badR || undefined}>
      {/* ÜSTTEN KESİT */}
      <g>
        {side(true)}{side(false)}
        {/* çekmece önü + kasası + raylar */}
        {R(openL + 3, openR - 3, cfg.recess, cfg.recess + T, { fill: BAY.front, stroke: BAY.frontLine, strokeWidth: 0.9, rx: 0.8 })}
        {R(openL + 13, openR - 13, cfg.recess + T, DSHOW + 4, { fill: 'rgba(163,152,137,0.10)', stroke: BAY.box, strokeWidth: 0.8, strokeDasharray: '3.5 2.5' })}
        {R(openL, openL + 12.5, cfg.recess + T + 4, DSHOW + 4, { fill: '#c9ced6', stroke: 'none' })}{R(openR - 12.5, openR, cfg.recess + T + 4, DSHOW + 4, { fill: '#c9ced6', stroke: 'none' })}
        {/* kırık çizgi: derinliğin arkası gösterilmez */}
        <path d={`M${X(-T)} ${Y(DSHOW + 4)} ${Array.from({ length: 13 }, (_, i) => `L${X(-T + ((w + 2 * T) * (i + 1)) / 13)} ${Y(DSHOW + 4) + (i % 2 ? 0 : -3.2)}`).join(' ')}`} fill="none" stroke="#fbfaf7" strokeWidth={3.2} />
        {/* ön hiza + geride kalma ölçüsü */}
        <line x1={X(-T)} y1={Y(0)} x2={X(w + T)} y2={Y(0)} stroke={BAY.panelLine} strokeWidth={0.6} strokeDasharray="5 3" />
        {(pill || cfg.recess * k > 9) && <g>
          <line x1={X(w / 2)} y1={Y(0)} x2={X(w / 2)} y2={Y(cfg.recess)} stroke={BAY.dim} strokeWidth={0.9} />
          <line x1={X(w / 2) - 4} y1={Y(cfg.recess)} x2={X(w / 2) + 4} y2={Y(cfg.recess)} stroke={BAY.dim} strokeWidth={0.7} />
          {!pill && <text x={X(w / 2) + 5} y={(Y(0) + Y(cfg.recess)) / 2 + 3.4} fontSize={9.5} fontWeight={700} fill={BAY.dim} style={NUM_TXT}>{fmt1(cfg.recess)}</text>}
        </g>}
        {/* değer kutularının ölçü çizgileri */}
        {pill && anyUp && <g data-bay-leads>
          {arrowH(X(cx(0)), X(cx(G)), rows.gap)}{lead(X(cx(G)), rows.gap)}
          {arrowH(X(cx(G)), X(cx(G + t)), rows.thickness)}
          {ret && <>{lead(X(cx(rx + t / 2)), rows.fillerReturn)}<circle cx={X(cx(rx + t / 2))} cy={rows.fillerReturn} r={1.8} fill={BAY.dim} /></>}
          {strip && !ff && <line x1={X(cx(G / 2))} y1={Y(fb)} x2={X(cx(G / 2))} y2={Y(0) + 8} stroke={BAY.dim} strokeWidth={0.7} strokeDasharray="2 2" />}
        </g>}
        {hit(true)}{hit(false)}
        <text x={X(w / 2)} y={H - 4} textAnchor="middle" fontSize={8.5} fontWeight={600} letterSpacing="0.08em" fill="#a39b91">TOP VIEW</text>
        {(badL || badR) && <text x={X(badL ? 14 : w - 14)} y={Y(70)} textAnchor={badL ? 'start' : 'end'} fontSize={9.5} fontWeight={700} fill={BAY.bad}>hinge needs {BAY_HINGE_NEED}</text>}
      </g>
      {/* ÖNDEN */}
      <g>
        {FR(-T, 0, -T, h + T, { fill: BAY.panel, stroke: BAY.panelLine, strokeWidth: 0.7 })}{FR(w, w + T, -T, h + T, { fill: BAY.panel, stroke: BAY.panelLine, strokeWidth: 0.7 })}
        {FR(0, w, h, h + T, { fill: BAY.panel, stroke: BAY.panelLine, strokeWidth: 0.7 })}{FR(0, w, -T, 0, { fill: BAY.panel, stroke: BAY.panelLine, strokeWidth: 0.7 })}
        {!cab && left && <>{FR(G, G + t, 0, h, { fill: BAY.part, stroke: BAY.partLine, strokeWidth: 0.8 })}{cfg.filler !== 'none' && FR(0, G, 0, h, { fill: BAY.filler, stroke: BAY.partLine, strokeWidth: 0.6 })}</>}
        {!cab && right && <>{FR(w - G - t, w - G, 0, h, { fill: BAY.part, stroke: BAY.partLine, strokeWidth: 0.8 })}{cfg.filler !== 'none' && FR(w - G, w, 0, h, { fill: BAY.filler, stroke: BAY.partLine, strokeWidth: 0.6 })}</>}
        {cab && cfg.filler !== 'none' && <>{FR(0, G, 0, h, { fill: BAY.filler, stroke: BAY.partLine, strokeWidth: 0.6 })}{FR(w - G, w, 0, h, { fill: BAY.filler, stroke: BAY.partLine, strokeWidth: 0.6 })}</>}
        {cabinet?.parts.map(q => <React.Fragment key={q.key}>{FR(q.x0, q.x1, q.y0, q.y1, { fill: BAY.part, stroke: BAY.partLine, strokeWidth: 0.8, 'data-bay-cab': q.key } as React.SVGProps<SVGRectElement>)}</React.Fragment>)}
        {Array.from({ length: n }, (_, i) => <g key={i}>
          {FR(openL + 3, openR - 3, fy0v + i * fh + 2, fy0v + (i + 1) * fh - 2, { fill: BAY.front, stroke: BAY.frontLine, strokeWidth: 0.8, rx: 0.8 })}
          {fh * fk > 9 && <line x1={FX((openL + openR) / 2) - 5} y1={FY(fy0v + (i + 0.62) * fh)} x2={FX((openL + openR) / 2) + 5} y2={FY(fy0v + (i + 0.62) * fh)} stroke={BAY.frontLine} strokeWidth={1.4} strokeLinecap="round" />}
        </g>)}
        <text x={fx0 + ((w + 2 * T) * fk) / 2} y={H - 4} textAnchor="middle" fontSize={8.5} fontWeight={600} letterSpacing="0.08em" fill="#a39b91">FRONT</text>
      </g>
      {/* YANDAN */}
      <g data-bay-side>
        <line x1={4} y1={sTop - 3} x2={width - 4} y2={sTop - 3} stroke="#ebe5dc" strokeWidth={1} />
        {/* gövdenin arkası · zemin çizgisi · menteşeli kapak */}
        <rect x={SX(depth)} y={sTop} width={Math.max(2, T * 0.45 * sk)} height={sBase - sTop} fill={BAY.panel} stroke={BAY.panelLine} strokeWidth={0.7} />
        <line x1={SX(-T - 4)} y1={sBase} x2={SX(depth) + T * 0.45 * sk} y2={sBase} stroke={BAY.panelLine} strokeWidth={0.9} />
        <rect x={SX(-T - 3)} y={sTop} width={T * sk} height={sBase - sTop} rx={1} fill="#f4efe7" stroke={BAY.panelLine} strokeWidth={0.7} />
        {/* dikme / ilave kabinin yanı (arkada, soluk) */}
        {SR(pz0, pz1, 0, SH, { fill: BAY.part, fillOpacity: 0.3, stroke: BAY.partLine, strokeWidth: 0.9, 'data-bay-side-part': cab ? 'cabinet' : 'upright' } as React.SVGProps<SVGRectElement>)}
        {/* ilave kabinin altı / alt kayıtları */}
        {floor.map(q => <React.Fragment key={q.key}>{SR(q.z0, q.z1, q.y0, q.y1, { fill: BAY.part, stroke: BAY.partLine, strokeWidth: 0.8 })}</React.Fragment>)}
        {/* çekmece önü */}
        {SR(cfg.recess, fz1, fy0v + 2, fy0v + SH, { fill: BAY.front, stroke: BAY.frontLine, strokeWidth: 0.9, rx: 0.8 })}
        {/* ray + kasa (ray ve kasa seçildiyse ölçüsüyle; yoksa kesik çizgili boş yer) */}
        {drawer?.length && drawer.boxDepth ? <g data-bay-side-drawer>
          {SR(bz0, bz0 + drawer.boxDepth, fy0v + by0, fy0v + by0 + drawer.boxH, { fill: '#fbfaf7', fillOpacity: 0.72, stroke: BAY.box, strokeWidth: 0.9 })}
          {SR(fz1 + drawer.setback, fz1 + drawer.setback + drawer.length, fy0v + drawer.gap, fy0v + drawer.gap + Math.min(drawer.railH, 14), { fill: '#b9c0ca', stroke: '#8c95a1', strokeWidth: 0.6, rx: 0.8 })}
          <text x={SX(bz0 + drawer.boxDepth / 2)} y={SY(fy0v + by0 + Math.min(drawer.boxH, SH - by0) / 2) + 3.5} textAnchor="middle" fontSize={9.5} fontWeight={600} fill="#6b6258" style={NUM_TXT}>rail {fmt1(drawer.length)} · box {fmt1(drawer.boxDepth)}</text>
        </g> : SR(fz1 + 4, depth - 6, fy0v + 8, fy0v + SH - 8, { fill: 'rgba(163,152,137,0.10)', stroke: BAY.box, strokeWidth: 0.8, strokeDasharray: '3.5 2.5' })}
        {drawer && drawer.length == null && <text x={SX((fz1 + depth) / 2)} y={sTop + (sBase - sTop) / 2 + 3.5} textAnchor="middle" fontSize={9.5} fontWeight={700} fill={BAY.bad}>no rail length fits</text>}
        {/* ölçüler: önden boşluk · DERİNLİK (oklu) · arkadan boşluk (kutusu sağda) */}
        {pz0 > 0.5 && pz0 * sk > 12 && dimLine(0, pz0, fmt1(pz0), 'front')}
        {dimLine(pz0, pz1, fmt1(pz1 - pz0), 'depth', true)}
        {cfg.backShort > 0.5 && cfg.backShort * sk > 5 && dimLine(pz1, depth, pill ? null : fmt1(cfg.backShort), 'back')}
        <text x={width - 6} y={sTop + 9} textAnchor="end" fontSize={8.5} fontWeight={600} letterSpacing="0.08em" fill="#a39b91">SIDE</text>
      </g>
    </svg>
    {pill && <>
      {anyUp && at('gap', px, rows.gap, sideAlign)}
      {anyUp && at('thickness', px, rows.thickness, sideAlign)}
      {anyUp && ret && at('fillerReturn', px, rows.fillerReturn, sideAlign)}
      {anyUp && strip && !ff && at('fillerRecess', X(cx(G / 2)) - sg * 6, Y(0) + 19, sideAlign)}
      {at('recess', X(w / 2), Y(0) + 19, 'center')}
      {cab && at('gapTop', FX(w / 2), FY(h) + 15, 'center')}
      {cab && at('gapBottom', FX(w / 2), FY(0) - 15, 'center')}
      {at('backShort', width - 6, sBase + 22, 'right')}
    </>}
    </div>
  );
}
/** Bölme tipi kartının resmi (40 × 28, üstten): iki yan panel + dikme(ler) / ilave kabin (vurgu rengi) + çekmece. */
export function BayModeArt({ mode, height = 28 }: { mode: BayArtCfg['mode']; height?: number }) {
  const W = 40, H = 28, l = mode !== 'right', r = mode !== 'left', cab = mode === 'cabinet', xl = l ? 10.5 : 4.2, xr = r ? W - 10.5 : W - 4.2;
  return (
    <svg width={height * W / H} height={height} viewBox={`0 0 ${W} ${H}`} fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" strokeLinecap="round" style={{ flexShrink: 0, display: 'block' }} aria-hidden>
      <path d={`M2.5 3V${H - 3}M${W - 2.5} 3V${H - 3}`} strokeWidth={2.4} opacity={0.55} />
      <path d={`M2.5 3H${W - 2.5}`} opacity={0.4} />
      {l && <path d={`M8 6.5V${H - 4.5}`} stroke="#ea580c" strokeWidth={2.6} />}
      {r && <path d={`M${W - 8} 6.5V${H - 4.5}`} stroke="#ea580c" strokeWidth={2.6} />}
      {cab && <path d={`M8 6.5H${W - 8}`} stroke="#ea580c" strokeWidth={2.2} />}
      <rect x={xl} y={10} width={xr - xl} height={H - 15} rx={1} fill="currentColor" fillOpacity={0.12} strokeDasharray="2.6 1.8" />
      <path d={`M${xl} ${H - 5}H${xr}`} strokeWidth={2} />
    </svg>
  );
}
/** Araya panel resmi (34 × 26): iki kapak ve aralarındaki derzde duran panel (vurgu rengi) — 'u' = yan yana iki kapağın arasına DİKME,
 *  'v' = üst üste iki kapağın arasına RAF. `accent` verilmezse panel de `currentColor` (pasif kart). */
export function BetweenArt({ axis, accent = '#ea580c', height = 26 }: { axis: 'u' | 'v'; accent?: string | null; height?: number }) {
  const W = 34, H = 26, p = 1.5, t = 3.4, u = axis === 'u', c = accent ?? 'currentColor';
  const doors: Array<[number, number, number, number]> = u
    ? [[p, p, W / 2 - t / 2 - 1.1, H - p], [W / 2 + t / 2 + 1.1, p, W - p, H - p]] : [[p, p, W - p, H / 2 - t / 2 - 1.1], [p, H / 2 + t / 2 + 1.1, W - p, H - p]];
  return (
    <svg width={height * W / H} height={height} viewBox={`0 0 ${W} ${H}`} fill="none" stroke="currentColor" strokeWidth={ART.sw} strokeLinejoin="round" strokeLinecap="round"
      style={{ flexShrink: 0, display: 'block' }} aria-hidden>
      {doors.map(([x0, y0, x1, y1], i) => <rect key={i} x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={1} fill="currentColor" fillOpacity={ART.fill} opacity={0.8} />)}
      {u ? <rect x={W / 2 - t / 2} y={p - 0.6} width={t} height={H - 2 * p + 1.2} rx={0.6} fill={c} stroke="none" />
        : <rect x={p - 0.6} y={H / 2 - t / 2} width={W - 2 * p + 1.2} height={t} rx={0.6} fill={c} stroke="none" />}
    </svg>
  );
}

/* Arkalık tipi ikonu (plan kesiti): çakma panellerin arkasında, kanallı aralarında kanal kadar girer. */
export function BackTypeIcon({ type, size = 14, strokeWidth = 1.25 }: TypeIconProps & { type: BackPlacement }) {
  const outer = type === 'outer';
  return (
    <TypeSvg size={size} strokeWidth={strokeWidth}>
      {[2.5, 14.5].map(x => <rect key={x} x={x} y={1.5} width={3} height={outer ? 9.5 : 13} rx={0.6} />)}
      <rect {...(outer ? { x: 2.5, y: 12, width: 15 } : { x: 4, y: 9.5, width: 12 })} height={2.5} rx={0.6} fill="currentColor" fillOpacity={0.18} />
    </TypeSvg>
  );
}

// ══════════════════════════════════════ 2. PANEL ÖNİZLEMESİ + RAF / DİKME ŞEMASI ══════════════════════════════════════
/* PANEL ÖNİZLEMESİ (2B ölçülü görünüş) ve RAF / DİKME ŞEMASI. */

export function geoAxes(geo: THREE.BufferGeometry) {
  const bbox = localBboxOf(geo); if (!bbox) return null;
  const size = new THREE.Vector3(); bbox.getSize(size);
  const axes = [{ i: 0, v: size.x }, { i: 1, v: size.y }, { i: 2, v: size.z }].sort((a, b) => a.v - b.v);
  return { axes, size, bbox };
}

/* Panel çerçevesi: dönmüş panelde gövde-yerel bbox yanlış ölçü verir → dönüş adımları (composeSteps ile aynı sıra) tersine uygulanır;
   adımsız eğik levhada en büyük yüz normali en yakın eksene çevrilir. */
const _frameCache = new WeakMap<THREE.BufferGeometry, { key: string; geo: THREE.BufferGeometry; inv: THREE.Quaternion }>();
const rotDeg = (st: any): number => (typeof st.resolvedValue === 'number' ? st.resolvedValue : st.value);
function stepsFrameQuat(steps: any[] | undefined): THREE.Quaternion {
  const frame = new THREE.Quaternion();
  for (const st of steps || []) {
    if (st?.type !== 'rotate') continue;
    const deg = rotDeg(st) || 0;
    if (Math.abs(deg) < 1e-9) continue;
    const axis = Array.isArray(st.axisVec)
      ? new THREE.Vector3(st.axisVec[0], st.axisVec[1], st.axisVec[2]).normalize()
      : axisDirToVec(String(st.axis || 'y') + '+');
    const worldAxis = axis.applyQuaternion(frame).normalize();
    frame.premultiply(new THREE.Quaternion().setFromAxisAngle(worldAxis, (deg * Math.PI) / 180));
  }
  return frame;
}
/** Panelin kendi çerçevesindeki geometrisi (dönüşsüz panelde geometrinin kendisi) + uygulanan ters dönüş. */
export function panelFrameOf(shape: Shape | undefined | null): { geo: THREE.BufferGeometry; inv: THREE.Quaternion } | null {
  const geo = shape?.geometry as THREE.BufferGeometry | undefined; if (!geo) return null;
  const steps: any[] = shape?.parameters?.transformSteps || [];
  const vecKey = (s: any) => (Array.isArray(s.axisVec) ? s.axisVec.map((v: number) => v.toFixed(3)).join('/') : '');
  const key = steps.filter(s => s?.type === 'rotate').map(s => `${s.axis}${vecKey(s)}:${rotDeg(s)}`).join('|');
  const hit = _frameCache.get(geo); if (hit && hit.key === key) return { geo: hit.geo, inv: hit.inv };
  const inv = stepsFrameQuat(steps).invert();
  let out = geo;
  if (Math.abs(inv.w) < 0.9999999) { out = geo.clone(); out.applyQuaternion(inv); }
  // Eğri yüz panelinde "en büyük yüz normali" dilimlenmiş silindirin bir fasetasıdır → çerçeve ona göre döndürülmez.
  const n = shape?.parameters?.curved ? null : largestFaceNormal(out, 1e-6);
  if (n && !isFlatNormal(n, 0.9999)) {
    const ax = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)]; const i = ax.indexOf(Math.max(...ax));
    const target = new THREE.Vector3().setComponent(i, Math.sign(n.getComponent(i)) || 1);
    const q2 = new THREE.Quaternion().setFromUnitVectors(n.clone().normalize(), target);
    if (out === geo) out = geo.clone();
    out.applyQuaternion(q2); inv.premultiply(q2);
  }
  if (out !== geo) { out.computeBoundingBox(); out.computeBoundingSphere(); }
  _frameCache.set(geo, { key, geo: out, inv });
  return { geo: out, inv };
}

/** Liste satırı ölçüleri: en / boy (ok yönüne göre) + kalınlık (parametreden; dönmüş panelde bbox'ın en küçüğü gerçek kalınlık değildir). */
/** Eğri yüz paneli ölçüleri: açınım boyu (en geniş eğri yüzün alanı ÷ eksen boyu) × eksen boyu. Eksen = tüm eğri normallere dik yön. */
function curvedPanelDims(geo: THREE.BufferGeometry): { arc: number; length: number; axis: THREE.Vector3 } | null {
  const { faces, groups } = getFacesAndGroups(geo);
  const g = groups.filter(x => x.isCurved).sort((a, b) => b.totalArea - a.totalArea)[0];
  if (!g || g.faceIndices.length < 2) return null;
  const n0 = faces[g.faceIndices[0]].normal, axis = new THREE.Vector3(), c = new THREE.Vector3();
  for (const fi of g.faceIndices) { c.crossVectors(n0, faces[fi].normal); if (c.dot(axis) < 0) c.negate(); axis.add(c); }
  if (axis.lengthSq() < 1e-9) return null;
  axis.normalize();
  let lo = Infinity, hi = -Infinity;
  for (const fi of g.faceIndices) for (const v of faces[fi].vertices) { const d = v.dot(axis); if (d < lo) lo = d; if (d > hi) hi = d; }
  const length = hi - lo;
  return length > 0.5 ? { arc: g.totalArea / length, length, axis } : null;
}
export const panelDims = (p: Shape | undefined | null) => {
  if (p?.parameters?.curved && p.geometry) {
    const c = curvedPanelDims(p.geometry as THREE.BufferGeometry);
    if (c) return { primary: round1(c.arc), secondary: round1(c.length), thickness: round1(parseFloat(p.parameters?.panelThickness) || 18) };
  }
  const geo = panelFrameOf(p)?.geo; if (!geo) return null;
  const r = geoAxes(geo); if (!r) return null;
  const pa = r.axes.slice(1).map(a => a.i).sort((a, b) => a - b);
  const target = p!.parameters?.arrowRotated ? pa[1] : pa[0], secondary = pa.find(a => a !== target) ?? pa[0], s = [r.size.x, r.size.y, r.size.z];
  const pt = parseFloat(p!.parameters?.panelThickness) || 18;
  return { primary: round1(s[target]), secondary: round1(s[secondary]), thickness: pt > 0 ? round1(pt) : round1(s[r.axes[0].i]) };
};

interface GroundDimWorld { fa: THREE.Vector3; fb: THREE.Vector3; da: THREE.Vector3; db: THREE.Vector3; length: number; along?: number; }
/* Panelin tam enini/boyunu kaplayan "kesim" (pah kenarı, tam boy kanal) dış ölçünün kopyasıdır → atılır. */
const CUT_FULL_SPAN = 0.9;
const KEYS = ['x', 'y', 'z'] as const;
type CutFrame = { p0: number; p1: number; thin: number; topVal: number; lo0: number; hi0: number; lo1: number; hi1: number; gap: number; span0: number; span1: number };
/** Panel yüzü çerçevesi: düzlem eksenleri, üst yüz değeri, kenarlar ve ölçü aralığı. */
function cutFrame(thin: number, box: THREE.Box3, size: THREE.Vector3, nDir: THREE.Vector3): CutFrame {
  const [p0, p1] = [0, 1, 2].filter(i => i !== thin), k0 = KEYS[p0], k1 = KEYS[p1], tk = KEYS[thin];
  const span0 = size.getComponent(p0), span1 = size.getComponent(p1);
  return {
    p0, p1, thin, topVal: nDir.getComponent(thin) > 0 ? box.max[tk] : box.min[tk],
    lo0: box.min[k0], hi0: box.max[k0], lo1: box.min[k1], hi1: box.max[k1], gap: Math.min(span0, span1) * 0.045, span0, span1,
  };
}
/** Kesim kutusunun iki ölçüsü (yakın kenar tarafında); tam boy olanlar atılır. */
function cutBoxDims(mn0: number, mx0: number, mn1: number, mx1: number, c: CutFrame): GroundDimWorld[] {
  const mk = (v0: number, v1: number) => new THREE.Vector3().setComponent(c.p0, v0).setComponent(c.p1, v1).setComponent(c.thin, c.topVal);
  const w0 = mx0 - mn0, w1 = mx1 - mn1;
  const dims: GroundDimWorld[] = [];
  // Ölçü kesimin panel kenarına yakın tarafına, kenardan `gap` dışarı çizilir.
  const side = (mn: number, mx: number, lo: number, hi: number) => ((mn - lo) <= (hi - mx) ? [mn, mn - c.gap] : [mx, mx + c.gap]);
  if (w0 > 0.5) {
    const [e, o] = side(mn1, mx1, c.lo1, c.hi1);
    dims.push({ fa: mk(mn0, e), fb: mk(mx0, e), da: mk(mn0, o), db: mk(mx0, o), length: Math.round(w0), along: c.p0 });
  }
  if (w1 > 0.5) {
    const [e, o] = side(mn0, mx0, c.lo0, c.hi0);
    dims.push({ fa: mk(e, mn1), fb: mk(e, mx1), da: mk(o, mn1), db: mk(o, mx1), length: Math.round(w1), along: c.p1 });
  }
  return dims.filter(d => d.length < CUT_FULL_SPAN * (d.along === c.p0 ? c.span0 : c.span1));
}
/** Üst yüzdeki iç kenar kümeleri (cep / kanal) kesim sayılır. */
function computeCutDimsWorld(geometry: THREE.BufferGeometry, thin: number, nDir: THREE.Vector3): GroundDimWorld[] {
  const eg = new THREE.EdgesGeometry(geometry, 15);
  const pos = eg.getAttribute('position');
  if (!pos) { eg.dispose(); return []; }
  const bbox = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
  const size = bbox.getSize(new THREE.Vector3());
  const tk = KEYS[thin];
  const c = cutFrame(thin, bbox, size, nDir);
  const { p0, p1, topVal, span0, span1 } = c;
  const minSpan = Math.min(span0, span1);
  const tolT = Math.max((bbox.max[tk] - bbox.min[tk]) * 0.15, 0.6);
  const tolE = Math.max(minSpan * 0.01, 0.4), minLen = Math.max(minSpan * 0.03, 4);
  const onLine = (av: number, bv: number, val: number) => Math.abs(av - val) < tolE && Math.abs(bv - val) < tolE;

  type Seg = { a0: number; a1: number; b0: number; b1: number };
  const segs: Seg[] = [];
  const comp = [0, 0, 0];
  const read = (i: number) => { comp[0] = pos.getX(i); comp[1] = pos.getY(i); comp[2] = pos.getZ(i); return [comp[thin], comp[p0], comp[p1]]; };
  for (let i = 0; i < pos.count; i += 2) {
    const [aThin, a0, a1] = read(i), [bThin, b0, b1] = read(i + 1);
    if (Math.abs(aThin - topVal) > tolT || Math.abs(bThin - topVal) > tolT) continue;
    if (onLine(a0, b0, c.lo0) || onLine(a0, b0, c.hi0) || onLine(a1, b1, c.lo1) || onLine(a1, b1, c.hi1)) continue;
    if (Math.hypot(b0 - a0, b1 - a1) < minLen) continue;
    segs.push({ a0, a1, b0, b1 });
  }
  eg.dispose();
  if (!segs.length) return [];

  // Uç noktası ortak segmentler birleşim-bul ile kümelenir.
  const qstep = Math.max(tolE * 2, 0.8);
  const q = (val: number) => Math.round(val / qstep);
  const parent = segs.map((_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const ptMap = new Map<string, number>();
  segs.forEach((s, i) => {
    [[s.a0, s.a1], [s.b0, s.b1]].forEach(([x, y]) => {
      const kk = q(x) + ',' + q(y);
      if (ptMap.has(kk)) { const ra = find(i), rb = find(ptMap.get(kk)!); if (ra !== rb) parent[ra] = rb; } else ptMap.set(kk, i);
    });
  });
  const clusters = new Map<number, Seg[]>();
  segs.forEach((s, i) => { const r = find(i); if (!clusters.has(r)) clusters.set(r, []); clusters.get(r)!.push(s); });

  const out: GroundDimWorld[] = [];
  let count = 0;
  clusters.forEach(arr => {
    if (count > 16) return;
    let mn0 = Infinity, mx0 = -Infinity, mn1 = Infinity, mx1 = -Infinity;
    arr.forEach(s => { mn0 = Math.min(mn0, s.a0, s.b0); mx0 = Math.max(mx0, s.a0, s.b0); mn1 = Math.min(mn1, s.a1, s.b1); mx1 = Math.max(mx1, s.a1, s.b1); });
    if ((mx0 - mn0) <= span0 * 0.02 && (mx1 - mn1) <= span1 * 0.02) return;
    // Yüzün tamamını kaplayan kenar kümesi (pah / eğik yüz dış hattı) kesim değildir.
    if ((mx0 - mn0) >= span0 * CUT_FULL_SPAN && (mx1 - mn1) >= span1 * CUT_FULL_SPAN) return;
    const dd = cutBoxDims(mn0, mx0, mn1, mx1, c);
    out.push(...dd); count += dd.length;
  });
  return out;
}
/** Dış ölçüler: en ve boy, zemine (kameraya göre alt) yakın yüzde, kutunun dışında. */
function computeGroundDimWorld(geometry: THREE.BufferGeometry, wIdx: number, hIdx: number, thin: number, up: THREE.Vector3): GroundDimWorld[] {
  const bbox = localBboxOf(geometry); if (!bbox) return [];
  const size = bbox.getSize(new THREE.Vector3()), cen = bbox.getCenter(new THREE.Vector3());
  const wKey = KEYS[wIdx], hKey = KEYS[hIdx], tk = KEYS[thin];
  const cMax = cen.clone().setComponent(thin, bbox.max[tk]);
  const cMin = cen.clone().setComponent(thin, bbox.min[tk]);
  const groundVal = cMin.dot(up) <= cMax.dot(up) ? bbox.min[tk] : bbox.max[tk];
  const wExt = size.getComponent(wIdx), hExt = size.getComponent(hIdx);
  const gOff = Math.max(wExt, hExt) * 0.12;
  const mk = (wv: number, hv: number) => new THREE.Vector3().setComponent(wIdx, wv).setComponent(hIdx, hv).setComponent(thin, groundVal);
  const he = bbox.max[hKey], we = bbox.max[wKey], w0 = bbox.min[wKey], w1 = bbox.max[wKey], h0 = bbox.min[hKey], h1 = bbox.max[hKey];
  return [
    { fa: mk(w0, he), fb: mk(w1, he), da: mk(w0, he + gOff), db: mk(w1, he + gOff), length: Math.round(wExt) },
    { fa: mk(we, h0), fb: mk(we, h1), da: mk(we + gOff, h0), db: mk(we + gOff, h1), length: Math.round(hExt) },
  ];
}

interface GroundRender { fa: Pt; fb: Pt; da: Pt; db: Pt; cx: number; cy: number; value: number; }
const PREVIEW_PANEL_COLOR = 0xf0ebe3;
const PREVIEW_EDGE_COLOR = 0x8f877c;
const PREVIEW_LIGHT = { hemi: 1.0, ambient: 0.3, key: 1.9, fill: 0.55 };
const dimFs = (w: number) => Math.max(10.5, Math.min(13.5, w * 0.027));
const arrowSize = (w: number) => Math.max(4, Math.min(6.5, w * 0.014));

/* Tek WebGL bağlamı: ~16 bağlamı aşınca tarayıcı ana sahneyi öldürür → önizlemeler tek ekran-dışı renderer'ı paylaşır (drawImage). */
let _sharedPreviewRenderer: THREE.WebGLRenderer | null = null;
function getSharedPreviewRenderer(): THREE.WebGLRenderer | null {
  const cur = _sharedPreviewRenderer;
  if (cur && !cur.getContext().isContextLost()) return cur;
  if (cur) { try { cur.dispose(); } catch { /* yok say */ } _sharedPreviewRenderer = null; }
  try {
    const r = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setClearColor(0x000000, 0);
    _sharedPreviewRenderer = r;
    return r;
  } catch (e) {
    console.error('[YAGO][ÖNİZLEME] önizleme renderer oluşturulamadı:', e);
    return null;
  }
}
function fatLines(geometry: THREE.BufferGeometry, color: number, linewidth: number, w: number, h: number, disposables: Array<{ dispose: () => void }>) {
  const edgesGeo = new THREE.EdgesGeometry(geometry, 18);
  const lineGeo = new LineSegmentsGeometry().fromEdgesGeometry(edgesGeo);
  const mat = new LineMaterial({ color, linewidth, worldUnits: false, alphaToCoverage: true });
  mat.resolution.set(w, h);
  disposables.push(edgesGeo, lineGeo, mat);
  const lines = new LineSegments2(lineGeo, mat);
  lines.computeLineDistances();
  return lines;
}

/** Önizlemede bir çapanın ekran yeri (px) + panelin ortasından dışarı doğru birim yön. */
export interface PreviewAnchor { x: number; y: number; ox: number; oy: number }
/** `anchors`: panelin kendi çerçevesinde yönler (ör. kenarın dış yönü) → o yöndeki kenar ortasının ekran yeri hesaplanır ve `overlay`'e verilir
 *  (önizlemenin üstünde etkileşimli katman: kenar etiketleri vb. — katman işaretçiyi kendisi durdurur, yoksa sürükleme döndürür).
 *  `marks`: panelin kendi çerçevesinde NOKTALAR (kenar uçları, bağlayıcı yerleri) → ekran yerleri aynı kayıtla `overlay`'e verilir.
 *  `paintKey`: panel ağının köşe rengi (kenar bandı) değişince önizleme yeniden çizilir; ağda `color` varsa önizleme de onunla boyanır. */
export function PanelPreview2D({ shape, arrowRotated, anchors, marks, paintKey, overlay }: {
  shape: Shape; arrowRotated?: boolean; anchors?: Record<string, [number, number, number]>; marks?: Record<string, [number, number, number]>; paintKey?: string;
  /** `view` = panelin kendi çerçevesinde, bakılan geniş yüzün dış yönü (hangi yüze bakıldığını yazmak için) · `dims` = ölçü kutucuklarının
   *  ekran kutuları (katman etiketlerini onların üstüne koymasın). */
  overlay?: (pts: Record<string, PreviewAnchor>, size: { w: number; h: number }, view: [number, number, number], dims: Array<{ x: number; y: number; hw: number; hh: number }>) => React.ReactNode;
}) {
  const [anchorPts, setAnchorPts] = useState<Record<string, PreviewAnchor>>({});
  const [viewDir, setViewDir] = useState<[number, number, number]>([0, 0, 1]);
  const anchorsRef = useRef(anchors); anchorsRef.current = anchors;
  const marksRef = useRef(marks); marksRef.current = marks;
  const anchorKey = `${anchors ? JSON.stringify(anchors) : ''}|${marks ? JSON.stringify(marks) : ''}|${paintKey ?? ''}`;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [ground, setGround] = useState<GroundRender[]>([]);
  const [canvasSize, setCanvasSize] = useState({ w: 0, h: 0 });
  const [az, setAz] = useState(22);
  const shapeRef = useRef(shape); shapeRef.current = shape;
  const arrowRotatedRef = useRef(arrowRotated); arrowRotatedRef.current = arrowRotated;
  const azRef = useRef(az); azRef.current = az;
  const dragRef = useRef<{ x: number; az: number } | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current; if (!wrap) return;
    let raf = 0, tries = 0;
    const apply = (w: number, h: number) => { if (w > 0 && h > 0) { setCanvasSize({ w: Math.round(w), h: Math.round(h) }); return true; } return false; };
    const measure = () => { if (!apply(wrap.clientWidth, wrap.clientHeight) && ++tries < 20) raf = requestAnimationFrame(measure); };
    raf = requestAnimationFrame(measure);
    const ro = new ResizeObserver(es => { const { width, height } = es[0].contentRect; apply(width, height); });
    ro.observe(wrap);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const shape = shapeRef.current, arrowRotated = arrowRotatedRef.current;
    const { w, h } = canvasSize;
    if (!canvas || !shape?.geometry || w <= 0 || h <= 0) return;
    const renderer = getSharedPreviewRenderer();
    if (!renderer) return;
    const frame = panelFrameOf(shape)!;
    const frameGeo = frame.geo;

    const dpr = window.devicePixelRatio;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);

    const disposables: Array<{ dispose: () => void }> = [];
    const scene = new THREE.Scene();
    const material = new THREE.MeshStandardMaterial({ color: PREVIEW_PANEL_COLOR, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide });
    // Klon: paylaşılan renderer GPU tamponlarını tutar; klon çizimden sonra dispose edilir, sahne geometrisine dokunulmaz.
    const previewGeo = frameGeo.clone();
    // Kenar bandı renkleri (ConnectorService.paintPanelBands sahne ağına yazar): önizleme ağı aynı köşe sırasını taşır.
    const bandCol = shape.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (bandCol && bandCol.count === previewGeo.getAttribute('position').count) { previewGeo.setAttribute('color', bandCol.clone()); material.vertexColors = true; }
    disposables.push(material, previewGeo);
    scene.add(new THREE.Mesh(previewGeo, material));
    scene.add(fatLines(frameGeo, PREVIEW_EDGE_COLOR, 0.9, w, h, disposables));

    const bbox = new THREE.Box3().setFromObject(scene);
    const sz = bbox.getSize(new THREE.Vector3()), center = bbox.getCenter(new THREE.Vector3());
    const dims3 = [sz.x, sz.y, sz.z];
    const minIdx = dims3.indexOf(Math.min(...dims3));

    // En/yükseklik düzlem EKSENLERİNE bağlı (panelDims ile aynı) → extrude sonrası önizleme kendiliğinden dönmez.
    const planar = [0, 1, 2].filter(i => i !== minIdx).sort((a, b) => a - b);
    const [wIdx, hIdx] = arrowRotated ? [planar[1], planar[0]] : planar;
    const wDir = new THREE.Vector3().setComponent(wIdx, 1);
    const hDir = new THREE.Vector3().setComponent(hIdx, 1);
    const nDir = new THREE.Vector3().crossVectors(wDir, hDir).normalize();

    const elev = THREE.MathUtils.degToRad(15), azim = THREE.MathUtils.degToRad(azRef.current);
    const camOffset = new THREE.Vector3()
      .addScaledVector(nDir, Math.cos(elev) * Math.cos(azim))
      .addScaledVector(wDir, Math.cos(elev) * Math.sin(azim))
      .addScaledVector(hDir, Math.sin(elev)).normalize();

    // three r155+ fiziksel ışık ölçeği: düşük şiddetler paneli kirli griye çeker.
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d1c4, PREVIEW_LIGHT.hemi));
    scene.add(new THREE.AmbientLight(0xffffff, PREVIEW_LIGHT.ambient));
    const light = (color: number, k: number, n: number, hh: number, ww: number) => {
      const l = new THREE.DirectionalLight(color, k);
      l.position.copy(nDir).multiplyScalar(n).addScaledVector(hDir, hh).addScaledVector(wDir, ww);
      return l;
    };
    scene.add(light(0xffffff, PREVIEW_LIGHT.key, 3, 2, 1.4), light(0xf4f1ec, PREVIEW_LIGHT.fill, 1, -1.6, -2.2), light(0xffffff, 0.15, -1, 1, 0.6));

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -40000, 40000);
    camera.position.copy(center).addScaledVector(camOffset, 4000);
    camera.up.copy(hDir);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const upW = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);

    const groundDims = computeGroundDimWorld(frameGeo, wIdx, hIdx, minIdx, upW);
    // Bombeli panel: önizleme bükülmüş çizilir ama ölçüler açınımdır (liste satırıyla aynı).
    const dev = shape.parameters?.curved ? curvedPanelDims(frameGeo) : null;
    if (dev && groundDims.length === 2) {
      const wAlongAxis = Math.abs(dev.axis.getComponent(wIdx)) >= Math.abs(dev.axis.getComponent(hIdx));
      groundDims[0].length = round1(wAlongAxis ? dev.length : dev.arc);
      groundDims[1].length = round1(wAlongAxis ? dev.arc : dev.length);
    }
    const allDimsW = [
      ...groundDims,
      ...computeCutDimsWorld(frameGeo, minIdx, nDir),
    ];

    // Kamera kutusu: tüm köşeler + ölçü uçları sığsın; altta pill için pay.
    const allW: THREE.Vector3[] = [];
    for (const X of [bbox.min.x, bbox.max.x]) for (const Y of [bbox.min.y, bbox.max.y]) for (const Z of [bbox.min.z, bbox.max.z]) allW.push(new THREE.Vector3(X, Y, Z));
    allDimsW.forEach(d => allW.push(d.fa, d.fb, d.da, d.db));
    let maxU = 0, maxV = 0;
    allW.forEach(p => { const d = p.clone().sub(center); maxU = Math.max(maxU, Math.abs(d.dot(right))); maxV = Math.max(maxV, Math.abs(d.dot(upW))); });
    const halfV = maxV * 1.06;
    const ratioTop = halfV, ratioBot = halfV + halfV * 0.06;
    let vSpan = ratioTop + ratioBot, halfH = (vSpan / 2) * (w / h);
    const needH = maxU * 1.06;
    if (halfH < needH) { vSpan *= needH / halfH; halfH = needH; }
    camera.left = -halfH; camera.right = halfH;
    camera.top = vSpan * ratioTop / (ratioTop + ratioBot); camera.bottom = -vSpan * ratioBot / (ratioTop + ratioBot);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    renderer.render(scene, camera);
    // 2D bağlam WebGL bağlam sınırına sayılmaz.
    const ctx2d = canvas.getContext('2d');
    if (ctx2d) { ctx2d.clearRect(0, 0, canvas.width, canvas.height); ctx2d.drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height); }
    renderer.renderLists.dispose();

    // Ölçü pill'leri: çakışan pill ölçü yönünde dışa itilir.
    const fsG = dimFs(w);
    const proj = (p: THREE.Vector3): Pt => { const ndc = p.clone().project(camera); return { x: (ndc.x + 1) / 2 * w, y: (1 - ndc.y) / 2 * h }; };
    // Çapalar: panelin ortasından verilen yöndeki kenar ortası.
    const c0 = proj(center), anc: Record<string, PreviewAnchor> = {};
    for (const [key, d] of Object.entries(anchorsRef.current ?? {})) {
      const dir = new THREE.Vector3(d[0], d[1], d[2]), half = (Math.abs(dir.x) * sz.x + Math.abs(dir.y) * sz.y + Math.abs(dir.z) * sz.z) / 2;
      const p = proj(center.clone().addScaledVector(dir, half)), l = Math.hypot(p.x - c0.x, p.y - c0.y) || 1;
      anc[key] = { x: p.x, y: p.y, ox: (p.x - c0.x) / l, oy: (p.y - c0.y) / l };
    }
    for (const [key, m] of Object.entries(marksRef.current ?? {})) { const q = proj(new THREE.Vector3(m[0], m[1], m[2])); anc[key] = { x: q.x, y: q.y, ox: 0, oy: 0 }; }
    setAnchorPts(anc);
    setViewDir([Math.round(nDir.x), Math.round(nDir.y), Math.round(nDir.z)]);
    const items = allDimsW.map(d => {
      const fa = proj(d.fa), fb = proj(d.fb), da = proj(d.da), db = proj(d.db);
      const ox = da.x - fa.x, oy = da.y - fa.y, l = Math.hypot(ox, oy) || 1;
      const { pw, ph } = pillSize(String(d.length), fsG);
      return { fa, fb, da, db, length: d.length, out: { x: ox / l, y: oy / l }, cx: (da.x + db.x) / 2, cy: (da.y + db.y) / 2, hw: pw / 2, hh: ph / 2 };
    });
    const placed: Array<{ cx: number; cy: number; hw: number; hh: number }> = [];
    const hits = (cx: number, cy: number, hw: number, hh: number) => placed.some(pp => Math.abs(pp.cx - cx) < pp.hw + hw + 4 && Math.abs(pp.cy - cy) < pp.hh + hh + 4);
    setGround(items.map(it => {
      let push = 0; const step = Math.max(it.hh * 2, 16); let cx = it.cx, cy = it.cy, guard = 0;
      while (hits(cx, cy, it.hw, it.hh) && guard < 12) { push += step; cx = it.cx + it.out.x * push; cy = it.cy + it.out.y * push; guard++; }
      placed.push({ cx, cy, hw: it.hw, hh: it.hh });
      const shift = (p: Pt) => ({ x: p.x + it.out.x * push, y: p.y + it.out.y * push });
      return { fa: it.fa, fb: it.fb, da: shift(it.da), db: shift(it.db), cx, cy, value: it.length };
    }));
    disposables.forEach(d => d.dispose());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape?.geometry?.uuid, panelFrameOf(shape)?.geo, arrowRotated, az, canvasSize.w, canvasSize.h, anchorKey]);

  const onPointerDown = (e: React.PointerEvent) => {
    dragRef.current = { x: e.clientX, az: azRef.current };
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* yok say */ }
  };
  const onPointerMove = (e: React.PointerEvent) => { const d = dragRef.current; if (d) setAz(Math.max(-55, Math.min(55, d.az + (e.clientX - d.x) * 0.35))); };
  const onPointerUp = () => { dragRef.current = null; };
  const fsG = dimFs(canvasSize.w), asz = arrowSize(canvasSize.w);
  const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%' } as const;

  return (
    <div ref={wrapRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={onPointerUp}
      style={{ position: 'absolute', inset: 0, userSelect: 'none', cursor: 'ew-resize', touchAction: 'none' }}>
      <canvas ref={canvasRef} style={{ display: 'block', ...fill }} />
      <svg style={{ ...fill, pointerEvents: 'none', overflow: 'visible' }} viewBox={`0 0 ${canvasSize.w} ${canvasSize.h}`}>
        {ground.map((d, i) => (
          <g key={`gd-${i}`}>
            <line x1={d.fa.x} y1={d.fa.y} x2={d.da.x} y2={d.da.y} stroke={DIM_EXT} strokeWidth="0.7" />
            <line x1={d.fb.x} y1={d.fb.y} x2={d.db.x} y2={d.db.y} stroke={DIM_EXT} strokeWidth="0.7" />
            <DimArrows a={d.da} b={d.db} asz={asz} color={DIM_LINE} />
            <DimPill cx={d.cx} cy={d.cy} txt={String(d.value)} fs={fsG} />
          </g>
        ))}
      </svg>
      {overlay && canvasSize.w > 0 && <div style={{ ...fill, pointerEvents: 'none', cursor: 'default' }}>
        {overlay(anchorPts, canvasSize, viewDir, ground.map(d => { const { pw, ph } = pillSize(String(d.value), fsG); return { x: d.cx, y: d.cy, hw: pw / 2, hh: ph / 2 }; }))}
      </div>}
    </div>
  );
}

/* RAF / DİKME ŞEMASI: kalınlık kutucuğu yalnız değer girişi açar; üye seçimi yalnız LEVHAYA tıklayınca. */
const SCHEMA_PAD = 34;
function regionMask(boxes: CavityBox[], h: number, v: number) {
  const hsSet = new Set<number>(), vsSet = new Set<number>();
  for (const b of boxes) { hsSet.add(b.min[h]); hsSet.add(b.max[h]); vsSet.add(b.min[v]); vsSet.add(b.max[v]); }
  const hs = Array.from(hsSet).sort((a, b) => a - b), vs = Array.from(vsSet).sort((a, b) => a - b);
  const filled = (i: number, j: number) => {
    const ch = (hs[i] + hs[i + 1]) / 2, cv = (vs[j] + vs[j + 1]) / 2;
    return boxes.some(b => ch > b.min[h] && ch < b.max[h] && cv > b.min[v] && cv < b.max[v]);
  };
  return { hs, vs, filled };
}
type SchemaEdit = { kind: 'gap'; k: number; v: string } | { kind: 't'; i: number; v: string };
const widestRun = (runs: Array<[number, number]>) => runs.reduce((b, x) => (x[1] - x[0] > b[1] - b[0] ? x : b));
const BADGE_LABELS = ['Door ref', 'Back ref'] as const;
const GAP_LOCK_TITLE = {
  locked: 'Locked — fixed on resize and when other gaps are edited. Click: open',
  hold: 'Pinned — keeps its value when other gaps are edited, still scales with the volume on resize. Click: lock',
  open: 'Open — takes up changes from other gaps and scales with the volume on resize. Click: pin',
};

export function GroupSchematic({
  group, selectedIndex, memberLabels, doorRefs, backRefs, onEditGap, onToggleLock, onEditThickness, onSelectMember, onToggleDoorRef, onToggleBackRef,
  onEditBegin, onEditCancel,
}: {
  group: PanelGroup; selectedIndex: number;
  memberLabels: string[];
  doorRefs: boolean[]; backRefs: boolean[];
  /** preview=true → canlı önizleme (yalnız store dağılımı, rebuild yok); yoksa onay (yazım + rebuild). */
  onEditGap: (k: number, v: number, preview?: boolean) => void; onToggleLock: (k: number) => void;
  onEditThickness: (i: number, v: number, preview?: boolean) => void; onSelectMember: (i: number) => void;
  onToggleDoorRef: (i: number) => void; onToggleBackRef: (i: number) => void;
  /** Düzenleme başında kayıt alınır; Esc → kayıt geri yüklenir. */
  onEditBegin?: () => unknown; onEditCancel?: (snap: unknown) => void;
}) {
  const [wrapRef, width] = useElementWidth();
  // Canlı önizleme: her tuşta önizleme yazılır; Esc kaydı geri yükler ve blur onayını iptal eder.
  const ed = useEditSession<SchemaEdit>(onEditBegin, onEditCancel);
  const { editing, setEditing } = ed;
  const apply = (e: SchemaEdit, v: number, preview?: boolean) => {
    if (e.kind === 'gap') { if (v >= 0) { onEditGap(e.k, v, preview); return true; } } else if (v > 0) { onEditThickness(e.i, v, preview); return true; }
    return false;
  };
  useEffect(() => { setEditing(null); }, [group.id, group.count, selectedIndex >= 0]);

  const { cavity, gaps, axis } = group;
  const passiveIdx = passiveGapIndex(gaps, gaps.length);   // tek açık boşluk → pasif (kalanı toplar)
  const gsid = svgId('gs', group.id);
  const ts = memberThicknessesOf(group);
  const barsHorizontal = axis === 1;
  const height = PREVIEW_HEIGHT;
  // Sayım yönü: facing>0 → hacmin MİN tarafından, facing<0 → MAX tarafından.
  const facing = groupFacing(group);
  const stackOrigin = facing > 0 ? cavity.min[axis] : cavity.max[axis];
  const starts = panelStarts(cavity, axis, facing, gaps, ts);

  // Bölge silueti: iki aday görünüşten ŞEKLİ gösteren seçilir (ikisi de dikdörtgense ön görünüş); levha/pill maskeye kırpılır.
  const region = group.region && group.region.length ? group.region : [cavity];
  const view = useMemo(() => {
    const views: Array<[number, number]> = barsHorizontal ? [[0, 1], [2, 1]] : [[axis, 1], [axis, axis === 0 ? 2 : 0]];
    const cands = views.map(([h, v]) => {
      const m = regionMask(region, h, v); const loops = traceMaskLoops(m.hs, m.vs, m.filled);
      return { h, v, m, loops, shaped: loops.length > 1 || loops.some(l => l.length > 4) };
    });
    return cands[0].shaped || !cands[1].shaped ? cands[0] : cands[1];
  }, [region, barsHorizontal]);
  const { h: hAxis, v: vAxis, m: mask, loops } = view;
  // Temsili kare çizim: dizilim ekseninde dünya → px parça-doğrusal, böylece L/U siluet de aynı haritayla çizilir.
  const innerW = width - 2 * SCHEMA_PAD, innerH = height - 2 * SCHEMA_PAD;
  const S = Math.max(40, Math.min(innerW, innerH));
  const ox = SCHEMA_PAD + (innerW - S) / 2, oy = SCHEMA_PAD + (innerH - S) / 2;
  const crossAxis = barsHorizontal ? hAxis : vAxis;
  const nBars = starts.length;
  const barPx = Math.max(3, Math.min(7, S / Math.max(1, (nBars + 1) * 4)));
  const tMin = ts.length ? Math.max(1, Math.min(...ts)) : 1;
  const barPxOf = (i: number) => Math.min(barPx * 3, barPx * ((ts[i] ?? tMin) / tMin));
  const barPxSum = starts.reduce((a, _, i) => a + barPxOf(i), 0);
  // Kırılma noktaları stackOrigin'den yürür; facing<0 ise mapStack için dünya-artan sıraya çevrilir.
  const stackMap = useMemo(() => {
    const wb: number[] = [stackOrigin], pb: number[] = [0];
    const gSum = gaps.reduce((a, g) => a + Math.max(0, g.value), 0);
    const avail = Math.max(0, S - barPxSum);
    let w = stackOrigin, p = 0;
    gaps.forEach((g, k) => {
      w += facing * Math.max(0, g.value); p += gSum > 1e-6 ? (Math.max(0, g.value) / gSum) * avail : avail / gaps.length;
      wb.push(w); pb.push(p);
      if (k < nBars) { w += facing * ts[k]; p += barPxOf(k); wb.push(w); pb.push(p); }
    });
    if (facing < 0) { const pEnd = pb[pb.length - 1]; wb.reverse(); pb.reverse(); for (let i = 0; i < pb.length; i++) pb[i] = pEnd - pb[i]; }
    return { wb, pb };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cavity, axis, facing, stackOrigin, gaps, S, nBars, barPx, barPxSum, ts.join('/')]);
  const mapStack = (w: number) => {
    const { wb, pb } = stackMap;
    if (w <= wb[0]) return pb[0];
    for (let i = 1; i < wb.length; i++) {
      if (w <= wb[i]) { const d = wb[i] - wb[i - 1]; return d > 1e-9 ? pb[i - 1] + ((w - wb[i - 1]) / d) * (pb[i] - pb[i - 1]) : pb[i]; }
    }
    return Math.min(S, pb[pb.length - 1]);
  };
  const crossSpan = Math.max(boxSpan(cavity, crossAxis), 1);
  const mapCross = (w: number) => ((w - cavity.min[crossAxis]) / crossSpan) * S;
  const sx = (wh: number) => ox + (hAxis === axis ? mapStack(wh) : mapCross(wh));
  const sy = (wv: number) => oy + S - (vAxis === axis ? mapStack(wv) : mapCross(wv));
  /** Dizilim (stack) ve çapraz (cross) koordinattan ekran noktası. */
  const at = (stack: number, cross: number): Pt => (barsHorizontal ? { x: sx(cross), y: sy(stack) } : { x: sx(stack), y: sy(cross) });
  const silhouettePath = loops.map(l => l.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ') + ' Z').join(' ');
  const runsAt = (a0: number, a1: number): Array<[number, number]> => {
    const stackPl = barsHorizontal ? mask.vs : mask.hs, crossPl = barsHorizontal ? mask.hs : mask.vs;
    const layers: number[] = [];
    for (let j = 0; j < stackPl.length - 1; j++) if (stackPl[j] < a1 - 0.5 && stackPl[j + 1] > a0 + 0.5) layers.push(j);
    const out: Array<[number, number]> = [];
    let run: [number, number] | null = null;
    for (let i = 0; i <= crossPl.length - 1; i++) {
      const on = i < crossPl.length - 1 && layers.length > 0 && layers.every(j => (barsHorizontal ? mask.filled(i, j) : mask.filled(j, i)));
      if (on) { if (!run) run = [crossPl[i], crossPl[i + 1]]; else run[1] = crossPl[i + 1]; }
      else if (run) { out.push(run); run = null; }
    }
    return out;
  };
  /** Levha i'nin ekran kutusu (çapraz aralık r üzerinde). */
  const barBox = (i: number, r: [number, number]) => {
    const st = starts[i], a = at(st, r[0]), b = at(st + ts[i], r[1]);
    return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
  };

  const fs = schemFs(width), fsT = schemFsT(fs), cfsB = chipFs(fsT), asz = arrowSize(width);
  let cursor = stackOrigin;
  const pills = gaps.map((g, k) => {
    const a = cursor, b = cursor + facing * g.value; cursor = b + facing * (ts[k] ?? 0);
    const mid = (a + b) / 2;
    const txt = String(round1(g.value));
    const { pw, ph } = pillSize(txt, fs);
    // L bölgede pill boş kısma düşmesin: en geniş DOLU aralığın ortası.
    const runs = runsAt(mid - 0.5, mid + 0.5);
    const widest = runs.length ? widestRun(runs) : null;
    const crossMid = widest ? (widest[0] + widest[1]) / 2 : (cavity.min[crossAxis] + cavity.max[crossAxis]) / 2;
    let { x: cx, y: cy } = at(mid, crossMid);
    const gapPx = Math.abs(mapStack(b) - mapStack(a));
    if (!barsHorizontal && gapPx < pw + 6) cy += (k % 2 === 0 ? -1 : 1) * (ph * 0.75);
    if (barsHorizontal && gapPx < ph + 6) cx += (k % 2 === 0 ? -1 : 1) * (pw * 0.6);
    return { k, cx, cy, pw, ph, txt, a, b, crossMid };
  });
  // Kalınlık pill'i ve üye numarası levhanın iki ucunda (yatay levhada sağ / sol, düşeyde üst / alt).
  const ends = starts.map((st, i) => {
    const mid = st + ts[i] / 2;
    const txt = String(round1(ts[i])), lbl = memberLabels[i] ?? String(i + 1);
    const t = pillSize(txt, fsT), n = pillSize(lbl, fsT);
    return barsHorizontal
      ? { i, txt, lbl, ...t, cx: Math.min(ox + S + 6 + t.pw / 2, width - t.pw / 2 - 2), cy: sy(mid), nx: Math.max(ox - 6 - n.pw / 2, n.pw / 2 + 2), ny: sy(mid) }
      : { i, txt, lbl, ...t, cx: sx(mid), cy: Math.max(oy - 6 - t.ph / 2, t.ph / 2 + 2), nx: sx(mid), ny: Math.min(oy + S + 6 + n.ph / 2, height - n.ph / 2 - 2) };
  });

  const commit = () => {
    if (!editing || ed.wasCancelled()) return;   // Esc sonrası blur: onay yok
    const v = parseNum(editing.v);
    setEditing(null);
    if (isNaN(v) || !apply(editing, v)) ed.revert();
  };
  const HIT = 5;
  const bar = (key: string, i: number, b: { x0: number; y0: number; x1: number; y1: number }) => {
    const on = i === selectedIndex;
    const tip = `Panel ${memberLabels[i] ?? i + 1} · ${round1(ts[i])} mm — click to select`;
    return (
      <g key={key} style={{ cursor: 'pointer' }} onClick={e => { stop(e); onSelectMember(i); }}>
        <rect x={b.x0} y={b.y0} width={b.x1 - b.x0} height={b.y1 - b.y0} rx={1.5} fill={on ? `url(#${gsid}-on)` : `url(#${gsid}-part)`}
          stroke={on ? SOFT.onStroke : SOFT.partStroke} strokeWidth={on ? 1.1 : 0.8} style={{ filter: SOFT.shadow }} />
        <rect x={b.x0 - HIT} y={b.y0 - HIT} width={b.x1 - b.x0 + 2 * HIT} height={b.y1 - b.y0 + 2 * HIT} fill="transparent"><title>{tip}</title></rect>
      </g>
    );
  };
  /* Levha rozetleri (kapak / arkalık sınırı): levhanın uzunluğu boyunca dizilir → üye sayısı artsa da çakışmaz. */
  const barBadges = (i: number, b: { x0: number; y0: number; x1: number; y1: number }) => {
    const lbl = memberLabels[i] ?? String(i + 1);
    // Rozet uzunluğu (levha yönünde) = pill genişliği; ilki levhanın ucundan 6 px içeride, aralarında 5 px.
    const ws = BADGE_LABELS.map(t => pillSize(t, cfsB).pw);
    const along = (k: number) => 6 + ws.slice(0, k).reduce((a, w) => a + w + 5, 0) + ws[k] / 2;
    const spot = (k: number): [number, number] => (barsHorizontal ? [b.x1 - along(k), (b.y0 + b.y1) / 2] : [(b.x0 + b.x1) / 2, b.y0 + along(k)]);
    const badge = (k: 0 | 1, on: boolean, tip: string, onClick: () => void) => {
      const [cx, cy] = spot(k);
      return (
        <g key={`${k ? 'back' : 'door'}-${i}`} style={{ cursor: 'pointer' }} onClick={e => { stop(e); onClick(); }}>
          <Chip cx={cx} cy={cy} txt={BADGE_LABELS[k]} fs={cfsB} tone={on ? CHIP.on : CHIP.base} rot={barsHorizontal ? 0 : -90} />
          <title>{tip}</title>
        </g>
      );
    };
    return (
      <g key={`badges-${i}`}>
        {badge(0, !!doorRefs[i], doorRefs[i]
          ? `Panel ${lbl}: door reference ON — doors are built from this panel's edges. Click to remove`
          : `Panel ${lbl}: mark as door reference (doors are built from this panel's edges)`, () => onToggleDoorRef(i))}
        {badge(1, !!backRefs[i], backRefs[i]
          ? `Panel ${lbl}: back panel reference ON — click to remove`
          : `Panel ${lbl}: mark as back panel reference (the back panel ends at / splits at this panel)`, () => onToggleBackRef(i))}
      </g>
    );
  };
  // Sayım yönü oku: dizilimin başladığı köşede kırmızı ok.
  const facingArrow = (() => {
    const len = 18, m = 9, horiz = hAxis === axis;
    const x0 = horiz ? (facing > 0 ? ox + m : ox + S - m) : ox + m;
    const y0 = horiz ? oy + m : (facing > 0 ? oy + S - m : oy + m);
    const x1 = horiz ? x0 + facing * len : x0, y1 = horiz ? y0 : y0 - facing * len;
    const ang = Math.atan2(y1 - y0, x1 - x0), arm = 6.5, f = (n: number) => n.toFixed(1);
    const ax = (k: number) => f(x1 - arm * Math.cos(ang + k * Math.PI / 4)), ay = (k: number) => f(y1 - arm * Math.sin(ang + k * Math.PI / 4));
    return `M${f(x0)},${f(y0)} L${f(x1)},${f(y1)} M${ax(1)},${ay(1)} L${f(x1)},${f(y1)} L${ax(-1)},${ay(-1)}`;
  })();
  const editPill = editing ? (editing.kind === 'gap' ? pills[editing.k] : ends[editing.i]) : undefined;

  return (
    <div ref={wrapRef} className={PREVIEW_FRAME} style={{ background: PREVIEW_BG, height }}>
      <style>{SCHEMATIC_CSS}</style>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', fontFamily: UI_FONT }}>
        <SoftDefs id={gsid} />
        <path d={silhouettePath} fill={SOFT.area} stroke={SOFT.areaStroke} strokeWidth={1} strokeLinejoin="round" fillRule="evenodd" />
        <g style={{ pointerEvents: 'none' }} opacity={0.95}>
          <path d={facingArrow} fill="none" stroke="#ea580c" strokeWidth={2} strokeLinecap="butt" strokeLinejoin="miter" />
          <title>Gaps and members are counted from this side</title>
        </g>
        {starts.map((st, i) => runsAt(st, st + ts[i]).map((r, ri) => bar(`bar-${i}-${ri}`, i, barBox(i, r))))}
        {starts.map((st, i) => {
          const runs = runsAt(st, st + ts[i]);
          return runs.length ? barBadges(i, barBox(i, widestRun(runs))) : null;
        })}
        {ends.map(p => {
          const on = p.i === selectedIndex;
          return (
            <DimPill key={`t-${p.i}`} cx={p.cx} cy={p.cy} txt={p.txt} fs={fsT} fill={on ? '#fff7ed' : '#f5f2ec'} stroke={on ? '#f97316' : SOFT.pillStroke}
              strokeWidth={on ? 1 : 0.7} color={on ? '#c2410c' : '#57534e'} hideText={editing?.kind === 't' && editing.i === p.i}
              title={`Panel ${memberLabels[p.i] ?? p.i + 1} thickness — click to edit`}
              onClick={e => { stop(e); ed.begin({ kind: 't', i: p.i, v: p.txt }); }} />
          );
        })}
        {ends.map(n => {
          const on = n.i === selectedIndex;
          return (
            <text key={`n-${n.i}`} x={n.nx} y={n.ny + fsT * 0.36} textAnchor="middle" fontSize={fsT} fontWeight={on ? 700 : 600} fill={on ? '#ea580c' : SOFT.label}
              fontFamily={UI_FONT} style={{ fontVariantNumeric: 'tabular-nums', pointerEvents: 'none', userSelect: 'none' }}>{n.lbl}</text>
          );
        })}
        {pills.map(p => {
          const mode = gapMode(gaps[p.k]);
          const a = at(p.a, p.crossMid), b = at(p.b, p.crossMid);
          if (passiveIdx === p.k) return (
            <g key={`gap-${p.k}`} className="yago-gap passive" style={{ cursor: 'not-allowed' }}>
              <DimArrows a={a} b={b} asz={asz} color={DIM_LINE} />
              <PassivePill cx={p.cx} cy={p.cy} txt={p.txt} fs={fs} title="Gap — remainder (all other gaps pinned or locked); open one to edit" />
            </g>
          );
          const locked = mode === 'locked', edited = mode === 'hold';
          return (
            <g key={`gap-${p.k}`} className={`yago-gap${locked ? ' locked' : ''}`}>
              <DimArrows a={a} b={b} asz={asz} color={locked ? '#f59e0b' : DIM_LINE} />
              <DimPill cx={p.cx} cy={p.cy} txt={p.txt} fs={fs} fill={locked || edited ? '#fff7ed' : '#ffffff'}
                stroke={locked ? '#f97316' : edited ? '#fbbf24' : SOFT.pillStroke} strokeWidth={locked || edited ? 1 : 0.7}
                color={locked ? '#c2410c' : edited ? '#9a3412' : '#44403c'} hideText={editing?.kind === 'gap' && editing.k === p.k}
                title={edited ? 'Pinned gap — click to edit (open gaps take up the difference)' : 'Edit gap (open gaps take up the difference)'}
                onClick={e => { stop(e); ed.begin({ kind: 'gap', k: p.k, v: p.txt }); }} />
              <LockBadge cx={p.cx + p.pw / 2 + LOCK_OFF} cy={p.cy} locked={locked} edited={edited} onClick={() => onToggleLock(p.k)}
                title={GAP_LOCK_TITLE[locked ? 'locked' : edited ? 'hold' : 'open']} holdIcon />
            </g>
          );
        })}
      </svg>
      {editing && editPill && (
        <PillEditInput at={editPill} fs={editing.kind === 'gap' ? fs : fsT} value={editing.v} onCommit={commit} onCancel={ed.cancel}
          onChange={raw => {
            const next = { ...editing, v: raw } as SchemaEdit; setEditing(next);
            const v = parseNum(raw); if (!isNaN(v)) apply(next, v, true);
          }} />
      )}
    </div>
  );
}

// ═════════════════════════════════════════ 3. KAPAK / ARKALIK ORTAK ÇEKİRDEĞİ ═════════════════════════════════════════
/* KAPAK / ARKALIK ŞEMASI ORTAK ÇEKİRDEĞİ — yalnız çizim ve yerleşim: ekran haritası, bantlar, zincirler, pill şeritleri, rozetler. */

const PART_INSET = 1.5;   // parçalar içeri çizilir ki 3 mm boşluklar görünsün
const BAND_MIN = 6;
const CHAIN_OFF_H = 27;          // alt bant ve ortadaki rozetle çakışmasın
const CHAIN_OFF_V = 38;          // pill'ler yatay geniş, sağ bant rozetini aşsın
const CHAIN_STEP = 16;
const PILL_LANE_GAP = 3;

type Axis = 'u' | 'v';
export type Box4 = { u0: number; u1: number; v0: number; v1: number };
type PxBox = { x0: number; y0: number; x1: number; y1: number };
type Rect = { x: number; y: number; w: number; h: number };
type SchemEdit = { key: string; v: string };
/** Ölçü zinciri öğesi (a..b mm). `span`: boşluğun çapraz eksendeki gerçek uzunluğu — pill ortasına yerleşir. */
export type ChainItem = {
  key: string; kind: 'size' | 'gap'; a: number; b: number; txt: string; title: string; locked?: boolean; edited?: boolean; passive?: boolean;
  onLock?: () => void; lockTitle?: string; commit: (v: number) => void; preview?: (v: number) => void; min: number; span?: [number, number];
};
type Chain = { horiz: boolean; pos: number; items: ChainItem[] };
/** Düzenlenebilir değerin kutusu (pill / rozet). */
export type EditTarget = { cx: number; cy: number; pw: number; ph: number; f: number; item: ChainItem };
type Pill = EditTarget & { key: string; horiz: boolean; deg?: number; lock?: Pt };
/** Rozet ekseni: merkez, birim yön ve yarı boy — rozet bu eksen boyunca kaydırılır. */
export type ChipAxis = { cx: number; cy: number; ux: number; uy: number; half: number };

export const isAdditive = (e: React.MouseEvent) => e.shiftKey || e.ctrlKey || e.metaKey;
const ptsPath = (pts: Pt[]) => pts.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ') + ' Z';
const rectPts = (b: PxBox): Pt[] => [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }, { x: b.x0, y: b.y1 }];
/** Yazı okunur yönde (−90°..90°); % yerine döngü: JS % negatifte işaret korur. */
const readableDeg = (deg: number) => { while (deg > 90) deg -= 180; while (deg < -90) deg += 180; return deg; };
/** Aralık en az `min` (ortasından açılır). */
export const widen = (lo: number, hi: number, min: number): [number, number] => (hi - lo < min ? [(lo + hi) / 2 - min / 2, (lo + hi) / 2 + min / 2] : [lo, hi]);
export const crossOf = (r: Box4, ax: Axis): [number, number] => (ax === 'u' ? [r.v0, r.v1] : [r.u0, r.u1]);

/* ───────────── EKRAN HARİTASI ───────────── */

/** mm (u, v) → px; eksenler ayrı ölçeklenir, aynalı görünüşte ters akar. x1 / y1 = çizim alanı sınırı. */
export function schemView(rect: Box4, ox: number, oy: number, SW: number, SH: number, mirrorU: boolean, mirrorV: boolean, x1: number, y1: number) {
  const duR = Math.max(1e-6, rect.u1 - rect.u0), dvR = Math.max(1e-6, rect.v1 - rect.v0);
  const sx = (u: number) => (mirrorU ? ox + SW - ((u - rect.u0) / duR) * SW : ox + ((u - rect.u0) / duR) * SW);
  const sy = (v: number) => (mirrorV ? oy + ((v - rect.v0) / dvR) * SH : oy + ((rect.v1 - v) / dvR) * SH);
  const toMm = ([x, y]: number[]): Pt => ({
    x: rect.u0 + (mirrorU ? (ox + SW - x) : (x - ox)) * duR / SW,
    y: mirrorV ? rect.v0 + (y - oy) * dvR / SH : rect.v1 - (y - oy) * dvR / SH,
  });
  return {
    sx, sy, ox, oy, SW, SH, duR, dvR, mirrorU, mirrorV,
    toPx: (q: Pt): Pt => ({ x: sx(q.x), y: sy(q.y) }),
    /** mm kutusunun px kutusu, `inset` px içeri. */
    box: (r: Box4, inset = 0): PxBox => ({
      x0: Math.min(sx(r.u0), sx(r.u1)) + inset, x1: Math.max(sx(r.u0), sx(r.u1)) - inset,
      y0: Math.min(sy(r.v1), sy(r.v0)) + inset, y1: Math.max(sy(r.v1), sy(r.v0)) - inset,
    }),
    clampX: (x: number) => Math.max(2, Math.min(x1, x)),
    clampY: (y: number) => Math.max(2, Math.min(y1, y)),
    /** Çizim alanı (mm): açılı / pahlı levha zarfı buna kırpılır. */
    areaMm: [[2, 2], [x1, 2], [x1, y1], [2, y1]].map(toMm),
  };
}
export type SchemView = ReturnType<typeof schemView>;
/** Açılı levha şeridinin en ince kalınlığı (mm) = BAND_MIN px. */
export const cutMinMm = (v: SchemView) => BAND_MIN * v.dvR / v.SH;
/** Ekrandaki yan adı (dikeyde Left / Right, yatayda Top / Bottom); `lead` = aynasız görünüşte sol / üst taraf. */
export const sideLabel = (vertical: boolean, lead: boolean, v: SchemView) =>
  (vertical ? (lead !== v.mirrorU ? 'Left' : 'Right') : (lead !== v.mirrorV ? 'Top' : 'Bottom'));
export const edgeLabel = (vertical: boolean, k: EdgeKey | undefined, v: SchemView) => sideLabel(vertical, vertical ? k === 'uMin' : k === 'vMax', v);
export const leafIds = (n: SolvedNode): string[] => treeLeaves(n).map(l => l.id);
/** Kökten düğüme kimlik yolu. */
export function nodePath(root: SolvedNode, id: string): string[] {
  const out: string[] = [];
  const dfs = (n: SolvedNode): boolean => {
    out.push(n.id);
    if (n.id === id) return true;
    if (n.kind === 'split') for (const c of n.children) if (dfs(c)) return true;
    out.pop(); return false;
  };
  dfs(root);
  return out;
}

/* ───────────── LEVHA BANTLARI ───────────── */

type NearLike = { kind: Axis; a0: number; a1: number; c0: number; c1: number; poly?: Pt[]; ref?: unknown; joint?: unknown };
/** Sınır levhası bandı (px): kalınlık ≥ BAND_MIN; dikdörtgen olmayan levhada `pts` gerçek zarf. `aligned` = bağlı derz. */
export function bandGeom(np: NearLike, v: SchemView) {
  const vertical = np.kind === 'u';
  const along = vertical ? v.sx : v.sy, across = vertical ? v.sy : v.sx, clamp = vertical ? v.clampY : v.clampX;
  const [a0, a1] = widen(Math.min(along(np.a0), along(np.a1)), Math.max(along(np.a0), along(np.a1)), BAND_MIN);
  const c0 = clamp(Math.min(across(np.c0), across(np.c1))), c1 = clamp(Math.max(across(np.c0), across(np.c1)));
  let x = vertical ? a0 : c0, y = vertical ? c0 : a0, w = vertical ? a1 - a0 : c1 - c0, h = vertical ? c1 - c0 : a1 - a0;
  let pts: Pt[] = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  const hull = np.poly ? clipPolyToConvex(np.poly, v.areaMm) : [];
  if (hull.length >= 3) {
    pts = hull.map(v.toPx);
    const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
    x = Math.min(...xs); y = Math.min(...ys); w = Math.max(...xs) - x; h = Math.max(...ys) - y;
  }
  return { vertical, x, y, w, h, pts, aligned: !!np.ref && !!np.joint };
}
export const bandAxis = (b: Rect & { vertical: boolean }): ChipAxis =>
  ({ cx: b.x + b.w / 2, cy: b.y + b.h / 2, ux: b.vertical ? 0 : 1, uy: b.vertical ? 1 : 0, half: (b.vertical ? b.h : b.w) / 2 });
/** Açılı levha şeridi (px): ağırlık merkezi ve okunur yöndeki açısı. */
export function cutBandGeom(cb: { poly: Pt[]; dir: Pt }, v: SchemView) {
  const pts = cb.poly.map(v.toPx);
  const cx = pts.reduce((a, q) => a + q.x, 0) / pts.length, cy = pts.reduce((a, q) => a + q.y, 0) / pts.length;
  return { pts, cx, cy, deg: readableDeg(Math.atan2((v.mirrorV ? 1 : -1) * cb.dir.y, (v.mirrorU ? -1 : 1) * cb.dir.x) * 180 / Math.PI) };
}
export const cutAxis = (cb: { pts: Pt[]; cx: number; cy: number; deg: number }): ChipAxis => {
  const rad = cb.deg * Math.PI / 180, ux = Math.cos(rad), uy = Math.sin(rad);
  return { cx: cb.cx, cy: cb.cy, ux, uy, half: Math.max(...cb.pts.map(q => Math.abs((q.x - cb.cx) * ux + (q.y - cb.cy) * uy))) };
};
/** Bandın parçaların ALTINDA kalan kısımları (taralı, kesikli çizilir). */
const hiddenParts = (pts: Pt[], members: Box4[], v: SchemView) => members.flatMap(m => {
  const b = v.box(m, PART_INSET);
  if (b.x1 - b.x0 < 0.5 || b.y1 - b.y0 < 0.5) return [];
  const part = clipPolyToConvex(pts, rectPts(b));
  return part.length >= 3 && Math.abs(polyArea(part)) > 0.5 ? [part] : [];
});
/** Üyelerin `dir` yönündeki en uzun kenarı (eğik kenar). */
export function longestEdgeAlong<M extends { poly?: Pt[] }>(members: M[], dir: Pt, keep: (m: M) => boolean = () => true) {
  let best: { a: Pt; b: Pt; len: number; m: M } | null = null;
  for (const m of members) {
    if (!m.poly || !keep(m)) continue;
    for (let i = 0; i < m.poly.length; i++) {
      const a = m.poly[i], b = m.poly[(i + 1) % m.poly.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1 || Math.abs((b.x - a.x) * dir.y - (b.y - a.y) * dir.x) / len > 0.01) continue;
      if (!best || len > best.len) best = { a, b, len, m };
    }
  }
  return best;
}
/** Eğik kenarlar: kesilen kenarı olan her açılı şeridin, üyelerdeki en uzun eşyönlü kenarı. Düz kenar zincirlerinde o kenar GÖSTERİLMEZ. */
export const slopeSegsOf = <C extends { edge: EdgeKey | null; dir: Pt }, M extends { poly?: Pt[] }>(cutBands: C[], members: M[]) =>
  cutBands.flatMap(cb => {
    if (!cb.edge) return [];
    const best = longestEdgeAlong(members, cb.dir);
    return best ? [{ cb, edge: cb.edge, ...best }] : [];
  });
/** Eğik kenar pill'i: kenarın ortasında, kenar yönünde döndürülmüş; `off` px parçanın içine (+) / dışına (−). */
export function slopePill(sg: { a: Pt; b: Pt; m: { poly?: Pt[] } }, v: SchemView, fs: number, item: ChainItem, off: number): Pill {
  const a = v.toPx(sg.a), b = v.toPx(sg.b), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1, tx = (b.x - a.x) / L, ty = (b.y - a.y) / L;
  const poly = sg.m.poly!, cxm = poly.reduce((s0, q) => s0 + v.sx(q.x), 0) / poly.length, cym = poly.reduce((s0, q) => s0 + v.sy(q.y), 0) / poly.length;
  let nx = -ty, ny = tx;
  if (nx * (cxm - mid.x) + ny * (cym - mid.y) < 0) { nx = -nx; ny = -ny; }
  const { pw, ph } = pillSize(item.txt, fs);
  return { key: item.key, cx: mid.x + nx * off, cy: mid.y + ny * off, pw, ph, f: fs, item, horiz: true, deg: readableDeg(Math.atan2(ty, tx) * 180 / Math.PI) };
}

/* ───────────── ÖLÇÜ ZİNCİRLERİ ───────────── */

/** Çokgenin `ax` = val doğrusu üzerindeki kesişim aralığı (çapraz eksende). */
function lineSpan(poly: Pt[], ax: Axis, val: number): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const pa = ax === 'u' ? a.x : a.y, pb = ax === 'u' ? b.x : b.y;
    if ((pa - val) * (pb - val) > 0 || Math.abs(pb - pa) < 1e-9) continue;
    const t = (val - pa) / (pb - pa), q = ax === 'u' ? a.y + t * (b.y - a.y) : a.x + t * (b.x - a.x);
    lo = Math.min(lo, q); hi = Math.max(hi, q);
  }
  return hi - lo > 0.5 ? [lo, hi] : null;
}
const clampSpan = (sp: [number, number], c: [number, number]): [number, number] => {
  const lo = Math.max(sp[0], Math.min(c[0], c[1])), hi = Math.min(sp[1], Math.max(c[0], c[1]));
  return hi - lo > 1 ? [lo, hi] : sp;
};
/** Ölçü zincirleri + boşluk şeritleri; `outline` = kutunun (açılı) mm çokgeni. */
export function chainKit(v: SchemView, outline: (r: Box4) => Pt[]) {
  const chains: Chain[] = [], strips: Rect[] = [];
  const slots = new Map<string, { h: number; v: number }>();   // bölge başına aynı yöndeki zincir sayısı (kademe)
  const memo = new Map<string, Pt[]>();
  const outlineOf = (r: Box4) => {
    const key = `${r.u0.toFixed(2)},${r.u1.toFixed(2)},${r.v0.toFixed(2)},${r.v1.toFixed(2)}`;
    let o = memo.get(key);
    if (!o) { o = outline(r); memo.set(key, o); }
    return o;
  };
  /** R'nin ax = val doğrusundaki uzunluğu; `on` verilirse o bölgeye kırpılır. */
  const spanAt = (R: Box4, ax: Axis, val: number, on?: Box4) => {
    const sp = lineSpan(outlineOf(R), ax, val) ?? crossOf(R, ax);
    return on ? clampSpan(sp, crossOf(on, ax)) : sp;
  };
  return {
    chains, strips,
    jointSpan: (R: Box4, ax: Axis, a: number, b: number, on?: Box4) => spanAt(R, ax, (a + b) / 2, on),
    /** Doğru kenarın 0.5 mm içinden geçer (tam kenarda kesişim belirsiz). */
    edgeSpan: (R: Box4, k: EdgeKey, on?: Box4) => spanAt(R, k === 'uMin' || k === 'uMax' ? 'u' : 'v',
      k === 'uMin' ? R.u0 + 0.5 : k === 'uMax' ? R.u1 - 0.5 : k === 'vMin' ? R.v0 + 0.5 : R.v1 - 0.5, on),
    /** Boşluk şeridi: `ax` ekseninde a..b (en az 3 px), çapraz eksende c. */
    strip: (ax: Axis, a: number, b: number, [c0, c1]: [number, number]) => {
      let { x0, x1, y0, y1 } = v.box(ax === 'u' ? { u0: a, u1: b, v0: c0, v1: c1 } : { u0: c0, u1: c1, v0: a, v1: b });
      if (ax === 'u') [x0, x1] = widen(x0, x1, 3); else [y0, y1] = widen(y0, y1, 3);
      strips.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    },
    /** Zincir bölgenin alt (yatay) / sağ (düşey) kenarının içinde; aynı bölgede aynı yöndeki her yeni zincir bir adım içeride. */
    pushChain: (on: Box4 & { id: string }, horiz: boolean, items: ChainItem[]) => {
      if (!items.length) return;
      const sl = slots.get(on.id) ?? { h: 0, v: 0 }; slots.set(on.id, sl);
      const b = v.box(on);
      const pos = horiz ? b.y1 - CHAIN_OFF_H - CHAIN_STEP * sl.h : b.x1 - CHAIN_OFF_V - CHAIN_STEP * sl.v;
      if (horiz) sl.h++; else sl.v++;
      chains.push({ horiz, pos, items });
    },
  };
}
type ChainKit = ReturnType<typeof chainKit>;
export type ChainParts<N extends SolvedNode> = {
  size: (P: SplitOf<N>, i: number, a: number, b: number, horiz: boolean) => ChainItem;
  /** Bölme yokken alanın tamamı (`ax` yönünde). */
  full: (ax: Axis, on: N) => ChainItem[];
  gapTitle: string;
  onGap: (splitId: string, k: number, v: number, preview?: boolean) => void;
  /** true → bu derzde zincirde ara yok (levhaya bağlı derz). */
  hideGap?: (P: SplitOf<N>, k: number) => boolean;
  /** Bölge alanın kenarına değiyorsa kenar boşluğu öğesi (`end` = bitiş ucu; `on` = zincirin bölgesi). */
  edge?: (n: N, horiz: boolean, end: boolean, at: number, on?: N) => ChainItem | null;
};
/** Seçili bölgenin zincirleri: bölmede kendi ölçüleri, yaprakta üst bölmedeki yeri. */
export function regionChains<N extends SolvedNode>(kit: ChainKit, root: N, n: N, parts: ChainParts<N>) {
  const gap = (P: SplitOf<N>, k: number, a: number, b: number, on: N, clampOn?: N): ChainItem[] => {
    if (parts.hideGap?.(P, k)) return [];
    kit.strip(P.axis, a, b, crossOf(on, P.axis));
    return [{ key: `sgap-${P.id}-${k}`, kind: 'gap', a, b, txt: fmt1(P.gaps[k] ?? 0), title: parts.gapTitle, min: 0,
      span: kit.jointSpan(P, P.axis, a, b, clampOn), commit: x => parts.onGap(P.id, k, x), preview: x => parts.onGap(P.id, k, x, true) }];
  };
  const edge = (m: N, horiz: boolean, end: boolean, at: number, on?: N): ChainItem[] => {
    const it = parts.edge?.(m, horiz, end, at, on);
    return it ? [it] : [];
  };
  const splitItems = (S: SplitOf<N>): ChainItem[] => {
    const horiz = S.axis === 'u', dir = horiz ? 1 : -1;
    let p = horiz ? S.u0 : S.v1;
    const items = edge(S, horiz, false, p);
    S.children.forEach((_c, i) => {
      const w = S.sizes[i]?.value ?? 0;
      items.push(parts.size(S, i, p, p + dir * w, horiz));
      p += dir * w;
      if (i < S.children.length - 1) { const g = S.gaps[i] ?? 0; items.push(...gap(S, i, p, p + dir * g, S)); p += dir * g; }
    });
    return [...items, ...edge(S, horiz, true, p)];
  };
  const placeItems = (m: N, P: SplitOf<N>, on: N): ChainItem[] => {
    const horiz = P.axis === 'u', dir = horiz ? 1 : -1;
    const idx = P.children.findIndex(c => c.id === m.id);
    if (idx < 0) return [];
    const start = horiz ? m.u0 : m.v1, end = start + dir * (P.sizes[idx]?.value ?? 0);
    const head = idx > 0 ? gap(P, idx - 1, start - dir * (P.gaps[idx - 1] ?? 0), start, on, on) : edge(m, horiz, false, start, on);
    const size = parts.size(P, idx, start, end, horiz);
    return [...head, size, ...(idx < P.children.length - 1 ? gap(P, idx, end, end + dir * (P.gaps[idx] ?? 0), on, on) : edge(m, horiz, true, end, on))];
  };
  const crossChain = (m: N, axis: Axis, on: N) => {
    let A: N = m, B = findParent(root, A.id);
    while (B && B.axis === axis) { A = B; B = findParent(root, B.id); }
    if (B) kit.pushChain(on, B.axis === 'u', placeItems(A, B, on));
    else kit.pushChain(on, axis !== 'u', parts.full(axis === 'u' ? 'v' : 'u', on));
  };
  if (n.kind === 'split') {
    const S = n as SplitOf<N>;
    kit.pushChain(n, S.axis === 'u', splitItems(S));
    crossChain(n, S.axis, n);
    return;
  }
  const P = findParent(root, n.id);
  if (P) { kit.pushChain(n, P.axis === 'u', placeItems(n, P, n)); crossChain(P, P.axis, n); }
  else { kit.pushChain(n, true, parts.full('u', n)); kit.pushChain(n, false, parts.full('v', n)); }
}

/* ───────────── PILL / KİLİT / ROZET YERLEŞİMİ ───────────── */

/** Çakışma önlemi: ölçü pill'leri sabit boşluk pill'lerine çarpmayan ilk şeride, sonra boşluk pill'leri (hiçbiri gizlenmez).
 *  Kilit ölçünün ucunda, çarpıyorsa karşı uç / yanlar. */
export function layoutPills(chains: Chain[], v: SchemView, fs: number, slopePills: Pill[], W: number, H: number): Pill[] {
  type LanePill = Pill & { fixed: boolean };
  const chainPills = chains.map(ch => ({ ch, all: ch.items.map((it): LanePill => {
    const { pw, ph } = pillSize(it.txt, fs);
    const along = ch.horiz ? v.sx : v.sy, mid = (along(it.a) + along(it.b)) / 2;
    const sc = it.kind === 'gap' && it.span ? (ch.horiz ? v.sy : v.sx)((it.span[0] + it.span[1]) / 2) : null;
    return { key: it.key, cx: ch.horiz ? mid : (sc ?? ch.pos), cy: ch.horiz ? (sc ?? ch.pos) : mid, pw, ph, f: fs, item: it, horiz: ch.horiz,
      fixed: sc != null };
  }) }));
  const fixedAll: Pill[] = [...chainPills.flatMap(c => c.all.filter(p => p.fixed)), ...slopePills];
  const boxHit = (x: number, y: number, w: number, h: number, q: Pill) => Math.abs(x - q.cx) < (w + q.pw) / 2 + 2 && Math.abs(y - q.cy) < (h + q.ph) / 2 + 2;
  const pills: Pill[] = chainPills.flatMap(({ ch, all }) => {
    const base = all.filter(p => !p.fixed).sort((a, b) => (ch.horiz ? a.cx - b.cx : a.cy - b.cy));
    // Dar kapakta ölçü, boşluk kutucuklarından kaçmak için 5 şeride kadar çıkar.
    const lanes: Array<Array<{ start: number; end: number }>> = [[], [], [], [], []];
    const spanOf = (p: Pill) => {
      const c = ch.horiz ? p.cx : p.cy, half = (ch.horiz ? p.pw : p.ph) / 2 + 1;
      return { start: c - half, end: c + half + (p.item.onLock ? LOCK_EXT : 0) };
    };
    const fits = (lane: number, { start, end }: { start: number; end: number }) => lanes[lane].every(q => end <= q.start || start >= q.end);
    const laneStep = Math.max(...base.map(p => (ch.horiz ? p.ph : p.pw)), 0) + PILL_LANE_GAP;
    const clear2D = (p: Pill, lane: number) => {
      const x = ch.horiz ? p.cx : p.cx - lane * laneStep, y = ch.horiz ? p.cy - lane * laneStep : p.cy;
      if (fixedAll.some(q => boxHit(x, y, p.pw, p.ph, q))) return false;
      if (!p.item.onLock) return true;
      const lx = ch.horiz ? x + p.pw / 2 + LOCK_OFF : x, ly = ch.horiz ? y : y + p.ph / 2 + LOCK_OFF;
      return !fixedAll.some(q => boxHit(lx, ly, 2 * LOCK_R, 2 * LOCK_R, q));
    };
    const place = (p: Pill, lane: number) => {
      lanes[lane].push(spanOf(p));
      if (lane > 0) { if (ch.horiz) p.cy -= lane * laneStep; else p.cx -= lane * laneStep; }
    };
    for (const p of base.filter(x => x.item.kind === 'size')) {
      const sp = spanOf(p);
      // Hiçbir şerit uymazsa 0. şerit: ölçü hep çizilir.
      place(p, [0, 1, 2, 3, 4].find(l => fits(l, sp) && clear2D(p, l)) ?? (fits(0, sp) ? 0 : fits(1, sp) ? 1 : 0));
    }
    for (const p of base.filter(x => x.item.kind === 'gap')) { const sp = spanOf(p); place(p, [0, 1, 2].find(l => fits(l, sp)) ?? 2); }
    return [...base, ...all.filter(p => p.fixed)];
  });
  pills.push(...slopePills);
  const locks: Pt[] = [];
  const clearOf = (x: number, y: number, self: Pill) =>
    x >= LOCK_R + 1 && x <= W - LOCK_R - 1 && y >= LOCK_R + 1 && y <= H - LOCK_R - 1 &&
    pills.every(q => q === self || Math.abs(x - q.cx) >= q.pw / 2 + LOCK_R + 2 || Math.abs(y - q.cy) >= q.ph / 2 + LOCK_R + 2) &&
    locks.every(l => Math.hypot(l.x - x, l.y - y) >= 2 * LOCK_R + 3);
  for (const p of pills) {
    if (!p.item.onLock) continue;
    const d = (p.horiz ? p.pw : p.ph) / 2 + LOCK_OFF, e = (p.horiz ? p.ph : p.pw) / 2 + LOCK_OFF;
    const cand = p.horiz ? [{ x: p.cx + d, y: p.cy }, { x: p.cx - d, y: p.cy }, { x: p.cx, y: p.cy + e }, { x: p.cx, y: p.cy - e }]
      : [{ x: p.cx, y: p.cy + d }, { x: p.cx, y: p.cy - d }, { x: p.cx + e, y: p.cy }, { x: p.cx - e, y: p.cy }];
    p.lock = cand.find(c => clearOf(c.x, c.y, p)) ?? cand[0];
    locks.push(p.lock);
  }
  return pills;
}
/** Bant rozeti çarpıyorsa bant boyunca kaydırılır; parça etiket bloğu da engeldir. */
export function chipPlacer(pills: Pill[], members: Box4[], v: SchemView, fsT: number) {
  const obstacles = pills.flatMap(p => {
    const o = [{ x: p.cx, y: p.cy, r: Math.max(p.pw, p.ph) / 2 }];
    if (p.lock) o.push({ ...p.lock, r: LOCK_R });
    return o;
  });
  for (const m of members) obstacles.push({ x: (v.sx(m.u0) + v.sx(m.u1)) / 2, y: (v.sy(m.v0) + v.sy(m.v1)) / 2, r: fsT * 2.6 });
  const spot = ({ cx, cy, ux, uy, half }: ChipAxis, cw: number): Pt => {
    const r = cw / 2 + 2, step = cw / 2 + 6;
    const free = (x: number, y: number) => obstacles.every(o => Math.hypot(o.x - x, o.y - y) >= o.r + r);
    for (let k = 0; k <= 12; k++) {
      const d = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step;
      if (Math.abs(d) > Math.max(0, half - cw / 2)) continue;
      const x = cx + ux * d, y = cy + uy * d;
      if (free(x, y)) return { x, y };
    }
    return { x: cx, y: cy };
  };
  return { obstacles, spot };
}

/* ───────────── DÜZENLEME ───────────── */

/** Şema değer düzenleme oturumu: kutu grup / seçim değişince kapanır — ağaç değişince KAPANMAMALI (canlı önizleme her tuşta yazar). */
export function useSchemEdit(
  onBegin: (() => unknown) | undefined, onCancel: ((snap: unknown) => void) | undefined, groupId: string, hasSel: boolean, selKey: string,
) {
  const ed = useEditSession<SchemEdit>(onBegin, onCancel);
  const { setEditing } = ed;
  useEffect(() => { setEditing(null); }, [groupId, hasSel, selKey, setEditing]);
  return ed;
}
type SchemEditSession = ReturnType<typeof useSchemEdit>;
/** Değer kutusu: her tuşta canlı önizleme; Enter / blur onaylar (geçersiz → önizleme geri alınır), Esc iptal eder. */
export function ChainEditInput({ ed, find }: { ed: SchemEditSession; find: (key: string) => EditTarget | undefined }) {
  const { editing, setEditing } = ed;
  const at = editing ? find(editing.key) : undefined;
  if (!editing || !at) return null;
  const valid = (raw: string) => {
    const v = parseNum(raw), p = find(editing.key);
    return isNaN(v) || !p || v < p.item.min ? null : { v, item: p.item };
  };
  const commit = () => {
    if (ed.wasCancelled()) return;   // Esc sonrası blur: onay yok
    const ok = valid(editing.v);
    setEditing(null);
    if (ok) ok.item.commit(ok.v); else ed.revert();
  };
  return (
    <PillEditInput at={at} fs={at.f} value={editing.v} onCommit={commit} onCancel={ed.cancel}
      onChange={raw => { setEditing({ ...editing, v: raw }); const ok = valid(raw); ok?.item.preview?.(ok.v); }} />
  );
}

/* ───────────── SVG PARÇALARI ───────────── */

const NO_PTR: React.CSSProperties = { pointerEvents: 'none' };
const NUM_TXT: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', pointerEvents: 'none', userSelect: 'none' };
const hatch = (gid: string, warm: boolean) => `url(#${gid}-hatch${warm ? '-on' : ''})`;
const HatchDef = ({ id, stroke, w }: { id: string; stroke: string; w: number }) => (
  <pattern id={id} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <line x1="0" y1="0" x2="0" y2="4" stroke={stroke} strokeWidth={w} />
  </pattern>
);
/** Şema çerçevesi: önizleme kutusu, SVG (parça gradyanları, levha taramaları, alan zemini) ve SVG üstü katman (değer kutusu). */
export function SchemFrame({ wrapRef, width, height, gid, view, overlay, children }: {
  wrapRef: React.RefObject<HTMLDivElement>; width: number; height: number; gid: string; view: SchemView; overlay: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <div ref={wrapRef} className={PREVIEW_FRAME} style={{ background: PREVIEW_BG, height }}>
      <style>{SCHEMATIC_CSS}</style>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', fontFamily: UI_FONT }}>
        <defs>
          <VGrad id={`${gid}-part`} from={SOFT.part0} to={SOFT.part1} />
          <VGrad id={`${gid}-part-on`} from={SOFT.on0} to={SOFT.on1} />
          <VGrad id={`${gid}-part-sel`} from={SOFT.sel0} to={SOFT.sel1} />
          <HatchDef id={`${gid}-hatch`} stroke="#c9c1b6" w={0.7} />
          <HatchDef id={`${gid}-hatch-on`} stroke="#e8925a" w={0.9} />
        </defs>
        <rect x={view.ox} y={view.oy} width={view.SW} height={view.SH} rx={3} fill={SOFT.area} stroke={SOFT.areaStroke} strokeWidth={0.8} />
        {children}
      </svg>
      {overlay}
    </div>
  );
}
/** Levha bandı (taralı); warm = sıcak ton (bini / bağlı derz). */
export const BandFill = ({ gid, pts, warm }: { gid: string; pts: Pt[]; warm: boolean }) => (
  <g style={NO_PTR}>
    <path d={ptsPath(pts)} fill={warm ? '#fbe3d1' : '#e5dfd5'} />
    <path d={ptsPath(pts)} fill={hatch(gid, warm)} />
    <path d={ptsPath(pts)} fill="none" stroke={warm ? '#e07b3c' : '#a69d91'} strokeWidth={0.9} strokeLinejoin="round" />
  </g>
);
/** Bandın parçaların altında kalan kısımları (kesikli). */
export const HiddenParts = ({ gid, pts, warm, members, view }: { gid: string; pts: Pt[]; warm: boolean; members: Box4[]; view: SchemView }) => (
  <>{hiddenParts(pts, members, view).map((hp, k) => (
    <g key={k} style={NO_PTR}>
      <path d={ptsPath(hp)} fill={hatch(gid, warm)} opacity={0.4} />
      <path d={ptsPath(hp)} fill="none" stroke={warm ? '#e8925a' : '#9a9185'} strokeWidth={0.8} strokeDasharray="3 2" opacity={0.9} strokeLinejoin="round" />
    </g>
  ))}</>
);
/** Bant tık alanı + üzerine gelince koyu bant + rozet. `rect` yoksa tık alanı bandın kendi çokgeni. */
export function BandHit({ gid, pts, rect, warm, onClick, chip, title }: {
  gid: string; pts: Pt[]; rect?: Rect; warm: boolean; onClick?: (e: React.MouseEvent) => void; chip?: React.ReactNode; title: string;
}) {
  const d = ptsPath(pts);
  return (
    <g className={`yago-band pnl${chip ? ' on' : ''}`} style={{ cursor: onClick ? 'pointer' : 'default' }} onClick={onClick && (e => { stop(e); onClick(e); })}>
      {rect ? <rect x={rect.x - 2} y={rect.y - 2} width={rect.w + 4} height={rect.h + 4} fill="transparent" className="hit" />
        : <path d={d} fill="transparent" stroke="transparent" strokeWidth={4} strokeLinejoin="round" className="hit" />}
      <g className="hov">
        <path d={d} fill={warm ? '#f6c39c' : '#cbbca6'} fillOpacity={0.92} />
        <path d={d} fill={hatch(gid, warm)} />
        <path d={d} fill="none" stroke={warm ? '#c2410c' : '#6f6457'} strokeWidth={1.3} strokeLinejoin="round" />
      </g>
      {chip}
      <title>{title}</title>
    </g>
  );
}
/** Boşluk şeritleri (turuncu); açılı kesimde alana kırpılır. */
export const FocusStrips = ({ strips, clip }: { strips: Rect[]; clip: Pt[] | null }) => (
  <>{strips.map((r, i) => {
    const sp = [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];
    const cl = clip ? clipPolyToConvex(sp, clip) : sp;
    return cl.length >= 3
      ? <path key={`fs-${i}`} d={ptsPath(cl)} fill="#f97316" fillOpacity={0.22} stroke="#ea580c" strokeOpacity={0.5} strokeWidth={0.6} style={NO_PTR} /> : null;
  })}</>
);
/** Seçili bölge çerçevesi (bölme kesikli); açılı kesimle küçülmüş bölgede gerçek şekli (`shape`, mm). */
export function SelOutline({ n, shape, view }: { n: Box4 & { kind: string }; shape: Pt[] | null; view: SchemView }) {
  const split = n.kind === 'split';
  const line = { fill: '#ea580c', fillOpacity: split ? 0.05 : 0.0, stroke: '#ea580c', strokeWidth: 1.2, strokeDasharray: split ? '5 3' : undefined };
  if (shape && Math.abs(polyArea(shape)) < (n.u1 - n.u0) * (n.v1 - n.v0) - 1) {
    return <g style={NO_PTR}><path d={ptsPath(shape.map(view.toPx))} strokeLinejoin="round" {...line} /></g>;
  }
  const b = view.box(n), pad = split ? 2.5 : 0.5;
  return <g style={NO_PTR}><rect x={b.x0 - pad} y={b.y0 - pad} width={b.x1 - b.x0 + 2 * pad} height={b.y1 - b.y0 + 2 * pad} rx={3} {...line} /></g>;
}
/** Parça ipucu: başlık · W × H mm … — tık açıklaması · son. */
export const memberTip = (head: string, m: Box4 & { poly?: Pt[] }, depth: number, tail: string) =>
  `${head} · ${Math.round(m.u1 - m.u0)} × ${Math.round(m.v1 - m.v0)} mm${m.poly ? ' · angled (cut by rotated reference)' : ''}`
  + ` — click: select the area, click again to go one level deeper (${depth} level${depth === 1 ? '' : 's'})`
  + ` · Shift/Ctrl+click: add another region · ${tail}`;
/** Parça: kutu ya da açılı çokgen + no · W×H · tür; zincir pill'i yazıya biniyorsa W×H gizlenir. `extra` = açılım çizgisi. */
export function MemberCell({ m, view, gid, on, inSel, lbl, tip, caption, fsT, pills, onPick, extra, badge, leafId, status }: {
  m: Box4 & { poly?: Pt[] }; view: SchemView; gid: string; on: boolean; inSel: boolean; lbl: string; tip: string; caption: string | null; fsT: number;
  pills: Pill[]; onPick: (additive: boolean) => void; extra?: (b: PxBox, pts: Pt[] | null) => React.ReactNode;
  /** Parçanın üstünde tıklanır rozet (tür yazısının yerinde, her zaman görünür) — çekmece kapağında "+ Drawer" / "✓ Rail 550". */
  badge?: { txt: string; tone: ChipTone; title: string; onClick: (additive: boolean) => void; data?: string };
  /** Parçanın şekline `data-leaf-shape` olarak yazılır: çekmece paneli yan görünüşü bu parçanın ekrandaki yerine hizalar. */
  leafId?: string;
  /** ipucunun başına eklenen durum satırı (çekmece: yerleşmiş / yok / sığmıyor) */ status?: string;
}) {
  const tipTxt = status ? `${status}\n${tip}` : tip;
  const b = view.box(m, PART_INSET), { x0, y0, x1, y1 } = b, w = x1 - x0, h = y1 - y0;
  const pts = m.poly ? m.poly.map(view.toPx) : null;
  const fill = `url(#${gid}-part${on ? '-on' : inSel ? '-sel' : ''})`, stroke = on ? SOFT.onStroke : inSel ? SOFT.selStroke : SOFT.partStroke;
  const wMm = Math.round(m.u1 - m.u0), hMm = Math.round(m.v1 - m.v0);
  const cx = pts ? pts.reduce((a, q) => a + q.x, 0) / pts.length : (x0 + x1) / 2;
  const cy = pts ? pts.reduce((a, q) => a + q.y, 0) / pts.length : (y0 + y1) / 2;
  const fsz = fsT * 0.86, lh = fsT * 1.18;
  const capW = `${wMm} × ${hMm}`.length * fsz * 0.6 + 6, capH = fsz * 1.2;
  const capHit = pills.some(pp => Math.abs(pp.cx - cx) < (pp.pw + capW) / 2 && Math.abs(pp.cy - cy) < (pp.ph + capH) / 2 + lh);
  const showSize = w > 58 && h > 34 && !capHit, showCap = !!caption && !badge && showSize && h > 50;
  const bfs = fsT * 0.9, bsz = badge ? pillSize(badge.txt, bfs) : null, bGap = bsz ? bsz.ph * 0.5 + 3 : 0;
  const lines = 1 + (showSize ? 1 : 0) + (showCap ? 1 : 0);
  // Rozet yazı bloğunun hemen altında; sığmıyorsa blok yukarı kayar (rozet parçanın içinde kalır).
  const blockH = (lines - 1) * lh + (bsz ? bGap + bsz.ph : 0);
  const ty0 = capHit ? cy - lh : bsz ? Math.max(y0 + fsT * 0.7 + 2, cy - blockH / 2) : cy - ((lines - 1) * lh) / 2;
  const by = bsz ? Math.min(y1 - bsz.ph / 2 - 2, ty0 + (lines - 1) * lh + fsT * 0.5 + bGap + bsz.ph / 2) : 0;
  return (
    <g style={{ cursor: 'pointer' }} onClick={e => { stop(e); onPick(isAdditive(e)); }}>
      {pts ? (
        <polygon data-leaf-shape={leafId} points={pts.map(q => `${q.x},${q.y}`).join(' ')} fill={fill} stroke={stroke} strokeWidth={on ? 1.2 : 0.9} strokeLinejoin="round">
          <title>{tipTxt}</title>
        </polygon>
      ) : (
        <rect data-leaf-shape={leafId} x={x0} y={y0} width={Math.max(1, w)} height={Math.max(1, h)} rx={2.5} fill={fill} stroke={stroke} strokeWidth={on ? 1.2 : 0.8}
          style={{ filter: SOFT.shadow }}>
          <title>{tipTxt}</title>
        </rect>
      )}
      {extra?.(b, pts)}
      <text x={cx} y={ty0 + fsT * 0.36} textAnchor="middle" fontSize={fsT} fontWeight={on ? 700 : 600} fill={on ? '#ea580c' : '#78716c'} fontFamily={UI_FONT}
        style={NUM_TXT}>{lbl}</text>
      {showSize && (
        <text x={cx} y={ty0 + lh + fsz * 0.36} textAnchor="middle" fontSize={fsz} fontWeight={500} fill={on ? '#c2410c' : '#a39b90'} fontFamily={UI_FONT}
          style={NUM_TXT}>{wMm} × {hMm}</text>
      )}
      {showCap && (
        <text x={cx} y={ty0 + 2 * lh + fsz * 0.36} textAnchor="middle" fontSize={fsz * 0.92} fontWeight={600} fill="#b5ada3" letterSpacing="0.06em"
          fontFamily={UI_FONT} style={{ textTransform: 'uppercase', pointerEvents: 'none', userSelect: 'none' }}>{caption!.toUpperCase()}</text>
      )}
      {badge && bsz && (
        <g className="yago-badge" data-member-badge={badge.data} style={{ cursor: 'pointer' }} onClick={e => { stop(e); badge.onClick(isAdditive(e)); }}>
          <rect x={cx - bsz.pw / 2 - 5} y={by - bsz.ph / 2 - 4} width={bsz.pw + 10} height={bsz.ph + 8} fill="transparent" />
          <Chip className="chip" cx={cx} cy={by} txt={badge.txt} fs={bfs} tone={badge.tone} />
          <title>{badge.title}</title>
        </g>
      )}
    </g>
  );
}
/** Zincir pill'leri: boşluk, pasif ölçü, ölçü + kilit. Alanın tamamı sınırlardan gelir (`bounds`). */
export function ChainPills({ pills, ed, bounds }: { pills: Pill[]; ed: SchemEditSession; bounds: string }) {
  const edit = (p: Pill) => (e: React.MouseEvent) => { stop(e); ed.begin({ key: p.key, v: p.item.txt }); };
  return (
    <>{pills.map(p => {
      const { item: it, f } = p;
      const hide = ed.editing?.key === p.key;
      if (it.kind === 'gap') {
        const gp = <DimPill cx={p.cx} cy={p.cy} txt={it.txt} fs={f} fill="#fff7ed" stroke="#f97316" strokeWidth={1} color="#c2410c" hideText={hide}
          title={it.title} onClick={edit(p)} />;
        return p.deg ? <g key={p.key} transform={`rotate(${p.deg.toFixed(1)} ${p.cx} ${p.cy})`}>{gp}</g> : <g key={p.key}>{gp}</g>;
      }
      if (it.passive) {
        return (
          <g key={p.key} className="yago-gap passive" style={{ cursor: 'not-allowed' }}><PassivePill cx={p.cx} cy={p.cy} txt={it.txt} fs={f} title={it.title} /></g>
        );
      }
      const locked = !!it.locked, edited = !locked && !!it.edited, editable = !!(it.onLock || it.preview);
      return (
        <g key={p.key} className={`yago-gap${locked ? ' locked' : ''}`}>
          <DimPill cx={p.cx} cy={p.cy} txt={it.txt} fs={f} fill={locked || edited ? '#fff7ed' : '#ffffff'} stroke={edited ? '#fbbf24' : '#f97316'}
            strokeWidth={locked ? 1.2 : 1} color={locked ? '#c2410c' : edited ? '#9a3412' : '#1c1917'} hideText={hide} onClick={editable ? edit(p) : undefined}
            title={!editable ? `${it.title} — set by the ${bounds} bounds` : edited ? `${it.title} (${it.lockTitle ? 'held' : 'entered'} value)` : it.title} />
          {it.onLock && p.lock && (
            <LockBadge cx={p.lock.x} cy={p.lock.y} locked={locked} edited={edited} onClick={it.onLock} title={it.lockTitle} holdIcon={!!it.lockTitle} />
          )}
        </g>
      );
    })}</>
  );
}

// ══════════════════════════════════════════════════ 4. KAPAK ŞEMASI ══════════════════════════════════════════════════
/* KAPAK ŞEMASI: temsili ön görünüş; zincir yalnız seçili bölgede ve oksuz. Sınır levhaları yalnız dış kapakta. */
const DOOR_PAD = 12;                   // dört kenar
const DOOR_MIN_ASPECT = 0.6;      // çok geniş kapakta ölçüler sıkışmasın
type DoorSplit = Extract<DoorNodeSolved, { kind: 'split' }>;
// Derz binisi: 'min' / 'max' = o taraftaki kapak levhayı örter (Full), 'center' = yarı (Half).
// Kapak seçiliyken: Full / Half / None seçili kapağa göre; levha yerinde, yalnız komşu kapaklar uzar / kısalır.
type OverlayOpt = 'Full' | 'Half' | 'None';
const alignForOpt = (side: DoorAlign, o: OverlayOpt): DoorAlign => (o === 'Full' ? side : o === 'Half' ? 'center' : side === 'min' ? 'max' : 'min');
const optOf = (side: DoorAlign, st: DoorAlign | null): OverlayOpt | null => (st === 'center' ? 'Half' : st === side ? 'Full' : st ? 'None' : null);

export function DoorSchematic({
  group, selectedIndex, selectedNodes, memberLabels, cuts, nearPanels, refPick, onEditSize, onToggleLock, onEditSplitGap, onEditEdgeGap, onEditLeaf,
  onEditLeafGap, onPathClick, onToggleHalfOverlay, onAlignJoint, onJointOverlay, onRefPick, onSplitAtPanel, onEdgeOverlay, addPick, onAddPick, onRemovePick,
  addObstacles, onEditBegin, onEditCancel, drawerPick, hingeMarks,
}: {
  group: DoorGroup; selectedIndex: number; memberLabels: string[];
  /** MENTEŞELER (HingeService.doorHingeMarks): kapak (`yaprak:kanat`) → menteşeler; `f` = menteşe kenarı boyunca EKRANDAKİ yeri (düşey kenarda
   *  alttan, yatay kenarda soldan 0…1). Kapağın menteşe kenarında küçük nokta: turuncu dolu = frenli, içi boş = frensiz, kırmızı = yerleşmiyor. */
  hingeMarks?: Record<string, Array<{ f: number; soft: boolean; ok: boolean }>>;
  /** ÇEKMECE ATAMA: tipi Drawer olan her kapağın üstünde rozet durur ("+ Drawer" boş · "✓ Rail 550" yerleşmiş); rozete tık `onPick` — ayrı kip yok,
   *  kapağın geri kalanı her zamanki gibi bölge seçer. `picked` = akışta seçili yapraklar (turuncu) · `placed` = yaprak → yerleşmiş çekmecenin kısa adı. */
  drawerPick?: {
    picked: string[]; placed: Record<string, string>; onPick: (leafId: string, additive: boolean) => void;
    /** çekmece paneli AÇIKKEN kapağın kendisine tık: kapakla birlikte çekmecesi de seçilir (panel kapalıyken verilmez) */ onLeaf?: (leafId: string, additive: boolean) => void;
    /** yerleşemeyen (kapağı aşan / panele çarpan) çekmeceler: yaprak → neden */ blocked?: Record<string, string>;
    /** arkasında GİZLİ çekmece de olan kapaklar (yaprak kimliği; gizli çekmecenin kendi durumu `yaprak~in` anahtarıyla öteki alanlarda) */ inner?: string[];
  } | null;
  selectedNodes: string[];
  /** Açılı referans: üyeler bu kesicilerle kırpılmış çokgen olarak çizilir (3B ile aynı şekil). */
  cuts: DoorCut[];
  nearPanels: DoorNearPanel[];
  /** preview=true → canlı önizleme (yalnız store dağılımı, rebuild yok); yoksa onay (yazım + rebuild). */
  onEditSize: (splitId: string, k: number, v: number, preview?: boolean) => void; onToggleLock: (splitId: string, k: number) => void;
  onEditSplitGap: (splitId: string, k: number, v: number, preview?: boolean) => void; onEditEdgeGap: (edge: DoorEdgeKey, v: number, preview?: boolean) => void;
  onEditLeaf: (leafId: string, k: number, v: number, preview?: boolean) => void; onEditLeafGap: (leafId: string, v: number, preview?: boolean) => void;
  onEditBegin?: () => unknown; onEditCancel?: (snap: unknown) => void;
  /** Tıklanan noktanın kök → yaprak düğüm yolu (yalnız seçim, üye seçilmez); additive = Shift/Ctrl/⌘. */
  onPathClick: (path: string[], additive: boolean) => void;
  onToggleHalfOverlay: (edge: DoorEdgeKey, on: boolean) => void;
  /** Yalnız bağ çözme (null): Shift/Ctrl+tık. */
  onAlignJoint: (splitId: string, k: number, vfId: string, align: DoorAlign | null) => void;
  /** Derz binisi (seçili kapağa göre Full/Half): levha yerinde, kapaklar uzar/kısalır. */
  onJointOverlay: (splitId: string, k: number, vfId: string, align: DoorAlign) => void;
  refPick?: boolean;
  onRefPick?: (vfId: string) => void;
  /** Kapak bölünmemişken arkasındaki sınır levhası: tık kapağı levhanın ortasından böler (Half) ve bir yanı seçer → Full/Half/None döngüsü. */
  onSplitAtPanel?: (vfId: string) => void;
  /** Kenar levhası binisi: Full → Half → None (tek rozet, tıkladıkça döner). */
  onEdgeOverlay?: (edge: DoorEdgeKey, mode: EdgeOverlayMode) => void;
  /** Araya raf/dikme modu: 'u' = V derzleri (dikme), 'v' = H derzleri (raf). Zaten bağlı derzler gösterilmez. */
  addPick?: 'u' | 'v' | null;
  /** ats = derz boyunca seçilen yer(ler) (mm); Shift/Ctrl+tık → derzin tüm BOŞ parçaları. */
  onAddPick?: (splitId: string, k: number, ats: number[]) => void;
  onRemovePick?: (groupId: string) => void;
  /** Derz parçalama engelleri: kapak sınırı İŞARETSİZ levhalar dahil (işaretsiz dikme de derzi keser). Yoksa `nearPanels`. */
  addObstacles?: DoorNearPanel[];
}) {
  const [wrapRef, width] = useElementWidth();
  const ed = useSchemEdit(onEditBegin, onEditCancel, group.id, selectedIndex >= 0, selectedNodes.join('|'));
  const { rect, axis, side } = group;
  const SW = Math.max(40, width - 2 * DOOR_PAD);
  const duR = Math.max(1e-6, rect.u1 - rect.u0), dvR = Math.max(1e-6, rect.v1 - rect.v0);
  const SH = Math.round(Math.max(DOOR_MIN_ASPECT * SW, Math.min(PREVIEW_HEIGHT - 2 * DOOR_PAD, SW * dvR / duR)));
  const height = SH + 2 * DOOR_PAD;
  // Görünüş: arka (Z−) ve sağ yan (X+) aynalı; üst (Y+) → Z aşağı.
  const view = schemView(rect, DOOR_PAD, DOOR_PAD, SW, SH, (axis === 2 && side < 0) || (axis === 0 && side > 0), axis === 1 && side > 0,
    DOOR_PAD + SW + DOOR_PAD - 2, DOOR_PAD + SH + DOOR_PAD - 2);
  const { sx, sy, mirrorU, mirrorV } = view;
  const eg = edgeGapsOf(group);
  const treeKey = JSON.stringify(group.tree);
  const cutsKey = cuts.map(c => `${c.vfId}:${c.n.map(x => x.toFixed(3)).join(',')}:${c.dMin.toFixed(1)}:${c.dMax.toFixed(1)}`).join('|');
  const solved = useMemo(() => solveDoorTree(group), // eslint-disable-next-line react-hooks/exhaustive-deps
    [rect, treeKey, group.gap, eg.uMin, eg.uMax, eg.vMin, eg.vMax]);
  const members = useMemo(() => applyDoorCuts(group, rect, doorMemberRects(solved), cuts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [solved, cutsKey, group.placement, group.thickness, group.gap]);
  const empties = useMemo(() => doorEmptyRects(solved), [solved]);   // boş bölmeler: panel yok, şemada kesik çizgili ve tıklanır
  const fs = schemFs(width), fsT = schemFsT(fs), cfs = chipFs(fsT);
  const gid = svgId('ds', group.id);
  const isOuter = group.placement === 'outer';

  // Hiza rozeti tıkı derzi levhaya BAĞLAR ve levhayı taşır (kapak yerinde kalır); Shift/Ctrl+tık bağı çözer.
  const bands = nearPanels.map(np => {
    const none = !!np.edge && np.behind && !!group.noOverlay?.[np.edge];
    const half = !none && !!np.edge && np.behind && !!group.halfOverlay?.[np.edge];
    return { np, ...bandGeom(np, view), half, none };
  });
  type Band = typeof bands[number];
  const cutBands = doorCutBands(group, rect, cuts, view.areaMm, cutMinMm(view))
    .map(cb => ({ ...cb, ...cutBandGeom(cb, view), half: !!cb.edge && cb.covered && !!group.halfOverlay?.[cb.edge] }));
  // Eğik kenarın boşluk pill'i eğik kenarın üzerinde durur; düz kenar zincirlerinde o kenar GÖSTERİLMEZ (yanıltıcı olur).
  const slopeSegs = slopeSegsOf(cutBands, members);
  const slopeEdges = new Set<DoorEdgeKey>(slopeSegs.map(sg => sg.edge));
  const selRegions = selectedNodes.map(id => findSolvedNode(solved, id)).filter((n): n is DoorNodeSolved => !!n);
  const selLeafIds = new Set(selRegions.flatMap(leafIds));
  // Bini bağlamı: şemada bölge seçili değilse listede / 3B'de seçili kapağın yaprağı (kapak satırı açıkken de Full/Half/None çıksın).
  const selMemberLeaf = selectedIndex >= 0 && members[selectedIndex] ? findSolvedNode(solved, members[selectedIndex].leafId) : null;
  const overlayRegions: DoorNodeSolved[] = [...(selMemberLeaf ? [selMemberLeaf] : []), ...selRegions];

  const sideName = (b: Band, a: DoorAlign) => sideLabel(b.vertical, b.vertical ? a === 'min' : a === 'max', view);
  const allJoints = doorJoints(solved);
  // Seçili bölge levhaya bitişikse: o bölgenin derzi + levhanın hangi tarafında olduğu (np.joint öncelikli).
  const overlayCtx = (np: DoorNearPanel): { j: DoorJoint; side: DoorAlign } | null => {
    if (np.edge || !np.joint || !overlayRegions.length) return null;
    const pc = (np.a0 + np.a1) / 2, t = np.a1 - np.a0;
    const own = (j: DoorJoint) => Number(!(j.splitId === np.joint!.splitId && j.k === np.joint!.k));
    const cands = allJoints.filter(j => j.axis === np.kind && Math.min(j.c1, np.c1) - Math.max(j.c0, np.c0) >= 0.5
      && Math.abs((j.p0 + j.p1) / 2 - pc) <= t / 2 + (j.p1 - j.p0) / 2 + JOINT_NEAR).sort((a, b) => own(a) - own(b));
    for (const j of cands) for (const n of overlayRegions) {
      const nc0 = np.kind === 'u' ? n.v0 : n.u0, nc1 = np.kind === 'u' ? n.v1 : n.u1;
      if (Math.min(nc1, j.c1, np.c1) - Math.max(nc0, j.c0, np.c0) < 0.5) continue;
      const na0 = np.kind === 'u' ? n.u0 : n.v0, na1 = np.kind === 'u' ? n.u1 : n.v1;
      if (Math.abs(na1 - j.p0) < 0.6) return { j, side: 'min' };
      if (Math.abs(na0 - j.p1) < 0.6) return { j, side: 'max' };
    }
    return null;
  };
  const overlayState = (np: DoorNearPanel, j: DoorJoint): DoorAlign | null =>
    (np.ref && np.ref.splitId === j.splitId && np.ref.k === j.k ? np.ref.align : jointOverlayState(j, np.a0, np.a1));
  const jointChip = (b: Band): string | null => {
    const np = b.np;
    if (np.edge || !np.joint) return null;
    const ctx = overlayCtx(np);
    if (ctx) return optOf(ctx.side, overlayState(np, ctx.j)) ?? 'Free';
    const s = overlayState(np, np.joint);
    return s === 'center' ? 'Half' : s ? `${sideName(b, s)} full` : 'Free';
  };
  const removable = (np: DoorNearPanel) => !!addPick && !np.edge && np.kind === addPick && np.ref?.master === 'door' && !!np.groupId;
  // Kapak sonradan konan levhada henüz bölünmemiş: levha kapağın arkasında, yakınında derz yok → ilk tık böler (Half).
  const splitChipOn = (np: DoorNearPanel) => !!onSplitAtPanel && !np.edge && !np.joint && np.behind && !refPick && !addPick && canSplitDoorAtPanel(group, np);
  const bandTip = (b: Band) => {
    const np = b.np;
    if (np.edge) {
      const edge = edgeLabel(b.vertical, np.edge, view);
      if (!np.behind) return `${edge} — ${np.name}: stands in front of the door plane; the door ends beside it (no overlay possible).`;
      const now = b.none ? 'NONE — the door ends at this panel\'s inner face (does not cover it)'
        : b.half ? 'HALF overlay — the door covers half of this panel\'s thickness (the other half is left for the neighbouring door)'
        : 'FULL overlay — the door covers this panel\'s whole thickness';
      return `${edge} — ${np.name}: ${now}. Click to step Full → Half → None.`;
    }
    const what = b.vertical ? 'divider' : 'shelf';
    if (removable(np)) return `${np.name} (${what}) — added between the doors. Click ✕ Remove to delete it (its row and panel are removed; the doors stay).`;
    if (refPick) return `${np.name} (${what}) — PANEL REF: click to split the door through this ${what}'s middle (Half overlay: both doors reach its middle).`;
    if (!np.joint) return splitChipOn(np)
      ? `${np.name} (${what}) — behind the door; the door passes over it (Full). Click: Half — the door splits through its middle (both reach it); `
        + `click again for None, then Full. The ${what} stays.`
      : `${np.name} (${what}) — behind the door, no joint nearby. Use Panel ref mode to split the door at it.`;
    const unbind = np.ref ? ' · Shift/Ctrl+click: unbind' : '';
    const ctx = overlayCtx(np);
    if (ctx) {
      return `${np.name} (${what}) — overlay of the selected door (${sideName(b, ctx.side).toLowerCase()} of it): ${jointChip(b)}. `
        + `Click to step Full (covers the whole ${what}) → Half (to its middle) → None (ends at its edge, the other door covers it). `
        + `The ${what} stays; the doors next to it lengthen / shorten.${unbind}`;
    }
    return `${np.name} (${what}) at the door joint — ${jointChip(b)}. `
      + `Click: the ${what} MOVES under the joint (Half → ${b.vertical ? 'left' : 'top'} full → ${b.vertical ? 'right' : 'bottom'} full); the doors stay. `
      + `To change the doors instead, select a door next to it first: then Full / Half lengthens / shortens that door and the ${what} stays.${unbind}`;
  };
  const onBandClick = (b: Band, additive: boolean) => {
    const np = b.np;
    if (removable(np)) { onRemovePick?.(np.groupId!); return; }
    if (refPick) { if (!np.edge && onRefPick) onRefPick(np.vfId); return; }
    if (np.edge) {
      if (np.behind) {
        const next: EdgeOverlayMode = b.none ? 'full' : b.half ? 'none' : 'half';
        if (onEdgeOverlay) onEdgeOverlay(np.edge, next); else onToggleHalfOverlay(np.edge, !b.half);
      }
      return;
    }
    const j = np.joint;
    if (!j) { if (splitChipOn(np)) onSplitAtPanel!(np.vfId); return; }
    if (additive) { if (np.ref) onAlignJoint(np.ref.splitId, np.ref.k, np.vfId, null); return; }
    const ctx = overlayCtx(np);
    // İki bini modu: kapak seçili → kapak uzar, levha yerinde (setDoorJointOverlay); değilse levha derze taşınır (setDoorJointRef).
    if (ctx) {
      const cur = optOf(ctx.side, overlayState(np, ctx.j));
      onJointOverlay(ctx.j.splitId, ctx.j.k, np.vfId, alignForOpt(ctx.side, cur === 'Full' ? 'Half' : cur === 'Half' ? 'None' : 'Full'));
      return;
    }
    const s0 = overlayState(np, j);
    const first: DoorAlign = b.vertical ? (mirrorU ? 'max' : 'min') : (mirrorV ? 'min' : 'max');
    const second: DoorAlign = first === 'min' ? 'max' : 'min';
    onAlignJoint(j.splitId, j.k, np.vfId, s0 === 'center' ? first : s0 === first ? second : 'center');
  };

  // Ölçü zincirleri YALNIZ seçili bölgeler için; boşluklar turuncu şeritle işaretlenir.
  const kit = chainKit(view, r => doorCutOutline(group, rect, r, cuts));
  const T0 = 0.05;
  // Eğik kenar (slopeEdges) dokunuş sayılmaz: onun pill'i eğik kenarın üzerinde (slopePills).
  const touches = (n: DoorNodeSolved, k: DoorEdgeKey) => !slopeEdges.has(k) && Math.abs(k === 'uMin' ? n.u0 - (rect.u0 + eg.uMin)
    : k === 'uMax' ? n.u1 - (rect.u1 - eg.uMax) : k === 'vMax' ? n.v1 - (rect.v1 - eg.vMax) : n.v0 - (rect.v0 + eg.vMin)) < T0;
  const edgeItem = (k: DoorEdgeKey, a: number, b: number, R: Box4, on?: Box4): ChainItem => ({
    key: `edge-${k}`, kind: 'gap', a, b, txt: fmt1(eg[k]), title: `${edgeLabel(k === 'uMin' || k === 'uMax', k, view)} edge gap — click to edit`,
    commit: x => onEditEdgeGap(k, x), preview: x => onEditEdgeGap(k, x, true), min: 0, span: kit.edgeSpan(R, k, on),
  });
  const edgeStrip = (n: Box4, k: DoorEdgeKey) => {
    if (k === 'uMin') kit.strip('u', rect.u0, n.u0, crossOf(n, 'u')); else if (k === 'uMax') kit.strip('u', n.u1, rect.u1, crossOf(n, 'u'));
    else if (k === 'vMax') kit.strip('v', n.v1, rect.v1, crossOf(n, 'v')); else kit.strip('v', rect.v0, n.v0, crossOf(n, 'v'));
  };
  // Bölmede tek AÇIK ölçü kaldıysa PASİF (pin de kilit sayılır): girilemez, rozetsiz — değeri kalandan gelir.
  const sizeItem = (P: DoorSplit, i: number, a: number, b: number, horiz: boolean): ChainItem => {
    const base = { key: `size-${P.id}-${i}`, kind: 'size' as const, a, b, txt: fmt1(P.sizes[i]?.value ?? 0), min: 1 };
    const what = horiz ? 'Door width' : 'Door height';
    if (passiveSizeIndex(P.sizes, P.children.length) === i) {
      return { ...base, passive: true, title: `${what} — remainder (all other doors pinned or locked); open one to edit`, commit: () => {} };
    }
    // 3 mod (açık → tut → kilitli); değer yazmak ölçüyü 'tut'a alır.
    const mode = doorSizeMode(P.sizes[i]);
    const lockTitle = mode === 'locked' ? 'Locked — fixed on resize and when other doors are edited. Click: open'
      : mode === 'hold' ? 'Hold — keeps its value when other doors are edited, still scales with the door on resize. Click: lock'
      : 'Open — takes up changes from other doors and scales with the door on resize. Click: hold';
    return { ...base, title: `${what} — click to edit (open doors take up the difference)`, locked: mode === 'locked', edited: mode === 'hold', lockTitle,
      onLock: () => onToggleLock(P.id, i), commit: x => onEditSize(P.id, i, x), preview: x => onEditSize(P.id, i, x, true) };
  };
  const fullItems = (ax: 'u' | 'v', on: DoorNodeSolved): ChainItem[] => {
    const horiz = ax === 'u', dir = horiz ? 1 : -1;
    const lo = horiz ? rect.u0 : rect.v1, k0: DoorEdgeKey = horiz ? 'uMin' : 'vMax', k1: DoorEdgeKey = horiz ? 'uMax' : 'vMin';
    const span = (horiz ? rect.u1 - rect.u0 : rect.v1 - rect.v0) - eg[k0] - eg[k1];
    if (!slopeEdges.has(k0)) edgeStrip(on, k0);
    if (!slopeEdges.has(k1)) edgeStrip(on, k1);
    return [...(slopeEdges.has(k0) ? [] : [edgeItem(k0, lo, lo + dir * eg[k0], rect, on)]),
      { key: `full-${ax}`, kind: 'size', a: lo + dir * eg[k0], b: lo + dir * (eg[k0] + span), txt: fmt1(span), commit: () => {}, min: 1,
        title: horiz ? 'Door width (whole area)' : 'Door height (whole area)' },
      ...(slopeEdges.has(k1) ? [] : [edgeItem(k1, lo + dir * (eg[k0] + span), lo + dir * (eg[k0] + span + eg[k1]), rect, on)])];
  };
  const parts: ChainParts<DoorNodeSolved> = {
    size: sizeItem, full: fullItems, gapTitle: 'Gap between doors — click to edit', onGap: onEditSplitGap,
    edge: (n, horiz, end, at, on) => {
      const k: DoorEdgeKey = horiz ? (end ? 'uMax' : 'uMin') : (end ? 'vMin' : 'vMax');
      if (!touches(n, k)) return null;
      const d = (horiz ? 1 : -1) * eg[k];
      edgeStrip(on ?? n, k);
      return end ? edgeItem(k, at, at + d, n, on) : edgeItem(k, at - d, at, n, on);
    },
  };
  for (const n of selRegions) {
    regionChains(kit, solved, n, parts);
    const lax = n.kind === 'leaf' ? doorLeafAxis(n.type) : null;
    if (n.kind !== 'leaf' || !lax || n.leafSplit?.leaves.length !== 2) continue;
    // Çift kanat: kanat · ara · kanat.
    const horiz = lax === 'u', dir = horiz ? 1 : -1;
    const [a, b] = n.leafSplit.leaves.map(l => Math.max(0, l.value)), g = n.leafSplit.gap;
    const p0 = horiz ? n.u0 : n.v1, p1 = p0 + dir * a, p2 = p0 + dir * (a + g);
    kit.strip(lax, p1, p2, crossOf(n, lax));
    const leaf = (k: 0 | 1, from: number, to: number, w: number): ChainItem => ({ key: `leaf-${n.id}-${k}`, kind: 'size', a: from, b: to, txt: fmt1(w), min: 1,
      title: 'Leaf size — click to edit (the other leaf takes the rest)', commit: x => onEditLeaf(n.id, k, x), preview: x => onEditLeaf(n.id, k, x, true) });
    kit.pushChain(n, horiz, [
      leaf(0, p0, p1, a),
      { key: `lgap-${n.id}`, kind: 'gap', a: p1, b: p2, txt: fmt1(g), title: 'Gap between the two leaves — click to edit',
        commit: x => onEditLeafGap(n.id, x), preview: x => onEditLeafGap(n.id, x, true), min: 0, span: kit.jointSpan(n, lax, p1, p2) },
      leaf(1, p2, p0 + dir * (a + g + b), b),
    ]);
  }

  // Eğik kenar boşluk pill'i: yalnız SEÇİLİ kapakların en uzun eğik kenarının ortasında, kenar yönünde döndürülmüş.
  const slopePills = slopeSegs.flatMap(sg => {
    const best = longestEdgeAlong(members, sg.cb.dir, m => selLeafIds.has(m.leafId));
    if (!best) return [];
    const item: ChainItem = { key: `slope-${sg.cb.cut.vfId}`, kind: 'gap', a: 0, b: 0, txt: fmt1(eg[sg.edge]),
      title: `Gap to the angled panel ${sg.cb.cut.name} — click to edit (the door keeps this distance along the slope)`,
      commit: x => onEditEdgeGap(sg.edge, x), preview: x => onEditEdgeGap(sg.edge, x, true), min: 0 };
    return [slopePill(best, view, fs, item, -(eg[sg.edge] * view.SH / view.dvR) / 2)];   // kenar çizgisinden dışa yarım boşluk = boşluğun ortası
  });
  const pills = layoutPills(kit.chains, view, fs, slopePills, width, height);
  const pillByKey = new Map(pills.map(p => [p.key, p]));
  const chips = chipPlacer(pills, members, view, fsT);
  const stripClip = cuts.length ? doorCutOutline(group, rect, rect, cuts, false).map(view.toPx) : null;

  return (
    <SchemFrame wrapRef={wrapRef} width={width} height={height} gid={gid} view={view} overlay={<ChainEditInput ed={ed} find={k => pillByKey.get(k)} />}>
      {bands.map(b => <BandFill key={`band-${b.np.vfId}`} gid={gid} pts={b.pts} warm={b.half || b.aligned} />)}
      {cutBands.map(cb => <BandFill key={`cut-${cb.cut.vfId}`} gid={gid} pts={cb.pts} warm={cb.half} />)}
      {members.map((m, i) => {
        const on = i === selectedIndex, lbl = memberLabels[i] ?? String(i + 1), path = nodePath(solved, m.leafId);
        const typeTxt = DOOR_TYPE_LABEL[m.type] + (m.leafCount === 2 ? ` · leaf ${m.leaf + 1}/2` : '');
        const dp = m.type === 'drawer' ? drawerPick : null, dOn = !!dp?.picked.includes(m.leafId), done = dp?.placed[m.leafId], bad = dp?.blocked?.[m.leafId];
        // ÇEKMECE KASASI (önden, kapağın arkasında — gizli çizgi): iki yan + taban, kapaktan biraz dar ve kısa. Dolu turuncu = seçili,
        // koyu = yerleşmiş, açık gri = henüz çekmece yok, kırmızı = sığmıyor. Yazı yok: ayrıntı "Drawers" şeridinde ve ipucunda.
        const drawerTray = (b: { x0: number; y0: number; x1: number; y1: number }) => {
          const w = b.x1 - b.x0, h = b.y1 - b.y0;
          if (w < 24 || h < 18) return null;
          const t = Math.max(2.2, Math.min(5, w * 0.025));
          // GİZLİ ÇEKMECE varsa ana kasa aşağıda kısalır, üstünde daha dar ikinci (gizli) kasa çizilir.
          const inId = `${m.leafId}~in`, hasIn = !!dp?.inner?.includes(m.leafId) && h > 44;
          const tray = (k: string, x0: number, x1: number, yT: number, yB: number, s: { bad: boolean; on: boolean; done: boolean }) => {
            const col = s.bad ? '#ef4444' : s.on ? '#ea580c' : s.done ? '#8a7f72' : '#cfc7bc';
            const fillC = s.bad ? 'rgba(239,68,68,0.07)' : s.on ? 'rgba(234,88,12,0.07)' : s.done ? 'rgba(138,127,114,0.07)' : 'none';
            return (
              <g key={k} data-drawer-tray={`${k}:${s.done ? 'fitted' : s.bad ? 'blocked' : 'empty'}`}>
                <path d={`M${x0},${yT} L${x0},${yB} L${x1},${yB} L${x1},${yT}`} fill={fillC} stroke={col} strokeWidth={s.done || s.on || s.bad ? 1.1 : 0.9}
                  strokeDasharray={s.done ? undefined : '4 3'} strokeLinejoin="round" />
                <path d={`M${x0 + t},${yT} L${x0 + t},${yB - t} L${x1 - t},${yB - t} L${x1 - t},${yT}`} fill="none" stroke={col} strokeWidth={0.6}
                  strokeDasharray={s.done ? '2.5 2' : '2 3'} opacity={0.8} />
              </g>
            );
          };
          const yB = b.y1 - Math.max(4, h * 0.1);
          return (
            <g style={{ pointerEvents: 'none' }}>
              {tray('main', b.x0 + w * 0.09, b.x1 - w * 0.09, b.y0 + h * (hasIn ? 0.56 : 0.3), yB, { bad: !!bad, on: dOn || on, done: !!done })}
              {hasIn && tray('inner', b.x0 + w * 0.15, b.x1 - w * 0.15, b.y0 + h * 0.2, b.y0 + h * 0.48,
                { bad: !!dp?.blocked?.[inId], on: !!dp?.picked.includes(inId), done: !!dp?.placed[inId] })}
            </g>
          );
        };
        // Double'da menteşe EKRANA göre: solda duran kanat sol menteşe (aynalı görünüşte de doğru).
        const swing = (b: { x0: number; y0: number; x1: number; y1: number }, pts: Array<{ x: number; y: number }> | null) => {
          let hinge: Hinge | undefined = leafHinges(m.type)[0];
          if (m.leafCount === 2 && doorLeafAxis(m.type) === 'u') {
            const sib = members[m.leaf === 0 ? i + 1 : i - 1];
            hinge = sib && Math.min(sx(sib.u0), sx(sib.u1)) < b.x0 ? 'R' : 'L';
          } else if (m.leafCount === 2) hinge = 'T';
          if (m.type === 'drawer') return drawerTray(b);
          const ins = 5, marks = hinge ? hingeMarks?.[`${m.leafId}:${m.leaf}`] : undefined, upright = hinge === 'L' || hinge === 'R';
          return hinge && <>
            {b.x1 - b.x0 > 2 * ins + 6 && b.y1 - b.y0 > 2 * ins + 6 && (
              <path d={(pts && swingPathPoly(pts, hinge, ins)) || swingPath(b.x0 + ins, b.y0 + ins, b.x1 - ins, b.y1 - ins, hinge)} fill="none"
                stroke={on ? '#f3b98e' : '#d6cfc4'} strokeWidth={0.7} strokeDasharray="3 3" strokeLinejoin="round" strokeLinecap="round"
                style={{ pointerEvents: 'none' }} />
            )}
            {/* menteşeler: menteşe kenarının hemen içinde küçük noktalar (ayrıntı kartın "Hinges" şeridinde) */}
            {marks?.map((h, k) => {
              const cx = upright ? (hinge === 'L' ? b.x0 + 4.5 : b.x1 - 4.5) : b.x0 + h.f * (b.x1 - b.x0), cy = upright ? b.y1 - h.f * (b.y1 - b.y0) : hinge === 'T' ? b.y0 + 4.5 : b.y1 - 4.5;
              return <circle key={`hg${k}`} cx={cx} cy={cy} r={2.7} fill={!h.ok ? '#fecaca' : h.soft ? '#ea580c' : '#fff'} stroke={!h.ok ? '#dc2626' : h.soft ? '#c2410c' : '#8a8378'} strokeWidth={0.9}
                style={{ pointerEvents: 'none' }} data-hinge-mark={h.soft ? 'soft' : 'plain'} />;
            })}
          </>;
        };
        return (
          <MemberCell key={`door-${i}`} m={m} view={view} gid={gid} on={on || dOn} inSel={selLeafIds.has(m.leafId)} lbl={lbl} fsT={fsT} pills={pills} extra={swing} leafId={m.leafId}
            tip={memberTip(`Door ${lbl} · ${typeTxt}`, m, path.length, 'open the door\'s row below to edit it')}
            caption={m.type === 'fixed' ? DOOR_TYPE_LABEL[m.type] : null} onPick={add => { onPathClick(path, add); dp?.onLeaf?.(m.leafId, add); }}
            status={m.type !== 'drawer' ? undefined : bad ? `Drawer not placed — ${bad}` : done ? `Drawer fitted (${done})` : 'No drawer yet — Drawers › Details fits one'} />
        );
      })}
      {/* BOŞ BÖLME: yerinde kapak yok — kesik çizgili çerçeve; tıklanınca bölge seçilir (tipi karttan geri değiştirilir, bölünür, ölçülenir) */}
      {empties.map(e => {
        const b = view.box(e, PART_INSET), w = b.x1 - b.x0, h = b.y1 - b.y0, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
        const inSel = selLeafIds.has(e.leafId), path = nodePath(solved, e.leafId), fsz = fsT * 0.86, two = w > 58 && h > 40;
        return (
          <g key={`empty-${e.leafId}`} data-empty-leaf={e.leafId} style={{ cursor: 'pointer' }} onClick={ev => { stop(ev); onPathClick(path, isAdditive(ev)); }}>
            <rect x={b.x0} y={b.y0} width={Math.max(1, w)} height={Math.max(1, h)} rx={2.5} fill={inSel ? 'rgba(234,88,12,0.06)' : 'rgba(255,255,255,0.01)'}
              stroke={inSel ? SOFT.onStroke : '#b9b1a6'} strokeWidth={inSel ? 1.1 : 0.9} strokeDasharray="5 4">
              <title>{memberTip('Empty — nothing is placed here', e, path.length, 'pick a type in the card to put a door or drawer back')}</title>
            </rect>
            {w > 44 && h > 18 && (
              <text x={cx} y={cy - (two ? fsz * 0.6 : 0) + fsz * 0.34} textAnchor="middle" fontSize={fsz * 0.92} fontWeight={600} fill={inSel ? '#c2410c' : '#a39b90'} letterSpacing="0.06em"
                fontFamily={UI_FONT} style={{ pointerEvents: 'none', userSelect: 'none' }}>EMPTY</text>
            )}
            {two && (
              <text x={cx} y={cy + fsz * 0.6 + fsz * 0.36} textAnchor="middle" fontSize={fsz} fontWeight={500} fill={inSel ? '#c2410c' : '#b5ada3'} fontFamily={UI_FONT}
                style={{ ...NUM_TXT, pointerEvents: 'none' }}>{Math.round(e.u1 - e.u0)} × {Math.round(e.v1 - e.v0)}</text>
            )}
          </g>
        );
      })}
      {cutBands.map(cb => <HiddenParts key={`cuthid-${cb.cut.vfId}`} gid={gid} pts={cb.pts} warm={cb.half} members={members} view={view} />)}
      {bands.map(b => <HiddenParts key={`hid-${b.np.vfId}`} gid={gid} pts={b.pts} warm={b.half || b.aligned} members={members} view={view} />)}
      <FocusStrips strips={kit.strips} clip={stripClip} />
      {addPick && isOuter && doorJointParts(allJoints, addObstacles ?? nearPanels, addPick).flatMap(({ joint: j, all: segs, free }) => {
        // Araya raf/dikme: derz, onu kesen levhalarla parçalara bölünür; yalnız BOŞ parçalar rozet alır, her parça ayrı grup olur.
        const vertical = j.axis === 'u', what = vertical ? 'divider' : 'shelf';
        const along = vertical ? sx : sy, across = vertical ? sy : sx;
        const [a0, a1] = widen(Math.min(along(j.p0), along(j.p1)), Math.max(along(j.p0), along(j.p1)), 14);
        const allMids = free.map(([c0, c1]) => (c0 + c1) / 2);
        return free.map(([c0, c1]) => {
          const q0 = Math.min(across(c0), across(c1)), q1 = Math.max(across(c0), across(c1));
          const x = vertical ? a0 : q0, y = vertical ? q0 : a0, w = vertical ? a1 - a0 : q1 - q0, h = vertical ? q1 - q0 : a1 - a0;
          return (
            <g key={`add-${j.splitId}-${j.k}-${Math.round(c0)}`} className="yago-band on" style={{ cursor: 'pointer' }}
              onClick={e => { stop(e); onAddPick?.(j.splitId, j.k, isAdditive(e) ? allMids : [(c0 + c1) / 2]); }}>
              <rect x={x} y={y} width={w} height={h} rx={3} fill="#fb923c" fillOpacity={0.16} stroke="#f97316" strokeWidth={1} strokeDasharray="4 2.5"
                className="hit" />
              <Chip className="chip" cx={x + w / 2} cy={y + h / 2} txt={vertical ? '+ Divider' : '+ Shelf'} fs={cfs} tone={CHIP.accent}
                rot={vertical ? -90 : 0} />
              <title>{`Add a ${what} between these two doors${segs.length > 1 ? ` (this part of the joint, ${fmt1(c1 - c0)} mm)` : ''}: `
                + `it is created in the free volume behind this spot (listed after the door row) and stays bound to the joint — when the doors change, `
                + `the ${what} follows.${allMids.length > 1 ? ` Shift+click: a ${what} in every free part of this joint (${allMids.length}).` : ''} `
                + 'It starts at Half overlay (both doors reach its middle); select a door next to it to switch that door to Full.'}</title>
            </g>
          );
        });
      })}
      {selRegions.map(n => <SelOutline key={`sel-${n.id}`} n={n} view={view} shape={cuts.length ? doorCutOutline(group, rect, n, cuts) : null} />)}
      {/* Bant tık alanları bilinçli olarak seçim çerçevesi/şeritlerin ÜSTÜNDE, pill'lerin ALTINDA çizilir. */}
      {bands.map(b => {
        const np = b.np;
        const pickable = !!refPick && !np.edge, rem = removable(np), splitOn = splitChipOn(np);
        const jChip = !np.edge ? jointChip(b) : null;
        const ctxOn = (!np.edge && !!overlayCtx(np)) || splitOn;   // bölünmemiş levha da kapak binisi rozetidir (turuncu)
        const interactive = isOuter && (rem || pickable || (!!np.edge && np.behind) || ctxOn || !!np.joint);
        const chipTxt = rem ? '✕ Remove' : pickable ? 'Split here'
          : np.edge ? (np.behind ? (b.none ? 'None' : b.half ? 'Half' : 'Full') : null) : splitOn ? 'Full' : jChip;
        // Rozet dili arkalıkla aynı (CHIP): rozet HER ZAMAN görünür; Half = koyu taş, kapak seçiliyken turuncu çerçeve.
        const tone = rem ? CHIP.danger : (np.edge ? b.half : jChip === 'Half') ? CHIP.on : pickable || ctxOn ? CHIP.accent : CHIP.base;
        const at = chipTxt ? chips.spot(bandAxis(b), pillSize(chipTxt, cfs).pw) : null;
        return (
          <BandHit key={`hit-${np.vfId}`} gid={gid} pts={b.pts} rect={np.poly ? undefined : b} warm={b.half || b.aligned} title={bandTip(b)}
            onClick={interactive ? e => onBandClick(b, isAdditive(e)) : undefined}
            chip={at && <Chip className="chip" cx={at.x} cy={at.y} txt={chipTxt!} fs={cfs} tone={tone} rot={b.vertical ? -90 : 0} />} />
        );
      })}
      {/* Açılı levhanın Full/Half bayrağı, kesilen kenarın halfOverlay bayrağıdır. */}
      {cutBands.map(cb => {
        const interactive = isOuter && cb.covered && !!cb.edge;
        const chipTxt = interactive ? (cb.half ? 'Half' : 'Full') : null;
        const at = chipTxt ? chips.spot(cutAxis(cb), pillSize(chipTxt, cfs).pw) : null;
        const tip = `${cb.cut.name} — angled door reference panel: the door is cut along it (it keeps the side you clicked when placing the door).` +
          (interactive ? ` ${cb.half ? 'HALF overlay — the door reaches the middle of this panel\'s thickness. Click for full overlay.'
            : 'FULL overlay — the door covers this panel\'s whole thickness. Click for half overlay.'}`
            : cb.covered ? '' : ' It stands in front of the door plane, so there is no overlay to set.');
        return (
          <BandHit key={`cuthit-${cb.cut.vfId}`} gid={gid} pts={cb.pts} warm={cb.half} title={tip}
            onClick={interactive ? () => onToggleHalfOverlay(cb.edge!, !cb.half) : undefined}
            chip={at && <Chip className="chip" cx={at.x} cy={at.y} txt={chipTxt!} fs={cfs} tone={cb.half ? CHIP.on : CHIP.base} rot={cb.deg.toFixed(1)} />} />
        );
      })}
      <ChainPills pills={pills} ed={ed} bounds="door" />
    </SchemFrame>
  );
}

// Arkalık şeması kenar payı: dış sınır levhaları ve rozetleri payda çizilir (12 px'te rozetler kırpılıyordu).
const BACK_PAD = 22;
const T0 = 0.05;
type BackSplit = Extract<BackNodeSolved, { kind: 'split' }>;
/** Kenar rozeti: değer rozeti (In / On, yerinde düzenlenir) ya da ilişki rozeti (`toggle`: Groove ↔ Nail / ± kanal payı). */
type BandChip = EditTarget & { key: string; vfId: string; label: string; rot: number; warm: boolean; title: string; toggle?: () => void;
  /** Turuncu çerçeve (kenarın kendi kanal payı var). */
  accent?: boolean };
/** Değerler hep aynıysa o değer, yoksa null. */
const same = (vs: number[]) => (vs.length && vs.every(x => Math.abs(x - vs[0]) < T0) ? vs[0] : null);

// ═════════════════════════════════════════════════ 5. ARKALIK ŞEMASI ═════════════════════════════════════════════════
/** ARKALIK ŞEMASI: ön görünüş, parçalar + sınır bantları + derz rozetleri + zincirler. Değerler parça başına (karışık → "Mixed"). */
export function BackSchematic({
  group, solution, selectedIndex, selectedNodes, memberLabels, cuts, nearPanels, refPick, onEditSize, onToggleLock, onEditSplitGap, onEditInset, onEditJointIn,
  onPathClick, onRefPick, onSplitAtPanel, onEditCover, onToggleEdgeRel, onToggleJointRel, clearVfId, onPickClearEdge, grooveHint, onEditBegin, onEditCancel,
}: {
  group: BackGroup; selectedIndex: number; memberLabels: string[];
  /** Çözüm (solveBackGroup / backFallbackSolution): iç dikdörtgen, hücreler, parça dikdörtgenleri (kendi tip/inset/bini uzantılarıyla). */
  solution: BackSolution;
  selectedNodes: string[];
  cuts: BackCut[];
  nearPanels: BackNearPanel[];
  /** preview=true → canlı önizleme (yalnız store dağılımı, rebuild yok); yoksa onay (yazım + rebuild). */
  onEditSize: (splitId: string, k: number, v: number, preview?: boolean) => void; onToggleLock: (splitId: string, k: number) => void;
  onEditSplitGap: (splitId: string, k: number, v: number, preview?: boolean) => void;
  /** Kanallı parça(lar)ın kenar girişi (mm ≥ 0), leafIds = yazılacak parçalar. */
  onEditInset: (edge: BackEdgeKey, mm: number, leafIds: string[], preview?: boolean) => void;
  /** Levhaya bağlı derzde parça(lar)ın dikme/rafın üzerine binme payı (mm), leafIds = yazılacak parçalar (o kenarı derzde olanlar). */
  onEditJointIn: (edge: BackEdgeKey, mm: number, leafIds: string[], preview?: boolean) => void;
  onEditBegin?: () => unknown; onEditCancel?: (snap: unknown) => void;
  /** Tıklanan noktanın kök → yaprak düğüm yolu (yalnız seçim); additive = Shift/Ctrl/⌘. */
  onPathClick: (path: string[], additive: boolean) => void;
  refPick?: boolean;
  onRefPick?: (vfId: string) => void;
  /** Arkalık-sınırı dikme/raf bandı: tık arkalığı levhanın ortasından böler (Panel ref modunda da aynı). */
  onSplitAtPanel?: (vfId: string) => void;
  /** Çakma parça(lar)ın kenar panelinin üzerine binmesi (mm), leafIds = yazılacak parçalar. */
  onEditCover: (edge: BackEdgeKey, mm: number, leafIds: string[], preview?: boolean) => void;
  /** Kenar ilişkisi (grup başına): Groove ↔ Nail. */
  onToggleEdgeRel: (edge: BackEdgeKey) => void;
  /** Levhaya bağlı derzin ilişkisi: Groove (iki yandan kanal) ↔ Nail (dikme/raf kısalır). */
  onToggleJointRel: (splitId: string, k: number) => void;
  /** Kanal payı kapsamı: seçili kenarın (sınır / derz paneli) VF'si — kartta yalnız onun F/R/D değerleri düzenlenir. */
  clearVfId?: string;
  /** Kenarın "±" rozeti: o kenarın kanal payını kart satırına getirir (tekrar tık → grup). */
  onPickClearEdge: (vfId: string) => void;
  /** Görsel ipucu: kartta kanal payı (ön / arka / dip) değerinin üzerindeyken kanal kutuları vurgulanır (kapsamdaki kenarlar). */
  grooveHint?: 'gf' | 'gb' | 'gd' | null;
}) {
  const [wrapRef, width] = useElementWidth();
  const ed = useSchemEdit(onEditBegin, onEditCancel, group.id, selectedIndex >= 0, selectedNodes.join('|'));
  const { axis, side } = group;
  // rect = İÇ dikdörtgen (sınır panellerinin iç yüzleri); parçalar kendi uzantılarıyla dışına taşar.
  const { rect, solved, members, sides } = solution;
  // Temsili kare: şema kare, arkalık aynı alana gerilir (oran korunmaz).
  const SW = Math.max(40, width - 2 * BACK_PAD), SH = SW, height = SH + 2 * BACK_PAD;
  // Arkalık önden çizilir (3B ön görünüşle aynı sol / sağ).
  const view = schemView(rect, BACK_PAD, BACK_PAD, SW, SH, axis === 0 && side > 0, axis === 1 && side > 0, width - 2, height - 2);
  const { sx, sy } = view;
  const fs = schemFs(width), fsT = schemFsT(fs), cfs = chipFs(fsT);
  const gid = svgId('bs', group.id);

  // PARÇA BAŞINA değerler: üye dikdörtgeni kendi `piece`'ini taşır (tip / setback / inset / bini).
  const allLeafIds = members.map(m => m.leafId);
  const pieceOfLeaf = (id: string) => {
    const m = members.find(x => x.leafId === id);
    if (m) return m.piece;
    const n = findBackNode(group.tree, id);
    return backPieceOf(group, n && n.kind === 'leaf' ? n : null);
  };
  const groovedOf = (ids: string[]) => ids.filter(id => pieceOfLeaf(id).placement === 'inner');
  const nailedOf = (ids: string[]) => ids.filter(id => pieceOfLeaf(id).placement === 'outer');
  const anyGrooved = groovedOf(allLeafIds).length > 0;
  const cellTouches = (n: BackNodeSolved, k: BackEdgeKey) =>
    Math.abs(k === 'uMin' ? n.u0 - rect.u0 : k === 'uMax' ? n.u1 - rect.u1 : k === 'vMin' ? n.v0 - rect.v0 : n.v1 - rect.v1) < T0;
  /** Kenara değen yapraklar (hücresi iç dikdörtgenin o kenarında), isteğe bağlı bir alt küme içinde. */
  const touchingLeaves = (k: BackEdgeKey, within: string[] = allLeafIds) =>
    backLeaves(solved).filter(n => within.includes(n.id) && cellTouches(n, k)).map(n => n.id);
  /** Çakma parçaların kenar panelinin üzerine ETKİN binmesi (mm; girilmemişse t = tamamen örter); farklıysa null. */
  const coverOf = (k: BackEdgeKey, id: string, t: number) => {
    const c = pieceOfLeaf(id).cover[k];
    return Number.isFinite(c) ? Math.max(0, Math.min(t, c as number)) : t;
  };
  const commonCover = (k: BackEdgeKey, ids: string[], t: number) => same(ids.map(id => coverOf(k, id, t)));
  const selRegions = selectedNodes.map(id => findSolvedBackNode(solved, id)).filter((n): n is BackNodeSolved => !!n);
  const selLeafIds = new Set(selRegions.flatMap(leafIds));
  /** Kenar rozetinin yazacağı parçalar: seçili bölgelerin o kenara değen yaprakları, seçim yoksa tümü. */
  const scopeLeaves = (k: BackEdgeKey): string[] => {
    const sel = selLeafIds.size ? [...selLeafIds] : selectedIndex >= 0 && members[selectedIndex] ? [members[selectedIndex].leafId] : allLeafIds;
    const t = touchingLeaves(k, sel);
    return t.length ? t : touchingLeaves(k);
  };
  const scopeTxt = (ids: string[]) => (ids.length === 1 ? `piece ${memberLabels[allLeafIds.indexOf(ids[0])] ?? ''}`.trim() : `${ids.length} pieces`);

  // Kenar şeritleri: kanallı parçada KANAL GİRİŞİ (pill), çakma parçada bini Full/Half/None (rozet) — ikisi de parça başına.
  /** Kenar bandı: `na` bini rozeti parçaları, `gr` kanallı kenar, `nl` çakma kenardaki iç parçalar, `rel` kenar ilişkisi. */
  const bands = nearPanels.map(np => {
    const scope = np.edge ? scopeLeaves(np.edge) : [];
    const rel: BackEdgeRel | null = np.edge ? edgeRelOf(group, np.edge) : null;
    const inner = np.edge ? groovedOf(scope) : [];
    const gr = rel === 'groove' ? inner : [], nl = rel === 'nail' ? inner : [];
    const na = [...(np.edge && np.behind ? nailedOf(scope) : []), ...nl];
    const t = Math.max(0, np.a1 - np.a0);   // kenar levhasının kalınlığı (bant ekseninde)
    const cov = np.edge && na.length ? commonCover(np.edge, na, t) : null;
    const ins = np.edge && gr.length ? same(gr.map(id => pieceOfLeaf(id).inset[np.edge!])) : null;
    const half = nl.length > 0 || (na.length > 0 && (cov == null || cov < t - T0));   // kısaltılan panel / kısmi binme → sıcak ton
    return { np, ...bandGeom(np, view), half, na, gr, nl, rel, cov, t, ins };
  });
  type Band = typeof bands[number];
  const cutBands = backCutBands(group, rect, cuts, view.areaMm, cutMinMm(view)).map(cb => {
    const na = cb.edge && cb.covered ? nailedOf(scopeLeaves(cb.edge)) : [];
    const t = Math.max(0, cb.cut.dMax - cb.cut.dMin);
    const cov = na.length ? commonCover(cb.edge!, na, t) : null;
    return { ...cb, ...cutBandGeom(cb, view), half: na.length > 0 && (cov == null || cov < t - T0), na, t, cov };
  });
  // Eğik kenarın boşluk pill'i eğik kenarın üzerinde durur; düz kenar zincirlerinde o kenar GÖSTERİLMEZ.
  const slopeSegs = slopeSegsOf(cutBands, members);
  const edgeName = (b: Band) => edgeLabel(b.vertical, b.np.edge, view);
  // İç levha (arkalık-sınırı dikme / raf) tek eylemli: BÖL.
  const splittable = (np: BackNearPanel) => !!onSplitAtPanel && !np.edge && !np.joint && canSplitBackAtPanel(group, np);
  /** Levhaya bağlı derz bandı: iki yanın binme değerleri (ekranda sol/üst → sağ/alt), karışıksa "…". */
  const refJoint = (np: BackNearPanel) => {
    if (!np.ref) return null;
    const all = Object.values(sides).flatMap(r => (Object.entries(r) as Array<[BackEdgeKey, NonNullable<typeof r[BackEdgeKey]>]>).map(([key, x]) => ({ key, x })))
      .filter(e => e.x.splitId === np.ref!.splitId && e.x.k === np.ref!.k);
    if (!all.length) return null;
    const val = (keys: BackEdgeKey[]) => {
      const vs = all.filter(e => keys.includes(e.key)).map(e => e.x.in), c = same(vs);
      return !vs.length ? '–' : c == null ? '…' : fmt1(c);
    };
    const lo = val(['uMax', 'vMin']), hi = val(['uMin', 'vMax']);   // lo = derzden önceki (sol / üst) parça(lar), hi = sonraki
    return { txt: (np.kind === 'u' ? view.mirrorU : view.mirrorV) ? `${hi} · ${lo}` : `${lo} · ${hi}` };
  };
  const bandTip = (b: Band) => {
    const np = b.np;
    if (np.edge) {
      const parts: string[] = [];
      if (b.gr.length || b.nl.length) parts.push(b.rel === 'nail'
        ? 'NAIL — this panel is shortened to the back panel\'s front face and the piece covers its end '
          + '(click "Nail" to switch to a groove: the panel keeps its full depth).'
        : 'GROOVE — this panel keeps its full depth and the piece enters its groove '
          + '(click "Groove" to nail instead: the panel is shortened to the back panel\'s front face automatically).');
      if (b.gr.length) {
        parts.push(`GROOVE DEPTH ${b.ins == null ? 'mixed' : `${fmt1(b.ins)} mm`} (${scopeTxt(b.gr)}) — how far the grooved piece enters this panel; `
          + 'click the value to edit (0 = ends at the panel\'s inner face).');
      }
      if (b.na.length) {
        parts.push(`OVERLAP ${b.cov == null ? 'mixed' : `${fmt1(b.cov)} mm`} of ${fmt1(b.t)} (${scopeTxt(b.na)}) — `
          + `how far the piece runs onto this panel's end: 0 = ends at its inner face, ${fmt1(b.t)} = covers it fully. Click the value to edit.`);
      }
      if (!parts.length) {
        parts.push(np.behind ? 'no piece touches this edge.' : 'stands outside the back panel plane; nailed pieces end beside it (no overlay possible).');
      }
      return `${edgeName(b)} — ${np.name}: ${parts.join(' ')} Select a piece to change only that piece.`;
    }
    const what = b.vertical ? 'divider' : 'shelf';
    const whole = anyGrooved ? `While the back panel is whole and grooved, this ${what} is shortened to the back panel's front face.`
      : `While the back panel is whole, it passes behind this ${what}.`;
    if (np.ref) {
      const rel = backJointRelOf(group.tree, np.ref.splitId, np.ref.k) === 'nail' ? `NAIL: the ${what} is shortened to the back panel's front face`
        : `GROOVE: both sides grooved, the ${what} keeps its full depth`;
      return `${np.name} (${what}) — the back panel is split at this ${what} (${rel} — switch with the Groove / Nail chip); `
        + `each piece runs onto it by its own overlap (${refJoint(np)?.txt ?? '–'} mm, default: to its middle) and follows it when it moves. `
        + `Click to select the split region and edit the overlap pills (0 = ends at the ${what}'s face, its thickness = covers it fully). `
        + `Sizes next to this joint come from the ${what}.`;
    }
    if (np.joint) {
      return `${np.name} (${what}) — a joint of the back panel already lies at this ${what} (from a count split); `
        + `it is not bound to it, so the pieces stay when the ${what} moves.`;
    }
    if (refPick || splittable(np)) {
      return `${np.name} (${what}) — back reference: click to split the back panel through its middle `
        + `(both pieces reach the middle${anyGrooved ? ', grooved pieces on both sides' : ''}; the ${what} keeps its full depth). ${whole}`;
    }
    return `${np.name} (${what}) — back reference, cannot be split here (no room for two pieces). ${whole}`;
  };
  const editChip = (c: BandChip | undefined) => { if (c) ed.begin({ key: c.key, v: c.item.txt }); return !!c; };
  const onBandClick = (b: Band) => {
    const np = b.np;
    if (refPick) { if (!np.edge && onRefPick) onRefPick(np.vfId); return; }
    // Kenar bandı: değer rozeti (çakma "On", yoksa kanallı "In") düzenlemeye açılır (ilişki rozeti kendi tıkıyla çevrilir).
    if (np.edge) { editChip(bandChips.find(x => x.vfId === np.vfId && !x.toggle)); return; }
    // Bağlı derz: bölme bölgesi seçilir (binme pill'leri görünür); zaten görünüyorsa ilki düzenlenir.
    if (np.ref) {
      const pre = `bc-jin-${np.vfId}-${np.ref.splitId}-${np.ref.k}-`;
      if (!editChip(bandChips.find(x => x.key.startsWith(pre)))) onPathClick(nodePath(solved, np.ref.splitId), false);
      return;
    }
    if (splittable(np)) onSplitAtPanel!(np.vfId);
  };

  // Kenar / derz bini değerleri zincirde gösterilmez, yalnız bant rozetlerinde.
  const kit = chainKit(view, r => backCutOutline(group, rect, r, cuts));
  const sizeItem = (P: BackSplit, i: number, a: number, b: number, horiz: boolean): ChainItem => {
    const base = { key: `size-${P.id}-${i}`, kind: 'size' as const, a, b, txt: fmt1(P.sizes[i]?.value ?? 0), min: 1 };
    const what = horiz ? 'Piece width' : 'Piece height';
    // Levhaya bağlı derze bitişik ölçü levhadan gelir (derz levhayı izler) — girilemez.
    if (backSizeBoundByJoint(P, i)) {
      return { ...base, passive: true, title: `${what} — set by the divider / shelf the joint is bound to (move that panel to change it)`, commit: () => {} };
    }
    // Bölmede tek AÇIK ölçü kaldıysa PASİF (pin de kilit sayılır): girilemez, rozetsiz — değeri kalandan gelir.
    if (passiveBackSizeIndex(P.sizes, P.children.length) === i) {
      return { ...base, passive: true, title: `${what} — remainder (all other pieces pinned or locked); open one to edit`, commit: () => {} };
    }
    const mode = backSizeMode(P.sizes[i]);
    const lockTitle = mode === 'locked' ? 'Locked — fixed on resize and when other pieces are edited. Click: open'
      : mode === 'hold' ? 'Hold — keeps its value when other pieces are edited, still scales with the back panel on resize. Click: lock'
      : 'Open — takes up changes from other pieces and scales with the back panel on resize. Click: hold';
    return { ...base, title: `${what} — click to edit (open pieces take up the difference)`, locked: mode === 'locked', edited: mode === 'hold', lockTitle,
      onLock: () => onToggleLock(P.id, i), commit: x => onEditSize(P.id, i, x), preview: x => onEditSize(P.id, i, x, true) };
  };
  const fullItems = (ax: 'u' | 'v'): ChainItem[] => {
    const horiz = ax === 'u', lo = horiz ? rect.u0 : rect.v1, span = horiz ? rect.u1 - rect.u0 : rect.v1 - rect.v0;
    return [{ key: `full-${ax}`, kind: 'size', a: lo, b: lo + (horiz ? 1 : -1) * span, txt: fmt1(span), commit: () => {}, min: 1,
      title: `Back area ${horiz ? 'width' : 'height'} (between the reference panels' inner faces)` }];
  };
  // LEVHAYA BAĞLI DERZ: zincirde ara yok (binme değerleri derz bandındaki On / In rozetlerinde).
  const isBoundJoint = (P: BackSplit, k: number) =>
    !!P.refs?.[k] && Object.values(sides).some(r => Object.values(r).some(x => !!x && x.splitId === P.id && x.k === k));
  const parts = { size: sizeItem, full: fullItems, gapTitle: 'Gap between pieces — click to edit', onGap: onEditSplitGap, hideGap: isBoundJoint };
  for (const n of selRegions) regionChains(kit, solved, n, parts);

  // Eğik kenar giriş pill'i: yalnız SEÇİLİ KANALLI parçaların en uzun eğik kenarının ortasında, kenar yönünde döndürülmüş
  // (çakmada rozet var).
  const slopePills = slopeSegs.flatMap(sg => {
    const best = longestEdgeAlong(members, sg.cb.dir, m => selLeafIds.has(m.leafId) && m.piece.placement === 'inner');
    if (!best) return [];
    const { m } = best, ins = m.piece.inset[sg.edge];
    const item: ChainItem = { key: `slope-${sg.cb.cut.vfId}-${m.leafId}`, kind: 'gap', a: 0, b: 0, txt: fmt1(ins),
      title: `Groove inset into the angled panel ${sg.cb.cut.name} (${scopeTxt([m.leafId])}) — `
        + 'click to edit (the piece enters the panel by this much along the slope)',
      commit: x => onEditInset(sg.edge, x, [m.leafId]), preview: x => onEditInset(sg.edge, x, [m.leafId], true), min: 0 };
    return [slopePill(best, view, fs, item, (ins * view.SH / view.dvR) / 2)];
  });
  const pills = layoutPills(kit.chains, view, fs, slopePills, width, height);
  const chips = chipPlacer(pills, members, view, fsT);

  // Kenar değer rozetleri: çakma → "On <mm>" bini, kanallı → "In <mm>" kanal derinliği.
  const bandChips: BandChip[] = [];
  const placeChip = (c: Omit<BandChip, 'cx' | 'cy' | 'pw' | 'ph' | 'f' | 'item'> & { item?: ChainItem }, ax: ChipAxis) => {
    const { pw, ph } = pillSize(c.label, cfs);
    const sp0 = chips.spot(ax, pw);
    // Rozet SVG'nin içinde kalır (döndürülmüşse kapladığı kutu yer değiştirir): kenarda kırpılmasın.
    const rad = (c.rot || 0) * Math.PI / 180, cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
    const hx = (cos * pw + sin * ph) / 2 + 2, hy = (sin * pw + cos * ph) / 2 + 2;
    const sp = { x: Math.max(hx, Math.min(width - hx, sp0.x)), y: Math.max(hy, Math.min(height - hy, sp0.y)) };
    bandChips.push({ ...c, item: c.item ?? valItem(c.key, null), cx: sp.x, cy: sp.y, pw, ph, f: cfs });
    chips.obstacles.push({ x: sp.x, y: sp.y, r: Math.max(pw, ph) / 2 });
  };
  const valItem = (key: string, v: number | null, edit?: (x: number, preview?: boolean) => void): ChainItem =>
    ({ key, kind: 'gap', a: 0, b: 0, txt: v == null ? '' : fmt1(v), title: '', commit: x => edit?.(x), preview: x => edit?.(x, true), min: 0 });
  const rot = (b: Band) => (b.vertical ? -90 : 0);
  // KANAL PAYI rozeti ("±"): kanallı kenarın / derzin kanal bollaştırmasını kart satırına getirir. Seçili → koyu; kendi değeri var → turuncu.
  const clearChip = (b: Band) => {
    const vfId = b.np.vfId, on = clearVfId === vfId, own = backGrooveClearOverridden(group, vfId), c = backGrooveClearOf(group, vfId);
    placeChip({ key: `bc-clr-${vfId}`, vfId, label: '±', rot: 0, warm: on, accent: own && !on, toggle: () => onPickClearEdge(vfId),
      title: `${b.np.name} — groove clearance ${own ? '(own values)' : '(group values)'}: F ${fmt1(c.front)} · R ${fmt1(c.back)} · D ${fmt1(c.depth)} mm. `
        + `Click to edit only this panel's groove clearance in the card row${on ? ' (click again: back to the whole group)' : ''}.` },
      bandAxis(b));
  };
  if (!refPick) {
    for (const b of bands) {
      const k = b.np.edge, vfId = b.np.vfId, ax = bandAxis(b);
      // BAĞLI DERZ (dikme/rafta bölünmüş): ilişki rozeti Groove ↔ Nail; binme değerleri derz pill'lerinde / rozetinde.
      if (!k && b.np.ref && refJoint(b.np)) {
        const { splitId, k: jk } = b.np.ref;
        const rel = backJointRelOf(group.tree, splitId, jk), nail = rel === 'nail';
        const what = b.vertical ? 'divider' : 'shelf';
        placeChip({ key: `bc-jrel-${vfId}-${splitId}-${jk}`, vfId, label: BACK_REL_LABEL[rel], rot: rot(b), warm: nail,
          toggle: () => onToggleJointRel(splitId, jk), title: `${b.np.name} (${what}) — the back panel is split here. ` + (nail
            ? `NAILED — the ${what} is shortened to the back panel's front face and both pieces cover its end by their overlap. `
              + `Click to switch to Groove (the ${what} keeps its full depth, both pieces enter it from both sides).`
            : `GROOVED on both sides — the ${what} keeps its full depth and both pieces enter it by their overlap. `
              + `Click to switch to Nail (the ${what} is shortened to the back panel's front face automatically; the pieces cover its end).`) }, ax);
        // Bini rozetleri (her yan ayrı): Nail → "On", Groove → "In"; rozet o yanın parçasına doğru kayar.
        for (const which of ['before', 'after'] as const) {
          const ek: BackEdgeKey = b.vertical ? (which === 'before' ? 'uMax' : 'uMin') : (which === 'before' ? 'vMin' : 'vMax');
          const ids = allLeafIds.filter(id => { const x = sides[id]?.[ek]; return !!x && x.splitId === splitId && x.k === jk; });
          if (!ids.length) continue;
          const ss = ids.map(id => sides[id]![ek]!), common = same(ss.map(x => x.in)), t = ss[0].t;
          const m0 = members.find(mm => mm.leafId === ids[0]);
          const pcx = m0 ? (sx(m0.u0) + sx(m0.u1)) / 2 : b.x, pcy = m0 ? (sy(m0.v0) + sy(m0.v1)) / 2 : b.y;
          const dir = b.vertical ? Math.sign(pcx - ax.cx) || 1 : Math.sign(pcy - ax.cy) || 1;
          const label = `${nail ? 'On' : 'In'} ${common == null ? '…' : fmt1(common)}`;
          const off = (b.vertical ? b.w : b.h) / 2 + pillSize(label, cfs).ph / 2 + 2;
          const key = `bc-jin-${vfId}-${splitId}-${jk}-${which}`;
          placeChip({ key, vfId, label, rot: rot(b), warm: nail, item: valItem(key, common, (x, pv) => onEditJointIn(ek, x, ids, pv)),
            title: `${b.np.name} (${what}) — ${nail ? `how far the piece runs onto the ${what}'s end` : `how far the piece enters the ${what}`} on this side `
              + `(${scopeTxt(ids)}): ${common == null ? 'pieces differ' : `${fmt1(common)} mm`} of ${fmt1(t)} `
              + `(0 = ends at its face, ${fmt1(t)} = covers it fully; default: to its middle). Click to type.` },
            { ...ax, cx: ax.cx + (b.vertical ? dir * off : 0), cy: ax.cy + (b.vertical ? 0 : dir * off) });
        }
        if (!nail) clearChip(b);
      }
      if (!k) continue;
      // KENAR İLİŞKİSİ rozeti (grup başına): kenarda iç (kanallı tip) parça varsa Groove ↔ Nail.
      if (b.rel && (b.gr.length || b.nl.length) && b.t > 0) {
        placeChip({ key: `bc-rel-${vfId}`, vfId, label: BACK_REL_LABEL[b.rel], rot: rot(b), warm: b.rel === 'nail', toggle: () => onToggleEdgeRel(k),
          title: `${edgeName(b)} — ${b.np.name}: ${b.rel === 'nail'
            ? 'NAILED edge — the panel is shortened to the back panel\'s front face and the piece covers its end by the overlap. '
              + 'Click to switch to Groove (the panel keeps its full depth, the piece enters its groove).'
            : 'GROOVED edge — the panel keeps its full depth and the piece enters its groove by the groove depth. '
              + 'Click to switch to Nail (the panel is shortened to the back panel\'s front face automatically; the piece covers its end).'}` }, ax);
      }
      if (b.na.length) {
        const ids = b.na, key = `bc-on-${vfId}`;
        placeChip({ key, vfId, label: `On ${b.cov == null ? '…' : fmt1(b.cov)}`, rot: rot(b), warm: b.half,
          item: valItem(key, b.cov, (x, pv) => onEditCover(k, x, ids, pv)),
          title: `${edgeName(b)} — ${b.np.name}: nailed piece overlap ${b.cov == null ? '(pieces differ)' : `${fmt1(b.cov)} mm`} of ${fmt1(b.t)} `
            + `(${scopeTxt(ids)}). `
            + `Click to type the overlap (0 = ends at the panel's inner face, ${fmt1(b.t)} = covers it fully).` }, ax);
      }
      if (b.gr.length) {
        const ids = b.gr, key = `bc-in-${vfId}`;
        placeChip({ key, vfId, label: `In ${b.ins == null ? '…' : fmt1(b.ins)}`, rot: rot(b), warm: false,
          item: valItem(key, b.ins, (x, pv) => onEditInset(k, x, ids, pv)),
          title: `${edgeName(b)} — ${b.np.name}: groove depth ${b.ins == null ? '(pieces differ)' : `${fmt1(b.ins)} mm`} (${scopeTxt(ids)}). `
            + 'Click to type how far the grooved piece enters the panel (0 = ends at its inner face).' }, ax);
        clearChip(b);
      }
    }
    for (const cb of cutBands) {
      if (!cb.edge || !cb.na.length) continue;
      const k = cb.edge, ids = cb.na, key = `bc-on-${cb.cut.vfId}`;
      placeChip({ key, vfId: cb.cut.vfId, label: `On ${cb.cov == null ? '…' : fmt1(cb.cov)}`, rot: cb.deg, warm: cb.half,
        item: valItem(key, cb.cov, (x, pv) => onEditCover(k, x, ids, pv)),
        title: `${cb.cut.name} — angled panel: nailed piece overlap ${cb.cov == null ? '(pieces differ)' : `${fmt1(cb.cov)} mm`} of ${fmt1(cb.t)} `
          + `(${scopeTxt(ids)}), measured across the panel. Click to type the overlap.` }, cutAxis(cb));
    }
  }
  const editables = new Map<string, EditTarget>([...pills.map(p => [p.key, p] as const), ...bandChips.filter(c => !c.toggle).map(c => [c.key, c] as const)]);

  // Giriş bölgeleri: parça ∩ sınır levhası; groove turuncu, nail taş rengi; ince bölge en az 3 px.
  type Zone = { key: string; x: number; y: number; w: number; h: number; kind: 'groove' | 'nail'; vertical: boolean; deepX: number; deepY: number;
    /** Kanal (bollaştırılmış) kutusu: parça bölgesi + kanal dibi payı (D), panelin iç yüzü sabit. */
    groove?: { x: number; y: number; w: number; h: number };
    /** Kanal payı bu kenar için düzenleniyor (kart satırı): belirgin çerçeve. */
    active?: boolean; vfId: string };
  const zones: Zone[] = [];
  const pxU = SW / view.duR, pxV = SH / view.dvR;   // mm → px
  for (const np of nearPanels) {
    if (np.poly || (!np.edge && !np.ref)) continue;
    const rel: BackEdgeRel = np.edge ? edgeRelOf(group, np.edge) : backJointRelOf(group.tree, np.ref!.splitId, np.ref!.k);
    for (const m of members) {
      const isU = np.kind === 'u';
      const ma0 = isU ? m.u0 : m.v0, ma1 = isU ? m.u1 : m.v1, mc0 = isU ? m.v0 : m.u0, mc1 = isU ? m.v1 : m.u1;
      const a0 = Math.max(ma0, np.a0), a1 = Math.min(ma1, np.a1), c0 = Math.max(mc0, np.c0), c1 = Math.min(mc1, np.c1);
      if (a1 - a0 < 0.05 || c1 - c0 < 1) continue;
      const kind: 'groove' | 'nail' = m.piece.placement === 'outer' || rel === 'nail' ? 'nail' : 'groove';
      // Kanal dibi = parçanın panel içindeki ucu (panelin iç yüzünden uzak taraf).
      const deepAtMax = (ma0 + ma1) / 2 < (np.a0 + np.a1) / 2;   // parça panelin min tarafında → kanal dibi bölgenin max ucu
      const deep = deepAtMax ? a1 : a0;
      let x0 = isU ? Math.min(sx(a0), sx(a1)) : Math.min(sx(c0), sx(c1)), x1 = isU ? Math.max(sx(a0), sx(a1)) : Math.max(sx(c0), sx(c1));
      let y0 = isU ? Math.min(sy(c0), sy(c1)) : Math.min(sy(a0), sy(a1)), y1 = isU ? Math.max(sy(c0), sy(c1)) : Math.max(sy(a0), sy(a1));
      const MINZ = 3;
      // Çok ince bölge: kanal dibi yönüne doğru en az MINZ px (panelin iç yüzü sabit kalır).
      if (isU && x1 - x0 < MINZ) { if (Math.abs(sx(deep) - x0) < Math.abs(sx(deep) - x1)) x0 = x1 - MINZ; else x1 = x0 + MINZ; }
      if (!isU && y1 - y0 < MINZ) { if (Math.abs(sy(deep) - y0) < Math.abs(sy(deep) - y1)) y0 = y1 - MINZ; else y1 = y0 + MINZ; }
      const deepX = isU ? (Math.abs(sx(deep) - x0) < Math.abs(sx(deep) - x1) ? x0 : x1) : 0;
      const deepY = isU ? 0 : (Math.abs(sy(deep) - y0) < Math.abs(sy(deep) - y1) ? y0 : y1);
      // Kanal kutusu: dip payı (D) kanal dibi yönünde eklenir; kanal genişliği (F/B) derinlik ekseninde olduğundan ön görünüşte yok.
      let grooveBox: Zone['groove'];
      if (kind === 'groove') {
        const dpx = backGrooveClearOf(group, np.vfId).depth * (isU ? pxU : pxV);
        grooveBox = isU
          ? (deepX === x0 ? { x: x0 - dpx, y: y0, w: x1 - x0 + dpx, h: y1 - y0 } : { x: x0, y: y0, w: x1 - x0 + dpx, h: y1 - y0 })
          : (deepY === y0 ? { x: x0, y: y0 - dpx, w: x1 - x0, h: y1 - y0 + dpx } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 + dpx });
      }
      zones.push({ key: `z-${np.vfId}-${m.leafId}`, x: x0, y: y0, w: x1 - x0, h: y1 - y0, kind, vertical: isU, deepX, deepY, groove: grooveBox,
        active: clearVfId === np.vfId, vfId: np.vfId });
    }
  }
  const stripClip = cuts.length ? backCutOutline(group, rect, rect, cuts).map(view.toPx) : null;

  return (
    <SchemFrame wrapRef={wrapRef} width={width} height={height} gid={gid} view={view} overlay={<ChainEditInput ed={ed} find={k => editables.get(k)} />}>
      {bands.map(b => <BandFill key={`band-${b.np.vfId}`} gid={gid} pts={b.pts} warm={b.half || b.aligned} />)}
      {cutBands.map(cb => <BandFill key={`cut-${cb.cut.vfId}`} gid={gid} pts={cb.pts} warm={cb.half} />)}
      {members.map((m, i) => {
        const lbl = memberLabels[i] ?? String(i + 1), path = nodePath(solved, m.leafId), caption = BACK_TYPE_LABEL[m.piece.placement];
        return (
          // Seçili parça (satır ya da şema) belirgin vurgulanır.
          <MemberCell key={`part-${i}`} m={m} view={view} gid={gid} on={i === selectedIndex || selectedNodes.includes(m.leafId)} inSel={selLeafIds.has(m.leafId)}
            lbl={lbl} fsT={fsT} pills={pills} caption={caption} onPick={add => onPathClick(path, add)}
            tip={memberTip(`Back ${lbl} · ${caption}${m.piece.placement === 'inner' ? ` · setback ${fmt1(m.piece.setback)}` : ''}`, m, path.length,
              'with a piece selected, Type / Setback / edge values apply to that piece only')} />
        );
      })}
      {cutBands.map(cb => <HiddenParts key={`cuthid-${cb.cut.vfId}`} gid={gid} pts={cb.pts} warm={cb.half} members={members} view={view} />)}
      {bands.map(b => <HiddenParts key={`hid-${b.np.vfId}`} gid={gid} pts={b.pts} warm={b.half || b.aligned} members={members} view={view} />)}
      {zones.map(z => {
        const groove = z.kind === 'groove';
        const fill = groove ? '#fb923c' : '#78716c', line = groove ? '#c2410c' : '#44403c';
        const gb = z.groove;
        // Kanal dibi çizgisi: kanal kutusunun (parça + D payı) dip kenarı.
        const bx = gb ? (z.vertical ? (z.deepX === z.x ? gb.x : gb.x + gb.w) : 0) : z.deepX;
        const by = gb ? (z.vertical ? 0 : (z.deepY === z.y ? gb.y : gb.y + gb.h)) : z.deepY;
        return (
          <g key={z.key} style={{ pointerEvents: 'none' }}>
            {gb && <rect x={gb.x} y={gb.y} width={Math.max(0.5, gb.w)} height={Math.max(0.5, gb.h)} fill="#fff7ed" fillOpacity={0.95} stroke={line}
              strokeOpacity={0.5} strokeWidth={0.6} strokeDasharray="2 1.5" />}
            {z.active && gb && <rect x={gb.x - 2} y={gb.y - 2} width={gb.w + 4} height={gb.h + 4} rx={2} fill="none" stroke="#ea580c" strokeWidth={1.4} />}
            {/* Görsel ipucu: kartta kanal payının üzerindeyken kapsamdaki kanallar yanıp söner gibi belirginleşir. */}
            {grooveHint && gb && (!clearVfId || clearVfId === z.vfId) && (
              <rect x={gb.x - 3} y={gb.y - 3} width={gb.w + 6} height={gb.h + 6} rx={3} fill="#f97316" fillOpacity={0.18} stroke="#ea580c" strokeWidth={1.6}
                className="yago-hint-pulse" />
            )}
            <rect x={z.x} y={z.y} width={Math.max(0.5, z.w)} height={Math.max(0.5, z.h)} fill={fill} fillOpacity={groove ? 0.5 : 0.36} />
            <rect x={z.x} y={z.y} width={Math.max(0.5, z.w)} height={Math.max(0.5, z.h)} fill="none" stroke={line} strokeOpacity={0.55} strokeWidth={0.6} />
            {/* Kanal dibi / örtme ucu: kalın net çizgi */}
            {z.vertical
              ? <line x1={bx} y1={gb ? gb.y : z.y} x2={bx} y2={(gb ? gb.y + gb.h : z.y + z.h)} stroke={line} strokeWidth={1.6} strokeLinecap="round" />
              : <line x1={gb ? gb.x : z.x} y1={by} x2={(gb ? gb.x + gb.w : z.x + z.w)} y2={by} stroke={line} strokeWidth={1.6} strokeLinecap="round" />}
          </g>
        );
      })}
      <FocusStrips strips={kit.strips} clip={stripClip} />
      {selRegions.map(n => <SelOutline key={`sel-${n.id}`} n={n} view={view} shape={cuts.length ? backCutOutline(group, rect, n, cuts) : null} />)}
      {/* Bant tık alanları seçim çerçevesinin üstünde, pill'lerin altında; burada yalnız bölme rozeti. */}
      {bands.map(b => {
        const np = b.np;
        const pickable = !!refPick && !np.edge, splitOn = !pickable && splittable(np);
        const interactive = pickable || splitOn || (!pickable && !np.edge && !!refJoint(np)) || (!!np.edge && (b.na.length > 0 || b.gr.length > 0));
        const at = pickable || splitOn ? chips.spot(bandAxis(b), pillSize('Split here', cfs).pw) : null;
        return (
          <BandHit key={`hit-${np.vfId}`} gid={gid} pts={b.pts} rect={np.poly ? undefined : b} warm={b.half || b.aligned} title={bandTip(b)}
            onClick={interactive ? () => onBandClick(b) : undefined}
            chip={at && <Chip className="chip" cx={at.x} cy={at.y} txt="Split here" fs={cfs} tone={CHIP.accent} rot={rot(b)} />} />
        );
      })}
      {/* Açılı levhanın rozeti: kesilen kenara değen ÇAKMA parçaların binisi (kanallı parçada eğik kenar pill'i var). */}
      {cutBands.map(cb => {
        const chip = bandChips.find(c => c.vfId === cb.cut.vfId);
        const tip = `${cb.cut.name} — angled back-reference panel: the back panel is cut along it (it keeps the side you clicked when placing).` +
          (chip ? ` Nailed overlap ${cb.cov == null ? '(pieces differ)' : `${fmt1(cb.cov)} mm`} of ${fmt1(cb.t)} (${scopeTxt(cb.na)}) — click to edit.`
            : cb.covered ? ' Grooved pieces: edit the inset pill on the slanted edge of a selected piece.'
            : ' It stands outside the back panel plane, so there is no overlay to set.');
        return <BandHit key={`cuthit-${cb.cut.vfId}`} gid={gid} pts={cb.pts} warm={cb.half} title={tip} onClick={chip ? () => editChip(chip) : undefined} />;
      })}
      {/* Kenar değer rozetleri ("On" / "In") ve ilişki rozeti (dolu = Nail, açık = Groove; tık çevirir). */}
      {bandChips.map(c => {
        const tone = c.toggle && c.warm ? CHIP.on : c.warm || c.accent ? CHIP.accent : CHIP.base;
        return (
          <g key={c.key} className="yago-band pnl on" style={{ cursor: 'pointer' }} onClick={e => { stop(e); if (c.toggle) c.toggle(); else editChip(c); }}>
            <g className="chip" transform={c.rot ? `rotate(${c.rot.toFixed(1)} ${c.cx} ${c.cy})` : undefined}>
              <rect x={c.cx - c.pw / 2} y={c.cy - c.ph / 2} width={c.pw} height={c.ph} rx={c.ph / 2} fill={tone.fill} stroke={tone.stroke} strokeWidth={0.9}
                style={{ filter: CHIP_SHADOW }} />
              {ed.editing?.key !== c.key && (
                <text x={c.cx} y={c.cy + c.f * 0.36} textAnchor="middle" fontSize={c.f} fontWeight={700} letterSpacing="0.02em" fill={tone.text}
                  fontFamily={UI_FONT} style={{ fontVariantNumeric: 'tabular-nums' }}>{c.label}</text>
              )}
            </g>
            <title>{c.title}</title>
          </g>
        );
      })}
      <ChainPills pills={pills} ed={ed} bounds="back panel" />
    </SchemFrame>
  );
}

// ═════════════════════════════════════════════ 6. ÇEKMECE PANELİ: YAN GÖRÜNÜŞ ═════════════════════════════════════════════
/* Çekmece paneli (kenar çubuğunun sağına yapışık) bu çizimle çalışır; veri DrawerService.drawerSideScene'den gelir, burada yalnız çizim +
   değer kutusu var. Tıklanan kapağın kolonu, BÜTÜN çekmeceleriyle: kapak solda, dolabın arkası sağda; tek ölçek (oranlar gerçek).
   HİZA: `align` verilirse resim kapak kartındaki ön görünüşün ölçeğinde ve yüksekliğinde çizilir — her çekmecenin kesiti ön görünüşteki
   kapağıyla aynı satırda durur (genişlik yetmezse ölçek küçülür, resim ortalanır). Çekmeceye tık = onunla çalış (Shift / Ctrl: ekle / çıkar).
   A = kasa kapağın alt kenarından ne kadar yukarıda · B = kasa yüksekliği — her çekmecenin kendi rozeti (yazılan değer seçili hepsine gider).
   Kasanın ortasında DERİNLİK seçicisi: rayın boylarından hangisinden başlanacağı ("Longest" = sığan en uzun) — dokunmatikte yerel liste açılır. */
const SIDE_PAD = { l: 80, r: 12, t: 10, b: 22 };
const SIDE_TONE = {
  wood: { fill: '#f6ecd4', line: '#8a8073', bottom: '#e9dab8' }, metal: { fill: '#e9edf0', line: '#8b939b', bottom: '#f3e8cf' },
  rail: '#c7cdd3', carrier: '#8f979f', railLine: '#5f676f', hole: '#2b2622',
} as const;
export type DrawerSideKey = 'frontBottom' | 'boxHeight';
export function DrawerSideSchematic({ scene, height, hint, onHint, onPickDrawer, onEditA, onEditB, onDepth, onFix }: {
  scene: DrawerSideScene; /** kabın en çok yüksekliği (px) — resim çekmecelere odaklanır, gereken kadarını kullanır */ height: number;
  hint: string | null; onHint: (k: DrawerSideKey | null) => void;
  /** çekmeceye (kapağına / kasasına / boş yerine) tık */ onPickDrawer: (key: string, additive: boolean) => void;
  /** A / B: seçili çekmecelere yazılır (rozeti tıklanan çekmece seçili değilse önce yalnız o seçilir) */ onEditA: (v: number) => void; onEditB: (v: number) => void;
  /** kasanın derinlik seçicisi: çekmecenin anahtarı + ray boyu (boş = sığan en uzun) */ onDepth: (key: string, v: number | null) => void;
  /** yerleşmeyen çekmecenin uyarısındaki öneri düğmesi: ilk kurtaran ayarı uygula */ onFix: (key: string, fix: NonNullable<DrawerSideScene['drawers'][number]['fix']>) => void;
}) {
  const [wrapRef, width] = useElementWidth();
  const [editing, setEditing] = useState<{ id: string; v: string } | null>(null);
  const cancelled = useRef(false);
  // ODAK (Goker, 12 Ara): yalnız çekmece kapaklarının boyu çizilir — üstteki kapak / boş bölme yan görünüşte yer kaplamaz. Tek ölçek (oranlar
  // gerçek), kaba sığan en büyüğü, üste yaslı; kap resmin gerektirdiği kadar uzar (boş alt kısım kalmaz).
  const keyed = scene.doors.filter(d => d.key);
  const vy0 = keyed.length ? Math.max(scene.y0, Math.min(...keyed.map(d => d.y0)) - 24) : scene.y0;
  const vy1 = keyed.length ? Math.min(scene.y1, Math.max(...keyed.map(d => d.y1)) + 24) : scene.y1;
  const dx = Math.max(1, scene.x1 - scene.x0), dy = Math.max(1, vy1 - vy0), availW = Math.max(80, width - SIDE_PAD.l - SIDE_PAD.r);
  const k = Math.min(availW / dx, Math.max(60, Math.max(120, height) - SIDE_PAD.t - SIDE_PAD.b) / dy), kx = k, ky = k, kr = k;
  const H = Math.max(120, Math.min(Math.max(120, height), Math.ceil(SIDE_PAD.t + dy * k + SIDE_PAD.b + 6)));
  const SW = dx * kx, ox = SIDE_PAD.l;
  const sy = (y: number) => SIDE_PAD.t + (vy1 - y) * ky;
  const sx = (x: number) => ox + (x - scene.x0) * kx;
  const R = (r: DrawerSideRect) => ({ x: sx(r.x0), y: sy(r.y1), width: Math.max(0.6, (r.x1 - r.x0) * kx), height: Math.max(0.6, (r.y1 - r.y0) * ky) });
  const areaTop = Math.max(2, sy(vy1)), areaBot = Math.min(H - SIDE_PAD.b + 4, sy(vy0));
  const fs = schemFs(Math.min(width, 520)), fsT = schemFsT(fs), gid = useMemo(() => svgId('dsv', scene.doors[0]?.leafId ?? 'x'), [scene.doors]);
  const doorL = scene.doors[0] ? sx(scene.doors[0].x0) : ox;
  // Rozetler: çekmece başına A (kapağın solunda) ve B (kasanın içinde, arka uca yakın).
  type Pin = { id: string; kind: 'A' | 'B'; txt: string; cx: number; cy: number; pw: number; ph: number; title: string; drawer: DrawerSideScene['drawers'][number]; x: number; y0: number; y1: number };
  const pins: Pin[] = [];
  for (const d of scene.drawers) {
    if (!d.box) continue;
    const mk = (kind: 'A' | 'B', v: number, x: number, ya: number, yb: number, title: string) => {
      const txt = fmt1(v), { pw, ph } = pillSize(txt, fs);
      pins.push({ id: `${kind}:${d.key}`, kind, txt, cx: x - 9 - pw / 2, cy: (sy(ya) + sy(yb)) / 2, pw, ph, title, drawer: d, x, y0: sy(ya), y1: sy(yb) });
    };
    mk('A', d.a, doorL - 12, d.zeroY, d.refY, `A — ${d.label}: gap under the ${d.type === 'telescopic' ? 'box' : 'rail'}. Zero is the lowest place it can sit — on the panel below it, or at the bottom edge of the front. Click to type.`);
    // B rozeti kasanın arka ucuna yakın; kasa resmin dışına taşıyorsa (boyu sığmayan ray) resmin içinde kalır.
    mk('B', d.b, Math.min(ox + SW - 8, Math.max(sx(d.box.x0) + 34, sx(d.box.x1) - 16)), d.box.y0, d.box.y1,
      d.bFixed ? `B — ${d.label}: drawer height, fixed by the metal-side rail set (change it by picking another rail)` : `B — ${d.label}: height of the drawer box. Click to type.`);
  }
  const commit = () => {
    if (cancelled.current) { cancelled.current = false; return; }
    const e = editing; if (!e) return;
    setEditing(null);
    const v = parseNum(e.v), pin = pins.find(p => p.id === e.id);
    if (!Number.isFinite(v) || !pin) return;
    if (!pin.drawer.picked) onPickDrawer(pin.drawer.key, false);
    if (pin.kind === 'A') onEditA(Math.max(0, Math.min(2000, v))); else if (v >= 30) onEditB(Math.min(2000, v));   // A: 0'ın altı yok (taban en alt yerdir)
  };
  const at = editing ? pins.find(p => p.id === editing.id) : undefined;
  const begin = (p: Pin) => (e: React.MouseEvent) => { stop(e); cancelled.current = false; setEditing({ id: p.id, v: p.txt }); };
  const capY = Math.min(H - 7, areaBot + 14);
  const cap = (x: number, txt: string, anchor: 'start' | 'end') => (
    <text x={x} y={capY} textAnchor={anchor} fontSize={fsT * 0.82} fontWeight={600} letterSpacing="0.08em" fill="#b5ada3" fontFamily={UI_FONT} style={NUM_TXT}>{txt}</text>
  );
  const pick = (key: string) => ({ className: 'yago-side-pick', onClick: (e: React.MouseEvent) => { stop(e); onPickDrawer(key, isAdditive(e)); } });
  const drawerOf = (key: string | null) => (key ? scene.drawers.find(d => d.key === key) : undefined);
  return (
    <div ref={wrapRef} className="relative rounded-[10px] ring-1 ring-[#e3ddd4] overflow-hidden" style={{ background: PREVIEW_BG, height: H }} data-drawer-side data-focus={`${Math.round(vy0)}-${Math.round(vy1)}`}>
      <style>{SCHEMATIC_CSS}</style>
      <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} style={{ display: 'block', fontFamily: UI_FONT }}>
        <defs>
          <HatchDef id={`${gid}-hatch`} stroke="#c9c1b6" w={0.7} />
          <clipPath id={`${gid}-clip`}><rect x={ox} y={areaTop} width={SW} height={Math.max(1, areaBot - areaTop)} rx={3} /></clipPath>
        </defs>
        <rect x={ox} y={areaTop} width={SW} height={Math.max(1, areaBot - areaTop)} rx={3} fill={SOFT.area} stroke={SOFT.areaStroke} strokeWidth={0.8} />
        <g clipPath={`url(#${gid}-clip)`}>
          {/* Boş çekmece kapağının arkası: "+ Drawer" — tıkla, çekmece eklensin. */}
          {scene.doors.map(d => (d.key && !drawerOf(d.key) ? (
            <g key={`em-${d.leafId}`} {...pick(d.key)} data-side-empty={d.key}>
              <rect x={sx(6)} y={sy(d.y1) + 3} width={Math.max(8, sx(scene.x1) - sx(6) - 26)} height={Math.max(6, (d.y1 - d.y0) * ky - 6)} rx={4} fill={d.picked ? '#fff7ed' : '#fbfaf8'}
                stroke={d.picked ? '#f97316' : '#cfc7bc'} strokeWidth={1} strokeDasharray="5 3" />
              <text x={(sx(6) + sx(scene.x1) - 26) / 2} y={(sy(d.y0) + sy(d.y1)) / 2 + fsT * 0.36} textAnchor="middle" fontSize={fsT} fontWeight={600} fill={d.picked ? '#c2410c' : '#a0968a'} style={NUM_TXT}>+ {d.label}</text>
              <title>{`${d.label} has no drawer yet — click to add one`}</title>
            </g>
          ) : null))}
          {scene.drawers.map(d => {
            const tone = SIDE_TONE[d.type === 'metal' ? 'metal' : 'wood'], bx = d.box, B = bx ? R(bx) : null;
            return bx && B && (
              <g key={`bx-${d.key}`} {...pick(d.key)} data-side-box={d.key}>
                <rect {...B} fill={d.ok ? tone.fill : '#fdeceb'} stroke={!d.ok ? '#dc2626' : d.picked ? '#ea580c' : tone.line} strokeWidth={!d.ok || d.picked ? 1.5 : 1}
                  strokeDasharray={d.dirty || !d.ok ? '6 3' : undefined} />
                {bx.bottom && <rect x={B.x} y={sy(bx.bottom[1])} width={B.width} height={Math.max(0.6, (bx.bottom[1] - bx.bottom[0]) * ky)} fill={tone.bottom} stroke={tone.line}
                  strokeWidth={0.6} strokeDasharray="3 2" />}
                {[bx.x0 + bx.wallT, bx.x1 - bx.wallT].map((x, i) => (bx.x1 - bx.x0 > 3 * bx.wallT
                  ? <line key={i} x1={sx(x)} y1={B.y} x2={sx(x)} y2={B.y + B.height} stroke={tone.line} strokeWidth={0.6} strokeDasharray="3 2" /> : null))}
                <title>{d.ok || !d.error ? `${d.label} — click to work on this drawer (Shift/Ctrl+click: add or remove it)` : `${d.label} is not placed — ${d.error}. Change A, B or the rail depth.`}</title>
              </g>
            );
          })}
          {/* Kesit düzlemindeki paneller (taban / tavan / raf / arkalık, taralı) kasaların ÜSTÜNE çizilir: kasa bir panele giriyorsa görünür. */}
          {scene.cuts.map((c, i) => <g key={`cut-${i}`} style={NO_PTR}><rect {...R(c)} fill="#e5dfd5" fillOpacity={0.9} /><rect {...R(c)} fill={`url(#${gid}-hatch)`} stroke="#a69d91" strokeWidth={0.9} /></g>)}
          {scene.drawers.map(d => {
            const bx = d.box, rl = d.rail, B = bx ? R(bx) : null;
            return (
              <g key={`dw-${d.key}`} style={NO_PTR} data-side-drawer={d.key} data-ok={d.ok || undefined} data-dirty={d.dirty || undefined}>
                {rl && <>
                  <rect {...R(rl)} fill={SIDE_TONE.rail} stroke={SIDE_TONE.railLine} strokeWidth={0.8} />
                  <rect x={sx(rl.x0)} y={sy(rl.carrierY)} width={Math.max(0.6, (rl.x1 - rl.x0) * kx)} height={Math.max(0.6, (rl.carrierY - rl.y0) * ky)} fill={SIDE_TONE.carrier} />
                  {d.holes.map((h, i) => <circle key={i} cx={sx(h.x)} cy={sy(h.y)} r={Math.max(1.8, h.r * kr)} fill={SIDE_TONE.hole} stroke="#ffffff" strokeWidth={0.7} />)}
                </>}
                {/* SORUNUN YERİ: kapaktan taşan / panele giren kısım kırmızı (çekmece bu haliyle yerleştirilmez). */}
                {d.hits.map((h, i) => <rect key={`hit-${i}`} {...R(h)} fill="#ef4444" fillOpacity={0.45} stroke="#b91c1c" strokeWidth={1} data-side-hit />)}
                {d.ok && bx && B && B.height > 40 && B.width > 110 && (
                  <text x={B.x + 7} y={B.y + fsT + 4} textAnchor="start" fontSize={fsT} fontWeight={600} fill={d.picked ? '#9a3412' : '#6b6257'} style={NUM_TXT}>
                    {d.label}{d.dirty ? <tspan fontSize={fsT * 0.82} fontWeight={500} fill="#c2410c"> · {d.fitted ? 'changed' : 'new'}</tspan> : null}
                  </text>
                )}
              </g>
            );
          })}
        </g>
        {/* Kapak kesitleri (çekmece olsun olmasın) + kapak yüksekliği; çekmece kapağı tıklanır. */}
        {scene.doors.map(d => {
          if (!d.key) return null;   // odak: çekmece olmayan kapak çizilmez
          const r = R(d);
          return (
            <g key={`dr-${d.leafId}`} {...(d.key ? pick(d.key) : { style: NO_PTR })} data-side-front={d.key ?? undefined}>
              {d.key && <rect x={r.x - 10} y={r.y} width={r.width + 14} height={r.height} fill="transparent" />}
              <rect {...r} rx={1.5} fill={d.picked ? SOFT.on0 : SOFT.part0} stroke={d.picked ? SOFT.onStroke : SOFT.partStroke} strokeWidth={d.picked ? 1.3 : 0.8} />
              <title>{d.key ? `${d.label} — front ${fmt1(d.height)} high. Click to work on this drawer` : `${d.label} — ${fmt1(d.height)} high`}</title>
            </g>
          );
        })}
        {cap(ox, 'FRONT', 'start')}{cap(ox + SW, 'BACK', 'end')}
        {/* A / B: uzatma çizgisi + ölçü çizgisi + harf + değer rozeti; rozet tıklanıp yazılır. */}
        {pins.map(p => {
          const d = p.drawer, hot = d.picked && (hint === (p.kind === 'A' ? 'frontBottom' : 'boxHeight') || editing?.id === p.id);
          const col = hot ? '#ea580c' : d.picked ? '#8a8073' : '#c4bcb0', len = Math.abs(p.y1 - p.y0), key: DrawerSideKey = p.kind === 'A' ? 'frontBottom' : 'boxHeight';
          return (
            <g key={p.id} data-side-dim={p.id} opacity={d.picked ? 1 : 0.75} onMouseEnter={() => d.picked && onHint(key)} onMouseLeave={() => onHint(null)}>
              {p.kind === 'A' && <>
                {/* sıfır çizgisi (alttaki panelin üstü / kapağın alt kenarı) ve ölçülen yer (rayın altı; teleskopikte kasanın altı) */}
                <line x1={p.x - 4} y1={p.y0} x2={d.zeroY > d.frontY + 0.5 ? sx((d.type !== 'telescopic' && d.rail ? d.rail : d.box!).x0) : doorL} y2={p.y0} stroke={DIM_EXT} strokeWidth={0.8} />
                <line x1={p.x - 4} y1={p.y1} x2={sx((d.type !== 'telescopic' && d.rail ? d.rail : d.box!).x0)} y2={p.y1} stroke={hot ? '#f3b98e' : DIM_EXT} strokeWidth={0.8} strokeDasharray="3 2" />
              </>}
              {len > 12 ? <DimArrows a={{ x: p.x, y: p.y0 }} b={{ x: p.x, y: p.y1 }} asz={Math.min(4.5, len / 3)} color={col} />
                : <line x1={p.x} y1={Math.min(p.y0, p.y1) - 5} x2={p.x} y2={Math.max(p.y0, p.y1) + 5} stroke={col} strokeWidth={0.9} />}
              <circle cx={p.cx - p.pw / 2 - 9} cy={p.cy} r={7} fill={hot ? '#ea580c' : d.picked ? '#292524' : '#b5ada3'} />
              <text x={p.cx - p.pw / 2 - 9} y={p.cy + 3.3} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="#ffffff" style={NUM_TXT}>{p.kind}</text>
              {/* B SABİT (metal yanaklı ray): rozet gri ve tıklanmaz — yükseklik ray takımından gelir */}
              {p.kind === 'B' && d.bFixed
                ? <g data-side-fixed={p.id}><DimPill cx={p.cx} cy={p.cy} txt={p.txt} fs={fs} fill="#f3efe9" stroke="#d6cec2" strokeWidth={1} color="#8a8073" title={p.title} /></g>
                : <DimPill cx={p.cx} cy={p.cy} txt={p.txt} fs={fs} fill="#ffffff" stroke={hot ? '#ea580c' : d.picked ? '#57534e' : '#cfc7bc'} strokeWidth={hot ? 1.6 : 1}
                  color={d.picked ? '#1c1917' : '#8a8073'} hideText={editing?.id === p.id} title={p.title} onClick={begin(p)} />}
            </g>
          );
        })}
      </svg>
      {/* DERİNLİK SEÇİCİLERİ — her kasanın ortasında (yerel liste: dokunmatikte de rahat). */}
      {scene.drawers.map(d => {
        if (!d.box || !d.rail || !d.sizes.length) return null;
        // Yer: kasanın ortası, B rozetinin (arka uç) solunda kalacak kadar öne; ad sol üstte olduğundan dikeyde biraz aşağıda.
        const B = R(d.box), h = B.height < 24 ? 18 : 22, named = B.height > 40 && B.width > 110;
        const cy = B.y + B.height / 2 + (named ? Math.min(8, (B.height - 40) / 4) : 0), cxp = B.x + Math.max(62, (B.width - 64) / 2);
        if (B.width < 90 || cy < 0 || cy > H) return null;
        const maxTxt = fmt1(d.maxLength ?? d.rail.length);
        return (
          <div key={`dp-${d.key}`} className="absolute flex items-center gap-1 rounded-full bg-white/95 ring-1 pl-2 pr-1 shadow-[0_1px_2px_rgba(40,30,20,0.08)]" data-side-depth={d.key}
            style={{ left: cxp, top: cy - h / 2, height: h, transform: 'translateX(-50%)', borderColor: 'transparent', boxShadow: `0 0 0 1px ${!d.ok ? '#f87171' : d.picked ? '#f3b98e' : '#e3ddd4'}` }}
            onClick={stop} title={`${d.label} — maximum drawer depth ${maxTxt}: the longest rail that fits, or a length of your choice. If the cabinet is too shallow for it (rail + safety gap) the next shorter rail is used by itself.`}>
            <span className="text-[9.5px] font-semibold tracking-[0.06em] text-stone-400">MAX</span>
            <select value={d.maxLength == null ? 'auto' : String(d.maxLength)} onChange={e => onDepth(d.key, e.target.value === 'auto' ? null : Number(e.target.value))}
              className="appearance-none bg-transparent outline-none cursor-pointer text-[11.5px] font-semibold tabular-nums text-stone-800 pr-3.5"
              style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2710%27 height=%276%27%3E%3Cpath d=%27M1 1l4 4 4-4%27 fill=%27none%27 stroke=%27%2378716c%27 stroke-width=%271.5%27/%3E%3C/svg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 1px center' }}>
              <option value="auto">{d.maxLength == null ? `${fmt1(d.rail.length)} · longest` : 'Longest'}</option>
              {d.sizes.map(z => <option key={z} value={String(z)}>{fmt1(z)}</option>)}
            </select>
          </div>
        );
      })}
      {/* UYARI — yerleşmeyen çekmecenin satırında, kapağın hemen arkasında: neden yerleşmediği. Kasa / ray çizili kalır, sorunlu yer kırmızıdır. */}
      {scene.drawers.map(d => {
        const door = scene.doors.find(f => f.key === d.key);
        if (d.ok || !d.error || !door) return null;
        const top = Math.max(areaTop + 2, Math.min(sy(door.y1) + 3, H - SIDE_PAD.b - 22)), left = sx(Math.max(door.x1, 0)) + 6;
        return (
          <div key={`warn-${d.key}`} className="absolute flex items-center gap-1 rounded-[6px] bg-[#fef2f2] pl-1 pr-1 text-[10.5px] font-semibold text-[#b91c1c]"
            style={{ left, top, height: 21, maxWidth: Math.max(60, width - left - 8), boxShadow: '0 0 0 1px #fca5a5, 0 1px 2px rgba(127,29,29,0.12)' }} data-side-error={d.key}
            onClick={stop} title={`${d.label} is not placed — ${d.error}`}>
            <span className="shrink-0 w-[13px] h-[13px] rounded-full bg-[#dc2626] text-white text-[9px] font-bold flex items-center justify-center">!</span>
            <span className="truncate pr-1">{d.label} · {d.error}{d.fix ? '' : ' — not placed'}</span>
            {/* ÖNERİ: ilk kurtaran ayar — tek dokunuşla uygulanır. */}
            {d.fix && (
              <button type="button" data-side-fix={d.key} onClick={e => { stop(e); onFix(d.key, d.fix!); }} title={`Use ${d.fix.label} — the first setting that clears it`}
                className="shrink-0 h-[17px] px-1.5 rounded-[4px] bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[10.5px] font-semibold tabular-nums whitespace-nowrap">Use {d.fix.label}</button>
            )}
          </div>
        );
      })}
      {editing && at && (
        <PillEditInput at={at} fs={fs} value={editing.v} onChange={v => setEditing({ ...editing, v })} onCommit={commit}
          onCancel={() => { cancelled.current = true; setEditing(null); }} />
      )}
    </div>
  );
}
