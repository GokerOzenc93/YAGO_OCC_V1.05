/* YAGO PANELİ — çizim programından önceki ekran: giriş, müşteriler ve takip, projeler, ANA LİSTE (işler ve süreçleri), dosya depolama, yönetim.
   · Giriş: firma adı + kullanıcı adı + şifre. Yago firmasıyla giren yöneticidir: firmaları (lisans, kullanıcı hakkı, depolama alanı) ve
     kullanıcılarını tanımlar.
   · Düzen: üstte Yago başlığı (çizim programındakiyle aynı şerit), solda başlıklar → alt seçenekler, sağda sayfa.
   · Ana liste: her satır bir iş (müşteri · proje · işin adı · miktar · süreç). Çizim satıra kaydolur; çizime satırdan girilir.
   · Stok ve satın alma sayfaları Stock.tsx'tedir (sayfa açılınca yüklenir); ortak parçaları (düğme, tablo, yan pencere …) buradan alır.
   Çizim kodundan bağımsızdır (yalnız ../Cloud'u kullanır); çizim ekranını kök bileşen (main.tsx) açar. İstisna: Dağıtım Deposu sayfası
   listeleri ve resimleri açılınca yüklenen CadApp › readDepot'tan okur. */
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import {
  Boxes, CalendarClock, Check, ChevronDown, ChevronRight, ClipboardList, UploadCloud, FileText, FolderOpen, HardDrive, History, KeyRound, LayoutDashboard, ListChecks, LogOut, Menu, Package, PencilLine, Plus,
  RefreshCw, Ruler, Search, ShieldCheck, ShoppingCart, Trash2, UserPlus, Users, X,
} from 'lucide-react';
import {
  type CloudFile, type StorageInfo, FOLDER_LABEL, api, cloudLib, dropFileUrl, errText, files, fileUrl, openCache, fmtBytes, isAdmin, lastLogin, login, logout, setupAdmin, syncHazir, useHazirSync, useLibSync, useSession,
} from '../Cloud';
import type { DepotCard, DepotData } from '../cad/CadApp';

/* ───────────────────────────── tasarım jetonları (CAD başlığıyla aynı aile: kemik / fildişi, ölçülü turuncu) ───────────────────────────── */
const FONT = "'Inter','SF Pro Text',system-ui,sans-serif";
export const C = {
  page: '#f4f1eb', panel: '#fdfcfa', card: '#ffffff', line: '#e4dfd7', lineSoft: '#ece7e0', well: '#f7f4ef',
  text: '#292524', body: '#44403c', mute: '#78716c', faint: '#a39b91', accent: '#d9540a', accentBg: '#fff4ec', accentLine: 'rgba(217,84,10,0.32)',
  ok: '#3f7d58', warn: '#b45309', bad: '#b4372d',
};
const shadowCard = '0 1px 2px rgba(60,50,40,0.05),0 0 0 0.5px rgba(60,50,40,0.04)';
export const fmtDate = (v: number | string | null | undefined): string => {
  if (!v) return '—';
  const d = typeof v === 'number' ? new Date(v) : new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
export const fmtDateTime = (v: number | null | undefined): string => (v ? new Date(v).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const fmtNum = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 2 }));
const trKey = (s: string): string => s.toLocaleLowerCase('tr');
export const matches = (needle: string, ...hay: Array<string | number | null | undefined>): boolean => { const n = trKey(needle.trim()); return !n || hay.some(h => h !== null && h !== undefined && trKey(String(h)).includes(n)); };

/* ───────────────────────────── süreçler (ana liste) ───────────────────────────── */
export const STATUS: Record<string, { label: string; short: string; fg: string; bg: string }> = {
  gorusme: { label: 'Görüşme yapılıyor', short: 'Görüşme', fg: '#57534e', bg: '#efebe4' },
  sunum: { label: 'Sunum yapılıyor', short: 'Sunum', fg: '#6b5b3e', bg: '#f1e9d8' },
  teklif_bekliyor: { label: 'Teklif dönüş bekliyor', short: 'Teklif bekliyor', fg: '#92600e', bg: '#fbefd3' },
  teklif_onay: { label: 'Teklif onaylandı', short: 'Teklif onaylandı', fg: '#3f6b2a', bg: '#e7f0dc' },
  siparis: { label: 'Sipariş', short: 'Sipariş', fg: '#2f5f7a', bg: '#e1edf3' },
  siparis_onay: { label: 'Sipariş onayı', short: 'Sipariş onayı', fg: '#274f79', bg: '#dde7f4' },
  uretim: { label: 'Üretim', short: 'Üretim', fg: '#b8480a', bg: '#fde8d7' },
  sevkiyat: { label: 'Sevkiyat', short: 'Sevkiyat', fg: '#5b4a8a', bg: '#ebe6f5' },
  montaj: { label: 'Montaj', short: 'Montaj', fg: '#1f6b68', bg: '#dcefed' },
  teslim: { label: 'Teslim edildi', short: 'Teslim edildi', fg: '#2f6b47', bg: '#dcefe3' },
  iptal: { label: 'İptal edildi', short: 'İptal', fg: '#9b2f27', bg: '#f6dfdc' },
};
export const STATUS_ORDER = Object.keys(STATUS);
const UNITS = ['adet', 'takım', 'modül', 'm²', 'mtül'];

/** Görüşme / takip türleri. */
const ACT: Record<string, string> = { arama: 'Telefon', toplanti: 'Toplantı', ziyaret: 'Ziyaret', eposta: 'E-posta', teklif: 'Teklif', gorev: 'Görev', not: 'Not' };

/* ───────────────────────────── kayıt tipleri ───────────────────────────── */
interface Customer {
  id: string; code: string; type: 'kurumsal' | 'bireysel'; name: string; contact_name: string | null; phone: string | null; phone2: string | null; email: string | null;
  website: string | null; tax_office: string | null; tax_no: string | null; address: string | null; district: string | null; city: string | null; country: string | null;
  postal_code: string | null; delivery_address: string | null; group_code: string | null; payment_terms: string | null; currency: string | null; discount: number | null;
  notes: string | null; active: boolean; created_at: number; project_count: number; job_count: number;
}
interface Project { id: string; customer_id: string; customer_name: string | null; code: string | null; name: string; address: string | null; city: string | null; contact_name: string | null; phone: string | null; notes: string | null; active: boolean; job_count: number; created_at: number }
export interface Job {
  id: string; no: number; customer_id: string; customer_name: string | null; customer_code: string | null; project_id: string | null; project_name: string | null; name: string;
  quantity: number; unit: string; status: string; amount: number | null; currency: string | null; due_date: string | null; notes: string | null;
  drawing_path: string | null; drawing_at: number | null; thumb_path: string | null; created_at: number; updated_at: number;
}
interface JobEvent { id: string; from_status: string | null; to_status: string; note: string | null; user_name: string | null; at: number }
interface Company {
  id: string; name: string; slug: string; folder: string; is_admin: boolean; active: boolean; quota_bytes: number; used_bytes: number; max_users: number; license_until: string | null;
  contact_name: string | null; phone: string | null; email: string | null; tax_office: string | null; tax_no: string | null; address: string | null; city: string | null; notes: string | null;
  created_at: number; user_count: number; file_count: number; job_count: number; last_login: number | null;
}
interface Activity { id: string; customer_id: string | null; customer_name: string | null; job_id: string | null; job_no: number | null; job_name: string | null; type: string; subject: string; note: string | null; due_at: string | null; done_at: number | null; user_name: string | null; created_at: number }
interface CompanyUser { id: string; username: string; display_name: string | null; role: 'owner' | 'user'; active: boolean; created_at: number; last_login: number | null }

/* ───────────────────────────── gezinme durumu (CAD'e gidip dönünce sayfa korunur) ───────────────────────────── */
export type PageKey = 'ozet' | 'musteriler' | 'musteri-yeni' | 'projeler' | 'ana-liste' | 'is-yeni' | 'depolama' | 'kullanicilar' | 'sifre' | 'firmalar' | 'firma-yeni' | 'varsayilanlar'
  | 'gorusmeler' | 'satis' | 'stok-kartlari' | 'stok-durumu' | 'stok-hareketleri' | 'depolar' | 'tedarikciler' | 'satin-alma' | 'ihtiyac';
/** Stock.tsx'in sayfaları (stok · depo · satın alma): ilk açılışta yüklenir. */
const STOCK_PAGES: PageKey[] = ['stok-kartlari', 'stok-durumu', 'stok-hareketleri', 'depolar', 'tedarikciler', 'satin-alma', 'ihtiyac'];
const loadStockPages = () => import('./Stock');
const StockPage = lazy(loadStockPages), JobNeeds = lazy(() => loadStockPages().then(m => ({ default: m.JobNeeds }))), StockTiles = lazy(() => loadStockPages().then(m => ({ default: m.StockTiles })));
interface OfficeNav { page: PageKey; open: Record<string, boolean>; go: (p: PageKey) => void; toggle: (g: string) => void; toast: { text: string; tone: 'ok' | 'err' } | null }
export const useOffice = create<OfficeNav>(set => ({
  page: 'ana-liste', open: { isler: true }, toast: null,
  go: page => set(s => ({ page, open: { ...s.open, [NAV.find(g => g.items.some(i => i.key === page))?.key ?? '']: true } })),
  toggle: g => set(s => ({ open: { ...s.open, [g]: !s.open[g] } })),
}));
let toastT: ReturnType<typeof setTimeout> | null = null;
export function toast(text: string, tone: 'ok' | 'err' = 'ok'): void {
  if (toastT) clearTimeout(toastT);
  useOffice.setState({ toast: { text, tone } });
  toastT = setTimeout(() => useOffice.setState({ toast: null }), tone === 'err' ? 7000 : 2800);
}
const NAV: Array<{ key: string; label: string; icon: React.ReactNode; admin?: boolean; items: Array<{ key: PageKey; label: string }> }> = [
  { key: 'yonetim', label: 'Yönetim', icon: <ShieldCheck size={15} />, admin: true, items: [{ key: 'firmalar', label: 'Firmalar ve Lisanslar' }, { key: 'firma-yeni', label: 'Yeni Firma' }, { key: 'varsayilanlar', label: 'Dağıtım Deposu' }] },
  { key: 'genel', label: 'Genel', icon: <LayoutDashboard size={15} />, items: [{ key: 'ozet', label: 'Özet' }] },
  { key: 'musteri', label: 'Müşteriler', icon: <Users size={15} />, items: [{ key: 'musteriler', label: 'Müşteri Listesi' }, { key: 'musteri-yeni', label: 'Yeni Müşteri' }, { key: 'projeler', label: 'Projeler' },
    { key: 'gorusmeler', label: 'Görüşmeler ve Takip' }, { key: 'satis', label: 'Satış Aşamaları' }] },
  { key: 'isler', label: 'İşler', icon: <ListChecks size={15} />, items: [{ key: 'ana-liste', label: 'Ana Liste' }, { key: 'is-yeni', label: 'Yeni İş' }] },
  { key: 'stok', label: 'Stok', icon: <Boxes size={15} />, items: [{ key: 'stok-kartlari', label: 'Stok Kartları' }, { key: 'stok-durumu', label: 'Depodaki Stok' }, { key: 'stok-hareketleri', label: 'Giriş ve Çıkışlar' }, { key: 'depolar', label: 'Depolar ve Raflar' }] },
  { key: 'satinalma', label: 'Satın Alma', icon: <ShoppingCart size={15} />, items: [{ key: 'ihtiyac', label: 'Eksik Malzemeler' }, { key: 'satin-alma', label: 'Siparişler' }, { key: 'tedarikciler', label: 'Tedarikçiler' }] },
  { key: 'depo', label: 'Dosya Depolama', icon: <HardDrive size={15} />, items: [{ key: 'depolama', label: 'Kullanım ve Dosyalar' }] },
  { key: 'hesap', label: 'Hesap', icon: <KeyRound size={15} />, items: [{ key: 'kullanicilar', label: 'Kullanıcılar' }, { key: 'sifre', label: 'Şifre Değiştir' }] },
];
const pageLabel = (p: PageKey): [string, string] => { const g = NAV.find(x => x.items.some(i => i.key === p))!; return [g.label, g.items.find(i => i.key === p)!.label]; };

