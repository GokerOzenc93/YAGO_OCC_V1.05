/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   YAGO PANEL — CRM · STOK · DEPO · SATIN ALMA · İHTİYAÇ PLANLAMA (Goker, 31 Ara 2026: "CRM sürecinden stok yönetimine kadar")
   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
   AKIŞ   görüşme / takip → satış hunisi (ana listedeki süreçler) → sipariş onayı → çizim kaydedilince işin ihtiyacı kendiliğinden çıkar →
          İhtiyaç Planlama (ihtiyaç − eldeki − yoldaki = eksik) → satın alma siparişi → mal kabul (raf adresine) → üretime çıkış.
   STOK KARTI  satın alınan / stokta tutulan her şey. TAKIM kartının içinde alt parçalar vardır. Çizim programındaki her kayıt (menteşe, ray,
          malzeme …) kendi düzenleyicisindeki "Stock" bölümünden stok kartlarına bağlanır (src/cad/Ui.tsx › StockLink); bağlanmamış ihtiyaç
          buradan da bağlanabilir (LinkForm).
   Erp.tsx bu dosyayı sayfa açılınca yükler (lazy); ortak parçalar (düğme, tablo, yan pencere …) Erp.tsx'tendir. Sunucu: server/worker.js.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight, BookOpen, Boxes, CalendarClock, Check, ClipboardList, Link2, PackageMinus, PackagePlus, PencilLine, Phone, Plus, Search, ShoppingCart, Star, Trash2, Truck, Warehouse as WarehouseIcon, X,
} from 'lucide-react';
import { type LibraryRef, type LinkKind, type StockCard, type StockKind, type StockLinkRow, type StockPart, api, dropLibraryCards, errText, loadStock, openLibraryCards, putStockLink, saveStockCard, useStock } from '../Cloud';
import type { StockHead } from '../cad/CadApp';
import {
  type Job, type PageKey, Area, Badge, Btn, C, Card, Confirm, Drawer, Empty, ErrorNote, Field, Grid, In, Loading, PageHead, STATUS, STATUS_ORDER, SearchBox, SectionTitle, Sel, TD, TH,
  fmtDate, fmtDateTime, fmtNum, matches, toast, useErp, useLoad,
} from './Erp';

/* ───────────────────────────── sözlükler ───────────────────────────── */
const CARD_KIND: Record<StockKind, string> = { plaka: 'Plaka / levha', bant: 'Kenar bandı', aksesuar: 'Aksesuar', hirdavat: 'Hırdavat', takim: 'Takım', sarf: 'Sarf malzeme', diger: 'Diğer' };
const CARD_KINDS = Object.keys(CARD_KIND) as StockKind[];
const UNITS = ['adet', 'takım', 'plaka', 'mt', 'm²', 'kutu', 'paket', 'kg', 'lt'];
const LINK_LABEL: Record<LinkKind, string> = { hinge: 'Menteşe', rail: 'Çekmece rayı', lift: 'Kalkar kapak', hanger: 'Askı aparatı', handle: 'Kulp', leg: 'Baza ayağı', connector: 'Bağlayıcı', box: 'Çekmece kasası', item: 'Aksesuar', material: 'Malzeme', band: 'Kenar bandı' };
const MOVE: Record<string, { label: string; fg: string; bg: string }> = {
  giris: { label: 'Giriş', fg: '#2f6b47', bg: '#dcefe3' }, cikis: { label: 'Çıkış', fg: '#9b2f27', bg: '#f6dfdc' }, transfer: { label: 'Transfer', fg: '#274f79', bg: '#dde7f4' }, sayim: { label: 'Sayım', fg: '#6b5b3e', bg: '#f1e9d8' },
};
const PO: Record<string, { label: string; fg: string; bg: string }> = {
  taslak: { label: 'Taslak', fg: '#57534e', bg: '#efebe4' }, siparis: { label: 'Sipariş verildi', fg: '#274f79', bg: '#dde7f4' }, kismi: { label: 'Kısmen teslim', fg: '#92600e', bg: '#fbefd3' },
  teslim: { label: 'Teslim alındı', fg: '#2f6b47', bg: '#dcefe3' }, iptal: { label: 'İptal', fg: '#9b2f27', bg: '#f6dfdc' },
};
const ACT: Record<string, string> = { arama: 'Telefon', toplanti: 'Toplantı', ziyaret: 'Ziyaret', eposta: 'E-posta', teklif: 'Teklif', gorev: 'Görev', not: 'Not' };
const LOC_KIND: Record<string, string> = { raf: 'Raf', zemin: 'Zemin', plaka: 'Plaka sehpası', kabul: 'Mal kabul', sevk: 'Sevkiyat' };
const CUR: Array<[string, string]> = [['', '—'], ['TRY', 'TRY'], ['USD', 'USD'], ['EUR', 'EUR']];

interface Supplier { id: string; code: string; name: string; contact_name: string | null; phone: string | null; email: string | null; tax_office: string | null; tax_no: string | null; address: string | null; city: string | null; payment_terms: string | null; currency: string | null; lead_days: number | null; notes: string | null; active: boolean; card_count: number; purchase_count: number }
interface Wh { id: string; code: string; name: string; kind: string; address: string | null; notes: string | null; is_default: boolean; active: boolean; location_count: number; card_count: number }
interface Loc { id: string; warehouse_id: string; code: string; aisle: string | null; rack: number | null; level: number | null; kind: string; capacity: number | null; notes: string | null; card_count: number; qty: number }
interface Level { card_id: string; warehouse_id: string; location_id: string; qty: number; warehouse_name: string; location_code: string | null; code: string; name: string; unit: string; kind: StockKind; min_qty: number }
interface Move { id: string; no: number; at: number; type: string; card_id: string; qty: number; code: string; name: string; unit: string; warehouse_name: string | null; location_code: string | null; to_warehouse_name: string | null; to_location_code: string | null; unit_price: number | null; ref_type: string | null; note: string | null; user_name: string | null }
interface Purchase { id: string; no: number; supplier_id: string | null; supplier_name: string | null; status: string; order_date: string | null; due_date: string | null; warehouse_id: string | null; warehouse_name: string | null; currency: string | null; notes: string | null; line_count: number; total: number; qty_total: number; qty_received: number }
interface PLine { id: string; card_id: string; qty: number; received: number; unit_price: number | null; code: string; name: string; unit: string; job_no: number | null; job_name: string | null }
interface NeedLine { card_id: string; code: string; name: string; unit: string; kind: StockKind; qty: number; issued: number; on_hand: number; incoming: number; buy_price: number | null; currency: string | null; cost: number | null; from: string[] }
interface Unlinked { kind: LinkKind; ref_id: string; ref_name: string | null; variant: string; qty: number; unit: string | null; why: string; job_id?: string; job_no?: number; job_name?: string }
interface JobNeed { job: { id: string; no: number; name: string; quantity: number; unit: string; status: string }; mult: number; lines: NeedLine[]; unlinked: Unlinked[]; cost: Record<string, number>; manual: Array<{ id: string; card_id: string; qty: number; note: string | null }>; cad_rows: number; sheet_waste: number }
interface MrpRow { card_id: string; code: string; name: string; unit: string; kind: StockKind; supplier_id: string | null; supplier_name: string | null; buy_price: number | null; currency: string | null; demand: number; on_hand: number; incoming: number; min_qty: number; shortage: number; suggest: number; jobs: Array<{ id: string; no: number; name: string; qty: number; due_date: string | null }> }
interface MrpPlan { statuses: string[]; all_statuses: string[]; jobs: Array<{ id: string; no: number; name: string; customer_name: string | null; status: string; due_date: string | null; quantity: number; unit: string; has_needs: boolean; unlinked: number }>; rows: MrpRow[]; unlinked: Unlinked[] }
interface Activity { id: string; customer_id: string | null; customer_name: string | null; job_id: string | null; job_no: number | null; job_name: string | null; type: string; subject: string; note: string | null; due_at: string | null; done_at: number | null; user_name: string | null; created_at: number }
interface Customer { id: string; name: string; code: string }

const numOf = (v: string): number | null => { const n = Number(v.replace(',', '.')); return v.trim() && Number.isFinite(n) ? n : null; };
const s = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const q = (n: number, unit: string | null | undefined): string => `${fmtNum(n)}${unit ? ` ${unit}` : ''}`;
const money = (n: number | null, cur: string | null | undefined): string => (n === null ? '—' : `${fmtNum(n)}${cur ? ` ${cur}` : ''}`);
const sheetTxt = (c: { sheet_w: number | null; sheet_l: number | null; sheet_t: number | null }): string => [c.sheet_w && c.sheet_l ? `${fmtNum(c.sheet_w)} × ${fmtNum(c.sheet_l)}` : null, c.sheet_t ? `${fmtNum(c.sheet_t)} mm` : null].filter(Boolean).join(' · ');
/** Bağlantının / ihtiyacın ölçüsü: 'm' = metreyle (askı borusu, LED) · sayı = mm (ray boyu, panel kalınlığı). */
const variantTxt = (v: string): string => (v === 'm' ? 'metreyle' : v ? `${v} mm` : '');
const R: React.CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const Table: React.FC<{ head: Array<string | [string, 'r']>; children: React.ReactNode }> = ({ head, children }) => (
  <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
    <thead><tr>{head.map((h, i) => <th key={i} style={{ ...TH, ...(Array.isArray(h) ? { textAlign: 'right' } : null) }}>{Array.isArray(h) ? h[0] : h}</th>)}</tr></thead><tbody>{children}</tbody>
  </table></div>);
/** Seçenek şeridi (tür / süzgeç). */
function Chips<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>{options.map(([v, l]) => { const on = v === value; return (
    <button key={v} type="button" aria-pressed={on} onClick={() => onChange(v)} className={on ? undefined : 'erp-nav-item'}
      style={{ height: 28, padding: '0 11px', borderRadius: 99, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: on ? 650 : 500, fontFamily: 'inherit', color: on ? C.accent : C.body, background: on ? C.accentBg : '#fff', boxShadow: `inset 0 0 0 1px ${on ? C.accentLine : C.line}` }}>{l}</button>); })}</div>;
}
const Stat: React.FC<{ label: string; value: React.ReactNode; tone?: 'bad' | 'warn' | 'ok'; onClick?: () => void }> = ({ label, value, tone, onClick }) => (
  <button type="button" onClick={onClick} disabled={!onClick} className={onClick ? 'erp-row' : undefined} style={{ textAlign: 'left', background: C.card, border: `1px solid ${C.line}`, borderRadius: 11, padding: '11px 14px', cursor: onClick ? 'pointer' : 'default', fontFamily: 'inherit', minWidth: 0 }}>
    <div style={{ fontSize: 10.5, fontWeight: 650, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.faint }}>{label}</div>
    <div style={{ fontSize: 21, fontWeight: 650, marginTop: 3, color: tone === 'bad' ? C.bad : tone === 'warn' ? C.warn : tone === 'ok' ? C.ok : C.text, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
  </button>);

/* ───────────────────────────── stok kartı seçici ───────────────────────────── */
/** Kod ya da ad yazılır, eşleşen kartlar altında listelenir. `onNew` verilirse "Yeni kart" düğmesi hızlı kart penceresini açar. */
const CardPick: React.FC<{ cards: StockCard[]; onPick: (c: StockCard) => void; skip?: Set<string>; only?: (c: StockCard) => boolean; placeholder?: string; onNew?: (seed: string) => void }> = ({ cards, onPick, skip, only, placeholder = 'Stok kodu ya da adı…', onNew }) => {
  const [text, setText] = useState(''), [open, setOpen] = useState(false);
  const hits = useMemo(() => cards.filter(c => c.active && !skip?.has(c.id) && (!only || only(c)) && matches(text, c.code, c.name, c.brand, c.supplier_code, c.barcode)).slice(0, 8), [cards, text, skip, only]);
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }} data-card-pick>
      <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
        <Search size={14} style={{ position: 'absolute', left: 10, top: 9, color: C.faint, pointerEvents: 'none' }} />
        <In value={text} onChange={v => { setText(v); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 160)} placeholder={placeholder} style={{ paddingLeft: 30 }}
          onKeyDown={e => { if (e.key === 'Enter' && hits[0]) { e.preventDefault(); onPick(hits[0]); setText(''); } }} />
        {open && <div style={{ position: 'absolute', left: 0, right: 0, top: 35, zIndex: 5, background: '#fff', border: `1px solid ${C.line}`, borderRadius: 9, boxShadow: '0 14px 30px -12px rgba(40,30,20,0.28)', overflow: 'hidden' }}>
          {hits.length ? hits.map(c => (
            <button key={c.id} type="button" className="erp-row" onMouseDown={e => { e.preventDefault(); onPick(c); setText(''); setOpen(false); }} data-card-hit={c.code}
              style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', padding: '7px 11px', border: 'none', borderBottom: `1px solid ${C.lineSoft}`, background: '#fff', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', fontSize: 12.5 }}>
              <b style={{ color: C.text, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{c.code}</b>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: C.body }}>{c.name}{sheetTxt(c) ? ` · ${sheetTxt(c)}` : ''}</span>
              <span style={{ color: C.faint, fontSize: 11.5, whiteSpace: 'nowrap' }}>{q(c.on_hand, c.unit)}</span>
            </button>)) : <div style={{ padding: '9px 11px', fontSize: 12, color: C.mute }}>{cards.length ? 'Eşleşen stok kartı yok.' : 'Henüz stok kartı yok.'}{onNew ? ' “Yeni kart” ile hemen açabilirsiniz.' : ''}</div>}
        </div>}
      </div>
      {onNew && <Btn icon={<Plus size={13} />} onClick={() => { onNew(text.trim()); setText(''); }}>Yeni kart</Btn>}
    </div>);
};

