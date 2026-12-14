/* MENTEŞELER — çekirdek (arayüz: Hinges.tsx · sahne: Scene.DoorHinges · delikler: PanelEngine son geçiş).
   1) MENTEŞE (kütüphane): tür + KAPAK delikleri (tas merkezi kenardan · tas ↔ vida hattı · iki vida arası) + GÖVDE delikleri (önden mesafe ·
      iki delik arası; "I" tabanda delikler yataya döner). Ray gibi hep TEMSİLİ modelle çizilir (örnek DWG'lerdeki tas · kol · taban; deliksiz).
   2) SET (kütüphane): kurallar bütünü — hangi TÜRE hangi menteşe + kapak boyuna göre KAÇ menteşe, uçlardan ne kadar içeride, HANGİLERİ FRENLİ.
      Setler çoğaltılır; biri VARSAYILAN'dır: kapak yerleşir yerleşmez onunla menteşelenir (ayrı bir "menteşe at" adımı yok).
   3) ÇÖZÜM (`bodyHinges`): kapağın menteşe kenarı → bağlanacağı parça (yan / dikme / üst / alt panel · kör panel · başka bir kapak) → bini
      durumundan TÜR (tam · yarım · içerlek · kör) → setten menteşe + yerler. Saf hesap; önizleme, sahne ve delikler aynı sonucu okur.
   4) DELİKLER (`hingeHoleCuttersFor`): kapağa tas + iki vida (iç yüzünden), bağlandığı parçaya taban delikleri — her panele yalnız kendi delikleri.
   5) KAPAK ÖZELİNDE ayar (DoorGroup.hingeSetId / hinges): set · tür · menteşe · adet · dizilim · frenli — kapak kartının yanındaki panelden.
   DİZİLİM iki kiptir (sette boy aralığı başına, kapakta kapak başına): EŞİT + menteşe başına sapma · ARALIKLAR (raf boşlukları gibi açık / pinli /
   kilitli; boy değişince kilitli sabit kalır, öbürleri katsayıyla büyür).
   Kısıt: kutuları eksen-hizalı okur; açılı (dönmüş) kapakta menteşe yerleştirilmez (uyarı verir). */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  type CavityBox, type DoorGroup, type DoorHingeSpec, type DoorType, type GapSpec, type Hinge, type HingeKind, type HingeLayoutMode, type HingePlate, type HingeRange, type HingeSet,
  type HingeSpot, childPanelsOf, panelOfVf, requestRebuild, shapeById, useAppStore,
} from '../store';
import { type Vec3, genId, round1 } from './Geometry';
import { applyGapEditProportional, cycleGapMode, panelLocalBox, planeAxes, rescaleGaps } from './PanelGroupService';
import { doorLeafMembers, doorLeaves, isDoorPanel } from './DoorService';
import { HINGES_ID, HINGE_SETS_ID, type HoleCutter, holeCutterOf, libraryPut } from './AccessoryService';

type St = ReturnType<typeof useAppStore.getState>;
type Ax = 0 | 1 | 2;
type Sg = 1 | -1;
type P2 = [number, number];
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const num = (v: unknown, d: number, min = 0, max = 1e5): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };

// ═════════════════════════════════════════ 1. MENTEŞE (kütüphane) ═════════════════════════════════════════
export const HINGE_KINDS: HingeKind[] = ['full', 'half', 'inset', 'blind', 'fold', 'wide', 'angled'];
export const HINGE_KIND_LABEL: Record<HingeKind, string> = {
  full: 'Full overlay', half: 'Half overlay', inset: 'Inset', blind: 'Blind corner', fold: 'Bi-fold', wide: 'Wide angle', angled: 'Angled 135°',
};
export const HINGE_KIND_SUB: Record<HingeKind, string> = {
  full: 'the door covers the whole edge of the side panel',
  half: 'two doors share one panel — each covers half of its edge',
  inset: 'the door sits between the panels, flush with the front',
  blind: 'the door hangs on a blind panel standing in the same plane',
  fold: 'a door hinged on another door — corner and folding doors',
  wide: 'opens about 165° ("robot" hinge) — pull-outs and corner units',
  angled: 'for a slanted front: 135° between the door and the side',
};
/** Aramada ayrıca eşleşen Türkçe karşılıklar. */
export const HINGE_KIND_KEYS: Record<HingeKind, string> = {
  full: 'tam bini düz menteşe', half: 'yarım bini deveboynu', inset: 'içerlek iç kapak gömme', blind: 'kör köşe kor kose', fold: 'kırma kapak katlanır',
  wide: 'robot geniş açı 165', angled: 'açılı 135 45',
};
export const HINGE_PLATE_LABEL: Record<HingePlate, string> = { cross: 'Cross plate', inline: 'I plate' };
export const HINGE_PLATE_SUB: Record<HingePlate, string> = { cross: 'two holes one above the other', inline: 'two holes in a row, front to back' };

type HingeNums = Omit<Hinge, 'id' | 'name' | 'kind' | 'createdAt' | 'updatedAt' | 'layerId'>;
/* Varsayılanlar örnek modellerden ve yaygın katalog ölçülerinden: tas Ø35 × 12.5, merkezi kenardan 22.5 (örneklerde içerlek 24, robot 26, kör
   köşe 23); vida deseni düz menteşelerde 48 / 6, robot / kör / kırmada 45 / 9.5; taban kanatlı, önden 37, delikler arası 32 (kör köşede kör
   panelin kenarından 22). Vida delikleri işaret deliği (Ø3 × 2), taban delikleri Ø5 × 12. */
