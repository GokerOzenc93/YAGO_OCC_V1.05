/* MENTEŞE ARAYÜZLERİ (çekirdek: HingeService). ÜÇ AYRI YER — her biri tek iş yapar:
   1) Accessories › Hinges      — MENTEŞENİN KENDİSİ: tür (tam bini · yarım bini · içerlek · kör köşe · kırma · robot · açılı) + iki resim:
                                   KAPAK (tas kenardan A · tas ↔ vida B · iki vida arası C) ve GÖVDE (önden D · iki delik arası E; "I" tabanda
                                   delikler yataya döner). Üstte temsili 3B model (Hinge / Holes).
   2) Accessories › Hinge sets  — KURALLAR: hangi kapak durumuna hangi menteşe + kapak boyuna göre kaç menteşe, uçlardan ne kadar içeride,
                                   hangileri FRENLİ (kapı resminde menteşeye tık). Setler çoğaltılır; yıldızlı set kapakla kendiliğinden gelir.
   3) Kapak kartı               — "Hinges" şeridi (set · adet) + kartın SAĞINDAN açılan panel: set seçimi, kapak kapak tür / menteşe / adet /
                                   yerler / frenli. Değişiklik hemen sahnede görünür; delikler arkasından kesilir (yalnız değişen paneller).
   Hepsi aynı resim dilini kullanır: turuncu dolu = frenli, içi boş = frensiz. */
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { ArrowLeft, Check, ChevronRight, Copy, Minus, Pencil, Plus, RotateCcw, Star, Trash2, X } from 'lucide-react';
import { type DoorGroup, type Hinge, type HingeFit, type HingeKind, type HingePlate, type HingeRange, type HingeSet, useAppStore, useStoreFields } from '../store';
import { Icon, UI_FONT, useEscapeOwner } from './Ui';
import { CardAction, QbNum, QbSection, QbSwitch, unitTxt } from './Assembly';
import { fmt1, stop } from './PanelSchematics';
import { panelNameOf } from './ConnectorService';
import { DOOR_TYPE_LABEL } from './DoorService';
import {
  HINGE_KINDS, HINGE_KIND_LABEL, HINGE_KIND_SUB, HINGE_MAX, HINGE_PLATE_LABEL, HINGE_PLATE_SUB, type HingeDoor, defaultHingeSet, deleteHinge, deleteHingeSet, duplicateHinge,
  duplicateHingeSet, groupHinges, hingeMesh, hingeParts, hingePrism, hingeRangeLabel, hingeRep, hingeScreen, hingeSetSummary, hingeSetUseCount, hingeSpots, hingeSummary, hingeTotals,
  hingeUseCount, hingeWithKind, newHinge, newHingeRange, newHingeSet, normalizeHinge, normalizeHingeSet, normalizeRanges, openHingePanel, resetDoorHinge, saveHinge, saveHingeSet,
  setDefaultHingeSet, setDoorHingeCount, setDoorHingeKind, setDoorHingeModel, setDoorHingeOff, setDoorHingeSet, setDoorHingeSoft, setDoorHingeSpot, softDefault,
} from './HingeService';

type P2 = [number, number];
const ICON_BTN = 'shrink-0 w-[24px] h-[24px] flex items-center justify-center rounded-[6px] text-stone-400 hover:text-stone-900 hover:bg-[#ece7e0] transition-colors';
const DEL_BTN = `${ICON_BTN} hover:!text-red-600 hover:!bg-red-50`;
const MUTED = 'text-[10.5px] text-stone-400 tabular-nums';
/** Ortak renkler: ahşap (kapak / gövde) · metal · frenli turuncusu · ölçü mürekkebi. */
const HC = { door: '#f4ecdc', host: '#e7d9c0', other: '#eee4d2', line: '#9a8f80', metal: '#b3bac2', dark: '#858c94', soft: '#ea580c', ink: '#44403c', mute: '#a39b91', hole: '#292524' } as const;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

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
  const tone = (color: string, m = 0.4) => <meshStandardMaterial color={color} roughness={0.45} metalness={holes ? 0 : m} side={THREE.DoubleSide} transparent={holes} opacity={holes ? 0.14 : 1} depthWrite={!holes} />;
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
      {mesh.metal && <mesh geometry={mesh.metal}>{tone(HC.metal, 0.5)}</mesh>}
      {mesh.dark && <mesh geometry={mesh.dark}>{tone(HC.dark, 0.45)}</mesh>}
      {mesh.soft && <mesh geometry={mesh.soft}>{tone(HC.soft, 0.1)}</mesh>}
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
const HEAD_BTN = 'shrink-0 h-[28px] px-2.5 rounded-[7px] text-[12px] font-medium text-stone-600 hover:text-stone-900 hover:bg-[#e9e4dc]';
const SAVE_BTN = 'shrink-0 h-[28px] px-3 rounded-[7px] flex items-center gap-1.5 text-[12px] font-semibold bg-[#ea580c] hover:bg-[#c2410c] text-white shadow-[0_1px_2px_rgba(194,65,12,0.3)]';
const NAME_INPUT = 'min-w-0 flex-1 h-[30px] rounded-[7px] bg-white ring-1 ring-[#ddd6cc] focus:ring-[#ea580c] outline-none px-2 text-[12.5px] font-semibold text-stone-900';
const SEG = (on: boolean) => `h-[24px] px-2.5 rounded-[6px] text-[11px] font-semibold transition-colors ${on ? 'bg-[#292524] text-white' : 'text-stone-600 hover:text-stone-900 hover:bg-[#ece7e0]'}`;