/* ═════════════════════════════════════════════ STOK KARTLARI ═════════════════════════════════════════════ */
type CardDraft = Record<'code' | 'name' | 'kind' | 'unit' | 'group_name' | 'brand' | 'supplier_id' | 'supplier_code' | 'barcode' | 'min_qty' | 'reorder_qty' | 'lead_days' | 'buy_price' | 'sale_price' | 'currency' | 'vat' | 'sheet_w' | 'sheet_l' | 'sheet_t' | 'warehouse_id' | 'notes', string> & { is_set: boolean; active: boolean };
const cardDraft = (c: StockCard | null, seed?: Partial<CardDraft>): CardDraft => ({
  code: c?.code ?? '', name: c?.name ?? '', kind: c?.kind ?? 'aksesuar', unit: c?.unit ?? 'adet', group_name: s(c?.group_name), brand: s(c?.brand), supplier_id: s(c?.supplier_id), supplier_code: s(c?.supplier_code), barcode: s(c?.barcode),
  min_qty: c?.min_qty ? s(c.min_qty) : '', reorder_qty: c?.reorder_qty ? s(c.reorder_qty) : '', lead_days: s(c?.lead_days), buy_price: s(c?.buy_price), sale_price: s(c?.sale_price), currency: s(c?.currency), vat: s(c?.vat),
  sheet_w: s(c?.sheet_w), sheet_l: s(c?.sheet_l), sheet_t: s(c?.sheet_t), warehouse_id: s(c?.warehouse_id), notes: s(c?.notes), is_set: c?.is_set ?? false, active: c?.active ?? true, ...seed,
});
interface CardDetail { parts: StockPart[]; levels: Level[]; moves: Move[]; links: StockLinkRow[]; in_sets: Array<{ id: string; code: string; name: string; qty: number }> }
/** Stok kartı: yeni ya da düzenleme. Takımda içindeki alt parçalar; düzenlemede depodaki yeri, bağlı kayıtlar ve son hareketler. */
export const CardForm: React.FC<{ card: StockCard | null; seed?: Partial<CardDraft>; onClose: () => void; onSaved?: (c: StockCard) => void }> = ({ card, seed, onClose, onSaved }) => {
  const cards = useStock(st => st.cards);
  const [d, setD] = useState<CardDraft>(() => cardDraft(card, seed)), [parts, setParts] = useState<StockPart[]>([]), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [sub, setSub] = useState<string | null>(null);
  const sup = useLoad(() => api<{ suppliers: Supplier[] }>('/suppliers')), wh = useLoad(() => api<{ warehouses: Wh[] }>('/warehouses'));
  const det = useLoad<CardDetail | null>(() => (card ? api<CardDetail>(`/stock/cards/${card.id}`) : Promise.resolve(null)), [card?.id]);
  useEffect(() => { if (det.data) setParts(det.data.parts); }, [det.data]);
  const set = (k: keyof CardDraft) => (v: string) => setD(x => ({ ...x, [k]: v }));
  const setKind = (k: string) => setD(x => ({ ...x, kind: k, is_set: k === 'takim', unit: k === 'takim' ? 'takım' : k === 'plaka' ? 'plaka' : k === 'bant' ? 'mt' : x.unit === 'takım' || x.unit === 'plaka' ? 'adet' : x.unit }));
  const save = async () => {
    if (!d.name.trim()) { setErr('Stok adı zorunlu.'); return; }
    setBusy(true); setErr(null);
    try {
      const body: Record<string, unknown> = { ...d, code: d.code.trim() || undefined, supplier_id: d.supplier_id || null, warehouse_id: d.warehouse_id || null, ...(d.is_set ? { parts: parts.map(p => ({ part_id: p.part_id, qty: p.qty })) } : {}) };
      if (card && !d.code.trim()) delete body.code;
      const c = await saveStockCard(body, card?.id);
      toast(card ? 'Stok kartı güncellendi' : `Stok kartı açıldı: ${c.code}`); onSaved?.(c); onClose();
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  const skip = useMemo(() => new Set([card?.id ?? '', ...parts.map(p => p.part_id)]), [card, parts]);
  const x = det.data;
  return (
    <Drawer title={card ? `${card.code} · ${card.name}` : d.is_set ? 'Yeni takım kartı' : 'Yeni stok kartı'} sub={card ? `Eldeki ${q(card.on_hand, card.unit)}${card.incoming ? ` · yolda ${q(card.incoming, card.unit)}` : ''}` : 'Satın aldığınız ya da stokta tuttuğunuz bir kalem'} width={600} onClose={onClose}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn><Btn tone="primary" icon={<Check size={14} />} onClick={save} disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</Btn></>}>
      <SectionTitle>Kart</SectionTitle>
      <Grid cols={3}>
        <Field label="Stok kodu" hint={card ? undefined : 'Boş bırakırsanız sıradaki kod verilir.'}><In value={d.code} onChange={set('code')} placeholder={d.is_set ? 'TK-0001' : 'STK-0001'} autoFocus={!card} /></Field>
        <Field label="Stok adı" required span={2}><In value={d.name} onChange={set('name')} /></Field>
        <Field label="Tür"><Sel value={d.kind} onChange={setKind} options={CARD_KINDS.map(k => [k, CARD_KIND[k]])} /></Field>
        <Field label="Birim"><Sel value={d.unit} onChange={set('unit')} options={UNITS.map(u => [u, u])} /></Field>
        <Field label="Grup"><In value={d.group_name} onChange={set('group_name')} placeholder="Menteşe, ray, lake…" /></Field>
      </Grid>
      {d.kind === 'plaka' && <><SectionTitle>Plaka ölçüsü</SectionTitle>
        <Grid cols={3}>
          <Field label="En (mm)"><In value={d.sheet_w} onChange={set('sheet_w')} inputMode="decimal" placeholder="2100" /></Field>
          <Field label="Boy (mm)"><In value={d.sheet_l} onChange={set('sheet_l')} inputMode="decimal" placeholder="2800" /></Field>
          <Field label="Kalınlık (mm)" hint="Bu kalınlıktaki paneller bu kartı kullanır."><In value={d.sheet_t} onChange={set('sheet_t')} inputMode="decimal" placeholder="18" /></Field>
        </Grid></>}
      {d.is_set && <><SectionTitle>Takımın içindekiler</SectionTitle>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-set-parts>
          {parts.map(p => (
            <div key={p.part_id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', border: `1px solid ${C.line}`, borderRadius: 8, background: '#fff', fontSize: 12.5 }}>
              <b style={{ whiteSpace: 'nowrap' }}>{p.code}</b><span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: C.body }}>{p.name}</span>
              <span style={{ color: C.faint }}>×</span>
              <In value={s(p.qty)} onChange={v => { const n = numOf(v); setParts(l => l.map(z => (z.part_id === p.part_id ? { ...z, qty: n ?? 0 } : z))); }} inputMode="decimal" style={{ width: 64, height: 28, textAlign: 'right' }} aria-label="Adet" />
              <span style={{ color: C.mute, width: 38 }}>{p.unit}</span>
              <Btn small tone="ghost" aria-label="Çıkar" icon={<X size={13} />} onClick={() => setParts(l => l.filter(z => z.part_id !== p.part_id))} />
            </div>))}
          {!parts.length && <div style={{ fontSize: 12, color: C.mute }}>Bu takım bir kod altında alınır; kutusundan çıkan alt parçaları aşağıdan ekleyin.</div>}
          <CardPick cards={cards} skip={skip} only={c => !c.is_set} placeholder="Alt parça ekle: kod ya da ad…" onPick={c => setParts(l => [...l, { part_id: c.id, qty: 1, code: c.code, name: c.name, unit: c.unit }])} onNew={setSub} />
        </div></>}
      <SectionTitle>Satın alma ve stok</SectionTitle>
      <Grid cols={3}>
        <Field label="Tedarikçi"><Sel value={d.supplier_id} onChange={set('supplier_id')} options={[['', '—'], ...(sup.data?.suppliers ?? []).map(z => [z.id, z.name] as [string, string])]} /></Field>
        <Field label="Tedarikçi kodu"><In value={d.supplier_code} onChange={set('supplier_code')} /></Field>
        <Field label="Marka"><In value={d.brand} onChange={set('brand')} /></Field>
        <Field label="Alış fiyatı"><In value={d.buy_price} onChange={set('buy_price')} inputMode="decimal" /></Field>
        <Field label="Satış fiyatı"><In value={d.sale_price} onChange={set('sale_price')} inputMode="decimal" /></Field>
        <Field label="Para birimi"><Sel value={d.currency} onChange={set('currency')} options={CUR} /></Field>
        <Field label="Asgari stok" hint="Altına düşünce planlamada görünür."><In value={d.min_qty} onChange={set('min_qty')} inputMode="decimal" /></Field>
        <Field label="Sipariş miktarı" hint="Eksik çıkınca en az bu kadar önerilir."><In value={d.reorder_qty} onChange={set('reorder_qty')} inputMode="decimal" /></Field>
        <Field label="Temin süresi (gün)"><In value={d.lead_days} onChange={set('lead_days')} inputMode="numeric" /></Field>
        <Field label="Varsayılan depo"><Sel value={d.warehouse_id} onChange={set('warehouse_id')} options={[['', '—'], ...(wh.data?.warehouses ?? []).map(z => [z.id, z.name] as [string, string])]} /></Field>
        <Field label="Barkod"><In value={d.barcode} onChange={set('barcode')} /></Field>
        <Field label="Durum"><Sel value={d.active ? '1' : '0'} onChange={v => setD(z => ({ ...z, active: v === '1' }))} options={[['1', 'Kullanımda'], ['0', 'Pasif']]} /></Field>
        <Field label="Notlar" span={3}><Area value={d.notes} onChange={set('notes')} rows={2} /></Field>
      </Grid>
      <div style={{ marginTop: 12 }}><ErrorNote text={err} /></div>
      {card && x && <>
        <SectionTitle>Depodaki yeri</SectionTitle>
        {x.levels.length ? x.levels.map(l => <div key={l.warehouse_id + l.location_id} style={{ display: 'flex', gap: 10, fontSize: 12.5, padding: '4px 0' }}><span style={{ flex: 1 }}>{l.warehouse_name}{l.location_code ? ` · ${l.location_code}` : ' · adressiz'}</span><b style={R}>{q(l.qty, l.unit)}</b></div>)
          : <div style={{ fontSize: 12, color: C.mute }}>Stokta yok.</div>}
        <SectionTitle>Bağlı olduğu kayıtlar</SectionTitle>
        {x.links.length || x.in_sets.length ? <>
          {x.links.map(l => <div key={l.id} style={{ display: 'flex', gap: 10, fontSize: 12.5, padding: '4px 0' }}><Badge fg={C.body} bg={C.well}>{LINK_LABEL[l.kind]}</Badge><span style={{ flex: 1, minWidth: 0 }}>{l.ref_name || l.ref_id}{l.variant ? ` · ${variantTxt(l.variant)}` : ''}</span>{l.mode !== 'sheets' && <span style={{ color: C.mute }}>× {fmtNum(l.qty)}</span>}</div>)}
          {x.in_sets.map(z => <div key={z.id} style={{ display: 'flex', gap: 10, fontSize: 12.5, padding: '4px 0' }}><Badge fg={C.body} bg={C.well}>Takım</Badge><span style={{ flex: 1 }}>{z.code} · {z.name}</span><span style={{ color: C.mute }}>× {fmtNum(z.qty)}</span></div>)}
        </> : <div style={{ fontSize: 12, color: C.mute }}>Çizim programında henüz bir kayda bağlanmamış. Menteşe, ray, malzeme gibi kayıtların düzenleyicisindeki “Stock” bölümünden bağlanır.</div>}
        <SectionTitle>Son hareketler</SectionTitle>
        {x.moves.length ? x.moves.slice(0, 12).map(m => <div key={m.id} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12.5, padding: '4px 0' }}>
          <Badge {...MOVE[m.type]}>{MOVE[m.type]?.label ?? m.type}</Badge><span style={{ flex: 1, minWidth: 0, color: C.mute, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fmtDateTime(m.at)}{m.note ? ` · ${m.note}` : ''}</span><b style={R}>{m.type === 'cikis' ? '−' : m.type === 'giris' ? '+' : ''}{q(m.qty, m.unit)}</b></div>)
          : <div style={{ fontSize: 12, color: C.mute }}>Hareket yok.</div>}
      </>}
      {sub !== null && <CardForm card={null} seed={{ name: sub }} onClose={() => setSub(null)} onSaved={c => setParts(l => [...l, { part_id: c.id, qty: 1, code: c.code, name: c.name, unit: c.unit }])} />}
    </Drawer>);
};

/** KÜTÜPHANEDEN KART AÇ: programdaki menteşe, ray, askı borusu, LED … kayıtlarından kartı olmayanlara stok kartı açar ve bağlar. Bağlı olana dokunmaz, yeniden
 *  çalıştırılabilir. Listeyi çizim programı verir (CadApp.readStockables; ilk açılışta program yüklenir). */