const BASE: HingeNums = { cupEdge: 22.5, cupD: 35, cupDepth: 12.5, screwOff: 6, screwGap: 48, screwD: 3, screwDepth: 2, plate: 'cross', bodyFront: 37, bodyGap: 32, bodyD: 5, bodyDepth: 12 };
export const HINGE_DEFAULTS: Record<HingeKind, HingeNums> = {
  full: BASE, half: BASE, inset: { ...BASE, cupEdge: 24 },
  blind: { ...BASE, cupEdge: 23, screwOff: 9.5, screwGap: 45, bodyFront: 22 },
  fold: { ...BASE, screwOff: 9.5, screwGap: 45 },
  wide: { ...BASE, cupEdge: 26, screwOff: 9.5, screwGap: 45 },
  angled: BASE,
};
const SEED_NAME: Record<HingeKind, string> = {
  full: 'Full overlay 110°', half: 'Half overlay 110°', inset: 'Inset 110°', blind: 'Blind corner', fold: 'Bi-fold (door to door)', wide: 'Wide angle 165°', angled: 'Angled +45°',
};
export function normalizeHinge(raw: Partial<Hinge> & { id: string }): Hinge {
  const kind: HingeKind = HINGE_KINDS.includes(raw.kind as HingeKind) ? (raw.kind as HingeKind) : 'full', d = HINGE_DEFAULTS[kind];
  return {
    id: raw.id, name: String(raw.name ?? '').trim() || HINGE_KIND_LABEL[kind], kind, layerId: raw.layerId ?? null, createdAt: raw.createdAt ?? Date.now(), updatedAt: raw.updatedAt,
    cupEdge: num(raw.cupEdge, d.cupEdge, 5, 200), cupD: num(raw.cupD, d.cupD, 5, 80), cupDepth: num(raw.cupDepth, d.cupDepth, 0.5, 40),
    screwOff: num(raw.screwOff, d.screwOff, -60, 60), screwGap: num(raw.screwGap, d.screwGap, 0, 200), screwD: num(raw.screwD, d.screwD, 0, 20), screwDepth: num(raw.screwDepth, d.screwDepth, 0, 40),
    plate: raw.plate === 'inline' ? 'inline' : 'cross', bodyFront: num(raw.bodyFront, d.bodyFront, 0, 400), bodyGap: num(raw.bodyGap, d.bodyGap, 0, 200),
    bodyD: num(raw.bodyD, d.bodyD, 0.5, 20), bodyDepth: num(raw.bodyDepth, d.bodyDepth, 0.5, 40),
    ...txt('brand', raw.brand), ...txt('code', raw.code), ...txt('note', raw.note),
  };
}
const txt = <K extends string>(k: K, v: unknown): Partial<Record<K, string>> => (typeof v === 'string' && v.trim() ? { [k]: v.trim() } as Record<K, string> : {});
export function nextHingeName(kind: HingeKind, list = useAppStore.getState().hinges): string {
  const base = HINGE_KIND_LABEL[kind], used = new Set(list.map(h => h.name));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`)) return `${base} ${i}`;
}
export const newHinge = (kind: HingeKind): Hinge => normalizeHinge({ id: genId('hinge'), kind, name: nextHingeName(kind), ...HINGE_DEFAULTS[kind], createdAt: Date.now() });
/** Türü değiştirilen taslak: tür varsayılanları gelir (ad kullanıcı yazmadıysa yenilenir). */
export function hingeWithKind(h: Hinge, kind: HingeKind): Hinge {
  const auto = h.name === HINGE_KIND_LABEL[h.kind] || /^.+ \d+$/.test(h.name) && h.name.startsWith(HINGE_KIND_LABEL[h.kind]);
  return normalizeHinge({ ...h, ...HINGE_DEFAULTS[kind], kind, name: auto ? nextHingeName(kind) : h.name });
}
export const hingeSummary = (h: Hinge): string =>
  `cup ${round1(h.cupEdge)} · screws ${round1(h.screwGap)} / ${round1(h.screwOff)} · ${h.plate === 'cross' ? 'cross' : 'I'} plate ${round1(h.bodyFront)} / ${round1(h.bodyGap)}`;
export function saveHinges(list: Hinge[]): Promise<void> {
  useAppStore.getState().setHinges(list);
  return libraryPut('settings', { id: HINGES_ID, list });
}
export function saveHinge(h: Hinge): Promise<void> {
  const list = useAppStore.getState().hinges, next = { ...normalizeHinge(h), updatedAt: Date.now() };
  return saveHinges(list.some(x => x.id === h.id) ? list.map(x => (x.id === h.id ? next : x)) : [...list, next]);
}
export const deleteHinge = (id: string): Promise<void> => saveHinges(useAppStore.getState().hinges.filter(h => h.id !== id));
export function duplicateHinge(id: string): Promise<void> {
  const list = useAppStore.getState().hinges, src = list.find(h => h.id === id); if (!src) return Promise.resolve();
  const used = new Set(list.map(h => h.name));
  let name = `${src.name} copy`;
  for (let i = 2; used.has(name); i++) name = `${src.name} copy ${i}`;
  return saveHinges([...list, { ...clone(src), id: genId('hinge'), name, createdAt: Date.now(), updatedAt: Date.now() }]);
}
/** Menteşeyi kullanan set sayısı (silmeden önce gösterilir). */
export const hingeUseCount = (id: string, sets = useAppStore.getState().hingeSets): number => sets.filter(s => HINGE_KINDS.some(k => s.byKind[k] === id)).length;

// ═════════════════════════════════════════ 2. SET (kütüphane) ═════════════════════════════════════════
/** Uçlar frenli, aradakiler frensiz: en yaygın düzen (iki menteşede ikisi de frenli). */
export const softDefault = (n: number): boolean[] => Array.from({ length: n }, (_, i) => i === 0 || i === n - 1);
/** Kapak boyu → adet (katalogların ortak önerisi): 900'e kadar 2 · 1600'e kadar 3 · 2000'e kadar 4 · 2400'e kadar 5 · üstü 6. */
const RANGE_SEED: Array<[number, number]> = [[900, 2], [1600, 3], [2000, 4], [2400, 5], [0, 6]];
export const HINGE_MAX = 8;
export const newHingeRange = (upTo: number, count: number): HingeRange => ({ id: genId('hr'), upTo, count, soft: softDefault(count) });
/** Dizilim alanlarını temizler: sapma dizisi adede eşitlenir (hepsi 0 ise yazılmaz); aralıklar adet + 1 değilse dizilim EŞİT'e döner. */
function normLayout(count: number, r: { mode?: HingeLayoutMode; dev?: number[]; gaps?: GapSpec[] }): { mode?: HingeLayoutMode; dev?: number[]; gaps?: GapSpec[] } {
  if (r.mode === 'gaps' && Array.isArray(r.gaps) && r.gaps.length === count + 1)
    return { mode: 'gaps', gaps: r.gaps.map(g => ({ value: round1(num(g?.value, 0, 0, 20000)), locked: !!g?.locked, ...(g?.edited && !g.locked ? { edited: true } : {}) })) };
  const dev = Array.from({ length: count }, (_, i) => round1(num(r.dev?.[i], 0, -5000, 5000)));
  return dev.some(Boolean) ? { dev } : {};
}
/** Aralıklar küçükten büyüğe; sonuncusu sınırsız (`upTo` 0). Frenli dizisi adede eşitlenir. */
export function normalizeRanges(raw: HingeRange[] | undefined): HingeRange[] {
  const list = (Array.isArray(raw) ? raw : []).map((r): HingeRange => {
    const count = Math.round(num(r.count, 2, 1, HINGE_MAX)), soft = Array.isArray(r.soft) ? r.soft.map(Boolean) : softDefault(count);
    return {
      id: r.id || genId('hr'), upTo: Math.round(num(r.upTo, 0, 0, 20000)), count, soft: Array.from({ length: count }, (_, i) => soft[i] ?? (i === count - 1 ? soft[soft.length - 1] ?? true : false)),
      ...normLayout(count, r), ...(Number(r.ref) > 0 ? { ref: Math.round(num(r.ref, 0, 100, 20000)) } : {}),
    };
  });
  const lim = list.filter(r => r.upTo > 0).sort((a, b) => a.upTo - b.upTo), open = list.filter(r => r.upTo <= 0);
  const last = open[0] ?? (lim.length ? { ...newHingeRange(0, Math.min(HINGE_MAX, lim[lim.length - 1].count + 1)) } : newHingeRange(0, 2));
  return [...lim.filter((r, i) => i === 0 || r.upTo > lim[i - 1].upTo), { ...last, upTo: 0 }];
}
export function normalizeHingeSet(raw: Partial<HingeSet> & { id: string }): HingeSet {
  const byKind: HingeSet['byKind'] = {};
  for (const k of HINGE_KINDS) { const v = raw.byKind?.[k]; if (typeof v === 'string' && v) byKind[k] = v; }
  return {
    id: raw.id, name: String(raw.name ?? '').trim() || 'Hinge set', isDefault: !!raw.isDefault, createdAt: raw.createdAt ?? Date.now(), updatedAt: raw.updatedAt, byKind,
    top: num(raw.top, 100, 20, 1000), bottom: num(raw.bottom, 100, 20, 1000), ranges: normalizeRanges(raw.ranges),
  };
}
/** Yeni set: her türe o türün kütüphanedeki ilk menteşesi. */
export function newHingeSet(st: Pick<St, 'hinges' | 'hingeSets'> = useAppStore.getState()): HingeSet {
  const used = new Set(st.hingeSets.map(s => s.name));
  let name = 'Hinge set';
  for (let i = 2; used.has(name); i++) name = `Hinge set ${i}`;
  const byKind: HingeSet['byKind'] = {};
  for (const k of HINGE_KINDS) { const h = st.hinges.find(x => x.kind === k); if (h) byKind[k] = h.id; }
  return normalizeHingeSet({ id: genId('hset'), name, byKind, top: 100, bottom: 100, ranges: RANGE_SEED.map(([u, c]) => newHingeRange(u, c)), createdAt: Date.now() });
}
/** Varsayılan set: işaretli olan, yoksa ilki. */
export const defaultHingeSet = (st: Pick<St, 'hingeSets'> = useAppStore.getState()): HingeSet | null => st.hingeSets.find(s => s.isDefault) ?? st.hingeSets[0] ?? null;
export function saveHingeSets(list: HingeSet[]): Promise<void> {
  useAppStore.getState().setHingeSets(list);
  return libraryPut('settings', { id: HINGE_SETS_ID, list });
}
export function saveHingeSet(s: HingeSet): Promise<void> {
  const list = useAppStore.getState().hingeSets, next = { ...normalizeHingeSet(s), updatedAt: Date.now() };
  const merged = list.some(x => x.id === s.id) ? list.map(x => (x.id === s.id ? next : x)) : [...list, next];
  // Varsayılan tektir: bu set işaretliyse ötekilerin işareti kalkar; hiçbiri işaretli değilse ilki varsayılandır (defaultHingeSet).
  return saveHingeSets(next.isDefault ? merged.map(x => (x.id === next.id ? x : { ...x, isDefault: false })) : merged);
}
export const setDefaultHingeSet = (id: string): Promise<void> => saveHingeSets(useAppStore.getState().hingeSets.map(s => ({ ...s, isDefault: s.id === id })));
export const deleteHingeSet = (id: string): Promise<void> => saveHingeSets(useAppStore.getState().hingeSets.filter(s => s.id !== id));
export function duplicateHingeSet(id: string): Promise<void> {
  const list = useAppStore.getState().hingeSets, src = list.find(s => s.id === id); if (!src) return Promise.resolve();
  const used = new Set(list.map(s => s.name));
  let name = `${src.name} copy`;
  for (let i = 2; used.has(name); i++) name = `${src.name} copy ${i}`;
  return saveHingeSets([...list, { ...clone(src), id: genId('hset'), name, isDefault: false, createdAt: Date.now(), updatedAt: undefined, ranges: src.ranges.map(r => ({ ...clone(r), id: genId('hr') })) }]);
}
/** Seti ELLE seçmiş kapak grubu sayısı (varsayılanla gelenler sayılmaz). */
export const hingeSetUseCount = (id: string, groups = useAppStore.getState().doorGroups): number => groups.filter(g => g.hingeSetId === id).length;
/** Boya düşen aralık: `upTo` ≥ boy olan ilk aralık, yoksa sonuncusu (sınırsız). */
export const hingeRangeFor = (set: Pick<HingeSet, 'ranges'>, length: number): HingeRange | null =>
  set.ranges.find(r => r.upTo > 0 && length <= r.upTo + 0.05) ?? set.ranges[set.ranges.length - 1] ?? null;
export const hingeRangeLabel = (ranges: HingeRange[], i: number): string => {
  const r = ranges[i], from = i > 0 ? ranges[i - 1].upTo : 0;
  return r.upTo > 0 ? (from ? `${from} – ${r.upTo} mm` : `up to ${r.upTo} mm`) : (from ? `over ${from} mm` : 'any height');
};
export const hingeSetSummary = (s: HingeSet, hinges = useAppStore.getState().hinges): string => {
  const kinds = HINGE_KINDS.filter(k => s.byKind[k] && hinges.some(h => h.id === s.byKind[k])).length;
  const soft = s.ranges.every(r => r.soft.every(Boolean)) ? 'all soft-close' : s.ranges.every(r => !r.soft.some(Boolean)) ? 'no soft-close' : 'mixed soft-close';
  return `${kinds} of ${HINGE_KINDS.length} door types · ${s.ranges.map(r => r.count).join(' / ')} hinges · ${soft}`;
};
/** YERLER: uçlardaki iki menteşe kapağın ucundan `bottom` / `top` içeride, aradakiler eşit dağılır. Elle verilen yer (`pos[i]`) o menteşeyi
 *  sabitler; aradaki kendiliğinden menteşeler GERÇEK ilk ve son menteşenin arasına dağılır. Kısa kapakta uç mesafesi boya göre kısılır. */
export function hingeSpots(length: number, count: number, bottom: number, top: number, pos?: Array<HingeSpot | null>): number[] {
  const n = Math.max(1, Math.round(count)), fix = (i: number): number | null => { const s = pos?.[i]; return s ? (s.e ? length - s.d : s.d) : null; };
  if (n === 1) return [fix(0) ?? length / 2];
  const cap = Math.max(10, length / 2 - 15), a = fix(0) ?? Math.min(bottom, cap), b = fix(n - 1) ?? length - Math.min(top, cap);
  return Array.from({ length: n }, (_, i) => fix(i) ?? (i === 0 ? a : i === n - 1 ? b : a + ((b - a) * i) / (n - 1)));
}

/* ───────── DİZİLİM: eşit + sapma · aralıklar ─────────
   Aralıklar menteşe MERKEZİNDEN merkeze ölçülür (menteşenin "kalınlığı" yok): raf boşluklarının kuralları kalınlık 0 ile aynen çalışır. */
const noT = (n: number): number[] => Array.from({ length: n }, () => 0);
/** Aralık kipinde iki menteşe / uç arası en az bu kadar (değer girişinde kırpılır). */
export const HINGE_GAP_MIN = 20;
/** Yerler → aralıklar (alt uç … üst uç). Uçlar KİLİTLİ, aradakiler açık: eşit dizilimin aralık kipindeki karşılığı (boy değişince uç mesafesi
 *  sabit, aradakiler oranla; tek menteşede ikisi de açık = ortada kalır). `ends` verilirse uçların eski kipi korunur (adet değişirken). */
export function gapsFromSpots(length: number, ats: number[], ends?: [GapSpec | undefined, GapSpec | undefined]): GapSpec[] {
  const pts = [0, ...[...ats].sort((a, b) => a - b), length], n = pts.length - 1;
  return Array.from({ length: n }, (_, k): GapSpec => {
    const value = round1(Math.max(0, pts[k + 1] - pts[k])), old = k === 0 ? ends?.[0] : k === n - 1 ? ends?.[1] : undefined;
    if (old) return { value, locked: !!old.locked, ...(old.edited && !old.locked ? { edited: true } : {}) };
    return { value, locked: n > 2 && (k === 0 || k === n - 1) };
  });
}
/** Aralıklar → menteşe yerleri (alt uçtan). */
export const spotsFromGaps = (gaps: GapSpec[]): number[] => { let a = 0; return gaps.slice(0, -1).map(g => (a += g.value)); };
/** Aralıkların `length` boyundaki hali: kilitli sabit (sığmazsa oranla kısılır), öbürleri oranla (katsayı). Adetle uyuşmuyorsa null. */
export const hingeGapsAt = (gaps: GapSpec[] | undefined, length: number, count: number): GapSpec[] | null =>
  Array.isArray(gaps) && gaps.length === count + 1 ? rescaleGaps(gaps, length, count, noT(count)) : null;
export interface HingeSpotPlan {
  mode: HingeLayoutMode; /** menteşe yerleri (alt uçtan) */ ats: number[]; /** eşit kipte sapmadan ÖNCEKİ yer (aralık kipinde = yer) */ base: number[];
  /** uygulanan sapma (eşit kip) */ dev: number[]; /** aralık kipinde o boydaki aralıklar */ gaps: GapSpec[] | null;
}
/** DİZİLİMİN YERLERİ — eşit: `hingeSpots` + sapma (elle yer `pos[i]` verilmişse o menteşede sapma yok); aralıklar: boya göre dağıtılmış zincir. */
export function hingeLayoutSpots(length: number, count: number, bottom: number, top: number,
  lay?: { mode?: HingeLayoutMode; dev?: number[]; gaps?: GapSpec[] } | null, pos?: Array<HingeSpot | null>): HingeSpotPlan {
  const n = Math.max(1, Math.round(count)), g = lay?.mode === 'gaps' ? hingeGapsAt(lay.gaps, length, n) : null;
  if (g) { const ats = spotsFromGaps(g); return { mode: 'gaps', ats, base: ats.slice(), dev: noT(n), gaps: g }; }
  const base = hingeSpots(length, n, bottom, top), fixed = hingeSpots(length, n, bottom, top, pos), lim = Math.min(15, length / 4);
  const dev = base.map((_, i) => (pos?.[i] ? 0 : Number(lay?.dev?.[i]) || 0));
  return { mode: 'even', ats: fixed.map((a, i) => (dev[i] ? Math.max(lim, Math.min(length - lim, a + dev[i])) : a)), base, dev, gaps: null };
}
/** Aralığın temsili (önizleme) boyu: yazılmışsa o, yoksa aralığın üst sınırı (sınırsız aralıkta bir önceki sınır + 400). */
export const hingeRangeRef = (ranges: HingeRange[], i: number): number => {
  const r = ranges[i], from = i > 0 ? ranges[i - 1].upTo : 0;
  // Yazılmış boy aralığın içinde tutulur (sınır sonradan değişmiş olabilir).
  return r?.ref && r.ref > 0 ? Math.min(r.upTo > 0 ? r.upTo : 20000, Math.max(from + 1, r.ref)) : r?.upTo > 0 ? r.upTo : from + 400;
};
/** Aralığın `ref` boyundaki dizilimi (set düzenleyicisinin önizlemesi). */
export const hingeRangePlan = (set: Pick<HingeSet, 'top' | 'bottom'>, r: HingeRange, ref: number): HingeSpotPlan => hingeLayoutSpots(ref, r.count, set.bottom, set.top, r);
/* SET DÜZENLEYİCİSİNİN dizilim işlemleri (taslak aralık → yeni aralık; kaydı düzenleyici yapar). */
/** Kip: aralıklara geçerken o anki yerler zincire çevrilir (uçlar kilitli); eşite dönerken sapmalar sıfırdan başlar. */
export function rangeWithMode(set: Pick<HingeSet, 'top' | 'bottom'>, r: HingeRange, ref: number, mode: HingeLayoutMode): HingeRange {
  if (mode === 'gaps') return r.mode === 'gaps' ? r : { ...r, mode: 'gaps', gaps: gapsFromSpots(ref, hingeRangePlan(set, r, ref).ats), dev: undefined, ref };
  return { ...r, mode: undefined, gaps: undefined, dev: undefined };
}
/** Adet: frenli dizisi çağıran verir; aralık kipinde zincir yeni adede göre yeniden kurulur (uç aralıkları ve kipleri korunur). */
export function rangeWithCount(set: Pick<HingeSet, 'top' | 'bottom'>, r: HingeRange, ref: number, count: number, soft: boolean[]): HingeRange {
  if (r.mode !== 'gaps') return { ...r, count, soft, dev: r.dev ? Array.from({ length: count }, (_, i) => (i === 0 ? r.dev![0] : i === count - 1 && r.count > 1 ? r.dev![r.count - 1] : 0) || 0) : undefined };
  const cur = hingeGapsAt(r.gaps, ref, r.count), b = cur?.[0], t = cur?.[cur.length - 1];
  return { ...r, count, soft, gaps: gapsFromSpots(ref, hingeSpots(ref, count, b?.value ?? set.bottom, t?.value ?? set.top), [b, t]), ref };
}
/** Önizleme boyu: aralık kipinde zincir o boya taşınır (kapak boyu değişmiş gibi: kilitli sabit, öbürleri oranla). */
export const rangeWithRef = (r: HingeRange, ref: number): HingeRange =>
  (r.mode === 'gaps' ? { ...r, ref, gaps: hingeGapsAt(r.gaps, ref, r.count) ?? r.gaps } : { ...r, ref });
export const rangeWithDev = (r: HingeRange, i: number, v: number): HingeRange => {
  const dev = Array.from({ length: r.count }, (_, k) => (k === i ? round1(v) : r.dev?.[k] || 0));
  return { ...r, mode: undefined, gaps: undefined, dev: dev.some(Boolean) ? dev : undefined };
};
/** Aralık değeri: fark açık aralıklara oranla dağılır (raf boşluğu girişiyle aynı kural); girilen aralık pinlenir. */
export function editHingeGap(gaps: GapSpec[], k: number, value: number, length: number): GapSpec[] {
  return applyGapEditProportional(gaps, k, value, length, gaps.length - 1, noT(gaps.length - 1), { min: HINGE_GAP_MIN });
}
export const rangeWithGap = (r: HingeRange, ref: number, k: number, v: number): HingeRange => {
  const cur = hingeGapsAt(r.gaps, ref, r.count);
  return cur ? { ...r, ref, gaps: editHingeGap(cur, k, v, ref) } : r;
};
/** Aralığın kipi: açık → pinli → kilitli → açık (kalanı toplayan tek açık aralık pinlenemez / kilitlenemez). */
export const rangeWithGapMode = (r: HingeRange, ref: number, k: number): HingeRange => {
  const cur = hingeGapsAt(r.gaps, ref, r.count), next = cur ? cycleGapMode(cur, k) : null;
  return next ? { ...r, ref, gaps: next } : r;
};

/** KÜTÜPHANE AÇILIŞI (AccessoryService çağırır): kayıtlar bugünkü biçime getirilir; kayıt HİÇ yoksa (ilk açılış) her türden bir menteşe ve
 *  varsayılan "Standard set" eklenir — kapaklar ilk andan menteşelenir. Kullanıcı hepsini silerse kayıt boş kalır, yeniden eklenmez. */
export async function loadHingeLibrary(hingeRec: { list?: Hinge[] } | undefined, setRec: { list?: HingeSet[] } | undefined): Promise<void> {
  let hinges = Array.isArray(hingeRec?.list) ? hingeRec!.list!.filter(h => h && h.id).map(normalizeHinge) : null;
  if (!hinges) {
    hinges = HINGE_KINDS.map((k, i) => normalizeHinge({ id: `hinge-std-${k}`, kind: k, name: SEED_NAME[k], ...HINGE_DEFAULTS[k], createdAt: Date.now() + i }));
    await libraryPut('settings', { id: HINGES_ID, list: hinges });
  }
  useAppStore.getState().setHinges(hinges);
  let sets = Array.isArray(setRec?.list) ? setRec!.list!.filter(s => s && s.id).map(normalizeHingeSet) : null;
  if (!sets) {
    sets = [{ ...newHingeSet({ hinges, hingeSets: [] }), id: 'hset-standard', name: 'Standard set', isDefault: true }];
    await libraryPut('settings', { id: HINGE_SETS_ID, list: sets });
  }
  useAppStore.getState().setHingeSets(sets);
  await seedCatalogHinges();
}

/* ═════════════════════════════════════════ HAZIR MENTEŞELER (üretici kataloglarından) ═════════════════════════════════════════
   Her marka için yedi türün karşılığı + o markanın seti ("Blum set" …; varsayılan değil). Kütüphane yüklenince eklenir; kullanıcı silerse geri
   gelmez, düzenlerse düzenlemesi kalır (katalog sürümü artınca yalnız DOKUNULMAMIŞ hazır menteşeler / setler yenilenir). Rayların deseni
   (DrawerService.seedCatalogRails).
   ORTAK OKUMA (11 Ara 2026):
     · Tas Ø35 hepsinde. "Kenardan" (cupEdge) = katalogdaki C / K / E / TB (kapak kenarı ↔ tas KENARI) + 17.5. C bir ARALIK verilir (3–7 vb.);
       Blum / Grass / Häfele / DTC / Samet'te ortadaki 5 → 22.5; Hettich'in planlama örneklerinde C 4.5 → 22.
     · Vida deseni "aralık / kaçıklık": Blum ve Grass 45 / 9.5, Hettich TH 52 / 5.5, Häfele Metalla 310 ve Samet "48 eksen" 48 / 6, DTC C80
       "45 mm standard pattern" (45 / 9.5).
     · Vidalı tas: kılavuz delik Ø2.5 × 5 (Samet föyü Ø2.5 × 5; Hettich "ön delik en çok Ø2.5"). Dübelli (Ø8 / Ø10) sürümler katalogda var, hazır
       kayıtlar vidalı sürümdür.
     · Taban: haç (kanatlı) taban, sıralı delik 37 × 32 (Hettich "LR 37 / LA 32", Grass "mounting distance 37", Samet "L: 37", Häfele "37 / 32"),
       Euro vida deliği Ø5 × 12 (Hettich, Samet). İçerlek / kör / kırmada "önden" bizim çözümdeki anlamıyla (bkz. Hinge.bodyFront).
     · Kör köşe: tabanın kör panelin KENARINDAN mesafesi yalnız Grass'ta yazılı (Tiomos 110/90E, haç taban: X 26–28 → C 5'te 28); ötekilerde
       örnek DWG'deki 22 kaldı.
     · Kırma (kapaktan kapağa): taban mesafesi hiçbir föyde etiketli değil → 37.
   KAYNAKLAR
     Blum CLIP top BLUMOTION föyleri (71B3550 / 71T3550 spec: 45 · 9.5 · boss 13 · C 3–7; 71B7550 155°: boss 11.7, C 3–8; 79B9550 kör köşe 95°;
       79B3558/3598 +45°; 79T8500 köşe kırma — 155° / 170° menteşeyle birlikte).
     Hettich Sensys föyleri (8645i: TH 52 × 5.5, tas 12.8, sipariş 9071205 / 206 / 207; 8657i 165°; 8639i W45 / W90; Intermat 9930 köşe kırma: TH 52,
       tas 12.8).
     Grass Tiomos kataloğu (45 / 9.5, tas 12.6; 110/90E kör köşe; 110/45E 45° köşe; PCC pie-cut: 45 / 9.5, 12.6; Tiomos 160).
     Häfele UK kataloğu (Metalla 310 110°: 48 / 6, "min. 12.5", E 3–7, taban 37 / 32; Metalla SM 165°: 48 / 6, 12.5; Metalla 510 45° köşe: 48 / 6,
       13.5; "Post and Pie-Cut": 45 / 9.5, min. 11.5).
     Samet (Master: tas 12.5, 48 eksen; Star 165° / 45°: tas 11.2; Star köşe katlanır 48 eksen; föyde delik listesi Ø2.5 × 5, Ø5 × 12; L 37).
     DTC (C80: 45 mm desen, tas 11.5, C 3–6; kör köşe 90°: tas 11.3, C 3–7; C81 çapraz köşe 45°: 11.5; 55° köşe / kırma: 11.5, B 3–7).
     Canex, Yeniler: üretici teknik föy yayımlamıyor (yalnız perakende ürün sayfaları) → piyasanın yaygın 48 / 6 deseni, tas 11.5 — VARSAYIM. */
type CatNums = Partial<HingeNums>;
interface CatBrand { key: string; brand: string; base: HingeNums; cRange: string; source: string }
interface CatHinge { kind: HingeKind; model: string; code?: string; n?: CatNums; /** katalogda yazan (yoksa markanın genel okuması) */ seen?: string; guess?: string; /** kenar mesafesi aralığı markanınkinden farklıysa */ cr?: string }
const plate = { plate: 'cross' as HingePlate, bodyFront: 37, bodyGap: 32, bodyD: 5, bodyDepth: 12 };
const pilot = { screwD: 2.5, screwDepth: 5, cupD: 35 };
const BRANDS: Array<CatBrand & { hinges: CatHinge[] }> = [
  { key: 'blum', brand: 'Blum', cRange: 'C 3–7', source: 'Blum CLIP top BLUMOTION spec sheets', base: { ...pilot, ...plate, cupEdge: 22.5, cupDepth: 13, screwOff: 9.5, screwGap: 45 },
    hinges: [
      { kind: 'full', model: 'CLIP top BLUMOTION 110° overlay', code: '71B3550', seen: 'Ø35 × 13, screws 45 / 9.5, C 3–7' },
      { kind: 'half', model: 'CLIP top BLUMOTION 110° half overlay', code: '71B3650', seen: 'Ø35 × 13, screws 45 / 9.5 (9.5 mm cranked)' },
      { kind: 'inset', model: 'CLIP top BLUMOTION 110° inset', code: '71B3750', seen: 'Ø35 × 13, screws 45 / 9.5' },
      { kind: 'blind', model: 'CLIP top BLUMOTION blind corner 95°', code: '79B9550', n: { bodyFront: 22 }, seen: 'screws 45 / 9.5', guess: 'cup depth of the CLIP top family; plate distance from the blind panel edge not on the sheet (22 from the sample drawing)' },
      { kind: 'fold', model: 'CLIP top corner cabinet bi-fold hinge', code: '79T8500', seen: 'used with the 155° / 170° hinge on the side', guess: 'cup and screw pattern of the CLIP top family; plate distance from the door end 37' },
      { kind: 'wide', model: 'CLIP top BLUMOTION 155° zero protrusion', code: '71B7550', n: { cupDepth: 11.7 }, cr: 'C 3–8', seen: 'Ø35 × 11.7, screws 45 / 9.5, C 3–8' },
      { kind: 'angled', model: 'CLIP top BLUMOTION +45° angled, overlay', code: '79B3558', seen: 'screws 45 / 9.5', guess: 'cup depth of the CLIP top family' },
    ] },
  { key: 'hettich', brand: 'Hettich', cRange: 'C 3–7', source: 'Hettich Sensys catalogue and shop data', base: { ...pilot, ...plate, cupEdge: 22, cupDepth: 12.8, screwOff: 5.5, screwGap: 52 },
    hinges: [
      { kind: 'full', model: 'Sensys 8645i 110° overlay (B 12.5)', code: '9071205', seen: 'Ø35 × 12.8, TH 52 × 5.5, pilot max Ø2.5, plate LR 37 / LA 32, euro screws Ø5 × 12' },
      { kind: 'half', model: 'Sensys 8645i 110° half overlay (B 3)', code: '9071206', seen: 'Ø35 × 12.8, TH 52 × 5.5' },
      { kind: 'inset', model: 'Sensys 8645i 110° inset (B −4)', code: '9071207', seen: 'Ø35 × 12.8, TH 52 × 5.5' },
      { kind: 'blind', model: 'Sensys 8639i W90 angle hinge 95°', n: { bodyFront: 22 }, seen: 'TH 52 × 5.5, for blind panels at 90°', guess: 'cup depth of the Sensys family; plate distance from the blind panel edge not on the sheet (22 from the sample drawing)' },
      { kind: 'fold', model: 'Intermat 9930 corner cabinet folding door hinge', seen: 'TH 52 × 5.5, cup 12.8, opening 50° / 65°', guess: 'plate distance from the door end 37' },
      { kind: 'wide', model: 'Sensys 8657i 165° zero protrusion', seen: 'Ø35 × 12.8, TH 52 × 5.5' },
      { kind: 'angled', model: 'Sensys 8639i W45 angle hinge 95°', seen: 'TH 52 × 5.5, for 45° face angles', guess: 'cup depth of the Sensys family' },
    ] },
  { key: 'grass', brand: 'Grass', cRange: 'C 3–7', source: 'Grass Tiomos catalogue', base: { ...pilot, ...plate, cupEdge: 22.5, cupDepth: 12.6, screwOff: 9.5, screwGap: 45 },
    hinges: [
      { kind: 'full', model: 'Tiomos 110 overlay', seen: 'Ø35 × 12.6, screws 45 / 9.5, cross plate mounting distance 37' },
      { kind: 'half', model: 'Tiomos 110 half overlay', seen: 'Ø35 × 12.6, screws 45 / 9.5 (9.5 cranked)' },
      { kind: 'inset', model: 'Tiomos 110 inset', seen: 'Ø35 × 12.6, screws 45 / 9.5 (19 cranked)' },
      { kind: 'blind', model: 'Tiomos 110/90E blind corner', n: { bodyFront: 28 }, seen: 'screws 45 / 9.5, cross plate: drilling distance X 26–28 (28 at C 5, plate 0)' },
      { kind: 'fold', model: 'Tiomos PCC pie-cut corner', seen: 'Ø35 × 12.6, screws 45 / 9.5, connects two folding doors', guess: 'plate distance from the door end 37' },
      { kind: 'wide', model: 'Tiomos 160 wide angle', seen: 'screws 45 / 9.5', guess: 'cup depth of the Tiomos family' },
      { kind: 'angled', model: 'Tiomos 110/45E 45° angled cabinet', seen: 'screws 45 / 9.5 (Grass lists the 45° hinge as inset)', guess: 'cup depth of the Tiomos family' },
    ] },
  { key: 'hafele', brand: 'Häfele', cRange: 'E 3–7', source: 'Häfele catalogue', base: { ...pilot, ...plate, cupEdge: 22.5, cupDepth: 12.5, screwOff: 6, screwGap: 48 },
    hinges: [
      { kind: 'full', model: 'Metalla 310 110° full overlay 48/6', seen: 'Ø35, min. 12.5 deep, screws 48 / 6, E 3–7, plate 37 / 32' },
      { kind: 'half', model: 'Metalla 310 110° half overlay 48/6', seen: 'Ø35, min. 12.5 deep, screws 48 / 6' },
      { kind: 'inset', model: 'Metalla 310 110° inset 48/6', seen: 'Ø35, min. 12.5 deep, screws 48 / 6' },
      { kind: 'blind', model: 'Metalla SM blind corner 48/6', n: { bodyFront: 22 }, seen: 'screws 48 / 6', guess: 'cup depth of the 48/6 range; plate distance from the blind panel edge 22 (sample drawing)' },
      { kind: 'fold', model: 'Post and pie-cut hinge', n: { cupDepth: 11.5, screwOff: 9.5, screwGap: 45 }, seen: 'Ø35, min. 11.5 deep, screws 45 / 9.5', guess: 'plate distance from the door end 37' },
      { kind: 'wide', model: 'Metalla SM 165° 48/6', seen: 'Ø35 × 12.5, screws 48 / 6' },
      { kind: 'angled', model: 'Metalla 510 45° corner hinge 48/6', n: { cupDepth: 13.5 }, seen: 'Ø35 × 13.5, screws 48 / 6' },
    ] },
  { key: 'samet', brand: 'Samet', cRange: 'K 3–6', source: 'Samet catalogue and product data', base: { ...pilot, ...plate, cupEdge: 22.5, cupDepth: 12.5, screwOff: 6, screwGap: 48 },
    hinges: [
      { kind: 'full', model: 'Master soft-close straight, 48 axis', seen: 'Ø35 × 12.5, 48 axis, cup screw holes Ø2.5 × 5, plate L 37, euro holes Ø5 × 12', guess: 'door edge distance not on the sheet (K 5)' },
      { kind: 'half', model: 'Master soft-close half crank (9), 48 axis', seen: 'Ø35 × 12.5, 48 axis', guess: 'K 5' },
      { kind: 'inset', model: 'Master soft-close full crank (18), 48 axis', seen: 'Ø35 × 12.5, 48 axis', guess: 'K 5' },
      { kind: 'blind', model: 'Star 90° blind corner, 48 axis', n: { cupDepth: 11.2, bodyFront: 22 }, seen: '48 axis', guess: 'Star cup depth 11.2; plate distance from the blind panel edge 22 (sample drawing)' },
      { kind: 'fold', model: 'Star corner folding hinge, 48 axis', n: { cupDepth: 11.2 }, seen: '48 axis', guess: 'Star cup depth 11.2; plate distance from the door end 37' },
      { kind: 'wide', model: 'Star 165°, 48 axis', n: { cupDepth: 11.2 }, seen: 'Ø35 × 11.2' },
      { kind: 'angled', model: 'Star 45°, 48 axis', n: { cupDepth: 11.2 }, seen: 'Ø35 × 11.2' },
    ] },
  { key: 'dtc', brand: 'DTC', cRange: 'B 3–6', source: 'DTC catalogue and distributor data', base: { ...pilot, ...plate, cupEdge: 22.5, cupDepth: 11.5, screwOff: 9.5, screwGap: 45 },
    hinges: [
      { kind: 'full', model: 'C80 soft-close 110° full overlay', seen: 'Ø35 × 11.5, 45 mm standard pattern, B 3–6, plate on the 32 mm system' },
      { kind: 'half', model: 'C80 soft-close 110° half overlay', seen: 'Ø35 × 11.5, 45 mm pattern' },
      { kind: 'inset', model: 'C80 soft-close 110° inset (18 crank)', seen: 'Ø35 × 11.5, 45 mm pattern' },
      { kind: 'blind', model: 'Blind corner hinge 90°', n: { cupDepth: 11.3, bodyFront: 22 }, cr: 'B 3–7', seen: 'Ø35 × 11.3, 45 mm pattern, B 3–7', guess: 'plate distance from the blind panel edge 22 (sample drawing)' },
      { kind: 'fold', model: '55° corner / bi-fold hinge', cr: 'B 3–7', seen: 'Ø35 × 11.5, B 3–7', guess: '45 mm pattern of the range; plate distance from the door end 37' },
      { kind: 'wide', model: 'C80 155° full overlay', seen: 'Ø35 × 11.5' , guess: '45 mm pattern of the range' },
      { kind: 'angled', model: 'C81 cross corner 45°', seen: 'Ø35 × 11.5, 45 mm pattern, B 3–6' },
    ] },
  { key: 'canex', brand: 'Canex', cRange: '—', source: 'no technical sheet published by the maker', base: { ...pilot, ...plate, cupEdge: 22.5, cupDepth: 11.5, screwOff: 6, screwGap: 48 },
    hinges: [
      { kind: 'full', model: 'Hydraulic hinge, straight' }, { kind: 'half', model: 'Hydraulic hinge, half crank' }, { kind: 'inset', model: 'Hydraulic hinge, full crank' },
      { kind: 'blind', model: '90° hinge', n: { bodyFront: 22 } }, { kind: 'fold', model: 'Corner folding hinge' }, { kind: 'wide', model: '165° hinge' }, { kind: 'angled', model: '45° hinge' },
    ] },
  { key: 'yeniler', brand: 'Yeniler', cRange: '—', source: 'no technical sheet published by the maker', base: { ...pilot, ...plate, cupEdge: 22.5, cupDepth: 11.5, screwOff: 6, screwGap: 48 },
    hinges: [
      { kind: 'full', model: 'Cup hinge, straight' }, { kind: 'half', model: 'Cup hinge, half crank' }, { kind: 'inset', model: 'Cup hinge, full crank' },
      { kind: 'blind', model: '90° hinge', n: { bodyFront: 22 } }, { kind: 'fold', model: 'Corner folding hinge' }, { kind: 'wide', model: '165° hinge' }, { kind: 'angled', model: '45° hinge' },
    ] },
];
/** Hazır menteşe markaları (liste süzgeci bu sırayı kullanır). */
export const HINGE_BRANDS = BRANDS.map(b => b.brand);
const catId = (b: string, k: HingeKind) => `hinge-cat-${b}-${k}`;
function catalogHinge(b: CatBrand, c: CatHinge, createdAt = Date.now()): Hinge {
  const n = { ...b.base, ...c.n }, edge = `Cup centre ${n.cupEdge} from the door edge = edge distance ${round1(n.cupEdge - n.cupD / 2)} (catalogue range ${c.cr ?? b.cRange}) + half the cup.`;
  const note = c.seen
    ? `From the ${b.source}: ${c.seen}.${c.guess ? ` Assumed: ${c.guess}.` : ''} ${edge}`
    : `The maker publishes no technical sheet: these are the common 48 / 6 market values (cup 11.5 deep, edge distance 5). Check them against the hinge in hand.`;
  return normalizeHinge({ id: catId(b.key, c.kind), kind: c.kind, name: `${b.brand} ${c.model}`, brand: b.brand, code: c.code, note, ...n, createdAt });
}
const CATALOG_HINGES = BRANDS.flatMap(b => b.hinges.map(c => ({ b, c, id: catId(b.key, c.kind) })));
const CATALOG_SETS = BRANDS.map(b => ({ b, id: `hset-cat-${b.key}` }));
const catalogSet = (b: CatBrand, createdAt = Date.now()): HingeSet => normalizeHingeSet({
  id: `hset-cat-${b.key}`, name: `${b.brand} set`, isDefault: false, createdAt, top: 100, bottom: 100,
  byKind: Object.fromEntries(HINGE_KINDS.map(k => [k, catId(b.key, k)])), ranges: RANGE_SEED.map(([u, c]) => newHingeRange(u, c)),
});
const HINGE_CATALOG_KEY = 'yago.hinges.catalog', HINGE_CATALOG_V = 1;
/** Hazır menteşeleri + marka setlerini ekler (daha önce eklenmemiş olanlar — kullanıcının sildiği geri gelmez); sürüm artmışsa dokunulmamışları
 *  yeniler. Kütüphane yüklenince çağrılır. */
export async function seedCatalogHinges(): Promise<void> {
  let seen: { v: number; ids: string[] } = { v: 0, ids: [] };
  try { const raw = JSON.parse(localStorage.getItem(HINGE_CATALOG_KEY) ?? 'null') as typeof seen | null; if (raw && typeof raw === 'object') seen = { v: Number(raw.v) || 0, ids: Array.isArray(raw.ids) ? raw.ids : [] }; } catch { /* ilk kez */ }
  const st = useAppStore.getState(), stale = seen.v < HINGE_CATALOG_V;
  let hinges = st.hinges.map(h => {
    const c = stale && !h.updatedAt ? CATALOG_HINGES.find(x => x.id === h.id) : undefined;
    return c ? catalogHinge(c.b, c.c, h.createdAt) : h;
  });
  const addH = CATALOG_HINGES.filter(c => !seen.ids.includes(c.id) && !hinges.some(h => h.id === c.id));
  hinges = [...hinges, ...addH.map((c, i) => catalogHinge(c.b, c.c, Date.now() + i))];
  let sets = st.hingeSets;
  const addS = CATALOG_SETS.filter(c => !seen.ids.includes(c.id) && !sets.some(x => x.id === c.id));
  sets = [...sets, ...addS.map((c, i) => catalogSet(c.b, Date.now() + i))];
  try { localStorage.setItem(HINGE_CATALOG_KEY, JSON.stringify({ v: HINGE_CATALOG_V, ids: [...new Set([...seen.ids, ...CATALOG_HINGES.map(c => c.id), ...CATALOG_SETS.map(c => c.id)])] })); } catch { /* yok */ }
  if (addH.length || stale) await saveHinges(hinges);
  if (addS.length) await saveHingeSets(sets);
}

// ═════════════════════════════════════════ 3. ÇÖZÜM: kapak → bağlanacağı parça → tür → menteşe + yerler ═════════════════════════════════════════
/** Kanadın menteşe kenarı kapak düzleminde: hangi eksende (u yatay · v düşey) ve o eksenin hangi ucunda. Menteşesiz tiplerde null.
 *  Scene.doorHingeUV ile aynı sözleşme (önden bakışa göre sol / sağ; aynalı yüzlerde ters). */
export function hingeSideOf(g: Pick<DoorGroup, 'axis' | 'side'>, type: DoorType, leaf: number): { along: 'u' | 'v'; sign: Sg } | null {
  const L: Sg = (g.axis === 2 && g.side < 0) || (g.axis === 0 && g.side > 0) ? 1 : -1, T: Sg = g.axis === 1 && g.side > 0 ? -1 : 1;
  switch (type) {
    case 'left': return { along: 'u', sign: L };
    case 'right': return { along: 'u', sign: -L as Sg };
    case 'up': case 'fold': return { along: 'v', sign: T };
    case 'down': return { along: 'v', sign: -T as Sg };
    case 'double': return { along: 'u', sign: leaf === 0 ? -1 : 1 };
    default: return null;
  }
}
export const hingeKey = (leafId: string, leaf: number): string => `${leafId}:${leaf}`;
/** ÖNDEN BAKIŞTA menteşe kenarı ekranın hangi yanında (L / R / T / B) ve kenar boyunca ölçü (`at`: alt / sol uçtan) ekranda ters mi akıyor
 *  (aynalı yüzde yatay kenar sağdan sola). Kapak çizimleri ve "from left / right" etiketleri bunu okur. */
export function hingeScreen(g: Pick<DoorGroup, 'axis' | 'side'>, d: Pick<HingeDoor, 'type' | 'leaf' | 'upright'>): { side: 'L' | 'R' | 'T' | 'B'; flip: boolean } {
  const mirrorU = (g.axis === 2 && g.side < 0) || (g.axis === 0 && g.side > 0), mirrorV = g.axis === 1 && g.side > 0;
  const hs = hingeSideOf(g, d.type, d.leaf);
  if (!hs) return { side: 'L', flip: false };
  if (hs.along === 'u') return { side: (hs.sign < 0) !== mirrorU ? 'L' : 'R', flip: !d.upright && mirrorV };
  return { side: (hs.sign > 0) !== mirrorV ? 'T' : 'B', flip: mirrorU };
}
/** BAĞLANTI: menteşe tabanının oturduğu yüz ve "önden mesafe"nin ölçüldüğü çizgi.
 *   side   — kapağa DİK parça, kapağın arkasında (yan / dikme / üst / alt panel): taban parçanın kapak tarafındaki yüzünde, mesafe ÖN kenarından
 *            (içerlekte kapağın arka yüzünden) içeri.
 *   back   — kapakla AYNI düzlemde, menteşe kenarının yanında duran parça (kör panel · katlanır kapağın üst kanadı): taban ARKA yüzünde, mesafe
 *            kapağa bakan kenarından uzağa.
 *   corner — kapağa dik duran BAŞKA KAPAK (köşe dolabının kırma kapağı): taban o kapağın iç yüzünde, mesafe ucundan geriye. */
export interface HingeMount {
  vfId: string; door: boolean; mode: 'side' | 'back' | 'corner'; box: CavityBox;
  /** parçanın kalınlığı · bini: kapağın parçanın kalınlığını ne kadar örttüğü (side; içerlekte ≤ 0) */ t: number; ov: number;
  face: { axis: Ax; coord: number; n: Sg };
  dep: { axis: Ax; ref: number; dir: Sg };
}
export interface HingeItem {
  i: number; /** kenar boyunca, kapağın alt (sol) ucundan */ at: number; soft: boolean; /** elle sabitlenmiş yeri (yoksa kendiliğinden) */ spot: HingeSpot | null;
  /** delinebilir mi (arkasında bağlanacak parça var) */ ok: boolean; note: string | null;
  /** eşit dizilimde sapmasız yeri · elle verilen sapma (elle yer de sapma sayılır) · yeri elle belirlenmiş (kendiliğinden kaydırılmaz) */ base: number; dev: number; fixed: boolean;
}
/** Kapağın o anki dizilimi: kip · o boydaki aralık zinciri (eşit kipte yerlerden okunur, hepsi "açık") · setin uç mesafeleri · kapağın kendi dizilimi mi. */
export interface HingeDoorLayout { mode: HingeLayoutMode; gaps: GapSpec[]; bottom: number; top: number; own: boolean }
export interface HingeDoor {
  key: string; groupId: string; leafId: string; leaf: number; vfId: string; panelId: string; num: number; type: DoorType; box: CavityBox;
  /** kapak ekseni + dışa yön · kenara dik eksen + kapağın içine yön · kenar boyunca eksen */ na: Ax; ns: Sg; wa: Ax; ws: Sg; ea: Ax;
  /** menteşe kenarının ve kapağın iç yüzünün koordinatı · kenar boyu · genişlik · kalınlık */ edge: number; inner: number; length: number; width: number; thickness: number;
  /** kenar düşey mi (üst / alt değil sol / sağ menteşe) */ upright: boolean;
  set: HingeSet | null; /** kapak grubunda menteşe kapalı ya da bu kapakta kapalı */ off: boolean; spec: DoorHingeSpec | undefined; custom: boolean;
  autoKind: HingeKind | null; kind: HingeKind; hinge: Hinge | null; mount: HingeMount | null; layout: HingeDoorLayout;
  /** `notes` = sorunlar (yerleşmeyen / çakışan menteşe) · `infos` = bilgi (kendiliğinden kaydırılan menteşe) */
  items: HingeItem[]; notes: string[]; infos: string[]; error: string | null;
}
const thinAxis = (b: CavityBox): Ax => { const d = [0, 1, 2].map(i => b.max[i] - b.min[i]); return d.indexOf(Math.min(...d)) as Ax; };
const lap = (a: CavityBox, b: CavityBox, i: number): number => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]);
interface Host { vfId: string; box: CavityBox; thin: Ax; door: boolean }

let _memo: { key: unknown[]; map: Map<string, HingeDoor[]> } | null = null;
/** Gövdenin menteşeli kapaklarının çözümü (üye sırasıyla). Depo dizileri değişmedikçe aynı sonuç döner (delik kesicileri panel başına sorar). */
export function bodyHinges(shapeId: string, st: St = useAppStore.getState()): HingeDoor[] {
  const key = [st.shapes, st.doorGroups, st.hinges, st.hingeSets];
  if (!_memo || _memo.key.some((x, i) => x !== key[i])) _memo = { key, map: new Map() };
  let out = _memo.map.get(shapeId);
  if (!out) { out = solveBody(shapeId, st); _memo.map.set(shapeId, out); }
  return out;
}
export const groupHinges = (g: Pick<DoorGroup, 'id' | 'shapeId'>, st: St = useAppStore.getState()): HingeDoor[] => bodyHinges(g.shapeId, st).filter(d => d.groupId === g.id);

function solveBody(shapeId: string, st: St): HingeDoor[] {
  const groups = st.doorGroups.filter(g => g.shapeId === shapeId), parent = groups.length ? shapeById(shapeId, st.shapes) : undefined;
  if (!parent) return [];
  const hosts: Host[] = [];
  for (const p of childPanelsOf(shapeId, st.shapes)) {
    const vfId = (p.parameters as { virtualFaceId?: string } | undefined)?.virtualFaceId, box = vfId ? panelLocalBox(p, parent) : null;
    if (vfId && box) hosts.push({ vfId, box, thin: thinAxis(box), door: isDoorPanel(p) });
  }
  const defSet = defaultHingeSet(st), out: HingeDoor[] = [];
  for (const g of groups) {
    const set = g.hingeSetId === null ? null : (g.hingeSetId ? st.hingeSets.find(s => s.id === g.hingeSetId) : undefined) ?? defSet;
    const { u, v } = planeAxes(g.axis);
    let i = 0;
    for (const leaf of doorLeaves(g.tree)) {
      const n = doorLeafMembers(leaf.type), first = i;
      i += n;
      for (let k = 0; k < n; k++) {
        const hs = hingeSideOf(g, leaf.type, k), vfId = g.memberVfIds[first + k], panel = hs && vfId ? panelOfVf(vfId, st.shapes) : undefined, box = panel ? panelLocalBox(panel, parent) : null;
        if (!hs || !vfId || !panel || !box) continue;
        const wa = (hs.along === 'u' ? u : v) as Ax, ea = (hs.along === 'u' ? v : u) as Ax, na = g.axis, ns = g.side, ws = -hs.sign as Sg;
        // Katlanır (fold) kapağın alt kanadı üst kanada bağlanır (kırma menteşe); üst kanat gövdeye.
        const sibling = leaf.type === 'fold' && k === 1 ? g.memberVfIds[first] : undefined;
        out.push(solveDoor({
          key: hingeKey(leaf.id, k), groupId: g.id, leafId: leaf.id, leaf: k, vfId, panelId: panel.id, num: first + k + 1, type: leaf.type, box, na, ns, wa, ws, ea,
          edge: hs.sign > 0 ? box.max[wa] : box.min[wa], inner: ns > 0 ? box.min[na] : box.max[na],
          length: round1(box.max[ea] - box.min[ea]), width: round1(box.max[wa] - box.min[wa]), thickness: round1(box.max[na] - box.min[na]), upright: ea === 1,
        }, g, set, hosts, sibling, st));
      }
    }
  }
  return out;
}
type DoorGeo = Pick<HingeDoor, 'key' | 'groupId' | 'leafId' | 'leaf' | 'vfId' | 'panelId' | 'num' | 'type' | 'box' | 'na' | 'ns' | 'wa' | 'ws' | 'ea' | 'edge' | 'inner' | 'length' | 'width' | 'thickness' | 'upright'>;
/** Bağlanacak parça: `want` türüne göre aranır (tür yoksa bini durumundan türü de verir). */
function findMount(d: DoorGeo, hosts: Host[], want: HingeKind | null, sibling: string | undefined): { mount: HingeMount; kind: HingeKind } | null {
  const X = (c: number) => d.ws * (c - d.edge), Z = (c: number) => -d.ns * (c - d.inner);
  const span = (b: CavityBox, ax: Ax, f: (c: number) => number): P2 => { const a = f(b.min[ax]), c = f(b.max[ax]); return [Math.min(a, c), Math.max(a, c)]; };
  const need = Math.min(60, d.length * 0.3), others = hosts.filter(h => h.vfId !== d.vfId);
  const pick = (list: Host[], ok: (h: Host, x: P2, z: P2) => boolean): { h: Host; x: P2; z: P2 } | null => {
    let best: { h: Host; x: P2; z: P2; s: number } | null = null;
    for (const h of list) {
      const s = lap(h.box, d.box, d.ea); if (s < need) continue;
      const x = span(h.box, d.wa, X), z = span(h.box, d.na, Z);
      if (ok(h, x, z) && (!best || s > best.s + 0.5 || (Math.abs(s - best.s) <= 0.5 && Math.abs(x[1]) < Math.abs(best.x[1])))) best = { h, x, z, s };
    }
    return best;
  };
  const atMax = (b: CavityBox, ax: Ax, sign: number) => (sign > 0 ? b.max[ax] : b.min[ax]);
  const side = () => {
    const r = pick(others.filter(h => !h.door && h.thin === d.wa), (_h, x, z) => x[0] < 25 && x[1] > -25 && z[1] > 30 && z[0] < 25); if (!r) return null;
    const ov = r.x[1];
    return {
      vfId: r.h.vfId, door: false, mode: 'side' as const, box: r.h.box, t: round1(r.x[1] - r.x[0]), ov: round1(ov),
      face: { axis: d.wa, coord: atMax(r.h.box, d.wa, d.ws), n: d.ws },
      dep: { axis: d.na, ref: ov < 0.5 ? d.inner : atMax(r.h.box, d.na, d.ns), dir: -d.ns as Sg },
    };
  };
  const back = (doors: boolean) => {
    const r = pick(others.filter(h => h.door === doors && h.thin === d.na && (!sibling || !doors || h.vfId === sibling)),
      (_h, x, z) => x[1] <= 3 && x[1] > -25 && x[0] < x[1] - 30 && z[1] > -d.thickness - 12 && z[0] < 12 && z[1] - z[0] < 60); if (!r) return null;
    return {
      vfId: r.h.vfId, door: doors, mode: 'back' as const, box: r.h.box, t: round1(r.z[1] - r.z[0]), ov: 0,
      face: { axis: d.na, coord: atMax(r.h.box, d.na, -d.ns), n: -d.ns as Sg },
      dep: { axis: d.wa, ref: atMax(r.h.box, d.wa, d.ws), dir: -d.ws as Sg },
    };
  };
  const corner = () => {
    const r = pick(others.filter(h => h.door && h.thin === d.wa), (_h, x, z) => x[1] <= 4 && x[1] > -25 && z[1] < 25 && z[0] < -60); if (!r) return null;
    return {
      vfId: r.h.vfId, door: true, mode: 'corner' as const, box: r.h.box, t: round1(r.x[1] - r.x[0]), ov: 0,
      face: { axis: d.wa, coord: atMax(r.h.box, d.wa, -d.ws), n: -d.ws as Sg },
      dep: { axis: d.na, ref: atMax(r.h.box, d.na, -d.ns), dir: d.ns },
    };
  };
  const byOverlay = (m: HingeMount): HingeKind => (m.ov < 0.5 ? 'inset' : m.ov > m.t * 0.6 ? 'full' : 'half');
  if (sibling) { const m = back(true); return m ? { mount: m, kind: want ?? 'fold' } : null; }
  if (want === 'fold') { const m = corner() ?? back(true) ?? back(false) ?? side(); return m ? { mount: m, kind: 'fold' } : null; }
  if (want === 'blind') { const m = back(false) ?? side(); return m ? { mount: m, kind: 'blind' } : null; }
  const s = side();
  if (s) return { mount: s, kind: want ?? byOverlay(s) };
  const b = back(false);
  return b ? { mount: b, kind: want ?? 'blind' } : null;
}
function solveDoor(d: DoorGeo, g: DoorGroup, set: HingeSet | null, hosts: Host[], sibling: string | undefined, st: St): HingeDoor {
  const spec = g.hinges?.[d.key], off = g.hingeSetId === null || !!spec?.off;
  const custom = !!spec && (spec.kind != null || spec.hingeId != null || spec.count != null || !!spec.pos?.some(Boolean) || spec.soft != null || !!spec.off || spec.mode != null);
  const auto = findMount(d, hosts, null, sibling), found = spec?.kind ? findMount(d, hosts, spec.kind, sibling) : auto;
  const kind: HingeKind = spec?.kind ?? auto?.kind ?? 'full', mount = found?.mount ?? null;
  const bottom = set?.bottom ?? 100, top = set?.top ?? 100;
  const base = { ...d, set, off, spec, custom, autoKind: auto?.kind ?? null, kind, mount };
  if (off) return { ...base, hinge: null, items: [], notes: [], infos: [], error: null, layout: { mode: 'even', gaps: [], bottom, top, own: false } };
  const hinge = (spec?.hingeId ? st.hinges.find(h => h.id === spec.hingeId) : undefined) ?? (set?.byKind[kind] ? st.hinges.find(h => h.id === set.byKind[kind]) : undefined) ?? null;
  const range = set ? hingeRangeFor(set, d.length) : null, count = Math.max(1, Math.min(HINGE_MAX, Math.round(spec?.count ?? range?.count ?? 2)));
  // Dizilim: kapağın kendi dizilimi (`spec.mode`) · yoksa boy aralığınınki (adet aynıysa) · yoksa düz eşit.
  const own = spec?.mode != null, plan = hingeLayoutSpots(d.length, count, bottom, top, own ? spec : range && range.count === count ? range : null, spec?.pos);
  const ats = plan.ats, isFixed = (i: number) => !!spec?.pos?.[i] || plan.mode === 'gaps' || plan.dev[i] !== 0;
  const softOf = (i: number) => spec?.soft?.[i] ?? range?.soft[i] ?? softDefault(count)[i];
  let error: string | null = null;
  if (d.thickness > g.thickness + 3) error = 'This door is turned (angled) — hinges on turned doors are not placed yet';
  else if (!set) error = 'No hinge set yet — add one under Accessories › Hinge sets';
  else if (!hinge) error = `The set "${set.name}" has no hinge for ${HINGE_KIND_LABEL[kind].toLowerCase()} doors`;
  else if (!mount) error = spec?.kind ? `Nothing to mount a ${HINGE_KIND_LABEL[kind].toLowerCase()} hinge on at the hinge side` : 'No panel at the hinge side to carry the hinges';
  /* YER DENETİMİ — 0 uygun · 1 arkasında bağlanacak parça yok (parça o yüksekliğe uzanmıyor) · 2 taban delikleri parçanın dışına düşüyor (parça
     yeterince derin değil) · 3 taban bir rafa / panele denk geliyor.
     KURTAR: yeri KENDİLİĞİNDEN gelen menteşe 1 / 3 durumunda en yakın uygun yere kaydırılır (4 mm adımla; uçtaki menteşe önce kapağın ortasına
     doğru, bulunamazsa uca doğru; uca 40 mm'den, komşu menteşeye 60 mm'den fazla yaklaşmaz). Elle verilen yer kaydırılmaz — sorunu yazılır. */
  const probe = (at: number): 0 | 1 | 2 | 3 => {
    if (!hinge || !mount) return 0;
    const e = d.box.min[d.ea] + at, m = hinge.plate === 'cross' ? hinge.bodyGap / 2 + 3 : 5, da = mount.dep.axis;
    const far = mount.dep.ref + mount.dep.dir * (hinge.bodyFront + (hinge.plate === 'inline' ? hinge.bodyGap : 0));
    if (e < mount.box.min[d.ea] + m || e > mount.box.max[d.ea] - m) return 1;
    if (far < mount.box.min[da] + 2 || far > mount.box.max[da] - 2) return 2;
    return plateClash(d, mount, hinge, e, hosts) ? 3 : 0;
  };
  const infos: string[] = [];
  if (!error && hinge && mount) ats.forEach((at, i) => {
    const st0 = probe(at);
    if (isFixed(i) || st0 === 0 || st0 === 2) return;
    const free = (to: number) => to >= 40 && to <= d.length - 40 && ats.every((o, j) => j === i || Math.abs(o - to) >= 60) && probe(to) === 0;
    const end = count > 1 && (i === 0 || i === count - 1), inward = i === 0 ? 1 : -1;
    const tries: number[] = [];
    for (let step = 4; step <= 240; step += 4) { if (end) tries.push(inward * step); else tries.push(step, -step); }
    if (end) for (let step = 4; step <= 60; step += 4) tries.push(-inward * step);
    const hit = tries.find(t => free(at + t));
    if (hit == null) return;
    ats[i] = at + hit;
    infos.push(`Hinge ${i + 1} moved ${Math.abs(hit)} mm ${st0 === 3 ? 'to clear a panel' : 'to sit on the panel behind it'}`);
  });
  const PROBLEM = ['', 'no panel behind it', 'the mounting holes fall off the panel', 'meets a shelf or panel — move it'];
  const notes: string[] = [], items: HingeItem[] = ats.map((at, i) => {
    const state = error ? 0 : probe(at), note = state ? `Hinge ${i + 1}: ${PROBLEM[state]}` : null;
    if (note) notes.push(note);
    const fixed = isFixed(i);
    return { i, at: round1(at), soft: !!softOf(i), spot: spec?.pos?.[i] ?? null, ok: !error && state !== 1 && state !== 2, note, base: round1(plan.base[i]), dev: fixed && plan.mode === 'even' ? round1(at - plan.base[i]) : 0, fixed };
  });
  const layout: HingeDoorLayout = { mode: plan.mode, gaps: plan.gaps ?? gapsFromSpots(d.length, ats).map(g => ({ value: g.value, locked: false })), bottom, top, own };
  if (!error && hinge && hinge.cupEdge - hinge.cupD / 2 < 0.5) notes.push('The cup breaks through the edge of the door');
  if (!error && hinge && hinge.cupDepth > d.thickness - 1) notes.push('The cup is deeper than the door is thick');
  return { ...base, hinge, items, notes, infos, error, layout };
}
/** Tabanın kapladığı yer başka bir panele (raf / dikme) giriyor mu. */
function plateClash(d: DoorGeo, m: HingeMount, h: Hinge, e: number, hosts: Host[]): boolean {
  const lo: Vec3 = [0, 0, 0], hi: Vec3 = [0, 0, 0], set = (ax: Ax, a: number, b: number) => { lo[ax] = Math.min(a, b); hi[ax] = Math.max(a, b); };
  set(m.face.axis, m.face.coord + m.face.n * 0.5, m.face.coord + m.face.n * 14);
  set(m.dep.axis, m.dep.ref + m.dep.dir * (h.bodyFront - 20), m.dep.ref + m.dep.dir * (h.bodyFront + (h.plate === 'inline' ? h.bodyGap : 0) + 22));
  const half = h.plate === 'cross' ? h.bodyGap / 2 + 11 : 9;
  set(d.ea, e - half, e + half);
  return hosts.some(o => !o.door && o.vfId !== m.vfId && [0, 1, 2].every(i => Math.min(o.box.max[i], hi[i]) - Math.max(o.box.min[i], lo[i]) > 1));
}
/** Kapak şemasındaki menteşe işaretleri: kapak (`yaprak:kanat`) → menteşelerin menteşe kenarı boyunca EKRANDAKİ yeri (düşey kenarda alttan,
 *  yatay kenarda soldan 0…1) + frenli mi + yerleşiyor mu. */
export function doorHingeMarks(g: DoorGroup, st: St = useAppStore.getState()): Record<string, Array<{ f: number; soft: boolean; ok: boolean }>> {
  const out: Record<string, Array<{ f: number; soft: boolean; ok: boolean }>> = {};
  for (const d of groupHinges(g, st)) {
    if (d.off || !d.items.length) continue;
    const flip = hingeScreen(g, d).flip, L = Math.max(1, d.length);
    out[d.key] = d.items.map(it => ({ f: flip ? 1 - it.at / L : it.at / L, soft: it.soft, ok: it.ok && !d.error }));
  }
  return out;
}
/** Gövdedeki menteşe adedi: toplam · frenli (liste / özet için). */
export function hingeTotals(doors: HingeDoor[]): { n: number; soft: number; doors: number } {
  const live = doors.filter(d => !d.off && !d.error);
  return { n: live.reduce((a, d) => a + d.items.length, 0), soft: live.reduce((a, d) => a + d.items.filter(i => i.soft).length, 0), doors: live.length };
}

// ═════════════════════════════════════════ 4. DELİKLER → kesiciler (gövde-yerel) ═════════════════════════════════════════
export interface HingeHole { center: Vec3; dir: Vec3; d: number; depth: number; id: string; kind: 'hinge-cup' | 'hinge-screw' | 'hinge-plate' }
/** Bir menteşenin delikleri: `door` kapağa (tas + iki vida, iç yüzden dışa), `body` bağlandığı parçaya (taban; kanatlıda üst üste, "I" tabanda art arda). */
export function hingeHolesAt(d: HingeDoor, it: HingeItem): { door: HingeHole[]; body: HingeHole[] } {
  const h = d.hinge, m = d.mount; if (!h || !m || !it.ok) return { door: [], body: [] };
  const e = d.box.min[d.ea] + it.at, out: Vec3 = [0, 0, 0]; out[d.na] = d.ns;
  const P = (w: number, along: number): Vec3 => { const p: Vec3 = [0, 0, 0]; p[d.na] = d.inner; p[d.wa] = d.edge + d.ws * w; p[d.ea] = along; return p; };
  const tag = `${d.groupId}:${d.key}:${it.i}`;
  const door: HingeHole[] = [{ center: P(h.cupEdge, e), dir: out, d: h.cupD, depth: h.cupDepth, id: `${tag}:cup`, kind: 'hinge-cup' }];
  if (h.screwD > 0 && h.screwDepth > 0) for (const s of [-1, 1]) door.push({ center: P(h.cupEdge + h.screwOff, e + (s * h.screwGap) / 2), dir: out, d: h.screwD, depth: h.screwDepth, id: `${tag}:s${s}`, kind: 'hinge-screw' });
  const into: Vec3 = [0, 0, 0]; into[m.face.axis] = -m.face.n;
  const Q = (dist: number, along: number): Vec3 => { const p: Vec3 = [0, 0, 0]; p[m.face.axis] = m.face.coord; p[m.dep.axis] = m.dep.ref + m.dep.dir * dist; p[d.ea] = along; return p; };
  const pts: Array<[number, number]> = h.plate === 'cross' ? [[h.bodyFront, e - h.bodyGap / 2], [h.bodyFront, e + h.bodyGap / 2]] : [[h.bodyFront, e], [h.bodyFront + h.bodyGap, e]];
  const body: HingeHole[] = pts.map(([dist, along], k) => ({ center: Q(dist, along), dir: into, d: h.bodyD, depth: h.bodyDepth, id: `${tag}:p${k}`, kind: 'hinge-plate' }));
  return { door, body };
}
/** PanelEngine son geçişte sorar: bu panelin (kapak ya da menteşe taşıyan parça) menteşe delikleri. */
export function hingeHoleCuttersFor(panel: { parameters?: Record<string, unknown> }, st: St = useAppStore.getState()): HoleCutter[] {
  const pp = panel.parameters as { parentShapeId?: string; virtualFaceId?: string } | undefined;
  if (!pp?.parentShapeId || !pp.virtualFaceId || !st.doorGroups.length || !st.hinges.length) return [];
  const out: HoleCutter[] = [];
  for (const d of bodyHinges(pp.parentShapeId, st)) {
    if (d.off || d.error || !d.hinge || !d.mount) continue;
    const isDoor = d.vfId === pp.virtualFaceId, isHost = d.mount.vfId === pp.virtualFaceId;
    if (!isDoor && !isHost) continue;
    for (const it of d.items) {
      const hs = hingeHolesAt(d, it);
      for (const x of isDoor ? hs.door : hs.body) out.push(holeCutterOf({ center: x.center, dir: x.dir, radius: Math.max(0.25, x.d / 2), depth: Math.max(0.5, x.depth) }, [0, 0, 0], `hg:${x.id}`,
        { kind: x.kind, doorGroupId: d.groupId, leafId: d.leafId, hingeId: d.hinge.id, soft: it.soft }));
    }
  }
  return out;
}
/** Gövdenin bütün menteşe deliklerinin imzası: değişince yalnız deliği değişen paneller yeniden üretilir. */
function holeSig(shapeId: string, st: St): string {
  const parts: string[] = [];
  for (const d of bodyHinges(shapeId, st)) {
    if (d.off || d.error || !d.hinge || !d.mount) continue;
    for (const it of d.items) { const hs = hingeHolesAt(d, it); for (const x of [...hs.door, ...hs.body]) parts.push(`${x.center.map(round1).join(',')}/${x.d}/${x.depth}`); }
  }
  return parts.join(';');
}
/* YENİLEME: menteşeyi etkileyen bir şey değişince (kapak ağacı / tipi, kapak özelinde ayar, kütüphanedeki menteşe ya da set) delikleri değişen
   gövdelerin YALNIZ o panelleri yeniden üretilir. Kapak geometrisini değiştiren işlemler zaten gövdeyi üretir (delikler orada gelir); burası
   üretim tetiklemeyen değişiklikleri (tip, set seçimi, kütüphane) yakalar. Atölye / örnek kasa kurulurken (sahne kenarda) dokunulmaz. */
const _sigs = new Map<string, string>();
let _queued = false;
function refreshHingeHoles(): void {
  _queued = false;
  const st = useAppStore.getState();
  if (st.drawerEdit || st.drawerSampleBusy) return;
  const bodies = new Set(st.doorGroups.map(g => g.shapeId));
  for (const id of [..._sigs.keys()]) if (!bodies.has(id)) _sigs.delete(id);
  for (const id of bodies) {
    if (!shapeById(id, st.shapes)) continue;
    const sig = holeSig(id, st);
    if (sig === (_sigs.get(id) ?? '')) continue;
    _sigs.set(id, sig);
    void requestRebuild(id, { connectorsOnly: true }).catch(e => console.warn('[YAGO][MENTEŞE] delikler yenilenemedi:', e));
  }
}
useAppStore.subscribe((st, prev) => {
  if (_queued || (st.doorGroups === prev.doorGroups && st.hinges === prev.hinges && st.hingeSets === prev.hingeSets)) return;
  _queued = true;
  setTimeout(refreshHingeHoles, 260);
});

// ═════════════════════════════════════════ 5. KAPAK ÖZELİNDE AYAR ═════════════════════════════════════════
/** Kapak grubunun seti: kimlik · `null` = menteşe yok · `undefined` = kütüphanenin varsayılanı. */
export function setDoorHingeSet(groupId: string, id: string | null | undefined): void {
  const st = useAppStore.getState(), g = st.doorGroups.find(x => x.id === groupId); if (!g || g.hingeSetId === id) return;
  const next = { ...g }; if (id === undefined) delete next.hingeSetId; else next.hingeSetId = id;
  useAppStore.setState({ doorGroups: st.doorGroups.map(x => (x.id === groupId ? next : x)) });
}
function writeSpec(groupId: string, key: string, fn: (s: DoorHingeSpec) => DoorHingeSpec | null): void {
  const st = useAppStore.getState(), g = st.doorGroups.find(x => x.id === groupId); if (!g) return;
  const map = { ...(g.hinges ?? {}) }, next = fn({ ...(map[key] ?? {}) });
  const empty = !next || (next.kind == null && next.hingeId == null && next.count == null && !next.pos?.some(Boolean) && next.soft == null && !next.off && next.mode == null);
  if (empty) delete map[key]; else map[key] = next!;
  st.updateDoorGroup(groupId, { hinges: Object.keys(map).length ? map : undefined });
}
/** Kapağın elle ayarını siler: tür, menteşe, adet, yerler ve frenli yeniden setten gelir. */
export const resetDoorHinge = (d: Pick<HingeDoor, 'groupId' | 'key'>): void => writeSpec(d.groupId, d.key, () => null);
export const setDoorHingeOff = (d: Pick<HingeDoor, 'groupId' | 'key'>, off: boolean): void => writeSpec(d.groupId, d.key, s => ({ ...s, off: off || undefined }));
/** Tür (null = kendiliğinden, bini durumundan). Elle seçilmiş menteşe türle uyuşmuyorsa bırakılır. */
export function setDoorHingeKind(d: Pick<HingeDoor, 'groupId' | 'key'>, kind: HingeKind | null): void {
  writeSpec(d.groupId, d.key, s => {
    const h = s.hingeId ? useAppStore.getState().hinges.find(x => x.id === s.hingeId) : undefined;
    return { ...s, kind: kind ?? undefined, hingeId: h && kind && h.kind !== kind ? undefined : s.hingeId };
  });
}
/** Menteşe (null = setin o türe verdiği). */
export const setDoorHingeModel = (d: Pick<HingeDoor, 'groupId' | 'key'>, hingeId: string | null): void => writeSpec(d.groupId, d.key, s => ({ ...s, hingeId: hingeId ?? undefined }));
/** Kapak özelinde bir menteşe ayarı yazılırken o anki düzen (adet · frenli) kayda alınır: sonradan boy aralığı değişse de elle verilen ayar
 *  hangi menteşeye aitse onda kalır. */
const frozen = (d: HingeDoor): Required<Pick<DoorHingeSpec, 'count' | 'soft'>> => ({ count: d.items.length, soft: d.items.map(i => i.soft) });
/** Kapağın o anki dizilimi kayda yazılacak biçimde (eski "elle yer" kayıtları sapmaya çevrilir). Düz eşitse ve boy aralığı da düz eşitse yazılmaz. */
function layoutOf(d: HingeDoor, mode: HingeLayoutMode, dev: number[], gaps: GapSpec[] | null): Pick<DoorHingeSpec, 'mode' | 'dev' | 'gaps' | 'pos'> {
  if (mode === 'gaps' && gaps) return { mode: 'gaps', gaps, dev: undefined, pos: undefined };
  const r = d.set ? hingeRangeFor(d.set, d.length) : null, plain = !r || r.count !== dev.length || (r.mode !== 'gaps' && !r.dev?.some(Boolean));
  return { mode: dev.some(Boolean) || !plain ? 'even' : undefined, dev: dev.some(Boolean) ? dev.map(round1) : undefined, gaps: undefined, pos: undefined };
}
const writeLayout = (d: HingeDoor, count: number, soft: boolean[], lay: Pick<DoorHingeSpec, 'mode' | 'dev' | 'gaps' | 'pos'>): void =>
  writeSpec(d.groupId, d.key, s => ({ ...s, count, soft, ...lay }));
export function setDoorHingeCount(d: HingeDoor, n: number): void {
  const count = Math.max(1, Math.min(HINGE_MAX, Math.round(n))), f = frozen(d);
  if (count === f.count && d.spec?.count != null) return;
  // Frenli: uçlar korunur, yeni gelenler frensiz. Dizilim: uçlar (uç sapması / uç aralığı ve kipi) korunur, aradakiler yeniden eşit dağılır.
  const soft = Array.from({ length: count }, (_, i) => (i === 0 ? f.soft[0] : i === count - 1 ? f.soft[f.count - 1] : f.soft[i] ?? false) ?? true);
  if (d.layout.mode === 'gaps') {
    const g = d.layout.gaps, b = g[0], t = g[g.length - 1];
    return writeLayout(d, count, soft, layoutOf(d, 'gaps', [], gapsFromSpots(d.length, hingeSpots(d.length, count, b?.value ?? d.layout.bottom, t?.value ?? d.layout.top), [b, t])));
  }
  const dev = Array.from({ length: count }, (_, i) => (i === 0 ? d.items[0]?.dev : i === count - 1 && f.count > 1 ? d.items[f.count - 1]?.dev : 0) || 0);
  writeLayout(d, count, soft, layoutOf(d, 'even', dev, null));
}
/** Dizilim kipi: aralıklara geçerken o anki yerler zincire çevrilir (uçlar kilitli); eşite dönerken sapmalar sıfırlanır. */
export function setDoorHingeMode(d: HingeDoor, mode: HingeLayoutMode): void {
  if (mode === d.layout.mode) return;
  const f = frozen(d);
  if (mode === 'gaps') return writeLayout(d, f.count, f.soft, layoutOf(d, 'gaps', [], gapsFromSpots(d.length, d.items.map(i => i.at))));
  // Eşit: boy aralığı aralık kipindeyse kapağın "eşit" seçimi yazılır (yoksa sete dönmüş olur).
  writeLayout(d, f.count, f.soft, layoutOf(d, 'even', d.items.map(() => 0), null));
}
/** SAPMA (eşit dizilim): menteşe eşit yerinden `v` mm kayar (+ üst / sağ uca doğru); kapağın içinde tutulur. 0 = yeniden eşit yerinde. */
export function setDoorHingeDev(d: HingeDoor, i: number, v: number): void {
  const f = frozen(d), it = d.items[i]; if (!it || d.layout.mode !== 'even') return;
  const dev = d.items.map(x => x.dev);
  dev[i] = round1(Math.max(20 - it.base, Math.min(d.length - 20 - it.base, v)));
  writeLayout(d, f.count, f.soft, layoutOf(d, 'even', dev, null));
}
/** Uç mesafesi (eşit dizilim): en alttaki / en üstteki menteşenin uçtan mesafesi — o menteşenin sapması olarak yazılır. */
export function setDoorHingeEnd(d: HingeDoor, e: 0 | 1, v: number): void {
  const n = d.items.length, i = e ? n - 1 : 0, it = d.items[i]; if (!it) return;
  setDoorHingeDev(d, i, (e ? d.length - v : v) - it.base);
}
/** ARALIK değeri (aralık kipi): fark açık aralıklara oranla dağılır; girilen aralık pinlenir. Eşit kipteyken çağrılırsa önce zincire çevrilir. */
export function setDoorHingeGap(d: HingeDoor, k: number, v: number): void {
  const f = frozen(d), cur = d.layout.mode === 'gaps' ? d.layout.gaps : gapsFromSpots(d.length, d.items.map(i => i.at));
  writeLayout(d, f.count, f.soft, layoutOf(d, 'gaps', [], editHingeGap(cur, k, v, d.length)));
}
/** Aralığın kipi: açık → pinli → kilitli → açık. */
export function cycleDoorHingeGap(d: HingeDoor, k: number): void {
  if (d.layout.mode !== 'gaps') return;
  const f = frozen(d), next = cycleGapMode(d.layout.gaps, k);
  if (next) writeLayout(d, f.count, f.soft, layoutOf(d, 'gaps', [], next));
}
export function setDoorHingeSoft(d: HingeDoor, i: number | 'all', on: boolean): void {
  const f = frozen(d), soft = i === 'all' ? f.soft.map(() => on) : f.soft.map((v, k) => (k === i ? on : v));
  writeSpec(d.groupId, d.key, s => ({ ...s, count: f.count, soft }));
}
/** Menteşe panelini aç (kapak kartının yanında). `pick` verilmezse ilk menteşeli kapak. */
export function openHingePanel(g: Pick<DoorGroup, 'id' | 'shapeId'>, label?: string, pick?: string | null): void {
  const st = useAppStore.getState(), doors = groupHinges(g, st);
  st.setHingeFit({ shapeId: g.shapeId, groupId: g.id, label, pick: pick ?? doors.find(d => !d.off)?.key ?? doors[0]?.key ?? null });
}

// ═════════════════════════════════════════ 6. TEMSİLİ MODEL ═════════════════════════════════════════
/* Menteşe çerçevesi (plan = X–Z): orijin tas merkezi, kapağın İÇ yüzünde · +X menteşe kenarına (kapağın dışına) · +Z dolabın içine · Y kenar
   boyunca. Kapak Z ∈ [−T, 0], X ≤ cupEdge. Parçalar plan çokgenleridir, Y'de uzatılır (tas hariç: Z ekseninde silindir).
   Taban ve kol, bağlantı yüzünün (F: başvuru noktası · d: "önden mesafe" yönü · n: yüzün dışı) üzerinde kurulur; aynı tarif gerçek kapakta
   (`hingeCtxOf`) ve temsili kurulumda (`hingeRep`) kullanılır. Örnek DWG'lerdeki gibi: tas + kulaklı flanş · kol · kanatlı / "I" taban; delik ve
   vida çizilmez. Frenli menteşede kolun üstünde piston durur. */
export interface HingeCtx { mode: 'side' | 'back' | 'corner'; F: P2; d: P2; n: P2; soft: boolean }
export interface HingePart { key: string; tone: 'metal' | 'dark' | 'soft'; poly: P2[]; y: P2; /** tas: Z ekseninde silindir */ cup?: { r: number; z0: number; z1: number } }
export function hingeParts(h: Hinge, c: HingeCtx): HingePart[] {
  const wide = h.kind === 'wide', pt = wide ? 11.5 : 6.6, aT = wide ? 24 : 15, hw = wide ? 12.5 : 8, dd = Math.max(3, h.cupDepth - 3), bf = h.bodyFront;
  const P = (s: number, o: number): P2 => [c.F[0] + c.d[0] * s + c.n[0] * o, c.F[1] + c.d[1] * s + c.n[1] * o];
  const quad = (s0: number, s1: number, o0: number, o1: number): P2[] => [P(s0, o0), P(s1, o0), P(s1, o1), P(s0, o1)];
  const out: HingePart[] = [];
  // TAS + flanş (vida kulakları flanşın iki ucunda)
  out.push({ key: 'cup', tone: 'metal', poly: [[-h.cupD / 2, -h.cupDepth], [h.cupD / 2, -h.cupDepth], [h.cupD / 2, 0], [-h.cupD / 2, 0]], y: [0, 0], cup: { r: h.cupD / 2 - 0.4, z0: -h.cupDepth + 0.4, z1: 0.3 } });
  const fx0 = Math.min(-9, -h.screwOff - 7.5), fx1 = Math.max(9, 7.5 - h.screwOff, Math.min(13, h.cupD / 2 - 4));
  out.push({ key: 'flange', tone: 'metal', poly: [[fx0, 0], [fx1, 0], [fx1, 1.8], [fx0, 1.8]], y: [-(h.screwGap / 2 + 6.5), h.screwGap / 2 + 6.5] });
  // TABAN: kanatlı = gövde + iki yana kanat (delikler üst üste) · "I" = tek şerit (delikler art arda)
  if (h.plate === 'cross') {
    out.push({ key: 'plate', tone: 'dark', poly: quad(bf - 21, bf + 22, 0, pt), y: [-8.5, 8.5] });
    out.push({ key: 'wing', tone: 'dark', poly: quad(bf - 13, bf + 13, 0, 2.6), y: [-(h.bodyGap / 2 + 10.5), h.bodyGap / 2 + 10.5] });
  } else out.push({ key: 'plate', tone: 'dark', poly: quad(bf - 11, bf + h.bodyGap + 11, 0, pt), y: [-9, 9] });
  // KOL: tasın içinden çıkar, tabanın üstünde biter
  const s1 = bf + (h.plate === 'inline' ? h.bodyGap + 8 : 34), nose = [P(s1, pt), P(s1, pt + aT * 0.5), P(s1 - 9, pt + aT)];
  let arm: P2[];
  if (c.mode === 'back') {
    const z0 = c.F[1] + pt, z1 = z0 + aT;
    arm = [...nose, [-2, z1], [-8, z1 - 6], [-8, -dd], [8, -dd], [8, z0]];
  } else if (c.mode === 'corner') {
    const zt = Math.max(4, c.F[1] + 6), xa = c.F[0] + pt;
    arm = [[-8, -dd], [8, -dd], [8, zt], [xa, zt], ...nose, [xa + aT, zt + 13], [-8, zt + 13]];
  } else {
    const s0 = Math.max(Math.min(bf - 30, 7), c.d[1] > 0.05 ? (7 - c.F[1]) / c.d[1] : 7);
    arm = [...nose, P(s0, pt + aT), [-8, 3], [-8, -dd], [8, -dd], [8, 3], P(s0, pt)];
    if (wide) out.push({ key: 'knuckle', tone: 'metal', poly: quad(s0 - 1, s0 + 30, pt + aT, pt + aT + 13), y: [-9.5, 9.5] });
  }
  out.push({ key: 'arm', tone: 'metal', poly: arm, y: [-hw, hw] });
  // FRENLİ: kolun üstünde piston · frensiz: ince kapak
  const o0 = pt + aT + (wide && c.mode === 'side' ? 13 : 0);
  if (c.soft) out.push({ key: 'damper', tone: 'soft', poly: quad(bf - 14, bf + 16, o0, o0 + 6), y: [-4.8, 4.8] });
  else out.push({ key: 'cap', tone: 'dark', poly: quad(bf - 6, bf + 20, o0, o0 + 1.2), y: [-5.5, 5.5] });
  return out;
}
/** Gerçek kapaktaki menteşenin çerçevesi (bağlantı yüzü menteşe çerçevesine taşınır). */
export function hingeCtxOf(d: HingeDoor, soft: boolean): HingeCtx | null {
  const h = d.hinge, m = d.mount; if (!h || !m) return null;
  const X = (c: number) => -d.ws * (c - d.edge) + h.cupEdge, Z = (c: number) => -d.ns * (c - d.inner);
  if (m.mode === 'side') return { mode: 'side', F: [X(m.face.coord), Z(m.dep.ref)], d: [0, 1], n: [-1, 0], soft };
  if (m.mode === 'back') return { mode: 'back', F: [X(m.dep.ref), Z(m.face.coord)], d: [1, 0], n: [0, 1], soft };
  return { mode: 'corner', F: [X(m.face.coord), Z(m.dep.ref)], d: [0, -1], n: [1, 0], soft };
}
/** Menteşe çerçevesi → gövde-yerel matris (16 sayı): X = menteşe kenarına, Y = kenar boyunca, Z = dolabın içine; orijin tas merkezi. */
export function hingeMatrix(d: HingeDoor, it: Pick<HingeItem, 'at'>): number[] {
  const h = d.hinge, o: Vec3 = [0, 0, 0], ex: Vec3 = [0, 0, 0], ey: Vec3 = [0, 0, 0], ez: Vec3 = [0, 0, 0];
  o[d.na] = d.inner; o[d.wa] = d.edge + d.ws * (h?.cupEdge ?? 22.5); o[d.ea] = d.box.min[d.ea] + it.at;
  ex[d.wa] = -d.ws; ey[d.ea] = 1; ez[d.na] = -d.ns;
  return new THREE.Matrix4().makeBasis(new THREE.Vector3(...ex), new THREE.Vector3(...ey), new THREE.Vector3(...ez)).setPosition(o[0], o[1], o[2]).toArray();
}
/** Plan çokgeni Y'de uzatılmış katı (düz yüzlü; sahnede iki yüzlü malzemeyle çizilir — aynalı yerleşimde de doğru görünür). */
export function hingePrism(poly: P2[], y0: number, y1: number): THREE.BufferGeometry {
  const tris = THREE.ShapeUtils.triangulateShape(poly.map(p => new THREE.Vector2(p[0], p[1])), []), v: number[] = [];
  const put = (p: P2, y: number) => v.push(p[0], y, p[1]);
  for (const t of tris) { put(poly[t[0]], y1); put(poly[t[1]], y1); put(poly[t[2]], y1); put(poly[t[2]], y0); put(poly[t[1]], y0); put(poly[t[0]], y0); }
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    put(a, y0); put(b, y0); put(b, y1); put(a, y0); put(b, y1); put(a, y1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
/* ───────── 3B MODEL (sahne + menteşe düzenleyicisi) ─────────
   Plan kesiti (`hingeParts`, 2B tür resimleri) aynı kalır; sahnedeki katı ondan AYRI ve ayrıntılı kurulur (örnek DWG'lerdeki parçalar):
     tas (kapağın içinde) · kapak yüzünde kulaklı flanş + iki vida başı · tastan çıkan boyun + iki perçin pimi · yuvarlatılmış kol ·
     kolun üstünde kapak (nikel) + iki ayar vidası · kanatlı (haç) ya da "I" taban + Euro vida başları · frenlide kapağın üstünde piston.
   Tonlar: metal (parlak nikel) · dark (taban, saten döküm) · screw (vida / pim, çinko) · soft (frenli işareti, turuncu). Malzemeyi sahne verir. */
export type HingeTone = 'metal' | 'dark' | 'screw' | 'soft';
export type HingeMesh = Record<HingeTone, THREE.BufferGeometry | null>;
/** Köşeleri `r` yarıçapla yuvarlatılmış çokgen (her köşeye `seg` noktalı yay; kısa kenarlarda yarıçap küçülür). */
export function roundPoly(poly: P2[], r: number, seg = 4): P2[] {
  const n = poly.length, out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const p = poly[i], a = poly[(i - 1 + n) % n], b = poly[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), k = Math.min(r, la * 0.45, lb * 0.45);
    if (k < 0.2) { out.push(p); continue; }
    const pa: P2 = [p[0] + (a[0] - p[0]) / la * k, p[1] + (a[1] - p[1]) / la * k], pb: P2 = [p[0] + (b[0] - p[0]) / lb * k, p[1] + (b[1] - p[1]) / lb * k];
    for (let j = 0; j <= seg; j++) {   // ikinci derece Bézier: köşe noktası denetim noktası
      const t = j / seg, u = 1 - t;
      out.push([u * u * pa[0] + 2 * u * t * p[0] + t * t * pb[0], u * u * pa[1] + 2 * u * t * p[1] + t * t * pb[1]]);
    }
  }
  return out;
}
/** Yuvarlatılmış dikdörtgen (u0…u1 × v0…v1). */
const rrect = (u0: number, u1: number, v0: number, v1: number, r: number, seg = 5): P2[] => roundPoly([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], r, seg);
/** Düzlem çokgeni `w0…w1` kalınlıkta: yerel (u, v, w) → menteşe çerçevesi `basis` ile. Ayna dönüşümde (det < 0) üçgenler çevrilir — iki yüzlü
 *  malzemede ışık doğru düşsün. */
function slab(outline: P2[], w0: number, w1: number, basis: THREE.Matrix4): THREE.BufferGeometry {
  const sh = new THREE.Shape(outline.map(p => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.2, w1 - w0), bevelEnabled: false, curveSegments: 6 }).toNonIndexed();
  g.translate(0, 0, w0); g.applyMatrix4(basis);
  return tidy(g, basis.determinant() < 0);
}
/** `a`–`b` ekseninde silindir (menteşe çerçevesinde). */
function cyl(a: Vec3, b: Vec3, r: number, seg = 22): THREE.BufferGeometry {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), len = va.distanceTo(vb);
  const g = new THREE.CylinderGeometry(r, r, Math.max(0.2, len), seg).toNonIndexed();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return tidy(g, false);
}
/** Birleştirilecek ağlar aynı özniteliklerde olsun (konum + normal); ayna dönüşümde üçgen yönü çevrilir. */
function tidy(g: THREE.BufferGeometry, flip: boolean): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  if (flip) {
    for (const name of ['position', 'normal']) {
      const at = g.getAttribute(name) as THREE.BufferAttribute;
      for (let i = 0; i < at.count; i += 3) for (let c = 0; c < 3; c++) { const t = at.getComponent(i + 1, c); at.setComponent(i + 1, c, at.getComponent(i + 2, c)); at.setComponent(i + 2, c, t); }
    }
  }
  return g;
}
/** `door` verilirse KAPAK TARAFI (tas, flanş, flanş vidaları) oraya, gövde tarafı (taban, kol, kapak, ayar vidaları, piston) `out`'a yazılır —
 *  açık kapakla dönen yarı ayrı çizilebilsin (iç çekmece sahnesi). Verilmezse hepsi `out`'ta. */
function hingeSolid(h: Hinge, c: HingeCtx, door?: Record<HingeTone, THREE.BufferGeometry[]>): Record<HingeTone, THREE.BufferGeometry[]> {
  const out: Record<HingeTone, THREE.BufferGeometry[]> = { metal: [], dark: [], screw: [], soft: [] }, dp = door ?? out;
  const wide = h.kind === 'wide', pt = wide ? 11.5 : 6.6, aT = wide ? 24 : 15, hw = wide ? 12.5 : 8, bf = h.bodyFront, cr = h.cupD / 2;
  // KAPAK YÜZÜ (X–Y, kalınlık +Z) · BAĞLANTI YÜZÜ (s boyunca d, Y, kalınlık n yönünde)
  const doorB = new THREE.Matrix4();
  const faceB = new THREE.Matrix4().makeBasis(new THREE.Vector3(c.d[0], 0, c.d[1]), new THREE.Vector3(0, 1, 0), new THREE.Vector3(c.n[0], 0, c.n[1])).setPosition(c.F[0], 0, c.F[1]);
  const FP = (s: number, y: number, o: number): Vec3 => [c.F[0] + c.d[0] * s + c.n[0] * o, y, c.F[1] + c.d[1] * s + c.n[1] * o];
  // 1) TAS + kapak yüzünde flanş (kulaklar vida deliklerinin çevresinde) + flanşın tas çevresindeki kabarık halkası + vida başları
  dp.metal.push(cyl([0, 0, -(h.cupDepth - 0.4)], [0, 0, 0.2], cr - 0.4, 36));
  const ex = h.screwGap / 2 + 6.2, fx0 = -h.screwOff - 6.2, fx1 = Math.max(cr * 0.62, 9);
  dp.metal.push(slab(rrect(fx0, fx1, -ex, ex, 6), 0, 1.5, doorB));
  dp.metal.push(cyl([0, 0, 0], [0, 0, 2.4], cr - 1.2, 36));
  for (const sy of [-1, 1]) {
    dp.screw.push(cyl([-h.screwOff, sy * h.screwGap / 2, 1.5], [-h.screwOff, sy * h.screwGap / 2, 2.7], 3.7, 20));
    dp.dark.push(slab(rrect(-h.screwOff - 2.2, -h.screwOff + 2.2, sy * h.screwGap / 2 - 0.35, sy * h.screwGap / 2 + 0.35, 0.2, 1), 2.7, 2.85, doorB));   // vida başındaki yarık
  }
  // 2) TABAN: kanatlı (haç) = gövde + iki yanda yuvarlak uçlu kanat; "I" = tek şerit. Euro vida başları kanat deliklerinde.
  if (h.plate === 'cross') {
    out.dark.push(slab(rrect(bf - 21, bf + 22, -8.5, 8.5, 3), 0, pt, faceB));
    out.dark.push(slab(rrect(bf - 6.6, bf + 6.6, -(h.bodyGap / 2 + 6.6), h.bodyGap / 2 + 6.6, 6.4, 7), 0, 2.4, faceB));
    for (const sy of [-1, 1]) out.screw.push(cyl(FP(bf, sy * h.bodyGap / 2, 2.4), FP(bf, sy * h.bodyGap / 2, 3.9), 4.4, 22));
  } else {
    out.dark.push(slab(rrect(bf - 11, bf + h.bodyGap + 11, -9, 9, 4), 0, pt, faceB));
    for (const s0 of [bf, bf + h.bodyGap]) out.screw.push(cyl(FP(s0, 0, pt), FP(s0, 0, pt + 1.2), 4.2, 22));
  }
  // 3) KOL: plan kesitindeki kol yuvarlatılmış; tasın içindeki boyun daha dar (iki perçin pimi boyunu kola bağlar)
  const parts = hingeParts(h, { ...c, soft: false }), arm = parts.find(p => p.key === 'arm')!, knuckle = parts.find(p => p.key === 'knuckle');
  out.metal.push(hingePrism(roundPoly(arm.poly, 2.6, 4), -hw, hw));
  if (knuckle) out.metal.push(hingePrism(roundPoly(knuckle.poly, 3, 4), knuckle.y[0], knuckle.y[1]));
  for (const [x, z] of [[-3.6, 1.4], [3.8, -h.cupDepth * 0.35]] as P2[]) out.screw.push(cyl([x, -(hw + 0.7), z], [x, hw + 0.7, z], 1.8, 16));
  // 4) KOL KAPAĞI + ayar vidaları (bağlantı yüzüne paralel duran düz kolda: yanda ve arkada; köşe kırmada kol eğik — yalnız vida)
  const sEnd = bf + (h.plate === 'inline' ? h.bodyGap + 8 : 34), top = pt + aT + (wide && c.mode === 'side' ? 13 : 0);
  const sStart = c.mode === 'side' ? Math.max(Math.min(bf - 30, 7), c.d[1] > 0.05 ? (7 - c.F[1]) / c.d[1] : 7) + 3
    : c.mode === 'back' ? Math.max(bf - 16, -2 - c.F[0] + 4) : null;
  const capTop = sStart != null ? top + 1.3 : top;
  if (sStart != null && sEnd - 10 - sStart > 12) {
    out.metal.push(slab(rrect(sStart, sEnd - 10, -(hw - 0.6), hw - 0.6, hw * 0.55, 6), top, capTop, faceB));
    out.screw.push(cyl(FP(sStart + 7, 0, capTop), FP(sStart + 7, 0, capTop + 0.9), 3.1, 18));   // yan ayar
  }
  out.screw.push(cyl(FP(bf, 0, capTop), FP(bf, 0, capTop + 0.9), 3.3, 18));                      // derinlik / taban vidası
  // 5) FRENLİ: kapağın üstünde piston (yarısı gömülü)
  if (c.soft) out.soft.push(cyl(FP(bf - 15, 0, capTop + 0.6), FP(bf + 13, 0, capTop + 0.6), 2.6, 18));
  return out;
}
const _meshes = new Map<string, HingeMesh>();
/** Menteşenin ağı (ton başına birleşik; menteşe çerçevesinde). Aynı menteşe + aynı bağlantı tek kez kurulur. */
export function hingeMesh(h: Hinge, c: HingeCtx): HingeMesh {
  const key = JSON.stringify([h.kind, h.cupEdge, h.cupD, h.cupDepth, h.screwOff, h.screwGap, h.plate, h.bodyFront, h.bodyGap, c.mode, c.F.map(round1), c.d.map(x => x.toFixed(3)), c.n.map(x => x.toFixed(3)), c.soft]);
  const hit = _meshes.get(key); if (hit) return hit;
  const by = hingeSolid(h, c);
  const join = (l: THREE.BufferGeometry[]) => (l.length ? mergeGeometries(l.map(g => (g.index ? g.toNonIndexed() : g)), false) : null);
  const mesh: HingeMesh = { metal: join(by.metal), dark: join(by.dark), screw: join(by.screw), soft: join(by.soft) };
  if (_meshes.size > 160) _meshes.clear();
  _meshes.set(key, mesh);
  return mesh;
}
const _split = new Map<string, { door: HingeMesh; body: HingeMesh }>();
/** Menteşenin İKİ YARISI ayrı ağ: `door` = tas + flanş + flanş vidaları (kapakla döner) · `body` = taban + kol + kapak + vidalar (gövdede sabit).
 *  İç çekmece sahnesi kapağı 90° açık çizer; kapak yarısı kapakla birlikte döndürülür. */
export function hingeMeshSplit(h: Hinge, c: HingeCtx): { door: HingeMesh; body: HingeMesh } {
  const key = JSON.stringify([h.kind, h.cupEdge, h.cupD, h.cupDepth, h.screwOff, h.screwGap, h.plate, h.bodyFront, h.bodyGap, c.mode, c.F.map(round1), c.d.map(x => x.toFixed(3)), c.n.map(x => x.toFixed(3)), c.soft]);
  const hit = _split.get(key); if (hit) return hit;
  const door: Record<HingeTone, THREE.BufferGeometry[]> = { metal: [], dark: [], screw: [], soft: [] }, body = hingeSolid(h, c, door);
  const join = (l: THREE.BufferGeometry[]) => (l.length ? mergeGeometries(l.map(g => (g.index ? g.toNonIndexed() : g)), false) : null);
  const mk = (by: Record<HingeTone, THREE.BufferGeometry[]>): HingeMesh => ({ metal: join(by.metal), dark: join(by.dark), screw: join(by.screw), soft: join(by.soft) });
  const out = { door: mk(door), body: mk(body) };
  if (_split.size > 40) _split.clear();
  _split.set(key, out);
  return out;
}
/** TEMSİLİ KURULUM (menteşe ayarı, tür resimleri): türün tipik durumu — 18 mm kapak + bağlandığı 18 mm parça, plan çokgenleri menteşe çerçevesinde. */
export interface HingeRep { ctx: HingeCtx; door: P2[]; host: P2[]; hostIsDoor: boolean; /** bağlandığı parçanın "önden mesafe"nin ölçüldüğü çizgisi */ ref: P2; T: number; t: number }
export function hingeRep(h: Pick<Hinge, 'kind' | 'cupEdge'>, soft = false, T = 18, t = 18): HingeRep {
  const ce = h.cupEdge, door: P2[] = [[ce - 170, -T], [ce, -T], [ce, 0], [ce - 170, 0]], D = 150;
  const rect = (x0: number, x1: number, z0: number, z1: number): P2[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  if (h.kind === 'blind') {
    const xe = ce + 1.5;
    return { ctx: { mode: 'back', F: [xe, 0], d: [1, 0], n: [0, 1], soft }, door, host: rect(xe, xe + D, -T, 0), hostIsDoor: false, ref: [xe, 0], T, t };
  }
  if (h.kind === 'fold') {
    const x0 = ce + 1.5, ze = -T - 1.5;
    return { ctx: { mode: 'corner', F: [x0 + t, ze], d: [0, -1], n: [1, 0], soft }, door, host: rect(x0, x0 + t, ze - D, ze), hostIsDoor: true, ref: [x0 + t, ze], T, t };
  }
  if (h.kind === 'angled') {
    const a = Math.PI / 4, d: P2 = [Math.sin(a), Math.cos(a)], n: P2 = [-Math.cos(a), Math.sin(a)], F: P2 = [ce - 3, 2];
    const Q = (s: number, o: number): P2 => [F[0] + d[0] * s + n[0] * o, F[1] + d[1] * s + n[1] * o];
    return { ctx: { mode: 'side', F, d, n, soft }, door, host: [Q(0, 0), Q(D, 0), Q(D, -t), Q(0, -t)], hostIsDoor: false, ref: F, T, t };
  }
  const ov = h.kind === 'half' ? 7.5 : h.kind === 'inset' ? -1.5 : 16.5, xf = ce - ov, inset = h.kind === 'inset', z0 = inset ? -T : 1.5;
  // Yarım binide dikmenin öbür yarısını komşu kapak örter (resimde soluk çizilir — HingeArt).
  return { ctx: { mode: 'side', F: [xf, inset ? 0 : z0], d: [0, 1], n: [-1, 0], soft }, door, host: rect(xf, xf + t, z0, z0 + D), hostIsDoor: false, ref: [xf, inset ? 0 : z0], T, t };
}
