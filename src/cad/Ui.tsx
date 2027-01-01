import iconFiles from 'virtual:yago-icons';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { ChevronRight, ChevronLeft, ChevronDown, Trash2, X, Check, Package, Plus, Search } from 'lucide-react';
import { createPortal } from 'react-dom';
import { create as createStore } from 'zustand';
import { backspaceBusy, rightClickAgain, sendKey, touchText, useTouch, useTouchText } from '../Input';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  useStoreFields, shapeById, ViewMode, type Shape, Tool, useAppStore, type SceneToolStatus, type NavEntry, useSidebarNav, useFaceRolePicking, navLevelsOf,
  sidebarNavBack, escapeOwners, CHROME_H, useChrome, SIDE_TAB_W, PANEL_SLIDE, playPanelEntrance, frameStats, slowDevice, liveFrames, frameKicks, canvasSnapshot, leaveFocus, moduleIds, entryGate, PLACEMENTS, placementOf, setBodyPlacement,
} from './store';
import {
  createReplicadBox, convertReplicadToThreeGeometry, type ModParam, type ParamRule, type ParamType,
  addBodyParam, applyBodyParams, bodyParamList, isDimKey, removeBodyParam, setBodyParam, FACE_KINDS, FACE_KIND_LABEL, FACE_ROLES, FACE_ROLE_LABEL, FACE_ROLE_COLOR, type FaceKind, type FaceRole, faceRoleText, listen,
} from './Geometry';
import { PLINTH_FACINGS, PLINTH_FACING_LABEL, type BodyFace, bodyRoleFaces, bodyFrontAxis, setBodyFaceRole, setBodyFrontAxis } from './PlinthService';
import {
  useDraft, submitText, cancelCommand, commandActive, tabKey, setAids, setTyped, setPlanePick, selectEntity, eraseSelection, undo, redo, isCommandName,
  SNAP_KINDS, SNAP_LABEL,
} from './Draft';
import { DraftStatus, SnapGlyph, exitFace, sessionDirty, setSketchAround } from './DraftView';
import {
  useDim, dimActive, dimRoute, dimEscape, dimDelete, dimUndo, dimTextEntry, dimWantsEnter, isDimCommand, startDim, cancelDim, useDimCommandStatus, useDimIdleStatus,
} from './Dim';
import { saveProject, useDoc } from './ProjectFile';
import { formShopOpen } from './DoorForms';
import { type LinkKind, type LinkMode, type StockCard, type StockLinkRow, type StockPart, errText, loadStock, putStockLink, saveStockCard, stockCodeFromName, stockLinksOf, stockParts, useSession, useStock } from '../Cloud';

/* Uygulama kabuğu: tasarım jetonları, ErrorBoundary, ikonlar, durum çubuğu (komut yankısı + FPS + nesne yakalama), üst araç çubuğu ve sol kenar çubuğu. */

export const UI_FONT = "'Inter','SF Pro Text',system-ui,sans-serif";
export const MONO_FONT = "'SF Mono','Fira Code','Cascadia Code',monospace";
export const hairline = (opacity = 0.14, dir: 'bottom' | 'right' = 'bottom') =>
  `linear-gradient(to ${dir},transparent,rgba(60,50,40,${opacity}) 30%,rgba(60,50,40,${opacity}) 70%,transparent)`;
export const TOKENS = {
  bg: 'linear-gradient(180deg,#faf9f6 0%,#f4f2ee 100%)',
  border: '#e4dfd7',
  topShine: 'inset 0 1px 0 rgba(255,255,255,0.7)',
  labelClr: '#9c9590',
  valueClr: '#292524',
  accentClr: '#d9540a',
  infoClr: '#0369a1',
  modClr: '#7c3aed',
} as const;

/* Kenar çubuğu yazı standardı: tüm kartlar yalnız bu dört rolü kullanır (CSS: SIDEBAR_CSS'teki yago-section / label / hint / value). */
export const INK = {
  text: '#1c1917', soft: '#44403c', muted: '#78716c', faint: '#a39b91', line: '#e3ddd4', lineSoft: '#ece7e0',
  card: '#ffffff', well: '#f6f3ee', accent: '#ea580c', accentInk: '#c2410c', accentSoft: '#fff4ec', accentLine: 'rgba(234,88,12,0.45)',
} as const;
export const TYPE = {
  /** Bölüm başlığı (BODY PANELS · STEPS · DIMENSIONS). */
  section: { fontSize: 10, fontWeight: 600, letterSpacing: '0.09em', textTransform: 'uppercase', color: INK.muted, fontFamily: UI_FONT } as React.CSSProperties,
  /** Hücre etiketi (Thickness · Columns · Setback). */
  label: { fontSize: 10.5, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: INK.muted, fontFamily: UI_FONT } as React.CSSProperties,
  /** Açıklama / ipucu satırı. */
  hint: { fontSize: 11, fontWeight: 400, lineHeight: 1.45, color: INK.faint, fontFamily: UI_FONT } as React.CSSProperties,
  /** Değer (sayı). */
  value: { fontSize: 12.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: INK.text, fontFamily: UI_FONT } as React.CSSProperties,
} as const;

/** Fare üzerinde mi: [durum, onMouseEnter/onMouseLeave işleyicileri]. */
const useHover = () => {
  const [hov, setHov] = useState(false);
  return [hov, { onMouseEnter: () => setHov(true), onMouseLeave: () => setHov(false) }] as const;
};
/** Pencere / işaretçi API'si erişilemez ya da desteklenmiyorsa sessizce geçilir. */
const attempt = (f: () => unknown) => { try { f(); } catch { /* erişilemez / desteklenmiyor */ } };
/** Doğrudan stil yazımı (DOM hover/odak efektleri; React yeniden çizimi gerekmez). */
const paint = (el: HTMLElement, css: Partial<CSSStyleDeclaration>) => { Object.assign(el.style, css); };
/** Dikey kıl çizgisi ayırıcı. */
const vline = (h: number, o = 0.14, margin?: string): React.CSSProperties =>
  ({ width: '1px', height: `${h}px`, flexShrink: 0, margin, background: hairline(o) });

type LabelValueProps = { label: string; value: React.ReactNode; valueColor?: string; mono?: boolean; small?: boolean };
export const LabelValue: React.FC<LabelValueProps> = ({ label, value, valueColor = TOKENS.valueClr, mono = false, small = false }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
    <span style={{
      color: TOKENS.labelClr, fontSize: small ? '10.5px' : '11px', fontWeight: 420, letterSpacing: small ? '0.05em' : '0.04em',
      textTransform: 'uppercase', whiteSpace: 'nowrap',
    }}>{label}</span>
    <span style={{
      color: valueColor, fontSize: '11.5px', fontWeight: 540, letterSpacing: mono ? '0.02em' : '-0.005em',
      fontFamily: mono ? MONO_FONT : UI_FONT, whiteSpace: 'nowrap',
    }}>{value}</span>
  </div>
);
export const VSep: React.FC<{ opacity?: number }> = ({ opacity = 0.14 }) => <div style={vline(14, opacity)} />;

interface ErrorBoundaryState { hasError: boolean; error: Error | null }
export class ErrorBoundary extends React.Component<{ children: React.ReactNode; fallback?: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };
  static getDerivedStateFromError(error: Error): ErrorBoundaryState { return { hasError: true, error }; }
  componentDidCatch(error: Error, info: React.ErrorInfo) { console.error('ErrorBoundary caught:', error, info.componentStack); }
  render() {
    if (!this.state.hasError) return this.props.children;
    if (this.props.fallback) return this.props.fallback;
    return (
      <div className="flex items-center justify-center h-full bg-stone-100">
        <div className="bg-white rounded-lg shadow-lg p-6 max-w-md text-center">
          <div className="text-red-500 text-lg font-semibold mb-2">Render Error</div>
          <div className="text-sm text-stone-600 mb-4">{this.state.error?.message || 'An unexpected error occurred.'}</div>
          <button onClick={() => this.setState({ hasError: false, error: null })}
            className="px-4 py-2 bg-orange-600 text-white rounded-md hover:bg-orange-700 text-sm font-medium">Retry</button>
        </div>
      </div>
    );
  }
}

/* Dikey araç rayı: ikon + kısa etiket; yalnız etkin sekmenin grubu çizilir, şekil seçili değilken Parameters / Assembly pasif. */
export const RAIL_W = 60;
type SidebarTab = 'parameters' | 'assembly' | 'accessories';
type RailSpec = {
  key: string; label: string; icon: IconName; title: string; active?: boolean; badge?: string | number; onClick: () => void;
  /** Bu düğmeyle başlayan grubun başlığı (CARCASS, INTERIOR …) — rayda düğmenin üstüne yazılır. */ group?: string;
  /** Sekme açıkken de pasif (ör. hızlı gövde zaten yerleşmiş). */ disabled?: boolean;
};
/* Panelin YEREL durumuna bağlı ray eylemleri buraya kaydolur (ParametersPanel → özel parametre ekleme). */
export const railActions: { addCustomParameter: (() => void) | null } = { addCustomParameter: null };

const RAIL_BTN: React.CSSProperties = {
  // Yükseklik etikete göre: tek satır 52 px, iki satırlık etiket ("Connector\nlayout") kendiliğinden uzar. İkon düğme genişliğini doldurur (28 px).
  position: 'relative', width: '54px', minHeight: '52px', borderRadius: '8px', border: 'none', outline: 'none', padding: '5px 0 6px', flexShrink: 0,
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '3px',
  transition: 'background 0.12s,box-shadow 0.12s,opacity 0.15s', fontFamily: UI_FONT,
};
const RAIL_BADGE: React.CSSProperties = {
  position: 'absolute', top: '-6px', right: '-11px', minWidth: '13px', height: '13px', padding: '0 3px', borderRadius: '99px', fontSize: '8px',
  fontWeight: 700, lineHeight: '13px', textAlign: 'center', fontVariantNumeric: 'tabular-nums', color: '#fff',
};
// Etkin işaret çubuğu — rayın sol kenarına oturur (ray kendi içinde kaydığı için kenarın İÇİNDE kalır; dışarı taşan kısım kırpılırdı).
const RAIL_MARK: React.CSSProperties = {
  position: 'absolute', left: '-2px', top: '9px', bottom: '9px', width: '2px', borderRadius: '0 2px 2px 0', background: '#ea580c',
  transition: 'opacity 0.15s', pointerEvents: 'none',
};
const RAIL_STYLE: React.CSSProperties = {
  position: 'relative', zIndex: 2, width: `${RAIL_W}px`, flexShrink: 0, alignSelf: 'stretch', display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden',
  background: '#f3f0ea', borderRight: '1px solid rgba(60,50,40,0.10)', boxShadow: 'inset -1px 0 0 rgba(255,255,255,0.7)', fontFamily: UI_FONT,
};
/* RAY KAYDIRICI — düğmeler ekrana sığmayınca ray kendi içinde kayar (kaydırma çubuğu yok):
   · üstte / altta OK belirir: tık = bir "sayfa" yumuşak kayar, basılı tutunca akar; tekerlek ve dokunma da çalışır
   · kayan uçta düğmeler solarak kaybolur (maske); sağ kenardaki ince turuncu çizgi nerede olunduğunu gösterir
   · etkin düğme (sekme / kategori değişince) görünür alana getirilir. Her şey sığıyorsa hiçbiri görünmez. */
const RAIL_FADE = 38, RAIL_ARROW_H = 30;
const RAIL_SCROLL: React.CSSProperties = {
  flex: 1, minHeight: 0, width: '100%', overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain',
};
const RAIL_INNER: React.CSSProperties = { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', padding: '8px 0' };
const RailArrow: React.FC<{ dir: -1 | 1; show: boolean; onPage: () => void; onFlow: (on: boolean) => void; onWheel: (dy: number) => void }> = ({ dir, show, onPage, onFlow, onWheel }) => {
  const [hov, hoverProps] = useHover();
  const timer = useRef(0), flowing = useRef(false);
  const end = (page: boolean) => {
    window.clearTimeout(timer.current);
    if (flowing.current) { flowing.current = false; onFlow(false); } else if (page) onPage();
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div onWheel={e => onWheel(e.deltaY)} style={{
      position: 'absolute', left: 0, right: 0, [dir < 0 ? 'top' : 'bottom']: 0, height: `${RAIL_ARROW_H}px`, display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 3, pointerEvents: show ? 'auto' : 'none', opacity: show ? 1 : 0, transform: show ? 'none' : `translateY(${dir * 8}px)`,
      transition: 'opacity 0.2s, transform 0.24s cubic-bezier(.2,.8,.2,1)',
    }}>
      <button type="button" tabIndex={show ? 0 : -1} aria-label={dir < 0 ? 'Scroll the tools up' : 'Scroll the tools down'} title={dir < 0 ? 'More tools above — click, or hold to keep scrolling' : 'More tools below — click, or hold to keep scrolling'}
        data-rail-arrow={dir < 0 ? 'up' : 'down'} {...hoverProps}
        onPointerDown={e => { e.preventDefault(); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { flowing.current = true; onFlow(true); }, 280); }}
        onPointerUp={() => end(true)} onPointerLeave={() => end(false)} onPointerCancel={() => end(false)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPage(); } }}
        style={{
          width: '34px', height: '20px', padding: 0, borderRadius: '99px', border: 'none', outline: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: hov ? '#ffffff' : 'rgba(255,255,255,0.92)', color: hov ? '#ea580c' : '#57534e',
          boxShadow: hov ? '0 0 0 1px rgba(234,88,12,0.45), 0 4px 10px -3px rgba(234,88,12,0.35)' : '0 0 0 1px rgba(60,50,40,0.14), 0 3px 8px -3px rgba(40,30,20,0.28)',
          transition: 'background 0.14s, color 0.14s, box-shadow 0.16s',
        }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"
          className={show ? 'yago-rail-nudge' : undefined} style={{ ['--nudge' as string]: `${dir * 2}px` }}>
          <path d={dir < 0 ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
        </svg>
      </button>
    </div>
  );
};
const RailScroller: React.FC<{ children: React.ReactNode; /** değişince etkin düğme görünür alana getirilir */ watch: string }> = ({ children, watch }) => {
  const ref = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), flow = useRef(0);
  const [s, setS] = useState({ up: false, down: false, top: 0, size: 1 });
  const measure = useCallback(() => {
    const el = ref.current; if (!el) return;
    const max = el.scrollHeight - el.clientHeight, over = max > 2;
    const n = { up: over && el.scrollTop > 2, down: over && el.scrollTop < max - 2, top: over ? el.scrollTop / el.scrollHeight : 0, size: over ? el.clientHeight / el.scrollHeight : 1 };
    setS(p => (p.up === n.up && p.down === n.down && Math.abs(p.top - n.top) < 0.002 && Math.abs(p.size - n.size) < 0.002 ? p : n));
  }, []);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el); if (inner.current) ro.observe(inner.current);
    return () => { ro.disconnect(); cancelAnimationFrame(flow.current); };
  }, [measure]);
  // Etkin düğme ok bölgesinin altında / görünür alanın dışında kaldıysa ortaya yakın bir yere getirilir.
  const lastTab = useRef('');
  useEffect(() => {
    const el = ref.current, on = el?.querySelector<HTMLElement>('button[aria-pressed="true"]'), tabName = watch.split(':')[0];
    // Sekme değişti: yeni sekmenin araçları baştan gösterilir (önceki sekmenin kaydırması taşınmaz).
    if (el && lastTab.current !== tabName) { lastTab.current = tabName; el.scrollTop = 0; }
    measure();
    if (!el || !on || el.scrollHeight - el.clientHeight <= 2) return;
    const a = on.offsetTop - el.scrollTop, b = a + on.offsetHeight;
    if (a < RAIL_ARROW_H || b > el.clientHeight - RAIL_ARROW_H) el.scrollTo({ top: on.offsetTop - (el.clientHeight - on.offsetHeight) / 2, behavior: 'smooth' });
  }, [watch, measure]);
  const page = (dir: -1 | 1) => { const el = ref.current; if (el) el.scrollBy({ top: dir * Math.max(110, el.clientHeight - 2 * RAIL_ARROW_H - 56), behavior: 'smooth' }); };
  const setFlow = (dir: -1 | 1, on: boolean) => {
    cancelAnimationFrame(flow.current);
    if (!on) return;
    let last = performance.now();
    const tick = (t: number) => {
      const el = ref.current; if (!el) return;
      el.scrollTop += dir * Math.min(40, (t - last) * 0.55); last = t;
      flow.current = requestAnimationFrame(tick);
    };
    flow.current = requestAnimationFrame(tick);
  };
  // Okun üstünde çevrilen tekerlek de rayı kaydırır (ok kaydırılan alanın çocuğu değil).
  const wheel = (dy: number) => { if (ref.current) ref.current.scrollTop += dy; };
  const mask = `linear-gradient(to bottom, ${s.up ? `transparent 0, #000 ${RAIL_FADE}px` : '#000 0'}, ${s.down ? `#000 calc(100% - ${RAIL_FADE}px), transparent 100%` : '#000 100%'})`;
  return (
    <div className="yago-rail" style={RAIL_STYLE} data-rail-overflow={s.size < 1 ? '1' : '0'}>
      <div ref={ref} className="yago-rail-scroll" onScroll={measure} style={{ ...RAIL_SCROLL, maskImage: mask, WebkitMaskImage: mask }}>
        <div ref={inner} style={RAIL_INNER}>{children}</div>
      </div>
      <RailArrow dir={-1} show={s.up} onPage={() => page(-1)} onFlow={on => setFlow(-1, on)} onWheel={wheel} />
      <RailArrow dir={1} show={s.down} onPage={() => page(1)} onFlow={on => setFlow(1, on)} onWheel={wheel} />
      {s.size < 1 && <div className="yago-rail-pos" style={{ top: `calc(${RAIL_ARROW_H}px + (100% - ${2 * RAIL_ARROW_H}px) * ${s.top})`, height: `calc((100% - ${2 * RAIL_ARROW_H}px) * ${s.size})` }} />}
    </div>
  );
};

const RAIL_CAP: React.CSSProperties = {
  width: '54px', padding: '7px 0 3px', textAlign: 'center', fontSize: '8.5px', lineHeight: '10px', fontWeight: 600, letterSpacing: '0.08em',
  textTransform: 'uppercase', color: '#a39b91', whiteSpace: 'nowrap', userSelect: 'none', flexShrink: 0,
};
/** Ray grup başlığı; ilki dışında üstünde ince ayırıcı çizgi. */
const RailCap: React.FC<{ label: string; first: boolean }> = ({ label, first }) => (
  <div style={{ ...RAIL_CAP, paddingTop: first ? '1px' : '7px', borderTop: first ? 'none' : '1px solid rgba(60,50,40,0.10)', marginTop: first ? 0 : '4px' }}>
    {label}
  </div>
);
const RailTool: React.FC<Omit<RailSpec, 'key'> & { passive: boolean }> = ({ label, icon, active = false, badge, onClick, title, passive }) => {
  const [hov, hoverProps] = useHover();
  const on = active && !passive, hv = hov && !passive;
  const idle = hv ? '#0c0a09' : '#292524';
  return (
    <button type="button" onClick={onClick} aria-pressed={on} disabled={passive} title={`${label.replace(/\n/g, ' ')} — ${title}`} {...hoverProps} className="yago-rail-btn"
      style={{
        ...RAIL_BTN, cursor: passive ? 'default' : 'pointer', opacity: passive ? 0.32 : 1,
        background: on ? '#ffffff' : hv ? 'rgba(255,255,255,0.75)' : 'transparent',
        boxShadow: on ? '0 0 0 1px rgba(234,88,12,0.35),0 1px 3px rgba(40,30,20,0.10)'
          : hv ? '0 0 0 1px rgba(60,50,40,0.10),0 1px 2px rgba(40,30,20,0.06)' : 'none',
      }}>
      <span style={{ position: 'relative', display: 'flex' }}>
        <Icon name={icon} size={28} muted={passive} style={{ color: on ? '#ea580c' : idle, transition: 'color 0.12s' }} />
        {badge !== undefined && badge !== '' && <span style={{ ...RAIL_BADGE, background: on ? '#ea580c' : '#78716c' }}>{badge}</span>}
      </span>
      <span style={{
        fontSize: '10px', lineHeight: 1.15, fontWeight: on ? 600 : 500, letterSpacing: '0.01em', color: on ? '#c2410c' : idle,
        whiteSpace: 'pre', textAlign: 'center', transition: 'color 0.12s',
      }}>{label}</span>
      <span style={{ ...RAIL_MARK, opacity: on ? 1 : 0 }} />
    </button>
  );
};

/** Koşul sürdükçe Escape bu bileşenindir (store.escapeOwners: küme doluyken Escape kenar çubuğunda gezinmez, çubuğu kapatmaz). */
export function useEscapeOwner(key: string, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    escapeOwners.add(key);
    return () => { escapeOwners.delete(key); };
  }, [key, active]);
}

/* ═════════════════════════════════════ KENAR ÇUBUĞU STANDARDI ═════════════════════════════════════
   Tek dil, her sekmede aynı (Goker, 12 Ara 2026 — "programı ilk kez kullanan biri anlasın"):
   · GEZİNTİ     — içeriğin üstünde tek şerit (ContextBar): Sekme › seviye › seviye. ‹, Esc ve kırıntı tıkı bir üst seviyeye döner (NavLevel).
   · KOMUT       — 3B'de bir şey bekleyen her araç (yerleştirme, Extrude, Move …) aynı başlıkla açılır (CommandPanel): ne · nerede ·
                   numaralı adımlar · şimdi ne yapılacak · sağda [Close] [✓ Place / Done]. Enter = birincil, Esc = kapat, sahnede sağ tık = birincil.
   · DÜZENLEYİCİ — kütüphanede düzenlenen şey (bağlayıcı, ray, menteşe …) aynı çubukla (EditorBar): ad · Discard · ✓ Save; kaydedilmemiş
                   değişiklik varsa geri dönmeden önce sorar.
   · DEĞER       — `data-commit` taşıyan her giriş (CommitFeedback): yazarken turuncu "Enter to apply", Enter / dışarı tık uygular → yeşil
                   "✓ Applied", kabul edilmezse kırmızı "Not applied". Seçimler (düğme, anahtar, liste) tıkta uygulanır, onay istemez.
   · GRUP        — her seçenek grubu başlık + ne yaptığını söyleyen tek satır (CmdGroup / QbSection); bir seçime bağlı seçenekler onun altında
                   girintili (OptionNest). */
const TAB_LABEL: Record<SidebarTab, string> = { parameters: 'Parameters', assembly: 'Assembly', accessories: 'Accessories' };
let navSeq = 0;
/** Gezinti seviyesi: bağlı kaldıkça üst şeritte kırıntıdır; `onBack` verilirse ‹ / Esc / kırıntı tıkı onu çağırır (bir üst seviyeye dönüş). */
export function NavLevel({ tab, depth, label, onBack }: { tab: SidebarTab; depth: number; label: string; onBack?: () => void }) {
  const [id] = useState(() => `nav-${++navSeq}`);
  const backRef = useRef(onBack); backRef.current = onBack;
  const canBack = !!onBack;
  useEffect(() => {
    const entry: NavEntry = { id, tab, depth, label, back: canBack ? () => backRef.current?.() : undefined };
    useSidebarNav.setState(s => ({ levels: [...s.levels.filter(l => l.id !== id), entry] }));
  }, [id, tab, depth, label, canBack]);
  useEffect(() => () => useSidebarNav.setState(s => ({ levels: s.levels.filter(l => l.id !== id) })), [id]);
  return null;
}
const CTX_CSS = `
.yago-ctx-back{width:26px;height:26px;flex-shrink:0;display:flex;align-items:center;justify-content:center;border-radius:7px;border:none;outline:none;padding:0;
  background:transparent;color:#44403c;cursor:pointer;transition:background .12s,color .12s,box-shadow .12s}
.yago-ctx-back:hover:not(:disabled){background:#fff;box-shadow:0 0 0 1px #e3ddd4,0 1px 2px rgba(40,30,20,.08);color:#ea580c}
.yago-ctx-back:disabled{color:#d9d2c8;cursor:default}
.yago-ctx-crumb{min-width:0;max-width:170px;border:none;outline:none;background:transparent;padding:2px 4px;border-radius:5px;font:inherit;font-size:11.5px;
  font-weight:500;color:#8a8378;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;transition:background .12s,color .12s}
.yago-ctx-crumb:hover:not(:disabled){color:#1c1917;background:rgba(60,50,40,.06)}
.yago-ctx-crumb:disabled{cursor:default}
.yago-ctx-crumb.is-here{color:#1c1917;font-weight:650;max-width:none;flex-shrink:1}
.yago-ctx-hint{flex-shrink:0;display:flex;align-items:center;gap:5px;font-size:10.5px;color:#a39b91;white-space:nowrap}
.yago-ctx-hint kbd{font:600 9.5px ${UI_FONT};color:#57534e;padding:0 4px;line-height:14px;border-radius:4px;background:#fff;border:1px solid rgba(60,50,40,.16);border-bottom-width:2px}
.yago-actbar:not(:has(.yago-ctx-back)):not(:has([data-cmd-slot] > *)){display:none}
.yago-actbar:not(:has([data-cmd-slot] > *)){min-height:30px !important;padding:2px 6px !important}
.bone-skin.yago-actslot{padding:0 !important;display:flex;align-items:center;justify-content:flex-end;gap:8px;min-width:0;flex:1}
.bone-skin.yago-actslot > *{display:flex;align-items:center;gap:6px;min-width:0}
.bone-skin.yago-actslot > .yago-act{flex:1}
.yago-act-title{flex:1;min-width:0;display:flex;align-items:center;gap:8px;padding-left:4px;animation:yagoActTitleIn .32s cubic-bezier(.2,.75,.25,1) backwards}
.yago-act-icon{width:28px;height:28px;flex-shrink:0;border-radius:8px;display:flex;align-items:center;justify-content:center;background:#fff4ec;color:#c2410c;
  box-shadow:inset 0 0 0 1px rgba(234,88,12,.2)}
.yago-act-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#1c1917}
.yago-act-btns{display:flex;align-items:center;gap:6px;flex-shrink:0;animation:yagoActBtnsIn .32s .06s cubic-bezier(.2,.75,.25,1) backwards}
@keyframes yagoActTitleIn{from{opacity:0;transform:translateX(-10px)}to{opacity:1;transform:none}}
@keyframes yagoActBtnsIn{from{opacity:0;transform:translateX(8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce){.yago-act-title,.yago-act-btns{animation:none}}
`;
/* EYLEM YUVASI: komut panelinin / düzenleyicinin onay düğmeleri kenar çubuğunun EN ÜSTÜNDEKİ çubuğa taşınır (Goker, 12 Ara 2026 — başlık
   yerine "bütün arayüzü onaylayan" düğmeler). Çubuk yoksa (ayrı pencere) düğmeler panelin kendi başlığında kalır. */
let actionSlotEl: HTMLElement | null = null;
const actionSlotSubs = new Set<() => void>();
const setActionSlot = (el: HTMLElement | null) => { if (actionSlotEl === el) return; actionSlotEl = el; actionSlotSubs.forEach(f => f()); };
function useActionSlot(): HTMLElement | null {
  return React.useSyncExternalStore(cb => { actionSlotSubs.add(cb); return () => { actionSlotSubs.delete(cb); }; }, () => actionSlotEl);
}
/** ÜST ÇUBUK (Goker, 12 Ara 2026): kırıntı başlığı yok — soldaki düğmeler nerede olunduğunu zaten gösterir. Solda ‹ (bir üst seviye, Esc),
 *  sağda o an açık komutun / düzenleyicinin onay düğmeleri (Close · ✓ Place body …). İkisi de yoksa çubuk hiç yer kaplamaz. */
function ContextBar() {
  const nav = useSidebarNav();
  const levels = navLevelsOf(nav);
  const backs = levels.filter(l => l.back), back = backs[backs.length - 1];
  const parent = back ? (levels[levels.indexOf(back) - 1]?.label ?? TAB_LABEL[nav.tab]) : '';
  return (
    <div data-context-bar className="yago-actbar" style={{
      minHeight: 44, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px 6px 6px', background: '#fbfaf7',
      borderBottom: '1px solid rgba(60,50,40,0.10)', fontFamily: UI_FONT, position: 'relative', zIndex: 3,
    }}>
      <style>{CTX_CSS}</style>
      {back && <button type="button" data-nav-back className="yago-ctx-back" onClick={() => back.back?.()} title={`Back to ${parent} (Esc)`} aria-label="Back">
        <ChevronLeft size={17} strokeWidth={2.3} /></button>}
      <div ref={setActionSlot} data-cmd-slot className="bone-skin yago-actslot" />
    </div>
  );
}

/* ───── DEĞER ONAYI ─────
   `data-commit` taşıyan girişler (taslak tutar, Enter / blur'da uygular). Belge düzeyinde yakalama: odaklanınca ilk değer saklanır; yazınca
   hücre turuncu + altında "Enter to apply"; Enter / blur sonrası alan kabul edilen değeri gösterir → değiştiyse yeşil "✓ Applied", değişmediyse
   (geçersiz / sınır dışı) kırmızı "Not applied". Asenkron uygulamalar için kısa aralıklarla yeniden bakılır. Davranışı DEĞİŞTİRMEZ, yalnız gösterir. */
type CommitTip = { mode: 'pending' | 'applied' | 'rejected'; text: string; el: HTMLElement } | null;
const numOf = (s: string) => { const t = s.trim().replace(',', '.'); return t !== '' && /^[-+]?\d*\.?\d+$/.test(t) ? parseFloat(t) : NaN; };
const sameVal = (a: string, b: string) => {
  const x = numOf(a), y = numOf(b);
  return Number.isFinite(x) && Number.isFinite(y) ? Math.abs(x - y) < 1e-9 : a.trim() === b.trim();
};
const TIP_CLR = { pending: '#292524', applied: '#15803d', rejected: '#b91c1c' } as const;
function CommitFeedback() {
  const anchor = useRef<HTMLSpanElement>(null);
  const [doc, setDoc] = useState<Document | null>(null);
  const [tip, setTip] = useState<CommitTip>(null);
  const [, reflow] = useState(0);
  const shown = useRef(false); shown.current = !!tip;
  useEffect(() => { setDoc(anchor.current?.ownerDocument ?? document); }, []);
  useEffect(() => {
    if (!doc) return;
    const win = doc.defaultView ?? window;
    let el: HTMLInputElement | null = null, orig = '';
    let timers: number[] = [];
    const clear = () => { timers.forEach(t => win.clearTimeout(t)); timers = []; };
    const mark = (t: HTMLInputElement, v: 'pending' | 'applied' | 'rejected' | null) => { if (v) t.setAttribute('data-commit-state', v); else t.removeAttribute('data-commit-state'); };
    const isCommit = (t: EventTarget | null): t is HTMLInputElement => !!t && (t as Element).tagName === 'INPUT' && (t as Element).hasAttribute('data-commit');
    /** Değer bir FORMUN parçasıysa (komut panelinde birincil düğmesi olan — Place / Place body / Rebuild — ya da kütüphane düzenleyicisinde)
     *  Enter yalnız AYARLAR; asıl uygulama o düğmededir → ipucu bunu söyler. */
    const verbOf = (t: HTMLElement): string | null => {
      // Birincil düğme üst çubukta olabilir: aynı adlı komutun eylem kutusunda aranır.
      const cmd = t.closest('[data-command-panel]'), name = cmd?.getAttribute('data-command-panel');
      const host = cmd?.querySelector('[data-cmd-btn="primary"]') ? cmd
        : name ? [...t.ownerDocument.querySelectorAll('[data-cmd-slot] [data-command-panel]')].find(e => e.getAttribute('data-command-panel') === name) : null;
      const verb = host?.querySelector('[data-cmd-btn="primary"]')?.textContent?.trim();
      if (cmd && verb && verb !== 'Done') return verb;
      return t.closest('[data-editor-scope]') ? 'Save' : null;
    };
    const settle = (t: HTMLInputElement, typed: string, before: string) => {
      mark(t, null); setTip(p => (p?.el === t ? null : p));
      if (sameVal(typed, before)) return;
      const verb = verbOf(t);
      let n = 0;
      const check = () => {
        if (!t.isConnected) return;
        const now = t.value;
        if (!sameVal(now, before)) {
          mark(t, 'applied');
          const adj = !sameVal(now, typed) && !!now;
          setTip({ mode: 'applied', el: t, text: verb ? `✓ Set${adj ? ` to ${now}` : ''} — ${verb} applies it` : adj ? `✓ Applied as ${now}` : '✓ Applied' });
          if (t === el) orig = now;
          timers.push(win.setTimeout(() => { mark(t, null); setTip(p => (p?.el === t && p.mode === 'applied' ? null : p)); }, verb ? 1900 : 1300));
          return;
        }
        // Uygulama asenkron olabilir (yeniden üretim): değer birkaç kez daha okunur; yazılan sayı değilse hemen "uygulanmadı".
        if (Number.isFinite(numOf(typed)) && ++n < 5) { timers.push(win.setTimeout(check, [0, 150, 450, 1000, 1800][n])); return; }
        mark(t, 'rejected');
        setTip({ mode: 'rejected', el: t, text: `Not applied — kept ${before.trim() || 'the old value'}` });
        timers.push(win.setTimeout(() => { mark(t, null); setTip(p => (p?.el === t && p.mode === 'rejected' ? null : p)); }, 1800));
      };
      win.requestAnimationFrame(() => win.requestAnimationFrame(check));
    };
    const onFocusIn = (e: Event) => { if (!isCommit(e.target)) return; clear(); el = e.target; orig = el.value; mark(el, null); setTip(null); };
    const onInput = (e: Event) => {
      if (!el || e.target !== el) return;
      if (sameVal(el.value, orig)) { mark(el, null); setTip(null); return; }
      mark(el, 'pending'); setTip({ mode: 'pending', el, text: verbOf(el) ? 'Enter to set · Esc to cancel' : 'Enter to apply · Esc to cancel' });
    };
    const onKey = (e: Event) => {
      if (!el || e.target !== el) return;
      const k = (e as KeyboardEvent).key;
      if (k === 'Enter') { clear(); settle(el, el.value, orig); }
      else if (k === 'Escape') { clear(); mark(el, null); setTip(null); }
    };
    const onFocusOut = (e: Event) => {
      if (!el || e.target !== el) return;
      const t = el, typed = el.value, before = orig;
      el = null; clear(); settle(t, typed, before);
    };
    const onScroll = () => { if (shown.current) reflow(n => n + 1); };   // ipucu yalnız görünürken alanı izler
    doc.addEventListener('focusin', onFocusIn, true); doc.addEventListener('input', onInput, true);
    doc.addEventListener('keydown', onKey, true); doc.addEventListener('focusout', onFocusOut, true);
    doc.addEventListener('scroll', onScroll, true); win.addEventListener('resize', onScroll);
    return () => {
      clear();
      doc.removeEventListener('focusin', onFocusIn, true); doc.removeEventListener('input', onInput, true);
      doc.removeEventListener('keydown', onKey, true); doc.removeEventListener('focusout', onFocusOut, true);
      doc.removeEventListener('scroll', onScroll, true); win.removeEventListener('resize', onScroll);
    };
  }, [doc]);
  const box = tip && tip.el.isConnected ? ((tip.el.closest('.yago-cell') as HTMLElement | null) ?? tip.el).getBoundingClientRect() : null;
  const vh = doc?.defaultView?.innerHeight ?? 800;
  const up = !!box && box.bottom + 32 > vh;
  // Değerin altına, sağa yaslı (sayılar sağda; satırın etiketi okunur kalır). Genişlik yazıdan kestirilir, sola taşmaz.
  const tipW = tip ? tip.text.length * 5.9 + (tip.mode === 'pending' ? 34 : 20) : 0;
  return (
    <>
      <span ref={anchor} hidden />
      {doc && tip && box && createPortal(
        <div data-commit-tip={tip.mode} role="status" aria-live="polite" style={{
          position: 'fixed', zIndex: 9999, pointerEvents: 'none', left: Math.max(4, Math.max(box.left, box.right - tipW) - 2), top: up ? box.top - 26 : box.bottom + 5,
          height: 21, display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px', borderRadius: 6, background: TIP_CLR[tip.mode], color: '#fff',
          fontFamily: UI_FONT, fontSize: 10.5, fontWeight: 600, letterSpacing: '0.01em', whiteSpace: 'nowrap',
          boxShadow: '0 4px 12px -4px rgba(40,30,20,0.35)', animation: 'yagoTipIn .14s ease-out',
        }}>
          <style>{'@keyframes yagoTipIn{from{opacity:0;transform:translateY(-2px)}to{opacity:1;transform:none}}'}</style>
          {tip.mode === 'pending' && <span style={{ fontSize: 11, lineHeight: 1 }}>↵</span>}
          {tip.text}
        </div>, doc.body)}
    </>
  );
}

/* ───── KOMUT PANELİ ───── */
export type CmdAction = { label: string; onClick: () => void; enabled?: boolean; title?: string };
/** Standart düğme: birincil (koyu, ✓) uygular / yerleştirir / kaydeder; ikincil (çerçeveli) kapatır / vazgeçer. Pasif birincile tık, panelin
 *  "şimdi ne yapılacak" satırını kısa bir titreşimle gösterir (neden pasif olduğu orada yazar). */