/* ───────────────────────────── ortak parçalar ───────────────────────────── */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []): { data: T | null; loading: boolean; error: string | null; reload: () => void } {
  const [st, setSt] = useState<{ data: T | null; loading: boolean; error: string | null }>({ data: null, loading: true, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setSt(s => ({ ...s, loading: true, error: null }));
    fn().then(data => { if (live) setSt({ data, loading: false, error: null }); }).catch(e => { if (live) setSt(s => ({ ...s, loading: false, error: errText(e) })); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...st, reload: useCallback(() => setTick(t => t + 1), []) };
}
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'primary' | 'plain' | 'ghost' | 'danger'; icon?: React.ReactNode; small?: boolean };
export const Btn: React.FC<BtnProps> = ({ tone = 'plain', icon, small, children, style, ...rest }) => {
  const base: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: small ? 26 : 32, padding: small ? '0 9px' : '0 13px', borderRadius: 7, fontFamily: FONT,
    fontSize: small ? 12 : 12.5, fontWeight: 550, letterSpacing: '0.005em', cursor: rest.disabled ? 'not-allowed' : 'pointer', opacity: rest.disabled ? 0.5 : 1, whiteSpace: 'nowrap',
    transition: 'background .12s,border-color .12s,color .12s', outline: 'none', flexShrink: 0,
  };
  const look: Record<string, React.CSSProperties> = {
    primary: { background: C.accent, color: '#fff', border: `1px solid ${C.accent}`, boxShadow: '0 1px 2px rgba(120,50,10,0.18),inset 0 1px 0 rgba(255,255,255,0.14)' },
    plain: { background: 'linear-gradient(180deg,#ffffff,#f8f5f0)', color: C.text, border: `1px solid ${C.line}`, boxShadow: '0 1px 1.5px rgba(60,50,40,0.06)' },
    ghost: { background: 'transparent', color: C.body, border: '1px solid transparent' },
    danger: { background: '#fff', color: C.bad, border: '1px solid #e9c9c5' },
  };
  return <button type="button" {...rest} className={`office-btn office-btn-${tone} ${rest.className ?? ''}`} style={{ ...base, ...look[tone], ...style }}>{icon}{children}</button>;
};
const INPUT: React.CSSProperties = {
  width: '100%', height: 32, padding: '0 10px', borderRadius: 7, border: `1px solid ${C.line}`, background: '#fff', color: C.text, fontFamily: FONT, fontSize: 12.5,
  outline: 'none', boxShadow: 'inset 0 1px 1.5px rgba(60,50,40,0.04)', transition: 'border-color .12s,box-shadow .12s',
};
export const Field: React.FC<{ label: string; required?: boolean; hint?: string; span?: number; children: React.ReactNode }> = ({ label, required, hint, span = 1, children }) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: 5, gridColumn: `span ${span}`, minWidth: 0 }}>
    <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.03em', color: C.mute }}>{label}{required && <span style={{ color: C.accent, marginLeft: 3 }}>*</span>}</span>
    {children}
    {hint && <span style={{ fontSize: 11, color: C.faint, lineHeight: 1.35 }}>{hint}</span>}
  </label>
);
type InProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { value: string; onChange: (v: string) => void };
export const In: React.FC<InProps> = ({ value, onChange, style, ...rest }) => <input {...rest} className="office-in" value={value} onChange={e => onChange(e.target.value)} style={{ ...INPUT, ...style }} />;
export const Sel: React.FC<{ value: string; onChange: (v: string) => void; options: Array<[string, string]>; style?: React.CSSProperties; disabled?: boolean }> = ({ value, onChange, options, style, disabled }) => (
  <select className="office-in" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} style={{ ...INPUT, paddingRight: 6, ...style }}>
    {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </select>
);
export const Area: React.FC<{ value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }> = ({ value, onChange, rows = 3, placeholder }) => (
  <textarea className="office-in" value={value} rows={rows} placeholder={placeholder} onChange={e => onChange(e.target.value)} style={{ ...INPUT, height: 'auto', padding: '8px 10px', resize: 'vertical', lineHeight: 1.45 }} />
);
export const Grid: React.FC<{ cols?: number; children: React.ReactNode }> = ({ cols = 2, children }) => <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))`, gap: '12px 14px' }}>{children}</div>;
export const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '18px 0 10px' }}>
    <span style={{ fontSize: 10.5, fontWeight: 650, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.faint, whiteSpace: 'nowrap' }}>{children}</span>
    <span style={{ flex: 1, height: 1, background: C.lineSoft }} />
  </div>
);
export const ErrorNote: React.FC<{ text: string | null }> = ({ text }) => (text
  ? <div role="alert" style={{ padding: '8px 11px', borderRadius: 7, background: '#fbecea', border: '1px solid #efc9c4', color: C.bad, fontSize: 12.5, lineHeight: 1.4 }}>{text}</div> : null);
export const Badge: React.FC<{ fg: string; bg: string; children: React.ReactNode; title?: string }> = ({ fg, bg, children, title }) => (
  <span title={title} style={{ display: 'inline-flex', alignItems: 'center', height: 21, padding: '0 8px', borderRadius: 99, background: bg, color: fg, fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap' }}>{children}</span>
);
export const Card: React.FC<{ children: React.ReactNode; style?: React.CSSProperties; pad?: number }> = ({ children, style, pad = 16 }) => (
  <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 11, boxShadow: shadowCard, padding: pad, ...style }}>{children}</div>
);
export const Empty: React.FC<{ icon?: React.ReactNode; title: string; text?: string; action?: React.ReactNode }> = ({ icon, title, text, action }) => (
  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '46px 20px', textAlign: 'center' }}>
    {icon && <div style={{ color: C.faint }}>{icon}</div>}
    <div style={{ fontSize: 13.5, fontWeight: 600, color: C.text }}>{title}</div>
    {text && <div style={{ fontSize: 12.5, color: C.mute, maxWidth: 420, lineHeight: 1.5 }}>{text}</div>}
    {action && <div style={{ marginTop: 6 }}>{action}</div>}
  </div>
);
export const Loading: React.FC<{ text?: string }> = ({ text = 'Yükleniyor…' }) => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 40, color: C.mute, fontSize: 12.5 }}>
    <span className="office-spin" style={{ width: 15, height: 15, borderRadius: 99, border: `2px solid ${C.line}`, borderTopColor: C.accent }} />{text}
  </div>
);
/** Yan pencere (form / ayrıntı): sağdan açılır, arka plan soluklaşır; Esc kapatır. */
export const Drawer: React.FC<{ title: string; sub?: string; width?: number; onClose: () => void; footer?: React.ReactNode; children: React.ReactNode }> = ({ title, sub, width = 560, onClose, footer, children }) => {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 40, display: 'flex', justifyContent: 'flex-end' }}>
      <div onClick={onClose} className="office-fade" style={{ position: 'absolute', inset: 0, background: 'rgba(41,37,36,0.28)' }} />
      <div className="office-slide" role="dialog" aria-label={title} style={{ position: 'relative', width, maxWidth: '100%', height: '100%', background: C.panel, borderLeft: `1px solid ${C.line}`, boxShadow: '-18px 0 44px -18px rgba(40,30,20,0.25)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '15px 20px', borderBottom: `1px solid ${C.line}` }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 14.5, fontWeight: 650, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
            {sub && <div style={{ fontSize: 12, color: C.mute, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div>}
          </div>
          <Btn tone="ghost" small onClick={onClose} aria-label="Kapat" icon={<X size={15} />} />
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '4px 20px 22px' }}>{children}</div>
        {footer && <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, padding: '12px 20px', borderTop: `1px solid ${C.line}`, background: '#faf8f4' }}>{footer}</div>}
      </div>
    </div>
  );
};
/** Onay penceresi. `typeToConfirm` verilirse o metin yazılmadan onay düğmesi açılmaz (geri alınamayan işler). */
export const Confirm: React.FC<{ title: string; text: React.ReactNode; yes: string; danger?: boolean; typeToConfirm?: string; onYes: () => Promise<void> | void; onClose: () => void }> = ({ title, text, yes, danger, typeToConfirm, onYes, onClose }) => {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [typed, setTyped] = useState('');
  const run = async () => { setBusy(true); setErr(null); try { await onYes(); onClose(); } catch (e) { setErr(errText(e)); setBusy(false); } };
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={busy ? undefined : onClose} className="office-fade" style={{ position: 'absolute', inset: 0, background: 'rgba(41,37,36,0.34)' }} />
      <div role="alertdialog" aria-label={title} className="office-pop" style={{ position: 'relative', width: 420, maxWidth: 'calc(100% - 32px)', background: C.panel, border: `1px solid ${C.line}`, borderRadius: 13, boxShadow: '0 24px 60px -16px rgba(40,30,20,0.35)', padding: 20 }}>
        <div style={{ fontSize: 14.5, fontWeight: 650, color: C.text }}>{title}</div>
        <div style={{ fontSize: 12.5, color: C.body, marginTop: 8, lineHeight: 1.55 }}>{text}</div>
        {typeToConfirm && <div style={{ marginTop: 12 }}><In value={typed} onChange={setTyped} placeholder={`Onaylamak için yazın: ${typeToConfirm}`} autoFocus /></div>}
        <div style={{ marginTop: 10 }}><ErrorNote text={err} /></div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn>
          <Btn tone={danger ? 'danger' : 'primary'} onClick={run} disabled={busy || (!!typeToConfirm && trKey(typed.trim()) !== trKey(typeToConfirm))}>{busy ? 'Bekleyin…' : yes}</Btn>
        </div>
      </div>
    </div>
  );
};
export const TH: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 10.5, fontWeight: 650, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.faint, borderBottom: `1px solid ${C.line}`, background: '#faf8f4', whiteSpace: 'nowrap', position: 'sticky', top: 0, zIndex: 1 };
export const TD: React.CSSProperties = { padding: '9px 12px', fontSize: 12.5, color: C.body, borderBottom: `1px solid ${C.lineSoft}`, verticalAlign: 'middle' };
export const PageHead: React.FC<{ title: string; sub?: string; children?: React.ReactNode }> = ({ title, sub, children }) => (
  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, marginBottom: 16, flexWrap: 'wrap' }}>
    <div style={{ flex: 1, minWidth: 220 }}>
      <h1 style={{ margin: 0, fontSize: 19, fontWeight: 650, letterSpacing: '-0.012em', color: C.text }}>{title}</h1>
      {sub && <div style={{ fontSize: 12.5, color: C.mute, marginTop: 4, lineHeight: 1.45 }}>{sub}</div>}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>{children}</div>
  </div>
);
export const SearchBox: React.FC<{ value: string; onChange: (v: string) => void; placeholder: string; width?: number }> = ({ value, onChange, placeholder, width = 240 }) => (
  <div style={{ position: 'relative', width }}>
    <Search size={14} style={{ position: 'absolute', left: 10, top: 9, color: C.faint, pointerEvents: 'none' }} />
    <In value={value} onChange={onChange} placeholder={placeholder} style={{ paddingLeft: 30 }} />
  </div>
);
/** Depolama çubuğu: kullanılan / toplam. %85 üstü uyarı, %97 üstü kırmızı. */
const Meter: React.FC<{ used: number; quota: number; height?: number }> = ({ used, quota, height = 6 }) => {
  const f = quota > 0 ? Math.min(1, used / quota) : 0, col = f > 0.97 ? C.bad : f > 0.85 ? C.warn : C.accent;
  return <div style={{ height, borderRadius: 99, background: '#ebe6de', overflow: 'hidden' }} role="progressbar" aria-valuenow={Math.round(f * 100)} aria-valuemin={0} aria-valuemax={100}>
    <div style={{ width: `${Math.max(f * 100, used > 0 ? 1.5 : 0)}%`, height: '100%', borderRadius: 99, background: col, transition: 'width .4s' }} /></div>;
};
const OFFICE_CSS = `
  .office-root, .office-root input, .office-root select, .office-root textarea, .office-root button { font-family: ${FONT}; }
  .office-in:focus { border-color: ${C.accent} !important; box-shadow: 0 0 0 3px rgba(217,84,10,0.13), inset 0 1px 1.5px rgba(60,50,40,0.04) !important; }
  .office-btn:focus-visible { box-shadow: 0 0 0 3px rgba(217,84,10,0.22) !important; }
  .office-btn-plain:not(:disabled):hover { border-color: #cfc8bd !important; background: #fff !important; }
  .office-btn-primary:not(:disabled):hover { background: #c24a08 !important; }
  .office-btn-ghost:not(:disabled):hover { background: rgba(60,50,40,0.06) !important; }
  .office-btn-danger:not(:disabled):hover { background: #fdf1ef !important; }
  .office-row { transition: background .1s; } .office-row:hover { background: #fbf8f3; }
  /* Tablo ekrandan genişse satırın düğmeleri sağda sabit durur, hep görünür. */
  .office-root tr > :last-child { position: sticky; right: 0; } .office-row > td:last-child { background: #fff; transition: background .1s; } .office-row:hover > td:last-child { background: #fbf8f3; }
  .office-nav-item:hover { background: rgba(60,50,40,0.05); }
  .office-spin { animation: office-spin .8s linear infinite; display: inline-block; }
  @keyframes office-spin { to { transform: rotate(360deg); } }
  .office-fade { animation: office-fade .16s ease-out; } @keyframes office-fade { from { opacity: 0; } }
  .office-slide { animation: office-slide .22s cubic-bezier(0.22,1,0.36,1); } @keyframes office-slide { from { transform: translateX(28px); opacity: 0; } }
  .office-pop { animation: office-pop .16s ease-out; } @keyframes office-pop { from { transform: translateY(6px) scale(0.985); opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .office-fade, .office-slide, .office-pop { animation: none; } }
`;

/* KÜÇÜK EKRAN (8" tablet): ölçek uygulanmış piksel (main.tsx › EKRAN ÖLÇEĞİ). `tight` yatay tablet: iş listesinde küçük resim
   çekilir · `narrow` dikey tablet / telefon: sol menü başlıktaki "Menü" düğmesine girer, listede proje / miktar / termin ad altına iner —
   "Çizime başla" ve satır düğmeleri yana kaydırmadan hep görünür. */
const useOfficeWidth = () => {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return { tight: w < 1200, narrow: w < 900, phone: w < 600 };
};
/* ═════════════════════════════════════════════ BAŞLIK (CAD'deki Yago şeridi) ═════════════════════════════════════════════ */
const VLine = () => <div style={{ width: 1, height: 20, background: 'rgba(60,50,40,0.18)', flexShrink: 0 }} />;
const Crumb: React.FC<{ label: string; value: string; color: string }> = ({ label, value, color }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
    <span style={{ fontSize: 12.5, color: '#9c9590', letterSpacing: '0.012em', whiteSpace: 'nowrap' }}>{label}</span>
    <span style={{ fontSize: 11.5, color: '#c9c4be', fontWeight: 300 }}>›</span>
    <span style={{ fontSize: 12.5, fontWeight: 600, letterSpacing: '-0.005em', color, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>
  </div>
);
const YagoHeader: React.FC<{ crumbs?: Array<[string, string]>; /** dar ekranda logodan sonra (Menü düğmesi) */ lead?: React.ReactNode; children?: React.ReactNode }> = ({ crumbs = [], lead, children }) => {
  const company = useSession(s => s.company), { narrow, phone } = useOfficeWidth();
  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', height: 54, padding: '0 18px', background: '#fdfcfa', borderBottom: '1px solid #e4dfd7', boxShadow: '0 1px 0 rgba(255,255,255,0.5)', gap: 12, flexShrink: 0, fontFamily: FONT }}>
      <img src="/yago_logo.png" alt="YAGO" style={{ height: 26, width: 'auto', objectFit: 'contain', flexShrink: 0 }} />
      {lead}
      {company && !narrow && <><VLine /><Crumb label="Company" value={company.name} color="#d9540a" /></>}
      {!phone && crumbs.map(([l, v]) => <React.Fragment key={l}><VLine /><Crumb label={l} value={v} color="#292524" /></React.Fragment>)}
      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>{children}</div>
    </div>
  );
};

/* ═════════════════════════════════════════════ GİRİŞ / İLK KURULUM ═════════════════════════════════════════════ */
export const Login: React.FC = () => {
  const needsSetup = useSession(s => s.needsSetup), last = useMemo(lastLogin, []);
  const [company, setCompany] = useState(needsSetup ? 'Yago' : last.company), [username, setUsername] = useState(needsSetup ? '' : last.username);
  const [password, setPassword] = useState(''), [again, setAgain] = useState(''), [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return;
    if (!company.trim() || !username.trim() || !password) { setErr('Firma adı, kullanıcı adı ve şifre gerekli.'); return; }
    if (needsSetup && password !== again) { setErr('Şifreler aynı değil.'); return; }
    setBusy(true); setErr(null);
    try { if (needsSetup) await setupAdmin(company.trim(), username.trim(), password, displayName.trim()); else await login(company.trim(), username.trim(), password); }
    catch (x) { setErr(errText(x)); setBusy(false); }
  };
  return (
    <div className="office-root" lang="tr" style={{ height: '100%', overflowY: 'auto', display: 'flex', flexDirection: 'column', background: `radial-gradient(1200px 600px at 50% -10%, #fffdf9 0%, ${C.page} 60%)`, color: C.text }}>
      <style>{OFFICE_CSS}</style>
      <div style={{ flex: '1 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <form onSubmit={submit} className="office-pop" style={{ width: 380, maxWidth: '100%', background: C.panel, border: `1px solid ${C.line}`, borderRadius: 16, padding: '30px 30px 26px', boxShadow: '0 30px 70px -30px rgba(60,45,30,0.35),0 2px 6px rgba(60,45,30,0.05)' }}>
          <img src="/yago_logo.png" alt="YAGO" style={{ height: 34, display: 'block', marginBottom: 22 }} />
          <div style={{ fontSize: 17, fontWeight: 650, letterSpacing: '-0.01em' }}>{needsSetup ? 'İlk kurulum' : 'Hesabınıza giriş yapın'}</div>
          <div style={{ fontSize: 12.5, color: C.mute, marginTop: 5, marginBottom: 20, lineHeight: 1.5 }}>
            {needsSetup ? 'Yago yönetici hesabını oluşturun. Bu hesapla firmaları ve kullanıcılarını tanımlayacaksınız.' : 'Firma adınız, kullanıcı adınız ve şifrenizle devam edin.'}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <Field label="Firma adı" required><In value={company} onChange={setCompany} autoFocus={!company} autoComplete="organization" readOnly={needsSetup} style={needsSetup ? { background: C.well, color: C.mute } : undefined} /></Field>
            <Field label="Kullanıcı adı" required><In value={username} onChange={setUsername} autoFocus={!!company && !username} autoComplete="username" autoCapitalize="none" spellCheck={false} /></Field>
            {needsSetup && <Field label="Ad soyad"><In value={displayName} onChange={setDisplayName} autoComplete="name" /></Field>}
            <Field label="Şifre" required hint={needsSetup ? 'En az 8 karakter.' : undefined}><In type="password" value={password} onChange={setPassword} autoFocus={!!company && !!username} autoComplete={needsSetup ? 'new-password' : 'current-password'} /></Field>
            {needsSetup && <Field label="Şifre (tekrar)" required><In type="password" value={again} onChange={setAgain} autoComplete="new-password" /></Field>}
            <ErrorNote text={err} />
            <Btn tone="primary" type="submit" disabled={busy} style={{ height: 36, marginTop: 4 }}>{busy ? 'Bekleyin…' : needsSetup ? 'Yönetici hesabını oluştur' : 'Giriş yap'}</Btn>
          </div>
          {!needsSetup && <div style={{ fontSize: 11.5, color: C.faint, marginTop: 18, lineHeight: 1.5 }}>Hesabınız yoksa ya da şifrenizi unuttuysanız Yago ile iletişime geçin.</div>}
        </form>
      </div>
    </div>
  );
};

/** Sağa yaslı sayı hücresi. */
export const NUM: React.CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
/** Liste tablosu; `[ad, 'r']` başlık sağa yaslanır. */
export const Table: React.FC<{ head: Array<string | [string, 'r']>; children: React.ReactNode }> = ({ head, children }) => (
  <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
    <thead><tr>{head.map((h, i) => <th key={i} style={{ ...TH, ...(Array.isArray(h) ? { textAlign: 'right' } : null) }}>{Array.isArray(h) ? h[0] : h}</th>)}</tr></thead><tbody>{children}</tbody>
  </table></div>);
/** Seçenek şeridi (tür / süzgeç). */
export function Chips<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>{options.map(([v, l]) => { const on = v === value; return (
    <button key={v} type="button" aria-pressed={on} onClick={() => onChange(v)} className={on ? undefined : 'office-nav-item'}
      style={{ height: 28, padding: '0 11px', borderRadius: 99, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: on ? 650 : 500, fontFamily: 'inherit', color: on ? C.accent : C.body, background: on ? C.accentBg : '#fff', boxShadow: `inset 0 0 0 1px ${on ? C.accentLine : C.line}` }}>{l}</button>); })}</div>;
}
export const money = (n: number | null, cur: string | null | undefined): string => (n === null ? '—' : `${fmtNum(n)}${cur ? ` ${cur}` : ''}`);
/** Liste satırının sonundaki düğmeler: isteğe bağlı ek düğme · düzenle · sil. */
export const RowActions: React.FC<{ onEdit: () => void; onDelete: () => void; children?: React.ReactNode }> = ({ onEdit, onDelete, children }) => (
  <td style={{ ...TD, textAlign: 'right', whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
    {children}
    <Btn small tone="ghost" aria-label="Düzenle" icon={<PencilLine size={13} />} onClick={onEdit} />
    <Btn small tone="ghost" aria-label="Sil" icon={<Trash2 size={13} />} onClick={onDelete} />
  </td>
);

/* ═════════════════════════════════════════════ ÖZET ═════════════════════════════════════════════ */
const Dashboard: React.FC = () => {
  const go = useOffice(s => s.go), company = useSession(s => s.company)!;
  const { data, loading, error } = useLoad(() => api<{ by_status: Record<string, number>; counts: { customers: number; projects: number; jobs: number }; recent: Array<JobEvent & { job_name: string; job_no: number }>; stock?: { cards: number; low: number; open_purchases: number; due_activities: number } }>('/dashboard'));
  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorNote text={error} />;
  const total = STATUS_ORDER.reduce((a, k) => a + (data.by_status[k] ?? 0), 0);
  const tile = (label: string, value: string, sub: string, onClick: () => void) => (
    <button type="button" onClick={onClick} className="office-row" style={{ textAlign: 'left', background: C.card, border: `1px solid ${C.line}`, borderRadius: 11, boxShadow: shadowCard, padding: '14px 16px', cursor: 'pointer' }}>
      <div style={{ fontSize: 10.5, fontWeight: 650, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.faint }}>{label}</div>
      <div style={{ fontSize: 25, fontWeight: 650, letterSpacing: '-0.02em', color: C.text, marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      <div style={{ fontSize: 12, color: C.mute, marginTop: 2 }}>{sub}</div>
    </button>
  );
  return <>
    <PageHead title="Özet" sub="Firmanızın işleri ve depolama alanı tek bakışta." />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 12 }}>
      {tile('İşler', fmtNum(data.counts.jobs), 'ana listedeki satır', () => go('ana-liste'))}
      {tile('Müşteriler', fmtNum(data.counts.customers), 'kayıtlı müşteri', () => go('musteriler'))}
      {tile('Projeler', fmtNum(data.counts.projects), 'müşteri projesi', () => go('projeler'))}
      {tile('Depolama', fmtBytes(company.used_bytes), `${fmtBytes(company.quota_bytes)} alanın içinden`, () => go('depolama'))}
    </div>
    <div style={{ marginTop: 12 }}><Suspense fallback={null}><StockTiles stock={data.stock} /></Suspense></div>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.25fr) minmax(0,1fr)', gap: 12, marginTop: 12 }}>
      <Card>
        <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 12 }}>Süreçlere göre işler</div>
        {total === 0 ? <div style={{ fontSize: 12.5, color: C.mute }}>Henüz iş yok.</div> : STATUS_ORDER.map(k => { const n = data.by_status[k] ?? 0, s = STATUS[k]; return (
          <div key={k} style={{ display: 'grid', gridTemplateColumns: '150px 1fr 34px', alignItems: 'center', gap: 10, height: 26 }}>
            <span style={{ fontSize: 12.5, color: n ? C.body : C.faint }}>{s.label}</span>
            <div style={{ height: 8, borderRadius: 99, background: '#f1ede6' }}><div style={{ width: `${(n / total) * 100}%`, height: '100%', borderRadius: 99, background: s.fg, opacity: 0.72 }} /></div>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: n ? C.text : C.faint, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{n}</span>
          </div>); })}
      </Card>
      <Card>
        <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 10 }}>Son hareketler</div>
        {!data.recent.length ? <div style={{ fontSize: 12.5, color: C.mute }}>Henüz hareket yok.</div> : data.recent.map(e => (
          <div key={e.id} style={{ display: 'flex', gap: 10, padding: '7px 0', borderTop: `1px solid ${C.lineSoft}` }}>
            <span style={{ width: 7, height: 7, borderRadius: 99, background: STATUS[e.to_status]?.fg ?? C.faint, marginTop: 5, flexShrink: 0 }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 12.5, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>#{e.job_no} {e.job_name}</div>
              <div style={{ fontSize: 11.5, color: C.mute }}>{STATUS[e.to_status]?.label ?? e.to_status} · {e.user_name ?? '—'} · {fmtDateTime(e.at)}</div>
            </div>
          </div>))}
      </Card>
    </div>
  </>;
};

/* ═════════════════════════════════════════════ MÜŞTERİLER ═════════════════════════════════════════════ */
type CustomerDraft = Record<'type' | 'code' | 'name' | 'contact_name' | 'phone' | 'phone2' | 'email' | 'website' | 'tax_office' | 'tax_no' | 'address' | 'district' | 'city' | 'country'
  | 'postal_code' | 'delivery_address' | 'group_code' | 'payment_terms' | 'currency' | 'discount' | 'notes', string>;
const customerDraft = (c?: Customer | null): CustomerDraft => ({
  type: c?.type ?? 'kurumsal', code: c?.code ?? '', name: c?.name ?? '', contact_name: c?.contact_name ?? '', phone: c?.phone ?? '', phone2: c?.phone2 ?? '', email: c?.email ?? '',
  website: c?.website ?? '', tax_office: c?.tax_office ?? '', tax_no: c?.tax_no ?? '', address: c?.address ?? '', district: c?.district ?? '', city: c?.city ?? '', country: c?.country ?? 'Türkiye',
  postal_code: c?.postal_code ?? '', delivery_address: c?.delivery_address ?? '', group_code: c?.group_code ?? '', payment_terms: c?.payment_terms ?? '', currency: c?.currency ?? 'TRY',
  discount: c?.discount === null || c?.discount === undefined ? '' : String(c.discount), notes: c?.notes ?? '',
});
/** Müşteri kartı: yeni kayıt ya da düzenleme. Zorunlu alanlar: ad / unvan, telefon, adres, il. */
const CustomerForm: React.FC<{ customer: Customer | null; onClose: () => void; onSaved: (id: string) => void }> = ({ customer, onClose, onSaved }) => {
  const [d, setD] = useState<CustomerDraft>(() => customerDraft(customer)), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const up = (k: keyof CustomerDraft) => (v: string) => setD(x => ({ ...x, [k]: v }));
  const corp = d.type === 'kurumsal';
  const save = async () => {
    const miss = ([['name', corp ? 'Firma unvanı' : 'Ad soyad'], ['phone', 'Telefon'], ['address', 'Adres'], ['city', 'İl']] as const).filter(([k]) => !d[k].trim()).map(([, l]) => l);
    if (miss.length) { setErr(`Zorunlu alanlar boş: ${miss.join(', ')}.`); return; }
    setBusy(true); setErr(null);
    try {
      if (customer) { await api(`/customers/${customer.id}`, { method: 'PATCH', body: d }); onSaved(customer.id); }
      else { const r = await api<{ id: string }>('/customers', { method: 'POST', body: d }); onSaved(r.id); }
      toast(customer ? 'Müşteri güncellendi' : 'Müşteri kaydı açıldı');
      onClose();
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Drawer title={customer ? customer.name : 'Yeni müşteri'} sub={customer ? `Müşteri kartı · ${customer.code}` : 'Müşteri kartı'} width={640} onClose={onClose}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn><Btn tone="primary" onClick={save} disabled={busy} icon={<Check size={14} />}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</Btn></>}>
      <SectionTitle>Kimlik</SectionTitle>
      <Grid cols={3}>
        <Field label="Müşteri tipi" required><Sel value={d.type} onChange={up('type')} options={[['kurumsal', 'Kurumsal (firma)'], ['bireysel', 'Bireysel (şahıs)']]} /></Field>
        <Field label="Müşteri kodu" hint={customer ? undefined : 'Boş bırakılırsa otomatik verilir.'}><In value={d.code} onChange={up('code')} placeholder="M-0001" disabled={!!customer} style={customer ? { background: C.well, color: C.mute } : undefined} /></Field>
        <Field label="Grup / sektör"><In value={d.group_code} onChange={up('group_code')} placeholder="Mimar, müteahhit, bayi…" /></Field>
        <Field label={corp ? 'Firma unvanı' : 'Ad soyad'} required span={2}><In value={d.name} onChange={up('name')} autoFocus={!customer} /></Field>
        <Field label={corp ? 'Yetkili kişi' : 'İlgili kişi'}><In value={d.contact_name} onChange={up('contact_name')} /></Field>
      </Grid>
      <SectionTitle>İletişim</SectionTitle>
      <Grid cols={2}>
        <Field label="Telefon" required><In value={d.phone} onChange={up('phone')} type="tel" placeholder="05xx xxx xx xx" /></Field>
        <Field label="İkinci telefon"><In value={d.phone2} onChange={up('phone2')} type="tel" /></Field>
        <Field label="E-posta"><In value={d.email} onChange={up('email')} type="email" /></Field>
        <Field label="Web sitesi"><In value={d.website} onChange={up('website')} /></Field>
      </Grid>
      <SectionTitle>Adres</SectionTitle>
      <Grid cols={4}>
        <Field label="Adres" required span={4}><Area value={d.address} onChange={up('address')} rows={2} /></Field>
        <Field label="İlçe"><In value={d.district} onChange={up('district')} /></Field>
        <Field label="İl" required><In value={d.city} onChange={up('city')} /></Field>
        <Field label="Ülke"><In value={d.country} onChange={up('country')} /></Field>
        <Field label="Posta kodu"><In value={d.postal_code} onChange={up('postal_code')} /></Field>
        <Field label="Teslimat / montaj adresi" span={4} hint="Fatura adresinden farklıysa doldurun."><Area value={d.delivery_address} onChange={up('delivery_address')} rows={2} /></Field>
      </Grid>
      <SectionTitle>Fatura ve ticari bilgiler</SectionTitle>
      <Grid cols={4}>
        <Field label="Vergi dairesi" span={2}><In value={d.tax_office} onChange={up('tax_office')} /></Field>
        <Field label={corp ? 'Vergi no' : 'Vergi no / TCKN'} span={2}><In value={d.tax_no} onChange={up('tax_no')} inputMode="numeric" /></Field>
        <Field label="Ödeme vadesi" span={2}><In value={d.payment_terms} onChange={up('payment_terms')} placeholder="Peşin, 30 gün, %50 ön ödeme…" /></Field>
        <Field label="Para birimi"><Sel value={d.currency} onChange={up('currency')} options={[['TRY', 'TRY ₺'], ['USD', 'USD $'], ['EUR', 'EUR €'], ['GBP', 'GBP £']]} /></Field>
        <Field label="İskonto %"><In value={d.discount} onChange={up('discount')} inputMode="decimal" /></Field>
      </Grid>
      <SectionTitle>Notlar</SectionTitle>
      <Area value={d.notes} onChange={up('notes')} rows={3} placeholder="Müşteriyle ilgili hatırlatmalar…" />
      <div style={{ marginTop: 14 }}><ErrorNote text={err} /></div>
    </Drawer>
  );
};
const ProjectForm: React.FC<{ project: Project | null; customers: Customer[]; customerId?: string; onClose: () => void; onSaved: (id: string) => void }> = ({ project, customers, customerId, onClose, onSaved }) => {
  const [d, setD] = useState({ customer_id: project?.customer_id ?? customerId ?? customers[0]?.id ?? '', name: project?.name ?? '', code: project?.code ?? '', address: project?.address ?? '', city: project?.city ?? '',
    contact_name: project?.contact_name ?? '', phone: project?.phone ?? '', notes: project?.notes ?? '' });
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const up = (k: keyof typeof d) => (v: string) => setD(x => ({ ...x, [k]: v }));
  const save = async () => {
    if (!d.customer_id) { setErr('Önce müşteri seçin.'); return; }
    if (!d.name.trim()) { setErr('Proje adı zorunlu.'); return; }
    setBusy(true); setErr(null);
    try {
      if (project) { await api(`/projects/${project.id}`, { method: 'PATCH', body: d }); onSaved(project.id); }
      else { const r = await api<{ id: string }>('/projects', { method: 'POST', body: d }); onSaved(r.id); }
      toast(project ? 'Proje güncellendi' : 'Proje açıldı'); onClose();
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Drawer title={project ? project.name : 'Yeni proje'} sub="Müşteriye ait proje" width={520} onClose={onClose}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn><Btn tone="primary" onClick={save} disabled={busy} icon={<Check size={14} />}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</Btn></>}>
      <div style={{ height: 14 }} />
      <Grid cols={2}>
        <Field label="Müşteri" required span={2}><Sel value={d.customer_id} onChange={up('customer_id')} disabled={!!project} options={customers.map(c => [c.id, `${c.name} (${c.code})`] as [string, string])} /></Field>
        <Field label="Proje adı" required span={2}><In value={d.name} onChange={up('name')} autoFocus placeholder="Kadıköy Rezidans, Yazlık mutfak…" /></Field>
        <Field label="Proje kodu" hint={project ? undefined : 'Boş bırakılırsa otomatik verilir.'}><In value={d.code} onChange={up('code')} placeholder="P-0001" /></Field>
        <Field label="İl"><In value={d.city} onChange={up('city')} /></Field>
        <Field label="Şantiye / uygulama adresi" span={2}><Area value={d.address} onChange={up('address')} rows={2} /></Field>
        <Field label="Şantiye yetkilisi"><In value={d.contact_name} onChange={up('contact_name')} /></Field>
        <Field label="Telefon"><In value={d.phone} onChange={up('phone')} type="tel" /></Field>
        <Field label="Notlar" span={2}><Area value={d.notes} onChange={up('notes')} rows={3} /></Field>
      </Grid>
      <div style={{ marginTop: 14 }}><ErrorNote text={err} /></div>
    </Drawer>
  );
};
const Customers: React.FC<{ autoNew?: boolean }> = ({ autoNew }) => {
  const go = useOffice(s => s.go);
  const { data, loading, error, reload } = useLoad(() => api<{ customers: Customer[] }>('/customers'));
  const [q, setQ] = useState(''), [edit, setEdit] = useState<Customer | 'new' | null>(autoNew ? 'new' : null), [del, setDel] = useState<Customer | null>(null), [proj, setProj] = useState<Customer | null>(null);
  const list = useMemo(() => (data?.customers ?? []).filter(c => matches(q, c.name, c.code, c.contact_name, c.phone, c.city, c.tax_no, c.group_code)), [data, q]);
  const closeForm = () => { setEdit(null); if (autoNew) go('musteriler'); };
  return <>
    <PageHead title="Müşteriler" sub="Müşteri kartları. Projeler ve ana listedeki işler bu kayıtlara bağlanır.">
      <SearchBox value={q} onChange={setQ} placeholder="Ad, kod, telefon, il…" />
      <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni müşteri</Btn>
    </PageHead>
    <ErrorNote text={error} />
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {loading && !data ? <Loading /> : !list.length ? <Empty icon={<Users size={26} />} title={q ? 'Aramayla eşleşen müşteri yok' : 'Henüz müşteri kaydı yok'}
        text={q ? undefined : 'İlk müşterinizi kaydedin; ardından ona proje ve iş açabilirsiniz.'} action={!q && <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni müşteri</Btn>} /> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={TH}>Kod</th><th style={TH}>Ad / unvan</th><th style={TH}>Yetkili</th><th style={TH}>Telefon</th><th style={TH}>İl</th><th style={{ ...TH, textAlign: 'right' }}>Proje</th><th style={{ ...TH, textAlign: 'right' }}>İş</th><th style={TH} /></tr></thead>
            <tbody>{list.map(c => (
              <tr key={c.id} className="office-row" style={{ cursor: 'pointer' }} onClick={() => setEdit(c)}>
                <td style={{ ...TD, fontVariantNumeric: 'tabular-nums', color: C.mute, whiteSpace: 'nowrap' }}>{c.code}</td>
                <td style={TD}><div style={{ fontWeight: 600, color: C.text }}>{c.name}</div><div style={{ fontSize: 11.5, color: C.faint }}>{c.type === 'kurumsal' ? 'Kurumsal' : 'Bireysel'}{c.group_code ? ` · ${c.group_code}` : ''}</div></td>
                <td style={TD}>{c.contact_name ?? '—'}</td>
                <td style={{ ...TD, whiteSpace: 'nowrap' }}>{c.phone ?? '—'}</td>
                <td style={TD}>{[c.district, c.city].filter(Boolean).join(' / ') || '—'}</td>
                <td style={{ ...TD, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{c.project_count}</td>
                <td style={{ ...TD, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{c.job_count}</td>
                <RowActions onEdit={() => setEdit(c)} onDelete={() => setDel(c)}><Btn small tone="ghost" icon={<FolderOpen size={13} />} onClick={() => setProj(c)}>Proje aç</Btn></RowActions>
              </tr>))}</tbody>
          </table>
        </div>)}
    </Card>
    {edit && <CustomerForm customer={edit === 'new' ? null : edit} onClose={closeForm} onSaved={reload} />}
    {proj && <ProjectForm project={null} customers={data?.customers ?? []} customerId={proj.id} onClose={() => setProj(null)} onSaved={reload} />}
    {del && <Confirm title="Müşteri silinsin mi?" danger yes="Sil" text={<><b>{del.name}</b> kaydı silinecek. Projesi ya da işi olan müşteri silinemez.</>}
      onYes={async () => { await api(`/customers/${del.id}`, { method: 'DELETE' }); toast('Müşteri silindi'); reload(); }} onClose={() => setDel(null)} />}
  </>;
};

/* ═════════════════════════════════════════════ PROJELER ═════════════════════════════════════════════ */
const Projects: React.FC = () => {
  const customers = useLoad(() => api<{ customers: Customer[] }>('/customers'));
  const { data, loading, error, reload } = useLoad(() => api<{ projects: Project[] }>('/projects'));
  const [q, setQ] = useState(''), [cust, setCust] = useState(''), [edit, setEdit] = useState<Project | 'new' | null>(null), [del, setDel] = useState<Project | null>(null);
  const list = useMemo(() => (data?.projects ?? []).filter(p => (!cust || p.customer_id === cust) && matches(q, p.name, p.code, p.customer_name, p.city)), [data, q, cust]);
  const cs = customers.data?.customers ?? [];
  return <>
    <PageHead title="Projeler" sub="Müşterilere ait projeler. Bir projeye birden çok iş (ana liste satırı) bağlanabilir.">
      <Sel value={cust} onChange={setCust} style={{ width: 200 }} options={[['', 'Tüm müşteriler'], ...cs.map(c => [c.id, c.name] as [string, string])]} />
      <SearchBox value={q} onChange={setQ} placeholder="Proje, müşteri, il…" width={200} />
      <Btn tone="primary" icon={<Plus size={14} />} disabled={!cs.length} onClick={() => setEdit('new')}>Yeni proje</Btn>
    </PageHead>
    <ErrorNote text={error} />
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {loading && !data ? <Loading /> : !list.length ? <Empty icon={<FolderOpen size={26} />} title={q || cust ? 'Eşleşen proje yok' : 'Henüz proje yok'}
        text={!cs.length ? 'Proje açmak için önce bir müşteri kaydı gerekir.' : q || cust ? undefined : 'Müşterinizin proje adını burada açın.'} /> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={TH}>Kod</th><th style={TH}>Proje adı</th><th style={TH}>Müşteri</th><th style={TH}>İl</th><th style={{ ...TH, textAlign: 'right' }}>İş</th><th style={TH}>Açılış</th><th style={TH} /></tr></thead>
            <tbody>{list.map(p => (
              <tr key={p.id} className="office-row" style={{ cursor: 'pointer' }} onClick={() => setEdit(p)}>
                <td style={{ ...TD, color: C.mute, whiteSpace: 'nowrap' }}>{p.code ?? '—'}</td>
                <td style={{ ...TD, fontWeight: 600, color: C.text }}>{p.name}</td>
                <td style={TD}>{p.customer_name ?? '—'}</td><td style={TD}>{p.city ?? '—'}</td>
                <td style={{ ...TD, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{p.job_count}</td>
                <td style={{ ...TD, whiteSpace: 'nowrap' }}>{fmtDate(p.created_at)}</td>
                <RowActions onEdit={() => setEdit(p)} onDelete={() => setDel(p)} />
              </tr>))}</tbody>
          </table>
        </div>)}
    </Card>
    {edit && <ProjectForm project={edit === 'new' ? null : edit} customers={cs} customerId={cust || undefined} onClose={() => setEdit(null)} onSaved={reload} />}
    {del && <Confirm title="Proje silinsin mi?" danger yes="Sil" text={<><b>{del.name}</b> silinecek. İşi olan proje silinemez.</>}
      onYes={async () => { await api(`/projects/${del.id}`, { method: 'DELETE' }); toast('Proje silindi'); reload(); }} onClose={() => setDel(null)} />}
  </>;
};

/* ═════════════════════════════════════════════ ANA LİSTE (işler) ═════════════════════════════════════════════ */
const StatusPill: React.FC<{ status: string; onChange?: (s: string) => void }> = ({ status, onChange }) => {
  const s = STATUS[status] ?? { label: status, fg: C.mute, bg: C.well };
  if (!onChange) return <Badge fg={s.fg} bg={s.bg}>{s.label}</Badge>;
  return (
    <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }} onClick={e => e.stopPropagation()}>
      <select value={status} onChange={e => onChange(e.target.value)} aria-label="Süreç" title="Süreci değiştir"
        style={{ appearance: 'none', WebkitAppearance: 'none', height: 23, padding: '0 22px 0 9px', borderRadius: 99, border: 'none', background: s.bg, color: s.fg, fontFamily: FONT, fontSize: 11.5, fontWeight: 600, cursor: 'pointer', outline: 'none', maxWidth: 178 }}>
        {STATUS_ORDER.map(k => <option key={k} value={k}>{STATUS[k].label}</option>)}
      </select>
      <ChevronDown size={11} style={{ position: 'absolute', right: 8, color: s.fg, pointerEvents: 'none' }} />
    </span>
  );
};
const Thumb: React.FC<{ job: Job; size?: number }> = ({ job, size = 46 }) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let live = true; setUrl(null); if (job.thumb_path) void fileUrl(job.thumb_path, job.drawing_at ?? '').then(u => { if (live) setUrl(u); }); return () => { live = false; }; }, [job.thumb_path, job.drawing_at]);
  return (
    <div style={{ width: size * 1.45, height: size, borderRadius: 7, border: `1px solid ${C.lineSoft}`, background: url ? '#fdfcfa' : C.well, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      {url ? <img src={url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <FileText size={15} style={{ color: '#cdc6bb' }} />}
    </div>
  );
};
const JobForm: React.FC<{ job: Job | null; onClose: () => void; onSaved: () => void }> = ({ job, onClose, onSaved }) => {
  const customers = useLoad(() => api<{ customers: Customer[] }>('/customers'));
  const projects = useLoad(() => api<{ projects: Project[] }>('/projects'));
  const [d, setD] = useState({ customer_id: job?.customer_id ?? '', project_id: job?.project_id ?? '', name: job?.name ?? '', quantity: String(job?.quantity ?? 1), unit: job?.unit ?? 'adet', status: job?.status ?? 'gorusme',
    amount: job?.amount === null || job?.amount === undefined ? '' : String(job.amount), currency: job?.currency ?? 'TRY', due_date: job?.due_date ?? '', notes: job?.notes ?? '' });
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [newProject, setNewProject] = useState('');
  const up = (k: keyof typeof d) => (v: string) => setD(x => ({ ...x, [k]: v }));
  const cs = customers.data?.customers ?? [], ps = (projects.data?.projects ?? []).filter(p => p.customer_id === d.customer_id);
  const save = async () => {
    if (!d.customer_id) { setErr('Müşteri seçin.'); return; }
    if (!d.name.trim()) { setErr('İşin adı zorunlu.'); return; }
    setBusy(true); setErr(null);
    try {
      let projectId: string | null = d.project_id || null;
      // Listede olmayan proje adı yazıldıysa önce proje açılır.
      if (d.project_id === '__new') { if (!newProject.trim()) throw new Error('Yeni projenin adını yazın.'); projectId = (await api<{ id: string }>('/projects', { method: 'POST', body: { customer_id: d.customer_id, name: newProject.trim() } })).id; }
      const body = { ...d, project_id: projectId, due_date: d.due_date || null };
      if (job) await api(`/jobs/${job.id}`, { method: 'PATCH', body }); else await api('/jobs', { method: 'POST', body });
      toast(job ? 'İş güncellendi' : 'İş ana listeye eklendi'); onSaved(); onClose();
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Drawer title={job ? `#${job.no} · ${job.name}` : 'Yeni iş'} sub="Ana liste satırı" width={560} onClose={onClose}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn><Btn tone="primary" onClick={save} disabled={busy} icon={<Check size={14} />}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</Btn></>}>
      <div style={{ height: 14 }} />
      {customers.data && !cs.length ? <Empty icon={<Users size={24} />} title="Önce müşteri kaydı açın" text="İş, bir müşteriye bağlanır. Müşteriler › Yeni Müşteri sayfasından ilk müşterinizi kaydedin." /> : <>
        <Grid cols={2}>
          <Field label="Müşteri" required span={2}><Sel value={d.customer_id} onChange={v => setD(x => ({ ...x, customer_id: v, project_id: '' }))} options={[['', 'Müşteri seçin…'], ...cs.map(c => [c.id, `${c.name} (${c.code})`] as [string, string])]} /></Field>
          <Field label="Proje" span={2} hint="Müşterinin projesi. İsterseniz burada yeni proje adı da açabilirsiniz.">
            <Sel value={d.project_id} onChange={up('project_id')} disabled={!d.customer_id} options={[['', 'Proje yok'], ...ps.map(p => [p.id, p.name] as [string, string]), ['__new', '+ Yeni proje aç…']]} />
          </Field>
          {d.project_id === '__new' && <Field label="Yeni proje adı" required span={2}><In value={newProject} onChange={setNewProject} autoFocus /></Field>}
          <Field label="İşin adı" required span={2}><In value={d.name} onChange={up('name')} autoFocus={!job} placeholder="Mutfak dolapları, gardırop, banyo…" /></Field>
          <Field label="Miktar" required><In value={d.quantity} onChange={up('quantity')} inputMode="decimal" /></Field>
          <Field label="Birim"><Sel value={d.unit} onChange={up('unit')} options={[...new Set([...UNITS, d.unit])].map(u => [u, u] as [string, string])} /></Field>
          <Field label="Süreç" span={2}><Sel value={d.status} onChange={up('status')} options={STATUS_ORDER.map(k => [k, STATUS[k].label] as [string, string])} /></Field>
          <Field label="Termin tarihi"><In type="date" value={d.due_date} onChange={up('due_date')} /></Field>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 92px', gap: 8 }}>
            <Field label="Tutar"><In value={d.amount} onChange={up('amount')} inputMode="decimal" /></Field>
            <Field label="Para birimi"><Sel value={d.currency} onChange={up('currency')} options={[['TRY', 'TRY'], ['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP']]} /></Field>
          </div>
          <Field label="Notlar" span={2}><Area value={d.notes} onChange={up('notes')} rows={3} /></Field>
        </Grid>
        <div style={{ marginTop: 14 }}><ErrorNote text={err} /></div>
      </>}
    </Drawer>
  );
};
/** Satır ayrıntısı: süreç geçmişi + çizim. */
const JobDetail: React.FC<{ jobId: string; onClose: () => void; onOpen: (j: Job) => void; onEdit: (j: Job) => void }> = ({ jobId, onClose, onOpen, onEdit }) => {
  const { data, loading, error } = useLoad(() => api<{ job: Job; events: JobEvent[] }>(`/jobs/${jobId}`), [jobId]);
  const j = data?.job, [needs, setNeeds] = useState(false);
  const row = (l: string, v: React.ReactNode) => <div style={{ display: 'grid', gridTemplateColumns: '124px 1fr', gap: 10, padding: '6px 0', fontSize: 12.5 }}><span style={{ color: C.mute }}>{l}</span><span style={{ color: C.text, minWidth: 0 }}>{v}</span></div>;
  return (
    <Drawer title={j ? `#${j.no} · ${j.name}` : 'İş'} sub={j ? [j.customer_name, j.project_name].filter(Boolean).join(' · ') : undefined} width={520} onClose={onClose}
      footer={j && <><Btn tone="plain" icon={<ClipboardList size={13} />} onClick={() => setNeeds(true)} title="Bu işin malzeme ve donanım ihtiyacı, maliyeti, üretime verme">Malzeme ihtiyacı</Btn><Btn tone="plain" icon={<PencilLine size={13} />} onClick={() => onEdit(j)}>Düzenle</Btn><Btn tone="primary" icon={<Ruler size={14} />} onClick={() => onOpen(j)}>{j.drawing_path ? 'Çizimi aç' : 'Çizime başla'}</Btn></>}>
      {loading && !data ? <Loading /> : error || !j ? <div style={{ marginTop: 14 }}><ErrorNote text={error} /></div> : <>
        <div style={{ marginTop: 16 }}><Thumb job={j} size={150} /></div>
        <SectionTitle>İş bilgileri</SectionTitle>
        {row('Süreç', <StatusPill status={j.status} />)}
        {row('Müşteri', j.customer_name ?? '—')}{row('Proje', j.project_name ?? '—')}
        {row('Miktar', `${fmtNum(j.quantity)} ${j.unit}`)}
        {row('Termin', fmtDate(j.due_date))}
        {row('Tutar', j.amount === null ? '—' : `${fmtNum(j.amount)} ${j.currency ?? ''}`)}
        {row('Çizim', j.drawing_path ? `Kayıtlı · ${fmtDateTime(j.drawing_at)}` : 'Henüz çizim yok')}
        {j.notes && row('Notlar', <span style={{ whiteSpace: 'pre-wrap' }}>{j.notes}</span>)}
        <SectionTitle>Süreç geçmişi</SectionTitle>
        {data!.events.map(e => (
          <div key={e.id} style={{ display: 'flex', gap: 10, padding: '7px 0' }}>
            <History size={13} style={{ color: STATUS[e.to_status]?.fg ?? C.faint, marginTop: 3, flexShrink: 0 }} />
            <div style={{ fontSize: 12.5, minWidth: 0 }}>
              <div style={{ color: C.text }}>{e.from_status ? <>{STATUS[e.from_status]?.label ?? e.from_status} → <b>{STATUS[e.to_status]?.label ?? e.to_status}</b></> : <b>{STATUS[e.to_status]?.label ?? e.to_status}</b>}</div>
              <div style={{ color: C.mute, fontSize: 11.5 }}>{e.user_name ?? '—'} · {fmtDateTime(e.at)}{e.note ? ` · ${e.note}` : ''}</div>
            </div>
          </div>))}
      </>}
      {needs && <Suspense fallback={null}><JobNeeds jobId={jobId} onClose={() => setNeeds(false)} /></Suspense>}
    </Drawer>
  );
};
const MainList: React.FC<{ autoNew?: boolean; onOpenJob: (j: Job) => void }> = ({ autoNew, onOpenJob }) => {
  const go = useOffice(s => s.go);
  const { tight, narrow } = useOfficeWidth();
  const { data, loading, error, reload } = useLoad(() => api<{ jobs: Job[] }>('/jobs'));
  // Başka bilgisayardan silinmiş işlerin bu tarayıcıdaki hazır sahneleri de kalkar.
  useEffect(() => { if (data) void openCache.keepOnly(data.jobs.map(j => j.id)); }, [data]);
  const [q, setQ] = useState(''), [filter, setFilter] = useState<string>('aktif'), [edit, setEdit] = useState<Job | 'new' | null>(autoNew ? 'new' : null), [detail, setDetail] = useState<string | null>(null), [del, setDel] = useState<Job | null>(null);
  const [local, setLocal] = useState<Record<string, string>>({});   // sunucu yanıtı gelene dek süreç değişikliği hemen görünür
  const jobs = useMemo(() => (data?.jobs ?? []).map(j => (local[j.id] ? { ...j, status: local[j.id] } : j)), [data, local]);
  const counts = useMemo(() => { const m: Record<string, number> = {}; for (const j of jobs) m[j.status] = (m[j.status] ?? 0) + 1; return m; }, [jobs]);
  const list = useMemo(() => jobs.filter(j => (filter === 'hepsi' || (filter === 'aktif' ? j.status !== 'teslim' && j.status !== 'iptal' : j.status === filter))
    && matches(q, j.name, j.customer_name, j.project_name, j.no, j.customer_code)), [jobs, q, filter]);
  const setStatus = async (j: Job, status: string) => {
    setLocal(m => ({ ...m, [j.id]: status }));
    try { await api(`/jobs/${j.id}`, { method: 'PATCH', body: { status } }); toast(`#${j.no} → ${STATUS[status].label}`); reload(); }
    catch (e) { toast(errText(e), 'err'); }
    finally { setLocal(m => { const n = { ...m }; delete n[j.id]; return n; }); }
  };
  const chip = (key: string, label: string, n: number) => {
    const on = filter === key;
    return <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={on} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 27, padding: '0 10px', borderRadius: 99, cursor: 'pointer', whiteSpace: 'nowrap',
      border: `1px solid ${on ? C.accentLine : C.line}`, background: on ? C.accentBg : '#fff', color: on ? C.accent : C.body, fontSize: 12, fontWeight: on ? 650 : 500, fontFamily: FONT }}>
      {label}<span style={{ fontSize: 11, color: on ? C.accent : C.faint, fontVariantNumeric: 'tabular-nums' }}>{n}</span></button>;
  };
  const closeForm = () => { setEdit(null); if (autoNew) go('ana-liste'); };
  const active = jobs.filter(j => j.status !== 'teslim' && j.status !== 'iptal').length;
  return <>
    <PageHead title="Ana Liste" sub="Her satır bir iş. Çizim satıra kaydolur; çizim ekranına satırdan girilir.">
      <SearchBox value={q} onChange={setQ} placeholder="İş, müşteri, proje, no…" />
      <Btn tone="plain" aria-label="Yenile" icon={<RefreshCw size={13} />} onClick={reload} />
      <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni iş</Btn>
    </PageHead>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
      {chip('aktif', 'Süren işler', active)}{chip('hepsi', 'Tümü', jobs.length)}
      <span style={{ width: 1, background: C.line, margin: '3px 4px' }} />
      {STATUS_ORDER.filter(k => counts[k] || filter === k).map(k => chip(k, STATUS[k].short, counts[k] ?? 0))}
    </div>
    <ErrorNote text={error} />
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {loading && !data ? <Loading /> : !list.length ? <Empty icon={<ListChecks size={26} />} title={jobs.length ? 'Bu süzgeçte iş yok' : 'Ana liste boş'}
        text={jobs.length ? undefined : 'İlk işinizi ekleyin: müşteri, proje ve işin adını girin; ardından satırdan çizim ekranına geçin.'}
        action={!jobs.length && <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni iş</Btn>} /> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: tight ? undefined : 940 }}>
            <thead><tr><th style={{ ...TH, width: 44 }}>No</th>{!tight && <th style={{ ...TH, width: 78 }} />}<th style={TH}>İşin adı</th><th style={TH}>Müşteri</th>{!narrow && <><th style={TH}>Proje</th><th style={{ ...TH, textAlign: 'right' }}>Miktar</th></>}<th style={TH}>Süreç</th>{!narrow && <th style={TH}>Termin</th>}<th style={TH}>Çizim</th><th style={TH} /></tr></thead>
            <tbody>{list.map(j => { const late = !!j.due_date && j.status !== 'teslim' && j.status !== 'iptal' && new Date(`${j.due_date}T23:59:59`).getTime() < Date.now(); return (
              <tr key={j.id} className="office-row" style={{ cursor: 'pointer' }} onClick={() => setDetail(j.id)}>
                <td style={{ ...TD, color: C.mute, fontVariantNumeric: 'tabular-nums' }}>{j.no}</td>
                {!tight && <td style={{ ...TD, paddingRight: 0 }}><Thumb job={j} size={40} /></td>}
                <td style={{ ...TD, fontWeight: 600, color: C.text }}>{j.name}{narrow && <div style={{ fontSize: 11.5, fontWeight: 400, color: late ? C.bad : C.mute, marginTop: 1 }}>{fmtNum(j.quantity)} {j.unit}{j.due_date ? ` · ${fmtDate(j.due_date)}` : ''}</div>}</td>
                <td style={TD}>{j.customer_name ?? '—'}{narrow && j.project_name && <div style={{ fontSize: 11.5, color: C.mute, marginTop: 1 }}>{j.project_name}</div>}</td>
                {!narrow && <><td style={TD}>{j.project_name ?? <span style={{ color: C.faint }}>—</span>}</td>
                <td style={{ ...TD, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(j.quantity)} <span style={{ color: C.faint }}>{j.unit}</span></td></>}
                <td style={TD}><StatusPill status={j.status} onChange={s => void setStatus(j, s)} /></td>
                {!narrow && <td style={{ ...TD, whiteSpace: 'nowrap', color: late ? C.bad : C.body, fontWeight: late ? 600 : 400 }} title={late ? 'Termin geçti' : undefined}>{fmtDate(j.due_date)}</td>}
                <td style={{ ...TD, whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
                  <Btn small tone={j.drawing_path ? 'plain' : 'ghost'} icon={<Ruler size={13} />} onClick={() => onOpenJob(j)} title={j.drawing_path ? `Son kayıt: ${fmtDateTime(j.drawing_at)}` : 'Bu iş için çizime başla'}>{j.drawing_path ? 'Çizimi aç' : 'Çizime başla'}</Btn>
                </td>
                <RowActions onEdit={() => setEdit(j)} onDelete={() => setDel(j)} />
              </tr>); })}</tbody>
          </table>
        </div>)}
    </Card>
    {edit && <JobForm job={edit === 'new' ? null : edit} onClose={closeForm} onSaved={reload} />}
    {detail && !edit && <JobDetail jobId={detail} onClose={() => setDetail(null)} onOpen={onOpenJob} onEdit={j => { setDetail(null); setEdit(j); }} />}
    {del && <Confirm title="İş silinsin mi?" danger yes="İşi ve çizimini sil" text={<><b>#{del.no} · {del.name}</b> ana listeden silinecek.{del.drawing_path && <> Bu işe kayıtlı <b>çizim de silinir</b> ve geri getirilemez.</>}</>}
      onYes={async () => {
        const before = await files.usage().catch(() => null);
        await api(`/jobs/${del.id}`, { method: 'DELETE' });
        // Sunucuda çizim + önizleme silindi; bu tarayıcıdaki hazır sahne ve görsel de bırakılır.
        void openCache.drop(del.id); if (del.thumb_path) dropFileUrl(del.thumb_path);
        const after = await files.usage().catch(() => null), freed = before && after ? before.used_bytes - after.used_bytes : 0;
        toast(freed > 0 ? `İş silindi · ${fmtBytes(freed)} yer açıldı` : 'İş silindi'); reload();
      }} onClose={() => setDel(null)} />}
  </>;
};

/* ═════════════════════════════════════════════ MÜŞTERİ TAKİBİ: görüşmeler · satış aşamaları ═════════════════════════════════════════════ */
const ActivityForm: React.FC<{ act: Activity | null; customers: Customer[]; jobs: Job[]; onClose: () => void; onSaved: () => void }> = ({ act, customers, jobs, onClose, onSaved }) => {
  const [type, setType] = useState(act?.type ?? 'arama'), [subject, setSubject] = useState(act?.subject ?? ''), [note, setNote] = useState(act?.note ?? ''), [due, setDue] = useState(act?.due_at ?? new Date().toISOString().slice(0, 10));
  const [cus, setCus] = useState(act?.customer_id ?? ''), [job, setJob] = useState(act?.job_id ?? ''), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api(act ? `/activities/${act.id}` : '/activities', { method: act ? 'PATCH' : 'POST', body: { type, subject, note, due_at: due || null, customer_id: cus || null, job_id: job || null } }); toast(act ? 'Kayıt güncellendi' : 'Kayıt eklendi'); onSaved(); onClose(); }
    catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Drawer title={act ? act.subject : 'Yeni görüşme / takip'} sub="Müşteriyle yapılan ya da yapılacak iş: arama, toplantı, teklif takibi…" width={500} onClose={onClose}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn><Btn tone="primary" icon={<Check size={14} />} onClick={save} disabled={busy}>Kaydet</Btn></>}>
      <div style={{ margin: '16px 0 12px' }}><Chips value={type} onChange={setType} options={Object.entries(ACT)} /></div>
      <Grid cols={2}>
        <Field label="Konu" required span={2}><In value={subject} onChange={setSubject} autoFocus placeholder="Teklif dönüşünü sor, keşfe git…" /></Field>
        <Field label="Müşteri"><Sel value={cus} onChange={v => { setCus(v); setJob(''); }} options={[['', '—'], ...customers.map(c => [c.id, c.name] as [string, string])]} /></Field>
        <Field label="İş"><Sel value={job} onChange={v => { setJob(v); const j = jobs.find(z => z.id === v); if (j) setCus(j.customer_id); }} options={[['', '—'], ...jobs.filter(j => !cus || j.customer_id === cus).map(j => [j.id, `#${j.no} ${j.name}`] as [string, string])]} /></Field>
        <Field label="Tarih" hint="Yapılacağı gün; geçince “geciken” olur."><In type="date" value={due} onChange={setDue} /></Field>
        <Field label="Not" span={2}><Area value={note} onChange={setNote} rows={3} /></Field>
      </Grid>
      <div style={{ marginTop: 12 }}><ErrorNote text={err} /></div>
    </Drawer>);
};
const Activities: React.FC = () => {
  const { data, loading, error, reload } = useLoad(() => api<{ activities: Activity[]; today: string }>('/activities'));
  const cus = useLoad(() => api<{ customers: Customer[] }>('/customers')), jobs = useLoad(() => api<{ jobs: Job[] }>('/jobs'));
  const [f, setF] = useState<'open' | 'late' | 'done' | 'all'>('open'), [text, setText] = useState(''), [edit, setEdit] = useState<Activity | 'new' | null>(null);
  const today = data?.today ?? '', late = (a: Activity) => !a.done_at && !!a.due_at && a.due_at < today;
  const list = useMemo(() => (data?.activities ?? []).filter(a => (f === 'all' || (f === 'open' ? !a.done_at : f === 'late' ? late(a) : !!a.done_at)) && matches(text, a.subject, a.customer_name, a.job_name, a.note)), [data, f, text]);   // eslint-disable-line react-hooks/exhaustive-deps
  const done = async (a: Activity) => { try { await api(`/activities/${a.id}`, { method: 'PATCH', body: { done: !a.done_at } }); reload(); } catch (e) { toast(errText(e), 'err'); } };
  const nLate = (data?.activities ?? []).filter(late).length;
  return <>
    <PageHead title="Görüşmeler ve Takip" sub="Müşterilerle yapılan ve yapılacak işler: arama, toplantı, keşif, teklif takibi. Tamamlananı işaretleyin.">
      <SearchBox value={text} onChange={setText} placeholder="Konu, müşteri, iş…" />
      <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni kayıt</Btn>
    </PageHead>
    <div style={{ marginBottom: 12 }}><Chips value={f} onChange={setF} options={[['open', 'Yapılacak'], ['late', `Geciken${nLate ? ` ${nLate}` : ''}`], ['done', 'Tamamlanan'], ['all', 'Tümü']]} /></div>
    <ErrorNote text={error} />
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {loading && !data ? <Loading /> : !list.length ? <Empty icon={<CalendarClock size={26} />} title={f === 'open' ? 'Yapılacak iş yok' : 'Kayıt yok'} text="Bir görüşmeyi ya da yapılacak takibi kaydedin; günü gelince burada görünür." action={<Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni kayıt</Btn>} /> : (
        <Table head={['', 'Tarih', 'Tür', 'Konu', 'Müşteri', 'İş', 'Kullanıcı', '']}>
          {list.map(a => (
            <tr key={a.id} className="office-row" style={{ cursor: 'pointer', opacity: a.done_at ? 0.6 : 1 }} onClick={() => setEdit(a)} data-act-row={a.subject}>
              <td style={{ ...TD, width: 30 }} onClick={e => e.stopPropagation()}><input type="checkbox" checked={!!a.done_at} aria-label="Tamamlandı" onChange={() => void done(a)} /></td>
              <td style={{ ...TD, whiteSpace: 'nowrap', color: late(a) ? C.bad : C.body, fontWeight: late(a) ? 650 : 400 }}>{fmtDate(a.due_at)}</td>
              <td style={TD}><Badge fg={C.body} bg={C.well}>{ACT[a.type] ?? a.type}</Badge></td>
              <td style={TD}><div style={{ fontWeight: 600, color: C.text, textDecoration: a.done_at ? 'line-through' : 'none' }}>{a.subject}</div>{a.note && <div style={{ fontSize: 11.5, color: C.faint, maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.note}</div>}</td>
              <td style={TD}>{a.customer_name ?? '—'}</td><td style={{ ...TD, whiteSpace: 'nowrap' }}>{a.job_no ? `#${a.job_no} ${a.job_name}` : '—'}</td><td style={{ ...TD, color: C.mute }}>{a.user_name ?? '—'}</td>
              <td style={{ ...TD, textAlign: 'right' }} onClick={e => e.stopPropagation()}><Btn small tone="ghost" aria-label="Sil" icon={<Trash2 size={13} />} onClick={async () => { await api(`/activities/${a.id}`, { method: 'DELETE' }); reload(); }} /></td>
            </tr>))}
        </Table>)}
    </Card>
    {edit && <ActivityForm act={edit === 'new' ? null : edit} customers={cus.data?.customers ?? []} jobs={jobs.data?.jobs ?? []} onClose={() => setEdit(null)} onSaved={reload} />}
  </>;
};
/** Satış aşamaları: ana listedeki işler süreç sütunlarında (görüşme → sipariş onayı). Kartın sürecini sütundan seçerek ilerletin. */
const Pipeline: React.FC<{ onOpenJob: (j: Job) => void }> = ({ onOpenJob }) => {
  const { data, loading, error, reload } = useLoad(() => api<{ jobs: Job[] }>('/jobs'));
  const cols = ['gorusme', 'sunum', 'teklif_bekliyor', 'teklif_onay', 'siparis', 'siparis_onay'];
  const [needs, setNeeds] = useState<string | null>(null);
  const move = async (j: Job, status: string) => { try { await api(`/jobs/${j.id}`, { method: 'PATCH', body: { status } }); toast(`#${j.no} → ${STATUS[status].label}`); reload(); } catch (e) { toast(errText(e), 'err'); } };
  const sum = (l: Job[]) => { const by: Record<string, number> = {}; for (const j of l) if (j.amount) by[j.currency || ''] = (by[j.currency || ''] ?? 0) + j.amount; return Object.entries(by).map(([k, v]) => money(v, k)).join(' + '); };
  return <>
    <PageHead title="Satış Aşamaları" sub="Görüşmeden sipariş onayına kadar işler. Kartın altındaki listeden süreci ilerletin; onaylanan işin malzemesi Eksik Malzemeler’de hesaba girer." />
    <ErrorNote text={error} />
    {loading && !data ? <Card><Loading /></Card> : (
      <div style={{ display: 'grid', gridAutoFlow: 'column', gridAutoColumns: 'minmax(210px, 1fr)', gap: 10, overflowX: 'auto', paddingBottom: 6, alignItems: 'start' }}>
        {cols.map(k => { const l = (data?.jobs ?? []).filter(j => j.status === k); return (
          <div key={k} style={{ background: C.well, border: `1px solid ${C.line}`, borderRadius: 11, padding: 8, minHeight: 120 }} data-pipe={k}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 4px 8px' }}><Badge fg={STATUS[k].fg} bg={STATUS[k].bg}>{STATUS[k].short}</Badge><span style={{ flex: 1 }} /><b style={{ fontSize: 12, color: C.mute }}>{l.length}</b></div>
            {sum(l) && <div style={{ fontSize: 11.5, color: C.mute, padding: '0 4px 8px' }}>{sum(l)}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {l.map(j => (
                <div key={j.id} style={{ background: '#fff', border: `1px solid ${C.line}`, borderRadius: 9, padding: '8px 9px' }}>
                  <div style={{ fontSize: 12.5, fontWeight: 650, color: C.text }}>#{j.no} {j.name}</div>
                  <div style={{ fontSize: 11.5, color: C.mute, marginTop: 2 }}>{j.customer_name ?? '—'}{j.amount ? ` · ${money(j.amount, j.currency)}` : ''}{j.due_date ? ` · ${fmtDate(j.due_date)}` : ''}</div>
                  <div style={{ display: 'flex', gap: 4, marginTop: 7 }}>
                    <Sel value={j.status} onChange={v => void move(j, v)} options={STATUS_ORDER.map(x => [x, STATUS[x].short] as [string, string])} style={{ height: 26, fontSize: 11.5, flex: 1 }} />
                    <Btn small tone="ghost" aria-label="Çizimi aç" title="Çizimi aç" icon={<PencilLine size={13} />} onClick={() => onOpenJob(j)} />
                    <Btn small tone="ghost" aria-label="İhtiyaç" title="Malzeme ihtiyacı" icon={<ClipboardList size={13} />} onClick={() => setNeeds(j.id)} />
                  </div>
                </div>))}
              {!l.length && <div style={{ fontSize: 11.5, color: C.faint, padding: '6px 4px' }}>—</div>}
            </div>
          </div>); })}
      </div>)}
    {needs && <Suspense fallback={null}><JobNeeds jobId={needs} onClose={() => setNeeds(null)} /></Suspense>}
  </>;
};

/* ═════════════════════════════════════════════ DEPOLAMA ═════════════════════════════════════════════ */
/** Kütüphane kayıtlarının okunur adı (dosya adı → ad). */
const LIB_NAME: Record<string, string> = {
  sceneItems: 'Sahne aksesuarları', sceneItemCats: 'Aksesuar başlıkları', library: 'Malzemeler', panelTypes: 'Panel tipleri', connectorLayouts: 'Bağlayıcı dizilimleri', edgeBands: 'Kenar bandı kuralları', drawerBoxes: 'Çekmece kasaları',
  drawerRails: 'Çekmece rayları', hinges: 'Menteşeler', hingeSets: 'Menteşe setleri', lifts: 'Kalkar kapaklar', hangers: 'Askı aparatları', handles: 'Kulplar', handlePlaces: 'Kulp yerleri', _gizli: 'Kaldırılan Yago kayıtları', _agac: 'Katalog başlıkları',
};
const fileName = (path: string): string => { const p = decodeURIComponent(path), n = LIB_NAME[p.slice(p.lastIndexOf('/') + 1).replace(/\.(ygr|json)$/, '')]; return n ? `${n} · ${p}` : p; };
const ROWS = 200;
const Storage: React.FC = () => {
  const admin = isAdmin(), go = useOffice(s => s.go), [rows, setRows] = useState(ROWS);
  const { data, loading, error, reload } = useLoad(() => files.usage());
  const [folder, setFolder] = useState<string | null>(null), [del, setDel] = useState<CloudFile | null>(null);
  const list = useLoad(async () => (folder === null ? [] : files.list(folder ? `${folder}/` : '', 'company')), [folder]);
  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorNote text={error} />;
  const info: StorageInfo = data, f = info.quota_bytes ? info.used_bytes / info.quota_bytes : 0, free = Math.max(0, info.quota_bytes - info.used_bytes);
  const shown = folder === null ? [] : (list.data ?? []).filter(x => (folder ? true : !x.path.includes('/')));
  return <>
    <PageHead title="Depolama" sub="Firmanızın bulut alanı. Bu alan firmanın tüm kullanıcılarının ortak alanıdır; her kayıt dosya tipine göre kendi klasörüne gider.">
      {admin && <Btn icon={<Package size={13} />} onClick={() => go('varsayilanlar')}>Dağıtım deposu</Btn>}
      <Btn tone="plain" aria-label="Yenile" icon={<RefreshCw size={13} />} onClick={() => { reload(); list.reload(); }} />
    </PageHead>
    <Card>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 27, fontWeight: 650, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' }}>{fmtBytes(info.used_bytes)}</span>
        <span style={{ fontSize: 13, color: C.mute }}>/ {fmtBytes(info.quota_bytes)} kullanıldı</span>
        <span style={{ marginLeft: 'auto', fontSize: 12.5, color: f > 0.97 ? C.bad : f > 0.85 ? C.warn : C.mute, fontWeight: f > 0.85 ? 600 : 400 }}>{fmtBytes(free)} boş · %{(f * 100).toFixed(f < 0.1 ? 2 : 1).replace('.', ',')} dolu</span>
      </div>
      <div style={{ marginTop: 12 }}><Meter used={info.used_bytes} quota={info.quota_bytes} height={10} /></div>
      {f > 0.85 && <div style={{ marginTop: 10, fontSize: 12.5, color: f > 0.97 ? C.bad : C.warn }}>{f > 0.97 ? 'Alan dolmak üzere: yeni kayıtlar reddedilebilir.' : 'Alanın büyük bölümü doldu.'} Gereksiz dosyaları silin ya da alanı büyütmek için Yago ile iletişime geçin.</div>}
    </Card>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px,340px) minmax(0,1fr)', gap: 12, marginTop: 12, alignItems: 'start' }}>
      <Card pad={8}>
        <div style={{ padding: '6px 8px 8px', fontSize: 10.5, fontWeight: 650, letterSpacing: '0.1em', textTransform: 'uppercase', color: C.faint }}>Klasörler · {info.file_count} dosya</div>
        {!info.folders.length && <div style={{ padding: '10px 8px 14px', fontSize: 12.5, color: C.mute }}>Henüz kayıt yok. Çizim kaydettiğinizde ya da kataloğa / kütüphaneye bir şey eklediğinizde burada görünür.</div>}
        {info.folders.map(x => { const on = folder === x.folder; return (
          <button key={x.folder} type="button" onClick={() => { setFolder(on ? null : x.folder); setRows(ROWS); }} className="office-nav-item" aria-pressed={on}
            style={{ display: 'grid', gridTemplateColumns: '18px 1fr auto', alignItems: 'center', gap: 9, width: '100%', padding: '9px 8px', borderRadius: 8, border: 'none', cursor: 'pointer', textAlign: 'left', background: on ? C.accentBg : 'transparent' }}>
            <FolderOpen size={15} style={{ color: on ? C.accent : C.mute }} />
            <span style={{ minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: on ? C.accent : C.text }}>{FOLDER_LABEL[x.folder] ?? x.folder}</span>
              <span style={{ display: 'block', fontSize: 11, color: C.faint }}>{x.folder || '(kök)'}/ · {x.count} dosya</span>
            </span>
            <span style={{ fontSize: 12, color: C.body, fontVariantNumeric: 'tabular-nums' }}>{fmtBytes(x.bytes)}</span>
          </button>); })}
      </Card>
      <Card pad={0} style={{ overflow: 'hidden' }}>
        {folder === null ? <Empty icon={<HardDrive size={24} />} title="Bir klasör seçin" text="Klasörün dosyalarını görmek ve gereksizleri silmek için soldan seçin." />
          : list.loading && !list.data ? <Loading /> : !shown.length ? <Empty title="Bu klasör boş" /> : (
            <div style={{ maxHeight: 520, overflow: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={TH}>Dosya</th><th style={{ ...TH, textAlign: 'right' }}>Boyut</th><th style={TH}>Değişiklik</th><th style={TH} /></tr></thead>
                <tbody>{shown.slice(0, rows).map(x => (
                  <tr key={x.path} className="office-row">
                    <td style={{ ...TD, wordBreak: 'break-all' }}>{fileName(x.path.slice(folder ? folder.length + 1 : 0))}</td>
                    <td style={{ ...TD, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{fmtBytes(x.size)}</td>
                    <td style={{ ...TD, whiteSpace: 'nowrap' }}>{fmtDateTime(x.updated_at)}</td>
                    <td style={{ ...TD, textAlign: 'right' }}>{folder !== 'hazir' && <Btn small tone="ghost" aria-label="Sil" icon={<Trash2 size={13} />} onClick={() => setDel(x)} />}</td>
                  </tr>))}</tbody>
              </table>
              {shown.length > rows && <div style={{ textAlign: 'center', padding: 12 }}><Btn small onClick={() => setRows(n => n + ROWS)}>Daha fazla göster ({fmtNum(shown.length - rows)})</Btn></div>}
            </div>)}
      </Card>
    </div>
    {del && <Confirm title="Dosya silinsin mi?" danger yes="Sil" text={<><b style={{ wordBreak: 'break-all' }}>{del.path}</b> kalıcı olarak silinecek. Çizim ya da kütüphane dosyasıysa onu kullanan kayıt açılamaz.</>}
      onYes={async () => { await files.remove(del.path); toast('Dosya silindi'); reload(); list.reload(); }} onClose={() => setDel(null)} />}
  </>;
};

/* ═════════════════════════════════════════════ HESAP ═════════════════════════════════════════════ */
const roleLabel = (r: string) => (r === 'owner' ? 'Yönetici' : 'Kullanıcı');
const CompanyUsersPage: React.FC = () => {
  const me = useSession(s => s.user)!;
  const { data, loading, error } = useLoad(() => api<{ users: CompanyUser[] }>('/users'));
  return <>
    <PageHead title="Kullanıcılar" sub="Firmanızın kullanıcı hesapları. Yeni kullanıcı ve şifre sıfırlama için Yago ile iletişime geçin." />
    <ErrorNote text={error} />
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {loading && !data ? <Loading /> : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={TH}>Kullanıcı adı</th><th style={TH}>Ad soyad</th><th style={TH}>Yetki</th><th style={TH}>Durum</th><th style={TH}>Son giriş</th></tr></thead>
          <tbody>{(data?.users ?? []).map(u => (
            <tr key={u.id} className="office-row"><td style={{ ...TD, fontWeight: 600, color: C.text }}>{u.username}{u.id === me.id && <span style={{ color: C.faint, fontWeight: 400 }}> (siz)</span>}</td><td style={TD}>{u.display_name ?? '—'}</td>
              <td style={TD}>{roleLabel(u.role)}</td><td style={TD}>{u.active ? <Badge fg={C.ok} bg="#e3efe7">Açık</Badge> : <Badge fg={C.mute} bg={C.well}>Kapalı</Badge>}</td><td style={{ ...TD, whiteSpace: 'nowrap' }}>{fmtDateTime(u.last_login)}</td></tr>))}</tbody>
        </table>)}
    </Card>
  </>;
};
const PasswordPage: React.FC = () => {
  const [cur, setCur] = useState(''), [pw, setPw] = useState(''), [again, setAgain] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw !== again) { setErr('Yeni şifreler aynı değil.'); return; }
    setBusy(true); setErr(null);
    try { await api('/auth/password', { method: 'POST', body: { current: cur, password: pw } }); setCur(''); setPw(''); setAgain(''); toast('Şifreniz değişti'); }
    catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  };
  return <>
    <PageHead title="Şifre Değiştir" sub="Şifreniz değişince diğer cihazlardaki oturumlarınız kapanır." />
    <Card style={{ maxWidth: 420 }}>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
        <Field label="Mevcut şifre" required><In type="password" value={cur} onChange={setCur} autoComplete="current-password" /></Field>
        <Field label="Yeni şifre" required hint="En az 8 karakter."><In type="password" value={pw} onChange={setPw} autoComplete="new-password" /></Field>
        <Field label="Yeni şifre (tekrar)" required><In type="password" value={again} onChange={setAgain} autoComplete="new-password" /></Field>
        <ErrorNote text={err} />
        <div><Btn tone="primary" type="submit" disabled={busy || !cur || !pw}>{busy ? 'Bekleyin…' : 'Şifreyi değiştir'}</Btn></div>
      </form>
    </Card>
  </>;
};

/* ═════════════════════════════════════════════ YÖNETİM (yalnız Yago) ═════════════════════════════════════════════ */
const GBYTES = 1024 ** 3;
const CompanyForm: React.FC<{ company: Company | null; onClose: () => void; onSaved: () => void }> = ({ company, onClose, onSaved }) => {
  const [d, setD] = useState({ name: company?.name ?? '', quota_gb: company ? String(+(company.quota_bytes / GBYTES).toFixed(3)) : '50', max_users: String(company?.max_users ?? 5), license_until: company?.license_until ?? '',
    contact_name: company?.contact_name ?? '', phone: company?.phone ?? '', email: company?.email ?? '', tax_office: company?.tax_office ?? '', tax_no: company?.tax_no ?? '', address: company?.address ?? '', city: company?.city ?? '', notes: company?.notes ?? '' });
  const [u, setU] = useState({ username: '', display_name: '', password: '' });
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const up = (k: keyof typeof d) => (v: string) => setD(x => ({ ...x, [k]: v }));
  const save = async () => {
    if (!d.name.trim()) { setErr('Firma adı zorunlu.'); return; }
    if (!company && (u.username.trim() || u.password) && (!u.username.trim() || u.password.length < 8)) { setErr('İlk kullanıcı için kullanıcı adı ve en az 8 karakterlik şifre girin (ya da ikisini de boş bırakın).'); return; }
    setBusy(true); setErr(null);
    try {
      const body = { ...d, license_until: d.license_until || null };
      if (company) await api(`/admin/companies/${company.id}`, { method: 'PATCH', body });
      else {
        const r = await api<{ id: string }>('/admin/companies', { method: 'POST', body });
        if (u.username.trim()) await api(`/admin/companies/${r.id}/users`, { method: 'POST', body: { ...u, role: 'owner' } });
      }
      toast(company ? 'Firma güncellendi' : 'Firma hesabı açıldı'); onSaved(); onClose();
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Drawer title={company ? company.name : 'Yeni firma'} sub={company ? `Klasör: ${company.folder}/` : 'Programı kullanacak firma için hesap, lisans ve depolama alanı'} width={600} onClose={onClose}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn><Btn tone="primary" onClick={save} disabled={busy} icon={<Check size={14} />}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</Btn></>}>
      <SectionTitle>Lisans</SectionTitle>
      <Grid cols={3}>
        <Field label="Firma adı" required span={3} hint="Kullanıcılar girişte bu adı yazar (büyük / küçük harf ve Türkçe harf farkı önemsizdir). Firmanın bulut klasörü bu adla açılır."><In value={d.name} onChange={up('name')} autoFocus={!company} /></Field>
        <Field label="Depolama alanı (GB)" required hint="Tüm kullanıcılarının ortak alanı.">
          <div style={{ display: 'flex', gap: 6 }}><In value={d.quota_gb} onChange={up('quota_gb')} inputMode="decimal" />{['50', '100'].map(g => <Btn key={g} small tone={d.quota_gb === g ? 'primary' : 'plain'} style={{ height: 32 }} onClick={() => up('quota_gb')(g)}>{g}</Btn>)}</div>
        </Field>
        <Field label="Kullanıcı hakkı" required hint="Açılabilecek kullanıcı sayısı."><In value={d.max_users} onChange={up('max_users')} inputMode="numeric" /></Field>
        <Field label="Lisans bitiş tarihi" hint="Boş = süresiz."><In type="date" value={d.license_until} onChange={up('license_until')} /></Field>
      </Grid>
      {!company && <>
        <SectionTitle>İlk kullanıcı (firma yöneticisi)</SectionTitle>
        <Grid cols={3}>
          <Field label="Kullanıcı adı"><In value={u.username} onChange={v => setU(x => ({ ...x, username: v }))} autoCapitalize="none" spellCheck={false} autoComplete="off" /></Field>
          <Field label="Ad soyad"><In value={u.display_name} onChange={v => setU(x => ({ ...x, display_name: v }))} autoComplete="off" /></Field>
          <Field label="Şifre" hint="En az 8 karakter."><In type="password" value={u.password} onChange={v => setU(x => ({ ...x, password: v }))} autoComplete="new-password" /></Field>
        </Grid>
      </>}
      <SectionTitle>Firma bilgileri</SectionTitle>
      <Grid cols={2}>
        <Field label="Yetkili kişi"><In value={d.contact_name} onChange={up('contact_name')} /></Field>
        <Field label="Telefon"><In value={d.phone} onChange={up('phone')} type="tel" /></Field>
        <Field label="E-posta"><In value={d.email} onChange={up('email')} type="email" /></Field>
        <Field label="İl"><In value={d.city} onChange={up('city')} /></Field>
        <Field label="Vergi dairesi"><In value={d.tax_office} onChange={up('tax_office')} /></Field>
        <Field label="Vergi no"><In value={d.tax_no} onChange={up('tax_no')} /></Field>
        <Field label="Adres" span={2}><Area value={d.address} onChange={up('address')} rows={2} /></Field>
        <Field label="Notlar" span={2}><Area value={d.notes} onChange={up('notes')} rows={2} /></Field>
      </Grid>
      <div style={{ marginTop: 14 }}><ErrorNote text={err} /></div>
    </Drawer>
  );
};
/** Firmanın kullanıcıları: ekle, şifre ver, kapat / aç, sil. */
const CompanyUsers: React.FC<{ company: Company; onClose: () => void; onChanged: () => void }> = ({ company, onClose, onChanged }) => {
  const me = useSession(s => s.user)!;
  const { data, loading, error, reload } = useLoad(() => api<{ users: CompanyUser[] }>(`/admin/companies/${company.id}/users`), [company.id]);
  const [n, setN] = useState({ username: '', display_name: '', password: '', role: 'user' }), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const [pw, setPw] = useState<{ user: CompanyUser; value: string } | null>(null), [del, setDel] = useState<CompanyUser | null>(null);
  const users = data?.users ?? [], full = users.length >= company.max_users;
  const done = () => { reload(); onChanged(); };
  const add = async () => {
    setBusy(true); setErr(null);
    try { await api(`/admin/companies/${company.id}/users`, { method: 'POST', body: n }); setN({ username: '', display_name: '', password: '', role: 'user' }); toast('Kullanıcı açıldı'); done(); }
    catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const patch = async (u: CompanyUser, body: Record<string, unknown>, msg: string) => { try { await api(`/admin/users/${u.id}`, { method: 'PATCH', body }); toast(msg); done(); } catch (e) { toast(errText(e), 'err'); } };
  return (
    <Drawer title={`${company.name} — kullanıcılar`} sub={`${users.length} / ${company.max_users} kullanıcı hakkı kullanılıyor`} width={640} onClose={onClose}>
      <SectionTitle>Kullanıcılar</SectionTitle>
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : !users.length ? <div style={{ fontSize: 12.5, color: C.mute, padding: '4px 0 8px' }}>Bu firmanın henüz kullanıcısı yok — aşağıdan ekleyin.</div> : users.map(u => (
        <div key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: `1px solid ${C.lineSoft}` }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: u.active ? C.text : C.faint }}>{u.username} <span style={{ fontWeight: 400, color: C.mute }}>· {u.display_name ?? '—'} · {roleLabel(u.role)}</span></div>
            <div style={{ fontSize: 11.5, color: C.faint }}>Son giriş: {fmtDateTime(u.last_login)}{!u.active && ' · hesap kapalı'}</div>
          </div>
          <Btn small tone="ghost" icon={<KeyRound size={13} />} onClick={() => setPw({ user: u, value: '' })}>Şifre ver</Btn>
          {u.id !== me.id && <Btn small tone="ghost" onClick={() => void patch(u, { active: !u.active }, u.active ? 'Hesap kapatıldı' : 'Hesap açıldı')}>{u.active ? 'Kapat' : 'Aç'}</Btn>}
          {u.id !== me.id && <Btn small tone="ghost" aria-label="Sil" icon={<Trash2 size={13} />} onClick={() => setDel(u)} />}
        </div>))}
      {pw && <div style={{ marginTop: 12, padding: 12, borderRadius: 9, background: C.well, border: `1px solid ${C.line}`, display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <div style={{ flex: 1 }}><Field label={`${pw.user.username} için yeni şifre`} hint="En az 8 karakter. Kullanıcının açık oturumları kapanır."><In type="password" value={pw.value} onChange={v => setPw({ ...pw, value: v })} autoFocus autoComplete="new-password" /></Field></div>
        <Btn tone="primary" disabled={pw.value.length < 8} style={{ marginBottom: 20 }} onClick={() => { void patch(pw.user, { password: pw.value }, 'Şifre değişti'); setPw(null); }}>Kaydet</Btn>
        <Btn tone="ghost" style={{ marginBottom: 20 }} onClick={() => setPw(null)}>Vazgeç</Btn>
      </div>}
      <SectionTitle>Kullanıcı ekle</SectionTitle>
      {full ? <div style={{ fontSize: 12.5, color: C.warn }}>Kullanıcı hakkı dolu. Yeni kullanıcı için firmanın kullanıcı hakkını artırın.</div> : <>
        <Grid cols={2}>
          <Field label="Kullanıcı adı" required><In value={n.username} onChange={v => setN(x => ({ ...x, username: v }))} autoCapitalize="none" spellCheck={false} autoComplete="off" /></Field>
          <Field label="Ad soyad"><In value={n.display_name} onChange={v => setN(x => ({ ...x, display_name: v }))} autoComplete="off" /></Field>
          <Field label="Şifre" required hint="En az 8 karakter."><In type="password" value={n.password} onChange={v => setN(x => ({ ...x, password: v }))} autoComplete="new-password" /></Field>
          <Field label="Yetki"><Sel value={n.role} onChange={v => setN(x => ({ ...x, role: v }))} options={[['user', 'Kullanıcı'], ['owner', 'Yönetici']]} /></Field>
        </Grid>
        <div style={{ marginTop: 12 }}><ErrorNote text={err} /></div>
        <div style={{ marginTop: 12 }}><Btn tone="primary" icon={<UserPlus size={14} />} disabled={busy || !n.username.trim() || n.password.length < 8} onClick={add}>{busy ? 'Ekleniyor…' : 'Kullanıcı ekle'}</Btn></div>
      </>}
      {del && <Confirm title="Kullanıcı silinsin mi?" danger yes="Sil" text={<><b>{del.username}</b> hesabı silinecek; bu kullanıcı bir daha giriş yapamaz. Firmanın kayıtları ve dosyaları durur.</>}
        onYes={async () => { await api(`/admin/users/${del.id}`, { method: 'DELETE' }); toast('Kullanıcı silindi'); done(); }} onClose={() => setDel(null)} />}
    </Drawer>
  );
};
const AdminCompanies: React.FC<{ autoNew?: boolean }> = ({ autoNew }) => {
  const go = useOffice(s => s.go);
  const { data, loading, error, reload } = useLoad(() => api<{ companies: Company[] }>('/admin/companies'));
  const [q, setQ] = useState(''), [edit, setEdit] = useState<Company | 'new' | null>(autoNew ? 'new' : null), [users, setUsers] = useState<Company | null>(null), [del, setDel] = useState<Company | null>(null);
  const list = useMemo(() => (data?.companies ?? []).filter(c => matches(q, c.name, c.contact_name, c.city, c.email)), [data, q]);
  const closeForm = () => { setEdit(null); if (autoNew) go('firmalar'); };
  const toggle = async (c: Company) => { try { await api(`/admin/companies/${c.id}`, { method: 'PATCH', body: { active: !c.active } }); toast(c.active ? 'Firma kapatıldı' : 'Firma açıldı'); reload(); } catch (e) { toast(errText(e), 'err'); } };
  const expired = (c: Company) => !!c.license_until && new Date(`${c.license_until}T23:59:59`).getTime() < Date.now();
  const totalUsed = (data?.companies ?? []).reduce((a, c) => a + c.used_bytes, 0), totalQuota = (data?.companies ?? []).reduce((a, c) => a + c.quota_bytes, 0);
  return <>
    <PageHead title="Firmalar ve Lisanslar" sub="Programı kullanan firmalar. Her firmanın bir klasörü, kullanıcı hakkı ve depolama alanı vardır.">
      <SearchBox value={q} onChange={setQ} placeholder="Firma, yetkili, il…" width={210} />
      <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni firma</Btn>
    </PageHead>
    <ErrorNote text={error} />
    {data && <div style={{ fontSize: 12.5, color: C.mute, marginBottom: 10 }}>{data.companies.length} firma · toplam {fmtBytes(totalUsed)} kullanılıyor · {fmtBytes(totalQuota)} alan tanımlı</div>}
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {loading && !data ? <Loading /> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 840 }}>
            <thead><tr><th style={TH}>Firma</th><th style={TH}>Durum</th><th style={TH}>Kullanıcı</th><th style={{ ...TH, width: 210 }}>Depolama</th><th style={TH}>Lisans bitişi</th><th style={TH}>Son giriş</th><th style={TH} /></tr></thead>
            <tbody>{list.map(c => (
              <tr key={c.id} className="office-row" style={{ cursor: 'pointer' }} onClick={() => setEdit(c)}>
                <td style={TD}><div style={{ fontWeight: 600, color: C.text }}>{c.name}{c.is_admin && <span style={{ marginLeft: 7 }}><Badge fg={C.accent} bg={C.accentBg}>Yönetici</Badge></span>}</div><div style={{ fontSize: 11.5, color: C.faint }}>{c.folder}/ · {c.job_count} iş · {c.file_count} dosya</div></td>
                <td style={TD}>{!c.active ? <Badge fg={C.mute} bg={C.well}>Kapalı</Badge> : expired(c) ? <Badge fg={C.bad} bg="#f6dfdc">Lisans doldu</Badge> : <Badge fg={C.ok} bg="#e3efe7">Açık</Badge>}</td>
                <td style={{ ...TD, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{c.user_count} / {c.max_users}</td>
                <td style={TD}><div style={{ fontSize: 11.5, color: C.mute, marginBottom: 5, fontVariantNumeric: 'tabular-nums' }}>{fmtBytes(c.used_bytes)} / {fmtBytes(c.quota_bytes)}</div><Meter used={c.used_bytes} quota={c.quota_bytes} height={5} /></td>
                <td style={{ ...TD, whiteSpace: 'nowrap', color: expired(c) ? C.bad : C.body }}>{c.license_until ? fmtDate(c.license_until) : 'Süresiz'}</td>
                <td style={{ ...TD, whiteSpace: 'nowrap' }}>{fmtDateTime(c.last_login)}</td>
                <td style={{ ...TD, textAlign: 'right', whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
                  <Btn small tone="plain" icon={<Users size={13} />} onClick={() => setUsers(c)}>Kullanıcılar</Btn>
                  {!c.is_admin && <Btn small tone="ghost" onClick={() => void toggle(c)}>{c.active ? 'Kapat' : 'Aç'}</Btn>}
                  {!c.is_admin && <Btn small tone="ghost" aria-label="Sil" icon={<Trash2 size={13} />} onClick={() => setDel(c)} />}
                </td>
              </tr>))}</tbody>
          </table>
        </div>)}
    </Card>
    {edit && <CompanyForm company={edit === 'new' ? null : edit} onClose={closeForm} onSaved={reload} />}
    {users && <CompanyUsers company={users} onClose={() => setUsers(null)} onChanged={reload} />}
    {del && <Confirm title="Firma tümüyle silinsin mi?" danger yes="Firmayı ve tüm verisini sil" typeToConfirm={del.name}
      text={<><b>{del.name}</b> firmasının kullanıcıları, müşteri / proje / iş kayıtları ve buluttaki <b>{del.file_count} dosyası ({fmtBytes(del.used_bytes)})</b> kalıcı olarak silinecek. Bu işlem geri alınamaz. Yalnız erişimi kesmek istiyorsanız firmayı kapatmanız yeterli.</>}
      onYes={async () => { await api(`/admin/companies/${del.id}`, { method: 'DELETE' }); toast('Firma silindi'); reload(); }} onClose={() => setDel(null)} />}
  </>;
};
/* ═════════════════════════════════════════════ DAĞITIM DEPOSU (yalnız Yago) ═════════════════════════════════════════════ */
type Depot = typeof import('../cad/CadApp');
type ShelfKey = 'katalog' | 'aksesuar' | 'malzeme';
const SHELF_PAGE = 60;
const depotName = (n: number, one: string) => `${fmtNum(n)} ${one}`;
/** Kartın resmi: hazır değilse `tick` değişince (model indi, top çizildi) yeniden istenir. */
const DepotThumb: React.FC<{ card: DepotCard; tick: number }> = ({ card, tick }) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => card.thumb()).then(u => { if (live && u) setUrl(u); }).catch(() => undefined);
    return () => { live = false; };
  }, [card, tick]);
  return url ? <img src={url} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <Package size={20} style={{ color: C.line }} />;
};
/** Yago'nun deposu: bütün firmalara varsayılan olarak giden her şey, resimleriyle. Ekleme ve düzenleme çizim programında yapılır, buraya kendiliğinden yazılır. */
const DepotPage: React.FC = () => {
  const hazir = useHazirSync(), sync = useLibSync(), backend = useSession(s => s.backend), used = useSession(s => s.company?.used_bytes ?? 0), go = useOffice(s => s.go);
  const cad = useRef<Depot | null>(null), [data, setData] = useState<DepotData | null>(null), [err, setErr] = useState<string | null>(null), [tick, setTick] = useState(0), [turn, setTurn] = useState(0);
  const [shelf, setShelf] = useState<ShelfKey>('katalog'), [head, setHead] = useState(''), [q, setQ] = useState(''), [max, setMax] = useState(SHELF_PAGE), [push, setPush] = useState<string | null>(null);
  const usage = useLoad(() => files.usage(), [turn, hazir.finished, sync.busy === 0]);
  useEffect(() => {
    let live = true, off: (() => void) | null = null, t: ReturnType<typeof setTimeout> | null = null;
    setErr(null);
    void (async () => {
      const m = cad.current ??= await import('../cad/CadApp');
      await m.openDepot(); if (!live) return;
      setData(m.readDepot());
      // Resimler teker teker hazır olur; ekran saniyede birkaç kezden çok tazelenmez.
      off = m.watchDepot(() => { t ??= setTimeout(() => { t = null; if (live) { setData(m.readDepot()); setTick(n => n + 1); } }, 250); });
    })().catch(e => { if (live) setErr(errText(e)); });
    return () => { live = false; off?.(); if (t) clearTimeout(t); };
  }, [turn]);
  useEffect(() => { setMax(SHELF_PAGE); }, [shelf, head, q]);
  const cur = data?.[shelf] ?? null;
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const c of cur?.cards ?? []) m.set(c.head, (m.get(c.head) ?? 0) + 1); return m; }, [cur]);
  const names = useMemo(() => new Map((cur?.heads ?? []).map(h => [h.id, h.name])), [cur]);
  const shown = useMemo(() => (cur?.cards ?? []).filter(c => (!head || c.head === head) && matches(q, c.name, names.get(c.head))), [cur, head, q, names]);
  const ready = usage.data?.folders.find(f => f.folder === 'hazir');
  const publish = async () => {
    setErr(null);
    try { for (const [key, label] of [['aksesuar', 'Aksesuarlar'], ['malzeme', 'Malzemeler']] as const) { await cloudLib.pull(key); await cloudLib.pushAll(key, (d, t) => setPush(`${label} ${d} / ${t}`)); }
      toast('Kütüphane depoya gönderildi'); setTurn(n => n + 1); }
    catch (e) { setErr(errText(e)); } finally { setPush(null); }
  };
  const migrate = async () => {
    setErr(null);
    try { for (;;) { const r = await api<{ moved: number; remaining: number }>('/admin/migrate-storage', { method: 'POST' }); setPush(`${r.remaining} dosya kaldı`); if (!r.remaining || !r.moved) { toast(r.remaining ? `${r.remaining} dosya taşınamadı` : 'Tüm dosyalar R2’de'); break; } } }
    catch (e) { setErr(errText(e)); } finally { setPush(null); }
  };
  const state = hazir.error || sync.error ? { c: C.bad, t: hazir.error || sync.error! } : hazir.running && hazir.total && hazir.done < hazir.total ? { c: C.warn, t: `Hazır modeller depoya aktarılıyor · ${hazir.done} / ${hazir.total}` }
    : sync.busy ? { c: C.warn, t: 'Değişiklikler depoya gönderiliyor…' } : { c: C.ok, t: 'Depo güncel' };
  const tab = (key: ShelfKey, label: string, n: number | null, one: string) => { const on = shelf === key; return (
    <button key={key} type="button" aria-pressed={on} onClick={() => { setShelf(key); setHead(''); setQ(''); }} className={on ? undefined : 'office-row'}
      style={{ textAlign: 'left', padding: '12px 15px', borderRadius: 11, cursor: 'pointer', fontFamily: FONT, background: on ? C.accentBg : C.card, border: `1px solid ${on ? C.accentLine : C.line}`, boxShadow: shadowCard }}>
      <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: on ? C.accent : C.mute }}>{label}</span>
      <span style={{ display: 'block', marginTop: 4, fontSize: 19, fontWeight: 650, color: C.text, fontVariantNumeric: 'tabular-nums' }}>{n === null ? '…' : depotName(n, one)}</span>
    </button>); };
  return <>
    <PageHead title="Dağıtım Deposu" sub="Buradaki her şey bütün firmalara varsayılan olarak gider. Çizim programında yaptığınız ekleme ve düzenlemeler kendiliğinden buraya yazılır; firmalar programı bir sonraki açışlarında alır.">
      <Btn tone="plain" icon={<RefreshCw size={13} />} aria-label="Yenile" onClick={() => setTurn(n => n + 1)} />
    </PageHead>
    <Card pad={13} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
      <span style={{ width: 8, height: 8, borderRadius: 99, background: state.c, flexShrink: 0 }} />
      <span role="status" style={{ fontSize: 12.5, fontWeight: 600, color: state.c }}>{state.t}</span>
      {hazir.error && <Btn small onClick={() => void syncHazir()}>Yeniden dene</Btn>}
      {hazir.running && hazir.total > 0 && hazir.done < hazir.total && <div style={{ flex: '1 1 160px', maxWidth: 280 }}><Meter used={hazir.done} quota={hazir.total} /></div>}
      <span style={{ marginLeft: 'auto', fontSize: 12.5, color: C.mute, fontVariantNumeric: 'tabular-nums' }}>{usage.data ? `${fmtBytes(used)} · ${fmtNum(usage.data.file_count)} dosya${ready ? ` · hazır modeller ${fmtBytes(ready.bytes)}` : ''}` : '…'}</span>
      <Btn small onClick={() => go('depolama')} icon={<FolderOpen size={13} />}>Dosyalar</Btn>
    </Card>
    {err && <div style={{ marginBottom: 12 }}><ErrorNote text={err} /></div>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12 }}>
      {tab('katalog', 'Dolap kataloğu', data?.katalog.cards.length ?? null, 'dolap')}
      {tab('aksesuar', 'Aksesuarlar', data?.aksesuar.cards.length ?? null, 'parça')}
      {tab('malzeme', 'Malzemeler', data?.malzeme.cards.length ?? null, 'malzeme')}
    </div>
    <Card style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <SearchBox value={q} onChange={setQ} placeholder="Ara" />
        <Sel value={head} onChange={setHead} style={{ width: 250 }} options={[['', 'Bütün başlıklar'], ...(cur?.heads ?? []).filter(h => counts.has(h.id)).map(h => [h.id, `${h.name} (${counts.get(h.id)})`] as [string, string])]} />
        <span style={{ marginLeft: 'auto', fontSize: 12, color: C.mute }}>{data ? `${fmtNum(shown.length)} kayıt` : ''}</span>
      </div>
      {!data ? (err ? null : <Loading text="Depo açılıyor…" />) : !shown.length ? <Empty title={q || head ? 'Eşleşen kayıt yok' : 'Burada henüz kayıt yok'} text={!q && !head && shelf === 'katalog' ? 'Çizim programında bir dolabı seçip Catalog › Save ile kaydedin; burada görünür ve bütün firmalara gider.' : undefined} />
        : <div data-depot={shelf} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(128px,1fr))', gap: 10, marginTop: 14 }}>
          {shown.slice(0, max).map(c => (
            <div key={c.id} title={c.name} style={{ minWidth: 0 }}>
              <div style={{ aspectRatio: '1', borderRadius: 9, background: C.well, border: `1px solid ${C.lineSoft}`, padding: 8, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><DepotThumb card={c} tick={tick} /></div>
              <div style={{ marginTop: 6, fontSize: 12, fontWeight: 600, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</div>
              <div style={{ fontSize: 11, color: C.faint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.sub}</div>
            </div>))}
        </div>}
      {shown.length > max && <div style={{ textAlign: 'center', marginTop: 16 }}><Btn onClick={() => setMax(n => n + SHELF_PAGE)}>Daha fazla göster ({fmtNum(shown.length - max)})</Btn></div>}
    </Card>
    {data && <Card style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center' }}>
      <span style={{ fontSize: 12, fontWeight: 650, color: C.mute, marginRight: 4 }}>Donanım</span>
      {data.donanim.map(([n, k]) => <Badge key={n} fg={C.body} bg={C.well}>{n} {fmtNum(k)}</Badge>)}
    </Card>}
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 14, fontSize: 12, color: C.mute }}>
      <span style={{ flex: '1 1 300px', lineHeight: 1.5 }}>{backend === 'r2' ? 'Dosyalar Cloudflare R2’de duruyor.' : 'Cloudflare R2 bağlı değil: hazır modeller depoya aktarılamaz.'} Eksik görünen bir şey varsa bu bilgisayardaki kütüphanenin tamamını yeniden gönderebilirsiniz.</span>
      {push && <span role="status">{push}</span>}
      <Btn small tone="plain" disabled={!!push || !data} icon={<UploadCloud size={13} />} onClick={() => void publish()}>Tamamını yeniden gönder</Btn>
      <Btn small tone="plain" disabled={!!push || backend !== 'r2'} onClick={() => void migrate()}>Eski dosyaları R2’ye taşı</Btn>
    </div>
  </>;
};

/* ═════════════════════════════════════════════ KABUK: başlık + sol menü + sayfa ═════════════════════════════════════════════ */
const UserMenu: React.FC = () => {
  const user = useSession(s => s.user)!, go = useOffice(s => s.go);
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', down, true); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key); };
  }, [open]);
  const name = user.display_name || user.username, item: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, width: '100%', height: 32, padding: '0 10px', border: 'none', background: 'transparent', borderRadius: 6, cursor: 'pointer', fontSize: 12.5, color: C.body, fontFamily: FONT, textAlign: 'left' };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open} className="office-nav-item"
        style={{ display: 'flex', alignItems: 'center', gap: 8, height: 34, padding: '0 8px 0 5px', borderRadius: 8, border: `1px solid ${open ? C.accentLine : 'transparent'}`, background: 'transparent', cursor: 'pointer', fontFamily: FONT }}>
        <span style={{ width: 25, height: 25, borderRadius: 99, background: '#efe9df', color: C.body, fontSize: 11.5, fontWeight: 650, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{name.slice(0, 1).toLocaleUpperCase('tr')}</span>
        <span style={{ fontSize: 12.5, fontWeight: 550, color: C.text, maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
        <ChevronDown size={12} style={{ color: C.faint }} />
      </button>
      {open && <div role="menu" className="office-pop" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', width: 210, background: '#fff', border: `1px solid ${C.line}`, borderRadius: 10, padding: 5, zIndex: 30, boxShadow: '0 12px 36px -4px rgba(40,30,20,0.16)' }}>
        <div style={{ padding: '7px 10px 8px', borderBottom: `1px solid ${C.lineSoft}`, marginBottom: 4 }}><div style={{ fontSize: 12.5, fontWeight: 600, color: C.text }}>{name}</div><div style={{ fontSize: 11.5, color: C.faint }}>{user.username} · {roleLabel(user.role)}</div></div>
        <button type="button" role="menuitem" className="office-nav-item" style={item} onClick={() => { setOpen(false); go('sifre'); }}><KeyRound size={14} />Şifre değiştir</button>
        <button type="button" role="menuitem" className="office-nav-item" style={{ ...item, color: C.bad }} onClick={() => void logout()}><LogOut size={14} />Çıkış yap</button>
      </div>}
    </div>
  );
};
/** Başlıktaki küçük depolama göstergesi (tıklanınca Depolama sayfası). */
const StorageChip: React.FC = () => {
  const c = useSession(s => s.company)!, go = useOffice(s => s.go);
  return (
    <button type="button" onClick={() => go('depolama')} title="Firmanızın ortak depolama alanı" className="office-nav-item"
      style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 190, padding: '6px 9px', borderRadius: 8, border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: FONT }}>
      <span style={{ display: 'flex', justifyContent: 'space-between', gap: 14, fontSize: 11, color: C.mute, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><HardDrive size={11} />Depolama</span><span>{fmtBytes(c.used_bytes)} / {fmtBytes(c.quota_bytes)}</span></span>
      <Meter used={c.used_bytes} quota={c.quota_bytes} height={4} />
    </button>
  );
};
let landed = false;
/** Sayfa kodu indirilemezse (bağlantı koptu / yeni yayın eski parçayı sildi) boş ekran yerine "yeniden yükle". */
class LazyGuard extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.warn('[YAGO][PANEL] sayfa açılamadı:', e); }
  render() { return this.state.failed ? <Empty title="Sayfa açılamadı" text="Bağlantınızı denetleyin; sorun sürerse sayfayı yenileyin." action={<Btn tone="primary" onClick={() => window.location.reload()}>Sayfayı yenile</Btn>} /> : this.props.children; }
}
export const OfficeShell: React.FC<{ onOpenJob: (job: Job) => void }> = ({ onOpenJob }) => {
  const { page, open, go, toggle } = useOffice(), toastMsg = useOffice(s => s.toast), admin = isAdmin(), { narrow, phone } = useOfficeWidth(), [navOpen, setNavOpen] = useState(false);
  useEffect(() => { setNavOpen(false); }, [page, narrow]);
  const groups = NAV.filter(g => !g.admin || admin), [gLabel, pLabel] = pageLabel(page);
  // Yönetim sayfası açıkken yönetici olmayan biri (oturum değişti) ana listeye düşer.
  useEffect(() => { if (!admin && NAV.find(g => g.admin)?.items.some(i => i.key === page)) go('ana-liste'); }, [admin, page, go]);
  // Yago girişi: yeni yayınla gelen hazır modeller / levhalar dağıtım deposuna aktarılır (değişen yoksa tek kısa istek).
  useEffect(() => { void (admin ? syncHazir() : Promise.resolve()).then(() => files.usage()).catch(() => undefined); }, [admin]);
  // Yago yöneticisi ilk girişte firmalar sayfasında başlar.
  useEffect(() => { if (admin && !landed) go('firmalar'); landed = true; }, [admin, go]);
  return (
    <div className="office-root" lang="tr" style={{ display: 'flex', flexDirection: 'column', height: '100%', background: C.page, color: C.text, fontFamily: FONT }}>
      <style>{OFFICE_CSS}</style>
      <YagoHeader crumbs={[[gLabel, pLabel]]} lead={narrow && <Btn small tone="plain" icon={<Menu size={14} />} aria-expanded={navOpen} onClick={() => setNavOpen(o => !o)}>Menü</Btn>}>{!phone && <><StorageChip /><VLine /></>}<UserMenu /></YagoHeader>
      <div style={{ flex: 1, display: 'flex', minHeight: 0, position: 'relative' }}>
        {narrow && navOpen && <div className="office-fade" onClick={() => setNavOpen(false)} style={{ position: 'absolute', inset: 0, zIndex: 29, background: 'rgba(41,37,36,0.22)' }} />}
        <nav aria-label="Panel menüsü" style={{ width: 232, flexShrink: 0, ...(narrow ? { display: navOpen ? 'block' : 'none', position: 'absolute', left: 0, top: 0, bottom: 0, zIndex: 30, boxShadow: '18px 0 44px -18px rgba(40,30,20,0.3)' } as const : null), background: 'linear-gradient(180deg,#f9f7f2 0%,#f3f0ea 100%)', borderRight: `1px solid ${C.line}`, padding: '12px 10px', overflowY: 'auto' }}>
          {groups.map(g => { const isOpen = !!open[g.key] || g.items.some(i => i.key === page); return (
            <div key={g.key} style={{ marginBottom: 4 }}>
              <button type="button" onClick={() => toggle(g.key)} aria-expanded={isOpen} className="office-nav-item"
                style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', height: 34, padding: '0 9px', border: 'none', borderRadius: 8, background: 'transparent', cursor: 'pointer', color: C.text, fontSize: 12.5, fontWeight: 650, fontFamily: FONT }}>
                <span style={{ color: g.admin ? C.accent : C.mute, display: 'inline-flex' }}>{g.icon}</span>
                <span style={{ flex: 1, textAlign: 'left' }}>{g.label}</span>
                <ChevronRight size={13} style={{ color: C.faint, transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .16s' }} />
              </button>
              {isOpen && <div style={{ margin: '2px 0 6px 16px', paddingLeft: 9, borderLeft: `1px solid ${C.line}` }}>
                {g.items.map(i => { const on = i.key === page; return (
                  <button key={i.key} type="button" onClick={() => { go(i.key); setNavOpen(false); }} aria-current={on ? 'page' : undefined} className={on ? undefined : 'office-nav-item'}
                    style={{ display: 'block', width: '100%', height: 30, padding: '0 10px', border: 'none', borderRadius: 7, cursor: 'pointer', textAlign: 'left', fontFamily: FONT, fontSize: 12.5,
                      fontWeight: on ? 650 : 450, color: on ? C.accent : C.body, background: on ? C.accentBg : 'transparent', boxShadow: on ? `inset 0 0 0 1px ${C.accentLine}` : 'none' }}>{i.label}</button>); })}
              </div>}
            </div>); })}
        </nav>
        <main style={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: narrow ? '18px 14px 32px' : '22px 26px 40px' }}>
          <div style={{ maxWidth: 1280, margin: '0 auto' }}>
            {page === 'ozet' && <Dashboard />}
            {(page === 'musteriler' || page === 'musteri-yeni') && <Customers key={page} autoNew={page === 'musteri-yeni'} />}
            {page === 'projeler' && <Projects />}
            {page === 'gorusmeler' && <Activities />}
            {page === 'satis' && <Pipeline onOpenJob={onOpenJob} />}
            {(page === 'ana-liste' || page === 'is-yeni') && <MainList key={page} autoNew={page === 'is-yeni'} onOpenJob={onOpenJob} />}
            {page === 'depolama' && <Storage />}
            {page === 'kullanicilar' && <CompanyUsersPage />}
            {page === 'sifre' && <PasswordPage />}
            {admin && (page === 'firmalar' || page === 'firma-yeni') && <AdminCompanies key={page} autoNew={page === 'firma-yeni'} />}
            {admin && page === 'varsayilanlar' && <DepotPage />}
            {STOCK_PAGES.includes(page) && <LazyGuard key={page}><Suspense fallback={<Loading />}><StockPage page={page} /></Suspense></LazyGuard>}
          </div>
        </main>
      </div>
      {toastMsg && <div role="status" className="office-pop" style={{ position: 'fixed', left: '50%', bottom: 26, transform: 'translateX(-50%)', zIndex: 80, padding: '9px 15px', borderRadius: 9, fontSize: 12.5, fontWeight: 550,
        background: toastMsg.tone === 'err' ? '#7f1d1d' : '#292524', color: '#fff', boxShadow: '0 12px 30px -8px rgba(0,0,0,0.4)', maxWidth: 'min(560px, calc(100% - 40px))' }}>{toastMsg.text}</div>}
    </div>
  );
};