function HingeEditor({ draft, setDraft, onSave, onCancel }: { draft: Hinge; setDraft: (h: Hinge) => void; onSave: () => void; onCancel: () => void }) {
  const [hint, setHint] = useState<string | null>(null), [kinds, setKinds] = useState(false), [holes, setHoles] = useState(false), [soft, setSoft] = useState(true);
  const set = (p: Partial<Hinge>) => setDraft({ ...draft, ...p }), cell = { hint, onHint: setHint };
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-hinge-editor>
      <QbSection title="Hinge" sub={HINGE_KIND_LABEL[draft.kind]} trailing={<div className="flex items-center gap-1">
        <button type="button" className={HEAD_BTN} onClick={e => { stop(e); onCancel(); }}>Cancel</button>
        <button type="button" className={SAVE_BTN} data-hinge-save onClick={e => { stop(e); onSave(); }}><Check size={13} strokeWidth={2.6} />Save</button>
      </div>}>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <input value={draft.name} onChange={e => set({ name: e.target.value })} onClick={stop} placeholder="Name" spellCheck={false} className={NAME_INPUT} data-hinge-name />
          </div>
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
      <QbSection title="1 · Door" sub="the cup and its two screws">
        <div className="grid gap-2" style={{ gridTemplateColumns: 'minmax(0, 212px) minmax(0, 1fr)' }}>
          <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1"><DoorHoleDiagram h={draft} hint={hint} /></div>
          <div className="flex flex-col gap-1">
            <Cell letter="A" label="Cup from the edge" k="A" {...cell} title="Centre of the cup hole, measured from the hinge edge of the door"><Mm value={draft.cupEdge} min={5} onCommit={v => set({ cupEdge: v })} /></Cell>
            <Cell letter="B" label="Cup to screws" k="B" {...cell} title="From the cup centre to the line of the two screw holes, towards the inside of the door (0 = in line with the cup centre)"><Mm value={draft.screwOff} min={-60} onCommit={v => set({ screwOff: v })} /></Cell>
            <Cell letter="C" label="Between screws" k="C" {...cell} title="Distance between the two screw holes"><Mm value={draft.screwGap} onCommit={v => set({ screwGap: v })} /></Cell>
            <div className="grid grid-cols-2 gap-1">
              <Cell label="Cup Ø" title="Diameter of the cup hole"><Mm value={draft.cupD} min={5} w={40} onCommit={v => set({ cupD: v })} /></Cell>
              <Cell label="Depth" title="Depth of the cup hole"><Mm value={draft.cupDepth} min={0.5} w={40} onCommit={v => set({ cupDepth: v })} /></Cell>
              <Cell label="Screw Ø" title="Diameter of the screw holes (0 = no screw holes)"><Mm value={draft.screwD} w={40} onCommit={v => set({ screwD: v })} /></Cell>
              <Cell label="Depth" title="Depth of the screw holes"><Mm value={draft.screwDepth} w={40} onCommit={v => set({ screwDepth: v })} /></Cell>
            </div>
          </div>
        </div>
      </QbSection>
      <QbSection title="2 · Cabinet" sub="the mounting plate">
        <div className="grid gap-2" style={{ gridTemplateColumns: 'minmax(0, 212px) minmax(0, 1fr)' }}>
          <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1"><BodyHoleDiagram h={draft} hint={hint} /></div>
          <div className="flex flex-col gap-1">
            <PlateCards value={draft.plate} onPick={p => set({ plate: p })} />
            <Cell letter="D" label={REF_CELL[draft.kind]} k="D" {...cell} title={`First hole, measured from the ${REF_LABEL[draft.kind].toLowerCase()} into the cabinet`}><Mm value={draft.bodyFront} onCommit={v => set({ bodyFront: v })} /></Cell>
            <Cell letter="E" label="Between holes" k="E" {...cell} title={draft.plate === 'cross' ? 'Distance between the two holes (one above the other)' : 'Distance between the two holes (in a row, front to back)'}><Mm value={draft.bodyGap} onCommit={v => set({ bodyGap: v })} /></Cell>
            <div className="grid grid-cols-2 gap-1">
              <Cell label="Hole Ø" title="Diameter of the mounting-plate holes"><Mm value={draft.bodyD} min={0.5} w={40} onCommit={v => set({ bodyD: v })} /></Cell>
              <Cell label="Depth" title="Depth of the mounting-plate holes"><Mm value={draft.bodyDepth} min={0.5} w={40} onCommit={v => set({ bodyDepth: v })} /></Cell>
            </div>
          </div>
        </div>
      </QbSection>
    </div>
  );
}
export function HingesPanel() {
  const { hinges, hingeSets } = useStoreFields('hinges', 'hingeSets');
  const [draft, setDraft] = useState<Hinge | null>(null), [picking, setPicking] = useState(false);
  const save = async () => { if (!draft) return; await saveHinge({ ...draft, name: draft.name.trim() || HINGE_KIND_LABEL[draft.kind] }); setDraft(null); setPicking(false); };
  if (draft) return <HingeEditor draft={draft} setDraft={setDraft} onSave={() => void save()} onCancel={() => { setDraft(null); setPicking(false); }} />;
  const showKinds = picking || !hinges.length;
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-hinges>
      <QbSection title="Hinges" sub={hinges.length ? 'the hinge itself: its holes in the door and in the cabinet' : undefined}
        trailing={hinges.length ? <CardAction compact icon={picking ? ArrowLeft : Plus} label={picking ? 'Back' : 'New'} title={picking ? 'Back to the list' : 'New hinge'} onClick={() => setPicking(x => !x)} /> : null}>
        {showKinds ? (
          <div className="flex flex-col gap-1.5">
            <div className="px-1 pt-0.5 text-[12px] font-semibold text-stone-800">What kind of hinge is it?</div>
            <KindCards value={null} onPick={k => setDraft(newHinge(k))} />
            <div className="yago-hint px-1">Next come two pictures: the cup and screw holes in the door, and the mounting-plate holes in the cabinet. Which hinge goes on which door, how many and which are soft-close is set under Hinge sets.</div>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {hinges.map(h => {
              const used = hingeUseCount(h.id, hingeSets), edit = () => setDraft(clone(h));
              return (
                <div key={h.id} data-hinge-row={h.id} className="yago-cell w-full min-w-0 h-[54px] pl-1.5 pr-1 flex items-center gap-2">
                  <div className="shrink-0 rounded-[6px] bg-[#fbfaf7] ring-1 ring-[#efebe4]" style={{ width: 58, height: 44 }}><HingeArt hinge={h} /></div>
                  <button type="button" onClick={edit} title="Edit this hinge" className="min-w-0 flex-1 flex flex-col items-start text-left">
                    <span className="max-w-full truncate text-[12px] font-semibold text-stone-800">{h.name}</span>
                    <span className={`max-w-full truncate ${MUTED}`}>{HINGE_KIND_LABEL[h.kind]} · {hingeSummary(h)}</span>
                  </button>
                  {used > 0 && <span className={`shrink-0 ${MUTED}`}>{used} set{used === 1 ? '' : 's'}</span>}
                  <button type="button" title="Edit" onClick={edit} className={ICON_BTN}><Pencil size={12} strokeWidth={1.9} /></button>
                  <button type="button" title="Duplicate" onClick={() => void duplicateHinge(h.id)} className={ICON_BTN}><Copy size={12} strokeWidth={1.9} /></button>
                  <button type="button" title={used ? `Delete — ${used} set${used === 1 ? '' : 's'} will have no hinge for this door type` : 'Delete'} onClick={() => void deleteHinge(h.id)} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
                </div>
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
/** Boy aralığının kartı: o boydaki temsili kapak, menteşeleri yerlerinde. Menteşeye tık = frenli ↔ frensiz. Altında adet. */
function RangeDoor({ range, label, repLen, maxLen, top, bottom, onSoft, onCount, onLimit, onRemove }: {
  range: HingeRange; label: string; /** çizilen temsili boy */ repLen: number; maxLen: number; top: number; bottom: number;
  onSoft: (i: number) => void; onCount: (n: number) => void; /** sınırı değiştir (sınırsız aralıkta yok) */ onLimit?: (v: number) => void; onRemove?: () => void;
}) {
  const VH = 168, w = 42, h = 40 + (VH - 52) * Math.min(1, repLen / maxLen), x0 = 21, y1 = VH - 6, y0 = y1 - h, spots = hingeSpots(repLen, range.count, bottom, top);
  return (
    <div className="shrink-0 w-[88px] flex flex-col items-center gap-1 rounded-[9px] bg-white ring-1 ring-[#e3ddd4] px-1 pt-1 pb-1.5" data-hinge-range={range.upTo || 'rest'}>
      <div className="w-full h-[16px] flex items-center justify-between pl-0.5">
        <span className="text-[10px] font-medium text-stone-500" title={label}>{onLimit ? 'door up to' : 'taller doors'}</span>
        {onRemove && <button type="button" title="Remove this height — its doors fall into the next one" onClick={e => { stop(e); onRemove(); }} className="w-[16px] h-[16px] rounded flex items-center justify-center text-stone-400 hover:text-red-600 hover:bg-red-50"><X size={11} strokeWidth={2.4} /></button>}
      </div>
      {onLimit ? <div className="w-full h-[24px] flex items-center justify-end rounded-[6px] ring-1 ring-[#e3ddd4] focus-within:ring-[#ea580c] pr-0.5"><QbNum value={range.upTo} min={100} max={9999} w={46} onCommit={onLimit} />{unitTxt('mm')}</div>
        : <div className="w-full h-[24px] flex items-center justify-center rounded-[6px] bg-[#f6f3ee] text-[10.5px] text-stone-500">no limit</div>}
      <svg viewBox={`0 0 ${w + 34} ${VH}`} width={w + 34} height={VH} style={{ fontFamily: UI_FONT }}>
        <line x1={4} y1={y1} x2={w + 30} y2={y1} stroke="#d9d2c7" strokeWidth={1} />
        <rect x={x0} y={y0} width={w} height={h} rx={1.5} fill={HC.door} stroke={HC.line} strokeWidth={1.1} />
        <path d={`M${x0 + w - 5} ${y0 + h / 2 - 9}v18`} stroke={HC.line} strokeWidth={2} strokeLinecap="round" />
        {spots.map((at, i) => {
          const y = y1 - (at / repLen) * h, on = !!range.soft[i];
          return (
            <g key={i} data-range-hinge={i} data-soft={on ? '1' : '0'} onClick={e => { stop(e); onSoft(i); }} style={{ cursor: 'pointer' }}>
              <title>{`Hinge ${i + 1}: ${on ? 'soft-close' : 'plain'} — click to switch`}</title>
              <rect x={x0 - 12} y={y - 9} width={24} height={18} fill="transparent" />
              <rect x={x0 - 1.5} y={y - 5} width={9} height={10} rx={1.5} fill={HC.metal} stroke="#4b5158" strokeWidth={0.7} />
              <circle cx={x0 - 6} cy={y} r={5.4} fill={on ? HC.soft : '#fff'} stroke={on ? '#c2410c' : '#8a8378'} strokeWidth={1.4} />
            </g>
          );
        })}
      </svg>
      <Stepper value={range.count} min={1} max={HINGE_MAX} onChange={onCount} title={`Hinges on a door of this height (${label})`} />
    </div>
  );
}
function HingeSetEditor({ draft, setDraft, onSave, onCancel }: { draft: HingeSet; setDraft: (s: HingeSet) => void; onSave: () => void; onCancel: () => void }) {
  const { hinges } = useStoreFields('hinges');
  const set = (p: Partial<HingeSet>) => setDraft({ ...draft, ...p }), R = draft.ranges;
  const setRange = (id: string, p: Partial<HingeRange>) => set({ ranges: normalizeRanges(R.map(r => (r.id === id ? { ...r, ...p } : r))) });
  const maxLen = Math.max(2400, ...R.map(r => r.upTo)) + 300;
  // Yeni boy: KÜÇÜKTEN BÜYÜĞE — son sınırın üstüne eklenir (son sınır + 400), adedi "taller" aralığınınki; "taller" bir menteşe artar.
  const addRange = () => {
    const lim = R.filter(r => r.upTo > 0), rest = R[R.length - 1], from = lim.length ? lim[lim.length - 1].upTo : 500;
    set({ ranges: normalizeRanges([...lim, newHingeRange(from + 400, rest.count), { ...rest, count: Math.min(HINGE_MAX, rest.count + 1), soft: softDefault(Math.min(HINGE_MAX, rest.count + 1)) }]) });
  };
  const allSoft = (on: boolean) => set({ ranges: R.map(r => ({ ...r, soft: r.soft.map(() => on) })) });
  const softState = R.every(r => r.soft.every(Boolean)) ? 'all' : R.every(r => !r.soft.some(Boolean)) ? 'none' : 'mixed';
  return (
    <div className="px-1.5 pt-1.5 pb-2 flex flex-col gap-1.5" style={{ fontFamily: UI_FONT }} data-hinge-set-editor>
      <QbSection title="Hinge set" sub="one set of rules for hanging doors" trailing={<div className="flex items-center gap-1">
        <button type="button" className={HEAD_BTN} onClick={e => { stop(e); onCancel(); }}>Cancel</button>
        <button type="button" className={SAVE_BTN} data-hinge-set-save onClick={e => { stop(e); onSave(); }}><Check size={13} strokeWidth={2.6} />Save</button>
      </div>}>
        <div className="flex items-center gap-1.5">
          <input value={draft.name} onChange={e => set({ name: e.target.value })} onClick={stop} placeholder="Name" spellCheck={false} className={NAME_INPUT} data-hinge-set-name />
          <button type="button" aria-pressed={!!draft.isDefault} data-hinge-set-default onClick={e => { stop(e); set({ isDefault: !draft.isDefault }); }}
            title="The default set: every new door gets its hinges from it by itself. Only one set is the default."
            className={`shrink-0 h-[30px] px-2.5 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-semibold ${draft.isDefault ? 'bg-[#fff4ec] text-[#9a3412] ring-1 ring-orange-300' : 'bg-white text-stone-600 ring-1 ring-[#ddd6cc] hover:ring-[#c4bcb0]'}`}>
            <Star size={13} strokeWidth={2} fill={draft.isDefault ? '#ea580c' : 'none'} className={draft.isDefault ? 'text-[#ea580c]' : ''} />{draft.isDefault ? 'Comes with new doors' : 'Make default'}
          </button>
        </div>
      </QbSection>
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
      <QbSection title="2 · How many" sub="by door height — click a hinge: soft-close or plain" trailing={<SoftLegend />}>
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-2 gap-1">
            <Cell label="Hinge from the top" title="Centre of the top hinge, measured from the top end of the door. The hinges in between are spread evenly."><Mm value={draft.top} min={20} onCommit={v => set({ top: v })} /></Cell>
            <Cell label="Hinge from the bottom" title="Centre of the bottom hinge, measured from the bottom end of the door"><Mm value={draft.bottom} min={20} onCommit={v => set({ bottom: v })} /></Cell>
          </div>
          <div className="flex items-stretch gap-1.5 overflow-x-auto custom-scrollbar pb-1" data-hinge-ranges>
            {R.map((r, i) => {
              const from = i > 0 ? R[i - 1].upTo : 0, rep = r.upTo > 0 ? r.upTo : from + 400;
              return <RangeDoor key={r.id} range={r} label={hingeRangeLabel(R, i)} repLen={rep} maxLen={maxLen} top={draft.top} bottom={draft.bottom}
                onSoft={k => setRange(r.id, { soft: r.soft.map((v, j) => (j === k ? !v : v)) })}
                onCount={n => setRange(r.id, { count: n, soft: resizeSoft(r.soft, n) })}
                onLimit={r.upTo > 0 ? v => setRange(r.id, { upTo: Math.round(v) }) : undefined}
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
          <div className="yago-hint px-0.5">A flap (lift-up / drop-down door) uses the same rule along its hinged edge: its width counts as the height.</div>
        </div>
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
      <QbSection title="Hinge sets" sub="which hinge on which door, how many, which are soft-close"
        trailing={<CardAction compact icon={Plus} label="New" title="New hinge set" onClick={() => setDraft(normalizeHingeSet({ ...newHingeSet(), isDefault: !hingeSets.length }))} />}>
        {!hingeSets.length ? <div className="yago-hint px-1 py-0.5">No set yet — doors get no hinges until there is one.</div> : (
          <div className="flex flex-col gap-1">
            {hingeSets.map(s => {
              const isDef = def?.id === s.id, used = hingeSetUseCount(s.id, doorGroups), edit = () => setDraft(clone(s));
              return (
                <div key={s.id} data-hinge-set-row={s.id} className="yago-cell w-full min-w-0 h-[50px] pl-1 pr-1 flex items-center gap-1.5">
                  <button type="button" data-hinge-set-star={isDef ? '1' : '0'} onClick={() => { if (!isDef) void setDefaultHingeSet(s.id); }}
                    title={isDef ? 'The default set — every new door gets its hinges from it' : 'Make this the default set (comes with every new door)'}
                    className={`shrink-0 w-[28px] h-[28px] rounded-[7px] flex items-center justify-center ${isDef ? 'text-[#ea580c]' : 'text-stone-300 hover:text-stone-600 hover:bg-[#ece7e0]'}`}>
                    <Star size={15} strokeWidth={2} fill={isDef ? '#ea580c' : 'none'} />
                  </button>
                  <button type="button" onClick={edit} title="Edit this set" className="min-w-0 flex-1 flex flex-col items-start text-left">
                    <span className="max-w-full truncate text-[12px] font-semibold text-stone-800">{s.name}{isDef && <span className="ml-1.5 text-[10px] font-semibold text-[#c2410c]">default</span>}</span>
                    <span className={`max-w-full truncate ${MUTED}`}>{hingeSetSummary(s, hinges)}{used ? ` · chosen on ${used} door card${used === 1 ? '' : 's'}` : ''}</span>
                  </button>
                  <button type="button" title="Edit" onClick={edit} className={ICON_BTN}><Pencil size={12} strokeWidth={1.9} /></button>
                  <button type="button" title="Duplicate — a copy to change into a variant" onClick={() => void duplicateHingeSet(s.id)} className={ICON_BTN}><Copy size={12} strokeWidth={1.9} /></button>
                  <button type="button" title={used ? `Delete — the ${used} door card${used === 1 ? '' : 's'} that chose it go back to the default set` : 'Delete'} onClick={() => void deleteHingeSet(s.id)} className={DEL_BTN}><Trash2 size={12} strokeWidth={1.9} /></button>
                </div>
              );
            })}
          </div>
        )}
      </QbSection>
      <div className="yago-hint px-1.5">The starred set comes with every new door by itself. Another set — or other hinges for one door — is chosen on the door card under Assembly (Hinges).</div>
    </div>
  );
}

// ═════════════════════════════════════════ 3. KAPAK KARTI: şerit + kartın sağından açılan menteşe paneli ═════════════════════════════════════════
const PANEL_MS = 320, PANEL_W = 476;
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
/** Seçili kapak, ÖNDEN bakış: menteşeler kenarında, numaralı; yanında zincir ölçü (uçtan uca). Menteşeye tık = frenli ↔ frensiz. */
function DoorHingeDrawing({ d, g, onSoft }: { d: HingeDoor; g: DoorGroup; onSoft: (i: number) => void }) {
  const scr = hingeScreen(g, d), vert = scr.side === 'L' || scr.side === 'R';
  const VW = 168, VH = 300, pad = 34, W = vert ? d.width : d.length, H = vert ? d.length : d.width, k = Math.min((VW - 2 * pad) / Math.max(1, W), (VH - 2 * pad) / Math.max(1, H));
  const w = W * k, h = H * k, x0 = (VW - w) / 2, y0 = (VH - h) / 2;
  // kenar boyunca `at` (alt / sol uçtan) → ekran: düşey kenarda aşağıdan yukarı, yatay kenarda soldan sağa (aynalı yüzde ters)
  const along = (at: number) => (vert ? y0 + h - at * k : scr.flip ? x0 + w - at * k : x0 + at * k);
  const edge = scr.side === 'L' ? x0 : scr.side === 'R' ? x0 + w : scr.side === 'T' ? y0 : y0 + h, out = scr.side === 'L' || scr.side === 'T' ? -1 : 1;
  const sorted = [...d.items].sort((a, b) => a.at - b.at), chain = [0, ...sorted.map(i => i.at), d.length];
  return (
    <svg viewBox={`0 0 ${VW} ${VH}`} className="w-full" style={{ fontFamily: UI_FONT }} data-hinge-door={d.key}>
      <rect x={x0} y={y0} width={w} height={h} rx={2} fill={HC.door} stroke={HC.line} strokeWidth={1.2} />
      {/* kulp: menteşenin karşı kenarında */}
      {vert ? <path d={`M${scr.side === 'L' ? x0 + w - 8 : x0 + 8} ${y0 + h / 2 - 14}v28`} stroke={HC.line} strokeWidth={2.4} strokeLinecap="round" />
        : <path d={`M${x0 + w / 2 - 14} ${scr.side === 'T' ? y0 + h - 8 : y0 + 8}h28`} stroke={HC.line} strokeWidth={2.4} strokeLinecap="round" />}
      <text x={VW / 2} y={y0 + h + 16 + (scr.side === 'B' ? 12 : 0)} textAnchor="middle" fontSize={10} fill={HC.mute} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt1(d.width)} × {fmt1(d.length)}</text>
      {/* zincir ölçü: menteşe kenarının DIŞINDA */}
      {chain.slice(1).map((v, i) => {
        const a = along(chain[i]), b = along(v), m = (a + b) / 2, o = edge + out * 20, gap = v - chain[i];
        if (Math.abs(b - a) < 9) return null;
        return vert ? (
          <g key={i}><line x1={o} y1={a} x2={o} y2={b} stroke={HC.mute} strokeWidth={0.8} /><line x1={o - 3} y1={a} x2={o + 3} y2={a} stroke={HC.mute} strokeWidth={0.8} /><line x1={o - 3} y1={b} x2={o + 3} y2={b} stroke={HC.mute} strokeWidth={0.8} />
            <text x={o + out * 4} y={m + 3.4} textAnchor={out < 0 ? 'end' : 'start'} fontSize={9.5} fill={HC.ink} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt1(gap)}</text></g>
        ) : (
          <g key={i}><line x1={a} y1={o} x2={b} y2={o} stroke={HC.mute} strokeWidth={0.8} /><line x1={a} y1={o - 3} x2={a} y2={o + 3} stroke={HC.mute} strokeWidth={0.8} /><line x1={b} y1={o - 3} x2={b} y2={o + 3} stroke={HC.mute} strokeWidth={0.8} />
            <text x={m} y={o + out * 11 + 3} textAnchor="middle" fontSize={9.5} fill={HC.ink} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt1(gap)}</text></g>
        );
      })}
      {d.items.map(it => {
        const p = along(it.at), cx = vert ? edge : p, cy = vert ? p : edge, bad = !it.ok, ix = vert ? edge - out * 7 : p, iy = vert ? p : edge - out * 7;
        return (
          <g key={it.i} data-door-hinge={it.i} data-soft={it.soft ? '1' : '0'} onClick={e => { stop(e); onSoft(it.i); }} style={{ cursor: 'pointer' }}>
            <title>{`Hinge ${it.i + 1}: ${it.soft ? 'soft-close' : 'plain'}${it.note ? ` — ${it.note}` : ''} — click to switch`}</title>
            <rect x={ix - 6} y={iy - 6} width={12} height={12} rx={2} fill={bad ? '#fecaca' : HC.metal} stroke={bad ? '#dc2626' : '#4b5158'} strokeWidth={0.8} />
            <circle cx={cx} cy={cy} r={7} fill={it.soft ? HC.soft : '#fff'} stroke={bad ? '#dc2626' : it.soft ? '#c2410c' : '#8a8378'} strokeWidth={1.5} />
            <text x={cx} y={cy + 3.2} textAnchor="middle" fontSize={8.5} fontWeight={700} fill={it.soft ? '#fff' : HC.ink}>{it.i + 1}</text>
          </g>
        );
      })}
    </svg>
  );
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
  const L = box ?? { left: 0, top: 0, height: 600, headH: 40, vw: 1200 }, W = Math.max(220, Math.min(PANEL_W, L.vw - L.left - 4));
  const visible = !!box && L.left > 40 && L.vw - L.left > 200, out = !(open && inn && visible);
  const pick = (key: string) => st.setHingeFit({ ...fit, pick: key });
  const totals = hingeTotals(doors), setVal = g ? (g.hingeSetId === null ? 'none' : g.hingeSetId && hingeSets.some(s => s.id === g.hingeSetId) ? g.hingeSetId : '') : '';
  const scr = cur && g ? hingeScreen(g, cur) : null, vert = !scr || scr.side === 'L' || scr.side === 'R';
  // "from top / bottom" (düşey kenar) · "from left / right" (yatay kenar; aynalı yüzde uçlar yer değiştirir)
  const endName = (e: 0 | 1) => (vert ? (e ? 'top' : 'bottom') : (e === 1) !== !!scr?.flip ? 'right' : 'left');
  const host = cur?.mount ? virtualFaces.find(f => f.id === cur.mount!.vfId) : undefined;
  const hostTxt = cur?.mount ? `${panelNameOf(host, st) || (cur.mount.door ? 'another door' : 'panel')}${cur.mount.mode === 'side' ? (cur.mount.ov < 0.5 ? ' · door inside' : ` · covers ${fmt1(cur.mount.ov)} of ${fmt1(cur.mount.t)} mm`) : cur.mount.mode === 'back' ? ' · on its back' : ' · door to door'}` : null;
  const setHinge = cur?.set?.byKind[cur.kind] ? hinges.find(h => h.id === cur.set!.byKind[cur.kind]) : undefined;
  const rows = cur ? [...cur.items].sort((a, b) => b.at - a.at) : [];
  return (
    <div className="fixed z-[41] overflow-hidden pointer-events-none" style={{ left: L.left, top: L.top, width: W, height: L.height }} data-hinge-panel={open ? 'open' : 'closing'}>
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
              <div className="grid gap-2" style={{ gridTemplateColumns: W >= 400 ? '168px minmax(0, 1fr)' : 'minmax(0, 1fr)' }}>
                <div className="rounded-[8px] bg-[#fbfaf7] ring-1 ring-[#efebe4] p-1 flex flex-col items-center gap-1">
                  {cur.off ? <div className="h-[120px] flex items-center text-[11.5px] text-stone-400">no hinges</div> : <DoorHingeDrawing d={cur} g={g} onSoft={i => setDoorHingeSoft(cur, i, !cur.items[i].soft)} />}
                  <SoftLegend />
                </div>
                <div className="min-w-0 flex flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-stone-900">{doorTag(fit, cur)} · {DOOR_TYPE_LABEL[cur.type]}</span>
                    <span className="shrink-0 text-[10.5px] text-stone-500">hinges</span>
                    <QbSwitch on={!cur.off} onToggle={() => setDoorHingeOff(cur, !cur.off)} title={cur.off ? 'Put hinges on this door' : 'No hinges on this door'} disabled={g.hingeSetId === null} />
                  </div>
                  {!cur.off && <>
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
                    <div className="flex items-center gap-1.5">
                      <span className={`${PANEL_LABEL} flex-1`}>How many</span>
                      <Stepper value={cur.items.length} min={1} max={HINGE_MAX} onChange={n => setDoorHingeCount(cur, n)} title={`Hinges on this door (${fmt1(cur.length)} mm ${vert ? 'high' : 'wide'})`} />
                    </div>
                    <div className="flex flex-col gap-1" data-hinge-rows>
                      {rows.map(it => {
                        const e: 0 | 1 = it.spot?.e ?? (it.at > cur.length / 2 ? 1 : 0), val = e ? cur.length - it.at : it.at;
                        return (
                          <div key={it.i} data-door-hinge-row={it.i} className={`yago-cell h-[30px] pl-1 pr-1 flex items-center gap-1 ${it.ok ? '' : '!shadow-[0_0_0_1px_#fca5a5]'}`} title={it.note ?? undefined}>
                            <span className={`shrink-0 w-[18px] h-[18px] rounded-full flex items-center justify-center text-[9.5px] font-bold ${it.soft ? 'bg-[#ea580c] text-white' : 'bg-white text-stone-700 ring-1 ring-[#8a8378]'}`}>{it.i + 1}</span>
                            <select value={e} onClick={stop} onChange={ev => { const ne = Number(ev.target.value) as 0 | 1; setDoorHingeSpot(cur, it.i, { e: ne, d: ne ? cur.length - it.at : it.at }); }}
                              title="Measure this hinge from which end of the door" className="min-w-0 flex-1 h-[22px] bg-transparent outline-none text-[11px] text-stone-600 cursor-pointer">
                              <option value={1}>from {endName(1)}</option><option value={0}>from {endName(0)}</option>
                            </select>
                            <span className={`flex items-center ${it.spot ? '' : 'opacity-70'}`} title={it.spot ? 'Set by hand' : 'Placed by the set — type a value to fix it'}><QbNum value={val} min={20} max={cur.length - 20} w={48} onCommit={v => setDoorHingeSpot(cur, it.i, { e, d: v })} /></span>
                            <span className="yago-unit shrink-0">mm</span>
                            {it.spot ? <button type="button" title="Back to the place the set gives" onClick={ev => { stop(ev); setDoorHingeSpot(cur, it.i, null); }} className="shrink-0 w-[18px] h-[18px] rounded flex items-center justify-center text-[#c2410c] hover:bg-[#fff1e6]"><RotateCcw size={11} strokeWidth={2.2} /></button> : <span className="shrink-0 w-[4px]" />}
                            <QbSwitch on={it.soft} onToggle={() => setDoorHingeSoft(cur, it.i, !it.soft)} title={it.soft ? 'Soft-close — click for a plain hinge' : 'Plain — click for a soft-close hinge'} />
                          </div>
                        );
                      })}
                      <div className="flex items-center gap-1 text-[10.5px] text-stone-500">
                        <span className="flex-1">the switch = soft-close</span>
                        <button type="button" data-door-soft-all onClick={e => { stop(e); setDoorHingeSoft(cur, 'all', true); }} className="h-[20px] px-1.5 rounded hover:bg-[#ece7e0] font-medium text-stone-600">all</button>
                        <button type="button" data-door-soft-none onClick={e => { stop(e); setDoorHingeSoft(cur, 'all', false); }} className="h-[20px] px-1.5 rounded hover:bg-[#ece7e0] font-medium text-stone-600">none</button>
                      </div>
                    </div>
                  </>}
                  {cur.custom && (
                    <button type="button" data-hinge-reset onClick={e => { stop(e); resetDoorHinge(cur); }} title="Drop what was changed by hand on this door — type, hinge, count, places and soft-close come from the set again"
                      className="self-start h-[26px] px-2 rounded-[7px] flex items-center gap-1.5 text-[11.5px] font-semibold text-[#9a3412] bg-[#fff4ec] ring-1 ring-orange-200 hover:ring-orange-300"><RotateCcw size={12} strokeWidth={2.2} />Back to the set</button>
                  )}
                </div>
              </div>
              {!cur.off && (cur.error || cur.notes.length > 0 || cur.infos.length > 0) && (
                <div className="flex flex-col gap-0.5" data-hinge-notes>
                  {cur.error && <div className="text-[11px] leading-[15px] text-red-700" data-hinge-error>{cur.error}</div>}
                  {!cur.error && cur.notes.map(n => <div key={n} className="text-[11px] leading-[15px] text-[#92400e]" data-hinge-note>{n}</div>)}
                  {!cur.error && cur.infos.map(n => <div key={n} className="text-[11px] leading-[15px] text-stone-500" data-hinge-info>{n}</div>)}
                </div>
              )}
            </div>
          )}
          <div className="yago-hint px-0.5">What you change shows at once; the holes in the door and the cabinet are cut right after. New doors start with the default set.</div>
        </div>
      </div>
    </div>
  );
}
/** KAPAK KARTININ MENTEŞE ADIMI: şemanın üstünde tek satırlık şerit (set · adet · frenli · uyarı) + "Hinges" düğmesi; düğme kartın SAĞINDAN
 *  menteşe panelini açar. Menteşeler kapakla birlikte varsayılan setten kendiliğinden gelir — panel yalnız değiştirmek / ayrıntı vermek içindir. */
export function HingeDoorStep({ group, label, children }: { group: DoorGroup; label?: string; children: React.ReactNode }) {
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
            className={`shrink-0 h-[26px] pl-2.5 pr-1.5 rounded-[7px] flex items-center gap-0.5 text-[11.5px] font-semibold transition-colors ${fit ? 'bg-[#ea580c] text-white' : 'bg-[#292524] text-white hover:bg-[#44403c]'}`}>
            {fit ? 'Close' : 'Details'}<ChevronRight size={13} strokeWidth={2.4} className={fit ? 'rotate-180' : ''} />
          </button>
        </div>
      )}
      {children}
      {shown && createPortal(<HingePanel fit={shown} open={!!fit} />, document.body)}
    </>
  );
}