export function CmdBtn({ tone, label, onClick, enabled = true, title, onBlocked }: CmdAction & { tone: 'primary' | 'secondary'; onBlocked?: () => void }) {
  return (
    <button type="button" data-cmd-btn={tone} aria-disabled={!enabled} title={title}
      onClick={e => { e.stopPropagation(); if (enabled) onClick(); else onBlocked?.(); }}
      className={`yago-btn ${tone === 'primary' ? 'yago-btn-primary' : 'yago-btn-secondary'}${enabled ? '' : ' is-off'}`}>
      {tone === 'primary' ? <Check size={14} strokeWidth={2.6} /> : <X size={13} strokeWidth={2.4} />}<span>{label}</span>
    </button>
  );
}
/** KOMUT PANELİ (SolidWorks PropertyManager gibi): 3B'de bir şey bekleyen her aracın tek başlığı. Başlık · alt satır (ne üzerinde) · sağda
 *  [ikincil] [✓ birincil] · seçili olan · altında seçenek grupları (CmdGroup). Adımlar ve "şimdi ne yapılacak" DURUM ÇUBUĞUNDA.
 *  Enter = birincil (bir giriş / düğme odaktayken değil); pasif birincile tık seçili-olan satırını titretir. */
export function CommandPanel({ icon, kind, sub, guide, primary, secondary, status, children, data, sticky }: {
  icon?: React.ReactNode; kind: string; sub?: React.ReactNode; guide?: SceneToolStatus | null; primary?: CmdAction; secondary?: CmdAction;
  /** seçili olan (ör. "Volume 2/3 · Box"); `ready` = birincil uygulanabilir */ status?: { text: string; ready?: boolean; title?: string } | null;
  children?: React.ReactNode; data?: string; /** yalnız başlıktan oluşan kısa panel (3B araçları): kaydırırken hep üstte */ sticky?: boolean;
}) {
  // Yönerge (adımlar · şimdi ne yapılacak · tuşlar) DURUM ÇUBUĞUNDA (Goker, 12 Ara 2026); burada yalnız tip rozeti için okunur.
  const modeGuide = useModeGuide();
  const g = guide === undefined ? modeGuide : guide;
  const [nudge, setNudge] = useState(0);
  const pRef = useRef(primary); pRef.current = primary;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.repeat || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input,textarea,select,button,[contenteditable="true"]')) return;
      const p = pRef.current;
      if (!p) return;
      e.preventDefault();
      if (p.enabled === false) setNudge(n => n + 1); else p.onClick();
    };
    return listen(window, { keydown: onKey });
  }, []);
  const slot = useActionSlot();
  const buttons = <>
    {secondary && <CmdBtn tone="secondary" {...secondary} />}
    {primary && <span key={`p-${nudge}`} className={nudge ? 'yago-nudge' : undefined} style={{ display: 'inline-flex' }}>
      <CmdBtn tone="primary" {...primary} title={primary.enabled !== false && status?.text ? `${primary.title ?? primary.label} · ${status.text}` : primary.title}
        onBlocked={() => setNudge(n => n + 1)} />
    </span>}
  </>;
  // ÜST ÇUBUK VARSA: başlık satırı yok (aracın adı soldaki düğmede belli); onay düğmeleri en üstte, seçenekler burada başlıksız.
  if (slot) {
    return <>
      {createPortal(
        <div data-command-panel={data ?? kind} className="yago-act" onClick={e => e.stopPropagation()}>
          {/* Aktif aracın adı (soldaki seçili düğmenin başlığı) — her araç değişiminde kayarak gelir */}
          <span key={kind} className="yago-act-title" title={typeof sub === 'string' ? sub : kind}>
            {icon && <span className="yago-act-icon">{icon}</span>}<span className="yago-act-name">{kind}</span>
          </span>
          <span key={`b-${kind}`} className="yago-act-btns">{buttons}</span>
        </div>, slot)}
      {children && (
        <div className="yago-cmd yago-cmd-bare" data-command-panel={data ?? kind} onClick={e => e.stopPropagation()}>
          <div className="yago-cmd-body">{children}</div>
        </div>
      )}
    </>;
  }
  return (
    <div className="yago-cmd" data-command-panel={data ?? kind} onClick={e => e.stopPropagation()} style={sticky ? { position: 'sticky', top: 0, zIndex: 30 } : undefined}>
      <div className="yago-cmd-head">
        {icon && <span className="yago-cmd-icon">{icon}</span>}
        {/* Açıklama yazısı yok (Goker): ne olduğu ipucunda; seçili olan / ne yapılacak durum çubuğunda. */}
        <div className="yago-cmd-kind" style={{ flex: 1, minWidth: 0 }} title={typeof sub === 'string' ? sub : undefined}>
          {kind}{g?.type && <span style={{ color: GUIDE_CLR[g.type], marginLeft: 6, letterSpacing: '0.02em' }}>{GUIDE_TYPE[g.type]}</span>}
        </div>
        {buttons}
      </div>
      {children && <div className="yago-cmd-body">{children}</div>}
    </div>
  );
}
/* İNCE AYAR KATLAMASI: yalnız ÖLÇÜ satırları içindir (hızlı gövdede baza / arkalık kanal ölçüleri, yerleştirmede ad + seçenekler). SEÇİM DÜĞMELERİ
   ve düğme grupları katlanmaz (Goker, 24 Ara 2026 akşam: "önemli düğme grupları kapanıyor, bunu yapmayalım"). Katlama bir kez açılınca açık kalır
   (tarayıcıda saklanır). */