const LibraryCards: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { cards, links, loaded } = useStock();
  const lib = useLoad<StockHead[]>(() => import('../cad/CadApp').then(m => m.readStockables()));
  const [off, setOff] = useState<Record<string, boolean>>({}), [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [drop, setDrop] = useState<StockHead | null>(null);
  const linked = useMemo(() => new Set(links.map(l => `${l.kind}|${l.ref_id}`)), [links]);
  const rows = useMemo(() => (lib.data ?? []).map(h => { const todo = h.refs.filter(r => !linked.has(`${r.kind}|${r.ref_id}`)); return { h, todo, n: todo.reduce((a, r) => a + r.cards.length, 0), opened: cards.filter(c => c.group_name === h.name).length }; }), [lib.data, linked, cards]);
  const on = (h: StockHead) => !(off[h.id] ?? !h.on), pick = rows.filter(r => on(r.h) && r.todo.length), refs: LibraryRef[] = pick.flatMap(r => r.todo), total = pick.reduce((a, r) => a + r.n, 0);
  const run = async () => {
    setErr(null); setBusy('Kartlar açılıyor…');
    try { const r = await openLibraryCards(refs, d => setBusy(`Kartlar açılıyor… ${d} / ${refs.length}`)); toast(`${fmtNum(r.cards)} stok kartı açıldı ve bağlandı`); } catch (e) { setErr(errText(e)); } finally { setBusy(null); }
  };
  const groups = [...new Set(rows.map(r => r.h.group))];
  return (
    <Drawer title="Kütüphaneden kart aç" sub="Çizim programındaki aksesuarlara stok kartı açar ve bağlar" width={620} onClose={onClose}
      footer={<><span style={{ flex: 1, fontSize: 12, color: C.mute }}>{busy}</span><Btn tone="ghost" onClick={onClose} disabled={!!busy}>Kapat</Btn><Btn tone="primary" icon={<Check size={14} />} onClick={run} disabled={!!busy || !loaded || !total}>{total ? `${fmtNum(total)} kart aç` : 'Açılacak kart yok'}</Btn></>}>
      <div style={{ fontSize: 12.5, color: C.body, lineHeight: 1.5, margin: '14px 0 4px' }}>Kod, üreticinin kodudur; yoksa addan verilir. Rayda her boya ayrı kart açılır. Askı borusu ve LED metreyle sayılır. Kartı olan kayda dokunulmaz.</div>
      {lib.loading && !lib.data ? <Loading text="Kütüphane yükleniyor…" /> : lib.error ? <ErrorNote text={lib.error} /> : groups.map(g => (
        <div key={g}><SectionTitle>{g}</SectionTitle>
          {rows.filter(r => r.h.group === g).map(({ h, todo, n, opened }) => (
            <label key={h.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 2px', borderBottom: `1px solid ${C.lineSoft}`, fontSize: 12.5, cursor: todo.length ? 'pointer' : 'default' }} data-lib-head={h.id}>
              <input type="checkbox" checked={todo.length > 0 && on(h)} disabled={!todo.length || !!busy} onChange={() => setOff(o => ({ ...o, [h.id]: on(h) }))} />
              <b style={{ flex: 1, color: C.text }}>{h.name}</b>
              <span style={{ color: C.mute }}>{fmtNum(h.refs.length)} kayıt</span>
              <span style={{ width: 118, textAlign: 'right', color: todo.length ? C.accent : C.ok, fontWeight: 600 }}>{todo.length ? `${fmtNum(n)} kart açılacak` : 'hepsi bağlı'}</span>
              <span style={{ width: 66, textAlign: 'right' }}>{opened > 0 && <Btn small tone="ghost" disabled={!!busy} title="Kütüphaneden açılıp kullanılmamış kartları kaldır" onClick={e => { e.preventDefault(); setDrop(h); }}>Kaldır</Btn>}</span>
            </label>))}
        </div>))}
      <div style={{ marginTop: 12 }}><ErrorNote text={err} /></div>
      {drop && <Confirm title="Kullanılmayan kartlar kaldırılsın mı?" danger yes="Kaldır" text={<><b>{drop.name}</b> başlığında kütüphaneden açılmış, hareketi, siparişi ya da değişikliği olmayan kartlar ve bağlantıları silinecek.</>}
        onYes={async () => { const n = await dropLibraryCards(drop.name); toast(`${fmtNum(n)} kart kaldırıldı`); }} onClose={() => setDrop(null)} />}
    </Drawer>);
};
const CARD_PAGE = 150;
const StockCards: React.FC = () => {
  const { cards, loaded, loading, error } = useStock();
  useEffect(() => { void loadStock(true); }, []);
  const [text, setText] = useState(''), [kind, setKind] = useState<'all' | 'low' | StockKind>('all'), [edit, setEdit] = useState<StockCard | 'new' | 'set' | null>(null), [del, setDel] = useState<StockCard | null>(null), [move, setMove] = useState<StockCard | null>(null), [lib, setLib] = useState(false), [group, setGroup] = useState(''), [page, setPage] = useState(1);
  const groups = useMemo(() => [...new Set(cards.map(c => c.group_name).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b, 'tr')), [cards]);
  useEffect(() => { setPage(1); }, [text, kind, group]);
  const low = (c: StockCard) => c.min_qty > 0 && c.on_hand < c.min_qty;
  const list = useMemo(() => cards.filter(c => (kind === 'all' || (kind === 'low' ? low(c) : c.kind === kind)) && (!group || c.group_name === group) && matches(text, c.code, c.name, c.brand, c.group_name, c.supplier_name, c.supplier_code, c.barcode)), [cards, text, kind, group]);
  const nLow = cards.filter(low).length;
  return <>
    <PageHead title="Stok Kartları" sub="Satın aldığınız ve stokta tuttuğunuz her kalem: plaka, kenar bandı, aksesuar, hırdavat ve takımlar. Çizim programındaki kayıtlar bu kartlara bağlanır.">
      <SearchBox value={text} onChange={setText} placeholder="Kod, ad, marka, tedarikçi…" />
      <Btn icon={<BookOpen size={14} />} onClick={() => setLib(true)}>Kütüphaneden kart aç</Btn>
      <Btn icon={<Boxes size={14} />} onClick={() => setEdit('set')}>Yeni takım</Btn>
      <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni stok kartı</Btn>
    </PageHead>
    <div style={{ marginBottom: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>{groups.length > 1 && <Sel value={group} onChange={setGroup} options={[['', 'Bütün gruplar'], ...groups.map(g => [g, g] as [string, string])]} style={{ width: 170, height: 28, fontSize: 12 }} />}<Chips value={kind} onChange={setKind} options={[['all', `Tümü ${cards.length}`], ...(nLow ? [['low', `Asgari altı ${nLow}`] as ['low', string]] : []), ...CARD_KINDS.filter(k => cards.some(c => c.kind === k)).map(k => [k, CARD_KIND[k]] as [StockKind, string])]} /></div>
    <ErrorNote text={error} />
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {!loaded && loading ? <Loading /> : !list.length ? <Empty icon={<Boxes size={26} />} title={cards.length ? 'Eşleşen stok kartı yok' : 'Henüz stok kartı yok'}
        text={cards.length ? undefined : 'İlk kartınızı açın. Kartları çizim programında menteşe, ray, malzeme gibi kayıtlara bağlayınca işlerin ihtiyacı kendiliğinden çıkar.'} action={!cards.length && <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni stok kartı</Btn>} /> : (
        <Table head={['Kod', 'Ad', 'Tür', ['Eldeki', 'r'], ['Yoldaki', 'r'], ['Asgari', 'r'], ['Alış', 'r'], 'Tedarikçi', ['Bağlı', 'r'], '']}>
          {list.slice(0, page * CARD_PAGE).map(c => (
            <tr key={c.id} className="erp-row" style={{ cursor: 'pointer', opacity: c.active ? 1 : 0.55 }} onClick={() => setEdit(c)} data-card-row={c.code}>
              <td style={{ ...TD, fontWeight: 650, color: C.text, minWidth: 96, maxWidth: 190, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' }}>{c.code}</td>
              <td style={{ ...TD, minWidth: 220 }}><div style={{ fontWeight: 600, color: C.text }}>{c.name}</div><div style={{ fontSize: 11.5, color: C.faint }}>{[c.brand, c.group_name, sheetTxt(c), c.is_set ? `${c.part_count} alt parça` : null, c.active ? null : 'pasif'].filter(Boolean).join(' · ') || '—'}</div></td>
              <td style={{ ...TD, whiteSpace: 'nowrap' }}>{CARD_KIND[c.kind] ?? c.kind}</td>
              <td style={{ ...TD, ...R, fontWeight: 650, color: low(c) ? C.bad : C.text }}>{q(c.on_hand, c.unit)}</td>
              <td style={{ ...TD, ...R }}>{c.incoming ? fmtNum(c.incoming) : '—'}</td>
              <td style={{ ...TD, ...R }}>{c.min_qty ? fmtNum(c.min_qty) : '—'}</td>
              <td style={{ ...TD, ...R }}>{money(c.buy_price, c.currency)}</td>
              <td style={TD}>{c.supplier_name ?? '—'}</td>
              <td style={{ ...TD, ...R }}>{c.link_count || '—'}</td>
              <td style={{ ...TD, textAlign: 'right', whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
                <Btn small tone="ghost" icon={<ArrowLeftRight size={13} />} onClick={() => setMove(c)}>Hareket</Btn>
                <Btn small tone="ghost" aria-label="Düzenle" icon={<PencilLine size={13} />} onClick={() => setEdit(c)} />
                <Btn small tone="ghost" aria-label="Sil" icon={<Trash2 size={13} />} onClick={() => setDel(c)} />
              </td>
            </tr>))}
        </Table>)}
    </Card>
    {list.length > page * CARD_PAGE && <div style={{ textAlign: 'center', marginTop: 12 }}><Btn onClick={() => setPage(p => p + 1)}>Daha fazla göster ({fmtNum(list.length - page * CARD_PAGE)})</Btn></div>}
    {lib && <LibraryCards onClose={() => setLib(false)} />}
    {edit && <CardForm card={typeof edit === 'string' ? null : edit} seed={edit === 'set' ? { kind: 'takim', is_set: true, unit: 'takım' } : undefined} onClose={() => setEdit(null)} onSaved={() => void loadStock(true)} />}
    {move && <MoveForm card={move} onClose={() => setMove(null)} onSaved={() => void loadStock(true)} />}
    {del && <Confirm title="Stok kartı silinsin mi?" danger yes="Sil" text={<><b>{del.code} · {del.name}</b> silinecek ve bağlantıları kalkacak. Hareketi olan kart silinemez; onu pasife alın.</>}
      onYes={async () => { await api(`/stock/cards/${del.id}`, { method: 'DELETE' }); toast('Stok kartı silindi'); await loadStock(true); }} onClose={() => setDel(null)} />}
  </>;
};

/* ═════════════════════════════════════════════ STOK HAREKETİ ═════════════════════════════════════════════ */
type MoveType = 'giris' | 'cikis' | 'transfer' | 'sayim';
/** Giriş · Çıkış · Transfer · Sayım. Depo seçilmezse varsayılan depo; raf adresi isteğe bağlı. */
export const MoveForm: React.FC<{ card?: StockCard | null; type?: MoveType; from?: { warehouse_id: string; location_id: string }; onClose: () => void; onSaved: () => void }> = ({ card: card0, type: type0 = 'giris', from, onClose, onSaved }) => {
  const cards = useStock(st => st.cards);
  useEffect(() => { void loadStock(); }, []);
  const [type, setType] = useState<MoveType>(type0), [card, setCard] = useState<StockCard | null>(card0 ?? null), [qty, setQty] = useState(''), [price, setPrice] = useState(''), [note, setNote] = useState('');
  const [whId, setWhId] = useState(from?.warehouse_id ?? ''), [locId, setLocId] = useState(from?.location_id ?? ''), [toWh, setToWh] = useState(''), [toLoc, setToLoc] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [sub, setSub] = useState<string | null>(null);
  const wh = useLoad(() => api<{ warehouses: Wh[] }>('/warehouses'));
  const list = wh.data?.warehouses ?? [], srcWh = whId || list.find(w => w.is_default)?.id || list[0]?.id || '', dstWh = toWh || srcWh;
  const locs = useLoad(() => (srcWh ? api<{ locations: Loc[] }>(`/warehouses/${srcWh}/locations`) : Promise.resolve({ locations: [] as Loc[] })), [srcWh]);
  const toLocs = useLoad(() => (type === 'transfer' && dstWh ? api<{ locations: Loc[] }>(`/warehouses/${dstWh}/locations`) : Promise.resolve({ locations: [] as Loc[] })), [dstWh, type]);
  const locOpts = (l: Loc[] | undefined): Array<[string, string]> => [['', 'Adressiz (depoda)'], ...(l ?? []).map(z => [z.id, z.code] as [string, string])];
  const save = async () => {
    const n = numOf(qty);
    if (!card) { setErr('Stok kartı seçin.'); return; }
    if (n === null) { setErr('Miktar girin.'); return; }
    setBusy(true); setErr(null);
    try {
      await api('/stock/moves', { method: 'POST', body: { type, card_id: card.id, qty: n, warehouse_id: srcWh || undefined, location_id: locId || undefined, to_warehouse_id: type === 'transfer' ? dstWh : undefined, to_location_id: type === 'transfer' ? toLoc || undefined : undefined,
        unit_price: type === 'giris' ? numOf(price) : undefined, note: note.trim() || undefined } });
      toast(`${MOVE[type].label} kaydedildi`); onSaved(); onClose();
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Drawer title="Stok hareketi" sub={card ? `${card.code} · ${card.name} · eldeki ${q(card.on_hand, card.unit)}` : 'Giriş, çıkış, depolar arası transfer ya da sayım'} width={520} onClose={onClose}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn><Btn tone="primary" icon={<Check size={14} />} onClick={save} disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</Btn></>}>
      <div style={{ margin: '16px 0 4px' }}><Chips value={type} onChange={setType} options={[['giris', 'Giriş'], ['cikis', 'Çıkış'], ['transfer', 'Transfer'], ['sayim', 'Sayım']]} /></div>
      <SectionTitle>Kalem</SectionTitle>
      {card ? <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 11px', border: `1px solid ${C.line}`, borderRadius: 8, background: '#fff', fontSize: 12.5 }}>
        <b>{card.code}</b><span style={{ flex: 1, minWidth: 0 }}>{card.name}</span>{!card0 && <Btn small tone="ghost" onClick={() => setCard(null)}>Değiştir</Btn>}</div>
        : <CardPick cards={cards} onPick={setCard} onNew={setSub} />}
      <SectionTitle>{type === 'transfer' ? 'Nereden' : 'Nerede'}</SectionTitle>
      <Grid cols={2}>
        <Field label="Depo"><Sel value={srcWh} onChange={v => { setWhId(v); setLocId(''); }} options={list.length ? list.map(w => [w.id, w.name] as [string, string]) : [['', 'Ana Depo (kendiliğinden açılır)']]} /></Field>
        <Field label="Raf adresi"><Sel value={locId} onChange={setLocId} options={locOpts(locs.data?.locations)} /></Field>
      </Grid>
      {type === 'transfer' && <><SectionTitle>Nereye</SectionTitle>
        <Grid cols={2}>
          <Field label="Depo"><Sel value={dstWh} onChange={v => { setToWh(v); setToLoc(''); }} options={list.map(w => [w.id, w.name] as [string, string])} /></Field>
          <Field label="Raf adresi"><Sel value={toLoc} onChange={setToLoc} options={locOpts(toLocs.data?.locations)} /></Field>
        </Grid></>}
      <SectionTitle>Miktar</SectionTitle>
      <Grid cols={2}>
        <Field label={type === 'sayim' ? `Sayılan miktar${card ? ` (${card.unit})` : ''}` : `Miktar${card ? ` (${card.unit})` : ''}`} required hint={type === 'sayim' ? 'Bu adreste saydığınız miktar: stok buna eşitlenir.' : undefined}><In value={qty} onChange={setQty} inputMode="decimal" autoFocus={!!card} /></Field>
        {type === 'giris' && <Field label="Birim fiyat" hint="Girilirse kartın alış fiyatı güncellenir."><In value={price} onChange={setPrice} inputMode="decimal" /></Field>}
        <Field label="Açıklama" span={2}><In value={note} onChange={setNote} placeholder="İrsaliye no, neden…" /></Field>
      </Grid>
      <div style={{ marginTop: 12 }}><ErrorNote text={err} /></div>
      {sub !== null && <CardForm card={null} seed={{ name: sub }} onClose={() => setSub(null)} onSaved={setCard} />}
    </Drawer>);
};
const Moves: React.FC = () => {
  const [type, setType] = useState<'all' | MoveType>('all'), [text, setText] = useState(''), [form, setForm] = useState(false);
  const { data, loading, error, reload } = useLoad(() => api<{ moves: Move[] }>(`/stock/moves?limit=500${type === 'all' ? '' : `&type=${type}`}`), [type]);
  const list = useMemo(() => (data?.moves ?? []).filter(m => matches(text, m.code, m.name, m.note, m.user_name, m.warehouse_name, m.location_code)), [data, text]);
  return <>
    <PageHead title="Stok Hareketleri" sub="Giriş, çıkış, transfer ve sayım kayıtları. Mal kabul ve üretime çıkış buraya kendiliğinden yazılır.">
      <SearchBox value={text} onChange={setText} placeholder="Kod, ad, açıklama…" />
      <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setForm(true)}>Yeni hareket</Btn>
    </PageHead>
    <div style={{ marginBottom: 12 }}><Chips value={type} onChange={setType} options={[['all', 'Tümü'], ['giris', 'Giriş'], ['cikis', 'Çıkış'], ['transfer', 'Transfer'], ['sayim', 'Sayım']]} /></div>
    <ErrorNote text={error} />
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {loading && !data ? <Loading /> : !list.length ? <Empty icon={<ArrowLeftRight size={26} />} title="Hareket yok" text="İlk stok girişinizi yapın." action={<Btn tone="primary" icon={<Plus size={14} />} onClick={() => setForm(true)}>Yeni hareket</Btn>} /> : (
        <Table head={['Fiş', 'Tarih', 'Tür', 'Kalem', ['Miktar', 'r'], 'Yer', 'Açıklama', 'Kullanıcı']}>
          {list.map(m => (
            <tr key={m.id} className="erp-row">
              <td style={{ ...TD, color: C.mute, fontVariantNumeric: 'tabular-nums' }}>{m.no}</td>
              <td style={{ ...TD, whiteSpace: 'nowrap' }}>{fmtDateTime(m.at)}</td>
              <td style={TD}><Badge {...MOVE[m.type]}>{MOVE[m.type]?.label ?? m.type}</Badge></td>
              <td style={TD}><b style={{ color: C.text }}>{m.code}</b> <span style={{ color: C.body }}>{m.name}</span></td>
              <td style={{ ...TD, ...R, fontWeight: 650 }}>{m.type === 'cikis' ? '−' : m.type === 'giris' || (m.type === 'sayim' && m.qty > 0) ? '+' : ''}{q(m.qty, m.unit)}</td>
              <td style={{ ...TD, whiteSpace: 'nowrap' }}>{m.warehouse_name}{m.location_code ? ` · ${m.location_code}` : ''}{m.type === 'transfer' ? ` → ${m.to_warehouse_name ?? ''}${m.to_location_code ? ` · ${m.to_location_code}` : ''}` : ''}</td>
              <td style={{ ...TD, color: C.mute }}>{m.note ?? '—'}</td>
              <td style={{ ...TD, color: C.mute, whiteSpace: 'nowrap' }}>{m.user_name ?? '—'}</td>
            </tr>))}
        </Table>)}
    </Card>
    {form && <MoveForm onClose={() => setForm(false)} onSaved={() => { reload(); void loadStock(true); }} />}
  </>;
};

/* ═════════════════════════════════════════════ DEPOLAR VE RAF PLANI ═════════════════════════════════════════════ */
const WhForm: React.FC<{ wh: Wh | null; onClose: () => void; onSaved: () => void }> = ({ wh, onClose, onSaved }) => {
  const [name, setName] = useState(wh?.name ?? ''), [code, setCode] = useState(wh?.code ?? ''), [address, setAddress] = useState(s(wh?.address)), [notes, setNotes] = useState(s(wh?.notes)), [def, setDef] = useState(wh?.is_default ?? false), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try { await api(wh ? `/warehouses/${wh.id}` : '/warehouses', { method: wh ? 'PATCH' : 'POST', body: { name, code: wh ? undefined : code || undefined, address, notes, ...(def && !wh?.is_default ? { is_default: true } : {}) } }); toast(wh ? 'Depo güncellendi' : 'Depo açıldı'); onSaved(); onClose(); }
    catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Drawer title={wh ? wh.name : 'Yeni depo'} sub="Stoğun durduğu yer: ana depo, şantiye, araç, fason…" width={460} onClose={onClose}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn><Btn tone="primary" icon={<Check size={14} />} onClick={save} disabled={busy}>Kaydet</Btn></>}>
      <div style={{ height: 14 }} />
      <Grid cols={2}>
        <Field label="Depo adı" required span={2}><In value={name} onChange={setName} autoFocus /></Field>
        {!wh && <Field label="Kod" hint="Boşsa sıradaki kod verilir."><In value={code} onChange={setCode} placeholder="D-0001" /></Field>}
        <Field label="Varsayılan"><Sel value={def ? '1' : '0'} onChange={v => setDef(v === '1')} options={[['0', 'Hayır'], ['1', 'Evet — depo seçilmeyen işler buraya']]} disabled={wh?.is_default} /></Field>
        <Field label="Adres" span={2}><In value={address} onChange={setAddress} /></Field>
        <Field label="Notlar" span={2}><Area value={notes} onChange={setNotes} rows={2} /></Field>
      </Grid>
      <div style={{ marginTop: 12 }}><ErrorNote text={err} /></div>
    </Drawer>);
};
/** Raf adresinin içi: o adresteki stok + tür / kapasite / not. */
const LocDrawer: React.FC<{ loc: Loc; wh: Wh; onClose: () => void; onChanged: () => void }> = ({ loc, wh, onClose, onChanged }) => {
  const lv = useLoad(() => api<{ levels: Level[] }>(`/stock/levels?warehouse_id=${wh.id}&location_id=${loc.id}`), [loc.id]);
  const [kind, setKind] = useState(loc.kind), [cap, setCap] = useState(s(loc.capacity)), [notes, setNotes] = useState(s(loc.notes)), [move, setMove] = useState<MoveType | null>(null), [del, setDel] = useState(false);
  const save = async () => { try { await api(`/locations/${loc.id}`, { method: 'PATCH', body: { kind, capacity: cap, notes } }); toast('Adres güncellendi'); onChanged(); onClose(); } catch (e) { toast(errText(e), 'err'); } };
  return (
    <Drawer title={`${loc.code}`} sub={`${wh.name} · ${LOC_KIND[loc.kind] ?? loc.kind}`} width={480} onClose={onClose}
      footer={<><Btn tone="danger" icon={<Trash2 size={13} />} onClick={() => setDel(true)}>Adresi sil</Btn><span style={{ flex: 1 }} /><Btn tone="primary" icon={<Check size={14} />} onClick={save}>Kaydet</Btn></>}>
      <SectionTitle>Bu adresteki stok</SectionTitle>
      {lv.loading && !lv.data ? <Loading /> : lv.data?.levels.length ? lv.data.levels.map(l => (
        <div key={l.card_id} style={{ display: 'flex', gap: 10, fontSize: 12.5, padding: '5px 0', borderBottom: `1px solid ${C.lineSoft}` }}><b>{l.code}</b><span style={{ flex: 1, minWidth: 0 }}>{l.name}</span><b style={R}>{q(l.qty, l.unit)}</b></div>))
        : <div style={{ fontSize: 12, color: C.mute }}>Bu adres boş.</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}><Btn icon={<PackagePlus size={13} />} onClick={() => setMove('giris')}>Buraya giriş</Btn><Btn icon={<ArrowLeftRight size={13} />} onClick={() => setMove('transfer')}>Buradan transfer</Btn><Btn icon={<ClipboardList size={13} />} onClick={() => setMove('sayim')}>Sayım</Btn></div>
      <SectionTitle>Adres</SectionTitle>
      <Grid cols={2}>
        <Field label="Tür"><Sel value={kind} onChange={setKind} options={Object.entries(LOC_KIND)} /></Field>
        <Field label="Kapasite" hint="Bilgi amaçlı (ör. plaka adedi)."><In value={cap} onChange={setCap} inputMode="decimal" /></Field>
        <Field label="Not" span={2}><In value={notes} onChange={setNotes} placeholder="Ağır yük, üst kat, forklift gerekir…" /></Field>
      </Grid>
      {move && <MoveForm type={move} from={{ warehouse_id: wh.id, location_id: loc.id }} onClose={() => setMove(null)} onSaved={() => { lv.reload(); onChanged(); void loadStock(true); }} />}
      {del && <Confirm title="Raf adresi silinsin mi?" danger yes="Sil" text={<><b>{loc.code}</b> silinecek. İçinde stok olan adres silinemez.</>} onYes={async () => { await api(`/locations/${loc.id}`, { method: 'DELETE' }); toast('Adres silindi'); onChanged(); onClose(); }} onClose={() => setDel(false)} />}
    </Drawer>);
};
const Warehouses: React.FC = () => {
  const whs = useLoad(() => api<{ warehouses: Wh[] }>('/warehouses'));
  const list = whs.data?.warehouses ?? [];
  const [sel, setSel] = useState<string | null>(null), [form, setForm] = useState<Wh | 'new' | null>(null), [del, setDel] = useState<Wh | null>(null), [loc, setLoc] = useState<Loc | null>(null);
  const cur = list.find(w => w.id === sel) ?? list[0] ?? null;
  const locs = useLoad(() => (cur ? api<{ locations: Loc[]; loose: number }>(`/warehouses/${cur.id}/locations`) : Promise.resolve({ locations: [] as Loc[], loose: 0 })), [cur?.id]);
  const [aisles, setAisles] = useState('A, B, C'), [racks, setRacks] = useState('6'), [levels, setLevels] = useState('4'), [gKind, setGKind] = useState('raf'), [busy, setBusy] = useState(false);
  const generate = async () => {
    if (!cur) return; setBusy(true);
    try { const r = await api<{ created: number }>(`/warehouses/${cur.id}/locations`, { method: 'POST', body: { generate: { aisles, racks, levels, kind: gKind } } }); toast(r.created ? `${r.created} raf adresi açıldı` : 'Bu adresler zaten var'); locs.reload(); whs.reload(); }
    catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  // Plan: koridor → raf (sütun) → kat (alttan üste). Koridoru olmayan adresler "Diğer" satırında.
  const plan = useMemo(() => {
    const by = new Map<string, Map<number, Loc[]>>(), other: Loc[] = [];
    for (const l of locs.data?.locations ?? []) {
      if (!l.aisle || l.rack === null) { other.push(l); continue; }
      if (!by.has(l.aisle)) by.set(l.aisle, new Map());
      const a = by.get(l.aisle)!; if (!a.has(l.rack)) a.set(l.rack, []); a.get(l.rack)!.push(l);
    }
    return { aisles: [...by].sort((x, y) => x[0].localeCompare(y[0], 'tr')).map(([a, m]) => ({ a, racks: [...m].sort((x, y) => x[0] - y[0]).map(([r, ls]) => ({ r, cells: ls.sort((x, y) => (y.level ?? 0) - (x.level ?? 0)) })) })), other };
  }, [locs.data]);
  const cell = (l: Loc, label: string) => (
    <button key={l.id} type="button" onClick={() => setLoc(l)} title={`${l.code} · ${l.card_count ? `${l.card_count} kalem` : 'boş'}`} data-loc={l.code}
      style={{ width: 46, height: 24, borderRadius: 5, border: `1px solid ${l.card_count ? C.accentLine : C.line}`, background: l.card_count ? C.accentBg : '#fff', color: l.card_count ? C.accent : C.faint, fontSize: 10.5, fontWeight: 650, cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}>{label}</button>);
  return <>
    <PageHead title="Depolar ve Raf Planı" sub="Depolarınız ve içlerindeki raf adresleri (koridor · raf · kat). Dolu adresler turuncudur; adrese tıklayınca içindeki stok açılır.">
      <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setForm('new')}>Yeni depo</Btn>
    </PageHead>
    <ErrorNote text={whs.error} />
    {whs.loading && !whs.data ? <Loading /> : !list.length ? <Card><Empty icon={<WarehouseIcon size={26} />} title="Henüz depo yok" text="İlk stok girişinde “Ana Depo” kendiliğinden açılır; isterseniz şimdi kendiniz açın."
      action={<Btn tone="primary" icon={<Plus size={14} />} onClick={() => setForm('new')}>Yeni depo</Btn>} /></Card> : (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 280px) minmax(0, 1fr)', gap: 14, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {list.map(w => { const on = w.id === cur?.id; return (
            <div key={w.id} role="button" tabIndex={0} onClick={() => setSel(w.id)} onKeyDown={e => { if (e.key === 'Enter') setSel(w.id); }} data-wh={w.code}
              style={{ background: C.card, border: `1px solid ${on ? C.accentLine : C.line}`, boxShadow: on ? `0 0 0 2px ${C.accentBg}` : 'none', borderRadius: 11, padding: '11px 12px', cursor: 'pointer' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <WarehouseIcon size={14} style={{ color: on ? C.accent : C.mute }} /><b style={{ flex: 1, fontSize: 13, color: C.text }}>{w.name}</b>
                {w.is_default && <span title="Varsayılan depo" style={{ color: C.accent, display: 'inline-flex' }}><Star size={13} fill="currentColor" /></span>}
              </div>
              <div style={{ fontSize: 11.5, color: C.mute, marginTop: 4 }}>{w.code} · {w.location_count} adres · {w.card_count} kalem stokta</div>
              {on && <div style={{ display: 'flex', gap: 4, marginTop: 8 }} onClick={e => e.stopPropagation()}>
                <Btn small tone="ghost" icon={<PencilLine size={13} />} onClick={() => setForm(w)}>Düzenle</Btn>
                <Btn small tone="ghost" icon={<Trash2 size={13} />} onClick={() => setDel(w)}>Sil</Btn>
              </div>}
            </div>); })}
        </div>
        {cur && <Card>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ width: 150 }}><Field label="Koridorlar" hint="Virgülle: A, B, C"><In value={aisles} onChange={setAisles} /></Field></div>
            <div style={{ width: 92 }}><Field label="Raf sayısı" hint="Koridor başına"><In value={racks} onChange={setRacks} inputMode="numeric" /></Field></div>
            <div style={{ width: 92 }}><Field label="Kat sayısı" hint="Raf başına"><In value={levels} onChange={setLevels} inputMode="numeric" /></Field></div>
            <div style={{ width: 140 }}><Field label="Tür" hint="Adreslerin türü"><Sel value={gKind} onChange={setGKind} options={Object.entries(LOC_KIND)} /></Field></div>
            <div style={{ paddingBottom: 21 }}><Btn tone="primary" icon={<Plus size={14} />} onClick={generate} disabled={busy}>Raf adreslerini üret</Btn></div>
          </div>
          <SectionTitle>{cur.name} · raf planı</SectionTitle>
          {locs.loading && !locs.data ? <Loading /> : !locs.data?.locations.length ? <div style={{ fontSize: 12.5, color: C.mute, lineHeight: 1.5 }}>Bu depoda henüz raf adresi yok. Yukarıdan koridor, raf ve kat sayısını girip adresleri üretin (A-01-1 gibi). Adres açmadan da stok tutabilirsiniz: kalemler “adressiz” durur.</div> : <>
            {plan.aisles.map(({ a, racks: rs }) => (
              <div key={a} style={{ display: 'flex', gap: 10, alignItems: 'flex-end', marginBottom: 12 }} data-aisle={a}>
                <div style={{ width: 30, height: 30, borderRadius: 8, background: C.well, border: `1px solid ${C.line}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13, color: C.body, flexShrink: 0 }}>{a}</div>
                <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
                  {rs.map(({ r, cells }) => <div key={r} style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'center' }}>
                    {cells.map(l => cell(l, String(l.level ?? '')))}
                    <span style={{ fontSize: 10, color: C.faint, fontVariantNumeric: 'tabular-nums' }}>{String(r).padStart(2, '0')}</span>
                  </div>)}
                </div>
              </div>))}
            {plan.other.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>{plan.other.map(l => <span key={l.id}>{cell(l, l.code.slice(0, 6))}</span>)}</div>}
            <div style={{ fontSize: 11.5, color: C.mute, marginTop: 8 }}>{locs.data.locations.length} adres · {locs.data.locations.filter(l => l.card_count).length} dolu{locs.data.loose ? ` · ${locs.data.loose} kalem adressiz duruyor` : ''}</div>
          </>}
        </Card>}
      </div>)}
    {form && <WhForm wh={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={whs.reload} />}
    {loc && cur && <LocDrawer loc={loc} wh={cur} onClose={() => setLoc(null)} onChanged={() => { locs.reload(); whs.reload(); }} />}
    {del && <Confirm title="Depo silinsin mi?" danger yes="Sil" text={<><b>{del.name}</b> ve raf adresleri silinecek. Stoğu ya da hareketi olan depo silinemez.</>}
      onYes={async () => { await api(`/warehouses/${del.id}`, { method: 'DELETE' }); toast('Depo silindi'); setSel(null); whs.reload(); }} onClose={() => setDel(null)} />}
  </>;
};
const Levels: React.FC = () => {
  const whs = useLoad(() => api<{ warehouses: Wh[] }>('/warehouses'));
  const [whId, setWhId] = useState(''), [text, setText] = useState(''), [move, setMove] = useState<{ l: Level; type: MoveType } | null>(null);
  const { data, loading, error, reload } = useLoad(() => api<{ levels: Level[] }>(`/stock/levels${whId ? `?warehouse_id=${whId}` : ''}`), [whId]);
  const cards = useStock(st => st.cards);
  useEffect(() => { void loadStock(); }, []);
  const list = useMemo(() => (data?.levels ?? []).filter(l => matches(text, l.code, l.name, l.location_code, l.warehouse_name)), [data, text]);
  return <>
    <PageHead title="Stok Durumu" sub="Hangi kalem hangi depoda, hangi raf adresinde, ne kadar. Sayım ve transfer satırdan yapılır.">
      <Sel value={whId} onChange={setWhId} options={[['', 'Bütün depolar'], ...(whs.data?.warehouses ?? []).map(w => [w.id, w.name] as [string, string])]} style={{ width: 180 }} />
      <SearchBox value={text} onChange={setText} placeholder="Kod, ad, raf…" />
    </PageHead>
    <ErrorNote text={error} />
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {loading && !data ? <Loading /> : !list.length ? <Empty icon={<Boxes size={26} />} title="Stokta kalem yok" text="Stok girişi ya da mal kabul yapınca kalemler burada görünür." /> : (
        <Table head={['Kod', 'Ad', 'Depo', 'Raf adresi', ['Miktar', 'r'], '']}>
          {list.map(l => (
            <tr key={l.card_id + l.warehouse_id + l.location_id} className="erp-row">
              <td style={{ ...TD, fontWeight: 650, color: C.text, whiteSpace: 'nowrap' }}>{l.code}</td><td style={TD}>{l.name}</td><td style={TD}>{l.warehouse_name}</td>
              <td style={TD}>{l.location_code ?? <span style={{ color: C.faint }}>adressiz</span>}</td>
              <td style={{ ...TD, ...R, fontWeight: 650, color: l.qty < 0 ? C.bad : C.text }}>{q(l.qty, l.unit)}</td>
              <td style={{ ...TD, textAlign: 'right', whiteSpace: 'nowrap' }}>
                <Btn small tone="ghost" icon={<ArrowLeftRight size={13} />} onClick={() => setMove({ l, type: 'transfer' })}>Transfer</Btn>
                <Btn small tone="ghost" icon={<ClipboardList size={13} />} onClick={() => setMove({ l, type: 'sayim' })}>Sayım</Btn>
              </td>
            </tr>))}
        </Table>)}
    </Card>
    {move && <MoveForm card={cards.find(c => c.id === move.l.card_id) ?? null} type={move.type} from={{ warehouse_id: move.l.warehouse_id, location_id: move.l.location_id }} onClose={() => setMove(null)} onSaved={() => { reload(); void loadStock(true); }} />}
  </>;
};

/* ═════════════════════════════════════════════ TEDARİKÇİLER ═════════════════════════════════════════════ */
type SupDraft = Record<'code' | 'name' | 'contact_name' | 'phone' | 'email' | 'tax_office' | 'tax_no' | 'address' | 'city' | 'payment_terms' | 'currency' | 'lead_days' | 'notes', string>;
const SupplierForm: React.FC<{ sup: Supplier | null; onClose: () => void; onSaved: () => void }> = ({ sup, onClose, onSaved }) => {
  const [d, setD] = useState<SupDraft>({ code: sup?.code ?? '', name: sup?.name ?? '', contact_name: s(sup?.contact_name), phone: s(sup?.phone), email: s(sup?.email), tax_office: s(sup?.tax_office), tax_no: s(sup?.tax_no), address: s(sup?.address), city: s(sup?.city),
    payment_terms: s(sup?.payment_terms), currency: s(sup?.currency), lead_days: s(sup?.lead_days), notes: s(sup?.notes) });
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), set = (k: keyof SupDraft) => (v: string) => setD(x => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true); setErr(null);
    try { const { code, ...rest } = d; await api(sup ? `/suppliers/${sup.id}` : '/suppliers', { method: sup ? 'PATCH' : 'POST', body: sup ? rest : { ...rest, code: code || undefined } }); toast(sup ? 'Tedarikçi güncellendi' : 'Tedarikçi kaydedildi'); onSaved(); onClose(); }
    catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Drawer title={sup ? sup.name : 'Yeni tedarikçi'} sub="Malzeme ve aksesuar aldığınız firma" width={540} onClose={onClose}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn><Btn tone="primary" icon={<Check size={14} />} onClick={save} disabled={busy}>Kaydet</Btn></>}>
      <div style={{ height: 14 }} />
      <Grid cols={2}>
        <Field label="Ad / unvan" required span={2}><In value={d.name} onChange={set('name')} autoFocus /></Field>
        {!sup && <Field label="Kod" hint="Boşsa sıradaki kod verilir."><In value={d.code} onChange={set('code')} placeholder="T-0001" /></Field>}
        <Field label="Yetkili"><In value={d.contact_name} onChange={set('contact_name')} /></Field>
        <Field label="Telefon"><In value={d.phone} onChange={set('phone')} /></Field>
        <Field label="E-posta"><In value={d.email} onChange={set('email')} /></Field>
        <Field label="Vergi dairesi"><In value={d.tax_office} onChange={set('tax_office')} /></Field>
        <Field label="Vergi no"><In value={d.tax_no} onChange={set('tax_no')} /></Field>
        <Field label="Adres" span={2}><In value={d.address} onChange={set('address')} /></Field>
        <Field label="İl"><In value={d.city} onChange={set('city')} /></Field>
        <Field label="Ödeme koşulu"><In value={d.payment_terms} onChange={set('payment_terms')} placeholder="30 gün vadeli…" /></Field>
        <Field label="Para birimi"><Sel value={d.currency} onChange={set('currency')} options={CUR} /></Field>
        <Field label="Temin süresi (gün)" hint="Siparişin termin tarihi bundan hesaplanır."><In value={d.lead_days} onChange={set('lead_days')} inputMode="numeric" /></Field>
        <Field label="Notlar" span={2}><Area value={d.notes} onChange={set('notes')} rows={2} /></Field>
      </Grid>
      <div style={{ marginTop: 12 }}><ErrorNote text={err} /></div>
    </Drawer>);
};
const Suppliers: React.FC = () => {
  const { data, loading, error, reload } = useLoad(() => api<{ suppliers: Supplier[] }>('/suppliers'));
  const [text, setText] = useState(''), [edit, setEdit] = useState<Supplier | 'new' | null>(null), [del, setDel] = useState<Supplier | null>(null);
  const list = useMemo(() => (data?.suppliers ?? []).filter(x => matches(text, x.name, x.code, x.contact_name, x.phone, x.city)), [data, text]);
  return <>
    <PageHead title="Tedarikçiler" sub="Stok kartları ve satın alma siparişleri bu kayıtlara bağlanır.">
      <SearchBox value={text} onChange={setText} placeholder="Ad, kod, telefon…" />
      <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni tedarikçi</Btn>
    </PageHead>
    <ErrorNote text={error} />
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {loading && !data ? <Loading /> : !list.length ? <Empty icon={<Truck size={26} />} title="Henüz tedarikçi yok" action={<Btn tone="primary" icon={<Plus size={14} />} onClick={() => setEdit('new')}>Yeni tedarikçi</Btn>} /> : (
        <Table head={['Kod', 'Ad / unvan', 'Yetkili', 'Telefon', 'İl', ['Temin (gün)', 'r'], ['Kart', 'r'], ['Sipariş', 'r'], '']}>
          {list.map(x => (
            <tr key={x.id} className="erp-row" style={{ cursor: 'pointer' }} onClick={() => setEdit(x)}>
              <td style={{ ...TD, color: C.mute, whiteSpace: 'nowrap' }}>{x.code}</td><td style={{ ...TD, fontWeight: 600, color: C.text }}>{x.name}</td><td style={TD}>{x.contact_name ?? '—'}</td><td style={{ ...TD, whiteSpace: 'nowrap' }}>{x.phone ?? '—'}</td><td style={TD}>{x.city ?? '—'}</td>
              <td style={{ ...TD, ...R }}>{x.lead_days ?? '—'}</td><td style={{ ...TD, ...R }}>{x.card_count}</td><td style={{ ...TD, ...R }}>{x.purchase_count}</td>
              <td style={{ ...TD, textAlign: 'right' }} onClick={e => e.stopPropagation()}><Btn small tone="ghost" aria-label="Sil" icon={<Trash2 size={13} />} onClick={() => setDel(x)} /></td>
            </tr>))}
        </Table>)}
    </Card>
    {edit && <SupplierForm sup={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={reload} />}
    {del && <Confirm title="Tedarikçi silinsin mi?" danger yes="Sil" text={<><b>{del.name}</b> silinecek. Satın alma siparişi olan tedarikçi silinemez.</>} onYes={async () => { await api(`/suppliers/${del.id}`, { method: 'DELETE' }); toast('Tedarikçi silindi'); reload(); }} onClose={() => setDel(null)} />}
  </>;
};

/* ═════════════════════════════════════════════ SATIN ALMA ═════════════════════════════════════════════ */
interface PDraftLine { card_id: string; code: string; name: string; unit: string; qty: string; price: string }
/** Sipariş: taslakken satırlar düzenlenir; "Siparişi ver" → yolda sayılır; "Mal kabul" → stok girişi (kısmi olabilir). */
const PurchaseForm: React.FC<{ id: string | null; onClose: () => void; onSaved: () => void }> = ({ id, onClose, onSaved }) => {
  const cards = useStock(st => st.cards);
  useEffect(() => { void loadStock(); }, []);
  const det = useLoad<{ purchase: Purchase; lines: PLine[] } | null>(() => (id ? api<{ purchase: Purchase; lines: PLine[] }>(`/purchases/${id}`) : Promise.resolve(null)), [id]);
  const sup = useLoad(() => api<{ suppliers: Supplier[] }>('/suppliers')), wh = useLoad(() => api<{ warehouses: Wh[] }>('/warehouses'));
  const [supId, setSupId] = useState(''), [whId, setWhId] = useState(''), [due, setDue] = useState(''), [cur, setCur] = useState(''), [notes, setNotes] = useState(''), [lines, setLines] = useState<PDraftLine[]>([]);
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [recv, setRecv] = useState<Record<string, string> | null>(null), [sub, setSub] = useState<string | null>(null);
  const p = det.data?.purchase ?? null, got = (p?.qty_received ?? 0) > 0, locked = !!p && (got || p.status === 'iptal' || p.status === 'teslim');
  useEffect(() => {
    const x = det.data; if (!x) return;
    setSupId(s(x.purchase.supplier_id)); setWhId(s(x.purchase.warehouse_id)); setDue(s(x.purchase.due_date)); setCur(s(x.purchase.currency)); setNotes(s(x.purchase.notes));
    setLines(x.lines.map(l => ({ card_id: l.card_id, code: l.code, name: l.name, unit: l.unit, qty: s(l.qty), price: s(l.unit_price) })));
  }, [det.data]);
  const addLine = (c: StockCard) => setLines(l => (l.some(z => z.card_id === c.id) ? l : [...l, { card_id: c.id, code: c.code, name: c.name, unit: c.unit, qty: c.reorder_qty ? s(c.reorder_qty) : '1', price: s(c.buy_price) }]));
  const total = lines.reduce((a, l) => a + (numOf(l.qty) ?? 0) * (numOf(l.price) ?? 0), 0);
  const run = async (job: () => Promise<unknown>, done: string, close = true) => { setBusy(true); setErr(null); try { await job(); toast(done); onSaved(); void loadStock(true); if (close) onClose(); else { det.reload(); setRecv(null); } } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const head = () => ({ supplier_id: supId || null, warehouse_id: whId || null, due_date: due || null, currency: cur || null, notes });
  const body = () => ({ ...head(), lines: lines.map(l => ({ card_id: l.card_id, qty: numOf(l.qty) ?? 0, unit_price: numOf(l.price) })) });
  const save = (status?: string) => run(() => (id ? api(`/purchases/${id}`, { method: 'PATCH', body: { ...(locked ? head() : body()), ...(status ? { status } : {}) } }) : api('/purchases', { method: 'POST', body: { ...body(), ...(status ? { status } : {}) } })), status === 'siparis' ? 'Sipariş verildi' : status === 'iptal' ? 'Sipariş iptal edildi' : 'Sipariş kaydedildi');
  const receive = () => run(() => api(`/purchases/${id}/receive`, { method: 'POST', body: { warehouse_id: whId || undefined, lines: det.data!.lines.map(l => ({ line_id: l.id, qty: numOf(recv![l.id] ?? '') ?? 0 })) } }), 'Mal kabul yapıldı: stok girişi yazıldı', false);
  const skip = useMemo(() => new Set(lines.map(l => l.card_id)), [lines]);
  return (
    <Drawer title={p ? `Satın alma #${p.no}` : 'Yeni satın alma siparişi'} sub={p ? `${p.supplier_name ?? 'Tedarikçi seçilmedi'} · ${PO[p.status]?.label ?? p.status}` : 'Tedarikçiye verilecek sipariş'} width={680} onClose={onClose}
      footer={recv ? <><Btn tone="ghost" onClick={() => setRecv(null)} disabled={busy}>Geri</Btn><Btn tone="primary" icon={<PackagePlus size={14} />} onClick={receive} disabled={busy}>Stoğa al</Btn></> : <>
        {p && !got && p.status !== 'iptal' && <Btn tone="danger" onClick={() => save('iptal')} disabled={busy}>İptal et</Btn>}
        <span style={{ flex: 1 }} />
        <Btn tone={p && p.status !== 'taslak' ? 'primary' : 'plain'} onClick={() => save()} disabled={busy}>Kaydet</Btn>
        {(!p || p.status === 'taslak') && <Btn tone="primary" icon={<ShoppingCart size={14} />} onClick={() => save('siparis')} disabled={busy || !lines.length}>Siparişi ver</Btn>}
        {p && (p.status === 'siparis' || p.status === 'kismi') && <Btn tone="primary" icon={<PackagePlus size={14} />} disabled={busy} onClick={() => setRecv(Object.fromEntries(det.data!.lines.map(l => [l.id, s(Math.max(0, Math.round((l.qty - l.received) * 1000) / 1000))])))}>Mal kabul</Btn>}
      </>}>
      {id && det.loading && !det.data ? <Loading /> : recv && det.data ? <>
        <SectionTitle>Mal kabul · gelen miktarlar</SectionTitle>
        <div style={{ fontSize: 12, color: C.mute, marginBottom: 10 }}>Gelen miktarı yazın (eksik geldiyse az yazın: kalan sonra alınır). Stok {wh.data?.warehouses.find(w => w.id === whId)?.name ?? 'varsayılan depo'}ya girer; kartın varsayılan rafı varsa oraya.</div>
        {det.data.lines.map(l => (
          <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: `1px solid ${C.lineSoft}`, fontSize: 12.5 }}>
            <b style={{ whiteSpace: 'nowrap' }}>{l.code}</b><span style={{ flex: 1, minWidth: 0 }}>{l.name}</span><span style={{ color: C.mute, whiteSpace: 'nowrap' }}>kalan {q(l.qty - l.received, l.unit)}</span>
            <In value={recv[l.id] ?? ''} onChange={v => setRecv(r => ({ ...r!, [l.id]: v }))} inputMode="decimal" style={{ width: 84, textAlign: 'right' }} aria-label={`${l.code} gelen`} />
          </div>))}
      </> : <>
        <SectionTitle>Sipariş</SectionTitle>
        <Grid cols={2}>
          <Field label="Tedarikçi"><Sel value={supId} onChange={setSupId} options={[['', '—'], ...(sup.data?.suppliers ?? []).map(z => [z.id, z.name] as [string, string])]} /></Field>
          <Field label="Teslim alınacak depo"><Sel value={whId} onChange={setWhId} options={[['', 'Varsayılan depo'], ...(wh.data?.warehouses ?? []).map(z => [z.id, z.name] as [string, string])]} /></Field>
          <Field label="Termin"><In type="date" value={due} onChange={setDue} /></Field>
          <Field label="Para birimi"><Sel value={cur} onChange={setCur} options={CUR} /></Field>
        </Grid>
        <SectionTitle>Kalemler</SectionTitle>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-po-lines>
          {lines.map((l, i) => { const dl = det.data?.lines[i]; return (
            <div key={l.card_id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', border: `1px solid ${C.line}`, borderRadius: 8, background: '#fff', fontSize: 12.5 }}>
              <b style={{ whiteSpace: 'nowrap' }}>{l.code}</b><span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}{locked && dl ? <span style={{ color: C.mute }}> · gelen {fmtNum(dl.received)}</span> : null}</span>
              <In value={l.qty} disabled={locked} onChange={v => setLines(x => x.map(z => (z.card_id === l.card_id ? { ...z, qty: v } : z)))} inputMode="decimal" style={{ width: 70, height: 28, textAlign: 'right' }} aria-label="Miktar" /><span style={{ color: C.mute, width: 36 }}>{l.unit}</span>
              <In value={l.price} disabled={locked} onChange={v => setLines(x => x.map(z => (z.card_id === l.card_id ? { ...z, price: v } : z)))} inputMode="decimal" placeholder="fiyat" style={{ width: 84, height: 28, textAlign: 'right' }} aria-label="Birim fiyat" />
              {!locked && <Btn small tone="ghost" aria-label="Satırı sil" icon={<X size={13} />} onClick={() => setLines(x => x.filter(z => z.card_id !== l.card_id))} />}
            </div>); })}
          {!locked && <CardPick cards={cards} skip={skip} onPick={addLine} onNew={setSub} placeholder="Kalem ekle: stok kodu ya da adı…" />}
          {lines.length > 0 && <div style={{ textAlign: 'right', fontSize: 12.5, color: C.body }}>Toplam <b style={{ color: C.text }}>{money(Math.round(total * 100) / 100, cur)}</b></div>}
        </div>
        <SectionTitle>Not</SectionTitle>
        <Area value={notes} onChange={setNotes} rows={2} />
      </>}
      <div style={{ marginTop: 12 }}><ErrorNote text={err ?? det.error} /></div>
      {sub !== null && <CardForm card={null} seed={{ name: sub, supplier_id: supId }} onClose={() => setSub(null)} onSaved={addLine} />}
    </Drawer>);
};
const Purchases: React.FC = () => {
  const { data, loading, error, reload } = useLoad(() => api<{ purchases: Purchase[] }>('/purchases'));
  const [text, setText] = useState(''), [st, setSt] = useState('open'), [open, setOpen] = useState<string | 'new' | null>(null), [del, setDel] = useState<Purchase | null>(null);
  const list = useMemo(() => (data?.purchases ?? []).filter(p => (st === 'all' || (st === 'open' ? !['teslim', 'iptal'].includes(p.status) : p.status === st)) && matches(text, p.no, p.supplier_name, p.notes)), [data, text, st]);
  return <>
    <PageHead title="Satın Alma Siparişleri" sub="Tedarikçiye verilen siparişler. Verilen sipariş “yolda” sayılır; mal kabul yapılınca stoğa girer.">
      <SearchBox value={text} onChange={setText} placeholder="No, tedarikçi…" />
      <Btn tone="primary" icon={<Plus size={14} />} onClick={() => setOpen('new')}>Yeni sipariş</Btn>
    </PageHead>
    <div style={{ marginBottom: 12 }}><Chips value={st} onChange={setSt} options={[['open', 'Açık'], ['all', 'Tümü'], ...Object.entries(PO).map(([k, v]) => [k, v.label] as [string, string])]} /></div>
    <ErrorNote text={error} />
    <Card pad={0} style={{ overflow: 'hidden' }}>
      {loading && !data ? <Loading /> : !list.length ? <Empty icon={<ShoppingCart size={26} />} title="Sipariş yok" text="Elle açabilir ya da İhtiyaç Planlama’dan eksikler için kendiliğinden oluşturabilirsiniz." action={<Btn tone="primary" icon={<Plus size={14} />} onClick={() => setOpen('new')}>Yeni sipariş</Btn>} /> : (
        <Table head={['No', 'Tedarikçi', 'Durum', 'Sipariş', 'Termin', ['Kalem', 'r'], ['Tutar', 'r'], ['Teslim', 'r'], '']}>
          {list.map(p => (
            <tr key={p.id} className="erp-row" style={{ cursor: 'pointer' }} onClick={() => setOpen(p.id)} data-po-row={p.no}>
              <td style={{ ...TD, fontWeight: 650, color: C.text }}>#{p.no}</td><td style={TD}>{p.supplier_name ?? <span style={{ color: C.warn }}>Tedarikçi seçilmedi</span>}</td>
              <td style={TD}><Badge {...PO[p.status]}>{PO[p.status]?.label ?? p.status}</Badge></td><td style={{ ...TD, whiteSpace: 'nowrap' }}>{fmtDate(p.order_date)}</td><td style={{ ...TD, whiteSpace: 'nowrap' }}>{fmtDate(p.due_date)}</td>
              <td style={{ ...TD, ...R }}>{p.line_count}</td><td style={{ ...TD, ...R }}>{money(Math.round(p.total * 100) / 100, p.currency)}</td>
              <td style={{ ...TD, ...R }}>{p.qty_total ? `%${Math.round((p.qty_received / p.qty_total) * 100)}` : '—'}</td>
              <td style={{ ...TD, textAlign: 'right' }} onClick={e => e.stopPropagation()}>{p.qty_received === 0 && <Btn small tone="ghost" aria-label="Sil" icon={<Trash2 size={13} />} onClick={() => setDel(p)} />}</td>
            </tr>))}
        </Table>)}
    </Card>
    {open && <PurchaseForm id={open === 'new' ? null : open} onClose={() => setOpen(null)} onSaved={reload} />}
    {del && <Confirm title="Sipariş silinsin mi?" danger yes="Sil" text={<>Satın alma <b>#{del.no}</b> silinecek.</>} onYes={async () => { await api(`/purchases/${del.id}`, { method: 'DELETE' }); toast('Sipariş silindi'); reload(); }} onClose={() => setDel(null)} />}
  </>;
};

/* ═════════════════════════════════════════════ İHTİYAÇ (iş + planlama) ═════════════════════════════════════════════ */
/** Bağlanmamış ihtiyacı stok kartına bağlar (çizim programındaki "Stock" bölümünün panel karşılığı). Malzemede plaka kartı; ötekilerde parça + adet. */
const LinkForm: React.FC<{ need: Unlinked; onClose: () => void; onSaved: () => void }> = ({ need, onClose, onSaved }) => {
  const { cards, links } = useStock();
  useEffect(() => { void loadStock(); }, []);
  const sheets = need.kind === 'material', cur = links.filter(l => l.kind === need.kind && l.ref_id === need.ref_id);
  const [card, setCard] = useState<StockCard | null>(null), [qty, setQty] = useState('1'), [only, setOnly] = useState(!!need.variant && (need.kind === 'rail' || need.variant === 'm')), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [sub, setSub] = useState<string | null>(null);
  const save = async () => {
    if (!card) { setErr('Stok kartı seçin.'); return; }
    setBusy(true); setErr(null);
    try {
      const mode = sheets ? 'sheets' : cur[0]?.mode === 'set' ? 'set' : 'parts';
      if (mode === 'set' && !card.is_set) throw new Error('Bu kayıt takım koduyla bağlı: takım kartı seçin ya da çizim programında “Separate parts”a çevirin.');
      await putStockLink(need.kind, need.ref_id, need.ref_name ?? need.ref_id, mode, [...cur.map(l => ({ card_id: l.card_id, qty: l.qty, variant: l.variant })), { card_id: card.id, qty: sheets ? 1 : numOf(qty) ?? 1, variant: only ? need.variant : '' }]);
      toast('Stok kartına bağlandı'); onSaved(); onClose();
    } catch (e) { setErr(errText(e)); setBusy(false); }
  };
  return (
    <Drawer title="Stok kartına bağla" sub={`${LINK_LABEL[need.kind]} · ${need.ref_name ?? need.ref_id}${need.variant ? ` · ${variantTxt(need.variant)}` : ''}`} width={500} onClose={onClose}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Vazgeç</Btn><Btn tone="primary" icon={<Link2 size={14} />} onClick={save} disabled={busy}>Bağla</Btn></>}>
      <div style={{ fontSize: 12.5, color: C.body, lineHeight: 1.5, margin: '14px 0 10px' }}>{sheets ? 'Bu malzemenin alındığı plaka kartını seçin. Kalınlığı yazılı kart yalnız o kalınlıktaki panellerde kullanılır; bir malzemeye birden fazla plaka kartı bağlanabilir.'
        : `Bu kaydın bir kullanımında (${need.kind === 'band' || (need.variant === 'm' && only) ? '1 metre' : '1 adet'}) hangi stok kartından kaç tane gittiğini girin. Bağlantı bütün işlerde geçerlidir.`}</div>
      {card ? <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 11px', border: `1px solid ${C.line}`, borderRadius: 8, background: '#fff', fontSize: 12.5 }}><b>{card.code}</b><span style={{ flex: 1, minWidth: 0 }}>{card.name}{sheetTxt(card) ? ` · ${sheetTxt(card)}` : ''}</span><Btn small tone="ghost" onClick={() => setCard(null)}>Değiştir</Btn></div>
        : <CardPick cards={cards} only={sheets ? undefined : c => (cur[0]?.mode === 'set' ? c.is_set : true)} onPick={setCard} onNew={setSub} />}
      {!sheets && <div style={{ marginTop: 12 }}><Grid cols={2}>
        <Field label={`Adet${card ? ` (${card.unit})` : ''}`} hint={need.variant === 'm' && only ? 'Bir metre için.' : 'Kaydın bir kullanımı için.'}><In value={qty} onChange={setQty} inputMode="decimal" /></Field>
        {need.kind === 'rail' && need.variant && <Field label="Geçerli olduğu boy"><Sel value={only ? '1' : '0'} onChange={v => setOnly(v === '1')} options={[['1', `Yalnız ${need.variant} mm`], ['0', 'Bütün boylar']]} /></Field>}
        {need.variant === 'm' && <Field label="Nasıl sayılsın"><Sel value={only ? '1' : '0'} onChange={v => setOnly(v === '1')} options={[['1', 'Metreyle (boyu kadar)'], ['0', 'Adetle (parça başına)']]} /></Field>}
      </Grid></div>}
      <div style={{ marginTop: 12 }}><ErrorNote text={err} /></div>
      {sub !== null && <CardForm card={null} seed={{ name: sub || (need.ref_name ?? ''), ...(sheets ? { kind: 'plaka', unit: 'plaka', sheet_t: need.variant } : need.kind === 'band' ? { kind: 'bant', unit: 'mt' } : need.variant === 'm' ? { unit: 'mt' } : {}) }} onClose={() => setSub(null)} onSaved={setCard} />}
    </Drawer>);
};
const UnlinkedList: React.FC<{ rows: Unlinked[]; showJob?: boolean; onLink: (u: Unlinked) => void }> = ({ rows, showJob, onLink }) => (
  <Table head={['Kayıt', 'Ad', 'Ölçü', ['Miktar', 'r'], ...(showJob ? ['İş'] : []), 'Neden', '']}>
    {rows.map((u, i) => (
      <tr key={i} className="erp-row" data-unlinked={u.ref_name ?? u.ref_id}>
        <td style={TD}><Badge fg={C.body} bg={C.well}>{LINK_LABEL[u.kind] ?? u.kind}</Badge></td><td style={{ ...TD, fontWeight: 600, color: C.text }}>{u.ref_name ?? u.ref_id}</td><td style={{ ...TD, whiteSpace: 'nowrap' }}>{variantTxt(u.variant) || '—'}</td>
        <td style={{ ...TD, ...R }}>{q(u.qty, u.unit)}</td>{showJob && <td style={{ ...TD, whiteSpace: 'nowrap' }}>#{u.job_no} {u.job_name}</td>}<td style={{ ...TD, color: C.warn }}>{u.why}</td>
        <td style={{ ...TD, textAlign: 'right' }}><Btn small icon={<Link2 size={13} />} onClick={() => onLink(u)}>Kart bağla</Btn></td>
      </tr>))}
  </Table>);
/** İşin malzeme ve donanım ihtiyacı (ana listedeki iş satırından açılır): çizimden gelen + elle eklenen; maliyet; üretime çıkış. */
export const JobNeeds: React.FC<{ jobId: string; onClose: () => void }> = ({ jobId, onClose }) => {
  const cards = useStock(st => st.cards);
  useEffect(() => { void loadStock(); }, []);
  const { data, loading, error, reload } = useLoad(() => api<JobNeed>(`/jobs/${jobId}/needs`), [jobId]);
  const [link, setLink] = useState<Unlinked | null>(null), [add, setAdd] = useState<StockCard | null>(null), [addQty, setAddQty] = useState('1'), [busy, setBusy] = useState(false), [ask, setAsk] = useState(false);
  const open = (data?.lines ?? []).filter(l => l.qty - l.issued > 0.0005), canAll = open.every(l => l.on_hand + 0.0005 >= l.qty - l.issued);
  const addNeed = async () => { if (!add) return; setBusy(true); try { await api(`/jobs/${jobId}/needs`, { method: 'POST', body: { card_id: add.id, qty: numOf(addQty) ?? 0 } }); setAdd(null); setAddQty('1'); reload(); } catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); } };
  const issue = async () => {
    const r = await api<{ issued: number; short: Array<{ code: string; missing: number; unit: string }>; warehouse: string }>(`/jobs/${jobId}/issue`, { method: 'POST', body: {} });
    toast(r.short.length ? `${r.issued} kalem çıkıldı; ${r.short.length} kalem stokta yetmedi` : `${r.issued} kalem ${r.warehouse} deposundan çıkıldı`, r.short.length && !r.issued ? 'err' : 'ok'); reload(); void loadStock(true);
  };
  const j = data?.job;
  return (
    <Drawer title={j ? `#${j.no} · ${j.name} — ihtiyaç` : 'İş ihtiyacı'} sub={j ? `${STATUS[j.status]?.label ?? j.status}${data!.mult > 1 ? ` · çizim × ${fmtNum(data!.mult)} ${j.unit}` : ''}` : undefined} width={760} onClose={onClose}
      footer={<><span style={{ flex: 1, fontSize: 12, color: C.mute }}>{data && Object.keys(data.cost).length ? <>Malzeme maliyeti: <b style={{ color: C.text }}>{Object.entries(data.cost).map(([k, v]) => money(Math.round(v * 100) / 100, k === '—' ? '' : k)).join(' + ')}</b></> : null}</span>
        <Btn tone="primary" icon={<PackageMinus size={14} />} disabled={!open.length} onClick={() => setAsk(true)}>Üretime çıkış yap</Btn></>}>
      {loading && !data ? <Loading /> : error || !data ? <div style={{ marginTop: 14 }}><ErrorNote text={error} /></div> : <>
        {!data.cad_rows && <div style={{ margin: '14px 0 0', padding: '9px 12px', borderRadius: 8, background: '#fbf3dd', color: '#7a5a12', fontSize: 12.5, lineHeight: 1.45 }}>Bu işin çiziminden ihtiyaç çıkmamış. Çizimi açıp <b>kaydedin</b>: menteşe, ray, levha, kenar bandı ve aksesuarlar kendiliğinden sayılır.</div>}
        <SectionTitle>Stok kartlarına göre ihtiyaç</SectionTitle>
        {data.lines.length ? <Table head={['Kod', 'Ad', ['İhtiyaç', 'r'], ['Verilen', 'r'], ['Eldeki', 'r'], ['Yoldaki', 'r'], ['Maliyet', 'r']]}>
          {data.lines.map(l => { const rest = l.qty - l.issued, lack = rest > 0.0005 && l.on_hand + 0.0005 < rest; return (
            <tr key={l.card_id} className="erp-row" data-need-row={l.code}>
              <td style={{ ...TD, fontWeight: 650, color: C.text, whiteSpace: 'nowrap' }}>{l.code}</td>
              <td style={TD}><div>{l.name}</div><div style={{ fontSize: 11.5, color: C.faint }}>{l.from.join(' · ')}{l.kind === 'plaka' ? ` · tahmini (%${Math.round((data.sheet_waste - 1) * 100)} fire payı)` : ''}</div></td>
              <td style={{ ...TD, ...R, fontWeight: 650 }}>{q(l.qty, l.unit)}</td><td style={{ ...TD, ...R, color: rest <= 0.0005 ? C.ok : C.body }}>{l.issued ? fmtNum(l.issued) : '—'}</td>
              <td style={{ ...TD, ...R, color: lack ? C.bad : C.body, fontWeight: lack ? 650 : 400 }}>{fmtNum(l.on_hand)}</td><td style={{ ...TD, ...R }}>{l.incoming ? fmtNum(l.incoming) : '—'}</td><td style={{ ...TD, ...R }}>{money(l.cost, l.currency)}</td>
            </tr>); })}
        </Table> : <div style={{ fontSize: 12.5, color: C.mute }}>Stok kartına bağlı ihtiyaç yok.</div>}
        {data.unlinked.length > 0 && <><SectionTitle>Stok kartına bağlı olmayanlar</SectionTitle><UnlinkedList rows={data.unlinked} onLink={setLink} /></>}
        <SectionTitle>Elle ekle</SectionTitle>
        {data.manual.map(m => { const c = cards.find(z => z.id === m.card_id); return (
          <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, padding: '4px 0' }}><b>{c?.code ?? '—'}</b><span style={{ flex: 1 }}>{c?.name}</span><span style={R}>{q(m.qty, c?.unit)}{data.mult > 1 ? ` × ${fmtNum(data.mult)}` : ''}</span>
            <Btn small tone="ghost" aria-label="Sil" icon={<X size={13} />} onClick={async () => { await api(`/jobs/${jobId}/needs/${m.id}`, { method: 'DELETE' }); reload(); }} /></div>); })}
        {add ? <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}><b>{add.code}</b><span style={{ flex: 1, minWidth: 0 }}>{add.name}</span>
          <In value={addQty} onChange={setAddQty} inputMode="decimal" style={{ width: 80, textAlign: 'right' }} aria-label="Miktar" /><span style={{ color: C.mute }}>{add.unit}</span><Btn tone="primary" onClick={addNeed} disabled={busy}>Ekle</Btn><Btn tone="ghost" onClick={() => setAdd(null)}>Vazgeç</Btn></div>
          : <CardPick cards={cards} onPick={setAdd} placeholder="Çizimde olmayan bir kalem ekle (silikon, vida, nakliye ambalajı…)" />}
      </>}
      {link && <LinkForm need={link} onClose={() => setLink(null)} onSaved={reload} />}
      {ask && <Confirm title="Üretime çıkış yapılsın mı?" yes="Çıkışı yap" text={<>Bu işin kalan ihtiyacı varsayılan depodan düşülecek ({open.length} kalem). {canAll ? 'Stok hepsine yetiyor.' : <b style={{ color: C.bad }}>Bazı kalemler stokta yetmiyor: olanı kadar çıkılır, kalanı eksik kalır.</b>}</>} onYes={issue} onClose={() => setAsk(false)} />}
    </Drawer>);
};
const MrpPlanPage: React.FC = () => {
  const go = useErp(st => st.go);
  const [statuses, setStatuses] = useState<string[]>(['siparis_onay', 'uretim']);
  const { data, loading, error, reload } = useLoad(() => api<MrpPlan>(`/mrp?statuses=${statuses.join(',')}`), [statuses.join(',')]);
  const [pick, setPick] = useState<Record<string, string>>({}), [link, setLink] = useState<Unlinked | null>(null), [busy, setBusy] = useState(false), [needs, setNeeds] = useState<string | null>(null), [text, setText] = useState('');
  useEffect(() => { setPick(Object.fromEntries((data?.rows ?? []).filter(r => r.suggest > 0).map(r => [r.card_id, s(r.suggest)]))); }, [data]);
  const rows = useMemo(() => (data?.rows ?? []).filter(r => matches(text, r.code, r.name, r.supplier_name)), [data, text]);
  const chosen = Object.entries(pick).filter(([, v]) => (numOf(v) ?? 0) > 0), short = (data?.rows ?? []).filter(r => r.shortage > 0).length;
  const order = async () => {
    setBusy(true);
    try { const r = await api<{ purchases: Array<{ no: number; supplier_name: string | null }> }>('/mrp/order', { method: 'POST', body: { lines: chosen.map(([card_id, v]) => ({ card_id, qty: numOf(v) })) } }); toast(`${r.purchases.length} satın alma taslağı açıldı: ${r.purchases.map(p => `#${p.no}`).join(', ')}`); go('satin-alma'); }
    catch (e) { toast(errText(e), 'err'); } finally { setBusy(false); }
  };
  const toggle = (k: string) => setStatuses(l => (l.includes(k) ? (l.length > 1 ? l.filter(x => x !== k) : l) : [...l, k]));
  return <>
    <PageHead title="İhtiyaç Planlama" sub="Seçili süreçlerdeki işlerin ihtiyacı, eldeki ve yoldaki stokla karşılaştırılır. Eksikler için satın alma siparişi tek tuşla açılır.">
      <SearchBox value={text} onChange={setText} placeholder="Kod, ad, tedarikçi…" />
      <Btn tone="primary" icon={<ShoppingCart size={14} />} disabled={busy || !chosen.length} onClick={order}>{chosen.length ? `${chosen.length} kalem için sipariş oluştur` : 'Sipariş oluştur'}</Btn>
    </PageHead>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
      <span style={{ fontSize: 11.5, fontWeight: 600, color: C.mute }}>Hesaba giren süreçler</span>
      {STATUS_ORDER.filter(k => !['teslim', 'iptal'].includes(k)).map(k => { const on = statuses.includes(k); return (
        <button key={k} type="button" aria-pressed={on} onClick={() => toggle(k)} style={{ height: 26, padding: '0 10px', borderRadius: 99, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5, fontWeight: 600, color: on ? STATUS[k].fg : C.faint, background: on ? STATUS[k].bg : '#fff', boxShadow: `inset 0 0 0 1px ${on ? 'transparent' : C.line}` }}>{STATUS[k].short}</button>); })}
    </div>
    <ErrorNote text={error} />
    {loading && !data ? <Card><Loading /></Card> : data && <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
        <Stat label="İş" value={data.jobs.length} /><Stat label="İhtiyaç kalemi" value={data.rows.filter(r => r.demand > 0).length} />
        <Stat label="Eksik kalem" value={short} tone={short ? 'bad' : 'ok'} /><Stat label="Bağlanmamış" value={data.unlinked.length} tone={data.unlinked.length ? 'warn' : 'ok'} />
        <Stat label="Çizimi kaydedilmemiş iş" value={data.jobs.filter(j => !j.has_needs).length} tone={data.jobs.some(j => !j.has_needs) ? 'warn' : undefined} />
      </div>
      <Card pad={0} style={{ overflow: 'hidden' }}>
        {!rows.length ? <Empty icon={<ClipboardList size={26} />} title={data.jobs.length ? 'İhtiyaç yok' : 'Bu süreçlerde iş yok'} text={data.jobs.length ? 'İşlerin çizimi kaydedilince ve kayıtlar stok kartlarına bağlanınca ihtiyaç burada çıkar.' : 'Yukarıdan hesaba girecek süreçleri seçin (ör. Sipariş onayı, Üretim).'} /> : (
          <Table head={['', 'Kod', 'Ad', ['İhtiyaç', 'r'], ['Eldeki', 'r'], ['Yoldaki', 'r'], ['Asgari', 'r'], ['Eksik', 'r'], ['Sipariş', 'r'], 'Tedarikçi']}>
            {rows.map(r => { const on = r.card_id in pick; return (
              <tr key={r.card_id} className="erp-row" data-mrp-row={r.code}>
                <td style={{ ...TD, width: 30 }}><input type="checkbox" checked={on} aria-label={`${r.code} siparişe ekle`} onChange={() => setPick(p => { const n = { ...p }; if (on) delete n[r.card_id]; else n[r.card_id] = s(r.suggest || r.shortage || 1); return n; })} /></td>
                <td style={{ ...TD, fontWeight: 650, color: C.text, whiteSpace: 'nowrap' }}>{r.code}</td>
                <td style={TD}><div>{r.name}</div>{r.jobs.length > 0 && <div style={{ fontSize: 11.5, color: C.faint }}>{r.jobs.slice(0, 4).map(j => `#${j.no} ${fmtNum(j.qty)}`).join(' · ')}{r.jobs.length > 4 ? ` · +${r.jobs.length - 4}` : ''}</div>}</td>
                <td style={{ ...TD, ...R }}>{r.demand ? q(r.demand, r.unit) : '—'}</td><td style={{ ...TD, ...R }}>{fmtNum(r.on_hand)}</td><td style={{ ...TD, ...R }}>{r.incoming ? fmtNum(r.incoming) : '—'}</td><td style={{ ...TD, ...R }}>{r.min_qty ? fmtNum(r.min_qty) : '—'}</td>
                <td style={{ ...TD, ...R, fontWeight: 650, color: r.shortage > 0 ? C.bad : C.ok }}>{r.shortage > 0 ? fmtNum(r.shortage) : 'yeterli'}</td>
                <td style={{ ...TD, ...R }}>{on ? <In value={pick[r.card_id]} onChange={v => setPick(p => ({ ...p, [r.card_id]: v }))} inputMode="decimal" style={{ width: 76, height: 28, textAlign: 'right' }} aria-label={`${r.code} sipariş miktarı`} /> : '—'}</td>
                <td style={TD}>{r.supplier_name ?? <span style={{ color: C.faint }}>—</span>}</td>
              </tr>); })}
          </Table>)}
      </Card>
      {data.unlinked.length > 0 && <>
        <SectionTitle>Stok kartına bağlı olmayan ihtiyaçlar</SectionTitle>
        <Card pad={0} style={{ overflow: 'hidden' }}><UnlinkedList rows={data.unlinked} showJob onLink={setLink} /></Card>
      </>}
      {data.jobs.length > 0 && <>
        <SectionTitle>Hesaba giren işler</SectionTitle>
        <Card pad={0} style={{ overflow: 'hidden' }}>
          <Table head={['İş', 'Müşteri', 'Süreç', 'Termin', ['Miktar', 'r'], 'İhtiyaç', '']}>
            {data.jobs.map(j => (
              <tr key={j.id} className="erp-row" style={{ cursor: 'pointer' }} onClick={() => setNeeds(j.id)}>
                <td style={{ ...TD, fontWeight: 600, color: C.text }}>#{j.no} {j.name}</td><td style={TD}>{j.customer_name ?? '—'}</td><td style={TD}><Badge fg={STATUS[j.status]?.fg ?? C.body} bg={STATUS[j.status]?.bg ?? C.well}>{STATUS[j.status]?.short ?? j.status}</Badge></td>
                <td style={{ ...TD, whiteSpace: 'nowrap' }}>{fmtDate(j.due_date)}</td><td style={{ ...TD, ...R }}>{q(j.quantity, j.unit)}</td>
                <td style={{ ...TD, color: j.has_needs ? (j.unlinked ? C.warn : C.ok) : C.warn }}>{j.has_needs ? (j.unlinked ? `${j.unlinked} kalem bağlı değil` : 'hazır') : 'çizim kaydedilmemiş'}</td>
                <td style={{ ...TD, textAlign: 'right' }}><Btn small tone="ghost" icon={<ClipboardList size={13} />}>İhtiyaç</Btn></td>
              </tr>))}
          </Table>
        </Card>
      </>}
    </>}
    {link && <LinkForm need={link} onClose={() => setLink(null)} onSaved={reload} />}
    {needs && <JobNeeds jobId={needs} onClose={() => { setNeeds(null); reload(); }} />}
  </>;
};

/* ═════════════════════════════════════════════ CRM: görüşmeler · satış hunisi ═════════════════════════════════════════════ */
const ActivityForm: React.FC<{ act: Activity | null; customers: Customer[]; jobs: Job[]; onClose: () => void; onSaved: () => void }> = ({ act, customers, jobs, onClose, onSaved }) => {
  const [type, setType] = useState(act?.type ?? 'arama'), [subject, setSubject] = useState(act?.subject ?? ''), [note, setNote] = useState(s(act?.note)), [due, setDue] = useState(act?.due_at ?? new Date().toISOString().slice(0, 10));
  const [cus, setCus] = useState(s(act?.customer_id)), [job, setJob] = useState(s(act?.job_id)), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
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
            <tr key={a.id} className="erp-row" style={{ cursor: 'pointer', opacity: a.done_at ? 0.6 : 1 }} onClick={() => setEdit(a)} data-act-row={a.subject}>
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
/** Satış hunisi: ana listedeki işler süreç sütunlarında (görüşme → sipariş onayı). Kartın sürecini sütundan seçerek ilerletin. */
const Pipeline: React.FC<{ onOpenJob: (j: Job) => void }> = ({ onOpenJob }) => {
  const { data, loading, error, reload } = useLoad(() => api<{ jobs: Job[] }>('/jobs'));
  const cols = ['gorusme', 'sunum', 'teklif_bekliyor', 'teklif_onay', 'siparis', 'siparis_onay'];
  const [needs, setNeeds] = useState<string | null>(null);
  const move = async (j: Job, status: string) => { try { await api(`/jobs/${j.id}`, { method: 'PATCH', body: { status } }); toast(`#${j.no} → ${STATUS[status].label}`); reload(); } catch (e) { toast(errText(e), 'err'); } };
  const sum = (l: Job[]) => { const by: Record<string, number> = {}; for (const j of l) if (j.amount) by[j.currency || ''] = (by[j.currency || ''] ?? 0) + j.amount; return Object.entries(by).map(([k, v]) => money(v, k)).join(' + '); };
  return <>
    <PageHead title="Satış Hunisi" sub="Görüşmeden sipariş onayına kadar işler. Kartın altındaki listeden süreci ilerletin; onaylanan iş İhtiyaç Planlama’ya düşer." />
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
    {needs && <JobNeeds jobId={needs} onClose={() => setNeeds(null)} />}
  </>;
};

/** Özet sayfasındaki stok / takip kutuları. */
export const StockTiles: React.FC<{ stock: { cards: number; low: number; open_purchases: number; due_activities: number } | undefined }> = ({ stock }) => {
  const go = useErp(st => st.go);
  if (!stock) return null;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }} data-stock-tiles>
      <Stat label="Bugüne kalan takip" value={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}><Phone size={15} />{stock.due_activities}</span>} tone={stock.due_activities ? 'warn' : undefined} onClick={() => go('gorusmeler')} />
      <Stat label="Stok kartı" value={stock.cards} onClick={() => go('stok-kartlari')} />
      <Stat label="Asgari altı" value={stock.low} tone={stock.low ? 'bad' : 'ok'} onClick={() => go('ihtiyac')} />
      <Stat label="Yoldaki sipariş" value={stock.open_purchases} onClick={() => go('satin-alma')} />
    </div>);
};

/** Sayfa anahtarı → sayfa (Erp.tsx › ErpShell). */
const MrpPage: React.FC<{ page: PageKey; onOpenJob: (j: Job) => void }> = ({ page, onOpenJob }) => (
  page === 'gorusmeler' ? <Activities /> : page === 'huni' ? <Pipeline onOpenJob={onOpenJob} /> : page === 'stok-kartlari' ? <StockCards /> : page === 'stok-durumu' ? <Levels /> : page === 'stok-hareketleri' ? <Moves />
    : page === 'depolar' ? <Warehouses /> : page === 'tedarikciler' ? <Suppliers /> : page === 'satin-alma' ? <Purchases /> : page === 'ihtiyac' ? <MrpPlanPage /> : null);
export default MrpPage;