const FOLD_KEY = 'yago.fold.';
export function useFold(id: string | undefined, initial = false): [boolean, () => void] {
  const [open, setOpen] = useState<boolean>(() => { if (!id) return true; try { const v = localStorage.getItem(FOLD_KEY + id); return v === null ? initial : v === '1'; } catch { return initial; } });
  const toggle = useCallback(() => setOpen(o => { if (id) { try { localStorage.setItem(FOLD_KEY + id, o ? '0' : '1'); } catch { /* özel kip */ } } return !o; }), [id]);
  return [open, toggle];
}
/** Bölüm içi katlama: kapalıyken tek ince satır ("⚙ Fine-tune · 8 mm · set back 10 ▸"), açılınca içerik. `force` = içerik varsayılandan saptıysa hep açık. */
export function MoreFold({ id, label = 'Fine-tune', summary, force = false, initial = false, children }: { id: string; label?: string; summary?: React.ReactNode; force?: boolean; /** ilk açılışta açık mı (kullanıcı kapatınca seçimi hatırlanır) */ initial?: boolean; children: React.ReactNode }) {
  const [own, toggle] = useFold(id, initial), open = own || force;
  return (
    <div data-fold={id} data-fold-open={open ? '' : undefined}>
      <button type="button" aria-expanded={open} disabled={force} onClick={e => { e.stopPropagation(); toggle(); }} title={open ? 'Hide these settings' : 'Show the measures and extra options'}
        className={`w-full h-[26px] px-2 rounded-[7px] flex items-center gap-1.5 text-left transition-colors ${open ? 'bg-transparent' : 'bg-[#f6f3ee] hover:bg-[#efeae3]'}`}>
        <ChevronRight size={13} strokeWidth={2.4} className={`shrink-0 text-stone-500 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
        <span className="shrink-0 text-[10.5px] font-semibold tracking-[0.06em] uppercase text-stone-600">{label}</span>
        {!open && summary != null && <span className="min-w-0 flex-1 truncate text-right text-[11px] text-stone-400 tabular-nums">{summary}</span>}
      </button>
      {open && <div className="pt-1.5 flex flex-col gap-1.5">{children}</div>}
    </div>
  );
}
/** Komut panelinin / kartın seçenek grubu: BAŞLIK · ne işe yaradığı (tek satır) · sağda eklenti; altında içerik. */
export function CmdGroup({ title, desc, right, children }: { title: string; desc?: string; right?: React.ReactNode; children?: React.ReactNode }) {
  // "1 · Carcass" → numara rozeti + başlık (başlık şeridi: başlık olduğu bir bakışta belli).
  const m = /^(\d+)\s*·\s*(.+)$/.exec(title);
  return (
    <section className="yago-cmd-group" data-cmd-group={title}>
      <div className="yago-cmd-group-head" title={desc}>
        {m && <span className="yago-cmd-group-num">{m[1]}</span>}
        <span className="yago-cmd-group-title">{m ? m[2] : title}</span>
        <span style={{ flex: 1 }} />{right}
      </div>
      {children && <div className="yago-cmd-group-body">{children}</div>}
    </section>
  );
}
/** BAĞLI SEÇENEKLER: bir seçime ait ayarlar (ör. Base = Plinth → baza ölçüleri) o seçimin altında girintili, solda ince çizgiyle. */
export function OptionNest({ label, desc, right, children }: { label: string; desc?: string; right?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="yago-nest" data-nest={label}>
      <div className="yago-nest-head" title={desc}>
        <span className="yago-nest-cap">{label}</span><span style={{ flex: 1 }} />{right}
      </div>
      {children ? <div className="yago-nest-body">{children}</div> : null}
    </div>
  );
}
/** DÜZENLEYİCİ ÇUBUĞU (kütüphane: bağlayıcı, dizilim, ayak, ray, menteşe …): tür · değişiklik durumu · [Discard] [✓ Save] · ad. Kaydedilmemiş
 *  değişiklik varsa Discard / ‹ / Esc önce sorar ("Keep editing" / "Discard changes"). Enter (adda) = Save. Gezinti seviyesi kendisidir. */
export function EditorBar({ kind, name, placeholder, onName, draft, onSave, onDiscard, canSave = true, saveTitle, tab = 'accessories', extra, nameData, stock }: {
  kind: string; name: string; placeholder: string; onName: (v: string) => void; /** değişiklik takibi için taslağın kendisi */ draft: unknown;
  onSave: () => void; onDiscard: () => void; canSave?: boolean; saveTitle?: string; tab?: SidebarTab; extra?: React.ReactNode; nameData?: string;
  /** stok kartı bağlantısı: çubuğun hemen ALTINDA ayrı bölüm (çubuk yapışkan olabildiği için içinde değil) */ stock?: { kind: LinkKind; id: string; variants?: number[] };
}) {
  const snap = JSON.stringify(draft) ?? '';
  const [orig] = useState(snap);
  const dirty = snap !== orig;
  const [ask, setAsk] = useState(false);
  useEffect(() => { if (!dirty) setAsk(false); }, [dirty]);
  const back = () => { if (ask) setAsk(false); else if (dirty) setAsk(true); else onDiscard(); };
  const slot = useActionSlot();
  const actions = <>
    {dirty && <span className="yago-dirty">Unsaved</span>}
    <CmdBtn tone="secondary" label="Discard" onClick={back} title={dirty ? 'Close without saving — asks first (Esc)' : 'Close (Esc)'} />
    <CmdBtn tone="primary" label="Save" enabled={canSave} onClick={onSave} title={saveTitle ?? 'Save to the library and close (Enter in the name)'} />
  </>;
  return (<>
    <div className={`yago-editor-bar${slot ? ' yago-editor-bare' : ''}`} data-editor-bar={kind} onClick={e => e.stopPropagation()}>
      <NavLevel tab={tab} depth={1} label={name.trim() || placeholder} onBack={back} />
      {/* Onay düğmeleri üst çubukta (başlık yerine); çubuk yoksa burada, türün adıyla. */}
      {slot ? createPortal(
        <div data-editor-actions={kind} className="yago-act" onClick={e => e.stopPropagation()}>
          <span key={kind} className="yago-act-title"><span className="yago-act-name">{kind}</span></span>
          <span key={`b-${kind}`} className="yago-act-btns">{actions}</span>
        </div>, slot) : (
        <div className="yago-editor-row">
          <span className="yago-cmd-kind">{kind}</span>
          <span style={{ flex: 1 }} />
          {actions}
        </div>
      )}
      <label className="yago-cell yago-editor-name">
        <span className="yago-label">Name</span>
        <input type="text" value={name} placeholder={placeholder} spellCheck={false} onChange={e => onName(e.target.value)} data-editor-name={nameData}
          onKeyDown={e => { if (e.key === 'Enter' && canSave) onSave(); if (e.key === 'Escape') { e.stopPropagation(); back(); } }}
          className="yago-field yago-field-text" style={{ flex: 1, minWidth: 0, width: 'auto', textAlign: 'left' }} />
      </label>
      {extra}
      {ask && (
        <div className="yago-editor-ask" role="alertdialog" data-discard-ask>
          <span>Discard the changes to this {kind.toLowerCase()}?</span>
          <span style={{ flex: 1 }} />
          <button type="button" className="yago-btn yago-btn-secondary" onClick={() => setAsk(false)} data-keep-editing>Keep editing</button>
          <button type="button" className="yago-btn yago-btn-danger" onClick={() => { setAsk(false); onDiscard(); }} data-discard-confirm>Discard changes</button>
        </div>
      )}
    </div>
    {stock && <StockLink kind={stock.kind} id={stock.id} name={name} variants={stock.variants} />}
  </>);
}

/* ───────── STOK BAĞLANTISI (Goker, 31 Ara 2026) ─────────
   Kütüphanedeki her kayıt (menteşe, ray, kalkar, askı, kulp, ayak, bağlayıcı, çekmece kasası, sahne aksesuarı, malzeme) panelin STOK KARTLARINA
   buradan bağlanır. İlk soru: "ayrı parça kodları mı, tek takım kodu mu?"
     · Separate parts → stok kartları satır satır (adet: kaydın BİR kullanımı için) — kart seçilir ya da "New card" ile hemen açılır.
     · One set        → takım kodu kaydın ADINDAN alınır ya da yeni kod verilir; takım kartı açılır, içine alt parçalar girilir.
     · Malzeme        → soru yok: birden fazla PLAKA kartı (farklı kalınlık / ebat) bağlanır.
   Rayda her satır bir ray boyuna bağlanabilir (`variants`). Bağlantı kaydın taslağında değil sunucudadır: her değişiklik hemen yazılır
   (bkz. ../Cloud › STOK). Çizim kaydedilince işin ihtiyacı bu bağlantılarla stok kartına çevrilir (ProjectFile.collectNeeds → panel › İhtiyaç). */
const STOCK_UNITS: Array<[string, string]> = [['adet', 'pcs'], ['takım', 'set'], ['mt', 'm'], ['m²', 'm²'], ['plaka', 'sheet'], ['kutu', 'box'], ['paket', 'pack'], ['kg', 'kg']];
const unitEn = (u: string): string => STOCK_UNITS.find(x => x[0] === u)?.[1] ?? u;
const LINK_USE: Record<LinkKind, string> = { hinge: 'one hinge', rail: 'one drawer', lift: 'one mechanism', hanger: 'one hanger', handle: 'one handle', leg: 'one leg', connector: 'one connector', box: 'one drawer box', item: 'one piece', material: '', band: '1 m' };
const stockNum = (v: string): number | null => { const n = Number(v.replace(',', '.')); return v.trim() && Number.isFinite(n) ? n : null; };
const STOCK_ROW = 'yago-cell h-[28px] pl-2 pr-1 flex items-center gap-1.5 min-w-0';
const STOCK_X = 'shrink-0 w-[22px] h-[22px] flex items-center justify-center rounded-[6px] text-stone-400 hover:text-red-600 hover:bg-red-50 transition-colors';
const STOCK_CHIP = (on: boolean) => `h-[26px] px-2.5 rounded-[7px] text-[11px] font-semibold transition-colors ${on ? 'bg-[#fff4ec] text-[#c2410c] shadow-[0_0_0_1.5px_#ef8f50]' : 'bg-white text-stone-600 ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] hover:text-stone-900'}`;
const sheetTxt = (c: { sheet_w: number | null; sheet_l: number | null; sheet_t: number | null }): string =>
  [c.sheet_w && c.sheet_l ? `${c.sheet_w} × ${c.sheet_l}` : null, c.sheet_t ? `${c.sheet_t} mm` : null].filter(Boolean).join(' · ');

/** Küçük sayı kutusu: Enter / odaktan çıkınca yazar. */
function StockQty({ value, onCommit, title, data }: { value: number; onCommit: (n: number) => void; title: string; data?: string }) {
  const [txt, setTxt] = useState<string | null>(null);
  const done = () => { const n = txt === null ? null : stockNum(txt); setTxt(null); if (n !== null && n > 0 && n !== value) onCommit(n); };
  return <input type="text" inputMode="decimal" title={title} value={txt ?? String(value)} data-stock-qty={data} onClick={e => e.stopPropagation()} onFocus={e => e.currentTarget.select()}
    onChange={e => setTxt(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); setTxt(null); } }}
    className="yago-field" style={{ width: 40, textAlign: 'right' }} />;
}
/** Kart arama: yazdıkça eşleşen ilk kartlar ALTINDA listelenir (açılır pencere yok — kenar çubuğu kırpmaz); tıklanan `onPick`. */
function StockPicker({ cards, skip, onPick, onNew, placeholder, data }: { cards: StockCard[]; skip: Set<string>; onPick: (c: StockCard) => void; onNew: (seed: string) => void; placeholder: string; data: string }) {
  const [q, setQ] = useState(''), [on, setOn] = useState(false);
  const hits = useMemo(() => {
    const n = q.trim().toLocaleLowerCase('tr'), pool = cards.filter(c => c.active && !skip.has(c.id));
    return (n ? pool.filter(c => `${c.code} ${c.name} ${c.brand ?? ''}`.toLocaleLowerCase('tr').includes(n)) : pool).slice(0, 7);
  }, [q, cards, skip]);
  return (
    <div className="flex flex-col gap-1" data-stock-picker={data}>
      <div className="flex items-center gap-1">
        <label className={`${STOCK_ROW} flex-1`} title="Type a stock code or a name, then pick the card from the list">
          <Search size={12} strokeWidth={2} className="shrink-0 text-stone-400" />
          <input type="text" value={q} placeholder={placeholder} spellCheck={false} onClick={e => e.stopPropagation()} onChange={e => { setQ(e.target.value); setOn(true); }} onFocus={() => setOn(true)}
            onBlur={() => setTimeout(() => setOn(false), 160)}
            onKeyDown={e => { if (e.key === 'Enter' && hits[0]) { onPick(hits[0]); setQ(''); setOn(false); } if (e.key === 'Escape' && (q || on)) { e.stopPropagation(); setQ(''); setOn(false); } }}
            className="yago-field yago-field-text" style={{ flex: 1, minWidth: 0, width: 'auto', textAlign: 'left' }} data-stock-search />
        </label>
        <button type="button" className="yago-btn yago-btn-secondary !h-[28px] shrink-0 gap-1" title="Open a new stock card here and link it" onClick={e => { e.stopPropagation(); onNew(q.trim()); setQ(''); setOn(false); }} data-stock-new>
          <Plus size={12} strokeWidth={2.2} />New card</button>
      </div>
      {on && (hits.length ? (
        <div className="rounded-[8px] bg-white ring-1 ring-[#e3ddd4] overflow-hidden" data-stock-hits>
          {hits.map(c => (
            <button key={c.id} type="button" onMouseDown={e => e.preventDefault()} onClick={e => { e.stopPropagation(); onPick(c); setQ(''); setOn(false); }} data-stock-hit={c.code}
              className="w-full h-[28px] px-2 flex items-center gap-2 text-left hover:bg-[#fff4ec] border-b border-[#f2ece4] last:border-b-0 transition-colors">
              <span className="shrink-0 max-w-[62%] truncate text-[11px] font-semibold text-stone-800 tabular-nums" title={c.code}>{c.code}</span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-stone-500">{c.name}{sheetTxt(c) ? ` · ${sheetTxt(c)}` : ''}</span>
              <span className="shrink-0 text-[10.5px] text-stone-400 tabular-nums">{Math.round(c.on_hand * 100) / 100} {unitEn(c.unit)}</span>
            </button>))}
        </div>
      ) : <div className="yago-hint px-1" data-stock-nohit>{q.trim() ? 'No stock card matches — press New card to open one.' : 'No stock cards yet — press New card to open the first one.'}</div>)}
    </div>
  );
}
/** Hızlı stok kartı: kod (boşsa kendiliğinden) · ad · birim; plakada en × boy × kalınlık. Kaydedince `onMade`. */
function StockNewCard({ sheet, metre, seed, onMade, onCancel }: { sheet: boolean; metre?: boolean; seed: string; onMade: (c: StockCard) => void; onCancel: () => void }) {
  const [code, setCode] = useState(''), [name, setName] = useState(seed), [unit, setUnit] = useState(sheet ? 'plaka' : metre ? 'mt' : 'adet'), [w, setW] = useState(sheet ? '2100' : ''), [l, setL] = useState(sheet ? '2800' : ''), [t, setT] = useState(sheet ? '18' : '');
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const save = async () => {
    if (!name.trim()) { setErr('Give the card a name.'); return; }
    setBusy(true); setErr(null);
    try { onMade(await saveStockCard({ code: code.trim() || undefined, name: name.trim(), unit, kind: sheet ? 'plaka' : 'aksesuar', ...(sheet ? { sheet_w: stockNum(w), sheet_l: stockNum(l), sheet_t: stockNum(t) } : {}) })); }
    catch (e) { setErr(errText(e)); setBusy(false); }
  };
  const text = (label: string, v: string, on: (x: string) => void, ph: string, data: string, wide = true, title?: string) => (
    <label className={`${STOCK_ROW}${wide ? ' flex-1' : ''}`} title={title}>
      <span className="yago-label shrink-0">{label}</span>
      <input type="text" value={v} placeholder={ph} spellCheck={false} onClick={e => e.stopPropagation()} onChange={e => on(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}
        className="yago-field yago-field-text" style={{ flex: 1, minWidth: 0, width: wide ? 'auto' : 46, textAlign: 'left' }} data-stock-card={data} />
    </label>);
  return (
    <div className="rounded-[9px] bg-[#fbfaf7] ring-1 ring-[#e9e2d8] p-1.5 flex flex-col gap-1" data-stock-form onClick={e => e.stopPropagation()}>
      <div className="flex items-center gap-1">
        {text('Code', code, setCode, 'automatic', 'code', true, 'Your stock code. Leave it empty and the next free code is given.')}
        <label className={STOCK_ROW} title="Unit the card is counted in">
          <span className="yago-label shrink-0">Unit</span>
          <select value={unit} onChange={e => setUnit(e.target.value)} className="h-[22px] bg-transparent text-[12px] font-semibold text-stone-800 outline-none cursor-pointer" data-stock-card="unit">
            {STOCK_UNITS.map(([v, en]) => <option key={v} value={v}>{en}</option>)}</select>
        </label>
      </div>
      {text('Name', name, setName, sheet ? 'White melamine 18 mm' : 'What is it?', 'name')}
      {sheet && <div className="grid grid-cols-3 gap-1">
        {text('Width', w, setW, 'mm', 'w', false, 'Width of one board (mm)')}{text('Length', l, setL, 'mm', 'l', false, 'Length of one board (mm)')}{text('Thick', t, setT, 'mm', 't', false, 'Thickness (mm): panels of this thickness use this card')}
      </div>}
      {err && <div className="text-[11px] text-red-600 px-1" role="alert">{err}</div>}
      <div className="flex items-center justify-end gap-1">
        <button type="button" className="yago-btn yago-btn-secondary !h-[26px]" onClick={onCancel}>Cancel</button>
        <button type="button" className={`yago-btn yago-btn-primary !h-[26px]${busy ? ' is-off' : ''}`} disabled={busy} onClick={() => void save()} data-stock-card-save>{busy ? 'Saving…' : 'Save card'}</button>
      </div>
    </div>
  );
}
/** Takım kartının İÇİ: alt parçalar (kart + adet). Değişiklik hemen karta yazılır. */
function StockSetParts({ card, cards }: { card: StockLinkRow; cards: StockCard[] }) {
  const [parts, setParts] = useState<StockPart[] | null>(null), [err, setErr] = useState<string | null>(null), [form, setForm] = useState<string | null>(null);
  useEffect(() => { let live = true; setParts(null); stockParts(card.card_id).then(p => { if (live) setParts(p); }).catch(e => { if (live) { setParts([]); setErr(errText(e)); } }); return () => { live = false; }; }, [card.card_id]);
  const write = async (next: StockPart[]) => {
    const was = parts; setParts(next); setErr(null);
    try { await saveStockCard({ parts: next.map(p => ({ part_id: p.part_id, qty: p.qty })) }, card.card_id); } catch (e) { setParts(was); setErr(errText(e)); }
  };
  const add = (c: StockCard) => { setForm(null); void write([...(parts ?? []), { part_id: c.id, qty: 1, code: c.code, name: c.name, unit: c.unit }]); };
  const skip = useMemo(() => new Set([card.card_id, ...(parts ?? []).map(p => p.part_id)]), [card.card_id, parts]);
  const pool = useMemo(() => cards.filter(c => !c.is_set), [cards]);
  return (
    <div className="ml-2 pl-2 border-l-2 border-[#efe6d8] flex flex-col gap-1" data-stock-set-parts={card.code}>
      <div className="flex items-center gap-1.5"><span className="yago-label">In the set</span><span className="yago-hint">{parts === null ? 'loading…' : parts.length ? `${parts.length} part${parts.length === 1 ? '' : 's'}` : 'no parts yet — add what is in the box'}</span></div>
      {(parts ?? []).map(p => (
        <div key={p.part_id} className={STOCK_ROW} data-stock-part={p.code}>
          <span className="shrink-0 max-w-[62%] truncate text-[11px] font-semibold text-stone-800 tabular-nums" title={p.code}>{p.code}</span>
          <span className="min-w-0 flex-1 truncate text-[11px] text-stone-500" title={p.name}>{p.name}</span>
          <span className="shrink-0 text-[10.5px] text-stone-400">×</span>
          <StockQty value={p.qty} title={`How many in one set (${unitEn(p.unit)})`} onCommit={n => void write(parts!.map(x => (x.part_id === p.part_id ? { ...x, qty: n } : x)))} />
          <button type="button" className={STOCK_X} title="Take this part out of the set" onClick={e => { e.stopPropagation(); void write(parts!.filter(x => x.part_id !== p.part_id)); }}><X size={12} strokeWidth={2.2} /></button>
        </div>))}
      {form !== null ? <StockNewCard sheet={false} seed={form} onMade={add} onCancel={() => setForm(null)} />
        : <StockPicker cards={pool} skip={skip} onPick={add} onNew={setForm} placeholder="Add a part: code or name…" data="set-part" />}
      {err && <div className="text-[11px] text-red-600 px-1" role="alert">{err}</div>}
    </div>
  );
}
const PicParts = () => <svg viewBox="0 0 56 34" width={56} height={34} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" aria-hidden><rect x={4} y={12} width={12} height={12} rx={2} /><rect x={22} y={12} width={12} height={12} rx={2} /><rect x={40} y={12} width={12} height={12} rx={2} /></svg>;
const PicSet = () => <svg viewBox="0 0 56 34" width={56} height={34} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" aria-hidden><rect x={6} y={5} width={44} height={24} rx={3} /><rect x={12} y={13} width={8} height={8} rx={1.5} strokeWidth={1.2} /><rect x={24} y={13} width={8} height={8} rx={1.5} strokeWidth={1.2} /><rect x={36} y={13} width={8} height={8} rx={1.5} strokeWidth={1.2} /></svg>;

export function StockLink(props: { kind: LinkKind; id: string; /** kaydın adı: bağlantıda görünen ad ve "takım kodu adından" */ name: string; /** ray boyları (mm): satır bir boya bağlanabilir */ variants?: number[]; /** askı borusu / LED: adet metre başına da verilebilir */ metre?: boolean;
  /** kenar çubuğunun DIŞINDAKİ yuvalarda (Materials · Accessories · Handles): alan stillerini kendisi taşır */ host?: boolean }) {
  return props.host ? <div className="bone-skin yago-stock-host"><StockLinkBody {...props} /></div> : <StockLinkBody {...props} />;
}
function StockLinkBody({ kind, id, name, variants, metre }: { kind: LinkKind; id: string; name: string; variants?: number[]; metre?: boolean }) {
  const { cards, links, loaded, error } = useStock();
  useEffect(() => { void loadStock(); }, []);
  const rows = useMemo(() => stockLinksOf(links, kind, id).slice().sort((a, b) => a.ord - b.ord), [links, kind, id]);
  const sheets = kind === 'material';
  const [want, setWant] = useState<LinkMode | null>(null), [swap, setSwap] = useState<LinkMode | null>(null), [form, setForm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [setCode, setSetCode] = useState<string | null>(null);
  const [open, toggle] = useFold(`stock-${kind}`, false);
  const mode: LinkMode | null = sheets ? 'sheets' : rows[0]?.mode ?? want;
  const label = name.trim() || 'this item';
  const write = async (m: LinkMode, next: Array<{ card_id: string; qty?: number; variant?: string }>) => {
    setBusy(true); setErr(null);
    try { await putStockLink(kind, id, name.trim(), m, next); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const plain = rows.map(r => ({ card_id: r.card_id, qty: r.qty, variant: r.variant }));
  const add = (c: StockCard) => { setForm(null); if (mode) void write(mode, [...plain, { card_id: c.id, qty: 1, variant: metre && c.unit === 'mt' ? 'm' : '' }]); };
  const patch = (rowId: string, p: { qty?: number; variant?: string }) => { if (mode) void write(mode, rows.map(r => ({ card_id: r.card_id, qty: r.qty, variant: r.variant, ...(r.id === rowId ? p : {}) }))); };
  const drop = (rowId: string) => { if (mode) void write(mode, rows.filter(r => r.id !== rowId).map(r => ({ card_id: r.card_id, qty: r.qty, variant: r.variant }))); };
  const pickMode = (m: LinkMode) => { if (m === mode) return; if (rows.length) setSwap(m); else { setWant(m); setForm(null); setSetCode(null); } };
  /** Takım kartı aç + bağla: kod kaydın adından ya da boş (sunucu sıradaki kodu verir). */
  const makeSet = async () => {
    setBusy(true); setErr(null);
    // Bu adla açılmış kart zaten varsa (kütüphaneden toplu açılan) yenisi açılmaz: o kart takıma çevrilir.
    const code = (setCode ?? '').trim(), had = code ? cards.find(c => c.code === code && (c.is_set || c.name === name.trim())) : undefined;
    try { const c = had?.is_set ? had : await saveStockCard({ ...(had ? {} : { code: code || undefined, name: name.trim() || 'Set' }), is_set: true, kind: 'takim', unit: 'takım' }, had?.id); await putStockLink(kind, id, name.trim(), 'set', [...plain, { card_id: c.id, qty: 1, variant: '' }]); setSetCode(null); }
    catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const skip = useMemo(() => new Set(variants?.length ? [] : rows.map(r => r.card_id)), [rows, variants]);
  const pool = useMemo(() => (mode === 'set' ? cards.filter(c => c.is_set) : mode === 'sheets' ? [...cards.filter(c => c.kind === 'plaka'), ...cards.filter(c => c.kind !== 'plaka' && !c.is_set)] : cards.filter(c => !c.is_set)), [cards, mode]);
  const summary = !loaded ? (error ? 'not reachable' : 'loading…') : !rows.length ? 'not linked' : mode === 'set' ? `set ${rows.map(r => r.code).join(', ')}` : `${rows.length} ${sheets ? 'board' : 'part'}${rows.length === 1 ? '' : 's'}`;
  const sizeSel = (r: StockLinkRow) => variants?.length ? (
    <select value={r.variant} title="Which rail length this code is for" onClick={e => e.stopPropagation()} onChange={e => patch(r.id, { variant: e.target.value })} data-stock-size
      className="shrink-0 h-[22px] max-w-[84px] rounded-[5px] bg-[#f6f3ee] text-[11px] font-semibold text-stone-700 outline-none cursor-pointer px-1">
      <option value="">all lengths</option>{variants.map(v => <option key={v} value={String(v)}>{v} mm</option>)}
      {r.variant && !variants.includes(Number(r.variant)) && <option value={r.variant}>{r.variant} mm</option>}
    </select>) : metre ? (
    <select value={r.variant} title="Is the quantity for one metre of its length, or for one piece (end brackets, caps …)?" onClick={e => e.stopPropagation()} onChange={e => patch(r.id, { variant: e.target.value })} data-stock-size
      className="shrink-0 h-[22px] max-w-[84px] rounded-[5px] bg-[#f6f3ee] text-[11px] font-semibold text-stone-700 outline-none cursor-pointer px-1">
      <option value="m">per metre</option><option value="">per piece</option>
    </select>) : null;
  return (
    <div className="rounded-[10px] ring-1 ring-[#ddd6cc] bg-white shadow-[0_1px_2px_rgba(40,30,20,0.04)]" style={{ fontFamily: UI_FONT }} data-stock-link={kind} data-stock-mode={mode ?? ''} onClick={e => e.stopPropagation()}>
      <button type="button" aria-expanded={open} onClick={toggle} title="Stock cards of this item: what is bought and counted for it"
        className={`w-full flex items-center gap-2 pl-2.5 pr-2 h-[34px] bg-[#f1ede6] rounded-t-[10px] ${open ? 'border-b border-[#e3dcd1]' : 'rounded-b-[10px]'} text-left`}>
        <Package size={13} strokeWidth={1.9} className="shrink-0 text-stone-500" />
        <span className="yago-section" style={{ color: INK.soft }}>Stock</span>
        <span className={`min-w-0 flex-1 truncate text-[11px] ${rows.length ? 'text-stone-700 font-semibold' : 'text-stone-400'}`} data-stock-summary>{summary}</span>
        {busy && <span className="yago-hint shrink-0">saving…</span>}
        <ChevronRight size={13} strokeWidth={2.4} className={`shrink-0 text-stone-500 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <div className="p-1.5 flex flex-col gap-1.5">
          {!loaded ? <div className="yago-hint px-1">{error ? <>Stock cards could not be read: {error} <button type="button" className="underline" onClick={() => void loadStock(true)}>Try again</button></> : 'Reading the stock cards…'}</div> : <>
            {/* 1) SORU: ayrı parça kodları mı, tek takım kodu mu? (malzemede sorulmaz) */}
            {!sheets && (
              <div className="grid grid-cols-2 gap-1.5" data-stock-ask>
                {([['parts', 'Separate parts', 'each part has its own stock code', <PicParts key="p" />], ['set', 'One set', 'bought as a set under one code', <PicSet key="s" />]] as Array<[LinkMode, string, string, React.ReactNode]>).map(([m, t, sub, pic]) => (
                  <button key={m} type="button" aria-pressed={mode === m} onClick={() => pickMode(m)} data-stock-pick={m} title={`${t} — ${sub}`}
                    className={`rounded-[9px] px-2 py-1.5 flex items-center gap-2 text-left transition-colors ${mode === m ? 'bg-[#fff4ec] shadow-[0_0_0_1.5px_#ef8f50] text-[#c2410c]' : 'bg-white ring-1 ring-[#e3ddd4] hover:ring-[#c4bcb0] text-stone-500'}`}>
                    <span className="shrink-0">{pic}</span>
                    <span className="min-w-0"><span className={`block text-[12px] font-semibold ${mode === m ? 'text-[#c2410c]' : 'text-stone-800'}`}>{t}</span><span className="block text-[10.5px] leading-[1.3] text-stone-500">{sub}</span></span>
                  </button>))}
              </div>)}
            {swap && (
              <div className="flex items-center gap-1.5 rounded-[8px] bg-[#fef4f2] px-2 py-1.5 text-[11px] text-stone-700" role="alertdialog" data-stock-swap>
                <span className="min-w-0 flex-1">Switch to {swap === 'set' ? 'one set' : 'separate parts'}? The {rows.length} linked card{rows.length === 1 ? '' : 's'} will be unlinked.</span>
                <button type="button" className="yago-btn yago-btn-secondary !h-[24px]" onClick={() => setSwap(null)}>Keep</button>
                <button type="button" className="yago-btn yago-btn-danger !h-[24px]" onClick={() => { const m = swap; setSwap(null); setWant(m); setForm(null); setSetCode(null); void write(m, []); }} data-stock-swap-yes>Switch</button>
              </div>)}
            {!mode && <div className="yago-hint px-1">How do you buy {label}? Pick one — then link the stock cards.</div>}

            {/* 2) AYRI PARÇALAR / PLAKALAR */}
            {(mode === 'parts' || mode === 'sheets') && <>
              {rows.map(r => (
                <div key={r.id} className={STOCK_ROW} data-stock-row={r.code}>
                  <span className="shrink-0 max-w-[62%] truncate text-[11px] font-semibold text-stone-800 tabular-nums" title={r.code}>{r.code}</span>
                  {sheets && sheetTxt(r) && <span className="shrink-0 text-[11px] font-medium text-stone-700 tabular-nums">{sheetTxt(r)}</span>}
                  <span className="min-w-0 flex-1 truncate text-[11px] text-stone-500" title={r.name}>{r.name}</span>
                  {sizeSel(r)}
                  {!sheets && <><span className="shrink-0 text-[10.5px] text-stone-400">×</span>
                    <StockQty value={r.qty} data={r.code} title={`How many for ${r.variant === 'm' ? 'one metre' : LINK_USE[kind]} (${unitEn(r.unit)})`} onCommit={n => patch(r.id, { qty: n })} /></>}
                  <button type="button" className={STOCK_X} title="Unlink this card (the card itself stays)" onClick={() => drop(r.id)} data-stock-unlink><X size={12} strokeWidth={2.2} /></button>
                </div>))}
              {form !== null ? <StockNewCard sheet={sheets} metre={metre} seed={form || (sheets ? name.trim() : '')} onMade={add} onCancel={() => setForm(null)} />
                : <StockPicker cards={pool} skip={skip} onPick={add} onNew={setForm} placeholder={sheets ? 'Link a board card: code or name…' : 'Link a part: code or name…'} data={mode} />}
              {sheets && <div className="yago-hint px-1">Link every board size and thickness this material is bought in. A panel uses the card of its own thickness.</div>}
            </>}

            {/* 3) TAKIM: kod addan / yeni kod → takım kartı → içindeki alt parçalar */}
            {mode === 'set' && <>
              {rows.map(r => (
                <div key={r.id} className="flex flex-col gap-1" data-stock-set={r.code}>
                  <div className={`${STOCK_ROW} is-accent`}>
                    <Package size={12} strokeWidth={2} className="shrink-0 text-[#c2410c]" />
                    <span className="shrink-0 max-w-[62%] truncate text-[11px] font-bold text-stone-900 tabular-nums" title={r.code}>{r.code}</span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-stone-500" title={r.name}>{r.name}</span>
                    {sizeSel(r)}
                    <button type="button" className={STOCK_X} title="Unlink this set (the set card itself stays)" onClick={() => drop(r.id)} data-stock-unlink><X size={12} strokeWidth={2.2} /></button>
                  </div>
                  <StockSetParts card={r} cards={cards} />
                </div>))}
              {(!rows.length || setCode !== null) ? (
                <div className="rounded-[9px] bg-[#fbfaf7] ring-1 ring-[#e9e2d8] p-1.5 flex flex-col gap-1" data-stock-set-new>
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="yago-label mr-1">Set code</span>
                    <button type="button" className={STOCK_CHIP(setCode !== null && setCode !== '')} onClick={() => setSetCode(stockCodeFromName(name) || '')} title="Use the name of this item as the set code" data-stock-code="name">From the name</button>
                    <button type="button" className={STOCK_CHIP(setCode === '')} onClick={() => setSetCode('')} title="Give the next free set code (TK-0001 …), or type your own" data-stock-code="new">New code</button>
                  </div>
                  {setCode !== null && <>
                    <label className={STOCK_ROW} title="The stock code of the set — change it if you like">
                      <span className="yago-label shrink-0">Code</span>
                      <input type="text" value={setCode} placeholder="automatic (TK-0001 …)" spellCheck={false} onChange={e => setSetCode(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void makeSet(); }}
                        className="yago-field yago-field-text" style={{ flex: 1, minWidth: 0, width: 'auto', textAlign: 'left' }} data-stock-set-code />
                    </label>
                    <div className="flex items-center justify-end gap-1">
                      {rows.length > 0 && <button type="button" className="yago-btn yago-btn-secondary !h-[26px]" onClick={() => setSetCode(null)}>Cancel</button>}
                      <button type="button" className={`yago-btn yago-btn-primary !h-[26px]${busy ? ' is-off' : ''}`} disabled={busy} onClick={() => void makeSet()} data-stock-set-make>Open the set card</button>
                    </div>
                  </>}
                  <StockPicker cards={pool} skip={skip} onPick={add} onNew={s => setSetCode(s || '')} placeholder="…or link a set card you already have" data="set" />
                </div>
              ) : variants?.length ? <button type="button" className="self-start yago-btn yago-btn-secondary !h-[26px] gap-1" onClick={() => setSetCode('')} title="Another set card — for example for another rail length" data-stock-set-more><Plus size={12} strokeWidth={2.2} />Another set</button> : null}
            </>}
            {err && <div className="text-[11px] text-red-600 px-1" role="alert" data-stock-error>{err}</div>}
          </>}
        </div>)}
    </div>
  );
}

export const SidebarRail: React.FC<{ activeTab: SidebarTab; hasShape: boolean }> = ({ activeTab, hasShape }) => {
  const s = useStoreFields('showFaceRoles', 'setShowFaceRoles', 'accessoryCategory', 'setAccessoryCategory', 'raycastMode', 'setRaycastMode', 'volumePickMode', 'setVolumePickMode', 'volumePickGroupId', 'volumePickAdjustable', 'doorPickMode',
    'setDoorPickMode', 'backPickMode', 'setBackPickMode', 'plinthPickMode', 'setPlinthPickMode', 'quickBodyMode', 'setQuickBodyMode',
    'selectedShapeId', 'shapes', 'virtualFaces', 'volumePickBay', 'bayDraft', 'setBayDraft', 'splitTool', 'setSplitTool');
  const sel = shapeById(s.selectedShapeId, s.shapes);
  // Hızlı gövde yerleşmişse düğme pasif: paneller listedeki Body satırından düzenlenir; hepsi silinince yeniden etkin.
  const bodyPlaced = !!sel && s.virtualFaces.some(f => f.shapeId === sel.id && !!f.quickBody);
  const toggle = (on: boolean, set: (b: boolean) => void) => ({ active: on, onClick: () => set(!on) });
  // Vertex / Subtract / Fillet düğmeleri kaldırıldı (Goker, 27 Kas 2026): gövdenin biçimi Drawing kipinde (Shape / Cut, radüs) verilir.
  const params: RailSpec[] = [
    { key: 'roles', group: 'Faces', label: 'Face\nroles', icon: 'face-roles', active: s.showFaceRoles, onClick: () => s.setShowFaceRoles(!s.showFaceRoles),
      title: 'Show the role of every face on the body (front, rear, left, right, top, bottom, column / beam) — click a face or its label in the 3D view to change it. Panel edges, edge banding and connectors follow these roles' },
    { key: 'param', group: 'Data', label: 'Param', icon: 'param-add', title: 'Add a custom parameter', onClick: () => railActions.addCustomParameter?.() },
  ];
  // Raf aracı ikiye ayrıldı (Goker, 12 Ara 2026): Shelf = sabit raflar · Adjustable shelf = hareketli raf (pim deliği sırası şeritte).
  const vp = (m: 'shelf' | 'divider', adj = false) => s.volumePickMode === m && !s.volumePickGroupId && s.volumePickAdjustable === adj && !s.volumePickBay;
  // İç çekmece bölmesi (hacimden çekmece): hacim seçimi (dikme kipinde, `volumePickBay`) → sihirbaz (`bayDraft`).
  const bayOn = (s.volumePickMode === 'divider' && s.volumePickBay) || !!s.bayDraft;
  const volume = (m: 'shelf' | 'divider', adj = false) => ({ active: vp(m, adj), onClick: () => s.setVolumePickMode(vp(m, adj) ? null : m, null, adj) });
  const panels: RailSpec[] = [
    { key: 'body', group: 'Carcass', label: 'Body', icon: 'body', ...toggle(s.quickBodyMode, s.setQuickBodyMode), disabled: bodyPlaced,
      title: bodyPlaced ? 'Body panels are already placed — open the Body row at the top of the list to revise them, or delete them to place again'
        : 'Quick body: corner joints, base (plain / legs / plinth) and back panel placed in one step' },
    { key: 'panel', label: 'Panel', icon: 'panel', title: 'Body panel: click a body face in the 3D view', ...toggle(s.raycastMode, s.setRaycastMode) },
    { key: 'shelf', group: 'Interior', label: 'Shelf', icon: 'shelf', title: 'Fixed shelf: click inside a cavity in the 3D view', ...volume('shelf') },
    { key: 'shelf-adj', label: 'Adjustable\nshelf', icon: 'shelf-adj', ...volume('shelf', true),
      title: 'Adjustable shelf: click inside a cavity — it rests on shelf pins (Movable connectors); choose the extra pin holes above / below on the left' },
    { key: 'divider', label: 'Divider', icon: 'divider', title: 'Click inside a cavity in the 3D view', ...volume('divider') },
    { key: 'bay', label: 'Inner\ndrawers', icon: 'drawer-box', active: bayOn,
      onClick: () => { if (bayOn) { s.setBayDraft(null); s.setVolumePickMode(null); } else s.setVolumePickMode('divider', null, false, true); },
      title: 'Drawers inside a volume behind a hinged door: click the volume, then choose how the hinge is cleared (upright, both sides or an extra cabinet), the filler and the number of drawers' },
    // "Door" değil: aynı araç çekmece kapaklarını ve boş bölmeleri de yerleştirir (Goker, 10 Ara 2026)
    { key: 'door', group: 'Covers', label: 'Doors &\ndrawers', icon: 'door', ...toggle(s.doorPickMode, s.setDoorPickMode),
      title: 'click a body face, then divide it and choose a door, a drawer or nothing for each piece (mark door references on panels first to bound it)' },
    { key: 'back', label: 'Back', icon: 'back', ...toggle(s.backPickMode, s.setBackPickMode),
      title: 'Back panel: mark back references on panels, then click the body — each click cycles the candidates, largest first' },
    { key: 'plinth', group: 'Base', label: 'Plinth', icon: 'plinth', ...toggle(s.plinthPickMode, s.setPlinthPickMode),
      title: 'Plinth leg set: click the body — the volume under the bottom panel / below the body is highlighted, click cycles, right-click places' },
    // Sonradan bölme / birleştirme (Goker, 31 Ara 2026: "edit modunun assembly kısmındaki soldaki düğmelerde olsun, çekmecenin falan en altında").
    { key: 'split', group: 'Pieces', label: 'Split', icon: 'panel-split', active: s.splitTool === 'split', onClick: () => s.setSplitTool(s.splitTool === 'split' ? null : 'split'),
      title: 'Split a panel in two: point at the panel near the edge you want to divide — a line follows the pointer (along the bend on a bent panel) — click, type the size, Enter' },
    { key: 'union', label: 'Union', icon: 'panel-union', active: s.splitTool === 'union', onClick: () => s.setSplitTool(s.splitTool === 'union' ? null : 'union'),
      title: 'Join two pieces of a split panel back into one: click one piece, then the piece next to it' },
    // Sonradan bükme (Goker, 31 Ara 2026: "panel bölme ve union ardına panel bükme olsun").
    { key: 'bend', label: 'Bend', icon: 'panel-bend', active: s.splitTool === 'bend', onClick: () => s.setSplitTool(s.splitTool === 'bend' ? null : 'bend'),
      title: 'Bend a panel: click the panel, click the place to bend, then pull it — type the size or click a corner in the scene. On a bent panel click another place to bend it there too. Draw opens the panel in Sketch to draw the bend' },
  ];
  // Aksesuar: kategori raydan seçilir (panelde ayrıca tip seçimi yok); kütüphane gövdeden bağımsız → şekil seçili olmasa da etkin.
  const accessories: RailSpec[] = [
    // Ayak: donanımın kendisi (temsili ayak ya da kendi modeli + PANELDEKİ delikler) · dizilim AYRI kayıt (kaç ayak, kenarlardan mesafe) — ikisi bağımsız seçilir.
    { key: 'acc-legs', group: 'Hardware', label: 'Legs', icon: 'legs', title: 'the leg itself: a representative leg or your own DWG model, and its holes in the panel — the starred leg comes by itself', active: s.accessoryCategory === 'legs', onClick: () => s.setAccessoryCategory('legs') },
    { key: 'acc-leg-layouts', label: 'Leg\nlayout', icon: 'leg-layout', title: 'where the legs stand: how many legs and how far from the side, the front and the rear — kept apart from the leg itself; the starred layout comes by itself', active: s.accessoryCategory === 'legLayouts', onClick: () => s.setAccessoryCategory('legLayouts') },
    { key: 'acc-connectors', label: 'Connector', icon: 'connector', title: 'the connector itself: holes, drawn operations and a 3D model on a two-panel joint', active: s.accessoryCategory === 'connectors', onClick: () => s.setAccessoryCategory('connectors') },
    // Çekmece: kasa (kendi sade sahnesinde kurulur) + ray (sonraki aşama).
    { key: 'acc-drawer-box', group: 'Drawers', label: 'Drawer\nbox', icon: 'drawer-box', title: 'build a drawer box in its own simple scene: left and right side, front, back and bottom (nailed or grooved) — wood or metal', active: s.accessoryCategory === 'drawerBoxes', onClick: () => s.setAccessoryCategory('drawerBoxes') },
    { key: 'acc-drawer-rail', label: 'Drawer\nrails', icon: 'drawer-rail', title: 'the rail itself: lengths, how the drawer box sits on it, panel thicknesses, the screw holes on the rail — wood box or metal sides', active: s.accessoryCategory === 'rails', onClick: () => s.setAccessoryCategory('rails') },
    // Menteşe: menteşenin kendisi (kapak + gövde delikleri) · setler (hangi kapağa hangi menteşe, kaç tane, hangileri frenli; varsayılan set kapakla gelir).
    { key: 'acc-hinges', group: 'Hinges', label: 'Hinges', icon: 'hinge', title: 'the hinge itself: full / half overlay, inset, blind corner, bi-fold, wide angle, angled — its cup and screw holes in the door and the mounting-plate holes in the cabinet', active: s.accessoryCategory === 'hinges', onClick: () => s.setAccessoryCategory('hinges') },
    { key: 'acc-hinge-sets', label: 'Hinge\nsets', icon: 'hinge-set', title: 'hinge sets: which hinge on which door, how many by door height, which ones are soft-close — the starred set comes with every new door', active: s.accessoryCategory === 'hingeSets', onClick: () => s.setAccessoryCategory('hingeSets') },
    // Kalkar kapak mekanizmaları: katlanarak kalkar · piston / makas · tek kalkar (yıldızlı olan o tip kapakla kendiliğinden gelir).
    { key: 'acc-lifts', label: 'Lift\nsystems', icon: 'lift', title: 'lift systems for lift-up and bi-fold doors: bi-fold lift, piston / scissor stay, lift mechanism — the holes in the side panel and in the doors, hinges, how many by door width', active: s.accessoryCategory === 'lifts', onClick: () => s.setAccessoryCategory('lifts') },
    // Askı aparatları: dolabı duvara asan aparat — iç (arkalığın önünde, arkalık kertilir) · dış / gizli (arkalığın arkasında, arkalığa delik).
    { key: 'acc-hangers', group: 'Hanging', label: 'Hangers', icon: 'hanger', title: 'cabinet hangers for wall units: inside hanger (in front of the back panel, notch in the back) or concealed hanger (behind the back panel, adjusting holes) — the holes in the side panel, the notch or holes in the back panel; the starred hanger comes by itself when a cabinet is hung', active: s.accessoryCategory === 'hangers', onClick: () => s.setAccessoryCategory('hangers') },
    { key: 'acc-layouts', group: 'Rules', label: 'Connector\nlayout', icon: 'connector-layout', title: 'where connectors sit along a joint — four rules, per joint-length range, several connectors in one layout', active: s.accessoryCategory === 'layouts', onClick: () => s.setAccessoryCategory('layouts') },
    { key: 'acc-types', label: 'Panel\nrules', icon: 'connector-rules', title: 'per panel role, on the panel itself: which edges get an edge band (and how thick) and which get connectors (fixed / movable, on which face) — duplicate a role for a variant; joints stay raw', active: s.accessoryCategory === 'panelTypes', onClick: () => s.setAccessoryCategory('panelTypes') },
    { key: 'acc-layers', group: 'Library', label: 'Layers', icon: 'layers', title: 'Accessory layers — shared by every accessory part (name + colour)', active: s.accessoryCategory === 'layers', onClick: () => s.setAccessoryCategory('layers') },
  ];
  // Yalnız ETKİN sekmenin araçları çizilir (pasif / soluk grup yok).
  const group = (list: RailSpec[], tab: SidebarTab, needShape = true) =>
    activeTab === tab ? list.map(({ key, disabled, group: cap, ...t }, i) => (
      <React.Fragment key={key}>
        {cap && <RailCap label={cap} first={i === 0} />}
        <RailTool {...t} passive={(needShape && !hasShape) || !!disabled} />
      </React.Fragment>
    )) : null;
  const active = (activeTab === 'parameters' ? params : activeTab === 'assembly' ? panels : accessories).find(t => t.active)?.key ?? '';
  return (
    <RailScroller watch={`${activeTab}:${active}`}>
      {group(params, 'parameters')}
      {group(panels, 'assembly')}
      {group(accessories, 'accessories', false)}
    </RailScroller>
  );
};

/* ───────── İKONLAR ─────────
   Tüm düğme ikonları src/cad/icons/<ad>.svg dosyalarıdır (24 birimlik ızgara, stroke="currentColor"); derlemede metin olarak gömülür —
   ağ isteği yok, eksik dosyada boş düğme yok. Çizgi kalınlığı ekran pikseline göre (--sw) hesaplanır: her boyutta aynı ince/kalın denge.
   SVG içi sınıflar: b = kalın, t = ince, r = kırmızı (kritik / yıkıcı), o = turuncu (ekleme); .mute (pasif düğme) renkleri siyaha indirir. */
export type IconName =
  | 'accessories' | 'add-box' | 'area' | 'assembly' | 'back' | 'body' | 'cam-persp' | 'caret' | 'catalog' | 'check' | 'chevron-right'
  | 'close' | 'connector' | 'connector-layout' | 'connector-rules' | 'copy' | 'cut' | 'cutlist' | 'cylinder' | 'delete' | 'dim-angular'
  | 'dim-distance' | 'dim-hole' | 'dim-linear' | 'divider' | 'door' | 'drawer-box' | 'drawer-rail' | 'draw-arc-3p' | 'draw-arc-cont' | 'draw-arc-csa' | 'draw-arc-cse'
  | 'draw-arc-csl' | 'draw-arc-sca' | 'draw-arc-sce' | 'draw-arc-scl' | 'draw-arc-sea' | 'draw-arc-sed' | 'draw-arc-ser' | 'draw-arraypath'
  | 'draw-arraypolar' | 'draw-arrayrect' | 'draw-auto' | 'draw-chamfer' | 'draw-circle' | 'draw-circle-2p' | 'draw-circle-3p' | 'draw-circle-cd'
  | 'draw-circle-ttr' | 'draw-circle-ttt' | 'draw-copy' | 'draw-drawing' | 'draw-dyn' | 'draw-ellipse' | 'draw-ellipse-arc'
  | 'draw-ellipse-axis' | 'draw-erase' | 'draw-explode' | 'draw-extend' | 'draw-face' | 'draw-fillet' | 'draw-join' | 'draw-line' | 'draw-mirror'
  | 'draw-move' | 'draw-offset' | 'draw-pline' | 'draw-poly' | 'draw-poly-c' | 'draw-poly-e' | 'draw-rect'
  | 'draw-rect-cen' | 'draw-rect-rot' | 'draw-rotate' | 'draw-scale' | 'draw-solo' | 'draw-stretch'
  | 'draw-trim' | 'edge-band' | 'exit' | 'export' | 'eye' | 'face-roles' | 'file-new' | 'float' | 'fullscreen' | 'grid' | 'grip' | 'help' | 'import'
  | 'handle' | 'hanger' | 'hinge' | 'hinge-set' | 'layers' | 'layout' | 'leg-layout' | 'legs' | 'lift' | 'light' | 'material' | 'monitor' | 'move' | 'move-p2p' | 'open' | 'ortho' | 'outlines' | 'panel'
  | 'panel-bend' | 'panel-split' | 'panel-union' | 'param-add' | 'params' | 'paste' | 'pin' | 'plinth' | 'polar' | 'redo' | 'report' | 'rotate' | 'ruler' | 'save' | 'save-as' | 'scale' | 'search'
  | 'select' | 'select-body' | 'select-panel' | 'settings' | 'shelf' | 'shelf-adj' | 'snap' | 'snap-center' | 'snap-endpoint' | 'snap-intersection'
  | 'snap-midpoint' | 'snap-nearest' | 'snap-perpendicular' | 'snap-quadrant' | 'snap-tangent' | 'undo' | 'unpin'
  | 'space' | 'space-wall' | 'space-column' | 'space-beam' | 'space-door' | 'space-window' | 'space-ledge' | 'space-niche' | 'space-split' | 'space-top' | 'space-tile'
  | 'view-solid' | 'view-wireframe' | 'view-xray' | 'view-render' | 'window';
// Tek modül olarak gelir (vite.config.ts › yago-icons): her ikon ayrı dosya isteği olsaydı geliştirme sunucusunda açılışa 160'tan çok istek eklerdi.
const ICON_FILES: Record<string, string> = iconFiles;
const ICON_SRC: Record<string, { svg: string; vb: number }> = {};
for (const [path, svg] of Object.entries(ICON_FILES)) {
  ICON_SRC[path.slice(path.lastIndexOf('/') + 1, -4)] = { svg, vb: Number(/viewBox="0 0 ([\d.]+)/.exec(svg)?.[1] ?? 24) };
}
/* Hover animasyonları: SVG içindeki <g class="a a-<ad>"> katmanı, düğmenin üzerine gelince BİR KEZ oynar (dönen dişli, açılan kapak,
   yerine inen raf, kendini çizen çizgi …). Merkez varsayılan 12,12; dosyada style="transform-origin:…" ile değişir. Pasif düğmede ve
   "hareketi azalt" ayarında oynamaz. */
const ICON_ANIM: Record<string, string> = {
  pop: '45%{transform:scale(1.32)}', breathe: '45%{transform:scale(1.1)}', pulse: '45%{transform:scale(1.14)}',
  dip: '45%{transform:translateY(1.6px)}', lift: '45%{transform:translateY(-2px)}',
  nl: '45%{transform:translateX(-2px)}', nr: '45%{transform:translateX(2.2px)}', nu: '45%{transform:translateY(-2.2px)}', nd: '45%{transform:translateY(2.2px)}',
  nul: '45%{transform:translate(-1.6px,-1.6px)}', nur: '45%{transform:translate(1.6px,-1.6px)}',
  ndl: '45%{transform:translate(-1.6px,1.6px)}', ndr: '45%{transform:translate(1.6px,1.6px)}',
  back: '45%{transform:rotate(-26deg)}', fwd: '45%{transform:rotate(26deg)}',
  spin: 'to{transform:rotate(360deg)}', spin90: 'to{transform:rotate(90deg)}', spin180: 'to{transform:rotate(180deg)}',
  tilt: '30%{transform:rotate(-11deg)}70%{transform:rotate(8deg)}', swing: '45%{transform:rotate(-16deg)}', sweep: '45%{transform:rotate(-38deg)}',
  turn: '50%{transform:scaleX(.5)}', door: '45%{transform:scaleX(.42)}', fold: '45%{transform:scaleX(.2)}',
  snipl: '50%{transform:rotate(-13deg)}', snipr: '50%{transform:rotate(13deg)}', lid: '45%{transform:rotate(14deg) translateY(-.6px)}',
  flap: '45%{transform:rotate(-9deg)}', look: '30%{transform:translateX(-1.8px)}70%{transform:translateX(1.8px)}',
  write: '25%{transform:translate(-1.2px,1.2px)}50%{transform:translate(1px,-.6px)}75%{transform:translate(-.8px,1px)}',
  rub: '20%{transform:translate(-1.6px,1.6px)}40%{transform:translate(1.6px,-1.6px)}60%{transform:translate(-1.6px,1.6px)}80%{transform:translate(1.6px,-1.6px)}',
  tap: '40%{transform:scale(.82)}', slide: '35%{transform:translateX(4px)}75%{transform:translateX(-1.5px)}',
  slidel: '35%{transform:translateX(-4px)}75%{transform:translateX(1.5px)}', tape: '45%{transform:translateX(3px)}',
  p2p: '50%{transform:translate(12.5px,-12.5px)}', grow2: '50%{transform:scale(2.15)}',
  px: '45%{transform:scaleX(1.18)}', py: '45%{transform:scaleY(1.18)}',
  growx: 'from{transform:scaleX(.1)}', growy: 'from{transform:scaleY(.1)}', flipin: 'from{transform:scaleX(0)}', popin: 'from{transform:scale(0)}',
  inl: 'from{transform:translateX(-5px);opacity:0}', inr: 'from{transform:translateX(5px);opacity:0}',
  int: 'from{transform:translateY(-5px);opacity:0}', inb: 'from{transform:translateY(5px);opacity:0}',
  intr: 'from{transform:translate(4px,-4px);opacity:0}', fromdl: 'from{transform:translate(-10px,10px);opacity:.25}',
  fromul: 'from{transform:translate(-6px,-6px);opacity:.25}', rotin: 'from{transform:rotate(50deg)}', fadein: 'from{opacity:0}',
  flick: '50%{transform:translateX(2.5px);opacity:.15}', blink: '35%{opacity:.08}', flash: '50%{opacity:1}',
  march: 'to{stroke-dashoffset:-8}', draw: 'from{stroke-dasharray:1 1;stroke-dashoffset:1}to{stroke-dasharray:1 1;stroke-dashoffset:0}',
};
const ICON_HOVER = ':is(button:not(:disabled),[role="button"]):hover .yi';
const ICON_CSS = `
  .yi{display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;line-height:0}
  .yi svg{width:100%;height:100%;display:block;overflow:visible;stroke-width:var(--sw,1.5)}
  .yi .b{stroke-width:calc(var(--sw,1.5)*1.5)}
  .yi .t{stroke-width:calc(var(--sw,1.5)*0.62)}
  .yi.mute .r,.yi.mute .o{stroke:currentColor}
  .yi.mute .r[fill]{fill:currentColor}
  .yi .a{transform-box:view-box;transform-origin:12px 12px}
  .yi .a-flash{opacity:0}
  @media (prefers-reduced-motion:no-preference){
    ${ICON_HOVER} .a{animation-duration:.62s;animation-timing-function:cubic-bezier(.4,0,.2,1);animation-fill-mode:backwards}
    ${ICON_HOVER} :is(.a-spin,.a-spin180){animation-duration:.85s}
    ${ICON_HOVER} :is(.a-draw,.a-march){animation-duration:.7s;animation-timing-function:ease-out}
    ${ICON_HOVER} :is(.a-rub,.a-write,.a-look,.a-tilt){animation-duration:.75s}
${Object.entries(ICON_ANIM).map(([k, f]) => `    @keyframes yi-${k}{${f}} ${ICON_HOVER} .a-${k}{animation-name:yi-${k}}`).join('\n')}
  }
`;
if (typeof document !== 'undefined') {
  const el = document.getElementById('yago-icon-css') ?? Object.assign(document.createElement('style'), { id: 'yago-icon-css' });
  el.textContent = ICON_CSS;   // HMR'de güncel kalsın
  if (!el.parentNode) document.head.appendChild(el);
}
/** Ekranda hedef çizgi kalınlığı (px): küçük ikonda biraz incelir, büyükte dolgunlaşır. */
const iconStrokePx = (size: number) => (size >= 28 ? 1.7 : size >= 22 ? 1.6 : size >= 16 ? 1.45 : 1.3);
interface IconProps {
  name: IconName; size?: number; className?: string; style?: React.CSSProperties;
  /** Çizgi kalınlığı, ekran pikseli. */ stroke?: number; /** Pasif: kırmızı / turuncu vurgular da siyaha döner. */ muted?: boolean; color?: string;
}
export const Icon: React.FC<IconProps> = ({ name, size = 16, className = '', style, stroke, muted = false, color }) => {
  const src = ICON_SRC[name];
  const sw = ((stroke ?? iconStrokePx(size)) * (src?.vb ?? 24)) / size;
  // SVG içeriği derlemeye gömülü yerel dosyalardan gelir (src/icons) — enjeksiyon güvenli.
  return (
    <span role="img" aria-label={name} className={`yi${muted ? ' mute' : ''}${className ? ` ${className}` : ''}`} dangerouslySetInnerHTML={{ __html: src?.svg ?? '' }}
      style={{ width: size, height: size, color, ['--sw' as string]: sw.toFixed(3), ...style }} />
  );
};

const ICON_BTN = 'flex items-center justify-center rounded transition-all duration-150 outline-none'
  + ' focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-stone-400 active:scale-95';
interface IconButtonProps {
  icon: IconName; title: string; onClick?: () => void; disabled?: boolean; className?: string; size?: number; iconSize?: number; tone?: 'default' | 'exit';
}
/** İkon düğmesi: ikon düğme alanını doldurur (30 px düğmede 26 px ikon). */
export const IconButton: React.FC<IconButtonProps> = ({ icon, title, onClick, disabled = false, className = '', size = 30, iconSize, tone }) => {
  const toneCls = tone === 'exit' ? 'text-stone-800 hover:bg-red-50' : 'text-stone-800 hover:bg-stone-100 hover:text-black';
  return (
    <button onClick={onClick} disabled={disabled} style={{ width: size, height: size }} title={title}
      className={`${ICON_BTN} ${toneCls} ${disabled ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'} ${className}`}>
      <Icon name={icon} size={iconSize ?? size - 4} muted={disabled} />
    </button>
  );
};
/** Açık/kapalı ikon düğmesi — IconButton ile aynı ölçü; açıkken açık turuncu zemin + turuncu ikon. */
type ToggleIconButtonProps = { active: boolean; onClick: () => void; title: string; icon: IconName; size?: number };
export const ToggleIconButton: React.FC<ToggleIconButtonProps> = ({ active, onClick, title, icon, size = 30 }) => (
  <button onClick={onClick} title={title} aria-pressed={active} style={{ width: size, height: size }}
    className={`${ICON_BTN} cursor-pointer ${active
      ? 'bg-[#fff1e6] text-[#ea580c] shadow-[inset_0_0_0_1px_rgba(234,88,12,0.28)]' : 'text-stone-800 hover:bg-stone-100 hover:text-black'}`}>
    <Icon name={icon} size={size - 4} />
  </button>
);
type PresetProps = Omit<IconButtonProps, 'icon' | 'title'>;
const preset = (icon: IconName, title: string): React.FC<PresetProps> => (props) => <IconButton icon={icon} title={title} {...props} />;
export const AddBoxButton = preset('add-box', 'Add Box (B)');

const STATUS_BAR: React.CSSProperties = {
  bottom: 0, height: '26px', display: 'flex', alignItems: 'center', padding: '0 14px', gap: '10px', background: TOKENS.bg,
  borderTop: `1px solid ${TOKENS.border}`, borderBottom: `1px solid ${TOKENS.border}`, boxShadow: TOKENS.topShine, fontFamily: UI_FONT, overflow: 'hidden',
};
const READY_DOT: React.CSSProperties = {
  width: '6px', height: '6px', borderRadius: '50%', background: '#10b981', boxShadow: '0 0 0 2.5px rgba(16,185,129,0.18),0 0 4px rgba(16,185,129,0.4)',
};

/** KOMUT RENGİ: bir komut / araç sürerken durum çubuğu boydan boya bu renge döner (yazılar beyaz) — "şu an komuttasın" tek bakışta okunur. */
const SB_CMD = '#d9540a';
/* ───────── DURUM ÇUBUĞU = İLERLEME ÇUBUĞU ─────────
   Motor uzun bir üretimdeyken (store.engineBusy; iş takibi PanelEngine'de) durum çubuğunun KENDİSİ ilerleme çubuğuna döner: arka planı
   soldan sağa açık turuncuyla dolar (alt kenarında ince turuncu çizgi), solda işin adı · süren panel · yüzde · geçen / kalan süre.
   Ana iş parçacığı OCC ile doluyken de akması için dolgu ve nabız yalnız transform / opacity ile hareket eder (tarayıcı bunları ayrı iş
   parçacığında sürdürür); dolgu her adımda, adımın tahmini süresi boyunca adım sonundaki orana kayar. */
const BUSY_CSS = `
@keyframes yagoBusyPulse{0%,100%{transform:scale(.7);opacity:.45}50%{transform:scale(1);opacity:1}}
.yago-sb-fill{position:absolute;left:0;top:0;bottom:0;width:100%;transform-origin:0 50%;pointer-events:none;will-change:transform;
  background:linear-gradient(90deg,rgba(234,88,12,.05),rgba(234,88,12,.13));border-bottom:2px solid #ea580c;transition-property:transform,opacity;transition-timing-function:linear}
.yago-sb-dot{width:7px;height:7px;border-radius:50%;background:#ea580c;will-change:transform,opacity;animation:yagoBusyPulse 1.1s ease-in-out infinite}
html.yago-busy-lock,html.yago-busy-lock *{cursor:progress!important}
.yago-sb-cmd{position:absolute;left:0;right:0;top:-1px;bottom:-1px;z-index:-1;pointer-events:none;background:${SB_CMD};
  box-shadow:inset 0 1px 0 rgba(255,255,255,0.20),inset 0 -1px 0 rgba(124,45,18,0.22);transition:opacity .24s ease}
`;
const fmtSeconds = (ms: number) => (ms < 9950 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`);
/** Durum çubuğunun meşgul görünümü: dolgu katmanı + soldaki iş bilgisi. Kapanırken son durum kısa süre kalır (dolgu söner). */
function useBusyView() {
  const busy = useAppStore(s => s.engineBusy);
  const [view, setView] = useState(busy);
  const [, tick] = useState(0);
  useEffect(() => {
    if (busy) { setView(busy); return; }
    const t = setTimeout(() => setView(null), 260);
    return () => clearTimeout(t);
  }, [busy]);
  // Geçen süre: iş parçacığı boş kaldıkça tazelenir (motor adımları zaten her çizimde yeni durum yazar).
  useEffect(() => { if (!busy) return; const t = setInterval(() => tick(n => n + 1), 200); return () => clearInterval(t); }, [!!busy]);   // eslint-disable-line react-hooks/exhaustive-deps
  return { busy, view };
}
function BusyStatus({ view, live }: { view: NonNullable<ReturnType<typeof useAppStore.getState>['engineBusy']>; live: boolean }) {
  const elapsed = Math.max(0, Date.now() - view.startedAt), pct = Math.round(view.frac * 100);
  const left = pct >= 100 ? 'done' : view.etaMs == null ? 'estimating…' : view.etaMs < 700 ? 'almost done' : `about ${fmtSeconds(view.etaMs)} left`;
  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }} role="status" aria-live="polite" aria-busy={live}>
      <span className="yago-sb-dot" style={{ flexShrink: 0 }} />
      <span style={{ color: '#c2410c', fontSize: '11px', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', whiteSpace: 'nowrap', flexShrink: 0 }}>{view.title}</span>
      <span style={{ color: '#57534e', fontSize: '11.5px', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{view.detail || 'Preparing'}</span>
      <VSep />
      <span style={{ color: '#1c1917', fontSize: '12px', fontWeight: 650, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{pct}<span style={{ color: '#a39b91', fontSize: '10.5px', marginLeft: 1 }}>%</span></span>
      <span style={{ color: '#8a8378', fontSize: '11px', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', flexShrink: 0 }}>{fmtSeconds(elapsed)} · {left}</span>
    </div>
  );
}

/* ───────── DURUM ÇUBUĞU = YÖNLENDİRİCİ ─────────
   Bir araç / kip açıkken durum çubuğunun sol tarafı genel bilgiyi (Objects · Selected · Position) bırakır ve yol gösterir:
   araç adı + tip · numaralı adımlar (bitti ✓ · şimdi · sıradaki) · şimdi ne yapılacağı · sağda tuş ipuçları.
   Sahne araçları (Extrude · Volume · Plinth set / Move / Rotate) yönergeyi kendileri yayınlar (store.sceneExStatus, Scene `useStatusGuide`); yerleştirme ve
   düzenleme kipleri depodan burada türetilir (`useModeGuide`). Araç yokken seçime göre kısa bir ipucu çıkar (`useIdleHint`). */
const GUIDE_CLR = { fixed: '#1f5578', dyn: '#d9540a', ref: '#a16207' } as const;
const GUIDE_TYPE = { fixed: 'Fixed', dyn: 'Dyn', ref: 'Ref' } as const;
const GUIDE_INK = '#57534e';
const GUIDE_CSS = `.yago-gd-step>span{transition:background-color .18s ease,color .18s ease,border-color .18s ease}
@keyframes yagoGuideIn{from{opacity:0;transform:translateY(2px)}to{opacity:1;transform:none}}.yago-gd-text{animation:yagoGuideIn .22s ease-out}`;
const KEYCAP: React.CSSProperties = {
  fontFamily: UI_FONT, fontSize: '10px', fontWeight: 600, color: '#44403c', lineHeight: '13px', padding: '0 5px', borderRadius: 4,
  background: 'linear-gradient(180deg,#ffffff 0%,#f5f2ec 100%)', border: '1px solid rgba(60,50,40,0.16)', borderBottomWidth: 2, whiteSpace: 'nowrap',
};

const KEYCAP_ON: React.CSSProperties = { ...KEYCAP, color: '#9a3412', background: '#fffdf9', border: '1px solid rgba(124,45,18,0.28)', borderBottomWidth: 2 };
/* TUŞ DÜĞMELERİ (Goker, 26 Ara 2026: dokunmatik): durum çubuğundaki tuş ipuçlarına basılabilir — klavyesiz tablette Esc, Enter, Tab … buradan; fareyle de
   çalışır. "Press and hold" son dokunulan yerde sağ tıktır; Shift açılıp kapanır (çoklu seçim). "Click", "Drag" gibi hareketler yalnız yazıdır. */
const KEY_OF: Record<string, string> = { Esc: 'Escape', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete' };
function KeyHint({ k, t, on }: { k: string; t: string; on: boolean }) {
  const touch = useTouch(s => s.on), shift = useTouch(s => s.shift), hold = /^right-click$/i.test(k), shiftKey = /^shift\b/i.test(k);
  useEffect(() => { if (shiftKey) return () => useTouch.setState({ shift: false }); }, [shiftKey]);
  const keys = KEY_OF[k] ? [KEY_OF[k]] : /^[A-Z]( [A-Z])*$/.test(k) ? k.toLowerCase().split(' ') : null;
  const act = keys ? (i: number) => { const a = document.activeElement; sendKey(keys[i], a && a !== document.body && a.matches('input,textarea') ? a : null); }
    : !touch ? null : hold ? () => rightClickAgain() : shiftKey ? () => useTouch.setState({ shift: !shift }) : null;
  const cap = on ? KEYCAP_ON : KEYCAP, big: React.CSSProperties | null = touch && act ? { fontSize: '11.5px', lineHeight: '22px', padding: '0 9px', borderRadius: 6 } : null;
  const names = keys && keys.length > 1 ? k.split(' ') : [shiftKey && touch ? 'Shift' : touchText(k)];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', whiteSpace: 'nowrap' }}>
      {names.map((n, i) => act
        ? <button key={n} type="button" data-key={n} aria-pressed={shiftKey ? shift : undefined} title={k === 'Esc' ? 'Esc or Backspace' : undefined} onMouseDown={e => e.preventDefault()} onClick={e => { e.stopPropagation(); act(i); }}
            style={{ ...cap, ...big, cursor: 'pointer', ...(shiftKey && shift ? { background: '#ea580c', color: '#fff', borderColor: '#9a3412' } : null) }}>{n}</button>
        : <kbd key={n} style={cap}>{n}</kbd>)}
      <span style={{ color: on ? 'rgba(255,255,255,0.86)' : '#8a8378', fontSize: '10.5px', fontWeight: on ? 500 : 460 }}>{t}</span>
    </span>
  );
}
/** `on`: komut sürüyor — çubuk komut renginde, her şey beyaz üstüne (adımlar, yönerge, tuşlar). */
function GuideStatus({ g, on = false }: { g: SceneToolStatus; on?: boolean }) {
  const accent = g.type ? GUIDE_CLR[g.type] : GUIDE_INK;
  const steps = g.steps ?? [], cur = g.step ?? 0;
  const tt = useTouchText(), line = tt(g.note ?? g.text ?? '');
  const sep = on ? <div style={{ width: 1, height: 14, flexShrink: 0, background: 'rgba(255,255,255,0.34)' }} /> : <VSep />;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1, overflow: 'hidden' }} role="status" aria-live="polite">
      <style>{GUIDE_CSS}</style>
      {/* BAŞLIK: aracın adı — boştayken koyu şerit (solda vurgu çizgisi), komutta beyaz etiket — adımlardan ve yönergeden ayrı okunur. */}
      <div data-guide-head style={{
        display: 'flex', alignItems: 'center', gap: '7px', flexShrink: 0, height: 20, padding: '0 9px 0 10px', borderRadius: 5,
        background: on ? '#fffdf9' : 'linear-gradient(180deg,#34302c,#231f1c)',
        boxShadow: on ? '0 1px 2px rgba(124,45,18,0.28)' : `inset 3px 0 0 ${g.type ? accent : '#ea580c'}, 0 1px 2px rgba(40,30,20,0.25)`,
      }}>
        <span style={{ color: on ? '#9a3412' : '#fffdf9', fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{g.label}</span>
        {g.type && <span style={{ color: on ? accent : g.type === 'fixed' ? '#93c5fd' : g.type === 'ref' ? '#fcd34d' : '#fdba74', fontSize: '10.5px', fontWeight: 650, whiteSpace: 'nowrap' }}>{GUIDE_TYPE[g.type]}</span>}
      </div>
      {steps.length > 0 && <>
        {sep}
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }} aria-label={`Step ${Math.min(cur + 1, steps.length)} of ${steps.length}`}>
          {steps.map((name, i) => {
            const done = i < cur, now = i === cur;
            const dot: React.CSSProperties = on
              ? { background: now ? '#fffdf9' : done ? 'rgba(255,255,255,0.24)' : 'transparent', color: now ? '#c2410c' : done ? '#fffdf9' : 'rgba(255,255,255,0.72)',
                  border: now || done ? '1px solid transparent' : '1px solid rgba(255,255,255,0.5)' }
              : { background: now ? accent : done ? `${accent}1f` : 'transparent', color: now ? '#fffdf9' : done ? accent : '#b5aea5',
                  border: now || done ? '1px solid transparent' : '1px solid #dbd5cb' };
            const ink = on ? (now ? '#ffffff' : done ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.62)') : now ? '#1c1917' : done ? '#8a8378' : '#b5aea5';
            return (
              <React.Fragment key={i}>
                {i > 0 && <ChevronRight size={11} strokeWidth={2} color={on ? 'rgba(255,255,255,0.55)' : '#cfc8be'} style={{ flexShrink: 0 }} />}
                <span className="yago-gd-step" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }} aria-current={now ? 'step' : undefined}>
                  <span style={{
                    width: 15, height: 15, borderRadius: 8, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box',
                    fontSize: '9.5px', fontWeight: 700, fontVariantNumeric: 'tabular-nums', ...dot,
                  }}>{done ? <Check size={9} strokeWidth={3.2} /> : i + 1}</span>
                  <span style={{ fontSize: '11.5px', fontWeight: now ? 620 : 470, color: ink, whiteSpace: 'nowrap' }}>{name}</span>
                </span>
              </React.Fragment>
            );
          })}
        </div>
      </>}
      {sep}
      <span key={line} className="yago-gd-text" title={line}
        style={{ color: on ? '#ffffff' : g.note ? accent : '#292524', fontSize: '11.5px', fontWeight: on ? (g.note ? 620 : 540) : g.note ? 540 : 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
        {line}
      </span>
      {!!g.keys?.length && (
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0, paddingLeft: 6 }}>
          {g.keys.map(({ k, t }) => <KeyHint key={k + t} k={k} t={t} on={on} />)}
        </div>
      )}
    </div>
  );
}

const gk = (k: string, t: string) => ({ k, t });
/** Yerleştirme / düzenleme kiplerinin yönergesi (depodan türetilir). Sahne araçları kendi yönergesini yayınlar; o varsa bu çalışmaz. */
export function useModeGuide(): SceneToolStatus | null {
  const s = useStoreFields('selectedShapeId', 'raycastMode', 'raycastPendingVf', 'volumePickMode', 'volumePickGroupId', 'volumePickAdjustable', 'volumePickCandidates', 'volumePickIndex',
    'doorPickMode', 'doorPickCandidates', 'doorPickIndex', 'backPickMode', 'backPickCandidates', 'backPickIndex', 'plinthPickMode', 'plinthPickCandidates',
    'plinthPickIndex', 'quickBodyMode', 'drawerFit', 'hingeFit', 'liftFit', 'hangerFit', 'selectedPanelRow', 'volumePickBay', 'bayDraft');
  const exit = [gk('Esc', 'close')];
  // Tıkla-seç-yerleştir kipleri: aynı yere tekrar tık sıradaki adaya geçer, sağ tık yerleştirir.
  const pick = (label: string, what: string, first: string, n: number, i: number, place = 'place'): SceneToolStatus => !s.selectedShapeId
    ? { label, type: null, steps: ['Body', what, 'Place'], step: 0, text: 'Select a body first', keys: exit }
    : n === 0 ? { label, type: null, steps: [what, 'Place'], step: 0, text: first, keys: exit }
    : { label, type: null, steps: [what, 'Place'], step: 1,
        text: `${n > 1 ? `${i + 1} / ${n} · ` : ''}Right-click to ${place}`,
        keys: [...(n > 1 ? [gk('Click again', 'next')] : []), gk('Right-click', place), ...exit] };
  if (s.raycastMode) return !s.selectedShapeId ? pick('Panel', 'Face', '', 0, 0)
    : s.raycastPendingVf ? { label: 'Panel', type: null, steps: ['Face', 'Place'], step: 1,
        text: 'Right-click to place',
        keys: [gk('Click again', 'next region'), gk('Right-click', 'place'), ...exit] }
    : { label: 'Panel', type: null, steps: ['Face', 'Place'], step: 0, text: 'Click a body face', keys: exit };
  if (s.bayDraft) return { label: 'Inner drawers', type: null, steps: ['Volume', 'Options', 'Place'], step: 1, text: s.bayDraft.editOf ? 'Change the options · sizes on the drawing · Update revises only the changed panels' : 'Rail and box first · sizes on the drawing · then Place',
    keys: [gk('Enter', s.bayDraft.editOf ? 'update' : 'place'), ...exit] };
  if (s.volumePickMode && s.volumePickBay) return pick('Inner drawers', 'Volume', 'Click the volume behind the door', s.volumePickCandidates.length, s.volumePickIndex, 'continue');
  if (s.volumePickMode) {
    const reloc = !!s.volumePickGroupId, kind = s.volumePickMode === 'shelf' ? (s.volumePickAdjustable ? 'Adjustable shelf' : 'Shelf') : 'Divider';
    return pick(reloc ? 'Relocate' : kind, 'Volume', reloc ? 'Click the new volume' : 'Click inside a volume',
      s.volumePickCandidates.length, s.volumePickIndex, reloc ? 'relocate' : 'place');
  }
  if (s.doorPickMode) return pick('Doors & drawers', 'Face', 'Click a body face', s.doorPickCandidates.length, s.doorPickIndex);
  if (s.backPickMode) return pick('Back', 'Rear face', 'Click a rear face', s.backPickCandidates.length, s.backPickIndex);
  if (s.plinthPickMode) return pick('Plinth', 'Volume', 'Click the body',
    s.plinthPickCandidates.length, s.plinthPickIndex);
  // Çekmece: kapak kartının yanında açılan panel — çekmece kapağının üstündeki rozetle açılır.
  if (s.drawerFit) return { label: 'Drawers', type: null, steps: ['Choose', 'Rail · box · position'], step: s.drawerFit.picks.length ? 1 : 0,
    text: s.drawerFit.picks.length ? 'Choose rail and box · Apply builds it' : 'Click a drawer',
    keys: [gk('Shift + click', 'add / remove one'), ...exit] };
  // Menteşe: kapak kartının yanında açılan panel — karttaki "Hinges" şeridinden açılır.
  if (s.hingeFit) return { label: 'Hinges', type: null, steps: ['Set', 'Door by door'], step: s.hingeFit.pick ? 1 : 0,
    text: 'Pick a door · click a hinge for soft-close', keys: exit };
  // Kalkar mekanizması: kapak kartının yanında açılan panel — karttaki "Lift" şeridinden açılır.
  if (s.liftFit) return { label: 'Lift systems', type: null, steps: ['System', 'How many · side · hinges'], step: 1, text: 'Choose the system · how many · which side', keys: exit };
  // Askı aparatı: arkalık kartının yanında açılan panel — karttaki "Hang" şeridinden açılır.
  if (s.hangerFit) return { label: 'Hangers', type: null, steps: ['Hanger', 'Corners · slide'], step: 1, text: 'Choose the hanger · click a corner to add or remove one · slide it down', keys: exit };
  if (s.quickBodyMode) return { label: 'Quick body', type: null, steps: ['Choose the options', 'Place body'], step: 0,
    text: 'Choose on the left · sizes and joints on the model', keys: [gk('Enter', 'place body'), ...exit] };
  // Body satırı (yerleşmiş hızlı gövdenin ayarları): değiştir → Rebuild.
  if (typeof s.selectedPanelRow === 'string' && s.selectedPanelRow.startsWith('quick-')) return { label: 'Body settings', type: null, steps: ['Change the options', 'Rebuild'],
    step: 0, text: 'Change the options, then Rebuild', keys: [gk('Enter', 'rebuild'), gk('Esc', 'back')], calm: true };
  // Notch satırı (kolon / kiriş kertiği): seçenek resimleri — her seçim anında uygulanır.
  if (typeof s.selectedPanelRow === 'string' && s.selectedPanelRow.startsWith('notch-')) return { label: 'Notch', type: null, steps: ['Pick the pictures'],
    step: 0, text: 'Pick a picture — the cabinet updates at once', keys: [gk('Esc', 'back')], calm: true };
  return null;
}

/** Araç yokken: seçime göre bir sonraki doğal adım (soluk, tek satır). Çizim yüzündeyken yok (çizimin kendi satırı var). */
function useIdleHint(): string | null {
  const s = useStoreFields('shapes', 'selectedShapeId', 'panelSelectMode', 'selectedPanelRow', 'focusId', 'tempBodyId', 'activeTool', 'panelPick');
  const roles = useFaceRolePicking();
  const sketching = useDraft(d => d.activePlane !== 'ground' || !!d.session);
  if (sketching) return null;
  if (!s.shapes.length) return 'Add a body from the toolbar to start';
  if (!s.selectedShapeId) return s.panelSelectMode ? 'Click a panel' : 'Click a module';
  if (roles) return 'Click a face and choose its role · click again for the face behind it';
  // Modül seçili: taşıma okları sahnedeyse onları anlatır (ModuleTools); değilse araçların yerini (sağ tık menüsü).
  if (!s.panelSelectMode) return s.activeTool === Tool.MOVE && s.tempBodyId !== s.selectedShapeId ? 'Click or drag an arrow to move it · right-click for more · double-click to edit its panels'
    : s.tempBodyId === s.selectedShapeId ? 'Module selected · double-click to edit its panels' : 'Hold the module, then drag to move it · right-click for more · double-click to edit its panels';
  if (!s.selectedPanelRow) return s.tempBodyId ? 'Click a panel to work on it · Save or Cancel in the panel' : s.focusId ? 'Right-click a panel to edit it · Esc to leave' : 'Right-click a panel to edit it';
  if (s.panelPick) return s.panelPick.ids.length > 1 ? 'Click again for the piece behind · right-click to edit it' : 'Right-click to edit it';
  return null;
}

export const StatusBar: React.FC = () => {
  const { shapes, selectedShapeId, sceneExStatus } = useStoreFields('shapes', 'selectedShapeId', 'sceneExStatus');
  const modeGuide = useModeGuide(), idle = useIdleHint(), dimCmdGuide = useDimCommandStatus(), dimIdleGuide = useDimIdleStatus();
  // Ölçü komutu sürerken yönerge onundur (adım adım); boştayken seçili / imleç altındaki ölçü ve ölçme sonucu, başka bir kip yoksa gösterilir.
  const cmdGuide = dimCmdGuide ?? sceneExStatus ?? modeGuide;
  const guide = cmdGuide ?? dimIdleGuide;
  const selectedShape = shapeById(selectedShapeId, shapes);
  const touch = useTouch(s => s.on), sketchSel = useDraft(s => s.panelOpen && (s.selection.length > 0 || s.psel.length > 0));
  const { phone, w: winW, bottom: barH } = useChrome(), slimBar = winW < 640 || touch;   // dar telefon / dokunmatik: sayaçlar çekilir, yönerge ve yakalama anahtarı kalır
  const { busy, view } = useBusyView();
  // KOMUTTA: çubuk boydan boya komut renginde (motor meşgulken ilerleme görünümü öne geçer).
  const cmdOn = !view && !!cmdGuide && !cmdGuide.calm;
  return (
    <div className="fixed left-0 right-0 z-20" data-yago-statusbar style={phone ? { ...STATUS_BAR, height: `${barH}px`, padding: '0 10px', gap: '8px' } : { ...STATUS_BAR, height: `${barH}px` }}>
      <style>{BUSY_CSS}</style>
      <div className="yago-sb-cmd" aria-hidden style={{ opacity: cmdOn ? 1 : 0 }} />
      {/* Dolgu: durum çubuğunun kendisi ilerleme çubuğu */}
      <div className="yago-sb-fill" aria-hidden
        style={{ transform: `scaleX(${view ? Math.max(0.006, view.fracTo) : 0})`, opacity: busy ? 1 : 0, transitionDuration: `${view ? Math.round(view.stepMs) : 200}ms, 240ms` }} />
      {view ? <BusyStatus view={view} live={!!busy} /> : guide ? <GuideStatus g={guide} on={cmdOn} /> : <>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
        <span style={READY_DOT} />
        <span style={{ color: '#047857', fontSize: '11px', fontWeight: 540, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Ready</span>
      </div>
      {!slimBar && <><VSep /><LabelValue label="Objects" value={shapes.length} mono /></>}
      <VSep />
      <LabelValue label="Selected" value={selectedShape ? `${selectedShape.type} · ${selectedShape.id.slice(0, 8)}` : '—'}
        valueColor={selectedShape ? TOKENS.accentClr : '#b0aaa4'} mono={!!selectedShape} />
      {selectedShape && !phone && !touch && (
        <><VSep /><LabelValue label="Position" value={`[${selectedShape.position.map(v => v.toFixed(1)).join(', ')}]`} mono /></>
      )}
      <DraftStatus />
      {idle && <><VSep /><span style={{ color: '#8a8378', fontSize: '11px', fontWeight: 460, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{touchText(idle)}</span></>}
      {touch && sketchSel && <KeyHint k="Shift" t="select more" on={false} />}
      {touch && selectedShape && <KeyHint k="Esc" t="back" on={false} />}
      </>}
      {/* Komut yankısı (eski komut satırı): istem · seçenekler · yazılan metin. */}
      <CmdEcho on={cmdOn} prompt={!guide} />
      {/* Sağ: FPS · nesne yakalama · birim / sürüm (telefonda yalnız yakalama anahtarı: yönerge yazısının üstüne binmesin). */}
      <div style={{ position: 'relative', marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        {!phone && !(touch && cmdOn) && <FpsMeter on={cmdOn} />}
        <SnapStrip compact={phone} />
        {!phone && <>
          <span style={{ color: cmdOn ? 'rgba(255,255,255,0.72)' : TOKENS.labelClr, fontSize: '10.5px', fontWeight: 420, letterSpacing: '0.05em', textTransform: 'uppercase' }}>mm</span>
          {cmdOn ? <div style={{ width: 1, height: 14, background: 'rgba(255,255,255,0.34)' }} /> : <VSep />}
          <span style={{ color: cmdOn ? 'rgba(255,255,255,0.86)' : '#6b6560', fontSize: '11px', fontWeight: 500, fontFamily: MONO_FONT, letterSpacing: '0.02em' }}>YAGO v1.0</span>
        </>}
      </div>
    </div>
  );
};

const TT = {
  bg: 'linear-gradient(180deg,#ebe8e2 0%,#e2ddd5 100%)', borderTop: '#d6d1c8', shineTop: 'inset 0 1px 0 rgba(255,255,255,0.55)',
  inputBg: 'linear-gradient(180deg,#ffffff 0%,#fbfaf7 100%)', inputBorder: 'rgba(60,50,40,0.14)', inputText: '#1c1917',
  inputShadow: 'inset 0 1px 2px rgba(40,30,20,0.06),0 0 0 0.5px rgba(60,50,40,0.04)',
  promptClr: '#d9540a', sendBg: 'linear-gradient(180deg,#f97316 0%,#ea580c 100%)', sendBgHover: 'linear-gradient(180deg,#fb923c 0%,#f97316 100%)',
  sendShadow: '0 1px 2px rgba(234,88,12,0.35),0 0 0 0.5px rgba(154,52,18,0.4),inset 0 1px 0 rgba(255,255,255,0.25)',
};
// Gezinme/düzenleme tuşları terminale yazılmaz.
const TERM_PASS_KEYS = [
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Shift', 'CapsLock', 'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Control', 'Alt', 'Meta',
];
/** Seçenek etiketi: yazılacak harfler (anahtar) turuncu ve kalın. */
const OptLabel: React.FC<{ label: string; k: string }> = ({ label, k }) => {
  let i = label.indexOf(k);
  if (i < 0) i = label.toUpperCase().indexOf(k);
  if (i < 0) return <>{label}</>;
  return <>{label.slice(0, i)}<b style={{ color: '#d9540a', fontWeight: 700 }}>{label.slice(i, i + k.length)}</b>{label.slice(i + k.length)}</>;
};

/* KOMUT SATIRI KALDIRILDI (Goker, 18 Ara 2026: "komut satırını projemden kaldır, gereksiz çok alan kaplıyor"). Alttaki 38 px'lik şerit yok;
   işlevi yerinde: klavye (komut adı / değer yazma, Enter / Boşluk onay ve son komutu yineleme, Esc, Tab, F3 / F8 / F10, Ctrl+Z / Y, Delete)
   görünmez `CommandKeys` dinleyicisinde; yazılan metin, etkin komutun istemi ve seçenekleri durum çubuğunda (`CmdEcho`), nesne yakalama
   düğmeleri durum çubuğunun sağında (`SnapStrip`). Çizimde değer imlecin yanındaki dinamik girişte de görünür (Draft.setTyped). */
const SNAP_BTN: React.CSSProperties = {
  width: 20, height: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', borderRadius: 4, padding: 0, background: 'transparent',
  cursor: 'pointer', outline: 'none', flexShrink: 0, transition: 'color 0.12s,background 0.12s',
};
/** Nesne yakalama — durum çubuğunun sağında küçük şerit: ana anahtar (F3) + 8 kip. Uygulama geneli ayardır (çizim, ölçü ve sonraki araçlar aynısını okur). */
/** `compact` (telefon): yalnız ana yakalama anahtarı. Açık zeminli kapsül: komut sürerken turuncu çubukta da okunur. */
const SnapStrip: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const { snapEnabled: on, snapSettings: kinds, setSnapEnabled, toggleSnapSetting } = useStoreFields('snapEnabled', 'snapSettings', 'setSnapEnabled', 'toggleSnapSetting');
  return (
    <div role="group" aria-label="Object snap" style={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, height: 20, padding: '0 2px', borderRadius: 6,
      background: 'rgba(255,253,249,0.92)', boxShadow: '0 0 0 1px rgba(60,50,40,0.1)' }}>
      <button style={{ ...SNAP_BTN, width: 22, color: on ? '#ea580c' : '#57534e', background: on ? 'rgba(234,88,12,0.09)' : 'transparent' }} aria-pressed={on}
        title={`Object snap: ${on ? 'on' : 'off'} (F3)`} onMouseDown={e => e.preventDefault()} onClick={() => setSnapEnabled(!on)}>
        <Icon name="snap" size={17} />
      </button>
      {!compact && SNAP_KINDS.map(k => {
        const act = !!(kinds as unknown as Record<string, boolean>)[k];
        return (
          <button key={k} style={{ ...SNAP_BTN, opacity: on ? 1 : 0.45 }} aria-pressed={act} title={`${SNAP_LABEL[k]} snap: ${act ? 'on' : 'off'}`}
            onMouseDown={e => e.preventDefault()} onClick={() => toggleSnapSetting(k as never)}>
            <SnapGlyph kind={k} size={15} color={act ? '#292524' : '#cfc8be'} />
          </button>
        );
      })}
    </div>
  );
};

/* ───── KARE SÜRÜCÜSÜ (store › KARE SÜRÜCÜSÜ) ─────
   Her tuvale konur (Canvas frameloop="demand"). Çizim yalnız şu durumlarda olur: girdi (fare / tekerlek / klavye) ve store değişimi → kısa bir
   kuyruk (~1 sn) boyunca kesintisiz; R3F'in kendi güncellemeleri (React değişimi, kontroller) → tek kare; canlı animasyon (`useLiveFrames`)
   ve panel giriş animasyonu sürdükçe her kare. Boştayken GPU / CPU sıfıra iner.
   Ana tuvalde ek olarak:
   · GÖLGE haritası yalnız gölge düşüren nesneler (kimlik, geometri, dünya matrisi) değişince yeniden çizilir — kamera dönerken her karede
     2048² gölge geçişi yapılmaz (ışık dünyaya sabit).
   · UYARLANIR ÇÖZÜNÜRLÜK: hareket sırasında kareler uzun sürerse piksel oranı adım adım düşer (en az 1), sahne durunca tam keskinliğe döner.
     Düşen oran bu tarayıcıda SAKLANIR (`yago.gfx.motionDpr`): sonraki her harekette baştan o oranla çizilir — eskiden her harekette en üstten
     başlayıp 18'er karede bir basamak iniyordu, yavaş cihazda (tablet) kısa hareketler hep en pahalı çözünürlükte geçiyordu. Çok uzun süren
     kareler (120 ms üstü) de artık sayılır. Cihaz sonradan hızlı çıkarsa (kareler 19 ms'nin altında) oran basamak basamak geri yükselir.
   · YAVAŞ CİHAZ (store.slowDevice): giriş animasyonu oynarken gölge haritası yenilenmez (her karede 2048² gölge geçişi), bitince bir kez çizilir.
   · Kare istatistiği (FpsMeter) ve tuval görüntüsü (canvasSnapshot: çizim tamponu korunmuyor, görüntüden hemen önce bir kez çizilir). */
const MOTION_DPR_KEY = 'yago.gfx.motionDpr';
const lsGet = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* depolama kapalı */ } };
const shadowSig = (scene: THREE.Scene): number => {
  let h = 7;
  const mix = (x: number) => { h = (Math.imul(h, 31) + (x | 0)) | 0; };
  scene.traverseVisible(o => {
    if (!o.castShadow) return;
    const m = o as THREE.Mesh & { instanceMatrix?: THREE.BufferAttribute; count?: number }, e = o.matrixWorld.elements;
    mix(o.id);
    const g = m.geometry as THREE.BufferGeometry | undefined;
    if (g) { mix(g.id); const p = g.attributes?.position as THREE.BufferAttribute | undefined; if (p) mix(p.version); }
    if (m.instanceMatrix) { mix(m.instanceMatrix.version); mix(m.count ?? 0); }
    for (let k = 0; k < 12; k++) if (k % 4 !== 3) mix(Math.round(e[k] * 1e4));
    mix(Math.round(e[12] * 100)); mix(Math.round(e[13] * 100)); mix(Math.round(e[14] * 100));
  });
  return h;
};
export const FrameDriver: React.FC<{ main?: boolean }> = ({ main = false }) => {
  const gl = useThree(s => s.gl), scene = useThree(s => s.scene), invalidate = useThree(s => s.invalidate), setDpr = useThree(s => s.setDpr), get = useThree(s => s.get);
  const st = useRef({ until: 0, last: 0, ema: 16, slow: 0, dpr: 1, maxDpr: 1, shadowH: NaN, rest: 0 as ReturnType<typeof setTimeout> | 0,
    /** önceki kare sürekli çizimin parçasıydı (aralık gerçek kare süresi) · harekette kullanılacak öğrenilmiş oran · art arda hızlı kare · son yükseltme */
    cont: false, motionDpr: 0, fast: 0, raisedAt: 0, shadowLate: false, cam: 0 });
  useEffect(() => {
    const s = st.current;
    s.maxDpr = s.dpr = gl.getPixelRatio();
    if (main) { const v = Number(lsGet(MOTION_DPR_KEY)); s.motionDpr = v >= 1 && v < s.maxDpr ? v : s.maxDpr; }
    const burst = (ms: number) => { const t = performance.now() + ms; if (t > s.until) s.until = t; invalidate(); };
    frameKicks.add(burst);
    // Ana tuval bütün pencereyi dinler (kenar çubuğundaki bir alan da sahneyi değiştirebilir); küçük önizleme tuvalleri yalnız kendi üstünü.
    const target: EventTarget = main ? window : (gl.domElement.parentElement ?? gl.domElement), onInput = () => burst(1100), opt = { capture: true, passive: true };
    const evs = ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'touchmove'];
    for (const e of evs) target.addEventListener(e, onInput, opt);
    window.addEventListener('resize', onInput);
    const unsubs = main ? [useAppStore.subscribe(() => burst(700)), useDraft.subscribe(() => burst(700)), useDim.subscribe(() => burst(700))] : [];
    const prevBefore = scene.onBeforeRender;
    if (main) {
      gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true;
      // Dünya matrisleri güncellendikten SONRA, gölge geçişinden ÖNCE çağrılır (WebGLRenderer.render).
      scene.onBeforeRender = (...a) => {
        prevBefore.apply(scene, a);
        if (!gl.shadowMap.enabled) return;
        const h = shadowSig(scene);
        if (h === s.shadowH) { s.shadowLate = false; return; }
        // Yavaş cihaz: paneller yerine otururken gölge her karede yeniden çizilmez; animasyon bitince bir kez (useFrame o kareyi ister).
        if (entryGate.playing > 0 && slowDevice()) { s.shadowLate = true; return; }
        s.shadowH = h; s.shadowLate = false; gl.shadowMap.needsUpdate = true;
      };
      canvasSnapshot.fn = (type, q) => {
        // Katalogdan düzenlenen geçici modül çizimin görüntüsüne girmez.
        const r = get(), temp = useAppStore.getState().tempBodyId, own = temp ? moduleIds(temp) : null, hid = own ? r.scene.children.filter(o => o.visible && o.name.startsWith('shape-') && own.has(o.name.slice(6))) : [];
        hid.forEach(o => { o.visible = false; });
        r.gl.render(r.scene, r.camera); const url = r.gl.domElement.toDataURL(type, q);
        hid.forEach(o => { o.visible = true; });
        return url;
      };
      if (import.meta.env.DEV) (window as unknown as { __yago3?: typeof get }).__yago3 = get;   // geliştirme: konsoldan sahne / çizici incelemesi
    }
    return () => {
      frameKicks.delete(burst);
      for (const e of evs) target.removeEventListener(e, onInput, opt);
      window.removeEventListener('resize', onInput);
      unsubs.forEach(u => u());
      if (main) { scene.onBeforeRender = prevBefore; gl.shadowMap.autoUpdate = true; canvasSnapshot.fn = null; }
      if (s.rest) clearTimeout(s.rest);
    };
  }, [gl, scene, invalidate, get, main]);
  useFrame(() => {
    const s = st.current, now = performance.now(), dt = now - s.last;
    s.last = now;
    if (main) {
      frameStats.t[frameStats.i++ % frameStats.t.length] = now; frameStats.dpr = gl.getPixelRatio();
      frameStats.geo = gl.info.memory.geometries; frameStats.tex = gl.info.memory.textures;
      // GERÇEK KARE SÜRESİ: önceki kare de sürekli çizimin parçasıysa ve motor çalışmıyorsa aralık karenin maliyetidir (ilk kare ve motorun
      // doldurduğu aralıklar sayılmaz). Yavaş cihaz kararı (store.slowDevice) ve uyarlanır çözünürlük bunu okur.
      const real = s.cont && !entryGate.busy && dt < 600, cost = Math.min(dt, 250), entering = entryGate.playing > 0;
      if (real) {
        frameStats.ema += (cost - frameStats.ema) * 0.12;
        if (entering) { frameStats.anim += (cost - frameStats.anim) * 0.15; if (frameStats.anim > 38) frameStats.slow = true; else if (frameStats.anim < 22) frameStats.slow = false; }
      }
      // SAHNE HAREKETLİ Mİ: panel yerine oturuyor · canlı animasyon · kamera döndü / kaydı (girdinin ardından gelen durağan kareler hareket değildir).
      const ce = get().camera.matrixWorld.elements;
      let cam = (get().camera as THREE.OrthographicCamera).zoom ?? 1;
      for (let k = 0; k < 16; k++) cam += ce[k] * (k + 2);
      const moving = entering || entryGate.waiting > 0 || (liveFrames.get(gl) ?? 0) > 0 || cam !== s.cam;
      s.cam = cam;
      // Uyarlanır çözünürlük (render kipi kendi piksel tavanını yönetir).
      if (real && useAppStore.getState().viewMode !== ViewMode.RENDER) {
        s.ema += (cost - s.ema) * 0.08;
        // Hareket başladı (art arda ikinci kare): öğrenilmiş oran varsa doğrudan ona inilir.
        if (moving && s.dpr === s.maxDpr && s.motionDpr < s.maxDpr) { s.dpr = s.motionDpr; setDpr(s.dpr); s.slow = 0; s.fast = 0; }
        else if (s.ema > 26 && s.dpr > 1) {
          // Belirgin yavaşsa (40 ms üstü) 6 karede, değilse 18 karede bir basamak; çok yavaşsa (60 ms üstü) yarım basamak birden.
          if (++s.slow > (s.ema > 40 ? 6 : 18)) {
            s.dpr = Math.max(1, s.dpr - (s.ema > 60 ? 0.5 : 0.25)); setDpr(s.dpr); s.slow = 0; s.fast = 0; s.ema = 16;
            if (s.dpr < s.motionDpr) { s.motionDpr = s.dpr; lsSet(MOTION_DPR_KEY, String(s.dpr)); }
          }
        } else {
          s.slow = 0;
          // Cihaz hızlı çıktı: düşürülmüş oranda kareler rahat geliyorsa (2 sn boyunca) öğrenilmiş oran bir basamak yükselir (dakikada en çok bir).
          if (s.ema < 19 && s.dpr < s.maxDpr && s.dpr === s.motionDpr) {
            if (++s.fast > 120 && now - s.raisedAt > 60000) { s.fast = 0; s.raisedAt = now; s.motionDpr = Math.min(s.maxDpr, s.motionDpr + 0.25); lsSet(MOTION_DPR_KEY, String(s.motionDpr)); }
          } else s.fast = 0;
        }
      }
    }
    const live = (liveFrames.get(gl) ?? 0) > 0 || (main && (entryGate.playing > 0 || entryGate.waiting > 0));
    s.cont = live || now < s.until || s.shadowLate;
    if (s.cont) { invalidate(); if (s.rest) { clearTimeout(s.rest); s.rest = 0; } return; }
    // Boşa düştü: düşürülmüş çözünürlük kısa bir beklemeden sonra tam keskinliğe döner (tek kare).
    if (main && s.dpr < s.maxDpr && !s.rest) s.rest = setTimeout(() => { s.rest = 0; s.dpr = s.maxDpr; s.ema = 16; setDpr(s.maxDpr); invalidate(); }, 260);
  });
  return null;
};
/** Bileşenin kendi ürettiği (useMemo) geometri / malzeme: değişince ve bileşen kalkınca eskisi GPU'dan bırakılır (dispose). Çağrı başına
 *  argüman sayısı sabit kalmalı (hook bağımlılığı). Ortak / önbellekten gelen nesne de güvenle verilebilir: dispose yalnız GPU kopyasını
 *  bırakır, nesne yeniden çizilirse three onu yeniden yükler. */
export function useAutoDispose(...xs: Array<{ dispose(): void } | null | undefined | false>): void {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => { for (const x of xs) if (x) x.dispose(); }, xs);
}
/** SEÇİM KONTURU (Goker, 25 Ara 2026: "duvar, kolon, kiriş, her şey böyle kontur çizgisel seçilsin"): `on` iken grubun içindeki görünen yüzeyler ana sahnede
 *  ortak konturla çevrilir (Scene.prepareSelection). Paneller ve modüller kendi `userData.sel` işaretiyle gelir. */
export const selMarks = new Set<THREE.Object3D>();
export function useSelMark(on: boolean): React.RefObject<THREE.Group> {
  const ref = useRef<THREE.Group>(null), invalidate = useThree(s => s.invalidate);
  useLayoutEffect(() => {
    const g = ref.current; if (!on || !g) return;
    selMarks.add(g); invalidate();
    return () => { selMarks.delete(g); invalidate(); };
  }, [on, invalidate]);
  return ref;
}
/** Sürekli kare isteyen animasyon (nabız, salınım, yankı): bileşen bağlı ve `on` iken o tuval her kare çizilir. */
export function useLiveFrames(on = true): void {
  const gl = useThree(s => s.gl), invalidate = useThree(s => s.invalidate);
  useEffect(() => {
    if (!on) return;
    liveFrames.set(gl, (liveFrames.get(gl) ?? 0) + 1); invalidate();
    return () => { liveFrames.set(gl, Math.max(0, (liveFrames.get(gl) ?? 1) - 1)); };
  }, [on, gl, invalidate]);
}
/** FPS göstergesi (durum çubuğu): son 1 sn'deki kare sayısı + 12 sn'lik küçük çubuk grafiği. Sahne boştayken "idle" (GPU çalışmıyor). */
const FPS_CSS = `.yago-fps{display:flex;align-items:center;gap:6px;height:20px;padding:0 7px 0 6px;border-radius:6px;background:rgba(255,253,249,0.92);
  box-shadow:0 0 0 1px rgba(60,50,40,0.1);font:600 10.5px ${MONO_FONT};color:#44403c;cursor:default;flex-shrink:0;user-select:none}
.yago-fps-bars{display:flex;align-items:flex-end;gap:1px;height:12px}
.yago-fps-bars i{display:block;width:2px;border-radius:1px;transition:height .3s}`;
const fpsTone = (f: number) => (f >= 50 ? '#16a34a' : f >= 30 ? '#d97706' : '#dc2626');
const FpsMeter: React.FC<{ on: boolean }> = () => {
  const [v, setV] = useState<{ fps: number; idle: boolean; hist: number[] }>({ fps: 0, idle: true, hist: [] });
  const [tip, setTip] = useState('');
  useEffect(() => {
    const tick = () => {
      const now = performance.now(), T = frameStats.t;
      let n = 0, last = 0;
      for (let k = 0; k < T.length; k++) { const t = T[k]; if (t > now - 1000) n++; if (t > last) last = t; }
      const idle = now - last > 600;
      setV(p => {
        const hist = [...p.hist, idle ? 0 : n].slice(-24);
        return p.fps === n && p.idle === idle && p.hist.length === hist.length && p.hist.every((x, i) => x === hist[i]) ? p : { fps: n, idle, hist };
      });
    };
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, []);
  const onEnter = () => {
    const pm = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    setTip(`Frames per second — the scene is drawn only while something changes; "idle" = no GPU work`
      + `${pm ? ` · JS heap ${Math.round(pm.usedJSHeapSize / 1e6)} MB` : ''} · GPU geometries ${frameStats.geo}, textures ${frameStats.tex} · pixel ratio ${frameStats.dpr.toFixed(2)}`);
  };
  return (
    <div className="yago-fps" title={tip} onMouseEnter={onEnter} aria-label={v.idle ? 'Scene idle' : `${v.fps} frames per second`}>
      <style>{FPS_CSS}</style>
      <span className="yago-fps-bars" aria-hidden>
        {Array.from({ length: 24 }, (_, i) => {
          const f = v.hist[i - (24 - v.hist.length)] ?? 0;
          return <i key={i} style={{ height: Math.max(1, Math.min(12, (f / 60) * 12)), background: f ? fpsTone(f) : '#d6d1c8' }} />;
        })}
      </span>
      <span style={{ minWidth: 38, textAlign: 'right', color: v.idle ? '#a8a29e' : fpsTone(v.fps) }}>{v.idle ? 'idle' : `${v.fps} fps`}</span>
    </div>
  );
};

/** Yazılan komut / değer (görünmez komut satırının metni). Durum çubuğu (CmdEcho) ve dinleyici (CommandKeys) paylaşır. */
const useCmdLine = createStore<{ text: string }>(() => ({ text: '' }));
const setCmdText = (t: string | ((prev: string) => string)) => {
  const text = typeof t === 'function' ? t(useCmdLine.getState().text) : t;
  if (text !== useCmdLine.getState().text) { useCmdLine.setState({ text }); setTyped(text); }
};
// Seçili nesne varken ve yazı bekleyen bir komut yokken Backspace harf silmez, Esc'tir: farkında olmadan basılan harfler (M, V, R …) burada birikiyor,
// Backspace seçimi ancak hepsi silinince bırakıyordu (Goker, 27 Ara 2026: "ard arda basınca çalıştı").
backspaceBusy.add(() => {
  if (!useCmdLine.getState().text) return false;
  const d = useDraft.getState();
  return commandActive() || dimActive() || d.planePick || d.activePlane !== 'ground' || !useAppStore.getState().selectedShapeId;
});
/** Girilen komut ölçü komutuna ya da çizim sürücüsüne gider. */
function executeCommand(command: string) {
  const trimmed = command.trim();
  // Ölçü komutu etkinse girdi onundur (seçenek harfi, sayı, ölçü yazısı).
  if (dimActive()) { dimRoute(command); setCmdText(''); return; }
  // Boştayken: ölçü komutu adı (DIM, DLI, DIST …) ya da — son komut ölçüyse — boş Enter ile yineleme; gerisi çizim sürücüsüne.
  if (!commandActive() && !formShopOpen() && dimRoute(trimmed)) { setCmdText(''); return; }   // kapak formu atölyesinde ölçü komutu yok (gizli sahneye ölçü eklenmesin)
  submitText(trimmed);
  setCmdText('');
}
const pickCmdOpt = (key: string) => { if (!dimActive() || !dimRoute(key)) submitText(key); setCmdText(''); };

/** Görünmez komut dinleyicisi: eski komut satırının bütün klavye davranışı (alan yok, metin durum çubuğunda). */
export const CommandKeys: React.FC = () => {
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const inField = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || !!t?.isContentEditable;
      const st = useDraft.getState(), active = commandActive(), text = useCmdLine.getState().text;
      if (e.key === 'F8') { e.preventDefault(); useAppStore.getState().toggleOrthoMode(); return; }
      if (e.key === 'F10') { e.preventDefault(); setAids({ polar: !st.aids.polar }); return; }
      if (e.key === 'F3') { e.preventDefault(); const a = useAppStore.getState(); a.setSnapEnabled(!a.snapEnabled); return; }
      if (e.key === 'F9' && st.panelOpen && st.activePlane !== 'ground' && !useAppStore.getState().drawerEdit) {   // çizim sürerken: çizimin gerisi
        e.preventDefault(); const m = e.shiftKey ? 'solo' : 'focus'; setSketchAround(st.around === m ? 'full' : m); return;
      }
      if (e.key === 'F9') { const a = useAppStore.getState(); if (a.focusId && !a.tempBodyId && !a.drawerEdit) { e.preventDefault(); if (e.shiftKey) a.setFocusSolo(!a.focusSolo); else a.setFocusBlur(a.focusSolo || !a.focusBlur); } return; }
      if (inField) return;
      if (st.catPlacing && e.key.length === 1) return;   // katalogdan yerleştirirken W / H / D / R kısayoldur, komut satırına yazılmaz
      if (e.key === 'Escape') {
        // Yazılmış metin silinir; Esc ayrıca (eski komut satırındaki gibi) komutu / seçimi de kapatır.
        if (text) setCmdText('');
        // Ölçü komutu varsa Esc onu kapatır; çizimde kapatılacak bir şey yoksa ölçme sonucu / ölçü seçimi kapanır (Scene'in Esc'i çalışmaz).
        if ((dimActive() || !(active || st.planePick || st.selection.length || st.psel.length)) && dimEscape()) { e.preventDefault(); e.stopPropagation(); return; }
        // Çizim komutu / düzlem seçimi / çizim seçimi varsa Esc yalnız onu kapatır (Scene'in Esc'i çalışmaz).
        if (active || st.planePick || st.selection.length || st.psel.length) {
          e.preventDefault(); e.stopPropagation();
          if (!cancelCommand()) { setPlanePick(false); selectEntity(null); }
        } else if (st.activePlane !== 'ground' || st.session) {
          // Yüz kipinde boşta Esc = yüzden çık (yoksa Scene'e düşüp yüz + izolasyon açık kalıyordu). Adımda kaydedilmemiş değişiklik varsa çıkılmaz.
          e.preventDefault(); e.stopPropagation();
          if (sessionDirty()) useDraft.setState(s => ({ log: [...s.log.slice(-59), 'Unsaved changes on this step — Update or Cancel in the Sketch panel.'] }));
          else void exitFace();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (e.altKey || text) return;
        if (k === 'z' && (active || st.undoStack.length || (e.shiftKey && st.redoStack.length))) { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) redo(); else undo(); }
        else if (k === 'y' && st.redoStack.length) { e.preventDefault(); e.stopPropagation(); redo(); }
        else if (k === 'z' && !e.shiftKey && !formShopOpen() && dimUndo()) { e.preventDefault(); e.stopPropagation(); }   // çizimde geri alınacak yoksa son ölçü
        return;
      }
      if (e.altKey) return;
      if (e.key === 'Delete' && !active && st.selection.length && !text) { e.preventDefault(); e.stopPropagation(); eraseSelection(); return; }
      // Seçili ölçü: Delete onu siler (gövdeyi değil).
      if (e.key === 'Delete' && !text && !formShopOpen() && dimDelete()) { e.preventDefault(); e.stopPropagation(); return; }   // kapak formu atölyesinde gizli sahnenin ölçüsü silinmez
      // Ölçü yazısı girilirken boşluk onay değil, karakterdir.
      if (e.key === ' ' && dimTextEntry()) { e.preventDefault(); setCmdText(p => p + ' '); return; }
      if (e.key === 'Enter' || e.key === ' ') {
        const onControl = !!t?.closest?.('button,a,select,summary,[role="button"]');
        // Boşluk, yazılmış bir komut adını / değeri de onaylar (eski komut satırındaki gibi).
        const typedCmd = e.key === ' ' ? (isCommandName(text) || isDimCommand(text) || (!!text.trim() && (active || dimActive()))) : !!text.trim();
        if (active || dimActive() || typedCmd || (dimWantsEnter() && !onControl) || (st.planePick && !onControl) || (st.lastCmd && !onControl)) {
          e.preventDefault(); e.stopPropagation();
          if (onControl) t?.blur?.();
          executeCommand(text);
        }
        return;
      }
      if (e.key === 'Tab') { if (active && tabKey(text)) { e.preventDefault(); setCmdText(''); } return; }
      if (TERM_PASS_KEYS.includes(e.key) || (e.key.length > 1 && e.key.startsWith('F'))) return;
      if (e.key.length > 1 && e.key !== 'Backspace') return;
      if (e.key === 'Backspace' && !text) return;   // silinecek metin yok: tarayıcının / sahnenin işi
      if (/^[a-zA-Z0-9.,+\-*/()@<#]$/.test(e.key) || e.key === 'Backspace' || (dimTextEntry() && e.key.length === 1)) {
        e.preventDefault();
        setCmdText(prev => (e.key === 'Backspace' ? prev.slice(0, -1) : prev + e.key));
      }
    };
    return listen(window, { keydown: handleGlobalKeyDown }, true);
  }, []);
  return null;
};

/** Durum çubuğunda komut yankısı: etkin komutun istemi + seçenekleri (tıklanır) + yazılan metin. Komut ya da metin yoksa çizilmez. */
const CMD_CSS = `@keyframes yagoCaret{0%,49%{opacity:1}50%,100%{opacity:0}}
.yago-cmd-opt{height:17px;padding:0 6px;border:none;border-radius:4px;background:rgba(60,50,40,0.08);color:#57534e;font:500 10.5px ${UI_FONT};cursor:pointer;white-space:nowrap;flex-shrink:0}
.yago-cmd-opt:hover{background:#fff;color:#c2410c}
html[data-touch] .yago-cmd-opt{height:26px;padding:0 10px;font-size:11.5px;border-radius:6px}
.yago-cmd-on .yago-cmd-opt{background:rgba(255,255,255,0.2);color:#fff}
.yago-cmd-on .yago-cmd-opt:hover{background:#fffdf9;color:#c2410c}
.yago-cmd-on .yago-cmd-opt b{color:#fff !important;text-decoration:underline;text-underline-offset:2px}
.yago-cmd-on .yago-cmd-opt:hover b{color:#c2410c !important}`;
/** `prompt`: istem yazısı da gösterilsin mi (ölçü komutunda yönerge zaten durum çubuğunda adım adım yazılı → yalnız seçenekler + metin). */
const CmdEcho: React.FC<{ on: boolean; prompt: boolean }> = ({ on, prompt }) => {
  const text = useCmdLine(s => s.text);
  const draftCmd = useDraft(s => s.cmd), dimCmd = useDim(s => s.cmd), planePick = useDraft(s => s.planePick);
  const faceCand = useDraft(s => s.planeCandidate?.label ?? null);
  const cmd = dimCmd ?? draftCmd;
  const tt = useTouchText(), promptText = tt(!prompt ? '' : cmd ? cmd.prompt.replace(/^.*? {2}/, '') : !planePick ? ''
    : faceCand ? `${faceCand} — click its picture or right-click to draw on it · click again for the face behind` : 'Click a face to draw on — or an empty spot to draw freely');
  if (!cmd && !planePick && !text) return null;
  const ink = on ? '#ffffff' : '#44403c', soft = on ? 'rgba(255,255,255,0.7)' : '#9c9590';
  return (
    <div className={on ? 'yago-cmd-on' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flexShrink: prompt ? 1 : 0, maxWidth: '55%', overflow: 'hidden', fontFamily: UI_FONT }}>
      <style>{CMD_CSS}</style>
      {(prompt || !cmd) && <span style={{ color: on ? '#fff' : TT.promptClr, fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', flexShrink: 0 }}>
        {cmd ? cmd.id.replace('_', ' ') : planePick ? 'Plane' : 'Cmd'}
      </span>}
      {promptText && <span style={{ color: ink, fontSize: '11px', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
        {promptText}{cmd?.def ? <span style={{ color: soft }}> &lt;{cmd.def}&gt;</span> : null}</span>}
      {cmd && cmd.opts.length > 0 && cmd.opts.map(op => (
        <button key={op.key} className="yago-cmd-opt" title={`Type ${op.key}`} onMouseDown={e => e.preventDefault()} onClick={() => pickCmdOpt(op.key)}>
          <OptLabel label={op.label} k={op.key} />
        </button>
      ))}
      <span style={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, fontFamily: MONO_FONT, fontSize: '11.5px', fontWeight: 600, color: ink,
        padding: '0 6px', height: 18, borderRadius: 4, background: on ? 'rgba(255,255,255,0.16)' : 'rgba(60,50,40,0.06)' }}>
        <ChevronRight size={11} style={{ color: on ? '#fff' : TT.promptClr }} />{text}
        <span style={{ width: 1.5, height: 12, background: on ? '#fff' : '#ea580c', animation: 'yagoCaret 1s steps(1) infinite' }} />
      </span>
    </div>
  );
};

const TS = { ui: '12.5px', uiSep: '11.5px', ls: '0.012em', lsTight: '-0.005em' };
const T = {
  headerBg: '#fdfcfa', menuBg: 'linear-gradient(180deg,#f7f5f0 0%,#efece5 100%)', rowBg: 'linear-gradient(180deg,#f4f2ee 0%,#ebe8e2 100%)',
  groupBg: 'linear-gradient(180deg,#fdfcfa 0%,#f6f3ed 100%)', groupBorder: 'rgba(60,50,40,0.14)',
  groupShadow: '0 1.5px 3px rgba(40,30,20,0.09),0 0.5px 1px rgba(40,30,20,0.05),0 0 0 0.5px rgba(60,50,40,0.07),'
    + 'inset 0 0.5px 0 rgba(255,255,255,0.95),inset 0 -0.5px 0 rgba(140,120,100,0.06)',
  hdrBorder: '#e4dfd7', rowBorder: '#d6d1c8', menuBorder: '#dcd6cb',
  iconIdle: '#292524', iconHover: '#0c0a09', iconActive: '#ea580c',
  activeBg: 'rgba(234,88,12,0.08)', activeBord: 'rgba(234,88,12,0.28)', hoverBg: 'rgba(0,0,0,0.05)',
  textStrong: '#292524', textBody: '#44403c', textMute: '#706b65', textFaint: '#9c9590', textWhisper: '#c9c4be',
};

const TBTN_BASE: React.CSSProperties = {
  position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', width: '30px', height: '30px', borderRadius: '6px',
  border: 'none', flexShrink: 0, outline: 'none', transition: 'background 0.1s,color 0.1s,box-shadow 0.1s,transform 0.1s',
};
/** Araç çubuğu düğmesi. Açıklama yalnız tarayıcının ipucunda (title): alttaki siyah etiket şeridin altında kırpılıyordu — kaldırıldı. */
type TBtnProps = { icon: IconName; label: string; active?: boolean; disabled?: boolean; onClick?: () => void };
const TBtn: React.FC<TBtnProps> = ({ icon, label, active = false, disabled = false, onClick }) => {
  const [hov, hoverProps] = useHover();
  const color = disabled ? '#c4bfbb' : active ? T.iconActive : hov ? T.iconHover : T.iconIdle;
  const bg = !disabled && active ? T.activeBg : !disabled && hov ? T.hoverBg : 'transparent';
  return (
    <button title={label} disabled={disabled} onClick={onClick} {...hoverProps}
      style={{
        ...TBTN_BASE, background: bg, color, boxShadow: !disabled && active ? `0 0 0 1px ${T.activeBord}` : 'none',
        cursor: disabled ? 'not-allowed' : 'pointer', transform: hov && !disabled && !active ? 'scale(1.06)' : 'scale(1)',
      }}>
      <Icon name={icon} size={26} muted={disabled} />
    </button>
  );
};
const BTN_GROUP: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: '1px', padding: '2px', background: T.groupBg, border: `1px solid ${T.groupBorder}`,
  borderRadius: '8px', boxShadow: T.groupShadow, flexShrink: 0,
};
const BtnGroup: React.FC<{ children: React.ReactNode }> = ({ children }) => <div style={BTN_GROUP}>{children}</div>;
/* Grup başlığı: düğme grubunun altında ne işe yaradığını söyleyen küçük yazı (şerit / ribbon düzeni). */
const GROUP_CAP: React.CSSProperties = {
  fontSize: '9px', lineHeight: '10px', fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9c9590', whiteSpace: 'nowrap',
  fontFamily: UI_FONT, userSelect: 'none',
};
const CapGroup: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => {
  const hide = React.useContext(CapHideCtx);
  return (
    <div role="group" aria-label={label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', flexShrink: 0 }}>
      <BtnGroup>{children}</BtnGroup>
      {!hide && <span style={GROUP_CAP}>{label}</span>}
    </div>
  );
};
/** Gruplar arası ayırıcı — başlığın yüksekliği kadar yukarıda, düğmelerin ortasına hizalı. */
const CapSep: React.FC<{ m?: string }> = ({ m = '0 8px' }) => {
  const hide = React.useContext(CapHideCtx);
  return <div style={{ ...vline(18, 0.12, hide ? '0 5px' : m), marginBottom: hide ? 0 : '13px', flexShrink: 0 }} />;
};
const VLine: React.FC<{ h?: number; m?: string; o?: number }> = ({ h = 18, m = '0 8px', o = 0.12 }) => <div style={vline(h, o, m)} />;
/** Düğme grubu içi ayırıcı. */
const GroupSep = () => <VLine h={16} m="0 2px" o={0.14} />;
/** `keep`: yer daralınca en son kısalan (iş adı). Uzun ad alt satıra inmez, sonu … olur (tamamı üstüne gelince). */
const Breadcrumb: React.FC<{ label: string; value: string; color: string; keep?: boolean }> = ({ label, value, color, keep }) => (
  <div title={value} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontFamily: UI_FONT, minWidth: 0, flex: `0 ${keep ? 1 : 4} auto`, whiteSpace: 'nowrap' }}>
    <span style={{ fontSize: TS.ui, fontWeight: 400, letterSpacing: TS.ls, color: T.textFaint }}>{label}</span>
    <span style={{ fontSize: TS.uiSep, color: T.textWhisper, fontWeight: 300 }}>›</span>
    <span style={{ fontSize: TS.ui, fontWeight: 600, letterSpacing: TS.lsTight, color, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{value}</span>
  </div>
);

/** Menü tanımları: [ikon, etiket, kısayol]; '-' = ayırıcı. */
type MenuItem = [IconName | null, string, string] | '-';
const MENUS: Array<{ label: string; items: MenuItem[] }> = [
  { label: 'File', items: [['file-new', 'New Project', 'Ctrl+N'], ['open', 'Open Project...', 'Ctrl+O'], '-', ['save', 'Save', 'Ctrl+S'],
    ['save-as', 'Save As...', 'Ctrl+Shift+S'], '-', ['import', 'Import...', 'Ctrl+I'], ['export', 'Export...', 'Ctrl+E']] },
  { label: 'Edit', items: [['undo', 'Undo', 'Ctrl+Z'], ['redo', 'Redo', 'Ctrl+Y'], '-', ['cut', 'Cut', 'Ctrl+X'], ['copy', 'Copy', 'Ctrl+C'],
    ['paste', 'Paste', 'Ctrl+V'], '-', ['delete', 'Delete', 'Del']] },
  { label: 'View', items: [['grid', 'Show Grid', 'G'], ['layers', 'Show Layers', 'L'], ['eye', 'Visibility', 'V'], '-',
    ['view-solid', 'Solid View', '1'], ['view-wireframe', 'Wireframe View', '2'], ['view-xray', 'X-Ray View', '3'],
    ['view-render', 'Realtime Render', '4'], '-',
    [null, 'Zoom In', 'Ctrl++'], [null, 'Zoom Out', 'Ctrl+-'], [null, 'Fit to View', 'F']] },
  { label: 'Place', items: [['add-box', 'Add Box', 'B'], ['cylinder', 'Add Cylinder', 'C'], ['catalog', '3D Objects', '3'], '-',
    ['draw-rect', '2D Shapes', '2'], ['draw-drawing', 'Sketch Tools', 'L'], ['space', 'Space Tools', '']] },
  { label: 'Modify', items: [['move', 'Move', 'M'], ['rotate', 'Rotate', 'R'], ['scale', 'Scale', 'S'], '-',
    ['draw-mirror', 'Mirror', 'Mi'], ['draw-arrayrect', 'Array', 'Ar'], ['params', 'Edit', 'E']] },
  { label: 'Snap', items: [['snap-endpoint', 'Endpoint Snap', 'End'], ['snap-midpoint', 'Midpoint Snap', 'Mid'], ['snap-center', 'Center Snap', 'Cen'],
    ['snap-quadrant', 'Quadrant Snap', 'Qua'], ['snap-perpendicular', 'Perpendicular Snap', 'Per'], ['snap-intersection', 'Intersection Snap', 'Int'],
    ['snap-nearest', 'Nearest Snap', 'Nea'], '-', ['snap', 'Snap Settings', 'Ctrl+Snap']] },
  { label: 'Measure', items: [['dim-distance', 'Distance', 'D'], ['dim-angular', 'Angle', 'A'], ['area', 'Area', 'Ar'], '-',
    ['dim-linear', 'Add Dimension', 'DIM'], ['settings', 'Dimension Style', 'D'], '-', ['eye', 'Show / Hide Dimensions', ''], ['delete', 'Erase All Dimensions', '']] },
  { label: 'Display', items: [['monitor', 'Render Settings', 'R'], ['view-solid', 'View Modes', 'V'], ['cam-persp', 'Camera Settings', 'C'], '-',
    ['material', 'Material Editor', 'M'], ['light', 'Lighting', 'L']] },
  { label: 'Settings', items: [['settings', 'General Settings', 'Ctrl+,'], ['grid', 'Grid Settings', 'G'], ['ruler', 'Unit Settings', 'U'], '-',
    ['settings', 'Toolbar', 'T'], ['layout', 'Panel Layout', 'P']] },
  { label: 'Report', items: [['report', 'Project Report', 'Ctrl+R'], ['cutlist', 'Material List', 'Ctrl+L'],
    ['report', 'Dimension Report', 'Ctrl+M'], '-', ['export', 'PDF Export', 'Ctrl+P'], ['export', 'Excel Export', 'Ctrl+E']] },
  { label: 'Window', items: [['window', 'New Window', 'Ctrl+N'], ['layout', 'Window Layout', 'Ctrl+W'], '-',
    ['fullscreen', 'Full Screen', 'F11'], ['layout', 'Hide Panels', 'Tab']] },
  { label: 'Help', items: [['help', 'User Manual', 'F1'], ['help', 'Keyboard Shortcuts', 'Ctrl+?'], ['monitor', 'Video Tutorials', 'Ctrl+T'], '-',
    ['help', 'About', 'Ctrl+H'], ['help', 'Check Updates', 'Ctrl+U']] },
];
const MENU_ACTIONS: Record<string, ViewMode> = { 'Solid View': ViewMode.SOLID, 'Wireframe View': ViewMode.WIREFRAME, 'X-Ray View': ViewMode.XRAY, 'Realtime Render': ViewMode.RENDER };
/** Measure menüsü → ölçülendirme komutları (Dim.ts). */
const MENU_COMMANDS: Record<string, string> = {
  Distance: 'DIST', Angle: 'MEASUREANGLE', Area: 'AREA', 'Add Dimension': 'DIM', 'Dimension Style': 'DIMSTYLE', 'Show / Hide Dimensions': 'DIMVIS',
  'Erase All Dimensions': 'DIMCLEAR',
};

const TOOLBAR_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap');
  @keyframes tb-in{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:translateY(0)}}
  .tb-drop{animation:tb-in 0.11s ease-out forwards;}
  .tb-dot{position:absolute;bottom:-1px;left:50%;transform:translateX(-50%);width:18px;height:2px;border-radius:99px;
    background:linear-gradient(90deg,transparent,#f97316 50%,transparent);}
  .tb-mi:hover{background:#fff7ed!important;color:#ea580c!important;}
  .tb-scroll{overflow-x:auto;overflow-y:hidden;scrollbar-width:none;-webkit-overflow-scrolling:touch;}
  .tb-scroll::-webkit-scrollbar{display:none;}
  .tb-scroll > *{flex-shrink:0;}
  .tb-pm-sec{display:flex;align-items:center;justify-content:space-between;width:100%;height:34px;padding:0 10px;border:none;outline:none;background:transparent;
    border-radius:7px;cursor:pointer;font-family:inherit;font-size:12.5px;font-weight:550;color:#292524;}
  .tb-pm-sec:hover,.tb-pm-sec[aria-expanded="true"]{background:#f4f1ea;}
  .tb-pm-sec[aria-expanded="true"]{color:#ea580c;}
`;
/* Üst şeritlerin yüksekliği — sol kenar çubuğu bunların altından başlar (store.useChrome().top). Başlık ve araç satırı grup başlıkları için yüksek. */
const { header: HEADER_H, menu: MENU_H, tool: TOOL_H } = CHROME_H;
/* TELEFON KİPİ: bkz. store.useChrome (CHROME_H.phoneW / phoneH). */
const { phHeader: PH_HEADER_H, phTool: PH_TOOL_H } = CHROME_H;
/** Telefon kipinde grup yazıları (CapGroup) gizli. */
const CapHideCtx = React.createContext(false);
const HEADER_ROW: React.CSSProperties = {
  position: 'relative', display: 'flex', alignItems: 'center', height: `${HEADER_H}px`, padding: '0 18px', background: T.headerBg,
  borderBottom: `1px solid ${T.hdrBorder}`, boxShadow: '0 1px 0 rgba(255,255,255,0.5)', gap: '12px',
};
const SEARCH_INPUT: React.CSSProperties = {
  width: '180px', height: '28px', paddingLeft: '31px', paddingRight: '10px', fontSize: TS.ui, fontFamily: UI_FONT, fontWeight: 400,
  letterSpacing: TS.ls, color: T.textStrong, background: '#f7f6f3', border: `1px solid ${T.groupBorder}`, borderRadius: '7px', outline: 'none',
  boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.04)', transition: 'border-color 0.15s,box-shadow 0.15s,background 0.15s',
};
const MENU_BAR: React.CSSProperties = {
  position: 'relative', display: 'flex', alignItems: 'center', height: `${MENU_H}px`, padding: '0 14px', background: T.menuBg,
  borderBottom: `1px solid ${T.menuBorder}`,
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.85),inset 0 -1px 0 rgba(140,120,100,0.08),inset 1px 0 0 rgba(255,255,255,0.4),'
    + 'inset -1px 0 0 rgba(140,120,100,0.04),0 1px 0 rgba(255,255,255,0.45),0 2px 4px -1px rgba(60,50,40,0.06)',
};
const MENU_GRAIN: React.CSSProperties = {
  position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 0.6,
  backgroundImage: 'repeating-linear-gradient(0deg,rgba(255,255,255,0) 0px,rgba(255,255,255,0) 2px,rgba(140,120,100,0.012) 2px,rgba(140,120,100,0.012) 3px)',
};
const menuBtnStyle = (on: boolean): React.CSSProperties => ({
  height: '100%', padding: '0 13px', fontSize: TS.ui, fontFamily: UI_FONT, fontWeight: on ? 600 : 450, letterSpacing: on ? TS.lsTight : TS.ls,
  color: on ? '#ea580c' : T.textMute, background: on ? 'linear-gradient(180deg,#fff7ed 0%,#ffedd5 100%)' : 'transparent',
  boxShadow: on ? '0 0 0 0.5px rgba(234,88,12,0.12),inset 0 1px 0 rgba(255,255,255,0.9),inset 0 -1px 0 rgba(234,88,12,0.06)' : 'none',
  border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', position: 'relative', outline: 'none', borderRadius: '5px',
  transition: 'color 0.12s,background 0.12s,box-shadow 0.12s,letter-spacing 0.12s',
});
const MENU_DROP: React.CSSProperties = {
  position: 'absolute', left: 0, top: '100%', marginTop: '5px', width: '216px', background: '#ffffff', border: `1px solid ${T.hdrBorder}`,
  borderRadius: '10px', padding: '5px', zIndex: 50,
  boxShadow: '0 12px 36px -4px rgba(40,30,20,0.14),0 4px 12px -2px rgba(40,30,20,0.06),0 0 0 0.5px rgba(40,30,20,0.04)',
};
const MENU_ITEM: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', height: '30px', padding: '0 10px', fontSize: TS.ui,
  fontFamily: UI_FONT, fontWeight: 420, letterSpacing: TS.ls, color: T.textBody, background: 'transparent', border: 'none', cursor: 'pointer',
  borderRadius: '6px', outline: 'none', transition: 'background 0.08s,color 0.08s',
};
const MENU_SHORTCUT: React.CSSProperties = { fontFamily: MONO_FONT, fontSize: '10px', letterSpacing: '0.03em', color: T.textFaint, fontWeight: 400 };
const TOOL_ROW: React.CSSProperties = {
  position: 'relative', display: 'flex', alignItems: 'center', height: `${TOOL_H}px`, padding: '0 14px', background: T.rowBg,
  borderBottom: `1px solid ${T.rowBorder}`,
  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.85),inset 0 -1px 0 rgba(140,120,100,0.06),0 1px 4px rgba(60,50,40,0.04)',
};

/** `edit`: seçim araçlarının sonuna eklenen düğme (CadApp verir: Delete — ModuleTools). */
export const Toolbar: React.FC<{ onOpenCatalog: () => void; edit?: React.ReactNode }> = ({ onOpenCatalog, edit }) => {
  const s = useStoreFields('setActiveTool', 'activeTool', 'addShape', 'selectedShapeId',
    'viewMode', 'setViewMode', 'shapes', 'updateShape', 'deleteShape',
    'panelSelectMode', 'setPanelSelectMode', 'showOutlines', 'setShowOutlines');
  const { activeTool, setActiveTool, selectedShapeId, panelSelectMode } = s;
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const dimCmdId = useDim(d => d.cmd?.id ?? null);
  const selectedShape = shapeById(selectedShapeId, s.shapes);
  const isBoxSelected = selectedShape?.type === 'box';
  React.useEffect(() => { if (panelSelectMode && activeTool !== Tool.SELECT) setActiveTool(Tool.SELECT); }, [panelSelectMode, activeTool, setActiveTool]);

  const handleAddBox = async (e?: React.MouseEvent) => {
    e?.preventDefault(); e?.stopPropagation();
    if (useAppStore.getState().drawerEdit || useAppStore.getState().tempBodyId) return;   // çekmece atölyesinde / katalog modülü düzenlenirken sahneye başka gövde eklenmez
    try {
      const w = 600, h = 600, d = 600;
      const rs = await createReplicadBox({ width: w, height: h, depth: d });
      s.addShape({
        id: `box-${Date.now()}`, type: 'box', geometry: convertReplicadToThreeGeometry(rs), replicadShape: rs,
        position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: '#2563eb', parameters: { width: w, height: h, depth: d },
      });
    } catch (err) { alert(`Failed to add box: ${(err as Error).message}`); }
  };
  const toolBtn = (icon: IconName, label: string, tool: Tool, disabled = false) => (
    <TBtn icon={icon} label={label} active={activeTool === tool} disabled={disabled} onClick={() => setActiveTool(tool)} />
  );
  const dimBtn = (icon: IconName, label: string, id: string) => (
    <TBtn icon={icon} label={label} active={dimCmdId === id} onClick={() => { if (dimCmdId === id) cancelDim(); else startDim(id); }} />
  );
  const noSel = !selectedShapeId;
  const { phone, w: winW } = useChrome(), tight = winW < CHROME_H.tightW, snug = winW < 1000;
  const runMenu = (label: string) => {
    const vm = MENU_ACTIONS[label], dc = MENU_COMMANDS[label]; if (vm) s.setViewMode(vm); if (dc) dimRoute(dc);
    if (label === 'Save') void saveProject();
  };
  // Açık çizim (ERP'deki ana liste satırı) ve firma — başlıktaki yol + kayıt durumu.
  const companyName = useSession(x => x.company?.name) ?? '—';
  const doc = useDoc();
  const docTitle = doc.job ? `#${doc.job.no} · ${doc.job.name}` : 'Untitled';

  return (
    <CapHideCtx.Provider value={phone}>
      <style>{TOOLBAR_CSS}</style>
      <div className="flex flex-col select-none" style={{ fontFamily: UI_FONT }}>
        <div className={phone ? 'tb-scroll' : undefined} style={phone ? { ...HEADER_ROW, height: `${PH_HEADER_H}px`, padding: '0 8px', gap: '8px' } : HEADER_ROW}>
          <img src="/yago_logo.png" alt="YAGO" style={{ height: phone ? '20px' : '26px', width: 'auto', objectFit: 'contain', flexShrink: 0 }} />
          {phone ? <PhoneMenu run={runMenu} /> : <>
            {!tight && <><VLine h={20} m="0" o={0.18} /><Breadcrumb label="Company" value={companyName} color="#d9540a" /></>}
            {doc.job?.customer_name && !snug && <><VLine h={20} m="0" o={0.18} /><Breadcrumb label="Customer" value={doc.job.project_name ? `${doc.job.customer_name} · ${doc.job.project_name}` : doc.job.customer_name} color={T.textBody} /></>}
            <VLine h={20} m="0" o={0.18} />
            <Breadcrumb label="Job" value={docTitle} color={T.textStrong} keep />
            {/* Kayıt durumu: kaydediliyor · kaydedilmemiş değişiklik · son işlem notu. */}
            <span title={doc.savedAt ? `Last saved ${new Date(doc.savedAt).toLocaleString()}` : 'Not saved yet'}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '11.5px', letterSpacing: TS.ls, whiteSpace: 'nowrap', flexShrink: 0, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis',
                color: doc.note?.tone === 'err' ? '#b91c1c' : doc.saving ? T.textMute : doc.note ? '#15803d' : doc.dirty ? '#c2410c' : T.textFaint }}>
              {(doc.saving || doc.dirty || doc.note) && <span style={{ width: 6, height: 6, borderRadius: 99, background: 'currentColor', opacity: doc.saving ? 0.5 : 0.9 }} />}
              {doc.saving ? 'Saving…' : doc.note ? doc.note.text : doc.dirty ? 'Unsaved changes' : doc.savedAt ? 'Saved' : ''}
            </span>
          </>}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            {!phone && !tight && <div style={{ position: 'relative', display: 'flex', alignItems: 'center', marginBottom: '13px' }}>
              <span style={{ position: 'absolute', left: '10px', pointerEvents: 'none', color: '#b0aaa4', display: 'inline-flex' }}>
                <Icon name="search" size={15} />
              </span>
              <input type="text" placeholder="Search..." style={SEARCH_INPUT}
                onFocus={e => paint(e.currentTarget, {
                  borderColor: '#f97316', boxShadow: '0 0 0 2.5px rgba(249,115,22,0.14),inset 0 1px 2px rgba(0,0,0,0.03)', background: '#fff',
                })}
                onBlur={e => paint(e.currentTarget, { borderColor: T.groupBorder, boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.04)', background: '#f7f6f3' })} />
            </div>}
            {!phone && !tight && <CapSep m="0 6px" />}
            <CapGroup label="Select"><SelectModeSeg panel={panelSelectMode} compact={phone} onPick={s.setPanelSelectMode} /></CapGroup>
            <CapSep m="0 4px" />
            <CapGroup label="View">
              <ViewModeMenu mode={s.viewMode} onPick={s.setViewMode} />
              <ToggleIconButton active={s.showOutlines} onClick={() => s.setShowOutlines(!s.showOutlines)}
                title={s.showOutlines ? 'Body outline: always on — click for automatic' : 'Body outline: automatic — hidden once a body has panels. Click to keep it on'} icon="outlines" />
            </CapGroup>
            {/* Perspektif ↔ ortografik geçişi otomatik (CameraController / __cameraAuto); Ortho (F8) çizim panelinin Drafting aids bölümünde. */}
            <CapSep m="0 4px" />
            <CapGroup label="App">
              {/* Dar telefonda (dikey) çıkış düğmesi ekran dışında kalmasın: Settings / Help "Menu" kartında da var. */}
              {!(phone && winW < 480) && <><IconButton icon="settings" title="Settings" /><IconButton icon="help" title="Help" /><GroupSep /></>}
              <IconButton icon="exit" title="Back to the panel" tone="exit" onClick={() => doc.exit?.()} />
            </CapGroup>
          </div>
        </div>

        {!phone && <div style={MENU_BAR}>
          <div style={MENU_GRAIN} />
          {MENUS.map(menu => {
            const on = activeMenu === menu.label;
            return (
              <div key={menu.label} style={{ position: 'relative', height: '100%', zIndex: 1 }}>
                <button style={snug ? { ...menuBtnStyle(on), padding: '0 8px' } : menuBtnStyle(on)} onClick={() => setActiveMenu(on ? null : menu.label)}
                  onMouseEnter={e => {
                    if (activeMenu) setActiveMenu(menu.label);
                    if (!on) paint(e.currentTarget, {
                      color: T.textStrong, background: 'linear-gradient(180deg,#fdfcfa 0%,#f4f1ea 100%)',
                      boxShadow: '0 0 0 0.5px rgba(60,50,40,0.08),inset 0 1px 0 rgba(255,255,255,0.9)',
                    });
                  }}
                  onMouseLeave={e => { if (!on) paint(e.currentTarget, { color: T.textMute, background: 'transparent', boxShadow: 'none' }); }}>
                  {menu.label}
                  {on && <div className="tb-dot" />}
                </button>
                {on && (
                  <div className="tb-drop" onMouseLeave={() => setActiveMenu(null)} style={MENU_DROP}>
                    {menu.items.map((item, i) => item === '-'
                      ? <div key={i} style={{ height: '1px', background: '#f0ede8', margin: '3px 0' }} />
                      : (
                        <button key={i} className="tb-mi" style={MENU_ITEM}
                          onClick={() => { runMenu(item[1]); setActiveMenu(null); }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ width: 16, display: 'inline-flex', color: T.textStrong }}>{item[0] && <Icon name={item[0]} size={16} />}</span><span>{item[1]}</span>
                          </div>
                          <span style={MENU_SHORTCUT}>{item[2]}</span>
                        </button>
                      ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>}

        <div className={phone ? 'tb-scroll' : undefined} style={phone ? { ...TOOL_ROW, height: `${PH_TOOL_H}px`, padding: '0 8px' } : TOOL_ROW}>
          <CapGroup label="File"><TBtn icon="file-new" label="New (Ctrl+N)" /><TBtn icon="save" label={doc.saving ? 'Saving…' : 'Save to the cloud (Ctrl+S)'} active={doc.dirty} disabled={doc.saving || !doc.job} onClick={() => void saveProject()} /><TBtn icon="save-as" label="Save As" /></CapGroup>
          <CapSep />
          <CapGroup label="History"><TBtn icon="undo" label="Undo (Ctrl+Z)" /><TBtn icon="redo" label="Redo (Ctrl+Y)" /></CapGroup>
          <CapSep />
          <CapGroup label="Select & transform">
            {toolBtn('select', 'Select (V)', Tool.SELECT)}
            {toolBtn('move', 'Move (M)', Tool.MOVE, noSel)}
            {toolBtn('move-p2p', 'Point to Point', Tool.POINT_TO_POINT_MOVE, noSel)}
            {toolBtn('rotate', 'Rotate (R)', Tool.ROTATE, noSel)}
            {toolBtn('scale', isBoxSelected ? 'Scale — disabled for box' : 'Scale (S)', Tool.SCALE, noSel || isBoxSelected)}
            {edit && <><GroupSep />{edit}</>}
          </CapGroup>
          <CapSep />
          <CapGroup label="Bodies">
            <AddBoxButton onClick={handleAddBox} />
            <GroupSep />
            <IconButton icon="catalog" title="Catalog" onClick={onOpenCatalog} />
          </CapGroup>
          <CapSep />
          {/* Ölçülendirme: en gerekli dört araç (ötekiler komut satırından ve Measure menüsünden). Etkin araca yeniden basmak kapatır. */}
          <CapGroup label="Measure">
            {dimBtn('dim-linear', 'Dimension — click an edge or two points; drag above / beside / across for horizontal, vertical, aligned (DIM)', 'DIM')}
            {dimBtn('dim-angular', 'Angle between two edges (DAN)', 'DIMANGULAR')}
            <GroupSep />
            {dimBtn('dim-distance', 'Measure distance — leaves nothing on the model (DI)', 'DIST')}
            {dimBtn('dim-hole', 'Hole — diameter and depth, click its round edge (HL)', 'HOLE')}
          </CapGroup>
        </div>
      </div>
    </CapHideCtx.Provider>
  );
};
/** SEÇİM KİPİ (Goker, 22 Ara 2026: "panel seçim ve modül seçim modunun düğmesini daha anlaşılır hale getir"): iki kip yan yana, adlarıyla. Etkin olan
 *  sahnedeki seçim rengini taşır — Module turuncu (bütün blok), Panel çelik mavisi (tek panel). Resim: aynı küp; bütünü dolu / yalnız bir yüzü dolu. */
const SelectModeSeg: React.FC<{ panel: boolean; compact: boolean; onPick: (panel: boolean) => void }> = ({ panel, compact, onPick }) => (
  <div role="radiogroup" aria-label="What a click selects" style={{ display: 'flex', gap: 2 }}>
    {([[false, 'Module', '#c2410c', '#fff1e6', 'rgba(234,88,12,0.30)', 'Click selects the whole module · double-click it to edit its panels'],
      [true, 'Panel', '#c2410c', '#fff1e6', 'rgba(234,88,12,0.30)', 'Click selects a single panel · click again for the one behind it']] as const).map(([v, label, ink, bg, ring, tip]) => {
      const on = panel === v;
      return (
        <button key={label} type="button" role="radio" aria-checked={on} title={tip} data-select-mode={label.toLowerCase()} onClick={() => { if (!on) onPick(v); }}
          className={`${ICON_BTN} cursor-pointer ${on ? '' : 'hover:bg-stone-100'}`}
          style={{ height: 30, padding: compact ? '0 6px' : '0 10px 0 7px', gap: 6, fontFamily: UI_FONT, fontSize: 12, fontWeight: on ? 640 : 500, letterSpacing: TS.ls, whiteSpace: 'nowrap',
            color: on ? ink : '#57534e', background: on ? bg : undefined, boxShadow: on ? `inset 0 0 0 1px ${ring}` : undefined }}>
          <svg width={18} height={18} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinejoin="round" aria-hidden>
            <path d="M9 1.8 15.4 5v8L9 16.2 2.6 13V5z" fill="currentColor" fillOpacity={v ? 0 : 0.26} strokeOpacity={v ? 0.55 : 1} />
            <path d="M2.6 5 9 8.2 15.4 5M9 8.2v8" strokeOpacity={v ? 0.55 : 1} />
            {v && <path d="M2.6 5 9 8.2v8L2.6 13z" fill="currentColor" fillOpacity={0.7} />}
          </svg>
          {!compact && label}
        </button>
      );
    })}
  </div>
);
/** GÖRÜNÜM KİPİ MENÜSÜ: düğme etkin kipin ikonunu gösterir; basınca aşağı doğru dört kip açılır (dolu · tel · X-ray · gerçek zamanlı render). */
const VIEW_MODES: [ViewMode, IconName, string, string][] = [
  [ViewMode.SOLID, 'view-solid', 'Solid', 'Shaded panels with edges'],
  [ViewMode.WIREFRAME, 'view-wireframe', 'Wireframe', 'Edges only'],
  [ViewMode.XRAY, 'view-xray', 'X-Ray', 'See-through panels'],
  [ViewMode.RENDER, 'view-render', 'Realtime render', 'Walk through the rendered scene'],
];
const ViewModeMenu: React.FC<{ mode: ViewMode; onPick: (m: ViewMode) => void }> = ({ mode, onPick }) => {
  const [open, setOpen] = useState(false), btn = useRef<HTMLButtonElement>(null), [pos, setPos] = useState({ left: 0, top: 0 });
  const cur = VIEW_MODES.find(v => v[0] === mode) ?? VIEW_MODES[0];
  useEscapeOwner('view-mode-menu', open);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { const t = e.target as HTMLElement | null; if (!t?.closest?.('[data-view-menu]')) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    const offA = listen(window, { pointerdown: down, keydown: key }, true), offB = listen(window, { resize: () => setOpen(false) });
    return () => { offA(); offB(); };
  }, [open]);
  const W = 236;
  return <>
    <button ref={btn} type="button" data-view-menu="btn" aria-haspopup="menu" aria-expanded={open} title={`View: ${cur[2]} — click to change`}
      onClick={() => {
        if (!open) { const r = btn.current!.getBoundingClientRect(); setPos({ left: Math.max(6, Math.min(Math.round(r.left), window.innerWidth - W - 6)), top: Math.round(r.bottom + 7) }); }
        setOpen(!open);
      }}
      style={{ width: 40, height: 30, gap: 1 }}
      className={`${ICON_BTN} cursor-pointer ${open || mode === ViewMode.RENDER
        ? 'bg-[#fff1e6] text-[#ea580c] shadow-[inset_0_0_0_1px_rgba(234,88,12,0.28)]' : 'text-stone-800 hover:bg-stone-100 hover:text-black'}`}>
      <Icon name={cur[1]} size={26} />
      <ChevronRight size={9} strokeWidth={2.6} style={{ transform: open ? 'rotate(-90deg)' : 'rotate(90deg)', transition: 'transform .16s', opacity: 0.6, marginLeft: -1 }} />
    </button>
    {open && createPortal(
      <div data-view-menu="card" role="menu" className="tb-drop" style={{ ...MENU_DROP, position: 'fixed', left: pos.left, top: pos.top, marginTop: 0, zIndex: 80, width: W, fontFamily: UI_FONT }}>
        {VIEW_MODES.map(([m, icon, label, hint], i) => {
          const on = m === mode;
          return <React.Fragment key={m}>
            {i === 3 && <div style={{ height: '1px', background: '#f0ede8', margin: '4px 0' }} />}
            <button type="button" role="menuitemradio" aria-checked={on} className="tb-mi" onClick={() => { onPick(m); setOpen(false); }}
              style={{ ...MENU_ITEM, height: 40, padding: '0 9px 0 7px', justifyContent: 'flex-start', gap: 9, background: on ? '#fff7ed' : 'transparent', color: on ? '#ea580c' : T.textBody }}>
              <span style={{ width: 26, height: 26, display: 'inline-flex', flexShrink: 0, color: on ? '#ea580c' : T.textStrong }}><Icon name={icon} size={26} /></span>
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0, lineHeight: 1.25 }}>
                <span style={{ fontWeight: on ? 600 : 500 }}>{label}</span>
                <span style={{ fontSize: '10.5px', color: '#a8a29e', fontWeight: 400, whiteSpace: 'nowrap' }}>{hint}</span>
              </span>
              {on && <span style={{ marginLeft: 'auto', width: 6, height: 6, borderRadius: 99, background: '#ea580c', flexShrink: 0 }} />}
            </button>
          </React.Fragment>;
        })}
      </div>, document.body)}
  </>;
};
/** TELEFON MENÜSÜ: menü satırının yerine başlıkta "☰" — açılan kartta menüler alt alta (dokununca öğeleri açılır), öğe çalışınca kart kapanır. */
const PhoneMenu: React.FC<{ run: (label: string) => void }> = ({ run }) => {
  const [open, setOpen] = useState(false), [sec, setSec] = useState<string | null>(null), btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState({ left: 8, top: PH_HEADER_H });
  useEscapeOwner('phone-menu', open);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { const t = e.target as HTMLElement | null; if (!t?.closest?.('[data-phone-menu]')) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    const offA = listen(window, { pointerdown: down, keydown: key }, true), offB = listen(window, { resize: () => setOpen(false) });
    return () => { offA(); offB(); };
  }, [open]);
  return <>
    <button ref={btn} type="button" data-phone-menu="btn" aria-expanded={open} aria-label="Menu" title="Menu — File · Edit · View · Place · Modify · Snap · Measure · Display · Settings · Report · Window · Help"
      onClick={() => { if (!open) { const r = btn.current!.getBoundingClientRect(); setPos({ left: Math.max(6, Math.round(r.left)), top: Math.round(r.bottom + 6) }); } setOpen(!open); }}
      style={{ ...BTN_GROUP, height: '32px', padding: '0 10px 0 8px', gap: '6px', cursor: 'pointer', color: open ? '#ea580c' : T.textStrong, fontFamily: UI_FONT, fontSize: TS.ui, fontWeight: 600 }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h10" /></svg>
      Menu
    </button>
    {open && createPortal(
      <div data-phone-menu="card" className="tb-drop" style={{ ...MENU_DROP, position: 'fixed', left: pos.left, top: pos.top, marginTop: 0, zIndex: 80,
        width: `min(280px, calc(var(--app-w, 100vw) - ${pos.left + 8}px))`, maxHeight: `calc(var(--app-h, 100vh) - ${pos.top + 12}px)`, overflowY: 'auto', fontFamily: UI_FONT }}>
        {MENUS.map(m => {
          const on = sec === m.label;
          return (
            <div key={m.label}>
              <button type="button" className="tb-pm-sec" aria-expanded={on} onClick={() => setSec(on ? null : m.label)}>
                {m.label}
                <ChevronRight size={13} strokeWidth={2.2} style={{ transform: on ? 'rotate(90deg)' : 'none', transition: 'transform .16s', color: on ? '#ea580c' : '#a8a29e' }} />
              </button>
              {on && <div style={{ padding: '2px 0 4px 8px' }}>
                {m.items.map((item, i) => item === '-'
                  ? <div key={i} style={{ height: '1px', background: '#f0ede8', margin: '3px 0' }} />
                  : (
                    <button key={i} className="tb-mi" style={MENU_ITEM} onClick={() => { run(item[1]); setOpen(false); }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ width: 16, display: 'inline-flex', color: T.textStrong }}>{item[0] && <Icon name={item[0]} size={16} />}</span><span>{item[1]}</span>
                      </div>
                      <span style={MENU_SHORTCUT}>{item[2]}</span>
                    </button>
                  ))}
              </div>}
            </div>
          );
        })}
      </div>, document.body)}
  </>;
};

const SB = {
  bg:            '#f3f0ea',
  contentBg:     '#f8f6f2',
  tabStripBg:    '#fcfbf9',
  border:        '#d9d3ca',
  borderSoft:    '#e4dfd7',
  groupBorder:   'rgba(60,50,40,0.14)',
  hairline:      'rgba(60,50,40,0.08)',
  panelShadow:   '4px 0 18px -8px rgba(40,30,20,0.12),1px 0 2px rgba(40,30,20,0.06)',
  textPrimary:   '#1c1917',
  textSecondary: '#44403c',
  textTertiary:  '#706b65',
  textMuted:     '#9c9590',
  accent:        '#ea580c',
  accentSoft:    '#fff7ed',
  accentGradient:'linear-gradient(90deg,transparent,#f97316 50%,transparent)',
};
const SIDEBAR_WIDTH = 528 + RAIL_W;   // içerik + dikey araç rayı (480'de panel adı sütunu ~57 px'e düşüyordu)
/** Accessories › Panel rules açıkken sabit şerit bu genişliğe açılır (büyük dolap görünümü + kenar tablosu); pencere darsa sahneye en az
 *  `SIDEBAR_SCENE_MIN` px kalacak kadar. Başka sekmeye / kategoriye geçince eski genişliğe döner. */
const SIDEBAR_WIDE = 760 + RAIL_W, SIDEBAR_SCENE_MIN = 380;
/* KÜÇÜK EKRAN (8" tablet — Goker, 14 Ara 2026: "soldaki bar ekranı tam kaplamasın, panel listesi varken ekranı görebileyim; kaplayacaksa da tam
   kaplasın"). Pencere `COMPACT_W`den darsa:
   · yalnız PARÇA LİSTESİ görünürken çubuk `SIDEBAR_SLIM` olur (satırda ölçü yazısı gizlenir — Assembly.LIST_CSS) → sahne listenin yanında görünür;
   · bir kart / araç / düzenleyici açılınca olağan enine döner; yanında `COVER_MIN`den az sahne kalacaksa ekranı TAM kaplar;
   · sahnede tıklama bekleyen araçta (Panel, Shelf …) sahneye en az `COVER_MIN` bırakır;
   · sağa açılan panel (çekmece · menteşe · iç çekmece sahnesi) varken araç rayı gizlenir, panel kalan ekranı tam kaplar. */
export const COMPACT_W = 1200;
const SIDEBAR_SLIM = 356 + RAIL_W, COVER_MIN = 260, SIDE_PANEL_MIN = 460, SIDE_DOCK_MIN = 480;
/** Çekmece kasası arayüzü (içinde kasanın sahnesiyle) bu enle açılır. Ekran darsa DARALAN ana sahnedir (yalnız donmuş resmi durur):
 *  arayüz ve kasanın sahnesi küçülmez; ekran bu enden de darsa arayüz ekranın tamamını alır. */
const DRAWER_DOCK_W = 1040;
/** Ray düzenleyici (Accessories › Drawer rails, içinde rayın kendi 3B sahnesi) açıkken sabit şerit bu genişliğe açılır; ana sahneye en az
 *  `SIDEBAR_SCENE_MIN` px kalır. Dar kalırsa düzenleyici sahneyi kılavuzun üstüne alır. */
const RAIL_DOCK_W = 1240 + RAIL_W;
const VSEP = vline(22);
const ACCENT_UNDERLINE = (width: string): React.CSSProperties => ({
  position: 'absolute', bottom: '-1px', left: '50%', transform: 'translateX(-50%)', width, height: '2px', background: SB.accentGradient, borderRadius: '99px',
});

const TabBtn: React.FC<{ active: boolean; onClick: () => void; icon: React.ReactNode; label: string; /** dar çubuk: etkin olmayan sekmede yalnız ikon */ tight?: boolean }> = ({ active, onClick, icon, label, tight }) => {
  const [hov, hoverProps] = useHover();
  return (
    <button onClick={onClick} {...hoverProps} title={tight && !active ? label : undefined} aria-label={label}
      style={{
        height: '100%', padding: tight ? (active ? '0 12px' : '0 11px') : '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px',
        background: active ? '#ffffff' : hov ? 'rgba(60,50,40,0.045)' : 'transparent',
        border: 'none', cursor: 'pointer', outline: 'none', position: 'relative',
        color: active ? SB.accent : hov ? SB.textPrimary : SB.textTertiary,
        fontSize: '12px', fontWeight: active ? 600 : 500, letterSpacing: '0.01em', fontFamily: UI_FONT,
        transition: 'color 0.12s,background 0.12s', flexShrink: 0,
      }}>
      {icon}{(!tight || active) && <span>{label}</span>}
      {active && <div style={ACCENT_UNDERLINE('calc(100% - 24px)')} />}
    </button>
  );
};

const EMPTY_WRAP: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '320px', padding: '24px 32px',
  textAlign: 'center', animation: 'ls-empty-in 0.3s ease-out forwards',
};
const EMPTY_ICON: React.CSSProperties = {
  position: 'relative', width: '48px', height: '48px', borderRadius: '12px', background: '#ffffff', border: `1px solid ${SB.borderSoft}`,
  display: 'flex', alignItems: 'center', justifyContent: 'center', color: SB.textTertiary, marginBottom: '14px',
};
const EMPTY_GLOW: React.CSSProperties = {
  position: 'absolute', top: '-3px', right: '-3px', width: '10px', height: '10px', borderRadius: '50%',
  background: 'radial-gradient(circle,rgba(234,88,12,0.18),transparent 70%)',
};
const EMPTY_HINT: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 11px', background: '#ffffff', border: `1px solid ${SB.borderSoft}`, borderRadius: '99px',
};
const EmptyState: React.FC<{ icon: React.ReactNode; title: string; description: string; hint?: string }> = ({ icon, title, description, hint }) => (
  <div style={EMPTY_WRAP}>
    <div style={EMPTY_ICON}>
      {icon}
      <div style={EMPTY_GLOW} />
    </div>
    <span style={{ color: SB.textPrimary, fontSize: '13.5px', fontWeight: 600, letterSpacing: '-0.01em', marginBottom: '6px' }}>{title}</span>
    <span style={{
      color: SB.textTertiary, fontSize: '11.5px', fontWeight: 400, letterSpacing: '0.015em', lineHeight: 1.55, maxWidth: '260px', marginBottom: '16px',
    }}>{description}</span>
    {hint && <div style={EMPTY_HINT}>
      <div style={{ width: '4px', height: '4px', borderRadius: '50%', background: SB.accent }} />
      <span style={{ fontSize: '10.5px', fontWeight: 500, letterSpacing: '0.015em', color: SB.textSecondary }}>{hint}</span>
    </div>}
  </div>
);

const SIDEBAR_CSS = `
@keyframes ls-glow-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes ls-empty-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
/* Sol araç rayı kendi içinde kayar: yerli kaydırma çubuğu gizli (oklar + konum çizgisi var). */
.yago-rail-scroll { scrollbar-width: none; -ms-overflow-style: none; }
.yago-rail-scroll::-webkit-scrollbar { display: none; }
.yago-rail-pos { position: absolute; right: 1px; width: 2px; border-radius: 2px; background: #ea580c; opacity: 0.28; pointer-events: none; z-index: 2;
  transition: opacity 0.2s, top 0.08s linear; }
.yago-rail:hover .yago-rail-pos { opacity: 0.8; }
/* Kapak şemasındaki kulp noktası: üstüne gelince dolar. */
.yago-hpt:hover .yago-hpt-ring { fill: #ffeddf; stroke-width: 2; }
@keyframes yagoRailNudge { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(var(--nudge, 2px)); } }
.yago-rail-nudge { animation: yagoRailNudge 1.5s ease-in-out infinite; }
/* Menteşe dizilim tahtasındaki çip içi sayı girişi: çıplak, ortalı; rengi çipten gelir. */
.bone-skin input[type="text"].yago-field.yago-chip-num { height: 20px !important; padding: 0 !important; font-size: 11.5px !important; color: inherit !important; text-align: center !important; }
.bone-skin input[type="text"].yago-field.yago-chip-num:hover { background: transparent !important; }
.bone-skin input[type="text"].yago-field.yago-chip-num:focus { background: transparent !important; }
.custom-scrollbar::-webkit-scrollbar { width: 10px; }
.custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(60,50,40,0.18); border-radius: 99px; border: 2.5px solid transparent; background-clip: padding-box; }
.custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(60,50,40,0.32); background-clip: padding-box; border: 2.5px solid transparent; }
.bone-skin {
  --bone-bg: #ffffff; --bone-border-soft: #e3ddd4; --bone-text: #1c1917; --bone-text-soft: #44403c; --bone-text-muted: #78716c; --bone-text-faint: #a39b91;
  --bone-accent: #ea580c; --bone-accent-soft: #fff4ec; --bone-accent-bord: rgba(234,88,12,0.30);
  font-family: ${UI_FONT}; color: var(--bone-text); padding: 8px 6px 16px !important;
}
.bone-skin.yago-stock-host { padding: 0 !important; }
/* YAZI ROLLERİ — kenar çubuğundaki tek tipografi ölçeği (Ui.TYPE ile aynı değerler). */
.bone-skin .yago-section { font-size: 10px; font-weight: 600; letter-spacing: 0.09em; text-transform: uppercase; color: var(--bone-text-muted); white-space: nowrap; }
.bone-skin .yago-label { font-size: 10.5px; font-weight: 500; letter-spacing: 0.045em; text-transform: uppercase; color: #8a8279; white-space: nowrap; }
.bone-skin .yago-hint { font-size: 11px; font-weight: 400; line-height: 1.45; color: var(--bone-text-faint); }
.bone-skin .yago-value { font-size: 12.5px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--bone-text); }
.bone-skin .yago-unit { font-size: 10.5px; font-weight: 500; color: var(--bone-text-faint); }
/* HÜCRE (etiket + değer kutusu): üzerine gelince kenar koyulaşır, odakta ince turuncu halka — tüm kartlarda aynı. */
.bone-skin .yago-cell { background: #fdfcfa; box-shadow: 0 0 0 1px #ebe5dc; border-radius: 7px; transition: box-shadow 0.14s, background 0.14s; }
.bone-skin .yago-cell:hover { background: #ffffff; box-shadow: 0 0 0 1px #d9d1c5; }
.bone-skin .yago-cell:focus-within { box-shadow: 0 0 0 1px rgba(234,88,12,0.55), 0 0 0 3px rgba(234,88,12,0.10); }
.bone-skin .yago-cell.is-accent { box-shadow: 0 0 0 1px rgba(234,88,12,0.55); }
.bone-skin .yago-cell.is-passive { background: #f6f3ee; box-shadow: 0 0 0 1px #ebe6df; }
.bone-skin .yago-cell.is-passive:hover { box-shadow: 0 0 0 1px #ebe6df; }
/* Düğme basışı: hafif küçülme (kenar çubuğu içindeki tüm düğmeler). */
.bone-skin button:not(:disabled):active { transform: scale(0.97); }
/* Kart gövdesi açılış animasyonu */
@keyframes yagoExpand { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: none; } }
.bone-skin .yago-expand { animation: yagoExpand 180ms cubic-bezier(.2,.7,.2,1) both; }
/* Satırların sırayla dolması: her satır mount olurken kayarak
   belirir; gecikme satır sırasıyla (inline animationDelay). */
@keyframes yagoRowIn { from { opacity: 0; transform: translateY(7px); } to { opacity: 1; transform: none; } }
.bone-skin .yago-row-in { animation: yagoRowIn 260ms cubic-bezier(.2,.7,.2,1) both; }
/* Traverse seçim kutusu (temsili dolap): etiketten açılır gibi */
@keyframes yagoPop { from { opacity: 0; transform: translateY(-4px) scale(0.985); } to { opacity: 1; transform: none; } }
.bone-skin .yago-pop { animation: yagoPop 170ms cubic-bezier(.2,.7,.2,1) both; }
/* SVG içi şerit düğmesi (temsili dolap, yüz seçimi): üzerine gelince açık zemin */
.bone-skin g:hover > .yago-seg-hover { fill: #ffffff; stroke: #c4bcb0; }
/* Kenar çubuğundaki tüm girişler */
.bone-skin input[type="text"], .bone-skin textarea {
  background: #ffffff !important; border: 1px solid #e3ddd4 !important; border-radius: 6px !important;
  color: var(--bone-text) !important; font-family: 'Inter',system-ui,sans-serif !important; font-size: 12px !important; font-weight: 500 !important;
  letter-spacing: 0.005em !important; height: 24px !important; padding: 0 8px !important; box-shadow: none !important;
  transition: border-color 0.15s, box-shadow 0.15s, background 0.15s !important; outline: none !important;
}
.bone-skin input[type="text"]:hover, .bone-skin textarea:hover { border-color: #cfc7bc !important; }
/* Panel satırı notu — kutusuz, sessiz alan: üzerine gelince kıl-çizgi, odakta beyaz zemin + turuncu halka (özgüllük genel kuralı geçer). */
.bone-skin input[type="text"].yago-row-note { background: transparent !important; border: 1px solid transparent !important; border-radius: 5px !important;
  box-shadow: none !important; height: 22px !important; padding: 0 5px !important; font-size: 11.5px !important; font-weight: 450 !important;
  letter-spacing: 0.005em !important; color: #57534e !important; }
.bone-skin input[type="text"].yago-row-note::placeholder { color: #c9c2b8 !important; font-weight: 400 !important; }
.bone-skin input[type="text"].yago-row-note:hover { border-color: #ebe5dc !important; background: rgba(255,255,255,0.6) !important; }
.bone-skin input[type="text"].yago-row-note:focus { background: #ffffff !important; border-color: rgba(249,115,22,0.45) !important;
  box-shadow: 0 0 0 2px rgba(249,115,22,0.10) !important; color: #1c1917 !important; }
/* Grup kartı değer kutusu içi giriş — çerçeve kutunun kendisinde; giriş çıplak, odakta yalnız hafif zemin. */
.bone-skin input[type="text"].yago-field { background: transparent !important; border: 1px solid transparent !important; border-radius: 5px !important;
  box-shadow: none !important; height: 22px !important; padding: 0 4px !important; font-family: 'Inter',system-ui,sans-serif !important;
  font-size: 12.5px !important; font-weight: 500 !important; letter-spacing: 0 !important; color: #3a352f !important; font-variant-numeric: tabular-nums; }
.bone-skin input[type="text"].yago-field::placeholder { color: #c9c2b8 !important; font-weight: 500 !important; }
.bone-skin input[type="text"].yago-field:hover { background: #f8f6f2 !important; }
.bone-skin input[type="text"].yago-field:focus { background: #ffffff !important; border-color: transparent !important; box-shadow: none !important; }
/* Ad girişi (yerleştirme şeridi): metin alanı — sayı fontu değil arayüz fontu. */
.bone-skin input[type="text"].yago-field.yago-field-text { font-family: 'Inter',system-ui,sans-serif !important; font-size: 12px !important;
  font-weight: 500 !important; text-align: left !important; }
/* Parametre değeri — aynı sessiz alan, sayısal yazı. */
.bone-skin input[type="text"].yago-param-input { background: transparent !important; border: 1px solid transparent !important; border-radius: 6px !important;
  box-shadow: none !important; height: 22px !important; padding: 0 6px !important; font-family: 'Inter',system-ui,sans-serif !important;
  font-size: 12.5px !important; font-weight: 600 !important; letter-spacing: 0 !important; color: #1c1917 !important; font-variant-numeric: tabular-nums; }
.bone-skin input[type="text"].yago-param-input::placeholder { color: #c9c2b8 !important; }
.bone-skin input[type="text"].yago-param-input:hover { background: #f8f6f2 !important; }
.bone-skin input[type="text"].yago-param-input:focus { background: #ffffff !important; border-color: transparent !important; box-shadow: none !important; }
.bone-skin input[type="text"].font-mono { font-family: ${MONO_FONT} !important; font-size: 11px !important; letter-spacing: 0.02em !important; }
/* Odak — araç çubuğu aramasıyla aynı turuncu halka */
.bone-skin input[type="text"]:focus, .bone-skin textarea:focus { border-color: rgba(234,88,12,0.55) !important;
  box-shadow: 0 0 0 3px rgba(234,88,12,0.10) !important; background: #ffffff !important; }
/* Düğmeler */
.bone-skin button { font-family: 'Inter',system-ui,sans-serif; font-weight: 500; letter-spacing: 0.012em;
  transition: background 0.12s, color 0.12s, box-shadow 0.12s, transform 0.12s !important; }
.bone-skin button:disabled { opacity: 0.4 !important; cursor: not-allowed !important; }
.bone-skin select { font-family: 'Inter',system-ui,sans-serif; }
/* Tailwind metin tonları */
.bone-skin .text-stone-400 { color: var(--bone-text-faint) !important; }
.bone-skin .text-stone-500 { color: var(--bone-text-muted) !important; }
.bone-skin .text-stone-600 { color: var(--bone-text-soft) !important; }
.bone-skin .text-stone-700, .bone-skin .text-stone-800 { color: var(--bone-text) !important; }
/* Zeminler / kenarlar */
.bone-skin .bg-white { background: var(--bone-bg) !important; }
.bone-skin .bg-stone-50 { background: #f7f4ee !important; }
.bone-skin .bg-stone-100 { background: #efeae0 !important; }
.bone-skin .bg-stone-200 { background: #e4dfd5 !important; }
.bone-skin .border-stone-300, .bone-skin .border-stone-200 { border-color: var(--bone-border-soft) !important; }
/* Turuncu vurgular */
.bone-skin .bg-orange-50, .bone-skin .hover\\:bg-orange-50:hover { background: var(--bone-accent-soft) !important; }
.bone-skin .bg-orange-100, .bone-skin .hover\\:bg-orange-100:hover { background: #ffedd5 !important; }
.bone-skin .text-orange-600, .bone-skin .text-orange-700, .bone-skin .hover\\:text-orange-600:hover { color: var(--bone-accent) !important; }
.bone-skin .border-orange-300, .bone-skin .border-orange-400 { border-color: var(--bone-accent-bord) !important; }
/* Kırmızı yıkıcı öğeler */
.bone-skin .text-red-500, .bone-skin .text-red-600 { color: #dc2626 !important; }
.bone-skin .hover\\:bg-red-100:hover { background: rgba(239,68,68,0.10) !important; }
/* Aralık ritmi */
.bone-skin .p-2 { padding: 12px !important; }
.bone-skin .px-3 { padding-left: 14px !important; padding-right: 14px !important; }
.bone-skin .py-2 { padding-top: 10px !important; padding-bottom: 10px !important; }
.bone-skin input:disabled { opacity: 0.55 !important; background: #f0ece4 !important; }
/* ═══ STANDART: düğmeler · komut paneli · düzenleyici çubuğu · bağlı seçenekler · değer onayı (bkz. KENAR ÇUBUĞU STANDARDI) ═══ */
.bone-skin .yago-btn { height: 30px; padding: 0 13px; border-radius: 7px; border: none; outline: none; display: inline-flex; align-items: center; justify-content: center;
  gap: 5px; font-size: 11.5px; font-weight: 600; letter-spacing: .01em; white-space: nowrap; flex-shrink: 0; cursor: pointer; }
.bone-skin .yago-btn-primary { background: #6b6258; color: #fff; box-shadow: 0 1px 2px rgba(40,30,20,.14); }
.bone-skin .yago-btn-primary:hover { background: #5c544b; }
.bone-skin .yago-btn-primary.is-off { background: #ebe6df; color: #aaa298; box-shadow: none; cursor: not-allowed; }
.bone-skin .yago-btn-secondary { padding: 0 10px; background: #fff; color: #57534e; box-shadow: 0 0 0 1px #e3ddd4; }
.bone-skin .yago-btn-secondary:hover { background: #faf8f5; color: #1c1917; box-shadow: 0 0 0 1px #c9c1b5; }
.bone-skin .yago-btn-danger { background: #b91c1c; color: #fff; }
.bone-skin .yago-btn-danger:hover { background: #991b1b; }
.bone-skin .yago-cmd, .bone-skin .yago-editor-bar { position: relative; border-radius: 10px; background: #fff; overflow: clip;
  box-shadow: 0 0 0 1px rgba(234,88,12,.30), 0 10px 24px -18px rgba(120,60,20,.5); }
.bone-skin .yago-cmd { margin: 0 0 8px; }
.bone-skin .yago-cmd::before, .bone-skin .yago-editor-bar::before { content: ''; position: absolute; z-index: 3; left: 0; top: 0; bottom: 0; width: 3px; background: #ea580c; }
.bone-skin .yago-cmd-head { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 8px; min-height: 46px; padding: 7px 8px 7px 12px;
  background: #fffdfb; border-bottom: 1px solid #f2ece4; }
.bone-skin .yago-cmd-icon { width: 30px; height: 30px; flex-shrink: 0; border-radius: 8px; display: flex; align-items: center; justify-content: center;
  background: #fff4ec; color: #c2410c; box-shadow: inset 0 0 0 1px rgba(234,88,12,.18); }
.bone-skin .yago-cmd-kind { font-size: 11.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #1c1917; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis; }
.bone-skin .yago-cmd-sub { margin-top: 2px; font-size: 11px; color: #78716c; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@keyframes yagoNowIn { from { opacity: 0; transform: translateY(2px); } to { opacity: 1; transform: none; } }
@keyframes yagoNudge { 0%, 100% { transform: none; } 20% { transform: translateX(-3px); } 40% { transform: translateX(3px); } 60% { transform: translateX(-2px); } 80% { transform: translateX(2px); } }
.bone-skin .yago-cmd-status { display: flex; align-items: center; gap: 7px; padding: 6px 10px 6px 12px; border-bottom: 1px solid #f2ece4; font-size: 11px; color: #78716c; }
.bone-skin .yago-cmd-status[data-ready] { color: #15803d; background: rgba(22,163,74,.05); }
.bone-skin .yago-cmd-dot { width: 6px; height: 6px; border-radius: 50%; background: #cfc7bc; flex-shrink: 0; }
.bone-skin .yago-cmd-status[data-ready] .yago-cmd-dot { background: #16a34a; box-shadow: 0 0 0 3px rgba(22,163,74,.15); }
.bone-skin .yago-cmd-status-txt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bone-skin .yago-cmd-status.is-nudge { color: #c2410c; animation: yagoNudge .42s ease-in-out; }
.bone-skin .yago-cmd-body { padding: 0 10px 10px 12px; }
.bone-skin .yago-cmd-bare > .yago-cmd-body { padding-top: 2px; }
/* GİRİŞ EFEKTLERİ (Goker, 12 Ara 2026): panel aşağıdan gelir; her başlık bandı soldan açılır, altındaki seçenekler sırayla yukarı kayarak dolar.
   Yalnız ilk görünüşte (CSS animasyonu bağlanınca bir kez) — değer değiştikçe tekrarlanmaz. */
@keyframes yagoPanelIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes yagoBandIn { from { clip-path: inset(0 100% 0 0 round 6px); opacity: .4; } to { clip-path: inset(0 0 0 0 round 6px); opacity: 1; } }
@keyframes yagoFillIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.bone-skin .yago-cmd, .bone-skin .yago-editor-bar { animation: yagoPanelIn .3s cubic-bezier(.2,.75,.25,1) backwards; }
.bone-skin .yago-cmd-group { --yd: 0s; }
.bone-skin .yago-cmd-group:nth-child(2) { --yd: .06s; } .bone-skin .yago-cmd-group:nth-child(3) { --yd: .12s; } .bone-skin .yago-cmd-group:nth-child(4) { --yd: .18s; }
.bone-skin .yago-cmd-group:nth-child(5) { --yd: .24s; } .bone-skin .yago-cmd-group:nth-child(n+6) { --yd: .3s; }
.bone-skin .yago-cmd-group-head { animation: yagoBandIn .38s var(--yd) cubic-bezier(.3,.7,.2,1) backwards; }
.bone-skin .yago-cmd-group-body > * { animation: yagoFillIn .32s calc(var(--yd) + .1s) cubic-bezier(.2,.75,.25,1) backwards; }
.bone-skin .yago-cmd-group-body > :nth-child(2) { animation-delay: calc(var(--yd) + .15s); }
.bone-skin .yago-cmd-group-body > :nth-child(3) { animation-delay: calc(var(--yd) + .2s); }
.bone-skin .yago-cmd-group-body > :nth-child(n+4) { animation-delay: calc(var(--yd) + .25s); }
.bone-skin .yago-cmd-bare > .yago-cmd-body > :not(.yago-cmd-group) { animation: yagoFillIn .3s .04s cubic-bezier(.2,.75,.25,1) backwards; }
.bone-skin .yago-nest { animation: yagoFillIn .26s cubic-bezier(.2,.75,.25,1) backwards; }
@media (prefers-reduced-motion: reduce) {
  .bone-skin .yago-cmd, .bone-skin .yago-editor-bar, .bone-skin .yago-cmd-group-head, .bone-skin .yago-cmd-group-body > *,
  .bone-skin .yago-cmd-bare > .yago-cmd-body > *, .bone-skin .yago-nest { animation: none !important; }
}
.bone-skin .yago-editor-bare { position: relative; top: auto; }
/* BAŞLIK ŞERİDİ: açık kemik bant, solda turuncu çizgi, numaralı grupta koyu rozet — altındaki içerikten ayrı okunur. */
.bone-skin .yago-cmd-group { padding-top: 12px; }
/* BAŞLIK ŞERİDİ — ayrı ton: koyu taş bant, açık yazı. Seçenekler beyaz hücre; turuncu yalnız etkin / odak için. */
.bone-skin .yago-cmd-group-head { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 26px; padding: 2px 4px 2px 10px; border-radius: 6px;
  background: #e3dacd; box-shadow: inset 3px 0 0 #8f8578; cursor: default; }
.bone-skin .yago-cmd-group-title { font-size: 10.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #3a342e; white-space: nowrap; }
.bone-skin .yago-cmd-group-head > [class*="text-[10"] { color: #7a7065 !important; }
.bone-skin .yago-cmd-group-num { width: 18px; height: 18px; flex-shrink: 0; border-radius: 9px; display: inline-flex; align-items: center; justify-content: center;
  font-size: 10px; font-weight: 700; color: #fbf8f3; background: #6b6258; }
.bone-skin .yago-cmd-group-head .yago-hint, .bone-skin .yago-nest-head .yago-hint { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bone-skin .yago-cmd-group-body { margin-top: 7px; display: flex; flex-direction: column; gap: 6px; }
@keyframes yagoNudge2 { 0%, 100% { transform: none; } 25% { transform: translateX(-3px); } 50% { transform: translateX(3px); } 75% { transform: translateX(-2px); } }
.bone-skin .yago-nudge { animation: yagoNudge2 .38s ease-in-out; }
.bone-skin .yago-nest { margin: 2px 0 0 1px; padding: 4px 0 2px 9px; border-left: 2px solid rgba(234,88,12,.22); }
.bone-skin .yago-nest-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
.bone-skin .yago-nest-cap { display: inline-flex; align-items: center; gap: 5px; font-size: 9.5px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase;
  color: #8a6a4f; white-space: nowrap; }
.bone-skin .yago-nest-cap::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: #ea580c; opacity: .75; }
.bone-skin .yago-nest-body { margin-top: 5px; display: flex; flex-direction: column; gap: 6px; }
.bone-skin .yago-editor-bar { position: sticky; top: 0; z-index: 20; display: flex; flex-direction: column; gap: 7px; padding: 8px 8px 8px 12px; }
.bone-skin .yago-editor-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.bone-skin .yago-dirty { display: inline-flex; align-items: center; gap: 5px; font-size: 10.5px; font-weight: 600; color: #c2410c; white-space: nowrap; }
.bone-skin .yago-dirty::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: #ea580c; }
.bone-skin .yago-clean { font-size: 10.5px; color: #a39b91; white-space: nowrap; }
.bone-skin .yago-editor-name { height: 30px; padding: 0 4px 0 9px; display: flex; align-items: center; gap: 8px; cursor: text; }
.bone-skin .yago-editor-ask { display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 10px; border-radius: 8px; background: #fef4f2;
  box-shadow: inset 0 0 0 1px #f6cfc8; font-size: 11.5px; font-weight: 550; color: #7f1d1d; animation: yagoNowIn .18s ease-out; }
/* Değer onayı (CommitFeedback): bekleyen = turuncu halka, uygulandı = yeşil, uygulanmadı = kırmızı (hücre :has ile). */
.bone-skin .yago-cell:has(input[data-commit-state="pending"]) { box-shadow: 0 0 0 1.5px #ea580c, 0 0 0 4px rgba(234,88,12,.12); background: #fffaf5; }
@keyframes yagoApplied { 0%, 40% { box-shadow: 0 0 0 1.5px #16a34a, 0 0 0 4px rgba(22,163,74,.16); background-color: #f2fbf5; } }
@keyframes yagoRejected { 0%, 50% { box-shadow: 0 0 0 1.5px #dc2626, 0 0 0 4px rgba(220,38,38,.14); background-color: #fef6f6; } }
.bone-skin .yago-cell:has(input[data-commit-state="applied"]) { animation: yagoApplied 1.3s ease-out; }
.bone-skin .yago-cell:has(input[data-commit-state="rejected"]) { animation: yagoRejected 1.8s ease-out; }
.bone-skin input[type="text"][data-commit-state="pending"] { color: #c2410c !important; }
.bone-skin input[type="text"][data-commit-state="applied"] { color: #15803d !important; }
.bone-skin input[type="text"][data-commit-state="rejected"] { color: #b91c1c !important; }
`;

/* Sekmelerden BAĞIMSIZ, tüm menüleri kapsayan görünüm/seçim ayarları. */
type HeaderToggleProps = { active: boolean; onClick: () => void; title: string; icon: React.ReactNode; label?: string };
const HeaderToggle: React.FC<HeaderToggleProps> = ({ active, onClick, title, icon, label }) => {
  const [hov, hoverProps] = useHover();
  return (
    <button type="button" onClick={onClick} {...hoverProps} title={title} aria-pressed={active}
      style={{
        ...(label ? { padding: '0 11px', gap: '6px' } : { width: '36px' }),
        height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', outline: 'none', cursor: 'pointer',
        position: 'relative', background: active ? SB.accentSoft : hov ? 'rgba(60,50,40,0.05)' : 'transparent',
        color: active ? SB.accent : hov ? SB.textPrimary : SB.textTertiary, transition: 'background 0.12s,color 0.12s', flexShrink: 0,
        fontFamily: UI_FONT, fontSize: '12px', fontWeight: active ? 600 : 500, letterSpacing: '0.01em',
      }}>
      {icon}
      {label && <span>{label}</span>}
      {active && <div style={ACCENT_UNDERLINE(label ? 'calc(100% - 16px)' : '60%')} />}
    </button>
  );
};
/* Kenar çubuğu yerleşimi: 'docked' kayan şerit, 'floating' sürüklenen panel, 'window' ayrı pencere (portal); içerik üçünde aynı. */
type SidebarMode = 'docked' | 'floating' | 'window';
type FloatRect = { x: number; y: number; w: number; h: number };
const SIDEBAR_LAYOUT_KEY = 'yago.sidebar.layout';
const SIDEBAR_HEADER_H = 40;
const FLOAT_MIN_W = 460;
const FLOAT_MIN_H = 280;
const FLOAT_SHADOW = '0 22px 56px -14px rgba(40,30,20,0.30),0 8px 20px -6px rgba(40,30,20,0.16),0 0 0 0.5px rgba(60,50,40,0.10),'
  + 'inset 0 0.5px 0 rgba(255,255,255,0.95)';
const SIDEBAR_WINDOW_NAME = 'yago-sidebar';
/** Ayrı tarayıcı penceresi düğmesi şimdilik arayüzde GİZLİ; kod yolu duruyor — true yapınca geri gelir. */
const SIDEBAR_WINDOW_ENABLED = false;

const defaultFloatRect = (): FloatRect => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.min(SIDEBAR_WIDTH, Math.max(FLOAT_MIN_W, vw - 48));
  const h = Math.min(820, Math.max(FLOAT_MIN_H, vh - 132 - 80));
  return { x: 24, y: 132, w, h };
};
/* Panel görünür alanda kalsın: başlığın en az 120 px'i yatayda, başlık şeridi dikeyde pencere içinde. */
const clampFloatRect = (r: FloatRect): FloatRect => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const w = Math.max(FLOAT_MIN_W, Math.min(r.w, Math.max(FLOAT_MIN_W, vw - 16)));
  const h = Math.max(FLOAT_MIN_H, Math.min(r.h, Math.max(FLOAT_MIN_H, vh - 16)));
  const x = Math.max(120 - w, Math.min(r.x, vw - 120));
  const y = Math.max(0, Math.min(r.y, vh - SIDEBAR_HEADER_H));
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
};
const readSidebarLayout = (): { mode: 'docked' | 'floating'; rect: FloatRect | null } => {
  try {
    const raw = localStorage.getItem(SIDEBAR_LAYOUT_KEY);
    if (!raw) return { mode: 'docked', rect: null };
    const j = JSON.parse(raw) as { mode?: unknown; rect?: Partial<FloatRect> | null };
    const r = j.rect;
    const ok = !!r && [r.x, r.y, r.w, r.h].every(v => typeof v === 'number' && Number.isFinite(v));
    return { mode: j.mode === 'floating' ? 'floating' : 'docked', rect: ok ? (r as FloatRect) : null };
  } catch { return { mode: 'docked', rect: null }; }
};
const writeSidebarLayout = (mode: 'docked' | 'floating', rect: FloatRect) => {
  try { localStorage.setItem(SIDEBAR_LAYOUT_KEY, JSON.stringify({ mode, rect })); } catch { /* depolama yok: yalnız oturum içi */ }
};

/* Ana belgedeki stil kaynaklarını (Tailwind/Vite stilleri, Google Fonts bağlantısı) açılır pencereye kopyalar. */
const copyStyleNode = (dst: Document, n: Node) => {
  if (n instanceof HTMLLinkElement) {
    if (!/\bstylesheet\b/.test(n.rel)) return;
    const c = dst.createElement('link'); c.rel = 'stylesheet'; c.href = n.href; dst.head.appendChild(c);
  } else if (n instanceof HTMLStyleElement) {
    const c = dst.createElement('style');
    let css = n.textContent ?? '';
    if (!css.trim() && n.sheet) { try { css = Array.from(n.sheet.cssRules).map(r => r.cssText).join('\n'); } catch { /* çapraz kaynak */ } }
    c.textContent = css; dst.head.appendChild(c);
  }
};
/* Ayrı pencere about:blank yerine aynı kaynaktan kabuk sayfası açar: COOP/COEP yalıtımında about:blank'e yazılan içerik silinir. */
const SIDEBAR_WINDOW_URL = `${import.meta.env.BASE_URL}sidebar-window.html`;
const SIDEBAR_WINDOW_ROOT_ID = 'yago-sidebar-root';
const SIDEBAR_WINDOW_TIMEOUT_MS = 8000;
type SidebarWindowHandle = { win: Window; root: HTMLElement; dispose: () => void };
/** Pencereyi açar; kabuk yüklenince `onReady`, engellenirse / zaman aşımında `onFail`. Dönen işlev açılışı iptal eder. */
const openSidebarWindow = (rect: FloatRect, onReady: (h: SidebarWindowHandle) => void, onFail: () => void): (() => void) => {
  const left = Math.round(window.screenX + rect.x + 40), top = Math.round(window.screenY + rect.y + 40);
  let win: Window | null = null;
  const features = `popup=yes,width=${rect.w},height=${rect.h},left=${left},top=${top}`;
  try { win = window.open(SIDEBAR_WINDOW_URL, SIDEBAR_WINDOW_NAME, features); } catch { win = null; }
  if (!win) { onFail(); return () => {}; }
  const w = win;
  const t0 = performance.now();
  let timer = 0, cancelled = false;
  const attach = (doc: Document, root: HTMLElement) => {
    document.head.querySelectorAll('link, style').forEach(n => copyStyleNode(doc, n));
    // Sonradan eklenen stiller (Vite HMR, tembel yüklenen parçalar) de aktarılsın.
    const mo = new MutationObserver(muts => { for (const m of muts) m.addedNodes.forEach(n => copyStyleNode(doc, n)); });
    mo.observe(document.head, { childList: true });
    doc.body.className = document.body.className;
    onReady({ win: w, root, dispose: () => mo.disconnect() });
  };
  const fail = () => { attempt(() => w.close()); onFail(); };
  const poll = () => {
    if (cancelled) return;
    let doc: Document | null = null;
    try {
      if (w.closed) { onFail(); return; }
      doc = w.document;
    } catch { fail(); return; }   // çapraz-kaynak yalıtımı: pencereye erişilemiyor
    // Geçici about:blank değil, kabuk sayfanın kendisi yüklendi mi?
    const root = doc.getElementById(SIDEBAR_WINDOW_ROOT_ID);
    if (root && doc.readyState !== 'loading') { attach(doc, root); return; }
    if (performance.now() - t0 > SIDEBAR_WINDOW_TIMEOUT_MS) { fail(); return; }
    timer = window.setTimeout(poll, 40);
  };
  poll();
  return () => { cancelled = true; window.clearTimeout(timer); attempt(() => w.close()); };
};

const SIDEBAR_HEADER: React.CSSProperties = {
  position: 'relative', display: 'flex', alignItems: 'center', height: `${SIDEBAR_HEADER_H}px`, background: SB.tabStripBg,
  borderBottom: `1px solid ${SB.borderSoft}`, flexShrink: 0, userSelect: 'none', touchAction: 'none',
};
const HEADER_SIDE: React.CSSProperties = { display: 'flex', alignItems: 'center', height: '100%', flexShrink: 0, cursor: 'default' };
const SIDEBAR_SCROLL: React.CSSProperties = {
  flex: 1, minWidth: 0, overflowY: 'auto', overflowX: 'hidden', background: SB.contentBg,
};
const EDGE_LINE: React.CSSProperties = {
  position: 'absolute', left: 0, top: 0, bottom: 0, width: '1px', pointerEvents: 'none',
  background: 'linear-gradient(to bottom,transparent,rgba(60,50,40,0.10) 20%,rgba(60,50,40,0.10) 80%,transparent)',
};
const EDGE_BTN: React.CSSProperties = {
  position: 'absolute', top: '50%', left: '0', width: '24px', height: '72px', padding: 0, borderRadius: '0 11px 11px 0', background: SB.contentBg,
  border: `1px solid ${SB.groupBorder}`, borderLeft: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
  gap: '5px', cursor: 'pointer', outline: 'none', transition: 'transform 0.22s cubic-bezier(0.4,0,0.2,1),box-shadow 0.22s', pointerEvents: 'auto',
};
const EDGE_SHADOW_HOVER = '4px 3px 16px rgba(40,30,20,0.16),1.5px 0 4px rgba(40,30,20,0.10),0 0 0 0.5px rgba(60,50,40,0.08),'
  + 'inset 0 0.5px 0 rgba(255,255,255,0.95),inset 0 -0.5px 0 rgba(140,120,100,0.08)';
const EDGE_SHADOW = '2px 1px 8px rgba(40,30,20,0.09),0.5px 0 1px rgba(40,30,20,0.05),0 0 0 0.5px rgba(60,50,40,0.07),'
  + 'inset 0 0.5px 0 rgba(255,255,255,0.95),inset 0 -0.5px 0 rgba(140,120,100,0.06)';
const EDGE_GLOW: React.CSSProperties = {
  position: 'absolute', top: '50%', left: '0', transform: 'translateY(-50%)', width: '48px', height: '110px', borderRadius: '0 50% 50% 0',
  background: 'radial-gradient(ellipse at left center,rgba(249,115,22,0.12),transparent 70%)', pointerEvents: 'none',
  animation: 'ls-glow-in 0.25s ease-out forwards',
};
const RESIZE_GRIP_BG = 'linear-gradient(135deg,transparent 50%,rgba(60,50,40,0.22) 50%,rgba(60,50,40,0.22) 58%,transparent 58%,'
  + 'transparent 72%,rgba(60,50,40,0.22) 72%,rgba(60,50,40,0.22) 80%,transparent 80%)';

export const Sidebar: React.FC<{ parametersContent: React.ReactNode; assemblyContent: React.ReactNode; accessoriesContent?: React.ReactNode; /** başlığın altında, gezinti çubuğunun üstünde (katalogdan düzenlenen modülün Cancel / Save çubuğu) */ topBar?: React.ReactNode }> =
  ({ parametersContent, assemblyContent, accessoriesContent, topBar }) => {
  const { selectedShapeId, sidebarOpenTick, sidebarCloseTick } = useStoreFields('selectedShapeId', 'sidebarOpenTick', 'sidebarCloseTick');
  const [initial] = useState(readSidebarLayout);
  // Açılışta her zaman sola yaslı ve KAPALI başlar; kaydedilen kip yalnız yüzen panelin konum/boyutu için okunur.
  const [mode, setMode] = useState<SidebarMode>('docked');
  const [rect, setRect] = useState<FloatRect>(() => clampFloatRect(initial.rect ?? defaultFloatRect()));
  const rectRef = useRef(rect); rectRef.current = rect;
  const [isOpen, setIsOpen] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [activeTab, setActiveTab] = useState<SidebarTab>('assembly');
  const [pinHover, pinHoverProps] = useHover();
  const [handleHover, handleHoverProps] = useHover();
  const [popupRoot, setPopupRoot] = useState<HTMLElement | null>(null);
  const popupRef = useRef<{ win: Window; dispose: () => void } | null>(null);
  const popupPendingRef = useRef<(() => void) | null>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ kind: 'move' | 'resize'; dx: boolean; dy: boolean; sx: number; sy: number; start: FloatRect; live: FloatRect } | null>(null);
  const showDocked = useCallback(() => {
    setMode('docked'); setIsPinned(true); setIsOpen(true); writeSidebarLayout('docked', rectRef.current);
  }, []);

  /* ---- kip geçişleri ---- */
  const closePopup = useCallback(() => {
    popupPendingRef.current?.(); popupPendingRef.current = null;
    const p = popupRef.current; popupRef.current = null;
    setPopupRoot(null);
    if (!p) return;
    p.dispose();
    // Portal önce sökülsün (React commit), pencere sonra kapansın.
    window.setTimeout(() => attempt(() => { if (!p.win.closed) p.win.close(); }), 0);
  }, []);
  const dockSidebar = useCallback(() => { closePopup(); showDocked(); }, [closePopup, showDocked]);
  const floatSidebar = useCallback(() => {
    closePopup(); setMode('floating'); writeSidebarLayout('floating', rectRef.current);
  }, [closePopup]);
  const popOutSidebar = useCallback(() => {
    if (popupRef.current) { const p = popupRef.current; attempt(() => p.win.focus()); return; }
    if (popupPendingRef.current) return; // açılış sürüyor
    // Pencere yüklenene kadar panel olduğu yerde kalır; hazır olunca portal oraya taşınır; açılamazsa yüzen panele düşer.
    popupPendingRef.current = openSidebarWindow(rectRef.current,
      h => {
        popupPendingRef.current = null;
        popupRef.current = { win: h.win, dispose: h.dispose };
        setPopupRoot(h.root); setMode('window');
        writeSidebarLayout('floating', rectRef.current); // yeniden yüklemede en yakın kip: yüzen
      },
      () => { popupPendingRef.current = null; floatSidebar(); });
  }, [floatSidebar]);

  /* Kullanıcı ayrı pencereyi kapatırsa panel ana pencereye (sabitli) döner. */
  useEffect(() => {
    const p = popupRef.current;
    if (!popupRoot || !p) return;
    let done = false;
    const back = () => {
      if (done || popupRef.current !== p) return;
      done = true; popupRef.current = null; p.dispose();
      setPopupRoot(null); showDocked();
    };
    attempt(() => p.win.addEventListener('pagehide', back));
    const iv = window.setInterval(() => { try { if (p.win.closed) back(); } catch { back(); } }, 500);
    return () => { window.clearInterval(iv); attempt(() => p.win.removeEventListener('pagehide', back)); };
  }, [popupRoot]);
  /* Ana sayfa kapanır / yenilenirse yetim pencere kalmasın. */
  useEffect(() => {
    const bye = () => { popupPendingRef.current?.(); const p = popupRef.current; if (p) attempt(() => p.win.close()); };
    window.addEventListener('pagehide', bye);
    return () => { window.removeEventListener('pagehide', bye); bye(); };
  }, []);
  /* Pencere boyutu değişince yüzen panel görünür alanda kalsın. */
  useEffect(() => {
    if (mode !== 'floating') return;
    const onResize = () => setRect(r => { const c = clampFloatRect(r); writeSidebarLayout('floating', c); return c; });
    return listen(window, { resize: onResize });
  }, [mode]);

  useEffect(() => {
    if (mode !== 'docked') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !(isOpen || isPinned)) return;
      // Escape şerit girdisinde / aktif panel aracında "iptal"dir — o durumlarda kenar çubuğu KAPANMAZ.
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const st = useAppStore.getState();
      if (st.faceExtrudeMode || st.panelMoveMode || st.panelRotateMode || st.sceneExtrudePanelId || escapeOwners.size) return;
      // Yerleştirme / düzenleme kipinde Esc o kipi kapatır (Scene), şerit açık kalır.
      if (st.raycastMode || st.volumePickMode || st.doorPickMode || st.backPickMode || st.plinthPickMode || st.quickBodyMode || st.drawerFit || st.hingeFit || st.liftFit || st.hangerFit || st.splitTool) return;
      // Çekmece atölyesi: kasanın ayarları bu şeritte — Esc yalnız seçili parçayı bırakır (Scene), şerit açık kalır.
      if (st.drawerEdit) return;
      // Açık bir alt seviye (satır kartı, düzenleyici …) varsa Esc bir üst seviyeye döner; şerit ancak en üstteyken kapanır.
      // preventDefault: aynı basışta sahnenin Esc'i (gövde seçimini bırakma) çalışmasın.
      if (sidebarNavBack()) { e.preventDefault(); return; }
      if (leaveFocus()) { e.preventDefault(); return; }   // odaktaki modül: önce odaktan çıkılır, şerit açık kalır
      setIsOpen(false); setIsPinned(false);
    };
    return listen(window, { keydown: onKey });
  }, [mode, isOpen, isPinned]);

  useEffect(() => {
    if (mode !== 'docked' || !isOpen || isPinned) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target || sidebarRef.current?.contains(target) || handleRef.current?.contains(target)) return;
      if ((target as Element).closest?.('[data-side-tabs]')) return;   // sol sekme şeridi kendi işini görür
      setIsOpen(false);
    };
    return listen(window, { pointerdown: onPointerDown }, true);
  }, [mode, isOpen, isPinned]);

  /* ---- yüzen panel: sürükleme / boyutlandırma (işaretçi yakalama, canlı DOM güncellemesi, bırakınca state) ---- */
  const dragStart = (e: React.PointerEvent<HTMLElement>, kind: 'move' | 'resize', dx = false, dy = false) => {
    if (mode !== 'floating' || e.button !== 0) return;
    if (kind === 'move' && (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const el = e.currentTarget;
    attempt(() => el.setPointerCapture(e.pointerId));
    dragRef.current = { kind, dx, dy, sx: e.clientX, sy: e.clientY, start: rectRef.current, live: rectRef.current };
  };
  const dragMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current; if (!d) return;
    const mx = e.clientX - d.sx, my = e.clientY - d.sy;
    const next = d.kind === 'move'
      ? { ...d.start, x: d.start.x + mx, y: d.start.y + my }
      : { ...d.start, w: d.start.w + (d.dx ? mx : 0), h: d.start.h + (d.dy ? my : 0) };
    const c = clampFloatRect(next); d.live = c;
    const el = sidebarRef.current;
    if (el) paint(el, { left: `${c.x}px`, top: `${c.y}px`, width: `${c.w}px`, height: `${c.h}px` });
  };
  const dragEnd = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current; if (!d) return;
    dragRef.current = null;
    const el = e.currentTarget;
    attempt(() => el.releasePointerCapture(e.pointerId));
    setRect(d.live); writeSidebarLayout('floating', d.live);
  };
  const dragHandlers = { onPointerMove: dragMove, onPointerUp: dragEnd, onPointerCancel: dragEnd };
  const resizeHandle = (style: React.CSSProperties, dx: boolean, dy: boolean) => (
    <div onPointerDown={e => dragStart(e, 'resize', dx, dy)} {...dragHandlers} style={{ position: 'absolute', zIndex: 2, touchAction: 'none', ...style }} />
  );

  const isVisible = mode !== 'docked' || isOpen || isPinned;
  const docked = mode === 'docked', floating = mode === 'floating';
  // Gezinti şeridi yalnız etkin sekmenin seviyelerini gösterir; kapalı şeritte Esc gezinmez (sahneye kalır).
  useEffect(() => { useSidebarNav.setState({ tab: activeTab, visible: isVisible }); }, [activeTab, isVisible]);
  // Sabit şeridin genişliği: Panel rules'ta geniş (pencereye göre sınırlı), ötekilerde standart.
  const accCategory = useAppStore(st => st.accessoryCategory);
  const chrome = useChrome(), winW = chrome.w;
  // ÇEKMECE KASASI (atölye): şerit çekmece arayüzünün kendisi olur — sola yaslı, sabit, Accessories açık, GENİŞ (içinde kasanın sahnesi var:
  // 3B tuval ana ekrandan alınıp arayüzdeki sahne yuvasına oturur); sekme şeridi ve araç rayı gizli (her iş çekmece arayüzünden yapılır).
  const drawerWin = useAppStore(st => !!st.drawerEdit);
  const opening = useAppStore(st => !!st.tempBodyId && !st.selectedShapeId);   // katalog modülü sahneye kuruluyor
  useEffect(() => { if (drawerWin) { dockSidebar(); setActiveTab('accessories'); } }, [drawerWin, dockSidebar]);
  const railWin = useAppStore(st => st.railEditOpen);
  const baseW = drawerWin ? (winW - DRAWER_DOCK_W < COVER_MIN ? winW : DRAWER_DOCK_W)   // yanında işe yaramaz bir şerit kalacaksa ekranı tam kaplar
   
    : activeTab === 'accessories' && (accCategory === 'rails' || accCategory === 'lifts' || accCategory === 'hangers' || accCategory === 'legs') && railWin ? Math.max(SIDEBAR_WIDTH, Math.min(RAIL_DOCK_W, winW - SIDEBAR_SCENE_MIN))
    : activeTab === 'accessories' && accCategory === 'panelTypes' ? Math.max(SIDEBAR_WIDTH, Math.min(SIDEBAR_WIDE, winW - SIDEBAR_SCENE_MIN)) : SIDEBAR_WIDTH;
  // KÜÇÜK EKRAN (bkz. COMPACT_W)
  const navSlim = useSidebarNav(st => st.slim);
  const picking = useAppStore(st => st.raycastMode || !!st.volumePickMode || st.doorPickMode || st.backPickMode || st.plinthPickMode || !!st.splitTool);
  const sidePanel = useAppStore(st => !!st.drawerFit || !!st.hingeFit || !!st.liftFit || !!st.hangerFit || !!st.bayDraft);
  const compact = docked && winW < COMPACT_W && !drawerWin;
  const slim = compact && activeTab === 'assembly' && (!selectedShapeId || navSlim) && !sidePanel;
  const railOff = drawerWin || (compact && activeTab === 'assembly' && sidePanel);
  const dockW = !compact ? baseW
    : slim ? Math.min(SIDEBAR_SLIM, winW - SIDE_TAB_W)
    : picking && activeTab === 'assembly' && !sidePanel ? Math.min(baseW, Math.max(SIDEBAR_SLIM, winW - COVER_MIN))
    // sağa açılan panel varken: panele en az SIDE_PANEL_MIN kalsın (çubuk biraz daralır) — ikisi birlikte ekranı tam kaplar
    : sidePanel && activeTab === 'assembly' ? (() => { const w = Math.max(SIDE_DOCK_MIN, Math.min(baseW - RAIL_W, winW - SIDE_PANEL_MIN)); return winW - w < COVER_MIN ? winW : w; })()
    : winW - baseW < COVER_MIN ? winW - SIDE_TAB_W : baseW;   // tam kaplarken sekmelerin payı kalır: sekmeler kartın sağındaki düğmelerin üstüne binmesin
  const tightTabs = docked && dockW < 500;
  // DAR İÇERİK (telefon dikey): liste satırı sıkışır — Assembly.LIST_CSS `[data-sb-narrow]`
  const narrow = docked && dockW - (railOff ? 0 : RAIL_W) < 380;
  // Sahneden açma isteği (gövdeye çift tık): sola yaslı şerit sabitlenerek açılır; gövde sekmesi değilse Assembly'ye geçilir.
  useEffect(() => {
    if (!sidebarOpenTick) return;
    if (mode === 'docked') { setIsOpen(true); setIsPinned(true); }
    setActiveTab(t => (t === 'accessories' ? 'assembly' : t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidebarOpenTick]);
  // Sol sekme şeridinden kapatma (Edit sekmesine yeniden basmak; Space / Sketch açılınca yuva onlara geçer).
  useEffect(() => {
    if (!sidebarCloseTick || mode !== 'docked') return;
    setIsOpen(false); setIsPinned(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidebarCloseTick]);
  // AÇILIŞ GÖSTERİSİ: sola yaslı şerit açılırken içindeki yazılar / bileşenler rastgele bir gösteriyle gelir (store.playPanelEntrance).
  const shownDocked = docked && isVisible && !drawerWin, wasShown = useRef(shownDocked);
  useEffect(() => {
    if (shownDocked && !wasShown.current) playPanelEntrance(sidebarRef.current);
    wasShown.current = shownDocked;
  }, [shownDocked]);
  // Açık sabit şerit sahneyi ÖRTMEZ: genişliği store'a yazılır, 3B görünüm soldan o kadar daralır (DraftViewport).
  useEffect(() => {
    // Atölyede şerit genişler ama tuval ana ekranda değildir: kamera kayması tetiklenmesin diye bildirilen pay olağan en olarak kalır.
    useAppStore.getState().setSidebarInset(docked && isVisible ? Math.min(drawerWin ? SIDEBAR_WIDTH : dockW, Math.max(0, winW - 12)) : 0);
    return () => useAppStore.getState().setSidebarInset(0);
  }, [docked, isVisible, dockW, drawerWin, winW]);
  // Çekmece yerleştirme kapak kartında yaşar (Assembly): başka sekmeye geçilince akış kapanır (sahne yan bakışta / röntgende kalmasın).
  useEffect(() => { if (activeTab !== 'assembly' && useAppStore.getState().drawerFit) useAppStore.getState().setDrawerFit(null); }, [activeTab]);
  useEffect(() => { if (activeTab !== 'assembly' && useAppStore.getState().hingeFit) useAppStore.getState().setHingeFit(null); }, [activeTab]);
  useEffect(() => { if (activeTab !== 'assembly' && useAppStore.getState().liftFit) useAppStore.getState().setLiftFit(null); }, [activeTab]);
  useEffect(() => { if (activeTab !== 'assembly' && useAppStore.getState().hangerFit) useAppStore.getState().setHangerFit(null); }, [activeTab]);
  const tabPane = (tab: SidebarTab, content: React.ReactNode, empty: React.ReactNode, needShape = true) => (
    <div style={{ display: activeTab === tab ? 'block' : 'none' }}>{selectedShapeId || !needShape ? content : empty}</div>
  );
  const togglePin = () => { if (isPinned) { setIsPinned(false); setIsOpen(false); } else setIsPinned(true); };

  /* Sekme şeridi + içerik: üç kipte de aynı ağaç (docked ↔ floating geçişinde içerik yeniden kurulmaz). */
  const panelBody = (
    <div style={{
      display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: SB.bg, fontFamily: UI_FONT,
      borderRight: docked ? `1px solid ${SB.border}` : 'none', boxShadow: docked ? SB.panelShadow : 'none',
    }}>
      <div data-sidebar-head onPointerDown={e => dragStart(e, 'move')} {...dragHandlers} title={floating ? 'Drag to move the panel' : undefined}
        style={{ ...SIDEBAR_HEADER, cursor: floating ? 'move' : 'default', ...(drawerWin ? { display: 'none' } : null) }}>
        <div style={HEADER_SIDE}>
          <TabBtn active={activeTab === 'parameters'} onClick={() => setActiveTab('parameters')} tight={tightTabs}
            icon={<Icon name="params" size={18} />} label="Parameters" />
          <div style={VSEP} />
          {/* ASSEMBLY — hiyerarşik ürün ağacı (eski "Panel Editor"). */}
          <TabBtn active={activeTab === 'assembly'} onClick={() => setActiveTab('assembly')} tight={tightTabs}
            icon={<Icon name="assembly" size={18} />} label="Assembly" />
          {accessoriesContent && <>
            <div style={VSEP} />
            <TabBtn active={activeTab === 'accessories'} onClick={() => setActiveTab('accessories')} tight={tightTabs}
              icon={<Icon name="accessories" size={18} />} label="Accessories" />
          </>}
        </div>
        {/* Yüzen kipte boş şerit tutamaktır; ortadaki grip yalnız ipucu. */}
        <div style={{
          flex: 1, minWidth: 0, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: SB.textMuted,
          opacity: floating ? 0.7 : 0, pointerEvents: 'none',
        }}>
          <Icon name="grip" size={18} />
        </div>
        <div style={HEADER_SIDE}>
          <div style={VSEP} />
          {/* Yerleşim: yüzen panel ↔ sol şerit; ayrı pencere ↔ ana pencere. Etkin olan düğmeye basmak sola yaslar. */}
          <HeaderToggle active={floating} onClick={floating ? dockSidebar : floatSidebar}
            title={floating ? 'Dock the panel back to the left edge' : 'Undock — floating panel you can drag and resize'}
            icon={<Icon name="float" size={22} />} />
          {(SIDEBAR_WINDOW_ENABLED || mode === 'window') && (
            <HeaderToggle active={mode === 'window'} onClick={mode === 'window' ? dockSidebar : popOutSidebar}
              title={mode === 'window' ? 'Return the panel to the main window' : 'Open the panel in a separate browser window'}
              icon={<Icon name="window" size={22} />} />
          )}
          {docked && (
            <>
              <div style={VSEP} />
              <button onClick={togglePin} {...pinHoverProps} title={isPinned ? 'Unpin panel' : 'Pin panel'}
                style={{
                  width: '40px', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', outline: 'none',
                  cursor: 'pointer',
                  background: isPinned ? SB.accentSoft : pinHover ? 'rgba(60,50,40,0.05)' : 'transparent',
                  color: isPinned ? SB.accent : pinHover ? SB.textPrimary : SB.textTertiary,
                  transition: 'background 0.12s,color 0.12s,transform 0.18s', transform: pinHover && !isPinned ? 'rotate(-12deg)' : 'rotate(0deg)',
                  position: 'relative',
                }}>
                <Icon name={isPinned ? 'pin' : 'unpin'} size={22} />
                {isPinned && <div style={ACCENT_UNDERLINE('65%')} />}
              </button>
            </>
          )}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {!railOff && <SidebarRail activeTab={activeTab} hasShape={!!selectedShapeId} />}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {/* NEREDEYİM: sekme › seviyeler; ‹ ve Esc bir üst seviyeye (KENAR ÇUBUĞU STANDARDI) */}
          {topBar}
          {!drawerWin && <ContextBar />}
          <div className="custom-scrollbar bone-skin" style={SIDEBAR_SCROLL}>
            {tabPane('parameters', parametersContent,
              <EmptyState icon={<Icon name="params" size={30} />} title="No shape selected" description="Click a body in the 3D view" />)}
            {tabPane('assembly', assemblyContent,
              <EmptyState icon={<Icon name="assembly" size={30} />} title={opening ? 'Opening the module…' : 'No body selected'} description={opening ? 'Building its panels' : 'Click a body in the 3D view'} />)}
            {accessoriesContent && tabPane('accessories', accessoriesContent, null, false)}
          </div>
        </div>
      </div>
      <CommitFeedback />
      <style>{SIDEBAR_CSS}</style>
    </div>
  );

  /* Sol kenar tutamağı: kapalı şeridi açar; ayrı pencere kipinde o pencereyi öne getirir. */
  const edgeHandle = (icon: React.ReactNode, label: string, onClick: () => void) => (
    <div ref={handleRef} className="fixed left-0 z-40" style={{ top: `${chrome.top}px`, bottom: `${chrome.bottom}px`, width: '24px', pointerEvents: 'none' }}>
      <div style={EDGE_LINE} />
      <button type="button" onClick={onClick} {...handleHoverProps} aria-label={label} title={label}
        style={{
          ...EDGE_BTN, transform: `translateY(-50%) translateX(${handleHover ? '3px' : '0'})`, boxShadow: handleHover ? EDGE_SHADOW_HOVER : EDGE_SHADOW,
        }}>
        {icon}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'center' }}>
          {[0, 1, 2].map(i => (
            <div key={i} style={{
              width: '2.5px', height: '2.5px', borderRadius: '50%', background: handleHover ? SB.accent : SB.textMuted, transition: 'background 0.15s',
              opacity: handleHover ? 0.95 : 0.65,
            }} />
          ))}
        </div>
      </button>
      {handleHover && <div style={EDGE_GLOW} />}
    </div>
  );
  const handleInk = handleHover ? SB.accent : SB.textSecondary;

  return (
    <>
      {/* Kapalı sola yaslı şerit: açma düğmesi artık sol sekme şeridindeki "Edit" sekmesi (DraftView.SideTabs). */}
      {mode === 'window' && edgeHandle(
        <Icon name="window" size={18} style={{ color: handleInk, transition: 'color 0.15s' }} />,
        'Panel is open in a separate window — click to bring it to front', popOutSidebar)}

      {/* Tek çerçeve, iki görünüm: aynı ağaç yuvası → docked ↔ floating geçişinde içerik yeniden kurulmaz. */}
      {mode !== 'window' && (
        <div ref={sidebarRef} data-yago-dock={docked ? '' : undefined}
          data-sidebar-root data-sb-slim={slim ? '' : undefined} data-sb-compact={compact ? '' : undefined} data-sb-narrow={narrow ? '' : undefined} data-sb-cover={compact && dockW >= winW - SIDE_TAB_W ? '' : undefined}
          className="fixed z-40 flex"
          style={docked
            ? { top: `${chrome.top}px`, bottom: `${chrome.bottom}px`, left: 0, width: `${dockW}px`, transform: isVisible ? 'translateX(0)' : `translateX(-${dockW}px)`,
              transition: `transform ${PANEL_SLIDE},width ${PANEL_SLIDE}` }
            : {
              left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px`, borderRadius: '10px', overflow: 'hidden',
              border: `1px solid ${SB.border}`, boxShadow: FLOAT_SHADOW, background: SB.bg,
            }}>
          {panelBody}
          {floating && (
            <>
              {resizeHandle({ top: 0, right: 0, width: '6px', height: '100%', cursor: 'ew-resize' }, true, false)}
              {resizeHandle({ left: 0, bottom: 0, width: '100%', height: '6px', cursor: 'ns-resize' }, false, true)}
              {resizeHandle({ right: 0, bottom: 0, width: '16px', height: '16px', cursor: 'nwse-resize', background: RESIZE_GRIP_BG }, true, true)}
            </>
          )}
        </div>
      )}
      {mode === 'window' && popupRoot && createPortal(panelBody, popupRoot)}
    </>
  );
};

// ═════════════════════════════════════════════ KATALOG + PARAMETRE PANELİ ═════════════════════════════════════════════
/* Dolap kataloğu (bulut: ProjectFile.catalogService) ve parametre paneli. */

const RAD2DEG = 180 / Math.PI;
/* Parametre satırı: [kod] Etiket …… [değer] birim; üzerine gelince kenar koyulaşır, odakta turuncu halka (yago-cell). */
const P_ROW = 'group/prow yago-cell flex items-center gap-1.5 h-[30px] pl-2 pr-1';
const P_CODE = 'shrink-0 w-[22px] text-[10px] font-semibold tracking-[0.04em] tabular-nums text-[#a39b91] select-none';
// Sessiz giriş alanı (değer / not): ortak çerçevesiz zemin + odak/geçiş sınıfları.
const P_BARE = 'bg-transparent border border-transparent';
const P_FX = 'outline-none placeholder:text-stone-300 transition-colors';
const P_INPUT = `yago-param-input shrink-0 w-[84px] h-[22px] px-1.5 text-right ${P_BARE} rounded-[6px] ${P_FX}`;
const P_DESC = 'flex-1 min-w-0 truncate text-[12px] font-medium text-[#44403c] select-none';
type ParamSectionProps = { title: string; count?: number; accent?: string; hint?: string; right?: React.ReactNode; children: React.ReactNode };
const ParamSection: React.FC<ParamSectionProps> = ({ title, count, accent, hint, right, children }) => (
  <div className="mt-3 first:mt-0">
    <div className="px-1 pb-1.5 flex items-center gap-2">
      <span className="yago-section" style={accent ? { color: accent } : undefined}>{title}</span>
      {count !== undefined && <span className="text-[10px] font-medium tabular-nums text-[#a39b91]">{count}</span>}
      <div className="flex-1 h-px bg-[#e9e4dd]" title={hint} />
      {right}
    </div>
    <div className="flex flex-col gap-[3px] p-px">{children}</div>
  </div>
);

/** Taslaklı değer: yazılan Enter / dışarı tıkta uygulanır (değer onayı: CommitFeedback), Esc geri alır. Tüm satır tıklanınca giriş odaklanır. */
const fmtParam = (v: number) => String(Math.round(v * 100) / 100);
const ParameterRow: React.FC<{ label: string; value: number; onCommit: (v: number) => void; unit: string; description: string; title?: string; trailing?: React.ReactNode }> =
  ({ label, value, onCommit, unit, description, title, trailing }) => {
    const [draft, setDraft] = useState<string | null>(null);
    useEffect(() => { setDraft(null); }, [value]);
    const commit = () => {
      if (draft == null) return;
      const p = parseFloat(draft.trim().replace(',', '.'));
      setDraft(null);
      if (Number.isFinite(p) && Math.abs(p - value) > 1e-9) onCommit(p);
    };
    return (
      <label className={P_ROW} title={title}>
        <span className={P_CODE}>{label}</span>
        <span className={P_DESC}>{description}</span>
        <input type="text" inputMode="decimal" data-commit value={draft ?? fmtParam(value)} onChange={e => setDraft(e.target.value)} onFocus={e => e.target.select()}
          onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(null); }} className={P_INPUT} />
        <span className="yago-unit shrink-0 w-[26px] pr-1 text-left select-none">{unit}</span>
        {trailing}
      </label>
    );
  };
// ── PARAMETRE SATIRI (Parameters sayfası · katalog kaydı · katalog kartı) ──
/* [ad] açıklama …… [değer] mm [tip]  — tip düğmesi satırın altında kuralı açar: Free · Min–max · List · Fixed.
   Değer kutusu tipe göre biçim alır: serbest / max-min = yazılır · liste = açılır liste · sabit = kilitli. */
const PARAM_TYPES: Array<{ k: ParamType; label: string; title: string }> = [
  { k: 'free', label: 'Free', title: 'Any value can be typed' }, { k: 'range', label: 'Min–max', title: 'Any value between a lowest and a highest one' },
  { k: 'list', label: 'List', title: 'Only the values in a drop-down list' }, { k: 'fixed', label: 'Fixed', title: 'The value cannot be changed' },
];
const ParamTypeIcon = ({ k }: { k: ParamType }) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {k === 'free' ? <><path d="M2.5 12.5h11" /><path d="M5 9.8l.5-2.3 5-5 1.8 1.8-5 5z" /></>
      : k === 'range' ? <><path d="M2.5 3.5v9M13.5 3.5v9" /><path d="M4.8 8h6.4M6.6 6.2L4.8 8l1.8 1.8M9.4 6.2L11.2 8 9.4 9.8" /></>
        : k === 'list' ? <><path d="M2.5 4h11M2.5 8h6M2.5 12h4" /><path d="M10 10l1.8 2 1.8-2" /></>
          : <><rect x="3.5" y="7" width="9" height="6.5" rx="1.4" /><path d="M5.5 7V5a2.5 2.5 0 015 0v2" /></>}
  </svg>
);
export const PARAM_CSS = `
.pr-row{display:flex;align-items:center;gap:5px;min-width:0;height:30px;padding:0 3px 0 8px;box-sizing:border-box;border-radius:7px;background:#fdfcfa;box-shadow:0 0 0 1px #ebe5dc;transition:box-shadow .14s,background .14s}
.pr-row:hover{background:#fff;box-shadow:0 0 0 1px #d9d1c5}
.pr-row:focus-within{background:#fff;box-shadow:0 0 0 1px rgba(234,88,12,.55),0 0 0 3px rgba(234,88,12,.10)}
.pr-pick{width:100%;border:none;outline:none;text-align:left;cursor:pointer}
.pr-pick .pr-code{width:23px}
.pr-pick:hover .pr-b,.pr-pick.hot .pr-b{color:#1c1917}
.pr-pick.hot,.pr-pick:focus-visible{background:#fff;box-shadow:0 0 0 1px #ef8f50}
.pr-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:500 12px ${UI_FONT};color:#44403c}
.pr-name.set{font-weight:600;color:#c2410c}
.pr-row.open{background:#fff;border-radius:7px 7px 0 0;box-shadow:0 0 0 1px #d9d1c5}
.pr-root input.pr-in,.pr-root select.pr-in{min-width:0;height:22px;padding:0 5px!important;box-sizing:border-box;border:none!important;outline:none;border-radius:5px!important;background:transparent!important;box-shadow:none!important;
  font:600 12px ${MONO_FONT}!important;color:#3a352f;transition:background .12s}
.pr-root input.pr-in:hover:not(:disabled),.pr-root select.pr-in:hover:not(:disabled){background:#f3efe8!important}
.pr-root input.pr-in:focus{background:#fff4ec!important}
.pr-root input.pr-in.name{width:38px;padding:0 2px!important;font-weight:700!important;font-size:11px!important;color:#78716c}
.pr-root input.pr-in.desc{flex:1;font:500 12px ${UI_FONT}!important;color:#44403c;text-overflow:ellipsis}
.pr-root input.pr-in::placeholder{color:#c9c2b8;font-weight:500}
.pr-root .pr-in.val{flex-shrink:0;text-align:right}
.pr-root select.pr-in.val{appearance:none;cursor:pointer;width:auto;padding-right:15px!important;text-align-last:right;
  background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8' fill='none' stroke='%23c2410c' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M1.5 2.8L4 5.3l2.5-2.5'/%3E%3C/svg%3E") no-repeat right 4px center!important}
.pr-code{flex-shrink:0;width:18px;font:700 11px ${MONO_FONT};color:#a39b91}
.pr-hint{flex-shrink:0;font:500 10px ${MONO_FONT};color:#a39b91;white-space:nowrap}
.pr-lockv{flex-shrink:0;padding:0 5px;font:600 12px ${MONO_FONT};color:#8a8279}
.pr-unit{flex-shrink:0;font:500 10.5px ${UI_FONT};color:#a39b91}
.pr-b{flex-shrink:0;width:24px;height:24px;display:flex;align-items:center;justify-content:center;padding:0;border:none;border-radius:6px;background:transparent;color:#a39b91;outline:none;cursor:pointer;transition:background .12s,color .12s,box-shadow .12s}
.pr-b:hover{background:#f3efe8;color:#1c1917}
.pr-b.set{color:#c2410c}
.pr-b.on{background:#ffeddf;color:#c2410c;box-shadow:0 0 0 1.5px #ef8f50}
.pr-b.del:hover{background:#fef4f2;color:#b91c1c}
.pr-ed{margin-bottom:3px;padding:7px 8px 8px;border-radius:0 0 7px 7px;background:#faf7f2;box-shadow:0 0 0 1px #d9d1c5;display:flex;flex-direction:column;gap:7px;animation:prOpen .2s ease-out}
@keyframes prOpen{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
.pr-seg{display:grid;grid-template-columns:repeat(4,1fr);gap:3px;padding:3px;border-radius:8px;background:#efebe4}
.pr-seg button{height:24px;display:flex;align-items:center;justify-content:center;gap:4px;border:none;border-radius:6px;background:transparent;outline:none;cursor:pointer;font:600 10.5px ${UI_FONT};color:#78716c;white-space:nowrap;transition:background .14s,color .14s}
.pr-seg button:hover{color:#1c1917}
.pr-seg button.on{background:#fff4ec;color:#c2410c;font-weight:700;box-shadow:0 0 0 1.5px #ef8f50,0 1px 3px rgba(194,65,12,.18)}
.pr-mm{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px}
.pr-mm label{min-width:0;display:flex;align-items:center;gap:5px;height:28px;padding:0 7px 0 9px;border-radius:7px;background:#fff;box-shadow:0 0 0 1px #ebe5dc;font:500 10.5px ${UI_FONT};letter-spacing:.04em;text-transform:uppercase;color:#8a8279}
.pr-mm label:focus-within{box-shadow:0 0 0 1px rgba(234,88,12,.55)}
.pr-root .pr-mm input.pr-in{flex:1 1 0;width:0;text-align:right}
.pr-opts{display:flex;flex-wrap:wrap;gap:4px}
.pr-opt{height:24px;padding:0 4px 0 9px;display:inline-flex;align-items:center;gap:3px;border-radius:99px;background:#fff;box-shadow:0 0 0 1px #ebe5dc;font:600 11.5px ${MONO_FONT};color:#3a352f}
.pr-opt.cur{background:#ffeddf;color:#c2410c;box-shadow:0 0 0 1.5px #ef8f50}
.pr-opt button{width:16px;height:16px;display:flex;align-items:center;justify-content:center;border:none;border-radius:99px;background:transparent;color:inherit;opacity:.5;cursor:pointer;padding:0}
.pr-opt button:hover{opacity:1;background:rgba(60,50,40,.08)}
.pr-root input.pr-in.add{flex:1;min-width:86px;height:24px;border-radius:99px!important;padding:0 10px!important;box-shadow:inset 0 0 0 1px #d9d1c5!important}
@media (prefers-reduced-motion: reduce){.pr-ed{animation:none}}
`;
/** Taslaklı kutu: Enter / dışarı tık uygular, Esc geri alır. */
function PIn({ value, onCommit, className, commit, ...rest }: { value: string; onCommit: (v: string) => void; className: string; commit?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState<string | null>(null), drop = useRef(false);
  useEffect(() => { setDraft(null); }, [value]);
  const done = () => { if (draft == null) return; const v = draft; setDraft(null); if (!drop.current && v !== value) onCommit(v); };
  // Kenar çubuğunda (commit) odak kalır — onay ışığı girişte yanar; katalogda Enter / Esc odağı bırakır, tuşlar sahneye döner.
  return (
    <input type="text" spellCheck={false} {...rest} value={draft ?? value} data-commit={commit ? '' : undefined} className={`pr-in ${className}`} onChange={e => setDraft(e.target.value)} onFocus={e => e.target.select()}
      onBlur={done} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (commit) done(); else e.currentTarget.blur(); }
        if (e.key === 'Escape') { if (draft != null || !commit) e.stopPropagation(); if (commit) setDraft(null); else { drop.current = true; e.currentTarget.blur(); drop.current = false; } } }} />
  );
}
const parseNum = (t: string): number | null => { const v = parseFloat(t.trim().replace(',', '.')); return Number.isFinite(v) ? v : null; };
/** "300, 400 450;600" → [300, 400, 450, 600] (virgül ayraçtır; ondalık için nokta). */
const numsOf = (t: string): number[] => t.split(/[\s,;/]+/).map(x => parseFloat(x)).filter(v => Number.isFinite(v));
export const ruleHint = (r: ParamRule): string => (r.type !== 'range' ? '' : r.min != null && r.max != null ? `${r.min}–${r.max}` : r.min != null ? `≥ ${r.min}` : r.max != null ? `≤ ${r.max}` : '');
function RuleEditor({ p, onRule }: { p: ModParam; onRule: (r: ParamRule) => void }) {
  const r = p.rule, opts = r.options ?? [], [txt, setTxt] = useState('');
  // Tip değişince öteki tipin sınırları / listesi saklı kalır (geri dönünce kaybolmaz); liste ilk açılışta o anki değerle başlar.
  const type = (k: ParamType) => k !== r.type && onRule({ ...r, type: k, ...(k === 'list' && !opts.length ? { options: [Math.round(p.value * 100) / 100] } : {}) });
  const setOpts = (a: number[]) => onRule({ ...r, options: [...new Set(a)].sort((x, y) => x - y) });
  const add = () => { const n = numsOf(txt).filter(v => !isDimKey(p.key) || v > 0); setTxt(''); if (n.length) setOpts([...opts, ...n]); };
  const lim = (k: 'min' | 'max') => (v: string) => {
    const n = v.trim() ? parseNum(v) : undefined; if (n === null) return;
    const x = { ...r, [k]: n };
    if (n === undefined) delete x[k];
    if (x.min != null && x.max != null && x.min > x.max) { const t = x.min; x.min = x.max; x.max = t; }
    onRule(x);
  };
  return (
    <div className="pr-ed" data-param-rule={p.name}>
      <div className="pr-seg" role="radiogroup" aria-label="Type of the parameter">
        {PARAM_TYPES.map(t => <button key={t.k} type="button" role="radio" aria-checked={r.type === t.k} className={r.type === t.k ? 'on' : ''} title={t.title} data-param-type={t.k} onClick={() => type(t.k)}><ParamTypeIcon k={t.k} />{t.label}</button>)}
      </div>
      {r.type === 'range' && (
        <div className="pr-mm">
          <label>Min<PIn className="" value={r.min == null ? '' : String(r.min)} placeholder="none" inputMode="decimal" data-param-min="" onCommit={lim('min')} /></label>
          <label>Max<PIn className="" value={r.max == null ? '' : String(r.max)} placeholder="none" inputMode="decimal" data-param-max="" onCommit={lim('max')} /></label>
        </div>
      )}
      {r.type === 'list' && (
        <div className="pr-opts">
          {opts.map(o => (
            <span key={o} className={`pr-opt${Math.abs(o - p.value) < 1e-6 ? ' cur' : ''}`}>{o}
              {opts.length > 1 && <button type="button" onClick={() => setOpts(opts.filter(x => x !== o))} aria-label={`Remove ${o}`} title={`Remove ${o}`}><X size={10} strokeWidth={2.6} /></button>}</span>
          ))}
          <input type="text" className="pr-in add" value={txt} placeholder="+ 400 450 600" spellCheck={false} data-param-add="" title="Type one or more values, then Enter"
            onChange={e => setTxt(e.target.value)} onBlur={add} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape' && txt) { e.stopPropagation(); setTxt(''); } }} />
        </div>
      )}
    </div>
  );
}
/** Özel parametrenin ifadesi düz sayı değil mi (ör. "W/2"). */
const isFormula = (p: Pick<ModParam, 'key' | 'expr'>) => !isDimKey(p.key) && !/^\s*-?[\d.,]*\s*$/.test(p.expr);
/** Değer kutusu (tipe göre): liste → açılır liste, sabit → kilitli yazı, diğerleri → giriş. `expr`: özel parametrenin ifadesi olabilir. */
export function ParamValue({ p, onValue, width = 66, commit, disabled, computed }: { p: Pick<ModParam, 'key' | 'name' | 'expr' | 'value' | 'rule'>; onValue: (v: string) => void; width?: number | string; commit?: boolean; disabled?: boolean; /** formül yazılmaz, sonucu gösterilir (katalogda ölçü girerken) */ computed?: boolean }) {
  const shown = fmtParam(p.value), formula = isFormula(p);
  if (computed && formula) return <span className="pr-lockv" title={`${p.name} = ${p.expr}`}>{shown}</span>;
  if (p.rule.type === 'fixed') return <span className="pr-lockv" title="Fixed value">{shown}</span>;
  if (p.rule.type === 'list' && p.rule.options?.length) return (
    <select className="pr-in val" value={shown} disabled={disabled} data-param-value={p.name} title={`${p.name} — pick a value`} onChange={e => onValue(e.target.value)}>
      {!p.rule.options.some(o => fmtParam(o) === shown) && <option value={shown}>{shown}</option>}
      {p.rule.options.map(o => <option key={o} value={fmtParam(o)}>{fmtParam(o)}</option>)}
    </select>
  );
  const hint = ruleHint(p.rule);
  return <PIn className="val" commit={commit} disabled={disabled} value={formula ? p.expr : shown} onCommit={onValue} inputMode={isDimKey(p.key) ? 'decimal' : undefined} style={{ width }}
    data-param-value={p.name} title={formula ? `= ${shown}` : hint ? `${hint} mm` : undefined} />;
}
/** Parametre listesi. `onValue` yoksa değer yalnız gösterilir (katalog kartı: varsayılan değer sahneden Update ile değişir). */
export function ParamList({ items, onRule, onDesc, onValue, onName, onDelete, commit, disabled }: {
  items: ModParam[]; onRule?: (key: string, r: ParamRule) => void; onDesc?: (key: string, d: string) => void; onValue?: (key: string, v: string) => void;
  onName?: (key: string, n: string) => void; onDelete?: (key: string) => void; commit?: boolean; disabled?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="pr-root" style={{ display: 'flex', flexDirection: 'column', gap: 4 }} data-param-list="">
      <style>{PARAM_CSS}</style>
      {items.map(p => {
        const dim = isDimKey(p.key), on = open === p.key && !!onRule, t = PARAM_TYPES.find(x => x.k === p.rule.type) ?? PARAM_TYPES[0], hint = ruleHint(p.rule);
        const formula = isFormula(p);
        return (
          <div key={p.key} data-param={p.name}>
            <div className={`pr-row${on ? ' open' : ''}`}>
              {dim || !onName ? <span className="pr-code" style={dim ? undefined : { width: 'auto', minWidth: 18 }}>{p.name}</span>
                : <PIn className="name" value={p.name} onCommit={v => onName(p.key, v)} title="Name used in formulas" disabled={disabled} />}
              <PIn className="desc" value={p.desc} placeholder="Description" onCommit={v => onDesc?.(p.key, v)} disabled={disabled || !onDesc} data-param-desc={p.name} maxLength={80} />
              {hint && <span className="pr-hint">{hint}</span>}
              {onValue ? <ParamValue p={p} onValue={v => onValue(p.key, v)} commit={commit} disabled={disabled} /> : <span className="pr-lockv" title="Saved value">{fmtParam(p.value)}</span>}
              {formula && onValue && <span className="pr-hint" title="Result of the formula">= {fmtParam(p.value)}</span>}
              {dim && <span className="pr-unit">mm</span>}
              {onDelete && !dim && <button type="button" className="pr-b del" onClick={() => onDelete(p.key)} title="Delete this parameter"><Trash2 size={12} strokeWidth={1.9} /></button>}
              {onRule && <button type="button" className={`pr-b${on ? ' on' : p.rule.type !== 'free' ? ' set' : ''}`} onClick={() => setOpen(on ? null : p.key)} aria-expanded={on} disabled={disabled}
                title={`Type: ${t.label} — ${t.title.toLowerCase()}`} data-param-typebtn={p.name}><ParamTypeIcon k={p.rule.type} /></button>}
            </div>
            {on && <RuleEditor p={p} onRule={r => onRule!(p.key, r)} />}
          </div>
        );
      })}
    </div>
  );
}
export interface PopRect { left: number; right: number; top: number; bottom: number }
/** AÇILIR LİSTE (rol listesi · tablo hücresi): kenar çubuğunun içine (sabit şeritte) ya da sayfaya eklenir — satır kartlarının taşma kırpmasından
 *  etkilenmez; düğmenin altında (yer yoksa üstünde) açılır. Dışarı tık, Esc ya da kaydırma kapatır. `cap` = liste en çok bu kadar uzar.
 *  `open(kutu)`: düğme yerine ekrandaki bir yerden açılır (sahnede tıklanan yüz, küpteki etiket). */
export function usePopMenu(W: number, rows: number, alignRight: boolean, gap: number, cap = Infinity) {
  const [at, setAt] = useState<{ host: HTMLElement; left: number; top: number; maxH: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const open = (from?: PopRect) => {
    const b = btn.current; if (!b && !from) return;
    // Sabit şerit `transform` taşır → içindeki `fixed` öğe şeride göre konumlanır; şeridin dışına eklenirse şerit "dışarı tık" sayıp kapanır.
    const dock = (from ? null : b!.closest('[data-yago-dock]')) as HTMLElement | null, host = dock ?? document.body, base = dock?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const r = from ?? b!.getBoundingClientRect(), need = Math.min(rows * 24 + 8, cap), below = window.innerHeight - r.bottom - 8, up = below < need && r.top > below;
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
    <div ref={menu} {...attrs} onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} className="fixed z-[80] py-1 rounded-[8px] bg-white ring-1 ring-[#ddd6cc] shadow-[0_6px_18px_rgba(40,30,20,0.14)] overflow-y-auto"
      style={{ left: at.left, top: at.top, width: W, maxHeight: at.maxH, fontFamily: UI_FONT }}>{children}</div>, at.host);
  return { at, setAt, btn, open, panel };
}
export const menuItemClass = (on: boolean) => `w-full h-[24px] pl-2 pr-2.5 flex items-center gap-1.5 text-left text-[11px] transition-colors duration-100 hover:bg-[#f6f3ee] ${on ? 'font-semibold text-stone-900' : 'font-medium text-stone-600'}`;
export const MenuCheck = ({ on }: { on: boolean }) => <Check size={11} strokeWidth={2.4} className={`shrink-0 ${on ? 'text-orange-600' : 'opacity-0'}`} />;

/* ───────── YÜZ ROLLERİ ─────────
   Goker, 29 Ara 2026: "yüzey rollerini verdiğim arayüzü diğer arayüzlere benzet; sahnede yüzeye ne seçilecek seçememeye başladım, bu özellik çok kritik".
   Tarayıcının yerel açılır kutusu kalktı: rol her yerde AYNI küçük listeden seçilir (Assembly'deki panel rolü listesiyle aynı görünüş) —
     · soldaki satıra tık (bütün satır düğmedir)  · küpteki etikete tık  · "Face roles" açıkken yüzün KENDİSİNE tık (ModuleTools › FaceRolePick).
   Kolon / kiriş seçenekleri yüzün yön rolünü değiştirmez, yalnız o yüze konan panelin tipini belirler. "auto" yazan = otomatik rol (elle seçim kalkar). */
const FACE_MENU_W = 184;
/** Rol listesinin içi (soldaki satır ve sahne ortak). `tall`: sahnede satırlar daha yüksek. */
function FaceRoleItems({ face, onPick, tall }: { face: BodyFace; onPick: (r: FaceRole | FaceKind) => void; tall?: boolean }) {
  const cur = face.kind ?? face.role;
  const item = (k: FaceRole | FaceKind, label: string) => (
    <button key={k} type="button" data-face-role-opt={k} aria-pressed={k === cur} onClick={() => onPick(k)} className={menuItemClass(k === cur)} style={tall ? { height: 28, fontSize: 12 } : undefined}>
      <MenuCheck on={k === cur} />
      <span className="shrink-0 w-[8px] h-[8px] rounded-full" style={{ background: FACE_ROLE_COLOR[k] }} />
      <span className="flex-1 min-w-0 truncate">{label}</span>
      {k === face.auto && <span className="shrink-0 text-[9.5px] font-medium text-stone-400">auto</span>}
    </button>
  );
  return <>
    {FACE_ROLES.map(r => item(r, FACE_ROLE_LABEL[r]))}
    <div className="mt-1 pt-1.5 pb-0.5 pl-2.5 border-t border-[#eee9e1] text-[9.5px] font-bold tracking-[0.1em] uppercase text-stone-400 select-none">Column / beam</div>
    {FACE_KINDS.map(k => item(k, FACE_KIND_LABEL[k]))}
  </>;
}
/** SAHNEDEKİ ROL LİSTESİ: küpteki etiket ya da yüz `store.faceRoleMenu`yu yazar, liste orada açılır (CadApp'te tek kopya). */
export function FaceRoleMenu(): JSX.Element | null {
  const { faceRoleMenu: m, setFaceRoleMenu, shapes } = useStoreFields('faceRoleMenu', 'setFaceRoleMenu', 'shapes');
  const { at, setAt, open, panel } = usePopMenu(FACE_MENU_W, 13, false, 6), was = useRef(false);
  const body = m ? shapeById(m.shapeId, shapes) : undefined, face = m && body ? bodyRoleFaces(body).find(f => f.gi === m.gi) : undefined;
  useLayoutEffect(() => { if (m) open(m.at); else setAt(null); }, [m]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Dışarı tık / Esc / seçim listeyi kapattı → depo da boşalır (vurgu kalkar).
  useEffect(() => { if (was.current && !at) setFaceRoleMenu(null); was.current = !!at; }, [at, setFaceRoleMenu]);
  useEscapeOwner('face-role-menu', !!at);
  if (!m || !face) return null;
  return <>{panel({ 'data-face-role-menu': face.gi }, <FaceRoleItems tall face={face} onPick={r => { setAt(null); if (r !== (face.kind ?? face.role)) setBodyFaceRole(m.shapeId, face.gi, r); }} />)}</>;
}
const FACE_AXIS_TXT = (f: BodyFace): string => (f.curved ? '⌒' : f.axis ? (PLINTH_FACING_LABEL[f.axis] ?? f.axis) : '∠');
const RowCaret = ({ on }: { on: boolean }) => (
  <span className={`pr-b${on ? ' on' : ''}`} aria-hidden><ChevronDown size={13} strokeWidth={2.1} style={{ transform: on ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} /></span>
);
/** Yüz satırı: yön · renk · rol …… ölçü ▾ — satırın tamamı düğme. Üzerine gelince yüz sahnede boyanır; sahnede gösterilen yüzün satırı da belirir. */
function FaceRow({ shape, f }: { shape: Shape; f: BodyFace }) {
  const setHover = useAppStore(s => s.setFaceRoleHover), hot = useAppStore(s => s.faceRoleHover?.shapeId === shape.id && s.faceRoleHover.gi === f.gi);
  const { at, setAt, btn, open, panel } = usePopMenu(FACE_MENU_W, 12, true, 3), here = { shapeId: shape.id, gi: f.gi }, was = useRef(false);
  useEffect(() => { if (was.current && !at) setHover(null); was.current = !!at; }, [at, setHover]);
  return <>
    <button ref={btn} type="button" data-face-row={f.gi} data-role={f.kind ?? f.role} aria-expanded={!!at} className={`pr-row pr-pick${at || hot ? ' hot' : ''}`}
      onMouseEnter={() => setHover(here)} onMouseLeave={() => { if (!at) setHover(null); }} onClick={() => { if (at) setAt(null); else { setHover(here); open(); } }}
      title={`${faceRoleText(f)}${f.kind ? ` (faces ${FACE_ROLE_LABEL[f.role].toLowerCase()})` : ''}${f.overridden ? ' — set by hand' : ''} · click to change`}>
      <span className="pr-code">{FACE_AXIS_TXT(f)}</span>
      <span className="shrink-0 w-[8px] h-[8px] rounded-full" style={{ background: FACE_ROLE_COLOR[f.kind ?? f.role] }} />
      <span className={`pr-name${f.overridden ? ' set' : ''}`}>{faceRoleText(f)}</span>
      <span className="pr-lockv">{f.size[0]} × {f.size[1]}</span><span className="pr-unit">mm</span>
      <RowCaret on={!!at} />
    </button>
    {panel({ 'data-face-role-menu': f.gi }, <FaceRoleItems face={f} onPick={r => { setAt(null); if (r !== (f.kind ?? f.role)) setBodyFaceRole(shape.id, f.gi, r); }} />)}
  </>;
}
/** Gövdenin ön yönü (varsayılan +Z): bütün otomatik roller, ayak mesafeleri, kapaklar ve hızlı gövde bunu izler. */
function FrontRow({ shape }: { shape: Shape }) {
  const front = bodyFrontAxis(shape), { at, setAt, btn, open, panel } = usePopMenu(120, PLINTH_FACINGS.length, true, 3);
  return <>
    <button ref={btn} type="button" data-front-row={front.facing} aria-expanded={!!at} className={`pr-row pr-pick${at ? ' hot' : ''}`} onClick={() => { if (at) setAt(null); else open(); }}
      title="Which way the front of the body looks (default +Z). Every automatic role, the leg offsets, doors, backs and the quick body follow it.">
      <span className="pr-code">F</span>
      <span className="pr-name">Front looks to</span>
      <span className="pr-lockv">{PLINTH_FACING_LABEL[front.facing]}</span>
      <RowCaret on={!!at} />
    </button>
    {panel({ 'data-front-menu': '' }, PLINTH_FACINGS.map(f => (
      <button key={f} type="button" data-front-opt={f} onClick={() => { setAt(null); if (f !== front.facing) setBodyFrontAxis(shape.id, f); }} className={menuItemClass(f === front.facing)}>
        <MenuCheck on={f === front.facing} />{PLINTH_FACING_LABEL[f]}
      </button>
    )))}
  </>;
}
function FacesSection({ shape }: { shape: Shape }) {
  const setFaceRoleHover = useAppStore(s => s.setFaceRoleHover);
  // Sıra otomatik role göre: rol değişince satır yerinden oynamaz.
  const faces = useMemo(() => [...bodyRoleFaces(shape)]
    .sort((a, b) => FACE_ROLES.indexOf(a.auto) - FACE_ROLES.indexOf(b.auto) || b.area - a.area || a.gi - b.gi), [shape]);
  useEffect(() => () => setFaceRoleHover(null), [setFaceRoleHover]);
  if (!faces.length) return null;
  return (
    <ParamSection title="Face roles" count={faces.length} hint="which side of the cabinet each face is — panel types, edge bands and connectors follow it">
      <div className="pr-root" style={{ display: 'flex', flexDirection: 'column', gap: 4 }} data-face-list="">
        <style>{PARAM_CSS}</style>
        <FrontRow shape={shape} />
        {faces.map(f => <FaceRow key={f.gi} shape={shape} f={f} />)}
      </div>
    </ParamSection>
  );
}

export function ParametersPanel() {
  const { selectedShapeId, shapes } = useStoreFields('selectedShapeId', 'shapes');
  const selectedShape = shapeById(selectedShapeId, shapes);
  const P = selectedShape?.parameters ?? {}, sid = selectedShape?.id ?? '';
  const rot = [0, 1, 2].map(i => (selectedShape?.rotation?.[i] || 0) * RAD2DEG) as [number, number, number];
  /* HER DEĞER KENDİ BAŞINA UYGULANIR (Enter / dışarı tık) — ayrı "Apply" yok; Assembly'deki alanlarla aynı kural. */
  const params = bodyParamList(P), custom = params.filter(q => !isDimKey(q.key));
  const typed = !!selectedShape && selectedShape.type !== 'panel' && !P.drawerUnitId;   // panelde / çekmece kasasında tip yok
  const addCustomParameter = () => { if (selectedShape) addBodyParam(sid); };
  const listProps = {
    commit: true, onRule: typed ? (k: string, rule: ParamRule) => void setBodyParam(sid, k, { rule }) : undefined, onDesc: typed ? (k: string, desc: string) => void setBodyParam(sid, k, { desc }) : undefined,
    onValue: (k: string, expr: string) => void setBodyParam(sid, k, { expr }),
  };

  // Araç düğmeleri kenar çubuğu kabuğundaki dikey rayda (Ui.tsx SidebarRail); özel parametre ekleme oraya kaydolur.
  useEffect(() => { railActions.addCustomParameter = addCustomParameter; return () => { railActions.addCustomParameter = null; }; });

  const size = selectedShape ? `${fmtParam(P.width || 0)} × ${fmtParam(P.height || 0)} × ${fmtParam(P.depth || 0)}` : '';
  const paramContent = selectedShape ? (
    <div>
      <NavLevel tab="parameters" depth={0} label={`Body ${size}`} />
      <ParamSection title="Dimensions" hint="outer size of the body — type, then Enter">
        <ParamList items={params.filter(q => isDimKey(q.key))} {...listProps} />
      </ParamSection>
      <ParamSection title="Rotation" hint="turn the body around each axis, in degrees">
        {(['X', 'Y', 'Z'] as const).map((ax, i) => (
          <ParameterRow key={ax} label={`R${ax}`} value={rot[i]} unit="°" description={`${ax} axis`} title={`Rotation around the ${ax} axis (degrees)`}
            onCommit={v => { const n = [...rot] as [number, number, number]; n[i] = v; void applyBodyParams(sid, { rot: n }); }} />
        ))}
      </ParamSection>
      {selectedShape.type !== 'panel' && !selectedShape.parameters?.drawerUnitId && (
        <ParamSection title="Placement" hint="how the module is placed from the catalog">
          <div className={P_ROW} title="Placement type of the module — saved with it in the catalog. A base cabinet stands on the floor; a wall cabinet hangs at the mounting height. Both snap to walls and to the modules next to them.">
            <span className={P_CODE}>PL</span>
            <span className={P_DESC}>Placement type</span>
            <div className="shrink-0 flex items-center gap-[3px] p-[2px] rounded-[7px] bg-[#f1ede6]" role="radiogroup" aria-label="Placement type" data-param-placement="">
              {PLACEMENTS.map(p => {
                const on = placementOf(selectedShape) === p.k;
                return (
                  <button key={p.k} type="button" role="radio" aria-checked={on} title={p.title} data-placement={p.k} onClick={() => setBodyPlacement(selectedShape.id, p.k)}
                    className={`h-[20px] px-2 rounded-[5px] text-[10.5px] font-semibold transition-colors ${on ? 'bg-white text-[#c2410c] shadow-[0_0_0_1px_rgba(234,88,12,0.35)]' : 'text-stone-500 hover:text-stone-800'}`}
                    style={{ fontFamily: UI_FONT }}>{p.label}</button>
                );
              })}
            </div>
          </div>
        </ParamSection>
      )}
      {selectedShape.type !== 'panel' && <FacesSection shape={selectedShape} />}
      {custom.length > 0 && (
        <ParamSection title="Parameters" count={custom.length} hint="named values for formulas (W, H, D and earlier ones)">
          <ParamList items={custom} {...listProps} onDesc={(k, desc) => void setBodyParam(sid, k, { desc })} onName={(k, name) => void setBodyParam(sid, k, { name })} onDelete={k => removeBodyParam(sid, k)} />
        </ParamSection>
      )}
    </div>
  ) : <div className="text-center text-stone-400 text-[11.5px] py-6">No shape selected</div>;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 overflow-y-auto px-0.5 pt-1 pb-2">{paramContent}</div>
    </div>
  );
}
